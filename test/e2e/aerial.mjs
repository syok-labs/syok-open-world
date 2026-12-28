// The Dutch aerial photo on the ground, in headless Chrome. Every map host is answered by a stub (no internet, no real PDOK picture): the photo
// tiles are one flat magenta JPEG, so the test can see on the screen whether the photo is on the ground. Checks: nothing is asked before a press;
// elsewhere there is no control; in the Netherlands the notice comes before the download; the tiles are asked within the limits; the credit;
// off and Undo; only the setting is saved; a world shown with no press asks nothing; a failure keeps the ordinary ground.
import fs from "node:fs"; import { fileURLToPath } from "node:url"; import path from "node:path";
import { main, reveal } from "./page.mjs";
import { terrariumPng, encodeTile } from "../helpers/mvt-encode.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = (f) => fs.readFileSync(path.join(here, "../fixtures/map", f));
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET" };
const OFM = "tiles.openfreemap.org", MH = "tiles.mapterhorn.com", AWS = "elevation-tiles-prod.s3.amazonaws.com", PDOK = "service.pdok.nl";
const awsPng = Buffer.from(terrariumPng(256, (x) => 5 + x * 0.02));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// one building and one road in every building tile asked for, in the middle of the tile
const vector = Buffer.from(encodeTile({ layers: [
  { name: "building", features: [{ type: "polygon", props: { render_height: 6 }, geometry: [[[1000, 1000], [1100, 1000], [1100, 1100], [1000, 1100]]] }] },
  { name: "transportation", features: [{ type: "line", props: { class: "minor" }, geometry: [[[0, 2048], [4096, 2048]]] }] }] }));

const mode = { pdok: "ok", half: null };
const log = [], unexpected = [];
let active = 0, maxActive = 0, magenta = null;
const photos = () => log.filter((r) => r.host === PDOK);

async function beforeGoto(page, srv) {
  await page.route((u) => !u.href.startsWith(srv.url) && !/^(data|blob):/.test(u.protocol), (route) => { unexpected.push(route.request().url()); route.abort("blockedbyclient"); });
  const serve = (host, answer) => page.route(`https://${host}/**`, async (route) => {
    const u = new URL(route.request().url());
    log.push({ host, path: u.pathname + u.search, headers: await route.request().allHeaders() });
    await answer(route, u);
  });
  await serve(OFM, (route, u) => route.fulfill(u.pathname === "/planet" ? { status: 200, headers: CORS, contentType: "application/json", body: fx("tilejson.json") } : { status: 200, headers: CORS, contentType: "application/vnd.mapbox-vector-tile", body: vector }));
  await serve(MH, (route) => route.fulfill({ status: 200, headers: CORS, contentType: "image/webp", body: fx("t12-3204-2012.webp") }));   // any recorded height tile will do
  await serve(AWS, (route) => route.fulfill({ status: 200, headers: CORS, contentType: "image/png", body: awsPng }));
  await serve(PDOK, async (route) => {
    active++; maxActive = Math.max(maxActive, active);
    try {
      await sleep(15);
      await route.fulfill(mode.pdok === "500" ? { status: 500, headers: CORS, contentType: "text/plain", body: "boom" } : { status: 200, headers: CORS, contentType: "image/jpeg", body: mode.half ?? magenta });
    } finally { active--; }
  });
}

const ready = (page) => page.waitForFunction(() => /^Ready\./.test(document.getElementById("status").textContent));
const said = (page, re) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById("aerial-status").textContent), re.source, { timeout: 60000 });
const hidden = (page) => page.evaluate(() => document.getElementById("aerial-row").hidden);
// the share of the 3D view that is magenta
async function magentaShare(page) {
  await sleep(700);
  const shot = (await page.locator("#viewport canvas").first().screenshot()).toString("base64");
  return page.evaluate(async (b64) => {
    const bmp = new Image(); bmp.src = "data:image/png;base64," + b64; await bmp.decode();   // fetch() of it would be refused by the page policy
    const c = Object.assign(document.createElement("canvas"), { width: bmp.width, height: bmp.height }), g = c.getContext("2d");
    g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 90 && d[i + 2] > 90 && d[i + 1] < d[i] * 0.55 && d[i + 1] < d[i + 2] * 0.55) n++;
    return n / (d.length / 4);
  }, shot);
}
async function savedWorld(page) {
  await page.click("#save");
  await page.waitForFunction(() => /^Saved/.test(document.getElementById("status").textContent));
  return page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
}
async function typePlace(page, lat, lon) { await page.fill("#area-lat", lat); await page.fill("#area-lon", lon); }
async function press(page) { await page.click("#area-load"); await page.waitForFunction(() => ["done", "error"].includes(document.getElementById("area-status").dataset.state), null, { timeout: 60000 }); assertState(await page.locator("#area-status").innerText()); }
const assertState = (text) => { if (/^Could not/.test(text)) throw new Error(text); };

