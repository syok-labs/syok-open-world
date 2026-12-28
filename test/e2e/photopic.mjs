// e2e for "Photo picture" (Export menu). Path tracing itself cannot run on a test machine (software WebGPU crashes headless Chrome), so
// the path tracer is replaced, through the test hook (?photo-test=1), by a stand-in that draws the COPIED scene the ordinary way. That
// checks the copier against the page's own view, and the panel's states: progress, Stop, Save picture, Keep in Library, Close, the
// sentences for no WebGPU, for a graphics chip that never finishes a pass, and for a world that is too big; and the page draws again.
import fs from "node:fs";
import path from "node:path";
import { runPage, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { buildTemplate } from "../../src/templates.mjs";
import { worldToFragment } from "../../src/share.mjs";

const people = applyOperations(createWorld("People"), [
  { op: "add_cast", id: "p-1", kind: "person", name: "Cook", position: [-6, 0, 1] },
  { op: "add_cast", id: "p-2", kind: "person", name: "Guest", position: [-4.4, 0, 1.4] },
  { op: "add_item", layer: "build", id: "house-1", kind: "house", position: [-7, 0, -5] },
]);
const park = worldToFragment(buildTemplate("city_park")), crowd = worldToFragment(people);
const size = { width: 1280, height: 720 };
// How far the copy's colours may be from the page's own view, on a scale of 0 to 255: the mean of each colour over the compared part,
// and the mean difference over 8 x 3 patches of it. Compared: the lower three fifths of the picture. Above that the page's view fades into
// its far haze, which a photo picture does not draw (its result line says so). The stand-in also draws no shadows.
const TOLERANCE = { whole: 20, patches: 24 };
const outside = [];
const watch = async (page, srv) => { page.on("request", (r) => { if (!r.url().startsWith(new URL(srv.url).origin) && !/^(data|blob):/.test(r.url())) outside.push(r.url()); }); };

const ready = async (page) => {
  await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.shapes > 0 && document.querySelector("#viewport canvas")?.dataset.draws > 2);
  await page.waitForTimeout(1200);
};
const open = async (page, url, hash, extra = "") => {
  await page.goto("about:blank");
  await page.goto(`${url}?finish=good${extra}${hash}`, { waitUntil: "load" });
  await ready(page);
};
// puts the stand-in where the path tracer would be. draws: how many calls until the last pass; 0: never a pass (a chip that cannot do it)
const standIn = (page, { draws = 12, quiet = null, limits = null } = {}) => page.evaluate(({ draws, quiet, limits }) => {
  const hook = window.SyokOpenWorldPhotoTest;
  window.__photo = { disposed: 0, made: 0 };
  hook.quiet = quiet; hook.limits = limits;
  hook.engine = (T, copy, { width, height }, { target }) => {
    const renderer = new T.WebGPURenderer({ antialias: true, forceWebGL: true });
    let calls = 0;
    window.__photo.made++;
    return {
      canvas: renderer.domElement,
      async prepare() { renderer.setSize(width, height, false); renderer.toneMapping = copy.tone; renderer.toneMappingExposure = copy.exposure; await renderer.init(); },
      sample() { if (!draws) return; calls++; renderer.render(copy.scene, copy.camera); },
      wait: () => new Promise((done) => setTimeout(done, 150)),
      passes: () => (draws ? Math.floor(calls * target / draws) : 0),
      done: () => !!draws && calls >= draws,
      dispose() { window.__photo.disposed++; renderer.dispose(); },
    };
  };
}, { draws, quiet, limits });

const press = (page, id) => page.evaluate((i) => document.getElementById(i).click(), id);
const state = (page) => page.evaluate(() => document.getElementById("photo-dialog").dataset.state);
const words = (page) => page.evaluate(() => document.getElementById("photo-status").textContent);
const reach = (page, name) => page.waitForFunction((n) => document.getElementById("photo-dialog").dataset.state === n, name, { timeout: 240000 });
const draws = (page) => page.evaluate(() => Number(document.querySelector("#viewport canvas").dataset.draws));

