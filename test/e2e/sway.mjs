// e2e for Sway: loose parts lag behind and settle. An animal walking a route drags its tail, Off holds it rigid, the slider is one Undo step, a
// sentence changes it with no model call, an imported model with a piece named "Tail" swings, the recording is the preview, a flag follows the
// wind, nothing spills sideways on a phone, and nothing leaves this site.
import fs from "node:fs"; import path from "node:path";
import { runPage, reveal, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { parseGlb, writeGlb } from "../../src/glbimport.mjs";
import { addWaypointOps, setSpeedOps } from "../../src/editor/shoot-panel.mjs";
import { worldToFragment } from "../../src/share.mjs";
import { texturedGlb } from "../helpers/textured-glb.mjs";

let world = applyOperations(createWorld("Sway"), [
  { op: "add_cast", id: "dog-1", kind: "animal_dog", name: "Rex", position: [-2, 0, 0] },
  { op: "add_cast", id: "person-1", kind: "person", name: "Mei", position: [-2, 0, 3] },
  { op: "add_item", layer: "build", id: "flag-1", kind: "flag", position: [-4, 0, -2] },
  { op: "add_camera", id: "cam-1", name: "Camera 1", focalLength: 35 },
  { op: "add_keyframe", camera: "cam-1", t: 0, position: [1, 2.5, 8], target: [0, 0.8, 1] },
  { op: "set_cut_list", cuts: [{ camera: "cam-1", start: 0, end: 3 }], duration: 3 },   // a short clip, so the recording is quick
]);
for (const [id, z] of [["dog-1", 0], ["person-1", 3]]) {
  for (const x of [-2, 2]) world = applyOperations(world, addWaypointOps(world, id, [x, z]), { internal: true });
  world = applyOperations(world, setSpeedOps(world, id, 4), { internal: true });   // 4 m in one second, then it stands
}

// a small model made here: a textured box with a thin box standing up out of it, named "Tail"
const { json, bin } = parseGlb(texturedGlb());
json.nodes = [{ name: "crate", mesh: 0, children: [1] }, { name: "Tail", mesh: 0, translation: [0, 1.5, 0], scale: [0.2, 1, 0.2] }];
fs.mkdirSync(OUT, { recursive: true });
const TAILED = path.join(OUT, "tailed.glb");
fs.writeFileSync(TAILED, writeGlb(json, bin));

// a signed-in bridge that only counts: nothing in this file may ask a model
const fakeInit = () => {
  window.__calls = 0;
  const fake = { signedIn: () => true, isPaid: () => true, signInUrl: () => "/app/", ready: async () => {}, account: () => null, api: async () => { window.__calls++; return { text: "[]" }; } };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};

async function saved(page) {
  await page.evaluate(() => { document.getElementById("status").textContent = ""; document.getElementById("save").click(); });
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  return page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
}
const member = (w, id) => w.layers.cast.items.find((i) => i.id === id);
const undo = (page) => page.evaluate(() => document.getElementById("undo").click());
// move the preview to a moment and read how far (degrees) each loose part is turned there
const at = (page, t) => page.evaluate((v) => {
  const s = document.getElementById("shoot-scrub"); s.value = String(v); s.dispatchEvent(new Event("input", { bubbles: true }));
  return { cast: JSON.parse(document.getElementById("shoot-panel").dataset.sway).items, models: JSON.parse(document.getElementById("glbimport-panel").dataset.sway || "null")?.items ?? {} };
}, t);
const most = (parts) => Math.max(0, ...Object.values(parts ?? {}).flat());
const say = async (page, sentence, want) => {
  await page.evaluate(() => { document.getElementById("nl-status").textContent = ""; });
  await page.fill("#nl-input", sentence); await page.press("#nl-input", "Enter");
  await page.waitForFunction((s) => new RegExp(s).test(document.getElementById("nl-status").textContent), want.source, { timeout: 60000 });
  return page.evaluate(() => document.getElementById("nl-status").textContent);
};
async function pick(page, layer, id) {
  // on a narrow screen an open Inspector sits over the Outline, so it is closed first, as a person would
  if (await page.locator("#toggle-inspector").getAttribute("aria-pressed") === "true") await page.click("#toggle-inspector");
  if (await page.locator("#toggle-outline").getAttribute("aria-pressed") !== "true") await page.click("#toggle-outline");
  await page.click(`#outline-list button[data-layer="${layer}"][data-id="${id}"]`);
  if (await page.locator("#toggle-inspector").getAttribute("aria-pressed") !== "true") await page.click("#toggle-inspector");
  await page.waitForSelector("#insp-sway", { state: "visible" });
}

const open = { path: worldToFragment(world), initScript: fakeInit, timeout: 30000 };
const outside = [];
const watch = async (page, srv) => { page.on("request", (r) => { if (!r.url().startsWith(new URL(srv.url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); }); };
let start, moving;

const steps = [
  { name: "with no setting at all, a walking dog's tail lags behind and settles after the dog stops; the same moment reads the same twice", async run({ page, assert }) {
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    start = await saved(page);
    assert.equal(member(start, "dog-1").sway, undefined, "nothing is stored for the usual setting");
    assert.equal(most((await at(page, 0)).cast["dog-1"]), 0, "at rest at the start");
    moving = {};
    for (const t of [0.25, 0.5, 1, 1.25]) moving[t] = (await at(page, t)).cast["dog-1"];
    const swung = Math.max(...Object.values(moving).map((p) => most({ tail: p.tail })));
    assert.ok(swung > 5, `the tail trails behind: ${JSON.stringify(moving)}`);
    await page.screenshot({ path: path.join(OUT, "sway-moving.png") });
    const settled = (await at(page, 2.9)).cast["dog-1"];
    assert.ok(most(settled) < 1.5, `and settles: ${JSON.stringify(settled)}`);
    await page.screenshot({ path: path.join(OUT, "sway-settled.png") });
    assert.deepEqual((await at(page, 0.5)).cast["dog-1"], moving[0.5], "going back gives the same pose");
    assert.deepEqual(await saved(page), start, "looking changes nothing");
  } },
  { name: "an imported model with a piece named Tail swings when it walks in a person's place", async run({ page, assert }) {
    await reveal(page, "#glbimport-add");
    await page.setInputFiles("#glbimport-file", TAILED);
    await page.waitForFunction(() => /Placed tailed\.glb/.test(document.getElementById("glbimport-status").textContent), null, { timeout: 60000 });
    await reveal(page, "#glbimport-stand");
    await page.selectOption("#glbimport-stand", "person-1");
    await page.waitForFunction(() => /stands in for/.test(document.getElementById("glbimport-status").textContent));
    const early = (await at(page, 0.5)).models, late = (await at(page, 2.9)).models;
    const [name] = Object.keys(early);
    assert.ok(name && early[name].Tail?.[0] > 5, `the Tail piece trails: ${JSON.stringify(early)}`);
    assert.ok(late[name].Tail[0] < 1.5, `and settles: ${JSON.stringify(late)}`);
    await at(page, 0.5);
    await page.screenshot({ path: path.join(OUT, "sway-model-moving.png") });
    start = await saved(page);
  } },
  { name: "the recording draws the very same poses as the preview", async run({ page, assert }) {
    const times = [0, 0.5, 1, 1.5], want = {};
    for (const t of times) want[t] = await at(page, t);
    await at(page, 0);
    await reveal(page, "#record");
    await page.click("#record");
    await page.waitForFunction(() => document.documentElement.dataset.recorded || /Recording stopped|cannot write any video/.test(document.getElementById("record-status").textContent), null, { timeout: 280000 });
    assert.equal(JSON.parse(await page.evaluate(() => document.documentElement.dataset.recorded)).frames, 72);
    const got = await page.evaluate(() => ({ cast: JSON.parse(document.getElementById("shoot-panel").dataset.swayRender), models: JSON.parse(document.getElementById("glbimport-panel").dataset.swayRender) }));
    for (const t of times) {
      assert.deepEqual(got.cast[t], want[t].cast, `cast at ${t} s`);
      assert.deepEqual(got.models[t], want[t].models, `model at ${t} s`);
    }
    assert.deepEqual(await saved(page), start, "recording changes nothing");
  } },
  { name: "the Inspector's Sway slider: Off holds everything rigid, and one Undo brings the swing back", async run({ page, assert }) {
    await pick(page, "cast", "dog-1");
    assert.equal(await page.locator("#insp-sway").inputValue(), "5");
    assert.ok(await page.locator("#insp-sway").getAttribute("data-tip"));
    await page.fill("#insp-sway", "10");
    assert.equal(member(await saved(page), "dog-1").sway, 10);
    for (const t of [0.5, 1, 1.25]) assert.equal(most((await at(page, t)).cast["dog-1"]), 0, `rigid at ${t} s`);
    await undo(page);
    assert.deepEqual(await saved(page), start, "one Undo step");
    assert.ok(most((await at(page, 0.5)).cast["dog-1"]) > 0);
    assert.equal(await page.locator("#insp-sway").inputValue(), "5");
    await page.fill("#insp-sway", "2");
    assert.ok(most({ tail: (await at(page, 0.5)).cast["dog-1"].tail }) > 0);
    await undo(page);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "sentences change it, say so with 'Sway', and ask no model; one Undo each", async run({ page, assert }) {
    assert.match(await say(page, "make the tail stiffer", /Sway is now stiffer for Rex/), /Undo/);
    assert.equal(member(await saved(page), "dog-1").sway, 7);
    await undo(page);
    assert.deepEqual(await saved(page), start);
    await say(page, "turn off sway for Rex", /Sway turned off for Rex/);
    assert.equal(member(await saved(page), "dog-1").sway, 10);
    await undo(page);
    assert.deepEqual(await saved(page), start);
    assert.equal(await page.evaluate(() => window.__calls), 0);
  } },
  { name: "on a narrow phone the slider fits and nothing scrolls sideways", async run({ page, assert }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await pick(page, "cast", "dog-1");
    await page.locator("#insp-sway").scrollIntoViewIfNeeded();
    const box = await page.locator("#insp-sway").boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= 390), true);
    await page.locator("#insp-sway").focus(); await page.keyboard.press("ArrowRight");
    assert.equal(member(await saved(page), "dog-1").sway, 6, "the keyboard moves it too");
    await undo(page);
    await page.screenshot({ path: path.join(OUT, "sway-390.png") });
  } },
  { name: "nothing was asked of any other site, and no model was called", async run({ page, assert }) { assert.deepEqual(outside, []); assert.equal(await page.evaluate(() => window.__calls), 0); } },
];

// the same page with a wind blowing: the flag turns to stream away from it and keeps flapping
const windy = [
  { name: "a flag follows the weather's wind, the same at the same moment, and stands as built again without it", async run({ page, assert }) {
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    const flag = async (t) => { await at(page, t); return page.evaluate(() => JSON.parse(document.documentElement.dataset.wind || "null")); };
    const a = await flag(0.5), b = await flag(0.75);
    assert.equal(a?.id, "flag-1");
    assert.notDeepEqual(a.turn, b.turn, "it flaps");
    assert.deepEqual(await flag(0.5), a);
    assert.equal(await page.evaluate(() => window.__calls), 0);
    assert.deepEqual(outside, []);
  } },
];
const gale = applyOperations(world, [{ op: "set_sky", wind: -0.8 }]);

const first = await runPage(steps, { ...open, screenshot: "sway.png", beforeGoto: watch });
const second = await runPage(windy, { ...open, path: worldToFragment(gale), screenshot: "sway-wind.png", beforeGoto: watch });
process.exit(first.ok && second.ok ? 0 : 1);
