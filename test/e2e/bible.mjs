// e2e for the Bible panel (headless Chrome, software GL, no network). Proves: characters, locations (with a link to an object) and style notes can be added and
// saved into the world file as ONE undo step; pasted screenplay text fills characters and locations without duplicates and without saving by itself; hostile text
// is cleaned; Undo/Redo work; the Bible survives Save to this browser + reload + Load; the pasted text and the page made no request outside the local server.
import { runPage } from "./page.mjs";

const outside = [];
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const text = (page, sel) => page.locator(sel).innerText();
const ds = (page, key) => page.getAttribute("#bible-panel", `data-${key}`);
const SCRIPT = "INT. KITCHEN - NIGHT\n\nAnna stirs a pot.\n\nANNA\n(quietly)\nIs it ready?\n\nBOB (V.O.)\nAlmost.\n\nEXT. STREET - DAY\n\nRain.\n\nANNA\nAgain.\n";

const steps = [
  { name: "the Bible panel is on the page, empty, with Save off", async run({ page, assert }) {
    await page.waitForSelector("#bible-panel #bible-add-character", { state: "attached" });
    assert.equal(await ds(page, "characters"), "0"); assert.equal(await ds(page, "locations"), "0");
    assert.equal(await page.isDisabled("#bible-save"), true);
  } },
  { name: "add a character, a location linked to an object, and a style note: Save turns on; nothing is in the world yet", async run({ page, assert }) {
    await page.click("#bible-add-character");
    await page.fill("#bible-c1-name", "Anna"); await page.fill("#bible-c1-description", "A cook"); await page.fill("#bible-c1-look", "Red apron");
    await page.click("#bible-add-location");
    await page.fill("#bible-l2-name", "Pier"); await page.fill("#bible-l2-note", "Windy");
    const options = await page.locator("#bible-l2-link option").count();
    assert.ok(options > 1, "link choices come from the world");
    await page.selectOption("#bible-l2-link", { index: 1 });
    await page.fill("#bible-style", "Warm, handheld");
    assert.equal(await page.isEnabled("#bible-save"), true);
    assert.equal(await ds(page, "dirty"), "true");
    assert.equal(await page.isEnabled("#undo"), false);
  } },
  { name: "Save: one undo step; the status says what was saved", async run({ page, assert }) {
    await page.click("#bible-save");
    assert.match(await text(page, "#bible-status"), /Saved the Bible: 1 character, 1 location/);
    assert.equal(await ds(page, "dirty"), "false");
    assert.equal(await page.inputValue("#bible-c1-look"), "Red apron");
    assert.notEqual(await page.inputValue("#bible-l2-link"), "");
    assert.equal(await page.inputValue("#bible-style"), "Warm, handheld");
    await page.click("#undo");
    await page.waitForFunction(() => document.getElementById("bible-panel").dataset.characters === "0");
    assert.equal(await page.inputValue("#bible-style"), "");
    await page.click("#redo");
    await page.waitForFunction(() => document.getElementById("bible-panel").dataset.characters === "1");
    assert.equal(await page.inputValue("#bible-c1-name"), "Anna");
  } },
  { name: "paste a screenplay and Read: scenes listed, new names added, Anna not repeated, nothing saved until Save", async run({ page, assert }) {
    await page.fill("#bible-paste", SCRIPT); await page.click("#bible-read");
    assert.match(await text(page, "#bible-status"), /Read 2 scenes: added 1 character and 2 locations, skipped 1 already there.*Not saved yet/);
    assert.equal(await page.locator("#bible-scenes li").count(), 2);
    assert.equal(await ds(page, "characters"), "2"); assert.equal(await ds(page, "locations"), "3");
    assert.equal(await page.inputValue("#bible-c1-description"), "A cook");           // existing notes untouched
    assert.equal(await ds(page, "dirty"), "true");
    await page.click("#bible-read");                                                  // reading twice adds nothing
    assert.equal(await ds(page, "characters"), "2"); assert.equal(await ds(page, "locations"), "3");
    await page.click("#bible-save");
    assert.equal(await ds(page, "dirty"), "false");
  } },
  { name: "hostile text is cleaned (control and direction characters), text with no scenes is refused, an empty-name row is left out on Save", async run({ page, assert }) {
    await page.fill("#bible-paste", "INT. \u0007DARK\u202e HALL - DAY\n\n\u0001EVE\u200b\nhi");
    await page.click("#bible-read");
    assert.equal(await page.locator("#bible-characters input[id$='-name']").last().inputValue(), "Eve");
    assert.ok((await page.$$eval("#bible-locations input[id$='-name']", (n) => n.map((i) => i.value))).includes("Dark Hall"));
    await page.fill("#bible-paste", "   "); await page.click("#bible-read");
    assert.match(await text(page, "#bible-status"), /No scenes found/);
    await page.click("#bible-add-character");
    assert.match(await text(page, "#bible-status"), /1 row with an empty or repeated name will be left out/);
    await page.click("#bible-save");
    assert.equal(await ds(page, "characters"), "3");                                   // Anna, Bob, Eve; the empty row is gone
  } },
  { name: "Save to this browser, reload, Load: the Bible comes back", async run({ page, assert }) {
    await page.click("#save");
    await page.reload({ waitUntil: "load" });
    await page.click("#load");
    await page.waitForFunction(() => document.getElementById("bible-panel").dataset.characters === "3");
    assert.equal(await ds(page, "locations"), "4");
    assert.equal(await page.inputValue("#bible-style"), "Warm, handheld");
    assert.equal(await page.inputValue("#bible-c1-look"), "Red apron");
  } },
  { name: "Discard changes drops an unsaved edit; the page made no outside request", async run({ page, assert }) {
    await page.fill("#bible-c1-name", "Changed");
    assert.equal(await ds(page, "dirty"), "true");
    await page.click("#bible-revert");
    assert.equal(await page.inputValue("#bible-c1-name"), "Anna");
    assert.deepEqual(outside, []);
  } },
];

const r = await runPage(steps, { beforeGoto, screenshot: "bible.png" });
process.exit(r.ok ? 0 : 1);
