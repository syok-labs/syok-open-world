// e2e for materials and the animated cast (software GL in headless Chrome: proves the page logic, the saved field, the GLB and the pose numbers it
// computes, NOT how it looks on a GPU).
//   1. click an object, pick Brick in the material box: status says so, the box shows it; Undo clears it, Redo brings it back (one step each)
//   2. Export GLB carries the brick roughness (0.9) and metalness (0); picking Metal writes metalness 1
//   3. add a person with a two-point route; the pose the page computes at two preview times equals src/animate.mjs for the same time and route,
//      is walking mid-route, idle after the route ends, and the same time gives the same pose twice
import fs from "node:fs"; import path from "node:path";
import { main, OUT } from "./page.mjs";
import { animatePose } from "../../src/animate.mjs";

const text = (page, sel) => page.locator(sel).innerText();
async function selectSomething(page) {
  await page.locator("#viewport canvas").scrollIntoViewIfNeeded();
  const box = await page.locator("#viewport canvas").boundingBox();
  for (let gy = 0.3; gy <= 0.8; gy += 0.1) for (let gx = 0.2; gx <= 0.8; gx += 0.1) {
    await page.mouse.click(box.x + box.width * gx, box.y + box.height * gy);
    const t = await text(page, "#selection");
    if (!/^Nothing selected/.test(t) && await page.isEnabled("#object-material")) return true;
  }
  return false;
}
async function exportMaterials(page) {
  const dl = page.waitForEvent("download");
  await page.click("#export");
  const f = path.join(OUT, "materials.glb"); await (await dl).saveAs(f);
  const b = fs.readFileSync(f), jl = b.readUInt32LE(12);
  return JSON.parse(b.subarray(20, 20 + jl).toString("utf8")).materials.map((m) => m.pbrMetallicRoughness);
}
const pose = async (page) => JSON.parse(await page.getAttribute("#shoot-panel", "data-pose"));
const scrubTo = (page, t) => page.evaluate((v) => { const s = document.getElementById("shoot-scrub"); s.value = String(v); s.dispatchEvent(new Event("input", { bubbles: true })); }, t);

const steps = [
  { name: "the material box is off until an object is selected; picking Brick says so, Undo clears it, Redo brings it back", async run({ page, assert }) {
    await page.waitForSelector("#object-material");
    assert.equal(await page.isDisabled("#object-material"), true);
    assert.ok(await selectSomething(page), "clicked a ground or build object");
    assert.equal(await page.inputValue("#object-material"), "");
    await page.selectOption("#object-material", "brick");
    assert.match(await text(page, "#status"), /is now brick/);
    await page.click("#undo");
    assert.equal(await page.inputValue("#object-material"), "");
    await page.click("#redo");
    assert.equal(await page.inputValue("#object-material"), "brick");
  } },
  { name: "Export GLB carries the preset values: brick 0.9 / 0, then metal 0.35 / 1", async run({ page, assert }) {
    let m = await exportMaterials(page);
    assert.ok(m.some((x) => x.roughnessFactor === 0.9 && x.metallicFactor === 0), "brick material in the file: " + JSON.stringify(m));
    await page.selectOption("#object-material", "metal");
    m = await exportMaterials(page);
    assert.ok(m.some((x) => x.roughnessFactor === 0.35 && x.metallicFactor === 1), "metal material in the file");
    await page.selectOption("#object-material", "");
    assert.match(await text(page, "#status"), /Removed the material/);
  } },
  { name: "a person walking a route: the page's pose equals src/animate.mjs, walks mid-route, idles after it, and is repeatable", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.click("#shoot-add-person");
    await page.fill("#shoot-wp-x", "-3"); await page.fill("#shoot-wp-z", "0"); await page.click("#shoot-wp-add");
    await page.fill("#shoot-wp-x", "3"); await page.fill("#shoot-wp-z", "0"); await page.click("#shoot-wp-add");
    assert.match(await text(page, "#shoot-route-info"), /walks 2 waypoints at 1\.4 m\/s/);
    await scrubTo(page, 1.0);
    const a = await pose(page);
    const entry = { id: a.id, route: { points: [[-3, 0], [3, 0]], speed: 1.4 } };
    const { t, id, ...angles } = a;
    assert.equal(t, 1);
    assert.deepEqual(angles, animatePose(entry, 1));
    assert.equal(angles.moving, true);
    await scrubTo(page, 1.3);
    const b = await pose(page); assert.notEqual(b.legL, a.legL, "the legs move between two times");
    assert.deepEqual({ ...b, t: undefined, id: undefined }, { ...animatePose(entry, 1.3), t: undefined, id: undefined });
    await scrubTo(page, 1.0);
    assert.deepEqual(await pose(page), a, "same time, same pose");
    await scrubTo(page, 9);
    const c = await pose(page); assert.equal(c.moving, false); assert.equal(c.legL, 0);
  } },
];
main(steps, { screenshot: "materials.png" });
