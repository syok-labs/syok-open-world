/* Syok Open World: puts the header every Syok tool shares (/syok-header.js) on the page, on Syok's own site only. A copy of this page that runs
 * anywhere else does not have that file and keeps its own top bar; so does this one when the file cannot be loaded.
 * It draws nothing of its own: the place, the note and what is hidden are read from the page's own top bar, which editor/frame.js keeps
 * drawing (hidden) as before, and the rest is asked from the frame (window.SyokOpenWorldFrame).
 */
(function (root) {
  "use strict";
  var doc = root.document, html = doc.documentElement;
  var src = root.SYOK_HEADER_URL || (/(^|\.)(syok-ai\.com|pages\.dev)$/.test(root.location.hostname) ? "/syok-header.js" : "");
  if (!src) return;
  html.classList.add("syh-wait"); // at once, so the old bar never shows for a moment

  var TIPS = {
    syhPane: "Shows or hides the left pane with every tool.", syhTool: "Lists the other Syok tools to switch to.",
    syhBack: "Goes to the page you were on before.", syhFwd: "Goes forward again after going back.",
    syhTut: "Short lessons and the guided tour of the editor.", syhHelp: "Opens Syok Support and more help.", syhProv: "Shows the AI providers connected to your account."
  };
  var PATH_TIPS = { "menu-account": "Goes back up to the main list.", "menu-tools": "Lists every tool so you can switch pages.", "menu-world": "Opens the world menu: new, open, save and share." };

  var loaded = false, failed = false, handle = null;
  // if the header never arrives, the page's own bar comes back
  function giveUp() { if (!handle) html.classList.remove("syh-wait"); }
  var late = setTimeout(giveUp, 20000);
  var script = doc.createElement("script");
  script.src = src;
  script.onload = function () { loaded = true; mount(); };
  script.onerror = function () { failed = true; clearTimeout(late); giveUp(); };
  doc.head.appendChild(script);
  doc.addEventListener("syok:frame-ready", function () { mount(); });

  var $ = function (id) { return doc.getElementById(id); };
  var menus = []; // for each place in the path after the tool's name: the menu of the page it opens, or ""

  /** The place the page's own bar shows (frame.js, drawCrumb): [{ t, menu }] */
  function places() {
    var out = [], parent = $("crumb-parent"), tool = $("crumb-tool"), world = $("crumb-session"), session = $("crumb-session-text");
    if (!parent.hidden) out.push({ t: parent.textContent, menu: "menu-account" });
    out.push({ t: tool.textContent, menu: tool.disabled ? "" : "menu-tools" });
    if (!world.hidden) out.push({ t: $("world-name").textContent, menu: "menu-world" });
    else if (!session.hidden) out.push({ t: session.textContent, menu: "" });
    return out;
  }
  var note = function () { var n = $("crumb-saved"); return n.hidden ? "" : n.textContent; };

  function mount() {
    var frame = root.SyokOpenWorldFrame;
    if (handle || failed || !loaded || !frame || !root.SyokHeader) return;
    clearTimeout(late);
    handle = root.SyokHeader.mount({
      tool: "world", name: "Open World", theme: "light",
      vars: { bg: "var(--surface)", side: "var(--bg)", tx: "var(--fg)", mu: "var(--muted)", ln: "var(--line)", l2: "var(--line-2)", hv: "var(--hover)", bt: "var(--fg)", btx: "var(--bg)", f: "var(--font-ui)" },
      path: function () {
        var list = places();
        menus = list.map(function (p) { return p.menu; });
        // the click itself is handled by the page's menus, through data-menu (see decorate)
        return list.map(function (p) { return { t: p.t, run: p.menu ? function () {} : undefined }; });
      },
      note: note,
      pane: { open: frame.paneOpen, toggle: frame.togglePane, width: frame.paneWidth },
      bridge: root.SyokOpenWorldBridge,
      busy: frame.busy,
      search: frame.places,
      lessons: [{ label: "Start the guided tour", run: function () { $("tour-help").click(); } }],
      // read each time Help opens, so it offers what the page would offer now
      get help() {
        var out = [];
        if (!$("door-again").hidden) out.push({ label: "About this page", run: function () { $("door-again").click(); } });
        if (!$("topbar-agent").hidden) out.push({ label: "Connect your agent", run: function () { frame.navigate("settings", "advanced"); } });
        return out;
      }
    });
    html.classList.add("syh-on");
    html.classList.remove("syh-wait");
    decorate();
    new MutationObserver(decorate).observe($("syhPath"), { childList: true });
    follow();
  }

  /** The description of each header control, and which menu of the page each part of the path opens. */
  function decorate() {
    Object.keys(TIPS).forEach(function (id) { $(id).setAttribute("data-tip", TIPS[id]); });
    $("syhFind").removeAttribute("title"); // the bubble would lie over the list of results
    var parts = [].filter.call($("syhPath").children, function (n) { return n.tagName !== "I"; });
    parts.forEach(function (n, i) {
      var menu = menus[i - 1]; // the first part is the tool's name, which the header adds itself
      if (!menu || n.tagName !== "BUTTON") return;
      n.setAttribute("data-menu", menu); n.setAttribute("data-tip", PATH_TIPS[menu]);
      n.setAttribute("aria-haspopup", "true"); n.setAttribute("aria-expanded", "false");
    });
  }

  /** Draws the header again when the place, the note or the pane changes. */
  function follow() {
    var seen = "";
    var look = function () {
      var now = JSON.stringify([places(), note(), root.SyokOpenWorldFrame.paneOpen(), root.SyokOpenWorldFrame.paneWidth()]);
      if (now !== seen) { seen = now; handle.refresh(); }
    };
    var watch = new MutationObserver(look);
    watch.observe(doc.querySelector("header.top"), { subtree: true, childList: true, characterData: true, attributes: true });
    watch.observe(html, { attributes: true, attributeFilter: ["data-sidebar", "data-sidebar-open"] });
    look();
  }
})(window);
