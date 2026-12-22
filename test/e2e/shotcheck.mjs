// e2e for "Check shots" (software GL, headless Chrome, no network): load a saved world whose only camera sits inside a building,
// press the button, and see the block in the list; then load a clean world and see "All clear".
import { main } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { makeEnvelope } from "../../src/storage.mjs";
import { applyOperations } from "../../src/ops.mjs";

const KEY = "syok-open-world:syok-open-world-project";
const kf = (t, p) => ({ t, position: p, target: [10, 1.5, 0], focalLength: 35 });
function world(cameraAt) {
  const w = createWorld("Check shots");
  w.layers.build.items.push({ id: "house-1", kind: "house", label: "hand_made", position: [0, 0, 0], params: { width: 8, depth: 6, height: 3 } });
  return applyOperations(w, [{ op: "add_camera", id: "cam-a", name: "Camera A", keyframes: [kf(0, cameraAt), kf(10, cameraAt)] }, { op: "set_cut_list", cuts: [{ camera: "cam-a", start: 0, end: 10 }], duration: 10, fps: 24 }]);
}
const text = (page, sel) => page.locator(sel).innerText();
async function loadWorld(page, w) {
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, makeEnvelope(w)]);
  await page.click("#load");
  await page.waitForFunction(() => /Loaded your saved project/.test(document.getElementById("status").textContent));
}
const steps = [
  { name: "a camera put inside a building is flagged as 'Fix first'", async run({ page, assert }) {
    await page.waitForSelector("#shoot-check");
    await loadWorld(page, world([0.5, 1.5, 0]));
    assert.equal(await page.getAttribute("#shoot-panel", "data-cameras"), "1");
    await page.click("#shoot-check");
    const items = await page.locator("#shoot-check-results li").allInnerTexts();
    assert.ok(items.some((t) => /^Fix first: Camera A is inside the building house-1 at \d/.test(t)), items.join(" | "));
    assert.equal(await page.locator('#shoot-check-results li[data-code="camera_inside_building"][data-level="block"]').count(), 1);
    assert.match(await text(page, "#shoot-status"), /to fix before paying/);
    assert.equal(await page.getAttribute("#shoot-status", "data-ok"), "false");
  } },
  { name: "moving the camera outside clears it", async run({ page, assert }) {
    await loadWorld(page, world([0, 1.6, 20]));
    await page.click("#shoot-check");
    assert.equal(await page.locator("#shoot-check-results li").count(), 0);
    assert.match(await text(page, "#shoot-status"), /All clear/);
    assert.equal(await page.getAttribute("#shoot-status", "data-ok"), "true");
  } },
];
await main(steps, { screenshot: "shotcheck.png", timeout: 120000 });
