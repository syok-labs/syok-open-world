// e2e for View Maker's three starts (photos or a video, one picture, words), with a STAND-IN bridge and no network. The splats and pictures are
// made up here. Proves: without the Modal app, or without the tick, nothing is sent; one press sends exactly one upload; "model files still
// downloading" allows a second press; the run is polled, saved, kept in this browser and opened upright inside the place; Check again after a
// reload sends nothing new; words use two separate ticks. No engine was run: this proves the page, not the 3D result.
import zlib from "node:zlib";
import { runPage } from "./page.mjs";
import { planePoints, plyFromPoints } from "../helpers/synthetic-splat.mjs";
import { findUp, firstPhotoView, turnView } from "../../src/scanview.mjs";
import { rotationFromTo } from "../../src/splatlevel.mjs";

// A made-up place: a floor with a few things on it, tipped by 25 degrees as a first photo would leave it, so it must be stood up. As in every file
// the app writes, the first photo was taken from 0,0,0 looking along -z: here from 1.6 above the floor, near its edge.
const room = () => {
  const pts = planePoints(3600, 10);
  for (const [cx, cz] of [[1, 1], [-2, -1.5], [2, -2]]) for (let x = -5; x <= 5; x++) for (let y = 1; y <= 12; y++) for (let z = -5; z <= 5; z += 2) pts.push({ x: cx + x * 0.08, y: y * 0.1, z: cz + z * 0.08, rgb: [0.9, 0.3, 0.2], r: 0.08 });
  const a = (25 * Math.PI) / 180;
  return pts.map((p) => ({ ...p, y: p.y - 1.6, z: p.z - 4 })).map((p) => ({ ...p, y: p.y * Math.cos(a) - p.z * Math.sin(a), z: p.y * Math.sin(a) + p.z * Math.cos(a) }));
};
const ROOM = room(), PLY = Buffer.from(plyFromPoints(ROOM));
const centres = Float32Array.from(ROOM.flatMap((p) => [p.x, p.y, p.z]));
const EXPECT = turnView(firstPhotoView(centres), rotationFromTo(findUp(centres).up, [0, 1, 0]));
// A made-up .spz (version 2): a wall of points 4 units in front of the middle, as a place made from one picture would be.
const SPZ = (() => {
  const n = 400, head = Buffer.alloc(16), pos = Buffer.alloc(n * 9);
  head.writeUInt32LE(0x5053474e, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(n, 8); head[13] = 12;
  for (let i = 0; i < n; i++) [((i % 20) - 9.5) * 0.15, (Math.floor(i / 20) - 9.5) * 0.15, -4].forEach((v, k) => pos.writeIntLE(Math.round(v * 4096), i * 9 + k * 3, 3));
  return zlib.gzipSync(Buffer.concat([head, pos, Buffer.alloc(n, 255), Buffer.alloc(n * 3, 200), Buffer.alloc(n * 3, 120), Buffer.alloc(n * 3, 128)]));
})();

const JOB = "0123456789abcdef", JOB2 = "fedcba9876543210", HOST = "https://me.stand-in.workers.dev/s/";
const fakeBridge = ({ job, job2, host }) => {
  window.__calls = []; window.__key = false; window.__send = "ok"; window.__hold = false; let polls = 0, mode = "photos";
  const fail = (status, data) => Object.assign(new Error(data.message || data.error), { status, code: data.error, data });
  const api = async (path, o = {}) => {
    const call = { method: o.method || "GET", path };
    if (o.body instanceof Blob) {
      const form = await new Response(o.body, { headers: o.headers }).formData();
      call.fields = [...form.keys()];
      call.values = Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : `${v.name} ${v.type}`]));
      const file = form.get("photos") ?? form.get("picture");
      call.size = file.size;
      call.entries = [...new TextDecoder("latin1").decode(await file.arrayBuffer()).matchAll(/PK\x01\x02[\s\S]{42}(photo-\d{3}\.jpg)/g)].length;
    } else if (o.body) call.body = JSON.parse(o.body);
    window.__calls.push(call);
    if (path === "/v1/effects/keys" && window.__slow) await new Promise((go) => { window.__go = go; });
    if (path === "/v1/effects/keys") return { services: [{ provider: "modalh3", connected: window.__key }] };
    if (path === "/v1/effects/modal/scan") {
      if (window.__send === "downloading") throw fail(409, { weights: "downloading", message: "The scan model files are not on your Modal account yet; their download has started." });
      polls = 0; mode = call.values.mode; return { job: mode === "photos" ? job : job2, state: "queued", estimate: { approx: true } };
    }
    for (const id of [job, job2]) {
      if (path === `/v1/effects/modal/scan/status/${id}`) {
        polls += 1; const state = window.__hold || polls < 2 ? "queued" : polls < 3 ? "generating" : "done";
        return { job: id, kind: "scan", swap: { state }, ...(state === "done" ? { scan: { photos_used: id === job ? 3 : 1, photos_placed: id === job ? 3 : 1, splats: 4000 } } : {}) };
      }
      if (path === `/v1/effects/modal/scan/save/${id}`) { const name = `syok-scan-${id}.${id === job ? "ply" : "spz"}`; return { file: { url: host + name, name } }; }
    }
    if (path === "/v1/keys") return { providers: [{ provider: "gemini", status: "active" }] };
    if (path === "/v1/keys/free-only") return { pictures: true };
    if (path === "/v1/media") {
      const c = document.createElement("canvas"); c.width = 320; c.height = 180; const g = c.getContext("2d"); g.fillStyle = "#468"; g.fillRect(0, 0, 320, 180);
      return { url: c.toDataURL("image/png"), provider: "gemini", model: "stand-in" };
    }
    if (/^\/v1\/(me|usage|qwen)/.test(path)) return {};
    throw fail(404, { error: "not found" });
  };
  const fake = { signedIn: () => true, isPaid: () => true, api, signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const outside = [], downloads = [];
const beforeGoto = async (page, srv) => {
  await page.addInitScript(fakeBridge, { job: JOB, job2: JOB2, host: HOST });
  await page.route("**/*", async (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    if (u.startsWith(HOST)) { downloads.push(u); return route.fulfill({ status: 200, contentType: "application/octet-stream", body: u.endsWith(".spz") ? SPZ : PLY, headers: { "access-control-allow-origin": "*" } }); }
    outside.push(u); return route.abort();
  });
};

const R = "#route-view-maker";
const sends = (page) => page.evaluate(() => window.__calls.filter((c) => c.path === "/v1/effects/modal/scan"));
const calls = (page, part) => page.evaluate((p) => window.__calls.filter((c) => c.path.includes(p)), part);
const paid = (page) => page.evaluate(() => window.__calls.filter((c) => c.path === "/v1/effects/modal/scan" || c.path === "/v1/media").length);
const says = (page, re, id = "vm-run-status") => page.waitForFunction(([r, i]) => new RegExp(r).test(document.getElementById(i).textContent), [re.source, id], { timeout: 60000 });
const force = (page) => page.evaluate(() => { const b = document.getElementById("vm-make"); b.disabled = false; b.click(); });
const screenIs = (page, s) => page.waitForFunction((v) => document.getElementById("vm-canvas").dataset.screen === v, s, { timeout: 90000 });
const visit = async (page) => { await page.evaluate(() => { location.hash = "#/view-maker"; }); await page.waitForSelector(`${R} #vm-canvas`); };
const fast = (page) => page.evaluate(() => { document.getElementById("vm-run").dataset.pollMs = "100"; });
const review = async (page) => { await page.click("#vm-make"); await page.waitForSelector("#vm-tick-row:not([hidden])", { timeout: 60000 }); };
const send = async (page) => { await page.check("#vm-tick"); await page.click("#vm-make"); };
const stored = (page, k) => page.evaluate((key) => localStorage.getItem(key), k);
const eye = async (page) => (await page.getAttribute("#vm-view", "data-eye")).split(",").map(Number);
const near = (a, b, d = 0.01) => a.every((v, i) => Math.abs(v - b[i]) < d);
const close = async (page) => { await page.click("#vm-close"); await screenIs(page, "start"); };
// Draws pictures in the page and gives them to a file input.
const give = (page, id, count) => page.evaluate(async ({ id, count }) => {
  const dt = new DataTransfer(); let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const c = document.createElement("canvas"); c.width = 960; c.height = 720; const g = c.getContext("2d");
  for (let y = 0; y < 720; y += 20) for (let x = 0; x < 960; x += 20) { g.fillStyle = `rgb(${rnd() * 255 | 0},${rnd() * 255 | 0},${rnd() * 255 | 0})`; g.fillRect(x, y, 20, 20); }
  const blob = await new Promise((r) => c.toBlob(r, "image/png"));
  for (let i = 0; i < count; i++) dt.items.add(new File([blob], `p${i}.png`, { type: "image/png" }));
  const inp = document.getElementById(id); inp.files = dt.files; inp.dispatchEvent(new Event("change", { bubbles: true }));
}, { id, count });
const photosReady = async (page, n) => { await give(page, "vm-photos", n); await page.waitForFunction((t) => document.getElementById("vm-photos-card").dataset.state === "ready" && document.getElementById("vm-progress").textContent.includes(t), `Checked ${n} photos`, { timeout: 60000 }); };

const steps = [
  { name: "three tiles are on; every control of the three cards has a tip; nothing is called", async run({ page, assert }) {
    await visit(page); await fast(page);
    for (const which of ["photos", "image", "text"]) {
      await page.click(`#vm-tile-${which}`); await screenIs(page, which);
      const tips = await page.$$eval(`#vm-${which}-card :is(summary, input, select, button, a)`, (all) => all.map((n) => [n.id || n.tagName, n.dataset.tip ?? "", (n.textContent || "").trim()]));
      assert.ok(tips.length >= 8, `${which}: ${tips.length}`);
      for (const [id, tip, label] of tips) { const n = tip.split(/\s+/).filter(Boolean).length; assert.ok(n >= 3 && n <= 20 && tip.endsWith(".") && tip !== label, `${id}: "${tip}"`); }
      await page.click(`#vm-${which}-back`);
    }
    assert.equal(await page.evaluate(() => window.__calls.filter((c) => c.path.startsWith("/v1/effects")).length), 0);
  } },
  { name: "photos: the Modal app is not connected, so one plain sentence and nothing is sent", async run({ page, assert }) {
    await page.click("#vm-tile-photos");
    await photosReady(page, 3);
    assert.match(await page.locator("#vm-gate").innerText(), /Only 3 photos: holes are likely/);
    await page.click("#vm-make");
    await says(page, /^Your Modal app is not connected/);
    assert.equal(await page.isHidden("#vm-tick-row"), true);
    await force(page);
    await says(page, /not connected/);
    assert.equal((await sends(page)).length, 0);
  } },
  { name: "connected: the first press shows the estimate and a tick box; without the tick nothing is sent", async run({ page, assert }) {
    await page.evaluate(() => { window.__key = true; });
    await review(page);
    const t = await page.locator("#vm-estimate").innerText();
    for (const re of [/from 3 photos \(\d+\.\d MB\), Quick quality/, /One run on 29 Dec 2026 \(39 photos, Quick\) took 116 seconds/, /L40S graphics card costs US\$0\.000553/, /your own account/]) assert.match(t, re);
    assert.equal(await page.isChecked("#vm-tick"), false);
    assert.equal(await page.locator("#vm-make").isDisabled(), true);
    await force(page);
    await page.waitForSelector("#vm-tick-row:not([hidden])");
    await page.check("#vm-tick"); await page.selectOption("#vm-quality", "full");
    assert.equal(await page.isHidden("#vm-tick-row"), true, "a change takes the tick away");
    assert.equal((await sends(page)).length, 0);
  } },
  { name: "a change while the upload is being prepared takes the old price away: nothing can be sent for the old choice", async run({ page, assert }) {
    await page.selectOption("#vm-quality", "quick");
    await page.evaluate(() => { window.__slow = true; });
    await page.click("#vm-make");
    await page.waitForFunction(() => !!window.__go);
    await page.selectOption("#vm-quality", "full");
    await page.evaluate(() => { window.__slow = false; window.__go(); });
    await says(page, /Something was changed meanwhile/);
    assert.equal(await page.isHidden("#vm-tick-row"), true, "the price of the old choice is on screen");
    await review(page);
    assert.match(await page.locator("#vm-estimate").innerText(), /Full quality/);
    await page.selectOption("#vm-quality", "quick"); await page.selectOption("#vm-quality", "full");
    assert.equal((await sends(page)).length, 0);
  } },
  { name: "model files still downloading (409): said plainly, and it can be pressed again", async run({ page, assert }) {
    await page.evaluate(() => { window.__send = "downloading"; });
    await review(page); await send(page);
    await says(page, /download has started\. No run was started and no graphics card is charged\./);
    assert.equal((await sends(page)).length, 1);
    assert.equal(await stored(page, "syok-open-world:view-maker:scan-job"), null);
    assert.equal(await page.locator("#vm-make").isDisabled(), false);
  } },
  { name: "one press sends one zip; polled, saved, kept, and opened upright inside the place", async run({ page, assert }) {
    await page.evaluate(() => { window.__send = "ok"; });
    await review(page); await send(page);
    await force(page); await force(page);
    await screenIs(page, "splat");
    await says(page, /is open and kept in this browser/);
    const all = await sends(page);
    assert.equal(all.length, 2, "one for the refused press, one for this one");
    assert.deepEqual(all[1].fields, ["mode", "quality", "photos"]);
    assert.deepEqual(all[1].values, { mode: "photos", quality: "full", photos: "photos.zip application/zip" });
    assert.equal(all[1].entries, 3); assert.ok(all[1].size < 90 * 1024 * 1024);
    assert.equal((await calls(page, "/scan/status/")).length, 3);
    assert.equal((await calls(page, "/scan/save/")).length, 1);
    assert.equal(downloads.length, 1);
    assert.equal(await page.locator("#vm-name").innerText(), "Place from 3 photos.ply");
    assert.match(await page.locator("#vm-info").innerText(), /points\. 3 of 3 photos placed, 4,000 splats/);
    await page.waitForFunction(() => !!document.getElementById("vm-view").dataset.eye);
    const at = await eye(page);
    assert.ok(near(at, EXPECT.position), `eye ${at}, expected ${EXPECT.position}`);
    assert.ok(at.every((v) => Math.abs(v) < 0.05), "it opens where the first photo was taken, which is 0,0,0 in the file");
    assert.deepEqual(await page.evaluate(async () => {   // the empty part of the view (straight up) is black, not white: scans are trained against black
      const c = document.getElementById("vm-gl"), o = document.createElement("canvas"); o.width = c.width; o.height = c.height;
      return new Promise((go) => { const look = (n) => { const g = o.getContext("2d"); g.clearRect(0, 0, o.width, o.height); g.drawImage(c, 0, 0); const px = [...g.getImageData(o.width >> 1, 2, 1, 1).data]; if (px[3] === 255 || n > 120) go(px); else requestAnimationFrame(() => look(n + 1)); }; look(0); });
    }), [0, 0, 0, 255]);
    assert.equal(await stored(page, "syok-open-world:view-maker:scan-job"), null);
    assert.match(await stored(page, "syok-open-world:view-maker:made"), /Place from 3 photos/);
    assert.equal(await page.isVisible("#vm-scene"), true);
  } },
  { name: "Open in Scene Builder takes the made place", async run({ page, assert }) {
    await page.click("#vm-scene");
    await page.waitForFunction(() => document.getElementById("captured-panel").dataset.drawn === "true", null, { timeout: 60000 });
    assert.equal(await page.getAttribute("#captured-panel", "data-file"), "Place from 3 photos.ply");
    await visit(page); await close(page);
  } },
  { name: "one picture: the warning, Stop waiting, and Check again after a reload without a second paid send", async run({ page, assert }) {
    await fast(page);
    await page.click("#vm-tile-image");
    assert.equal(await page.locator("#vm-image-warning").innerText(), "Only what the picture shows is made; a little behind each object is guessed. Looking around is fine; step more than about 30 cm and you will see gaps.");
    await give(page, "vm-image-file", 1);
    await page.waitForSelector("#vm-image-view:not([hidden])");
    await page.evaluate(() => { window.__hold = true; });
    await review(page); await send(page);
    await page.waitForSelector("#vm-stop:not([hidden])");
    await page.click("#vm-stop");
    await says(page, /Stopped waiting/);
    assert.equal(await page.locator("#vm-make").isDisabled(), true, "no new paid run while one is waiting");
    await force(page);
    const all = await sends(page);
    assert.equal(all.length, 3);
    assert.deepEqual(all[2].values, { mode: "picture", quality: "full", picture: "picture.jpg image/jpeg" });
    await page.reload({ waitUntil: "load" }); await visit(page); await fast(page);
    await says(page, /from an earlier press is not here yet/);
    assert.equal((await sends(page)).length, 0);
    await page.evaluate(() => { window.__key = true; });
    await page.click("#vm-again");
    await screenIs(page, "splat");
    await says(page, /is open and kept/);
    assert.equal((await sends(page)).length, 0, "Check again sends nothing");
    assert.equal(await page.locator("#vm-name").innerText(), "p0 (from a picture).spz");
    await page.waitForFunction(() => !!document.getElementById("vm-view").dataset.eye);
    assert.ok(near(await eye(page), [0, 0, 0]), `stands where the picture was taken: ${await eye(page)}`);
    await close(page);
  } },
  { name: "the made places are listed after that, and open again without any call", async run({ page, assert }) {
    assert.equal(await page.locator("#vm-made li").count(), 2);
    const before = await page.evaluate(() => window.__calls.length);
    await page.click("#vm-made-1");
    await screenIs(page, "splat");
    assert.equal(await page.locator("#vm-name").innerText(), "Place from 3 photos.ply");
    assert.equal(await page.evaluate(() => window.__calls.length), before);
    await close(page);
  } },
  { name: "a made .spz goes into the world as written (not turned) and gets its collision proxy", async run({ page, assert }) {
    await page.getByRole("button", { name: /^Open .*from a picture/ }).click();
    await screenIs(page, "splat");
    await page.click("#vm-scene");
    await page.waitForFunction(() => document.getElementById("captured-panel").dataset.drawn === "true", null, { timeout: 60000 });
    const panel = (k) => page.getAttribute("#captured-panel", `data-${k}`);
    assert.match(await panel("file"), /\.spz$/);
    assert.equal(await panel("centres"), "400");
    assert.ok(JSON.parse(await panel("rotation")).every((d) => Math.abs(d) < 0.01), `not turned: ${await panel("rotation")}`);
    assert.equal(await panel("levelled"), "true");
    assert.equal(await page.locator("#captured-proxy").isDisabled(), false);
    await page.click("#captured-proxy");
    await page.waitForFunction(() => document.getElementById("captured-panel").dataset.proxy === "current");
    await visit(page);
    await close(page);
  } },
  { name: "words: the picture has its own cost and tick, then the 3D place has another", async run({ page, assert }) {
    await page.click("#vm-tile-text"); await fast(page);
    await page.selectOption("#vm-words-engine", "providers");
    await page.fill("#vm-words", "a small tea house on a hill");
    await page.click("#vm-words-make");
    await page.waitForSelector("#vm-words-confirm:not([hidden])");
    assert.match(await page.locator("#vm-words-estimate").innerText(), /price not known to this page.*Gemini/);
    assert.equal(await page.locator("#vm-words-send").isDisabled(), true);
    assert.equal(await page.locator("#vm-make").isDisabled(), true, "no picture yet, so no 3D place");
    assert.equal(await paid(page), 0);
    await page.check("#vm-words-tick"); await page.click("#vm-words-send");
    await page.waitForSelector("#vm-words-picture:not([hidden])");
    assert.equal((await calls(page, "/v1/media")).length, 1);
    assert.equal((await sends(page)).length, 0, "the picture tick does not pay for the 3D place");
    await review(page);
    assert.equal(await page.isChecked("#vm-tick"), false);
    await force(page);
    await page.waitForSelector("#vm-tick-row:not([hidden])");
    assert.equal((await sends(page)).length, 0);
    await send(page);
    await screenIs(page, "splat");
    const all = await sends(page);
    assert.equal(all.length, 1); assert.equal(all[0].values.mode, "picture");
    assert.equal((await calls(page, "/v1/media")).length, 1);
    await close(page);
  } },
  { name: "one video: frames are taken on this device and become photos", async run({ page, assert }) {
    await page.click("#vm-tile-photos");
    await page.evaluate(async () => {
      const c = document.createElement("canvas"); c.width = 320; c.height = 240; const g = c.getContext("2d");
      const rec = new MediaRecorder(c.captureStream(30), { mimeType: "video/webm" }), parts = [];
      rec.ondataavailable = (e) => parts.push(e.data);
      const done = new Promise((r) => { rec.onstop = r; });
      rec.start();
      for (let i = 0; i < 40; i++) { for (let x = 0; x < 320; x += 16) { g.fillStyle = (x / 16 + i) % 2 ? "#123" : "#edc"; g.fillRect(x, 0, 16, 240); } await new Promise((r) => setTimeout(r, 40)); }
      rec.stop(); await done;
      const dt = new DataTransfer(); dt.items.add(new File(parts, "walk.webm", { type: "video/webm" }));
      const inp = document.getElementById("vm-photos"); inp.files = dt.files; inp.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.waitForFunction(() => /Took \d+ pictures from the video/.test(document.getElementById("vm-progress").textContent), null, { timeout: 90000 });
    const n = Number(/Took (\d+)/.exec(await page.locator("#vm-progress").innerText())[1]);
    assert.ok(n >= 3 && n <= 12, `${n} frames from about 1.6 seconds`);
    await review(page);
    assert.match(await page.locator("#vm-estimate").innerText(), new RegExp(`from ${n} photos`));
    assert.equal((await sends(page)).length, 1, "only the words run from before");
  } },
  { name: "380 px wide: no sideways scroll on any card; no real host was called", async run({ page, assert }) {
    await page.setViewportSize({ width: 380, height: 800 });
    const wide = () => page.evaluate(() => ({ page: document.documentElement.scrollWidth <= innerWidth, wide: [...document.querySelectorAll("#route-view-maker *")].filter((n) => { const r = n.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).map((n) => n.id || n.className || n.tagName) }));
    assert.deepEqual(await wide(), { page: true, wide: [] }, "photos with an estimate");
    await page.click("#vm-photos-back");
    assert.deepEqual(await wide(), { page: true, wide: [] }, "start");
    for (const which of ["image", "text"]) { await page.click(`#vm-tile-${which}`); await screenIs(page, which); assert.deepEqual(await wide(), { page: true, wide: [] }, which); await page.click(`#vm-${which}-back`); }
    assert.deepEqual(outside, []);
  } },
];

const r = await runPage(steps, { beforeGoto, screenshot: "view-starts.png", timeout: 90000 });
process.exit(r.ok ? 0 : 1);
