// e2e for the first-run tour and the keyboard: no account, no network, synthetic events only.
import { main, reveal } from "./page.mjs";

const doneIds = (page) => page.$$eval('#guide-steps li[data-done="true"]', (l) => l.map((x) => x.dataset.step));
const shapes = (page) => page.locator("#viewport").getAttribute("data-shapes").then(Number);
const waitDone = (page, id) => page.waitForSelector(`#guide-steps li[data-step="${id}"][data-done="true"]`, { timeout: 5000 });
// Click the middle of the 3D view on a grid until something is selected (the town fills the view).
async function selectSomething(page) {
  await page.locator("#viewport canvas").scrollIntoViewIfNeeded();
  const box = await page.locator("#viewport canvas").boundingBox();
  for (let gy = 0.3; gy <= 0.8; gy += 0.1) for (let gx = 0.2; gx <= 0.8; gx += 0.1) {
    await page.mouse.click(box.x + box.width * gx, box.y + box.height * gy);
    if (!/^Nothing selected/.test(await page.locator("#selection").innerText())) return true;
  }
  return false;
}

const steps = [
  { name: "first visit: the Seaside town is already loaded and the tour is open with five steps, none done", async run({ page, assert }) {
    await page.waitForSelector("html[data-guide-ready=true]");
    assert.equal(await page.inputValue("#template"), "seaside_town");
    assert.ok(await shapes(page) > 0, "first screen is not empty");
    await reveal(page, "#guide");   // updated: the tour checklist lives in the Build panel of the new layout, which is opened first
    assert.equal(await page.locator("#guide").isVisible(), true);
    assert.equal(await page.locator("#guide-steps li").count(), 5);
    assert.deepEqual(await doneIds(page), []);
    assert.equal(await page.locator("#guide-live").getAttribute("aria-live"), "polite");
    assert.equal(await page.locator("#guide-again").isVisible(), false);
  } },
  { name: "tour steps tick by themselves: template, select, move (button), undo (keyboard), export", async run({ page, assert }) {
    await page.selectOption("#template", "seaside_town"); await page.click("#start-template");
    await waitDone(page, "template");
    assert.ok(await selectSomething(page), "clicked an object in the 3D view");
    await waitDone(page, "select");
    assert.deepEqual(await doneIds(page), ["template", "select"]);
    await page.click('[data-move="1,0"]');
    await waitDone(page, "move");
    await page.keyboard.press("Control+z");
    await waitDone(page, "undo");
    assert.deepEqual(await doneIds(page), ["template", "select", "move", "undo"]);
    const dl = page.waitForEvent("download");
    await page.click("#export");
    assert.match((await dl).suggestedFilename(), /\.glb$/);
    await waitDone(page, "export");
    assert.match(await page.locator("#guide-summary").innerText(), /Tour finished/);
    assert.match(await page.locator("#guide-live").innerText(), /Tour finished/);
  } },
  { name: "keyboard: arrows move the selected object, Ctrl+Shift+Z and Ctrl+Y redo, Delete removes it, Ctrl+Z brings it back; typing keeps its keys", async run({ page, assert }) {
    const pos = async () => (await page.locator("#selection").innerText()).match(/at (.+)$/)[1];
    if (/^Nothing selected/.test(await page.locator("#selection").innerText())) assert.ok(await selectSomething(page));
    const before = await pos();
    await page.keyboard.press("ArrowRight");
    const moved = await pos(); assert.notEqual(moved, before);
    await page.keyboard.press("Control+z"); assert.equal(await pos(), before);
    await page.keyboard.press("Control+Shift+Z"); assert.equal(await pos(), moved);
    await page.keyboard.press("Control+z"); await page.keyboard.press("Control+y"); assert.equal(await pos(), moved);
    const n = await shapes(page);
    await page.keyboard.press("Delete");
    assert.ok(await shapes(page) < n, "Delete removes the selected object (an item can be several shapes)");
    await page.keyboard.press("Control+z");
    assert.equal(await shapes(page), n, "Ctrl+Z brings the object back");
    // In the text box, Ctrl+Z is the box's own undo and Delete is its own: the world does not change.
    await page.fill("#nl-input", "abc"); await page.focus("#nl-input");
    await page.keyboard.press("Delete"); await page.keyboard.press("Control+z");
    assert.equal(await shapes(page), n, "typing box keeps its own keys");
  } },
  { name: "Skip tour hides it and is remembered after reload; Show tour again brings it back", async run({ page, assert }) {
    await page.click("#guide-skip");
    assert.equal(await page.locator("#guide").isVisible(), false);
    assert.equal(await page.locator("#guide-again").isVisible(), true);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("syok-open-world:guide")).dismissed), true);
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector("html[data-guide-ready=true]");
    await reveal(page, "#guide");
    assert.equal(await page.locator("#guide").isVisible(), false, "stays hidden after reload");
    assert.equal(await page.locator("#guide-again").isVisible(), true);
    await page.click("#guide-again");
    assert.equal(await page.locator("#guide").isVisible(), true);
    assert.deepEqual(await doneIds(page), [], "steps start over");
  } },
  { name: "a visitor with a saved project does not get the tour", async run({ page, assert }) {
    await page.click("#save");
    await page.waitForFunction(() => /^Saved/.test(document.getElementById("status").textContent));
    await page.evaluate(() => localStorage.removeItem("syok-open-world:guide"));
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector("html[data-guide-ready=true]");
    await page.click('#steps .step[data-step="build"]');   // updated: the entry screen stays closed for a returning visitor, so the editor shell is on and the tour box lives in the Build panel, which has to be opened first
    assert.equal(await page.locator("#guide").isVisible(), false);
    assert.equal(await page.locator("#guide-again").isVisible(), true);
  } },
];
await main(steps, { screenshot: "guide.png" });
