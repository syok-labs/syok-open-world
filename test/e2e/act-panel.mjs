// e2e for "What should this person do?" in a person's card (software GL in headless Chrome), with a FAKE bridge and no network. Proves: a
// sentence gives ready movements in one Undo step with no call at all; a movement chosen from the list starts at the preview time, can be moved
// and removed; "Describe a new movement" sends nothing without the tick, refuses in plain words (no engine yet, a refusal, the monthly limit),
// sends once, survives a reload in the middle, refuses a broken and a too long answer without touching the world, and then puts the movement in
// the world in one Undo step. The movement model was NOT run: its answer is made up (test/helpers/fake-motion.mjs).
import path from "node:path";
import { runPage, reveal, OUT } from "./page.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { createWorld } from "../../src/world.mjs";
import { worldToFragment } from "../../src/share.mjs";
import { addWaypointOps } from "../../src/editor/shoot-panel.mjs";
import { CAP_KEY } from "../../src/spendcap.mjs";
import { fakeMotion, turnAbout } from "../helpers/fake-motion.mjs";

let WORLD = applyOperations(createWorld("Doing things"), [{ op: "terrain_create", size: 33, cell: 1 },
  { op: "add_cast", id: "mei", kind: "person", name: "Mei", position: [16, 0, 16] }, { op: "add_cast", id: "tan", kind: "person", name: "Tan", position: [18, 0, 14] },
  { op: "add_camera", id: "cam", name: "Front", focalLength: 35, aspect: 16 / 9, keyframes: [{ t: 0, position: [16, 1.6, 22], target: [16, 0.9, 16], focalLength: 35 }] },
  { op: "set_cut_list", cuts: [{ camera: "cam", start: 0, end: 12 }], duration: 12 }], { internal: true });
for (const p of [[18, 14], [18, 17]]) WORLD = applyOperations(WORLD, addWaypointOps(WORLD, "tan", p), { internal: true });

