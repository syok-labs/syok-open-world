// e2e for Dig: a rock block is added, carved by hand on the view and by a ready shape and by sentences with no model call; the saved world
// holds the strokes, one Undo takes back one change, a camera inside the cave sees rock round it in the recorder's own frame, nothing is
// asked of any other site, and the box fits a 390 px screen.
import fs from "node:fs"; import path from "node:path";
import { main, reveal, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";

// a camera a little inside where the cave will be, looking out towards its mouth and to one side
// Flat grassy ground 64 m square: the first view looks at its middle. A camera stands a little inside where the cave will be,
// looking out towards its mouth and to one side.
const world = applyOperations(createWorld("Rocks"), [
  { op: "terrain_create", size: 65, cell: 1 },
  { op: "add_camera", id: "cam-a", name: "inside", keyframes: [{ t: 0, position: [31, 1.7, 30], target: [33, 1.5, 36], focalLength: 16 }] },
]);
const outside = [];
let start, block, solidFrame;

async function saved(page) {
  await page.evaluate(() => document.getElementById("save").click());
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  const w = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
  await page.evaluate(() => { document.getElementById("status").textContent = ""; });
  return w;
}
const rocks = (w) => w.layers.build.items.filter((i) => i.kind === "dig_block");
const faces = (page) => page.evaluate(() => Number(document.getElementById("dig-panel").dataset.faces));
const undo = (page) => page.evaluate(() => document.getElementById("undo").click());
const shot = (page) => page.evaluate(async () => {
  const detail = { shot: { cameraId: "cam-a", start: 0, end: 0.1 }, want: "ends" };
  document.dispatchEvent(new CustomEvent("syok-shot-render", { detail }));
  return (await detail.promise).first;
});
// of the picture's pixels: how many differ from the other picture, and how many are rock (grey: neither sky blue nor grass green)
const look = (page, a, b) => page.evaluate(async ([a, b]) => {
  const read = async (src) => { const i = new Image(); i.src = src; await i.decode(); const c = Object.assign(document.createElement("canvas"), { width: i.width, height: i.height }); const g = c.getContext("2d"); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data; };
  const x = await read(a), y = await read(b);
  let changed = 0, rock = 0;
  for (let p = 0; p < x.length; p += 4) {
    if (Math.abs(x[p] - y[p]) + Math.abs(x[p + 1] - y[p + 1]) + Math.abs(x[p + 2] - y[p + 2]) >= 24) changed++;
    const [r, g, bl] = [y[p], y[p + 1], y[p + 2]];
    if (Math.max(r, g, bl) - Math.min(r, g, bl) <= 25 && r > 25 && r < 215) rock++;
  }
  return { changed: changed / (x.length / 4), rock: rock / (x.length / 4) };
}, [a, b]);
async function say(page, sentence) {
  await page.evaluate(() => { document.getElementById("nl-status").textContent = ""; });
  await page.fill("#nl-input", sentence); await page.press("#nl-input", "Enter");
  await page.waitForFunction(() => /Undo reverses it\.$/.test(document.getElementById("nl-status").textContent), null, { timeout: 30000 });
  return page.evaluate(() => document.getElementById("nl-status").textContent);
}
const spot = async (page, fx, fy) => { const b = await page.locator("#viewport canvas").boundingBox(); return [b.x + b.width * fx, b.y + b.height * fy]; };
const status = (page) => page.locator("#dig-status").textContent();

const steps = [
  { name: "the Dig box is mounted; 'Add a rock block here' puts one block of solid rock in the world", async run({ page, assert, url }) {
    page.on("request", (r) => { if (!r.url().startsWith(new URL(url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); });
    await page.waitForSelector("#dig-panel[data-mounted=true]", { state: "attached" });
    start = await saved(page);
    await reveal(page, "#dig-add");
    await page.click("#dig-add");
    assert.equal(await status(page), "Dig added a rock block. Undo reverses it.");
    const w = await saved(page);
    assert.equal(rocks(w).length, 1);
    [block] = rocks(w);
    assert.deepEqual(block.strokes, []);
    assert.ok(Math.hypot(block.position[0] - 32, block.position[2] - 32) < 1, `in the middle of the view: ${block.position}`);
    assert.ok(await faces(page) > 1000, "the rock is drawn");
    solidFrame = await shot(page);
    await page.screenshot({ path: path.join(OUT, "dig-block.png") });
  } },
  { name: "one press with Carve is one stroke, the face count changes, and one Undo takes it back", async run({ page, assert }) {
    await reveal(page, "#dig-carve");
    await page.click("#dig-carve");
    assert.equal(await page.getAttribute("#dig-carve", "aria-pressed"), "true");
    const before = await faces(page), [x, y] = await spot(page, 0.5, 0.45);
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.up();
    await page.waitForFunction(() => /carved the rock/.test(document.getElementById("dig-status").textContent), null, { timeout: 15000 });
    const w = await saved(page);
    assert.equal(rocks(w)[0].strokes.length, 1);
    assert.equal(rocks(w)[0].strokes[0][0], 0);
    assert.notEqual(await faces(page), before);
    await undo(page);
    assert.deepEqual(rocks(await saved(page))[0].strokes, []);
    assert.equal(await faces(page), before);
  } },
  { name: "a drag is one Undo step however many pieces it has, and Fill works the same way", async run({ page, assert }) {
    await reveal(page, "#dig-carve");
    const [x, y] = await spot(page, 0.47, 0.45), [x2, y2] = await spot(page, 0.55, 0.47);
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 6 }); await page.mouse.up();
    await page.waitForFunction(() => /carved the rock/.test(document.getElementById("dig-status").textContent), null, { timeout: 15000 });
    const n = rocks(await saved(page))[0].strokes.length;
    assert.ok(n >= 1, `${n} pieces`);
    await page.click("#dig-fill");
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.up();
    await page.waitForFunction(() => /filled the rock/.test(document.getElementById("dig-status").textContent), null, { timeout: 15000 });
    const filled = rocks(await saved(page))[0].strokes;
    assert.equal(filled.length, n + 1);
    assert.equal(filled[n][0], 1);
    await undo(page); await undo(page);
    assert.deepEqual(rocks(await saved(page))[0].strokes, []);
    await reveal(page, "#dig-fill");
    await page.click("#dig-fill");
    assert.equal(await page.getAttribute("#dig-fill", "aria-pressed"), "false");
  } },
  { name: "the Cave button carves a cave, and the camera inside it sees rock all round in the recorded frame", async run({ page, assert }) {
    await reveal(page, "#dig-cave");
    await page.click("#dig-cave");
    assert.equal(await status(page), "Dig carved a cave into the rock block. Undo reverses it.");
    const w = await saved(page);
    assert.ok(rocks(w)[0].strokes.length && rocks(w)[0].strokes.every((s) => s[0] === 2));
    const inside = await shot(page);
    fs.writeFileSync(path.join(OUT, "dig-inside-cave.png"), Buffer.from(inside.split(",")[1], "base64"));
    fs.writeFileSync(path.join(OUT, "dig-inside-solid.png"), Buffer.from(solidFrame.split(",")[1], "base64"));
    const d = await look(page, solidFrame, inside);
    assert.ok(d.changed > 0.4, `pixels changed: ${d.changed}`);
    assert.ok(d.rock > 0.4, `rock in the picture: ${d.rock}`);
    await page.screenshot({ path: path.join(OUT, "dig-cave.png") });
    await undo(page);
    assert.deepEqual(rocks(await saved(page))[0].strokes, []);
  } },
  { name: "sentences do the job with no model call: a cave, bigger, a tunnel, filled, removed", async run({ page, assert }) {
    await undo(page);   // the block itself
    assert.deepEqual(await saved(page), start);
    assert.match(await say(page, "dig a cave"), /^Dig added a rock block with a cave in the middle of your view\./);
    let w = await saved(page);
    assert.equal(rocks(w).length, 1);
    assert.match(await say(page, "make the cave bigger"), /^Dig made the cave bigger/);
    assert.deepEqual(rocks(await saved(page))[0].size, [15, 10, 15]);
    assert.match(await say(page, "dig a tunnel through the rock"), /^Dig carved a tunnel into the rock block\./);
    assert.match(await say(page, "fill the tunnel"), /^Dig filled the tunnel\./);
    assert.match(await say(page, "remove the cave"), /^Dig removed the rock block\./);
    assert.equal(rocks(await saved(page)).length, 0);
    await undo(page);
    assert.equal(rocks(await saved(page)).length, 1);
  } },
  { name: "at 390 px the box has no sideways scroll, and nothing was asked of another site", async run({ page, assert }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await reveal(page, "#dig-add");
    await page.locator("#dig-overhang").scrollIntoViewIfNeeded();
    const wide = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, box: document.getElementById("dig-box").scrollWidth - document.getElementById("dig-box").clientWidth }));
    assert.ok(wide.page <= 390 && wide.box <= 0, JSON.stringify(wide));
    await page.screenshot({ path: path.join(OUT, "dig-390.png") });
    assert.deepEqual(outside, []);
  } },
];
await main(steps, { path: worldToFragment(world), screenshot: "dig.png", timeout: 60000 });