const steps = [
  { name: "page load asks no map host, and for Kuala Lumpur there is no aerial control at all", async run({ page, assert }) {
    await ready(page);
    magenta = Buffer.from((await page.evaluate(() => { const c = Object.assign(document.createElement("canvas"), { width: 256, height: 256 }), g = c.getContext("2d"); g.fillStyle = "#e010e0"; g.fillRect(0, 0, 256, 256); return c.toDataURL("image/jpeg", 0.9); })).split(",")[1], "base64");
    assert.deepEqual(log, []);
    assert.equal(await hidden(page), true);
  } },
  { name: "typing a Dutch place shows the tick box and says PDOK will be asked, before anything is downloaded", async run({ page, assert }) {
    await typePlace(page, "52.3731", "4.8926");
    assert.equal(await hidden(page), false);
    assert.equal(await page.isChecked("#aerial-on"), true);
    assert.match(await page.textContent("#aerial-status"), /in the Netherlands.*from PDOK/);
    assert.ok((await page.getAttribute("#aerial-on", "data-tip")).length > 10);
    assert.deepEqual(log, [], "nothing asked yet");
  } },
  { name: "Load this area puts the photo on the ground: at most 64 tiles, 2 at a time, no cookies or referrer", async run({ page, assert }) {
    await press(page);
    await said(page, /^The aerial photo is on the ground/);
    assert.ok(photos().length >= 4 && photos().length <= 64, String(photos().length));
    assert.ok(maxActive <= 2, "at once: " + maxActive);
    for (const r of photos()) {
      assert.match(r.path, /^\/hwh\/luchtfotorgb\/wmts\/v1_0\/Actueel_orthoHR\/EPSG:3857\/18\/\d+\/\d+\.jpeg$/);
      assert.equal(r.headers.referer, undefined); assert.equal(r.headers.cookie, undefined);
    }
    assert.match(await page.textContent("#aerial-status"), /Beeldmateriaal\.nl.*CC BY 4\.0/);
    const share = await magentaShare(page);
    assert.ok(share > 0.05, "the photo is seen in the view: " + share);
    assert.match(await page.textContent("#place-body"), /Aerial photo: Beeldmateriaal\.nl, served by PDOK/);
    await page.locator("#area-panel").screenshot({ path: path.join(here, "out", "aerial-panel.png") });
    await page.screenshot({ path: path.join(here, "out", "aerial-wide.png") });
  } },
  { name: "unticking takes it off, only the setting is saved, and Undo brings it back without asking again", async run({ page, assert }) {
    const before = photos().length;
    await page.click("#aerial-on");
    await said(page, /^The aerial photo is switched off/);
    assert.ok(await magentaShare(page) < 0.005, "ordinary ground again");
    const w = await savedWorld(page);
    assert.equal(w.aerialPhoto, false);
    assert.ok(!/data:image|aerial_pdok|Luchtfoto/.test(JSON.stringify(w)), "no picture in the world");
    assert.doesNotMatch(await page.textContent("#place-body"), /Beeldmateriaal/);
    await page.click("#undo");
    await said(page, /^The aerial photo is on the ground/);
    assert.equal(await page.isChecked("#aerial-on"), true);
    assert.ok(await magentaShare(page) > 0.05);
    assert.equal(photos().length, before, "kept in memory");
  } },
  { name: "a world that appears with no press asks PDOK nothing until the button is pressed", async run({ page, assert }) {
    await savedWorld(page);
    await page.reload(); await ready(page);
    // stands for a world opened by a link or restored before the person touched the page
    await page.evaluate(() => Object.defineProperty(navigator, "userActivation", { configurable: true, value: { hasBeenActive: false } }));
    const before = photos().length;
    await page.click("#load");
    await said(page, /The button downloads its aerial photo from PDOK/);
    await sleep(500);
    assert.equal(photos().length, before);
    await page.click("#aerial-show");
    await said(page, /^The aerial photo is on the ground/);
    assert.ok(photos().length > before);
  } },
  { name: "when PDOK fails, the ordinary ground is kept, one sentence says so, and the button tries again", async run({ page, assert }) {
    await page.reload(); await ready(page);
    mode.pdok = "500";
    await page.click("#load");
    await said(page, /could not be loaded/);
    assert.match(await page.textContent("#aerial-status"), /^The aerial photo could not be loaded \(.*\), so the ordinary ground is kept\.$/);
    assert.ok(await magentaShare(page) < 0.005);
    mode.pdok = "ok";
    await page.click("#aerial-show");
    await said(page, /^The aerial photo is on the ground/);
    assert.ok(await magentaShare(page) > 0.05);
  } },
  { name: "unticked before loading, nothing is asked of PDOK and it is one Undo step", async run({ page, assert }) {
    await page.reload(); await ready(page);
    await typePlace(page, "51.9225", "4.4792");
    await page.click("#aerial-on");
    const before = photos().length;
    await press(page);
    await said(page, /^The aerial photo is switched off/);
    assert.equal((await savedWorld(page)).aerialPhoto, false);
    assert.equal(photos().length, before);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("#aerial-row").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(here, "out", "aerial-phone.png") });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "no sideways scrolling");
    assert.deepEqual(unexpected, []);
  } },
  { name: "a place on the border: the white half of its tiles is not drawn, and the downloads and Credits.txt carry the credit", async run({ page, assert }) {
    await page.setViewportSize({ width: 1280, height: 640 });
    await page.reload(); await ready(page);
    mode.half = Buffer.from((await page.evaluate(() => { const c = Object.assign(document.createElement("canvas"), { width: 256, height: 256 }), g = c.getContext("2d"); g.fillStyle = "#e010e0"; g.fillRect(0, 0, 256, 256); g.fillStyle = "#ffffff"; g.fillRect(128, 0, 128, 256); return c.toDataURL("image/jpeg", 0.95); })).split(",")[1], "base64");
    await typePlace(page, "50.7712", "6.0180");
    await press(page);
    await said(page, /^The aerial photo is on the ground/);
    assert.match(await page.textContent("#aerial-status"), /Credits\.txt.*GLB and Godot downloads carry the credit, not the photo/);
    const world = await savedWorld(page);
    const seen = await page.evaluate(async (place) => {
      const G = await import(new URL("editor/src/groundphoto.mjs", location.href).href);
      const c = G.heldPhoto(G.photoKey(place)).image, d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let white = 0, clear = 0, photo = 0;
      for (let i = 0; i < d.length; i += 4) { if (!d[i + 3]) clear++; else if (Math.min(d[i], d[i + 1], d[i + 2]) >= 250) white++; else photo++; }
      return { white, clear, photo };
    }, world.place);
    assert.equal(seen.white, 0, "no opaque white is left: " + JSON.stringify(seen));
    assert.ok(seen.clear > 10000 && seen.photo > 10000, JSON.stringify(seen));
    for (const button of ["#export", "#export-godot"]) {
      const [download] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
      const glb = fs.readFileSync(await download.path());
      const asset = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString("utf8")).asset;
      assert.match(asset.copyright, /Beeldmateriaal\.nl.*CC BY 4\.0.*The photo itself is not inside this file/, button);
      assert.ok(asset.extras.credits.some((c) => /Beeldmateriaal/.test(c)), button);
    }
    const files = [], keep = (d) => files.push(d);
    page.on("download", keep);
    await reveal(page, "#starter-shoot"); await page.click("#starter-shoot");
    await reveal(page, "#record"); await page.click("#record");
    await page.waitForFunction(() => /Credits\.txt was saved too/.test(document.getElementById("record-status").textContent), null, { timeout: 400000 });
    for (let i = 0; i < 100 && !files.some((d) => d.suggestedFilename() === "Credits.txt"); i++) await sleep(100);   // the browser reports a download a moment after the page asks for it
    page.off("download", keep);
    assert.match(await page.textContent("#record-status"), /Aerial photo: Beeldmateriaal\.nl/);
    const credits = files.find((d) => d.suggestedFilename() === "Credits.txt");
    assert.ok(credits, files.map((d) => d.suggestedFilename()).join());
    assert.match(fs.readFileSync(await credits.path(), "utf8"), /^Aerial photo: Beeldmateriaal\.nl, served by PDOK\. Licence CC BY 4\.0.*\n$/);
    assert.deepEqual(unexpected, []);
  } },
];
await main(steps, { beforeGoto, screenshot: "aerial.png", expectedFailures: [/HTTP 500: https:\/\/service\.pdok\.nl/, { re: /request failed: https:\/\/service\.pdok\.nl\/.*ERR_ABORTED/, optional: true } /* the loader drops a refused answer */, { re: /console error: Failed to load resource/, optional: true }] });
