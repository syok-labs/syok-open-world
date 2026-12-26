// e2e for the Look's three light passes, with real pixels. The test machine draws on the processor, so a level is forced (?finish=best or good) on tiny
// worlds. Each shot is drawn as the Film step draws it (the recorder, a shot camera), once as built and once with one pass taken out through the test
// hook (?finish-test=1), and the two pictures are compared: a corner is darker and the sky is not; sun rays brighten round a half-hidden low sun and do
// nothing with the sun behind the camera; at f/2.8 what is far is blurred and what the camera looks at stays sharp, at f/16 nothing is. The free view
// never blurs. The same shot recorded twice, with all three on, gives the same frames. Words turn the sun rays off and on, one Undo each.
import fs from "node:fs";
import path from "node:path";
import { runPage, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { sunPosition } from "../../src/sky.mjs";
import { worldToFragment } from "../../src/share.mjs";

const make = (items, hour, camera, internal = []) => {
  const w = applyOperations(createWorld("Light"), [
    ...items, { op: "set_sky", hour, weather: "clear", amount: 1 },
    { op: "add_camera", id: "cam-1", name: "Camera 1", focalLength: camera.focal ?? 35, aperture: camera.aperture ?? "f/16" },
    { op: "add_keyframe", camera: "cam-1", t: 0, position: camera.position, target: camera.target },
    { op: "set_cut_list", cuts: [{ camera: "cam-1", start: 0, end: 0.25 }], duration: 0.25 },
  ]);
  return internal.length ? applyOperations(w, internal, { internal: true }) : w;
};
const item = (id, kind, position, extra = {}) => ({ op: "add_item", layer: "build", id, kind, position, ...extra });

// a street corner at noon: two walls that meet, a lamp post in front of one and a house; the sky above
const corner = make([
  item("wall-1", "wall", [0, 0, -3], { params: { length: 10, height: 3 } }),
  item("wall-2", "wall", [-5, 0, 0], { rotationY: 90, params: { length: 6, height: 3 } }),
  item("post-1", "lamp_post", [1.5, 0, -0.5]),
], 11, { position: [4, 3.2, 6], target: [-2, 0.8, -2.5] });
// a low sun in the west (17:30), half behind a tower; the camera looks into it, or away from it
const sun = sunPosition(17.5).direction, eye = [20, 1.7, 0];
const toward = eye.map((v, i) => v + sun[i] * 30), away = [eye[0] + 30, toward[1], eye[2] - sun[2] * 30];
const towers = [item("tower-1", "tower", [-10, 0, 4.2], { params: { radius: 2.8, height: 14 } }), item("fence-1", "fence", [8, 0, -1], { rotationY: 90, params: { length: 14 } })];
const facing = make(towers, 17.5, { position: eye, target: toward });
const behind = make(towers, 17.5, { position: eye, target: away });
// a person 4 m from the camera, a street far behind
const street = [{ op: "add_cast", id: "p-1", kind: "person", position: [0, 0, 0] },
  ...[-12, -4, 4, 12].map((x, i) => item(`house-${i}`, "house", [x, 0, -26], { params: { width: 6 } })),
  ...[-6, -2.5, 2.5, 6].map((x, i) => item(`post-${i}`, "lamp_post", [x, 0, -16]))];
const lens = (aperture) => make(street, 11, { position: [0, 1.6, 4], target: [0, 1.2, 0], focal: 50, aperture });
const wide = lens("f/2.8"), shut = lens("f/16");
// everything at once
const all = make([...towers, { op: "add_cast", id: "p-1", kind: "person", position: [15, 0, 0] }], 17.5, { position: eye, target: toward, aperture: "f/2.8" });

const hashes = Object.fromEntries(Object.entries({ corner, facing, behind, wide, shut, all }).map(([k, w]) => [k, worldToFragment(w)]));
const outside = [];
const watch = async (page, srv) => { page.on("request", (r) => { if (!r.url().startsWith(new URL(srv.url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); }); };

let visit = 0;
async function open(page, url, level, hash) {
  await page.goto(`${url}?visit=${++visit}&finish=${level}&finish-test=1${hash}`, { waitUntil: "load" });
  await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.shapes > 0 && document.querySelector("#viewport canvas")?.dataset.draws > 2);
  await page.waitForTimeout(600);
}
// takes passes out of every pipeline made from now on (each recording makes a new one): the same name registered again with nothing to do
const without = (page, ...ids) => page.evaluate((ids) => {
  const ORDER = { "corner-shadows": 20, "sun-rays": 30, "lens-blur": 40 };
  for (const id of ids) window.SyokOpenWorldFinishTest.registerPass({ id, order: ORDER[id], make: () => ({ pass: { enabled: false, needsSwap: false, setSize() {}, render() {}, dispose() {} } }) });
}, ids);
// the first frame of the shot, as the Film step draws it
const frame = (page) => page.evaluate(async () => {
  const detail = { shot: { cameraId: "cam-1", start: 0, end: 0.25 }, want: "ends" };
  document.dispatchEvent(new CustomEvent("syok-shot-render", { detail }));
  return (await detail.promise).first;
});
// numbers of two pictures in a box [x0, y0, x1, y1] (parts of width and height): mean brightness of each, mean and largest change, and how much
// neighbouring spots differ in each (sharpness)
const compare = (page, a, b, box = [0, 0, 1, 1]) => page.evaluate(async ([a, b, box]) => {
  const read = async (src) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height }), g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const x = Math.round(box[0] * img.width), y = Math.round(box[1] * img.height), w = Math.round(box[2] * img.width) - x, h = Math.round(box[3] * img.height) - y;
    const d = g.getImageData(x, y, w, h).data, l = new Float64Array(w * h);
    for (let i = 0; i < w * h; i++) l[i] = 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
    let mean = 0, edge = 0;
    for (let i = 0; i < l.length; i++) mean += l[i] / l.length;
    for (let j = 0; j < h; j++) for (let i = 1; i < w; i++) edge += Math.abs(l[j * w + i] - l[j * w + i - 1]) / ((w - 1) * h);
    return { l, mean, edge };
  };
  const one = await read(a), two = await read(b);
  let diff = 0, darker = 0, most = 0;
  for (let i = 0; i < one.l.length; i++) { const d = one.l[i] - two.l[i]; diff += Math.abs(d) / one.l.length; most = Math.max(most, Math.abs(d)); if (d < -6) darker++; }
  return { a: one.mean, b: two.mean, diff, most, darker: darker / one.l.length, edgeA: one.edge, edgeB: two.edge };
}, [a, b, box]);
const save = (name, data) => fs.writeFileSync(path.join(OUT, name), Buffer.from(data.split(",")[1], "base64"));
// every colour frame the video writer is handed while the shoot is recorded, as drawn (before video packing)
async function recorded(page) {
  await page.evaluate(() => {
    const Real = window.__Real ||= window.VideoFrame;
    window.__frames = [];
    window.VideoFrame = class extends Real { constructor(source, init) { super(source, init); if (source instanceof HTMLCanvasElement) window.__frames.push(source.toDataURL("image/png")); } };
    delete document.documentElement.dataset.recorded;
    document.getElementById("record").click();
  });
  await page.waitForFunction(() => !!document.documentElement.dataset.recorded, null, { timeout: 240000 });
  return page.evaluate(() => window.__frames.slice(0, JSON.parse(document.documentElement.dataset.recorded).frames));
}
async function picture(page) {
  const style = await page.addStyleTag({ content: "body * { visibility: hidden !important } #viewport canvas { visibility: visible !important }" });
  await page.waitForTimeout(700);
  const png = await page.locator("#viewport canvas").screenshot();
  await style.evaluate((n) => n.remove());
  return png;
}
// an on/off pair of the same shot, saved for the eyes
async function pair(page, url, level, hash, id, name) {
  await open(page, url, level, hash);
  const on = await frame(page);
  await without(page, id);
  const off = await frame(page);
  save(`${name}-on.png`, on); save(`${name}-off.png`, off);
  return [on, off];
}

