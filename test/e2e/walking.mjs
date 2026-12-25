// e2e for walking routes (Recast): people and animals go around buildings by themselves, through door openings, in one Undo step;
// the Walking map switch draws and changes nothing; with the library file blocked the page keeps working and says so. No network, no model call.
import fs from "node:fs"; import path from "node:path";
import { runPage, reveal, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { furnishRoomOp } from "../../src/interiors.mjs";
import { levelManifest } from "../../src/levelexport.mjs";
import { segmentCrossesWall } from "../../src/shotcheck.mjs";
import { worldToFragment } from "../../src/share.mjs";

let world = applyOperations(createWorld("Walking"), [
  { op: "add_item", layer: "build", id: "house-1", kind: "house", position: [20, 0, 0] },
  { op: "add_item", layer: "build", id: "tree-1", kind: "tree", position: [20, 0, 13] },
  { op: "add_cast", id: "person-1", kind: "person", name: "Along", position: [20, 0, -15] },
  { op: "add_cast", id: "person-2", kind: "person", name: "Mei", position: [7, 0, 0] },
  { op: "add_cast", id: "dog-1", kind: "animal_dog", name: "Rex", position: [23, 0, -15] },
]);
world = applyOperations(world, [furnishRoomOp({ width: 6, depth: 5, height: 3, style: "office", doors: [{ wall: "south", offset: 3 }], windows: [] }, "r")], { internal: true });

// the judge: the shot check's own wall test (segmentCrossesWall) on the collision boxes the level export writes; doors are openings
const kindOf = (w, source) => { const [layer, id] = source.split("/"); return w.layers[layer].items.find((i) => i.id === id)?.kind; };
const boxes = (w) => levelManifest(w).manifest.colliders.filter((c) => c.shape === "box" && !["door", "stairs"].includes(kindOf(w, c.source))).map((c) => {
  const a = (c.rotationY * Math.PI) / 180, co = Math.cos(a), s = Math.sin(a), hx = c.size[0] / 2, hz = c.size[2] / 2;
  return { y0: c.center[1] - c.size[1] / 2, y1: c.center[1] + c.size[1] / 2, ring: [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([x, z]) => [c.center[0] + x * co + z * s, c.center[2] - x * s + z * co]) };
});
const crosses = (w, pts) => pts.slice(1).some((p, i) => boxes(w).some((b) => segmentCrossesWall([pts[i][0], 0.6, pts[i][1]], [p[0], 0.6, p[1]], b)));

async function saved(page) {
  await page.evaluate(() => document.getElementById("save").click());
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  const w = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
  await page.evaluate(() => { document.getElementById("status").textContent = ""; });
  return w;
}
const route = (w, id) => w.layers.events.items.filter((i) => i.id.startsWith(`route~${id}~`) && i.kind === "route_point").map((i) => [i.position[0], i.position[2]]);
const undo = (page) => page.evaluate(() => document.getElementById("undo").click());
const shootStatus = (page) => page.evaluate(() => document.getElementById("shoot-status").textContent);
async function waypoint(page, id, [x, z]) {
  await reveal(page, "#shoot-select-" + id);
  await page.evaluate((i) => { const b = document.getElementById("shoot-select-" + i); if (b.getAttribute("aria-pressed") !== "true") b.click(); }, id);
  await reveal(page, "#shoot-wp-x");
  await page.fill("#shoot-wp-x", String(x)); await page.fill("#shoot-wp-z", String(z));
  await page.click("#shoot-wp-add");
}
const data = (page, k) => page.evaluate((key) => document.documentElement.dataset[key] ?? "", k);
// a signed-in bridge that only counts: nothing in this file may ask a model
const fakeInit = () => {
  window.__calls = 0;
  const fake = { signedIn: () => true, isPaid: () => true, signInUrl: () => "/app/", ready: async () => {}, account: () => null, api: async () => { window.__calls++; return { text: "[]" }; } };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const open = { path: worldToFragment(world), initScript: fakeInit, timeout: 30000 };
const outside = [];
const watch = async (page, srv) => { page.on("request", (r) => { if (!r.url().startsWith(new URL(srv.url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); }); };
let start;

const steps = [
  { name: "the walking map library is not loaded when the page opens", async run({ page, assert, responses }) {
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    start = await saved(page);
    assert.equal(await data(page, "walking"), "idle");
    assert.equal(responses.filter((r) => r.url.includes("vendor/recast")).length, 0);
  } },
  { name: "a person told to walk to a point behind a building gets a route that crosses no collision box, and the line says so; one Undo", async run({ page, assert }) {
    await waypoint(page, "person-1", [20, -15]);
    const one = await saved(page);
    await waypoint(page, "person-1", [20, 9]);
    await page.waitForFunction(() => /Route goes around 1 building/.test(document.documentElement.dataset.walkingNote ?? ""));
    await page.waitForFunction(() => document.documentElement.dataset.walking === "ready" && /walking map/.test(document.documentElement.dataset.walkingNote));
    const w = await saved(page), pts = route(w, "person-1");
    assert.ok(pts.length > 2, JSON.stringify(pts));
    assert.deepEqual([pts[0], pts.at(-1)], [[20, -15], [20, 9]], "the points the person chose are kept");
    assert.ok(!crosses(w, pts), JSON.stringify(pts));
    console.log("     first load to ready: " + (await data(page, "walkingMs")) + " ms");
    await undo(page);
    assert.deepEqual(route(await saved(page), "person-1"), route(one, "person-1"), "one Undo takes the point and its turns together");
    // with the library already there the route is walkable in the same change
    await waypoint(page, "person-1", [20, 9]);
    assert.match(await shootStatus(page), /Route goes around 1 building \(walking map\)\./);
    const again = await saved(page);
    assert.deepEqual(route(again, "person-1"), pts, "the same world gives the same route");
    await reveal(page, "#shoot-wp-remove"); await page.click("#shoot-wp-remove");
    assert.deepEqual(route(await saved(page), "person-1"), [[20, -15]], "removing the last point takes its turns too");
    await undo(page); await undo(page); await undo(page);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "in a room the route goes through the door opening", async run({ page, assert }) {
    await waypoint(page, "person-2", [7, 0]); await waypoint(page, "person-2", [0, 0.3]);
    const w = await saved(page), pts = route(w, "person-2");
    assert.ok(pts.length > 2 && !crosses(w, pts), JSON.stringify(pts));
    const through = pts.slice(1).map((p, i) => [pts[i], p]).filter(([a, b]) => (a[1] - 2.5) * (b[1] - 2.5) < 0)
      .map(([a, b]) => a[0] + ((b[0] - a[0]) * (2.5 - a[1])) / (b[1] - a[1])).filter((x) => Math.abs(x) < 3);
    assert.equal(through.length, 1, JSON.stringify(pts)); assert.ok(Math.abs(through[0]) < 0.6, String(through));
    await undo(page); await undo(page);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "an animal gets a walkable route too", async run({ page, assert }) {
    await waypoint(page, "dog-1", [20, -15]); await waypoint(page, "dog-1", [20, 9]);
    const w = await saved(page), pts = route(w, "dog-1");
    assert.ok(pts.length > 2 && !crosses(w, pts), JSON.stringify(pts));
    await undo(page); await undo(page);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "a typed sentence: 'Along walks to the tree' goes around the house; one Undo takes all of it back", async run({ page, assert }) {
    await page.evaluate(() => { document.getElementById("nl-status").textContent = ""; });
    await page.fill("#nl-input", "Along walks to the tree"); await page.press("#nl-input", "Enter");
    await page.waitForFunction(() => /Undo reverses it\./.test(document.getElementById("nl-status").textContent), null, { timeout: 60000 });
    assert.match(await page.evaluate(() => document.getElementById("nl-status").textContent), /Route goes around 1 building \(walking map\)\./);
    const w = await saved(page), pts = route(w, "person-1");
    assert.ok(Math.hypot(pts.at(-1)[0] - 20, pts.at(-1)[1] - 13) < 1.5, `she reaches the tree, under its crown: ${JSON.stringify(pts)}`);
    // the last step goes in under the tree's own box, so that box is left out of the judging; no other box may be crossed
    const noTree = { ...w, layers: { ...w.layers, build: { ...w.layers.build, items: w.layers.build.items.filter((i) => i.id !== "tree-1") } } };
    assert.ok(pts.length > 2 && !crosses(noTree, pts), JSON.stringify(pts));
    await undo(page);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "the Walking map switch draws the walkable ground, changes nothing and switches off again", async run({ page, assert }) {
    await page.evaluate(() => { location.hash = "#/scene-builder"; });
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.getElementById("view-walkmap").getAttribute("aria-pressed")), "false", "off by default");
    const before = await page.locator("#viewport canvas").first().screenshot();
    await page.click("#view-walkmap");
    await page.waitForFunction(() => Number(document.getElementById("view-walkmap").dataset.triangles) > 0);
    assert.match(await page.evaluate(() => document.getElementById("status").textContent), /Walking map on/);
    await page.waitForTimeout(600);
    const shown = await page.locator("#viewport canvas").first().screenshot();
    assert.ok(!shown.equals(before), "something is drawn");
    await page.screenshot({ path: path.join(OUT, "walking-map.png") });
    assert.deepEqual(await saved(page), start);
    await page.click("#view-walkmap");
    assert.equal(await page.evaluate(() => document.getElementById("view-walkmap").dataset.triangles ?? ""), "");
    assert.deepEqual(await saved(page), start);
  } },
  { name: "nothing was asked of any other site, and no model was called", async run({ page, assert }) { assert.deepEqual(outside, []); assert.equal(await page.evaluate(() => window.__calls), 0); } },
];

const blocked = [
  { name: "with the library file blocked the route still goes round, the line says so, and the switch says why it stays off", async run({ page, assert }) {
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    const from = await saved(page);
    await waypoint(page, "person-1", [20, -15]); await waypoint(page, "person-1", [20, 9]);
    await page.waitForFunction(() => document.documentElement.dataset.walking === "failed");
    await page.waitForFunction(() => /could not load in this browser/.test(document.getElementById("status").textContent));
    const w = await saved(page), pts = route(w, "person-1");
    assert.ok(pts.length > 2 && !crosses(w, pts), JSON.stringify(pts));
    await undo(page); await undo(page);
    assert.deepEqual(await saved(page), from);
    await page.keyboard.press("Escape");
    await page.click("#view-walkmap");
    await page.waitForFunction(() => document.getElementById("view-walkmap").getAttribute("aria-pressed") === "false");
    assert.equal(await page.evaluate(() => document.getElementById("view-walkmap").dataset.triangles ?? ""), "");
    assert.deepEqual(outside, []);
  } },
];

const a = await runPage(steps, { ...open, screenshot: "walking.png", beforeGoto: watch });
const b = await runPage(blocked, { ...open, screenshot: "walking-blocked.png", expectedFailures: [/request failed: .*recast-navigation\.wasm-compat\.js/, /console error: .*Failed to load resource/],
  beforeGoto: async (page, srv) => { await watch(page, srv); await page.route("**/recast-navigation.wasm-compat.js", (r) => r.abort()); } });
process.exit(a.ok && b.ok ? 0 : 1);
