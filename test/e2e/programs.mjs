// e2e: changing the world does not throw shader programs away and build them again.
// Seen on the owner's computer (Intel UHD 620): after every edit the view froze for about a second. The scene's objects are put together again on
// each change, and the old materials were let go before the new ones were drawn, so every shader program they shared was deleted and built again
// (11 in the village; 3 more for a world with its own ground). The old materials are now let go after the new scene has been drawn once.
// What is counted here is the browser's own calls (linkProgram, deleteProgram), so the numbers are the same on any machine.
// The same at dusk and dawn: the lamps coming on changes the count of lights three.js builds programs for, and every lit program was built again
// at each crossing (9 to 16, about a second each time). Now no program is ever thrown away, the big lit programs are built ahead of time a moment
// after the scene is drawn, and a second day builds nothing at all.
import { runPage } from "./page.mjs";
import { catalogue } from "../../src/templatecatalog.mjs";
import { worldToFragment } from "../../src/share.mjs";

const hashOf = (id) => worldToFragment(catalogue().entries.find((e) => e.id === id).world());
const count = () => {
  const P = WebGL2RenderingContext.prototype, S = (window.__gl = { link: 0, del: 0 });
  for (const [n, k] of [["linkProgram", "link"], ["deleteProgram", "del"]]) { const f = P[n]; P[n] = function (...a) { S[k]++; return f.apply(this, a); }; }
};
let visit = 0;
async function open(page, url, level, hash) {
  await page.goto(`${url}?visit=${++visit}&finish=${level}&finish-test=1${hash}`, { waitUntil: "load" });
  await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.shapes > 0 && document.querySelector("#viewport canvas")?.dataset.draws > 2);
  // a moment after the scene is drawn the view builds the programs for the lamps' other state ahead of time; the counting starts after that
  await page.waitForFunction(() => document.getElementById("viewport").dataset.warmed !== undefined, null, { timeout: 20000 });
  await page.waitForTimeout(300);
}
// does `what` in the page `times` times, drawing a few frames after each, and says how many programs were deleted and built during each
const during = (page, what, times = 3) => page.evaluate(async ([name, n]) => {
  const frames = async (k) => { for (let i = 0; i < k; i++) await new Promise((r) => requestAnimationFrame(r)); };
  const act = {
    redraw: () => window.SyokOpenWorldFinishTest.redraw(),
    hour: (i) => { const h = document.getElementById("sky-hour"); h.value = String(10 + i); h.dispatchEvent(new Event("input", { bubbles: true })); h.dispatchEvent(new Event("change", { bubbles: true })); },
  }[name];
  const rows = [];
  await frames(4);
  for (let i = 0; i < n; i++) {
    const a = { ...window.__gl };
    act(i);
    await frames(4);
    rows.push([window.__gl.del - a.del, window.__gl.link - a.link]);
  }
  return rows;
}, [what, times]);
// moves the time of day through `hours`; for each step: programs deleted, programs built, and the kinds of the ones built (the first part of
// three.js's own name for a program: "physical" and "lambert" are lit surfaces, the big ones)
const day = (page, hours) => page.evaluate(async (list) => {
  const frames = async (k) => { for (let i = 0; i < k; i++) await new Promise((r) => requestAnimationFrame(r)); };
  const h = document.getElementById("sky-hour"), T = window.SyokOpenWorldFinishTest, rows = [];
  await frames(4);
  for (const v of list) {
    const a = { ...window.__gl }, before = new Set(T.programs());
    h.value = String(v); h.dispatchEvent(new Event("input", { bubbles: true })); h.dispatchEvent(new Event("change", { bubbles: true }));
    await frames(4);
    rows.push({ hour: v, deleted: window.__gl.del - a.del, built: window.__gl.link - a.link, kinds: T.programs().filter((x) => !before.has(x)).map((x) => x.split(":")[0]) });
  }
  return rows;
}, hours);
const LIT = ["physical", "lambert", "phong", "toon"];   // three.js's kinds of surface that take light: the big programs, built for each count of lights
const DAY = [12, 18, 18.5, 22, 6.5, 12];   // noon, the lamps come on, night, deep night, dawn, noon
const none = (assert, rows, what) => assert.deepEqual(rows, rows.map(() => [0, 0]), `${what}: [programs deleted, programs built] each time, got ${JSON.stringify(rows)}`);

const steps = [];
for (const [id, level] of [["village", "good"], ["cliff_coast_path", "good"], ["cliff_coast_path", "best"]]) {
  steps.push({ name: `${id} at ${level}: drawing the scene again, and moving the time of day, builds no shader program again`, async run({ page, assert, url }) {
    await page.setViewportSize({ width: 420, height: 300 });   // small: the test machine draws each frame on the processor
    await open(page, url, level, hashOf(id));
    const made = await page.evaluate(() => window.__gl.link);
    assert.ok(made >= 10, `the look's own programs were built once at the start (${made})`);   // so a count of 0 below is not an empty page
    const warms = () => page.$eval("#viewport", (v) => Number(v.dataset.warms) || 0), before = await warms();
    none(assert, await during(page, "redraw"), "the scene put together again");
    none(assert, await during(page, "hour"), "the time of day moved an hour");
    await page.waitForTimeout(1300);   // the building ahead comes 0.9 s after a change: it must find nothing new to do after these six
    assert.equal(await warms(), before, "nothing was built ahead again after changes that brought no new program");
  } });
}
for (const id of ["village", "cliff_coast_path"]) {
  steps.push({ name: `${id}: a whole day, twice. Nothing is ever thrown away, no lit program is built at dusk, and the second day builds nothing`, async run({ page, assert, url }) {
    await page.setViewportSize({ width: 420, height: 300 });
    await open(page, url, "good", hashOf(id));
    const first = await day(page, DAY), second = await day(page, DAY);
    const tell = JSON.stringify(first.filter((r) => r.deleted || r.built));
    assert.equal(first.concat(second).reduce((n, r) => n + r.deleted, 0), 0, "no program is thrown away: " + tell);
    assert.deepEqual(first.flatMap((r) => r.kinds).filter((k) => LIT.includes(k)), [], "no lit program is built when the lamps come on or go off: " + tell);
    assert.ok(first.some((r) => r.hour >= 18 || r.hour < 6), "the day went through a night");
    assert.deepEqual(second.filter((r) => r.built), [], "the second day builds nothing");
  } });
}

const r = await runPage(steps, { path: hashOf("village"), screenshot: "programs.png", timeout: 180000, initScript: count });
process.exit(r.ok ? 0 : 1);
