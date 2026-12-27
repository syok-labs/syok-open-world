// Play with a living world, in headless Chrome: loose things are pushed, picked up, put down and (only when asked) kept; people walk their
// routes; the help names touch on a phone; a short window and the guided tour in it still work. No network beyond this site.
import path from "node:path";
import { main, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { addWaypointOps } from "../../src/editor/shoot-panel.mjs";
import { worldToFragment } from "../../src/share.mjs";

// a crate straight ahead of the middle of the view, a person walking a long way off to one side, a flag in a wind
let world = applyOperations(createWorld("Live"), [
  { op: "add_item", layer: "build", id: "crate-1", kind: "crate", position: [0, 0, 0] },
  { op: "set_loose", layer: "build", id: "crate-1", loose: true },
  // flags at the four corners keep the middle of the view on the crate
  ...[[-9, -9], [9, -9], [-9, 9], [9, 9]].map(([x, z], i) => ({ op: "add_item", layer: "build", id: `flag-${i + 1}`, kind: "flag", position: [x, 0, z] })),
  { op: "set_sky", weather: "rain", wind: 0.8 },
  { op: "add_effect", id: "boom-1", effect: "explosion", position: [-5, 0, -5] },
  { op: "add_cast", id: "person-1", kind: "person", position: [8, 0, -6] },
], { internal: true });
for (const p of [[8, -6], [8, 8]]) world = applyOperations(world, addWaypointOps(world, "person-1", p), { internal: true });

const data = (page, name) => page.evaluate((n) => JSON.parse(document.documentElement.dataset[n] || "null"), name);
const walker = (page) => page.evaluate(() => JSON.parse(document.getElementById("shoot-panel").dataset.pose || "null")); // the first person's pose, as drawn
const crate = async (page) => (await data(page, "playThings"))[0];
async function saved(page) {
  await page.evaluate(() => { document.getElementById("status").textContent = ""; document.getElementById("save").click(); });
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  return page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
}
const enter = async (page) => { await page.click("#view-play"); await page.waitForFunction(() => document.documentElement.dataset.playThings, null, { timeout: 60000 }); };
// walk forward in short taps until the walker can reach the crate (the pick button shows), so a slow machine does not walk straight past it
const walkTo = async (page) => {
  for (let i = 0; i < 80; i++) {
    if (await page.evaluate(() => !!document.getElementById("play-pick"))) return;
    await page.keyboard.down("w"); await page.waitForTimeout(100); await page.keyboard.up("w"); await page.waitForTimeout(250);
  }
  throw new Error("never got within reach of the crate");
};
// in a short window the view's buttons wait behind one button
const pressPlay = async (page) => {
  if (!(await page.evaluate(() => document.getElementById("view-play").getClientRects().length))) await page.click("#short-more-btn");
  await page.click("#view-play");
  await page.waitForFunction(() => document.documentElement.dataset.playThings, null, { timeout: 60000 });
};
const text = (page, sel) => page.evaluate((s) => document.querySelector(s).textContent, sel);
let start, home;

const steps = [
  { name: "a preview left paused after a blast does not freeze effects in Play: the blast goes off again", async run({ page, url }) {
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    home = url + worldToFragment(world);
    await page.evaluate(() => { const s = document.getElementById("shoot-scrub"); s.value = "8"; s.dispatchEvent(new Event("input", { bubbles: true })); });
    const particles = () => Number(document.getElementById("viewport").dataset.effectParticles);
    await page.waitForFunction(`(${particles})() === 0`, null, { timeout: 30000 });
    await enter(page);
    await page.waitForFunction(`(${particles})() > 0`, null, { timeout: 30000, polling: 100 });
    await page.keyboard.press("Escape");
  } },
  { name: "in Play the person walks their route, and the rain and the flag move", async run({ page, assert, url }) {
    home = url + worldToFragment(world);
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    start = await saved(page);
    await enter(page);
    const w = await data(page, "wind"), p = await walker(page);
    await page.waitForTimeout(1200);
    const x = await data(page, "wind"), q = await walker(page);
    assert.equal(q.moving, true);
    assert.ok(q.t > p.t + 0.5, `the walking clock runs: ${p.t} to ${q.t}`);
    assert.ok(x.t > w.t && JSON.stringify(x.turn) !== JSON.stringify(w.turn), "the flag flaps");
    assert.match(await text(page, ".play-help"), /W S or up and down.*Walk into loose things to push them\..*Esc leaves\./);
  } },
  { name: "walking to the crate offers to pick it up; E picks it up, it is carried, E puts it down further on", async run({ page, assert }) {
    const before = await crate(page);
    await walkTo(page);
    assert.equal(await text(page, "#play-pick"), "Pick up the crate (E)");
    await page.screenshot({ path: path.join(OUT, "play-pick.png") });
    await page.keyboard.press("e");
    await page.waitForFunction(() => JSON.parse(document.documentElement.dataset.playThings)[0].carried);
    assert.equal(await text(page, "#play-pick"), "Put down the crate (E)");
    const a = await crate(page);
    await page.keyboard.down("s"); await page.waitForTimeout(1500); await page.keyboard.up("s");
    const b = await crate(page);
    assert.ok(Math.hypot(b.position[0] - a.position[0], b.position[2] - a.position[2]) > 1, "it came along");
    await page.screenshot({ path: path.join(OUT, "play-carry.png") });
    await page.click("#play-pick");
    await page.waitForFunction(() => !JSON.parse(document.documentElement.dataset.playThings)[0].carried);
    await page.waitForFunction(() => Math.abs(JSON.parse(document.documentElement.dataset.playThings)[0].position[1] - 0.4) < 0.15);
    const c = await crate(page);
    assert.ok(Math.hypot(c.position[0] - before.position[0], c.position[2] - before.position[2]) > 1, `put down away from where it was: ${c.position}`);
    await page.waitForSelector("#play-keep");
    await page.screenshot({ path: path.join(OUT, "play-keep.png") });
  } },
  { name: "leaving puts everything back: the saved world never changed", async run({ page, assert }) {
    await page.keyboard.press("Escape");
    assert.match(await text(page, "#status"), /back where they were/);
    assert.equal(await page.evaluate(() => document.getElementById("play-hud").hidden), true);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "Keep it like this saves where the crate lies, and one Undo takes it back", async run({ page, assert }) {
    await enter(page);
    await walkTo(page);
    await page.keyboard.down("w"); await page.waitForTimeout(1500); await page.keyboard.up("w");
    await page.waitForSelector("#play-keep");
    await page.click("#play-keep");
    assert.equal(await data(page, "play"), null);
    assert.match(await text(page, "#status"), /Kept 1 moved thing.*Undo/);
    const now = await saved(page), item = now.layers.build.items.find((i) => i.id === "crate-1");
    assert.ok(Math.hypot(item.position[0], item.position[2]) > 0.3, `moved to ${item.position}`);
    await page.click("#undo");
    assert.deepEqual(await saved(page), start);
  } },
  { name: "on a touch phone the help names fingers, not keys, and everything fits", async run({ page, assert }) {
    const phone = await page.context().browser().newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const small = await phone.newPage();
    await small.addInitScript(() => { try { localStorage.setItem("syok-open-world:entered", "1"); } catch (e) { /* no storage */ } });
    await small.goto(home, { waitUntil: "load" });
    await small.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    await small.evaluate(() => document.getElementById("view-play").click());
    await small.waitForFunction(() => document.documentElement.dataset.playThings, null, { timeout: 60000 });
    const help = await text(small, ".play-help");
    assert.match(help, /hold the arrows.*drag.*Leave goes back\./);
    assert.doesNotMatch(help, /W S|A D|Esc/);
    assert.equal(await small.evaluate(() => document.documentElement.dataset.doorOpen ?? ""), "", "the world is open, not the start card");
    assert.equal(await small.evaluate(() => document.getElementById("play-leave").innerText.trim()), "Leave");
    await small.screenshot({ path: path.join(OUT, "play-phone.png") });
    await phone.close();
  } },
  { name: "in a short window the controls are all on screen and leave most of the view free", async run({ page, assert }) {
    for (const [width, height] of [[844, 390], [1280, 420]]) {
      await page.setViewportSize({ width, height });
      await pressPlay(page);
      await walkTo(page);
      const r = await page.evaluate(() => {
        const hud = document.getElementById("play-hud").getBoundingClientRect(), view = document.querySelector("#viewport canvas").getBoundingClientRect();
        const off = [...document.querySelectorAll("#play-hud button")].filter((b) => { const r = b.getBoundingClientRect(); return !(r.width > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight); }).map((b) => b.id || b.dataset.walk);
        const covered = [...document.querySelectorAll("#play-hud button")].filter((b) => { const r = b.getBoundingClientRect(); return !b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }).map((b) => b.id || b.dataset.walk);
        return { off, covered, share: hud.height / view.height, view: [view.top, view.bottom, innerHeight] };
      });
      await page.screenshot({ path: path.join(OUT, `play-short-${width}x${height}.png`) });
      assert.deepEqual(r.off, [], `${width}x${height}: ${JSON.stringify(r)}`);
      assert.deepEqual(r.covered, [], `${width}x${height}: ${JSON.stringify(r)}`);
      assert.ok(r.share < 0.45, `${width}x${height}: the controls take ${r.share} of the view`);
      await page.keyboard.press("Escape");
    }
  } },
  { name: "the guided tour in a short window keeps every step's box and buttons on screen", async run({ page, assert }) {
    for (const [width, height] of [[844, 390], [1280, 420]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => (document.getElementById("syhTut") ?? document.getElementById("tour-help")).click());
      await page.waitForSelector("#tour-box:not([hidden])");
      for (let guard = 0; guard < 20; guard++) {
        const r = await page.evaluate(() => {
          const box = document.getElementById("tour-box"), b = box.getBoundingClientRect();
          const hidden = [...box.querySelectorAll("button")].filter((n) => { const r = n.getBoundingClientRect(); return !n.disabled && !n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }).map((n) => n.id);
          return { step: box.dataset.step, last: box.dataset.number === box.dataset.total, on: b.top >= 0 && b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight, hidden };
        });
        assert.ok(r.on, `${width}x${height} step ${r.step}: the box is on screen`);
        assert.deepEqual(r.hidden, [], `${width}x${height} step ${r.step}: its buttons can be pressed`);
        await page.click("#tour-next");
        if (r.last) break;
      }
      await page.waitForSelector("#tour-box", { state: "hidden" });
    }
    await page.setViewportSize({ width: 1280, height: 640 });
  } },
  { name: "nothing was asked of any other place", async run({ assert, responses }) {
    assert.ok(responses.every((r) => r.url.startsWith(new URL(home).origin) || /^(data|blob):/.test(r.url)));
  } },
];
await main(steps, { path: worldToFragment(world), screenshot: "playlive-end.png", timeout: 60000 });
