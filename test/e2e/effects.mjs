// e2e for the Effects picker: effects added from the box and by sentence are seen in the view and in the recorder's own frames, the same
// time gives the same picture twice, one Undo removes one effect, Save and Load keep them, a sample effect and a person's own Effekseer
// file are played by the vendored runtime, nothing is asked of any other site, and the box fits a 390 px screen.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
import { main, reveal, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";

const samples = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../site/vendor/effekseer/samples");
const world = applyOperations(createWorld("Camp"), [
  { op: "add_item", layer: "build", id: "tent-1", kind: "tent", position: [0, 0, 0] },
  { op: "add_item", layer: "build", id: "house-1", kind: "house", position: [-9, 0, -4] },
  { op: "add_camera", id: "cam-a", name: "front", keyframes: [{ t: 0, position: [0, 5, 13], target: [0, 1.2, 0], focalLength: 30 }] },
]);
const outside = [];

async function saved(page) {
  await page.evaluate(() => document.getElementById("save").click());
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  const w = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
  await page.evaluate(() => { document.getElementById("status").textContent = ""; });
  return w;
}
const effects = (w) => w.layers.events.items.filter((i) => i.kind === "effect");
const shot = (page, t) => page.evaluate(async (t) => {
  const detail = { shot: { cameraId: "cam-a", start: t, end: t + 0.1 }, want: "ends" };
  document.dispatchEvent(new CustomEvent("syok-shot-render", { detail }));
  return (await detail.promise).first;
}, t);
// how many pixels differ between two recorded frames, and the middle of the part that differs (as fractions of the picture)
const diff = (page, a, b) => page.evaluate(async ([a, b]) => {
  const read = async (src) => { const i = new Image(); i.src = src; await i.decode(); const c = Object.assign(document.createElement("canvas"), { width: i.width, height: i.height }); const g = c.getContext("2d"); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height); };
  const x = await read(a), y = await read(b);
  let n = 0, sx = 0, sy = 0;
  for (let p = 0; p < x.data.length; p += 4) {
    if (Math.abs(x.data[p] - y.data[p]) + Math.abs(x.data[p + 1] - y.data[p + 1]) + Math.abs(x.data[p + 2] - y.data[p + 2]) < 24) continue;
    n++; sx += (p / 4) % x.width; sy += Math.floor(p / 4 / x.width);
  }
  return { n, x: n ? sx / n / x.width : 0, y: n ? sy / n / x.height : 0 };
}, [a, b]);
async function say(page, sentence) {
  await page.evaluate(() => { document.getElementById("nl-status").textContent = ""; });
  await page.fill("#nl-input", sentence); await page.press("#nl-input", "Enter");
  await page.waitForFunction(() => /Undo reverses it\.$/.test(document.getElementById("nl-status").textContent), null, { timeout: 30000 });
  return page.evaluate(() => document.getElementById("nl-status").textContent);
}
const undo = (page) => page.evaluate(() => document.getElementById("undo").click());
const viewShot = (page) => page.locator("#viewport canvas").screenshot();
const particles = (page, n) => page.waitForFunction((n) => document.getElementById("viewport").dataset.effects === n, String(n));
let empty, start, fire;

