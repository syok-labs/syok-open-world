// e2e for Scene Builder package P3 (Multicam), headless Chrome with software GL. Three cameras look at three people in different top colours (red,
// green, blue), so which camera a picture came from can be read from its middle pixels. Proves: the tiles are live and small; keys 1/2/3 and a tile
// click at chosen times store the cut track in the world (read back from the saved file); Undo takes one cut back; Auto cut starts wide and holds
// every camera 2 seconds; "Record the cut" writes one clip whose frames switch camera exactly at the cut times, with a depth pass that switches
// too and a camera-path file naming the camera of every frame; Film lists one shot per cut and the EDL, OTIO and Final Cut files one clip per cut.
import fs from "node:fs";
import { main, reveal } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { shotsOf, setShotCuesOps } from "../../src/soundshots.mjs";
import { memoryAdapter, saveToStorage, openEnvelope } from "../../src/storage.mjs";
import { rigPose } from "../../src/camrig.mjs";

const cam = (id, name, position, target) => ({ op: "add_camera", id, name, keyframes: [{ t: 0, position, target, focalLength: 35 }] });
let world = applyOperations(createWorld("Multicam test"), [
  { op: "add_cast", id: "ana", kind: "person", name: "Ana", position: [-4, 0, 0] },
  { op: "add_cast", id: "ben", kind: "person", name: "Ben", position: [0, 0, 0] },
  { op: "add_cast", id: "cal", kind: "person", name: "Cal", position: [4, 0, 0] },
  { op: "set_look", id: "ana", top: "#e00000" }, { op: "set_look", id: "ben", top: "#00c000" }, { op: "set_look", id: "cal", top: "#0030e0" },
  cam("wide", "Wide", [0, 1.2, 10], [0, 1.2, 0]), cam("left", "Close Ana", [-5.6, 1.2, 0.9], [-4, 1.2, 0]), cam("right", "Close Cal", [5.6, 1.2, 0.9], [4, 1.2, 0]),
], { internal: true });
const words = "one two three four five six";
world = applyOperations(world, setShotCuesOps(world, shotsOf(world)[0].id, [
  { id: "snd-1", type: "dialogue", t: 2.5, cast: "ana", text: words }, { id: "snd-2", type: "dialogue", t: 3, cast: "cal", text: `${words} seven eight nine ten` },
]).ops, { internal: true });
const store = memoryAdapter();
await saveToStorage(store, "w", world);
const saved = await store.get("w");

// A second world for the camera feel: "Follow Ana" has keyframes that look at empty sky far away, and a rig that follows Ana as she walks.
const rigged = applyOperations(world, [
  cam("follow", "Follow Ana", [30, 5, 30], [60, 8, 60]),
  { op: "add_item", layer: "events", id: "route~ana~0", kind: "route_point", position: [-4, 0, 0] },
  { op: "add_item", layer: "events", id: "route~ana~1", kind: "route_point", position: [-4, 0, 6] },
  { op: "add_item", layer: "events", id: "route~ana~speed", kind: "route_speed", position: [1.5, 0, 0] },
  { op: "set_rig", id: "follow", rig: { follow: "ana", size: "medium", side: "left", mode: "handheld", shake: 0.3 } },
  { op: "set_cut_list", cuts: [{ camera: "wide", start: 0, end: 2 }], duration: 2 },
], { internal: true });
await saveToStorage(store, "r", rigged);
const savedRig = await store.get("r");

const COLOUR = { wide: "green", left: "red", right: "blue" };
// Runs in the page: the colour in the middle of a canvas, image or video ("red", "green", "blue" or "other") and its mean brightness.
const readMiddle = `window.__middle = (source, w, h) => {
  const c = document.createElement("canvas"); c.width = 320; c.height = 180;
  const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(source, 0, 0, 320, 180);
  const d = g.getImageData(157, 87, 6, 6).data, n = { red: 0, green: 0, blue: 0, other: 0 }; let light = 0;
  for (let i = 0; i < d.length; i += 4) {
    const [r, gr, b] = [d[i], d[i + 1], d[i + 2]]; light += (r + gr + b) / 3;
    if (r > 60 && r > gr * 1.8 && r > b * 1.8) n.red++; else if (gr > 50 && gr > r * 1.5 && gr > b * 1.5) n.green++; else if (b > 60 && b > r * 1.6 && b > gr * 1.3) n.blue++; else n.other++;
  }
  const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0][0];
  return { colour: best, light: light / (d.length / 4) };
};
// the areas the page's own view draws into (noted at each draw call)
window.__areas = [];
for (const fn of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
  const orig = WebGL2RenderingContext.prototype[fn];
  WebGL2RenderingContext.prototype[fn] = function (...a) {
    if (this.canvas.parentElement?.id === "viewport" && window.__areas.length < 400) { const v = this.getParameter(this.VIEWPORT); window.__areas.push([v[2], v[3]]); }
    return orig.apply(this, a);
  };
}
document.addEventListener("syok-clip-ready", (e) => { window.__clip = e.detail.blob; });
document.addEventListener("syok-depth-ready", (e) => { window.__depth = e.detail.blob; });`;

