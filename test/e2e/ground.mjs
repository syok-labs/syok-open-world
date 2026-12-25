// e2e for the Ground tool: a brush stroke on a world with no ground raises it in the view and in the saved world and one Undo takes it all
// back; a sentence makes a hill with no model; the paint brush changes the colour; the height map downloads as a real 16-bit PNG; the panel
// fits a 390 px screen; nothing is asked of any other site.
import fs from "node:fs";
import { inflateSync } from "node:zlib";
import { main, reveal } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";

const world = applyOperations(createWorld("Field"), [
  { op: "add_item", layer: "build", id: "house-1", kind: "house", position: [-9, 0, -4] },
  { op: "add_camera", id: "cam-a", name: "front", keyframes: [{ t: 0, position: [0, 14, 30], target: [0, 0, -6], focalLength: 30 }] },
]);
const shot = (page) => page.evaluate(async () => {
  const detail = { shot: { cameraId: "cam-a", start: 0, end: 0.1 }, want: "ends" };
  document.dispatchEvent(new CustomEvent("syok-shot-render", { detail }));
  return (await detail.promise).first;
});
const outside = [];

async function saved(page) {
  await page.evaluate(() => document.getElementById("save").click());
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  const w = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
  await page.evaluate(() => { document.getElementById("status").textContent = ""; });
  return w;
}
const ground = (w) => w.layers.ground.items.find((i) => i.id === "terrain");
const undo = (page) => page.evaluate(() => document.getElementById("undo").click());
const viewShot = (page) => page.locator("#viewport canvas").screenshot();
async function drag(page) {
  const box = await page.locator("#viewport canvas").boundingBox();
  const x = box.x + box.width * 0.45, y = box.y + box.height * 0.55;
  await page.mouse.move(x, y); await page.mouse.down();
  for (let k = 1; k <= 6; k++) await page.mouse.move(x + k * 12, y);
  await page.mouse.up();
}
let start, raised;

const steps = [
  { name: "a world with no ground: the Ground tool is there, its download waits for some ground", async run({ page, assert, url }) {
    page.on("request", (r) => { if (!r.url().startsWith(new URL(url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); });
    await reveal(page, "#terrain-tool");
    start = await saved(page);
    assert.equal(ground(start), undefined);
    assert.equal(await page.isDisabled("#ground-map-png"), true);
    assert.equal(await page.isDisabled("#terrain-tool"), false);
  } },
  { name: "one drag with Raise, sliders untouched, raises the ground in the view and in the saved world; one Undo takes it all back", async run({ page, assert }) {
    await page.selectOption("#terrain-tool", "raise");
    const before = await viewShot(page);
    await drag(page);
    await page.waitForFunction(() => Number(document.getElementById("terrain-info").dataset.max) > 0);
    raised = await saved(page);
    assert.ok(Math.max(...ground(raised).heights) > 0.3, "raised");
    assert.equal(ground(raised).shaped, true);
    assert.ok(!before.equals(await viewShot(page)), "the view changed");
    await undo(page);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "'make a hill behind the house' makes it with no model, says it was the Ground tool, and is one Undo", async run({ page, assert }) {
    await page.selectOption("#terrain-tool", "off");
    await page.fill("#nl-input", "make a hill behind the house"); await page.press("#nl-input", "Enter");
    await page.waitForFunction(() => /Undo reverses it\.$/.test(document.getElementById("nl-status").textContent), null, { timeout: 30000 });
    assert.match(await page.locator("#nl-status").textContent(), /^Made a hill 3 m high behind the house with the Ground tool\./);
    const w = await saved(page);
    assert.ok(Math.max(...ground(w).heights) > 2.5);
    const frame = await shot(page);
    assert.equal(await shot(page), frame, "a recorded frame of shaped ground is the same every time");
    await undo(page);
    assert.deepEqual(await saved(page), start);
    await page.evaluate(() => document.getElementById("redo").click());
    assert.deepEqual(await saved(page), w);
    assert.equal(await shot(page), frame, "and again after Undo and Redo");
  } },
  { name: "the paint brush changes the colour in the view and the saved world", async run({ page, assert }) {
    await reveal(page, "#terrain-tool");
    await page.selectOption("#terrain-tool", "paint");
    assert.equal(await page.inputValue("#terrain-material"), "sand");
    const was = await saved(page), before = await viewShot(page);
    await drag(page);
    const w = await saved(page);
    assert.ok(ground(w).materials.filter((m) => m !== 0).length > 3, "painted");
    assert.deepEqual(ground(w).heights, ground(was).heights, "painting moves nothing");
    assert.ok(!before.equals(await viewShot(page)), "the view changed");
  } },
  { name: "Download height map gives a valid 16-bit grey PNG of the same ground", async run({ page, assert }) {
    const g = ground(await saved(page));
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#ground-map-png")]);
    assert.match(dl.suggestedFilename(), /^field-remix-height-65x65-128m-from0\.00-to\d+\.\d\d\.png$/);
    const b = fs.readFileSync(await dl.path());
    assert.deepEqual([...b.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20), b[24], b[25]], [65, 65, 16, 0]);
    const raw = inflateSync(b.subarray(41, 41 + b.readUInt32BE(33))), max = Math.max(...g.heights), min = Math.min(...g.heights);
    assert.equal(raw.length, 65 * 131);
    for (let k = 0; k < g.heights.length; k += 7) {
      const i = k % 65, j = Math.floor(k / 65), h = min + (raw.readUInt16BE(j * 131 + 1 + i * 2) / 65535) * (max - min);
      assert.ok(Math.abs(h - g.heights[k]) < 0.001, `point ${i},${j}`);
    }
    assert.match(await page.locator("#ground-map-info").textContent(), /^Height map: 65 x 65 points over 128 m by 128 m\./);
    const [r16] = await Promise.all([page.waitForEvent("download"), page.click("#ground-map-r16")]);
    assert.equal(fs.statSync(await r16.path()).size, 65 * 65 * 2);
  } },
  { name: "at 390 px the Ground tool fits with no sideways scroll, and every control has a tip", async run({ page, assert }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await reveal(page, "#terrain-tool");
    await page.locator("#ground-map-png").scrollIntoViewIfNeeded();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "no sideways scroll");
    assert.ok(await page.evaluate(() => [...document.querySelectorAll("#ground-tool :is(button, select, input)")].every((c) => (c.closest("[data-tip]")?.dataset.tip ?? "").endsWith("."))), "tips");
    const box = await page.locator("#ground-tool").boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390.5, `inside the screen: ${box.x} ${box.width}`);
    await page.setViewportSize({ width: 1280, height: 640 });
    assert.deepEqual(outside, []);
  } },
];

main(steps, { screenshot: "ground.png", path: worldToFragment(world) });
