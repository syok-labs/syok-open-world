// e2e: a 3D scan put into a world arrives upright, standing on the world's ground (headless Chrome, software GL, no network).
// The scan is MADE UP (test/helpers/table-scan.mjs, a floor with a table, tilted and mostly upside down): it proves the page and the rule, not real captures.
import { runPage, reveal } from "./page.mjs";
import { plyFromPoints } from "../helpers/synthetic-splat.mjs";
import { tablePlace } from "../helpers/table-scan.mjs";
import { matrixFromEuler } from "../../src/splatlevel.mjs";
import { makeSplatItem } from "../../src/splatlayer.mjs";
import { createWorld } from "../../src/world.mjs";
import { worldToFragment } from "../../src/share.mjs";

const outside = [];
const beforeGoto = async (page, srv) => {
  await page.route("**/*", (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const TILT = matrixFromEuler([200, 30, 15]);
const byRows = (m, p) => [0, 1, 2].map((k) => m[k * 3] * p[0] + m[k * 3 + 1] * p[1] + m[k * 3 + 2] * p[2]);
const POINTS = tablePlace().map((q) => { const [x, y, z] = byRows(TILT, q); return { x, y, z, floor: q[1] === 0, rgb: q[1] === 0 ? [0.15, 0.55, 0.9] : [0.95, 0.85, 0.2], r: 0.1 }; });
const ply = (name, points) => ({ name, mimeType: "application/octet-stream", buffer: Buffer.from(plyFromPoints(points)) });
const PLACE = ply("place.ply", POINTS);
const COLUMN = ply("column.ply", Array.from({ length: 3000 }, (_, i) => ({ x: (i % 10) / 10, y: (i / 3000) * 8, z: (Math.floor(i / 10) % 10) / 10, rgb: [0.95, 0.85, 0.2], r: 0.05 })));

const P = "#captured-panel";
const data = (page) => page.evaluate(() => ({ ...document.getElementById("captured-panel").dataset }));
const status = (page) => page.locator("#captured-status").textContent();
const ready = (page, name) => page.waitForFunction((n) => { const d = document.getElementById("captured-panel").dataset; return d.file === n && d.state === "ready"; }, name, { timeout: 60000 });
async function open(page, url, world) {
  await page.goto("about:blank");
  await page.goto(url + await worldToFragment(world), { waitUntil: "load" });
  await page.waitForSelector("#captured-file", { state: "attached" });
}
/* where the file's points are drawn, by the placement the panel shows: { tilt: degrees between the floor's side and down, floor: its height, size } */
async function placed(page) {
  const d = await data(page), R = matrixFromEuler(JSON.parse(d.rotation)), at = JSON.parse(d.position), s = Number(d.scale);
  const world = POINTS.map((p) => ({ floor: p.floor, v: byRows(R, [p.x, p.y, p.z]).map((x, k) => x * s + at[k]) }));
  const up = byRows(R, byRows(TILT, [0, 1, 0]));
  const floor = world.filter((p) => p.floor).map((p) => p.v[1]);
  const size = Math.max(...[0, 1, 2].map((k) => Math.max(...world.map((p) => p.v[k])) - Math.min(...world.map((p) => p.v[k]))));
  return { tilt: (Math.acos(Math.min(1, up[1])) * 180) / Math.PI, floor: floor.reduce((a, b) => a + b, 0) / floor.length, size, above: world.filter((p) => !p.floor).every((p) => p.v[1] > 0) };
}

const steps = [
  { name: "a tilted scan arrives in an empty world upright, its own ground at height 0, and says so", async run({ page, url, assert }) {
    await open(page, url, createWorld("Scan"));
    await page.setInputFiles("#captured-file", PLACE);
    await ready(page, "place.ply");
    const p = await placed(page);
    assert.ok(p.tilt < 20, `tilt ${p.tilt}`);
    assert.ok(Math.abs(p.floor) < p.size / 10, `floor at ${p.floor} of size ${p.size}`);
    assert.ok(p.above, "the things on the floor are above the ground");
    assert.equal((await data(page)).levelMethod, "auto");
    assert.match(await status(page), /stood upright on the ground by the page/);
    assert.match(await page.locator("#captured-info").textContent(), /stood upright by the page \(ground at height 0\)/);
  } },
  { name: "you start inside it, and See it whole steps back until all of it is in view", async run({ page, assert }) {
    assert.match(await status(page), /You start inside it: press See it whole to step back\./);
    const p = await placed(page), away = async () => { const d = await data(page), e = JSON.parse(d.eye), at = JSON.parse(d.position); return Math.hypot(...e.map((v, k) => v - at[k])); };
    const near = await away();
    await reveal(page, "#captured-whole"); await page.click("#captured-whole");
    assert.ok(await away() > near * 1.5 && await away() > p.size / 2, `inside ${near}, whole ${await away()}, size ${p.size}`);
    assert.match(await status(page), /All of the scan is in view/);
  } },
  { name: "one Undo gives the file's own way back; Redo stands it up again", async run({ page, assert }) {
    await page.click("#undo");
    let d = await data(page);
    assert.deepEqual([d.label, d.rotation, d.position, d.levelled], ["captured", "[0,0,0]", "[0,0,0]", "false"]);
    await page.click("#redo");
    assert.ok((await placed(page)).tilt < 20);
  } },
  { name: "Upside down in the Splat Viewer is kept when the scan is opened in the world", async run({ page, url, assert }) {
    await open(page, url, createWorld("Flip"));
    await page.evaluate(() => { location.hash = "#/splat-viewer"; });
    await page.setInputFiles("#sv-file", PLACE);
    await page.waitForFunction(() => document.getElementById("route-splat-viewer").dataset.state === "ready", null, { timeout: 60000 });
    await page.check("#sv-flip");
    await page.click("#sv-more"); await page.click("#sv-open-scene");
    await ready(page, "place.ply");
    assert.ok((await placed(page)).tilt > 160);
  } },
  { name: "a place made by our own job opens where its first photo was taken: 0,0,0 in the file", async run({ page, url, assert }) {
    await open(page, url, createWorld("Made"));
    const name = "syok-scan-0123456789abcdef.ply";
    await page.setInputFiles("#captured-file", ply(name, tablePlace().map(([x, y, z]) => ({ x, y: y - 1.6, z: z - 3, rgb: [0.5, 0.5, 0.5], r: 0.1 }))));
    await ready(page, name);
    const d = await data(page), eye = JSON.parse(d.eye), at = JSON.parse(d.position);
    assert.ok(eye.every((v, k) => Math.abs(v - at[k]) < 0.01), `the eye is at ${eye}, the first photo at ${at}`);
    assert.ok(at[1] > 1 && at[1] < 2.2, `about 1.6 above the floor, got ${at[1]}`);
  } },
  { name: "a scan that is not wide and flat arrives the way the file has it, with one line saying it may need turning", async run({ page, url, assert }) {
    await open(page, url, createWorld("Column"));
    await page.setInputFiles("#captured-file", COLUMN);
    await ready(page, "column.ply");
    const d = await data(page);
    assert.deepEqual([d.rotation, d.position, d.levelled], ["[0,0,0]", "[0,0,0]", "false"]);
    assert.match(await status(page), /may need turning/);
  } },
  { name: "a world saved before this keeps its scan exactly where it was", async run({ page, url, assert }) {
    const old = createWorld("Old");
    old.layers.ground.items.push(makeSplatItem({ fileName: "place.ply", format: "ply", count: POINTS.length }));
    await open(page, url, old);
    await page.setInputFiles("#captured-file", PLACE);
    await ready(page, "place.ply");
    const d = await data(page);
    assert.deepEqual([d.rotation, d.position, d.scale, d.levelled, d.drawn], ["[0,0,0]", "[0,0,0]", "1", "false", "true"]);
    assert.doesNotMatch(await status(page), /upright|turning/);
    assert.equal(await page.getAttribute(P, "data-upright"), null);
  } },
  { name: "no request left this site", async run({ assert }) { assert.deepEqual(outside, []); } },
];
const r = await runPage(steps, { beforeGoto, screenshot: "scanworld.png", timeout: 30000 });
process.exit(r.ok ? 0 : 1);