const cuts = (page) => page.evaluate(() => JSON.parse(document.getElementById("multicam-view").dataset.cuts).map((c) => [c.camera, c.start, c.end]));
const tiles = (page) => page.evaluate(() => [...document.querySelectorAll("#multicam-grid canvas")].map((c) => window.__middle(c).colour));
const reach = (page) => page.evaluate(() => [...document.getElementById("editor").children].filter((n) => !n.inert).map((n) => n.id));   // what the keyboard can get to
const drawn = (page) => page.evaluate(() => Number(document.getElementById("multicam-view").dataset.draws || 0));
async function redrawn(page) { const n = await drawn(page); await page.waitForFunction((k) => Number(document.getElementById("multicam-view").dataset.draws) > k + 1, n); }
async function seek(page, t) {
  await page.fill("#multicam-scrub", String(t));
  await page.waitForFunction((v) => Number(document.getElementById("multicam-view").dataset.time) === v, t);
}
const worldCuts = async (page) => {
  await page.click("#save");
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  const raw = await page.evaluate(() => localStorage.getItem("syok-open-world:syok-open-world-project"));
  return openEnvelope(raw).layers.shoot.cuts.map((c) => [c.camera, c.start, c.end]);
};
async function download(page, selector) {
  const [d] = await Promise.all([page.waitForEvent("download"), page.click(selector)]);
  return fs.readFileSync(await d.path(), "utf8");
}
// Colour and brightness in the middle of a recorded video at each time (seconds).
const sample = (page, key, times) => page.evaluate(async ([k, list]) => {
  const v = document.createElement("video"); v.muted = true; v.src = URL.createObjectURL(window[k]);
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error("the clip cannot be played")); });
  const out = [];
  for (const t of list) {
    await new Promise((res) => { v.onseeked = res; v.currentTime = t; });
    out.push(window.__middle(v));
  }
  return out;
}, [key, times]);
// the last frame before a time and the first frame at it (24 frames a second; the middle of each frame)
const around = (t) => [(Math.round(t * 24) - 0.5) / 24, (Math.round(t * 24) + 0.5) / 24];

const TRACK = [["wide", 0, 2], ["left", 2, 4], ["right", 4, 7], ["wide", 7, 10]];

