// e2e for Scene Builder package P5 (GLB import), headless Chrome, software GL, no network. A small textured GLB is made by the test.
// It proves: the file is checked, textured pixels show in the view, move / Undo / copy / height work, a reload keeps the model, the recorded colour
// and depth clips show it, Export GLB carries the picture, a stand-in replaces the plain figure, a deleted file gives a labelled box and
// "Pick the file again" brings it back, and broken or too large files are refused.
import fs from "node:fs"; import path from "node:path";
import { main, OUT, reveal, goRoute } from "./page.mjs";
import { texturedGlb, texturedGltf, PNG } from "../helpers/textured-glb.mjs";
import { parseGlb, MAX_MODEL_BYTES } from "../../src/glbimport.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { makeEnvelope } from "../../src/storage.mjs";

fs.mkdirSync(OUT, { recursive: true });
const file = (name, bytes) => { const f = path.join(OUT, name); fs.writeFileSync(f, bytes); return f; };
const CRATE = file("crate.glb", texturedGlb());
const TALL = file("tall.glb", texturedGlb({ height: 3 }));
// a rigged model: its stored points are 1 x 1.5 x 1 m, its bone makes it twice that
const RIGGED = file("rigged.glb", texturedGlb({ rigScale: 2 }));
const GLTF = file("packed.gltf", texturedGltf({ width: 2 }));
const KEY = "syok-open-world:syok-open-world-project";

const statusText = (page) => page.evaluate(() => document.getElementById("glbimport-status").textContent);
const waitStatus = (page, re) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById("glbimport-status").textContent), re.source, { timeout: 60000 });
const states = (page) => page.evaluate(() => JSON.parse(document.getElementById("glbimport-panel").dataset.models ?? "[]"));
const waitStates = (page, want) => page.waitForFunction((w) => JSON.stringify(JSON.parse(document.getElementById("glbimport-panel").dataset.models ?? "[]").map((m) => m.state)) === w, JSON.stringify(want), { timeout: 60000 });
async function saved(page) { // what the world file holds: press Save and read it back
  await reveal(page, "#save"); await page.click("#save");
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  return JSON.parse(JSON.parse(await page.evaluate((k) => localStorage.getItem(k), KEY)).world);
}
const models = async (page) => (await saved(page)).layers.build.items.filter((i) => i.kind === "model");
async function open(page, world) {
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, makeEnvelope(world)]);
  await reveal(page, "#load"); await page.click("#load");
  await page.waitForFunction(() => /Loaded your saved project/.test(document.getElementById("status").textContent));
}
// Pixels of the picture's two colours (strong magenta, strong green; lit, so compared by their balance, not exactly).
const count = (page, data) => page.evaluate(async (src) => {
  const img = new Image(); img.src = src; await img.decode();
  const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
  const g = c.getContext("2d"); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let magenta = 0, green = 0;
  for (let i = 0; i < d.length; i += 4) {
    const [r, gg, b] = [d[i], d[i + 1], d[i + 2]];
    if (r > 90 && b > 90 && gg < r * 0.45 && gg < b * 0.45 && Math.abs(r - b) < 60) magenta++;
    if (gg > 90 && r < gg * 0.45 && b < gg * 0.45) green++;
  }
  return { magenta, green };
}, data);
async function viewPixels(page) {
  // the camera glyphs are magenta too: the view menu's "Hide light icons" leaves only the set itself
  if ((await page.getAttribute("#view-icons", "aria-pressed")) !== "true") await page.evaluate(() => document.getElementById("view-icons").click());
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(700);
  const shot = await page.locator("#viewport canvas").screenshot();
  return count(page, `data:image/png;base64,${shot.toString("base64")}`);
}
// A world with one camera that looks straight at the middle of the ground for one second.
function filmWorld(items) {
  let w = createWorld("Models");
  w = applyOperations(w, [{ op: "add_camera", id: "cam-1", focalLength: 35, keyframes: [{ t: 0, position: [0, 1.4, 5], target: [0, 0.8, 0], focalLength: 35 }] }, { op: "set_cut_list", cuts: [{ camera: "cam-1", start: 0, end: 1 }], duration: 1, fps: 12 }]);
  w.layers.build.items.push(...items);
  return w;
}
async function download(page, selector) {
  await reveal(page, selector);
  const [d] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.click(selector)]);
  const f = path.join(OUT, `p5-${d.suggestedFilename()}`); await d.saveAs(f);
  return fs.readFileSync(f);
}
// A frame of a recorded clip, decoded by the browser itself: the two colours in it, and the share of pixels that are not black.
const clipFrame = (page, buf) => page.evaluate(async (b64) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const v = document.createElement("video"); v.muted = true; v.src = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error("clip cannot be read")); });
  await new Promise((res) => { v.onseeked = res; v.currentTime = 0.4; });
  const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight;
  const g = c.getContext("2d"); g.drawImage(v, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let magenta = 0, green = 0, lit = 0;
  for (let i = 0; i < d.length; i += 4) {
    const [r, gg, b] = [d[i], d[i + 1], d[i + 2]];
    if (r > 90 && b > 90 && gg < r * 0.5 && gg < b * 0.5) magenta++;
    if (gg > 90 && r < gg * 0.5 && b < gg * 0.5) green++;
    if (r > 40 && Math.abs(r - gg) < 8 && Math.abs(r - b) < 8) lit++;
  }
  URL.revokeObjectURL(v.src);
  return { magenta, green, lit, all: c.width * c.height };
}, buf.toString("base64"));
async function record(page) {
  await reveal(page, "#record");
  await page.evaluate(() => { delete document.documentElement.dataset.recorded; });
  const dls = []; const on = (d) => dls.push(d); page.on("download", on);
  await page.click("#record");
  await page.waitForFunction(() => document.documentElement.dataset.recorded || /Recording stopped|cannot write any video/.test(document.getElementById("record-status").textContent), null, { timeout: 90000 });
  assert_(await page.evaluate(() => !!document.documentElement.dataset.recorded), await page.locator("#record-status").innerText());
  await page.waitForTimeout(800); page.off("download", on);
  const out = {};
  for (const d of dls) { const f = path.join(OUT, `p5-${d.suggestedFilename()}`); await d.saveAs(f); out[d.suggestedFilename()] = fs.readFileSync(f); }
  return out;
}
const assert_ = (ok, message) => { if (!ok) throw new Error(message); };

