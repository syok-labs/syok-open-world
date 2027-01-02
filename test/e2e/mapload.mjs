// Phase 3 e2e: the Area panel loads a real neighbourhood in headless Chrome, with the three map hosts answered from recorded fixtures
// (test/fixtures/map/, recorded 22 Dec 2026), so CI needs no internet. Checks: zero requests on page load; exact requests after the click
// (GET only, allowlisted hosts, no referrer, at most 4 at once); the world gets map_data items with the credit; the terrain Chrome decodes from the
// real webp equals the independently decoded one, number for number; GLB export carries the credit; one Undo step; fallback and failure cases;
// the CSP backstop really blocks an address that is not allowed.
import fs from "node:fs"; import { fileURLToPath } from "node:url"; import path from "node:path";
import { main } from "./page.mjs";
import { terrariumPng } from "../helpers/mvt-encode.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = (f) => fs.readFileSync(path.join(here, "../fixtures/map", f));
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET" };
const OFM = "tiles.openfreemap.org", MH = "tiles.mapterhorn.com", AWS = "elevation-tiles-prod.s3.amazonaws.com";
const awsPng = Buffer.from(terrariumPng(256, (x) => 40 + x * 0.05));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// what the fake servers do; steps change it
const mode = { ofm: "ok", mh: "ok", aws: "ok" };
const log = [];            // every request to a map host: { host, path, method, headers }
const unexpected = [];     // requests to any other outside address
let active = 0, maxActive = 0;
const reset = () => { log.length = 0; active = 0; maxActive = 0; unexpected.length = 0; };
const count = (host) => log.filter((r) => r.host === host).length;

async function beforeGoto(page, srv) {
  await page.route((u) => !u.href.startsWith(srv.url) && !/^(data|blob):/.test(u.protocol), (route) => { unexpected.push(route.request().url()); route.abort("blockedbyclient"); });
  const serve = (host, answer) => page.route(`https://${host}/**`, async (route) => {
    const req = route.request(), u = new URL(req.url());
    log.push({ host, path: u.pathname + u.search, method: req.method(), headers: await req.allHeaders() });
    active++; maxActive = Math.max(maxActive, active);
    try { await sleep(40); await answer(route, u); } finally { active--; }
  });
  await serve(OFM, async (route, u) => {
    if (u.pathname === "/planet" && mode.ofm === "tj500") return route.fulfill({ status: 500, headers: CORS, contentType: "text/plain", body: "boom" });
    if (u.pathname === "/planet" && mode.ofm === "tjbad") return route.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: JSON.stringify({ tiles: ["https://evil.example/planet/x/{z}/{x}/{y}.pbf"] }) });
    if (u.pathname === "/planet" && mode.ofm !== "ok") return route.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: fx("tilejson.json") });
    if (mode.ofm === "500") return route.fulfill({ status: 500, headers: CORS, contentType: "text/plain", body: "boom" });
    if (mode.ofm === "redirect") return route.fulfill({ status: 302, headers: { ...CORS, location: "https://evil.example/tile" } });
    if (mode.ofm === "huge") return route.fulfill({ status: 200, headers: CORS, contentType: "application/vnd.mapbox-vector-tile", body: Buffer.alloc(3 * 1024 * 1024 + 1, 1) });
    if (mode.ofm === "html") return route.fulfill({ status: 200, headers: CORS, contentType: "text/html", body: "<p>hi</p>" });
    if (u.pathname === "/planet") return route.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: fx("tilejson.json") });
    const m = /^\/planet\/20261220_080001_pt\/14\/12819\/(8048|8049)\.pbf$/.exec(u.pathname);
    if (!m) return route.fulfill({ status: 404, headers: CORS, contentType: "text/plain", body: "not found" });
    return route.fulfill({ status: 200, headers: CORS, contentType: "application/vnd.mapbox-vector-tile", body: fx(`v14-12819-${m[1]}.mvt`) });
  });
  await serve(MH, async (route, u) => {
    if (mode.mh === "404" || u.pathname !== "/12/3204/2012.webp") return route.fulfill({ status: 404, headers: CORS, contentType: "text/plain", body: "tile not found" });
    return route.fulfill({ status: 200, headers: CORS, contentType: "image/webp", body: fx("t12-3204-2012.webp") });
  });
  await serve(AWS, async (route) => {
    if (mode.aws === "500") return route.fulfill({ status: 500, headers: CORS, contentType: "text/plain", body: "boom" });
    return route.fulfill({ status: 200, headers: CORS, contentType: "image/png", body: awsPng });
  });
}

