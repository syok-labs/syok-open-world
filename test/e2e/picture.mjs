// e2e for "Start from a picture" (package P9a), in headless Chrome with a FAKE bridge (no network, no real account): nothing is sent
// before the press, the picture becomes checked objects in one Undo step and lands in the Library, bad files are refused, and
// without an account or a paid plan only the colours are used, with nothing sent.
import path from "node:path";
import { runPage, reveal, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";

const world = applyOperations(createWorld("Old scene"), [
  { op: "add_item", layer: "build", id: "tower-1", kind: "tower", position: [8, 0, 8] },
  { op: "add_cast", id: "person-1", kind: "person", name: "Along", position: [0, 0, 4] },
]);
const answer = {
  summary: "A wet street with a shop and a tree.",
  sky: { hour: 17, weather: "rain", amount: 0.5 },
  ground: { material: "dirt", hills: 0 },
  items: [{ kind: "shop", x: -6, z: -5 }, { kind: "tree", x: 5, z: 2, params: { height: 9 } }, { kind: "road", x: 0, z: 6 }, { kind: "dragon", x: 0, z: 0 }],
  people: [{ x: 1, z: 3, heading: 90 }],
};
const fakeInit = (reply) => `
  window.__calls = []; window.__signedIn = true; window.__paid = true;
  const fake = { signedIn: () => window.__signedIn, isPaid: () => window.__paid, signInUrl: (back) => "/app/?return=" + encodeURIComponent(back ?? "/syok-open-world/"), ready: async () => {}, account: () => null,
    api: async (path, o) => { window.__calls.push({ path, body: JSON.parse(o.body) }); return { text: ${JSON.stringify(JSON.stringify(reply))} }; } };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
`;

async function saved(page) {
  await page.evaluate(() => document.getElementById("save").click());
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  const w = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
  await page.evaluate(() => { document.getElementById("status").textContent = ""; });
  return w;
}
const calls = (page) => page.evaluate(() => window.__calls);
const status = (page) => page.evaluate(() => document.getElementById("picture-status").textContent);
// a picture of a blue sky over green ground, drawn in the page
const street = async (page) => Buffer.from((await page.evaluate(() => {
  const c = document.createElement("canvas"); c.width = 1600; c.height = 900;
  const g = c.getContext("2d");
  g.fillStyle = "#6fa8ee"; g.fillRect(0, 0, 1600, 450);
  g.fillStyle = "#5a9e4b"; g.fillRect(0, 450, 1600, 450);
  return c.toDataURL("image/png");
})).split(",")[1], "base64");
async function give(page, name, mimeType, buffer, want) {
  await page.evaluate(() => { document.getElementById("picture-status").textContent = ""; });
  await page.setInputFiles("#picture-file", { name, mimeType, buffer });
  await page.waitForFunction((s) => new RegExp(s).test(document.getElementById("picture-status").textContent), want.source, { timeout: 30000 });
}
async function open(page) {
  await page.waitForSelector("#picture-panel[data-mounted=true]", { state: "attached" });
  await reveal(page, "#picture-box > summary");
  if (!(await page.evaluate(() => document.getElementById("picture-box").open))) await page.click("#picture-box > summary");
}

let start;
const steps = [
  { name: "files that are not pictures, or too large, are refused and nothing is sent", async run({ page, assert }) {
    await open(page);
    start = await saved(page);
    await give(page, "notes.txt", "text/plain", Buffer.from("hello"), /not a picture/);
    await give(page, "broken.png", "image/png", Buffer.from("this is not a PNG"), /could not be opened/);
    await give(page, "huge.png", "image/png", Buffer.alloc(21e6), /too large \(21\.0 MB\)/);
    assert.equal(await page.isVisible("#picture-send"), false);
    assert.equal((await calls(page)).length, 0);
    assert.equal(await page.locator("#picture-cards li").count(), 0);
  } },
  { name: "a picked picture is kept in the Library and shown with what would be sent; nothing is sent yet", async run({ page, assert }) {
    await give(page, "street.png", "image/png", await street(page), /Nothing has been sent/);
    assert.match(await page.textContent("#picture-sends"), /smaller copy of this picture \(1024 x 576.*your own Gemini key/);
    assert.match(await page.textContent("#picture-words"), /ONLY one JSON object/);
    await page.waitForFunction(() => /street/.test(document.getElementById("picture-cards").textContent));
    await page.waitForFunction(() => [...document.querySelectorAll("#film-modal-box option")].some((o) => /street/.test(o.textContent)));   // can be the look picture in Film
    assert.equal((await calls(page)).length, 0);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "Send builds the checked operations in one step; the unknown thing is left out; one Undo takes it all back", async run({ page, assert }) {
    await page.click("#picture-send");
    await page.waitForFunction(() => /Built from the picture/.test(document.getElementById("picture-status").textContent));
    assert.match(await status(page), /3 objects and 1 stand-in\. 1 thing was left out/);
    const sent = await calls(page);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].path, "/v1/chat");
    assert.match(sent[0].body.image, /^data:image\/jpeg;base64,/);
    assert.equal(sent[0].body.bare, true);
    assert.equal(sent[0].body.privateChat, true);
    const w = await saved(page);
    assert.deepEqual(w.sky, { hour: 17, weather: "rain", amount: 0.5 });
    assert.deepEqual(w.layers.build.items.map((i) => [i.id, i.kind, i.position[0], i.position[2]]), [["pic-shop-1", "shop", -6, -5], ["pic-tree-1", "tree", 5, 2]]);
    assert.deepEqual(w.layers.ground.items.map((i) => i.id), ["terrain", "pic-road-1"]);
    assert.deepEqual(w.layers.ground.items[0].position, [-32, 0, -32]);
    assert.ok(w.layers.ground.items[0].materials.every((m) => m === 1), "all dirt");
    assert.deepEqual(w.layers.cast.items.map((i) => [i.name, i.heading]), [["Stand-in 1", 90]]);
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(OUT, "picture-built.png") });
    await page.evaluate(() => document.getElementById("undo").click());
    assert.deepEqual(await saved(page), start);
  } },
  { name: "keeping the scene adds to it", async run({ page, assert }) {
    await reveal(page, "#picture-replace");
    await page.uncheck("#picture-replace");
    await page.click("#picture-send");
    await page.waitForFunction(() => /Built from the picture/.test(document.getElementById("picture-status").textContent));
    const w = await saved(page);
    assert.deepEqual(w.layers.build.items.map((i) => i.id), ["tower-1", "pic-shop-1", "pic-tree-1"]);
    assert.equal(w.layers.cast.items.length, 2);
    await page.evaluate(() => document.getElementById("undo").click());
  } },
  { name: "signed out, or without a paid plan: it says what is needed, and the colours alone set sky and ground with nothing sent", async run({ page, assert }) {
    await page.evaluate(() => { window.__calls = []; window.__paid = false; });
    await give(page, "again.png", "image/png", await street(page), /Nothing has been sent/);
    assert.match(await page.textContent("#picture-need"), /paid Syok plan/);
    assert.equal(await page.isDisabled("#picture-send"), true);
    await page.evaluate(() => { window.__signedIn = false; });
    await give(page, "third.png", "image/png", await street(page), /Nothing has been sent/);
    assert.match(await page.textContent("#picture-need"), /Sign in first/);
    assert.equal(await page.isVisible("#picture-signin"), true);
    // after signing in, the app must bring the person back to this page: /open-world/ does not exist on the site
    assert.equal(await page.getAttribute("#picture-signin", "href"), "/app/?return=" + encodeURIComponent("/syok-open-world/"));
    await page.click("#picture-colours");
    await page.waitForFunction(() => /Nothing was sent/.test(document.getElementById("picture-status").textContent));
    assert.equal((await calls(page)).length, 0);
    const w = await saved(page);
    assert.deepEqual(w.sky, { hour: 12, weather: "clear", amount: 1 });
    assert.ok(w.layers.ground.items[0].materials.every((m) => m === 0), "grass");
    assert.deepEqual(w.layers.build.items, start.layers.build.items);
    assert.deepEqual(w.layers.cast.items, start.layers.cast.items);
    await page.evaluate(() => document.getElementById("undo").click());
    assert.deepEqual(await saved(page), start);
  } },
  { name: "laptop and phone widths", async run({ page }) {
    for (const [width, height] of [[1366, 768], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await reveal(page, "#picture-send");
      await page.locator("#picture-sends").scrollIntoViewIfNeeded();
      await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(OUT, `picture-${width}.png`) });
    }
  } },
];
const fresh = [
  { name: "the start card offers 'Start from a picture' and it leads to the picker", async run({ page, assert }) {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForSelector("#door-picture");
    await page.screenshot({ path: path.join(OUT, "picture-start-card.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("#door-picture").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(OUT, "picture-start-card-390.png") });
    await page.setViewportSize({ width: 1366, height: 768 });
    const chooser = page.waitForEvent("filechooser");
    await page.click("#door-picture");
    await chooser;
    assert.equal(await page.evaluate(() => document.getElementById("front-door").hidden), true);
    assert.equal(await page.isVisible("#picture-file"), true);
  } },
];
const first = await runPage(steps, { path: worldToFragment(world), initScript: fakeInit(answer), screenshot: "picture.png", timeout: 30000 });
const second = await runPage(fresh, { screenshot: "picture-door.png", initScript: fakeInit(answer), timeout: 30000 });
process.exit(first.ok && second.ok ? 0 : 1);
