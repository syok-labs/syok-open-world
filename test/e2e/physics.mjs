// Falling and colliding in headless Chrome: the real vendored Jolt library, a fake bridge, no network beyond this site.
// A crate above the ground is marked loose and lands in the preview; a sentence stacks crates and topples them; the recorder plays the baked
// motion; a saved world plays it again after a reload without loading the library; Undo takes it back; a blocked library says so plainly.
import path from "node:path";
import { main, reveal, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";

let world = applyOperations(createWorld("Falling"), [
  { op: "add_item", layer: "build", id: "box-1", kind: "crate", position: [0, 3, 0] },
  { op: "add_item", layer: "build", id: "house-1", kind: "house", position: [12, 0, -8] },
  { op: "add_camera", id: "cam-1", name: "Camera 1", focalLength: 35 },
  { op: "add_keyframe", camera: "cam-1", t: 0, position: [6, 3, 9], target: [0, 1, 0] },
  { op: "set_cut_list", cuts: [{ camera: "cam-1", start: 0, end: 3 }], duration: 3 },   // a short clip, so the recording is quick
]);

const fakeInit = () => {
  window.__calls = 0;
  const fake = { signedIn: () => true, isPaid: () => true, signInUrl: () => "/app/", ready: async () => {}, account: () => null,
    api: async () => { window.__calls++; return { text: '[{"op":"add_item","layer":"build","id":"sky-crate","kind":"crate","position":[-4,4,0]}]' }; } };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};

async function saved(page) {
  await page.evaluate(() => { document.getElementById("status").textContent = ""; document.getElementById("save").click(); });
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  return page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
}
const undo = (page) => page.evaluate(() => document.getElementById("undo").click());
const at = (page, t) => page.evaluate((v) => { const s = document.getElementById("shoot-scrub"); s.value = String(v); s.dispatchEvent(new Event("input", { bubbles: true })); return JSON.parse(document.documentElement.dataset.falling || "null"); }, t);
const say = async (page, sentence, want) => {
  await page.evaluate(() => { document.getElementById("nl-status").textContent = ""; });
  await page.fill("#nl-input", sentence); await page.press("#nl-input", "Enter");
  await page.waitForFunction((s) => new RegExp(s).test(document.getElementById("nl-status").textContent), want.source, { timeout: 60000 });
  return page.evaluate(() => document.getElementById("nl-status").textContent);
};
const statusSays = (page, re) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById("status").textContent), re.source, { timeout: 60000 });
const joltAsked = (responses) => responses.filter((r) => r.url.includes("/vendor/jolt/")).length;
let start, motion, home;
// After a recording the Library still reads the kept clips (blob: requests). Leaving the page in the middle of one fails that request,
// so the reload below waits until none is left and none has started for a second.
const blobs = { open: new Set(), last: 0, watched: false };
const watchBlobs = (page) => {
  if (blobs.watched) return;
  blobs.watched = true;
  page.on("request", (r) => { if (r.url().startsWith("blob:")) { blobs.open.add(r); blobs.last = Date.now(); } });
  for (const done of ["requestfinished", "requestfailed"]) page.on(done, (r) => { if (blobs.open.delete(r)) blobs.last = Date.now(); });
};
const blobsQuiet = async (page) => { blobs.last ||= Date.now(); while (blobs.open.size || Date.now() - blobs.last < 1000) await page.waitForTimeout(100); };

