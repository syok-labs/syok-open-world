// e2e for ground and buildings: a house moved onto a slope gets a level pad (one Undo); the Dig box's Bigger, Smaller and Fill back; a material
// on a rock block; a stream and lily pads from typed sentences with no model call; a furnished room has a ceiling seen from inside; the castle
// and a painted path are drawn; a person added on the castle is outside the house and on the hill. Nothing is asked of any other site.
import fs from "node:fs"; import path from "node:path";
import { main, reveal, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";
import { buildTemplate } from "../../src/templates.mjs";
import { buildingsOf, pointInBuilding } from "../../src/shotcheck.mjs";

// flat to the west; from 24 m east the ground rises 4 m in every 10
const slope = applyOperations(createWorld("Slope"), [{ op: "terrain_create", size: 65, cell: 1 }, { op: "add_item", layer: "build", id: "house-1", kind: "house", position: [10, 0, 32] }]);
const land = slope.layers.ground.items.find((i) => i.id === "terrain");
for (let j = 0; j < land.size; j++) for (let i = 0; i < land.size; i++) land.heights[j * land.size + i] = Math.max(0, (i - 24) * 0.4);
land.shaped = true;
// a room is furnished at the middle of the world; this camera stands in it and looks up
const room = applyOperations(createWorld("Room"), [{ op: "add_camera", id: "cam-a", name: "inside", keyframes: [{ t: 0, position: [0, 1.5, 1.5], target: [0, 2.9, -1], focalLength: 16 }] }]);
const path9 = applyOperations(createWorld("Path"), [{ op: "terrain_create", size: 33, cell: 2 }]);
const field = path9.layers.ground.items.find((i) => i.id === "terrain");
for (let j = 0; j < 33; j++) for (let i = 0; i < 33; i++) if (Math.abs(i - j) <= 1) field.materials[j * 33 + i] = 5;
field.shaped = true;

const outside = [];
async function saved(page) {
  await page.evaluate(() => { document.getElementById("status").textContent = ""; document.getElementById("save").click(); });
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  return page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
}
const undo = (page) => page.evaluate(() => document.getElementById("undo").click());
const items = (w, kind) => w.layers.build.items.filter((i) => i.kind === kind);
const height = (w, x, z) => { const t = w.layers.ground.items.find((i) => i.id === "terrain"); return t.heights[Math.round(z) * t.size + Math.round(x)]; };
const dig = async (page, name) => { await reveal(page, `#dig-${name}`); await page.click(`#dig-${name}`); return page.locator("#dig-status").textContent(); };
async function select(page, id) {
  await page.evaluate(() => { if (document.getElementById("outline").hidden) document.getElementById("toggle-outline").click(); });
  await page.click(`#outline button[data-id="${id}"]`);
  await page.evaluate(() => document.getElementById("toggle-outline").click());
}
async function say(page, sentence, expected) {
  await page.evaluate(() => { document.getElementById("nl-status").textContent = ""; });
  await page.fill("#nl-input", sentence); await page.press("#nl-input", "Enter");
  await page.waitForFunction((re) => new RegExp(re).test(document.getElementById("nl-status").textContent), expected, { timeout: 30000 });
}
const picture = (page, name) => page.screenshot({ path: path.join(OUT, name) });
const open = async (page, url, world) => { await page.goto("about:blank"); await page.goto(url + worldToFragment(world), { waitUntil: "load" }); await page.waitForSelector("#dig-panel[data-mounted=true]", { state: "attached" }); };

const steps = [
  { name: "a house moved onto a slope stands on a level pad, the line says so, and one Undo takes back both", async run({ page, assert, url }) {
    page.on("request", (r) => { if (!r.url().startsWith(new URL(url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); });
    await page.waitForSelector("#dig-panel[data-mounted=true]", { state: "attached" });
    const start = await saved(page);
    await select(page, "house-1");
    await page.evaluate(() => { if (document.getElementById("inspector").hidden) document.getElementById("toggle-inspector").click(); });
    await page.fill("#pos-x", "40"); await page.press("#pos-x", "Enter");
    await page.waitForFunction(() => /ground under it was levelled/.test(document.getElementById("status").textContent));
    const w = await saved(page), [house] = items(w, "house");
    assert.ok(house.position[1] > 5, `the house is up on the slope: ${house.position}`);
    for (const x of [36, 40, 44]) for (const z of [29, 32, 35]) assert.ok(Math.abs(height(w, x, z) - house.position[1]) < 0.02, `level at ${x},${z}: ${height(w, x, z)}`);
    await page.keyboard.press("Escape");
    await picture(page, "ground-pad.png");
    await undo(page);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "Dig: with no rock the buttons say what to do; Bigger, Smaller and Fill back change the block; a material is drawn on it", async run({ page, assert }) {
    assert.equal(await dig(page, "bigger"), "Add a rock block first, or press Cave.");
    await dig(page, "add");
    const first = items(await saved(page), "dig_block")[0];
    assert.match(await dig(page, "bigger"), /^Dig made the rock block bigger.*Undo reverses it\.$/);
    assert.ok(items(await saved(page), "dig_block")[0].size[0] > first.size[0]);
    assert.match(await dig(page, "smaller"), /^Dig made the rock block smaller/);
    await dig(page, "cave");
    assert.ok(items(await saved(page), "dig_block")[0].strokes.length > 0);
    assert.match(await dig(page, "fill-back"), /^Dig filled everything/);
    assert.deepEqual(items(await saved(page), "dig_block")[0].strokes, []);
    await undo(page);
    assert.ok(items(await saved(page), "dig_block")[0].strokes.length > 0, "one Undo brings the cave back");
    await select(page, first.id);
    await reveal(page, "#object-material");
    await page.selectOption("#object-material", "brick");
    assert.equal(items(await saved(page), "dig_block")[0].material, "brick");
    await reveal(page, "#dig-add");
    await picture(page, "ground-rock-brick.png");
  } },
  { name: "typed sentences add a stream and lily pads with no model call", async run({ page, assert, url }) {
    await open(page, url, createWorld("Water"));
    await say(page, "add a stream", "stream");
    await say(page, "add lily pads", "lily pads");
    const w = await saved(page);
    assert.equal(items(w, "stream").length, 1); assert.equal(items(w, "pond").length + w.layers.ground.items.filter((i) => i.kind === "pond").length, 1); assert.equal(items(w, "lily_pads").length, 1);
    await picture(page, "ground-water.png");
  } },
  { name: "a furnished room has a ceiling that the camera inside sees, and the view from above still sees into the room", async run({ page, assert, url }) {
    await open(page, url, room);
    await reveal(page, "#room-furnish");
    await page.click("#room-furnish");
    const w = await saved(page);
    assert.equal(items(w, "ceiling").length, 1);
    assert.ok(items(w, "window_frame").length >= 2);
    const frame = await page.evaluate(async () => {
      const detail = { shot: { cameraId: "cam-a", start: 0, end: 0.1 }, want: "ends" };
      document.dispatchEvent(new CustomEvent("syok-shot-render", { detail }));
      return (await detail.promise).first;
    });
    fs.writeFileSync(path.join(OUT, "ground-room-inside.png"), Buffer.from(frame.split(",")[1], "base64"));
    const sky = await page.evaluate(async (src) => {
      const i = new Image(); i.src = src; await i.decode(); const c = Object.assign(document.createElement("canvas"), { width: i.width, height: i.height }); const g = c.getContext("2d"); g.drawImage(i, 0, 0);
      const d = g.getImageData(0, 0, i.width, Math.floor(i.height / 4)).data; let blue = 0;
      for (let p = 0; p < d.length; p += 4) if (d[p + 2] - d[p] > 40) blue++;
      return blue / (d.length / 4);
    }, frame);
    assert.ok(sky < 0.02, `sky seen through the top of the room: ${sky}`);
    await picture(page, "ground-room-above.png");
  } },
  { name: "the castle stands on its hill, and a painted path is drawn", async run({ page, assert, url }) {
    await open(page, url, buildTemplate("castle_ground"));
    await picture(page, "ground-castle.png");
    await open(page, url, path9);
    await picture(page, "ground-path.png");
    assert.deepEqual(outside, []);
  } },
  { name: "Add person on the castle puts them outside the house, and they are drawn standing on the hill", async run({ page, assert, url }) {
    const world = applyOperations(buildTemplate("castle_ground"), [{ op: "add_camera", id: "cam-a", name: "court", keyframes: [{ t: 0, position: [-6, 36, 22], target: [-4, 6, 0], focalLength: 35 }] }]);
    await open(page, url, world);
    await reveal(page, "#shoot-add-person");
    await page.click("#shoot-add-person");
    const [person] = (await saved(page)).layers.cast.items;
    assert.equal(person.position[1], 0, "stored as standing on the ground");
    assert.ok(buildingsOf(world).every((b) => !pointInBuilding([person.position[0], b.y0 + 0.5, person.position[2]], b)), `not in a house: ${person.position}`);
    const frame = await page.evaluate(async () => {
      const detail = { shot: { cameraId: "cam-a", start: 0, end: 0.1 }, want: "ends" };
      document.dispatchEvent(new CustomEvent("syok-shot-render", { detail }));
      return (await detail.promise).first;
    });
    fs.writeFileSync(path.join(OUT, "ground-castle-person.png"), Buffer.from(frame.split(",")[1], "base64"));
  } },
];
await main(steps, { path: worldToFragment(slope), screenshot: "ground-build.png", timeout: 60000 });
