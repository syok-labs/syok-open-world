// e2e for the editor shell: the 3D view in the rounded canvas beside the sidebar, with the top bar, four steps, tool rail, one-group-at-a-time panel
// column and prompt box. updated: the Atlas-style frame (the old Project, History, Share and Settings icon menus became the world menu, the
// undo and redo pair, Share, Help and the Settings page).
// Headless Chrome, software GL, no network beyond this site. Checked at 1280x800 and at 390x844; screenshots go to test/e2e/out/ and are looked at by a person.
import path from "node:path";
import { main, OUT } from "./page.mjs";
import { STEPS, GROUPS, RAIL, MORE } from "../../src/editor/shell.mjs";

const shot = (page, name) => page.screenshot({ path: path.join(OUT, name) });
const offSite = [];
const entered = async (page, size) => { // a first-time visitor who closes the entry screen: this is when the shell takes over
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); history.replaceState(null, "", location.pathname); });
  await page.setViewportSize(size);
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector("html[data-door-ready=true]");
  await page.click("#door-skip");
  await page.waitForSelector("#viewport canvas");
  await page.waitForFunction(() => document.getElementById("viewport").getBoundingClientRect().width === document.getElementById("editor").clientWidth);
};
const rect = (page, sel) => page.$eval(sel, (n) => { const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; });
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth);
const columnOpen = (page) => page.evaluate(() => document.getElementById("side-panel").dataset.open === "true" && getComputedStyle(document.getElementById("side-panel")).display !== "none");
const visibleIds = (page, ids) => page.evaluate((list) => list.filter((id) => { const n = document.getElementById(id); if (!n || n.hidden) return false; const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0; }), ids);

