// Lighting page: load a tiny generated GLB (a textured box on a plane), add lights, change the sun, compare with the original, export
// picture / lit model / preset, load a tiny generated splat, and check the page at phone width. No file is downloaded from anywhere.
import fs from "node:fs"; import path from "node:path";
import validator from "gltf-validator";
import { main, OUT } from "./page.mjs";
import { sceneToGlb } from "../../src/glb.mjs";
import { readGlb } from "../../src/lighting.mjs";

fs.mkdirSync(OUT, { recursive: true });
const R = "#route-lighting";

// A box on a plane, with a 2x2 picture packed inside, so the texture route is exercised under the page's content rules.
function fixtureGlb() {
  const plain = new Uint8Array(sceneToGlb([{ id: "box", kind: "box", color: "#c8c8c8" }, { id: "floor", kind: "plane", size: [6, 1, 6], position: [0, -0.5, 0] }]));
  const { json, rest } = readGlb(plain);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAF0lEQVR4nGP4////zfJwhpvl4f///wcAQgoJSTjPcAkAAAAASUVORK5CYII=", "base64");
  const bin = Buffer.from(rest.subarray(8));
  const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  const picture = json.bufferViews.push({ buffer: 0, byteOffset: bin.length, byteLength: png.length }) - 1;
  // a textured material needs UVs on every mesh that uses it
  const extra = [pad(png)];
  let at = bin.length + extra[0].length;
  for (const mesh of json.meshes) for (const p of mesh.primitives) {
    const count = json.accessors[p.attributes.POSITION].count, uv = Buffer.alloc(count * 8);
    for (let i = 0; i < count; i++) { uv.writeFloatLE(i % 2, i * 8); uv.writeFloatLE((i >> 1) % 2, i * 8 + 4); }
    json.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: uv.length, target: 34962 });
    json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: 5126, count, type: "VEC2" });
    p.attributes.TEXCOORD_0 = json.accessors.length - 1;
    extra.push(uv); at += uv.length;
  }
  const data = Buffer.concat([bin, ...extra]);
  json.buffers[0].byteLength = data.length;
  json.images = [{ bufferView: picture, mimeType: "image/png" }];
  json.textures = [{ source: 0 }];
  for (const m of json.materials) m.pbrMetallicRoughness.baseColorTexture = { index: 0 };
  let text = Buffer.from(JSON.stringify(json)); text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const head = Buffer.alloc(20), binHead = Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + data.length, 8); head.writeUInt32LE(text.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
  binHead.writeUInt32LE(data.length, 0); binHead.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, text, binHead, data]);
}
// 400 white-ish blobs on a grid, in the .splat layout: position (3 floats), size (3 floats), colour (4 bytes), rotation (4 bytes).
function fixtureSplat() {
  const b = Buffer.alloc(400 * 32);
  for (let i = 0; i < 400; i++) {
    const o = i * 32;
    [(i % 20) / 10 - 1, Math.floor(i / 20) / 10 - 1, 0, 0.06, 0.06, 0.06].forEach((v, k) => b.writeFloatLE(v, o + k * 4));
    b.set([200, 180, 160, 255, 255, 128, 128, 128], o + 24);
  }
  return b;
}
const glbPath = path.join(OUT, "lighting-fixture.glb"), splatPath = path.join(OUT, "lighting-fixture.splat"), badPath = path.join(OUT, "lighting-bad.glb");
fs.writeFileSync(glbPath, fixtureGlb()); fs.writeFileSync(splatPath, fixtureSplat()); fs.writeFileSync(badPath, "not a model at all, only text");
const glbCheck = await validator.validateBytes(new Uint8Array(fs.readFileSync(glbPath)));

