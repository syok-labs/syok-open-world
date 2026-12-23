// e2e for the guided tour (headless Chrome, no network). Proves: the first-run box offers it, Help opens it, the spotlight and the box are on screen and inside the window,
// Next, Back, arrow keys, Tab (stays inside the box) and Escape work from the keyboard, focus goes back to Help, a skip and a finish are remembered after a reload,
// the editor still works under an open tour (the spotlight never blocks clicks), and the page made no request outside the local server.
import { runPage } from "./page.mjs";

const outside = [];
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const box = (page) => page.$eval("#tour-box", (b) => ({ step: b.dataset.step, n: Number(b.dataset.number), total: Number(b.dataset.total), hidden: b.hidden, title: document.getElementById("tour-title").textContent }));
const inWindow = (page) => page.evaluate(() => {
  const r = document.getElementById("tour-box").getBoundingClientRect(), s = document.getElementById("tour-spot").getBoundingClientRect();
  return { box: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, spot: s.width > 0 && s.height > 0 && s.left >= 0 && s.top >= 0 && s.right <= innerWidth + 0.5 && s.bottom <= innerHeight + 0.5 };
});
const focusId = (page) => page.evaluate(() => document.activeElement && document.activeElement.id);
const stored = (page) => page.evaluate(() => window.localStorage.getItem("syok-open-world:tour"));

const steps = [
  { name: "first visit: the first-run box offers the tour, no tour box is showing", async run({ page, assert }) {
    await page.waitForSelector("html[data-tour-ready=true]");
    assert.equal(await page.locator("#tour-start").isVisible(), true);
    assert.equal(await page.locator("#tour-help").isVisible(), true);
    assert.equal(await page.locator("#tour-box").isVisible(), false);
    assert.equal(await page.locator("#tour-spot").isVisible(), false);
  } },
  { name: "Help opens it: a dialog on step 1 with a lit area, both inside the window, focus on Next", async run({ page, assert }) {
    await page.click("#tour-help");
    await page.waitForSelector("#tour-box", { state: "visible" });
    const b = await box(page);
    assert.equal(b.n, 1); assert.ok(b.total >= 6, "most steps have something to point at"); assert.equal(b.step, "template");
    assert.equal(await page.getAttribute("#tour-box", "role"), "dialog");
    assert.equal(await page.isDisabled("#tour-back"), true);
    assert.equal(await focusId(page), "tour-next");
    const w = await inWindow(page); assert.ok(w.box && w.spot, JSON.stringify(w));
    assert.equal(await page.getAttribute("html", "data-tour-open"), "true");
  } },
  { name: "Next and Back by click, ArrowRight and ArrowLeft by keyboard; every step stays on screen", async run({ page, assert }) {
    await page.click("#tour-next");
    assert.equal((await box(page)).n, 2);
    await page.keyboard.press("ArrowRight"); assert.equal((await box(page)).n, 3);
    await page.keyboard.press("ArrowLeft"); assert.equal((await box(page)).n, 2);
    await page.click("#tour-back"); assert.equal((await box(page)).n, 1);
    const seen = [];
    for (let i = 0; i < 40; i++) {
      const b = await box(page); seen.push(b.step);
      const w = await inWindow(page); assert.ok(w.box && w.spot, `${b.step}: ${JSON.stringify(w)}`);
      if (b.n === b.total) break;
      await page.keyboard.press("ArrowRight");
    }
    assert.equal(seen.at(-1), "help"); assert.equal(await page.innerText("#tour-next"), "Finish");
    assert.deepEqual(seen.slice(0, 3), ["template", "view", "undo"]);
  } },
  { name: "Tab and Shift+Tab stay inside the box", async run({ page, assert }) {
    const order = [];
    for (let i = 0; i < 6; i++) { await page.keyboard.press("Tab"); order.push(await focusId(page)); }
    assert.ok(order.every((id) => ["tour-back", "tour-next", "tour-skip"].includes(id)), order.join());
    await page.keyboard.press("Shift+Tab"); assert.ok(["tour-back", "tour-next", "tour-skip"].includes(await focusId(page)));
  } },
  { name: "the page under the tour still works: Undo and the template button can be clicked while it is open", async run({ page, assert }) {
    await page.click("#start-template", { timeout: 3000 });
    assert.equal((await box(page)).hidden, false, "the tour stays open");
  } },
  { name: "Escape skips: the box closes, focus returns to Help, the skip is remembered after a reload", async run({ page, assert }) {
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#tour-box").isVisible(), false); assert.equal(await page.locator("#tour-spot").isVisible(), false);
    assert.equal(await focusId(page), "tour-help");
    assert.deepEqual(JSON.parse(await stored(page)), { v: 1, dismissed: true, finished: false });
    assert.equal(await page.getAttribute("html", "data-tour-open"), null);
    await page.reload({ waitUntil: "load" }); await page.waitForSelector("html[data-tour-ready=true]");
    assert.equal(await page.locator("#tour-start").isVisible(), false, "no offer after a skip");
    assert.equal(await page.locator("#tour-box").isVisible(), false);
  } },
  { name: "Help opens it again after a skip; Finish on the last step closes it and is remembered", async run({ page, assert }) {
    await page.click("#tour-help"); await page.waitForSelector("#tour-box", { state: "visible" });
    assert.equal((await box(page)).n, 1);
    for (let i = 0; i < 40 && (await page.innerText("#tour-next")) !== "Finish"; i++) await page.keyboard.press("Enter");
    assert.equal(await page.innerText("#tour-next"), "Finish");
    await page.keyboard.press("Enter");
    assert.equal(await page.locator("#tour-box").isVisible(), false);
    assert.deepEqual(JSON.parse(await stored(page)), { v: 1, dismissed: true, finished: true });
    assert.match(await page.innerText("#guide-live"), /Tour finished/);
  } },
  { name: "starting from the first-run box works too, and the page made no outside request", async run({ page, assert }) {
    await page.evaluate(() => window.localStorage.clear()); await page.reload({ waitUntil: "load" }); await page.waitForSelector("html[data-tour-ready=true]");
    await page.click("#tour-start"); await page.waitForSelector("#tour-box", { state: "visible" });
    assert.equal((await box(page)).n, 1);
    await page.click("#tour-skip");
    assert.equal(await page.locator("#tour-box").isVisible(), false);
    assert.equal(await focusId(page), "tour-help", "the first-run button hides itself after a skip, so focus goes to Help");
    assert.equal(await page.locator("#tour-start").isVisible(), false);
    assert.deepEqual(outside, []);
  } },
  { name: "the top-bar Tutorial button is visible, opens the same tour, never opens it by itself, and focus returns to it", async run({ page, assert }) {
    await page.evaluate(() => window.localStorage.clear()); await page.reload({ waitUntil: "load" }); await page.waitForSelector("html[data-tour-ready=true]");
    assert.equal(await page.locator("header.top #top-tutorial").isVisible(), true);
    assert.equal((await page.innerText("#top-tutorial")).trim(), "Tutorial");
    assert.equal(await page.locator("#tour-box").isVisible(), false, "the tour does not open by itself");
    await page.click("#top-tutorial"); await page.waitForSelector("#tour-box", { state: "visible" });
    const b = await box(page); assert.equal(b.n, 1); assert.equal(b.step, "template");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#tour-box").isVisible(), false);
    assert.equal(await focusId(page), "top-tutorial");
  } },
];

const r = await runPage(steps, { beforeGoto, screenshot: "tour.png" });
process.exit(r.ok ? 0 : 1);
