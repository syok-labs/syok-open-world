// e2e for effects and weather: rain stops under cover and in rooms, roads turn white in snow, effects are changed and removed by sentence and
// kept out of buildings, their sounds play only after the tick, the sample tiles move, and View Maker draws effects and weather. No network.
import path from "node:path";
import fs from "node:fs";
import { main, reveal, goRoute, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";

const item = (id, kind, x, z, more = {}) => ({ op: "add_item", layer: "build", id, kind, position: [x, 0, z], ...more });
const camera = { op: "add_camera", id: "cam-a", name: "front", keyframes: [{ t: 0, position: [0, 1.6, 4], target: [0, 1.3, -6], focalLength: 24 }] };
const rain = { op: "set_sky", weather: "rain", amount: 1 };
// looking down, so that every part of the picture is below a wall or a roof
const down = { op: "add_camera", id: "cam-a", name: "down", keyframes: [{ t: 0, position: [0, 3.8, 4], target: [0, 0, 0], focalLength: 18 }] };
// a floor to look at: nothing below it is ever seen
const floor = item("floor-1", "road", 0, 0, { params: { length: 80, width: 80 } });
const open = applyOperations(createWorld("Open air"), [floor, down, rain]);
const room = applyOperations(createWorld("A room"), [
  { op: "furnish_room", prefix: "room", origin: [0, 0, 0], room: { width: 16, depth: 16, height: 4, style: "living", doors: [{ wall: "south", offset: 8 }], windows: [] } },
  floor, down, rain], { internal: true });
const canopy = applyOperations(createWorld("A canopy"), [item("roof-1", "warehouse", 0, -6, { params: { width: 60, depth: 40, height: 6 } }), floor, down, rain]);
const road = applyOperations(createWorld("A road"), [item("road-1", "road", 0, 0, { params: { length: 30, width: 20 } }),
  { op: "add_camera", id: "cam-a", name: "down", keyframes: [{ t: 0, position: [0, 9, 0.1], target: [0, 0, 0], focalLength: 35 }] }]);
const yard = applyOperations(createWorld("Yard"), [item("house-1", "house", 0, 0), item("shop-1", "shop", 13, 0),
  { op: "add_camera", id: "cam-a", name: "front", keyframes: [{ t: 0, position: [3, 6, 22], target: [3, 1.5, 0], focalLength: 30 }] }]);

const goto = async (page, url, world) => {
  await page.goto("about:blank"); await page.goto(url + worldToFragment(world));   // a fresh load each time
  await page.waitForSelector("#effects-panel[data-mounted=true]", { state: "attached" });
  await page.waitForFunction((n) => document.getElementById("world-name")?.textContent.includes(n), world.name);
};
async function saved(page) {
  await page.evaluate(() => document.getElementById("save").click());
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  const w = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
  await page.evaluate(() => { document.getElementById("status").textContent = ""; });
  return w;
}
const effects = (w) => w.layers.events.items.filter((i) => i.kind === "effect");
async function say(page, sentence, until = /Undo (reverses it|brings (it|them) back)\.$/) {
  await page.evaluate(() => { document.getElementById("nl-status").textContent = ""; });
  await page.fill("#nl-input", sentence); await page.press("#nl-input", "Enter");
  await page.waitForFunction(([s, f]) => new RegExp(s, f).test(document.getElementById("nl-status").textContent), [until.source, until.flags], { timeout: 30000 });
  return page.evaluate(() => document.getElementById("nl-status").textContent);
}
const undo = (page) => page.evaluate(() => document.getElementById("undo").click());
// one frame of the camera's clip at time t, as the recorder draws it
const shot = (page, t) => page.evaluate(async (t) => {
  const detail = { shot: { cameraId: "cam-a", start: t, end: t + 0.1 }, want: "ends" };
  document.dispatchEvent(new CustomEvent("syok-shot-render", { detail }));
  return (await detail.promise).first;
}, t);
// share of pixels that differ between two pictures, and the middle brightness of the second
const compare = (page, a, b) => page.evaluate(async ([a, b]) => {
  const read = async (src) => { const i = new Image(); i.src = src; await i.decode(); const c = Object.assign(document.createElement("canvas"), { width: i.width, height: i.height }); const g = c.getContext("2d"); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height); };
  const x = await read(a), y = await read(b), light = [];
  let n = 0;
  for (let p = 0; p < x.data.length; p += 4) if (Math.abs(x.data[p] - y.data[p]) + Math.abs(x.data[p + 1] - y.data[p + 1]) + Math.abs(x.data[p + 2] - y.data[p + 2]) > 18) n++;
  for (let v = Math.floor(y.height * 0.35); v < y.height * 0.65; v += 3) for (let u = Math.floor(y.width * 0.35); u < y.width * 0.65; u += 3) { const p = (v * y.width + u) * 4; light.push((y.data[p] + y.data[p + 1] + y.data[p + 2]) / 3); }
  light.sort((m, k) => m - k);
  return { share: n / (x.data.length / 4), light: light[light.length >> 1] };
}, [a, b]);
const roofs = (page) => page.evaluate(() => Number(document.getElementById("viewport").dataset.roofCells || 0));
const falling = async (page) => { const a = await shot(page, 0.2), b = await shot(page, 0.45); return (await compare(page, a, b)).share; };
let openShare = 0;