const outside = [];
const view = (page) => page.evaluate((s) => ({ ...document.querySelector(s + " .lt-view").dataset }), R);
// apply() writes the data-* values at once and the loop draws on the next animation frame, so two frames are enough
const settle = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
// average colour of the drawn picture, read from the exported PNG route (the canvas does not keep its buffer)
async function save(page, button, name) {
  await page.click("#lt-export");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
  const file = path.join(OUT, name);
  await dl.saveAs(file);
  return { file, name: dl.suggestedFilename(), bytes: fs.readFileSync(file) };
}
const pixels = (page, png) => page.evaluate(async (b64) => {
  const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
  const cv = document.createElement("canvas"); cv.width = 64; cv.height = 64;
  const g = cv.getContext("2d"); g.drawImage(img, 0, 0, 64, 64);
  return [...g.getImageData(0, 0, 64, 64).data];
}, png.toString("base64"));
const differs = (a, b) => a.filter((v, i) => Math.abs(v - b[i]) > 8).length;
const hourTo = (page, h) => page.evaluate((h) => { const n = document.querySelector("#lt-hour"); n.value = String(h); n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true })); }, h);
let preset, noonPicture;

const steps = [
  { name: "the fixture is a valid GLB", run: async ({ assert }) => { assert.equal(glbCheck.issues.numErrors, 0, JSON.stringify(glbCheck.issues.messages)); } },
  { name: "open Lighting from the sidebar: start card, view menu dimmed, nothing to undo or export", run: async ({ page, assert }) => {
    await page.click('a[href="#/lighting"]');
    await page.waitForSelector(`${R} .lt-card`);
    assert.match(await page.textContent(`${R} .lt-card`), /Lighting.*Preview.*Splats keep their captured light; only 3D models are relit here.*Start from.*Splat.*3D model.*How it works/s);
    for (const id of ["#lt-undo", "#lt-redo", "#lt-mi-gizmo", "#lt-mi-original"]) assert.equal(await page.isDisabled(id), true, id);
    assert.equal(await page.isVisible("#lt-tip"), false);
    await page.hover("#lt-mi-icons");
    assert.equal(await page.isVisible("#lt-tip"), true); assert.equal(await page.textContent("#lt-tip"), "Hide light icons and gizmo");
    await page.mouse.move(2, 2);
    await page.click("#lt-export");
    assert.equal(await page.isDisabled("#lt-ex-png"), true); assert.equal(await page.isDisabled("#lt-ex-glb"), true);
    await page.click("#lt-export");
    await page.screenshot({ path: path.join(OUT, "lighting-start.png") });
  } },
  { name: "the how-it-works dialog opens with four steps and closes", run: async ({ page, assert }) => {
    for (const id of ["#lt-tutorial", "#lt-help"]) {
      await page.click(id);
      assert.equal(await page.locator("#lt-how li").count(), 4);
      await page.click("#lt-how button");
      assert.equal(await page.evaluate(() => document.querySelector("#lt-how").open), false);
    }
  } },
  { name: "a file that is not a model is refused in plain words and logged", run: async ({ page, assert }) => {
    await page.setInputFiles("#lt-file-model", badPath);
    await page.waitForFunction(() => /not a GLB/.test(document.querySelector("#lt-status").textContent));
    assert.equal(await page.isVisible(`${R} .lt-card`), true);
  } },
  { name: "load the model: lit by the sky sun, grid on, scene list", run: async ({ page, assert }) => {
    await page.setInputFiles("#lt-file-model", glbPath);
    await page.waitForFunction((s) => document.querySelector(s + " .lt-canvas").dataset.kind === "model", R);
    await settle(page);
    const d = await view(page);
    assert.ok(Number(d.sun) > 2, d.sun); assert.equal(d.lights, "0"); assert.equal(d.grid, "true"); assert.equal(d.original, "false");
    assert.deepEqual(await page.locator("#lt-list small").allTextContents(), ["Model", "Sky"]);
    assert.equal(await page.isVisible(`${R} .lt-card`), false);
  } },
  { name: "add a point light: icon, gizmo, one undo step, undo and redo", run: async ({ page, assert }) => {
    await page.click("#lt-add-point"); await settle(page);
    let d = await view(page);
    assert.equal(d.lights, "1"); assert.equal(d.icons, "1"); assert.equal(d.gizmo, "true");
    assert.equal(await page.inputValue("#lt-type"), "point");
    await page.click("#lt-undo"); await settle(page);
    assert.equal((await view(page)).lights, "0");
    await page.click("#lt-redo"); await settle(page);
    assert.equal((await view(page)).lights, "1");
  } },
  { name: "rename, recolour and move the light; delete a second one", run: async ({ page, assert }) => {
    await page.click('#lt-list button[data-id="light-1"]');
    await page.fill("#lt-name", "Lamp"); await page.press("#lt-name", "Tab");
    assert.match(await page.textContent("#lt-list"), /Lamp/);
    await page.fill("#lt-intensity", "40"); await page.press("#lt-intensity", "Tab");
    await page.fill("#lt-pos-x", "1.5"); await page.press("#lt-pos-x", "Tab");
    assert.equal(await page.inputValue("#lt-pos-x"), "1.5");
    for (const t of ["spot", "area", "sun"]) {
      const before = await save(page, "#lt-ex-png", "lighting-before.png");
      await page.click(`#lt-add-${t}`); await settle(page);
      const after = await save(page, "#lt-ex-png", "lighting-after.png");
      assert.ok(differs(await pixels(page, before.bytes), await pixels(page, after.bytes)) > 20, `a new ${t} light should change the picture`);
    }
    assert.equal((await view(page)).lights, "4");
    await page.screenshot({ path: path.join(OUT, "lighting-lights.png") });
    for (const id of ["light-4", "light-3", "light-2"]) { await page.click(`#lt-list button[data-id="${id}"]`); await page.click("#lt-delete"); }
    await settle(page);
    assert.equal((await view(page)).lights, "1");
    await page.click('#lt-list button[data-id="light-1"]');
  } },
  { name: "drag the move arrows: the light moves, and that is one undo step", run: async ({ page, assert }) => {
    await page.click("#lt-left-toggle"); await page.click("#lt-right-toggle");   // the panels out of the way, as a person would
    await settle(page);
    const box = await page.locator(`${R} .lt-view canvas`).boundingBox();
    const [fx, fy] = (await view(page)).gizmoAt.split(",").map(Number);
    const where = () => Promise.all(["x", "y", "z"].map((a) => page.inputValue(`#lt-pos-${a}`)));
    const before = await where();
    const x = box.x + fx * box.width, y = box.y + fy * box.height;
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 40, y + 30, { steps: 5 }); await page.mouse.up();
    await settle(page);
    assert.notDeepEqual(await where(), before);
    await page.click("#lt-undo"); await settle(page);
    assert.deepEqual(await where(), before);
    await page.click("#lt-left-toggle"); await page.click("#lt-right-toggle");
  } },
  { name: "change the sun time: the sun moves and goes out at night, and the picture changes", run: async ({ page, assert }) => {
    noonPicture = await save(page, "#lt-ex-png", "lighting-noon.png");
    assert.equal(noonPicture.name, "lighting-fixture-lit.png");
    assert.equal(noonPicture.bytes.subarray(1, 4).toString(), "PNG");
    const noon = await view(page);
    await hourTo(page, 7.5); await settle(page);
    const morning = await view(page);
    assert.notEqual(morning.sunDir, noon.sunDir); assert.notEqual(morning.background, noon.background);
    const picture = await save(page, "#lt-ex-png", "lighting-morning.png");
    assert.ok(differs(await pixels(page, noonPicture.bytes), await pixels(page, picture.bytes)) > 200, "the morning picture should differ from noon");
    await hourTo(page, 0); await settle(page);
    assert.equal((await view(page)).sun, "0");
    await hourTo(page, 16); await settle(page);
    await page.selectOption("#lt-weather", "fog"); await settle(page);
    await page.selectOption("#lt-weather", "clear"); await settle(page);
  } },
  { name: "Show original switches to plain neutral light and back", run: async ({ page, assert }) => {
    const lit = await save(page, "#lt-ex-png", "lighting-lit.png");
    await page.click("#lt-mi-original"); await settle(page);
    let d = await view(page);
    assert.equal(d.original, "true"); assert.equal(d.lights, "0"); assert.equal(d.icons, "0"); assert.equal(d.background, "#e9e9e9");
    assert.equal(await page.isVisible(`${R} .lt-badge`), true);
    const plain = await save(page, "#lt-ex-png", "lighting-original.png");
    assert.ok(differs(await pixels(page, lit.bytes), await pixels(page, plain.bytes)) > 500, "original and relit should differ");
    await page.click("#lt-mi-original"); await settle(page);
    d = await view(page);
    assert.equal(d.original, "false"); assert.equal(d.lights, "1");
  } },
  { name: "view menu: hide icons and gizmo, gizmo off, grid off, background, orbit", run: async ({ page, assert }) => {
    await page.click("#lt-mi-icons"); await settle(page);
    let d = await view(page); assert.equal(d.icons, "0"); assert.equal(d.gizmo, "false");
    await page.click("#lt-mi-icons"); await page.click("#lt-mi-gizmo"); await settle(page);
    d = await view(page); assert.equal(d.icons, "1"); assert.equal(d.gizmo, "false");
    await page.click("#lt-mi-gizmo");
    await page.click("#lt-mi-viewport"); await page.uncheck("#lt-grid"); await page.selectOption("#lt-bg", "black"); await settle(page);
    d = await view(page); assert.equal(d.grid, "false"); assert.equal(d.background, "#000000");
    await page.check("#lt-grid"); await page.selectOption("#lt-bg", "sky"); await page.click("#lt-mi-viewport");
    await page.click("#lt-mi-nav"); await page.check("#lt-nav-orbit");
    const box = await page.locator(`${R} .lt-view canvas`).boundingBox();
    const before = (await view(page)).camera;
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.8); await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.8, { steps: 4 }); await page.mouse.up();
    await settle(page);
    assert.notEqual((await view(page)).camera, before, "orbit drag moves the camera");
    await page.check("#lt-nav-fly"); await page.click("#lt-mi-nav");
  } },
  { name: "fly: W moves, right drag looks around", run: async ({ page, assert }) => {
    const box = await page.locator(`${R} .lt-view canvas`).boundingBox();
    await page.locator(`${R} .lt-view canvas`).focus();
    let before = (await view(page)).camera;
    await page.keyboard.down("KeyW"); await page.waitForTimeout(250); await page.keyboard.up("KeyW"); await settle(page);
    assert.notEqual((await view(page)).camera, before, "W moves the camera");
    before = (await view(page)).look;
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.8); await page.mouse.down({ button: "right" }); await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.75, { steps: 4 }); await page.mouse.up({ button: "right" });
    await settle(page);
    assert.notEqual((await view(page)).look, before, "right drag turns the camera");
  } },
  { name: "Download lit model: a valid GLB holding the sun and the point light", run: async ({ page, assert }) => {
    const out = await save(page, "#lt-ex-glb", "lighting-lit.glb");
    assert.equal(out.name, "lighting-fixture-lit.glb");
    const report = await validator.validateBytes(new Uint8Array(out.bytes));
    assert.equal(report.issues.numErrors, 0, JSON.stringify(report.issues.messages));
    const { json } = readGlb(new Uint8Array(out.bytes));
    assert.deepEqual(json.extensions.KHR_lights_punctual.lights.map((l) => [l.name, l.type]), [["Sky sun", "directional"], ["Lamp", "point"]]);
    assert.equal(json.extensions.KHR_lights_punctual.lights[1].intensity, 40);
    assert.equal(json.images.length, 1, "the picture inside the model is kept");
  } },
  { name: "preset: save, change things, load it back", run: async ({ page, assert }) => {
    preset = await save(page, "#lt-ex-preset", "lighting-preset.json");
    const saved = JSON.parse(preset.bytes);
    assert.equal(saved.sky.hour, 16); assert.equal(saved.lights[0].name, "Lamp");
    await hourTo(page, 9);
    await page.click('#lt-list button[data-id="light-1"]'); await page.click("#lt-delete"); await settle(page);
    assert.equal((await view(page)).lights, "0");
    await page.setInputFiles("#lt-file-preset", preset.file);
    await page.waitForFunction(() => /Preset loaded/.test(document.querySelector("#lt-status").textContent));
    await settle(page);
    assert.equal(await page.inputValue("#lt-hour"), "16"); assert.equal((await view(page)).lights, "1"); assert.match(await page.textContent("#lt-list"), /Lamp/);
    const again = await save(page, "#lt-ex-preset", "lighting-preset-2.json");
    assert.deepEqual(JSON.parse(again.bytes), saved);
  } },
  { name: "opening the lit model again brings its light back once", run: async ({ page, assert }) => {
    await page.setInputFiles("#lt-file-model", path.join(OUT, "lighting-lit.glb"));
    await page.waitForFunction(() => /came with it/.test(document.querySelector("#lt-status").textContent));
    await settle(page);
    assert.equal((await view(page)).lights, "1");
  } },
  { name: "splat: only colour and sky change, and the page says so", run: async ({ page, assert }) => {
    await page.setInputFiles("#lt-file-splat", splatPath);
    await page.waitForFunction((s) => document.querySelector(s + " .lt-canvas").dataset.kind === "splat", R, { timeout: 60000 });
    await settle(page);
    assert.match(await page.textContent("#lt-splat"), /Splats keep their captured light; only 3D models are relit here/);
    assert.equal((await view(page)).tint, "1.000,1.000,1.000");
    assert.equal(await page.isDisabled("#lt-add-point"), true);
    assert.equal(await page.isVisible("#lt-light"), false);
    const before = await save(page, "#lt-ex-png", "lighting-splat.png");
    await page.evaluate(() => { const n = document.querySelector("#lt-splat-exposure"); n.value = "-2"; n.dispatchEvent(new Event("change", { bubbles: true })); });
    await page.waitForTimeout(500); await settle(page);
    assert.equal((await view(page)).tint, "0.250,0.250,0.250");
    const after = await save(page, "#lt-ex-png", "lighting-splat-dark.png");
    assert.ok(differs(await pixels(page, before.bytes), await pixels(page, after.bytes)) > 100, "a darker splat should change the picture");
    await page.click("#lt-export"); assert.equal(await page.isDisabled("#lt-ex-glb"), true); await page.click("#lt-export");
    await page.click('#lt-list button[data-id="model"]'); await page.click("#lt-delete");
    assert.equal(await page.isVisible(`${R} .lt-card`), true);
  } },
  { name: "phone width 390x844: no sideways scroll, card, menu and panels usable", run: async ({ page, assert }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const wide = () => page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok((await wide()) <= 390, String(await wide()));
    await page.screenshot({ path: path.join(OUT, "lighting-390-start.png") });
    await page.setInputFiles("#lt-file-model", glbPath);
    await page.waitForFunction((s) => document.querySelector(s + " .lt-canvas").dataset.kind === "model", R);
    await settle(page);
    await page.screenshot({ path: path.join(OUT, "lighting-390-model.png") });
    await page.click("#lt-menu-toggle"); assert.equal(await page.isVisible("#lt-mi-original"), true); await page.click("#lt-menu-toggle");
    await page.click("#lt-right-toggle"); assert.equal(await page.isVisible("#lt-right"), true);
    await page.screenshot({ path: path.join(OUT, "lighting-390-settings.png") });
    assert.ok((await wide()) <= 390, String(await wide()));
    await page.click("#lt-right-toggle");
  } },
  { name: "nothing was requested from outside this site", run: async ({ assert }) => { assert.deepEqual(outside, []); } },
];

await main(steps, {
  screenshot: "lighting.png", path: process.env.LIGHTING_PAGE || "", timeout: 30000,
  beforeGoto: async (page, srv) => {
    const origin = new URL(srv.url).origin;
    page.on("request", (r) => { const u = new URL(r.url()); if (!["data:", "blob:"].includes(u.protocol) && u.origin !== origin) outside.push(r.url()); });
  },
});
