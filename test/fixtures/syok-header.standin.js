/* A stand-in for /syok-header.js, the header shared by every Syok tool. That file lives on syok-ai.com and not in this repository, so the browser
 * test of our adapter (test/e2e/header.mjs) serves this one in its place. It does what SyokHeader.mount promises and nothing more: the same ids,
 * the place as buttons, one pop-up with an x, and a search box over what search() gives. It is never shipped.
 */
(function (root) {
  "use strict";
  var doc = root.document;
  function el(tag, props) { var n = doc.createElement(tag); for (var k in props) n[k] = props[k]; return n; }
  function mount(o) {
    var css = el("style", { textContent: "#syh{position:fixed;left:0;right:0;top:0;height:52px;z-index:900;display:flex;gap:6px;align-items:center;background:#fff;border-bottom:1px solid #ddd;font:14px sans-serif}#syh button{padding:4px 6px;white-space:nowrap}#syhPath{display:flex;gap:4px;overflow:hidden;flex:1;min-width:0;white-space:nowrap}#syhFind{width:110px}#syhFindList{position:absolute;right:8px;top:52px;background:#fff;border:1px solid #ddd;max-height:60vh;overflow:auto}#syhFindList button{display:block}#syhDlg{position:fixed;inset:0;z-index:2147480000;display:grid;place-items:center;background:rgba(0,0,0,.4)}#syhDlg>div{background:#fff;padding:12px;min-width:240px}@media (max-width:640px){#syhPath,#syhNote,#syhFwd{display:none}#syh{gap:1px}#syhFind{width:40px}}" });
    doc.head.appendChild(css);
    var bar = el("header", { id: "syh" });
    bar.innerHTML = '<button type="button" id="syhPane">Pane</button><button type="button" id="syhTool">' + o.name + '</button><button type="button" id="syhBack">&lt;</button><button type="button" id="syhFwd">&gt;</button><nav id="syhPath"></nav><span id="syhNote"></span><input id="syhFind" type="search" title="Ctrl K" aria-label="Search Syok"><div id="syhFindList" hidden></div><button type="button" id="syhTut">Tutorial</button><button type="button" id="syhHelp">Help</button><button type="button" id="syhProv">Providers</button>';
    doc.body.insertBefore(bar, doc.body.firstChild);
    var $ = function (id) { return doc.getElementById(id); };
    function close() { var d = $("syhDlg"); if (d) d.remove(); }
    function popup(title, buttons) {
      close();
      var box = el("div", { id: "syhDlg" }), inner = el("div");
      inner.appendChild(el("h2", { textContent: title }));
      inner.appendChild(el("button", { type: "button", className: "syh-x", textContent: "x", onclick: close }));
      buttons.forEach(function (b) { inner.appendChild(el("button", { type: "button", textContent: b.label, onclick: function () { close(); b.run(); } })); });
      box.appendChild(inner); doc.body.appendChild(box);
    }
    function refresh() {
      var list = [{ t: o.name }].concat(o.path()), path = $("syhPath"); path.innerHTML = "";
      list.forEach(function (x, i) {
        if (i) path.appendChild(el("i", { textContent: "/" }));
        var n = el(x.run ? "button" : "span", { textContent: x.t, title: x.t });
        if (x.run) { n.type = "button"; n.addEventListener("click", function () { x.run(n); }); }
        path.appendChild(n);
      });
      $("syhNote").textContent = o.note();
      $("syhPane").setAttribute("aria-expanded", String(!!o.pane.open()));
    }
    $("syhPane").addEventListener("click", function () { o.pane.toggle(); refresh(); });
    $("syhBack").addEventListener("click", function () { root.history.back(); });
    $("syhFwd").addEventListener("click", function () { root.history.forward(); });
    $("syhTut").addEventListener("click", function () { popup("Tutorial", o.lessons); });
    $("syhHelp").addEventListener("click", function () { popup("Help", o.help); });
    $("syhProv").addEventListener("click", function () { popup("Your connected providers", []); });
    $("syhFind").addEventListener("input", function () {
      var q = this.value.toLowerCase(), box = $("syhFindList"); box.innerHTML = ""; box.hidden = !q;
      o.search().filter(function (x) { return x.t.toLowerCase().indexOf(q) >= 0; }).slice(0, 12).forEach(function (x) {
        box.appendChild(el("button", { type: "button", textContent: x.t + " | " + x.s, onclick: function () { box.hidden = true; $("syhFind").value = ""; x.run(); } }));
      });
    });
    root.addEventListener("hashchange", refresh);
    refresh();
    root.__syh = o; // the test asks the options directly (busy, width)
    return { refresh: refresh };
  }
  root.SyokHeader = { mount: mount };
})(window);