const steps = [
  { name: "rain moves in the open, and none falls inside a furnished room or under a big roof", async run({ page, assert, url }) {
    await goto(page, url, open);
    openShare = await falling(page);
    fs.writeFileSync(path.join(OUT, "fxw-open.png"), Buffer.from((await shot(page, 0.2)).split(",")[1], "base64"));
    console.log(`     open air: ${openShare.toFixed(4)} of the picture moves`);
    assert.ok(openShare > 0.003, `rain in the open: ${openShare}`);
    for (const [name, world] of [["room", room], ["roof", canopy]]) {
      await goto(page, url, world);
      const share = await falling(page);
      fs.writeFileSync(path.join(OUT, `fxw-${name}.png`), Buffer.from((await shot(page, 0.2)).split(",")[1], "base64"));
      console.log(`     ${name}: ${share.toFixed(4)} of the picture moves (open air ${openShare.toFixed(4)}), ${await roofs(page)} covered spots`);
      assert.ok(share < openShare / 20, `${name}: ${share}`);
      assert.ok(await roofs(page) > 100);
    }
  } },
  { name: "snow turns a road of the Build layer white", async run({ page, assert, url }) {
    await goto(page, url, road);
    const clear = await shot(page, 0.2);
    await say(page, "make it snow hard", /snow/i);
    const snowy = await shot(page, 0.2);
    const before = (await compare(page, clear, clear)).light, after = (await compare(page, clear, snowy)).light;
    console.log(`     road brightness ${before} then ${after}`);
    assert.ok(before < 130 && after > before + 60, `${before} -> ${after}`);
  } },
  { name: "a campfire asked for in the middle is beside the house, not in it", async run({ page, assert, url }) {
    await goto(page, url, yard);
    const message = await say(page, "add a campfire in the middle of the view");
    assert.match(message, /in the middle of your view(, just outside the \w+ so it is not inside)?\./);
    const [x, , z] = effects(await saved(page))[0].position;
    assert.ok(!(Math.abs(x) < 4 && Math.abs(z) < 3) && !(Math.abs(x - 13) < 4 && Math.abs(z) < 4), `not inside: ${x}, ${z}`);
  } },
  { name: "change and remove by sentence, one Undo step each", async run({ page, assert }) {
    await say(page, "add thick smoke by the shop");
    const start = await saved(page);
    await say(page, "make the smoke bigger");
    assert.equal(effects(await saved(page)).find((e) => e.effect === "thick_smoke").size, 1.5);
    await undo(page);
    assert.deepEqual(await saved(page), start);
    assert.match(await say(page, "put out the fire"), /^Removed the campfire\. Undo brings it back\./);
    assert.deepEqual(effects(await saved(page)).map((e) => e.effect), ["thick_smoke"]);
    await undo(page);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "sound is off until ticked, then fire and rain are playing and a blast sounds; unticking stops it", async run({ page, assert }) {
    await say(page, "make it rain", /rain/i);
    await reveal(page, "#effects-sound");
    const box = page.locator("#effects-sound").locator("..");
    assert.equal(await page.isChecked("#effects-sound"), false);
    assert.equal(await box.getAttribute("data-playing"), null);
    await page.check("#effects-sound");
    await page.waitForFunction(() => document.getElementById("effects-sound").parentElement.dataset.playing === "fire rain", null, { timeout: 15000 })
      .catch(async () => { throw new Error(`playing ${await box.getAttribute("data-playing")}: ${JSON.stringify(effects(await saved(page)))} ${await page.textContent("#effects-status")}`); });
    await say(page, "add an explosion after 1 seconds");
    await page.waitForFunction(() => Number(document.getElementById("effects-sound").parentElement.dataset.shots) > 0, null, { timeout: 90000 });
    await page.screenshot({ path: path.join(OUT, "fxw-scene.png") });
    await page.uncheck("#effects-sound");
    assert.equal(await box.getAttribute("data-playing"), "");
  } },
  { name: "the sample tiles move", async run({ page, assert }) {
    await reveal(page, "#effects-kinds");
    await page.click('#effects-kinds button[data-group="Sample effects"]');
    await page.waitForFunction(() => [...document.querySelectorAll("#effects-tiles button")].every((b) => b.dataset.frame !== undefined), null, { timeout: 120000 });
    for (const id of ["efk_laser1", "efk_laser2", "efk_ring1"]) {
      const seen = new Set();
      for (let i = 0; i < 20 && seen.size < 3; i++) { seen.add(await page.evaluate((id) => document.querySelector(`#effects-tiles button[data-effect="${id}"] canvas`).toDataURL(), id)); await page.waitForTimeout(170); }
      assert.ok(seen.size >= 3, `${id} shows ${seen.size} different pictures`);
    }
    await page.locator("#effects-tiles").screenshot({ path: path.join(OUT, "fxw-tiles.png") });
  } },
  { name: "View Maker draws the effects and the rain of the world, and they move", async run({ page, assert }) {
    await goRoute(page, "view-maker");
    await page.click("#vm-world-scene");
    await page.waitForFunction(() => Number(document.getElementById("vm-view").dataset.effectParticles) > 50 && Number(document.getElementById("vm-view").dataset.roofCells) > 100, null, { timeout: 90000 });
    const a = await page.locator("#vm-view canvas:visible").screenshot();
    await page.waitForTimeout(700);
    const b = await page.locator("#vm-view canvas:visible").screenshot();
    assert.ok(!a.equals(b), "the picture moves");
    await page.screenshot({ path: path.join(OUT, "fxw-viewmaker.png") });
  } },
];

await main(steps, { screenshot: "effects-weather.png", timeout: 60000 });