const steps = [
  { name: "broken, wrong and too large files are refused with a plain reason and nothing is added", async run({ page, assert }) {
    await page.waitForSelector("#glbimport-panel[data-mounted=true]", { state: "attached" });
    await reveal(page, "#glbimport-add");
    // one bench, so that the view frames something close: an empty world leaves the camera wherever it was
    await open(page, filmWorld([{ id: "bench-1", kind: "bench", label: "hand_made", position: [-3, 0, 0] }]));
    const big = file("big.glb", Buffer.alloc(MAX_MODEL_BYTES + 1));
    for (const [f, re] of [[big, /too large \(50 MB; the limit is 50 MB\)/], [file("broken.glb", Buffer.from("not a model, just some words")), /not a GLB or glTF/], [file("cut.glb", texturedGlb().slice(0, 300)), /damaged/]]) {
      await page.setInputFiles("#glbimport-file", f);
      await waitStatus(page, re);
      assert.equal(await page.evaluate(() => document.getElementById("glbimport-status").dataset.ok), "false");
    }
    fs.rmSync(big);
    assert.deepEqual(await models(page), []);
    assert.deepEqual(await states(page), []);
  } },
  { name: "import a textured GLB: triangle count shown, placed on the ground, its picture seen in the view", async run({ page, assert }) {
    const before = await viewPixels(page);
    await reveal(page, "#glbimport-add");
    await page.setInputFiles("#glbimport-file", CRATE);
    await waitStatus(page, /Placed crate\.glb/);
    assert.match(await statusText(page), /12 triangles, 1 × 1\.5 × 1 m \(width × height × depth\)/);
    await waitStates(page, ["ready"]);
    const [m] = await models(page);
    assert.equal(m.id, "model-1"); assert.equal(m.position[1], 0);
    assert.deepEqual(m.model.bounds, [1, 1.5, 1]);
    assert.deepEqual(Object.keys(m.model).sort(), ["base", "bounds", "hash", "name", "size"], "the world holds only the id and sizes, never the file");
    const after = await viewPixels(page);
    console.log("     view pixels before:", JSON.stringify(before), "after:", JSON.stringify(after));
    assert.ok(before.magenta < 20 && before.green < 20, `colours before: ${JSON.stringify(before)}`);
    assert.ok(after.magenta > 300 && after.green > 300, `textured pixels in the view: ${JSON.stringify(after)}`);
  } },
  { name: "move, Undo, Redo, height fix, copy and delete: each is one step", async run({ page, assert }) {
    const at = (await models(page))[0].position;
    await reveal(page, '[data-move="1,0"]'); await page.click('[data-move="1,0"]');
    assert.deepEqual((await models(page))[0].position, [at[0] + 1, at[1], at[2]]);
    await page.click("#undo");
    assert.deepEqual((await models(page))[0].position, at);
    await page.click("#undo"); // the import itself
    assert.deepEqual(await models(page), []);
    assert.deepEqual(await states(page), []);
    await page.click("#redo");
    await waitStates(page, ["ready"]);
    await reveal(page, "#glbimport-select-model-1"); await page.click("#glbimport-select-model-1");
    await page.fill("#glbimport-height", "3"); await page.press("#glbimport-height", "Tab");
    assert.equal((await models(page))[0].scale, 2);
    assert.match(await page.locator("#glbimport-info").innerText(), /2 × 3 × 2 m/);
    await reveal(page, "#glbimport-duplicate"); await page.click("#glbimport-duplicate");
    await waitStates(page, ["ready", "ready"]);
    const two = await models(page);
    assert.equal(two[1].model.hash, two[0].model.hash); assert.equal(two[1].scale, 2);
    await reveal(page, "#glbimport-delete"); await page.click("#glbimport-delete");
    assert.equal((await models(page)).length, 1);
    await page.click("#undo"); await page.click("#undo"); await page.click("#undo"); // delete, copy, height
    const back = await models(page);
    assert.equal(back.length, 1); assert.equal(back[0].scale, undefined);
  } },
  { name: "a packed .gltf file can be imported too, as its own model", async run({ page, assert }) {
    await reveal(page, "#glbimport-add");
    await page.setInputFiles("#glbimport-file", GLTF);
    await waitStatus(page, /Placed packed\.gltf: 12 triangles, 2 × 1\.5 × 1 m/);
    await waitStates(page, ["ready", "ready"]);
    await page.click("#undo");
    assert.equal((await models(page)).length, 1);
  } },
  { name: "a rigged model is shown in its file pose, at the size its bone gives it", async run({ page, assert }) {
    await reveal(page, "#glbimport-add");
    await page.setInputFiles("#glbimport-file", RIGGED);
    await waitStatus(page, /Placed rigged\.glb: 12 triangles, 2 × 3 × 2 m/);
    await waitStates(page, ["ready", "ready"]);
    await page.click("#undo");
    assert.equal((await models(page)).length, 1);
  } },
  { name: "a reload keeps the model and its picture", async run({ page, assert }) {
    await saved(page);
    await page.reload();
    await page.waitForSelector("#glbimport-panel[data-mounted=true]", { state: "attached" });
    await reveal(page, "#load"); await page.click("#load");
    await page.waitForFunction(() => /Loaded your saved project/.test(document.getElementById("status").textContent));
    await waitStates(page, ["ready"]);
    await reveal(page, "#glbimport-add");
    const p = await viewPixels(page);
    assert.ok(p.magenta > 100 && p.green > 100, JSON.stringify(p));
  } },
  { name: "recording: the colour clip shows the model's picture and the depth clip shows its shape", async run({ page, assert }) {
    const [m] = await models(page);
    await open(page, filmWorld([]));
    const empty = await record(page);
    await open(page, filmWorld([{ ...m, position: [0, 0, 0] }]));
    await waitStates(page, ["ready"]);
    const got = await record(page);
    const colour = await clipFrame(page, got["Whitebox clip.mp4"]), none = await clipFrame(page, empty["Whitebox clip.mp4"]);
    console.log("     colour frame with the model:", JSON.stringify(colour), "without:", JSON.stringify(none));
    assert.ok(none.magenta < 50 && colour.magenta > 2000 && colour.green > 2000, "textured pixels in the recorded clip");
    const depth = await clipFrame(page, got["Depth pass.mp4"]), flat = await clipFrame(page, empty["Depth pass.mp4"]);
    console.log("     depth frame lit pixels with the model:", depth.lit, "without:", flat.lit);
    assert.ok(depth.lit > flat.lit + 2000, "the model is in the depth clip");
    assert.ok(!got["Whitebox clip.mp4"].equals(empty["Whitebox clip.mp4"]));
  } },
  { name: "Export GLB holds the model with its own picture", async run({ page, assert }) {
    const bytes = await download(page, "#export");
    const { json, bin } = parseGlb(new Uint8Array(bytes));
    assert.equal(json.images.length, 1);
    const view = json.bufferViews[json.images[0].bufferView];
    assert.deepEqual(new Uint8Array(bin.slice(view.byteOffset, view.byteOffset + view.byteLength)), PNG);
    assert.equal(json.textures.length, 1);
    assert.ok(json.materials.some((m) => m.pbrMetallicRoughness?.baseColorTexture?.index === 0));
    assert.ok(json.scenes[0].nodes.some((i) => json.nodes[i].name === "build/model-1"));
    assert.match(await page.evaluate(() => document.getElementById("status").textContent), /1 imported model with its own textures/);
  } },
  { name: "a stand-in takes a person's place and walks their route", async run({ page, assert }) {
    const [m] = await models(page);
    const w = filmWorld([{ ...m, position: [6, 0, 6] }]);
    w.layers.cast.items.push({ id: "person-1", kind: "person", name: "Ana", label: "hand_made", position: [0, 0, 0], heading: 0, scale: 1 });
    await open(page, w);
    await waitStates(page, ["ready"]);
    await reveal(page, "#glbimport-select-model-1"); await page.click("#glbimport-select-model-1");
    await reveal(page, "#glbimport-stand"); await page.selectOption("#glbimport-stand", "person-1");
    await page.waitForFunction(() => document.getElementById("glbimport-panel").dataset.standing !== undefined);
    const stand = JSON.parse(await page.evaluate(() => document.getElementById("glbimport-panel").dataset.standing));
    assert.deepEqual([stand.person, stand.at[0], stand.at[2]], ["person-1", 0, 0]);
    assert.equal((await models(page))[0].stand, "person-1");
    const got = await record(page);
    const f = await clipFrame(page, got["Whitebox clip.mp4"]);
    assert.ok(f.magenta > 2000, "the stand-in is in the middle of the recorded frame, where the person stands: " + JSON.stringify(f));
    await reveal(page, "#glbimport-add");
    await page.click("#undo");
    assert.equal((await models(page))[0].stand, undefined);
  } },
  { name: "the model is in the Library; deleting its file leaves a labelled box, and picking the file again brings it back", async run({ page, assert }) {
    await goRoute(page, "library");
    await page.click("#library-tab-uploads");
    const tile = page.locator('#library-list li[data-id="model-1"]');
    await tile.waitFor();
    assert.match(await tile.textContent(), /Model: crate/);
    assert.equal(await page.locator("#library-play-model-1").count(), 0);
    await page.click("#library-delete-model-1");
    assert.match(await page.locator("#library-status").innerText(), /in your world, which will show a plain box/);
    await page.click("#library-delete-model-1");
    await goRoute(page, "scene-builder");
    await waitStates(page, ["missing"]);
    assert.equal((await models(page)).length, 1, "the world keeps the item");
    const gone = await viewPixels(page);
    assert.ok(gone.magenta < 20 && gone.green < 20, "no picture left: " + JSON.stringify(gone));
    await reveal(page, "#glbimport-select-model-1"); await page.click("#glbimport-select-model-1");
    assert.match(await page.locator("#glbimport-detail").innerText(), /not in this browser[\s\S]*Pick the file again/);
    const boxed = parseGlb(new Uint8Array(await download(page, "#export")));
    assert.equal(boxed.json.images, undefined);
    assert.ok(boxed.json.nodes.some((n) => /file not in this browser/.test(n.name)));
    // a reload keeps the labelled box, with no error
    await page.reload();
    await page.waitForSelector("#glbimport-panel[data-mounted=true]", { state: "attached" });
    await reveal(page, "#load"); await page.click("#load");
    await waitStates(page, ["missing"]);
    await reveal(page, "#glbimport-select-model-1"); await page.click("#glbimport-select-model-1");
    await reveal(page, "#glbimport-again");
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.click("#glbimport-again")]);
    await chooser.setFiles(CRATE);
    await waitStatus(page, /Found crate\.glb again/);
    await waitStates(page, ["ready"]);
  } },
  { name: "Library Add to scene, a different file picked again, and the share notice", async run({ page, assert }) {
    await goRoute(page, "library");
    await page.click("#library-tab-uploads");
    const id = await page.locator('#library-list li[data-id^="model-"]').filter({ hasText: "crate" }).getAttribute("data-id");
    await page.click(`#library-place-${id}`);
    await waitStates(page, ["ready", "ready"]);
    assert.equal((await models(page)).length, 2);
    await goRoute(page, "library");
    await page.click(`#library-delete-${id}`); await page.click(`#library-delete-${id}`);
    await goRoute(page, "scene-builder");
    await waitStates(page, ["missing", "missing"]);
    await reveal(page, "#glbimport-select-model-1"); await page.click("#glbimport-select-model-1");
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), (async () => { await reveal(page, "#glbimport-again"); await page.click("#glbimport-again"); })()]);
    await chooser.setFiles(TALL);
    await waitStatus(page, /not the same file/);
    await waitStates(page, ["ready", "ready"]);
    const now = await models(page);
    assert.deepEqual(now.map((m) => m.model.name), ["tall.glb", "tall.glb"]);
    await page.click("#undo");
    assert.deepEqual((await models(page)).map((m) => m.model.name), ["crate.glb", "crate.glb"], "one Undo step");
    await reveal(page, "#share-notice");
    assert.match(await page.locator("#share-notice").textContent(), /NOT the model files/);
  } },
];

await main(steps, { screenshot: "glbimport.png", timeout: 100000 });