const steps = [
  { name: "the Effects box is mounted and nothing of the effect player is loaded", async run({ page, assert, url }) {
    page.on("request", (r) => { if (!r.url().startsWith(new URL(url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForSelector("#effects-panel[data-mounted=true]", { state: "attached" });
    start = await saved(page);
    assert.equal(effects(start).length, 0);
    assert.equal(await page.evaluate(() => typeof globalThis.effekseer), "undefined");
    empty = await shot(page, 2);
    assert.equal(await shot(page, 2), empty, "a frame without effects repeats too");
  } },
  { name: "Add from the box: a campfire shows in the view and in the recorder's frame, the same time gives the same frame, one Undo removes it", async run({ page, assert }) {
    await reveal(page, "#effects-add");
    const before = await viewShot(page);
    await page.click('#effects-tiles button[data-effect="campfire"]');
    await page.click("#effects-add");
    await particles(page, 1);
    // updated: the middle of this camp's view falls in the house, and an effect nobody pointed anywhere is now put just outside it
    assert.match(await page.locator("#effects-status").textContent(), /^Added a campfire in the middle of your view, just outside the house so it is not inside\. Undo reverses it\.$/);
    await page.waitForFunction(() => Number(document.getElementById("viewport").dataset.effectParticles) > 50);
    assert.ok(!before.equals(await viewShot(page)), "the view changed");
    const w = await saved(page);
    assert.equal(effects(w).length, 1);
    assert.equal(effects(w)[0].effect, "campfire");
    const [fx, , fz] = effects(w)[0].position;
    assert.ok(!(fx > -13 && fx < -5 && fz > -7 && fz < -1), `not inside the house: ${fx},${fz}`);
    await undo(page);
    assert.deepEqual(await saved(page), start);
    await particles(page, 0);
    await page.evaluate(() => document.getElementById("redo").click());
    assert.deepEqual(await saved(page), w);
    await undo(page);
  } },
  { name: "'a campfire by the tent' places it there by itself; it is in the recorded frame, near the tent, and repeats exactly", async run({ page, assert }) {
    const msg = await say(page, "a campfire by the tent");
    assert.match(msg, /^Added a campfire beside the tent\./);
    fire = await saved(page);
    const [x, , z] = effects(fire)[0].position;
    assert.ok(Math.abs(x) < 0.5 && z > 1 && z < 6, `in front of the tent: ${x},${z}`);
    const a = await shot(page, 2), b = await shot(page, 2), later = await shot(page, 2.5);
    assert.equal(a, b, "the same time, the same picture");
    assert.notEqual(a, later, "the flames move");
    const d = await diff(page, empty, a);
    assert.ok(d.n > 1500, `pixels changed: ${d.n}`);
    assert.ok(d.x > 0.3 && d.x < 0.7 && d.y > 0.3, `where the fire is: ${d.x},${d.y}`);
    fs.writeFileSync(path.join(OUT, "effects-campfire.png"), Buffer.from(a.split(",")[1], "base64"));
  } },
  { name: "Save, a new world, then Load: the campfire is still there", async run({ page, assert }) {
    await saved(page);
    await page.selectOption("#template", { index: 1 });
    await page.click("#start-template");
    await particles(page, 0);
    await page.click("#load");
    await particles(page, 1);
    assert.deepEqual(await saved(page), fire);
  } },
  { name: "the box changes and removes a placed effect, one Undo step each", async run({ page, assert }) {
    await reveal(page, "#effects-list");
    await page.click("#effects-list .effects-name");
    await page.evaluate(() => { const s = document.getElementById("effects-edit-size"); s.value = "2"; s.dispatchEvent(new Event("input")); s.dispatchEvent(new Event("change")); });
    assert.equal(effects(await saved(page))[0].size, 2);
    await page.click('#effects-list button[aria-label^="Remove Campfire"]');
    assert.equal(effects(await saved(page)).length, 0);
    await undo(page); await undo(page);
    assert.deepEqual(await saved(page), fire);
    await page.click('#effects-list button[aria-label^="Remove Campfire"]');   // Load starts a new history, so this is taken out by hand
    assert.deepEqual(effects(await saved(page)), []);
  } },
  { name: "'smoke from the chimney' and 'an explosion at the tent after 3 seconds'", async run({ page, assert }) {
    assert.match(await say(page, "smoke from the chimney"), /^Added chimney smoke on top of the house\./);
    assert.match(await say(page, "an explosion at the tent after 3 seconds"), /starting after 3 seconds\./);
    const w = await saved(page);
    assert.deepEqual(effects(w).map((e) => [e.effect, e.start]), [["chimney_smoke", 0], ["explosion", 3]]);
    const quiet = await shot(page, 2), boom = await shot(page, 3.3);
    assert.ok((await diff(page, quiet, boom)).n > 1500, "the explosion is only there from its start");
    await undo(page); await undo(page);
    assert.deepEqual(effects(await saved(page)), []);
  } },
  { name: "a sample effect loads the runtime only now, shows in the recorded frame and repeats exactly", async run({ page, assert }) {
    await reveal(page, "#effects-kinds");
    await page.click('#effects-kinds button[data-group="Sample effects"]');
    await page.click('#effects-tiles button[data-effect="efk_ring1"]');
    const t0 = Date.now();
    await page.click("#effects-add");
    await page.waitForFunction(() => document.getElementById("viewport").dataset.effectRuntime === "ready", null, { timeout: 60000 });
    console.log(`     runtime: first use to ready ${Date.now() - t0} ms`);
    const a = await shot(page, 1.4), b = await shot(page, 1.4);
    assert.equal(a, b, "the same time, the same picture");
    const d = await diff(page, empty, a);
    assert.ok(d.n > 500, `pixels changed: ${d.n}`);
    fs.writeFileSync(path.join(OUT, "effects-sample.png"), Buffer.from(a.split(",")[1], "base64"));
    await undo(page);
    await particles(page, 0);
    assert.equal(await shot(page, 2), empty, "the player leaves the picture as it found it");
  } },
  { name: "a person's own file: a missing picture is named, with its pictures it is added and drawn; a file that is no effect is refused", async run({ page, assert }) {
    await reveal(page, "#effects-kinds");
    await page.click('#effects-kinds button[data-group="Your own files"]');
    const status = () => page.locator("#effects-status").textContent();
    const laser = path.join(samples, "Laser01.efk");
    await page.setInputFiles("#effects-file", [laser]);
    await page.waitForFunction(() => /also needs/.test(document.getElementById("effects-status").textContent), null, { timeout: 60000 });
    assert.match(await status(), /LaserMain01\.png/);
    await page.setInputFiles("#effects-file", { name: "notes.efk", mimeType: "application/octet-stream", buffer: Buffer.from("just some words") });
    await page.waitForFunction(() => /not an Effekseer effect file/.test(document.getElementById("effects-status").textContent));
    await page.setInputFiles("#effects-file", [laser, ...["LaserMain01", "Particle01", "Particle02"].map((n) => path.join(samples, "Texture", `${n}.png`))]);
    await page.waitForFunction(() => /is ready/.test(document.getElementById("effects-status").textContent), null, { timeout: 60000 });
    await page.click("#effects-add");
    await particles(page, 1);
    const w = await saved(page);
    assert.equal(effects(w)[0].file.name, "Laser01.efk");
    assert.match(effects(w)[0].file.key, /^[0-9a-f]{64}$/);
    const a = await shot(page, 0.5);
    assert.ok((await diff(page, empty, a)).n > 500, "own effect drawn");
    await undo(page);
  } },
  { name: "at 390 px the box has no sideways scroll, and nothing was asked of another site", async run({ page, assert }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await reveal(page, "#effects-add");
    await page.click('#effects-kinds button[data-group="Fire"]');
    await page.locator("#effects-add").scrollIntoViewIfNeeded();
    const wide = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, box: document.getElementById("effects-box").scrollWidth - document.getElementById("effects-box").clientWidth }));
    assert.ok(wide.page <= 390 && wide.box <= 0, JSON.stringify(wide));
    await page.screenshot({ path: path.join(OUT, "effects-390.png") });
    await page.setViewportSize({ width: 1366, height: 768 });
    await reveal(page, "#effects-add");
    await page.click('#effects-tiles button[data-effect="campfire"]');
    await page.click("#effects-add");
    await page.locator("#effects-box").evaluate((n) => n.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: path.join(OUT, "effects-1366.png") });
    assert.deepEqual(outside, []);
  } },
];
await main(steps, { path: worldToFragment(world), screenshot: "effects.png", timeout: 60000 });
