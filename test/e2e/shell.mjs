// e2e for the editor shell: full-window 3D view with chrome around it (top bar, four steps, tool rail, one-group-at-a-time panel column, prompt box).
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
  await page.waitForSelector("html[data-shell=on]");
  await page.waitForSelector("#viewport canvas");
  await page.waitForFunction(() => document.getElementById("viewport").getBoundingClientRect().width === innerWidth);
};
const rect = (page, sel) => page.$eval(sel, (n) => { const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; });
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth);
const columnOpen = (page) => page.evaluate(() => document.getElementById("side-panel").dataset.open === "true" && getComputedStyle(document.getElementById("side-panel")).display !== "none");
const visibleIds = (page, ids) => page.evaluate((list) => list.filter((id) => { const n = document.getElementById(id); if (!n || n.hidden) return false; const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0; }), ids);

async function checkSize(page, assert, size, tag) {
  await entered(page, size);
  const { width: W, height: H } = size;
  // the 3D view covers the whole window, behind everything
  const vp = await rect(page, "#viewport"), cv = await rect(page, "#viewport canvas");
  assert.deepEqual([vp.x, vp.y, Math.round(vp.w), Math.round(vp.h)], [0, 0, W, H], `${tag}: viewport covers the window`);
  assert.ok(cv.w >= W - 1 && cv.h >= H - 1, `${tag}: the canvas fills it`);
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("viewport")).position), "fixed");
  // the old column and the footer are gone while the editor is open
  assert.equal(await page.locator("footer.foot").isVisible(), false, `${tag}: footer hidden`);
  assert.equal(await page.locator("main.door > h1").isVisible(), false, `${tag}: old heading hidden`);
  // top bar: brand, world name, four steps, icon buttons with names
  assert.equal(await page.locator(".shell-title .brand").innerText(), "Syok Open World");
  assert.match(await page.locator("#world-name").innerText(), /\S/);
  assert.deepEqual(await page.$$eval("#steps .step", (n) => n.map((b) => b.textContent.replace(/\s+/g, " ").trim())), STEPS.map((s) => `${s.number} ${s.label}`), `${tag}: four steps in order`);
  for (const name of ["Project", "History", "Share", "Settings"]) assert.equal(await page.locator(`.shell-actions button[aria-label="${name}"]`).isVisible(), true, `${tag}: ${name} button`);
  assert.equal(await page.locator("#top-tutorial").isVisible(), true); assert.equal(await page.locator("#theme-toggle").isVisible(), true);
  // rail: three labelled groups, every button named and wired
  const groups = await page.$$eval("#rail .rail-group[aria-label]", (n) => n.map((g) => g.getAttribute("aria-label")));
  assert.deepEqual(groups, [...RAIL.map((g) => g.label), "More"], `${tag}: rail groups`);
  const bad = await page.$$eval("#rail .rail-btn", (n) => n.filter((b) => !(b.getAttribute("aria-label") && b.title && b.hasAttribute("aria-expanded") && b.getAttribute("aria-controls"))).map((b) => b.id));
  assert.deepEqual(bad, [], `${tag}: rail buttons have name, title, aria-expanded and aria-controls`);
  // prompt box: the existing form, visible and inside the window; status card sits above it
  const form = await rect(page, "#nl-form");
  assert.ok(form.x >= 0 && form.y >= 0 && form.r <= W && form.b <= H && form.w > 100, `${tag}: prompt box inside the window ${JSON.stringify(form)}`);
  assert.equal(await page.locator("#nl-input").isVisible(), true);
  assert.equal(await page.locator("#tour-help").isVisible(), true);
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
  if (W < 700) assert.ok(filmPanel.h <= H * 0.7 + 1, `${tag}: bottom sheet is at most 70% of the height (${filmPanel.h})`); else assert.ok(Math.abs(filmPanel.w - 360) <= 1, `${tag}: column is 360 wide (${filmPanel.w})`);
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
    for (const id of ["panels", "area-panel", "interiors-panel", "captured-panel", "bible-panel", "shoot-panel", "film-panel", "sound-panel", "versions-panel", "edit-export", "library-panel", "city-box"]) {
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

  // the four menus: every moved control is reachable in two clicks
  const menus = [["Project", "menu-project", ["template", "start-template", "save", "load", "export", "export-level", "export-godot"]], ["History", "menu-history", ["undo", "redo"]], ["Share", "menu-share", ["share-panel"]], ["Settings", "menu-settings", ["settings-panel", "account-note"]]];
  for (const [name, id, ids] of menus) {
    await page.click(`.shell-actions button[aria-label="${name}"]`);
    assert.equal(await page.locator("#" + id).isVisible(), true, `${tag}: ${name} menu opens`);
    assert.equal(await page.getAttribute(`.shell-actions button[aria-label="${name}"]`, "aria-expanded"), "true");
    if (name === "Settings") { assert.equal(await page.locator("#settings-wrap > summary").isVisible(), true); await page.click("#settings-wrap > summary"); } // the existing Settings disclosure: one more click, as before
    for (const x of ids) assert.equal(await page.locator("#" + x).isVisible(), true, `${tag}: #${x} in ${name}`);
    const r = await rect(page, "#" + id); assert.ok(r.x >= 0 && r.r <= W && r.y >= 0 && r.b <= H, `${tag}: ${name} menu inside the window`);
    await shot(page, `shell-${tag}-${name.toLowerCase()}.png`);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#" + id).isVisible(), false, `${tag}: Escape closes ${name}`);
  }
  assert.equal(await noSideScroll(page), true, `${tag}: still no sideways scroll`);
}

