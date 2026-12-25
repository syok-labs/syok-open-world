// e2e for visible weather (package P9a), in headless Chrome: rain and snow change the picture and the recorded frames, the same clip
// drawn twice is identical, the depth clip does not change, the world file keeps the weather and Undo takes each change back. No network.
import fs from "node:fs"; import path from "node:path"; import { spawnSync } from "node:child_process";
import { runPage, reveal, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { addCameraOps } from "../../src/editor/shoot-panel.mjs";
import { worldToFragment } from "../../src/share.mjs";

let world = applyOperations(createWorld("Rainy street"), [
  { op: "add_item", layer: "build", id: "house-1", kind: "house", position: [0, 0, -4] },
  { op: "add_item", layer: "build", id: "tree-1", kind: "tree", position: [5, 0, 1] },
  { op: "add_item", layer: "ground", id: "road-1", kind: "road", position: [0, 0, 3] },
]);
world = applyOperations(world, addCameraOps(world, { position: [4, 4, 16], target: [0, 1, 0] }).ops);
world = applyOperations(world, [{ op: "set_cut_list", cuts: [{ camera: "cam-1", start: 0, end: 1 }], duration: 1, fps: 24 }]);

async function saved(page) {
  await page.evaluate(() => document.getElementById("save").click());
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  const w = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
  await page.evaluate(() => { document.getElementById("status").textContent = ""; });
  return w;
}
const undo = (page) => page.evaluate(() => document.getElementById("undo").click());
async function say(page, sentence) {
  await page.evaluate(() => { document.getElementById("nl-status").textContent = ""; });
  await page.fill("#nl-input", sentence); await page.press("#nl-input", "Enter");
  await page.waitForFunction(() => /Undo reverses it\.$/.test(document.getElementById("nl-status").textContent), null, { timeout: 30000 });
}
// pixels are read in a second, blank page (the editor's own content rules stay out of it): a small grey-free RGB copy of a PNG or a video frame
async function pixels(page, buf, type, at = 0) {
  const p = await page.context().browser().newPage();
  try {
    await p.setContent(type === "image/png" ? "<img>" : "<video muted preload=auto></video>");
    return await p.evaluate(async ([url, at]) => {
      const el = document.querySelector("img, video");
      if (el.tagName === "IMG") { el.src = url; await el.decode(); }
      else {
        el.src = url;
        await new Promise((ok, no) => { el.onloadeddata = ok; el.onerror = () => no(new Error("video did not load")); });
        await new Promise((ok) => { el.onseeked = ok; el.currentTime = at + 0.001; });
      }
      const c = document.createElement("canvas"); c.width = 320; c.height = 180;
      const g = c.getContext("2d"); g.drawImage(el, 0, 0, 320, 180);
      return Array.from(g.getImageData(0, 0, 320, 180).data).filter((_, i) => i % 4 !== 3);
    }, [`data:${type};base64,${buf.toString("base64")}`, at]);
  } finally { await p.close(); }
}
const difference = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;
const changed = (a, b) => a.reduce((n, v, i) => n + (Math.abs(v - b[i]) > 8 ? 1 : 0), 0) / a.length;

// the colour frames as PNG files (what a browser with no video encoder offers): exact pixels, so "identical" means identical
async function pngFrames(page, name) {
  await page.evaluate(() => { document.getElementById("record-status").textContent = ""; });
  await page.click("#record");
  await page.waitForFunction(() => /cannot write any video/.test(document.getElementById("record-status").textContent), null, { timeout: 60000 });
  const dl = page.waitForEvent("download", { timeout: 280000 });
  await page.click("#record-frames");
  const file = path.join(OUT, `weather-${name}.zip`);
  await (await dl).saveAs(file);
  await page.waitForFunction(() => !document.getElementById("record").disabled);
  const names = spawnSync("unzip", ["-Z1", file]).stdout.toString().split("\n").filter((n) => n.endsWith(".png"));
  if (names.length !== 24) throw new Error(`expected 24 frames in ${name}, found ${names.length}`);
  return [names[0], names[12]].map((n) => spawnSync("unzip", ["-p", file, n], { maxBuffer: 1 << 28 }).stdout);
}
// the depth clip as recorded
async function depthClip(page, name) {
  const dls = [], take = (d) => dls.push(d);
  await page.evaluate(() => { delete document.documentElement.dataset.recorded; });
  page.on("download", take);
  await page.click("#record");
  await page.waitForFunction(() => document.documentElement.dataset.recorded, null, { timeout: 280000 });
  await page.waitForTimeout(1200);
  page.off("download", take);
  const depth = dls.find((d) => d.suggestedFilename() === "Depth pass.mp4");
  if (!depth) throw new Error("no depth clip was downloaded");
  const file = path.join(OUT, `weather-depth-${name}.mp4`);
  await depth.saveAs(file);
  return { buf: fs.readFileSync(file), info: JSON.parse(await page.evaluate(() => document.documentElement.dataset.recorded)) };
}

let start, clearFrames, rainFrames, clearDepth;
// ---- run 1: a browser with no video encoder, so the recorder hands out its exact frames ----
const frames = [
  { name: "the shared world opens clear: Strength and Wind are off and nothing falls", async run({ page, assert }) {
    await page.waitForSelector("#sky-amount", { state: "attached" });
    start = await saved(page);
    assert.equal(start.sky, undefined);
    await reveal(page, "#sky-amount");
    assert.equal(await page.isDisabled("#sky-amount"), true);
    assert.equal(await page.isDisabled("#sky-wind"), true);
    assert.equal(await page.getAttribute("#weather-info", "data-count"), "0");
    clearFrames = await pngFrames(page, "clear");
  } },
  { name: "'make it rain hard' is one step with no model: the world file keeps it, one Undo removes it, Redo brings it back", async run({ page, assert }) {
    await say(page, "make it rain hard");
    const w = await saved(page);
    assert.deepEqual(w.sky, { hour: 12, weather: "rain", amount: 1 });
    await undo(page);
    assert.deepEqual(await saved(page), start);
    await page.evaluate(() => document.getElementById("redo").click());
    assert.deepEqual(await saved(page), w);
    assert.equal(await page.getAttribute("#weather-info", "data-count"), "6000");
  } },
  { name: "the recorded frames show the rain, move with time, and are identical when drawn again", async run({ page, assert }) {
    rainFrames = await pngFrames(page, "rain");
    const again = await pngFrames(page, "rain-again");
    assert.ok(rainFrames[0].equals(again[0]) && rainFrames[1].equals(again[1]), "the same seed and time give the same picture");
    const [clear, wet0, wet12] = [await pixels(page, clearFrames[0], "image/png"), await pixels(page, rainFrames[0], "image/png"), await pixels(page, rainFrames[1], "image/png")];
    assert.ok(changed(clear, wet0) > 0.3, `rain changes the picture: ${changed(clear, wet0)}`);
    assert.ok(changed(wet0, wet12) > 0.005, `the drops fall between frames: ${changed(wet0, wet12)}`);
  } },
];
// ---- run 2: the usual browser ----
const clips = [
  { name: "the depth clip has no drops in it", async run({ page, assert }) {
    await page.waitForSelector("#sky-amount", { state: "attached" });
    const clear = await depthClip(page, "clear");
    await say(page, "make it rain hard");
    const rain = await depthClip(page, "rain");
    assert.equal(rain.info.depthNear, clear.info.depthNear);
    assert.equal(rain.info.depthFar, clear.info.depthFar);
    for (const at of [0, 0.5]) {
      const d = difference(await pixels(page, clear.buf, "video/mp4", at), await pixels(page, rain.buf, "video/mp4", at));
      assert.ok(d < 0.3, `depth at ${at} s is unchanged: mean difference ${d}`);
    }
  } },
  { name: "hand controls: Strength and Wind drag are one Undo each, snow whitens the ground, the live view shows it", async run({ page, assert }) {
    await reveal(page, "#sky-amount");
    const shot = async () => page.locator("#viewport").screenshot();
    const before = await saved(page);
    await page.evaluate(() => { const s = document.getElementById("sky-wind"); for (const v of ["0.3", "0.8"]) { s.value = v; s.dispatchEvent(new Event("input")); } s.dispatchEvent(new Event("change")); });
    assert.deepEqual((await saved(page)).sky, { hour: 12, weather: "rain", amount: 1, wind: 0.8 });
    await undo(page);
    assert.deepEqual(await saved(page), before);
    await say(page, "stop the rain");
    await page.waitForTimeout(700);
    const dry = await pixels(page, await shot(), "image/png");
    await say(page, "light snow");
    await page.waitForTimeout(700);
    assert.equal(await page.getAttribute("#weather-info", "data-count"), "1200");
    const snow = await pixels(page, await shot(), "image/png");
    assert.ok(changed(dry, snow) > 0.3, `snow changes the view: ${changed(dry, snow)}`);
    await reveal(page, "#sky-amount");
    await page.evaluate(() => { const s = document.getElementById("sky-amount"); for (const v of ["0.6", "1"]) { s.value = v; s.dispatchEvent(new Event("input")); } s.dispatchEvent(new Event("change")); });
    assert.equal((await saved(page)).sky.amount, 1);
    await page.screenshot({ path: path.join(OUT, "weather-snow.png") });
    await undo(page);
    assert.equal((await saved(page)).sky.amount, 0.3);
  } },
  { name: "phone width: the controls fit", async run({ page, assert }) {
    await say(page, "rain with strong wind from the left");
    await page.screenshot({ path: path.join(OUT, "weather-1366.png") });
    for (const [width, height] of [[1366, 768], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await reveal(page, "#sky-amount");
      await page.locator("#sky-wind").scrollIntoViewIfNeeded();
      await page.waitForTimeout(700);
      await page.screenshot({ path: path.join(OUT, `weather-${width}.png`) });
      const box = await page.locator("#sky-wind").boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width + 1, `wind slider inside ${width} px`);
    }
  } },
];
const at = { path: worldToFragment(world), timeout: 60000 };
const first = await runPage(frames, { ...at, screenshot: "weather-frames.png", initScript: "delete window.VideoEncoder;" });
const second = await runPage(clips, { ...at, screenshot: "weather.png" });
process.exit(first.ok && second.ok ? 0 : 1);
