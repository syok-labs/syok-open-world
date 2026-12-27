// e2e for "files in and out" (later package P6), headless Chrome, software GL, no network. Every file is made by the test.
// Models: an OBJ with its .mtl and picture, an STL, an FBX and hostile files; the model's own movement; a captured place that is kept
// and saved again; exports with camera moves, fallen things and looks; an area load taken back.
import fs from "node:fs"; import path from "node:path";
import { main, OUT, reveal } from "./page.mjs";
import { objFiles, stl, fbx, movingGlb } from "../helpers/model-files.mjs";
import { parseGlb } from "../../src/glbimport.mjs";

fs.mkdirSync(OUT, { recursive: true });
const KEY = "syok-open-world:syok-open-world-project";
const file = (name, bytes) => ({ name, mimeType: "application/octet-stream", buffer: Buffer.from(bytes) });
const waitStatus = (page, re) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById("glbimport-status").textContent), re.source, { timeout: 40000 }).catch(async () => { throw new Error(`waited for ${re}, the status says: ${await statusText(page)}`); });
const statusText = (page) => page.evaluate(() => document.getElementById("glbimport-status").textContent);
async function saved(page) {
  await reveal(page, "#save"); await page.click("#save");
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  return JSON.parse(JSON.parse(await page.evaluate((k) => localStorage.getItem(k), KEY)).world);
}
const models = async (page) => (await saved(page)).layers.build.items.filter((i) => i.kind === "model");
const outside = [];
const near = (assert, got, want) => assert.ok(got.every((v, i) => Math.abs(v - want[i]) < 0.01), `${got} is not ${want}`);
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `files-${name}.png`) });