const steps = [
  { name: "the entry screen is left exactly as before: while it is open the page keeps the single-column layout and the editor is below it", async run({ page, assert, url }) {
    page.on("request", (r) => { if (!r.url().startsWith(new URL(url).origin) && !r.url().startsWith("data:")) offSite.push(r.url()); });
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); history.replaceState(null, "", location.pathname); });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.reload({ waitUntil: "load" }); await page.waitForSelector("html[data-door-ready=true]");
    assert.equal(await page.locator("#front-door").isVisible(), true);
    assert.equal(await page.getAttribute("html", "data-shell"), null);
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.getElementById("viewport")).position), "fixed");
    assert.equal(await page.locator("#steps").isVisible(), false);
    assert.equal(await page.locator("#rail").isVisible(), false);
    assert.equal(await page.locator("footer.foot").isVisible(), true);
  } },
  { name: "1280x800: viewport, four steps, rail, panels, prompt box, menus, Escape", async run({ page, assert }) { await checkSize(page, assert, { width: 1280, height: 800 }, "1280"); } },
  { name: "390x844: the same on a phone, bottom strip and bottom sheet, nothing wider than the screen", async run({ page, assert }) { await checkSize(page, assert, { width: 390, height: 844 }, "390"); } },
  { name: "light theme still works, the entry screen can be reopened from About this page, and the page asked nobody else", async run({ page, assert }) {
    await entered(page, { width: 1280, height: 800 });
    await page.click("#theme-toggle");
    assert.equal(await page.getAttribute("html", "data-theme"), "light");
    await shot(page, "shell-1280-light.png");
    await page.click("#theme-toggle");
    assert.equal(await page.getAttribute("html", "data-theme"), "dark");
    assert.equal(await page.locator("#door-again").isVisible(), true, "About this page stays reachable");
    await page.click("#door-again");
    assert.equal(await page.locator("#front-door").isVisible(), true);
    assert.equal(await page.getAttribute("html", "data-shell"), null, "the single-column page is back while the entry screen is open");
    assert.deepEqual(offSite, [], "no request left this site");
  } },
];
await main(steps, { screenshot: "shell.png" });
