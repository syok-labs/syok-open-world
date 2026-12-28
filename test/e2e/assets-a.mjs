// e2e: the "Free assets" shelf. Poly Haven's three hosts are answered by a stand-in from the trimmed recorded lists in
// test/fixtures/polyhaven/ with a tiny made-up picture, so CI needs no internet and no real Poly Haven picture is used.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { main, OUT, goRoute, openAdvanced } from "./page.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = (f) => JSON.parse(fs.readFileSync(path.join(here, "../fixtures/polyhaven", f), "utf8"));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpUuQAAAABJRU5ErkJggg==", "base64");
const CORS = { "access-control-allow-origin": "*" };
const lists = { hdris: fx("assets_hdris.json"), textures: fx("assets_textures.json"), models: fx("assets_models.json") };
// one thing that is over the import limits
lists.models.Huge_Statue = { ...lists.models.ArmChair_01, name: "Huge Statue", polycount: 2500000 };

const mode = { down: true };
const log = [], unexpected = [];
const asked = (re) => log.filter((u) => re.test(u)).length;

async function beforeGoto(page, srv) {
  await page.route((u) => !u.href.startsWith(srv.url) && !/^(data|blob):/.test(u.protocol), (route) => { unexpected.push(route.request().url()); route.abort("blockedbyclient"); });
  await page.route("https://cdn.polyhaven.com/**", (route) => { log.push(route.request().url()); return route.fulfill({ status: 200, headers: CORS, contentType: "image/png", body: PNG }); });
  await page.route("https://api.polyhaven.com/**", (route) => {
    const u = new URL(route.request().url()); log.push(u.href);
    if (mode.down) return route.fulfill({ status: 500, headers: CORS, contentType: "text/plain", body: "down" });
    const type = u.searchParams.get(u.pathname === "/search" ? "type" : "t");
    const body = u.pathname === "/search" ? { results: Object.keys(lists[type]).filter((id) => lists[type][id].name.toLowerCase().includes(u.searchParams.get("q").toLowerCase())).map((slug) => ({ slug, score: 1 })) } : lists[type];
    return route.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: JSON.stringify(body) });
  });
}

