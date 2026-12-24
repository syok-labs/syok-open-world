// e2e for the entry gate: a first visitor sees a black full-window gate with one ENTER ring, Enter reveals the front door as a glass card
// over the gradient backdrop, a reload skips the gate, ?gate=off skips it, and nothing is wider than the window at 1280x800 and 390x844.
// No account, no network beyond this site. Screenshots go to test/e2e/out/ (gate-*.png). This is the one test that runs WITHOUT the
// "already entered" key the harness sets for every other test (gate: true).
import path from "node:path";
import { main, OUT } from "./page.mjs";
import { WAYS } from "../../src/frontdoor.mjs";

const KEY = "syok-open-world:entered";
const fresh = async (page, size, query = "") => {
  if (size) await page.setViewportSize(size);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto(new URL(page.url()).origin + new URL(page.url()).pathname + query, { waitUntil: "load" });
  await page.waitForSelector("html[data-gate-ready=true]");
  await page.evaluate(() => window.scrollTo(0, 0));
};
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name) });
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const gateBox = (page) => page.locator("#gate").boundingBox();

const checkSize = (size) => ({ name: `${size.width}x${size.height}: the gate fills the window, ENTER reveals the card with the three ways, a reload skips the gate`, async run({ page, assert }) {
  await fresh(page, size);
  // the gate: full window, near black, one named ring button, focus on it
  assert.equal(await page.locator("#gate").isVisible(), true);
  const b = await gateBox(page);
  assert.ok(Math.abs(b.x) < 1 && Math.abs(b.y) < 1 && Math.abs(b.width - size.width) < 1 && Math.abs(b.height - size.height) < 1, "gate covers the window: " + JSON.stringify(b));
  const bg = await page.$eval("#gate", (n) => getComputedStyle(n).backgroundColor);
  const [r, g, bl] = bg.match(/\d+/g).map(Number); assert.ok(r < 24 && g < 24 && bl < 24, "near black: " + bg);
  assert.equal(await page.locator("#gate .gate-mark").innerText(), "Syok Open World");
  assert.equal(await page.locator("#gate button").count(), 1, "one button only");
  assert.equal(await page.getAttribute("#gate-enter", "aria-label"), "Enter the world");
  assert.equal(await page.evaluate(() => document.activeElement.id), "gate-enter", "the ring has focus");
  const ring = await page.locator("#gate-enter").boundingBox();
  assert.ok(Math.abs(ring.x + ring.width / 2 - size.width / 2) < 2, "ring is centred across");
  assert.ok(Math.abs(ring.y + ring.height / 2 - size.height / 2) < size.height * 0.2, "ring is near the middle");
  assert.equal(await noSideScroll(page), true, "no sideways scroll on the gate");
  assert.equal(await page.evaluate(() => document.querySelector("main.door").inert), true, "the page behind is inert while the gate is up");
  assert.equal(await page.evaluate(() => localStorage.getItem("syok-open-world:entered")), null, "nothing stored before Enter");
  await shot(page, `gate-${size.width}x${size.height}-1-gate.png`);
  // Enter (keyboard) reveals the card
  await page.keyboard.press("Enter");
  await page.waitForSelector("#gate", { state: "detached" });
  assert.equal(await page.evaluate(() => localStorage.getItem("syok-open-world:entered")), "1");
  assert.equal(await page.evaluate(() => document.querySelector("main.door").inert), false);
  assert.equal(await page.locator("#front-door").isVisible(), true, "the front door is the card");
  const card = await page.$eval("#front-door", (n) => { const c = getComputedStyle(n); return { bf: c.backdropFilter || c.webkitBackdropFilter, bg: c.backgroundColor, radius: c.borderTopLeftRadius }; });
  assert.match(card.bf, /blur/, "frosted glass");
  assert.ok(/rgba?\(/.test(card.bg));
  const backdrop = await page.evaluate(() => getComputedStyle(document.body, "::before").backgroundImage);
  assert.match(backdrop, /gradient/, "the backdrop is drawn with gradients");
  assert.deepEqual(await page.$$eval("#door-ways > li > h3", (n) => n.map((x) => x.textContent)), WAYS.map((w) => w.title), "the three ways are in the card");
  for (const w of WAYS) assert.equal(await page.locator("#door-way-" + w.id).isVisible(), true, w.id);
  assert.equal(await page.locator("#door-skip").isVisible(), true);
  assert.equal(await noSideScroll(page), true, "no sideways scroll on the card");
  const over = await page.$$eval("#front-door *", (n) => n.filter((x) => x.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((x) => x.id || x.tagName));
  assert.deepEqual(over, [], "nothing wider than the window");
  const fb = await page.locator("#front-door").boundingBox();
  assert.ok(fb.x >= 0 && fb.x + fb.width <= size.width + 0.5, "the card is inside the window width");
  assert.ok(fb.y + Math.min(fb.height, 40) <= size.height, "the card starts on the first screen");
  await shot(page, `gate-${size.width}x${size.height}-2-card.png`);
  // reload: remembered, no gate
  await page.reload({ waitUntil: "load" }); await page.waitForSelector("html[data-gate-ready=true]");
  assert.equal(await page.locator("#gate").count(), 0, "the gate does not come back after a reload");
  assert.equal(await noSideScroll(page), true);
} });

const steps = [
  checkSize({ width: 1280, height: 800 }),
  checkSize({ width: 390, height: 844 }),
  { name: "mouse click on the ring also enters; Space works too", async run({ page, assert }) {
    await fresh(page, { width: 1280, height: 800 });
    await page.click("#gate-enter"); await page.waitForSelector("#gate", { state: "detached" });
    assert.equal(await page.locator("#front-door").isVisible(), true);
    await fresh(page);
    await page.focus("#gate-enter"); await page.keyboard.press("Space"); await page.waitForSelector("#gate", { state: "detached" });
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), "door-skip", "focus moves to the card");
  } },
  { name: "reduced motion: the ring does not animate and the gate leaves at once", async run({ page, assert }) {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await fresh(page, { width: 1280, height: 800 });
    assert.equal(await page.$eval(".gate-orbit", (n) => getComputedStyle(n).animationName), "none");
    assert.equal(await page.$eval("#gate-enter", (n) => getComputedStyle(n, "::after").animationName), "none");
    await page.click("#gate-enter");
    assert.equal(await page.locator("#gate").count(), 0, "gone on the same turn, no fade");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await fresh(page);
    assert.notEqual(await page.$eval(".gate-orbit", (n) => getComputedStyle(n).animationName), "none", "animated when motion is allowed");
  } },
  { name: "light theme: the card still reads over the light backdrop", async run({ page, assert }) {
    await page.evaluate(() => localStorage.clear());
    await fresh(page, { width: 1280, height: 800 }, "?gate=off");
    await page.click("#theme-toggle");
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light");
    assert.equal(await page.locator("#front-door").isVisible(), true);
    await shot(page, "gate-1280x800-3-light.png");
    await page.click("#theme-toggle");
  } },
  { name: "?gate=off and a stored key skip the gate; blocked storage shows it every visit and Enter still works", async run({ page, assert }) {
    await fresh(page, { width: 1280, height: 800 }, "?gate=off");
    assert.equal(await page.locator("#gate").count(), 0, "?gate=off");
    assert.equal(await page.evaluate(() => localStorage.getItem("syok-open-world:entered")), null, "the flag stores nothing");
    await fresh(page, null, "?gate=offer");
    assert.equal(await page.locator("#gate").count(), 1, "only the exact flag counts");
    await page.evaluate((k) => localStorage.setItem(k, "1"), KEY);
    await page.reload({ waitUntil: "load" }); await page.waitForSelector("html[data-gate-ready=true]");
    assert.equal(await page.locator("#gate").count(), 0, "stored key");
    // storage that throws: patch before the page runs
    await page.addInitScript(() => { Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } }); });
    await page.goto(new URL(page.url()).origin + new URL(page.url()).pathname, { waitUntil: "load" }); await page.waitForSelector("html[data-gate-ready=true]");
    assert.equal(await page.locator("#gate").count(), 1, "no storage: shown");
    await page.click("#gate-enter"); await page.waitForSelector("#gate", { state: "detached" });
    await page.reload({ waitUntil: "load" }); await page.waitForSelector("html[data-gate-ready=true]");
    assert.equal(await page.locator("#gate").count(), 1, "no storage: shown again on the next visit");
  } },
];
await main(steps, { screenshot: "gate.png", gate: true });
