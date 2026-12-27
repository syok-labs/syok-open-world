// Shared setup for assets-sky.mjs and assets-sky-record.mjs (no job runs this file): the stand-in Poly Haven with its tiny made-up sky, the page
// helpers, and the step that leaves the page with the photo saved, loaded again and stood in.
import { md5 } from "../../src/polyhaven.mjs";

const W = 64, H = 32, SUN = { x: 40, y: 8 };
function rgbe(r, g, b) {
  const v = Math.max(r, g, b);
  if (v < 1e-32) return [0, 0, 0, 0];
  const e = Math.ceil(Math.log2(v) + 1e-9), s = 256 / 2 ** e;
  return [Math.min(255, r * s), Math.min(255, g * s), Math.min(255, b * s), e + 128].map(Math.floor);
}
// four sides of the sky in four colours, a plain green-grey land, one very bright pixel
const SIDES = [[0.9, 0.05, 0.6], [0.05, 0.7, 0.8], [0.9, 0.7, 0.05], [0.25, 0.1, 0.9]];
const bytes = [];
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const sun = x === SUN.x && y === SUN.y;
  bytes.push(...rgbe(...(sun ? [3000, 2800, 2400] : y < H / 2 ? SIDES[Math.floor((x * 4) / W)] : [0.2, 0.22, 0.15])));
}
const HDR = Buffer.concat([Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${H} +X ${W}\n`), Buffer.from(bytes)]);
const file = (id) => ({ url: `https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/${id}_2k.hdr`, md5: md5(HDR), size: HDR.length });
const CORS = { "access-control-allow-origin": "*" };
const log = [], unexpected = [];
const service = { down: false };   // a test sets service.down to make the file list answer 500

async function beforeGoto(page, srv) {
  await page.route((u) => !u.href.startsWith(srv.url) && !/^(data|blob):/.test(u.protocol), (route) => { unexpected.push(route.request().url()); route.abort("blockedbyclient"); });
  await page.route("https://api.polyhaven.com/**", (route) => {
    const u = new URL(route.request().url()), id = u.pathname.split("/").pop();
    log.push(u.pathname);
    if (service.down || !u.pathname.startsWith("/files/")) return route.fulfill({ status: 500, headers: CORS, body: "down" });
    return route.fulfill({ status: 200, headers: CORS, contentType: "application/json", body: JSON.stringify({ hdri: { "2k": { hdr: file(id) } } }) });
  });
  await page.route("https://dl.polyhaven.org/**", (route) => { log.push(new URL(route.request().url()).pathname); return route.fulfill({ status: 200, headers: CORS, contentType: "image/vnd.radiance", body: HDR }); });
}

const count = () => {
  const P = WebGL2RenderingContext.prototype, S = (window.__gl = { link: 0, del: 0 });
  for (const [n, k] of [["linkProgram", "link"], ["deleteProgram", "del"]]) { const f = P[n]; P[n] = function (...a) { S[k]++; return f.apply(this, a); }; }
};
const frames = (page, n = 4) => page.evaluate(async (k) => { for (let i = 0; i < k; i++) await new Promise((r) => requestAnimationFrame(r)); }, n);
const data = (page) => page.evaluate(() => ({ ...document.getElementById("viewport").dataset }));
const pick = (page, id = "test_sky") => page.evaluate(async (name) => {
  const { assetAction } = await import(new URL("editor/assets-actions.js", location.href));
  return assetAction("sky")({ id: name, name: "Test sky", kind: "sky" }, { say: () => {} });
}, id);
// which of the photo's four side colours are in the 3D view now
const coloursIn = (page, png) => page.evaluate(async (src) => {
  const img = await createImageBitmap(new Blob([Uint8Array.from(atob(src), (c) => c.charCodeAt(0))], { type: "image/png" })), c = new OffscreenCanvas(img.width, img.height), g = c.getContext("2d");
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, img.width, img.height).data, found = { pink: 0, cyan: 0, yellow: 0, violet: 0 };
  for (let i = 0; i < d.length; i += 16) {
    const [r, gr, b] = [d[i], d[i + 1], d[i + 2]];
    if (r > 150 && gr < 110 && b > 110) found.pink++;
    else if (r < 110 && gr > 140 && b > 150 && Math.abs(b - gr) < 45) found.cyan++;   // not the drawn sky's blue
    else if (r > 160 && gr > 140 && b < 110) found.yellow++;
    else if (b > 160 && r < 170 && gr < 120) found.violet++;
  }
  return found;
}, png);
const view = async (page) => { await frames(page); return coloursIn(page, (await page.locator("#viewport canvas").screenshot()).toString("base64")); };

async function open(page, url, finish) {
  await page.goto(`${url}?finish=${finish}&finish-test=1`, { waitUntil: "load" });
  await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.shapes > 0 && document.querySelector("#viewport canvas")?.dataset.draws > 2);
  if (await page.evaluate(() => document.documentElement.dataset.doorOpen === "true")) await page.locator("#door-skip").click();
  await page.waitForTimeout(1500);
}

// Run by both files: assets-sky.mjs checks it, assets-sky-record.mjs records from the state it leaves.
const standing = { name: "standing things in the photo hides the drawn ground; save and load keeps the photo, the choice and the turn", async run({ page, assert, url }) {
    await page.setViewportSize({ width: 900, height: 600 });
    await open(page, url, "good");
    assert.equal((await pick(page)).ok, true);
    await frames(page);
    assert.equal((await data(page)).skyGround, "drawn");
    await page.locator("#sky-photo-stand").click(); await frames(page, 6);
    let d = await data(page);
    assert.equal(d.skyGround, "photo"); assert.equal(d.finishGround, "photo");
    assert.match(await page.locator("#sky-photo-stand").textContent(), /drawn ground again/);
    await page.locator("#save").click();
    await page.waitForFunction(() => /^Saved/.test(document.getElementById("status").textContent));
    const saved = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world).sky.picture);
    assert.deepEqual(saved, { from: "polyhaven", id: "test_sky", size: "2k", ground: true });
    await page.locator("#sky-photo-remove").click(); await frames(page);
    assert.equal((await data(page)).skyPhoto, undefined);
    const asked = log.length;
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.shapes > 0);
    await page.locator("#load").click();
    await page.waitForFunction(() => document.getElementById("viewport").dataset.skyPhoto === "test_sky", null, { timeout: 30000 });
    await frames(page);
    assert.equal((await data(page)).skyGround, "photo");
    assert.equal(log.length, asked, "the kept file is used: nothing was asked again");
  } };

export { W, H, SUN, log, unexpected, service, count, beforeGoto, frames, data, pick, view, open, standing };
