// e2e for the Look's water: a pond and a fountain are drawn as water at a forced level and as the old flat blue at "plain"; the same
// time gives the same recorded frames twice and another time another picture; rain does not strip the water; the sea takes its bed from
// the ground; click still selects and Undo is one step; narrow window has no sideways scroll; nothing leaves the site.
import path from "node:path";
import { runPage, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";

const things = [
  { op: "add_item", layer: "ground", id: "pond-1", kind: "pond", position: [0, 0, 0], params: { radius: 4 } },
  { op: "add_item", layer: "build", id: "fountain-1", kind: "fountain", position: [8, 0, -2], params: { radius: 1.5 } },
  { op: "add_camera", id: "cam-1", name: "Camera 1", focalLength: 35 },
  { op: "add_keyframe", camera: "cam-1", t: 0, position: [2, 6, 12], target: [1, 0, 0] },
  { op: "set_cut_list", cuts: [{ camera: "cam-1", start: 0, end: 0.25 }], duration: 0.25 },   // a very short clip
];
const world = applyOperations(createWorld("Water"), things);
const rainy = { ...world, sky: { hour: 12, weather: "rain", amount: 1 } };
const plainLook = { ...world, finish: { style: "plain" } };
const sea = applyOperations(createWorld("Sea"), [
  { op: "terrain_create", size: 33, cell: 2, amplitude: 0 },
  { op: "add_item", layer: "ground", id: "sea-1", kind: "sea_water", position: [32, -0.3, 32], params: { width: 20, depth: 20 } },
]);
const ground = sea.layers.ground.items.find((i) => i.kind === "heightgrid");
for (let k = 10; k <= 22; k++) for (let i = 10; i <= 22; i++) ground.heights[k * 33 + i] = -2;   // a real hollow under the middle of the sea

const size = { width: 900, height: 600 };
const outside = [];
const watch = async (page, srv) => { page.on("request", (r) => { if (!r.url().startsWith(new URL(srv.url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); }); };
const ready = async (page) => {
  await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.shapes > 0 && document.querySelector("#viewport canvas")?.dataset.draws > 2);
  await page.waitForTimeout(800);
};
let visit = 0;
const open = async (page, url, w, level) => {
  await page.goto(`${url}?${level ? `finish=${level}&` : ""}finish-test=1&visit=${++visit}${worldToFragment(w)}`, { waitUntil: "load" });
  await ready(page);
};
const picture = (page) => page.locator("#viewport canvas").screenshot();
const rich = (page) => page.evaluate(() => window.SyokOpenWorldFinishTest.objects().filter((o) => o.userData.rich)
  .map((o) => ({ id: o.userData.id, program: o.material.customProgramCacheKey?.() ?? "", light: !!o.userData.finishOnly })));
const waterKeys = async (page) => [...new Set((await rich(page)).map((o) => o.program).filter((k) => k.startsWith("water-")))].sort();
// every frame the recorder encodes, as pictures
async function record(page) {
  await page.evaluate(() => {
    window.__frames = [];
    if (!window.__wrapped) {
      const Frame = window.VideoFrame;
      window.VideoFrame = class extends Frame { constructor(source, init) { if (source.toDataURL) window.__frames.push(source.toDataURL()); super(source, init); } };
      window.__wrapped = true;
    }
    delete document.documentElement.dataset.recorded; document.getElementById("record").click();
  });
  await page.waitForFunction(() => !!document.documentElement.dataset.recorded || /stopped|cannot/i.test(document.getElementById("record-status").textContent), null, { timeout: 240000 });
  const made = await page.evaluate(() => JSON.parse(document.documentElement.dataset.recorded));
  return { made, frames: await page.evaluate(() => window.__frames) };
}
let flat;

const steps = [
  { name: "at plain the water is the old flat shape", async run({ page, assert, url }) {
    await page.setViewportSize(size);
    await open(page, url, world);
    assert.deepEqual(await rich(page), []);
    flat = await picture(page);
    await page.screenshot({ path: path.join(OUT, "water-plain.png") });
  } },
  { name: "a world saved with the plain look gives the old picture even when a level is forced", async run({ page, assert, url }) {
    await open(page, url, plainLook, "good");
    assert.deepEqual(await rich(page), []);
    assert.ok((await picture(page)).equals(flat), "the picture changed");
  } },
  { name: "at good the pond and the fountain are water, and a click selects the pond", async run({ page, assert, url }) {
    await open(page, url, world, "good");
    assert.deepEqual(await waterKeys(page), ["water-fountain-good", "water-jet-good", "water-pond-good"]);
    assert.ok(!(await rich(page)).some((o) => o.light));
    assert.ok(!(await picture(page)).equals(flat));
    await page.screenshot({ path: path.join(OUT, "water-good.png") });
    const [x, y] = await page.evaluate(() => window.SyokOpenWorldFinishTest.screenOf(window.SyokOpenWorldFinishTest.objects().find((o) => o.userData.id === "pond-1")));
    await page.mouse.click(x, y);
    await page.waitForFunction(() => /pond-1/.test(document.getElementById("selection").textContent));
    const where = () => page.evaluate(() => window.SyokOpenWorldFinishTest.objects().find((o) => o.userData.id === "pond-1").position.toArray());
    const at = await where();
    await page.evaluate(() => document.querySelector('[data-move="1,0"]').click());
    assert.notDeepEqual(await where(), at);
    await page.evaluate(() => document.getElementById("undo").click());
    assert.deepEqual(await where(), at);
  } },
  { name: "two recordings give the same frames, and the water moves between frames", async run({ page, assert, url }) {
    await open(page, url, world, "good");
    const one = await record(page), two = await record(page);
    assert.ok(one.frames.length >= one.made.frames && one.made.frames > 2, `${one.frames.length} pictures, ${one.made.frames} frames`);
    assert.equal(one.frames.length, two.frames.length);
    one.frames.forEach((f, i) => assert.ok(f === two.frames[i], `frame ${i} differs between the two recordings`));
    assert.notEqual(one.frames[0], one.frames[one.made.frames - 1], "nothing moved");
  } },
  { name: "best adds the light on the fountain's pillar, marked as light only", async run({ page, assert, url }) {
    await open(page, url, world, "best");
    assert.deepEqual((await rich(page)).filter((o) => o.light).map((o) => o.id), ["fountain-1"]);
    await page.screenshot({ path: path.join(OUT, "water-best.png") });
  } },
  { name: "rain leaves the water as water and puts rings on it", async run({ page, assert, url }) {
    await open(page, url, rainy, "good");
    assert.deepEqual(await waterKeys(page), ["water-fountain-good", "water-jet-good", "water-pond-good"]);
    const rain = await page.evaluate(() => window.SyokOpenWorldFinishTest.objects().find((o) => o.userData.id === "pond-1" && o.material.userData.water).material.userData.water);
    assert.equal(rain.uRain.value, 1);
    assert.equal(rain.uLight.value, 0, "no dancing light under cloud");
    await page.screenshot({ path: path.join(OUT, "water-rain.png") });
  } },
  { name: "the sea takes its bed from the ground under it", async run({ page, assert, url }) {
    await open(page, url, sea, "good");
    await page.waitForFunction(() => window.SyokOpenWorldFinishTest.objects().find((o) => o.userData.id === "sea-1")?.material.userData.water.uHasBed.value === 1);
    await page.screenshot({ path: path.join(OUT, "water-sea.png") });
  } },
  { name: "390 wide has no sideways scroll", async run({ page, assert, url }) {
    await page.setViewportSize({ width: 390, height: 780 });
    await open(page, url, world, "good");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "sideways scroll");
    await page.screenshot({ path: path.join(OUT, "water-390.png") });
  } },
  { name: "nothing left this site", async run({ assert }) { assert.deepEqual(outside, []); } },
];

const r = await runPage(steps, { path: worldToFragment(world), screenshot: "water.png", timeout: 60000, beforeGoto: watch });
process.exit(r.ok ? 0 : 1);