async function checkSize(page, assert, size, tag) {
  await entered(page, size);
  const { width: W, height: H } = size;
  // updated: the 3D view fills the rounded canvas to the right of the sidebar and under the top bar
  const vp = await rect(page, "#viewport"), cv = await rect(page, "#viewport canvas"), ed = await rect(page, "#editor");
  const phone = W < 700, left = phone ? 6 : 260, gap = phone ? 6 : 12;
  assert.deepEqual([ed.x, ed.y, Math.round(ed.w), Math.round(ed.h)], [left, 54, W - left - gap, H - 54 - gap], `${tag}: the canvas fills the frame`);
  assert.ok(vp.w >= ed.w - 2 && vp.h >= ed.h - 2 && cv.w >= vp.w - 1 && cv.h >= vp.h - 1, `${tag}: the view fills the canvas`);
  // no footer, and the old page heading is only there for screen readers
  assert.equal(await page.locator("footer.foot").isVisible(), false, `${tag}: footer hidden`);
  const h1 = await rect(page, "main.door h1"); assert.ok(h1.w <= 1 && h1.h <= 1, `${tag}: old heading not shown`);
  // top bar: world name, four steps, labelled buttons
  assert.equal(await page.locator("#sidebar .logo").count(), 0, `${tag}: no logo in the left pane`);
  const sh = await rect(page, "#act-share"), ex = await rect(page, "#act-export");
  assert.ok(sh.y >= ed.y && sh.r <= ex.x + 0.5 && Math.abs(sh.y - ex.y) <= 2 && ex.x - sh.r <= 16, `${tag}: Share sits next to Export ${JSON.stringify([sh, ex])}`);
  assert.match(await page.locator("#world-name").innerText(), /\S/);
  assert.deepEqual(await page.$$eval("#steps .step", (n) => n.map((b) => b.textContent.replace(/\s+/g, " ").trim())), STEPS.map((s) => `${s.number} ${s.label}`), `${tag}: four steps in order`);
  for (const id of ["crumb-tool", "crumb-session", "side-toggle", "top-tutorial", "act-share", "act-help"]) assert.equal(await page.locator("#" + id).isVisible(), true, `${tag}: #${id}`);
  assert.equal(await page.locator("#theme-toggle").count(), 0, "no theme switch");
  // rail: three labelled groups, every button named and wired
  const groups = await page.$$eval("#rail .rail-group[aria-label]", (n) => n.map((g) => g.getAttribute("aria-label")));
  assert.deepEqual(groups, [...RAIL.map((g) => g.label), "More"], `${tag}: rail groups`);
  const bad = await page.$$eval("#rail .rail-btn", (n) => n.filter((b) => !(b.getAttribute("aria-label") && b.title && b.hasAttribute("aria-expanded") && b.getAttribute("aria-controls"))).map((b) => b.id));
  assert.deepEqual(bad, [], `${tag}: rail buttons have name, title, aria-expanded and aria-controls`);
  // prompt box: the existing form, visible and inside the window; status card sits above it
  const form = await rect(page, "#nl-form");
  assert.ok(form.x >= 0 && form.y >= 0 && form.r <= W && form.b <= H && form.w > 100, `${tag}: prompt box inside the window ${JSON.stringify(form)}`);
  assert.equal(await page.locator("#nl-input").isVisible(), true);
  await page.click("#act-help"); assert.equal(await page.locator("#tour-help").isVisible(), true); await page.keyboard.press("Escape");
  assert.equal(await columnOpen(page), false, `${tag}: panel column starts closed`);
  assert.equal(await noSideScroll(page), true, `${tag}: no sideways scroll`);
  await shot(page, `shell-${tag}-closed.png`);

  // Film opens the film panel, Build opens the build panel, one group at a time
  await page.click('#steps .step[data-step="film"]');
  assert.equal(await columnOpen(page), true); assert.equal(await page.locator("#film-panel").isVisible(), true, `${tag}: film panel shows`);
  assert.equal(await page.locator("#panels").isVisible(), false, `${tag}: build panels are not showing with it`);
  assert.equal(await page.getAttribute('#steps .step[data-step="film"]', "aria-expanded"), "true");
  assert.equal(await noSideScroll(page), true, `${tag}: no sideways scroll with the film panel open`);
  const filmPanel = await rect(page, "#side-panel");
  assert.ok(filmPanel.x >= 0 && filmPanel.r <= W && filmPanel.y >= 0 && filmPanel.b <= H, `${tag}: column inside the window`);
  if (W < 700) assert.ok(filmPanel.h <= H * 0.7 + 1, `${tag}: bottom sheet is at most 70% of the height (${filmPanel.h})`); else assert.ok(Math.abs(filmPanel.w - 320) <= 1, `${tag}: column is 320 wide (${filmPanel.w})`);
  const formOpen = await rect(page, "#nl-form");
  assert.ok(formOpen.x >= 0 && formOpen.r <= W && formOpen.b <= H, `${tag}: prompt box still inside with the column open`);
  assert.ok(formOpen.r <= filmPanel.x + 1 || formOpen.b <= filmPanel.y + 1 || filmPanel.b <= formOpen.y + 1, `${tag}: the column does not cover the prompt box`);
  await shot(page, `shell-${tag}-film.png`);
  await page.click('#steps .step[data-step="build"]');
  assert.equal(await page.locator("#panels").isVisible(), true, `${tag}: build panel shows`);
  assert.equal(await page.locator("#film-panel").isVisible(), false);
  assert.equal(await page.getAttribute('#steps .step[data-step="film"]', "aria-expanded"), "false");
  await shot(page, `shell-${tag}-build.png`);

  // Escape closes the column and puts focus back on the button that opened it
  await page.keyboard.press("Escape");
  assert.equal(await columnOpen(page), false, `${tag}: Escape closes the panel`);
  assert.equal(await page.getAttribute('#steps .step[data-step="build"]', "aria-expanded"), "false");
  assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.dataset.step), "build");

  // every panel is reachable: its step opens the column and shows it (at most 2 clicks); the rail buttons do the same for their own panel
  for (const s of STEPS) {
    await page.click(`#steps .step[data-step="${s.id}"]`);
    const showing = await visibleIds(page, GROUPS[s.id].filter((id) => id !== "guide" && id !== "guide-again"));
    assert.ok(showing.length >= 2, `${tag}: ${s.id} shows its panels (${showing.join(",")})`);
    for (const id of ["panels", "area-panel", "interiors-panel", "captured-panel", "bible-panel", "shoot-panel", "film-panel", "sound-panel", "edit-export", "city-box"]) {
      if (GROUPS[s.id].includes(id)) assert.equal(await page.locator("#" + id).isVisible(), true, `${tag}: #${id} visible under ${s.id}`);
    }
    await page.keyboard.press("Escape");
  }
  for (const g of RAIL) for (const it of g.items) {
    await page.click("#rail-" + it.id);
    assert.equal(await page.getAttribute("#rail-" + it.id, "aria-expanded"), "true", it.id);
    assert.equal(await page.locator("#" + it.target).isVisible(), true, `${tag}: rail ${it.id} shows #${it.target}`);
    await page.click("#rail-" + it.id); // the same button again closes it
    assert.equal(await columnOpen(page), false, `${tag}: second press closes (${it.id})`);
  }
  await page.click("#rail-more");
  assert.equal(await page.locator("#menu-more").isVisible(), true, `${tag}: more menu`);
  assert.equal(await noSideScroll(page), true);
  for (const m of MORE) {
    if (!(await page.locator("#menu-more").isVisible())) await page.click("#rail-more");
    await page.click("#" + m.id);
    assert.equal(await columnOpen(page), true, m.id);
    if (m.target !== "guide") assert.equal(await page.locator("#" + m.target).isVisible(), true, `${tag}: more ${m.id} shows #${m.target}`);
    await page.keyboard.press("Escape");
  }

  // updated: every moved control is reachable in two or three clicks: the world menu, Export, Share and Help
  const menus = [["world", "#crumb-session", "menu-world", ["start-template", "template", "save", "load"]], ["export", "#act-export", "menu-export", ["export", "export-level", "export-godot", "export-fcpxml"]], ["share", "#act-share", "menu-share", ["share-panel"]], ["help", "#act-help", "menu-help", ["door-again", "tour-help"]]];
  for (const [name, trigger, id, ids] of menus) {
    await page.locator(trigger).click();
    assert.equal(await page.locator("#" + id).isVisible(), true, `${tag}: ${name} menu opens`);
    assert.equal(await page.getAttribute(trigger, "aria-expanded"), "true");
    if (name === "world") await page.click("#world-template-toggle");
    for (const x of ids) assert.equal(await page.locator("#" + x).isVisible(), true, `${tag}: #${x} in ${name}`);
    const r = await rect(page, "#" + id); assert.ok(r.x >= 0 && r.r <= W && r.y >= 0 && r.b <= H, `${tag}: ${name} menu inside the window ${JSON.stringify(r)}`);
    await shot(page, `shell-${tag}-${name}.png`);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#" + id).isVisible(), false, `${tag}: Escape closes ${name}`);
  }
  // Settings, the Library and Versions are pages of their own
  await page.evaluate(() => { location.hash = "#/settings"; });
  /* updated: the Settings page is split into sections now, so the settings panel is under Advanced settings and the account note under Your keys */
  await page.locator('#route-settings a[data-section="advanced"]').click();
  await page.waitForSelector('[data-settings-section="advanced"]:not([hidden])');
  if (!(await page.evaluate(() => document.getElementById("settings-wrap").open))) await page.locator("#settings-wrap > summary").click();   // the frame may have unfolded it already
  assert.equal(await page.locator("#settings-panel").isVisible(), true, `${tag}: #settings-panel on Settings`);
  await page.locator('#route-settings a[data-section="keys"]').click();
  await page.waitForSelector('[data-settings-section="keys"]:not([hidden])');
  assert.equal(await page.locator("#account-note").isVisible(), true, `${tag}: #account-note on Settings`);
  assert.equal(await noSideScroll(page), true, `${tag}: Settings has no sideways scroll`);
  await shot(page, `shell-${tag}-settings.png`);
  for (const [route, id] of [["library", "library-panel"], ["activity", "versions-panel"]]) {
    await page.evaluate((r) => { location.hash = "#/" + r; }, route);
    await page.locator("#" + id).waitFor({ state: "visible" });
    assert.equal(await noSideScroll(page), true, `${tag}: ${route} has no sideways scroll`);
  }
  await page.evaluate(() => { location.hash = "#/scene-builder"; });
  await page.locator("#viewport canvas").waitFor({ state: "visible" });
  assert.equal(await noSideScroll(page), true, `${tag}: still no sideways scroll`);
}