const steps = [
  { name: "the world opens and the physics library is not asked for", async run({ page, assert, responses, url }) {
    home = url;
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    start = await saved(page);
    assert.equal(start.motion, undefined);
    assert.equal(joltAsked(responses), 0);
  } },
  { name: "the Loose switch in the Inspector marks the crate, as one Undo step", async run({ page, assert }) {
    await page.evaluate(() => { if (document.getElementById("outline").hidden) document.getElementById("toggle-outline").click(); });
    await page.click('#outline button[data-id="box-1"]');
    await page.evaluate(() => { if (document.getElementById("inspector").hidden) document.getElementById("toggle-inspector").click(); });
    assert.equal(await page.evaluate(() => document.getElementById("insp-loose").checked), false);
    await page.click("#insp-loose");
    const w = await saved(page);
    assert.equal(w.layers.build.items.find((i) => i.id === "box-1").loose, true);
    await page.screenshot({ path: path.join(OUT, "physics-inspector.png") });
    await undo(page);
    assert.deepEqual(await saved(page), start);
    await page.evaluate(() => document.getElementById("redo").click());
    await page.evaluate(() => { document.getElementById("toggle-inspector").click(); document.getElementById("toggle-outline").click(); });
  } },
  { name: "Preview works out the motion with the library and the crate lands on the ground", async run({ page, assert, responses }) {
    await reveal(page, "#shoot-play");
    await page.click("#shoot-play");
    await statusSays(page, /Worked out how the loose things move \(Falling and colliding\)/);
    await page.click("#shoot-play");   // pause
    assert.ok(joltAsked(responses) >= 2, "the library and its WebAssembly file");
    const w = await saved(page);
    motion = w.motion;
    assert.equal(motion.seconds, 3);
    assert.deepEqual(motion.tracks.map((t) => t.id), ["box-1"]);
    assert.equal(w.layers.build.items.find((i) => i.id === "box-1").position[1], 3, "the world keeps where the crate was placed");
    const first = await at(page, 0), last = await at(page, 3);
    assert.equal(first.position[1], 3);
    assert.ok(Math.abs(last.position[1]) < 0.05, `lands: ${last.position}`);
    await page.screenshot({ path: path.join(OUT, "physics-landed.png") });
    const ms = await page.evaluate(() => [document.documentElement.dataset.physicsMs, document.documentElement.dataset.bakeMs]);
    console.log(`     library ready in ${ms[0]} ms, one crate over 3 s worked out in ${ms[1]} ms`);
  } },
  { name: "one Undo removes the bake, and working it out again gives the same numbers", async run({ page, assert }) {
    await undo(page);
    let w = await saved(page);
    assert.equal(w.motion, undefined);
    assert.equal(w.layers.build.items.find((i) => i.id === "box-1").loose, true);
    await at(page, 1);   // moving the preview slider works it out again
    await statusSays(page, /Worked out how the loose things move/);
    w = await saved(page);
    assert.deepEqual(w.motion, motion);
  } },
  { name: "the recorder plays the baked motion, frame for frame the same as the preview", async run({ page, assert }) {
    const want = [];
    for (const t of [0, 0.5, 1, 2]) want.push((await at(page, t)).position);
    await at(page, 0);
    await page.evaluate(() => {
      window.__falls = [];
      new MutationObserver(() => { const f = document.documentElement.dataset.falling; if (f) window.__falls.push(JSON.parse(f)); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-falling"] });
    });
    const before = await saved(page);
    watchBlobs(page);
    await reveal(page, "#record");
    await page.click("#record");
    await page.waitForFunction(() => document.documentElement.dataset.recorded || /Recording stopped|cannot write any video/.test(document.getElementById("record-status").textContent), null, { timeout: 280000 });
    const info = JSON.parse(await page.evaluate(() => document.documentElement.dataset.recorded));
    assert.equal(info.frames, 72);
    const falls = await page.evaluate(() => window.__falls);
    for (const [k, t] of [0, 0.5, 1, 2].entries()) {
      const seen = falls.find((f) => f.t === t);
      assert.ok(seen, `a frame was drawn at ${t} s`);
      assert.deepEqual(seen.position, want[k], `the crate at ${t} s`);
    }
    assert.deepEqual(await saved(page), before, "recording changes nothing");
  } },
  { name: "after a reload the saved world plays the same motion without loading the library", async run({ page, assert, responses }) {
    const w = await saved(page);
    await blobsQuiet(page);
    await page.goto(home, { waitUntil: "load" });
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    const asked = joltAsked(responses);
    await page.evaluate(() => document.getElementById("load").click());
    await page.waitForFunction(() => /Loaded/.test(document.getElementById("status").textContent));
    assert.deepEqual((await saved(page)).motion, w.motion);
    assert.ok(Math.abs((await at(page, 3)).position[1]) < 0.05);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.physics ?? ""), "");
    assert.equal(joltAsked(responses), asked);
  } },
  { name: "'stack crates and knock them over' adds three loose crates that topple, with no model call; one Undo takes it all back", async run({ page, assert }) {
    const before = await saved(page);
    const msg = await say(page, "stack crates and knock them over", /Undo reverses it\.$/);
    assert.match(msg, /Stacked 3 crates and knocked them over with Falling and colliding\. Press Play preview to watch\./);
    const w = await saved(page);
    const added = w.layers.build.items.filter((i) => /^crate-/.test(i.id));
    assert.equal(added.length, 3);
    assert.ok(added.every((i) => i.loose && i.push));
    const top = w.motion.tracks.find((t) => t.id === "crate-3");
    assert.ok(top.frames.at(-6) < 1.2, `the top crate came down: middle at ${top.frames.at(-6)}`);
    assert.equal(await page.evaluate(() => window.__calls), 0);
    await at(page, 3);
    await page.screenshot({ path: path.join(OUT, "physics-toppled.png") });
    await undo(page);
    assert.deepEqual(await saved(page), before);
  } },
  { name: "what the words box itself adds in the air is loose and worked out in the same step", async run({ page, assert }) {
    const before = await saved(page);
    await say(page, "add one crate high up and let gravity drop it there", /^Done: 1 change/);
    const w = await saved(page);
    assert.equal(w.layers.build.items.find((i) => i.id === "sky-crate").loose, true);
    assert.ok(w.motion.tracks.some((t) => t.id === "sky-crate"));
    await undo(page);
    assert.deepEqual(await saved(page), before);
  } },
  { name: "the switch and the words fit a phone screen", async run({ page, assert }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { if (document.getElementById("outline").hidden) document.getElementById("toggle-outline").click(); });
    await page.click('#outline button[data-id="box-1"]');
    await page.evaluate(() => { document.getElementById("toggle-outline").click(); if (document.getElementById("inspector").hidden) document.getElementById("toggle-inspector").click(); });
    await page.locator("#insp-loose").scrollIntoViewIfNeeded();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll");
    const inside = await page.evaluate(() => { const p = document.getElementById("inspector").getBoundingClientRect(), r = document.getElementById("insp-loose-row").getBoundingClientRect(); return r.width > 0 && r.left >= p.left - 1 && r.right <= p.right + 1; });
    assert.ok(inside, "the switch stays inside the Inspector");
    await page.screenshot({ path: path.join(OUT, "physics-390.png") });
    await page.evaluate(() => document.getElementById("toggle-inspector").click());
    await page.setViewportSize({ width: 1280, height: 640 });
  } },
  { name: "with the library blocked, loose things stay put, one sentence says why and the page keeps working", async run({ page, assert }) {
    await page.route("**/vendor/jolt/**", (r) => r.abort());
    await page.goto(home, { waitUntil: "load" });
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    const msg = await say(page, "stack crates and knock them over", /Undo reverses it\.$/);
    assert.match(msg, /Physics is not available in this browser, so loose things stay where they are\./);
    const w = await saved(page);
    assert.equal(w.motion, undefined);
    assert.equal(w.layers.build.items.filter((i) => /^crate-/.test(i.id) && i.loose).length, 3);
    await reveal(page, "#shoot-play");
    await page.click("#shoot-play");
    await statusSays(page, /Physics is not available in this browser/);
    await page.click("#shoot-play");
    assert.equal((await at(page, 3)), null, "nothing moves");
    await undo(page);
    assert.equal((await saved(page)).layers.build.items.filter((i) => /^crate-/.test(i.id)).length, 0);
  } },
  { name: "nothing was asked of any other place", async run({ assert, responses }) {
    assert.ok(responses.every((r) => r.url.startsWith(home.split("#")[0]) || /^(data|blob):/.test(r.url)), responses.find((r) => !r.url.startsWith(home))?.url);
  } },
];
await main(steps, { path: worldToFragment(world), initScript: fakeInit, screenshot: "physics.png", timeout: 60000,
  expectedFailures: [/request failed: .*\/vendor\/jolt\/.*ERR_FAILED/, /console error: Failed to load resource: net::ERR_FAILED/] });
