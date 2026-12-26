// e2e for the header shared by every Syok tool, as this page plugs into it (site/syok-header-adapter.js), and for the same page without it.
// The header file itself lives on syok-ai.com; here test/fixtures/syok-header.standin.js is served in its place. To run the same steps against the
// real file: SYOK_HEADER_FILE=/path/to/syok-header.js node header.mjs. Headless Chrome, software GL, no network beyond this site.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { runPage, OUT } from "./page.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const FILE = process.env.SYOK_HEADER_FILE || path.resolve(here, "../fixtures/syok-header.standin.js");
const REAL = !!process.env.SYOK_HEADER_FILE;

const serve = async (page) => {
  await page.route("**/syok-header.js", (r) => r.fulfill({ contentType: "text/javascript", body: fs.readFileSync(FILE) }));
};
const initScript = () => { window.SYOK_HEADER_URL = "/syok-header.js"; };
const rect = (page, sel) => page.$eval(sel, (n) => { const r = n.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; });
const shown = (page, sel) => page.evaluate((s) => { const n = document.querySelector(s); return !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== "hidden"; }, sel);
const place = (page) => page.evaluate(() => [...document.querySelectorAll("#syhPath > :not(i)")].map((n) => n.textContent).join(" / "));
const atPlace = (page, want) => page.waitForFunction((w) => [...document.querySelectorAll("#syhPath > :not(i)")].map((n) => n.textContent).join(" / ") === w, want);
const route = (page, id) => page.waitForFunction((r) => document.documentElement.dataset.route === r, id);
const go = async (page, hash, id) => { await page.evaluate((h) => { location.hash = h; }, hash); await route(page, id); };
const menuOpen = (page) => page.evaluate(() => document.querySelector('.shell-menu[data-open="true"]')?.id ?? null);
const fresh = async (page, size) => {
  await page.setViewportSize(size);
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem("syok-open-world:entered", "1"); sessionStorage.clear(); history.replaceState(null, "", location.pathname); });
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector("html.syh-on");
  await page.waitForSelector("html[data-door-ready=true]");
  await page.waitForSelector("#viewport canvas", { state: "attached" });
  if (await page.evaluate(() => document.documentElement.dataset.doorOpen === "true")) await page.locator("#door-skip").click();
};
const search = async (page, words, name) => {
  await page.locator("#syhFind").click();
  await page.locator("#syhFind").fill(words);
  await page.locator("#syhFindList button", { hasText: name }).first().click();
};
const BUTTONS = ["#syhPane", "#syhTool", "#syhBack", "#syhFwd", "#syhTut", "#syhHelp", "#syhProv"];

