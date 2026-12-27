// e2e for "Talk to build" (plan item 9, live voice conversation), in headless Chrome. Speech recognition, speech synthesis and the bridge are all FAKE:
// no microphone, no sound, no network, no real account. The test says sentences into the fake microphone and reads what the fake voice was asked to say.
import path from "node:path";
import { main, OUT } from "./page.mjs";

const outside = [];
const fakeInit = ({ signedIn, recognition, synthesis }) => {
  window.__rec = null; window.__starts = 0; window.__spoken = []; window.__bad = []; window.__calls = 0; window.__building = false; window.__voice = "end"; window.__cancels = 0; window.__lines = [];
  class Rec {
    start() { if (window.__rec) window.__bad.push("two microphones open"); if (window.__speaking) window.__bad.push("listening while speaking"); if (window.__building) window.__bad.push("listening while building"); window.__rec = this; window.__starts++; }
    abort() { if (window.__rec === this) window.__rec = null; }
    stop() { this.abort(); }
  }
  const set = (name, value) => Object.defineProperty(window, name, { value, configurable: true, writable: true });
  set("SpeechRecognition", recognition ? Rec : undefined); set("webkitSpeechRecognition", recognition ? Rec : undefined);
  window.__hear = (text) => { const r = window.__rec; window.__rec = null; r.onresult({ results: [[{ transcript: text }]] }); r.onend?.(); };
  window.__silence = () => { const r = window.__rec; window.__rec = null; r.onerror({ error: "no-speech" }); r.onend?.(); };
  let now = null, timer = null;
  window.__speaking = false;
  set("SpeechSynthesisUtterance", synthesis ? class { constructor(text) { this.text = text; } } : undefined);
  set("speechSynthesis", synthesis ? {
    speak(u) { if (window.__rec) window.__bad.push("speaking with the microphone open"); now = u; window.__speaking = true; window.__spoken.push(u.text); if (window.__voice === "end") timer = setTimeout(() => window.__endVoice(), 300); },
    cancel() { window.__cancels++; clearTimeout(timer); window.__speaking = false; now = null; },
  } : undefined);
  window.__endVoice = () => { const u = now; now = null; window.__speaking = false; u?.onend?.(); };
  const lighthouse = JSON.stringify([{ op: "add_item", layer: "build", id: "lighthouse-e2e", kind: "lighthouse", position: [0, 0, 0] }]);
  const fake = { signedIn: () => signedIn, isPaid: () => true, signInUrl: () => "/app/", ready: async () => {}, account: () => null,
    api: async () => { window.__calls++; window.__building = true; await new Promise((r) => setTimeout(r, 500)); if (window.__rec) window.__bad.push("microphone open during a build"); window.__building = false; return { text: lighthouse.replace("lighthouse-e2e", "lighthouse-talk-" + window.__calls) }; } };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
  document.addEventListener("DOMContentLoaded", () => { const line = document.getElementById("talk-status"); new MutationObserver(() => window.__lines.push(line.textContent)).observe(line, { childList: true }); });
};

const shapes = (page) => page.locator("#viewport").getAttribute("data-shapes").then(Number);
const listening = (page) => page.waitForFunction(() => !!window.__rec, undefined, { timeout: 30000 });
const hear = async (page, text) => { await listening(page); await page.evaluate((t) => window.__hear(t), text); };
const spokenCount = (page, n) => page.waitForFunction((k) => window.__spoken.length >= k, n, { timeout: 30000 });
const spoken = (page) => page.evaluate(() => window.__spoken);
const line = (page) => page.evaluate(() => document.getElementById("talk-status").textContent);
const pressed = (page) => page.locator("#nl-talk").getAttribute("aria-pressed");
const stopped = (page) => page.waitForFunction(() => document.getElementById("nl-talk").getAttribute("aria-pressed") === "false" && !window.__rec && !window.__speaking, undefined, { timeout: 30000 });
const open = async (page, options) => { await page.addInitScript(fakeInit, options); await page.reload({ waitUntil: "load" }); await page.waitForSelector("#viewport[data-shapes]"); await page.click("#nl-input"); };   // a click on the box first closes the start card, as a person would
let start;

