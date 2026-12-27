// e2e: a sky photo in the Scene Builder. Poly Haven is a stand-in here: the file list and a tiny sky made in this file (64 x 32 pixels, each side of
// the sky its own colour, one very bright "sun"), so no real picture is in the repository and nothing leaves this machine.
// Checks: nothing is asked before a photo is picked; the photo is the backdrop at level plain and with the Look; the world's sun sits where the bright
// spot is; turning moves picture and sun together; standing things in it hides the drawn ground; no program is built again on later frames; one Undo
// restores the drawn sky; save and load keeps it; a photo that cannot be fetched leaves the drawn sky and one line.
// That a recorded clip has the photo in it is checked in assets-sky-record.mjs (a job of its own: the recording is slow). The stand-in is in skypage.mjs.
import { main } from "./page.mjs";
import { W, H, SUN, unexpected, service, log, frames, data, pick, view, open, standing, count, beforeGoto } from "./skypage.mjs";
import { createWorld } from "../../src/world.mjs";
import { worldToFragment } from "../../src/share.mjs";
import { pixelDirection, turned } from "../../src/skyphoto.mjs";

const total = (f) => Object.values(f).reduce((a, b) => a + b, 0);
const sunAngle = (got, turn) => {
  const want = turned(pixelDirection(SUN.x, SUN.y, W, H), turn), have = got.split(",").map(Number);
  return (Math.acos(Math.min(1, want.reduce((n, v, i) => n + v * have[i], 0))) * 180) / Math.PI;
};
// looks a little upward, so a good part of the sky is in the view whatever the template
const lookUp = async (page) => {
  const r = await page.locator("#viewport canvas").boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y - r.height / 16, { steps: 8 }); await page.mouse.up();
  await page.waitForTimeout(600);
};
const undo = async (page) => { await page.evaluate(() => document.getElementById("undo").click()); await frames(page); };

const steps = [
  { name: "nothing is asked of Poly Haven before a photo is picked; the hand controls are off and say why", async run({ page, assert }) {
    await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.shapes > 0);
    await page.waitForTimeout(500);
    assert.deepEqual(log, []);
    assert.equal(await page.locator("#sky-photo-remove").isDisabled(), true);
    assert.match(await page.locator("#sky-photo-info").textContent(), /No sky photo yet/);
  } },
  ...["plain", "good", "best"].map((finish) => ({ name: `level ${finish}: the photo is the backdrop and its bright spot is the sun; turning moves both; one Undo brings the drawn sky back`, async run({ page, assert, url }) {
    await page.setViewportSize({ width: 900, height: 600 });
    await open(page, url, finish);
    await lookUp(page);
    const drawn = await view(page);
    const r = await pick(page);
    assert.equal(r.ok, true, r.message);
    await frames(page);
    let d = await data(page);
    assert.equal(d.skyPhoto, "test_sky");
    assert.ok(sunAngle(d.skySun, 0) < 5, `sun off by ${sunAngle(d.skySun, 0)} degrees`);
    const shown = await view(page);
    assert.ok(total(shown) > total(drawn) + 300, `the photo is in the view: ${JSON.stringify(drawn)} then ${JSON.stringify(shown)}`);
    assert.equal(await page.locator("#sky-hour").isDisabled(), true);
    assert.match(await page.locator("#sky-photo-info").textContent(), /from Poly Haven.*hour does nothing/);
    // turn: the sun goes with the picture
    await page.evaluate(() => { const t = document.getElementById("sky-photo-turn"); t.value = "180"; t.dispatchEvent(new Event("input", { bubbles: true })); t.dispatchEvent(new Event("change", { bubbles: true })); });
    await frames(page);
    d = await data(page);
    assert.ok(sunAngle(d.skySun, 180) < 5, `turned sun off by ${sunAngle(d.skySun, 180)} degrees`);
    const turnedView = await view(page);
    assert.ok(Object.keys(shown).some((k) => Math.abs(shown[k] - turnedView[k]) > 100), `the picture turned: ${JSON.stringify(shown)} then ${JSON.stringify(turnedView)}`);
    // one Undo for the turn, one for the photo
    await undo(page);
    assert.ok(sunAngle((await data(page)).skySun, 0) < 5);
    await undo(page);
    d = await data(page);
    assert.equal(d.skyPhoto, undefined);
    assert.equal(await page.locator("#sky-hour").isDisabled(), false);
    assert.ok(total(await view(page)) < total(drawn) + 50, "the drawn sky is back");
  } })),
  { name: "setting the photo builds no lit program again, and later frames, redraws and turns build nothing", async run({ page, assert, url }) {
    await page.setViewportSize({ width: 420, height: 300 });
    await open(page, url, "good");
    await page.waitForFunction(() => document.getElementById("viewport").dataset.warmed !== undefined, null, { timeout: 30000 });
    const names = () => page.evaluate(() => window.SyokOpenWorldFinishTest.programs());
    const before = new Set(await names());
    assert.equal((await pick(page)).ok, true);
    await frames(page, 8);
    await page.waitForTimeout(1500);
    const added = (await names()).filter((n) => !before.has(n)).map((n) => n.split(":")[0]);
    assert.deepEqual(added.filter((k) => ["physical", "lambert", "phong", "toon"].includes(k)), [], "no lit program is built for the photo: " + added);
    const again = async (what) => {
      const a = await page.evaluate(() => ({ ...window.__gl }));
      await what(); await frames(page, 6);
      const b = await page.evaluate(() => ({ ...window.__gl }));
      assert.deepEqual([b.del - a.del, b.link - a.link], [0, 0], "[deleted, built]");
    };
    await again(() => frames(page, 6));
    await again(() => page.evaluate(() => window.SyokOpenWorldFinishTest.redraw()));
    await again(() => page.evaluate(() => { const t = document.getElementById("sky-photo-turn"); t.value = "45"; t.dispatchEvent(new Event("input", { bubbles: true })); t.dispatchEvent(new Event("change", { bubbles: true })); }));
    await undo(page); await undo(page);
    await again(async () => { assert.equal((await pick(page)).ok, true); });
  } },
  standing,
  { name: "a photo that cannot be fetched leaves the drawn sky and says so in one line", async run({ page, assert, url }) {
    await open(page, url, "plain");
    service.down = true;
    const r = await pick(page, "other_sky");
    assert.equal(r.ok, false); assert.match(r.message, /Poly Haven/);
    // a world that names it still opens
    await page.waitForTimeout(1500);
    const w = createWorld("Gone");
    w.sky = { hour: 12, weather: "clear", amount: 1, picture: { from: "polyhaven", id: "gone_sky", size: "2k" } };
    await page.goto(`${url}?visit=2&finish=plain${worldToFragment(w)}`, { waitUntil: "load" });
    await page.waitForFunction(() => /could not be fetched/.test(document.getElementById("status").textContent), null, { timeout: 30000 });
    assert.equal((await data(page)).skyPhoto, undefined);
    assert.match(await page.locator("#sky-photo-info").textContent(), /could not be fetched/);
    assert.equal(await page.locator("#sky-hour").isDisabled(), false);
    assert.deepEqual(unexpected, [], "no request to any other outside address");
  } },
];

await main(steps, { screenshot: "assets-sky.png", timeout: 180000, initScript: count, beforeGoto, expectedFailures: [/HTTP 500: https:\/\/api\.polyhaven\.com/, /console error: Failed to load resource.*500/] });
