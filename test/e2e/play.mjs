// Play in headless Chrome: walking the scene at eye height with the real vendored Jolt library. No network beyond this site.
import path from "node:path";
import { main, OUT } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { worldToFragment } from "../../src/share.mjs";

const world = applyOperations(createWorld("Walk"), [{ op: "add_item", layer: "build", id: "tower-1", kind: "tower", position: [0, 0, 0] }]);

async function saved(page) {
  await page.evaluate(() => { document.getElementById("status").textContent = ""; document.getElementById("save").click(); });
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  return page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
}
const at = (page) => page.evaluate(() => JSON.parse(document.documentElement.dataset.play || "null"));
const hold = async (page, key, ms) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); return at(page); };
const camera = (page) => page.evaluate(() => document.querySelector("#viewport canvas").dataset.camera);
const enter = async (page) => { await page.click("#view-play"); await page.waitForFunction(() => document.documentElement.dataset.play, null, { timeout: 60000 }); };
let start, home, view;

const steps = [
  { name: "Play shows only the view and its walking controls, at eye height, starting outside the solid thing in the middle", async run({ page, assert, url }) {
    home = url;
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    start = await saved(page);
    await page.waitForFunction(() => document.querySelector("#viewport canvas").dataset.camera);
    view = await camera(page);
    await enter(page);
    const p = await at(page);
    assert.ok(Math.max(Math.abs(p.x), Math.abs(p.z)) > 3, `outside the tower: ${p.x},${p.z}`);
    assert.ok(Math.abs(p.y) < 0.1, `feet on the ground: ${p.y}`);
    assert.equal(await page.evaluate(() => document.getElementById("play-hud").hidden), false);
    const tools = await page.evaluate(() => ["steps", "view-menu", "nl-form", "rail"].map((id) => getComputedStyle(document.getElementById(id)).visibility));
    assert.deepEqual(tools, ["hidden", "hidden", "hidden", "hidden"]);
    const fill = await page.evaluate(() => { const v = document.querySelector("#viewport canvas").getBoundingClientRect(), e = document.getElementById("editor").getBoundingClientRect(); return [e.width - v.width, e.height - v.height]; });
    assert.ok(fill.every((d) => d >= 0 && d <= 3), `the view fills the editor: ${fill}`);
    await page.screenshot({ path: path.join(OUT, "play.png") });
  } },
  { name: "W walks forward and the tower stops the walker", async run({ page, assert }) {
    const a = await at(page);
    const b = await hold(page, "w", 600);
    assert.ok(Math.hypot(b.x - a.x, b.z - a.z) > 0.2, "moved");
    for (let i = 0; i < 6; i++) await hold(page, "ArrowUp", 1000);
    const c = await at(page);
    assert.ok(Math.max(Math.abs(c.x), Math.abs(c.z)) > 3, `not inside the tower: ${c.x},${c.z}`);
  } },
  { name: "the arrows turn, dragging looks around, and no key reaches the editor", async run({ page, assert }) {
    const a = await at(page);
    const b = await hold(page, "ArrowLeft", 500);
    assert.ok(b.yaw > a.yaw, "turned left");
    await page.mouse.move(600, 200); await page.mouse.down(); await page.mouse.move(700, 210, { steps: 4 }); await page.mouse.up();
    await page.waitForFunction((y) => JSON.parse(document.documentElement.dataset.play).yaw < y - 0.2, b.yaw);
    await page.keyboard.press("Delete"); await page.keyboard.press("Control+z");
    assert.ok(await at(page), "still playing");
  } },
  { name: "Escape leaves; the view is back where it was and the world is unchanged", async run({ page, assert }) {
    await page.keyboard.press("Escape");
    assert.equal(await at(page), null);
    assert.equal(await page.evaluate(() => document.getElementById("play-hud").hidden), true);
    await page.waitForFunction((v) => document.querySelector("#viewport canvas").dataset.camera === v, view);
    assert.deepEqual(await saved(page), start);
  } },
  { name: "on a phone the on-screen arrows walk and Leave goes back", async run({ page, assert }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await enter(page);
    const inside = await page.evaluate(() => [...document.querySelectorAll("#play-hud button")].every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.width > 0; }));
    assert.ok(inside, "every button is on the screen");
    assert.ok(await page.evaluate(() => document.getElementById("editor").getBoundingClientRect().height - document.querySelector("#viewport canvas").getBoundingClientRect().height <= 3), "the view fills the phone's editor");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll");
    const a = await at(page);
    const box = await page.locator('#play-hud button[data-walk="back"]').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.waitForTimeout(800); await page.mouse.up();
    const b = await at(page);
    assert.ok(Math.hypot(b.x - a.x, b.z - a.z) > 0.2, "walked");
    // a quick tap is one clear turn, and it ends by itself
    await page.click('#play-hud button[data-walk="turnright"]');
    await page.waitForFunction((y) => JSON.parse(document.documentElement.dataset.play).yaw < y - 0.08, b.yaw, { timeout: 10000 });
    await page.waitForTimeout(900);
    const c = await at(page); await page.waitForTimeout(500);
    assert.equal((await at(page)).yaw, c.yaw, "the turn went on after the tap");
    await page.screenshot({ path: path.join(OUT, "play-390.png") });
    await page.click("#play-leave");
    assert.equal(await at(page), null);
    await page.setViewportSize({ width: 1280, height: 640 });
    assert.deepEqual(await saved(page), start);
  } },
  { name: "with the library blocked, Play says so in one sentence and nothing breaks", async run({ page, assert }) {
    await page.route("**/vendor/jolt/**", (r) => r.abort());
    await page.goto(home, { waitUntil: "load" });
    await page.waitForSelector("#director-panel[data-mounted=true]", { state: "attached" });
    await page.click("#view-play");
    await page.waitForFunction(() => /Physics is not available in this browser, so Play is off\./.test(document.getElementById("status").textContent), null, { timeout: 60000 });
    assert.equal(await at(page), null);
    assert.equal(await page.evaluate(() => document.getElementById("play-hud").hidden), true);
  } },
  { name: "nothing was asked of any other place", async run({ assert, responses }) {
    assert.ok(responses.every((r) => r.url.startsWith(home.split("#")[0]) || /^(data|blob):/.test(r.url)));
  } },
];
await main(steps, { path: worldToFragment(world), screenshot: "play-end.png", timeout: 60000,
  expectedFailures: [/request failed: .*\/vendor\/jolt\/.*ERR_FAILED/, /console error: Failed to load resource: net::ERR_FAILED/] });
