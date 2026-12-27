// "Draw the area on a small map" in headless Chrome, with the map hosts answered from the recorded tiles (test/fixtures/map/), so CI needs no
// internet. The small map is wider than the recorded box, so its two eastern tiles are tiny ones made here, and one street name is added to a
// recorded tile (the recorded ones were cut down to buildings and roads; layers of a vector tile simply follow one another).
import fs from "node:fs"; import { fileURLToPath } from "node:url"; import path from "node:path";
import { main } from "./page.mjs";
import { encodeTile, rect } from "../helpers/mvt-encode.mjs";
import { makeProjection } from "../../src/geo.mjs";
import { pointInShape } from "../../src/polygon.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = (f) => fs.readFileSync(path.join(here, "../fixtures/map", f));
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET" };
const OFM = "tiles.openfreemap.org", MH = "tiles.mapterhorn.com";
const PBF = "application/vnd.mapbox-vector-tile";
const names = Buffer.from(encodeTile({ layers: [{ name: "transportation_name", features: [{ type: "line", props: { class: "primary", name: "Jalan Contoh" }, geometry: [[[0, 4000], [4096, 4000]]] }] }] }));
const east = Buffer.from(encodeTile({ layers: [{ name: "building", features: [{ type: "polygon", props: {}, geometry: [rect(100, 100, 200, 200)] }] }] }));

const log = [], unexpected = [];
async function beforeGoto(page, srv) {
  await page.route((u) => !u.href.startsWith(srv.url) && !/^(data|blob):/.test(u.protocol), (route) => { unexpected.push(route.request().url()); route.abort("blockedbyclient"); });
  await page.route(`https://${OFM}/**`, (route) => {
    const u = new URL(route.request().url()); log.push(u.pathname);
    if (u.pathname === "/planet") return route.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: fx("tilejson.json") });
    const m = /\/14\/(12819|12820)\/(8048|8049)\.pbf$/.exec(u.pathname);
    if (!m) return route.fulfill({ status: 404, headers: CORS, contentType: "text/plain", body: "not found" });
    return route.fulfill({ status: 200, headers: CORS, contentType: PBF, body: m[1] === "12820" ? east : Buffer.concat([fx(`v14-12819-${m[2]}.mvt`), names]) });
  });
  await page.route(`https://${MH}/**`, (route) => { log.push(new URL(route.request().url()).pathname); route.fulfill({ status: 200, headers: CORS, contentType: "image/webp", body: fx("t12-3204-2012.webp") }); });
}

const status = (page) => page.innerText("#draw-status");
const attr = (page, name) => page.locator("#draw-map").getAttribute(`data-${name}`);
// the place on the screen of a point given in metres east and south of the point the map was shown for (the map is 1200 m wide)
async function at(page, x, z) {
  await page.evaluate(() => document.getElementById("draw-map").scrollIntoView({ block: "center" }));
  const b = await page.locator("#draw-map").boundingBox();
  return [b.x + ((x + 600) / 1200) * b.width, b.y + ((z + 600) / 1200) * b.height];
}
const tap = async (page, x, z) => page.mouse.click(...(await at(page, x, z)));
async function drag(page, a, b) {
  const from = await at(page, ...a); await page.mouse.move(...from); await page.mouse.down();
  await page.mouse.move(...(await at(page, ...b)), { steps: 5 }); await page.mouse.up();
}
async function press(page) {
  await page.evaluate(() => { document.getElementById("area-status").dataset.state = "idle"; });
  await page.click("#area-load"); await page.waitForFunction(() => ["done", "error"].includes(document.getElementById("area-status").dataset.state), null, { timeout: 90000 });
}
async function buildings(page) {
  await page.click("#save");
  await page.waitForFunction(() => /^Saved/.test(document.getElementById("status").textContent));
  return page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world).layers.build.items.filter((i) => i.kind === "extrusion"));
}
const fields = async (page) => [await page.inputValue("#area-lat"), await page.inputValue("#area-lon"), await page.inputValue("#area-side")].map(Number);
let inShape = 0;