// the page's own view without anything lying over it
async function view(page) {
  const style = await page.addStyleTag({ content: "* { visibility: hidden !important; } #viewport canvas { visibility: visible !important; }" });
  await page.waitForTimeout(600);
  const png = await page.locator("#viewport canvas").screenshot();
  await style.evaluate((n) => n.remove());
  return png;
}
// average colours of two pictures, whole and in 8 x 5 patches, both shrunk to the same small size in the page
const compare = (page, a, b) => page.evaluate(async ([a, b]) => {
  const small = async (src) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement("canvas"); c.width = 160; c.height = 100;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0, 160, 100);
    return g.getImageData(0, 0, 160, 100).data;
  };
  const [x, y] = [await small(a), await small(b)];
  const mean = (d, x0, y0, w, h) => { const m = [0, 0, 0]; for (let j = y0; j < y0 + h; j++) for (let i = x0; i < x0 + w; i++) for (let c = 0; c < 3; c++) m[c] += d[(j * 160 + i) * 4 + c] / (w * h); return m; };
  const low = mean(y, 0, 40, 160, 60), whole = mean(x, 0, 40, 160, 60).map((v, c) => Math.abs(v - low[c]));
  let patches = 0, spread = 0;
  for (let j = 2; j < 5; j++) for (let i = 0; i < 8; i++) { const p = mean(x, i * 20, j * 20, 20, 20), q = mean(y, i * 20, j * 20, 20, 20); patches += p.reduce((s, v, c) => s + Math.abs(v - q[c]), 0) / 3 / 24; }
  for (let i = 0; i < y.length; i += 4) spread += Math.abs(y[i + 1] - y[(i + 400) % y.length + 1]) / (y.length / 4);
  return { whole: Math.max(...whole), patches, spread };
}, [a, b].map((png) => (typeof png === "string" ? png : `data:image/png;base64,${png.toString("base64")}`)));
const photo = (page) => page.evaluate(() => document.getElementById("photo-canvas").toDataURL("image/png"));

async function copied(page, assert, url, hash, name) {
  await open(page, url, hash, "&photo-test=1");
  await page.setViewportSize(size);
  await ready(page);
  const own = await view(page);
  await standIn(page);
  await press(page, "photo-picture");
  await reach(page, "done");
  const made = await photo(page);
  fs.writeFileSync(path.join(OUT, `photopic-${name}-page.png`), own);
  fs.writeFileSync(path.join(OUT, `photopic-${name}-copy.png`), Buffer.from(made.split(",")[1], "base64"));
  const found = await page.evaluate(() => window.SyokOpenWorldPhotoTest.last);
  const close = await compare(page, own, made);
  console.log(`     ${name}: ${JSON.stringify(found)} colours ${JSON.stringify(close)}`);
  assert.ok(found.objects > 5 && found.counts.drawn > 100, "the copy holds the world");
  assert.ok(close.spread > 1, "the picture is not one flat colour");
  assert.ok(close.whole <= TOLERANCE.whole, `whole picture colour differs by ${close.whole}`);
  assert.ok(close.patches <= TOLERANCE.patches, `patches differ by ${close.patches}`);
  return found;
}

