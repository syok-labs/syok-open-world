// e2e: free materials on surfaces. Poly Haven is a stand-in with recorded-shape answers and tiny made-up pictures; no request leaves the page's own server.
import zlib from "node:zlib";
import { runPage } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";
import { md5 } from "../../src/polyhaven.mjs";

// one flat colour, 8 x 8, as a PNG (the browser reads the bytes, not the address's ending)
function png([r, g, b]) {
  const chunk = (type, data) => { const n = Buffer.alloc(4), c = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]); n.writeUInt32BE(data.length); c.writeUInt32BE(zlib.crc32(body)); return Buffer.concat([n, body, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(8, 0); head.writeUInt32BE(8, 4); head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: 8 }, () => [r, g, b]).flat())]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array(8).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}
const IDS = ["cobble", "slate", "gone"];
// a colour nothing else in the world has; each material's files differ a little, because a download is kept by its checksum
const picturesFor = (id) => { const k = IDS.indexOf(id); return { diff: png([230, 20, 230 - k]), nor_gl: png([128, 128, 255 - k]), arm: png([255, 220, k]) }; };
const fileList = (id) => Object.fromEntries([["Diffuse", "diff"], ["nor_gl", "nor_gl"], ["arm", "arm"]].map(([key, name]) => [key, { "1k": { jpg: {
  url: `https://dl.polyhaven.org/file/made-up/${id}_${name}_1k.jpg`, md5: md5(picturesFor(id)[name]), size: picturesFor(id)[name].length } } }]));
const LIST = Object.fromEntries(IDS.map((id) => [id, { name: id, type: 1, category: "Stone", tags: [], dimensions: [2000, 2000] }]));

const world = () => applyOperations(createWorld("materials"), [
  { op: "add_item", layer: "build", id: "h", kind: "house", position: [0, 0, 0] },
  { op: "add_item", layer: "ground", id: "r", kind: "road", position: [0, 0, 9] },
  { op: "add_item", layer: "ground", id: "p", kind: "city_ground", position: [0, 0, -9] },
  { op: "set_sky", hour: 12 },
], { internal: true });
const textured = (id) => applyOperations(world(), [{ op: "set_texture", layer: "ground", id: "r", texture: `ph:${id}` }, { op: "set_texture", layer: "ground", id: "p", texture: `ph:${id}` }], { internal: true });

const asked = [], unexpected = [];
let gate = Promise.resolve(), open_ = () => {};
const hold = () => { gate = new Promise((r) => { open_ = r; }); };
const CORS = { "access-control-allow-origin": "*" };
async function beforeGoto(page, srv) {
  await page.addInitScript(() => {
    const P = WebGL2RenderingContext.prototype, S = (window.__gl = { link: 0, del: 0 });
    for (const [n, k] of [["linkProgram", "link"], ["deleteProgram", "del"]]) { const f = P[n]; P[n] = function (...a) { S[k]++; return f.apply(this, a); }; }
  });
  await page.route((u) => !u.href.startsWith(srv.url) && !/^(data|blob):/.test(u.protocol), (route) => { unexpected.push(route.request().url()); route.abort("blockedbyclient"); });
  await page.route("https://api.polyhaven.com/**", (route) => {
    const u = new URL(route.request().url()); asked.push(u.href);
    const json = u.pathname === "/assets" ? LIST : fileList(u.pathname.split("/").pop());
    return route.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: JSON.stringify(json) });
  });
  await page.route("https://dl.polyhaven.org/**", async (route) => {
    const u = new URL(route.request().url()); asked.push(u.href);
    await gate;
    const m = /\/(\w+?)_(diff|nor_gl|arm)_1k\.jpg$/.exec(u.pathname);
    if (m[1] === "gone") return route.fulfill({ status: 404, headers: CORS, body: "no" });
    return route.fulfill({ status: 200, headers: CORS, contentType: "image/png", body: picturesFor(m[1])[m[2]] });
  });
}
const pictureRequests = (id) => asked.filter((u) => u.includes(`/made-up/${id}_`)).length;

