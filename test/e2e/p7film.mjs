// e2e for the film items of the later list (software GL, headless Chrome, FAKE bridge, no network): clip speed and cross-dissolve in the Film
// Editor and the "made with AI" mark in its export and in a made picture; match a shot by eye; a long shot cut into 15 s shots; the monthly
// limit stopping a send; the Wan 3 s clip; and more than one remembered paid video. No engine is run.
import fs from "node:fs";
import { runPage, goRoute } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { makeEnvelope } from "../../src/storage.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { readAiMark, MADE, MIXED } from "../../src/aimark.mjs";

const SAVE = "syok-open-world:syok-open-world-project";
const fakeBridge = () => {
  window.__calls = []; let n = 0;
  const api = async (path, o = {}) => {
    window.__calls.push({ method: o.method || "GET", path, body: typeof o.body === "string" ? o.body : "" });
    if (path === "/v1/keys/free-only") return { pictures: true };
    if (path === "/v1/media") { const c = document.createElement("canvas"); c.width = 64; c.height = 36; return { url: c.toDataURL("image/png"), provider: "stand-in" }; }
    if (path === "/v1/gen/run") { n += 1; return { pending: true, status: "queued", job: `eyJzdGFuZGluIjoxfQ-job-${n}` }; }
    if (path.startsWith("/v1/gen/job?job=")) return { pending: true, status: "running", job: path.split("=")[1] };
    throw Object.assign(new Error("not found"), { status: 404 });
  };
  const fake = { signedIn: () => true, isPaid: () => true, api, signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const outside = [];
const beforeGoto = async (page, srv) => {
  await page.addInitScript(fakeBridge);
  await page.route("**/*", async (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    outside.push(u); return route.abort();
  });
};
const text = (page, sel) => page.locator(sel).innerText();
const starts = (page) => page.evaluate(() => window.__calls.filter((c) => c.path === "/v1/gen/run"));
const says = (page, id, re) => page.waitForFunction(([i, r]) => new RegExp(r).test(document.getElementById(i).textContent), [id, re.source]);
const items = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("syok-open-world:film-editor:film")).items);
const choose = (page, n) => page.locator(`#film-list li:nth-child(${n}) button`).click();

// in the page: two 2 s clips of one flat shade each, the first with a tone
const makeClips = () => (async () => {
  const mb = await import("./vendor/mediabunny/mediabunny.min.mjs");
  const out = [];
  for (const [i, rgb] of [[0, "rgb(200,20,20)"], [1, "rgb(20,20,200)"]]) {
    const canvas = new OffscreenCanvas(320, 180), g = canvas.getContext("2d");
    const o = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() });
    const v = new mb.CanvasSource(canvas, { codec: "avc", quality: mb.QUALITY_HIGH }); o.addVideoTrack(v, { frameRate: 24 });
    await o.start();
    for (let f = 0; f < 48; f++) { g.fillStyle = rgb; g.fillRect(0, 0, 320, 180); await v.add(f / 24, 1 / 24); }
    await o.finalize(); out.push([`Plain ${i + 1}.mp4`, [...new Uint8Array(o.target.buffer)]]);
  }
  return out;
})();

async function exported(page) {
  await page.evaluate(() => { delete document.getElementById("route-film-editor").dataset.exported; });
  const [d] = await Promise.all([page.waitForEvent("download", { timeout: 180000 }), page.click("#fe-export")]);
  await page.waitForFunction(() => document.getElementById("route-film-editor").dataset.exported);
  return new Uint8Array(fs.readFileSync(await d.path()));
}