const steps = [
  { name: "the box is closed and nothing is requested when the page opens, when it is opened, or before Show the map is pressed", async run({ page, assert }) {
    await page.waitForFunction(() => /^Ready\./.test(document.getElementById("status").textContent));
    assert.equal(await page.evaluate(() => document.getElementById("draw-area-box").open), false);
    await page.click("#draw-area-box > summary");
    await page.waitForTimeout(800);
    assert.deepEqual(log, []); assert.deepEqual(unexpected, []);
    assert.equal(await page.locator("#draw-use").isDisabled(), true);
  } },
  { name: "Show the map: one version request and the map tiles, a picture with buildings, roads and the credit", async run({ page, assert }) {
    await page.click("#draw-show");
    await page.waitForFunction(() => ["done", "error"].includes(document.getElementById("draw-status").dataset.state), null, { timeout: 90000 });
    assert.match(await status(page), /^Map ready/);
    assert.equal(log.length, 5, log.join(" ")); assert.equal(log[0], "/planet"); assert.ok(log.slice(1).every((p) => p.endsWith(".pbf")));
    assert.ok(Number(await attr(page, "buildings")) > 40); assert.ok(Number(await attr(page, "roads")) > 100);
    assert.equal(await page.locator("#draw-credit").isVisible(), true);
    assert.match(await page.innerText("#draw-credit"), /OpenStreetMap contributors \(ODbL\).*OpenFreeMap.*OpenMapTiles/);
    await page.locator("#draw-map").screenshot({ path: path.join(here, "out", "draw-area-map.png") });
  } },
  { name: "a rectangle by dragging the mouse shows the preview numbers; a tiny one is refused and leaves nothing", async run({ page, assert }) {
    await drag(page, [-30, -30], [30, 30]);
    assert.match(await status(page), /at least 100 m each way\. Drag again\./); assert.equal(await attr(page, "corners"), "0"); assert.equal(await page.locator("#draw-use").isDisabled(), true);
    await drag(page, [-200, -150], [150, 100]);
    assert.equal(await attr(page, "closed"), "true", await status(page));
    const t = await page.innerText("#draw-preview");
    const m = /^Size: (\d+) m by (\d+) m\. Area: ([\d,]+) square metres\. The ground is a square (\d+) m wide\. Loading asks for (\d+) map tiles?, (\d+) ground height tiles? and 1 small version file, at most ([\d.]+) MB\. Rough time: not measured yet in this browser\./.exec(t);
    assert.ok(m, t);
    assert.ok(Math.abs(m[1] - 350) <= 8 && Math.abs(m[2] - 250) <= 8, t);
    assert.deepEqual([m[5], m[6]], ["2", "1"]);
    assert.equal(log.length, 5, "drawing and previewing ask for nothing");
  } },
  { name: "Use this area fills the fields, Load keeps only the buildings inside the shape, and the preview told the truth about the downloads", async run({ page, assert }) {
    await page.click("#draw-clear");
    for (const [x, z] of [[-180, -170], [160, -150], [0, 0], [170, 180], [-170, 160]]) await tap(page, x, z);
    assert.equal(await attr(page, "corners"), "5");
    await tap(page, -180, -170);                                             // the first corner closes it
    assert.equal(await attr(page, "closed"), "true", await status(page));
    await page.click("#draw-use");
    const [lat, lon, side] = await fields(page);
    assert.ok(side >= 350 && side <= 362, "side " + side); assert.ok(Math.abs(lat - 3.139) < 0.001 && Math.abs(lon - 101.6869) < 0.001);
    assert.match(await page.textContent("#area-status"), /Your drawn area is filled in/);
    await page.evaluate(() => document.addEventListener("syok:area-loaded", (e) => { window.__loaded = e.detail; }));
    log.length = 0;
    await press(page);
    const said = await page.innerText("#area-status");
    assert.match(said, /^Loaded \d+ buildings/); assert.match(said, /Only what lies inside your drawn shape was kept\./);
    assert.equal(log.length, 4, "1 version, 2 map tiles, 1 ground tile: " + log.join(" "));
    const d = await page.evaluate(() => window.__loaded);
    assert.equal(d.polygon.length, 5); assert.equal(d.sideMetres, side); assert.ok(Array.isArray(d.streets) && d.report && Array.isArray(d.notes));
    const proj = makeProjection(lat, lon), shape = d.polygon.map(([a, o]) => { const p = proj.toScene(a, o); return [p.x, p.z]; });
    const kept = await buildings(page);
    inShape = kept.length;
    assert.ok(inShape > 0);
    const outside = kept.filter((b) => !pointInShape(b.position[0], b.position[2], shape)).filter((b) => ![[0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1]].some(([x, z]) => pointInShape(b.position[0] + x, b.position[2] + z, shape)));
    assert.deepEqual(outside.map((b) => b.position), [], "no building outside the shape");
    await page.locator("#viewport").screenshot({ path: path.join(here, "out", "draw-area-loaded.png") });
  } },
  { name: "Clear forgets the shape: the same square then loads more buildings, and the preview now has a measured time", async run({ page, assert }) {
    await page.click("#draw-clear");
    await press(page);
    assert.doesNotMatch(await page.innerText("#area-status"), /drawn shape/);
    const all = await buildings(page);
    assert.ok(all.length > inShape, `${all.length} in the square, ${inShape} inside the shape`);
    await drag(page, [-200, -150], [150, 100]);
    assert.match(await page.innerText("#draw-preview"), /Rough time: about \d+ s, as your last load here took \(4 downloads\)\./);
  } },
  { name: "edges that cross are refused, and Undo last corner and Clear change the shape", async run({ page, assert }) {
    await page.click("#draw-clear");
    for (const [x, z] of [[-200, -200], [200, 200], [200, -200], [-200, 200]]) await tap(page, x, z);
    await page.click("#draw-finish");
    assert.match(await status(page), /Two edges of the shape cross or touch\./);
    assert.equal(await attr(page, "closed"), "false"); assert.equal(await page.locator("#draw-use").isDisabled(), true); assert.equal(await page.innerText("#draw-preview"), "");
    await page.click("#draw-undo");
    assert.equal(await attr(page, "corners"), "3");
    await page.click("#draw-finish");
    assert.equal(await attr(page, "closed"), "true", await status(page)); assert.equal(await page.locator("#draw-use").isDisabled(), false);
    await page.click("#draw-clear");
    assert.equal(await attr(page, "corners"), "0"); assert.equal(await page.locator("#draw-use").isDisabled(), true);
  } },
  { name: "a shape by keyboard only: arrows move the cross, Enter places, Backspace undoes, F finishes, Escape clears", async run({ page, assert }) {
    await page.focus("#draw-map");
    const keys = async (k, n = 1) => { for (let i = 0; i < n; i++) await page.keyboard.press(k); };
    await keys("Shift+ArrowLeft", 3); await keys("Shift+ArrowUp", 2);
    assert.match(await status(page), /^Cross: 150 m west, 100 m north of the point\./);
    await keys("Enter"); await keys("Shift+ArrowRight", 6); await keys("Enter"); await keys("Shift+ArrowDown", 4); await keys("Enter"); await keys("Shift+ArrowLeft", 2); await keys("Enter");
    assert.equal(await attr(page, "corners"), "4");
    await keys("Backspace"); assert.equal(await attr(page, "corners"), "3");
    await keys("Shift+ArrowLeft", 4); await keys("Enter");
    await keys("f");
    assert.equal(await attr(page, "closed"), "true", await status(page));
    assert.match(await page.innerText("#draw-preview"), /^Size: 300 m by 200 m\./);
    await keys("Escape"); assert.equal(await attr(page, "corners"), "0");
  } },
  { name: "a 380 px wide window: the map and its buttons fit, with no sideways scroll, and a rectangle can still be drawn", async run({ page, assert }) {
    await page.setViewportSize({ width: 380, height: 760 });
    await page.waitForTimeout(500);
    await page.isVisible("#draw-map");                                        // opens the panel again if the narrow layout closed it
    await drag(page, [-250, -250], [250, 250]);
    assert.equal(await attr(page, "closed"), "true", await status(page));
    const r = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, parts: ["draw-map", "draw-show", "draw-use", "draw-clear", "draw-credit", "draw-preview"].map((id) => { const b = document.getElementById(id).getBoundingClientRect(); return [id, b.left, b.right, b.width]; }) }));
    assert.ok(r.page <= 380, "page width " + r.page);
    for (const [id, left, right, width] of r.parts) assert.ok(width > 0 && left >= 0 && right <= 380, `${id}: ${left} to ${right}`);
    assert.equal(await page.locator("#draw-credit").isVisible(), true);
    await page.locator("#draw-area-box").screenshot({ path: path.join(here, "out", "draw-area-380.png") });
    assert.deepEqual(unexpected, []);
  } },
];
await main(steps, { screenshot: "draw-area.png", beforeGoto, timeout: 90000 });
