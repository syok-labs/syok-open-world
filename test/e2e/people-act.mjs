// e2e for people who move (software GL in headless Chrome):
//   1. a world with acts: a person sits down, another talks, a third walks; their heads say what they are doing
//   2. the same time shows the same picture twice
//   3. a recording poses everybody exactly as the view does at the same moment
//   4. without the movement files (offline) the page says so in one line and people still walk the older way
import path from "node:path";
import { runPage, OUT } from "./page.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { createWorld } from "../../src/world.mjs";
import { worldToFragment } from "../../src/share.mjs";
import { addWaypointOps } from "../../src/editor/shoot-panel.mjs";

let WORLD = applyOperations(createWorld("Acting people"), [{ op: "terrain_create", size: 33, cell: 1 },
  { op: "add_cast", id: "sitter", kind: "person", position: [14, 0, 16] }, { op: "add_cast", id: "talker", kind: "person", position: [16, 0, 16] }, { op: "add_cast", id: "walker", kind: "person", position: [18, 0, 14] },
  { op: "set_look", id: "sitter", bottom: "skirt", height: 1.7 }, { op: "set_look", id: "talker", bottom: "trousers", height: 1.7 }, { op: "set_look", id: "walker", bottom: "sarong", height: 1.7 },
  { op: "act_person", id: "sitter", acts: [{ do: "sit down", at: 0.5 }, { do: "sit", at: 1.8 }] }, { op: "act_person", id: "talker", acts: [{ do: "talk", at: 0 }, { do: "phone", at: 2 }] },
  { op: "add_camera", id: "cam", name: "Front", focalLength: 35, aspect: 16 / 9, keyframes: [{ t: 0, position: [16, 1.6, 23], target: [16, 0.9, 16], focalLength: 35 }] },
  { op: "set_cut_list", cuts: [{ camera: "cam", start: 0, end: 3 }], duration: 3 }], { internal: true });
for (const p of [[18, 14], [18, 22]]) WORLD = applyOperations(WORLD, addWaypointOps(WORLD, "walker", p), { internal: true });

const at = async (page, t) => {
  await page.fill("#shoot-scrub", String(t));
  await page.waitForFunction((t) => { const d = JSON.parse(document.getElementById("shoot-panel").dataset.acting || "{}"); return d.t === t && Object.keys(d.items || {}).length === 3; }, t);
  return page.evaluate(() => JSON.parse(document.getElementById("shoot-panel").dataset.acting).items);
};
const picture = async (page, name) => { await page.waitForTimeout(1500); const box = await page.locator("#viewport canvas").boundingBox();   // below the step buttons that float over the top of the view
  return page.screenshot({ path: path.join(OUT, name), clip: { x: box.x, y: box.y + 70, width: box.width, height: box.height - 70 } }); };

const moving = await runPage([
  { name: "a person sits down, one talks, one walks", async run({ page, assert }) {
    await page.waitForSelector("#shoot-scrub");
    const stand = await at(page, 0.25), mid = await at(page, 1.2), sat = await at(page, 2.5);
    assert.ok(stand.sitter[1] > 1.4, `standing head ${stand.sitter[1]}`);
    assert.ok(sat.sitter[1] < stand.sitter[1] - 0.25 && mid.sitter[1] < stand.sitter[1] && mid.sitter[1] > sat.sitter[1] - 0.05, `sitting down: ${stand.sitter[1]} ${mid.sitter[1]} ${sat.sitter[1]}`);
    assert.ok(mid.talker[1] > 1.35, "the talker stays up");
    assert.notDeepEqual(stand.talker, mid.talker, "the talker moves");
    assert.ok(sat.walker[2] > stand.walker[2] + 2, `the walker goes on: ${stand.walker[2]} -> ${sat.walker[2]}`);
  } },
  { name: "the same moment is the same picture", async run({ page, assert }) {
    await at(page, 0.25); const stood = await picture(page, "people-act-stand.png");
    await at(page, 2.5); const a = await picture(page, "people-act-sit.png");
    await at(page, 1); await at(page, 2.5); const b = await picture(page, "people-act-sit-again.png");
    assert.ok(a.equals(b), "two pictures of one moment differ");
    assert.ok(!a.equals(stood), "nothing changed between standing and sitting");
  } },
  { name: "a recording poses everybody as the view does", async run({ page, assert }) {
    const dls = []; page.on("download", (d) => dls.push(d));
    await page.click("#record");
    await page.waitForFunction(() => document.documentElement.dataset.recorded || /Recording stopped|cannot write any video/.test(document.getElementById("record-status").textContent), null, { timeout: 280000 });
    assert.ok(await page.evaluate(() => document.documentElement.dataset.recorded), await page.locator("#record-status").innerText());
    const drawn = await page.evaluate(() => JSON.parse(document.getElementById("shoot-panel").dataset.actingRender));
    for (const t of [0.25, 1, 2, 2.75]) assert.deepEqual(drawn[String(t)], await at(page, t), `at ${t} s`);
    await page.waitForTimeout(1000);
  } },
], { path: worldToFragment(WORLD), screenshot: "people-act.png", timeout: 290000 });

const offline = await runPage([
  { name: "without the movement files the page says so and people still walk", async run({ page, assert }) {
    await page.waitForSelector("#shoot-scrub");
    await page.waitForFunction(() => /older, simpler way/.test(document.body.textContent));
    await page.fill("#shoot-scrub", "1");
    await page.waitForFunction(() => JSON.parse(document.getElementById("shoot-panel").dataset.pose || "{}").t === 1);
    assert.deepEqual(await page.evaluate(() => JSON.parse(document.getElementById("shoot-panel").dataset.acting).items), {});
  } },
], { path: worldToFragment(WORLD), screenshot: "people-act-offline.png", timeout: 120000,
  beforeGoto: (page) => page.route("**/movements/*.bin", (r) => r.fulfill({ status: 404, body: "" })),
  expectedFailures: [/HTTP 404: .*movements\/[a-z]+\.bin/, /console error: Failed to load resource.*404/] });

process.exit(moving.ok && offline.ok ? 0 : 1);
