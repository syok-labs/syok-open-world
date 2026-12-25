// e2e for "Make sound" in the Sound panel (headless Chrome, software GL). The bridge is a FAKE that lives inside the page and answers with a real MP3 file made here with ffmpeg:
// no router, no real route, no network of any kind is touched, and any request to another host is aborted and counted (must be 0).
// Proves: the section is off when signed out or when the plan does not allow words, the Sound switch of a shot is off by default, Make sound only shows the estimate and sends
// nothing, Cancel sends nothing, Confirm sends and the length shown is MEASURED from the decoded MP3 (not the estimate), a payment answer and Amazon Polly stop the run,
// the Fish free route needs its saved key, editing the words drops a pending estimate, and nothing is saved in the world file or browser storage.
// Without ffmpeg there is no test audio: say so and stop (CI installs ffmpeg before this step).
import { spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { runPage } from "./page.mjs";

if (spawnSync("ffmpeg", ["-version"]).error) { console.log("     ffmpeg not installed: Make sound e2e skipped"); process.exit(0); }
const dir = mkdtempSync(path.join(tmpdir(), "soundgen-"));
const mp3 = path.join(dir, "line.mp3");
const mk = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=0.9", "-c:a", "libmp3lame", "-b:a", "64k", mp3]);
if (mk.status) throw new Error("ffmpeg failed: " + mk.stderr.toString());
const MP3_B64 = readFileSync(mp3).toString("base64");

// The fake bridge, defined before the page's own scripts run. window.__fb is the test's remote control and call log.
const initScript = `(() => {
  const b64 = ${JSON.stringify(MP3_B64)};
  const bytes = () => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const fb = window.__fb = { signed: false, paid: true, aws: { connected: false, use: { speak: false } }, fish: { hasKey: true, models: ['s2.1-pro-free', 's2.1-pro'] }, speakStatus: 200, speakVoiceHeader: '', calls: [] };
  const api = async (path, init = {}) => {
    fb.calls.push({ via: 'api', path, method: init.method || 'GET', body: init.body || '' });
    if (path === '/v1/aws') return fb.aws;
    if (path === '/v1/fish/status') return fb.fish;
    if (path === '/v1/fish/speak') return { url: 'data:audio/mpeg;base64,' + b64, format: 'mp3', bytes: 1, model: 's2.1-pro-free' };
    throw Object.assign(new Error('unexpected ' + path), { status: 404 });
  };
  const apiRaw = async (path, init = {}) => {
    fb.calls.push({ via: 'apiRaw', path, method: init.method || 'GET', body: init.body || '' });
    if (fb.speakStatus !== 200) return new Response('{}', { status: fb.speakStatus, headers: { 'Content-Type': 'application/json' } });
    return new Response(bytes(), { status: 200, headers: { 'Content-Type': 'audio/mpeg', ...(fb.speakVoiceHeader ? { 'X-Syok-Voice': fb.speakVoiceHeader } : {}) } });
  };
  const fake = { signedIn: () => fb.signed, isPaid: () => fb.paid, api, apiRaw, signInUrl: () => '/app/', ready: async () => {}, account: () => null };
  Object.defineProperty(window, 'SyokOpenWorldBridge', { get: () => fake, set: () => {}, configurable: true });
})();`;

const outside = [];
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const text = (page, sel) => page.locator(sel).innerText();
const calls = (page) => page.evaluate(() => window.__fb.calls.map((c) => `${c.method} ${c.path}`));
const clear = (page) => page.evaluate(() => { window.__fb.calls.length = 0; });
const set = (page, patch) => page.evaluate((p) => Object.assign(window.__fb, p), patch);
const toggle = async (page) => { await page.click("#sound-make-on"); await page.click("#sound-make-on"); };      // off and on again: redraws the section with the current account state

const steps = [
  { name: "Make sound is on the page, the unverified list is shown, the Sound switch is off by default, and signed out the button is off with the reason", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("sound-panel").dataset.shots === "3");
    await page.click("#shoot-add-person");
    await page.click("#sound-add-dialogue");
    await page.fill("#sound-snd-1-text", "We should leave now");
    await page.fill("#sound-snd-1-t", "0.5");
    await page.click("#sound-save");
    assert.match(await text(page, "#sound-make"), /Not verified by anyone yet.*How the voices sound.*real free limits.*commercial film/s);
    assert.equal(await page.isChecked("#sound-make-on"), false);
    assert.equal(await page.isDisabled("#sound-make-btn"), true);
    assert.match(await text(page, "#sound-make-gate"), /sign in to Syok AI/i);
    assert.equal(await page.getAttribute("#sound-panel", "data-make"), "off");
  } },
  { name: "signed in but the plan does not allow words: still off; allowed but the switch is off: off with that reason; switch on: Make sound is on", async run({ page, assert }) {
    await set(page, { signed: true, paid: false });
    await toggle(page);
    assert.match(await text(page, "#sound-make-gate"), /plan that allows words/);
    assert.equal(await page.isDisabled("#sound-make-btn"), true);
    await set(page, { paid: true });
    await page.click("#sound-make-on"); await page.click("#sound-make-on");   // on, then off again: redrawn with the plan now allowed
    assert.match(await text(page, "#sound-make-gate"), /Switch Sound on for this shot/);
    assert.equal(await page.isDisabled("#sound-make-btn"), true);
    await page.click("#sound-make-on");                       // on
    assert.equal(await page.getAttribute("#sound-panel", "data-make"), "available");
    assert.equal(await page.isEnabled("#sound-make-btn"), true);
    assert.deepEqual(await calls(page), [], "switching things on and off sends nothing");
  } },
  { name: "an unsaved change turns Make sound off (it works from the saved cues)", async run({ page, assert }) {
    await page.fill("#sound-snd-1-text", "We should leave now please");
    assert.match(await text(page, "#sound-make-gate"), /Save the cues first/);
    assert.equal(await page.isDisabled("#sound-make-btn"), true);
    await page.click("#sound-revert");
    assert.equal(await page.isEnabled("#sound-make-btn"), true);
  } },
  { name: "Make sound shows the estimate and a Confirm button and sends NOTHING; Cancel sends nothing and hides it", async run({ page, assert }) {
    await clear(page);
    await page.click("#sound-make-btn");
    await page.waitForSelector("#sound-make-estimate:not([hidden])");
    const est = await text(page, "#sound-make-estimate");
    assert.match(est, /1 spoken line, 19 characters, about 1\.6 s of speech \(an estimate; the real length is measured from the audio\)/);
    assert.match(est, /Money charged by this page: 0/);
    assert.match(est, /Nothing is sent until you confirm.*card payment/s);
    assert.match(est, /Cloudflare MeloTTS/);
    assert.deepEqual(await calls(page), []);
    await page.click("#sound-make-cancel");
    assert.equal(await page.isHidden("#sound-make-estimate"), true);
    assert.deepEqual(await calls(page), []);
  } },
  { name: "Confirm: one account check then one speak request; the length shown is MEASURED from the decoded MP3 (about 0.9 s, not the 1.6 s estimate); audio is playable but nothing plays by itself", async run({ page, assert }) {
    await page.click("#sound-make-btn");
    await page.waitForSelector("#sound-make-estimate:not([hidden])");
    await page.click("#sound-make-confirm");
    await page.waitForSelector("#sound-made-snd-1 audio");
    assert.deepEqual(await calls(page), ["GET /v1/aws", "POST /v1/voice/speak"]);
    const body = JSON.parse(await page.evaluate(() => window.__fb.calls[1].body));
    assert.deepEqual(body, { text: "We should leave now", lang: "en" });
    assert.equal(await page.getAttribute("#sound-made-snd-1", "data-source"), "measured");
    const secs = Number(await page.getAttribute("#sound-made-snd-1", "data-seconds"));
    assert.ok(Math.abs(secs - 0.9) < 0.15, `measured ${secs} s should be about 0.9 s`);
    assert.match(await text(page, "#sound-made-snd-1"), /measured from the audio \(the estimate was 1\.6 s\), from 0\.5 s to 1\.\d+ s/);
    assert.match(await page.getAttribute("#sound-made-snd-1 audio", "src"), /^blob:/);
    assert.equal(await page.evaluate(() => { const a = document.querySelector("#sound-made-snd-1 audio"); return a.paused && !a.autoplay; }), true);
    assert.match(await text(page, "#sound-status"), /Made 1 spoken line.*quality is not verified.*this tab only/);
    assert.match(await text(page, "#sound-make-results"), /lives in this tab only.*not saved in the world file/s);
  } },
  { name: "nothing is saved: the world file and the browser storage hold no audio after Save", async run({ page, assert }) {
    await page.click("#save");
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify(Object.keys(sessionStorage)) + JSON.stringify(sessionStorage));
    assert.ok(!/blob:|data:audio|ID3|audio\/mpeg/.test(stored), "no audio or blob address in storage");
    // updated: the page now has one browser database, the Library's own files (site/editor/clipstore.js); it must be the only one and hold nothing
    const kept = await page.evaluate(async () => {
      const names = (await indexedDB.databases()).map((d) => d.name).filter((n) => n !== "syok-open-world-clips");
      const files = await new Promise((resolve, reject) => { const r = indexedDB.open("syok-open-world-clips", 1); r.onerror = () => reject(r.error); r.onsuccess = () => { const q = r.result.transaction("data").objectStore("data").count(); q.onsuccess = () => { resolve(q.result); r.result.close(); }; }; });
      return { names, files };
    });
    assert.deepEqual(kept, { names: [], files: 0 }, "no other IndexedDB database, and no file in the Library's");
  } },
  { name: "editing the words after the estimate was shown drops it (the old confirmation cannot be used); changing the words marks the made line out of date", async run({ page, assert }) {
    await page.click("#sound-make-btn");
    await page.waitForSelector("#sound-make-estimate:not([hidden])");
    await page.fill("#sound-snd-1-text", "We should leave right now");
    assert.equal(await page.isHidden("#sound-make-estimate"), true);
    await page.click("#sound-save");
    assert.match(await text(page, "#sound-made-snd-1"), /the words changed since: make it again/);
    await page.click("#sound-make-discard");
    assert.equal(await page.locator("#sound-made-snd-1").count(), 0);
  } },
  { name: "Amazon Polly switched on in the account: MeloTTS is NOT called; the status names the AWS charge risk", async run({ page, assert }) {
    await set(page, { aws: { connected: true, use: { speak: true } } }); await clear(page);
    await page.click("#sound-make-btn"); await page.click("#sound-make-confirm");
    await page.waitForFunction(() => /AWS may charge/.test(document.getElementById("sound-status").textContent));
    assert.deepEqual(await calls(page), ["GET /v1/aws"]);
    assert.equal(await page.locator("#sound-make-results audio").count(), 0);
  } },
  { name: "a payment answer (402) stops the run at the first line and says so; nothing is retried", async run({ page, assert }) {
    await set(page, { aws: { connected: false, use: { speak: false } }, speakStatus: 402 }); await clear(page);
    await page.click("#sound-make-btn"); await page.click("#sound-make-confirm");
    await page.waitForFunction(() => /payment or says there is no credit/.test(document.getElementById("sound-status").textContent));
    assert.deepEqual(await calls(page), ["GET /v1/aws", "POST /v1/voice/speak"]);
    assert.equal(await page.locator("#sound-make-results audio").count(), 0);
    await set(page, { speakStatus: 200, speakVoiceHeader: "Amazon Polly Joanna" }); await clear(page);
    await page.click("#sound-make-btn"); await page.click("#sound-make-confirm");
    await page.waitForFunction(() => /came from Amazon Polly/.test(document.getElementById("sound-status").textContent));
    await set(page, { speakVoiceHeader: "" });
  } },
  { name: "Fish free route: no saved key stops it before sending; with a key it uses only the free model; the length is measured too", async run({ page, assert }) {
    await page.selectOption("#sound-make-route", "fish");
    assert.equal(await page.isDisabled("#sound-make-lang"), true);
    await set(page, { fish: { hasKey: false, models: ["s2.1-pro-free"] } }); await clear(page);
    await page.click("#sound-make-btn"); await page.click("#sound-make-confirm");
    await page.waitForFunction(() => /no Fish Audio key is saved/.test(document.getElementById("sound-status").textContent));
    assert.deepEqual(await calls(page), ["GET /v1/fish/status"]);
    await set(page, { fish: { hasKey: true, models: ["s2.1-pro-free"] } }); await clear(page);
    await page.click("#sound-make-btn"); await page.click("#sound-make-confirm");
    await page.waitForSelector("#sound-made-snd-1 audio");
    assert.deepEqual(await calls(page), ["GET /v1/fish/status", "POST /v1/fish/speak"]);
    assert.deepEqual(JSON.parse(await page.evaluate(() => window.__fb.calls[1].body)), { text: "We should leave right now", model: "s2.1-pro-free", format: "mp3" });
    assert.equal(await page.getAttribute("#sound-made-snd-1", "data-source"), "measured");
  } },
  { name: "music and ambience cues are never sent: they are listed as not sent with their reason; at 390 px wide the page does not scroll sideways; no outside request was made", async run({ page, assert }) {
    await page.click("#sound-add-music"); await page.click("#sound-add-ambience"); await page.click("#sound-save");
    await clear(page);
    await page.click("#sound-make-btn");
    await page.waitForSelector("#sound-make-estimate:not([hidden])");
    const est = await text(page, "#sound-make-estimate");
    assert.match(est, /2 cues will NOT be sent/); assert.match(est, /Music has no free route/); assert.match(est, /Ambience has no route at all/);
    assert.deepEqual(await calls(page), []);
    await page.click("#sound-make-cancel");
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no sideways scroll at 390 px");
    assert.deepEqual(outside, []);
  } },
];

const r = await runPage(steps, { beforeGoto, initScript, screenshot: "soundgen.png" });
process.exit(r.ok ? 0 : 1);
