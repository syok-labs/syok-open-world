// e2e for the Layout Builder page (#/layout-builder), headless Chrome with software GL. Proves: it opens with the template world drawn; Add, move, undo
// and delete are changes to the SAME world Scene Builder shows; the Blueprint settings change the drawn lines; the scene menu entries do what they
// say (export, import, GLB, rename, duplicate, new, recent, delete, send to); the built-in agent panel sends words through a FAKE bridge (no network,
// no account); a synthetic splat picked in Scene Builder can be shown in the Splat view mode; no request leaves the test server; 390 px has no
// sideways scroll. Console errors and failed requests fail the run (page.mjs).
import fs from "node:fs";
import { main } from "./page.mjs";
import { ply } from "../helpers/synthetic-splat.mjs";

const outside = [];
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const data = (page) => page.locator("#lb-canvas").evaluate((n) => ({ ...n.dataset }));
const num = async (page, key) => Number((await data(page))[key]);
const shapes = (page) => page.locator("#viewport").getAttribute("data-shapes").then(Number);
const waitData = (page, key, value) => page.waitForFunction(([k, v]) => document.getElementById("lb-canvas")?.dataset[k] === v, [key, String(value)]);
const open = async (page) => {
  await page.evaluate(() => { location.hash = "#/layout-builder"; });
  await page.waitForSelector('#lb-canvas[data-ready="true"]');
  await page.waitForFunction(() => Number(document.getElementById("lb-canvas").dataset.shapes) > 0 || !document.getElementById("lb-empty").hidden);
};
const menu = async (page, ...ids) => {
  if (await page.locator("#lb-scenemenu").isHidden()) await page.click("#lb-menu");
  for (const id of ids) await page.click(id);
};
const downloadText = async (page, act) => {
  const [dl] = await Promise.all([page.waitForEvent("download"), act()]);
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(await dl.path()) };
};
// The world as the page would export it.
const exported = async (page) => JSON.parse((await downloadText(page, () => menu(page, "#lb-m-export"))).bytes.toString("utf8"));
const itemsOf = (w) => Object.values(w.layers).flatMap((l) => l.items);
const gizmo = async (page) => {
  const box = await page.locator("#lb-stage").boundingBox(), [x, y] = (await data(page)).gizmo.split(",").map(Number);
  return { x: box.x + x, y: box.y + y };
};

// A small world with hills, for the contour lines and the import.
const hills = () => {
  const size = 9, heights = [], materials = [];
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) { heights.push(Math.max(0, 6 - Math.hypot(i - 4, j - 4) * 1.5)); materials.push(0); }
  const layer = (items) => ({ label: "hand_made", items });
  return { format: "syok-open-world", version: 1, name: "Two huts on a hill", layers: {
    ground: layer([{ id: "terrain", kind: "heightgrid", position: [0, 0, 0], size, cell: 4, heights, materials }]),
    build: layer([{ id: "house-1", kind: "house", position: [-6, 0, 0] }, { id: "house-2", kind: "house", position: [8, 0, 4] }]),
    cast: layer([]), shoot: layer([]), events: layer([]) } };
};