let visit = 0;
async function open(page, url, finish, w) {
  await page.setViewportSize({ width: 640, height: 420 });   // small: the test machine draws each frame on the processor
  await page.goto(`${url}?visit=${++visit}&finish=${finish}&finish-test=1${w ? worldToFragment(w) : ""}`, { waitUntil: "load" });
  await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.shapes > 0 && document.querySelector("#viewport canvas")?.dataset.draws > 2);
  if (finish !== "plain") await page.waitForFunction(() => document.getElementById("viewport").dataset.warmed !== undefined, null, { timeout: 30000 });   // only the film looks build programs ahead
  await page.waitForTimeout(300);
}
const draws = (page) => page.evaluate(() => Number(document.querySelector("#viewport canvas").dataset.draws) || 0);
const frames = (page, n = 4) => page.evaluate(async (k) => { for (let i = 0; i < k; i++) await new Promise((r) => requestAnimationFrame(r)); }, n);
// for every drawn surface that takes a material: "item:ready"
const pictured = (page) => page.evaluate(() => window.SyokOpenWorldFinishTest.objects().filter((o) => o.material.userData?.pictures).map((o) => `${o.userData.id}:${o.material.userData.pictures.uPhReady.value}`).sort());
const ready = (page, list) => page.waitForFunction((want) => JSON.stringify(window.SyokOpenWorldFinishTest.objects().filter((o) => o.material.userData?.pictures).map((o) => `${o.userData.id}:${o.material.userData.pictures.uPhReady.value}`).sort()) === want, JSON.stringify(list), { timeout: 30000 });
// how many pixels of the 3D view have the made-up material's colour (red and blue well above green)
async function magenta(page) {
  await frames(page);
  const shot = (await page.locator("#viewport canvas").screenshot()).toString("base64");
  return page.evaluate(async (data) => {
    const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    const p = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < p.length; i += 4) if (p[i] > 70 && p[i + 2] > 70 && p[i] > p[i + 1] * 1.6 && p[i + 2] > p[i + 1] * 1.6) n++;
    return n;
  }, shot);
}
// starts the shelf's action as the shelf does; its answer is left in window.__answer
const act = (page, id) => page.evaluate(async (name) => {
  const { assetAction } = await import(new URL("editor/assets-actions.js", location.origin + location.pathname).href);
  window.__answer = undefined; window.__said = [];
  assetAction("material")({ id: name, name, kind: "material", group: "Stone", tags: [] }, { say: (t) => window.__said.push(t) }).then((r) => { window.__answer = r; });
}, id);
const answer = async (page) => { await page.waitForFunction(() => window.__answer !== undefined, null, { timeout: 30000 }); return page.evaluate(() => window.__answer); };

