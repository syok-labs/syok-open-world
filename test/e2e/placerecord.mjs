// e2e: the record of the real place, and resume. The map hosts are answered from the recorded tiles (test/fixtures/map/); one building tile
// fails at first. Checks the plain message, that a second try asks only for the missing tile, "Load what arrived", the "About this place"
// box, Copy credits, save and reload, Undo, and a 380 px wide window. No real network.
import fs from "node:fs"; import { fileURLToPath } from "node:url"; import path from "node:path";
import { main, reveal } from "./page.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = (f) => fs.readFileSync(path.join(here, "../fixtures/map", f));
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET" };
let failing = "8049";
const log = [], unexpected = [];

async function beforeGoto(page, srv) {
  await page.route((u) => !u.href.startsWith(srv.url) && !/^(data|blob):/.test(u.protocol), (route) => { unexpected.push(route.request().url()); route.abort("blockedbyclient"); });
  await page.route("https://tiles.openfreemap.org/**", (route) => {
    const p = new URL(route.request().url()).pathname; log.push(p);
    if (p === "/planet") return route.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: fx("tilejson.json") });
    const m = /\/14\/12819\/(8048|8049)\.pbf$/.exec(p);
    if (!m || failing === m[1]) return route.fulfill({ status: 500, headers: CORS, contentType: "text/plain", body: "boom" });
    return route.fulfill({ status: 200, headers: CORS, contentType: "application/vnd.mapbox-vector-tile", body: fx(`v14-12819-${m[1]}.mvt`) });
  });
  await page.route("https://tiles.mapterhorn.com/**", (route) => { log.push(new URL(route.request().url()).pathname); route.fulfill({ status: 200, headers: CORS, contentType: "image/webp", body: fx("t12-3204-2012.webp") }); });
}
const settled = (page) => page.waitForFunction(() => ["done", "error", "partial"].includes(document.getElementById("area-status").dataset.state), null, { timeout: 60000 });
async function press(page, id) { await reveal(page, id); await page.click(id); await settled(page); }
const state = (page) => page.locator("#area-status").getAttribute("data-state");
const shapes = (page) => page.evaluate(() => Number(document.getElementById("viewport").dataset.shapes));
async function savedWorld(page) {
  await reveal(page, "#save");
  await page.click("#save");
  await page.waitForFunction(() => /^Saved/.test(document.getElementById("status").textContent));
  return page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
}
async function openPlace(page) { await reveal(page, "#about-place-box > summary"); if (!await page.evaluate(() => document.getElementById("about-place-box").open)) await page.click("#about-place-box > summary"); }
let before = 0;

