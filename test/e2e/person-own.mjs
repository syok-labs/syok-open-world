// e2e: a cast person drawn as the user's own imported 3D model (software GL in headless Chrome, no network). The people are built in code.
//   1. "Use my own 3D person": open a .glb, choose it again for another person, say which way a model faces, and a chair is refused in words
//   2. they sit, talk and walk with their feet on the floor; a recording poses them as the view does
//   3. the GLB export holds the person's model; "Back to the simple figure" undoes it
//   4. a world whose model file is not in this browser shows the simple figure and one line, and picks the file up when it arrives
//   5. three people of 100,000 triangles keep the page usable
import fs from "node:fs"; import path from "node:path"; import { createHash } from "node:crypto";
import { runPage, OUT } from "./page.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { createWorld } from "../../src/world.mjs";
import { worldToFragment } from "../../src/share.mjs";
import { parseGlb } from "../../src/glbimport.mjs";
import { addWaypointOps } from "../../src/editor/shoot-panel.mjs";
import { glb, thingGlb } from "../helpers/people.mjs";

const SHOTS = process.env.SHOTS || OUT;
fs.mkdirSync(SHOTS, { recursive: true });
const hashOf = (bytes) => createHash("sha256").update(bytes).digest("hex");
const HERO = glb({ arms: "T" }), FLAT = glb({ arms: "A", flatFeet: true }), CHAIR = thingGlb("chair"), BIG = glb({ arms: "T", detail: 4 });
const file = (name, bytes) => ({ name, mimeType: "model/gltf-binary", buffer: Buffer.from(bytes) });
const IDS = ["sitter", "talker", "walker"];

let WORLD = applyOperations(createWorld("Own people"), [{ op: "terrain_create", size: 33, cell: 1 },
  { op: "add_cast", id: "sitter", kind: "person", position: [14.8, 0, 16] }, { op: "add_cast", id: "talker", kind: "person", position: [16, 0, 16] }, { op: "add_cast", id: "walker", kind: "person", position: [17.2, 0, 14] },
  { op: "set_look", id: "sitter", height: 1.7 }, { op: "set_look", id: "talker", height: 1.7 }, { op: "set_look", id: "walker", height: 1.7 },
  { op: "act_person", id: "sitter", acts: [{ do: "sit down", at: 0.5 }, { do: "sit", at: 1.8 }] }, { op: "act_person", id: "talker", acts: [{ do: "talk", at: 0 }] },
  { op: "add_camera", id: "cam", name: "Front", focalLength: 35, aspect: 16 / 9, keyframes: [{ t: 0, position: [16, 1.6, 21], target: [16, 0.9, 16], focalLength: 35 }] },
  { op: "set_cut_list", cuts: [{ camera: "cam", start: 0, end: 3 }], duration: 3 }], { internal: true });
for (const p of [[17.2, 14], [17.2, 19]]) WORLD = applyOperations(WORLD, addWaypointOps(WORLD, "walker", p), { internal: true });

const data = (page, key) => page.evaluate((k) => JSON.parse(document.getElementById("shoot-panel").dataset[k] || "{}"), key);
const at = async (page, t) => {
  await page.fill("#shoot-scrub", String(t));
  await page.waitForFunction((t) => JSON.parse(document.getElementById("shoot-panel").dataset.own || "{}").t === t, t);
  return { own: (await data(page, "own")).items, heads: (await data(page, "acting")).items };
};
const ready = (page, ids) => page.waitForFunction((ids) => { const d = JSON.parse(document.getElementById("shoot-panel").dataset.own || "{}").items || {}; return ids.every((i) => d[i]?.state === "ready" && d[i].feet); }, ids);
const note = (page, re) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById("person-own-note")?.textContent || ""), re.source);
// nearer to the people, for the pictures only
const nearer = async (page) => { const box = await page.locator("#viewport canvas").boundingBox(); await page.mouse.move(box.x + box.width * 0.36, box.y + box.height * 0.5); for (let i = 0; i < 14; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(60); } };
const picture = async (page, name) => { await page.waitForTimeout(1500); const box = await page.locator("#viewport canvas").boundingBox();
  return page.screenshot({ path: path.join(SHOTS, name), clip: { x: box.x, y: box.y + 70, width: box.width, height: box.height - 70 } }); };
const onFloor = (assert, own, id, t) => { const low = Math.min(...own[id].feet); assert.ok(low > 0.02 && low < 0.22, `${id} at ${t} s: the lower ankle is ${low} m up`); };

