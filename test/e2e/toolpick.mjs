// The built-in helper picks the tool: a sentence that clearly asks for another tool opens it and says so, an ordinary build sentence still builds,
// Talk says the sentence aloud, and nothing is ever sent or spent by opening a tool. Speech and the bridge are FAKE: no microphone, sound or network.
import path from "node:path";
import { main, OUT } from "./page.mjs";
import { openedMessage } from "../../src/toolpick.mjs";
import { toolById, TOOLS_BOOK } from "../../src/toolbook.mjs";

const fakeInit = () => {
  window.__rec = null; window.__spoken = []; window.__calls = [];
  class Rec { start() { window.__rec = this; } abort() { if (window.__rec === this) window.__rec = null; } stop() { this.abort(); } }
  const set = (name, value) => Object.defineProperty(window, name, { value, configurable: true, writable: true });
  set("SpeechRecognition", Rec); set("webkitSpeechRecognition", Rec);
  set("SpeechSynthesisUtterance", class { constructor(text) { this.text = text; } });
  set("speechSynthesis", { speak(u) { window.__spoken.push(u.text); setTimeout(() => u.onend?.(), 50); }, cancel() {} });
  window.__hear = (text) => { const r = window.__rec; window.__rec = null; r.onresult({ results: [[{ transcript: text }]] }); r.onend?.(); };
  const ops = JSON.stringify([{ op: "add_item", layer: "build", id: "house-pick", kind: "house", position: [0, 0, 0] }]);
  const fake = { signedIn: () => true, isPaid: () => true, signInUrl: () => "/app/", ready: async () => {}, account: () => null,
    api: async (path) => { window.__calls.push(String(path)); return { text: ops }; } };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const route = (page) => page.evaluate(() => document.documentElement.dataset.route);
const toast = (page) => page.evaluate(() => { const n = document.getElementById("tool-opened"); return n && !n.hidden ? n.textContent : ""; });
const shapes = (page) => page.locator("#viewport").getAttribute("data-shapes").then(Number);
const home = async (page) => { await page.evaluate(() => { location.hash = "#/scene-builder"; }); await page.waitForFunction(() => document.documentElement.dataset.route === "scene-builder"); };
const say = async (page, text) => { await page.fill("#nl-input", text); await page.click("#nl-build"); };

const steps = [
  { name: "three sentences open three different tools and say which, with nothing sent", async run({ page, assert }) {
    await page.addInitScript(fakeInit);
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector("#viewport[data-shapes]");
    await page.click("#nl-input");
    for (const [sentence, id] of [["relight the scene", "lighting"], ["cut my clips into a film", "film-editor"], ["connect a web service", "connectors"]]) {
      await home(page);
      await say(page, sentence);
      const tool = toolById(id);
      await page.waitForFunction((r) => document.documentElement.dataset.route === r, tool.where.route);
      await page.waitForFunction(() => { const n = document.getElementById("tool-opened"); return n && !n.hidden; });
      assert.equal(await toast(page), openedMessage(tool), sentence);
    }
    assert.deepEqual(await page.evaluate(() => window.__calls.filter((p) => /words|chat|generate|image|video/i.test(p))), [], "opening a tool sends nothing to be built or paid for");
  } },
  { name: "a picture request opens Picture Maker with the words filled in, and presses nothing", async run({ page, assert }) {
    await home(page);
    await say(page, "make a picture of this");
    await page.waitForFunction(() => document.documentElement.dataset.route === "picture-maker");
    await page.waitForFunction(() => document.getElementById("pm-prompt")?.value === "make a picture of this");
    assert.equal(await page.evaluate(() => document.getElementById("pm-confirm")?.hidden ?? true), true, "no price box was opened");
  } },
  { name: "help lists every tool with a link that opens it", async run({ page, assert }) {
    await home(page);
    await say(page, "what can you do");
    await page.waitForSelector("#toolbook-dialog[open]");
    assert.equal(await page.locator("#toolbook-list a").count(), TOOLS_BOOK.length - 1, "one line for each tool but this one");
    await page.screenshot({ path: path.join(OUT, "toolpick-help.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no sideways scroll");
    await page.screenshot({ path: path.join(OUT, "toolpick-help-390.png") });
    await page.setViewportSize({ width: 1280, height: 640 });
    await page.click('#toolbook-list a[data-tool="library"]');
    await page.waitForFunction(() => document.documentElement.dataset.route === "library");
    assert.equal(await page.locator("#toolbook-dialog[open]").count(), 0);
  } },
  { name: "an ordinary build sentence still builds", async run({ page, assert }) {
    await home(page);
    const before = await shapes(page);
    await say(page, "add a house by the road");
    await page.waitForFunction((n) => Number(document.getElementById("viewport").dataset.shapes) > n, before);
    assert.equal(await route(page), "scene-builder");
  } },
  { name: "Talk says which tool it opened", async run({ page, assert }) {
    await home(page);
    await page.click("#nl-talk");
    await page.waitForFunction(() => !!window.__rec);
    await page.evaluate(() => window.__hear("show my library"));
    await page.waitForFunction(() => document.documentElement.dataset.route === "library");
    const want = openedMessage(toolById("library"));
    await page.waitForFunction((t) => window.__spoken.includes(t), want);
    await page.waitForFunction(() => document.getElementById("nl-talk").getAttribute("aria-pressed") === "false" && !window.__rec);
    assert.ok((await page.evaluate(() => window.__spoken)).includes(want));
  } },
];

await main(steps, { screenshot: "toolpick.png" });