const up = turnAbout([0, 0, 1], 80);
const ANSWER = JSON.parse(JSON.stringify(fakeMotion({ frames: 121, pose: (f) => ({ turns: f > 15 ? { shoulder_L: up, elbow_L: up, wrist_L: up } : {} }) })));
const JOB = "0123456789abcdef";
const fakeBridge = ({ answer, job }) => {
  const kept = (k, d) => sessionStorage.getItem(k) ?? d;   // how the stand-in router behaves, kept over a reload
  window.__set = (k, v) => sessionStorage.setItem(k, v);
  window.__calls = []; let polls = 0;
  const fail = (status, data) => Object.assign(new Error(data.message || data.error), { status, code: data.error, data });
  const api = async (p, o = {}) => {
    window.__calls.push({ method: o.method || "GET", path: p, body: typeof o.body === "string" ? JSON.parse(o.body) : null });
    if (p === "/v1/effects/keys") return { services: [{ provider: "modalh3", connected: kept("key", "yes") === "yes" }] };
    if (p === "/v1/effects/modal/motion") {
      const send = kept("send", "ok");
      if (send === "none") throw fail(404, { error: "Not found" });
      if (send === "old") throw fail(502, { error: "Your Modal app is an older one without movements. To update it, open Providers, GPU, Modal: press Remove beside Syok Swap (MiniMax H3), then press Connect Modal again." });
      if (send === "downloading") throw fail(409, { weights: "downloading", message: "The movement model files are not on your Modal account yet." });
      polls = 0; return { job, state: "queued" };
    }
    if (p === `/v1/effects/modal/motion/status/${job}`) { polls += 1; return { job, kind: "motion", swap: { state: kept("hold", "no") === "yes" || polls < 2 ? "queued" : polls < 3 ? "generating" : "done" } }; }
    if (p === `/v1/effects/modal/motion/result/${job}`) {
      const give = kept("result", "ok");
      return give === "broken" ? { ...answer, turn: answer.turn.slice(0, 400) } : give === "long" ? { ...answer, frames: 5000 } : answer;
    }
    if (/^\/v1\/(me|usage)/.test(p)) return {};
    throw fail(404, { error: "not found" });
  };
  const fake = { signedIn: () => true, isPaid: () => true, api, signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const outside = [];
const beforeGoto = async (page, srv) => {
  await page.addInitScript(fakeBridge, { answer: ANSWER, job: JOB });
  await page.route("**/*", async (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    outside.push(u); return route.abort();
  });
};

const paid = (page) => page.evaluate(() => window.__calls.filter((c) => c.method === "POST" && c.path === "/v1/effects/modal/motion"));
const set = (page, k, v) => page.evaluate(([a, b]) => window.__set(a, b), [k, v]);
const status = (page, re) => page.waitForFunction((r) => new RegExp(r).test(document.getElementById("act-status").textContent), re.source, { timeout: 20000 }).catch(async () => { throw new Error(`no ${re} in: ${await page.evaluate(() => document.getElementById("act-status").textContent + " [" + document.getElementById("act-box").dataset.state + "]")}`); });
const state = (page) => page.getAttribute("#act-box", "data-state");
const rows = (page) => page.evaluate(() => [...document.querySelectorAll("#act-list li.act-row")].map((li) => `${li.querySelector("input").value} ${li.querySelector("span").textContent}`));
const open = async (page, id) => { await reveal(page, "#shoot-add-person"); await page.click(`#shoot-select-${id}`); await reveal(page, "#act-sentence"); };
const unfold = (page, id) => page.evaluate((i) => { document.getElementById(i).open = true; }, id);
const scrub = async (page, t) => { await page.fill("#shoot-scrub", String(t)); };
const heads = (page, t) => page.waitForFunction((t) => JSON.parse(document.getElementById("shoot-panel").dataset.acting || "{}").t === t, t).then(() => page.evaluate(() => JSON.parse(document.getElementById("shoot-panel").dataset.acting).items));
const undo = async (page) => { await reveal(page, "#undo"); await page.click("#undo"); };
const shot = (page, name) => page.locator("#act-box").screenshot({ path: path.join(OUT, name) });
const force = (page, id) => page.evaluate((i) => { const b = document.getElementById(i); b.disabled = false; b.click(); }, id);
const press = async (page) => { await page.click("#act-make-go"); await page.waitForSelector("#act-tick-row:not([hidden])"); };
const send = async (page) => { await page.check("#act-tick"); await page.click("#act-make-go"); };

const result = await runPage([
  { name: "a sentence gives ready movements in one Undo step, with no call and no cost", async run({ page, assert }) {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForSelector("#shoot-scrub");
    await open(page, "mei");
    assert.deepEqual(await rows(page), []);
    await page.fill("#act-sentence", "sits down, waits, then waves");
    await page.click("#act-do");
    assert.match(await page.locator("#act-understood").innerText(), /I understood: Sit down at 0 s, Stand and breathe at 1\.3 s, no ready movement for .waves./);
    assert.deepEqual(await rows(page), ["0 s · Sit down", "1.3 s · Stand and breathe"]);
    assert.equal(await page.locator("#act-make-ai-0").innerText(), "Make “waves” with AI");
    assert.deepEqual(await page.evaluate(() => window.__calls.filter((c) => c.path.startsWith("/v1/effects"))), []);
    await shot(page, "act-panel-sentence.png");
    await undo(page);
    assert.deepEqual(await rows(page), []);
  } },
  { name: "a movement chosen from the list starts at the preview time, and can be moved and removed", async run({ page, assert }) {
    await scrub(page, 2);
    await unfold(page, "act-pick");
    assert.equal(await page.locator("#act-pick details[open]").count(), 0, "the groups start closed");
    await page.fill("#act-search", "sit");
    assert.equal(await page.locator("#act-pick-sit-down").isVisible(), true);
    assert.equal(await page.locator("#act-pick-dance").isVisible(), false);
    await shot(page, "act-panel-search.png");
    await page.click("#act-pick-sit-down");
    assert.deepEqual(await rows(page), ["2 s · Sit down"]);
    await page.fill("#act-search", "zzz");
    assert.equal(await page.locator("#act-none").isVisible(), true);
    await page.fill("#act-search", "");
    await page.fill("#act-at-0", "0.5"); await page.locator("#act-at-0").press("Tab");
    assert.deepEqual(await rows(page), ["0.5 s · Sit down"]);
    await scrub(page, 0.25); const stood = (await heads(page, 0.25)).mei;
    await scrub(page, 3); const sat = (await heads(page, 3)).mei;
    assert.ok(sat[1] < stood[1] - 0.25, `sitting: ${stood[1]} -> ${sat[1]}`);
    await page.click("#act-remove-0");
    assert.deepEqual(await rows(page), []);
    await unfold(page, "act-pick");
    await page.evaluate(() => { document.getElementById("act-pick").open = false; });
  } },
  { name: "a new movement: nothing is sent without the tick; no engine, no connection and the monthly limit are said plainly", async run({ page, assert }) {
    await scrub(page, 1);
    await page.fill("#act-sentence", "waves");
    await page.click("#act-do");
    await page.click("#act-make-ai-0");
    await page.waitForSelector("#act-tick-row:not([hidden])");
    assert.equal(await page.inputValue("#act-text-0"), "waves");
    assert.match(await page.locator("#act-estimate").innerText(), /have not been measured yet.*US\$0\.000206 a second/);
    await force(page, "act-make-go");
    assert.equal((await paid(page)).length, 0, "a press without the tick sends nothing");
    await page.waitForSelector("#act-tick-row:not([hidden])");
    await shot(page, "act-panel-estimate.png");
    for (const [how, re] of [["none", /not available on your Syok account yet/], ["old", /older one without movements.*Nothing was started/], ["downloading", /still downloading.*No movement was started/]]) {
      await set(page, "send", how);
      if (await page.locator("#act-tick-row").isHidden()) await press(page);
      await send(page); await status(page, re);
      assert.equal(await state(page), "idle", how);
    }
    await set(page, "send", "ok"); await set(page, "key", "no");
    await page.click("#act-make-go"); await status(page, /Modal app is not connected/);
    await set(page, "key", "yes");
    await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ v: 1, cap: 0, month: new Date().toISOString().slice(0, 7), spent: 0 })), CAP_KEY);
    const before = (await paid(page)).length;
    await press(page); await send(page); await status(page, /monthly limit is used up/);
    assert.equal((await paid(page)).length, before, "over the limit nothing is sent");
    await page.evaluate((k) => localStorage.removeItem(k), CAP_KEY);
    await page.fill("#act-text-0", "!!"); await page.click("#act-make-go"); await status(page, /needs some words/);
  } },
  { name: "one press sends once; a reload in the middle keeps the run, and nothing is sent again", async run({ page, assert, url }) {
    await page.fill("#act-text-0", "a person waves happily");
    await page.click("#act-add-sentence"); await page.fill("#act-text-1", "bows"); await page.fill("#act-seconds-1", "3");
    await set(page, "hold", "yes");
    await page.evaluate(() => { document.getElementById("act-box").dataset.pollMs = "100"; });
    await press(page);
    const before = (await paid(page)).length;
    await send(page);
    await status(page, /Waiting for a graphics card/);
    const sends = (await paid(page)).slice(before);
    assert.equal(sends.length, 1);
    assert.deepEqual(sends[0].body, { segments: [{ text: "a person waves happily", seconds: 4 }, { text: "bows", seconds: 3 }], heading: 0 });
    assert.equal(await page.locator("#act-make-go").isDisabled(), true);
    await shot(page, "act-panel-waiting.png");
    await page.click("#act-stop"); await status(page, /Stopped waiting/);
    // the page is left and opened again with the same world
    await page.goto("about:blank");
    await page.goto(url + worldToFragment(WORLD));
    await page.waitForSelector("#shoot-scrub");
    await open(page, "mei");
    await status(page, /is not in your world yet\. Press Check again/);
    assert.equal(await state(page), "waiting");
    assert.equal((await paid(page)).length, 0, "nothing is sent by itself");
    assert.equal(await page.evaluate(() => window.__calls.filter((c) => c.path.includes("/motion/")).length), 0, "nothing is asked until the press");
  } },
  { name: "a broken and a too long answer add nothing; then the good one is added in one Undo step", async run({ page, assert }) {
    await set(page, "hold", "no"); await set(page, "result", "broken");
    await page.evaluate(() => { document.getElementById("act-box").dataset.pollMs = "100"; });
    await page.click("#act-again");
    await status(page, /cannot read: the turns are the wrong size\. Press Check again/);
    assert.deepEqual(await rows(page), []);
    await set(page, "result", "long"); await page.click("#act-again");
    await status(page, /longer than 30 seconds/);
    assert.deepEqual(await rows(page), []);
    await set(page, "result", "ok"); await page.click("#act-again");
    await status(page, /Mei now does .a person waves happily, then bows. from 1 s/);
    assert.deepEqual(await rows(page), ["1 s · a person waves happily, then bows"]);
    assert.equal(await state(page), "idle");
    assert.equal(await page.locator('[id^="act-mine-"]').count(), 1);
    await scrub(page, 2.5);
    await page.waitForTimeout(800);
    await page.locator("#viewport canvas").screenshot({ path: path.join(OUT, "act-panel-view.png") });
    await unfold(page, "act-pick");
    await shot(page, "act-panel-made.png");
    await undo(page);
    assert.deepEqual(await rows(page), []);
    assert.equal(await page.locator('[id^="act-mine-"]').count(), 0, "one Undo takes the movement out too");
  } },
  { name: "along the walking path: the path is sent, and the movement takes its place", async run({ page, assert }) {
    await open(page, "tan");
    await unfold(page, "act-make");
    assert.equal(await page.locator("#act-along-row").isVisible(), true);
    await page.evaluate(() => { document.getElementById("act-box").dataset.pollMs = "100"; });
    await page.fill("#act-text-0", "walks while waving");
    await page.check("#act-along");
    await press(page); await send(page);
    await status(page, /Tan now does .walks while waving. from 0 s/);
    const body = (await paid(page)).at(-1).body;
    assert.equal(body.path.length, 2); assert.deepEqual(body.path[0], [0, 0, 0]); assert.ok(Math.abs(body.path[1][1]) < 0.01 && body.path[1][2] > 3, JSON.stringify(body.path));
    assert.match(await page.locator("#shoot-route-info").innerText(), /has no route/);
    await undo(page);
    assert.match(await page.locator("#shoot-route-info").innerText(), /walks 2 waypoints/, "one Undo gives the path back");
  } },
  { name: "at 390 pixels wide nothing runs off the side", async run({ page, assert }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "mei");
    await page.fill("#act-sentence", "sits down, waits, then waves");
    await page.click("#act-do");
    await unfold(page, "act-make"); await unfold(page, "act-pick"); await unfold(page, "act-group-sit");
    const wide = await page.evaluate(() => { const b = document.getElementById("act-box"); return { over: b.scrollWidth - b.clientWidth, page: document.documentElement.scrollWidth - innerWidth }; });
    assert.ok(wide.over <= 1 && wide.page <= 0, JSON.stringify(wide));
    await shot(page, "act-panel-390.png");
    await page.screenshot({ path: path.join(OUT, "act-panel-390-page.png") });
  } },
  { name: "every control has a sentence of 3 to 20 words, and nothing left the site", async run({ page, assert }) {
    const bad = await page.evaluate(() => [...document.querySelectorAll("#act-box button, #act-box input, #act-box summary")].filter((n) => { const t = (n.dataset.tip || "").trim().split(/\s+/); return t.length < 3 || t.length > 20; }).map((n) => n.id || n.textContent));
    assert.deepEqual(bad, []);
    assert.deepEqual(outside, []);
  } },
], { path: worldToFragment(WORLD), screenshot: "act-panel.png", timeout: 25000, beforeGoto,
  expectedFailures: [] });

process.exit(result.ok ? 0 : 1);
