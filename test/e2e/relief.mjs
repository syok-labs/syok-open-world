// e2e: the Relief view setting. Off by default; on, it colours the ground and shows the key; off again, the picture is the very same as before.
// A picture drawn for export and the GLB file are the same with it on and off, no shader program is built while the camera moves, and flat
// ground says so. Software GL, no network.
import fs from "node:fs"; import path from "node:path";
import { main, OUT } from "./page.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { createWorld } from "../../src/world.mjs";
import { worldToFragment } from "../../src/share.mjs";

const camera = [{ op: "add_camera", id: "cam", name: "Front", focalLength: 28, aspect: 16 / 9, keyframes: [{ t: 0, position: [32, 30, 90], target: [32, 0, 32], focalLength: 28 }] },
  { op: "set_cut_list", cuts: [{ camera: "cam", start: 0, end: 0.5 }], duration: 0.5 }];
const ground = [{ op: "terrain_create", size: 33, cell: 2 }];
const HILLS = applyOperations(createWorld("Relief test"), [...ground,
  { op: "terrain_brush", tool: "raise", x: 24, z: 24, radius: 18, strength: 10 }, { op: "terrain_brush", tool: "lower", x: 46, z: 42, radius: 12, strength: 4 }, ...camera]);
const FLAT = applyOperations(createWorld("Flat test"), [...ground, ...camera]);

const frames = (page, n = 4) => page.evaluate(async (k) => { for (let i = 0; i < k; i++) await new Promise((r) => requestAnimationFrame(r)); }, n);
async function drawn(page) {
  const n = await page.$eval("#viewport canvas", (c) => Number(c.dataset.draws));
  await page.waitForFunction((d) => Number(document.querySelector("#viewport canvas").dataset.draws) > d + 2, n);
}
let visit = 0;
async function open(page, url, world, level) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${url}?visit=${++visit}&finish=${level}&finish-test=1${worldToFragment(world)}`, { waitUntil: "load" });
  await page.waitForFunction(() => document.querySelector("#viewport canvas")?.dataset.draws > 2);
  await page.waitForTimeout(1500);
}
// the 3D view alone, with everything that floats over it hidden
const picture = async (page, name) => {
  await drawn(page);
  const style = await page.addStyleTag({ content: "#editor>:not(#viewport){visibility:hidden !important}" });
  const png = await page.locator("#viewport canvas").screenshot({ path: path.join(OUT, name) });
  await style.evaluate((s) => s.remove());
  return png;
};
const relief = async (page, on) => { await page[on ? "check" : "uncheck"]("#view-relief"); await page.keyboard.press("Escape"); await drawn(page); };
const exported = (page) => page.evaluate(async () => {
  const detail = { shot: { cameraId: "cam", start: 0, end: 0.5 }, want: "ends" };
  document.dispatchEvent(new CustomEvent("syok-shot-render", { detail }));
  return (await detail.promise).first;
});
async function glb(page) {
  const [d] = await Promise.all([page.waitForEvent("download"), page.evaluate(() => document.getElementById("export").click())]);
  return fs.readFileSync(await d.path());
}
const count = () => {
  const P = WebGL2RenderingContext.prototype, S = (window.__gl = { link: 0, del: 0 });
  for (const [n, k] of [["linkProgram", "link"], ["deleteProgram", "del"]]) { const f = P[n]; P[n] = function (...a) { S[k]++; return f.apply(this, a); }; }
};

await main([
  { name: "off by default; on colours the ground and shows the key; off gives the very same picture", async run({ page, assert, url }) {
    await open(page, url, HILLS, "plain");
    assert.equal(await page.$eval("#view-relief", (e) => e.checked), false);
    assert.equal(await page.$eval("#relief-key", (e) => e.hidden), true);
    const before = await picture(page, "relief-off.png");
    await relief(page, true);
    assert.equal(await page.$eval("#relief-key", (e) => e.hidden), false);
    assert.match(await page.textContent("#relief-key-text"), /^Lowest -[\d.]+ m, highest [\d.]+ m\. Lines every [\d.]+ m\.$/);
    assert.ok(!(await picture(page, "relief-on.png")).equals(before), "the picture did not change");
    await page.screenshot({ path: path.join(OUT, "relief-page.png") });
    await relief(page, false);
    assert.equal(await page.$eval("#relief-key", (e) => e.hidden), true);
    assert.ok((await picture(page, "relief-off-again.png")).equals(before), "off is not the same picture as before");
  } },
  { name: "an exported picture and the GLB file are the same with relief on and off; the world is not changed", async run({ page, assert, url }) {
    await open(page, url, HILLS, "plain");
    const off = await exported(page), offGlb = await glb(page), undo = await page.isDisabled("#undo");
    await relief(page, true);
    const on = await exported(page), onGlb = await glb(page);
    assert.ok(off.startsWith("data:image/png") && on === off, "the exported picture differs with relief on");
    assert.ok(onGlb.equals(offGlb), "the GLB differs with relief on");
    assert.equal(await page.isDisabled("#undo"), undo);
  } },
  { name: "no shader program is built or thrown away while the camera moves", async run({ page, assert, url }) {
    await page.setViewportSize({ width: 380, height: 640 });
    await page.addInitScript(count);
    await open(page, url, HILLS, "good");
    await relief(page, true);
    await page.waitForTimeout(1500);
    await page.keyboard.press("Escape");
    const a = await page.evaluate(() => ({ ...window.__gl, camera: document.querySelector("#viewport canvas").dataset.camera }));
    assert.ok(a.link > 0);
    const box = await page.locator("#viewport canvas").boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= 6; i++) { await page.mouse.move(x + i * 12, y + i * 4); await frames(page, 2); }
    await page.mouse.up(); await page.mouse.wheel(0, 200); await frames(page, 8);
    const b = await page.evaluate(() => ({ ...window.__gl, camera: document.querySelector("#viewport canvas").dataset.camera }));
    assert.notEqual(b.camera, a.camera, "the camera did not move");
    assert.deepEqual([b.link - a.link, b.del - a.del], [0, 0], "[built, thrown away]");
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `sideways scroll of ${wide}px`);
    await page.screenshot({ path: path.join(OUT, "relief-narrow.png") });
    // the key lies clear of the buttons floating at the sides
    const over = await page.evaluate(() => { const k = document.getElementById("relief-key").getBoundingClientRect(); return [".pair-left", ".pair-right", ".view-menu", ".corner", ".steps", ".histbar"].filter((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.width && k.left < r.right && r.left < k.right && k.top < r.bottom && r.top < k.bottom; }); });
    assert.deepEqual(over, [], "the key is covered by or covers these");
  } },
  { name: "flat ground says it is flat", async run({ page, assert, url }) {
    await page.setViewportSize({ width: 1280, height: 640 });
    await open(page, url, FLAT, "plain");
    await relief(page, true);
    assert.equal(await page.textContent("#relief-key-text"), "This ground is flat.");
  } },
]);
