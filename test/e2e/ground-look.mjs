// e2e for the film look's ground, at a forced level on a tiny world (the test machine draws in software): grass and natural colour show and
// plain is still the old picture; the same time gives the same recorded frame twice; painting sand takes the grass away and one Undo brings it
// back; the irregular rock is still picked by a click; snow still whitens the ground; no sideways scroll at 390 px; nothing leaves this site.
import fs from "node:fs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";
import { runPage } from "./page.mjs";

const make = (extra = []) => worldToFragment(applyOperations(createWorld("Ground look"), [
  { op: "terrain_create", size: 17, cell: 1, amplitude: 0 }, { op: "move_item", layer: "ground", id: "terrain", position: [-8, 0, -8] },
  { op: "add_item", layer: "ground", id: "rock-1", kind: "rock", position: [2, 0, 1], params: { radius: 1.5 } },
  { op: "add_camera", id: "cam-1", name: "Camera 1", focalLength: 35 },
  { op: "add_keyframe", camera: "cam-1", t: 0, position: [1, 3, 9], target: [0, 0, 0] },
  { op: "set_cut_list", cuts: [{ camera: "cam-1", start: 0, end: 0.2 }], duration: 0.2 },   // a very short clip
  ...extra,
], { internal: true }));
const hash = make();
const size = { width: 800, height: 520 };
const outside = [];
const watch = async (page, srv) => {
  await page.emulateMedia({ reducedMotion: "reduce" });   // wind holds still in the view, so two pictures can be compared exactly
  page.on("request", (r) => { if (!r.url().startsWith(new URL(srv.url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); });
};

const open = async (page, url, query, world = hash) => {
  await page.goto(`${url}?${query}${world}`, { waitUntil: "load" });
  await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.shapes > 0 && document.querySelector("#viewport canvas")?.dataset.draws > 2);
  await page.waitForTimeout(1200);
};
// the 3D picture alone, without the buttons and messages that lie over it
async function picture(page) {
  const style = await page.addStyleTag({ content: "* { visibility: hidden !important; } #viewport canvas { visibility: visible !important; }" });
  await page.waitForTimeout(700);
  const png = await page.locator("#viewport canvas").screenshot();
  await style.evaluate((n) => n.remove());
  return png;
}
// numbers about two pictures: how many points differ clearly, how uneven the bottom left of the ground is, and how light
const measure = (page, a, b = a) => page.evaluate(async ([x, y]) => {
  const read = async (b64) => { const img = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0))], { type: "image/png" })); const c = new OffscreenCanvas(img.width, img.height).getContext("2d"); c.drawImage(img, 0, 0); return c.getImageData(0, 0, img.width, img.height); };
  const p = await read(x), q = await read(y);
  let differ = 0, rough = 0, light = 0, n = 0;
  for (let i = 0; i < p.data.length; i += 4) if (Math.abs(p.data[i] - q.data[i]) + Math.abs(p.data[i + 1] - q.data[i + 1]) + Math.abs(p.data[i + 2] - q.data[i + 2]) > 30) differ++;
  for (let row = Math.floor(p.height * 0.6); row < p.height; row++) for (let col = 1; col < p.width * 0.35; col++) {   // bottom left: bare ground in every picture, clear of the rock
    const i = (row * p.width + col) * 4;
    rough += Math.abs(p.data[i + 1] - p.data[i - 3]); light += (p.data[i] + p.data[i + 1] + p.data[i + 2]) / 3; n++;
  }
  return { differ: differ / (p.width * p.height), rough: rough / n, light: light / n };
}, [a.toString("base64"), b.toString("base64")]);

// the frames of the clip, as the Save frames button writes them
async function frames(page) {
  await page.evaluate(() => { delete document.documentElement.dataset.recordedFrames; });
  const wait = page.waitForEvent("download", { timeout: 180000 });
  await page.evaluate(() => document.getElementById("record-frames").click());
  const zip = fs.readFileSync(await (await wait).path());
  await page.waitForFunction(() => !!document.documentElement.dataset.recordedFrames);
  return zip;
}

