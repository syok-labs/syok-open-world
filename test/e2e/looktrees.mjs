// e2e for real trees: at level "good" a tree is drawn with branches and many leaves (not at "plain"), a click still selects it, a typed
// sentence turns the trees into blossom trees as one Undo step, the recorder draws the same time the same way twice while the wind moves
// the crown between times, nothing spills sideways on a phone and nothing leaves this site. The level is forced: the test machine has no
// graphics card. The world is tiny, because software drawing is slow.
import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto";
import { runPage, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";

const world = applyOperations(createWorld("Real trees"), [
  { op: "add_item", layer: "build", id: "tree-1", kind: "tree", position: [-3, 0, 0] },
  { op: "add_item", layer: "build", id: "tree-2", kind: "tree", position: [3, 0, -1], params: { height: 5 } },
  { op: "set_sky", wind: 0.9 },
  { op: "add_camera", id: "cam-1", name: "Camera 1", focalLength: 35 },
  { op: "add_keyframe", camera: "cam-1", t: 0, position: [0, 3, 13], target: [0, 2.5, 0] },
  { op: "set_cut_list", cuts: [{ camera: "cam-1", start: 0, end: 0.25 }], duration: 0.25 },   // a very short clip
]);
const hash = worldToFragment(world);
const outside = [];
const watch = async (page, srv) => { page.on("request", (r) => { if (!r.url().startsWith(new URL(srv.url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); }); };

const ready = async (page) => {
  await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.shapes > 0 && document.querySelector("#viewport canvas")?.dataset.draws > 2);
  await page.waitForTimeout(800);
};
// what the page draws for each item: how many objects, and how many triangles with every copy counted
const drawn = (page) => page.evaluate(() => {
  const out = {};
  for (const o of window.SyokOpenWorldFinishTest.objects()) {
    const t = (out[o.userData.id] ??= { rich: 0, objects: 0, copies: 0, triangles: 0 });
    t.objects++; if (o.userData.rich) t.rich++;
    const n = o.isInstancedMesh ? o.count : 1; if (o.isInstancedMesh) t.copies += o.count;
    t.triangles += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * n;
  }
  return out;
});
const open = async (page, url, level, again) => {
  await page.goto(`${url}?finish=${level}&finish-test=1&again=${again}${hash}`, { waitUntil: "load" });
  await ready(page);
};
// the recorder's "PNG frames" of the whole clip, at a forced level: the pictures in the order of the clip
async function frames(page) {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 240000 }),
    page.evaluate(() => { window.SyokOpenWorldFinishTest.recordAt("good"); const b = document.getElementById("record-frames"); b.hidden = false; b.click(); }),
  ]);
  const file = path.join(OUT, "looktrees-frames.zip");
  await download.saveAs(file);
  const zip = fs.readFileSync(file), list = [];
  for (let at = 0; zip.readUInt32LE(at) === 0x04034b50;) {
    const size = zip.readUInt32LE(at + 18), nameLength = zip.readUInt16LE(at + 26), extra = zip.readUInt16LE(at + 28);
    const name = zip.toString("utf8", at + 30, at + 30 + nameLength), data = zip.subarray(at + 30 + nameLength + extra, at + 30 + nameLength + extra + size);
    if (name.endsWith(".png")) list.push({ name, data, hash: crypto.createHash("sha256").update(data).digest("hex") });
    at += 30 + nameLength + extra + size;
  }
  return list;
}

const steps = [
  { name: "at plain a tree is its trunk and ball", async run({ page, assert, url }) {
    await page.setViewportSize({ width: 1000, height: 620 });
    await open(page, url, "plain", 1);
    const d = await drawn(page);
    assert.deepEqual([d["tree-1"].rich, d["tree-1"].objects, d["tree-1"].copies], [0, 2, 0]);
    await page.screenshot({ path: path.join(OUT, "looktrees-plain.png") });
  } },
  { name: "at good a tree has branches and many leaves", async run({ page, assert, url }) {
    await open(page, url, "good", 2);
    const d = await drawn(page);
    for (const id of ["tree-1", "tree-2"]) {
      assert.equal(d[id].rich, d[id].objects, id);
      assert.ok(d[id].copies >= 200 && d[id].copies <= 1200, `${id}: ${d[id].copies} leaves`);
      assert.ok(d[id].triangles > 2000 && d[id].triangles < 20000, `${id}: ${d[id].triangles} triangles`);
    }
    await page.screenshot({ path: path.join(OUT, "looktrees-good.png") });
  } },
  { name: "a click on a tree still selects it", async run({ page, assert }) {
    // the foot of the trunk, which has nothing in front of it
    const at = await page.evaluate(() => {
      const hook = window.SyokOpenWorldFinishTest, wood = hook.objects().find((o) => o.userData.id === "tree-1" && !o.isInstancedMesh);
      const [x, y] = hook.screenOf(wood);
      return { x, y };
    });
    await page.mouse.click(at.x, at.y);
    await page.waitForFunction(() => /tree-1/.test(document.getElementById("selection").textContent));
  } },
  { name: "a sentence turns the trees into blossom trees, and one Undo turns them back", async run({ page, assert, url }) {
    await open(page, url, "good", 3);
    await page.fill("#nl-input", "turn the trees into blossom trees"); await page.press("#nl-input", "Enter");
    await page.waitForFunction(() => /Turned 2 trees into blossom trees/.test(document.getElementById("nl-status").textContent), null, { timeout: 60000 });
    await page.waitForTimeout(500);
    const d = await drawn(page);
    assert.equal(d["tree-1"].rich, 4, "wood, flowers, green leaves and falling petals");
    await page.screenshot({ path: path.join(OUT, "looktrees-blossom.png") });
    await page.evaluate(() => document.getElementById("undo").click());
    await page.waitForTimeout(500);
    assert.equal((await drawn(page))["tree-1"].rich, 2);
    await page.fill("#nl-input", "add a cherry blossom tree"); await page.press("#nl-input", "Enter");
    await page.waitForFunction(() => /Added a blossom tree/.test(document.getElementById("nl-status").textContent), null, { timeout: 60000 });
  } },
  { name: "the recorder draws the same moment the same way twice, and the wind moves the leaves between moments", async run({ page, assert, url }) {
    await open(page, url, "good", 4);
    const a = await frames(page), b = await frames(page);
    assert.ok(a.length >= 4, `${a.length} frames`);
    assert.deepEqual(b.map((f) => f.hash), a.map((f) => f.hash), "the same clip twice");
    assert.notEqual(a[0].hash, a[a.length - 1].hash, "the trees moved");
    fs.writeFileSync(path.join(OUT, "looktrees-frame-first.png"), a[0].data);
    fs.writeFileSync(path.join(OUT, "looktrees-frame-last.png"), a[a.length - 1].data);
  } },
  { name: "nothing spills sideways on a phone", async run({ page, assert, url }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, url, "good", 5);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390));
    await page.screenshot({ path: path.join(OUT, "looktrees-phone.png") });
  } },
  { name: "nothing left this site", async run({ assert }) { assert.deepEqual(outside, []); } },
];

const r = await runPage(steps, { path: hash, screenshot: "looktrees.png", timeout: 30000, beforeGoto: watch });
process.exit(r.ok ? 0 : 1);
