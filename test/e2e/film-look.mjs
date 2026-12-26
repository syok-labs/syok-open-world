// e2e for the film look itself. The test machine draws on the processor, so a level is forced (?finish=good) on tiny worlds in a small window:
// the same shot twice gives the same picture; a shadow is darker than at "plain"; the endless ground appears only where the world has none; the depth
// pass is what it was; turning the look to plain on the same page gives back the plain picture pixel for pixel; one Undo; the Look box and the
// "Picture quality" choice; a phone-wide window; nothing leaves the site.
import fs from "node:fs";
import path from "node:path";
import { runPage, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";

const shot = [
  { op: "add_camera", id: "cam-1", name: "Camera 1", focalLength: 35 },
  { op: "add_keyframe", camera: "cam-1", t: 0, position: [0, 34, 0.1], target: [0, 0, 0] },   // straight down: screen left is west
  { op: "set_cut_list", cuts: [{ camera: "cam-1", start: 0, end: 0.25 }], duration: 0.25 },
];
const house = { op: "add_item", layer: "build", id: "house-1", kind: "house", position: [0, 0, 0] };
const morning = { op: "set_sky", hour: 8, weather: "clear", amount: 1 };
const bare = applyOperations(createWorld("Bare"), [house, morning, ...shot]);
const flat = [{ op: "terrain_create", size: 33, cell: 2, amplitude: 0 }, { op: "move_item", layer: "ground", id: "terrain", position: [-32, 0, -32] }];
const field = applyOperations(createWorld("Field"), [...flat, house, morning, ...shot]);
// For the depth proof: ground and a person, or a person alone (who then stands on the endless ground). No items, whose soft-edged shapes at
// "good" are a change of shape on purpose.
const person = { op: "add_cast", id: "p-1", kind: "person", position: [0, 0, 0] };
const stood = applyOperations(createWorld("Stood"), [...flat, person, morning, ...shot]);
const alone = applyOperations(createWorld("Alone"), [person, morning, ...shot]);
const asPlain = (w) => applyOperations(w, [{ op: "set_finish", style: "plain" }], { internal: true });
const plainField = applyOperations(field, [{ op: "set_finish", style: "plain" }], { internal: true });
const hashes = { bare: worldToFragment(bare), field: worldToFragment(field), plainField: worldToFragment(plainField), stood: worldToFragment(stood), plainStood: worldToFragment(asPlain(stood)), alone: worldToFragment(alone), plainAlone: worldToFragment(asPlain(alone)) };
// Night and the land around a grid, seen straight down from 34 m over (7, 0): the frame is about 41 m by 23 m.
const above = [{ op: "add_camera", id: "cam-1", name: "Camera 1", focalLength: 35 }, { op: "add_keyframe", camera: "cam-1", t: 0, position: [7, 34, 0.1], target: [7, 0, 0] }, { op: "set_cut_list", cuts: [{ camera: "cam-1", start: 0, end: 0.25 }], duration: 0.25 }];
const post = { op: "add_item", layer: "build", id: "lamp-1", kind: "lamp_post", position: [0, 0, 0] };
const road = { op: "add_item", layer: "ground", id: "road-1", kind: "road", position: [7, 0, 3.5], params: { length: 44 } };
const at = (hour) => ({ op: "set_sky", hour, weather: "clear", amount: 1 });
const little = [{ op: "terrain_create", size: 9, cell: 2, amplitude: 0 }, { op: "move_item", layer: "ground", id: "terrain", position: [-1, 0, -8] }];   // 16 m, x -1..15
for (const hour of [12, 21]) {
  Object.assign(hashes, {
    [`lamp${hour}`]: worldToFragment(applyOperations(createWorld("Lamp"), [post, at(hour), ...above])),
    [`road${hour}`]: worldToFragment(applyOperations(createWorld("Road"), [post, road, at(hour), ...above])),
    [`little${hour}`]: worldToFragment(applyOperations(createWorld("Little"), [...little, at(hour), ...above])),
  });
}
// a point of the ground in that view, as parts of the frame
const spot = (x, z) => [0.5 + (x - 7) / 41.4, 0.5 + z / 23.3];
hashes.mound = worldToFragment(applyOperations(createWorld("Mound"), [{ op: "add_item", layer: "build", id: "hill-1", kind: "hill_marker", position: [7, 0, 0], params: { radius: 4, height: 2 } }, at(12), ...above]));
// the mean red, green and blue of small squares round each point of the ground
const colour = (page, data, points) => page.evaluate(async ([data, points]) => {
  const img = new Image(); img.src = data; await img.decode();
  const c = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height }), g = c.getContext("2d");
  g.drawImage(img, 0, 0);
  const sum = [0, 0, 0];
  let n = 0;
  for (const [x, y] of points) {
    const d = g.getImageData(Math.round(x * img.width) - 12, Math.round(y * img.height) - 12, 25, 25).data;
    for (let i = 0; i < d.length; i += 4, n++) for (let k = 0; k < 3; k++) sum[k] += d[i + k];
  }
  return sum.map((v) => v / n);
}, [data, points]);
const SAME_GROUND = 18;   // how far apart (of 255, in each of red, green and blue) the mound's top and the ground beside it may be on average
const NIGHT_FLOOR = 30, ROAD_FLOOR = 18;   // mean brightness (0 to 255) the moonlit ground, and dark road stone, must keep
const GRASS_NOON = [[105, 140], [140, 172], [62, 100]];   // red, green and blue (0 to 255) the top of a grassy mound must have at noon, film look
const outside = [];
const watch = async (page, srv) => { page.on("request", (r) => { if (!r.url().startsWith(new URL(srv.url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); }); };

let visit = 0;
async function open(page, url, query, hash) {
  await page.goto(`${url}?visit=${++visit}${query}${hash}`, { waitUntil: "load" });
  await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.shapes > 0 && document.querySelector("#viewport canvas")?.dataset.draws > 2);
  await page.waitForTimeout(600);
}
// takes away every detailed shape and special surface (the test hook), so a step measures the pipeline alone whatever is plugged in
const clear = async (page) => { await page.evaluate(() => { window.SyokOpenWorldFinishTest.clear(); window.SyokOpenWorldFinishTest.redraw(); }); await page.waitForTimeout(600); };
const attrs = (page) => page.$eval("#viewport", (v) => [v.dataset.finishLevel, v.dataset.finishStyle, v.dataset.finishGround ?? null]);
// the view alone, without the bars and messages that lie over it
async function picture(page) {
  const style = await page.addStyleTag({ content: "body * { visibility: hidden !important } #viewport canvas { visibility: visible !important }" });
  await page.waitForTimeout(700);
  const png = await page.locator("#viewport canvas").screenshot();
  await style.evaluate((n) => n.remove());
  return png;
}
// the first frame of the shot, as the Film step draws it
const frame = (page) => page.evaluate(async () => {
  const detail = { shot: { cameraId: "cam-1", start: 0, end: 0.25 }, want: "ends" };
  document.dispatchEvent(new CustomEvent("syok-shot-render", { detail }));
  return (await detail.promise).first;
});
// mean brightness of a small square of a frame; x and y are parts of its width and height
const light = (page, data, x, y) => page.evaluate(async ([data, x, y]) => {
  const img = new Image(); img.src = data; await img.decode();
  const c = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height }), g = c.getContext("2d");
  g.drawImage(img, 0, 0);
  const d = g.getImageData(Math.round(x * img.width) - 3, Math.round(y * img.height) - 3, 7, 7).data;
  let sum = 0; for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
  return sum / (d.length / 4);
}, [data, x, y]);
// Every frame the video writer is handed while one whole shoot is recorded, as drawn (before any video packing, which is not the same byte for byte
// twice). The colour frames come first, then as many depth frames.
async function depthFrames(page) {
  await page.evaluate(() => {
    const Real = window.VideoFrame;
    window.__frames = [];
    window.VideoFrame = class extends Real { constructor(source, init) { super(source, init); if (source instanceof HTMLCanvasElement) window.__frames.push(source.toDataURL("image/png")); } };
    delete document.documentElement.dataset.recorded;
    document.getElementById("record").click();
  });
  await page.waitForFunction(() => !!document.documentElement.dataset.recorded, null, { timeout: 180000 });
  // the finished clip's own preview loads a moment later from a blob: address; leaving the page then would cancel it and count as a failed request
  await page.waitForTimeout(1500);
  return page.evaluate(() => { const n = JSON.parse(document.documentElement.dataset.recorded).frames; return { n, all: window.__frames.length, depth: window.__frames.slice(-n) }; });
}
const save = (name, data) => fs.writeFileSync(path.join(OUT, name), Buffer.from(data.split(",")[1], "base64"));
// where the shadow of the morning sun falls (west of the house) and a lit spot the same distance east, as parts of the frame
const SHADE = [0.28, 0.45], LIT = [0.72, 0.45];
let plainFrame, plainView;

