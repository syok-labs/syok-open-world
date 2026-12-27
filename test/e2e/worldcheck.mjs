// e2e for the brief and "Check my world" (headless Chrome, a FAKE bridge, no network, no real AI call).
// Proves: the first described sentence can be kept as the brief with one press; the brief is filled, saved and still there after a reload; an AI answer that
// removes a kept thing is refused with one plain line while the rest is applied, and a hand edit is not; Check my world lists its rows after the starter
// 3-camera shoot; a Problem row's button opens the place to fix it; every new control has a tip.
import { main } from "./page.mjs";

const FIRST = "I want a quiet fishing village with a lighthouse at dawn";
const fakeInit = () => {
  window.__calls = [];
  const fake = { signedIn: () => true, isPaid: () => true, signInUrl: () => "/app/", ready: async () => {}, account: () => null, api: async (path, o) => {
    const messages = JSON.parse(o.body).messages; const user = messages.at(-1).content; window.__calls.push(user);
    if (/pine/.test(user)) return { text: '[{"op":"remove_item","layer":"build","id":"lighthouse-e2e"},{"op":"add_item","layer":"build","id":"tree-e2e","kind":"tree","position":[12,0,12]}]' };
    return { text: '[{"op":"add_item","layer":"build","id":"lighthouse-e2e","kind":"lighthouse","position":[-20,0,-20]}]' };
  } };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};

const text = (page, id) => page.evaluate((i) => document.getElementById(i).textContent, id);
async function say(page, sentence, want) {
  await page.evaluate(() => { document.getElementById("nl-status").textContent = ""; });
  await page.fill("#nl-input", sentence); await page.press("#nl-input", "Enter");
  await page.waitForFunction((s) => new RegExp(s).test(document.getElementById("nl-status").textContent), want.source, { timeout: 30000 });
  return text(page, "nl-status");
}
async function saved(page) {
  await page.evaluate(() => { document.getElementById("status").textContent = ""; document.getElementById("save").click(); });
  await page.waitForFunction(() => /Saved in this browser/.test(document.getElementById("status").textContent));
  return page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-project")).world));
}
const rows = (page) => page.$$eval("#world-check-list li", (n) => n.map((li) => ({ id: li.dataset.id, verdict: li.dataset.verdict, text: li.textContent })));
const tipless = (page, sel) => page.$$eval(sel, (n) => n.filter((x) => { const w = (x.dataset.tip || "").split(/\s+/).filter(Boolean); return w.length < 3 || w.length > 20; }).map((x) => x.id || x.textContent));

const steps = [
  { name: "Check my world on the default world after Starter 3-camera shoot: rows, summary, last line", async run({ page, assert }) {
    await page.waitForSelector("#world-check-run", { state: "attached" });
    await page.click("#starter-shoot");
    await page.waitForFunction(() => /Starter shoot ready/.test(document.getElementById("record-status").textContent));
    await page.click("#world-check-box > summary");
    await page.click("#world-check-run");
    await page.waitForFunction(() => document.getElementById("world-check-list").children.length > 8);
    const list = await rows(page);
    const count = (v) => list.filter((r) => r.verdict === v).length;
    assert.equal(await text(page, "world-check-summary"), `${count("Passed")} passed, ${count("Problem")} problem${count("Problem") === 1 ? "" : "s"}, ${count("Not checked")} not checked.`);
    assert.equal(await text(page, "world-check-last"), "Not yet watched by a person.");
    assert.equal(list.find((r) => r.id === "camera").verdict, "Passed");
    assert.equal(list.filter((r) => r.id.startsWith("shot:")).length, 3);
    assert.equal(list.find((r) => r.id === "drafts").verdict, "Problem");
    assert.equal(list.find((r) => r.id === "version").verdict, "Problem");
    assert.equal(list.find((r) => r.id === "ai-look").verdict, "Not checked");
    assert.deepEqual(await tipless(page, "#world-check-box button, #world-check-box > summary"), []);
  } },
  { name: "a Problem row's button opens the place to fix it", async run({ page }) {
    await page.click('#world-check-list li[data-id="version"] button');
    await page.waitForSelector("#versions-panel", { state: "visible" });
    await page.waitForFunction(() => location.hash.includes("activity"));
    await page.evaluate(() => { location.hash = "#/scene-builder"; });
    await page.click('#world-check-list li[data-id="drafts"] button');
    await page.waitForFunction(() => document.getElementById("film-panel").offsetParent !== null);
  } },
  { name: "typing 'check my world' runs it, and the line names the tool and gives the summary", async run({ page, assert }) {
    const msg = await say(page, "is my world ready", /not checked\./);
    assert.match(msg, /^Opened Check my world: .* \d+ passed, \d+ problems?, \d+ not checked\.$/);
  } },
  { name: "the first described sentence offers the brief; one press keeps the words exactly, as one Undo step", async run({ page, assert }) {
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector("#bible-brief-words", { state: "attached" });
    await say(page, FIRST, /Undo reverses it/);
    await page.click("#brief-use");
    const w = await saved(page);
    assert.equal(w.bible.brief.words, FIRST);
    assert.equal(w.bible.brief.keep, undefined);
    assert.equal(await page.inputValue("#bible-brief-words"), FIRST);
  } },
  { name: "fill Keep, Avoid and First ten seconds, save, reload, Load: still there", async run({ page, assert }) {
    await page.click("#bible-keep-add"); await page.fill("#bible-keep-0", "the lighthouse");
    await page.click("#bible-avoid-add"); await page.fill("#bible-avoid-0", "neon signs");
    await page.fill("#bible-brief-first", "The lamp turns.");
    assert.deepEqual(await tipless(page, "#bible-brief button, #bible-brief input, #bible-brief textarea"), []);
    assert.equal(await text(page, "bible-keep-0-by"), "you said");
    await page.click("#bible-save");
    await saved(page);
    await page.reload({ waitUntil: "load" });
    await page.click("#load");
    await page.waitForFunction(() => document.getElementById("bible-keep-0")?.value === "the lighthouse");
    assert.equal(await page.inputValue("#bible-avoid-0"), "neon signs");
    assert.equal(await page.inputValue("#bible-brief-first"), "The lamp turns.");
    assert.equal(await page.inputValue("#bible-brief-words"), FIRST);
  } },
  { name: "an AI answer that removes a kept thing is refused with one line; the rest is applied; a hand edit is not blocked", async run({ page, assert }) {
    const msg = await say(page, "replace the lighthouse with a pine tree", /because your brief/);
    assert.match(msg, /Kept the lighthouse, because your brief says to keep it\./);
    let w = await saved(page);
    const ids = () => w.layers.build.items.map((i) => i.id);
    assert.ok(ids().includes("lighthouse-e2e"), "the kept thing is still there");
    assert.ok(ids().includes("tree-e2e"), "the rest of the answer was applied");
    assert.ok((await page.evaluate(() => window.__calls.at(-1))).includes("lighthouse"));
    await page.evaluate(() => { if (document.getElementById("outline").hidden) document.getElementById("toggle-outline").click(); });
    await page.click('#outline button[data-id="lighthouse-e2e"]');
    await page.keyboard.press("Delete");
    w = await saved(page);
    assert.ok(!ids().includes("lighthouse-e2e"), "by hand it goes");
  } },
];

await main(steps, { initScript: fakeInit, screenshot: "worldcheck.png" });
