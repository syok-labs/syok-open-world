// e2e for the app frame: the sidebar, the top bar with its breadcrumb, the hash routes, the menus, the Outline and Inspector panels and Fly mode.
// Headless Chrome, software GL, no network beyond this site. The page harness already fails on any console error, failed request or non-2xx answer.
import path from "node:path";
import { main, OUT } from "./page.mjs";

const attr = (page, sel, name) => page.getAttribute(sel, name);
const text = async (page, sel) => (await page.locator(sel).innerText()).replace(/\s+/g, " ").trim();
const route = (page) => page.evaluate(() => document.documentElement.dataset.route);
const openRoutes = (page) => page.$$eval("#app-main > .route", (n) => n.filter((s) => !s.hidden).map((s) => s.dataset.route));
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth);
const camera = (page) => page.evaluate(() => (document.querySelector("#viewport canvas").dataset.camera || "").split(",").map(Number));
const frames = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
const outside = (assert, responses, url) => { const origin = new URL(url).origin; for (const r of responses) assert.ok(r.url.startsWith(origin) || /^(data|blob):/.test(r.url), "request outside the page's own server: " + r.url); };
const shown = (page, sel) => page.evaluate((s) => { const n = document.querySelector(s); return !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== "hidden"; }, sel);
const fresh = async (page, size) => { // a returning visitor to the site with nothing stored, on the Scene Builder with its start card closed
  if (size) await page.setViewportSize(size);
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("syok-open-world:entered", "1"); sessionStorage.clear(); history.replaceState(null, "", location.pathname); });
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector("html[data-door-ready=true]");
  await page.waitForSelector("#viewport canvas", { state: "attached" });
  if (await page.evaluate(() => document.documentElement.dataset.doorOpen === "true")) await page.locator("#door-skip").click();
};

const TOOL_PAGES = [["view-maker", "View Maker"], ["layout-builder", "Layout Builder"], ["picture-maker", "Picture Maker"], ["lighting", "Lighting"], ["scene-builder", "Scene Builder"], ["mesh-maker", "Mesh Maker"], ["splat-viewer", "Splat Viewer"], ["film-editor", "Film Editor"]];
const WORK_PAGES = [["library", "Library"], ["templates", "Templates"], ["activity", "Activity"]]; // updated: the Templates page
const DEV = [["quickstart", "Quickstart"], ["docs", "Docs"], ["api-keys", "API keys"], ["operations", "Operations"], ["playground", "Playground"]];

// The start card of each tool page and every floating group that is on its canvas, in window coordinates.
const cardAndFloats = (page, id) => page.evaluate((r) => {
  const root = document.getElementById("route-" + r), card = root.querySelector(".front-door, .vm-card:not([hidden]), .lt-card");
  const box = (n) => { const q = n.getBoundingClientRect(); return { id: n.id || n.getAttribute("class"), left: q.left, top: q.top, right: q.right, bottom: q.bottom, width: q.width, height: q.height }; };
  const floats = [...root.querySelectorAll(".fl, .lt-fl, .export-btn, .share-btn, .vm-float, .lt-export")].filter((n) => n.getClientRects().length && getComputedStyle(n).visibility !== "hidden" && !card.contains(n)).map(box);
  return { card: box(card), floats, canvas: box(root), set: card.getAttribute("style") || "" };
}, id);
const CARD_ROUTES = [["scene-builder", ".front-door"], ["view-maker", ".vm-card"], ["lighting", ".lt-card"]];
const openCard = async (page, id, sel) => {
  await page.evaluate((r) => { location.hash = "#/" + r; }, id);
  await page.waitForFunction((r) => document.documentElement.dataset.route === r, id);
  if (id === "scene-builder") await page.evaluate(() => document.dispatchEvent(new CustomEvent("syok:show-start")));
  await page.locator(`#route-${id} ${sel}`).first().waitFor({ state: "visible" });
  await frames(page); await frames(page);
};