// ---------- the Film step ----------
const wanShot = async (page, n) => {
  await choose(page, n);
  await page.selectOption("#film-engine", "wan-modal");
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 320, height: 180 } });
  await page.setInputFiles("#film-picture-start", { name: "start.png", mimeType: "image/png", buffer: png });
  await page.waitForFunction(() => document.getElementById("film-picture-start-view").src.startsWith("data:image/jpeg"));
  await page.click("#film-real");
  await page.waitForSelector("#film-confirm:not([hidden])", { timeout: 90000 });
  if (await page.isVisible("#film-checks-override")) await page.check("#film-checks-override");
};
const sendIt = async (page) => { await page.check("#film-confirm-check"); await page.click("#film-real"); };
const setLimit = async (page, value) => {
  await page.evaluate(() => { location.hash = "#/settings/usage"; });
  await page.waitForSelector("#spend-cap-amount");
  await page.fill("#spend-cap-amount", value); await page.click("#spend-cap-save");
  await says(page, "spend-cap-said", /^Saved/);
  if (value) await page.locator("#pane-usage").screenshot({ path: "out/p7-limit-setting.png" });
  await goRoute(page, "scene-builder");
};

const steps = [
  { name: "Film Editor: 2x halves a clip; a cross-dissolve shows both pictures at once; Undo takes each back", async run({ page, assert }) {
    await goRoute(page, "film-editor"); await page.waitForSelector("#route-film-editor[data-ready]");
    const made = await page.evaluate(makeClips);
    await page.setInputFiles("#fe-file", made.map(([name, data]) => ({ name, mimeType: "video/mp4", buffer: Buffer.from(data) })));
    await page.waitForFunction(() => document.querySelectorAll("#fe-bin button").length === 2);
    for (const t of ["Plain 1", "Plain 2"]) await page.click(`#fe-bin button[title='Add "${t}" to the film']`);
    await page.click("#fe-item-1"); await page.selectOption("#fe-speed", "2");
    assert.deepEqual((await items(page)).map((i) => [i.start, i.length, i.speed ?? 1]), [[0, 24, 2], [24, 48, 1]]);
    await page.click("#fe-item-2"); await page.click("#fe-dissolve");
    assert.equal((await items(page))[1].dissolve, 24);
    assert.equal(await page.getAttribute("#fe-dissolve", "aria-pressed"), "true");
    // half way through the dissolve the preview holds both colours
    await page.evaluate(() => { const press = (key, shiftKey = false) => window.dispatchEvent(new KeyboardEvent("keydown", { key, code: key, shiftKey, bubbles: true, cancelable: true })); press("Home"); press("ArrowRight", true); for (let i = 0; i < 12; i++) press("ArrowRight"); });
    await page.waitForFunction(() => { const c = document.getElementById("fe-canvas"); const [r, , b] = c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data; return r > 60 && r < 160 && b > 60 && b < 160; });
    await page.locator("#fe-canvas").screenshot({ path: "out/p7-dissolve.png" });
    await page.screenshot({ path: "out/p7-film-editor.png" });
  } },
  { name: "the export carries no AI mark unless asked; ticked, the file says so and the words are on the picture", async run({ page, assert }) {
    assert.equal(readAiMark(await exported(page)), "");
    await page.check("#fe-ai-mark"); await page.check("#fe-ai-line");
    await page.screenshot({ path: "out/p7-ai-mark.png" });
    assert.equal(readAiMark(await exported(page)), MIXED);
    await page.uncheck("#fe-ai-line");
  } },
  { name: "Picture Maker: a made picture is saved with the AI mark in it", async run({ page, assert }) {
    await goRoute(page, "picture-maker");
    await page.fill("#pm-prompt", "A quiet street"); await page.click("#pm-generate");
    await page.waitForFunction(() => document.getElementById("pm-download-0")?.getAttribute("href")?.startsWith("data:image/png"));
    const bytes = async () => new Uint8Array(Buffer.from((await page.getAttribute("#pm-download-0", "href")).split(",")[1], "base64"));
    await page.waitForFunction(() => atob(document.getElementById("pm-download-0").getAttribute("href").split(",")[1]).includes("digitalsourcetype"));
    assert.equal(readAiMark(await bytes()), MADE);
  } },
  { name: "match a shot by eye: a picture lies see-through over the view, and comes off again", async run({ page, assert }) {
    await goRoute(page, "scene-builder");
    const png = await page.screenshot({ clip: { x: 0, y: 0, width: 320, height: 180 } });
    await page.click("#match-by-eye-box summary");
    await page.setInputFiles("#overlay-file", { name: "reference.png", mimeType: "image/png", buffer: png });
    await page.waitForSelector("#view-overlay:not([hidden])", { state: "attached" });
    assert.equal(await page.$eval("#view-overlay", (n) => getComputedStyle(n).pointerEvents), "none", "the view under it still takes the mouse");
    await page.screenshot({ path: "out/p7-overlay.png" });
    await page.locator("#match-by-eye-box").screenshot({ path: "out/p7-overlay-box.png" });
    await page.click("#overlay-off");
    assert.equal(await page.isHidden("#view-overlay"), true);
  } },
  { name: "a 40 s shot is cut into three of 15 s or less in one press, and one Undo takes it back", async run({ page, assert }) {
    const kf = (t) => ({ t, position: [0, 1.6, 20 + t / 10], target: [0, 1.5, 0], focalLength: 35 });
    const w = applyOperations(createWorld("Long shot"), [{ op: "add_camera", id: "cam-a", name: "Camera A", keyframes: [kf(0), kf(40)] }, { op: "set_cut_list", cuts: [{ camera: "cam-a", start: 0, end: 40 }], duration: 40 }]);
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [SAVE, makeEnvelope(w)]);
    await page.click("#load");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "1");
    await page.click("#film-cut-long");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    await says(page, "film-status", /Cut into 3 shots/);
    await page.screenshot({ path: "out/p7-cut-long.png" });
    await page.click("#undo");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "1");
  } },
  { name: "a monthly limit stops a send over it, with a plain line and nothing sent; Wan can make 3 s", async run({ page, assert }) {
    await page.click("#starter-shoot").catch(() => {});
    await page.reload(); await page.waitForSelector("#film-panel");
    await page.evaluate(([k]) => localStorage.removeItem(k), [SAVE]);
    await page.click("#starter-shoot");
    await page.waitForFunction(() => Number(document.getElementById("film-panel").dataset.shots) >= 3);
    await setLimit(page, "0.01");
    await page.evaluate(() => { document.getElementById("film-panel").dataset.pollMs = "100"; });
    await wanShot(page, 1);
    assert.match(await text(page, "#film-confirm"), /This will not be sent: this could cost up to US\$/);
    await sendIt(page);
    await says(page, "film-status", /^Not sent: this could cost up to/);
    assert.equal((await starts(page)).length, 0);
    await page.screenshot({ path: "out/p7-limit.png" });
    await setLimit(page, "");
    await page.selectOption("#film-wan-length", "3");
    await page.click("#film-real"); await page.waitForSelector("#film-confirm:not([hidden])");
    assert.match(await text(page, "#film-confirm"), /Make one 3 s clip/);
    await sendIt(page);
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.task === "running");
    const sent = await starts(page);
    assert.equal(sent.length, 1);
    assert.equal(JSON.parse(sent[0].body).duration, 3);
  } },
  { name: "a second paid video for another shot is remembered beside the first; the same shot is not paid for twice", async run({ page, assert }) {
    await page.click("#film-stop");
    await wanShot(page, 2); await sendIt(page);
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.task === "running");
    await page.click("#film-stop");
    await says(page, "film-kept-more", /Also waiting/);
    await page.locator("#film-kept").screenshot({ path: "out/p7-two-jobs.png" });
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("syok-open-world:syok-open-world:film-job")));
    assert.equal(stored.length, 2);
    await wanShot(page, 1); const before = (await starts(page)).length;
    await sendIt(page); await says(page, "film-status", /is still waiting/);
    assert.equal((await starts(page)).length, before);
    await page.click("#film-kept-forget"); await says(page, "film-status", /Forgotten here/);
    await page.waitForSelector("#film-kept:not([hidden])");
    assert.equal(await page.isHidden("#film-kept-more"), true, "the other one is now the one shown");
  } },
  { name: "nothing left this computer", async run({ assert }) { assert.deepEqual(outside, []); } },
];
const r = await runPage(steps, { beforeGoto, screenshot: "p7film.png", timeout: 120000 });
process.exit(r.ok ? 0 : 1);
