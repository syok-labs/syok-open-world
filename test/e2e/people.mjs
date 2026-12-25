// e2e for Scene Builder package P1 (people rows), software GL in headless Chrome:
//   1. two people are added, named and given a role; their names are drawn above them in the 3D view
//   2. actions are written, edited, moved by dragging and by the arrow keys, deleted and brought back with one Undo each
//   3. a spoken line written here is the Sound panel's line, and the other way round
//   4. the saved world file holds it all, and the prompt of the shot (the Film step's package) is exactly the expected text
//   5. deleting a person with the general Delete takes their route, actions and lines, and nothing of the other person
// Nothing is sent anywhere: "Make draft" only builds the package.
import path from "node:path";
import { main, OUT } from "./page.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { createWorld } from "../../src/world.mjs";
import { worldToFragment } from "../../src/share.mjs";

const WORLD = applyOperations(createWorld("People test"), [{ op: "terrain_create", size: 33, cell: 1 },
  { op: "add_camera", id: "cam", name: "Front", focalLength: 35, aspect: 16 / 9, keyframes: [{ t: 0, position: [16, 1.6, 23], target: [16, 1.1, 16], focalLength: 35 }] },
  { op: "set_cut_list", cuts: [{ camera: "cam", start: 0, end: 5 }], duration: 5 }]);
const LOOKS = [["person-1", { top: "#d62828", bottom: "trousers", bottomColour: "#22304f", head: "short_hair", headColour: "#17120f" }], ["person-2", { top: "#ffd23f", bottom: "skirt", bottomColour: "#f2f2f2", head: "sun_hat", headColour: "#c8a165" }]];
const PROMPT = 'Warm evening light. Along (fisherman; red top, navy trousers, short black hair). Mei (lead; yellow top, white skirt, a tan sun hat). '
  + 'Along: Dawdles down to the beach, looking back over his shoulder. Mei: Waves from the boat. Mei says "Along, wait for me!".';

const settle = (page) => page.evaluate(() => { const d = document.querySelector("#viewport canvas").dataset, n = Number(d.draws || 0); return new Promise((r) => { let left = 40; const t = setInterval(() => { if (Number(d.draws || 0) > n + 1 || !left--) { clearInterval(t); r(); } }, 50); }); });
const canvas = async (page) => { await settle(page); return (await page.locator("#viewport canvas").screenshot({ style: "body * { visibility: hidden !important; } #viewport canvas { visibility: visible !important; }" })).toString("base64"); };
const change = async (page, sel, v) => { await page.fill(sel, v); await page.dispatchEvent(sel, "change"); };
const saved = async (page) => {
  await page.click("#save");
  await page.waitForTimeout(300);
  return page.evaluate(() => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k === "syok-open-world:syok-open-world-project") { return JSON.parse(JSON.parse(localStorage.getItem(k)).world); } } return null; });
};
const rows = (w) => w.layers.events.items.filter((i) => i.kind === "action_row").sort((a, b) => a.start - b.start).map((a) => [a.cast, a.start, a.end, a.text]);
const times = async (page) => [await page.inputValue("#act-start-act-1"), await page.inputValue("#act-end-act-1")];
const addAction = async (page, id, text, from, to) => { await page.fill(`#act-new-${id}`, text); await page.fill(`#act-new-start-${id}`, from); await page.fill(`#act-new-end-${id}`, to); await page.click(`#act-add-${id}`); };

