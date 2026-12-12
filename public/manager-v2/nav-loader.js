// Shared by Manager and Super (a copy lives in each folder). Shows a loader while moving between screens.
// 1. A thin progress bar at the top of the page, started by window.__dlNav() (Manager's go(), Super's nav()).
//    It stays until the new screen has loaded its page file and every request it made has finished,
//    with nothing left showing a placeholder; then it fills and fades. It only appears if loading takes
//    longer than a moment, so cached screens switch without a flash.
// 2. A spinner in place of the grey box the runtime shows while a screen's page file is still loading.
(function () {
  if (window.__dlNav || !window.fetch) return;

  var SHOW_AFTER = 200;   // ms before the bar appears (fast switches show nothing)
  var SETTLE = 250;       // ms with nothing pending before the screen counts as loaded
  var FIRST_SETTLE = 80;  // the first check after a switch: a cached screen with no requests ends here
  var MAX = 15000;        // never keep the bar longer than this

  var css = document.createElement("style");
  css.textContent =
    "#dl-nav-bar{position:fixed;top:0;left:0;right:0;height:3px;z-index:2147483646;pointer-events:none;opacity:0;transition:opacity .25s ease}" +
    "#dl-nav-bar.on{opacity:1}" +
    "#dl-nav-bar i{display:block;height:100%;width:0;background:#14110F;border-radius:0 3px 3px 0;box-shadow:0 0 8px rgba(20,17,15,.35);transition:width .3s ease}" +
    "[dir=rtl] #dl-nav-bar i,#dl-nav-bar.rtl i{margin-left:auto;border-radius:3px 0 0 3px}" +
    // The runtime's placeholder for a screen that is still loading: a spinner instead of a grey box.
    ".sc-placeholder{background:transparent!important;border:0!important;position:relative;max-height:60vh}" +
    ".sc-placeholder:not(:has(.sc-placeholder-error))::after{content:'';position:absolute;left:50%;top:min(96px,40%);width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;" +
    "border:3px solid rgba(20,17,15,.12);border-top-color:#14110F;animation:dl-spin .8s linear infinite}" +
    "@keyframes dl-spin{to{transform:rotate(360deg)}}" +
    "@media (prefers-reduced-motion:reduce){#dl-nav-bar i{transition:none}.sc-placeholder::after{animation-duration:2s}}";
  (document.head || document.documentElement).appendChild(css);

  var bar = null, fill = null;
  function ensureBar() {
    if (bar || !document.body) return;
    bar = document.createElement("div");
    bar.id = "dl-nav-bar";
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-label", "Loading");
    fill = document.createElement("i");
    bar.appendChild(fill);
    document.body.appendChild(bar);
  }

  var active = false, pending = 0, showT = 0, settleT = 0, trickleT = 0, maxT = 0, width = 0;

  function setWidth(w) { width = w; if (fill) fill.style.width = w + "%"; }
  function trickle() {
    // Creeps toward 90% and slows down as it goes, so a slow screen still looks alive.
    if (!active) return;
    setWidth(Math.min(90, width + (90 - width) * 0.08 + 0.4));
    trickleT = setTimeout(trickle, 200);
  }
  function show() {
    ensureBar();
    if (!bar || !active) return;
    bar.classList.toggle("rtl", (document.documentElement.getAttribute("dir") || (document.body && document.body.getAttribute("dir"))) === "rtl");
    setWidth(8);
    bar.classList.add("on");
    trickle();
  }
  function placeholdersShowing() { return !!document.querySelector(".sc-placeholder"); }
  function finish() {
    if (!active) return;
    active = false;
    clearTimeout(showT); clearTimeout(settleT); clearTimeout(trickleT); clearTimeout(maxT);
    if (bar && bar.classList.contains("on")) {
      setWidth(100);
      setTimeout(function () { if (!active && bar) { bar.classList.remove("on"); setTimeout(function () { if (!active) setWidth(0); }, 260); } }, 200);
    }
  }
  function check(wait) {
    clearTimeout(settleT);
    if (!active) return;
    settleT = setTimeout(function () {
      if (!active) return;
      if (pending > 0 || placeholdersShowing()) { check(); return; }
      finish();
    }, wait || SETTLE);
  }

  // Count requests while a screen is loading: the page file, its data, and anything it chains on.
  var send = window.fetch;
  window.fetch = function () {
    if (!active) return send.apply(this, arguments);
    pending++;
    clearTimeout(settleT);
    var done = function () { pending = Math.max(0, pending - 1); check(); };
    var p = send.apply(this, arguments);
    p.then(done, done);
    return p;
  };

  window.__dlNav = function () {
    clearTimeout(showT); clearTimeout(trickleT); clearTimeout(maxT);
    if (!active) { pending = 0; setWidth(0); }
    active = true;
    showT = setTimeout(show, SHOW_AFTER);
    maxT = setTimeout(finish, MAX);
    // Give the new screen a moment to mount and start its requests before deciding it is loaded.
    setTimeout(function () { if (!pending) check(FIRST_SETTLE); }, 60);
  };
})();
