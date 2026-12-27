// "Walk the camera down a street" e2e: an area is loaded from the recorded tiles (a street-name layer is added at run time along one real road of
// the recorded tile), the street is picked, the camera is made (one Undo step), previewed through, undone, and made again by a typed sentence.
import fs from "node:fs"; import { fileURLToPath } from "node:url"; import path from "node:path";
import { main } from "./page.mjs";
import { terrariumPng, encodeTile } from "../helpers/mvt-encode.mjs";
import { decodeTile } from "../../src/mvt.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = (f) => fs.readFileSync(path.join(here, "../fixtures/map", f));
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET" };
const OFM = "tiles.openfreemap.org", MH = "tiles.mapterhorn.com", AWS = "elevation-tiles-prod.s3.amazonaws.com";
const flat = Buffer.from(terrariumPng(256, () => 40));
const roads = decodeTile(fx("v14-12819-8049.mvt"), { layers: ["transportation"] }).layers.transportation.features
  .filter((f) => f.type === "line" && ["primary", "secondary", "tertiary", "minor"].includes(f.props.class) && !f.props.brunnel);
const named = encodeTile({ layers: [{ name: "transportation_name", features: [{ type: "line", props: { name: "Jalan Pudu", class: "minor" }, geometry: roads[49].geometry }] }] });
const tiles = { 8048: fx("v14-12819-8048.mvt"), 8049: Buffer.concat([fx("v14-12819-8049.mvt"), Buffer.from(named)]) };

const log = [], unexpected = [];
async function beforeGoto(page, srv) {
  await page.route((u) => !u.href.startsWith(srv.url) && !/^(data|blob):/.test(u.protocol), (route) => { unexpected.push(route.request().url()); route.abort("blockedbyclient"); });
  const serve = (host, answer) => page.route(`https://${host}/**`, async (route) => { const u = new URL(route.request().url()); log.push(`${host}${u.pathname}`); await answer(route, u); });
  await serve(OFM, async (route, u) => {
    if (u.pathname === "/planet") return route.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: fx("tilejson.json") });
    const m = /\/14\/12819\/(8048|8049)\.pbf$/.exec(u.pathname);
    return route.fulfill({ status: m ? 200 : 404, headers: CORS, contentType: "application/vnd.mapbox-vector-tile", body: m ? tiles[m[1]] : "" });
  });
  await serve(MH, async (route) => route.fulfill({ status: 200, headers: CORS, contentType: "image/webp", body: fx("t12-3204-2012.webp") }));
  await serve(AWS, async (route) => route.fulfill({ status: 200, headers: CORS, contentType: "image/png", body: flat }));
}
const cameras = (page) => page.getAttribute("#shoot-panel", "data-cameras");
const said = (page) => page.innerText("#street-walk-status");
const waitCameras = (page, n) => page.waitForFunction((k) => document.getElementById("shoot-panel").dataset.cameras === k, String(n), { timeout: 30000 });
let afterLoad = 0;

const steps = [
  { name: "a typed sentence before any area is loaded says what to do and changes nothing", async run({ page, assert }) {
    await page.waitForFunction(() => /^Ready\./.test(document.getElementById("status").textContent));
    await page.fill("#nl-input", "walk the camera down Jalan Pudu"); await page.click("#nl-build");
    await page.waitForFunction(() => /First load a real area/.test(document.getElementById("nl-status").textContent));
    assert.equal(await page.locator("#street-walk").isHidden(), true);
    assert.deepEqual(log, []);
  } },
  // updated: why: the owner asked for one question only (length); direction, pace and look are said in words now.
  { name: "picking a street asks one thing: the length", async run({ page, assert }) {
    await page.click("#area-load");
    await page.waitForFunction(() => document.getElementById("area-status").dataset.state === "done", null, { timeout: 60000 });
    afterLoad = log.length;
    await page.fill("#street-input", "pudu"); await page.keyboard.press("Enter");
    assert.equal(await page.isVisible("#street-walk"), true);
    assert.equal(await page.innerText("#street-walk-title"), "Walk the camera down Jalan Pudu");
    assert.equal(await page.locator("#street-walk select").count(), 1);
    assert.equal((await page.$$eval("#street-length option", (o) => o.map((x) => x.textContent))).join("|"), "15 seconds, ready for Make it real|Whole street");
    assert.equal(await page.inputValue("#street-length"), "short");
  } },
  { name: "Make the camera adds one camera and one cut, and says how far and how long", async run({ page, assert }) {
    await page.click("#street-make");
    await waitCameras(page, 1);
    assert.match(await said(page), /Made the camera "Street: Jalan Pudu": a walk of \d+ m towards the [a-z-]+, \d+ s\./);
    assert.match(await page.innerText("#shoot-list"), /Street: Jalan Pudu \(camera, \d+ keyframes\)/);
  } },
  { name: "Preview it looks through the camera from eye height and moves along; Stop goes back", async run({ page, assert }) {
    const at = () => page.getAttribute("#viewport", "data-street-preview");
    await page.click("#street-preview");
    await page.waitForFunction(() => Number((document.getElementById("viewport").dataset.streetPreview || "0").split(",")[0]) > 1.5, null, { timeout: 30000 });
    const [t, x, y, z] = (await at()).split(",").map(Number);
    assert.ok(y >= 1.5 && y < 60, `just above the loaded ground (the exact 1.6 m is a unit test): ${y}`);
    await page.waitForFunction((old) => Number(document.getElementById("viewport").dataset.streetPreview.split(",")[0]) > old + 1, t, { timeout: 30000 });
    const [, x2, , z2] = (await at()).split(",").map(Number);
    assert.ok(Math.hypot(x2 - x, z2 - z) > 1, "the view moved along the street");
    await page.screenshot({ path: path.join(here, "out", "streetwalk-preview.png") });
    assert.equal(await page.innerText("#street-preview"), "Stop preview");
    await page.click("#street-preview");
    assert.equal(await at(), null);
  } },
  { name: "one press of Undo takes the camera and its cut back", async run({ page, assert }) {
    await page.click("#undo");
    await waitCameras(page, 0);
    await page.click("#street-preview");
    assert.match(await said(page), /no longer in the world/);
    assert.equal(await cameras(page), "0");
  } },
  { name: "the typed sentence makes the camera, with its choices", async run({ page, assert }) {
    await page.fill("#nl-input", "drive the camera down jalan pudu the other way, looking left"); await page.click("#nl-build");
    await waitCameras(page, 1);
    await page.waitForFunction(() => /a drive of \d+ m/.test(document.getElementById("nl-status").textContent));
    // updated: why: those menus are gone; the sentence's choices show in the message
    assert.equal(await page.inputValue("#street-length"), "short");
    assert.deepEqual(log.slice(afterLoad), [], "making and previewing asked no server for anything");
    assert.deepEqual(unexpected, []);
  } },
  { name: "380 px wide: the choices fit and the page does not scroll sideways", async run({ page, assert }) {
    await page.setViewportSize({ width: 380, height: 800 });
    await page.locator("#street-make").scrollIntoViewIfNeeded();
    const m = await page.evaluate(() => { const b = document.getElementById("street-walk").getBoundingClientRect(); return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, l: b.left, r: b.right }; });
    assert.ok(m.sw <= m.cw && m.l >= 0 && m.r <= 380, JSON.stringify(m));
    assert.ok((await page.locator("#street-length").boundingBox()).height < 60, "the menus are ordinary menus, not tall boxes");
    await page.screenshot({ path: path.join(here, "out", "streetwalk-380.png") });
  } },
];
await main(steps, { beforeGoto, screenshot: "streetwalk.png" });
