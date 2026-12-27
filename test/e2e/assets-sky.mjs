// e2e: a sky photo in the Scene Builder. Poly Haven is a stand-in here: the file list and a tiny sky made in this file (64 x 32 pixels, each side of
// the sky its own colour, one very bright "sun"), so no real picture is in the repository and nothing leaves this machine.
// Checks: nothing is asked before a photo is picked; the photo is the backdrop at level plain and with the Look; the world's sun sits where the bright
// spot is; turning moves picture and sun together; standing things in it hides the drawn ground; no program is built again on later frames; one Undo
// restores the drawn sky; save and load keeps it; a recorded clip has the photo in it; a photo that cannot be fetched leaves the drawn sky and one line.
import { main } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { worldToFragment } from "../../src/share.mjs";
import { md5 } from "../../src/polyhaven.mjs";
import { pixelDirection, turned } from "../../src/skyphoto.mjs";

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
let down = false;

async function beforeGoto(page, srv) {
  await page.route((u) => !u.href.startsWith(srv.url) && !/^(data|blob):/.test(u.protocol), (route) => { unexpected.push(route.request().url()); route.abort("blockedbyclient"); });
  await page.route("https://api.polyhaven.com/**", (route) => {
    const u = new URL(route.request().url()), id = u.pathname.split("/").pop();
    log.push(u.pathname);
    if (down || !u.pathname.startsWith("/files/")) return route.fulfill({ status: 500, headers: CORS, body: "down" });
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
const total = (f) => Object.values(f).reduce((a, b) => a + b, 0);
const sunAngle = (got, turn) => {
  const want = turned(pixelDirection(SUN.x, SUN.y, W, H), turn), have = got.split(",").map(Number);
  return (Math.acos(Math.min(1, want.reduce((n, v, i) => n + v * have[i], 0))) * 180) / Math.PI;
};
// looks a little upward, so a good part of the sky is in the view whatever the template
const lookUp = async (page) => {
  const r = await page.locator("#viewport canvas").boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y - r.height / 16, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(600);
};
const undo = async (page) => { await page.evaluate(() => document.getElementById("undo").click()); await frames(page); };

async function open(page, url, finish) {
  await page.goto(`${url}?finish=${finish}&finish-test=1`, { waitUntil: "load" });
  await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.shapes > 0 && document.querySelector("#viewport canvas")?.dataset.draws > 2);
  if (await page.evaluate(() => document.documentElement.dataset.doorOpen === "true")) await page.locator("#door-skip").click();
  await page.waitForTimeout(1500);
}

const steps = [
  { name: "nothing is asked of Poly Haven before a photo is picked; the hand controls are off and say why", async run({ page, assert }) {
    await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.shapes > 0);
    await page.waitForTimeout(500);
    assert.deepEqual(log, []);
    assert.equal(await page.locator("#sky-photo-remove").isDisabled(), true);
    assert.match(await page.locator("#sky-photo-info").textContent(), /No sky photo yet/);
  } },
  ...["plain", "good", "best"].map((finish) => ({ name: `level ${finish}: the photo is the backdrop and its bright spot is the sun; turning moves both; one Undo brings the drawn sky back`, async run({ page, assert, url }) {
    await page.setViewportSize({ width: 900, height: 600 });
    await open(page, url, finish);
    await lookUp(page);
    const drawn = await view(page);
    const r = await pick(page);
    assert.equal(r.ok, true, r.message);
    await frames(page);
    let d = await data(page);
    assert.equal(d.skyPhoto, "test_sky");
    assert.ok(sunAngle(d.skySun, 0) < 5, `sun off by ${sunAngle(d.skySun, 0)} degrees`);
    const shown = await view(page);
    assert.ok(total(shown) > total(drawn) + 300, `the photo is in the view: ${JSON.stringify(drawn)} then ${JSON.stringify(shown)}`);
    assert.equal(await page.locator("#sky-hour").isDisabled(), true);
    assert.match(await page.locator("#sky-photo-info").textContent(), /from Poly Haven.*hour does nothing/);
    // turn: the sun goes with the picture
    await page.evaluate(() => { const t = document.getElementById("sky-photo-turn"); t.value = "180"; t.dispatchEvent(new Event("input", { bubbles: true })); t.dispatchEvent(new Event("change", { bubbles: true })); });
    await frames(page);
    d = await data(page);
    assert.ok(sunAngle(d.skySun, 180) < 5, `turned sun off by ${sunAngle(d.skySun, 180)} degrees`);
    const turnedView = await view(page);
    assert.ok(Object.keys(shown).some((k) => Math.abs(shown[k] - turnedView[k]) > 100), `the picture turned: ${JSON.stringify(shown)} then ${JSON.stringify(turnedView)}`);
    // one Undo for the turn, one for the photo
    await undo(page);
    assert.ok(sunAngle((await data(page)).skySun, 0) < 5);
    await undo(page);
    d = await data(page);
    assert.equal(d.skyPhoto, undefined);
    assert.equal(await page.locator("#sky-hour").isDisabled(), false);
    assert.ok(total(await view(page)) < total(drawn) + 50, "the drawn sky is back");
  } })),
  { name: "setting the photo builds no lit program again, and later frames, redraws and turns build nothing", async run({ page, assert, url }) {
    await page.setViewportSize({ width: 420, height: 300 });
    await open(page, url, "good");
    await page.waitForFunction(() => document.getElementById("viewport").dataset.warmed !== undefined, null, { timeout: 30000 });
    const names = () => page.evaluate(() => window.SyokOpenWorldFinishTest.programs());
    const before = new Set(await names());
    assert.equal((await pick(page)).ok, true);
    await frames(page, 8);
    await page.waitForTimeout(1500);
    const added = (await names()).filter((n) => !before.has(n)).map((n) => n.split(":")[0]);
    assert.deepEqual(added.filter((k) => ["physical", "lambert", "phong", "toon"].includes(k)), [], "no lit program is built for the photo: " + added);
    const again = async (what) => {
      const a = await page.evaluate(() => ({ ...window.__gl }));
      await what(); await frames(page, 6);
      const b = await page.evaluate(() => ({ ...window.__gl }));
      assert.deepEqual([b.del - a.del, b.link - a.link], [0, 0], "[deleted, built]");
    };
    await again(() => frames(page, 6));
    await again(() => page.evaluate(() => window.SyokOpenWorldFinishTest.redraw()));
    await again(() => page.evaluate(() => { const t = document.getElementById("sky-photo-turn"); t.value = "45"; t.dispatchEvent(new Event("input", { bubbles: true })); t.dispatchEvent(new Event("change", { bubbles: true })); }));
    await undo(page); await undo(page);
    await again(async () => { assert.equal((await pick(page)).ok, true); });
  } },
  { name: "standing things in the photo hides the drawn ground; save and load keeps the photo, the choice and the turn", async run({ page, assert, url }) {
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
  } },
  { name: "a recorded clip has the photo in it", async run({ page, assert }) {
    await page.locator("#starter-shoot").click();
    await page.waitForFunction(() => /Starter shoot ready/.test(document.getElementById("record-status").textContent));
    // updated: the wait for the recording, not what is checked. Recording the 10 s clip took 220 to 270 s on the usual test machine, but about
    // 1.8 times longer on slow ones (27 Dec 2026: three runs passed the old 400 s wait while every earlier 3D step was slower too), so the wait
    // is 900 s. What the clip must contain is unchanged.
    const clip = page.waitForEvent("download", { timeout: 900000 });
    await page.locator("#record").click();
    const path = await (await clip).path();
    const fs = await import("node:fs");
    const found = await page.evaluate(async (b64) => {
      const v = document.createElement("video"); v.muted = true;
      v.src = "data:video/mp4;base64," + b64;   // an address inside itself: seeking it makes no request that could be cut off
      await new Promise((r, no) => { v.onloadeddata = r; v.onerror = () => no(new Error("cannot play the clip")); });
      const c = new OffscreenCanvas(v.videoWidth, v.videoHeight), g = c.getContext("2d"), out = { n: 0 };
      for (const t of [0.1, 3.5, 7, 9.5]) {
        v.currentTime = t; await new Promise((r) => { v.onseeked = r; });
        g.drawImage(v, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        for (let i = 0; i < d.length; i += 16) {
          const [r, gr, b] = [d[i], d[i + 1], d[i + 2]];
          if ((r > 150 && gr < 110 && b > 110) || (r < 110 && gr > 140 && b > 150 && Math.abs(b - gr) < 45) || (r > 160 && gr > 140 && b < 110) || (b > 160 && r < 170 && gr < 120)) out.n++;
        }
      }
            return out.n;
    }, fs.readFileSync(path).toString("base64"));
    assert.ok(found > 300, `the photo's colours are in the recorded frames (${found})`);
    await page.waitForFunction(() => !!document.documentElement.dataset.recorded, null, { timeout: 900000 });   // updated: same wait as above
  } },
  { name: "a photo that cannot be fetched leaves the drawn sky and says so in one line", async run({ page, assert, url }) {
    await open(page, url, "plain");
    down = true;
    const r = await pick(page, "other_sky");
    assert.equal(r.ok, false); assert.match(r.message, /Poly Haven/);
    // a world that names it still opens
    await page.waitForTimeout(1500);
    const w = createWorld("Gone");
    w.sky = { hour: 12, weather: "clear", amount: 1, picture: { from: "polyhaven", id: "gone_sky", size: "2k" } };
    await page.goto(`${url}?visit=2&finish=plain${worldToFragment(w)}`, { waitUntil: "load" });
    await page.waitForFunction(() => /could not be fetched/.test(document.getElementById("status").textContent), null, { timeout: 30000 });
    assert.equal((await data(page)).skyPhoto, undefined);
    assert.match(await page.locator("#sky-photo-info").textContent(), /could not be fetched/);
    assert.equal(await page.locator("#sky-hour").isDisabled(), false);
    assert.deepEqual(unexpected, [], "no request to any other outside address");
  } },
];

await main(steps, { screenshot: "assets-sky.png", timeout: 180000, initScript: count, beforeGoto, expectedFailures: [/HTTP 500: https:\/\/api\.polyhaven\.com/, /console error: Failed to load resource.*500/] });