const steps = [
  { name: "at plain: the Look box says Film and why nothing shows, every button has a hover note", async run({ page, assert, url }) {
    await page.setViewportSize({ width: 720, height: 420 });
    await open(page, url, "", hashes.field);
    assert.deepEqual(await attrs(page), ["plain", "film", null]);
    const box = await page.$eval("#look-box", (b) => ({ pressed: [...b.querySelectorAll("button")].map((x) => `${x.id}=${x.getAttribute("aria-pressed")}`), tips: [...b.querySelectorAll("button")].every((x) => x.dataset.tip?.endsWith(".")), note: b.querySelector("#look-note").textContent }));
    assert.deepEqual(box.pressed, ["look-film=true", "look-natural=false", "look-plain=false"]);
    assert.ok(box.tips);
    assert.match(box.note, /Picture quality/);
    plainFrame = await frame(page);
  } },
  { name: "a world saved plain shows the plain picture (kept to compare with)", async run({ page, url }) {
    await open(page, url, "&finish=good", hashes.plainField);
    plainView = await picture(page);
  } },
  { name: "at good the same shot drawn twice is the same picture, and the shadow is darker than at plain", async run({ page, assert, url }) {
    await open(page, url, "&finish=good&finish-test=1", hashes.field);
    await clear(page);
    assert.deepEqual(await attrs(page), ["good", "film", "own"]);
    const one = await frame(page), two = await frame(page);
    save("film-look-good.png", one); save("film-look-plain.png", plainFrame);
    assert.equal(one, two, "the same time gives the same frame");
    const shade = await light(page, one, ...SHADE), lit = await light(page, one, ...LIT), before = await light(page, plainFrame, ...SHADE);
    assert.ok(shade < before - 10, `in shadow ${shade.toFixed(1)}, at plain ${before.toFixed(1)}`);
    assert.ok(shade < lit - 15, `in shadow ${shade.toFixed(1)}, in the sun ${lit.toFixed(1)}`);
  } },
  { name: "with everything that is plugged in, the same shot drawn twice is still the same picture", async run({ page, assert, url }) {
    await open(page, url, "&finish=good", hashes.field);
    const one = await frame(page), two = await frame(page);
    save("film-look-all.png", one);
    assert.equal(one, two);
  } },
  { name: "the words 'plain look' give back the plain picture pixel for pixel, and one Undo brings the film look back", async run({ page, assert }) {
    await page.fill("#nl-input", "plain look");
    await page.press("#nl-input", "Enter");
    await page.waitForFunction(() => document.querySelector("#viewport").dataset.finishStyle === "plain");
    assert.match(await page.evaluate(() => document.body.innerText), /Look: plain/);
    assert.deepEqual(await attrs(page), ["plain", "plain", null]);
    assert.ok((await picture(page)).equals(plainView), "after good, plain is not the old picture");
    await page.evaluate(() => document.getElementById("undo").click());
    await page.waitForFunction(() => document.querySelector("#viewport").dataset.finishStyle === "film");
    assert.deepEqual((await attrs(page)).slice(0, 2), ["good", "film"]);
  } },
  { name: "the Natural button is one Undo step", async run({ page, assert }) {
    await page.click("#look-natural");
    await page.waitForFunction(() => document.querySelector("#viewport").dataset.finishStyle === "natural");
    assert.equal(await page.getAttribute("#look-natural", "aria-pressed"), "true");
    await page.evaluate(() => document.getElementById("undo").click());
    await page.waitForFunction(() => document.querySelector("#viewport").dataset.finishStyle === "film");
  } },
  { name: "with no ground of its own the world gets the endless one", async run({ page, assert, url }) {
    await open(page, url, "&finish=good", hashes.bare);
    assert.deepEqual(await attrs(page), ["good", "film", "endless"]);
    save("film-look-bare.png", await frame(page));
  } },
  { name: "the depth pass is byte for byte what plain records: the sky, shadows and endless ground never reach it", async run({ page, assert, url }) {
    for (const [name, plain, film, ground] of [["with ground", hashes.plainStood, hashes.stood, "own"], ["on the endless ground", hashes.plainAlone, hashes.alone, "endless"]]) {
      await open(page, url, "&finish=good", plain);
      const before = await depthFrames(page);
      await open(page, url, "&finish=good&finish-test=1", film);
      await clear(page);   // "a world without detailed shapes"
      assert.deepEqual(await attrs(page), ["good", "film", ground]);
      const after = await depthFrames(page);
      assert.equal(before.all, before.n * 2, "colour frames and then depth frames");
      assert.ok(before.n > 0);
      assert.deepEqual(after.depth, before.depth, name);
    }
  } },
  { name: "a moonlit night: the ground can be made out, stays well darker than noon, and a lamp lights a pool on the ground and on a road", async run({ page, assert, url }) {
    for (const [name, z, rows, floor] of [["lamp", 2, [-6, -2, 2, 6], NIGHT_FLOOR], ["road", 4.5, [4.5], ROAD_FLOOR]]) {
      const seen = {};
      for (const hour of [12, 21]) {
        await open(page, url, "&finish=good", hashes[`${name}${hour}`]);
        const data = await frame(page);
        save(`film-look-${name}-${hour}.png`, data);
        // "away" is the mean of several spots 13 m and more from the lamp, so one dark or pale dot does not decide it
        let away = 0;
        for (const x of [13, 16, 19]) for (const row of rows) away += await light(page, data, ...spot(x, row));
        seen[hour] = { under: await light(page, data, ...spot(1.5, z)), away: away / (3 * rows.length) };
      }
      const said = `${name}: noon ${seen[12].away.toFixed(1)}, night ${seen[21].away.toFixed(1)}, under the lamp ${seen[21].under.toFixed(1)}`;
      console.log(`     ${said}`);
      assert.ok(seen[21].away > floor, said);
      assert.ok(seen[21].away < seen[12].away * 0.7, said);
      assert.ok(seen[21].under > seen[21].away + 15, said);
    }
  } },
  { name: "a world with its own ground lies in a larger land of the same paint, by day and by night", async run({ page, assert, url }) {
    for (const hour of [12, 21]) {
      await open(page, url, "&finish=good", hashes[`little${hour}`]);
      assert.deepEqual(await attrs(page), ["good", "film", "own"]);
      const data = await frame(page);
      save(`film-look-little-${hour}.png`, data);
      // the mean of several spots, so one tuft or pebble does not decide it
      const mean = async (xs) => { let sum = 0, n = 0; for (const x of xs) for (const z of [-6, -2, 2, 6]) { sum += await light(page, data, ...spot(x, z)); n++; } return sum / n; };
      const inside = await mean([4, 7, 10]), beyond = await mean([-9, -6, 21, 24]);
      console.log(`     ${hour} h: on the grid ${inside.toFixed(1)}, beyond it ${beyond.toFixed(1)}`);
      assert.ok(Math.abs(inside - beyond) < inside * 0.2, `on the grid ${inside.toFixed(1)}, beyond it ${beyond.toFixed(1)}`);
    }
  } },
  { name: "at noon the endless ground is the same grass as a grassy mound standing on it", async run({ page, assert, url }) {
    await open(page, url, "&finish=good", hashes.mound);
    assert.deepEqual(await attrs(page), ["good", "film", "endless"]);
    const data = await frame(page);
    save("film-look-mound.png", data);
    // the mound stands in the middle of the view; the ground is read all round it, close by, where the picture's soft dark edge has not set in
    const round = (r) => Array.from({ length: 8 }, (_, i) => spot(7 + r * Math.cos((i * Math.PI) / 4), r * Math.sin((i * Math.PI) / 4)));
    const top = await colour(page, data, [spot(7, 0), ...round(1.2)]), beside = await colour(page, data, round(7));
    const said = `mound ${top.map((v) => v.toFixed(0))}, ground ${beside.map((v) => v.toFixed(0))}`;
    console.log(`     ${said}`);
    assert.ok(top.every((v, k) => Math.abs(v - beside[k]) <= SAME_GROUND), said);
    // the grass reads as real grass, not as a lime toy lawn (it was 172, 208, 128)
    const [red, green, blue] = top;
    assert.ok(GRASS_NOON.every(([lo, hi], k) => top[k] >= lo && top[k] <= hi), said);
    assert.ok(green > red && red > blue, said);
  } },
  { name: "Picture quality in Settings: High draws the look here, Auto goes back to plain", async run({ page, assert, url }) {
    await open(page, url, "", hashes.bare);
    await page.evaluate(() => { location.hash = "#/settings/profile"; });
    await page.waitForSelector("#set-picture-quality", { state: "attached" });
    const set = (v) => page.$eval("#set-picture-quality", (s, v) => { s.value = v; s.dispatchEvent(new Event("change")); }, v);
    await set("high");
    await page.waitForFunction(() => document.querySelector("#viewport").dataset.finishLevel === "best");
    await set("auto");
    await page.waitForFunction(() => document.querySelector("#viewport").dataset.finishLevel === "plain");
    assert.equal((await attrs(page))[1], "film");
  } },
  { name: "a phone-wide window has no sideways scroll with the Look box open", async run({ page, assert, url }) {
    await page.setViewportSize({ width: 390, height: 760 });
    await open(page, url, "&finish=good", hashes.bare);
    await page.click("#look-film");
    assert.ok(await page.isVisible("#look-box"));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.screenshot({ path: path.join(OUT, "film-look-390.png") });
    await page.setViewportSize({ width: 1366, height: 800 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(OUT, "film-look-1366.png") });
  } },
  { name: "nothing left this site", async run({ assert }) { assert.deepEqual(outside, []); } },
];

const r = await runPage(steps, { path: hashes.bare, screenshot: "film-look.png", timeout: 120000, beforeGoto: watch });
process.exit(r.ok ? 0 : 1);