const steps = [
  { name: "a world with three cameras loads, and the Multicam view shows one small live tile per camera with name and lens", async run({ page, assert }) {
    await page.waitForSelector("#multicam-panel[data-mounted=true]", { state: "attached" });
    await page.evaluate((text) => localStorage.setItem("syok-open-world:syok-open-world-project", text), saved);
    await page.click("#load");
    await page.waitForFunction(() => document.getElementById("shoot-panel").dataset.cameras === "3");
    assert.equal(await page.locator("#multicam-view").isVisible(), false);
    assert.equal(await drawn(page), 0, "nothing is drawn for the tiles while the view is closed");
    await page.click("#multicam-open");
    await redrawn(page);
    // the view lies over the whole editor: nothing under it can be reached with the keyboard while it is open
    assert.deepEqual(await reach(page), ["multicam-view"]);
    assert.equal(await page.locator("#multicam-grid .mc-tile").count(), 3);
    assert.deepEqual(await page.locator("#multicam-grid .mc-name").allTextContents(), ["Wide", "Close Ana", "Close Cal"]);
    assert.deepEqual(await page.locator("#multicam-grid .mc-lens").allTextContents(), ["35 mm", "35 mm", "35 mm"]);
    assert.deepEqual(await tiles(page), ["green", "red", "blue"]);
    await page.evaluate(() => { window.__areas = []; });
    await redrawn(page);
    const areas = await page.evaluate(() => window.__areas);
    // every draw of the scene while the view is open is at most 320 by 180 (the call that gives the full area back afterwards draws nothing)
    assert.ok(areas.length >= 3 && areas.every(([w, h]) => w <= 320 && h <= 180), "the tiles are drawn at low resolution: " + JSON.stringify(areas.slice(0, 6)));
    assert.deepEqual(await cuts(page), []);
  } },
  { name: "keys 1, 2, 3 and a tile click at chosen times cut to that camera; the cut track is stored in the world", async run({ page, assert }) {
    await seek(page, 0); await page.keyboard.press("1");
    await seek(page, 2); await page.keyboard.press("2");
    await seek(page, 4); await page.keyboard.press("3");
    await seek(page, 7); await page.click("#multicam-tile-1");
    assert.deepEqual(await cuts(page), TRACK);
    assert.equal(await page.getAttribute("#multicam-view", "data-live"), "wide");
    assert.equal(await page.getAttribute("#multicam-tile-1", "aria-pressed"), "true");
    await seek(page, 4.5);
    assert.equal(await page.getAttribute("#multicam-view", "data-live"), "right");
    await page.click("#multicam-close");
    assert.ok((await reach(page)).length > 5, "the editor can be used again");
    // New world: the start card must not open behind the view
    await page.click("#multicam-open");
    await page.evaluate(() => document.dispatchEvent(new CustomEvent("syok:show-start")));
    assert.equal(await page.locator("#multicam-view").isVisible(), false, "the view closes for the start card");
    await page.evaluate(() => document.getElementById("door-skip").click());
    assert.deepEqual(await worldCuts(page), TRACK);
    await page.evaluate(() => { window.__areas = []; });
    await page.waitForFunction(() => window.__areas.some(([w]) => w > 320), null, { timeout: 30000 });   // the main view draws full size again
    await page.click("#multicam-open");
  } },
  { name: "Undo takes back exactly one cut", async run({ page, assert }) {
    await page.click("#multicam-undo");
    assert.deepEqual(await cuts(page), [["wide", 0, 2], ["left", 2, 4], ["right", 4, 10]]);
    await seek(page, 7); await page.keyboard.press("1");
    assert.deepEqual(await cuts(page), TRACK);
  } },
  { name: "Play moves the one clock and the tiles stay in step", async run({ page, assert }) {
    await seek(page, 0);
    await page.click("#multicam-play");
    await page.waitForFunction(() => Number(document.getElementById("multicam-view").dataset.time) > 0.3);
    assert.equal(await page.textContent("#multicam-play"), "Pause");
    await page.click("#multicam-play");
    assert.equal(await page.textContent("#multicam-play"), "Play");
  } },
  { name: "Auto cut starts on the wide camera, follows who speaks, holds every camera 2 seconds, and Undo restores the old track", async run({ page, assert }) {
    await page.click("#multicam-auto");
    const got = await cuts(page);
    assert.deepEqual(got.slice(0, 3).map((c) => c[0]), ["wide", "left", "right"]);
    assert.equal(got[1][1], 2.5);
    for (const [camera, start, end] of got) assert.ok(end - start >= 2 - 1e-9, `${camera} is held only ${end - start} s`);
    assert.match(await page.textContent("#multicam-cuts"), /starts wide[\s\S]*Ana is speaking[\s\S]*Cal is speaking/);
    await page.screenshot({ path: "out/multicam-auto.png" });
    await page.click("#multicam-undo");
    assert.deepEqual(await cuts(page), TRACK);
  } },
  { name: "Record the cut writes ONE clip that switches camera at the cut times, with a matching depth pass and camera path", async run({ page, assert }) {
    const files = []; page.on("download", (d) => files.push(d));
    await page.click("#multicam-record");
    await page.waitForFunction(() => document.documentElement.dataset.recorded, null, { timeout: 280000 });
    await new Promise((r) => setTimeout(r, 1500));
    assert.deepEqual(files.map((d) => d.suggestedFilename()), ["Whitebox clip.mp4", "Depth pass.mp4", "Camera path.json"]);
    const times = TRACK.slice(1).flatMap((c) => around(c[1]));
    const colour = await sample(page, "__clip", times);
    assert.deepEqual(colour.map((x) => x.colour), ["green", "red", "red", "blue", "blue", "green"]);
    const depth = await sample(page, "__depth", times);
    // the wide camera is 10 m from its subject and the close ones about 2 m: near is white, so each switch shows in the depth pass too
    assert.ok(depth[1].light - depth[0].light > 40 && depth[4].light - depth[5].light > 40, JSON.stringify(depth.map((x) => Math.round(x.light))));
    const path = JSON.parse(fs.readFileSync(await files[2].path(), "utf8"));
    assert.equal(path.frames.length, 240);
    const wrong = path.frames.filter((f) => f.camera !== TRACK.find((c) => f.frame >= c[1] * 24 && f.frame < c[2] * 24)[0]);
    assert.deepEqual(wrong.map((f) => f.frame), []);
    await page.waitForFunction(() => /Saved "Whitebox clip\.mp4"/.test(document.getElementById("multicam-status").textContent));
  } },
  { name: "Film lists one shot per cut and the EDL, OTIO and Final Cut files list one clip per cut", async run({ page, assert }) {
    await page.click("#multicam-close");
    await reveal(page, "#film-list");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "4");
    const list = await page.locator("#film-list button").allTextContents();
    assert.match(list[0], /^Wide \(part 1\): 2 s/); assert.match(list[1], /^Close Ana: 2 s/); assert.match(list[2], /^Close Cal: 3 s/); assert.match(list[3], /^Wide \(part 2\): 3 s/);
    const edl = await download(page, "#edit-export-edl");
    assert.deepEqual(edl.split("\n").filter((l) => /^\d{3} /.test(l)).map((l) => l.split(/\s+/).slice(4, 6).join(" ")),
      ["00:00:00:00 00:00:02:00", "00:00:02:00 00:00:04:00", "00:00:04:00 00:00:07:00", "00:00:07:00 00:00:10:00"]);
    const otio = JSON.parse(await download(page, "#edit-export-otio"));
    assert.deepEqual(otio.tracks.children[0].children.map((c) => c.metadata.syok.camera), ["wide", "left", "right", "wide"]);
    assert.equal((await download(page, "#edit-export-fcpxml")).match(/<asset-clip /g).length, 4);
    // dropping the second Wide shot leaves out that cut only, not the first
    await page.click("#film-select-shot-wide\\~2");
    await page.click("#film-drop");
    const after = await download(page, "#edit-export-edl");
    assert.deepEqual(after.split("\n").filter((l) => /^\d{3} /.test(l)).map((l) => l.split(/\s+/)[4]), ["00:00:00:00", "00:00:02:00", "00:00:04:00"]);
  } },
  { name: "a camera that follows a person: its tile, the recorded clip, the depth pass and the camera path all use the followed pose", async run({ page, assert }) {
    await page.evaluate((text) => localStorage.setItem("syok-open-world:syok-open-world-project", text), savedRig);
    await page.click("#load");
    await page.waitForFunction(() => document.getElementById("shoot-panel").dataset.cameras === "4");
    await reveal(page, "#multicam-open");
    await page.click("#multicam-open");
    await redrawn(page);
    for (const t of [0, 1.8]) {
      await seek(page, t); await redrawn(page);
      assert.equal((await tiles(page))[3], "red", "the tile follows Ana at " + t + " s");
    }
    await seek(page, 0); await page.keyboard.press("4");
    assert.deepEqual(await cuts(page), [["follow", 0, 2]]);
    const files = []; const keep = (d) => { if (files.length < 3) files.push(d); }; page.on("download", keep);
    await page.evaluate(() => { delete document.documentElement.dataset.recorded; window.__clip = null; window.__depth = null; });
    await page.click("#multicam-record");
    await page.waitForFunction(() => document.documentElement.dataset.recorded, null, { timeout: 280000 });
    await new Promise((r) => setTimeout(r, 1500));
    page.off("download", keep);
    const times = [0.1, 1, 1.9];
    assert.deepEqual((await sample(page, "__clip", times)).map((x) => x.colour), ["red", "red", "red"]);
    const depth = await sample(page, "__depth", times);
    assert.ok(depth.every((x) => x.light > 100), "Ana is near in the depth pass too: " + JSON.stringify(depth.map((x) => Math.round(x.light))));
    const path = JSON.parse(fs.readFileSync(await files[2].path(), "utf8"));
    assert.equal(path.frames.length, 48);
    const camera = rigged.layers.shoot.items.find((i) => i.id === "follow");
    for (const f of path.frames) {
      const want = rigPose(camera, rigged, f.frame / 24).position;
      assert.ok(Math.hypot(...want.map((v, i) => v - f.position[i])) < 0.01, `frame ${f.frame}: ${f.position} instead of ${want}`);
    }
    assert.ok(path.frames[47].position[2] - path.frames[0].position[2] > 2, "the camera walked with her");
    await page.click("#multicam-close");
  } },
  { name: "phone width: the view fits with no sideways scroll", async run({ page, assert }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await reveal(page, "#multicam-open");
    await page.click("#multicam-open");
    await redrawn(page);
    const over = await page.evaluate(() => { const v = document.getElementById("multicam-view"); return [v.scrollWidth - v.clientWidth, document.documentElement.scrollWidth - window.innerWidth]; });
    assert.deepEqual(over, [0, 0]);
    await page.screenshot({ path: "out/multicam-390.png" });
    await page.setViewportSize({ width: 1366, height: 768 });
    await redrawn(page);
    await page.screenshot({ path: "out/multicam-1366.png" });
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#multicam-view").isVisible(), false);
  } },
];
await main(steps, { screenshot: "multicam.png", timeout: 290000, initScript: readMiddle,
  // the test plays the recorded clips in its own video element, and Chrome reports the reads it cuts short while seeking
  expectedFailures: [{ re: /^request failed: blob:.*ERR_ABORTED/, optional: true }] });