const steps = [
  { name: "opening the page asks Poly Haven nothing", async run({ page, assert, url }) {
    await open(page, url, "good", world());
    assert.deepEqual(asked, []);
    assert.deepEqual(await pictured(page), []);
  } },
  { name: "a saved world shows plain colour first, then the material, with no shader program built again and one download for two surfaces", async run({ page, assert, url }) {
    hold();
    await open(page, url, "good", textured("cobble"));
    assert.deepEqual(await pictured(page), ["p:0", "r:0"]);
    assert.equal(await magenta(page), 0, "plain colour while the pictures are on the way");
    const before = await page.evaluate(() => ({ ...window.__gl }));
    const drawsBefore = await draws(page);
    open_();
    await ready(page, ["p:1", "r:1"]);
    // The arrival itself asks for a new drawing (editor.js: onPictures -> invalidate). Two drawings are waited for, so the picture measured is one
    // made after the arrival; the amount asked for is unchanged. Without that request a still scene is only drawn again every half second.
    await page.waitForFunction((n) => Number(document.querySelector("#viewport canvas").dataset.draws) >= n + 2, drawsBefore, { timeout: 30000 });
    assert.ok(await magenta(page) > 150, "the material is drawn");
    assert.deepEqual(await page.evaluate(() => ({ ...window.__gl })), before, "no program built or deleted when the pictures arrived");
    assert.equal(pictureRequests("cobble"), 3, "colour, normal and arm, once each");
    await page.evaluate(() => window.SyokOpenWorldFinishTest.redraw());
    await frames(page);
    assert.deepEqual(await page.evaluate(() => ({ ...window.__gl })), before, "a redraw builds no program again");
    assert.deepEqual(await pictured(page), ["p:1", "r:1"]);
  } },
  { name: "with nothing selected it asks what to put the material on; Ground covers the ground; Undo restores; Save and Open keep it", async run({ page, assert, url }) {
    await open(page, url, "good", world());
    await act(page, "slate");
    await page.waitForSelector("#material-on");
    const buttons = await page.$$eval("#material-on button", (list) => list.map((b) => [b.textContent, b.dataset.tip?.split(/\s+/).length]));
    assert.deepEqual(buttons.map((b) => b[0]), ["Ground", "Roads", "Walls", "Roofs", "Cancel"]);
    assert.ok(buttons.every(([, words]) => words >= 3 && words <= 20), JSON.stringify(buttons));
    await page.click("#material-on-ground");
    const done = await answer(page);
    assert.deepEqual(done, { ok: true, message: "slate is on the ground. Undo takes it back." });
    await ready(page, ["p:1"]);
    assert.ok(await magenta(page) > 800, "the ground under everything has the material too");
    assert.equal(pictureRequests("slate"), 3);
    await page.click("#save");
    await page.click("#undo");
    await ready(page, []);
    await frames(page);
    assert.equal(await magenta(page), 0, "one Undo takes the whole change back");
    await page.click("#load");
    await ready(page, ["p:1"]);
    assert.ok(await magenta(page) > 800, "the saved world has its material");
    assert.equal(pictureRequests("slate"), 3, "kept in the browser, not downloaded again");
  } },
  { name: "Cancel changes nothing and asks for nothing", async run({ page, assert, url }) {
    await open(page, url, "good", world());
    const n = asked.length;
    await act(page, "cobble");
    await page.click("#material-on-cancel");
    assert.deepEqual(await answer(page), { ok: false, message: "Nothing was changed." });
    assert.deepEqual([asked.length, await pictured(page)], [n, []]);
  } },
  { name: "the plain look keeps plain colours and downloads nothing", async run({ page, assert, url }) {
    const n = asked.length;
    await open(page, url, "plain", textured("cobble"));
    assert.deepEqual([await pictured(page), await magenta(page), asked.length], [[], 0, n]);
  } },
  { name: "pictures that cannot be had leave the plain colour and one plain line", async run({ page, assert, url }) {
    await open(page, url, "good", textured("gone"));
    await page.waitForFunction(() => document.getElementById("status").textContent === "A material could not be downloaded, so that surface shows its plain colour.");
    assert.deepEqual(await pictured(page), ["p:0", "r:0"]);
    assert.equal(await magenta(page), 0);
  } },
  { name: "with the connection switched off a saved material stays plain with the reason, and nothing is asked of Poly Haven", async run({ page, assert, url }) {
    await page.evaluate(() => localStorage.setItem("syok_open_world_advanced", JSON.stringify({ connectionsOff: true, endpoints: [] })));
    const n = asked.length;
    await open(page, url, "good", textured("cobble"));   // "cobble" is kept in the browser from the steps before: still not drawn from a new request
    await page.waitForFunction(() => /^Free assets are turned off .* press Apply to use them\.$/.test(document.getElementById("status").textContent));
    assert.deepEqual([await pictured(page), await magenta(page), asked.length], [["p:0", "r:0"], 0, n]);
    await page.evaluate(() => localStorage.removeItem("syok_open_world_advanced"));
  } },
  { name: "nothing left the page except to the stand-in", async run({ assert }) { assert.deepEqual(unexpected, []); } },
];
const r = await runPage(steps, { beforeGoto, screenshot: "assets-d.png", expectedFailures: [/HTTP 404: https:\/\/dl\.polyhaven\.org/, /console error: Failed to load resource.*404/] });
process.exit(r.ok ? 0 : 1);