const steps = [
  { name: "opens from the sidebar with the template world drawn and the start controls of the picture", async run({ page, assert }) {
    await page.click('a[href="#/layout-builder"], [data-nav="layout-builder"]');
    await open(page);
    const d = await data(page);
    assert.equal(d.mode, "geometry"); assert.equal(d.step, "layout");
    assert.ok(Number(d.items) >= 10, `template objects: ${d.items}`);
    assert.ok(Number(d.shapes) > Number(d.items));
    for (const id of ["#lb-menu", "#lb-undo", "#lb-view-viewport", "#lb-view-nav", "#lb-view-gizmo", "#lb-fit", "#lb-step-layout", "#lb-step-picture", "#lb-step-video", "#lb-reset", "#lb-search", "#lb-full", "#lb-outline-btn", "#lb-agent-btn", "#lb-inspector-btn", "#lb-layers-btn", "#lb-add", "#lb-pip", "#lb-coach"]) {
      assert.equal(await page.locator(id).isVisible(), true, id);
    }
    assert.equal(await page.locator("#lb-undo").isDisabled(), true);
    assert.equal(await page.locator("#lb-mode-splat").isDisabled(), true);
    assert.match(await page.locator("#lb-mode-splat").getAttribute("aria-label"), /no captured splat layer/);
    await page.screenshot({ path: new URL("out/layoutbuilder-start.png", import.meta.url).pathname });
  } },
  { name: "the tip is closed with Got it and stays closed after a reload", async run({ page, assert }) {
    await page.click("#lb-coach-ok");
    assert.equal(await page.locator("#lb-coach").isHidden(), true);
    await page.reload({ waitUntil: "load" });
    await open(page);
    assert.equal(await page.locator("#lb-coach").isHidden(), true);
  } },
  { name: "Add puts one object in the middle of the view, Scene Builder has it, and Undo takes it away", async run({ page, assert }) {
    const before = await num(page, "items"), sceneBefore = await shapes(page);
    await page.click("#lb-add");
    await page.fill("#lb-add-filter", "wall");
    await page.click('#lb-add-list [data-kind="wall"]');
    await waitData(page, "items", before + 1);
    assert.match((await data(page)).selected, /^build\/wall-1$/);
    assert.ok(await shapes(page) > sceneBefore, "Scene Builder's world has the new wall");
    await page.click("#lb-undo");
    await waitData(page, "items", before);
    assert.equal(await shapes(page), sceneBefore);
    assert.equal(await page.locator("#lb-undo").isDisabled(), true);
  } },
  { name: "the move gizmo and dragging the object move it, snapped, one undo step each; the inspector edits and deletes it", async run({ page, assert }) {
    await page.click("#lb-add");
    await page.click('#lb-add-list [data-kind="tower"]');
    await page.click("#lb-inspector-btn");
    const x = () => page.locator("#lb-insp-x").inputValue().then(Number), z = () => page.locator("#lb-insp-z").inputValue().then(Number);
    const x0 = await x(), z0 = await z();
    const h = await page.locator('#lb-gizmo [data-axis="x"]').evaluate((n) => [Number(n.dataset.x), Number(n.dataset.y)]);
    const box = await page.locator("#lb-stage").boundingBox();
    await page.mouse.move(box.x + h[0], box.y + h[1]); await page.mouse.down(); await page.mouse.move(box.x + h[0] + 90, box.y + h[1] + 40, { steps: 4 }); await page.mouse.up();
    const x1 = await x();
    assert.ok(x1 > x0, `moved east: ${x0} -> ${x1}`); assert.equal(await z(), z0, "the x arrow keeps z"); assert.equal(x1, Math.round(x1), "snapped to 1 m");
    const c = await gizmo(page);
    await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x, c.y + 60, { steps: 4 }); await page.mouse.up();
    assert.ok(await z() > z0, "moved south");
    await page.click("#lb-undo");
    assert.equal(await z(), z0); assert.equal(await x(), x1);
    await page.fill("#lb-insp-p-height", "22"); await page.press("#lb-insp-p-height", "Tab");
    await page.fill("#lb-insp-turn", "90"); await page.press("#lb-insp-turn", "Tab");
    const tower = itemsOf(await exported(page)).find((i) => i.id === "tower-1");
    assert.equal(tower.params.height, 22); assert.equal(tower.rotationY, 90); assert.equal(tower.position[0], x1);
    const n = await num(page, "items");
    await page.click("#lb-insp-delete");
    await waitData(page, "items", n - 1);
    // the same keys as Scene Builder: undo, redo, arrows, Delete
    await page.locator("#lb-undo").focus();
    await page.keyboard.press("Control+z"); await waitData(page, "items", n);
    await page.keyboard.press("Control+Shift+z"); await waitData(page, "items", n - 1);
    await page.keyboard.press("Control+z"); await waitData(page, "items", n);
    await page.click("#lb-outline-btn"); await page.click('#lb-outline-list button[data-id="tower-1"]');
    const at = await x();
    await page.locator("#lb-undo").focus(); await page.keyboard.press("ArrowRight");
    await page.waitForFunction((v) => Number(document.getElementById("lb-insp-x").value) === v, at + 1);
    await page.keyboard.press("Delete"); await waitData(page, "items", n - 1);
    await page.click("#lb-outline-btn");
  } },
  { name: "search and outline find an object and select it; a click on empty ground clears the selection", async run({ page, assert }) {
    if (await page.locator("#lb-inspector").isVisible()) await page.click("#lb-inspector-btn"); // close the panel an earlier step left open, so the ground under it can be clicked
    assert.equal(await page.locator("#lb-inspector").isHidden(), true);
    await page.click("#lb-search");
    await page.fill("#lb-search-input", "lighthouse");
    await page.click("#lb-search-list button");
    assert.match((await data(page)).selected, /lighthouse/);
    await page.click("#lb-search");
    await page.click("#lb-outline-btn");
    await page.click('#lb-outline-list button[data-id="house-2"]');
    assert.equal((await data(page)).selected, "build/house-2");
    await page.click("#lb-outline-btn");
    const box = await page.locator("#lb-stage").boundingBox();
    await page.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.72);
    assert.equal((await data(page)).selected, "");
    await page.click("#lb-reset");
  } },
  { name: "viewport settings and navigation: grid off, snap size, tilt to 3D and back, pan and zoom, 3D preview", async run({ page, assert }) {
    await page.click("#lb-view-viewport");
    await page.click("#lb-grid"); await waitData(page, "grid", "off");
    await page.click("#lb-grid");
    await page.selectOption("#lb-snapsize", "5");
    await page.waitForFunction(() => /^(5|10|20|25|50)@/.test(document.getElementById("lb-canvas").dataset.grid));
    await page.selectOption("#lb-snapsize", "1");
    await page.click("#lb-view-nav");
    await page.click("#lb-nav-tilt"); await waitData(page, "view", "tilt");
    await page.click("#lb-nav-plan");
    await page.waitForFunction(() => /,/.test(document.getElementById("lb-canvas").dataset.view));
    const v0 = (await data(page)).view;
    await page.click("#lb-view-nav");
    const box = await page.locator("#lb-stage").boundingBox();
    await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.75); await page.mouse.down(); await page.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.7, { steps: 4 }); await page.mouse.up();
    await page.mouse.wheel(0, -200);
    await page.waitForFunction((v) => document.getElementById("lb-canvas").dataset.view !== v, v0);
    await page.click("#lb-pip");
    await page.waitForFunction(() => !document.getElementById("lb-pipbox").hidden);
    await page.click("#lb-pip");
    assert.equal(await page.locator("#lb-pipbox").isHidden(), true);
    await page.click("#lb-fit"); await page.click("#lb-reset");
  } },
  { name: "Blueprint draws lines, and each setting changes what is drawn", async run({ page, assert }) {
    await page.click("#lb-mode-blueprint");
    await waitData(page, "mode", "blueprint");
    await page.click("#lb-blueprint-more");
    let d = await data(page);
    assert.ok(Number(d.lines) > 200, `lines ${d.lines}`); assert.ok(Number(d.extended) > 0);
    assert.equal(d.lineSets, "[100,35]"); assert.equal(d.colours, "true"); assert.match(d.grid, /@20$/);
    await page.screenshot({ path: new URL("out/layoutbuilder-blueprint.png", import.meta.url).pathname });
    const set = async (id, v) => { await page.locator(id).evaluate((n, value) => { n.value = value; n.dispatchEvent(new Event("input", { bubbles: true })); }, String(v)); };
    await set("#lb-bp-lineOpacity", 50); await waitData(page, "lineSets", "[50,18]");
    await set("#lb-bp-hiddenLines", 0); await waitData(page, "lineSets", "[50]");
    await set("#lb-bp-gridOpacity", 70); await page.waitForFunction(() => /@70$/.test(document.getElementById("lb-canvas").dataset.grid));
    const outlineOnly = await num(page, "extended");
    await page.click("#lb-bp-outlineOnly");
    await page.waitForFunction((n) => Number(document.getElementById("lb-canvas").dataset.extended) > n, outlineOnly);
    await page.click("#lb-bp-extendLines"); await waitData(page, "extended", 0);
    await page.click("#lb-bp-colours"); await waitData(page, "colours", "false");
    await page.reload({ waitUntil: "load" });
    await open(page);
    d = await data(page);
    assert.equal(d.mode, "blueprint"); assert.equal(d.colours, "false"); assert.equal(d.lineSets, "[50]"); assert.equal(d.extended, "0");
    assert.equal(await page.locator("#lb-bp-lineOpacity").inputValue(), "50");
  } },
  { name: "Export layout file downloads the world, Download GLB downloads a valid glTF binary, View replay is offered", async run({ page, assert }) {
    const w = await exported(page);
    assert.equal(w.format, "syok-open-world"); assert.ok(itemsOf(w).length > 10);
    const glb = await downloadText(page, () => menu(page, "#lb-m-glb"));
    assert.match(glb.name, /\.glb$/);
    assert.equal(glb.bytes.toString("ascii", 0, 4), "glTF"); assert.equal(glb.bytes.readUInt32LE(4), 2); assert.equal(glb.bytes.readUInt32LE(8), glb.bytes.length);
    const json = JSON.parse(glb.bytes.toString("utf8", 20, 20 + glb.bytes.readUInt32LE(12)));
    assert.ok(json.meshes.length > 0);
    await menu(page);
    // updated: View replay is built (test/e2e/deadcontrols.mjs presses it), so the entry is on and gives no reason for being off.
    assert.equal(await page.locator("#lb-m-replay").isDisabled(), false);
    assert.doesNotMatch(await page.locator("#lb-m-replay").textContent(), /Not built yet/);
    for (const id of ["#lb-m-home", "#lb-m-new", "#lb-m-browse", "#lb-m-import", "#lb-m-settings", "#lb-m-send", "#lb-m-manage"]) assert.equal(await page.locator(id).isVisible(), true, id);
    await page.press("#lb-m-home", "Escape");
    assert.equal(await page.locator("#lb-scenemenu").isHidden(), true);
  } },
  { name: "Import a layout file opens it (with contour lines on its hill), a bad file is refused, Undo goes back", async run({ page, assert }) {
    const n = await num(page, "items");
    await page.setInputFiles("#lb-import-file", { name: "bad.world.json", mimeType: "application/json", buffer: Buffer.from('{"format":"nope"}') });
    await page.waitForFunction(() => /Could not import bad\.world\.json/.test(document.getElementById("lb-status").textContent));
    assert.equal(await num(page, "items"), n);
    await page.setInputFiles("#lb-import-file", { name: "hills.world.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(hills())) });
    await waitData(page, "items", 2);
    assert.ok(await num(page, "contours") > 8);
    await menu(page);
    assert.equal(await page.locator("#lb-scene-name").textContent(), "Two huts on a hill");
    await page.click("#lb-menu");
    await page.click("#lb-undo");
    await waitData(page, "items", n);
  } },
  { name: "rename, duplicate, new scene, open a recent scene and delete", async run({ page, assert }) {
    const n = await num(page, "items"), name = async () => { await menu(page); const t = await page.locator("#lb-scene-name").textContent(); await page.click("#lb-menu"); return t; };
    await menu(page, "#lb-m-manage", "#lb-m-rename");
    await page.fill("#lb-ask-input", "My harbour"); await page.click("#lb-ask-yes");
    assert.equal(await name(), "My harbour");
    await menu(page, "#lb-m-manage", "#lb-m-duplicate");
    assert.equal(await name(), "My harbour copy");
    await menu(page, "#lb-m-new"); await page.click("#lb-ask-no");
    assert.equal(await num(page, "items"), n, "Cancel changes nothing");
    await menu(page, "#lb-m-new"); await page.click("#lb-ask-yes");
    await waitData(page, "items", 0);
    assert.equal(await page.locator("#lb-empty").isVisible(), true);
    await menu(page);
    await page.locator("#lb-recent button", { hasText: "My harbour copy" }).click();
    await waitData(page, "items", n);
    await menu(page, "#lb-m-manage", "#lb-m-delete"); await page.click("#lb-ask-yes");
    await waitData(page, "items", 0);
    await page.click("#lb-undo");
    await waitData(page, "items", n);
  } },
  { name: "Send to: Picture Maker gets a description, Video opens the Shoot step, Browse and Settings open Settings", async run({ page, assert }) {
    await page.click("#lb-step-picture");
    await waitData(page, "step", "picture");
    const png = await downloadText(page, () => page.click("#lb-pic-png"));
    assert.equal(png.bytes.toString("ascii", 1, 4), "PNG");
    assert.ok(png.bytes.readUInt32BE(16) > 300);
    await page.click("#lb-pic-send");
    await page.waitForFunction(() => location.hash.startsWith("#/picture-maker"));
    await page.waitForFunction(() => /seen from above/.test(document.getElementById("pm-prompt")?.value ?? ""));
    assert.equal(await page.evaluate(() => localStorage.getItem("syok-open-world:picture-maker:prefill")), null, "taken once");
    // again, now that Picture Maker is already open in this visit: from the scene menu
    await page.fill("#pm-prompt", "something else");
    await open(page);
    await menu(page, "#lb-m-send", "#lb-send-picture");
    await page.waitForFunction(() => /seen from above/.test(document.getElementById("pm-prompt").value) && location.hash.startsWith("#/picture-maker"));
    assert.equal(await page.locator("#pm-confirm").isHidden(), true, "nothing is sent or staged");
    await open(page);
    await menu(page, "#lb-m-send", "#lb-send-lighting");
    await page.waitForFunction(() => location.hash.startsWith("#/lighting"));
    await open(page);
    await page.click("#lb-step-video");
    await page.waitForFunction(() => location.hash.startsWith("#/scene-builder") && document.querySelector('#steps .step[data-step="shoot"]')?.getAttribute("aria-expanded") === "true");
    await open(page);
    await menu(page, "#lb-m-browse");
    await page.waitForFunction(() => location.hash.startsWith("#/settings"));
    await open(page);
    await page.click("#topbar-agent");
    await page.waitForFunction(() => location.hash === "#/settings/advanced");
    await open(page);
  } },
  { name: "built-in agent: words go through the (fake) bridge and change the same world; signed out shows the sign-in message", async run({ page, assert }) {
    const fake = (signedIn) => {
      const reply = JSON.stringify([{ op: "add_item", layer: "build", id: "lighthouse-e2e", kind: "lighthouse", position: [0, 0, 0] }]);
      const bridge = { signedIn: () => signedIn, isPaid: () => true, api: async () => ({ text: reply }), signInUrl: () => "/app/", ready: async () => {}, account: () => null };
      Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => bridge, set: () => {}, configurable: true });
    };
    await page.addInitScript(fake, true);
    await page.reload({ waitUntil: "load" });
    await open(page);
    const n = await num(page, "items");
    await page.click("#lb-agent-btn");
    await page.fill("#lb-chat-input", "add a lighthouse near the pier"); await page.press("#lb-chat-input", "Enter");
    if (await page.locator("#lb-chat-question").isVisible()) await page.locator("#lb-chat-question button", { hasText: "Skip" }).click();
    await page.waitForFunction(() => /Done: 1 change/.test(document.getElementById("lb-chat-log").textContent));
    await waitData(page, "items", n + 1);
    await page.click("#lb-undo"); await waitData(page, "items", n);
    await page.addInitScript(fake, false);
    await page.reload({ waitUntil: "load" });
    await open(page);
    const m = await num(page, "items");
    await page.click("#lb-agent-btn");
    await page.fill("#lb-chat-input", "add a lighthouse near the pier"); await page.click("#lb-chat-send");
    if (await page.locator("#lb-chat-question").isVisible()) await page.locator("#lb-chat-question button", { hasText: "Skip" }).click();
    await page.waitForFunction(() => /sign in/i.test(document.getElementById("lb-chat-log").textContent));
    assert.equal(await num(page, "items"), m);
    await page.click("#lb-agent-btn");
  } },
  { name: "a synthetic splat picked in Scene Builder can be shown in the Splat view mode; layers can hide it", async run({ page, assert }) {
    await page.evaluate(() => { location.hash = "#/scene-builder"; });
    await page.setInputFiles("#captured-file", { name: "yard.ply", mimeType: "application/octet-stream", buffer: Buffer.from(ply(4000, 10)) });
    await page.waitForFunction(() => document.getElementById("captured-panel").dataset.state === "ready", null, { timeout: 60000 });
    await open(page);
    await page.waitForFunction(() => !document.getElementById("lb-mode-splat").disabled);
    await page.click("#lb-mode-splat");
    await page.waitForFunction(() => document.getElementById("lb-canvas").dataset.splat === "drawn", null, { timeout: 60000 });
    assert.equal((await data(page)).mode, "splat"); assert.equal((await data(page)).tilted, "true");
    await page.click("#lb-layers-btn");
    assert.equal(await page.locator("#lb-layer-captured").isDisabled(), false);
    await page.click("#lb-layer-captured"); await page.click("#lb-layer-items");
    await waitData(page, "lines", 0);
    await page.click("#lb-layer-items"); await page.click("#lb-layers-btn");
    await page.click("#lb-reset");
    await waitData(page, "mode", "geometry");
    assert.equal((await data(page)).tilted, "false");
  } },
  { name: "390 x 844: no sideways scroll with the page, the scene menu, the Add list and the blueprint settings open", async run({ page, assert }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    const fits = async (what) => { const r = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]); assert.ok(r[0] <= r[1], `${what}: ${r[0]} > ${r[1]}`); };
    const inside = async (sel) => { const b = await page.locator(sel).boundingBox(); assert.ok(b && b.x >= -0.5 && b.x + b.width <= 390.5, `${sel} is on screen: ${JSON.stringify(b)}`); };
    await fits("page");
    for (const id of ["#lb-menu", "#lb-step-video", "#lb-full", "#lb-add", "#lb-pip"]) await inside(id);
    await menu(page); await inside("#lb-scenemenu"); await fits("menu"); await page.click("#lb-menu");
    await page.click("#lb-add"); await inside("#lb-addmenu"); await fits("add"); await page.click("#lb-add");
    await page.click("#lb-mode-blueprint"); await page.click("#lb-blueprint-more"); await inside("#lb-blueprint"); await fits("blueprint");
    await page.screenshot({ path: new URL("out/layoutbuilder-phone.png", import.meta.url).pathname });
  } },
  { name: "nothing left the test server", async run({ assert }) { assert.deepEqual(outside, []); } },
];
await main(steps, { beforeGoto, timeout: 45000 });
