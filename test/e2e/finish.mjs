// e2e for the Look's seam: on the test machine (a software renderer) the level is "plain"; a world saved with the plain look is drawn at "plain" even
// when a level is forced, and its picture is the same pixel for pixel; forcing "good" says so on the page; with everything else taken away (clear), a stand-in detailed shape registered through the test hook (?finish-test=1) is drawn, picked by a click, ticked with the recorder's
// time and, when it is only light, left out of the depth pass; a recording at another level draws it for the recording only; Undo as before.
import path from "node:path";
import { runPage, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";

const world = applyOperations(createWorld("Look"), [
  { op: "add_item", layer: "build", id: "house-1", kind: "house", position: [-7, 0, -4] },
  { op: "add_item", layer: "ground", id: "rock-1", kind: "rock", position: [2, 0, 0], params: { radius: 2 } },
  { op: "add_camera", id: "cam-1", name: "Camera 1", focalLength: 35 },
  { op: "add_keyframe", camera: "cam-1", t: 0, position: [2, 4, 14], target: [0, 1, 0] },
  { op: "set_cut_list", cuts: [{ camera: "cam-1", start: 0, end: 0.5 }], duration: 0.5 },   // a very short clip
]);
const hash = worldToFragment(world), size = { width: 1100, height: 720 };
const plainHash = worldToFragment(applyOperations(world, [{ op: "set_finish", style: "plain" }], { internal: true }));   // the same world, saved with the plain look
const outside = [];
const watch = async (page, srv) => { page.on("request", (r) => { if (!r.url().startsWith(new URL(srv.url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); }); };

// a box of side 3 standing on the ground, as a RichObject mesh, and a small sheet above it that is only light
const register = (page) => page.evaluate(() => {
  const box = () => {
    const faces = [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]];
    const p = [], n = [], ix = [];
    faces.forEach(([c, u, v], f) => {
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { for (let k = 0; k < 3; k++) p.push((c[k] + a * u[k] + b * v[k]) * 1.5 + (k === 1 ? 1.5 : 0)); n.push(...c); }
      ix.push(...[0, 1, 2, 0, 2, 3].map((i) => f * 4 + i));
    });
    return { positions: new Float32Array(p), normals: new Float32Array(n), indices: new Uint32Array(ix) };
  };
  const hook = window.SyokOpenWorldFinishTest;
  hook.clear();   // only the two stand-ins below are plugged in, whatever this build registers
  window.__ticks = [];
  hook.registerSurface("test-surface", (THREE, spec) => ({ material: new THREE.MeshStandardMaterial({ color: spec.colour }), tick: (time) => window.__ticks.push(time) }));
  hook.registerRich("rock", { id: "test", build: () => ({ meshes: [
    { ...box(), surface: { colour: "#2255ff", kind: "test-surface" } },
    { positions: new Float32Array([-1, 4, 0, 1, 4, 0, 0, 5, 0]), normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), indices: new Uint32Array([0, 1, 2]), surface: { colour: "#ffee00" }, finishOnly: true },
  ] }) });
});
const attrs = (page) => page.$eval("#viewport", (v) => [v.dataset.finishLevel, v.dataset.finishStyle]);
const rich = (page) => page.evaluate(() => window.SyokOpenWorldFinishTest.objects().filter((o) => o.userData.rich).map((o) => ({ id: o.userData.id, finishOnly: !!o.userData.finishOnly, colour: o.material.color.getHexString() })));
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
async function record(page) {
  await page.evaluate(() => { delete document.documentElement.dataset.recorded; document.getElementById("record").click(); });
  await page.waitForFunction(() => !!document.documentElement.dataset.recorded || /stopped|cannot/i.test(document.getElementById("record-status").textContent), null, { timeout: 180000 });
  return page.evaluate(() => JSON.parse(document.documentElement.dataset.recorded));
}
let plain;

const steps = [
  { name: "on the test machine the level is plain and the style is film", async run({ page, assert, url }) {
    await page.setViewportSize(size);
    await ready(page);
    await page.goto(`${url}?again=1${hash}`, { waitUntil: "load" });   // a second visit, as the forced one below is (no first-visit boxes over the view)
    await ready(page);
    assert.deepEqual(await attrs(page), ["plain", "film"]);
    assert.equal(await page.evaluate(() => typeof window.SyokOpenWorldFinishTest), "undefined", "the test hook is only there when asked for");
    plain = await picture(page);
  } },
  { name: "a world saved with the plain look is drawn at plain even when a level is forced, and the picture is the same, pixel for pixel", async run({ page, assert, url }) {
    await page.goto(`${url}?finish=best${plainHash}`, { waitUntil: "load" });
    await ready(page);
    assert.deepEqual(await attrs(page), ["plain", "plain"]);
    assert.ok((await picture(page)).equals(plain), "the plain look is not the old picture");
  } },
  { name: "forcing good says good", async run({ page, assert, url }) {
    await page.goto(`${url}?finish=good${hash}`, { waitUntil: "load" });
    await ready(page);
    assert.deepEqual(await attrs(page), ["good", "film"]);
    await page.screenshot({ path: path.join(OUT, "finish-good.png") });
  } },
  { name: "a stand-in shape is drawn in place of the rock, and a click on it selects the rock", async run({ page, assert, url }) {
    await page.goto(`${url}?finish=good&finish-test=1${hash}`, { waitUntil: "load" });
    await ready(page);
    await register(page);
    await page.evaluate(() => window.SyokOpenWorldFinishTest.redraw());
    assert.deepEqual(await rich(page), [{ id: "rock-1", finishOnly: false, colour: "2255ff" }, { id: "rock-1", finishOnly: true, colour: "ffee00" }]);
    await page.waitForTimeout(800);
    const [x, y] = await page.evaluate(() => window.SyokOpenWorldFinishTest.screenOf(window.SyokOpenWorldFinishTest.objects().find((o) => o.userData.rich)));
    // The first view is fitted to what was drawn when the page opened, which differs from build to build, so the stand-in can sit under the
    // "Opened a shared world" note. The note is not what this step is about: take it away so the click reaches the 3D view.
    await page.evaluate(() => { document.getElementById("status").style.display = "none"; });
    assert.equal(await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.tagName, [x, y]), "CANVAS", "the click point is on the 3D view");
    await page.mouse.click(x, y);
    await page.waitForFunction(() => /rock-1/.test(document.getElementById("selection").textContent));
    assert.deepEqual((await rich(page)).map((o) => o.colour), ["ff2d55", "ff2d55"], "the selected thing is marked");
    await page.screenshot({ path: path.join(OUT, "finish-picked.png") });
  } },
  { name: "a move and one Undo, as before", async run({ page, assert }) {
    const where = () => page.evaluate(() => window.SyokOpenWorldFinishTest.objects().find((o) => o.userData.rich).position.toArray());
    const at = await where();
    await page.evaluate(() => document.querySelector('[data-move="1,0"]').click());
    assert.notDeepEqual(await where(), at);
    await page.evaluate(() => document.getElementById("undo").click());
    assert.deepEqual(await where(), at);
  } },
  { name: "a recording ticks the shape with the shot's time, and the part that is only light is not in the depth pass", async run({ page, assert, url }) {
    await page.goto(`${url}?finish=good&finish-test=1&again=2${hash}`, { waitUntil: "load" });   // nothing selected (the selection colour does not move)
    await ready(page);
    await register(page);
    await page.evaluate(() => window.SyokOpenWorldFinishTest.redraw());
    await page.evaluate(() => {
      window.__drawn = { true: { solid: 0, light: 0 }, false: { solid: 0, light: 0 } };
      for (const o of window.SyokOpenWorldFinishTest.objects().filter((x) => x.userData.rich)) {
        o.frustumCulled = false;
        o.onBeforeRender = (renderer, scene) => { window.__drawn[!!scene.overrideMaterial][o.userData.finishOnly ? "light" : "solid"]++; };
      }
      window.__ticks = [];
    });
    const made = await record(page);
    const { drawn, ticks } = await page.evaluate(() => ({ drawn: window.__drawn, ticks: window.__ticks }));
    assert.ok(drawn.true.solid >= made.frames, `the shape is in the depth pass: ${JSON.stringify(drawn)}`);
    assert.equal(drawn.true.light, 0, `light is not in the depth pass: ${JSON.stringify(drawn)}`);
    assert.ok(drawn.false.light >= made.frames);
    for (let f = 0; f < made.frames; f++) assert.ok(ticks.some((t) => Math.abs(t - f / made.fps) < 1e-9), `frame ${f} was ticked at its own time`);
  } },
  { name: "a recording at another level draws the shape for the recording only", async run({ page, assert, url }) {
    await page.goto(`${url}?finish-test=1${hash}`, { waitUntil: "load" });
    await ready(page);
    await register(page);
    await page.evaluate(() => window.SyokOpenWorldFinishTest.redraw());
    assert.deepEqual(await attrs(page), ["plain", "film"]);
    assert.deepEqual(await rich(page), []);
    await page.evaluate(() => { window.SyokOpenWorldFinishTest.recordAt("good"); window.__ticks = []; });
    await record(page);
    assert.ok((await page.evaluate(() => window.__ticks.length)) > 0, "the recording drew the detailed shape");
    assert.deepEqual(await rich(page), [], "and the view is plain again");
    assert.deepEqual(await attrs(page), ["plain", "film"]);
  } },
  { name: "nothing left this site", async run({ assert }) { assert.deepEqual(outside, []); } },
];

const r = await runPage(steps, { path: hash, screenshot: "finish.png", timeout: 30000, beforeGoto: watch });
process.exit(r.ok ? 0 : 1);