const main = await runPage([
  { name: "a .glb is opened for one person and chosen from the list for another", async run({ page, assert }) {
    await page.waitForSelector("#shoot-scrub");
    await nearer(page);
    await at(page, 0.25); await picture(page, "person-own-simple.png");
    await page.click("#shoot-select-sitter");
    await page.setInputFiles("#person-own-file", file("hero.glb", HERO));
    await ready(page, ["sitter"]);
    await note(page, /Now: |is now /);
    await page.click("#shoot-select-talker");
    await page.selectOption("#person-own-list", hashOf(HERO));
    await ready(page, ["sitter", "talker"]);
  } },
  { name: "a model with no clear front asks with four pictures", async run({ page, assert }) {
    await page.click("#shoot-select-walker");
    await page.setInputFiles("#person-own-file", file("flat.glb", FLAT));
    await page.waitForSelector("#person-own-front-0 img");
    assert.equal(await page.locator("#person-own-front button").count(), 4);
    await page.locator("#person-own-box").screenshot({ path: path.join(SHOTS, "person-own-front.png") });
    await page.click("#person-own-front-0");
    await ready(page, IDS);
  } },
  { name: "a chair is refused in plain words and nothing changes", async run({ page, assert }) {
    await page.click("#shoot-select-talker");
    await page.setInputFiles("#person-own-file", file("chair.glb", CHAIR));
    await note(page, /person|stand/i);
    await page.waitForTimeout(500);
    const said = await page.locator("#person-own-note").textContent();
    assert.ok(!/is now/.test(said), said);
    console.log(`     chair: ${said}`);
    await page.locator("#person-own-box").screenshot({ path: path.join(SHOTS, "person-own-chair.png") });
    await ready(page, IDS);
  } },
  { name: "they sit, talk and walk with their feet on the floor", async run({ page, assert }) {
    for (const [t, name] of [[0.25, "stand"], [1.2, "mid"], [2.5, "sit"]]) {
      const { own } = await at(page, t);
      for (const id of IDS) onFloor(assert, own, id, t);
      await picture(page, `person-own-${name}.png`);
    }
    const stand = await at(page, 0.25), sat = await at(page, 2.5);
    assert.ok(sat.heads.sitter[1] < stand.heads.sitter[1] - 0.25, `sitting: ${stand.heads.sitter[1]} -> ${sat.heads.sitter[1]}`);
    assert.ok(sat.heads.walker[2] > stand.heads.walker[2] + 2, "the walker goes on");
  } },
  { name: "the photo picture's copy and the depth pass take the same pose", async run({ page, assert }) {
    const got = await page.evaluate(async (hash) => {
      const THREE = await import("three");
      const { loadPerson } = await import("./editor/person-model.js");
      const { copyScene } = await import("./editor/photo-copy.js");
      const { depthMaterial } = await import("./editor/recorder.js");
      const p = await loadPerson(hash, { height: 1.7 }), one = p.copy();
      const turn = (deg) => [Math.sin((deg * Math.PI) / 360), 0, 0, Math.cos((deg * Math.PI) / 360)], still = [0, 0, 0, 1];
      // sitting: thighs forward, shins down, hips low
      const rot = Array.from({ length: 17 }, () => still);
      for (const i of [8, 14]) { rot[i] = turn(-90); rot[i + 1] = turn(90); }
      one.pose({ rot, root: [0, 0.5, 0] });
      const scene = new THREE.Scene(); scene.background = new THREE.Color(0xffffff); scene.add(one.object);
      const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 30); camera.position.set(3.5, 1, 0); camera.lookAt(0, 0.7, 0); camera.updateMatrixWorld(true);
      const renderer = new THREE.WebGLRenderer({ preserveDrawingBuffer: true }); renderer.setSize(160, 160, false);
      const size = (object) => { const b = new THREE.Box3().setFromObject(object, true); return b.getSize(new THREE.Vector3()).toArray(); };
      const copy = copyScene(THREE, { THREE, scene, camera, renderer }), copied = size(copy.scene);
      scene.updateMatrixWorld(true);
      const v = new THREE.Vector3(), posed = new THREE.Box3();
      one.object.traverse((o) => { if (!o.isMesh) return; o.skeleton?.update(); for (let i = 0; i < o.geometry.attributes.position.count; i++) { o.getVertexPosition(i, v); posed.expandByPoint(v.applyMatrix4(o.matrixWorld)); } });
      // which pixels the person covers, in the colour pass and in the depth pass
      const covered = (background, override) => { scene.background = new THREE.Color(background); scene.overrideMaterial = override; renderer.render(scene, camera);
        const c = document.createElement("canvas"); c.width = c.height = 160; const g = c.getContext("2d"); g.drawImage(renderer.domElement, 0, 0);
        const px = g.getImageData(0, 0, 160, 160).data, bg = [px[0], px[1], px[2]]; return Array.from({ length: 160 * 160 }, (_, i) => Math.abs(px[i * 4] - bg[0]) + Math.abs(px[i * 4 + 1] - bg[1]) + Math.abs(px[i * 4 + 2] - bg[2]) > 12); };
      scene.add(new THREE.HemisphereLight(0x888888, 0x222222, 2));
      const colour = covered(0xffffff, null), depth = covered(0x000000, depthMaterial(1, 8));
      let both = 0, either = 0;
      for (let i = 0; i < colour.length; i++) { if (colour[i] && depth[i]) both++; if (colour[i] || depth[i]) either++; }
      copy.dispose(); one.dispose(); p.dispose(); renderer.dispose(); renderer.forceContextLoss();
      return { copied, posed: posed.getSize(new THREE.Vector3()).toArray(), overlap: both / Math.max(1, either), pixels: either };
    }, hashOf(HERO));
    assert.ok(got.posed[1] < 1.45, `it is sitting: ${got.posed}`);
    got.copied.forEach((v, i) => assert.ok(Math.abs(v - got.posed[i]) < 0.02, `copy ${got.copied} against ${got.posed}`));
    assert.ok(got.pixels > 500 && got.overlap > 0.95, `depth against colour: ${got.overlap} of ${got.pixels}`);
  } },
  { name: "a recording poses them as the view does", async run({ page, assert }) {
    page.on("download", () => {});
    await page.click("#record");
    await page.waitForFunction(() => document.documentElement.dataset.recorded || /Recording stopped|cannot write any video/.test(document.getElementById("record-status").textContent), null, { timeout: 280000 });
    assert.ok(await page.evaluate(() => document.documentElement.dataset.recorded), await page.locator("#record-status").innerText());
    const drawn = await data(page, "actingRender");
    for (const t of [0.25, 1, 2, 2.75]) assert.deepEqual(drawn[String(t)], (await at(page, t)).heads, `at ${t} s`);
    await page.waitForTimeout(1000);
  } },
  { name: "the GLB export holds the model, and the simple figure comes back", async run({ page, assert }) {
    const [download] = await Promise.all([page.waitForEvent("download"), page.click("#export")]);
    const json = parseGlb(new Uint8Array(fs.readFileSync(await download.path()))).json;
    const names = json.nodes.map((n) => n.name ?? "");
    for (const id of IDS) assert.ok(names.some((n) => n.includes(`cast/${id} (own model)`)), `${id} is in the file: ${names.filter((n) => n.includes("cast/")).slice(0, 6)}`);
    await page.click("#shoot-select-talker");
    await page.click("#person-own-back");
    await page.waitForFunction(() => { const d = JSON.parse(document.getElementById("shoot-panel").dataset.own || "{}").items || {}; return !d.talker && d.sitter; });
    await at(page, 2.5); await picture(page, "person-own-back.png");
  } },
], { path: worldToFragment(WORLD), screenshot: "person-own.png", timeout: 290000 });

