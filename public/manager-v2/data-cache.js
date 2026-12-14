// Shared by Manager and Super (a copy lives in each folder). Loaded after once.js, before nav-loader.js.
// Keeps recent API answers in memory so going back to a screen shows its data at once instead of loading
// it again. The API itself is unchanged: this only decides whether the browser asks again.
//
//   younger than FRESH_MS  -> answered from memory, no request
//   up to STALE_MS         -> answered from memory at once, and refreshed quietly for the next visit
//   older                  -> normal request
//
// Any change sent to the API (POST, PUT, PATCH, DELETE) empties the cache, so after saving, every screen
// reads the new data. A new or updated order (live stream) drops the order-dependent figures. Orders,
// sign-in and notifications are never cached. The cache lives in this tab only and is gone on reload,
// which is also how switching branch or store (a full page reload) starts clean.
(function () {
  if (window.__dlCache || !window.fetch) return;

  var FRESH_MS = 30 * 1000;
  var STALE_MS = 10 * 60 * 1000;

  // Only these GET endpoints are cached (paths, query string allowed).
  var CACHEABLE = [
    /^\/api\/tenant\/settings$/,
    /^\/api\/products$/,
    /^\/api\/categories$/,
    /^\/api\/modifier-groups$/,
    /^\/api\/tables$/,
    /^\/api\/manager\/(promotions|branches|account|customers|stats)$/,
    /^\/api\/stores\/[^/]+\/branding$/,
    /^\/api\/super\/(tenants|state|members|tiers)$/,
  ];
  // Figures that change when an order arrives or changes.
  var ORDER_DEPENDENT = /^\/api\/(manager\/(stats|customers)|super\/(tenants|state))$/;

  var send = window.fetch;
  var store = new Map();   // key -> { at, status, type, body }
  var inflight = new Map(); // key -> Promise<entry|null>
  var generation = 0;      // bumped by every write; answers fetched before a write are not kept

  function urlOf(input) {
    try { return new URL(typeof input === "string" ? input : (input && input.url) || String(input), location.href); }
    catch (e) { return null; }
  }
  function methodOf(input, init) {
    return String((init && init.method) || (input && typeof input === "object" && input.method) || "GET").toUpperCase();
  }
  function cacheable(u) {
    if (!u || u.origin !== location.origin) return false;
    for (var i = 0; i < CACHEABLE.length; i++) if (CACHEABLE[i].test(u.pathname)) return true;
    return false;
  }
  function respond(e) {
    return new Response(e.body, { status: e.status, headers: { "Content-Type": e.type || "application/json" } });
  }
  function clearAll() { generation++; store.clear(); inflight.clear(); }
  function clearWhere(test) {
    store.forEach(function (_, k) { try { if (test(new URL(k).pathname)) store.delete(k); } catch (e) { store.delete(k); } });
  }

  // One network request per key at a time; keeps the answer only if no write happened meanwhile.
  function load(key, input, init) {
    var running = inflight.get(key);
    if (running) return running;
    var gen = generation;
    var p = send(input, init).then(function (r) {
      if (!r.ok) return { response: r };
      var type = r.headers.get("Content-Type") || "";
      if (type.indexOf("json") === -1) return { response: r };
      return r.clone().text().then(function (body) {
        var entry = { at: Date.now(), status: r.status, type: type, body: body };
        if (gen === generation) store.set(key, entry);
        return { response: r, entry: entry };
      });
    });
    p.then(clean, clean);
    function clean() { if (inflight.get(key) === p) inflight.delete(key); }
    inflight.set(key, p);
    return p;
  }

  window.fetch = function (input, init) {
    var method = methodOf(input, init);
    var u = urlOf(input);
    var api = u && u.origin === location.origin && u.pathname.indexOf("/api/") === 0;

    if (api && method !== "GET" && method !== "HEAD") {
      // A change: forget everything before and after it, so nothing older than the change is shown.
      clearAll();
      return send(input, init).then(function (r) { clearAll(); return r; }, function (e) { clearAll(); throw e; });
    }
    if (method !== "GET" || !cacheable(u) || (init && (init.cache === "no-store" || init.cache === "reload"))) {
      return send(input, init);
    }

    var key = u.href;
    var hit = store.get(key);
    var age = hit ? Date.now() - hit.at : Infinity;
    if (hit && age < FRESH_MS) return Promise.resolve(respond(hit));
    if (hit && age < STALE_MS) {
      load(key, input, init).catch(function () {}); // quiet refresh for next time
      return Promise.resolve(respond(hit));
    }
    // Every caller gets its own copy, so two screens asking at once can both read the answer.
    return load(key, input, init).then(function (x) { return x.entry ? respond(x.entry) : x.response.clone(); });
  };

  // Live orders: a new or changed order makes order-dependent figures out of date.
  if (window.EventSource) {
    var ES = window.EventSource;
    var Wrapped = function (url, opts) {
      var es = new ES(url, opts);
      var drop = function () { clearWhere(function (p) { return ORDER_DEPENDENT.test(p); }); };
      es.addEventListener("new_order", drop);
      es.addEventListener("order_updated", drop);
      return es;
    };
    Wrapped.prototype = ES.prototype;
    Wrapped.CONNECTING = ES.CONNECTING; Wrapped.OPEN = ES.OPEN; Wrapped.CLOSED = ES.CLOSED;
    window.EventSource = Wrapped;
  }

  window.__dlCache = { clear: clearAll, size: function () { return store.size; } };
})();
