/* Syok Open World: the bridge between the standalone page (syok-ai.com/syok-open-world/) and a Syok AI account.
 * Copies the token, refresh, base-URL and signed-in logic of the Syok 3D Studio bridge (same three localStorage keys as the app).
 * It signs nobody in (signInUrl only points to the app's sign-in, which returns here), holds no secret, and never logs tokens.
 * The one address below is the public one the app already uses in the browser.
 */
(function (root) {
  "use strict";
  var TOKEN_KEY = "syok_access_token", REFRESH_KEY = "syok_refresh_token", EXPIRY_KEY = "syok_token_expiry"; // as in app/index.html
  var BASE_KEY = "myok_base_url", DEFAULT_BASE_URL = "https://syok-ai-router.hosehmanagement.workers.dev";
  var REFRESH_EARLY_MS = 5 * 60000;
  var HOME = "/syok-open-world/";

  // ---- storage / tokens ------------------------------------------------------------------------------------------
  /* ---- syok-session: start. This block is the same text in app/index.html, the four bridges and syok-remake/signin.js (test/app-bridge-same-as-app.test.cjs) ----
   * The renewal token's safe place is a cookie page scripts cannot read, kept by /api/session (functions/api/session.js). In this browser's storage
   * is either the token itself or a pointer to that cookie ("c1.<hash>"). When /api/session itself cannot answer (missing, over its daily limit, a
   * local copy of the page), a real token is renewed at the router directly, as before; a pointer is kept as it is, never deleted. */
  function syokSession(root, getBase) {
    var CENTRAL = "https://syok-ai-router.hosehmanagement.workers.dev", REFRESH = "syok_refresh_token", LEFT = "syok_signout_pending", POINTER = /^c1\.[a-f0-9]{24}$/;
    function get(k) { try { return root.localStorage.getItem(k); } catch (e) { return null; } }
    function put(k, v) { try { if (v == null) root.localStorage.removeItem(k); else root.localStorage.setItem(k, v); } catch (e) {} }
    function head(res, k) { return res && res.headers && res.headers.get ? res.headers.get(k) : null; }
    /** True when /api/session itself answered about the sign-in (not an error page, a static server, or a failure of its own). */
    function answered(res) { return /^(mirror|strict)$/.test(head(res, "X-Syok-Session") || "") && !head(res, "X-Syok-Session-Fail"); }
    function ask(method, body, ms) {
      var o = { method: method, headers: { "Content-Type": "application/json", "X-Syok-Session": "1" }, credentials: "same-origin", cache: "no-store" };
      if (body) o.body = JSON.stringify(body);
      if (ms) { o.keepalive = true; if (typeof AbortController === "function") { var c = new AbortController(); o.signal = c.signal; setTimeout(function () { c.abort(); }, ms); } }
      return root.fetch("/api/session", o);
    }
    // one at a time: across tabs with the lock every renewal uses, and on a browser without locks at least within this page
    var locks = root.navigator && root.navigator.locks && root.navigator.locks.request ? root.navigator.locks : null, last = Promise.resolve();
    async function turn(run) {
      if (!locks) { var mine = last.then(run); last = mine.catch(function () {}); return mine; }
      var began = false, c = new AbortController(), t = setTimeout(function () { c.abort(); }, 5000);
      try { return await locks.request("syok-token-refresh", { signal: c.signal }, function () { began = true; clearTimeout(t); return run(); }); }
      catch (e) { if (began) throw e; return run(); } // another tab holds the lock too long: do not make the person wait for it
    }
    function within(ms, p) { return Promise.race([p, new Promise(function (r) { setTimeout(function () { r(false); }, ms); })]).catch(function () { return false; }); }
    async function renew(token) {
      var pointer = POINTER.test(token), base = getBase(), res = null;
      function direct() { return root.fetch(base + "/v1/auth/refresh", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refreshToken: token }) }); }
      if (!pointer && base !== CENTRAL) return direct(); // a developer's own local router
      try { res = await ask("POST", { refreshToken: token }); } catch (e) { res = null; }
      if (answered(res)) {
        if (res.ok) put(LEFT, null);
        if (pointer || res.status !== 429) return res; // 429: the router counts everyone behind /api/session together; asked directly it counts this person alone
      }
      return pointer ? { ok: false, status: 503 } : direct();
    }
    /** Renews with the token (or pointer) in storage. The caller holds the lock already. */
    function refresh(token) { return locks ? renew(token) : turn(function () { return renew(token); }); }
    /** Removes the cookie. `clear` empties this browser's storage again once no renewal is running. False: it could not be done, and is tried again on the next visit. */
    function end(clear) {
      put(LEFT, "1"); // first, so a page closed half-way still tries again
      return within(12000, turn(async function () {
        if (clear) clear();
        var res = await ask("DELETE", null, 5000);
        if (!answered(res) || !res.ok) return false;
        put(LEFT, null); return true;
      }));
    }
    /** A company sign-in is never renewed: a renewal token next to it belongs to whoever was signed in before, and would bring that account back. */
    function company(accessToken) { return String(accessToken || "").indexOf("syks1.") === 0; }
    /** After a sign-in was saved: its token goes into the cookie. A company sign-in has none, so an older cookie goes. Never fails the sign-in. */
    function store(d) {
      if (!d) return Promise.resolve(false);
      if (company(d.accessToken)) { put(REFRESH, null); return end(); }
      if (!d.refreshToken || getBase() !== CENTRAL) return Promise.resolve(false);
      return within(8000, turn(async function () {
        if (get(REFRESH) !== d.refreshToken) return false; // renewed or logged out meanwhile
        var res = await ask("POST", { refreshToken: d.refreshToken, store: true }, 5000);
        if (!answered(res) || !res.ok) return false;
        put(LEFT, null);
        var j = await res.json();
        if (head(res, "X-Syok-Session") === "strict" && j && POINTER.test(j.refreshToken || "") && get(REFRESH) === d.refreshToken) put(REFRESH, j.refreshToken);
        return true;
      }));
    }
    /** On load: finish a log out that could not remove the cookie. A pointer in storage means a newer sign-in owns the cookie now. */
    function retry() {
      if (company(get("syok_access_token"))) put(REFRESH, null); // left there by a company sign-in from before 30 Dec 2026
      if (!get(LEFT)) return Promise.resolve(true);
      return within(12000, turn(async function () {
        if (!get(LEFT) || POINTER.test(get(REFRESH) || "")) { put(LEFT, null); return true; }
        var res = await ask("DELETE", null, 5000);
        if (!answered(res) || !res.ok) return false;
        put(LEFT, null); return true;
      }));
    }
    var LEFT_TEXT = ["You are logged out on this page", " Syok could not be reached to finish logging out in this browser. It will try again by itself the next time you open Syok here. On a shared computer, also clear this site's cookies in the browser."];
    return { refresh: refresh, store: store, end: end, retry: retry, leftText: LEFT_TEXT };
  }
  /** The router's address: Syok's own, or a router on this same computer (developers). Any other saved address is ignored. */
  function syokBase(saved, standard) {
    var v = String(saved || "").replace(/\/+$/, "");
    return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(v) ? v : standard;
  }
  /* ---- syok-session: end ---- */
  function getBaseUrl() { try { return syokBase(root.localStorage.getItem(BASE_KEY), DEFAULT_BASE_URL); } catch (e) { return DEFAULT_BASE_URL; } }
  var SESSION = syokSession(root, getBaseUrl);
  function getTokens() {
    try {
      return { accessToken: root.localStorage.getItem(TOKEN_KEY), refreshToken: root.localStorage.getItem(REFRESH_KEY), expiry: Number(root.localStorage.getItem(EXPIRY_KEY) || 0) };
    } catch (e) { return { accessToken: null, refreshToken: null, expiry: 0 }; }
  }
  function saveTokens(t) {
    root.localStorage.setItem(TOKEN_KEY, t.accessToken);
    if (t.refreshToken) root.localStorage.setItem(REFRESH_KEY, t.refreshToken);
    root.localStorage.setItem(EXPIRY_KEY, String(Date.now() + t.expiresIn * 1000));
  }
  function deviceId() {
    try { var d = root.localStorage.getItem("myok_device"); if (!d) { d = root.crypto.randomUUID(); root.localStorage.setItem("myok_device", d); } return d; } catch (e) { return ""; }
  }
  var tokenFresh = function () { var t = getTokens(); return !!t.accessToken && t.expiry - Date.now() > REFRESH_EARLY_MS; };
  /** Signed in = this browser holds a session that is still usable (a live access token, or a refresh token to renew it). */
  function signedIn() { var t = getTokens(); return !!t.accessToken && (!!t.refreshToken || t.expiry > Date.now()); }

  // ---- renewing the access token (copy of refreshNow / ensureFreshToken, app/index.html) --------------------------
  async function refreshNow(force, seenToken) {
    var t = getTokens(); // re-read: another tab may have refreshed already
    if (t.accessToken && t.expiry - Date.now() > REFRESH_EARLY_MS && (!force || t.accessToken !== seenToken)) return true;
    if (!t.refreshToken) return !!t.accessToken && t.expiry > Date.now();
    try {
      var res = await SESSION.refresh(t.refreshToken); // /api/session, or the router's /v1/auth/refresh itself
      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) return !!t.accessToken && t.expiry > Date.now(); // Syok busy or asked to slow down: keep what we have
        var now = getTokens();
        if (now.refreshToken !== t.refreshToken) return !!now.accessToken && now.expiry > Date.now(); // another tab saved a NEW pair: never delete it
        try { root.localStorage.removeItem(REFRESH_KEY); } catch (e) {}
        return !!t.accessToken && t.expiry > Date.now();
      }
      var fresh = await res.json(), after = getTokens();
      if (after.accessToken !== t.accessToken) return !!after.accessToken && after.expiry > Date.now(); // logged out, or another sign-in was saved meanwhile: never write over it
      saveTokens(fresh);
      return true;
    } catch (e) { return !!t.accessToken && t.expiry > Date.now(); } // network hiccup
  }
  var refreshing = null;
  async function ensureFreshToken(force) {
    if (!force && tokenFresh()) return true;
    var seen = getTokens().accessToken;
    if (!refreshing) {
      refreshing = (async function () {
        try {
          if (root.navigator && root.navigator.locks && root.navigator.locks.request) return await root.navigator.locks.request("syok-token-refresh", function () { return refreshNow(force, seen); });
          return await refreshNow(force, seen);
        } finally { setTimeout(function () { refreshing = null; }, 0); }
      })();
    }
    return refreshing;
  }
  var guestMode = false; // building in a friend's world (live link): this page then makes no account call at all
  function setGuest(on) { guestMode = !!on; }
  async function authHeader() {
    if (guestMode) return {};
    await ensureFreshToken();
    var t = getTokens();
    return t.accessToken ? { Authorization: "Bearer " + t.accessToken, "X-Device-Id": deviceId() } : {};
  }

  // ---- which calls go to the person's own Worker (copy of PERSONAL_ROUTE_PREFIXES / isPersonalRoute) -------------
  var PERSONAL_ROUTE_PREFIXES = ["/v1/connect", "/v1/keys", "/v1/lock", "/v1/compare", "/v1/code", "/v1/tencent", "/v1/keybook", "/v1/agents", "/v1/flows", "/v1/hub", "/v1/guard", "/v1/govern", "/v1/savings", "/v1/history", "/v1/usage", "/v1/switch-log", "/v1/exam", "/v1/settings/routing-mode", "/v1/settings/retry-policy", "/v1/settings/pollinations", "/v1/settings/skills", "/v1/skills", "/v1/syokbot/teach", "/v1/custom-providers", "/v1/chat", "/v1/chats", "/v1/prompts", "/v1/media", "/v1/dev-keys", "/v1/memory", "/v1/settings/memory", "/v1/support/chat", "/v1/support/history", "/v1/search", "/v1/contacts", "/v1/planner", "/v1/reminders", "/v1/tasks", "/v1/push", "/v1/weather", "/v1/voice", "/v1/aws", "/v1/translate", "/v1/read", "/v1/convert", "/v1/studio", "/v1/work", "/v1/team", "/v1/mesh", "/v1/effects", "/v1/store", "/v1/cloud", "/v1/jobs", "/v1/ws", "/v1/qwen", "/v1/fal", "/v1/gen", "/v1/fish", "/v1/models/health", "/v1/bot", "/v1/pane", "/v1/owlive"];
  function isPersonalRoute(path) { return PERSONAL_ROUTE_PREFIXES.some(function (p) { return path === p || path.indexOf(p + "/") === 0 || path.indexOf(p + "?") === 0; }); }

  // ---- the account: /v1/me once, to learn the personal Worker's address and the plan --------------------------------
  // The page's connect-src allows any workers.dev name (a person's own Worker lives on their own workers.dev name), so the bridge only ever
  // sends the session to an address of exactly that shape: https, no port, no path, two labels in front of workers.dev. Anything else is ignored.
  function safeWorkerUrl(v) { return typeof v === "string" && /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(v) ? v : null; }
  var personalWorkerUrl = null, ME = null, accountReady = false, accountWaiters = [];
  function setAccountReady(on) { accountReady = on; if (on) { var w = accountWaiters; accountWaiters = []; w.forEach(function (r) { r(); }); } }
  function untilAccountReady(ms) { ms = ms || 15000; return accountReady ? Promise.resolve() : new Promise(function (r) { accountWaiters.push(r); setTimeout(r, ms); }); }
  async function waitForPersonal(path) { if (!personalWorkerUrl && !accountReady && isPersonalRoute(path) && getTokens().accessToken) await untilAccountReady(); }
  function saSid() { // the app's per-tab session id (sessionStorage "syok_sa"), used only for its own usage counting
    var s = null;
    try { s = JSON.parse(root.sessionStorage.getItem("syok_sa") || "null"); } catch (e) {}
    var now = Date.now();
    if (!s || typeof s.sid !== "string" || now - (s.last || 0) > 30 * 60000) s = { sid: (root.crypto.randomUUID().replace(/[^a-z0-9]/g, "") + "000000000000").slice(0, 32), last: now };
    s.last = now;
    try { root.sessionStorage.setItem("syok_sa", JSON.stringify(s)); } catch (e) {}
    return s.sid;
  }
  var readyPromise = null, readyWasSignedOut = false;
  /** Resolves when the personal Worker's address is known, or at once when signed out; never rejects. */
  function ready() {
    if (readyPromise && !(readyWasSignedOut && getTokens().accessToken)) return readyPromise; // signed in since (another tab): learn the account now
    readyWasSignedOut = false; setAccountReady(false);
    readyPromise = (async function () {
      if (!getTokens().accessToken) { readyWasSignedOut = true; setAccountReady(true); return; }
      try {
        var me = await api("/v1/me?sid=" + encodeURIComponent(saSid()) + "&via=web");
        ME = me; personalWorkerUrl = safeWorkerUrl(me && me.personalWorkerUrl);
      } catch (e) { /* offline or signed out meanwhile: the page still works without the account */ }
      setAccountReady(true);
    })();
    return readyPromise;
  }
  function workerUrl() { return personalWorkerUrl; }
  function isPaid() { try { return !ME || !!ME.isAdmin || !!(ME.entitlement && ME.entitlement.allowed); } catch (e) { return true; } }

  // ---- calls (copy of api / apiRaw) -------------------------------------------------------------------------------
  async function send(path, opts) {
    if (guestMode) throw new Error("Only the owner can do that while you are building in their world.");
    var base = personalWorkerUrl && isPersonalRoute(path) ? personalWorkerUrl : getBaseUrl();
    var h = Object.assign({ "Content-Type": "application/json" }, await authHeader(), opts.headers || {});
    return root.fetch(base + path, Object.assign({}, opts, { headers: h }));
  }
  async function raw(path, opts) {
    opts = opts || {};
    if (path !== "/v1/me" && path.indexOf("/v1/me?") !== 0) await ready(); // learn the personal Worker first (a no-op once known / signed out)
    await waitForPersonal(path);
    var res = await send(path, opts);
    if (res.status === 401 && getTokens().accessToken) {
      // The token ran out between checks: renew once and try again before giving up.
      if (await ensureFreshToken(true)) res = await send(path, opts);
    }
    return res;
  }
  async function apiRaw(path, opts) { return raw(path, opts); }
  async function api(path, opts) {
    var res = await raw(path, opts);
    var data = await res.json().catch(function () { return {}; });
    if (res.status === 429) { var e429 = new Error(data.message || "Too many requests — slow down a moment."); e429.code = data.error; e429.status = 429; e429.data = data; throw e429; }
    if (!res.ok) { var e = new Error(data.message || data.error || "Request failed (" + res.status + ")"); e.code = data.error; e.status = res.status; e.data = data; throw e; }
    return data;
  }

  // ---- live link (phone as the camera, building with friends): a relay room on a person's own Worker ------------------
  // The only place the page opens a lasting connection. The room is on the person's own Worker, or on the owner's Worker named in an invite
  // (two plain labels, always under workers.dev). No session, key or account detail is put on it: only the room code, a one-time ticket
  // (owner and phone), and for a friend the name they typed and a random mark of this browser tab.
  var SEND_PER_SECOND = 35, SEND_BURST = 80;
  function workerName() { return personalWorkerUrl ? personalWorkerUrl.slice(8, -".workers.dev".length) : null; }
  function openLive(o) {
    var base = o.worker ? safeWorkerUrl("https:" + "//" + o.worker + ".workers.dev") : personalWorkerUrl;
    if (!base) return null;
    var q = "?code=" + encodeURIComponent(o.code);
    ["ticket", "name", "key"].forEach(function (k) { if (o[k]) q += "&" + k + "=" + encodeURIComponent(o[k]); });
    var ws = new root.WebSocket(base.replace(/^https:/, "wss:") + "/v1/owlive/ws" + q);
    var beat = setInterval(function () { if (ws.readyState === 1) ws.send("ping"); }, 30000);
    // The room drops messages that come too fast and in the end closes the connection, so they are paced here, in order, a little under its limit.
    var waiting = [], tokens = SEND_BURST, filled = Date.now(), pump = null;
    function flush() {
      pump = null;
      var now = Date.now();
      tokens = Math.min(SEND_BURST, tokens + ((now - filled) / 1000) * SEND_PER_SECOND);
      filled = now;
      while (waiting.length && tokens >= 1 && ws.readyState === 1) { tokens -= 1; ws.send(waiting.shift()); }
      if (waiting.length && ws.readyState === 1) pump = setTimeout(flush, 50);
    }
    ws.onmessage = function (e) {
      if (typeof e.data !== "string" || e.data === "pong") return;
      var v; try { v = JSON.parse(e.data); } catch (x) { return; }
      o.onMessage(v);
    };
    ws.onclose = function () { clearInterval(beat); if (o.onClose) o.onClose(); };
    return {
      send: function (v) { if (ws.readyState !== 1) return false; waiting.push(JSON.stringify(v)); if (!pump) flush(); return true; },
      close: function () {
        if (ws.readyState === 1) while (waiting.length) ws.send(waiting.shift()); // a last "close the room" must not be left behind
        ws.onclose = null; ws.onmessage = null; clearInterval(beat); clearTimeout(pump); try { ws.close(); } catch (e) {}
      }
    };
  }

  // ---- signing in: the app's sign-in, coming back here ----------------------------------------------------------------
  /** Same rule as safeReturnPath in app/index.html: only a path on this same site, starting with a single "/". */
  function safeReturnPath(v) {
    if (typeof v !== "string" || v.length > 300 || v[0] !== "/" || v[1] === "/" || v[1] === "\\" || /[\u0000-\u001f\u007f\\]/.test(v)) return null;
    try { var u = new URL(v, root.location.origin); if (u.origin !== root.location.origin || u.pathname.slice(0, 2) === "//" || /^\/app(\/|$)/.test(u.pathname)) return null; return u.pathname + u.search + u.hash; } catch (e) { return null; }
  }
  /** Where to send a person to sign in; after signing in the app brings them back to `back` (default: this page). */
  function signInUrl(back) { return "/app/?return=" + encodeURIComponent(safeReturnPath(back) || HOME); }

  SESSION.retry(); // a log out that could not be finished last time

  // renew ahead of time and when the tab comes back to the front (as the app does)
  if (root.document) {
    setInterval(function () { if (getTokens().accessToken && !tokenFresh()) ensureFreshToken(); }, 60000);
    root.document.addEventListener("visibilitychange", function () { if (!root.document.hidden && getTokens().accessToken && !tokenFresh()) ensureFreshToken(); });
  }

  // The account's first letter for the top bar (the e-mail is never shown or sent anywhere by this file).
  function account() { var e = ME && ME.user && ME.user.email ? String(ME.user.email) : ""; var c = e.trim().charAt(0).toUpperCase(); return signedIn() ? { initial: /[A-Z0-9]/.test(c) ? c : "" } : null; }

  root.SyokOpenWorldBridge = { account: account, api: api, apiRaw: apiRaw, isPaid: isPaid, workerUrl: workerUrl, authHeader: authHeader, signedIn: signedIn, signInUrl: signInUrl, ready: ready, safeReturnPath: safeReturnPath, workerName: workerName, openLive: openLive, setGuest: setGuest };
})(typeof window !== "undefined" ? window : globalThis);
