// e2e for the Interiors panel (headless Chrome, software GL, no network). Proves: Furnish room adds walls, a door, a window and furniture as ONE undo step,
// the world file stays valid (Save then Load), the same size and style twice gives the same layout, a second room gets fresh ids, a bad size is refused
// with a reason and changes nothing, Undo takes a room back, and the page made no request outside its own server.
import { runPage } from "./page.mjs";

const outside = [];
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const text = (page, sel) => page.locator(sel).innerText();
const shapes = (page) => page.evaluate(() => Number(document.getElementById("viewport").dataset.shapes));
let first = 0;

const steps = [
  { name: "the Interiors panel is on the page with width, depth, style and a Furnish room button; nothing is added yet", async run({ page, assert }) {
    await page.waitForSelector("#interiors-panel #room-furnish", { state: "attached" });
    assert.equal(await page.locator("#room-style option").count(), 4);
    assert.equal(await page.inputValue("#room-width"), "5");
    assert.equal(await page.inputValue("#room-depth"), "4");
    assert.match(await text(page, "#interiors-panel"), /No AI is used and nothing is sent anywhere/);
    first = await shapes(page);
  } },
  { name: "Furnish room (living, 5 x 4): shapes are added, the status names the style and says Undo takes it back", async run({ page, assert }) {
    await page.selectOption("#room-style", "living");
    await page.click("#room-furnish");
    assert.match(await text(page, "#room-status"), /Added a living room: \d+ items\. Undo takes it back/);
    assert.equal(await page.getAttribute("#interiors-panel", "data-ok"), "true");
    assert.ok((await shapes(page)) > first + 10, "walls, door, window and furniture are drawn");
    assert.equal(await page.getAttribute("#interiors-panel", "data-rooms"), "1");
  } },
  { name: "one Undo removes the whole room; Redo brings the same room back", async run({ page, assert }) {
    const withRoom = await shapes(page);
    await page.click("#undo");
    assert.equal(await shapes(page), first);
    await page.click("#redo");
    assert.equal(await shapes(page), withRoom);
  } },
  { name: "the same size and style again gives a second room with fresh ids and the same number of pieces; a new style gives a different one", async run({ page, assert }) {
    const one = await shapes(page);
    await page.click("#room-furnish");
    const two = await shapes(page);
    assert.equal(two - one, one - first, "same layout, same shape count");
    assert.equal(await page.getAttribute("#interiors-panel", "data-rooms"), "2");
    await page.selectOption("#room-style", "kitchen"); await page.fill("#room-width", "6"); await page.fill("#room-depth", "5");
    await page.click("#room-furnish");
    assert.match(await text(page, "#room-status"), /Added a kitchen room/);
    assert.notEqual((await shapes(page)) - two, two - one);
  } },
  { name: "the door and the window can go on any wall: West door and East window put the door item on the west edge and the window item on the east edge, all four walls are offered, and the same choice twice gives the same room", async run({ page, assert }) {
    assert.deepEqual(await page.locator("#room-door-wall option").allInnerTexts(), ["North wall", "East wall", "South wall", "West wall"]);
    assert.equal(await page.inputValue("#room-door-wall"), "south"); assert.equal(await page.inputValue("#room-window-wall"), "north");
    await page.selectOption("#room-style", "bedroom"); await page.fill("#room-width", "6"); await page.fill("#room-depth", "5");
    await page.selectOption("#room-door-wall", "west"); await page.selectOption("#room-window-wall", "east");
    const before = await shapes(page);
    await page.click("#room-furnish");
    assert.match(await text(page, "#room-status"), /Added a bedroom/);
    const added = (await shapes(page)) - before;
    const rooms = Number(await page.getAttribute("#interiors-panel", "data-rooms")), prefix = `room-${rooms}-`;
    await page.click("#save");
    await page.waitForFunction(() => /^Saved/.test(document.getElementById("status").textContent));
    const world = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
    const mine = world.layers.build.items.filter((i) => i.id.startsWith(prefix)), ox = (rooms - 1) * 24;
    const door = mine.find((i) => i.kind === "door"), win = mine.find((i) => i.kind === "window_frame");
    assert.ok(door && win, "a door and a window were made");
    assert.equal(door.position[0], ox - 3); assert.equal(door.rotationY, 90);       // west wall: x = -width/2, facing into the room
    // updated: why: a window is now a pane on each face of the 0.2 m east wall (0.11 m from its line at x = +width/2), or the wall hid the glass
    assert.ok(Math.abs(win.position[0] - (ox + 2.89)) < 1e-9, `inner pane ${win.position[0]}`); assert.equal(win.rotationY, 270);
    assert.ok(mine.some((i) => i.kind === "window_frame" && Math.abs(i.position[0] - (ox + 3.11)) < 1e-9 && i.rotationY === 90), "the outer pane");
    assert.ok(mine.filter((i) => i.kind === "wall").length >= 4);
    await page.click("#room-furnish");
    assert.equal((await shapes(page)) - before - added, added, "same choice, same number of pieces");
    // the same wall for both works when it fits; the smallest room cannot hold both and says so in plain words, changing nothing
    await page.selectOption("#room-door-wall", "north"); await page.selectOption("#room-window-wall", "north");
    await page.fill("#room-width", "2.5"); await page.fill("#room-depth", "2.5");
    const n = await shapes(page);
    await page.click("#room-furnish");
    assert.match(await text(page, "#room-status"), /^Could not furnish: window 0 touches door 0 on the north wall\.$/);
    assert.equal(await page.getAttribute("#interiors-panel", "data-ok"), "false");
    assert.equal(await shapes(page), n);
    await page.selectOption("#room-door-wall", "south"); await page.selectOption("#room-window-wall", "north");
    await page.fill("#room-width", "1"); await page.fill("#room-depth", "4");
  } },
  { name: "a bad size is refused in plain words and changes nothing; the world has no problem afterwards", async run({ page, assert }) {
    const before = await shapes(page);
    await page.fill("#room-width", "1");
    await page.click("#room-furnish");
    assert.match(await text(page, "#room-status"), /Could not furnish: room width must be between 2\.5 and 20 metres/);
    assert.equal(await page.getAttribute("#interiors-panel", "data-ok"), "false");
    assert.equal(await shapes(page), before);
    await page.fill("#room-width", "");
    await page.click("#room-furnish");
    assert.match(await text(page, "#room-status"), /Could not furnish/);
    assert.equal(await shapes(page), before);
  } },
  { name: "Save to this browser then Load: the rooms are still there (the world file with the rooms is valid)", async run({ page, assert }) {
    await page.fill("#room-width", "5"); await page.fill("#room-depth", "4");
    const before = await shapes(page);
    await page.click("#save");
    await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
    await page.reload({ waitUntil: "load" });
    await page.click("#load");
    await page.waitForFunction(() => /Loaded|loaded/.test(document.getElementById("status").textContent));
    assert.equal(await shapes(page), before);
  } },
  { name: "the page made no request outside its own server", async run({ assert }) { assert.deepEqual(outside, []); } },
];

const r = await runPage(steps, { path: "", screenshot: "interiors.png", beforeGoto });
process.exit(r.ok ? 0 : 1);