const shapes = (page) => page.evaluate(() => Number(document.getElementById("viewport").dataset.shapes));
const state = (page) => page.locator("#area-status").getAttribute("data-state");
async function press(page) { await page.click("#area-load"); await page.waitForFunction(() => ["done", "error"].includes(document.getElementById("area-status").dataset.state), null, { timeout: 60000 }); }
async function savedWorld(page) {
  await page.click("#save");
  await page.waitForFunction(() => /^Saved/.test(document.getElementById("status").textContent));
  return page.evaluate(() => { const env = JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")); return JSON.parse(env.world); });
}
function parseGlb(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength); let o = 12, json = null;
  while (o < buf.byteLength) { const len = dv.getUint32(o, true), type = dv.getUint32(o + 4, true); if (type === 0x4e4f534a) json = JSON.parse(buf.subarray(o + 8, o + 8 + len).toString("utf8")); o += 8 + len; }
  return json;
}
const REAL_URLS = [`https://${OFM}/planet`, `https://${OFM}/planet/20261220_080001_pt/14/12819/8048.pbf`, `https://${OFM}/planet/20261220_080001_pt/14/12819/8049.pbf`, `https://${MH}/12/3204/2012.webp`];
let loaded = 0, before = 0;

const steps = [
  { name: "page load makes ZERO requests to any map host or any outside address, and the Area panel shows the example", async run({ page, assert, responses, url }) {
    await page.waitForFunction(() => /^Ready\./.test(document.getElementById("status").textContent));
    await sleep(1500);
    assert.deepEqual(log, [], "no request to a map host on load");
    assert.deepEqual(unexpected, [], "no request to any other outside address on load");
    assert.ok(responses.every((r) => r.url.startsWith(url)), "every response on load came from the site itself: " + responses.filter((r) => !r.url.startsWith(url)).map((r) => r.url));
    assert.equal(await page.inputValue("#area-lat"), "3.1390"); assert.equal(await page.inputValue("#area-lon"), "101.6869"); assert.equal(await page.inputValue("#area-side"), "500");
    assert.equal(await page.isChecked("#area-clear"), true);
    assert.match(await page.innerText("#area-status"), /Example: central Kuala Lumpur, 500 m box/);
    assert.equal(await page.locator("#area-load").innerText(), "Load this area");
    before = await shapes(page);
  } },
  { name: "Load this area: exactly 4 requests (TileJSON, 2 building tiles, 1 terrain tile), GET only, allowlisted hosts, no referrer, at most 4 at once", async run({ page, assert }) {
    reset();
    await press(page);
    assert.equal(await state(page), "done", await page.innerText("#area-status"));
    assert.deepEqual(log.map((r) => `https://${r.host}${r.path}`).sort(), [...REAL_URLS].sort());
    assert.ok(log.every((r) => r.method === "GET"), "GET only");
    assert.ok(log.every((r) => !("referer" in r.headers)), "no Referer header: " + JSON.stringify(log.map((r) => r.headers.referer)));
    assert.ok(log.every((r) => !("cookie" in r.headers) && !("authorization" in r.headers)), "no cookie or authorization header");
    assert.ok(log.every((r) => /^http:\/\/127\.0\.0\.1:\d+$/.test(r.headers.origin)), "cross-origin (cors) requests");
    assert.deepEqual(unexpected, []);
    // control: the same interception DOES see a Referer on an ordinary fetch, so its absence above is real
    const n = log.length;
    await page.evaluate(() => fetch("https://tiles.mapterhorn.com/12/3204/2012.webp").then((r) => r.arrayBuffer()));
    assert.match(log[n].headers.referer ?? "", /^http:\/\/127\.0\.0\.1:\d+\//, "an ordinary fetch sends a referrer");
    log.length = n;
    assert.ok(maxActive >= 2 && maxActive <= 4, "requests overlap but never more than 4 at once: " + maxActive);
    assert.equal(await page.locator("#area-status").getAttribute("data-requests"), "4");
    assert.match(await page.innerText("#area-status"), /^Loaded 43 buildings and 185 road pieces with terrain\. Undo takes it back\./);
    assert.match(await page.innerText("#area-credit"), /^Credit saved with this project: © OpenStreetMap contributors\. Data under the Open Database Licence \(ODbL 1\.0\).*OpenFreeMap.*OpenMapTiles.*© Mapterhorn/);
    loaded = await shapes(page);
    assert.ok(loaded >= 43 + 185 + 1, "shapes drawn: " + loaded);
    await sleep(800); await page.locator("#viewport").screenshot({ path: path.join(here, "out", "mapload-view.png") });
  } },
  { name: "the world holds map_data items with the credit on their layers, in metres, and the terrain Chrome decoded from the real webp equals the independent decode exactly", async run({ page, assert }) {
    const w = await savedWorld(page);
    const b = w.layers.build.items.filter((i) => i.kind === "extrusion"), r = w.layers.ground.items.filter((i) => i.kind === "ribbon"), t = w.layers.ground.items.find((i) => i.id === "terrain");
    assert.equal(b.length, 50); assert.equal(r.length, 185); assert.ok(t);   // updated from 43 (here and twice below): two of the 43 outlines are roofs over a street, drawn in 7 and 2 pieces
    assert.ok([...b, ...r, t].every((i) => i.label === "map_data"));
    for (const l of ["build", "ground"]) { assert.match(w.layers[l].credit, /OpenStreetMap contributors/); assert.match(w.layers[l].credit, /Mapterhorn/); }
    assert.ok(b.every((i) => Math.abs(i.position[0]) <= 250 && Math.abs(i.position[2]) <= 250), "inside the 500 m box, in metres from its centre");
    const expected = JSON.parse(fs.readFileSync(path.join(here, "../fixtures/map/terrain-expected.json"), "utf8"));
    assert.equal(t.size, expected.size); assert.equal(t.cell, expected.cell); assert.deepEqual(t.position, expected.position);
    const diff = t.heights.map((h, i) => [i, h, expected.heights[i]]).filter(([, h, e]) => h !== e);
    assert.deepEqual(diff.slice(0, 5), [], `terrain heights differ from the independent decode at ${diff.length} of ${t.heights.length} points`);
    assert.equal(Math.min(...t.heights), 0);
  } },
  { name: "Export GLB: contains the buildings, roads and terrain, and the credit in asset.copyright and asset.extras", async run({ page, assert }) {
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#export")]);
    const file = path.join(here, "out", "mapload.glb"); await dl.saveAs(file);
    const glb = fs.readFileSync(file), json = parseGlb(glb);
    assert.equal(glb.readUInt32LE(0), 0x46546c67);
    assert.equal(json.nodes.filter((n) => n.name.startsWith("build/map-b-")).length, 50);
    assert.equal(json.nodes.filter((n) => n.name.startsWith("ground/map-r-")).length, 185);
    assert.ok(json.nodes.some((n) => n.name.startsWith("ground/terrain")));
    for (const part of ["OpenStreetMap contributors", "ODbL", "OpenFreeMap", "Mapterhorn"]) { assert.ok(json.asset.copyright.includes(part), part); assert.ok(json.asset.extras.credits.join(" ").includes(part), part); }
  } },
  { name: "one Undo takes the whole load back, one Redo puts it back", async run({ page, assert }) {
    await page.click("#undo"); assert.equal(await shapes(page), before, "back to the world before the load");
    await page.click("#redo"); assert.equal(await shapes(page), loaded);
  } },
  { name: "Mapterhorn answers 404: the AWS fallback is used, its own credit is saved, and the page says so", async run({ page, assert }) {
    reset(); mode.mh = "404";
    await press(page);
    assert.equal(await state(page), "done", await page.innerText("#area-status"));
    assert.equal(count(MH), 1); assert.ok(count(AWS) >= 1 && count(AWS) <= 4, "aws tiles: " + count(AWS)); assert.equal(count(OFM), 3);
    assert.ok(log.filter((r) => r.host === AWS).every((r) => /^\/terrarium\/14\/\d+\/\d+\.png$/.test(r.path)), JSON.stringify(log.filter((r) => r.host === AWS).map((r) => r.path)));
    assert.match(await page.innerText("#area-status"), /Terrain from Mapterhorn could not be loaded \(tile not found \(404\)\)\. Terrain came from the AWS fallback\./);
    const w = await savedWorld(page);
    assert.match(w.layers.ground.credit, /Terrain Tiles on AWS/); assert.ok(!/Mapterhorn/.test(w.layers.ground.credit));
    const t = w.layers.ground.items.find((i) => i.id === "terrain");
    assert.ok(t);
    assert.equal(Math.min(...t.heights), 0);
    assert.ok(Math.max(...t.heights) > 0.5, "the synthetic east-rising slope was decoded: " + Math.max(...t.heights));
  } },
  { name: "both terrain sources fail: buildings and roads still load on flat ground, with a note and no terrain credit", async run({ page, assert }) {
    reset(); mode.mh = "404"; mode.aws = "500";
    await press(page);
    assert.equal(await state(page), "done", await page.innerText("#area-status"));
    assert.match(await page.innerText("#area-status"), /AWS Terrain Tiles could not be loaded.*The buildings and roads stand on flat ground\./);
    const w = await savedWorld(page);
    assert.equal(w.layers.ground.items.some((i) => i.id === "terrain"), false);
    assert.ok(!/Terrain:/.test(w.layers.build.credit)); assert.match(w.layers.build.credit, /OpenStreetMap contributors/);
    assert.equal(w.layers.build.items.length, 50);
    mode.mh = "ok"; mode.aws = "ok";
  } },
  { name: "a building tile that answers 500, a redirect, an oversize body or the wrong type: the load fails with a plain message and the world does not change", async run({ page, assert }) {
    for (const [m, re] of [["500", /unexpected status 500/], ["redirect", /could not reach tiles\.openfreemap\.org/], ["huge", /3145729 bytes, above the 3145728 byte limit/ /* updated: the limit is 3 MiB now, so that the middle of Paris loads */], ["html", /unexpected content type "text\/html"/]]) {
      reset(); mode.ofm = m;
      const n = await shapes(page), undoDisabled = await page.locator("#undo").isDisabled();
      await press(page);
      assert.equal(await state(page), "error", m);
      const text = await page.innerText("#area-status");
      assert.match(text, /^Could not load this area: could not load the building and road tiles: /, text);
      assert.match(text, re, `${m}: ${text}`);
      assert.match(text, /Nothing in the world was changed\.$/);
      assert.equal(await shapes(page), n, m + ": same shapes"); assert.equal(await page.locator("#undo").isDisabled(), undoDisabled);
      assert.equal(await page.innerText("#area-credit"), "");
      assert.ok(!unexpected.length && !log.some((r) => r.host === "evil.example"), "the redirect was not followed");
      assert.equal(await page.locator("#area-load").isDisabled(), false, "button usable again");
    }
    mode.ofm = "ok";
  } },
  { name: "a TileJSON that answers 500, or names an address of the wrong shape (a host it must not use): the load fails and nothing else is requested", async run({ page, assert }) {
    for (const [m, re] of [["tj500", /could not read the current map version: unexpected status 500/], ["tjbad", /could not read the current map version: TileJSON has no tile address of the expected shape/]]) {
      reset(); mode.ofm = m;
      await press(page);
      assert.equal(await state(page), "error", m);
      assert.match(await page.innerText("#area-status"), re); assert.match(await page.innerText("#area-status"), /Nothing in the world was changed\.$/);
      assert.equal(log.length, 1, "only the TileJSON was requested"); assert.deepEqual(unexpected, []);
    }
    mode.ofm = "ok";
  } },
  { name: "bad input is refused before any request: text that is not a number, a box outside 100 to 1000 m, a latitude near the pole", async run({ page, assert }) {
    reset();
    const tryIt = async (lat, lon, side) => { await page.fill("#area-lat", lat); await page.fill("#area-lon", lon); await page.fill("#area-side", side); await page.click("#area-load"); await page.waitForFunction(() => document.getElementById("area-status").dataset.state === "error"); return page.innerText("#area-status"); };
    assert.match(await tryIt("3,139", "101.6869", "500"), /Latitude must be a plain number/);
    assert.match(await tryIt("", "101.6869", "500"), /Latitude must be a plain number/);
    assert.match(await tryIt("3.139", "east", "500"), /Longitude must be a plain number/);
    assert.match(await tryIt("3.139", "101.6869", "5000"), /the box side must be 100 to 1000 metres/);
    assert.match(await tryIt("3.139", "101.6869", "50"), /the box side must be 100 to 1000 metres/);
    assert.match(await tryIt("89", "101.6869", "500"), /latitude must be within/);
    assert.deepEqual(log, [], "not one request was made");
    await page.fill("#area-lat", "3.1390"); await page.fill("#area-lon", "101.6869"); await page.fill("#area-side", "500");
  } },
  { name: "a city picked in the search box (syok:area-picked) fills the Area fields and makes no request; junk events change nothing", async run({ page, assert }) {
    reset();
    await page.evaluate(() => document.dispatchEvent(new CustomEvent("syok:area-picked", { detail: { lat: 51.50735, lon: -0.12776, name: "London, GB" } })));
    assert.equal(await page.inputValue("#area-lat"), "51.5074"); assert.equal(await page.inputValue("#area-lon"), "-0.1278");
    assert.match(await page.textContent("#area-status"), /London, GB: latitude and longitude filled in/);
    await page.evaluate(() => { document.dispatchEvent(new CustomEvent("syok:area-picked", { detail: { lat: "x", lon: null } })); document.dispatchEvent(new CustomEvent("syok:area-picked")); });
    assert.equal(await page.inputValue("#area-lat"), "51.5074");
    assert.deepEqual(log, [], "picking a city downloads nothing");
    await page.fill("#area-lat", "3.1390"); await page.fill("#area-lon", "101.6869");
  } },
  { name: "Settings > Advanced connection switch OFF blocks map downloads: clear message, zero requests, the world unchanged, still blocked after a reload", async run({ page, assert }) {
    const adv = async (off) => {
      await page.evaluate(() => { document.getElementById("settings-wrap").open = true; document.getElementById("adv-box").open = true; });
      if (off) await page.check("#adv-connections-off"); else await page.uncheck("#adv-connections-off");
      await page.check("#adv-consent"); await page.click("#adv-apply");
      await page.waitForFunction((o) => document.getElementById("settings-panel").dataset.connectionsOff === String(o), off);
    };
    await adv(true);
    reset();
    const n = await shapes(page), undoDisabled = await page.locator("#undo").isDisabled();
    await press(page);
    assert.equal(await state(page), "error");
    assert.equal(await page.innerText("#area-status"), "Map downloads are turned off because the connection switch in Settings > Advanced is off. Turn the connection back on there and press Apply to load map tiles. Nothing was downloaded and nothing in the world was changed.");
    assert.deepEqual(log, [], "no request to a map host");
    assert.deepEqual(unexpected, [], "no request to any other address");
    assert.equal(await shapes(page), n); assert.equal(await page.locator("#undo").isDisabled(), undoDisabled);
    assert.equal(await page.locator("#area-load").isDisabled(), false, "button usable again");
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => /^Ready\./.test(document.getElementById("status").textContent));
    reset(); await press(page);
    assert.equal(await state(page), "error"); assert.match(await page.innerText("#area-status"), /^Map downloads are turned off/);
    assert.deepEqual(log, [], "still blocked after a reload (the saved switch holds)");
    await adv(false);
    reset(); await press(page);
    assert.equal(await state(page), "done", await page.innerText("#area-status"));
    assert.equal(log.length, 4, "with the connection back on, the same load makes its 4 requests");
  } },
  { name: "the connect-src policy blocks any address that is not on the list, even from page code", async run({ page, assert }) {
    reset();
    const r = await page.evaluate(() => fetch("https://example.com/").then(() => "reached", (e) => "blocked: " + e.message));
    assert.match(r, /^blocked/);
    assert.deepEqual(unexpected, [], "the request never left the page");
    const csp = await page.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]').content);
    assert.match(csp, /^connect-src 'self' /);
  } },
];
await main(steps, {
  screenshot: "mapload.png", beforeGoto, timeout: 60000,
  expectedFailures: [
    // Wording of console messages differs by engine: the entries marked chromium are Chrome's words and are not expected in Firefox; the firefox entry is Firefox's words for the same blocked request.
    /HTTP 404: https:\/\/tiles\.mapterhorn\.com\/12\/3204\/2012\.webp/, { browser: "chromium", re: /console error: Failed to load resource: the server responded with a status of 404/ },
    /HTTP 500: https:\/\/elevation-tiles-prod\.s3\.amazonaws\.com\//, /HTTP 500: https:\/\/tiles\.openfreemap\.org\//, { browser: "chromium", re: /console error: Failed to load resource: the server responded with a status of 500/ },
    { browser: "chromium", re: /console error: Connecting to 'https:\/\/example\.com\/' violates the following Content Security Policy directive: "connect-src 'self' / }, { browser: "chromium", re: /console error: Fetch API cannot load https:\/\/example\.com\/\. Refused to connect because it violates/ },
    { browser: "firefox", optional: true, re: /console error: .*Content-Security-Policy: The page.s settings blocked the loading of a resource \(connect-src\) at https:\/\/example\.com\/ because it violates the following directive: .connect-src 'self' / },
    { browser: "chromium", re: /request failed: https:\/\/(tiles\.openfreemap\.org|tiles\.mapterhorn\.com|elevation-tiles-prod\.s3\.amazonaws\.com)\/.*net::ERR_ABORTED/ }, // the loader stops reading an answer it has refused
    { browser: "chromium", re: /request failed: https:\/\/tiles\.openfreemap\.org\/.*net::ERR_FAILED/ }, { browser: "chromium", re: /console error: Failed to load resource: net::ERR_FAILED/ },                                  // the redirect it will not follow
  ],
});
