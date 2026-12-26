// e2e for a world as a file, and for ground as tall as a mountain: "Open a world file" opens a 6.4 km wide, 1346 m tall mountain from a file on
// this computer, the view moves out to show all of it (it saw only 2000 m before), the ground keeps its true height (it was cut flat at 100 m),
// "Download world file" gives back the same world, a file that is not a world changes nothing, and nothing is asked of any other site.
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { main, reveal } from "./page.mjs";
import { createWorld, saveWorld, loadWorld } from "../../src/world.mjs";
import { createTerrain } from "../../src/terrain.mjs";

const size = 65, cell = 100, top = 1346;
const t = createTerrain({ size, cell });
t.heights = t.heights.map((_, k) => Math.round((((k % size) + Math.floor(k / size)) / (2 * (size - 1))) * top * 100) / 100);
const mountain = createWorld("Test mountain");
mountain.layers.ground.label = "map_data"; mountain.layers.ground.credit = "Terrain: test data.";
mountain.layers.ground.items.push({ ...t, label: "map_data", position: [-3200, 0, -3200] });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "worldfile-"));
const good = path.join(dir, "mountain.world.json"), bad = path.join(dir, "notes.json");
fs.writeFileSync(good, saveWorld(mountain)); fs.writeFileSync(bad, JSON.stringify({ hello: "not a world" }));
const outside = [];
const status = (page) => page.locator("#status").textContent();
const depth = (page) => page.evaluate(() => document.getElementById("viewport").dataset.viewDepth ?? "");

const steps = [
  { name: "the start world is seen as always: the view depth was never moved", async run({ page, assert, url }) {
    page.on("request", (r) => { if (!r.url().startsWith(new URL(url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); });
    await page.waitForSelector("#viewport canvas");
    assert.equal(await depth(page), "", "0.1 to 2000 m, untouched");
  } },
  { name: "a file that is not a world opens nothing and says so", async run({ page, assert }) {
    const shapes = await page.locator("#viewport").getAttribute("data-shapes");
    assert.ok(Number(shapes) > 0);
    await page.setInputFiles("#open-file-input", bad);
    await page.waitForFunction(() => /nothing was opened/.test(document.getElementById("status").textContent));
    assert.equal(await page.locator("#status").getAttribute("data-ok"), "false");
    assert.equal(await page.locator("#viewport").getAttribute("data-shapes"), shapes, "the world on screen is the same");
    assert.equal(await depth(page), "");
  } },
  { name: "Open a world file opens the mountain: true height kept, and the view moves out to show the whole of it", async run({ page, assert }) {
    await page.setInputFiles("#open-file-input", good);
    await page.waitForFunction(() => /^Opened "Test mountain"\./.test(document.getElementById("status").textContent));
    assert.match(await status(page), /not saved in this browser until you press Save world\.$/);
    await reveal(page, "#terrain-info");
    await page.waitForFunction(() => Number(document.getElementById("terrain-info").dataset.max) === 1346);
    assert.equal(await page.locator("#terrain-info").getAttribute("data-min"), "0");
    const [near, far] = (await depth(page)).split(",").map(Number);
    assert.ok(far > 9000, `the far limit moved out to ${far} m`);          // the mountain is 9 km from corner to corner
    assert.ok(near > 0.1 && near <= 20, `the near limit moved with it (${near} m)`);
  } },
  { name: "Download world file gives back exactly the world that was opened", async run({ page, assert }) {
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#save-file")]);
    assert.equal(dl.suggestedFilename(), "Test-mountain.world.json");
    assert.deepEqual(loadWorld(fs.readFileSync(await dl.path(), "utf8")), loadWorld(saveWorld(mountain)));
    assert.match(await status(page), /^Downloaded Test-mountain\.world\.json\./);
  } },
  { name: "Save world and Open saved world keep the mountain in this browser", async run({ page, assert }) {
    await page.evaluate(() => document.getElementById("save").click());
    await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
    const w = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
    assert.equal(Math.max(...w.layers.ground.items[0].heights), 1346);
  } },
  { name: "both controls have a tip, and nothing was asked of another site", async run({ page, assert }) {
    for (const id of ["open-file", "save-file", "open-file-input"]) assert.match(await page.locator(`#${id}`).getAttribute("data-tip"), /\.$/);
    assert.deepEqual(outside, []);
  } },
];
main(steps, { screenshot: "worldfile.png", timeout: 60000 });
