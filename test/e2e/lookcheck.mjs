// e2e for the Look check: a sentence opens the box and lists what looks fake (nothing changes), every control has a description, a press fixes
// only what is ticked, one Undo brings it all back, "fix the look" does the same by sentence, the box fits a 390 px phone, and nothing leaves this site.
import path from "node:path";
import { runPage, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";

const world = applyOperations(createWorld("Fake place"), [
  { op: "add_item", layer: "build", id: "house-1", kind: "house", position: [0, 0, 0] },
  { op: "add_item", layer: "build", id: "tree-1", kind: "tree", position: [22, 0, -4] },
  { op: "add_item", layer: "build", id: "tree-2", kind: "tree", position: [27, 0, -4] },
  { op: "add_item", layer: "build", id: "tree-3", kind: "tree", position: [32, 0, -4] },
  { op: "add_item", layer: "build", id: "crate-1", kind: "crate", position: [-8, 2, 4] },
]);

// a signed-in bridge that only counts: nothing in this file may ask a model
const fakeInit = () => {
  window.__calls = 0;
  const fake = { signedIn: () => true, isPaid: () => true, signInUrl: () => "/app/", ready: async () => {}, account: () => null, api: async () => { window.__calls++; return { text: "[]" }; } };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const outside = [];
const watch = async (page, srv) => { page.on("request", (r) => { if (!r.url().startsWith(new URL(srv.url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); }); };

async function saved(page) {
  await page.evaluate(() => { document.getElementById("status").textContent = ""; document.getElementById("save").click(); });
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  return page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
}
const undo = (page) => page.evaluate(() => document.getElementById("undo").click());
const say = async (page, sentence, want) => {
  await page.evaluate(() => { document.getElementById("nl-status").textContent = ""; });
  await page.fill("#nl-input", sentence); await page.press("#nl-input", "Enter");
  await page.waitForFunction((s) => new RegExp(s).test(document.getElementById("nl-status").textContent), want.source, { timeout: 60000 });
  return page.evaluate(() => document.getElementById("nl-status").textContent);
};
const listed = (page) => page.$$eval("#look-check-list li", (rows) => rows.map((r) => r.dataset.id));
const press = (page, id) => page.evaluate((i) => document.getElementById(i).click(), id);
const item = (w, id) => w.layers.build.items.find((i) => i.id === id);
let start;

const steps = [
  { name: "“what looks fake” opens the box and lists what it found, with no model call and no change", async run({ page, assert }) {
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    start = await saved(page);
    const said = await say(page, "what looks fake", /Look check/);
    assert.match(said, /^Opened the Look check: \d+ things to look at\.$/);
    assert.ok(await page.locator("#look-check-fix").isVisible());
    // the test machine draws with the processor, so the film look is off here and the box says so
    assert.deepEqual(await listed(page), ["floating", "ground", "bare", "copies", "noon", "still", "quality"]);
    assert.equal(await page.$$eval("#look-check-list input[type=checkbox]", (all) => all.filter((a) => a.checked).length), 6);
    assert.equal(await page.$eval("#undo", (b) => b.disabled), true, "looking changed nothing");
    assert.deepEqual(await saved(page), start);
    await page.locator("#look-check-box").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "lookcheck-list.png") });
  } },
  { name: "every control of the box has a short description that is not its label", async run({ page, assert }) {
    const bad = await page.$$eval("#look-check-box summary, #look-check-box button, #look-check-box input", (all) => all
      .filter((n) => { const tip = n.dataset.tip ?? "", words = tip.trim().split(/\s+/).length; return !(tip.endsWith(".") && words >= 3 && words <= 20 && tip.replace(/\.$/, "") !== n.textContent.trim()); })
      .map((n) => n.outerHTML));
    assert.deepEqual(bad, []);
  } },
  { name: "a press fixes what is ticked and leaves the rest; one Undo brings all of it back", async run({ page, assert }) {
    await page.uncheck('#look-check-list li[data-id="noon"] input');
    await press(page, "look-check-fix");
    const after = await saved(page);
    assert.ok(after.layers.ground.items.some((i) => i.kind === "heightgrid"), "the ground was made");
    assert.equal(item(after, "crate-1").position[1], 0, "the floating crate was set down");
    assert.ok(after.layers.build.items.some((i) => i.kind === "bench"), "a bench was added");
    assert.notEqual(item(after, "tree-1").rotationY, item(after, "tree-2").rotationY);
    assert.equal(after.sky.hour, 12, "the unticked line was left alone");
    assert.equal(after.sky.wind, 0.25);
    assert.match(await page.$eval("#look-check-status", (n) => n.textContent), /^Fixed with the Look check: .+ Undo takes it all back\.$/);
    const left = await listed(page);
    for (const id of ["floating", "ground", "bare", "copies", "still"]) assert.ok(!left.includes(id), `${id} is gone`);
    assert.ok(left.includes("noon"));
    assert.equal(await page.locator('#look-check-list li[data-id="noon"] input').isChecked(), false, "it stays unticked");
    await page.screenshot({ path: path.join(OUT, "lookcheck-fixed.png") });
    await undo(page);
    assert.deepEqual(await saved(page), start, "one Undo");
    await press(page, "look-check-again");
    assert.deepEqual(await listed(page), ["floating", "ground", "bare", "copies", "noon", "still", "quality"]);
    assert.equal(await page.locator('#look-check-list li[data-id="noon"] input').isChecked(), true);
  } },
  { name: "“fix the look” fixes everything in one step and says what it did", async run({ page, assert }) {
    const said = await say(page, "fix the look", /Fixed/);
    assert.match(said, /Fixed with the Look check: .*set things down on the ground.* Undo reverses it\./);
    await press(page, "look-check-again");
    assert.deepEqual(await listed(page), ["quality"]);
    assert.equal(await page.$eval("#look-check-fix", (b) => b.hidden), true, "nothing to press");
    await undo(page);
    assert.deepEqual(await saved(page), start);
    assert.equal(await page.evaluate(() => window.__calls), 0, "no model was asked");
  } },
  { name: "the box opens by its event too, and fits a phone 390 px wide", async run({ page, assert }) {
    await page.evaluate(() => { document.getElementById("look-check-box").open = false; });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => document.dispatchEvent(new CustomEvent("syok:look-check")));
    await page.waitForFunction(() => document.getElementById("look-check-box").open && document.querySelectorAll("#look-check-list li").length > 0);
    assert.ok(await page.locator("#look-check-fix").isVisible());
    const wide = await page.evaluate(() => ({ page: document.documentElement.scrollWidth - document.documentElement.clientWidth, box: document.getElementById("look-check-box").scrollWidth - document.getElementById("look-check-box").clientWidth }));
    assert.ok(wide.page <= 0 && wide.box <= 0, `no sideways scroll: ${JSON.stringify(wide)}`);
    await page.locator("#look-check-box").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "lookcheck-phone.png") });
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.locator("#look-check-box").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "lookcheck-wide.png") });
  } },
  { name: "the Look box's “Check the look” button opens the same box and changes nothing", async run({ page, assert }) {
    await page.evaluate(() => { document.getElementById("look-check-box").open = false; });
    await page.click("#look-check-open");
    await page.waitForFunction(() => document.getElementById("look-check-box").open && document.querySelectorAll("#look-check-list li").length > 0);
    assert.match(await page.getAttribute("#look-check-open", "data-tip"), /^Lists what looks fake .+\.$/);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "nothing left this site", async run({ assert }) { assert.deepEqual(outside, []); } },
];

const r = await runPage(steps, { path: worldToFragment(world), initScript: fakeInit, screenshot: "lookcheck.png", timeout: 30000, beforeGoto: watch });
process.exit(r.ok ? 0 : 1);
