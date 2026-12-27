// "Find a street in this area" e2e: after an area is loaded (the three map hosts answered from recorded fixtures, with a street-name layer added to
// the building tile at run time, because the recorded tiles keep only buildings and roads), the box finds names from the loaded tiles with NO request,
// ranks and ignores case and accents, flies the camera to the street, and the phone width does not scroll sideways.
import fs from "node:fs"; import { fileURLToPath } from "node:url"; import path from "node:path";
import { main } from "./page.mjs";
import { terrariumPng, encodeTile } from "../helpers/mvt-encode.mjs";
import { makeProjection } from "../../src/geo.mjs";
import { latLonToTileFloat } from "../../src/elevation.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = (f) => fs.readFileSync(path.join(here, "../fixtures/map", f));
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET" };
const OFM = "tiles.openfreemap.org", MH = "tiles.mapterhorn.com", AWS = "elevation-tiles-prod.s3.amazonaws.com";
const awsPng = Buffer.from(terrariumPng(256, (x) => 40 + x * 0.05));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const proj = makeProjection(3.139, 101.6869);
const pxIn = (ty, east, north) => { const ll = proj.toLatLon(east, north), f = latLonToTileFloat(ll.lat, ll.lon, 14); return [Math.round((f.x - 12819) * 4096), Math.round((f.y - ty) * 4096)]; };
const names = (ty, list) => Buffer.from(encodeTile({ layers: [{ name: "transportation_name", features: list.map(([name, e0, n, e1]) => ({ type: "line", props: { name, class: "tertiary" }, geometry: [[pxIn(ty, e0, n), pxIn(ty, e1, n)]] })) }] }));
const withNames = { 8048: Buffer.concat([fx("v14-12819-8048.mvt"), names(8048, [["Jalan Tun Razak", -100, 200, 100]])]),
  8049: Buffer.concat([fx("v14-12819-8049.mvt"), names(8049, [["Lorong Ünik", -60, -100, 60], ["Jalan Pudu", -200, -200, -100]])]) };

const log = [], unexpected = [];
async function beforeGoto(page, srv) {
  await page.route((u) => !u.href.startsWith(srv.url) && !/^(data|blob):/.test(u.protocol), (route) => { unexpected.push(route.request().url()); route.abort("blockedbyclient"); });
  const serve = (host, answer) => page.route(`https://${host}/**`, async (route) => { const u = new URL(route.request().url()); log.push(`${host}${u.pathname}`); await sleep(20); await answer(route, u); });
  await serve(OFM, async (route, u) => {
    if (u.pathname === "/planet") return route.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: fx("tilejson.json") });
    const m = /^\/planet\/20261220_080001_pt\/14\/12819\/(8048|8049)\.pbf$/.exec(u.pathname);
    if (!m) return route.fulfill({ status: 404, headers: CORS, contentType: "text/plain", body: "not found" });
    return route.fulfill({ status: 200, headers: CORS, contentType: "application/vnd.mapbox-vector-tile", body: withNames[m[1]] });
  });
  await serve(MH, async (route) => route.fulfill({ status: 200, headers: CORS, contentType: "image/webp", body: fx("t12-3204-2012.webp") }));
  await serve(AWS, async (route) => route.fulfill({ status: 200, headers: CORS, contentType: "image/png", body: awsPng }));
}
const opts = (page) => page.$$eval("#street-list li", (l) => l.map((x) => x.textContent));
const status = (page) => page.innerText("#street-status");
let afterLoad = 0;

