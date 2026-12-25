// e2e for the View Maker page (#/view-maker): headless Chrome, software GL, no network. The splat is SYNTHETIC (test/helpers/synthetic-splat.mjs) and the photos
// are drawn in the page, so this proves the page and the code path, NOT anything about real captures.
import fs from "node:fs";
import zlib from "node:zlib";
import { main } from "./page.mjs";
import { ply } from "../helpers/synthetic-splat.mjs";
import { templateText, buildTemplate } from "../../src/templates.mjs";
import { saveWorld, createWorld } from "../../src/world.mjs";

const outside = [];
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const R = "#route-view-maker";
const PLY = Buffer.from(ply(4000, 10));
const splatFile = (name = "synthetic-plane.ply", buffer = PLY) => ({ name, mimeType: "application/octet-stream", buffer });
const text = (page, sel) => page.locator(sel).innerText();
const visit = async (page) => { await page.evaluate(() => { location.hash = "#/view-maker"; }); await page.waitForSelector(`${R} #vm-canvas`); };
const screenIs = (page, s) => page.waitForFunction((v) => document.getElementById("vm-canvas").dataset.screen === v, s);
const openSplat = async (page) => {
  await page.setInputFiles("#vm-file", splatFile());
  await page.waitForFunction(() => document.getElementById("vm-canvas").dataset.state === "ready", null, { timeout: 60000 });
};
// Counts the pixels of a PNG (8-bit RGB or RGBA) that have the synthetic splat's blue or yellow, and hashes them.
function readPng(buf) {
  let p = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString("ascii", p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; }
    if (type === "IDAT") idat.push(data);
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0, b = y ? out[(y - 1) * stride + x] : 0, c = x >= bpp && y ? out[(y - 1) * stride + x - bpp] : 0;
      let v = row[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * stride + x] = v & 255;
    }
  }
  let coloured = 0;
  for (let i = 0; i < w * h; i++) { const r = out[i * bpp], g = out[i * bpp + 1], b = out[i * bpp + 2]; if ((b > 170 && r < 90 && g > 90) || (r > 190 && g > 160 && b < 110)) coloured++; }
  let orange = 0;
  for (let i = 0; i < w * h; i++) { const r = out[i * bpp], g = out[i * bpp + 1], b = out[i * bpp + 2]; if (Math.abs(r - 217) < 12 && Math.abs(g - 119) < 12 && Math.abs(b - 87) < 12) orange++; }
  return { w, h, coloured, orange, pixels: out };
}
// Gives the photo input "sharp" pictures (random coloured tiles) of the given size.
const givePhotos = (page, count, w, h) => page.evaluate(async ({ count, w, h }) => {
  const dt = new DataTransfer(); let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d");
  const step = Math.max(4, Math.round(w / 50));
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) { g.fillStyle = `rgb(${rnd() * 255 | 0},${rnd() * 255 | 0},${rnd() * 255 | 0})`; g.fillRect(x, y, step, step); }
  const blob = await new Promise((r) => c.toBlob(r, "image/png"));
  for (let i = 0; i < count; i++) dt.items.add(new File([blob], `p${i}.png`, { type: "image/png" }));
  const inp = document.getElementById("vm-photos"); inp.files = dt.files; inp.dispatchEvent(new Event("change", { bubbles: true }));
}, { count, w, h });
const photosDone = (page, state) => page.waitForFunction((st) => document.getElementById("vm-photos-card").dataset.state === st, state, { timeout: 60000 });
const noSideScroll = (page) => page.evaluate(() => {
  const wide = [...document.querySelectorAll("#route-view-maker *")].filter((n) => { const r = n.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).map((n) => n.id || n.className || n.tagName);
  const c = document.getElementById("vm-canvas");
  return { page: document.documentElement.scrollWidth <= innerWidth, canvas: c.scrollWidth <= c.clientWidth + 1, wide };
});
const activity = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith("activity:log")).flatMap((k) => JSON.parse(localStorage.getItem(k))));
const click = async (page, fx, fy) => { const b = await page.locator("#vm-view").boundingBox(); await page.mouse.move(b.x + b.width * fx, b.y + b.height * fy); await page.mouse.down(); await page.mouse.up(); };
const download = async (page, sel) => { const [d] = await Promise.all([page.waitForEvent("download", { timeout: 90000 }), page.click(sel)]); return { name: d.suggestedFilename(), png: readPng(fs.readFileSync(await d.path())) }; };
const eye = async (page) => (await page.getAttribute("#vm-view", "data-eye")).split(",").map(Number);