const steps = [
  { name: "the header is on the page, the old bar is not, and nothing lies under it", async run({ page, assert }) {
    await fresh(page, { width: 1280, height: 800 });
    assert.deepEqual(await rect(page, "#syh"), { x: 0, y: 0, w: 1280, h: 52 });
    assert.equal(await shown(page, "header.top"), false);
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains("syh-wait")), false);
    assert.ok((await rect(page, "#editor")).y >= 52 && (await rect(page, "#sidebar")).y === 52, "the page starts under the header");
    assert.equal(await page.locator("#sidebar .logo").count(), 0, "no logo in the left pane");
    assert.equal(await page.locator("#syhFind").getAttribute("title"), null, "no bubble over the list of results");
    for (const sel of BUTTONS) assert.ok((await page.locator(sel).getAttribute("data-tip")).split(" ").length >= 3, `${sel} says what it does`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(OUT, "header-1280.png") });
  } },
  { name: "the place and the note follow the page: world name, saved, other tools, workspace, developer, settings; Back returns", async run({ page, assert }) {
    await atPlace(page, "Open World / Scene Builder / Seaside town");
    assert.equal(await page.locator("#syhNote").textContent(), "Not saved yet");
    await page.locator('#syhPath button:has-text("Seaside town")').click();
    assert.equal(await menuOpen(page), "menu-world");
    await page.locator("#save").click();
    await page.waitForFunction(() => document.getElementById("syhNote").textContent === "Saved in this browser");
    await go(page, "#/layout-builder", "layout-builder");
    await atPlace(page, "Open World / Layout Builder / Unsaved scene");
    await go(page, "#/library", "library");
    await atPlace(page, "Open World / Library");
    await go(page, "#/developer/docs", "developer");
    await atPlace(page, "Open World / Docs");
    await go(page, "#/settings", "settings");
    await atPlace(page, "Open World / Personal workspace / Settings");
    await page.locator('#syhPath button:has-text("Personal workspace")').click();
    assert.equal(await menuOpen(page), "menu-account");
    await page.keyboard.press("Escape");
    await page.locator("#syhBack").click();
    await route(page, "developer");
    await atPlace(page, "Open World / Docs");
    await page.locator("#syhFwd").click();
    await route(page, "settings");
  } },
  { name: "the places in the path open the page's own menus, under the header, and close them again", async run({ page, assert }) {
    await fresh(page, { width: 1280, height: 800 });
    for (const [word, menu, item] of [["Scene Builder", "menu-tools", '#menu-tools a[href="#/lighting"]'], ["Seaside town", "menu-world", "#save"]]) {
      const button = page.locator(`#syhPath button:has-text("${word}")`);
      await button.click();
      assert.equal(await menuOpen(page), menu);
      assert.equal(await button.getAttribute("aria-expanded"), "true");
      assert.equal(await shown(page, item), true);
      assert.ok((await rect(page, "#" + menu)).y >= 52, `${menu} opens under the header`);
      await button.click();
      assert.equal(await menuOpen(page), null, `the same press closes ${menu}`);
    }
  } },
  { name: "the header's button hides the left pane completely, it stays hidden after a reload, and comes back", async run({ page, assert }) {
    await fresh(page, { width: 1280, height: 800 });
    assert.equal((await rect(page, "#sidebar")).w, 260);
    assert.equal(await page.evaluate(() => window.SyokOpenWorldFrame.paneWidth()), 260);
    await page.locator("#syhPane").click();
    const gone = async () => {
      assert.equal(await shown(page, "#sidebar"), false);
      const ed = await rect(page, "#editor");
      assert.deepEqual([ed.x, ed.w], [12, 1256], "the page takes the whole width, with the same margin on both sides");
      assert.equal(await page.locator("#syhPane").getAttribute("aria-expanded"), "false");
    };
    await gone();
    await page.screenshot({ path: path.join(OUT, "header-pane-hidden.png") });
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector("html.syh-on");
    await page.waitForSelector('html[data-sidebar="collapsed"]');
    await gone();
    await page.locator("#syhPane").click();
    assert.equal((await rect(page, "#sidebar")).w, 260);
  } },
  { name: "Share sits next to Export and opens its menu there; only on the canvas", async run({ page, assert }) {
    await fresh(page, { width: 1280, height: 800 });
    const s = await rect(page, "#act-share"), e = await rect(page, "#act-export");
    assert.ok(s.y === e.y && e.x - (s.x + s.w) === 8, `Share is beside Export ${JSON.stringify([s, e])}`);
    await page.locator("#act-share").click();
    assert.equal(await menuOpen(page), "menu-share");
    const m = await rect(page, "#menu-share");
    assert.ok(m.y >= s.y + s.h && m.x + m.w >= s.x, "the menu opens under Share");
    await page.keyboard.press("Escape");
    await go(page, "#/library", "library");
    assert.equal(await shown(page, "#act-share"), false, "no world open here, no Share");
  } },
  { name: "Tutorial, Help and Providers open as pop-ups; x closes each and the address stays", async run({ page, assert }) {
    await fresh(page, { width: 1280, height: 800 });
    for (const sel of ["#syhTut", "#syhHelp", "#syhProv"]) {
      const address = page.url();
      await page.locator(sel).click();
      await page.locator("#syhDlg").waitFor({ state: "visible" });
      await page.locator("#syhDlg .syh-x").click();
      assert.equal(await page.locator("#syhDlg").count(), 0, `${sel}: x closes`);
      assert.equal(page.url(), address, `${sel}: still in the same place`);
    }
  } },
  { name: "the guided tour starts from Tutorial, is above the header, and its last step points at Tutorial", async run({ page, assert }) {
    await page.locator("#syhTut").click();
    await page.locator("#syhDlg button", { hasText: "Start the guided tour" }).click();
    await page.locator("#tour-box").waitFor({ state: "visible" });
    assert.ok(await page.$eval("#tour-box", (n) => Number(getComputedStyle(n).zIndex) > 900));
    while ((await page.locator("#tour-next").textContent()) !== "Finish") await page.locator("#tour-next").click();
    assert.equal(await page.locator("#tour-box").getAttribute("data-step"), "help");
    assert.match(await page.locator("#tour-text").textContent(), /^Tutorial, at the top of the page/);
    // the spotlight glides for 0.15 s; it must come to rest exactly around the button, also after the header's right side changed its width
    const around = () => page.waitForFunction(() => { const s = document.getElementById("tour-spot").getBoundingClientRect(), t = document.getElementById("syhTut").getBoundingClientRect(); return Math.abs(s.left - (t.left - 4)) < 1 && Math.abs(s.right - (t.right + 4)) < 1; }, null, { timeout: 5000 });
    await around();
    await page.evaluate(() => { document.querySelector("#syhProv").textContent = "a longer line about 100 providers and how many are healthy"; });
    await around();
    await page.locator("#tour-next").click();
    assert.equal(await page.evaluate(() => document.activeElement.id), "syhTut");
  } },
  { name: "Help holds About this page, and Connect your agent only where the page offers it", async run({ page, assert }) {
    await fresh(page, { width: 1280, height: 800 });
    await page.locator("#syhHelp").click();
    assert.equal(await page.locator("#syhDlg button", { hasText: "Connect your agent" }).count(), 0);
    await page.locator("#syhDlg button", { hasText: "About this page" }).click();
    await page.locator("#about").waitFor({ state: "visible" });
    assert.ok((await rect(page, "#about-close")).y >= 52, "its close button is not under the header");
    await page.locator("#about-close").click();
    assert.equal(await page.evaluate(() => document.activeElement.id), "syhHelp");
    await go(page, "#/layout-builder", "layout-builder");
    await page.locator("#syhHelp").click();
    await page.locator("#syhDlg button", { hasText: "Connect your agent" }).click();
    await route(page, "settings");
    assert.equal(await page.evaluate(() => location.hash), "#/settings/advanced");
  } },
  { name: "Search Syok finds pages, templates, saved worlds and the actions", async run({ page, assert }) {
    await fresh(page, { width: 1280, height: 800 });
    await search(page, "splat", "Splat Viewer");
    await route(page, "splat-viewer");
    await search(page, "save world", "Save world");
    await page.waitForFunction(() => document.getElementById("syhNote").textContent === "Saved in this browser");
    await search(page, "export", "Export");
    assert.equal(await menuOpen(page), "menu-export");
    await page.keyboard.press("Escape");
    await search(page, "share", "Share");
    assert.equal(await menuOpen(page), "menu-share");
    await page.keyboard.press("Escape");
    await search(page, "seaside town", "Saved world");
    await route(page, "scene-builder");
    const name = await page.evaluate(() => window.SyokOpenWorldFrame.places().find((p) => p.s === "Template").t);
    await search(page, name, new RegExp(`${name}.*Template`));
    await route(page, "templates");
    await page.locator("#tp-dialog").waitFor({ state: "visible" });
    assert.ok((await rect(page, "#tp-cancel")).y >= 52);
    await page.locator("#tp-cancel").click();
  } },
  { name: "leaving counts as losing work only when the world was changed and not saved", async run({ page, assert }) {
    await fresh(page, { width: 1280, height: 800 });
    const busy = () => page.evaluate(() => window.SyokOpenWorldFrame.busy());
    assert.equal(await busy(), false);
    await page.locator("#toggle-outline").click();
    await page.locator("#outline-list button").first().click();
    await page.keyboard.press("Delete");
    await page.waitForFunction(() => !document.getElementById("undo").disabled);
    assert.equal(await busy(), true);
    await search(page, "save world", "Save world");
    await page.waitForFunction(() => document.getElementById("syhNote").textContent === "Saved in this browser");
    assert.equal(await busy(), false);
  } },
  { name: "on a phone the pane is a drawer under the header; the button and a tap outside close it; its menus lie over it", async run({ page, assert }) {
    await fresh(page, { width: 390, height: 844 });
    assert.equal(await shown(page, "#sidebar"), false);
    await page.locator("#syhPane").click();
    await page.waitForFunction(() => document.getElementById("sidebar").getBoundingClientRect().left === 0);
    assert.equal((await rect(page, "#sidebar")).y, 52);
    await page.locator("#side-worlds").click();
    assert.equal(await menuOpen(page), "menu-world");
    assert.equal(await page.evaluate(() => { const r = document.getElementById("save").getBoundingClientRect(); return document.getElementById("save").contains(document.elementFromPoint(r.x + 10, r.y + r.height / 2)); }), true, "the world menu is not under the drawer");
    await page.keyboard.press("Escape");
    await page.screenshot({ path: path.join(OUT, "header-phone-drawer.png") });
    await page.mouse.click(370, 500);
    await page.waitForFunction(() => !document.documentElement.dataset.sidebarOpen);
    await page.locator("#syhPane").click();
    await page.locator("#syhPane").click();
    await page.waitForFunction(() => !document.documentElement.dataset.sidebarOpen);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  } },
  { name: "the welcome screen covers the header until it is entered", async run({ page, assert }) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript(() => { if (sessionStorage.getItem("first") !== "1") return; localStorage.removeItem("syok-open-world:entered"); });
    await page.evaluate(() => { sessionStorage.setItem("first", "1"); localStorage.removeItem("syok-open-world:entered"); history.replaceState(null, "", location.pathname); });
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector("html.syh-on");
    await page.waitForSelector('html[data-gate="open"]');
    assert.equal(await shown(page, "#syh"), false);
    assert.equal(await page.evaluate(() => !!document.elementFromPoint(20, 20)?.closest("#gate")), true);
    await page.evaluate(() => sessionStorage.removeItem("first"));
    await page.locator("#gate-enter").click();
    await page.locator("#syh").waitFor({ state: "visible" });
  } },
];