const steps = [
  { name: "the start cards keep clear of the floating tools at 1211x908, 1366x768, 1920x1080 and narrower, stay centred when there is room, and are left alone on a phone", async run({ page, assert }) {
    await fresh(page, { width: 1920, height: 1080 });
    for (const size of [[1920, 1080], [1366, 768], [1211, 908], [960, 700], [760, 800], [1920, 1080], [390, 844]]) {
      await page.setViewportSize({ width: size[0], height: size[1] });
      for (const [id, sel] of CARD_ROUTES) {
        const at = `${id} at ${size.join("x")}`;
        await openCard(page, id, sel);
        const { card, floats, canvas, set } = await cardAndFloats(page, id);
        if (size[0] === 390) { assert.equal(set, "", `${at}: nothing is set on a phone`); continue; }
        assert.ok(floats.length > 0, `${at}: there are floating groups to keep clear of`);
        const under = floats.filter((f) => card.left < f.right && card.right > f.left && card.top < f.bottom && card.bottom > f.top).map((f) => f.id);
        assert.deepEqual(under, [], `${at}: the card ${JSON.stringify(card)} lies under or over a floating group`);
        assert.ok(card.left >= canvas.left && card.right <= canvas.right + 0.5 && card.top >= canvas.top && card.bottom <= canvas.bottom + 0.5, `${at}: the card is inside the canvas`);
        assert.ok(card.width >= 200, `${at}: still wide enough to read (${card.width})`);
        if (size[0] === 1920) {
          assert.equal(set, "", `${at}: with room to spare nothing is set on the card`);
          assert.ok(Math.abs((card.left + card.right) - (canvas.left + canvas.right)) <= 2, `${at}: centred`);
          assert.ok(Math.abs(card.width - (id === "view-maker" ? 680 : 640)) < 1, `${at}: full width ${card.width}`);
        }
        if (size[0] === 1211 || size[0] === 1366) await page.screenshot({ path: path.join(OUT, `frame-card-${id}-${size[0]}.png`) });
      }
    }
  } },
  { name: "the step pills touch no other floating control from 701x800 to 1920x1080, and the narrow-desktop start card is not a cramped column", async run({ page, assert }) {
    const sizes = [[701, 800], [760, 800], [900, 800], [1211, 908], [1366, 768], [1920, 1080]];
    const look = (id, pill) => page.evaluate(([r, sel]) => {
      const root = document.getElementById("route-" + r), own = root.querySelector(sel), canvas = root.getBoundingClientRect();
      const box = (n) => { const q = n.getBoundingClientRect(); return { id: n.id || n.getAttribute("class"), left: q.left, top: q.top, right: q.right, bottom: q.bottom, width: q.width }; };
      const seen = (n) => n.getClientRects().length > 0 && getComputedStyle(n).visibility !== "hidden";
      const all = root.querySelectorAll(".fl, .export-btn, .share-btn, .side-panel, .front-door, .lb-fl, .lb-topright, .sv-left, .sv-right, .sv-float");
      return { pill: box(own), canvas: box(root), set: own.getAttribute("style") || "", short: own.hasAttribute("data-compact"), others: [...all].filter((n) => n !== own && !own.contains(n) && seen(n)).map(box) };
    }, [id, pill]);
    const clear = async (id, pill, at) => {
      await frames(page); await frames(page); await frames(page);
      const m = await look(id, pill), p = m.pill;
      const hit = m.others.filter((f) => p.left < f.right && p.right > f.left && p.top < f.bottom && p.bottom > f.top).map((f) => f.id);
      assert.deepEqual(hit, [], `${at}: the pill ${JSON.stringify(p)} lies over ${JSON.stringify(m.others.filter((f) => hit.includes(f.id)))}`);
      assert.ok(p.left >= m.canvas.left && p.right <= m.canvas.right && p.top >= m.canvas.top, `${at}: the pill is inside the canvas`);
      return m;
    };
    await fresh(page, { width: 1920, height: 1080 });
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      const size = `${width}x${height}`;
      await openCard(page, "scene-builder", ".front-door");
      await clear("scene-builder", "#steps", `scene-builder with its start card at ${size}`);
      const card = await page.locator("#front-door").boundingBox();
      if (width <= 760) assert.ok(card.width >= 320, `${size}: the start card is ${card.width} wide`);
      await page.screenshot({ path: path.join(OUT, `frame-pill-start-${width}.png`) });
      await page.locator("#door-skip").click();
      const m = await clear("scene-builder", "#steps", `scene-builder at ${size}`);
      if (width >= 1211) { assert.equal(m.set, "", `${size}: with room nothing is set on the pill`); assert.equal(m.short, false); assert.ok(Math.abs(m.pill.left + m.pill.right - m.canvas.left - m.canvas.right) <= 2, `${size}: centred`); }
      assert.equal(await shown(page, "#undo"), true, `${size}: the tools are back once the card is closed`);
      await page.screenshot({ path: path.join(OUT, `frame-pill-scene-${width}.png`) });
      await page.locator('#steps .step[data-step="shoot"]').click();
      await clear("scene-builder", "#steps", `scene-builder with a section open at ${size}`);
      assert.equal(await page.locator('#steps .step[data-step="shoot"]').innerText().then((t) => /Shoot/.test(t)), true, `${size}: the current step keeps its words`);
      await page.locator('#steps .step[data-step="film"]').click();
      await page.locator("#side-close").click();
      for (const [id, pill] of [["layout-builder", ".lb-pill"], ["splat-viewer", ".sv-pill"]]) {
        await page.evaluate((r) => { location.hash = "#/" + r; }, id);
        await page.waitForFunction((r) => document.documentElement.dataset.route === r, id);
        await page.locator(`#route-${id} ${pill}`).waitFor({ state: "visible" });
        const got = await clear(id, pill, `${id} at ${size}`);
        if (width >= 1366) assert.equal(got.set, "", `${id} at ${size}: with room nothing is set on the pill`);
      }
      await page.evaluate(() => { location.hash = "#/layout-builder"; });
      await page.locator("#lb-step-picture").click();
      await clear("layout-builder", ".lb-pill", `layout-builder, Picture step, at ${size}`);
      await clear("layout-builder", ".lb-picbar", `layout-builder, the picture bar, at ${size}`);
      await page.locator("#lb-step-layout").click();
    }
  } },
  { name: "every route opens from the sidebar and the breadcrumb names it", async run({ page, assert }) {
    await fresh(page, { width: 1536, height: 864 });
    assert.equal(await route(page), "scene-builder", "the default route");
    assert.deepEqual(await page.$$eval("#sidebar nav[aria-label=Tools] a .lbl", (n) => n.map((s) => s.textContent)), TOOL_PAGES.map((t) => t[1]), "tools in order");
    for (const [id, label] of [...TOOL_PAGES, ...WORK_PAGES]) {
      await page.locator(`#sidebar a.nav-it[data-route="${id}"]`).click();
      await page.waitForFunction((r) => document.documentElement.dataset.route === r, id);
      assert.deepEqual(await openRoutes(page), [id], `${id}: only its page shows`);
      assert.equal(await text(page, "#crumb-tool"), label, `${id}: breadcrumb`);
      assert.equal(await attr(page, `#sidebar a.nav-it[data-route="${id}"]`, "aria-current"), "page", `${id}: highlighted`);
      assert.equal(await page.locator("#sidebar a.nav-it[aria-current=page]").count(), 1);
      const tool = TOOL_PAGES.some((t) => t[0] === id);
      assert.equal(await shown(page, "#top-tutorial"), tool, `${id}: Tutorial only on tool pages`);
      assert.equal(await shown(page, "#act-share"), id === "scene-builder", `${id}: Share sits beside Export, where there is a world open`);
      assert.equal(await shown(page, "#act-help"), true, `${id}: Help everywhere`);
      assert.equal(await shown(page, "#topbar-agent"), id === "layout-builder", `${id}: Connect your agent only on Layout Builder`);
      if (id === "layout-builder") assert.equal(await text(page, "#crumb-session-text"), "Unsaved scene");
      else if (id === "film-editor") assert.equal(await text(page, "#crumb-session-text"), "My film");
      else if (tool && id !== "scene-builder") assert.equal(await text(page, "#crumb-session-text"), "Untitled session");
      if (id === "layout-builder") {
        assert.equal(await attr(page, "#topbar-agent", "href"), "#/settings/advanced");
        const x = (s) => page.$eval(s, (n) => n.getBoundingClientRect().x);
        assert.ok(await x("#topbar-agent") < await x("#top-tutorial"), "left of Tutorial");
        await page.locator("#topbar-agent").click();
        await page.waitForFunction(() => document.documentElement.dataset.route === "settings" && document.getElementById("adv-box").open);
      }
    }
    await page.locator("#side-account").click();
    await page.locator('#menu-account a[href="#/settings"]').click();
    await page.waitForFunction(() => document.documentElement.dataset.route === "settings");
    assert.match(await text(page, ".crumbs"), /Personal workspace ?\/ ?Settings/);
    /* updated: the Settings page is now split into sections (#/settings/<section>, Profile first), so the settings panel shows under Advanced settings and not on the first view */
    assert.equal(await shown(page, "#settings-wrap"), false);
    await page.locator('#route-settings a[data-section="advanced"]').click();
    await page.waitForSelector("#settings-wrap", { state: "visible" });
    assert.equal(await shown(page, "#settings-wrap"), true);
    assert.equal(await shown(page, "#library-panel"), false);
    await page.evaluate(() => { location.hash = "#/no-such-page"; });
    await page.waitForFunction(() => document.documentElement.dataset.route === "scene-builder");
  } },
  { name: "the tool name in the breadcrumb opens the list of tools", async run({ page, assert }) {
    await page.locator("#crumb-tool").click();
    assert.deepEqual(await page.$$eval("#menu-tools a span", (n) => n.map((s) => s.textContent)), TOOL_PAGES.map((t) => t[1]));
    await page.locator('#menu-tools a[href="#/lighting"]').click();
    await page.waitForFunction(() => document.documentElement.dataset.route === "lighting");
    assert.equal(await page.locator('#menu-tools[data-open="true"]').count(), 0, "the menu closes after a choice");
  } },
  { name: "the Developer switch shows its own list and Studio goes back to the last page", async run({ page, assert }) {
    await page.locator("#mode-developer").click();
    await page.waitForFunction(() => document.documentElement.dataset.route === "developer");
    assert.equal(await attr(page, "#mode-developer", "aria-pressed"), "true");
    assert.equal(await shown(page, "#side-studio"), false);
    assert.deepEqual(await page.$$eval("#side-developer a .lbl", (n) => n.map((s) => s.textContent)), DEV.map((d) => d[1]));
    for (const [sub, label] of DEV) {
      await page.locator(`#side-developer a[data-sub="${sub}"]`).click();
      await page.waitForFunction((l) => document.getElementById("crumb-tool").textContent === l, label);
      assert.equal(await page.evaluate(() => location.hash), `#/developer/${sub}`);
      assert.equal(await text(page, "#crumb-tool"), label);
    }
    await page.locator("#mode-studio").click();
    await page.waitForFunction(() => document.documentElement.dataset.route === "lighting");
    assert.equal(await shown(page, "#side-developer"), false);
  } },
  { name: "hiding the left pane removes it completely, the page takes its width, and the choice stays after a reload", async run({ page, assert }) {
    await page.evaluate(() => { location.hash = "#/scene-builder"; });
    await page.waitForFunction(() => document.documentElement.dataset.route === "scene-builder");
    const width = () => page.$eval("#sidebar", (n) => Math.round(n.getBoundingClientRect().width));
    const room = () => page.$eval("#editor", (n) => { const r = n.getBoundingClientRect(); return [Math.round(r.left), Math.round(innerWidth - r.right)]; });
    assert.equal(await width(), 260);
    assert.equal(await page.locator("#sidebar .logo").count(), 0, "no logo in the left pane");
    assert.deepEqual(await room(), [260, 12]);
    await page.locator("#side-toggle").click();
    await page.waitForSelector("#sidebar", { state: "hidden" });
    assert.equal(await width(), 0, "no strip of icons is left");
    assert.deepEqual(await room(), [12, 12], "the page takes the full width");
    assert.equal(await attr(page, "#side-toggle", "aria-expanded"), "false");
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector('html[data-sidebar="collapsed"]');
    await page.waitForSelector("html[data-door-ready=true]");
    assert.equal(await shown(page, "#sidebar"), false, "still hidden after a reload");
    assert.equal(await width(), 0);
    assert.equal(await noSideScroll(page), true);
    await page.screenshot({ path: path.join(OUT, "frame-collapsed.png") });
    await page.locator("#side-toggle").click();
    await page.waitForFunction(() => Math.round(document.getElementById("sidebar").getBoundingClientRect().width) === 260);
    assert.equal(await attr(page, "#side-toggle", "aria-expanded"), "true");
  } },
  // Seen on the owner's computer: after the window was made wide and short the picture kept its old shape, taller than its frame, and was cut off.
  { name: "the 3D view fills its frame whatever shape the window takes, and when the sidebar collapses", async run({ page, assert }) {
    const before = page.viewportSize();
    const fit = () => page.evaluate(() => {
      const box = (n) => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); };
      const c = document.querySelector("#viewport canvas");
      return { frame: box(document.getElementById("editor")), view: box(document.getElementById("viewport")), canvas: box(c), drawn: [c.width, c.height] };
    });
    const check = async (what) => {
      await frames(page); await frames(page);
      const f = await fit(), note = what + ": " + JSON.stringify(f);
      assert.ok(Math.abs(f.view[2] - f.frame[2]) <= 2 && Math.abs(f.view[3] - f.frame[3]) <= 2, "the view is as wide and as tall as its frame, " + note);
      assert.deepEqual(f.canvas, f.view, "the picture covers the view, " + note);
      assert.ok(Math.abs(f.drawn[0] / f.drawn[1] - f.view[2] / f.view[3]) < 0.02, "the picture is drawn in the view's shape, not stretched, " + note);
    };
    await fresh(page, { width: 1000, height: 820 });
    await check("at the start");
    for (const [what, size] of [["wide and short", { width: 1280, height: 546 }], ["narrow and tall", { width: 820, height: 900 }], ["wide again", { width: 1280, height: 800 }]]) {
      await page.setViewportSize(size);
      await check(what);
    }
    await page.locator("#side-toggle").click();
    await page.waitForSelector("#sidebar", { state: "hidden" });
    await check("sidebar hidden");
    await page.locator("#side-toggle").click();
    await page.waitForFunction(() => Math.round(document.getElementById("sidebar").getBoundingClientRect().width) === 260);
    await check("sidebar open again");
    if (before) await page.setViewportSize(before);
  } },
  // Seen on the owner's computer: in a 664x283 window the floating bars lay over one another and over almost all of the picture.
  { name: "in a very short window no two controls overlap, a clear part of the world shows, the folded buttons and the words box still work; 600 px tall is not folded", async run({ page, assert }) {
    const before = page.viewportSize();
    const measure = () => page.evaluate(() => {
      const seen = (n) => n.getClientRects().length > 0 && getComputedStyle(n).visibility !== "hidden";
      const box = (n) => { const r = n.getBoundingClientRect(); return { id: n.id || n.getAttribute("class"), left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
      return { view: box(document.getElementById("viewport")), bars: [...document.querySelectorAll("#editor .fl, #act-export, #act-share, #status-card, #nl-form, #editor .float-panel")].filter(seen).map(box) };
    });
    const overlaps = (bars) => bars.flatMap((a, i) => bars.slice(i + 1).filter((b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5).map((b) => `${a.id} over ${b.id}`));
    // the largest rectangle of the view that holds its middle and that no bar touches, as a share of the view (its sides lie on the sides of bars or of the view)
    const clearShare = ({ view, bars }) => {
      const xs = [view.left, view.right, ...bars.flatMap((b) => [b.left, b.right])].filter((x) => x >= view.left && x <= view.right);
      const ys = [view.top, view.bottom, ...bars.flatMap((b) => [b.top, b.bottom])].filter((y) => y >= view.top && y <= view.bottom);
      const mx = (view.left + view.right) / 2, my = (view.top + view.bottom) / 2;
      let best = 0;
      for (const l of xs) for (const r of xs) for (const t of ys) for (const b of ys) {
        if (l > mx || r < mx || t > my || b < my || (r - l) * (b - t) <= best) continue;
        if (!bars.some((o) => o.left < r && o.right > l && o.top < b && o.bottom > t)) best = (r - l) * (b - t);
      }
      return best / ((view.right - view.left) * (view.bottom - view.top));
    };
    const FOLDED = ["#act-share", "#view-settings", "#view-nav", "#view-gizmo", "#view-original", "#view-icons", "#view-walkmap", "#view-play", "#toggle-rail", "#toggle-outline", "#toggle-side", "#toggle-inspector"];
    try { for (const [width, height, least] of [[664, 283, 0.3], [667, 375, 0.4], [844, 390, 0.4], [1000, 420, 0.4], [1280, 500, 0.4]]) {
      const at = `${width}x${height}`;
      await fresh(page, { width, height });
      await frames(page); await frames(page); await frames(page);
      const m = await measure();
      assert.deepEqual(overlaps(m.bars), [], `${at}: no two controls overlap, ${JSON.stringify(m.bars)}`);
      const share = clearShare(m);
      assert.ok(share >= least, `${at}: ${(share * 100).toFixed(0)} percent of the view is clear around its middle, wanted ${least * 100}`);
      assert.equal(await noSideScroll(page), true, `${at}: no sideways scroll`);
      // every folded switch is one press away, and each can really be pressed there
      await page.locator("#short-more-btn").click();
      const hidden = await page.evaluate((list) => list.filter((s) => { const n = document.querySelector(s), r = n.getBoundingClientRect(); return !r.width || !n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }), FOLDED);
      assert.deepEqual(hidden, [], `${at}: the folded switches`);
      await page.keyboard.press("Escape");
      assert.equal(await shown(page, "#view-menu"), false, `${at}: Escape folds them away again`);
      await page.locator("#nl-input").click();
      await page.keyboard.type("add a lighthouse on the left");
      const typing = await page.evaluate(() => ["#nl-input", "#nl-build"].filter((s) => { const n = document.querySelector(s), r = n.getBoundingClientRect(); return r.width < 100 && s === "#nl-input" || r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight || !n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }));
      assert.deepEqual(typing, [], `${at}: the words box and Build are fully in sight while typing`);
      await page.evaluate(() => document.activeElement.blur()); // as a tap on the view does: the message is back beside the box
      await page.locator("#status-card").click();
      const open = await measure();
      assert.deepEqual(overlaps(open.bars), [], `${at}: the opened message covers no control`);
      assert.equal(await page.evaluate(() => { const n = document.querySelector("#status"); return n.scrollWidth <= n.clientWidth + 1; }), true, `${at}: the opened message is whole`);
    }
    await fresh(page, { width: 1280, height: 600 });
    for (const [sel, want] of [["#short-more", false], ["#view-menu", true], ["#toggle-rail", true], ["#toggle-inspector", true]]) assert.equal(await shown(page, sel), want, `600 px tall: ${sel}`);
    assert.equal(await attr(page, "#status-card", "tabindex"), null, "600 px tall: the message is left as it was");
    } finally { if (before) await page.setViewportSize(before); } // a failure here must not leave the later steps in a short window
  } },
  { name: "the account menu: not signed in, links, motion switch remembered, no theme switch", async run({ page, assert }) {
    await fresh(page);
    await page.locator("#side-account").click();
    const m = await page.$eval("#menu-account", (n) => { const r = n.getBoundingClientRect(); return { h: r.height, need: n.scrollHeight, top: r.top, bottom: r.bottom }; });
    assert.ok(m.h <= m.need + 3 && m.top >= 0 && m.bottom <= (await page.evaluate(() => innerHeight)), "the menu is only as tall as its items: " + JSON.stringify(m));
    assert.equal(await text(page, "#acct-who"), "Not signed in");
    assert.equal(await text(page, "#key-state"), "Not signed in");
    for (const want of ["Personal workspace", "Usage", "Billing", "Settings", "Pause motion", "System status"]) assert.ok((await text(page, "#menu-account")).includes(want), want);
    assert.equal(await page.locator("#menu-account button[disabled]").count(), 0);   // updated: System status is built now
    await page.locator("#acct-motion").click();
    assert.equal(await attr(page, "html", "data-reduce-motion"), "true");
    assert.equal(await text(page, "#acct-motion"), "Play motion");
    await page.keyboard.press("Escape");
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector('html[data-reduce-motion="true"]');
    await page.locator("#side-account").click();
    await page.locator("#acct-motion").click();
    assert.equal(await attr(page, "html", "data-reduce-motion"), null);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#theme-toggle").count(), 0, "no theme switch");
    assert.equal(await page.locator("button, a", { hasText: /dark (mode|theme)|light (mode|theme)/i }).count(), 0);
  } },
  { name: "the world menu and the export menu hold their items", async run({ page, assert }) {
    await fresh(page);
    await page.locator("#crumb-session").click();
    const world = await text(page, "#menu-world");
    for (const want of ["New world", "Start from a template", "Browse all worlds", "Open saved world", "Current world", "Save world", "Versions", "Share", "Recent worlds"]) assert.ok(world.toLowerCase().includes(want.toLowerCase()), want);
    assert.match(world, /Not saved yet\. Press Save world/);
    await page.locator("#world-template-toggle").click();
    assert.equal(await shown(page, "#template"), true);
    assert.equal(await shown(page, "#start-template"), true);
    await page.locator("#save").click();
    await page.waitForFunction(() => document.getElementById("crumb-saved").textContent === "Saved in this browser");
    await page.locator("#side-worlds").click();
    await page.waitForSelector("#menu-recent [data-recent]");
    await page.locator("#menu-world-new").click();
    assert.equal(await shown(page, "#door-title"), true, "New world shows the start card");
    await page.locator("#door-skip").click();
    await page.locator("#act-export").click();
    assert.deepEqual(await page.$$eval("#menu-export button.mi", (n) => n.map((b) => (b.querySelector("span")?.textContent ?? b.textContent).trim())), ["3D model (GLB)", "Level file", "Godot project", "Model with far copies", "Film timeline (FCPXML)", "Photo picture"]);   // updated: the export menu also offers a model with lighter far copies, and Photo picture
    assert.equal(await page.isEnabled("#export-fcpxml"), false, "no film timeline before there is a shoot");
    const dl = page.waitForEvent("download");
    await page.locator("#export").click();
    assert.match((await dl).suggestedFilename(), /\.glb$/);
  } },
  { name: "the view menu has seven items in order and each does its work", async run({ page, assert }) {
    await fresh(page);
    // updated: the Walking map switch is the sixth item (walking.mjs checks its work); a new control takes no title, so its words are read
    assert.deepEqual(await page.$$eval("#view-menu button", (n) => n.map((b) => b.title)), ["Viewport settings", "Navigation", "Gizmo", "Show original", "Hide light icons", "", ""]);
    // updated: Play is the seventh item (play.mjs checks its work)
    assert.equal(await page.evaluate(() => document.querySelector("#view-walkmap").textContent.trim()), "Walking map");
    assert.equal(await page.evaluate(() => document.querySelector("#view-menu button:last-child").textContent.trim()), "Play");
    for (const [id, word] of [["view-original", "original"], ["view-icons", "noicons"]]) {
      await page.locator("#" + id).click(); await frames(page);
      assert.equal(await attr(page, "#" + id, "aria-pressed"), "true");
      await page.waitForFunction((w) => document.querySelector("#viewport canvas").dataset.view.split(" ").includes(w), word);
      await page.locator("#" + id).click();
      await page.waitForFunction((w) => !document.querySelector("#viewport canvas").dataset.view.split(" ").includes(w), word);
    }
    await page.locator("#view-settings").click();
    await page.locator("#view-grid").check();
    await page.waitForFunction(() => document.querySelector("#viewport canvas").dataset.view.includes("grid"));
    await page.locator("#view-fov").fill("70");
    assert.equal(await text(page, "#view-fov-out"), "70");
    await page.locator("#view-grid").uncheck();
    await page.waitForFunction(() => !document.querySelector("#viewport canvas").dataset.view.includes("grid"));
    await page.keyboard.press("Escape");
  } },
  { name: "the Outline lists the items and selects one, and the Inspector moves it as one undo step", async run({ page, assert }) {
    await fresh(page);
    await page.locator("#toggle-outline").click();
    assert.equal(await shown(page, "#outline"), true);
    const count = await page.locator("#outline-list button").count();
    assert.ok(count > 1, "items listed: " + count);
    await page.locator("#toggle-inspector").click();
    assert.match(await text(page, "#inspector-sub"), /Nothing selected/);
    const first = page.locator("#outline-list button").first();
    const name = (await first.innerText()).trim();
    await first.click();
    assert.equal(await attr(page, "#outline-list button >> nth=0", "aria-current"), "true");
    assert.equal(await text(page, "#inspector-title"), name);
    assert.equal(await page.isEnabled("#insp-duplicate"), true);   // updated: Duplicate is built, so it is on for the selected thing (deadcontrols.mjs presses it)
    assert.equal(await page.isEnabled("#undo"), false);
    const before = await page.inputValue("#pos-x"), next = String(Number(before) + 3);
    await page.locator("#pos-x").fill(next); await page.locator("#pos-x").press("Enter");
    await page.waitForFunction(() => !document.getElementById("undo").disabled);
    assert.equal(await page.inputValue("#pos-x"), next);
    await page.screenshot({ path: path.join(OUT, "frame-inspector.png") });
    await page.locator("#undo").click();
    assert.equal(await page.inputValue("#pos-x"), before, "one undo takes the whole move back");
    assert.equal(await page.isEnabled("#undo"), false, "and there was only that one step");
    await page.locator("#insp-delete").click();
    assert.equal(await page.locator("#outline-list button").count(), count - 1);
    await page.locator("#undo").click();
    assert.equal(await page.locator("#outline-list button").count(), count);
  } },
  { name: "the Gizmo moves the selected object by dragging, as one undo step", async run({ page, assert }) {
    await fresh(page);
    await page.locator("#toggle-outline").click();
    await page.locator("#outline-list button").first().click();
    await page.locator("#view-gizmo").click();
    await page.waitForFunction(() => !!document.querySelector("#viewport canvas").dataset.gizmoAt);
    await page.locator("#toggle-outline").click();
    await page.locator("#toggle-inspector").click();
    const before = [await page.inputValue("#pos-x"), await page.inputValue("#pos-z")];
    await frames(page);
    const at = (await page.getAttribute("#viewport canvas", "data-gizmo-at")).split(",").map(Number), box = await page.locator("#viewport canvas").boundingBox();
    const cam = await camera(page), x = box.x + at[0], y = box.y + at[1];
    await page.mouse.move(x, y); await frames(page); await page.mouse.down(); await page.mouse.move(x + 70, y + 30, { steps: 4 }); await page.mouse.up();
    await page.waitForFunction(() => !document.getElementById("undo").disabled);
    assert.notDeepEqual([await page.inputValue("#pos-x"), await page.inputValue("#pos-z")], before, "the object moved");
    assert.deepEqual(await camera(page), cam, "the drag did not also turn the view");
    await page.locator("#undo").click();
    assert.deepEqual([await page.inputValue("#pos-x"), await page.inputValue("#pos-z")], before);
    assert.equal(await page.isEnabled("#undo"), false, "one drag, one step");
  } },
  { name: "Fly mode moves the camera with W, and not while typing", async run({ page, assert }) {
    await fresh(page);
    await page.locator("#view-nav").click();
    await page.locator("#nav-fly").check();
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector("#viewport canvas").dataset.nav === "fly");
    await page.evaluate(() => document.activeElement?.blur()); await frames(page);
    const start = await camera(page);
    await page.keyboard.down("w");
    await page.waitForFunction((s) => document.querySelector("#viewport canvas").dataset.camera !== s, start.join(","));
    await page.keyboard.up("w");
    await frames(page);
    const after = await camera(page);
    assert.ok(Math.hypot(...after.map((v, i) => v - start[i])) > 0.01, `moved: ${start} to ${after}`);
    await page.locator("#nl-input").click();
    await page.keyboard.down("w"); await page.waitForTimeout(300); await page.keyboard.up("w"); await frames(page);
    assert.deepEqual(await camera(page), after, "typing a w does not fly");
    assert.equal(await page.inputValue("#nl-input"), "w");
  } },
  { name: "a share link opens the Scene Builder from any page", async run({ page, assert }) {
    await fresh(page);
    await page.locator("#act-share").click();
    await page.locator("#share-make").click();
    await page.waitForFunction(() => document.getElementById("share-link").value.includes("#world=1."));
    const link = await page.inputValue("#share-link");
    await page.keyboard.press("Escape");
    await page.evaluate(() => { location.hash = "#/library"; });
    await page.waitForFunction(() => document.documentElement.dataset.route === "library");
    await page.evaluate((l) => { location.hash = l.slice(l.indexOf("#")); }, link);
    await page.waitForFunction(() => document.getElementById("share-panel").dataset.opened);
    assert.equal(await route(page), "scene-builder");
    const other = await page.context().browser().newContext(), tab = await other.newPage();
    const errors = []; tab.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); }); tab.on("pageerror", (e) => errors.push(e.message));
    await tab.goto(link);
    await tab.waitForFunction(() => document.getElementById("share-panel").dataset.opened);
    assert.equal(await tab.evaluate(() => document.documentElement.dataset.route), "scene-builder");
    assert.deepEqual(errors, []);
    await other.close();
    // Share is no longer in the top bar; from another tool page the world menu still leads to it, beside Export
    await page.evaluate(() => { location.hash = "#/view-maker"; });
    await page.waitForFunction(() => document.documentElement.dataset.route === "view-maker");
    assert.equal(await shown(page, "#act-share"), false);
    await page.locator("#side-worlds").click();
    await page.locator("#menu-world-share").click();
    await page.waitForSelector('#menu-share[data-open="true"]');
    assert.equal(await route(page), "scene-builder");
    const at = await page.evaluate(() => { const b = (id) => document.getElementById(id).getBoundingClientRect(); const m = b("menu-share"), s = b("act-share"); return { gap: m.top - s.bottom, side: Math.abs(m.right - s.right) }; });
    assert.ok(at.gap >= 0 && at.gap <= 16 && at.side <= 16, "the share menu opens under its button: " + JSON.stringify(at));
  } },
  { name: "a very long session or file name is cut with an ellipsis and never runs into the top-bar links, at 390x844 and 1536x864", async run({ page, assert }) {
    const LONG = "a-very-long-reference-photograph-file-name-from-my-camera-roll-2026-12-25-final-version-three.jpeg";
    for (const size of [{ width: 390, height: 844 }, { width: 1536, height: 864 }]) {
      await fresh(page, size);
      for (const [id, holder] of [["view-maker", "#crumb-session-text"], ["scene-builder", "#world-name"]]) {
        await page.evaluate((r) => { location.hash = "#/" + r; }, id);
        await page.waitForFunction((r) => document.documentElement.dataset.route === r, id);
        await page.evaluate(([s, t]) => { document.querySelector(s).textContent = t; }, [holder, LONG.repeat(2)]);
        const m = await page.evaluate((s) => {
          const r = (q) => document.querySelector(q).getBoundingClientRect();
          const n = document.querySelector(s), tool = r("#crumb-tool"), icon = r("#crumb-tool .ic"), name = r(s), links = r(".top-links"), box = r(".crumbs");
          const word = document.querySelector("#crumb-tool span");
          return { whole: word.scrollWidth <= word.clientWidth, cut: n.scrollWidth > n.clientWidth, ellipsis: getComputedStyle(n).textOverflow, tool: tool.width, icon: icon.width, nameRight: name.right, boxRight: box.right, linksLeft: links.left, tutorial: r("#top-tutorial").width };
        }, holder);
        const at = `${id} at ${size.width}: ${JSON.stringify(m)}`;
        assert.ok(m.cut && m.ellipsis === "ellipsis", "cut with an ellipsis, " + at);
        assert.ok(m.tool >= 60 && m.icon > 0 && m.tutorial > 0, "the tool keeps its icon and some letters, " + at);
        assert.ok(m.whole, "the long name gives way before the tool name does, " + at);
        assert.ok(m.boxRight <= m.linksLeft + 0.5 && m.nameRight <= m.linksLeft + 0.5, "no overlap with the links, " + at);
        assert.equal(await noSideScroll(page), true, at);
      }
      await page.screenshot({ path: path.join(OUT, `frame-long-name-${size.width}.png`) });
    }
  } },
  { name: "1536x864 and 390x844 have no sideways scroll on any page, and the phone sidebar slides over", async run({ page, url, assert, responses }) {
    for (const size of [{ width: 1536, height: 864 }, { width: 390, height: 844 }]) {
      await fresh(page, size);
      for (const id of [...TOOL_PAGES, ...WORK_PAGES, ["settings"], ["developer"]].map((t) => t[0])) {
        await page.evaluate((r) => { location.hash = "#/" + r; }, id);
        await page.waitForFunction((r) => document.documentElement.dataset.route === r, id);
        assert.equal(await noSideScroll(page), true, `${id} at ${size.width}: no sideways scroll`);
      }
    }
    await page.evaluate(() => { location.hash = "#/scene-builder"; });
    if (await page.evaluate(() => document.documentElement.dataset.doorOpen === "true")) await page.locator("#door-skip").click();
    await page.locator('#steps .step[data-step="build"]').click();
    const covered = await page.$$eval("#view-menu button, #toggle-rail, #toggle-inspector", (n) => n.filter((b) => { const r = b.getBoundingClientRect(), p = document.getElementById("side-panel").getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; return x > p.left && x < p.right && y > p.top && y < p.bottom && b.contains(document.elementFromPoint(x, y)); }).map((b) => b.id));
    assert.deepEqual(covered, [], "no floating button lies on top of the bottom sheet");
    await page.locator("#side-close").click();
    const left = () => page.$eval("#sidebar", (n) => n.getBoundingClientRect().right);
    assert.ok(await left() <= 0 || !(await shown(page, "#sidebar")), "the sidebar is off screen on a phone");
    await page.locator("#side-toggle").click();
    await page.waitForFunction(() => document.getElementById("sidebar").getBoundingClientRect().left === 0);
    await page.screenshot({ path: path.join(OUT, "frame-phone-sidebar.png") });
    await page.locator('#sidebar a.nav-it[data-route="library"]').click();
    await page.waitForFunction(() => document.documentElement.dataset.route === "library" && !document.documentElement.dataset.sidebarOpen);
    outside(assert, responses, url);
  } },
];

await main(steps, { screenshot: "frame.png", revealQueries: false });