const steps = [
  // updated: the entry screen is the start card in the middle of the canvas; the frame is there around it
  { name: "while the start card is open the frame is already there and the card sits inside the canvas", async run({ page, assert, url }) {
    page.on("request", (r) => { if (!r.url().startsWith(new URL(url).origin) && !r.url().startsWith("data:")) offSite.push(r.url()); });
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); history.replaceState(null, "", location.pathname); });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.reload({ waitUntil: "load" }); await page.waitForSelector("html[data-door-ready=true]");
    assert.equal(await page.locator("#front-door").isVisible(), true);
    const card = await rect(page, "#front-door"), ed = await rect(page, "#editor");
    assert.ok(card.x >= ed.x && card.r <= ed.r && card.y >= ed.y && card.b <= ed.b, "card inside the canvas");
    for (const sel of ["#sidebar", "#steps", "#rail", "#view-menu", "#act-export"]) assert.equal(await page.locator(sel).isVisible(), true, sel);
    assert.equal(await page.locator("#prompt-dock").isVisible(), false, "the prompt box waits until the card is closed");
    assert.equal(await page.locator("footer.foot").isVisible(), false);
  } },
  { name: "1280x800: viewport, four steps, rail, panels, prompt box, menus, Escape", async run({ page, assert }) { await checkSize(page, assert, { width: 1280, height: 800 }, "1280"); } },
  { name: "390x844: the same on a phone, bottom strip and bottom sheet, nothing wider than the screen", async run({ page, assert }) { await checkSize(page, assert, { width: 390, height: 844 }, "390"); } },
  { name: "light only, the start card can be shown again from About this page, and the page asked nobody else", async run({ page, assert }) {
    await entered(page, { width: 1280, height: 800 });
    assert.equal(await page.locator("#theme-toggle").count(), 0);
    assert.equal(await page.getAttribute("html", "data-theme"), null);
    await page.click("#act-help");
    assert.equal(await page.locator("#door-again").isVisible(), true, "About this page stays reachable");
    await page.click("#door-again");
    await page.click("#about-start");
    assert.equal(await page.locator("#front-door").isVisible(), true);
    // updated (the rule changed): pressing More > Free assets asks Poly Haven for its list of skies (answered by the stand-in below). That one address, and only it.
    assert.deepEqual(offSite.filter((u) => u !== "https://api.polyhaven.com/assets?t=hdris"), [], "no other request left this site");
  } },
];
// the stand-in for Poly Haven: an empty answer, so nothing leaves this machine
const beforeGoto = (page) => page.route(/^https:\/\/(api|cdn)\.polyhaven\.com\//, (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: "{}" }));

await main(steps, { screenshot: "shell.png", revealQueries: false, beforeGoto });