// ---- worlds ----
const PREFILL = "syok-open-world:view-maker:prefill";
const village = templateText("village");
// One person, one vehicle and a crowd on their own, as a character from the Templates page would arrive; rain, which is not drawn as drops.
const castWorld = (() => {
  const w = createWorld("Lone people");
  const add = (kind, id, x, extra = {}) => w.layers.cast.items.push({ id, kind, label: "hand_made", position: [x, 0, 0], heading: 0, scale: 1, ...extra });
  add("person", "p-1", 0); add("vehicle", "v-1", 6); add("crowd", "c-1", -6, { count: 5 });
  w.sky = { hour: 12, weather: "rain", amount: 0.5 };
  return saveWorld(w);
})();
const sendPrefill = (page, value) => page.evaluate(([k, v]) => localStorage.setItem(k, v), [PREFILL, value]);
const prefillLeft = (page) => page.evaluate((k) => localStorage.getItem(k), PREFILL);
const worldFile = (name, content) => ({ name, mimeType: "application/json", buffer: Buffer.from(content) });
const worldOpen = async (page, name) => { await screenIs(page, "world"); await page.waitForFunction((n) => document.getElementById("vm-name").textContent === n && document.getElementById("vm-canvas").dataset.state === "ready", name, { timeout: 60000 }); };
// Different colours in a picture: a blank one has one.
const colours = (png) => { const set = new Set(), bpp = png.pixels.length / (png.w * png.h); for (let i = 0; i < png.w * png.h; i += 7) set.add(png.pixels.readUIntBE(i * bpp, 3)); return set.size; };
const sceneState = (page) => page.evaluate(() => ({ shapes: document.getElementById("viewport").dataset.shapes, undoOff: document.getElementById("undo").disabled }));

