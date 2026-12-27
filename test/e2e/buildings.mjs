// e2e for the Look's buildings and street things (src/richbuildings.mjs), on a tiny world in the real page: at "plain" nothing changes;
// at "good" the house, the lamp and the bridge are drawn piece by piece; a click still selects, a move is one Undo step, a recording
// draws the same moment the same way twice, "plain" brings the old picture back, a phone has no sideways scroll, nothing leaves the site.
import path from "node:path";
import { writeFileSync } from "node:fs";
import { runPage, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";

const world = applyOperations(createWorld("Buildings"), [
  { op: "add_item", layer: "build", id: "house-1", kind: "house", position: [0, 0, -3] },
  { op: "add_item", layer: "build", id: "lamp-1", kind: "lamp_post", position: [6, 0, 2] },
  { op: "add_item", layer: "build", id: "bridge-1", kind: "bridge", position: [0, 0, 5], params: { length: 10, width: 3, height: 1 } },
  { op: "add_camera", id: "cam-1", name: "Camera 1", focalLength: 35 },
  { op: "add_keyframe", camera: "cam-1", t: 0, position: [9, 6, 16], target: [0, 1.5, 0] },
  { op: "set_cut_list", cuts: [{ camera: "cam-1", start: 0, end: 0.5 }], duration: 0.5 },   // a very short clip
]);
const hash = worldToFragment(world), size = { width: 1100, height: 720 };
const outside = [];
// keeps every picture the recorder hands to the video encoder
const watch = async (page, srv) => {
  page.on("request", (r) => { if (!r.url().startsWith(new URL(srv.url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); });
  await page.addInitScript(() => {
    window.__frames = [];
    const Real = window.VideoFrame;
    if (Real) window.VideoFrame = class extends Real { constructor(source, init) { super(source, init); if (source instanceof HTMLCanvasElement) window.__frames.push(source.toDataURL()); } };
  });
};
const ready = async (page) => {
  await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.shapes > 0 && document.querySelector("#viewport canvas")?.dataset.draws > 2);
  await page.waitForTimeout(800);
};
// the 3D picture alone, without the buttons and words that lie over it (Chrome draws their text a shade differently now and then)
async function picture(page) {
  const style = await page.addStyleTag({ content: "* { visibility: hidden !important; } #viewport canvas { visibility: visible !important; }" });
  await page.waitForTimeout(300);
  const png = await page.locator("#viewport canvas").screenshot();
  await style.evaluate((n) => n.remove());
  return png;
}
const drawn = (page) => page.evaluate(() => {
  const out = {};
  for (const o of window.SyokOpenWorldFinishTest.objects().filter((x) => x.geometry)) {   // a lamp can also add its small light, which is no shape
    const e = (out[o.userData.id] ??= { rich: 0, plain: 0, triangles: 0 });
    e[o.userData.rich ? "rich" : "plain"]++;
    e.triangles += ((o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1);
  }
  return out;
});
async function record(page) {
  await page.evaluate(() => { delete document.documentElement.dataset.recorded; window.__frames = []; document.getElementById("record").click(); });
  await page.waitForFunction(() => !!document.documentElement.dataset.recorded || /stopped|cannot/i.test(document.getElementById("record-status").textContent), null, { timeout: 180000 });
  return page.evaluate(() => ({ made: JSON.parse(document.documentElement.dataset.recorded), pictures: window.__frames }));
}
const open = async (page, url, query) => { await page.goto(`${url}?${query}${hash}`, { waitUntil: "load" }); await ready(page); };
let plain;

const steps = [
  { name: "at level plain the three things are their plain parts", async run({ page, assert, url }) {
    await page.setViewportSize(size);
    await open(page, url, "finish=plain&finish-test=1");
    const d = await drawn(page);
    assert.deepEqual(Object.values(d).map((e) => e.rich), [0, 0, 0]);
    assert.equal(d["house-1"].plain, 5);
    plain = await picture(page);
    await page.screenshot({ path: path.join(OUT, "buildings-plain.png") });
  } },
  { name: "at level good each is built piece by piece, within its triangle cap, and the picture changes", async run({ page, assert, url }) {
    await open(page, url, "finish=good&finish-test=1");
    const d = await drawn(page);
    for (const [id, e] of Object.entries(d)) assert.ok(e.rich >= 3 && e.plain === 0, `${id}: ${JSON.stringify(e)}`);
    assert.ok(d["house-1"].triangles > 800 && d["house-1"].triangles <= 3000, `house ${d["house-1"].triangles}`);
    assert.ok(d["bridge-1"].triangles > 800 && d["bridge-1"].triangles <= 4500, `bridge ${d["bridge-1"].triangles}`);
    assert.ok(d["lamp-1"].triangles > 200, `lamp ${d["lamp-1"].triangles}`);
    assert.ok(!(await picture(page)).equals(plain), "the picture did not change");
    await page.screenshot({ path: path.join(OUT, "buildings-good.png") });
  } },
  { name: "a click on a detailed shape selects its item, a move is one Undo step", async run({ page, assert }) {
    const [x, y] = await page.evaluate(() => {
      const t = window.SyokOpenWorldFinishTest, walls = t.objects().find((o) => o.userData.id === "house-1" && !o.isInstancedMesh);
      return t.screenOf(walls);
    });
    await page.mouse.click(x, y);
    await page.waitForFunction(() => /house-1/.test(document.getElementById("selection").textContent));
    const where = () => page.evaluate(() => window.SyokOpenWorldFinishTest.objects().filter((o) => o.userData.id === "house-1").map((o) => o.position.toArray()));
    const at = await where();
    await page.evaluate(() => document.querySelector('[data-move="1,0"]').click());
    assert.notDeepEqual(await where(), at);
    await page.evaluate(() => document.getElementById("undo").click());
    assert.deepEqual(await where(), at);
  } },
  { name: "a recording draws the same moment the same way twice", async run({ page, assert, url }) {
    await open(page, url, "finish=good&finish-test=1&again=1");
    const first = await record(page), second = await record(page);
    assert.ok(first.pictures.length >= first.made.frames, `pictures seen: ${first.pictures.length}`);
    assert.deepEqual(second.pictures, first.pictures, "the same clip twice");
  } },
  { name: "back to plain is the old picture, pixel for pixel", async run({ page, assert, url }) {
    await open(page, url, "finish=plain&finish-test=1&again=2");
    assert.ok((await picture(page)).equals(plain), "plain looks different");
  } },
  { name: "a phone has no sideways scroll", async run({ page, assert, url }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, url, "finish=good&again=3");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390));
    await page.screenshot({ path: path.join(OUT, "buildings-390.png") });
  } },
  { name: "a flag flies in the wind: two moments of a recording differ, a second recording is the same, and with no wind it stands still", async run({ page, assert, url }) {
    await page.setViewportSize(size);
    const flagWorld = (wind) => worldToFragment(applyOperations(createWorld("Flag"), [
      { op: "add_item", layer: "build", id: "flag-1", kind: "flag", position: [0, 0, 0], params: { poleHeight: 6, flagWidth: 2.4 } },
      { op: "add_camera", id: "cam-1", name: "Camera 1", focalLength: 35 },
      { op: "add_keyframe", camera: "cam-1", t: 0, position: [1.2, 4.8, 7], target: [1.2, 4.8, 0] },
      { op: "set_cut_list", cuts: [{ camera: "cam-1", start: 0, end: 1 }], duration: 1 },
      { op: "set_sky", wind },
    ]));
    await page.goto(`${url}?finish=good&finish-test=1&again=wind${flagWorld(0.8)}`, { waitUntil: "load" });
    await ready(page);
    const one = await record(page), two = await record(page);
    const shown = (r) => r.pictures.slice(0, r.made.frames);   // the recorder hands over the film first, then the depth clip
    assert.ok(new Set(shown(one)).size > one.made.frames / 2, "the flag did not move from frame to frame");
    assert.deepEqual(two.pictures, one.pictures);
    for (const [name, frame] of [["a", 0], ["b", Math.floor(one.made.frames / 3)]]) writeFileSync(path.join(OUT, `buildings-flag-${name}.png`), Buffer.from(one.pictures[frame].split(",")[1], "base64"));
    await page.goto(`${url}?finish=good&finish-test=1&again=calm${flagWorld(0)}`, { waitUntil: "load" });
    await ready(page);
    const calm = await record(page);
    assert.equal(new Set(shown(calm)).size, 1, "with no wind every frame is the same");
  } },
  { name: "nothing left this site", async run({ assert }) { assert.deepEqual(outside, []); } },
];

const r = await runPage(steps, { path: hash, screenshot: "buildings.png", timeout: 60000, beforeGoto: watch });
process.exit(r.ok ? 0 : 1);
