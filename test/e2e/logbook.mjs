// The truthful change line and the logbook under Settings, with a FAKE bridge (no network, no real AI call): what a typed sentence changed is said
// from the world itself, written under Settings > Logbook, "Nothing changed." when nothing did, and Clear logbook asks once first.
import path from "node:path";
import { main, OUT } from "./page.mjs";
import { openedMessage } from "../../src/toolpick.mjs";
import { toolById } from "../../src/toolbook.mjs";

const fakeInit = () => {
  window.__calls = []; window.__spoken = []; window.__rec = null;
  class Rec { start() { window.__rec = this; } abort() { if (window.__rec === this) window.__rec = null; } stop() { this.abort(); } }
  const set = (name, value) => Object.defineProperty(window, name, { value, configurable: true, writable: true });
  set("SpeechRecognition", Rec); set("webkitSpeechRecognition", Rec);
  set("SpeechSynthesisUtterance", class { constructor(t) { this.text = t; } });
  set("speechSynthesis", { speak(u) { window.__spoken.push(u.text); setTimeout(() => u.onend?.(), 50); }, cancel() {} });
  let n = 0;
  const two = () => [0, 1].map((i) => ({ op: "add_item", layer: "build", id: `tree-log-${++n}`, kind: "tree", position: [i * 4, 0, 12] }));
  const fake = { signedIn: () => true, isPaid: () => true, signInUrl: () => "/app/", ready: async () => {}, account: () => null,
    api: async (path, o) => {
      window.__calls.push(String(path));
      const asked = o?.body ? JSON.parse(o.body).messages.at(-1).content : "";
      /* "tidy": operations that set what is already there, with a field nobody knows */
      return { text: JSON.stringify(/tidy/.test(asked) ? [{ op: "set_sky", hour: 12, weather: "clear", season: "winter" }] : two()) };
    } };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const go = async (page, hash) => {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForFunction((r) => document.documentElement.dataset.route === r, hash.split("/")[1]);
};
const say = async (page, text) => { await page.fill("#nl-input", text); await page.click("#nl-build"); };
const text = (page, id) => page.evaluate((i) => document.getElementById(i)?.textContent ?? "", id);
const rows = (page) => page.locator("#logbook-rows tr").evaluateAll((a) => a.map((tr) => [...tr.children].map((td) => td.textContent)));
const logbook = async (page, n) => { await go(page, "#/settings/logbook"); await page.waitForFunction((c) => document.querySelectorAll("#logbook-rows tr").length === c, n); return rows(page); };

const steps = [
  { name: "a typed sentence that adds things says what changed, and writes one row under Settings > Logbook", async run({ page, assert }) {
    await page.addInitScript(fakeInit);
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector("#viewport[data-shapes]");
    await say(page, "plant a little orchard");
    await page.waitForFunction(() => document.getElementById("nl-status-change")?.textContent === "Words box: Added 2 trees.");
    assert.equal(await page.isVisible("#nl-status-change"), true);
    const [row, ...more] = await logbook(page, 1);
    assert.deepEqual(more, []);
    assert.deepEqual(row.slice(1), ["Words box", "plant a little orchard", "Added 2 trees."]);
    assert.equal(await page.isVisible("#logbook-empty"), false);
    assert.match(await text(page, "pane-logbook"), /Kept in this browser only/);
  } },
  { name: "an answer that changes nothing says Nothing changed, claims no success and writes no row", async run({ page, assert }) {
    await go(page, "#/scene-builder");
    await say(page, "tidy the orchard");
    await page.waitForFunction(() => document.getElementById("nl-status").textContent.startsWith("Words box: Nothing changed."));
    assert.equal(await text(page, "nl-status"), "Words box: Nothing changed. Left out, not understood: season.");
    assert.doesNotMatch(await text(page, "nl-status"), /Done|Undo reverses/);
    assert.equal(await page.isVisible("#nl-status-change"), false, "no second line");
    await logbook(page, 1);
  } },
  { name: "Talk says aloud what changed and is written down as Talk", async run({ page, assert }) {
    await go(page, "#/scene-builder");
    await page.click("#nl-talk");
    await page.waitForFunction(() => !!window.__rec);
    await page.evaluate(() => { const r = window.__rec; window.__rec = null; r.onresult({ results: [[{ transcript: "plant the orchard again" }]] }); r.onend?.(); });
    await page.waitForFunction(() => window.__spoken.includes("Talk: Added 2 trees."));
    await page.click("#nl-talk");
    const all = await logbook(page, 2);
    assert.deepEqual(all[0].slice(1), ["Talk", "plant the orchard again", "Added 2 trees."]);
    assert.equal(all[1][1], "Words box");
  } },
  { name: "the filter shows one tool's changes; 'show me what you changed' opens the logbook and sends nothing", async run({ page, assert }) {
    await page.selectOption("#logbook-tool", "Talk");
    await page.waitForFunction(() => document.querySelectorAll("#logbook-rows tr").length === 1);
    await page.selectOption("#logbook-tool", "");
    await page.waitForFunction(() => document.querySelectorAll("#logbook-rows tr").length === 2);
    await go(page, "#/scene-builder");
    const calls = await page.evaluate(() => window.__calls.length);
    await say(page, "show me what you changed");
    await page.waitForFunction(() => location.hash === "#/settings/logbook");
    await page.waitForFunction((t) => document.getElementById("tool-opened")?.textContent === t, openedMessage(toolById("logbook")));
    assert.equal(await page.evaluate(() => window.__calls.length), calls);
  } },
  { name: "the Activity page links to the logbook", async run({ page, assert }) {
    await go(page, "#/activity");
    await page.click('#activity-logbook a');
    await page.waitForFunction(() => location.hash === "#/settings/logbook");
    assert.equal(await page.isVisible("#pane-logbook"), true);
  } },
  { name: "rows survive a reload; Clear logbook asks once, and only Yes empties it", async run({ page, assert }) {
    await page.reload({ waitUntil: "load" });
    await logbook(page, 2);
    await page.screenshot({ path: path.join(OUT, "logbook-rows.png") });
    await page.click("#logbook-clear");
    assert.equal(await page.isVisible("#logbook-ask"), true);
    await page.click("#logbook-clear-no");
    assert.equal(await page.isVisible("#logbook-ask"), false);
    assert.equal((await rows(page)).length, 2);
    await page.click("#logbook-clear");
    await page.click("#logbook-clear-yes");
    await page.waitForFunction(() => document.querySelectorAll("#logbook-rows tr").length === 0);
    assert.equal(await page.isVisible("#logbook-empty"), true);
    assert.equal(await page.isDisabled("#logbook-clear"), true);
    await page.reload({ waitUntil: "load" });
    await logbook(page, 0);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no sideways scroll");
  } },
];

await main(steps, { screenshot: "logbook.png" });
