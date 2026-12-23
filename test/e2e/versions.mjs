// e2e for world versions and the takes list (headless Chrome, software GL, no network). Proves: save a version, change the world, "Changes since" says what
// changed, Restore puts the saved world back as ONE undo step, the version survives a reload, delete works, a corrupt stored value is ignored,
// takes of a shot are listed with draft number / engine / prompt / status, a take can be marked as the pick and the pick survives a reload,
// the stored texts hold no link, key or token, and the page asked no outside host for anything.
import { runPage } from "./page.mjs";

const outside = [];
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const text = (page, sel) => page.locator(sel).innerText();
const VKEY = "syok-open-world:world-versions", FKEY = "syok-open-world:film-shots";
const shapes = (page) => page.getAttribute("#viewport", "data-shapes");

const steps = [
  { name: "save a version, change the world, Changes since reports it, Restore puts the saved world back, Undo returns the changed one", async run({ page, assert }) {
    await page.waitForSelector("#versions-save", { state: "attached" });
    await page.click("#versions-box summary");
    assert.match(await text(page, "#versions-list"), /No saved versions yet/);
    await page.click("#versions-save");
    assert.match(await text(page, "#versions-status"), /1 to 80 characters/);
    const before = await shapes(page);
    await page.fill("#versions-name", "Before the move"); await page.click("#versions-save");
    assert.match(await text(page, "#versions-status"), /Saved v-1/);
    await page.click("#starter-shoot");                     // changes the world (adds cast and cameras)
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    const after = await shapes(page);
    assert.notEqual(after, before);
    await page.click("#versions-compare-v-1");
    assert.match(await page.getAttribute("#versions-diff", "data-summary"), /cameras: 3 added/);
    await page.click("#versions-restore-v-1");
    assert.match(await text(page, "#versions-status"), /Restored v-1.*one Undo away/);
    await page.waitForFunction((b) => document.getElementById("viewport").dataset.shapes === b, before);
    assert.equal(await page.getAttribute("#film-panel", "data-shots"), "0");
    await page.click("#undo");                              // one step brings the changed world back
    await page.waitForFunction((a) => document.getElementById("viewport").dataset.shapes === a, after);
    assert.equal(await page.getAttribute("#film-panel", "data-shots"), "3");
  } },
  { name: "the version survives a reload; the stored text has no link, key or token; delete removes it", async run({ page, assert }) {
    const raw = await page.evaluate((k) => localStorage.getItem(k), VKEY);
    assert.ok(raw && !/https?:|oss:|token|signature|syk_|sk-/i.test(raw.replace(/syok-open-world-versions/, "")));
    await page.reload({ waitUntil: "load" });
    await page.click("#versions-box summary");
    await page.waitForFunction(() => document.getElementById("versions-panel").dataset.count === "1");
    assert.match(await text(page, "#versions-list"), /Before the move/);
    await page.click("#versions-delete-v-1");
    assert.match(await text(page, "#versions-list"), /No saved versions yet/);
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), VKEY), null);
  } },
  { name: "a corrupt stored value is ignored and says so; no page error", async run({ page, assert }) {
    await page.evaluate((k) => localStorage.setItem(k, "{not json"), VKEY);
    await page.reload({ waitUntil: "load" });
    await page.click("#versions-box summary");
    await page.waitForFunction(() => document.getElementById("versions-panel").dataset.damaged === "true");
    assert.match(await text(page, "#versions-status"), /could not be read/);
    assert.match(await text(page, "#versions-list"), /No saved versions yet/);
    await page.evaluate((k) => localStorage.removeItem(k), VKEY);
  } },
  { name: "takes: two drafts are listed with engine and prompt, one is marked as the pick, and the pick survives a reload", async run({ page, assert }) {
    await page.reload({ waitUntil: "load" });
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    assert.match(await text(page, "#film-takes"), /No takes yet/);
    await page.fill("#film-prompt", "Rain on a street"); await page.dispatchEvent("#film-prompt", "change");
    await page.click("#film-make-draft"); await page.click("#film-retake");
    await page.fill("#film-prompt", "Rain, wider"); await page.dispatchEvent("#film-prompt", "change");
    await page.click("#film-make-draft");
    assert.equal(await page.locator("#film-takes li[data-n]").count(), 2);
    assert.match(await text(page, '#film-takes li[data-n="1"]'), /Take 1: .*retaken.*Rain on a street/);
    assert.match(await text(page, '#film-takes li[data-n="2"]'), /Take 2: .*draft.*Rain, wider/);
    await page.click("#film-pick-1");
    assert.equal(await page.getAttribute('#film-takes li[data-n="1"]', "data-picked"), "true");
    const stored = await page.evaluate((k) => localStorage.getItem(k), FKEY);
    assert.ok(stored && !/https?:|oss:|token|signature/i.test(stored));
    await page.reload({ waitUntil: "load" });
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    await page.locator("#film-list li:nth-child(1) button").click();
    assert.equal(await page.locator("#film-takes li[data-n]").count(), 2);
    assert.equal(await page.getAttribute('#film-takes li[data-n="1"]', "data-picked"), "true");
    assert.match(await text(page, '#film-takes li[data-n="2"]'), /Rain, wider/);
    await page.click("#film-pick-1");                       // pressing the pick again clears it
    assert.equal(await page.getAttribute('#film-takes li[data-n="1"]', "data-picked"), "false");
  } },
  { name: "the page asked no outside host", async run({ assert }) { assert.deepEqual(outside, []); } },
];

const r = await runPage(steps, { beforeGoto, screenshot: "versions.png" });
process.exit(r.ok ? 0 : 1);