const steps = [
  { name: "the copy of the city park looks like the page's own view", async run({ page, assert, url }) {
    const found = await copied(page, assert, url, park, "park");
    assert.ok(found.leftOut.includes("haze"));
    assert.match(await words(page), /^Done: 60 passes in \d+ seconds?\.$/);
    assert.match(await page.evaluate(() => document.getElementById("photo-note").textContent), /^Not in the photo picture: .*the far haze\./);
  } },
  { name: "Save picture downloads a PNG of the chosen size, Keep in Library keeps it, and Close frees everything", async run({ page, assert }) {
    const [download] = await Promise.all([page.waitForEvent("download"), press(page, "photo-save")]);
    assert.match(download.suggestedFilename(), /^[a-z0-9-]+-photo-picture\.png$/);
    const file = fs.readFileSync(await download.path());
    assert.equal(file.subarray(1, 4).toString(), "PNG");
    assert.equal(file.readUInt32BE(16), 960, "automatic size in this window");
    await press(page, "photo-keep");
    await page.waitForFunction(() => document.getElementById("photo-status").textContent === "Kept in your Library.");
    await press(page, "photo-close");
    assert.equal(await page.evaluate(() => document.getElementById("photo-dialog").open), false);
    assert.deepEqual(await page.evaluate(() => [window.__photo.made, window.__photo.disposed, document.getElementById("photo-canvas").hidden]), [1, 1, true]);
  } },
  { name: "the page draws again afterwards", async run({ page, assert }) {
    const before = await draws(page);
    await page.waitForFunction((n) => Number(document.querySelector("#viewport canvas").dataset.draws) > n + 1, before);
  } },
  { name: "while it works it says the pass, the page's drawing rests, and Stop keeps what is there", async run({ page, assert }) {
    await standIn(page, { draws: 400 });
    await press(page, "photo-picture");
    await page.waitForFunction(() => /^Pass \d+ of 60, (about .* left|a few seconds left|over an hour left)$/.test(document.getElementById("photo-status").textContent), null, { timeout: 240000 });
    const resting = await draws(page);
    await page.waitForTimeout(1500);
    assert.equal(await draws(page), resting, "the page drew while the picture was being made");
    assert.equal(await page.evaluate(() => document.getElementById("photo-save").disabled), true);
    await press(page, "photo-stop");
    assert.equal(await state(page), "stopped");
    assert.match(await words(page), /^Stopped at pass \d+ of 60\. You can save what you see\.$/);
    assert.deepEqual(await page.evaluate(() => [document.getElementById("photo-save").disabled, document.getElementById("photo-canvas").hidden, window.__photo.disposed]), [false, false, 1]);
    await page.waitForFunction((n) => Number(document.querySelector("#viewport canvas").dataset.draws) > n + 1, resting);
    await press(page, "photo-close");
  } },
  { name: "a chip that never finishes a pass gets a plain sentence, not a wait for ever", async run({ page, assert }) {
    await standIn(page, { draws: 0, quiet: 3 });
    await press(page, "photo-picture");
    await reach(page, "failed");
    assert.match(await words(page), /^The photo picture did not start on this graphics chip\./);
    assert.equal(await page.evaluate(() => window.__photo.disposed), 1);
    const before = await draws(page);
    await page.waitForFunction((n) => Number(document.querySelector("#viewport canvas").dataset.draws) > n + 1, before);
    await press(page, "photo-close");
  } },
  { name: "a world that is too big is refused before anything starts", async run({ page, assert }) {
    await standIn(page, { limits: { maxBinding: 130 * 500 } });
    await press(page, "photo-picture");
    await reach(page, "failed");
    assert.match(await words(page), /^This world has [\d,]+ triangles of shapes, more than a photo picture can hold here \(about 1,000\)/);
    assert.equal(await page.evaluate(() => window.__photo.made), 0);
    await press(page, "photo-close");
  } },
  { name: "people are in the copy", async run({ page, assert, url }) {
    await copied(page, assert, url, crowd, "people");
    await press(page, "photo-close");
  } },
  { name: "a selected item is not painted as selected in the picture, and stays selected", async run({ page, assert, url }) {
    await open(page, url, crowd, "&photo-test=1&again=1");
    await page.setViewportSize(size);
    await standIn(page);
    await press(page, "photo-picture");
    await reach(page, "done");
    const plainOne = await photo(page);
    await press(page, "photo-close");
    await page.evaluate(() => { document.getElementById("toggle-outline").click(); });
    await page.evaluate(() => [...document.querySelectorAll("#outline button")].find((b) => /house/i.test(b.textContent)).click());
    await page.waitForFunction(() => /house-1/.test(document.getElementById("selection").textContent));
    await press(page, "photo-picture");
    await reach(page, "done");
    const picked = await compare(page, plainOne, await photo(page));
    assert.ok(picked.patches < 2, `the selection colour is in the picture: ${picked.patches}`);
    assert.match(await page.evaluate(() => document.getElementById("selection").textContent), /house-1/);
    await press(page, "photo-close");
  } },
  { name: "the words \"make a photo of this\" open it, with no model asked", async run({ page, url }) {
    await open(page, url, crowd, "&photo-test=1&again=2");
    await standIn(page);
    await page.fill("#nl-input", "make a photo of this");
    await page.press("#nl-input", "Enter");
    await reach(page, "done");
    await press(page, "photo-close");
  } },
  { name: "Close and reopen in the same turn: the late 'close' event does not wipe the new picture", async run({ page, assert, url }) {
    await open(page, url, crowd, "&photo-test=1&again=4");
    await standIn(page);
    await press(page, "photo-picture");
    await reach(page, "done");
    await page.evaluate(() => { document.getElementById("photo-close").click(); document.getElementById("photo-picture").click(); });
    await reach(page, "done");
    await page.waitForTimeout(500);
    assert.deepEqual(await page.evaluate(() => [document.getElementById("photo-dialog").open, document.getElementById("photo-dialog").dataset.state, document.getElementById("photo-canvas").hidden, document.getElementById("photo-canvas").width]), [true, "done", false, 960]);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.getElementById("photo-dialog").dataset.state === "closed");
    assert.equal(await page.evaluate(() => document.getElementById("photo-canvas").hidden), true);
  } },
  { name: "without WebGPU the button still answers, with what to do", async run({ page, assert, url }) {
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "gpu", { get: () => undefined }));
    await open(page, url, park, "&again=3");
    await press(page, "photo-picture");
    await reach(page, "failed");
    assert.equal(await words(page), "Photo picture needs WebGPU, which this browser does not offer here. Open this page in a current Chrome or Edge on a computer.");
    assert.equal(await page.evaluate(() => typeof window.SyokOpenWorldPhotoTest), "undefined", "the test hook is only there when asked for");
    await press(page, "photo-close");
    assert.equal(await page.evaluate(() => performance.getEntriesByType("resource").some((e) => /pathtracer/.test(e.name))), false, "the path tracer was fetched although it cannot run");
  } },
  { name: "nothing was asked of any other site", async run({ assert }) { assert.deepEqual(outside, []); } },
];

const r = await runPage(steps, { screenshot: "photopic.png", beforeGoto: watch, timeout: 240000 });
process.exit(r.ok ? 0 : 1);
