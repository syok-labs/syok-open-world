// e2e for the Look's surfaces (software GL, so the level is forced and the world is tiny): patterns, soft edges, see-through glass, glow at night with
// a small real light, rain on a patterned ground thing; picking and the material picker still work with one Undo; the recorder gives the same clip
// twice; 'plain' is the old drawing. It proves what is drawn and that it repeats, NOT how fast it is on a graphics chip.
import path from "node:path";
import { runPage, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";

const make = (hour, weather = "clear") => applyOperations(createWorld("Surfaces"), [
  { op: "add_item", layer: "build", id: "shelter", kind: "bus_stop", position: [0, 0, 0] },
  { op: "add_item", layer: "build", id: "crates", kind: "crate_stack", position: [0.3, 0, -2.2] },
  { op: "add_item", layer: "build", id: "lamp", kind: "lamp_post", position: [3.4, 0, 0.5] },
  { op: "add_item", layer: "ground", id: "stone", kind: "rock", position: [-3.5, 0, 0], params: { radius: 1 } },
  { op: "add_camera", id: "cam-1", name: "Camera 1", focalLength: 35 },
  { op: "add_keyframe", camera: "cam-1", t: 0, position: [3, 2.5, 8], target: [0.5, 1.5, 0] },
  { op: "set_cut_list", cuts: [{ camera: "cam-1", start: 0, end: 0.25 }], duration: 0.25 },
  { op: "set_sky", hour, weather },
]);
const day = worldToFragment(make(11)), night = worldToFragment(make(21)), rain = worldToFragment(make(11, "rain"));
const outside = [];
const watch = async (page, srv) => { page.on("request", (r) => { if (!r.url().startsWith(new URL(srv.url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); }); };
const ready = async (page) => {
  await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.shapes > 0 && document.querySelector("#viewport canvas")?.dataset.draws > 2);
  await page.waitForTimeout(800);
};
let visit = 0;
const open = async (page, url, query, hash) => { await page.goto(`${url}?${query}&visit=${++visit}${hash}`, { waitUntil: "load" }); await ready(page); };
const picture = (page) => page.locator("#viewport canvas").screenshot();
const things = (page) => page.evaluate(() => window.SyokOpenWorldFinishTest.objects().map((o) => o.userData.lampRig
  ? { rig: o.userData.lampRig, on: o.children.filter((l) => l.visible).length }
  : { id: o.userData.id, pattern: o.material.userData.surface?.pattern ?? null, vertices: o.geometry.attributes.position.count, see: !!o.material.transparent || o.material.transmission > 0, colour: o.material.color.getHexString(), glow: o.material.emissive?.getHex() ? o.material.emissiveIntensity : 0, key: o.material.customProgramCacheKey() }));
const of = (list, id) => list.filter((o) => o.id === id);
const clickOn = async (page, id) => {
  const [x, y] = await page.evaluate((i) => { const h = window.SyokOpenWorldFinishTest; return h.screenOf(h.objects().find((o) => o.userData.id === i)); }, id);
  await page.mouse.click(x, y);
  await page.waitForFunction((i) => document.getElementById("selection").textContent.includes(i), id);
};
// records the shoot and returns a fingerprint of every frame handed to the video encoder (the drawn pixels; the encoder's own bytes are not the point)
async function record(page) {
  await page.evaluate(() => {
    delete document.documentElement.dataset.recorded; window.__frames = [];
    if (!window.__wrapped) {
      window.__wrapped = true;
      const encode = VideoEncoder.prototype.encode;
      VideoEncoder.prototype.encode = function (frame, options) {
        const bytes = new Uint8Array(frame.allocationSize());
        window.__frames.push(frame.copyTo(bytes).then(() => crypto.subtle.digest("SHA-256", bytes)).then((h) => Array.from(new Uint8Array(h)).join(".")));
        return encode.call(this, frame, options);
      };
    }
    document.getElementById("record").click();
  });
  await page.waitForFunction(() => !!document.documentElement.dataset.recorded || /stopped|cannot/i.test(document.getElementById("record-status").textContent), null, { timeout: 180000 });
  return page.evaluate(async () => ({ made: JSON.parse(document.documentElement.dataset.recorded).frames, frames: await Promise.all(window.__frames) }));
}
let plain;

const steps = [
  { name: "plain draws the old shapes: no pattern, nothing see-through, no extra light", async run({ page, assert, url }) {
    await page.setViewportSize({ width: 900, height: 600 });
    await open(page, url, "finish=plain&finish-test=1", day);
    const list = await things(page);
    assert.ok(list.every((o) => !o.rig && o.pattern === null && !o.see), JSON.stringify(list));
    plain = await picture(page);
    await page.screenshot({ path: path.join(OUT, "surfaces-plain.png") });
  } },
  { name: "good draws patterns, soft edges and see-through glass, and the picture changes", async run({ page, assert, url }) {
    await open(page, url, "finish=good&finish-test=1", day);
    const list = await things(page), shelter = of(list, "shelter");
    assert.equal(shelter.filter((o) => o.see).length, 1, "the back of the shelter is the one see-through part");
    assert.ok(shelter.some((o) => o.pattern === "wood") && shelter.some((o) => o.pattern === "metal"), JSON.stringify(shelter));
    assert.ok(of(list, "crates").some((o) => o.vertices > 90), "soft edges");
    assert.ok(!(await picture(page)).equals(plain), "the picture changed");
    await page.screenshot({ path: path.join(OUT, "surfaces-good.png") });
  } },
  { name: "best draws thick glass without an error", async run({ page, assert, url }) {
    await open(page, url, "finish=best&finish-test=1", day);
    assert.equal(of(await things(page), "shelter").filter((o) => o.see).length, 1);
    await page.screenshot({ path: path.join(OUT, "surfaces-best.png") });
  } },
  { name: "by day the lamp is off; after dark it glows and one small light lights the ground", async run({ page, assert, url }) {
    await open(page, url, "finish=good&finish-test=1", day);
    let list = await things(page);
    assert.deepEqual(list.filter((o) => o.rig), [{ rig: 1, on: 0 }]);
    assert.ok(Math.max(...of(list, "lamp").map((o) => o.glow)) < 0.3);
    await open(page, url, "finish=good&finish-test=1", night);
    list = await things(page);
    assert.deepEqual(list.filter((o) => o.rig), [{ rig: 1, on: 1 }]);
    assert.ok(Math.max(...of(list, "lamp").map((o) => o.glow)) > 2);
    await page.screenshot({ path: path.join(OUT, "surfaces-night.png") });
  } },
  { name: "in rain a patterned thing on the ground keeps its pattern and is wet as well", async run({ page, assert, url }) {
    await open(page, url, "finish=good&finish-test=1", rain);
    await page.waitForTimeout(1200);
    assert.ok(of(await things(page), "stone").every((o) => o.key === "weather-ground|syok-surface"), JSON.stringify(of(await things(page), "stone")));
    await page.screenshot({ path: path.join(OUT, "surfaces-rain.png") });
  } },
  { name: "a click selects a patterned thing; the material box changes it; one Undo takes it back", async run({ page, assert, url }) {
    await open(page, url, "finish=good&finish-test=1", day);
    await clickOn(page, "stone");
    assert.ok(of(await things(page), "stone").every((o) => o.colour === "ff2d55" && o.pattern === null), "the selected thing is marked");
    await page.selectOption("#object-material", "brick");
    await page.click("#undo");
    assert.equal(await page.inputValue("#object-material"), "");
    await page.click("#redo");
    assert.equal(await page.inputValue("#object-material"), "brick");
  } },
  { name: "a picked material is drawn with its own pattern", async run({ page, assert, url }) {
    const brick = worldToFragment(applyOperations(make(11), [{ op: "set_material", layer: "build", id: "crates", material: "brick" }], { internal: true }));
    await open(page, url, "finish=good&finish-test=1", brick);
    assert.ok(of(await things(page), "crates").every((o) => o.pattern === "brick"));
  } },
  { name: "a recording draws the same frames twice", async run({ page, assert, url }) {
    await open(page, url, "finish=good&finish-test=1", night);
    await page.evaluate(() => window.SyokOpenWorldFinishTest.recordAt("good"));
    const a = await record(page), b = await record(page);
    assert.equal(a.frames.length, a.made * 2, "a colour frame and a depth frame for every frame");
    assert.deepEqual(b.frames, a.frames);
  } },
  { name: "a narrow screen has no sideways scroll", async run({ page, assert, url }) {
    await page.setViewportSize({ width: 390, height: 800 });
    await open(page, url, "finish=good", day);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.screenshot({ path: path.join(OUT, "surfaces-390.png") });
  } },
  { name: "nothing left this site", async run({ assert }) { assert.deepEqual(outside, []); } },
];

// software drawing of the Look is slow, above all while one page replaces another, so each wait may take longer than in the other files
const r = await runPage(steps, { path: day, screenshot: "surfaces.png", timeout: 90000, beforeGoto: watch });
process.exit(r.ok ? 0 : 1);