const steps = [
  { name: "Talk is off at first, and two sentences are built hands-free, each answered aloud", async run({ page, assert }) {
    await open(page, { signedIn: true, recognition: true, synthesis: true });
    assert.equal(await page.locator("#nl-talk").isVisible(), true);
    assert.equal(await pressed(page), "false");
    assert.equal(await page.evaluate(() => window.__starts), 0, "no listening before the press");
    assert.equal(await page.locator("#talk-note").isVisible(), false);
    start = await shapes(page);
    await page.click("#nl-talk");
    await listening(page);
    assert.equal(await pressed(page), "true");
    assert.equal(await line(page), "Listening…");
    assert.match(await page.locator("#talk-note").innerText(), /Chrome and Edge/);
    await page.screenshot({ path: path.join(OUT, "talk-listening.png") });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= 390), true, "no sideways scroll");
    const boxes = await page.evaluate(() => ["nl-input", "nl-build", "nl-mic", "nl-talk", "status-card"].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return { id, l: r.left, r: r.right, t: r.top, b: r.bottom }; }));
    for (const a of boxes) {
      assert.ok(a.l >= 0 && a.r <= 390 && a.b <= 844, `${a.id} is on screen`);
      for (const b of boxes) if (a.id < b.id) assert.ok(a.r <= b.l + 0.5 || b.r <= a.l + 0.5 || a.b <= b.t + 0.5 || b.b <= a.t + 0.5, `${a.id} and ${b.id} do not overlap`);
    }
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(OUT, "talk-listening-390.png") });
    await page.setViewportSize({ width: 1280, height: 640 });
    await hear(page, "add a lighthouse");
    await spokenCount(page, 1);
    await hear(page, "add another lighthouse");
    await spokenCount(page, 2);
    await listening(page);
    assert.deepEqual(await spoken(page), ["Talk: Added 1 lighthouse.", "Talk: Added 1 lighthouse."]);   // updated: Talk now says what really changed, not a count of operations
    assert.equal(await page.evaluate(() => window.__calls), 2);
    assert.ok(await shapes(page) > start);
    const lines = await page.evaluate(() => window.__lines);
    assert.ok(lines.includes("Heard: “add a lighthouse”. Building…"), lines.join(" | "));
    assert.equal(await line(page), "Listening… Last answer: Talk: Added 1 lighthouse.");   // updated: Talk now says what really changed, not a count of operations
  } },
  { name: "'undo' by voice takes back one step, 'repeat' says it again, and neither is sent to be built", async run({ page, assert }) {
    const two = await shapes(page);
    await hear(page, "Undo that.");
    await spokenCount(page, 3);
    await listening(page);
    assert.ok(await shapes(page) < two && await shapes(page) > start, "one step back, not two");
    await hear(page, "repeat");
    await spokenCount(page, 4);
    await listening(page);
    assert.deepEqual((await spoken(page)).slice(2), ["Undone.", "Undone."]);
    assert.equal(await page.evaluate(() => window.__calls), 2);
  } },
  { name: "a question is asked aloud and answered by saying one of its choices", async run({ page, assert }) {
    const before = await shapes(page);
    await hear(page, "move it");
    await spokenCount(page, 5);
    assert.equal((await spoken(page))[4], "Which way should it move?");
    assert.equal(await page.locator("#nl-clarify").isVisible(), true);
    assert.equal(await shapes(page), before);
    await hear(page, "Left");
    await spokenCount(page, 6);
    await listening(page);
    assert.equal((await spoken(page))[5], "Talk: Added 1 lighthouse.");   // updated: Talk now says what really changed, not a count of operations
    assert.equal(await page.locator("#nl-clarify").isVisible(), false);
    assert.equal(await page.evaluate(() => window.__calls), 3);
  } },
  { name: "'stop' by voice ends the talk and nothing more is heard", async run({ page, assert }) {
    await hear(page, "stop");
    await stopped(page);
    const starts = await page.evaluate(() => window.__starts);
    await page.waitForTimeout(900);
    assert.equal(await page.evaluate(() => window.__starts), starts);
    assert.equal(await line(page), "Stopped.");
    assert.equal((await spoken(page)).length, 6);
    assert.equal(await page.locator("#talk-note").isVisible(), false);
  } },
  { name: "Escape stops while listening and while speaking; the button stops too; keyboard Enter starts it", async run({ page, assert }) {
    await page.focus("#nl-talk"); await page.keyboard.press("Enter");
    await listening(page);
    await page.keyboard.press("Escape");
    await stopped(page);
    assert.equal(await line(page), "Stopped.");
    await page.evaluate(() => { window.__voice = "hold"; });
    await page.click("#nl-talk");
    await hear(page, "repeat");
    await page.waitForFunction(() => window.__speaking);
    const starts = await page.evaluate(() => window.__starts), cancels = await page.evaluate(() => window.__cancels);
    await page.keyboard.press("Escape");
    await stopped(page);
    assert.ok(await page.evaluate(() => window.__cancels) > cancels, "the voice is stopped");
    await page.waitForTimeout(900);
    assert.equal(await page.evaluate(() => window.__starts), starts);
    await page.click("#nl-talk");
    await listening(page);
    await page.click("#nl-talk");
    await stopped(page);
  } },
  { name: "it does not listen while the answer is being said, and carries on by itself if the voice never reports the end", async run({ page, assert }) {
    await page.click("#nl-talk");
    await hear(page, "repeat");
    await page.waitForFunction(() => window.__speaking);
    const starts = await page.evaluate(() => window.__starts);
    await page.waitForTimeout(1200);
    assert.equal(await page.evaluate(() => window.__starts), starts, "still quiet while speaking");
    await page.evaluate(() => window.__endVoice());
    await listening(page);
    await hear(page, "repeat");
    await listening(page);   // the fake voice never ends this one: the time limit does
    assert.equal(await page.evaluate(() => window.__speaking), false);
    await page.click("#nl-talk"); await stopped(page);
    await page.evaluate(() => { window.__voice = "end"; });
  } },
  { name: "a typed change while listening closes the microphone until the change is finished", async run({ page, assert }) {
    await page.click("#nl-talk");
    await listening(page);
    await page.fill("#nl-input", "add a lighthouse"); await page.press("#nl-input", "Enter");
    await page.waitForFunction(() => window.__building && !window.__rec);
    await listening(page);
    assert.equal(await page.evaluate(() => window.__building), false);
    await page.click("#nl-talk"); await stopped(page);
  } },
  { name: "three silent turns in a row stop the talk and say so", async run({ page, assert }) {
    const n = (await spoken(page)).length;
    await page.click("#nl-talk");
    for (let i = 0; i < 3; i++) { await listening(page); await page.evaluate(() => window.__silence()); }
    await spokenCount(page, n + 1);
    await stopped(page);
    assert.equal((await spoken(page)).at(-1), "I heard nothing three times, so I stopped.");
    assert.equal(await line(page), "Stopped. I heard nothing three times, so I stopped.");
    assert.deepEqual(await page.evaluate(() => window.__bad), [], "never listened while speaking or building");
  } },
  { name: "signed out: the reason is said once and the talk stops, with the world unchanged", async run({ page, assert }) {
    await open(page, { signedIn: false, recognition: true, synthesis: true });
    const before = await shapes(page);
    await page.click("#nl-talk");
    await hear(page, "add a lighthouse");
    await spokenCount(page, 1);
    await stopped(page);
    assert.deepEqual(await spoken(page), ["Please sign in to Syok AI to use words and voice."]);
    assert.equal(await shapes(page), before);
    assert.equal(await page.evaluate(() => window.__calls), 0);
  } },
  { name: "a browser with no speech synthesis: the loop works silently and shows the answer as text", async run({ page, assert }) {
    await open(page, { signedIn: true, recognition: true, synthesis: false });
    const before = await shapes(page);
    await page.click("#nl-talk");
    await hear(page, "add a lighthouse");
    await page.waitForFunction(() => document.getElementById("talk-status").textContent === "Listening… Last answer: Talk: Added 1 lighthouse.", undefined, { timeout: 30000 });   // updated: Talk now says what really changed, not a count of operations
    await listening(page);
    assert.ok(await shapes(page) > before);
    await page.click("#nl-talk"); await stopped(page);
  } },
  { name: "a browser with no speech recognition hides Talk, as it hides Mic", async run({ page, assert }) {
    await open(page, { signedIn: true, recognition: false, synthesis: true });
    assert.equal(await page.locator("#nl-talk").isVisible(), false);
    assert.equal(await page.locator("#nl-mic").isVisible(), false);
  } },
  { name: "no outside host was called", async run({ assert }) {
    assert.deepEqual(outside, []);
  } },
];
await main(steps, { beforeGoto: (page, srv) => { const own = new URL(srv.url).origin; page.on("request", (r) => { const u = r.url(); if (/^(https?|wss?):/.test(u) && new URL(u).origin !== own) outside.push(u); }); } });