let plain, good;
const steps = [
  { name: "at good the ground has grass and natural colour; at plain it is the flat old ground", async run({ page, assert, url }) {
    await page.setViewportSize(size);
    await open(page, url, "finish=plain");
    plain = await picture(page);
    await open(page, url, "finish=good&again=1");
    assert.equal(await page.$eval("#viewport", (v) => v.dataset.finishLevel), "good");
    good = await picture(page);
    const before = await measure(page, plain), after = await measure(page, good), both = await measure(page, plain, good);
    assert.ok(both.differ > 0.1, `the picture hardly changed: ${JSON.stringify(both)}`);
    console.log("     unevenness", before.rough.toFixed(2), after.rough.toFixed(2));
    assert.ok(after.rough > before.rough * 3 + 1, `the ground is still flat: ${before.rough} then ${after.rough}`);
    assert.ok((await picture(page)).equals(good), "the same time gave another picture");
    await page.screenshot({ path: new URL("./out/ground-look-good.png", import.meta.url).pathname });
  } },
  { name: "the plain look chosen in the world gives the old picture, pixel for pixel", async run({ page, assert, url }) {
    await open(page, url, "finish=good&again=2", make([{ op: "set_finish", style: "plain" }]));
    assert.ok((await picture(page)).equals(plain));
  } },
  { name: "painting sand takes the grass away, and one Undo brings back the same grass", async run({ page, assert, url }) {
    await open(page, url, "finish=good&again=3");
    const start = await picture(page);
    assert.ok(start.equals(good), "the same world gave other grass");
    await page.fill("#nl-input", "make all the ground sand");
    await page.press("#nl-input", "Enter");
    await page.waitForTimeout(1500);
    const sand = await picture(page);
    const grassy = await measure(page, start), sandy = await measure(page, sand);
    console.log("     unevenness", grassy.rough.toFixed(2), sandy.rough.toFixed(2));
    assert.ok(sandy.rough < grassy.rough * 0.8, "grass is still there");
    await page.evaluate(() => document.getElementById("undo").click());
    await page.waitForTimeout(1500);
    assert.ok((await picture(page)).equals(start), "Undo did not bring back the same picture");
  } },
  { name: "a click on the irregular rock selects the rock", async run({ page, assert, url }) {
    await open(page, url, "finish=good&finish-test=1&again=4");
    const at = await page.evaluate(() => {
      const hook = window.SyokOpenWorldFinishTest, rock = hook.objects().find((o) => o.userData.id === "rock-1");
      return { rich: rock.userData.rich === true, xy: hook.screenOf(rock) };
    });
    assert.ok(at.rich);
    await page.mouse.click(...at.xy);
    await page.waitForFunction(() => /rock-1/.test(document.getElementById("selection").textContent));
  } },
  { name: "the same clip recorded twice gives the same frames", async run({ page, assert, url }) {
    await open(page, url, "finish=good&again=5", make([{ op: "set_sky", wind: 0.8 }]));
    const one = await frames(page), two = await frames(page);
    assert.ok(one.length > 10000 && one.equals(two), `${one.length} ${two.length}`);
  } },
  { name: "snow still whitens the film-look ground", async run({ page, assert, url }) {
    await open(page, url, "finish=good&again=6", make([{ op: "set_sky", weather: "overcast" }]));
    const dry = await measure(page, await picture(page));
    await open(page, url, "finish=good&again=7", make([{ op: "set_sky", weather: "snow", amount: 1 }]));
    const snow = await measure(page, await picture(page));
    assert.ok(snow.light > dry.light + 25, `${dry.light} then ${snow.light}`);
  } },
  { name: "no sideways scroll at 390 px wide", async run({ page, assert, url }) {
    await page.setViewportSize({ width: 390, height: 740 });
    await open(page, url, "finish=good&again=8");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.screenshot({ path: new URL("./out/ground-look-390.png", import.meta.url).pathname });
  } },
  { name: "nothing left this site", async run({ assert }) { assert.deepEqual(outside, []); } },
];

const r = await runPage(steps, { path: hash, screenshot: "ground-look.png", timeout: 60000, beforeGoto: watch });
process.exit(r.ok ? 0 : 1);
