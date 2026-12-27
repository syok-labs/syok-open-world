// e2e for the Sound panel (headless Chrome, software GL, no network). Proves: the panel says audio is made only after Make sound and Confirm (that part has its own e2e, soundgen.mjs), lists one shot per camera of the Starter
// shoot, cues (a spoken line, music, ambience) can be added, edited and checked in plain words, a bad cue blocks Save with a reason, Save puts the cues in
// the world as ONE undo step, they survive Save to this browser + reload + Load, Undo takes them back, and the page made no request outside its own server.
import { runPage } from "./page.mjs";

const outside = [];
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const text = (page, sel) => page.locator(sel).innerText();
const ds = (page, key) => page.getAttribute("#sound-panel", `data-${key}`);

const steps = [
  { name: "the Sound panel is on the page and says plainly that audio is made only after Make sound and Confirm, is not verified, and that music and ambience stay text; there is no audio element or play button", async run({ page, assert }) {
    await page.waitForSelector("#sound-panel #sound-shots", { state: "attached" });
    assert.match(await text(page, "#sound-notice"), /Audio is made only when you press Make sound, read the estimate and press Confirm.*Music and ambience stay text cues in this panel.*not verified/s);   // updated: the Film Editor makes them now, so the notice says where
    assert.equal(await page.locator("#sound-panel audio, #sound-panel video").count(), 0);
    assert.equal(await ds(page, "shots"), "0");
  } },
  { name: "Starter shoot: one shot per camera, each with 0 cues; Save is off", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("sound-panel").dataset.shots === "3");
    assert.equal(await page.locator("#sound-shots button").count(), 3);
    assert.match(await text(page, "#sound-shots li:first-child button"), /0 cues/);
    assert.equal(await page.isDisabled("#sound-save"), true);
    assert.match(await text(page, "#sound-report"), /0 spoken lines.*0 s of music.*0 s of ambience/);
  } },
  { name: "add music and ambience: the report adds up, Save turns on; a cue past the end of the shot blocks Save with a reason", async run({ page, assert }) {
    await page.click("#sound-add-music"); await page.click("#sound-add-ambience");
    assert.equal(await page.locator("#sound-cues > div").count(), 2);
    assert.equal(await page.isEnabled("#sound-save"), true);
    assert.equal(await ds(page, "dirty"), "true");
    const len = Number((await text(page, "#sound-shots li:first-child button")).match(/: ([\d.]+) s/)[1]);
    assert.match(await text(page, "#sound-report"), new RegExp(`${len} s of music, ${len} s of ambience`));
    await page.fill("#sound-snd-1-end", String(len + 5));
    assert.match(await text(page, "#sound-check"), /Fix: .*outside the/);
    assert.equal(await page.isDisabled("#sound-save"), true);
    await page.fill("#sound-snd-1-end", String(len));
    assert.equal(await page.isEnabled("#sound-save"), true);
  } },
  { name: "add a spoken line, edit its words and time: the speech time is an estimate; an empty line blocks Save", async run({ page, assert }) {
    assert.equal(await page.isDisabled("#sound-add-dialogue"), true);                        // nobody in the cast yet: a line has no speaker
    assert.match(await page.getAttribute("#sound-add-dialogue", "title"), /Add a person in the Shoot panel/);
    await page.click("#shoot-add-person");
    await page.waitForFunction(() => !document.getElementById("sound-add-dialogue").disabled);
    assert.equal(await page.locator("#sound-cues > div").count(), 2);                         // the unsaved cues survived the cast change
    await page.click("#sound-add-dialogue");
    await page.fill("#sound-snd-3-text", "");
    assert.match(await text(page, "#sound-check"), /Fix: .*needs text/);
    assert.equal(await page.isDisabled("#sound-save"), true);
    await page.fill("#sound-snd-3-text", "We should leave now");
    await page.fill("#sound-snd-3-t", "0.5");
    assert.match(await text(page, "#sound-report"), /1 spoken line \(about 1\.6 s of speech, estimated\)/);
    assert.equal(await page.locator("#sound-check li").count(), 0);
  } },
  { name: "Save: the cues are in the world file (events layer), the button count shows, the status says no audio was made", async run({ page, assert }) {
    await page.click("#sound-save");
    assert.match(await text(page, "#sound-status"), /Saved 3 cues.*Text only: no audio was made/);
    assert.equal(await ds(page, "dirty"), "false");
    assert.match(await text(page, "#sound-shots li:first-child button"), /3 cues/);
    assert.equal(await page.isDisabled("#sound-save"), true);
    assert.match(await text(page, "#sound-cue-snd-3 strong"), /Spoken line/);
    assert.equal(await page.inputValue("#sound-snd-3-text"), "We should leave now");
  } },
  { name: "Undo takes all three cues back in one step, and Redo restores them", async run({ page, assert }) {
    await page.click("#undo");
    await page.waitForFunction(() => /: [\d.]+ s, 0 cues/.test(document.querySelector("#sound-shots li:first-child button").textContent));
    assert.equal(await page.locator("#sound-cues > div").count(), 0);
    await page.click("#redo");
    await page.waitForFunction(() => /3 cues/.test(document.querySelector("#sound-shots li:first-child button").textContent));
    assert.equal(await page.locator("#sound-cues > div").count(), 3);
  } },
  { name: "Save to this browser, reload, Load: the same three cues come back with the same words", async run({ page, assert }) {
    await page.click("#save");
    await page.reload({ waitUntil: "load" });
    await page.click("#load");
    await page.waitForFunction(() => document.getElementById("sound-panel").dataset.shots === "3");
    await page.waitForFunction(() => /3 cues/.test(document.querySelector("#sound-shots li:first-child button").textContent));
    assert.equal(await page.inputValue("#sound-snd-3-text"), "We should leave now");
    assert.equal(await page.inputValue("#sound-snd-3-t"), "0.5");
  } },
  { name: "a second shot keeps its own cues; Discard changes drops an unsaved cue; the page made no outside request", async run({ page, assert }) {
    await page.click("#sound-shots li:nth-child(2) button");
    assert.equal(await page.locator("#sound-cues > div").count(), 0);
    await page.click("#sound-add-music");
    assert.equal(await page.locator("#sound-cues > div").count(), 1);
    await page.click("#sound-revert");
    assert.equal(await page.locator("#sound-cues > div").count(), 0);
    await page.click("#sound-shots li:first-child button");
    assert.equal(await page.locator("#sound-cues > div").count(), 3);
    assert.deepEqual(outside, []);
  } },
];

const r = await runPage(steps, { beforeGoto, screenshot: "sound.png" });
process.exit(r.ok ? 0 : 1);