// the real header asks the account for the provider number; the stand-in asks nothing
const account = async (page) => {
  await serve(page);
  if (REAL) await page.route(/workers\.dev/, (r) => r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, contentType: "application/json", body: "{}" }));
};
const a = await runPage(steps, { initScript, beforeGoto: account, screenshot: "header.png", revealQueries: false });

// without the header: a copy that runs somewhere else, and syok-ai.com when the file cannot be loaded
const own = async ({ page, assert }) => {
  await page.waitForSelector("#viewport canvas", { state: "attached" });
  assert.equal(await page.locator("#syh").count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.className), "");
  for (const sel of ["header.top", "#side-toggle", "#crumb-tool", "#top-tutorial", "#act-help", "#act-share"]) assert.equal(await shown(page, sel), true, sel);
};
const b = await runPage([{ name: "a copy that runs somewhere else keeps its own bar and asks for no header", async run(ctx) {
  await own(ctx);
  ctx.assert.equal(ctx.responses.some((r) => r.url.includes("syok-header.js")), false);
} }], { screenshot: "header-own.png", revealQueries: false });
const c = await runPage([{ name: "when the header cannot be loaded the page's own bar comes back", run: own }],
  { initScript, screenshot: "header-missing.png", revealQueries: false, expectedFailures: [/HTTP 404: .*\/syok-header\.js/, { re: /request failed: .*\/syok-header\.js/, optional: true }, { re: /console error: Failed to load resource/, optional: true }] });
process.exit(a.ok && b.ok && c.ok ? 0 : 1);