await main([
  { name: "two people, named and given a role, with their names above them", async run({ page, assert }) {
    await page.waitForSelector("#actions-panel[data-mounted=true]", { state: "attached" });
    await page.waitForSelector("#shoot-add-person");
    for (const [i, x] of [["1", "14.8"], ["2", "17.2"]]) {
      await page.click("#shoot-add-person");
      await page.click(`#shoot-select-person-${i}`);
      await page.fill("#shoot-wp-x", x); await page.fill("#shoot-wp-z", "16"); await page.click("#shoot-wp-add");
    }
    for (const [id, look] of LOOKS) { await page.click(`#shoot-select-${id}`); for (const [k, v] of Object.entries(look)) { const sel = `#shoot-look-${k}`; if (k === "bottom" || k === "head") await page.selectOption(sel, v); else await change(page, sel, v); } }
    assert.equal(await page.getAttribute("#actions-panel", "data-people"), "2");
    const before = await canvas(page);
    await change(page, "#act-name-person-1", "Along"); await change(page, "#act-role-person-1", "fisherman");
    await change(page, "#act-name-person-2", "Mei"); await change(page, "#act-role-person-2", "lead");
    assert.equal(await page.inputValue("#act-colour-person-1"), "#d62828");
    assert.match(await page.innerText("#shoot-list"), /Along \(person\)/);
    const named = await canvas(page);
    assert.ok(named !== before, "the new names are not drawn");
    await page.uncheck("#shoot-names");
    const bare = await canvas(page);
    assert.ok(bare !== named, "no name labels in the view");
    await page.check("#shoot-names");
    assert.ok(await canvas(page) === named, "the labels do not come back");
  } },
  { name: "actions: add, edit, drag, arrow keys, delete, one Undo step each", async run({ page, assert }) {
    await addAction(page, "person-1", "Dawdles", "0", "3");
    await addAction(page, "person-2", "Waves from the boat", "2", "4");
    assert.equal(await page.getAttribute("#actions-panel", "data-actions"), "2");
    await change(page, "#act-text-act-1", "Dawdles down to the beach, looking back over his shoulder");
    assert.match(await page.innerText("#act-bar-act-1"), /^Dawdles down to the beach/);
    // drag the bar right by a fifth of the timeline: 1 second of 5
    await page.locator("#act-bar-act-1").scrollIntoViewIfNeeded();
    const lane = await page.locator("#act-lane-person-1").boundingBox(), bar = await page.locator("#act-bar-act-1").boundingBox();
    await page.mouse.move(bar.x + 10, bar.y + bar.height / 2); await page.mouse.down();
    await page.mouse.move(bar.x + 10 + lane.width / 5, bar.y + bar.height / 2, { steps: 5 }); await page.mouse.up();
    const dragged = (await times(page)).map(Number);
    assert.ok(Math.abs(dragged[0] - 1) <= 0.1 && Math.abs(dragged[1] - dragged[0] - 3) < 1e-9, `dragged to ${dragged}`);
    await page.click("#undo");
    assert.deepEqual(await times(page), ["0", "3"], "one Undo takes the whole drag back");
    await page.focus("#act-bar-act-1");
    await page.keyboard.press("Shift+ArrowRight"); await page.keyboard.press("ArrowRight"); await page.keyboard.press("Alt+ArrowLeft");
    assert.deepEqual(await times(page), ["1.1", "4"]);
    assert.equal(await page.evaluate(() => document.activeElement.id), "act-bar-act-1", "the bar keeps the keyboard");
    await page.keyboard.press("Delete");
    assert.equal(await page.getAttribute("#actions-panel", "data-actions"), "1");
    assert.equal(await page.getAttribute("#actions-panel", "data-people"), "2", "Delete on a bar removes the action, not a person");
    for (let i = 0; i < 4; i++) await page.click("#undo");
    assert.deepEqual(await times(page), ["0", "3"]);
    assert.equal(await page.getAttribute("#actions-panel", "data-actions"), "2");
    await change(page, "#act-end-act-1", "0");
    assert.match(await page.innerText("#actions-status"), /end after start/);
    assert.equal(await page.inputValue("#act-end-act-1"), "3", "a refused value is put back");
  } },
  { name: "a spoken line is the same line in this panel and in the Sound panel", async run({ page, assert }) {
    await page.fill("#act-line-new-person-2", "Along, wait!"); await page.fill("#act-line-new-at-person-2", "1"); await page.click("#act-line-add-person-2");
    const id = await page.evaluate(() => document.querySelector('#act-card-person-2 .act-line input[type=text]').id.replace("act-line-", ""));
    await page.waitForSelector(`#sound-${id}-text`, { state: "attached" });
    assert.equal(await page.inputValue(`#sound-${id}-text`), "Along, wait!");
    await page.fill(`#sound-${id}-text`, "Along, wait for me!"); await page.click("#sound-save");
    assert.equal(await page.inputValue(`#act-line-${id}`), "Along, wait for me!");
  } },
  { name: "the world file holds it all and the shot's prompt is exactly the expected words", async run({ page, assert }) {
    const w = await saved(page);
    assert.ok(w, "nothing saved");
    assert.deepEqual(w.layers.cast.items.map((m) => [m.id, m.name, m.role]), [["person-1", "Along", "fisherman"], ["person-2", "Mei", "lead"]]);
    assert.deepEqual(rows(w), [["person-1", 0, 3, "Dawdles down to the beach, looking back over his shoulder"], ["person-2", 2, 4, "Waves from the boat"]]);
    assert.deepEqual(w.layers.events.items.filter((i) => i.kind === "sound_dialogue").map((i) => [i.cast, i.t, i.text]), [["person-2", 1, "Along, wait for me!"]]);
    await page.click("#film-select-shot-cam");
    await page.fill("#film-prompt", "Warm evening light");
    await page.click("#film-make-draft");
    const pkg = JSON.parse(await page.textContent("#film-package"));
    assert.equal(pkg.prompt, PROMPT);
  } },
  { name: "pictures of the panel, wide and narrow", async run({ page, assert }) {
    for (const [width, height, name] of [[1366, 768, "people-1366.png"], [390, 844, "people-390.png"]]) {
      await page.setViewportSize({ width, height });
      await page.locator("#act-card-person-1").scrollIntoViewIfNeeded();
      await settle(page);
      await page.screenshot({ path: path.join(OUT, name) });
      const over = await page.evaluate(() => { const p = document.getElementById("actions-panel").getBoundingClientRect(); return [...document.querySelectorAll("#actions-panel input, #actions-panel button, #actions-panel textarea")].filter((n) => { const r = n.getBoundingClientRect(); return r.width && (r.right > p.right + 1 || r.left < p.left - 1); }).map((n) => n.id); });
      assert.deepEqual(over, [], `controls stick out of the panel at ${width}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `sideways scroll at ${width}`);
    }
    await page.setViewportSize({ width: 1280, height: 640 });
  } },
  { name: "deleting a person with the general Delete takes their route, actions and lines only", async run({ page, assert }) {
    await page.click("#toggle-outline");
    await page.click('#outline-list button[data-layer="cast"][data-id="person-2"]');
    await page.click("#toggle-inspector");
    await page.click("#insp-delete");
    assert.equal(await page.getAttribute("#actions-panel", "data-people"), "1");
    const w = await saved(page);
    assert.deepEqual(w.layers.events.items.map((i) => i.id).sort(), ["act-1", "route~person-1~0", "route~person-1~speed"]);
    await page.click("#undo");
    assert.equal(await page.getAttribute("#actions-panel", "data-people"), "2");
    assert.equal(await page.getAttribute("#actions-panel", "data-lines"), "1");
    assert.equal((await saved(page)).layers.events.items.filter((i) => i.id.startsWith("route~person-2~")).length, 2);
  } },
], { path: worldToFragment(WORLD), screenshot: "people.png", timeout: 120000 });
