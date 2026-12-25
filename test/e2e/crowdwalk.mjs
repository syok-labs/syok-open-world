// e2e for crowds on the move (Recast): a crowd with a route walks person by person around a house, a recording waits for that, and with
// the library file blocked, or never answering, the crowd moves as one block, the page says so and the recording is still made.
// A crowd with no route loads nothing. No network, no model call.
import { runPage } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";
import { addCameraOps, cutOps } from "../../src/editor/shoot-panel.mjs";

const point = (i, x, z) => ({ op: "add_item", layer: "events", id: `route~crowd-1~${i}`, kind: "route_point", position: [x, 0, z] });
let world = applyOperations(createWorld("Square"), [
  { op: "add_item", layer: "build", id: "house-1", kind: "house", position: [0, 0, 0] },
  { op: "add_cast", id: "crowd-1", kind: "crowd", count: 12, position: [0, 0, -9] },
  point(0, 0, -9), point(1, 0, 9), { op: "add_item", layer: "events", id: "route~crowd-1~speed", kind: "route_speed", position: [6, 0, 0] },
]);
const cam = addCameraOps(world, { position: [14, 12, 20], target: [0, 0, 0] });   // one camera and a two second clip
world = applyOperations(world, cam.ops);
world = applyOperations(world, cutOps(world, [{ camera: cam.id, start: 0, end: 2 }], 2));
const open = { path: worldToFragment(world), timeout: 60000 };
const outside = [];
const watch = async (page, srv) => { page.on("request", (r) => { if (!r.url().startsWith(new URL(srv.url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); }); };
const crowd = async (page) => JSON.parse(await page.evaluate(() => document.getElementById("shoot-panel")?.dataset.crowd ?? "null"));
const scrub = (page, t) => page.evaluate((v) => { const s = document.getElementById("shoot-scrub"); s.value = String(v); s.dispatchEvent(new Event("input", { bubbles: true })); }, t);
const inHouse = (list) => list.filter(([x, z]) => Math.abs(x) < 4 && Math.abs(z) < 3).length;

const steps = [
  { name: "a crowd with a route walks person by person, around the house, and the page says so", async run({ page, assert }) {
    await page.waitForFunction(() => document.getElementById("shoot-panel")?.dataset.crowd);
    assert.match(await page.evaluate(() => document.getElementById("status").textContent), /walk one by one/);
    const first = await crowd(page);
    assert.equal(first.people.length, 12);
    const seen = [];
    for (const t of [0.5, 1, 1.5, 2]) { await scrub(page, t); const c = await crowd(page); assert.equal(inHouse(c.people), 0, `at ${t} s`); seen.push(c.people); }
    const step = (i) => [seen[3][i][0] - first.people[i][0], seen[3][i][1] - first.people[i][1]];
    assert.ok(new Set(first.people.map((_, i) => step(i).map((v) => v.toFixed(1)).join())).size > 6, "they do not move as one block");
    await scrub(page, 1); assert.deepEqual((await crowd(page)).people, seen[1], "the same time shows the same places");
  } },
  { name: "a recording is made with the crowd walking", async run({ page, assert }) {
    await page.locator("#record").click();
    await page.waitForFunction(() => document.documentElement.dataset.recorded || /Recording stopped|cannot write any video/.test(document.getElementById("record-status").textContent), null, { timeout: 200000 });
    const info = JSON.parse(await page.evaluate(() => document.documentElement.dataset.recorded));
    assert.equal(info.frames, 48); assert.ok(info.clipBytes > 1000);
    assert.equal((await crowd(page)).people.length, 12);
    assert.deepEqual(outside, []);
  } },
];
const record = async (page) => {
  await page.locator("#record").click();
  await page.waitForFunction(() => document.documentElement.dataset.recorded || /Recording stopped|cannot write any video/.test(document.getElementById("record-status").textContent), null, { timeout: 200000 });
  return JSON.parse(await page.evaluate(() => document.documentElement.dataset.recorded));
};
const oneBlock = (how) => [
  { name: `with the library file ${how} a recording is still made, the crowd moves as one block, and the page says so`, async run({ page, assert }) {
    const info = await record(page);
    assert.equal(info.frames, 48); assert.ok(info.clipBytes > 1000);
    assert.match(await page.evaluate(() => document.getElementById("status").textContent), /moves as one block/);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.walking), "failed");
    assert.equal(await crowd(page), null);
    assert.equal(await page.evaluate(() => document.getElementById("shoot-panel").dataset.cast), "1", "the crowd is still there");
    assert.deepEqual(outside, []);
  } },
];
const asked = [];
const still = [
  { name: "a crowd with no route loads nothing and is recorded as before", async run({ page, assert }) {
    const info = await record(page);
    assert.equal(info.frames, 48);
    assert.equal(await crowd(page), null);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.walking), "idle");
    assert.deepEqual(asked, []);
    assert.deepEqual(outside, []);
  } },
];
const stillWorld = applyOperations(world, ["0", "1", "speed"].map((n) => ({ op: "remove_item", layer: "events", id: `route~crowd-1~${n}` })));
const a = await runPage(steps, { ...open, screenshot: "crowdwalk.png", beforeGoto: watch });
const LIB = "**/recast-navigation.wasm-compat.js";
const b = await runPage(oneBlock("blocked"), { ...open, screenshot: "crowdwalk-blocked.png", expectedFailures: [/request failed: .*recast-navigation\.wasm-compat\.js/, /console error: .*Failed to load resource/],
  beforeGoto: async (page, srv) => { await watch(page, srv); await page.route(LIB, (r) => r.abort()); } });
const c = await runPage(oneBlock("never answering"), { ...open, screenshot: "crowdwalk-hung.png", expectedFailures: [{ re: /request failed: .*recast-navigation\.wasm-compat\.js/, optional: true }],
  beforeGoto: async (page, srv) => { await watch(page, srv); await page.route(LIB, () => {}); } });
const d = await runPage(still, { ...open, path: worldToFragment(stillWorld), screenshot: "crowdwalk-still.png",
  beforeGoto: async (page, srv) => { await watch(page, srv); page.on("request", (r) => { if (/vendor\/recast/.test(r.url())) asked.push(r.url()); }); } });
process.exit(a.ok && b.ok && c.ok && d.ok ? 0 : 1);
