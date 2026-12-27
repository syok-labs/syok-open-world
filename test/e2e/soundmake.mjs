// e2e for "Sound for this film" (headless Chrome, real Web Audio, no network). The bridge is a FAKE inside the page that answers a speak request with a
// real WAV tone made here (2000 Hz, 0.9 s), so no router, engine or outside host is ever touched.
// Proves: nothing is sent before estimate + tick + Confirm; spoken lines become clips on the Voice layer at their times with the measured length; a line
// that fails is reported and retried alone; nothing is sent twice; ambience and footsteps are not silent, land on the Sound effects layer and are identical
// for the same seed; the temp track is as long as the film; one Undo per group; the exported MP4 carries the sound at those times.
import fs from "node:fs";
import { main, goRoute } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { saveToStorage, memoryAdapter } from "../../src/storage.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { addCastOps, addWaypointOps } from "../../src/editor/shoot-panel.mjs";
import { wavBytes } from "../../src/soundmake.mjs";

const apply = (w, ops) => applyOperations(w, ops, { internal: true });
let world = createWorld("sounds");
for (let i = 0; i < 2; i++) world = apply(world, addCastOps(world, "person").ops);
for (const p of [[0, 0], [7, 0]]) world = apply(world, addWaypointOps(world, "person-1", p));
world = apply(world, [{ op: "set_sound", items: [
  { id: "snd-1", kind: "sound_dialogue", cast: "person-1", text: "We should leave now.", t: 1 },
  { id: "snd-2", kind: "sound_dialogue", cast: "person-2", text: "Wait for me.", t: 3 },
  { id: "snd-3", kind: "sound_dialogue", cast: "person-1", text: "Then hurry.", t: 5 },
] }]);
world.layers.build.items.push({ id: "pond-1", kind: "pond", label: "hand_made", position: [-30, 0, 20], params: { radius: 20 } }, { id: "road-1", kind: "road", label: "hand_made", position: [0, 0, 8], params: { length: 60, width: 6 } });
world.sky = { hour: 15, weather: "rain", amount: 1 };
world.layers.shoot.duration = 8;

const tone = Float32Array.from({ length: 43200 }, (_, i) => 0.6 * Math.sin((2 * Math.PI * 2000 * i) / 48000));
const WAV_B64 = Buffer.from(wavBytes(tone)).toString("base64");
const initScript = `(() => {
  const bytes = () => Uint8Array.from(atob(${JSON.stringify(WAV_B64)}), (c) => c.charCodeAt(0));
  const fb = window.__fb = { signed: false, failText: "", calls: [] };
  const api = async (path, init = {}) => { fb.calls.push((init.method || "GET") + " " + path); if (path === "/v1/aws") return { connected: false, use: { speak: false } }; throw Object.assign(new Error("unexpected " + path), { status: 404 }); };
  const apiRaw = async (path, init = {}) => {
    const body = JSON.parse(init.body); fb.calls.push("POST " + path + " " + body.lang + " " + body.text);
    if (fb.failText && body.text === fb.failText) return new Response("{}", { status: 500 });
    return new Response(bytes(), { status: 200, headers: { "Content-Type": "audio/wav" } });
  };
  const fake = { signedIn: () => fb.signed, isPaid: () => true, api, apiRaw, signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
})();`;

const outside = [];
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const film = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("syok-open-world:film-editor:film")));
const on = async (page, prefix) => (await film(page)).items.filter((i) => (i.made ?? "").startsWith(prefix)).sort((a, b) => a.start - b.start || a.track.localeCompare(b.track));
const calls = (page) => page.evaluate(() => window.__fb.calls);
const clear = (page) => page.evaluate(() => { window.__fb.calls.length = 0; });
const idle = (page) => page.waitForFunction(() => document.getElementById("sf-panel").dataset.busy === "false");
const status = (page) => page.locator("#sf-status").innerText();
const confirm = async (page) => { await page.waitForSelector("#sf-voices-estimate"); await page.check("#sf-voices-tick"); await page.click("#sf-voices-confirm"); await idle(page); };
// in the page: loudness (RMS) and the strength of the 2000 Hz test voice in short windows of an MP4
const measure = async (page, times) => {
  const [d] = await Promise.all([page.waitForEvent("download", { timeout: 200000 }), page.click("#fe-export")]);
  const bytes = [...fs.readFileSync(await d.path())];
  return page.evaluate(async ([bytes, times]) => {
    const sound = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(new Uint8Array(bytes).buffer), d = sound.getChannelData(0);
    return { seconds: sound.duration, at: times.map(([from, long]) => { let s = 0, c = 0, q = 0; const a = Math.round(from * 48000), n = Math.round(long * 48000); for (let i = 0; i < n; i++) { const x = d[a + i] ?? 0, p = (2 * Math.PI * 2000 * i) / 48000; s += x * Math.sin(p); c += x * Math.cos(p); q += x * x; } return { voice: (2 * Math.hypot(s, c)) / n, rms: Math.sqrt(q / n) }; }) };
  }, [bytes, times]);
};

