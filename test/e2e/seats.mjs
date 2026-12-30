// e2e for sitting on real seats (software GL in headless Chrome, no network), driven through the page as a person would:
//   1. "sits on the bench" typed in a person's card: they walk there, turn their back to the bench and sit at its height, in one Undo step
//   2. "Sit down" pressed for somebody beside a chair sits them on the chair
//   3. the bench is moved in the Inspector and the sitter goes with it; removed, they sit where they stand
//   4. asking for a seat that is not there, or with none near, is answered in one plain line
import path from "node:path";
import { runPage, reveal, OUT } from "./page.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { createWorld } from "../../src/world.mjs";
import { worldToFragment } from "../../src/share.mjs";

const WORLD = applyOperations(createWorld("Real seats"), [{ op: "terrain_create", size: 33, cell: 1 },
  { op: "add_item", layer: "build", id: "bench-1", kind: "bench", position: [16, 0, 16] }, { op: "add_item", layer: "build", id: "chair-1", kind: "chair", position: [8, 0, 17.6] },
  { op: "add_cast", id: "mei", kind: "person", name: "Mei", position: [19, 0, 16] }, { op: "add_cast", id: "tan", kind: "person", name: "Tan", position: [8, 0, 19] }, { op: "add_cast", id: "lee", kind: "person", name: "Lee", position: [28, 0, 28] },
  { op: "set_look", id: "mei", height: 1.7 }, { op: "set_look", id: "tan", height: 1.7 }, { op: "set_look", id: "lee", height: 1.7 },
  { op: "add_camera", id: "cam", name: "Front", focalLength: 35, aspect: 16 / 9, keyframes: [{ t: 0, position: [16, 1.6, 23], target: [16, 0.9, 16], focalLength: 35 }] },
  { op: "set_cut_list", cuts: [{ camera: "cam", start: 0, end: 12 }], duration: 12 }], { internal: true });

const rows = (page) => page.evaluate(() => [...document.querySelectorAll("#act-list li.act-row")].map((li) => `${li.querySelector("input").value} ${li.querySelector("span").textContent}`));
const open = async (page, id) => { await reveal(page, "#shoot-add-person"); await page.click(`#shoot-select-${id}`); await reveal(page, "#act-sentence"); };
const undo = async (page) => { await reveal(page, "#undo"); await page.click("#undo"); };
const text = (page, sel) => page.evaluate((s) => document.querySelector(s).textContent, sel);
// where everybody is at t: head [x, y, z] and, for somebody with a seat, [x, y, z, heading]
const at = async (page, t) => {
  await page.fill("#shoot-scrub", String(t));
  await page.waitForFunction((t) => ["acting", "seated"].every((k) => JSON.parse(document.getElementById("shoot-panel").dataset[k] || "{}").t === t), t);
  return page.evaluate(() => { const d = document.getElementById("shoot-panel").dataset; return { head: JSON.parse(d.acting).items, stood: JSON.parse(d.seated).items }; });
};
const near = (a, b, by) => Math.abs(a - b) <= by;
const turned = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);   // degrees between two headings
const bench = async (page) => { await page.locator("#toggle-outline").click(); await page.click('#outline-list button[data-id="bench-1"]'); await page.locator("#toggle-outline").click(); };
const picture = async (page, name) => { await page.waitForTimeout(1200); await page.locator("#viewport canvas").screenshot({ path: path.join(OUT, name) }); };
let sits = 0;   // when the sitting starts, read from the card

