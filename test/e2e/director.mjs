// e2e for Scene Builder package P2 (Director), in headless Chrome with a FAKE bridge (no network, no real account).
// A shared world with two people is opened; the plan's sentences are typed in the words box; the saved world file and the recorded camera path are read back.
import fs from "node:fs"; import path from "node:path";
import { main, reveal, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { rigPose } from "../../src/camrig.mjs";
import { worldToFragment } from "../../src/share.mjs";

let world = applyOperations(createWorld("Cave story"), [
  { op: "add_cast", id: "person-1", kind: "person", name: "Along", role: "hunter", position: [-6, 0, 4] },
  { op: "add_cast", id: "person-2", kind: "person", name: "Mei", position: [-4.5, 0, 4] },
  { op: "add_item", layer: "build", id: "cave-1", kind: "house", position: [6, 0, -6] },
  { op: "add_item", layer: "build", id: "tree-1", kind: "tree", position: [3, 0, 6] },
]);
world = { ...world, layers: { ...world.layers, shoot: { ...world.layers.shoot, duration: 4 } } };   // a short clip, so the recording below is quick

const fakeInit = () => {
  window.__calls = [];
  const fake = { signedIn: () => true, isPaid: () => true, signInUrl: () => "/app/", ready: async () => {}, account: () => null, api: async (path, o) => {
    const messages = JSON.parse(o.body).messages; window.__calls.push({ path, system: messages[0].content, user: messages.at(-1).content });
    if (messages[0].content.startsWith("You direct")) return { text: '[{"do":"move","who":"person-2","to":["tree-1",[0,9]],"pace":"stroll"}]' };
    return { text: '[{"op":"add_item","layer":"build","id":"lighthouse-e2e","kind":"lighthouse","position":[-20,0,-20]}]' };
  } };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};

// the world file as the Save button writes it
async function saved(page) {
  await page.evaluate(() => document.getElementById("save").click());
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  const w = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
  await page.evaluate(() => { document.getElementById("status").textContent = ""; });
  return w;
}
const route = (w, id) => w.layers.events.items.filter((i) => i.id.startsWith(`route~${id}~`) && i.kind === "route_point").map((i) => [i.position[0], i.position[2]]);
const cameras = (w) => w.layers.shoot.items.filter((i) => i.kind === "camera");
const modelCalls = (page) => page.evaluate(() => window.__calls);
const text = (page, id) => page.evaluate((i) => document.getElementById(i).textContent, id);
async function say(page, sentence, want = /Undo reverses it\.$/) {
  await page.evaluate(() => { document.getElementById("nl-status").textContent = ""; });
  await page.fill("#nl-input", sentence); await page.press("#nl-input", "Enter");
  await page.waitForFunction((s) => new RegExp(s).test(document.getElementById("nl-status").textContent), want.source, { timeout: 30000 });
  return text(page, "nl-status");
}
const undo = (page) => page.evaluate(() => document.getElementById("undo").click());
let start;

const steps = [
  { name: "the Director box is mounted and the shared world with two people opens", async run({ page, assert }) {
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    start = await saved(page);
    assert.deepEqual(start.layers.cast.items.map((i) => i.name), ["Along", "Mei"]);
    assert.equal(cameras(start).length, 0);
  } },
  { name: "'Along runs to the cave mouth' writes that person's path with timing, with no model call, and one Undo removes it", async run({ page, assert }) {
    const msg = await say(page, "Along runs to the cave mouth");
    assert.match(msg, /Along runs [\d.]+ m to the front of the cave in [\d.]+ s\./);
    const w = await saved(page);
    const pts = route(w, "person-1");
    assert.deepEqual(pts[0], [-6, 4]);
    const [x, z] = pts.at(-1);
    assert.ok(Math.abs(x - 6) < 0.05 && z > -3.5 && z < -1.5, `stops at the front of the cave: ${x},${z}`);
    assert.equal(w.layers.events.items.find((i) => i.id === "route~person-1~speed").position[0], 4);
    assert.equal((await modelCalls(page)).length, 0);
    await undo(page);
    assert.deepEqual(await saved(page), start);
    await page.evaluate(() => document.getElementById("redo").click());
    assert.deepEqual(await saved(page), w);
    await undo(page);
  } },
  { name: "a place the user names 'Cave mouth' in the Inspector is what 'Along runs to the cave mouth' means; the name shows as a label; one Undo each", async run({ page, assert }) {
    await page.evaluate(() => { if (document.getElementById("outline").hidden) document.getElementById("toggle-outline").click(); });
    await page.click('#outline button[data-id="tree-1"]');
    await page.evaluate(() => { if (document.getElementById("inspector").hidden) document.getElementById("toggle-inspector").click(); });
    await page.fill("#insp-name", "Cave mouth"); await page.press("#insp-name", "Tab");
    let w = await saved(page);
    assert.equal(w.layers.build.items.find((i) => i.id === "tree-1").name, "Cave mouth");
    const labels = () => page.evaluate(() => JSON.parse(document.getElementById("shoot-panel").dataset.placeLabels));
    assert.deepEqual(await labels(), ["Cave mouth"]);
    await page.evaluate(() => document.getElementById("shoot-names").click());
    assert.deepEqual(await labels(), [], "the switch for names hides place names too");
    await page.evaluate(() => document.getElementById("shoot-names").click());
    const msg = await say(page, "Along runs to the cave mouth");
    assert.match(msg, /Along runs [\d.]+ m to the Cave mouth in [\d.]+ s\./);
    const [x, z] = route(await saved(page), "person-1").at(-1);
    assert.ok(Math.hypot(x - 3, z - 6) < 2.5, `ends at the named place, not at the house called cave-1: ${x},${z}`);
    await undo(page); await undo(page);
    w = await saved(page);
    assert.equal(route(w, "person-1").length, 0);
    assert.equal("name" in w.layers.build.items.find((i) => i.id === "tree-1"), false, "one Undo takes the name off");
    await page.evaluate(() => { document.getElementById("toggle-inspector").click(); document.getElementById("toggle-outline").click(); });
  } },
  { name: "'at 2 seconds' makes a path that waits first, the Shoot panel shows the start time, and one Undo takes it back", async run({ page, assert }) {
    const msg = await say(page, "Along runs to the cave mouth at 2 seconds");
    assert.match(msg, /setting off at 2 s/);
    let w = await saved(page);
    assert.equal(w.layers.events.items.find((i) => i.id === "route~person-1~speed").position[1], 2);
    await page.evaluate(() => document.getElementById("shoot-select-person-1").click());
    assert.equal(await page.evaluate(() => document.getElementById("shoot-start").value), "2");
    assert.match(await text(page, "shoot-route-info"), /waits until 2 s/);
    await undo(page);
    w = await saved(page);
    assert.equal(route(w, "person-1").length, 0);
  } },
  { name: "three shots of the two of them: 50 mm close-up, its mirrored reverse, a wide, one side of the line, one Undo", async run({ page, assert }) {
    await say(page, "give me three shots of the two of them talking");
    const w = await saved(page), [a, b, wide] = cameras(w).map((c) => ({ ...c, at: c.keyframes[0].position, look: c.keyframes[0].target }));
    assert.equal(cameras(w).length, 3);
    assert.deepEqual([a.focalLength, b.focalLength, wide.focalLength], [50, 50, 28]);
    assert.ok(Math.abs(a.at[0] + b.at[0] - 2 * -5.25) < 0.002 && Math.abs(a.at[2] - b.at[2]) < 0.002, "mirrored across the middle of the line between them");
    assert.ok(Math.abs(a.look[0] + b.look[0] - 2 * -5.25) < 0.002);
    const sides = [a, b, wide].map((c) => Math.sign(c.at[2] - 4));
    assert.ok(sides[0] !== 0 && sides.every((s) => s === sides[0]), `same side of the line: ${sides}`);
    assert.equal(w.layers.shoot.cuts.length, 3);
    assert.equal((await modelCalls(page)).length, 0);
    await undo(page);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "an unknown name asks one question with choices; choosing finishes it; one Undo", async run({ page, assert }) {
    await page.fill("#nl-input", "Bob runs to the tree"); await page.press("#nl-input", "Enter");
    await page.waitForSelector("#nl-clarify:not([hidden])");
    assert.match(await text(page, "nl-clarify-question"), /nobody called “Bob”/);
    const labels = await page.locator("#nl-clarify-choices button").allTextContents();
    assert.deepEqual(labels, ["Along, hunter", "Mei", "Add a new person called Bob", "Build it as a normal change instead"]);
    assert.equal(await page.evaluate(() => document.getElementById("nl-clarify-skip").hidden), true);
    await page.screenshot({ path: path.join(OUT, "director-question.png") });
    assert.deepEqual(await saved(page), start, "nothing changes while it asks");
    await page.locator("#nl-clarify-choices button", { hasText: "Mei" }).click();
    await page.waitForFunction(() => document.getElementById("nl-clarify").hidden);
    const w = await saved(page);
    assert.ok(route(w, "person-2").length >= 2);
    assert.equal(route(w, "person-1").length, 0);
    await undo(page);
    assert.deepEqual(await saved(page), start);
    assert.equal((await modelCalls(page)).length, 0);
  } },
  { name: "follow her: after the run, a medium camera that travels with the person just spoken about", async run({ page, assert }) {
    await say(page, "Along runs to the cave mouth");
    const moved = await saved(page);
    await say(page, "follow her with a medium shot");
    const w = await saved(page), [c] = cameras(w);
    assert.equal(c.focalLength, 35); assert.equal(c.rig.follow, "person-1"); assert.equal(c.rig.size, "medium");
    assert.ok(rigPose(c, w, 3).position[0] - rigPose(c, w, 0).position[0] > 8, "the camera travels");
    await undo(page);
    assert.deepEqual(await saved(page), moved);
    await undo(page);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "the Director box in the Shoot group works too: a close-up, then its reverse", async run({ page, assert }) {
    await reveal(page, "#director-input");
    await page.fill("#director-input", "give me a medium close-up of Along"); await page.click("#director-go");
    await page.waitForFunction(() => /Undo reverses it/.test(document.getElementById("director-status").textContent));
    await page.fill("#director-input", "reverse shot of camera 1"); await page.click("#director-go");
    await page.waitForFunction(() => /same side of the line/.test(document.getElementById("director-status").textContent));
    const [a, b] = cameras(await saved(page)).map((c) => c.keyframes[0]);
    assert.ok(Math.abs(a.position[0] + b.position[0] - 2 * -5.25) < 0.002 && Math.abs(a.position[2] - b.position[2]) < 0.002);
    await page.fill("#director-input", "Zed walks to the tree"); await page.click("#director-go");
    await page.waitForSelector("#director-ask:not([hidden])");
    assert.equal(await page.evaluate(() => document.getElementById("nl-clarify").hidden), true, "asked in the box it was typed in");
    await page.screenshot({ path: path.join(OUT, "director-panel-question.png") });
    await page.locator("#director-choices button", { hasText: "Mei" }).click();
    await page.waitForFunction(() => document.getElementById("director-ask").hidden);
    await undo(page); await undo(page); await undo(page);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "a written action for a person, typed as words, lands in their row; one Undo", async run({ page, assert }) {
    await say(page, "Along waves from 1 to 3 seconds");
    const row = (await saved(page)).layers.events.items.find((i) => i.kind === "action_row");
    assert.deepEqual([row.cast, row.start, row.end, row.text], ["person-1", 1, 3, "waves"]);
    await undo(page);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "other sentences: the director's own prompt for movement it cannot read itself, the words box for building", async run({ page, assert }) {
    await say(page, "have Mei circle round by the tree");
    const [call] = await modelCalls(page);
    assert.equal(call.path, "/v1/chat");
    assert.ok(call.system.startsWith("You direct") && call.system.length <= 2000, String(call.system.length));
    for (const bit of ['person-1 "Along" "hunter"', 'person-2 "Mei"', 'cave-1 "cave"', "tree-1"]) assert.ok(call.system.includes(bit), bit);
    assert.ok(route(await saved(page), "person-2").length >= 3);
    await undo(page);
    await say(page, "add a lighthouse", /^Done: 1 change/);
    const calls = await modelCalls(page);
    assert.equal(calls.length, 2);
    assert.ok(!calls[1].system.startsWith("You direct"), "a build request keeps the words prompt");
    await undo(page);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "the recorded clip follows the director's cameras", async run({ page, assert }) {
    await say(page, "give me three shots of the two of them talking");
    const w = await saved(page), list = cameras(w);
    const downloads = [];
    page.on("download", (d) => downloads.push(d));
    await reveal(page, "#record");
    await page.click("#record");
    await page.waitForFunction(() => document.documentElement.dataset.recorded || /Recording stopped|cannot write any video/.test(document.getElementById("record-status").textContent), null, { timeout: 280000 });
    const info = JSON.parse(await page.evaluate(() => document.documentElement.dataset.recorded));
    assert.equal(info.frames, 96); assert.ok(info.clipBytes > 1000);
    await new Promise((r) => setTimeout(r, 1500));
    const file = path.join(OUT, "director-path.json");
    await downloads.find((d) => d.suggestedFilename() === "Camera path.json").saveAs(file);
    const frames = JSON.parse(fs.readFileSync(file, "utf8")).frames;
    assert.equal(frames.length, 96);
    for (const [k, frame] of [[0, 0], [1, 40], [2, 80]]) {
      const want = list[k].keyframes[0].position;
      const got = frames[frame].position;
      assert.ok(want.every((v, i) => Math.abs(v - got[i]) < 0.01), `frame ${frame} is filmed from camera ${k + 1}: ${got} against ${want}`);
    }
  } },
  { name: "the Director box fits at 1366x768 and at 390x844", async run({ page, assert }) {
    for (const [width, height] of [[1366, 768], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await reveal(page, "#director-input");
      await page.locator("#director-panel").scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(OUT, `director-${width}.png`) });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll");
      const wide = await page.evaluate(() => { const p = document.getElementById("director-panel").getBoundingClientRect(); return [...document.querySelectorAll("#director-panel button, #director-panel input")].filter((n) => n.offsetParent).every((n) => { const r = n.getBoundingClientRect(); return r.left >= p.left - 1 && r.right <= p.right + 1; }); });
      assert.ok(wide, `controls stay inside the panel at ${width}`);
    }
  } },
];
await main(steps, { path: worldToFragment(world), initScript: fakeInit, screenshot: "director.png", timeout: 30000 });
