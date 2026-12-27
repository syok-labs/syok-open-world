// e2e for living things, in headless Chrome: an animal's legs swing while it walks and rest when it has arrived; a camera can follow it;
// a car sent past a house by the Shoot panel is taken round it; a crowd is dressed person by person; a typed sentence dresses somebody
// without any model; Check shots says who is behind a house and which camera is under the ground. No network, no model call.
import path from "node:path";
import { runPage, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";

const apply = (w, ops) => applyOperations(w, ops, { internal: true });
const point = (who, i, x, z) => ({ op: "add_item", layer: "events", id: `route~${who}~${i}`, kind: "route_point", position: [x, 0, z] });
const speed = (who, v) => ({ op: "add_item", layer: "events", id: `route~${who}~speed`, kind: "route_speed", position: [v, 0, 0] });
const kf = (t, position, target) => ({ t, position, target, focalLength: 35 });
const world = apply(createWorld("Living things"), [
  { op: "add_item", layer: "build", id: "house-1", kind: "house", position: [-16, 0, -8] },
  { op: "add_cast", id: "animal_horse-1", kind: "animal_horse", name: "Bess", position: [-6, 0, 4] },
  point("animal_horse-1", 0, -6, 4), point("animal_horse-1", 1, 4, 4), speed("animal_horse-1", 2),
  { op: "add_cast", id: "vehicle-1", kind: "vehicle", name: "Van", position: [-28, 0, -8] },
  { op: "add_cast", id: "person-1", kind: "person", name: "Mei", position: [-16, 0, -15] },
  { op: "add_cast", id: "crowd-1", kind: "crowd", count: 14, position: [6, 0, 7] },
  { op: "add_camera", id: "cam-1", name: "Camera 1", keyframes: [kf(0, [-16, 1.6, 4], [-16, 1.2, -15])] },
  { op: "add_camera", id: "cam-2", name: "Camera 2", keyframes: [kf(0, [8, -1, 8], [0, 1, 0])] },
  { op: "set_cut_list", cuts: [{ camera: "cam-1", start: 0, end: 4 }, { camera: "cam-2", start: 4, end: 6 }], duration: 6 },
]);

const data = (page, id, name) => page.evaluate(([i, n]) => JSON.parse(document.getElementById(i)?.dataset[n] ?? "null"), [id, name]);
const scrub = (page, t) => page.evaluate((v) => { const s = document.getElementById("shoot-scrub"); s.value = String(v); s.dispatchEvent(new Event("input", { bubbles: true })); }, t);
const saved = (page) => page.click("#save").then(() => page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world)));
const items = (w, layer) => w.layers[layer].items;
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name) });
const swing = (gait) => Math.max(0, ...Object.entries(gait ?? {}).filter(([k]) => k.startsWith("leg")).map(([, v]) => Math.abs(v)));

const steps = [
  { name: "a walking horse swings its legs, and stands still on them once it has arrived", async run({ page, assert }) {
    await page.waitForFunction(() => document.getElementById("shoot-panel")?.dataset.gait);
    const seen = [];
    for (const t of [1, 1.25, 1.5]) { await scrub(page, t); seen.push((await data(page, "shoot-panel", "gait")).items["animal_horse-1"]); }
    assert.ok(Math.max(...seen.map(swing)) > 10, JSON.stringify(seen));
    assert.notDeepEqual(seen[0], seen[1]);
    await shot(page, "living-walk.png");
    await scrub(page, 6);
    assert.equal(swing((await data(page, "shoot-panel", "gait")).items["animal_horse-1"]), 0);
  } },
  { name: "a camera can follow the horse and a vehicle", async run({ page, assert }) {
    const options = await page.locator("#camrig-follow option").allTextContents();
    for (const who of ["Bess", "Van", "Mei"]) assert.ok(options.some((o) => o.includes(who)), `${who} is missing from ${options}`);
    await page.selectOption("#camrig-camera", "cam-1"); await page.selectOption("#camrig-follow", "animal_horse-1");
    const rig = await data(page, "camrig-panel", "rig");
    assert.match(JSON.stringify(rig), /animal_horse-1/);
    await scrub(page, 2);
    await page.click("#undo");
  } },
  { name: "a car sent from one side of a house to the other in the Shoot panel is taken round it", async run({ page, assert }) {
    await page.click("#shoot-select-vehicle-1");
    for (const x of [-28, -4]) { await page.fill("#shoot-wp-x", String(x)); await page.fill("#shoot-wp-z", "-8"); await page.click("#shoot-wp-add"); }
    await page.waitForFunction(() => /drives around/.test(document.getElementById("status").textContent));
    assert.match(await page.locator("#shoot-route-info").innerText(), /Van drives \d+ waypoints/);   // updated: a vehicle drives, it does not walk
    const points = items(await saved(page), "events").filter((i) => i.id.startsWith("route~vehicle-1~") && i.kind === "route_point");
    assert.ok(points.length > 2, `${points.length} points`);
    assert.ok(points.some((p) => Math.abs(p.position[2] + 8) > 3), "no point goes round the house");
    await shot(page, "living-drive.png");
  } },
  { name: "a typed sentence dresses Mei with no model, as one Undo step", async run({ page, assert }) {
    await page.fill("#nl-input", "give Mei a red jacket"); await page.press("#nl-input", "Enter");
    await page.waitForFunction(() => /Changed the top of Mei/.test(document.getElementById("nl-status")?.textContent));
    const look = () => saved(page).then((w) => items(w, "cast").find((c) => c.id === "person-1").look);
    assert.equal((await look())?.top, "#d62828");
    await page.click("#undo");
    assert.equal((await look())?.top, undefined);
  } },
  { name: "Check shots says who is behind the house and which camera is under the ground", async run({ page, assert }) {
    await page.click("#shoot-check");
    await page.waitForSelector("#shoot-check-results li");
    const lines = (await page.locator("#shoot-check-results li").allTextContents()).join("\n");
    assert.match(lines, /Mei is hidden behind the building house-1/);
    assert.match(lines, /Camera 2 is under the ground/);
    await page.locator("#shoot-check-results").scrollIntoViewIfNeeded();
    await shot(page, "living-check.png");
  } },
];
const r = await runPage(steps, { path: worldToFragment(world), timeout: 60000, screenshot: "living.png" });
if (!r.ok) process.exitCode = 1;