const withModel = (bytes) => IDS.reduce((w, id) => applyOperations(w, [{ op: "set_person_model", id, model: hashOf(bytes), name: "hero.glb" }], { internal: true }), WORLD);
const keep = (page, bytes) => page.evaluate(async ([b64, hash]) => {
  const { putModel } = await import("./editor/clipstore.js");
  const { modelClipId } = await import("./editor/src/glbimport.mjs");
  await putModel(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]), { id: modelClipId(hash), name: "hero.glb" });
  window.dispatchEvent(new CustomEvent("syok:library")); document.dispatchEvent(new CustomEvent("syok:library"));
}, [Buffer.from(bytes).toString("base64"), hashOf(bytes)]);

const missing = await runPage([
  { name: "without the file: the simple figure and one line; with it, the model", async run({ page, assert }) {
    await page.waitForSelector("#shoot-scrub");
    await page.click("#shoot-select-sitter");
    await note(page, /is not in this browser/);
    await nearer(page);
    const { own } = await at(page, 0.25);
    assert.deepEqual(own.sitter, { state: "missing" });
    await picture(page, "person-own-missing.png");
    await keep(page, HERO);
    await ready(page, IDS);
  } },
], { path: worldToFragment(withModel(HERO)), screenshot: "person-own-missing-page.png", timeout: 120000 });

const heavy = await runPage([
  { name: "three people of 100,000 triangles keep the page usable", async run({ page, assert }) {
    await page.waitForSelector("#shoot-scrub");
    const timed = () => page.evaluate(async () => {
      const slider = document.getElementById("shoot-scrub"), times = [];
      for (let i = 1; i <= 10; i++) { const t0 = performance.now(); slider.value = String(i / 4); slider.dispatchEvent(new Event("input", { bubbles: true })); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); times.push(performance.now() - t0); }
      return Math.round(times.sort((a, b) => a - b)[5]);
    });
    await nearer(page);
    const simple = await timed(), t0 = Date.now();
    await keep(page, BIG);
    await ready(page, IDS);
    const load = Date.now() - t0, own = await timed();
    console.log(`     ${parseGlb(BIG).json.accessors[1].count / 3} triangles each: loaded in ${load} ms; a new moment takes ${own} ms to draw (simple figures: ${simple} ms)`);
    assert.ok(load < 60000 && own < Math.max(1500, simple * 6), `load ${load}, frame ${own}, simple ${simple}`);
    await at(page, 2.5); await picture(page, "person-own-heavy.png");
  } },
], { path: worldToFragment(withModel(BIG)), screenshot: "person-own-heavy-page.png", timeout: 200000 });

process.exit(main.ok && missing.ok && heavy.ok ? 0 : 1);