export const modelSteps = [
  { name: "an OBJ with its material and picture comes in at the right size, with the picture on it", async run({ page, assert }) {
    page.on("request", (r) => { if (!/^(http:\/\/127\.0\.0\.1|http:\/\/localhost|blob:|data:)/.test(r.url())) outside.push(r.url()); });
    await page.waitForSelector("#glbimport-panel[data-mounted=true]", { state: "attached" });
    await reveal(page, "#glbimport-add");
    assert.match(await page.locator("#glbimport-limits").innerText(), /GLB, glTF, OBJ, STL or FBX model, up to 50 MB/);
    const o = objFiles();
    await page.setInputFiles("#glbimport-file", [file("checks.png", o.png), file("crate.obj", o.obj), file("crate.mtl", o.mtl)]);
    await waitStatus(page, /Placed crate\.obj/);
    const [it] = await models(page);
    near(assert, it.model.bounds, [1, 1.5, 1]);
    assert.ok(it.model.size > 0);
    const glb = await page.evaluate(async (hash) => {
      const db = await new Promise((res) => { const r = indexedDB.open("syok-open-world-clips"); r.onsuccess = () => res(r.result); });
      const blob = await new Promise((res) => { const r = db.transaction("data").objectStore("data").get(`clip-${hash.slice(0, 32)}`); r.onsuccess = () => res(r.result); });
      return [...new Uint8Array(await blob.arrayBuffer())];
    }, it.model.hash);
    const { json } = parseGlb(new Uint8Array(glb));
    assert.equal(json.images.length, 1, "the picture is packed inside what is kept");
    await shot(page, "obj");
  } },
  { name: "the same OBJ again gives the very same bytes, so a missing file can be picked again", async run({ page, assert }) {
    const o = objFiles();
    await page.setInputFiles("#glbimport-file", [file("crate.obj", o.obj), file("crate.mtl", o.mtl), file("checks.png", o.png)]);
    await page.waitForTimeout(1500); await waitStatus(page, /Placed crate\.obj/);
    const list = await models(page);
    assert.equal(list.length, 2); assert.equal(list[0].model.hash, list[1].model.hash);
  } },
  { name: "an STL in millimetres and an FBX in centimetres come in at their real size", async run({ page, assert }) {
    await reveal(page, "#glbimport-add");
    await page.setInputFiles("#glbimport-file", [file("post.stl", stl())]);
    await waitStatus(page, /Placed post\.stl.*read as millimetres/);
    await page.setInputFiles("#glbimport-file", [file("slider.fbx", fbx())]);
    await waitStatus(page, /Placed slider\.fbx/);
    const list = await models(page);
    near(assert, list.find((i) => i.model.name === "post.stl").model.bounds, [1, 2, 0.5]);
    near(assert, list.find((i) => i.model.name === "slider.fbx").model.bounds, [1, 1.5, 1]);
    await shot(page, "stl-fbx");
  } },
  { name: "hostile and wrong files are refused in plain words and nothing is added; no file can make the page call an address", async run({ page, assert }) {
    const before = (await models(page)).length;
    await reveal(page, "#glbimport-add");
    const lie = stl(); new DataView(lie.buffer).setUint32(80, 0xffffffff, true);
    for (const [files, re] of [
      [[file("lie.stl", lie)], /damaged/],
      [[file("words.fbx", Buffer.from("just some words"))], /not an FBX/],
      [[file("cut.fbx", fbx().subarray(0, 300))], /damaged|cannot read|nothing to show/],
      [[file("empty.obj", Buffer.from("# nothing here\n"))], /nothing to show|damaged/],
      [[file("a.obj", objFiles().obj), file("b.stl", stl())], /one model at a time/],
      [[file("setup.exe", Buffer.from("MZ"))], /Pick a \.glb/],
    ]) {
      await page.evaluate(() => { document.getElementById("glbimport-status").textContent = ""; });
      await page.setInputFiles("#glbimport-file", files);
      await waitStatus(page, re);
      assert.equal(await page.evaluate(() => document.getElementById("glbimport-status").dataset.ok), "false", await statusText(page));
    }
    assert.equal((await models(page)).length, before);
    const bad = objFiles({ picture: "not-picked.png" });
    const mtl = Buffer.from("newmtl checks\nKd 1 1 1\nmap_Kd https://example.invalid/track.png\n");
    await page.setInputFiles("#glbimport-file", [file("spy.obj", bad.obj), file("crate.mtl", mtl)]);
    await waitStatus(page, /Placed spy\.obj.*not picked with it: track\.png/);
    assert.deepEqual(outside, []);
  } },
];
const anim = (page) => page.evaluate(() => JSON.parse(document.getElementById("glbimport-panel").dataset.anim ?? "null"));
export const moveSteps = [
  { name: "a model's own movement plays in the view and the preview, can be changed or stopped, is saved and goes into the GLB", async run({ page, assert }) {
    await reveal(page, "#glbimport-add");
    await page.setInputFiles("#glbimport-file", [file("mover.glb", movingGlb())]);
    await waitStatus(page, /Placed mover\.glb.*first of 2 movements/);
    const it = (await models(page)).find((i) => i.model.name === "mover.glb");
    assert.equal(it.clip, 0);
    const first = (await anim(page)).items[it.id];
    await page.waitForFunction(([id, was]) => JSON.stringify(JSON.parse(document.getElementById("glbimport-panel").dataset.anim).items[id]) !== was, [it.id, JSON.stringify(first)], { timeout: 30000 });
    await reveal(page, "#glbimport-clip");
    assert.deepEqual(await page.locator("#glbimport-clip option").allInnerTexts(), ["Stand still", "Slide", "Lift"]);
    await page.selectOption("#glbimport-clip", "1");
    await waitStatus(page, /now plays "Lift"/);
    await page.waitForFunction((id) => { const a = JSON.parse(document.getElementById("glbimport-panel").dataset.anim).items[id]; return a && a[0] === 0 && a[1] > 0; }, it.id);
    const [d] = await Promise.all([page.waitForEvent("download"), (async () => { await reveal(page, "#export"); await page.click("#export"); })()]);
    const out = path.join(OUT, "files-moving.glb"); await d.saveAs(out);
    const { json } = parseGlb(new Uint8Array(fs.readFileSync(out)));
    assert.deepEqual(json.animations.map((a) => a.name).filter((n) => n.startsWith(`build/${it.id}:`)), [`build/${it.id}: Lift`]);
    await reveal(page, "#glbimport-clip");
    await page.selectOption("#glbimport-clip", "");
    await waitStatus(page, /now stands still/);
    assert.equal((await models(page)).find((i) => i.id === it.id).clip, undefined);
    await reveal(page, "#undo"); await page.click("#undo");
    assert.equal((await models(page)).find((i) => i.id === it.id).clip, 1);
    await reveal(page, "#glbimport-clip");
    await shot(page, "movement");
  } },
  { name: "an FBX brings its movement with it", async run({ page, assert }) {
    const it = (await models(page)).find((i) => i.model.name === "slider.fbx");
    assert.equal(it.clip, 0);
    await page.waitForFunction((id) => { const a = JSON.parse(document.getElementById("glbimport-panel").dataset.anim).items[id]; return a && a[0] > 1; }, it.id, { timeout: 30000 });
  } },
];
export const steps = [...modelSteps, ...moveSteps];
await main(steps, { screenshot: "files.png", expectedFailures: [{ re: /empty picture|data:image\/png/, optional: true }] });