const steps = [
  { name: "soft corner shadows: darker where things meet, the sky untouched, the same picture twice", async run({ page, assert, url }) {
    await page.setViewportSize({ width: 560, height: 360 });
    await open(page, url, "best", hashes.corner);
    const on = await frame(page), again = await frame(page);
    assert.equal(on, again, "the same view gives the same picture");
    await without(page, "corner-shadows");
    const off = await frame(page);
    save("light-corner-on.png", on); save("light-corner-off.png", off);
    const whole = await compare(page, on, off), sky = await compare(page, on, off, [0, 0, 1, 0.08]);
    assert.ok(whole.darker > 0.004, `spots clearly darker: ${(whole.darker * 100).toFixed(2)} percent`);
    assert.ok(whole.a < whole.b, "nothing gets brighter on the whole");
    assert.ok(sky.most < 1.5, `the sky changed by ${sky.most.toFixed(1)}`);
  } },
  { name: "at good the soft corner shadows are not drawn (the level table), the sun rays are", async run({ page, assert, url }) {
    const [a, b] = await pair(page, url, "good", hashes.corner, "corner-shadows", "light-good-corner");
    assert.equal(a, b, "good draws no corner shadows");
    const [on, off] = await pair(page, url, "good", hashes.facing, "sun-rays", "light-good-rays");
    assert.ok((await compare(page, on, off, [0.25, 0.15, 0.75, 0.75])).a > (await compare(page, on, off, [0.25, 0.15, 0.75, 0.75])).b + 3, "sun rays show at good");
  } },
  { name: "sun rays: brighter round a half-hidden low sun, nothing at all with the sun behind the camera", async run({ page, assert, url }) {
    const [on, off] = await pair(page, url, "best", hashes.facing, "sun-rays", "light-rays");
    const near = await compare(page, on, off, [0.3, 0.2, 0.7, 0.7]), whole = await compare(page, on, off);
    assert.ok(near.a > near.b + 4, `round the sun ${near.b.toFixed(1)} without, ${near.a.toFixed(1)} with`);
    assert.ok(whole.a - whole.b < near.a - near.b, "strongest near the sun");
    assert.ok(whole.a < 215, `not washed out: ${whole.a.toFixed(0)}`);
    const [back, plain] = await pair(page, url, "best", hashes.behind, "sun-rays", "light-rays-behind");
    assert.equal(back, plain, "the sun behind the camera gives no rays");
  } },
  { name: "lens blur: at f/2.8 the far street is softer and the person stays sharp; at f/16 nothing changes", async run({ page, assert, url }) {
    const [on, off] = await pair(page, url, "best", hashes.wide, "lens-blur", "light-lens-f28");
    const far = await compare(page, on, off, [0, 0.3, 0.4, 0.55]), person = await compare(page, on, off, [0.485, 0.42, 0.515, 0.62]);
    assert.ok(far.edgeA < far.edgeB * 0.8, `far sharpness ${far.edgeB.toFixed(2)} without, ${far.edgeA.toFixed(2)} at f/2.8`);
    assert.ok(person.edgeA > person.edgeB * 0.9, `person sharpness ${person.edgeB.toFixed(2)} without, ${person.edgeA.toFixed(2)} at f/2.8`);
    const [a, b] = await pair(page, url, "best", hashes.shut, "lens-blur", "light-lens-f16");
    assert.equal(a, b, "f/16 blurs nothing");
    assert.ok((await compare(page, on, a, [0, 0.3, 0.4, 0.55])).edgeA < far.edgeB * 0.8, "f/2.8 is blurrier than f/16");
  } },
  { name: "the free view of the editor never blurs", async run({ page, assert, url }) {
    // a new name registered makes the view build its passes again, with whatever is registered by then
    const rebuild = () => page.evaluate(() => { window.SyokOpenWorldFinishTest.registerPass({ id: "extra", order: 45, make: () => ({ pass: { enabled: false, needsSwap: false, setSize() {}, render() {}, dispose() {} } }) }); window.SyokOpenWorldFinishTest.redraw(); });
    await open(page, url, "best", hashes.wide);
    await rebuild(); await page.waitForTimeout(1500);
    const on = await picture(page);
    await open(page, url, "best", hashes.wide);
    await without(page, "lens-blur"); await rebuild(); await page.waitForTimeout(1500);
    assert.ok((await picture(page)).equals(on), "the view differs with the lens blur taken out");
  } },
  { name: "the same shot recorded twice with all three on gives the same frames", async run({ page, assert, url }) {
    await open(page, url, "best", hashes.all);
    const one = await recorded(page), two = await recorded(page);
    assert.ok(one.length >= 4, `${one.length} frames`);
    assert.deepEqual(two, one);
    save("light-all.png", one[0]);
  } },
  { name: "'no sun rays' turns them off, one Undo brings them back, 'add sun rays' makes them stronger", async run({ page, assert, url }) {
    await open(page, url, "best", hashes.facing);
    const start = await frame(page);
    const say = async (words, expected) => {
      await page.fill("#nl-input", words);
      await page.press("#nl-input", "Enter");
      await page.waitForFunction((t) => document.body.innerText.includes(t), expected);
      await page.waitForTimeout(400);
    };
    await say("no sun rays", "Look: sun rays off");
    const off = await frame(page);
    assert.ok((await compare(page, start, off, [0.3, 0.2, 0.7, 0.7])).a > (await compare(page, start, off, [0.3, 0.2, 0.7, 0.7])).b + 4, "still rays after 'no sun rays'");
    await page.evaluate(() => document.getElementById("undo").click());
    await page.waitForTimeout(600);
    assert.equal(await frame(page), start, "one Undo gives the same picture back");
    await say("add sun rays", "Look: sun rays stronger");
    const more = await frame(page);
    assert.ok((await compare(page, more, start, [0.3, 0.2, 0.7, 0.7])).a > (await compare(page, more, start, [0.3, 0.2, 0.7, 0.7])).b + 1, "not stronger");
  } },
  { name: "nothing left this site", async run({ assert }) { assert.deepEqual(outside, []); } },
];

const r = await runPage(steps, { path: hashes.corner, screenshot: "light.png", timeout: 180000, beforeGoto: watch });
process.exit(r.ok ? 0 : 1);