const steps = [
  { name: "page load asks the map hosts for nothing; About this place says there is no place yet; the choice buttons are hidden", async run({ page, assert }) {
    await page.waitForFunction(() => /^Ready\./.test(document.getElementById("status").textContent));
    assert.deepEqual(log, []);
    assert.match(await page.textContent("#place-body"), /This world has no real place yet/);
    await reveal(page, "#area-load");
    assert.equal(await page.isVisible("#area-retry"), false);
    before = await shapes(page);
  } },
  { name: "one building tile fails: a plain message says which part is missing and nothing in the world changes", async run({ page, assert }) {
    await press(page, "#area-load");
    assert.equal(await state(page), "partial", await page.innerText("#area-status"));
    assert.match(await page.innerText("#area-status"), /^Part of the area did not arrive: 1 of 2 building and road tiles \(unexpected status 500\)\. Buildings and roads did not load for the south[a-z-]* part of the area \(about \d+% of it\)\. Nothing in the world has changed yet\./);
    assert.equal(await shapes(page), before);
    assert.equal(await page.isVisible("#area-retry"), true); assert.equal(await page.isVisible("#area-load-arrived"), true);
  } },
  { name: "Try the missing parts again asks for the missing tile only (still failing), then loads everything once it answers", async run({ page, assert }) {
    log.length = 0;
    await press(page, "#area-retry");
    assert.equal(await state(page), "partial");
    assert.deepEqual(log, ["/planet/20261220_080001_pt/14/12819/8049.pbf"]);
    failing = ""; log.length = 0;
    await press(page, "#area-retry");
    assert.equal(await state(page), "done", await page.innerText("#area-status"));
    assert.deepEqual(log, ["/planet/20261220_080001_pt/14/12819/8049.pbf"]);
    assert.match(await page.innerText("#area-status"), /^Loaded 43 buildings and 185 road pieces with terrain\./);
    assert.equal(await page.isVisible("#area-retry"), false);
    const w = await savedWorld(page);
    assert.deepEqual(w.place.counts, { buildings: 43, roads: 185 }); assert.deepEqual(w.place.missing, []);
    assert.equal(w.place.name, "central Kuala Lumpur");
    assert.deepEqual(w.place.sources.map((s) => s.id), ["osm_ofm", "terrain_mapterhorn"]);
    assert.equal(w.place.sources[0].dataVersion, "20261220_080001_pt");
  } },
  { name: "About this place shows the date of the map data, the counts and the credits, and Copy credits copies them", async run({ page, assert }) {
    await openPlace(page);
    const text = await page.innerText("#place-body");
    for (const re of [/central Kuala Lumpur/, /Map data from 20 December 2026\./, /43 buildings and 185 road pieces/, /Nothing was reported missing\./, /Open Database Licence/, /Mapterhorn/]) assert.match(text, re);
    await page.evaluate(() => { window.__copied = []; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { window.__copied.push(t); } } }); });
    await page.click("#place-copy");
    await page.waitForFunction(() => document.getElementById("place-copied").textContent === "Credits copied.");
    const [copied] = await page.evaluate(() => window.__copied);
    assert.match(copied, /OpenStreetMap contributors[\s\S]*\n.*Mapterhorn/);
    await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async () => { throw new Error("no"); } } }));
    await page.click("#place-copy");
    await page.waitForSelector("#place-credits-text:not([hidden])");
    assert.equal(await page.inputValue("#place-credits-text"), copied);
  } },
  { name: "Undo takes the record back with the load, Redo returns it", async run({ page, assert }) {
    await reveal(page, "#undo"); await page.click("#undo");
    assert.equal(await shapes(page), before);
    assert.match(await page.textContent("#place-body"), /no real place yet/);
    await reveal(page, "#redo"); await page.click("#redo");
    assert.match(await page.textContent("#place-body"), /central Kuala Lumpur/);
  } },
  { name: "Load what arrived builds the good part, asks for nothing, writes down what is missing, and it survives save and reload", async run({ page, assert }) {
    failing = "8048";
    await press(page, "#area-load");
    assert.equal(await state(page), "partial");
    log.length = 0;
    await press(page, "#area-load-arrived");
    assert.equal(await state(page), "done", await page.innerText("#area-status"));
    assert.deepEqual(log, [], "no request");
    assert.match(await page.innerText("#area-status"), /did not load for the north/);
    const w = await savedWorld(page);
    assert.match(w.place.missing[0], /^Buildings and roads did not load for the north/);
    assert.ok(w.place.counts.buildings < 43 || w.place.counts.roads < 185);
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => /^Ready\./.test(document.getElementById("status").textContent));
    await reveal(page, "#load"); await page.click("#load");
    await page.waitForFunction(() => /North|north/.test(document.getElementById("place-body").textContent));
    assert.deepEqual((await savedWorld(page)).place, w.place, "the saved world opened again with the record");
    await openPlace(page);
    assert.match(await page.innerText("#place-missing"), /did not load for the north/);
  } },
  { name: "380 px wide: the choice and the About box fit with no sideways scroll", async run({ page, assert }) {
    await page.setViewportSize({ width: 380, height: 800 });
    failing = "8049";
    await press(page, "#area-load");
    assert.equal(await state(page), "partial");
    const wide = () => page.evaluate(() => [...document.querySelectorAll("#area-panel, #about-place-box, #area-panel button, #about-place-box button")].filter((n) => n.offsetParent).map((n) => n.getBoundingClientRect().right).reduce((a, b) => Math.max(a, b), document.documentElement.scrollWidth));
    assert.ok(await wide() <= 380, "width " + await wide());
    await openPlace(page);
    assert.ok(await wide() <= 380, "width " + await wide());
    await page.locator("#side-panel").screenshot({ path: path.join(here, "out", "placerecord-380.png") });
    assert.deepEqual(unexpected, []);
  } },
];
await main(steps, {
  screenshot: "placerecord.png", beforeGoto, timeout: 60000,
  expectedFailures: [/HTTP 500: https:\/\/tiles\.openfreemap\.org\//, { browser: "chromium", optional: true, re: /request failed: https:\/\/tiles\.openfreemap\.org\/.*ERR_ABORTED/ }, // the loader stops reading a refused answer
    { browser: "chromium", re: /console error: Failed to load resource: the server responded with a status of 500/ }],
});
