// e2e for Camera feel (Scene Builder): follow a person, handheld, gimbal. Headless Chrome with software GL: it proves the controls, the recorded
// clip and the camera path file, NOT how smooth it feels on a real GPU.
//   - follow: the walking person stays in the middle third of EVERY recorded frame, and the camera path file is rigPose() frame by frame
//   - one change in the panel is one Undo step
//   - handheld: the same shake number records a byte-identical camera path twice; another number records a different one
//   - gimbal: the fastest turn in the recorded camera path is much slower than the tripod's on the same sharp keyframe turn
import fs from "node:fs"; import path from "node:path"; import { spawnSync } from "node:child_process";
import { main, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { saveToStorage, memoryAdapter } from "../../src/storage.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { addCastOps, addWaypointOps } from "../../src/editor/shoot-panel.mjs";
import { rigPose } from "../../src/camrig.mjs";

const HAVE_FFMPEG = spawnSync("ffmpeg", ["-version"]).status === 0;
if (!HAVE_FFMPEG && process.env.CI) console.log("     ffmpeg is missing: the frame-by-frame check of the clip is skipped");
const apply = (w, ops) => applyOperations(w, ops, { internal: true });
const camera = (keyframes, seconds) => [{ op: "add_camera", id: "cam-1", name: "Camera 1", keyframes }, { op: "set_cut_list", cuts: [{ camera: "cam-1", start: 0, end: seconds }], duration: seconds }];
const kf = (t, position, target) => ({ t, position, target, focalLength: 35 });

// A person dressed all over in one colour walks an L: 6 m one way, then 4 m after the corner (7.1 s at 1.4 m/s).
let walk = createWorld("walk");
walk = apply(walk, addCastOps(walk, "person").ops);
for (const f of ["top", "bottomColour", "headColour", "skin"]) walk = apply(walk, [{ op: "set_look", id: "person-1", [f]: "#00e5ff" }]);
walk = apply(walk, [{ op: "set_look", id: "person-1", build: "heavy", height: 1.8 }]);
for (const p of [[-4, 0], [2, 0], [2, 4]]) walk = apply(walk, addWaypointOps(walk, "person-1", p));
walk = apply(walk, camera([kf(0, [0, 3, 10], [0, 1, 0])], 8));
// A camera that stands still, then turns 90 degrees in 0.4 s, then stands still.
const turn = apply(createWorld("turn"), camera([kf(0, [0, 2, 0], [0, 2, -6]), kf(1.3, [0, 2, 0], [0, 2, -6]), kf(1.7, [0, 2, 0], [6, 2, 0]), kf(3, [0, 2, 0], [6, 2, 0])], 3));
const short = apply(walk, [{ op: "set_cut_list", cuts: [{ camera: "cam-1", start: 0, end: 3 }], duration: 3 }]);

const load = async (page, world) => {
  const store = memoryAdapter();
  await saveToStorage(store, "syok-open-world-project", world);
  await page.evaluate((text) => localStorage.setItem("syok-open-world:syok-open-world-project", text), store.get("syok-open-world-project"));
  await page.click("#load");
  await page.waitForFunction(() => document.querySelector("#camrig-camera")?.value === "cam-1");
};
const rigNow = (page) => page.getAttribute("#camrig-panel", "data-rig").then(JSON.parse);
let takes = 0;
async function record(page, assert) {
  const dls = [], keep = (d) => dls.push(d);
  page.on("download", keep);
  await page.evaluate(() => { delete document.documentElement.dataset.recorded; });
  await page.click("#record");
  await page.waitForFunction(() => document.documentElement.dataset.recorded || /Recording stopped|cannot write any video/.test(document.getElementById("record-status").textContent), null, { timeout: 280000 });
  assert.ok(await page.evaluate(() => !!document.documentElement.dataset.recorded), await page.locator("#record-status").innerText());
  for (let i = 0; i < 100 && dls.length < 3; i++) await page.waitForTimeout(100);
  page.off("download", keep);
  const get = async (name) => { const d = dls.find((x) => x.suggestedFilename() === name); assert.ok(d, "no download " + name); const f = path.join(OUT, `camrig-${++takes}-${name.replace(/ /g, "-")}`); await d.saveAs(f); return f; };
  const clip = await get("Whitebox clip.mp4"), text = fs.readFileSync(await get("Camera path.json"), "utf8");
  return { clip, text, path: JSON.parse(text) };
}
const direction = (rotation) => { const [pan, tilt] = rotation.map((d) => (d * Math.PI) / 180); return [Math.sin(pan) * Math.cos(tilt), Math.sin(tilt), -Math.cos(pan) * Math.cos(tilt)]; };
const peakTurn = (file) => Math.max(...file.frames.slice(1).map((f, i) => { const a = direction(file.frames[i].rotation), b = direction(f.rotation); return (Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180) / Math.PI * file.fps; }));
function matchesRigPose(assert, got, world, frames) {
  assert.equal(got.path.frames.length, frames);
  for (const f of got.path.frames) {
    const p = rigPose(world.layers.shoot.items[0], world, f.frame / got.path.fps);
    f.position.forEach((v, i) => assert.ok(Math.abs(v - p.position[i]) < 1e-3, `frame ${f.frame}: position ${f.position} is not rigPose ${p.position}`));
    const d = p.target.map((v, i) => v - p.position[i]), n = Math.hypot(...d);
    direction(f.rotation).forEach((v, i) => assert.ok(Math.abs(v - d[i] / n) < 1e-3, `frame ${f.frame}: rotation is not rigPose`));
  }
}
// The person's colour in every frame of the clip: where its middle is, as fractions of the picture.
function personInFrames(file) {
  const W = 320, H = 180;
  const r = spawnSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `scale=${W}:${H}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 29 });
  if (r.status !== 0) throw new Error("ffmpeg could not decode: " + r.stderr);
  const out = [];
  for (let at = 0; at + W * H * 3 <= r.stdout.length; at += W * H * 3) {
    let n = 0, sx = 0, sy = 0;
    for (let i = 0; i < W * H; i++) { const R = r.stdout[at + i * 3], G = r.stdout[at + i * 3 + 1], B = r.stdout[at + i * 3 + 2]; if (G > 60 && R < 0.5 * G && B > 0.8 * G) { n++; sx += i % W; sy += Math.floor(i / W); } }
    out.push({ share: n / (W * H), x: n ? sx / n / W : -1, y: n ? sy / n / H : -1 });
  }
  return out;
}
const middle = (f) => f.x > 1 / 3 && f.x < 2 / 3 && f.y > 1 / 3 && f.y < 2 / 3;

await main([
  { name: "without a camera the box says what to do; with one it offers follow, size, side and feel", async run({ page, assert }) {
    await page.waitForSelector("#camrig-panel[data-mounted=true]", { state: "attached" });
    assert.match(await page.locator("#camrig-empty").textContent(), /Add a camera first/);
    await load(page, walk);
    assert.equal(await rigNow(page), null);
    assert.equal(await page.inputValue("#camrig-mode"), "tripod");
    assert.equal(await page.isVisible("#camrig-size"), false, "size and side only show while following");
    assert.equal(await page.isVisible("#camrig-shake"), false);
  } },
  { name: "follow is one Undo step", async run({ page, assert }) {
    await page.selectOption("#camrig-follow", "person-1");
    assert.deepEqual(await rigNow(page), { follow: "person-1" });
    await page.click("#undo");
    assert.equal(await rigNow(page), null); assert.equal(await page.inputValue("#camrig-follow"), "");
    await page.click("#redo");
    assert.deepEqual(await rigNow(page), { follow: "person-1" });
    await page.selectOption("#camrig-side", "left");
    assert.deepEqual(await rigNow(page), { follow: "person-1", side: "left" });
  } },
  { name: "follow: the walking person stays in the middle third of every recorded frame, and the path file is rigPose", async run({ page, assert }) {
    const got = await record(page, assert);
    const followWorld = apply(walk, [{ op: "set_rig", id: "cam-1", rig: { follow: "person-1", side: "left" } }]);
    matchesRigPose(assert, got, followWorld, 192);
    const travelled = Math.hypot(...got.path.frames.at(-1).position.map((v, i) => v - got.path.frames[0].position[i]));
    assert.ok(travelled > 4, `the camera walked with them (${travelled} m)`);
    if (!HAVE_FFMPEG) return;
    const frames = personInFrames(got.clip);
    assert.equal(frames.length, 192);
    frames.forEach((f, i) => assert.ok(f.share > 0.02 && middle(f), `frame ${i}: person at ${f.x.toFixed(2)}, ${f.y.toFixed(2)}, ${(f.share * 100).toFixed(1)}% of the picture`));
    const xs = frames.map((f) => f.x), ys = frames.map((f) => f.y);
    console.log(`     follow: person's middle x ${Math.min(...xs).toFixed(2)}..${Math.max(...xs).toFixed(2)}, y ${Math.min(...ys).toFixed(2)}..${Math.max(...ys).toFixed(2)} over ${frames.length} frames`);
    // the same walk on a still camera leaves the middle third, so the check above means something
    await page.selectOption("#camrig-follow", "");
    const stillTake = await record(page, assert);
    const lost = personInFrames(stillTake.clip).filter((f) => !middle(f)).length;
    console.log(`     still camera: ${lost} of 192 frames have the person outside the middle third`);
    assert.ok(lost > 30, "the still camera should lose the middle third");
  } },
  { name: "handheld: the same shake number records the same camera path twice, another number does not", async run({ page, assert }) {
    await load(page, short);
    await page.selectOption("#camrig-mode", "handheld");
    assert.deepEqual(await rigNow(page), { mode: "handheld" });
    const a = await record(page, assert), b = await record(page, assert);
    assert.equal(a.text, b.text);
    matchesRigPose(assert, a, apply(short, [{ op: "set_rig", id: "cam-1", rig: { mode: "handheld" } }]), 72);
    assert.ok(new Set(a.path.frames.map((f) => f.position.join())).size > 60, "it shakes");
    await page.click("#camrig-newseed");
    assert.deepEqual(await rigNow(page), { mode: "handheld", seed: 2 });
    const c = await record(page, assert);
    assert.notEqual(c.text, a.text);
  } },
  { name: "gimbal turns much more gently than the tripod on a sharp keyframe turn", async run({ page, assert }) {
    await load(page, turn);
    const tripod = await record(page, assert);
    await page.selectOption("#camrig-mode", "gimbal");
    assert.deepEqual(await rigNow(page), { mode: "gimbal" });
    const gimbal = await record(page, assert);
    console.log(`     fastest turn: tripod ${peakTurn(tripod.path).toFixed(0)} deg/s, gimbal ${peakTurn(gimbal.path).toFixed(0)} deg/s`);
    assert.ok(peakTurn(gimbal.path) < 0.6 * peakTurn(tripod.path));
    matchesRigPose(assert, gimbal, apply(turn, [{ op: "set_rig", id: "cam-1", rig: { mode: "gimbal" } }]), 72);
  } },
], { screenshot: "camrig.png", timeout: 290000 });