const steps = [
  { name: "before an area is loaded the street box is switched off and says so", async run({ page, assert }) {
    await page.waitForFunction(() => /^Ready\./.test(document.getElementById("status").textContent));
    assert.equal(await page.isDisabled("#street-input"), true);
    assert.match(await status(page), /Load an area, then type a street name/);
    assert.equal(await page.locator("#street-box label").innerText(), "Find a street in this area");
  } },
  { name: "after Load this area the box is on and counts the three street names in the loaded tiles", async run({ page, assert }) {
    await page.click("#area-load");
    await page.waitForFunction(() => document.getElementById("area-status").dataset.state === "done", null, { timeout: 60000 });
    assert.equal(await page.isDisabled("#street-input"), false);
    assert.match(await status(page), /^3 named streets ready\. Type at least 2 letters\./);
    afterLoad = log.length;
  } },
  { name: "typing finds a street whatever the case or accent, ranks exact above prefix above contains, and makes no request", async run({ page, assert }) {
    await page.focus("#street-input");
    await page.fill("#street-input", "j");
    assert.deepEqual(await opts(page), [], "one letter finds nothing");
    await page.fill("#street-input", "RAZAK");
    assert.deepEqual(await opts(page), ["Jalan Tun Razak (tertiary)"]);
    await page.fill("#street-input", "unik");
    assert.deepEqual(await opts(page), ["Lorong Ünik (tertiary)"]);
    await page.fill("#street-input", "jalan");
    assert.equal((await opts(page)).length, 2, "Jalan Tun Razak and Jalan Pudu");
    await page.fill("#street-input", "jalan pudu");
    assert.deepEqual(await opts(page), ["Jalan Pudu (tertiary)"]);
    await page.fill("#street-input", "zzzz");
    assert.match(await status(page), /No street with that name/);
    assert.deepEqual(log.slice(afterLoad), [], "searching asked no server for anything");
    assert.deepEqual(unexpected, []);
  } },
  { name: "Enter flies the camera to the street: the view target ends on the street point, with no request", async run({ page, assert }) {
    await page.fill("#street-input", "razak");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("viewport").dataset.flownTo, null, { timeout: 10000 });
    const [x, y, z] = (await page.evaluate(() => document.getElementById("viewport").dataset.flownTo)).split(",").map(Number);
    assert.ok(Math.abs(x) < 2 && Math.abs(z + 200) < 2, `target ${x},${z} should be near 0,-200`);
    assert.ok(Number.isFinite(y));
    assert.match(await status(page), /^Flying to Jalan Tun Razak\./);
    assert.equal(await page.isHidden("#street-list"), true, "the list closes after a pick");
    await page.evaluate(() => { delete document.getElementById("viewport").dataset.flownTo; });
    await page.fill("#street-input", "pudu"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("viewport").dataset.flownTo, null, { timeout: 10000 });
    const [x2, , z2] = (await page.evaluate(() => document.getElementById("viewport").dataset.flownTo)).split(",").map(Number);
    assert.ok(Math.abs(x2 + 150) < 2 && Math.abs(z2 - 200) < 2, `target ${x2},${z2} should be near -150,200`);
    assert.deepEqual(log.slice(afterLoad), [], "still no request");
  } },
  { name: "Undo of the load takes the street list, the credit and About this place away; Redo brings them back", async run({ page, assert }) {
    const credit = () => page.textContent("#area-credit");
    assert.match(await credit(), /Credit saved with this project/);
    assert.doesNotMatch(await page.textContent("#place-body"), /no real place yet/);
    await page.locator("#undo").scrollIntoViewIfNeeded(); await page.click("#undo");
    assert.equal(await page.isDisabled("#street-input"), true);
    assert.equal(await page.inputValue("#street-input"), "");
    assert.match(await status(page), /Load an area, then type a street name/);
    assert.equal(await credit(), "");
    assert.match(await page.textContent("#area-status"), /No loaded area is in the world now/);
    assert.match(await page.textContent("#place-body"), /no real place yet/);
    await page.click("#redo");
    assert.equal(await page.isDisabled("#street-input"), false);
    assert.match(await status(page), /^3 named streets ready/);
    assert.match(await credit(), /Credit saved with this project/);
    assert.doesNotMatch(await page.textContent("#place-body"), /no real place yet/);
    await page.screenshot({ path: path.join(here, "out", "streetsearch-undo.png") });
  } },
  { name: "phone 390x844: the box and its list fit the width and the page does not scroll sideways", async run({ page, assert }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.fill("#street-input", "jalan");
    await page.locator("#street-input").scrollIntoViewIfNeeded();
    const m = await page.evaluate(() => { const b = document.getElementById("street-box").getBoundingClientRect(), l = document.getElementById("street-list").getBoundingClientRect(); return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bl: b.left, br: b.right, ll: l.left, lr: l.right }; });
    assert.ok(m.sw <= m.cw, `scrollWidth ${m.sw} > clientWidth ${m.cw}`);
    assert.ok(m.bl >= 0 && m.br <= 390 && m.ll >= 0 && m.lr <= 390, JSON.stringify(m));
    await page.screenshot({ path: path.join(here, "out", "streetsearch-390.png") });
  } },
];
await main(steps, { beforeGoto, screenshot: "streetsearch.png" });