const steps = [
  { name: "open the scene, then the Film Editor's Sound for this film: three groups, free ones say so, no music engine can be used", async run({ page, assert }) {
    const store = memoryAdapter();
    await saveToStorage(store, "syok-open-world-project", world);
    await page.evaluate((text) => localStorage.setItem("syok-open-world:syok-open-world-project", text), store.get("syok-open-world-project"));
    await page.click("#load");
    await goRoute(page, "film-editor"); await page.waitForSelector("#route-film-editor[data-ready]");
    await page.click("#fe-sound");
    await page.waitForSelector("#sf-lines li");
    assert.equal(await page.locator("#sf-lines li").count(), 3);
    assert.match(await page.locator("#sf-effects-estimate").innerText(), /Free, made on this device/);
    assert.match(await page.locator("#sf-music-estimate").innerText(), /Free, made on this device: a temp track of 8 s/);
    assert.match(await page.locator("#sf-music").innerText(), /temp track is a simple placeholder/);   // updated: the engines that cannot be used are no longer listed
    assert.equal(await page.locator("#sf-music button:disabled, #sf-engines").count(), 0);
    const list = await page.locator("#sf-fx-list").innerText();
    for (const want of [/Rain, 0 to 8 s/, /Sea waves/, /City hum/, /Footsteps of Person 1, \d+ steps/]) assert.match(list, want);
  } },
  { name: "signed out: nothing is sent; signed in: Make voices only shows one estimate, Confirm needs the tick, Cancel sends nothing", async run({ page, assert }) {
    await page.click("#sf-voices-make"); await idle(page);
    assert.match(await status(page), /sign in to Syok AI/i);
    await page.evaluate(() => { window.__fb.signed = true; });
    await page.selectOption("#sf-voice-person-2", "melo-fr");
    await page.click("#sf-voices-make");
    await page.waitForSelector("#sf-voices-estimate");
    assert.match(await page.locator("#sf-voices-estimate").innerText(), /3 lines to send, \d+ characters.*Money charged by this page: 0.*card payment.*Not verified by anyone yet/s);
    assert.equal(await page.isDisabled("#sf-voices-confirm"), true);
    await page.click("#sf-voices-cancel");
    assert.deepEqual(await calls(page), []);
  } },
  { name: "Confirm: each line is sent once with its person's voice; the failed one is reported, the others are on the Voice layer at their times", async run({ page, assert }) {
    await page.evaluate(() => { window.__fb.failText = "Wait for me."; });
    await page.click("#sf-voices-make"); await confirm(page);
    assert.deepEqual((await calls(page)).filter((c) => c.startsWith("POST")), ["POST /v1/voice/speak en We should leave now.", "POST /v1/voice/speak fr Wait for me.", "POST /v1/voice/speak en Then hurry."]);
    assert.equal(await page.getAttribute("#sf-line-snd-2", "data-state"), "failed");
    assert.match(await page.locator("#sf-line-snd-2").innerText(), /did not give usable audio/);
    assert.deepEqual((await on(page, "voice:")).map((i) => [i.made, i.track, i.start, i.length]), [["voice:snd-1", "voice", 24, 21], ["voice:snd-3", "voice", 120, 21]]);
  } },
  { name: "Retry sends that line alone, after its own estimate; making voices again sends nothing; one Undo takes the retry back out", async run({ page, assert }) {
    await page.evaluate(() => { window.__fb.failText = ""; }); await clear(page);
    await page.click("#sf-retry-snd-2");
    await page.waitForSelector("#sf-voices-estimate");
    assert.match(await page.locator("#sf-voices-estimate").innerText(), /1 line to send/);
    assert.deepEqual(await calls(page), []);
    await confirm(page);
    assert.deepEqual(await calls(page), ["GET /v1/aws", "POST /v1/voice/speak fr Wait for me."]);
    assert.deepEqual((await on(page, "voice:")).map((i) => [i.made, i.start]), [["voice:snd-1", 24], ["voice:snd-2", 72], ["voice:snd-3", 120]]);
    await clear(page);
    await page.click("#sf-voices-make"); await idle(page);
    assert.match(await status(page), /Nothing was sent: they were made before/);
    assert.deepEqual(await calls(page), []);
    assert.equal((await on(page, "voice:")).length, 3);
    await page.click("#fe-undo");                     // the second placing
    await page.click("#fe-undo");                     // the retry
    assert.deepEqual((await on(page, "voice:")).map((i) => i.made), ["voice:snd-1", "voice:snd-3"]);
    await page.click("#fe-redo"); await page.click("#fe-redo");
    assert.equal((await on(page, "voice:")).length, 3);
    const titles = await page.evaluate(() => [...document.querySelectorAll("#fe-bin button")].map((b) => b.textContent).join("|"));
    assert.equal((titles.match(/Person [12]: /g) || []).length, 3, titles);
  } },
  { name: "every made sound is audible and the same for the same seed, different for another", async run({ page, assert }) {
    const r = await page.evaluate(async () => {
      const m = await import("./editor/src/soundmake.mjs"), { renderRecipe } = await import("./editor/soundmake-render.js");
      const out = {};
      const both = async (recipe) => { const a = await renderRecipe(recipe()), b = await renderRecipe(recipe()); return { same: a.every((v, i) => v === b[i]), rms: Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length), a }; };
      for (const kind of Object.keys(m.SOUNDS)) {
        const x = await both(() => m.soundRecipe(kind, { seconds: 3, seed: 5 })), y = await renderRecipe(m.soundRecipe(kind, { seconds: 3, seed: 6 }));
        out[kind] = { same: x.same, rms: x.rms, other: x.a.some((v, i) => v !== y[i]) };
      }
      for (const surface of m.SURFACES) { const x = await both(() => m.soundRecipe("footsteps", { seconds: 2, seed: 5, surface })); out[surface] = { same: x.same, rms: x.rms, other: true }; }
      const s = await both(() => m.scoreRecipe({ seconds: 6, seed: 5 })); out.score = { same: s.same, rms: s.rms, other: true };
      return out;
    });
    for (const [k, v] of Object.entries(r)) assert.ok(v.same && v.other && v.rms > 0.004, `${k} ${JSON.stringify(v)}`);
  } },
  { name: "Ambience from the scene: rain, sea, street and footsteps land on the Sound effects layers; one Undo takes all of them out", async run({ page, assert }) {
    await clear(page);
    await page.click("#sf-fx-make"); await idle(page);
    const made = await on(page, "fx:");
    assert.deepEqual(made.map((i) => i.made).sort(), ["fx:scene-city", "fx:scene-rain", "fx:scene-waves", "fx:steps-person-1"]);
    assert.ok(made.every((i) => i.track.startsWith("effects") && i.start === 0), JSON.stringify(made.map((i) => [i.track, i.start])));
    assert.equal(made.find((i) => i.made === "fx:scene-rain").length, 192);
    assert.match(await status(page), /nothing was sent/i);
    await page.click("#fe-undo");
    assert.equal((await on(page, "fx:")).length, 0);
    await page.click("#fe-redo");
    assert.equal((await on(page, "fx:")).length, 4);
    await page.selectOption("#sf-one-kind", "door"); await page.fill("#sf-one-at", "6.5"); await page.click("#sf-one-add"); await idle(page);
    assert.equal((await on(page, "fx:one-door"))[0].start, 156);
    assert.deepEqual(await calls(page), []);
  } },
  { name: "Make temp track: as long as the film, on the Music layer, faded, one Undo", async run({ page, assert }) {
    await page.selectOption("#sf-mode", "minor"); await page.click("#sf-music-make"); await idle(page);
    const [m] = await on(page, "music:");
    assert.deepEqual([m.track, m.start, m.length, m.fadeOut > 0, m.volume], ["music", 0, 192, true, 0.45]);
    assert.match(m.name, /^Temp track minor 80/);
    await page.click("#fe-undo"); assert.equal((await on(page, "music:")).length, 0);
    await page.click("#fe-redo"); assert.equal((await on(page, "music:")).length, 1);
  } },
  { name: "the exported MP4 carries each voice at its time, and ambience, footsteps and music can each be heard on their own", async run({ page, assert }) {
    const windows = [[1.1, 0.6], [3.1, 0.6], [5.1, 0.6], [2.2, 0.6], [4.2, 0.6], [6.3, 0.5]];
    const all = await measure(page, windows);
    assert.ok(Math.abs(all.seconds - 8) < 0.2, `${all.seconds} s`);
    for (const i of [0, 1, 2]) assert.ok(all.at[i].voice > 0.3, `voice at ${windows[i][0]}: ${JSON.stringify(all.at)}`);
    for (const i of [3, 4, 5]) assert.ok(all.at[i].voice < 0.1 && all.at[i].rms > 0.02, `no voice at ${windows[i][0]}: ${JSON.stringify(all.at)}`);
    await page.click("#fe-mute-voice"); await page.click("#fe-mute-music");
    const fx = await measure(page, windows);
    assert.ok(fx.at.every((w) => w.rms > 0.02 && w.voice < 0.1), `effects only: ${JSON.stringify(fx.at)}`);
    await page.click("#fe-mute-music");
    for (const t of (await film(page)).tracks.filter((x) => x.id.startsWith("effects"))) await page.click(`#fe-mute-${t.id}`);
    const mus = await measure(page, windows);
    assert.ok(mus.at.slice(0, 5).every((w) => w.rms > 0.01 && w.voice < 0.1), `music only: ${JSON.stringify(mus.at)}`);
    console.log(`     levels all ${JSON.stringify(all.at.map((w) => [+w.voice.toFixed(2), +w.rms.toFixed(2)]))}`);
  } },
  { name: "phone width: the panel fits with no sideways scroll; no outside request was made", async run({ page, assert }) {
    await page.screenshot({ path: "out/soundmake-1280.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("#sf-panel").scrollIntoViewIfNeeded();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390 && document.getElementById("sf-panel").scrollWidth <= document.getElementById("sf-panel").clientWidth));
    assert.deepEqual(outside, []);
  } },
];
main(steps, { initScript, beforeGoto, screenshot: "soundmake.png", timeout: 60000 });