const open = (page) => page.evaluate(() => document.getElementById("assets-box").open && document.getElementById("side-panel").dataset.open === "true");
// Settings > Advanced: the connection switch, ticked and applied as a person would, then back to the Scene Builder.
const connection = async (page, off) => {
  await openAdvanced(page);
  await page.setChecked("#adv-connections-off", off);
  await page.check("#adv-consent"); await page.click("#adv-apply");
  await page.waitForFunction((o) => document.getElementById("settings-panel").dataset.connectionsOff === String(o), off);
};
const toShelf = async (page) => { await goRoute(page, "scene-builder"); await page.click("#rail-more"); await page.click("#more-assets"); };
const ofPoly = (page) => page.$$eval("img", (n) => n.filter((i) => /polyhaven/i.test(i.src)).length);
const OFF_LINE = /^Free assets are turned off because the connection switch in Settings > Advanced is off\./;
const names = (page) => page.$$eval("#assets-grid .assets-card span", (n) => n.map((s) => s.textContent));
const cards = (page) => page.waitForSelector("#assets-grid .assets-card", { state: "visible" });
const status = (page) => page.textContent("#assets-status");
const fits = async (page, assert, tag) => {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${tag}: no sideways scroll`);
  const r = await page.evaluate(() => { const g = document.getElementById("assets-grid"), a = g.getBoundingClientRect(), s = document.getElementById("side-panel").getBoundingClientRect(); return { inside: a.left >= s.left - 1 && a.right <= s.right + 1 && s.right <= innerWidth + 1 && s.left >= 0, wide: g.scrollWidth <= g.clientWidth }; });
  assert.deepEqual(r, { inside: true, wide: true }, `${tag}: the shelf is inside its panel`);
};
const badTips = (page) => page.$$eval("#assets-box summary, #assets-box button, #assets-box input, #library-assets, #more-assets", (all) => all.filter((n) => { const t = (n.dataset.tip ?? "").trim(), words = t.split(/\s+/).length; return !(words >= 3 && words <= 20 && t.endsWith(".") && t !== n.textContent.trim()); }).map((n) => n.outerHTML.slice(0, 120)));

const steps = [
  { name: "nothing is asked of Poly Haven before the shelf is opened, not even with the panel column showing", async run({ page, assert }) {
    await page.waitForSelector("#viewport canvas", { state: "attached" });
    await page.locator("#door-skip").click();
    await page.click('#steps .step[data-step="build"]');
    assert.equal(await page.locator("#assets-box > summary").isVisible(), true);
    assert.equal((await page.textContent("#assets-box > summary")).trim(), "Free assets from Poly Haven");
    await page.waitForTimeout(300);
    assert.deepEqual(log, []);
  } },
  { name: "when Poly Haven cannot be reached there is one plain line and the page goes on; Try again then works", async run({ page, assert }) {
    await page.click("#assets-box > summary");
    await page.waitForSelector("#assets-again", { state: "visible" });
    const line = await status(page);
    assert.match(line, /Poly Haven/);
    assert.ok(!/\n|HTTP|500|fetch|CORS/i.test(line), line);
    assert.equal(await page.locator("#nl-input").isEnabled(), true);
    mode.down = false;
    await page.click("#assets-again");
    await cards(page);
    assert.equal(await status(page), "");
  } },
  { name: "three tabs show the recorded entries in groups, with pictures from Poly Haven's picture server", async run({ page, assert }) {
    assert.deepEqual(await page.$$eval('#assets-box [role="tab"]', (n) => n.map((b) => b.textContent)), ["Skies", "Materials", "Things", "Fab"]);   // updated: the Fab tab is always there (test/e2e/fab.mjs)
    assert.deepEqual((await names(page)).sort(), Object.values(lists.hdris).map((a) => a.name).sort());
    assert.ok(await page.locator("#assets-grid h3").count() >= 1, "grouped");
    const pictures = await page.$$eval("#assets-grid img", (n) => n.map((i) => [i.loading, new URL(i.src).host]));
    assert.ok(pictures.every(([loading, host]) => loading === "lazy" && host === "cdn.polyhaven.com"));
    await page.focus("#assets-tab-sky"); await page.keyboard.press("ArrowRight");
    await page.waitForFunction((n) => document.querySelector("#assets-grid .assets-card span")?.textContent && document.getElementById("assets-tab-material").getAttribute("aria-selected") === "true" && document.querySelectorAll("#assets-grid .assets-card").length === n, Object.keys(lists.textures).length);
    assert.deepEqual((await names(page)).sort(), Object.values(lists.textures).map((a) => a.name).sort());
    await page.click("#assets-tab-thing");
    await page.waitForSelector('#assets-grid [data-id="ArmChair_01"]');
    assert.deepEqual((await names(page)).sort(), Object.values(lists.models).map((a) => a.name).sort());
  } },
  { name: "a thing that is too detailed is greyed with a plain reason and cannot be picked", async run({ page, assert }) {
    const big = '#assets-grid [data-id="Huge_Statue"]';
    assert.equal(await page.getAttribute(big, "aria-disabled"), "true");
    assert.match(await page.textContent(big), /Too detailed for this page/);
    assert.match(await page.getAttribute(big, "data-tip"), /too detailed/);
    await page.evaluate(() => { document.getElementById("assets-status").textContent = ""; });
    await page.click(big, { force: true });
    assert.equal(await status(page), "");
  } },
  { name: "one search is asked, after a pause in typing", async run({ page, assert }) {
    const before = asked(/\/search/);
    await page.locator("#assets-search").pressSequentially("arm", { delay: 60 });
    assert.equal(asked(/\/search/), before, "nothing while typing");
    await page.waitForFunction(() => document.querySelectorAll("#assets-grid h3").length === 0 && document.querySelectorAll("#assets-grid .assets-card").length > 0);
    assert.equal(asked(/\/search/), before + 1);
    assert.ok((await names(page)).every((n) => /arm/i.test(n)));
    await page.fill("#assets-search", "zzzz");
    await page.waitForFunction(() => /No things match/.test(document.getElementById("assets-status").textContent));
    await page.fill("#assets-search", "");
    await page.waitForSelector("#assets-grid h3");
    assert.deepEqual(await badTips(page), []);
  } },
  { name: "with no action registered a pick says so; a registered action is called once, however often it is pressed", async run({ page, assert }) {
    const chair = '#assets-grid [data-id="ArmChair_01"]';
    // updated: things now have a real action (assets-things.js), so "no action" is made by taking it away first; the check itself is unchanged
    await page.evaluate(async () => { const { registerAssetAction } = await import(new URL("editor/assets-actions.js", location.href).href); registerAssetAction("thing", null); });
    await page.click(chair);
    assert.equal(await status(page), "This kind cannot be used yet.");
    await page.evaluate(async () => {
      const { registerAssetAction } = await import(new URL("editor/assets-actions.js", location.href).href);
      window.picks = [];
      registerAssetAction("thing", (entry, { say }) => new Promise((done) => { window.picks.push(entry.id); say("Downloading 12 MB."); window.finish = () => done({ ok: true, message: "Arm Chair 01 is in your world." }); }));
    });
    await page.click(chair);
    assert.equal(await status(page), "Downloading 12 MB.");
    await page.click(chair, { force: true });
    await page.click('#assets-grid [data-id="BarberShopChair_01"]', { force: true });
    assert.deepEqual(await page.evaluate(() => window.picks), ["ArmChair_01"]);
    await page.evaluate(() => window.finish());
    await page.waitForFunction(() => /is in your world/.test(document.getElementById("assets-status").textContent));
    assert.equal(await page.getAttribute(chair, "aria-disabled"), null);
  } },
  { name: "the Library's button, the More menu, the address and the words box each open the shelf", async run({ page, assert, url }) {
    const shut = () => page.evaluate(() => { document.getElementById("assets-box").open = false; document.getElementById("side-close").click(); });
    await shut();
    await goRoute(page, "library");
    assert.deepEqual(await badTips(page), []);
    await page.click("#library-assets");
    await page.waitForSelector("#route-scene-builder:not([hidden])");
    assert.equal(await open(page), true, "Library");
    await shut();
    await page.click("#rail-more"); await page.click("#more-assets");
    assert.equal(await open(page), true, "More menu");
    await shut();
    await page.fill("#nl-input", "give me a real sky"); await page.press("#nl-input", "Enter");
    await page.waitForFunction(() => document.getElementById("assets-box").open);
    await cards(page);
    // a fresh visit by the address
    await page.goto("about:blank");
    await page.goto(url + "#/scene-builder/free-assets", { waitUntil: "load" });
    await cards(page);
    assert.equal(await open(page), true, "address");
    // a first visitor who arrives by the address sees the shelf too, not the start card over it
    await page.evaluate(() => { localStorage.removeItem("syok-open-world:door"); localStorage.removeItem("syok-open-world:syok-open-world-project"); });
    await page.reload({ waitUntil: "load" });
    await cards(page);
    await page.waitForTimeout(300);
    assert.equal(await page.locator("#assets-grid .assets-card").first().isVisible(), true, "first visit");
    assert.equal(await page.evaluate(() => document.documentElement.dataset.doorOpen === "true"), false);
  } },
  ...[[1536, 864], [390, 844]].map(([width, height]) => ({ name: `the shelf fits at ${width}x${height}`, async run({ page, assert }) {
    await page.setViewportSize({ width, height });
    await cards(page);
    await page.locator("#assets-box").scrollIntoViewIfNeeded();
    await fits(page, assert, `${width}`);
    await page.screenshot({ path: path.join(OUT, `assets-shelf-${width}.png`) });
  } })),
  { name: "switching the connection off with the shelf open clears the pictures at once and asks Poly Haven for nothing", async run({ page, assert }) {
    await page.setViewportSize({ width: 1280, height: 640 });
    await toShelf(page);
    await cards(page);
    assert.ok(await ofPoly(page) > 0);
    // counted at the moment Apply is pressed, so nothing after it can slip through
    await page.evaluate(() => document.getElementById("adv-apply").addEventListener("click", () => { window.__after = document.querySelectorAll("#assets-grid img").length; }));
    const before = log.length;
    await connection(page, true);
    assert.equal(await page.evaluate(() => window.__after), 0, "gone as soon as Apply has run");
    await toShelf(page);
    await page.waitForSelector("#assets-again", { state: "visible" });
    assert.match(await status(page), OFF_LINE);
    assert.equal(await page.locator("#assets-grid > *").count(), 0, "no list");
    assert.equal(await ofPoly(page), 0);
    assert.equal(log.length, before);
  } },
  { name: "with the connection off a fresh visit shows only the plain line: no list, no picture, no request, through tabs, search and Try again", async run({ page, assert, url }) {
    const before = log.length;
    await page.goto("about:blank");
    await page.goto(url + "#/scene-builder/free-assets", { waitUntil: "load" });
    await page.waitForSelector("#assets-again", { state: "visible" });
    assert.match(await status(page), OFF_LINE);
    for (const press of ["#assets-tab-material", "#assets-tab-thing", "#assets-again"]) await page.click(press);
    await page.fill("#assets-search", "arm"); await page.press("#assets-search", "Enter");
    await page.waitForTimeout(700);
    assert.match(await status(page), OFF_LINE);
    assert.equal(await page.locator("#assets-grid > *").count(), 0);
    assert.equal(await ofPoly(page), 0);
    assert.equal(log.length, before);
    // updated: clearing the search box starts the shelf's short wait before it asks again. That wait is let run out here, with the switch still
    // off, so the next step always starts from the plain line (it used to pass or fail by whether the wait ended before the switch was back on).
    await page.fill("#assets-search", "");
    await page.waitForTimeout(700);
    assert.match(await status(page), OFF_LINE);
    assert.equal(log.length, before);
  } },
  { name: "switched back on, Try again fills the shelf", async run({ page, assert }) {
    await connection(page, false);
    await toShelf(page);
    await page.waitForSelector("#assets-again", { state: "visible" });
    await page.click("#assets-again");
    await cards(page);
    assert.equal(await status(page), "");
    assert.ok(await ofPoly(page) > 0);
  } },
  { name: "no request went anywhere else", async run({ assert }) { assert.deepEqual(unexpected, []); } },
];

await main(steps, { screenshot: "assets-a.png", beforeGoto, revealQueries: false, expectedFailures: [/HTTP 500: https:\/\/api\.polyhaven\.com/, /console error: Failed to load resource.*500/] });
