// e2e: building fronts, the page's part: the tick box and its note, one Undo step, the choice before a load, the typed sentences, the tool
// picker and "About this place". On the recorded tiles of central Kuala Lumpur (as maprich.mjs), the map hosts answered from disk.
// The drawing of windows and shops is not tested here: only the world's data and the page.
import fs from "node:fs"; import { fileURLToPath } from "node:url"; import path from "node:path";
import { main, reveal } from "./page.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const fx = (f) => fs.readFileSync(path.join(here, "../fixtures/map", f));
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET" };
const unexpected = [];

async function beforeGoto(page, srv) {
  await page.route((u) => !u.href.startsWith(srv.url) && !/^(data|blob):/.test(u.protocol), (route) => { unexpected.push(route.request().url()); route.abort("blockedbyclient"); });
  const serve = (host, answer) => page.route(`https://${host}/**`, (route) => answer(route, new URL(route.request().url())));
  const ok = (route, contentType, body) => route.fulfill({ status: 200, headers: CORS, contentType, body });
  await serve("tiles.openfreemap.org", (route, u) => {
    if (u.pathname === "/planet") return ok(route, "application/json", fx("tilejson.json"));
    return ok(route, "application/vnd.mapbox-vector-tile", fx(`rich14-12819-${/(\d+)\.pbf$/.exec(u.pathname)[1]}.mvt`));
  });
  await serve("tiles.mapterhorn.com", (route) => ok(route, "image/webp", fx("t12-3204-2012.webp")));
}

async function press(page) { await page.click("#area-load"); await page.waitForFunction(() => ["done", "error"].includes(document.getElementById("area-status").dataset.state), null, { timeout: 90000 }); }
async function savedWorld(page) {
  await page.click("#save");
  await page.waitForFunction(() => /^Saved/.test(document.getElementById("status").textContent), null, { timeout: 60000 });
  return page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
}
const buildings = (w) => w.layers.build.items.filter((i) => i.kind === "extrusion").length;
async function say(page, text, answer) {
  await page.fill("#nl-input", text); await page.click("#nl-build");
  await page.waitForFunction((s) => new RegExp(s).test(document.getElementById("nl-status").textContent), answer.source, { timeout: 60000 });
}
// updated: the recorded tiles have buildings the map gives no height for, so "About this place" names the guessed heights too, with the box on or off
const GUESS = "Windows, doors, shop looks and some building heights are our guess.", HEIGHTS = "Some building heights are our guess.";
const guessed = (w) => w.layers.build.items.filter((i) => i.guess).length;

const steps = [
  { name: "the box is there, on by default, with its tip and note, and words answer plainly with no map building", async run({ page, assert }) {
    await page.waitForFunction(() => /^Ready\./.test(document.getElementById("status").textContent));
    assert.equal(await page.isChecked("#fronts-on"), true);
    const words = (await page.getAttribute("#fronts-on", "data-tip")).split(/\s+/).length;
    assert.ok(words >= 3 && words <= 20);
    assert.equal(await page.textContent("#fronts-note"), "Floors, windows, doors and shop looks are our guess, not the real buildings.");
    await say(page, "add windows to the buildings", /no map buildings in the world yet/);
  } },
  { name: "a loaded place has fronts on, About this place says they are a guess, and Copy credits says so too", async run({ page, assert }) {
    await press(page);
    assert.equal(await page.locator("#area-status").getAttribute("data-state"), "done", await page.innerText("#area-status"));
    const w = await savedWorld(page);
    assert.equal("fronts" in w, false);
    assert.ok(buildings(w) > 10);
    assert.ok(guessed(w) > 0);
    assert.equal(await page.textContent("#place-guess"), GUESS);
    await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => { window.__copied = t; } } }));
    await reveal(page, "#about-place-box > summary");
    await page.click("#about-place-box > summary");
    await page.click("#place-copy");
    await page.waitForFunction(() => !!window.__copied);
    assert.ok((await page.evaluate(() => window.__copied)).endsWith(GUESS));
  } },
  { name: "unticking switches the world at once; one Undo brings the fronts back and Redo takes them away", async run({ page, assert }) {
    await page.uncheck("#fronts-on");
    const off = await savedWorld(page);
    assert.equal(off.fronts, false);
    assert.equal(await page.textContent("#place-guess"), HEIGHTS);
    await page.click("#undo");
    assert.equal(await page.isChecked("#fronts-on"), true);
    const on = await savedWorld(page);
    assert.equal("fronts" in on, false);
    assert.equal(buildings(on), buildings(off), "one step took back only the switch");
    await page.click("#redo");
    assert.equal(await page.isChecked("#fronts-on"), false);
  } },
  { name: "typed sentences switch them with no model, and the box follows", async run({ page, assert }) {
    await say(page, "add windows to the buildings", /now show windows, doors and shops/);
    assert.equal(await page.isChecked("#fronts-on"), true);
    await say(page, "remove the shopfronts", /plain now/);
    assert.equal(await page.isChecked("#fronts-on"), false);
    assert.equal((await savedWorld(page)).fronts, false);
    await say(page, "show windows and doors on the buildings", /now show windows/);
    await say(page, "make the map buildings plain", /plain now/);
    await say(page, "put shops on the buildings", /now show windows/);
    await say(page, "hide the windows on the buildings", /plain now/);
    await page.click("#undo");
    assert.equal(await page.isChecked("#fronts-on"), true);
    assert.deepEqual(unexpected, []);
  } },
  { name: "asking for the tool opens the Area panel at the box and changes nothing", async run({ page, assert }) {
    const before = await savedWorld(page);
    await say(page, "building fronts", /^Opened Building fronts/);
    await page.waitForFunction(() => document.activeElement?.id === "fronts-on");
    assert.deepEqual((await savedWorld(page)).layers, before.layers);
    assert.equal(await page.isChecked("#fronts-on"), true);
  } },
  { name: "unticked before a load, the load brings plain buildings, and one Undo takes the whole load back", async run({ page, assert }) {
    await page.reload(); await page.waitForFunction(() => /^Ready\./.test(document.getElementById("status").textContent));
    await page.evaluate(() => localStorage.removeItem("syok-open-world:syok-open-world-project"));
    await page.reload(); await page.waitForFunction(() => /^Ready\./.test(document.getElementById("status").textContent));
    const had = buildings(await savedWorld(page));
    assert.equal(had, 0);
    await page.uncheck("#fronts-on");
    await press(page);
    const w = await savedWorld(page);
    assert.equal(w.fronts, false);
    assert.ok(buildings(w) > 10);
    assert.equal(await page.isChecked("#fronts-on"), false);
    assert.equal(await page.textContent("#place-guess"), HEIGHTS);
    await page.click("#undo");
    const back = await savedWorld(page);
    assert.equal(buildings(back), 0);
    assert.equal("fronts" in back, false);
  } },
];
main(steps, { screenshot: "fronts-page.png", beforeGoto, timeout: 120000 });
