// e2e: changing the world does not throw shader programs away and build them again.
// Seen on the owner's computer (Intel UHD 620): after every edit the view froze for about a second. The scene's objects are put together again on
// each change, and the old materials were let go before the new ones were drawn, so every shader program they shared was deleted and built again
// (11 in the village; 3 more for a world with its own ground). The old materials are now let go after the new scene has been drawn once.
// What is counted here is the browser's own calls (linkProgram, deleteProgram), so the numbers are the same on any machine.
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
  await page.waitForTimeout(1200);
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
    await frames(8);
    rows.push([window.__gl.del - a.del, window.__gl.link - a.link]);
  }
  return rows;
}, [what, times]);
const none = (assert, rows, what) => assert.deepEqual(rows, rows.map(() => [0, 0]), `${what}: [programs deleted, programs built] each time, got ${JSON.stringify(rows)}`);

const steps = [];
for (const [id, level] of [["village", "good"], ["cliff_coast_path", "good"], ["cliff_coast_path", "best"]]) {
  steps.push({ name: `${id} at ${level}: drawing the scene again, and moving the time of day, builds no shader program again`, async run({ page, assert, url }) {
    await page.setViewportSize({ width: 720, height: 420 });
    await open(page, url, level, hashOf(id));
    const made = await page.evaluate(() => window.__gl.link);
    assert.ok(made >= 10, `the look's own programs were built once at the start (${made})`);   // so a count of 0 below is not an empty page
    none(assert, await during(page, "redraw"), "the scene put together again");
    none(assert, await during(page, "hour"), "the time of day moved an hour");
  } });
}

const r = await runPage(steps, { path: hashOf("village"), screenshot: "programs.png", timeout: 180000, initScript: count });
process.exit(r.ok ? 0 : 1);