const result = await runPage([
  { name: "“sits on the bench”: they walk 3 m, turn round and sit on it", async run({ page, assert }) {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForSelector("#shoot-scrub");
    await open(page, "mei");
    assert.match(await page.getAttribute("#act-sentence", "data-tip"), /sits on the bench/);
    await page.fill("#act-sentence", "sits on the bench");
    await page.click("#act-do");
    const line = await text(page, "#act-understood");
    assert.match(line, /^I understood: walks \d\.\d m to the bench and sits down at [\d.]+ s\.$/);
    sits = Number(/at ([\d.]+) s/.exec(line)[1]);
    assert.deepEqual((await rows(page)).map((r) => r.replace(/^[\d.]+ /, "")), ["s · Sit down (bench)", "s · Sit (bench)"]);
    assert.match(await text(page, "#shoot-route-info"), /walks \d+ waypoints/);
    const start = await at(page, 0), mid = await at(page, 1), late = await at(page, 2), sat = await at(page, 8);
    assert.ok(near(start.stood.mei[0], 19, 0.05) && near(start.stood.mei[2], 16, 0.05), `starts where they were put: ${start.stood.mei}`);
    assert.ok(mid.stood.mei[0] < 18.5 && mid.stood.mei[0] > 16.5 && mid.head.mei[1] > 1.45, `walking, standing up: ${mid.stood.mei} head ${mid.head.mei}`);
    assert.ok(late.stood.mei[0] < mid.stood.mei[0] - 0.8, `still walking: ${mid.stood.mei} -> ${late.stood.mei}`);
    assert.ok(turned(mid.stood.mei[3], 0) > 45, `walking they face the way they go, not the way the bench does: ${mid.stood.mei[3]}`);
    // on the bench: seat top 0.55 m at z about 16.02, facing +z as the bench does
    assert.ok(turned(sat.stood.mei[3], 0) < 1, `turned their back to the bench: ${sat.stood.mei[3]}`);
    assert.ok(near(sat.stood.mei[0], 16, 0.8) && sat.stood.mei[2] > 16.1 && sat.stood.mei[2] < 16.6, `in front of the bench: ${sat.stood.mei}`);
    assert.ok(sat.head.mei[1] > 0.95 && sat.head.mei[1] < 1.35, `head at sitting height: ${sat.head.mei[1]}`);
    assert.ok(sat.head.mei[2] > 15.75 && sat.head.mei[2] < 16.3 && sat.head.mei[2] < sat.stood.mei[2], `head over the seat, behind the feet: ${sat.head.mei}`);
    await picture(page, "seats-bench.png");
  } },
  { name: "one Undo takes the walk and the sitting back together", async run({ page, assert }) {
    await undo(page);
    assert.deepEqual(await rows(page), []);
    assert.match(await text(page, "#shoot-route-info"), /has no route/);
    await page.fill("#shoot-scrub", "8");
    await page.waitForFunction(() => JSON.parse(document.getElementById("shoot-panel").dataset.seated || "{}").t === 8);
    assert.deepEqual(await page.evaluate(() => JSON.parse(document.getElementById("shoot-panel").dataset.seated).items), {});
    await page.click("#redo");
    assert.equal((await rows(page)).length, 2);
  } },
  { name: "the bench is moved: the sitter goes with it; removed: they sit where they stand", async run({ page, assert }) {
    const before = await at(page, 8);
    await bench(page);
    await page.locator("#toggle-inspector").click();
    await page.fill("#pos-x", "20"); await page.locator("#pos-x").press("Tab");
    await page.locator("#toggle-inspector").click();
    const after = await at(page, 8);
    assert.ok(near(after.stood.mei[0] - before.stood.mei[0], 4, 0.02) && near(after.head.mei[0] - before.head.mei[0], 4, 0.05), `went 4 m with the bench: ${before.head.mei} -> ${after.head.mei}`);
    assert.ok(near(after.head.mei[1], before.head.mei[1], 0.02), "still sitting");
    await undo(page);
    assert.ok(near((await at(page, 8)).stood.mei[0], before.stood.mei[0], 0.02), "Undo brings the bench and the sitter back");
    await bench(page);
    await reveal(page, "#delete"); await page.click("#delete");
    await page.waitForFunction(() => !Object.keys(JSON.parse(document.getElementById("shoot-panel").dataset.seated).items).length);
    await undo(page);
    assert.ok(near((await at(page, 8)).head.mei[1], before.head.mei[1], 0.02), "the bench is back and so is the seat under them");
  } },
  { name: "“Sit down” beside a chair sits them on the chair", async run({ page, assert }) {
    await page.fill("#shoot-scrub", "0");
    await open(page, "tan");
    await page.evaluate(() => { document.getElementById("act-pick").open = true; document.getElementById("act-group-sit").open = true; });
    assert.match(await page.getAttribute("#act-pick-sit-down", "data-tip"), /nearest free seat.*“sits on the bench”/);
    await page.click("#act-pick-sit-down");
    const list = await rows(page);
    assert.ok(list.some((r) => /Sit down \(chair\)$/.test(r)), JSON.stringify(list));
    const sat = await at(page, 8);
    assert.ok(near(sat.stood.tan[0], 8, 0.1) && near(sat.stood.tan[2], 17.9, 0.4), `on the chair: ${sat.stood.tan}`);
    assert.ok(sat.head.tan[1] > 0.95 && sat.head.tan[1] < 1.35, `head at sitting height: ${sat.head.tan[1]}`);
    await picture(page, "seats-chair.png");
  } },
  { name: "already sitting: “Sit and talk” keeps them on the chair, with no new walk; “sits on the floor” is not a seat", async run({ page, assert }) {
    await page.fill("#shoot-scrub", "8");
    await open(page, "tan");
    const route = await text(page, "#shoot-route-info"), before = await rows(page), was = await at(page, 8);
    await page.evaluate(() => { document.getElementById("act-pick").open = true; document.getElementById("act-group-sit").open = true; });
    await page.click("#act-pick-sit-talk");
    const now = await rows(page);
    assert.equal(now.length, before.length + 1, JSON.stringify(now));
    assert.match(now.at(-1), /^8 s · Sit and talk \(chair\)$/);
    assert.equal(await text(page, "#shoot-route-info"), route);
    const later = await at(page, 10);
    assert.ok(near(later.stood.tan[0], was.stood.tan[0], 0.05) && near(later.stood.tan[2], was.stood.tan[2], 0.05), `stays on the chair: ${was.stood.tan} -> ${later.stood.tan}`);
    await undo(page);
    await page.fill("#shoot-scrub", "0");
    await open(page, "lee");
    await page.fill("#act-sentence", "sits on the floor");
    await page.click("#act-do");
    assert.match(await text(page, "#act-understood"), /no ready movement for “sits on the floor”/);   // the ready one is as high as a chair; “Make it with AI” is offered
    assert.deepEqual(await rows(page), []);
  } },
  { name: "no such seat, and no seat near: one plain line says so", async run({ page, assert }) {
    await page.fill("#shoot-scrub", "0");
    await open(page, "lee");
    await page.fill("#act-sentence", "sits on the sofa");
    await page.click("#act-do");
    assert.equal(await text(page, "#act-understood"), "There is no free “sofa” to sit on in this world.");
    assert.deepEqual(await rows(page), []);
    await page.evaluate(() => { document.getElementById("act-pick").open = true; document.getElementById("act-group-sit").open = true; });
    await page.click("#act-pick-sit-down");
    assert.match(await page.evaluate(() => document.body.textContent), /Sit down from 0 s\. No free seat within 4 m, so they sit where they stand\./);
    assert.deepEqual(await rows(page), ["0 s · Sit down"]);
    await undo(page);
    await page.fill("#act-sentence", "sits down, then talks");
    await page.click("#act-do");
    assert.match(await text(page, "#act-understood"), /No free seat within 4 m, so they sit where they stand\./);
  } },
], { path: worldToFragment(WORLD), screenshot: "seats.png", timeout: 30000 });

process.exit(result.ok ? 0 : 1);
