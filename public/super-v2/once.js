// Shared by Manager and Super, loaded before anything else.
// 1. Stops double submits: a POST with the same address and body as one that is still running, or that
//    finished in the last 3 seconds, gets the first one's answer instead of being sent again. Double clicks on
//    Add branch, New promotion, Add product and the like created copies.
// 2. Says when a save failed and the screen didn't check: many toggles and quick actions send a change and
//    show "saved" without reading the answer. If the server refuses (or can't be reached) and the screen never
//    looked at the response, a "Not saved" message appears, so a refused change is never silently lost.
(function () {
  if (window.__dlOnce || !window.fetch) return;
  window.__dlOnce = true;
  var send = window.fetch.bind(window);
  var recent = new Map();
  var HOLD_MS = 3000;

  function say(msg) {
    var el = document.getElementById("dl-save-err");
    if (!el) {
      el = document.createElement("div");
      el.id = "dl-save-err";
      el.setAttribute("role", "alert");
      el.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;max-width:min(92vw,440px);padding:12px 16px;border-radius:12px;background:#B42318;color:#fff;font:600 14px/20px system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.2);text-align:center";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.display = "block";
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.style.display = "none"; }, 5000);
  }
  function rtl() { return (document.documentElement.getAttribute("dir") || document.body.getAttribute("dir")) === "rtl"; }
  function refused(status) {
    if (rtl()) return status === 401 || status === 403 ? "لم يُحفظ: انتهت الجلسة أو لا تملك الصلاحية." : "لم يُحفظ. حاول مرة أخرى.";
    return status === 401 || status === 403 ? "Not saved: you're signed out or not allowed to change this." : "Not saved. The server couldn't save this change. Try again.";
  }

  // Hands the caller the response and notes whether it ever looked at the answer.
  function watch(r) {
    if (r.ok) return r;
    var seen = false;
    var p = new Proxy(r, {
      get: function (t, k) {
        if (k === "ok" || k === "status" || k === "json" || k === "text" || k === "blob" || k === "arrayBuffer") seen = true;
        var v = t[k];
        return typeof v === "function" ? v.bind(t) : v;
      },
    });
    setTimeout(function () { if (!seen) say(refused(r.status)); }, 1500);
    return p;
  }
  function offline(e) {
    if (!navigator.onLine) say(rtl() ? "لم يُحفظ: لا يوجد اتصال بالإنترنت." : "Not saved: you're offline.");
    throw e;
  }

  window.fetch = function (input, init) {
    var method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
    var url = typeof input === "string" ? input : (input && input.url) || String(input);
    if (method === "GET" || method === "HEAD" || url.indexOf("/api/") === -1) return send(input, init);
    var body = init && init.body;
    if (method !== "POST" || typeof body !== "string") return send(input, init).then(watch, offline);
    var key = url + "\n" + body;
    var hit = recent.get(key);
    if (hit && (hit.pending || Date.now() - hit.at < HOLD_MS)) return hit.p.then(function (r) { return watch(r.clone()); });
    var entry = { pending: true, at: 0, p: null };
    entry.p = send(input, init).then(function (r) {
      entry.pending = false; entry.at = Date.now();
      setTimeout(function () { if (recent.get(key) === entry) recent.delete(key); }, HOLD_MS);
      return r;
    }, function (e) { recent.delete(key); throw e; });
    recent.set(key, entry);
    return entry.p.then(function (r) { return watch(r.clone()); }, offline);
  };
})();