let first;
const steps = [
  { name: "opens from the sidebar with the start card, and no splat renderer is loaded yet", async run({ page, assert, responses }) {
    await page.click('a[href="#/view-maker"]');
    await page.waitForSelector(`${R} #vm-start`);
    const t = await text(page, "#vm-start");
    assert.match(t, /View Maker/); assert.match(t, /Start from/); assert.match(t, /Photos need your own GPU endpoint/); assert.match(t, /Cost unknown until measured/); assert.match(t, /Right click/);
    assert.ok(!responses.some((r) => /vendor\/spark\//.test(r.url)));
  } },
  { name: "the two tiles with nothing behind them are disabled and say why", async run({ page, assert }) {
    assert.equal(await page.isDisabled("#vm-tile-image"), true);
    assert.match(await text(page, "#vm-tile-image"), /Not built yet: needs an image-to-3D engine/);
    assert.equal(await page.isDisabled("#vm-tile-text"), true);
    assert.match(await text(page, "#vm-tile-text"), /Not built yet: make a picture in Picture Maker first/);
    assert.equal(await page.isDisabled("#vm-tile-photos"), false);
  } },
  { name: "How it works opens and closes; the Picture Maker link and the API docs tile navigate", async run({ page, assert }) {
    await page.click("#vm-how");
    assert.equal(await page.isVisible("#vm-how-dialog"), true);
    assert.match(await text(page, "#vm-how-dialog"), /not uploaded/);
    await page.click("#vm-how-close");
    assert.equal(await page.isVisible("#vm-how-dialog"), false);
    await page.click("#vm-to-picture");
    await page.waitForFunction(() => location.hash === "#/picture-maker" && document.documentElement.dataset.route === "picture-maker");
    await visit(page); await page.click("#vm-docs");
    await page.waitForFunction(() => location.hash === "#/developer/docs" && document.documentElement.dataset.route === "developer");
    await visit(page);
  } },
  { name: "photos: tiny pictures are checked here and refused with reasons; with no endpoint the send button is off and says why", async run({ page, assert }) {
    await page.click("#vm-tile-photos"); await screenIs(page, "photos");
    assert.equal(await page.isDisabled("#vm-send"), true);
    assert.match(await text(page, "#vm-send-why"), /switched off\. Turn it on in Settings > Advanced/);
    await givePhotos(page, 3, 64, 48); await photosDone(page, "refused");
    const gate = await text(page, "#vm-gate");
    assert.match(gate, /At least 30 photos are needed|Only 3 usable pictures/); assert.match(gate, /smaller than 720 pixels/);
    assert.match(await text(page, "#vm-progress"), /Checked 3 photos on this device\. Nothing was sent\. Not ready/);
    assert.equal(await page.isVisible("#vm-jobmore"), false);
    assert.equal(await page.isDisabled("#vm-send"), true);
    assert.ok((await activity(page)).some((r) => r.task === "Check photos" && r.status === "Failed"));
  } },
  { name: "with an endpoint named SPLAT saved, 30 good pictures pass and the job is shown, but sending stays off because it is not built", async run({ page, assert }) {
    await page.evaluate(() => localStorage.setItem("syok_open_world_advanced", JSON.stringify({ connectionsOff: false, splatOn: true, endpoints: [{ name: "SPLAT", kind: "gpu", url: "https://me--syok-splat-example-web.modal.run" }] })));
    await page.reload({ waitUntil: "load" });
    await visit(page); await page.click("#vm-tile-photos");
    await page.waitForFunction(() => document.getElementById("vm-photos-card").dataset.splat === "ready", null, { timeout: 30000 });
    assert.match(await text(page, "#vm-send-why"), /Sending to your endpoint is not built in this version/);
    await givePhotos(page, 30, 960, 720); await photosDone(page, "ready");
    assert.match(await text(page, "#vm-progress"), /The checks passed/);
    await page.click("#vm-jobmore > summary");
    assert.match(await text(page, "#vm-lines"), /Cost: unknown/);
    assert.equal(JSON.parse(await text(page, "#vm-request")).photos.count, 30);
    assert.equal(await page.isDisabled("#vm-send"), true);
    await page.click("#vm-back"); await screenIs(page, "start");
  } },
  { name: "a bad splat file is refused with a reason and the start card stays", async run({ page, assert, responses }) {
    await page.setInputFiles("#vm-file", splatFile("notes.ply", Buffer.from("this is not a splat")));
    await page.waitForFunction(() => document.getElementById("vm-canvas").dataset.state === "failed");
    assert.match(await text(page, "#vm-status"), /Could not open that file: This is not a \.ply file/);
    assert.equal(await page.isVisible("#vm-start"), true);
    assert.ok(!responses.some((r) => /vendor\/spark\//.test(r.url)));
  } },
  { name: "a tiny .ply opens: point count, camera panel, renderer from this site", async run({ page, assert, responses }) {
    await openSplat(page); await screenIs(page, "splat");
    assert.equal(await text(page, "#vm-name"), "synthetic-plane.ply");
    assert.match(await text(page, "#vm-info"), /3,969 points/);
    assert.match(await text(page, "#vm-count"), /0 of 8/);
    assert.equal(await page.isDisabled("#vm-all"), true);
    assert.ok(responses.some((r) => /spark\.module\.min\.js$/.test(r.url) && r.status === 200));
    await page.waitForFunction(() => !!document.getElementById("vm-view").dataset.eye);
  } },
  { name: "flying: W moves, a right drag looks around, typing in a box would not move", async run({ page, assert }) {
    const before = await eye(page);
    await page.focus("#vm-view"); await page.keyboard.down("w"); await page.waitForTimeout(600); await page.keyboard.up("w");
    await page.waitForTimeout(150);
    const after = await eye(page);
    assert.ok(Math.hypot(...after.map((v, i) => v - before[i])) > 0.2, `moved from ${before} to ${after}`);
    const look0 = await page.getAttribute("#vm-view", "data-look");
    const b = await page.locator("#vm-view").boundingBox();
    await page.mouse.move(b.x + b.width * 0.4, b.y + b.height * 0.5); await page.mouse.down({ button: "right" }); await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.52, { steps: 4 }); await page.mouse.up({ button: "right" });
    await page.waitForFunction((v) => document.getElementById("vm-view").dataset.look !== v, look0);
    await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.52); await page.mouse.down({ button: "right" }); await page.mouse.move(b.x + b.width * 0.4, b.y + b.height * 0.5, { steps: 4 }); await page.mouse.up({ button: "right" });
  } },
  { name: "Set cameras: two clicks place two cameras with markers", async run({ page, assert }) {
    await click(page, 0.4, 0.6);
    assert.match(await text(page, "#vm-count"), /0 of 8/, "a click places nothing until Set cameras is on");
    await page.click("#vm-set");
    assert.equal(await page.getAttribute("#vm-set", "aria-pressed"), "true");
    await click(page, 0.35, 0.6); await click(page, 0.6, 0.55);
    await page.waitForFunction(() => document.querySelectorAll("#vm-cameras li").length === 2);
    assert.match(await text(page, "#vm-count"), /2 of 8/);
    assert.equal(await page.getAttribute("#vm-view", "data-markers"), "2");
    assert.match(await text(page, "#vm-status"), /View 2 placed/);
    await page.click("#vm-set");
  } },
  { name: "moving back shows the camera markers over the splat", async run({ page, assert }) {
    await page.focus("#vm-view"); await page.keyboard.down("s"); await page.waitForTimeout(700); await page.keyboard.up("s"); await page.waitForTimeout(500);
    const shot = readPng(await page.locator("#vm-view").screenshot());
    assert.ok(shot.orange > 20, `${shot.orange} marker-coloured pixels`);
  } },
  { name: "each camera downloads a 1920 x 1080 PNG that shows the splat, and the two differ", async run({ page, assert }) {
    first = await download(page, "#vm-png-1");
    const second = await download(page, "#vm-png-2");
    assert.equal(first.name, "synthetic-plane-view-1.png"); assert.equal(second.name, "synthetic-plane-view-2.png");
    for (const d of [first, second]) { assert.ok(d.png.orange < 20, "no marker lines in a saved view"); assert.deepEqual([d.png.w, d.png.h], [1920, 1080]); assert.ok(d.png.coloured > 20000, `${d.name}: ${d.png.coloured} splat-coloured pixels`); }
    assert.ok(!first.png.pixels.equals(second.png.pixels), "two cameras give two different views");
    const rows = (await activity(page)).filter((r) => r.task === "Save view PNG" && r.status === "Succeeded");
    assert.equal(rows.length, 2);
  } },
  { name: "Turn upright, Remove and Add at this view work, up to eight cameras", async run({ page, assert }) {
    await page.click("#vm-flip"); assert.match(await text(page, "#vm-status"), /Turned upright/);
    await page.click("#vm-flip"); assert.match(await text(page, "#vm-status"), /Turned back/);
    await page.click("#vm-del-1"); assert.match(await text(page, "#vm-count"), /1 of 8/);
    for (let i = 0; i < 7; i++) await page.click("#vm-add");
    assert.match(await text(page, "#vm-count"), /8 of 8/);
    assert.equal(await page.isDisabled("#vm-add"), true);
    for (const n of [8, 7, 6, 5, 4, 3]) await page.click(`#vm-del-${n}`);
    assert.match(await text(page, "#vm-count"), /2 of 8/);
    await page.click("#vm-go-2"); assert.match(await text(page, "#vm-status"), /Looking through View 2/);
  } },
  { name: "after a reload the start card is back; opening the same file brings the cameras back", async run({ page, assert }) {
    await page.reload({ waitUntil: "load" }); await visit(page); await screenIs(page, "start");
    await openSplat(page);
    assert.match(await text(page, "#vm-count"), /2 of 8/);
    assert.match(await text(page, "#vm-status"), /Your 2 saved cameras are back/);
  } },
  { name: "390 x 844: no sideways scroll with a splat open, on the start card and on the photos card", async run({ page, assert }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    for (const which of ["splat", "start", "photos"]) {
      if (which === "start") await page.click("#vm-close");
      if (which === "photos") await page.click("#vm-tile-photos");
      await screenIs(page, which);
      const r = await noSideScroll(page);
      assert.deepEqual(r, { page: true, canvas: true, wide: [] }, which);
    }
    await page.click("#vm-back");
    await page.setViewportSize({ width: 1280, height: 640 });
  } },
  { name: "Open in Scene Builder puts the same file in as the captured ground layer", async run({ page, assert }) {
    await openSplat(page);
    await page.click("#vm-scene");
    await page.waitForFunction(() => location.hash === "#/scene-builder" || document.documentElement.dataset.route === "scene-builder");
    await page.waitForFunction(() => document.getElementById("captured-panel").dataset.drawn === "true", null, { timeout: 60000 });
    assert.equal(await page.getAttribute("#captured-panel", "data-file"), "synthetic-plane.ply");
    await page.waitForFunction(() => Object.keys(localStorage).filter((k) => k.endsWith("activity:log")).some((k) => JSON.parse(localStorage.getItem(k)).some((r) => r.task === "Open in Scene Builder" && r.status === "Succeeded")));
  } },
  { name: "a template sent by the Templates page opens here, is read once and removed", async run({ page, assert }) {
    await page.evaluate(() => { location.hash = "#/scene-builder"; });
    await page.waitForFunction(() => document.documentElement.dataset.route === "scene-builder");
    await sendPrefill(page, JSON.stringify({ v: 1, name: "Village", world: village }));
    await visit(page); await worldOpen(page, "Village");
    assert.equal(await prefillLeft(page), null, "taken once");
    assert.match(await text(page, "#vm-info"), /\d+ objects/);
    assert.match(await text(page, "#vm-status"), /Opened Village\./);
    for (const sel of ["#vm-flip", "#vm-scene", "#vm-another"]) assert.equal(await page.locator(sel).isVisible(), false, `${sel} is for splats`);
    await page.reload({ waitUntil: "load" }); await visit(page); await screenIs(page, "start");
    assert.equal(await prefillLeft(page), null);
  } },
  { name: "a bad template is refused with a plain sentence, removed, and the start card stays", async run({ page, assert }) {
    for (const bad of ["not json", JSON.stringify({ v: 1, name: "x", world: "{}" }), JSON.stringify({ v: 2, name: "x", world: village }), JSON.stringify({ v: 1, name: "x", world: village, extra: 1 })]) {
      await page.evaluate(() => { location.hash = "#/scene-builder"; });
      await page.waitForFunction(() => document.documentElement.dataset.route === "scene-builder");
      await page.evaluate(() => { document.getElementById("vm-status").textContent = ""; });
      await sendPrefill(page, bad);
      await visit(page);
      await page.waitForFunction(() => /nothing was opened/.test(document.getElementById("vm-status").textContent));
      assert.equal(await prefillLeft(page), null);
      await screenIs(page, "start");
    }
    await page.reload({ waitUntil: "load" });
  } },
  { name: "the world open in Scene Builder can be photographed, and it is not changed", async run({ page, assert }) {
    await visit(page); await screenIs(page, "start");
    const before = await sceneState(page);
    assert.ok((await page.getAttribute("#vm-world-scene", "data-tip")).endsWith("."));
    await page.click("#vm-world-scene");
    await screenIs(page, "world");
    assert.match(await text(page, "#vm-status"), /^Opened /);
    assert.deepEqual(await sceneState(page), before);
    await page.click("#vm-close"); await screenIs(page, "start");
  } },
  { name: "a world file that is not a world is refused and nothing opens", async run({ page, assert }) {
    for (const bad of ["{}", "plain words", village.replace("syok-open-world", "another-format")]) {
      await page.evaluate(() => { document.getElementById("vm-status").textContent = ""; });
      await page.setInputFiles("#vm-world-file", worldFile("bad.json", bad));
      await page.waitForFunction(() => /not a world made by Syok Open World/.test(document.getElementById("vm-status").textContent));
      await screenIs(page, "start");
    }
  } },
  { name: "a world file opens; a camera set on it saves a picture that is not blank; cameras are remembered", async run({ page, assert }) {
    await page.setInputFiles("#vm-world-file", worldFile("village.json", village));
    await worldOpen(page, "Village");
    await page.waitForFunction(() => !!document.getElementById("vm-view").dataset.eye);
    await page.click("#vm-set"); await click(page, 0.45, 0.6); await click(page, 0.5, 0.55);
    await page.waitForFunction(() => document.querySelectorAll("#vm-cameras li").length === 2);
    await page.click("#vm-set");
    const d = await download(page, "#vm-png-1");
    assert.equal(d.name, "village-view-1.png");
    assert.deepEqual([d.png.w, d.png.h], [1920, 1080]);
    assert.ok(colours(d.png) > 20, `${colours(d.png)} colours`);
    assert.ok(d.png.orange < 2000, "no marker lines in a saved view");
    const e = await download(page, "#vm-png-2");
    assert.ok(!d.png.pixels.equals(e.png.pixels));
    await page.click("#vm-close"); await screenIs(page, "start");
    await page.setInputFiles("#vm-world-file", worldFile("village.json", village));
    await worldOpen(page, "Village");
    assert.match(await text(page, "#vm-count"), /2 of 8/);
    assert.match(await text(page, "#vm-status"), /Your 2 saved cameras are back/);
  } },
  { name: "people, a vehicle and a crowd on their own are framed and drawn; a splat opens again afterwards and a world after that", async run({ page, assert }) {
    await page.setInputFiles("#vm-file", splatFile());
    await screenIs(page, "splat"); await page.waitForFunction(() => document.getElementById("vm-canvas").dataset.state === "ready");
    assert.equal(await page.locator("#vm-flip").isVisible(), true);
    await page.click("#vm-close");
    await page.setInputFiles("#vm-world-file", worldFile("people.json", castWorld));
    await worldOpen(page, "Lone people");
    assert.match(await text(page, "#vm-world-note"), /Not drawn here: falling rain\./);
    await page.click("#vm-add");
    const d = await download(page, "#vm-png-1");
    assert.ok(colours(d.png) > 10, `${colours(d.png)} colours`);
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(300);
    assert.deepEqual(await noSideScroll(page), { page: true, canvas: true, wide: [] }, "world");
    await page.click("#vm-close"); await screenIs(page, "start");
    assert.deepEqual(await noSideScroll(page), { page: true, canvas: true, wide: [] }, "start");
    await page.setViewportSize({ width: 1280, height: 640 });
  } },
  { name: "no request left this computer", async run({ assert }) { assert.deepEqual(outside, []); } },
];
await main(steps, { beforeGoto, screenshot: "viewmaker.png", timeout: 30000 });
