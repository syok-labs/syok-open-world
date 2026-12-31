// e2e for "MiniMax H3 on your own Modal account", with a FAKE bridge and no network. Proves: without the Modal app a plain sentence is shown and
// nothing is sent; without the licence tick nothing is sent; with both ticks one press sends exactly one multipart upload; "model files still
// downloading" is shown and a second press is allowed; the job is polled, copied into storage and lands in the Library; a copy that fails can be
// tried again without a second paid send; a "not available where you are" answer is one sentence and nothing more is sent. No engine was run.
import { runPage } from "./page.mjs";

const CLIP = Buffer.from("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", "base64");   // a tiny stand-in video: five seconds of one colour
const SAVED_URL = "https://me.stand-in.workers.dev/m/standin1.mp4", JOB = "0123456789abcdef";

const fakeBridge = ({ saved, job }) => {
  window.__calls = []; window.__key = false; window.__film = "ok"; window.__save = "ok"; window.__speeds = null; window.__sparse = true; let polls = 0;
  const fail = (status, data) => Object.assign(new Error(data.message || data.error), { status, code: data.error, data });
  const api = async (path, o = {}) => {
    const call = { method: o.method || "GET", path };
    if (o.body instanceof Blob) {
      const form = await new Response(o.body, { headers: o.headers }).formData();
      call.fields = [...form.keys()];
      call.values = Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : `${v.name} ${v.type} ${v.size > 0}`]));
    }
    window.__calls.push(call);
    if (path === "/v1/effects/keys") return { services: [{ provider: "modalh3", connected: window.__key }] };
    if (path === "/v1/effects/modal/h3/film") {
      if (window.__film === "downloading") throw fail(409, { error: "The film clip model files are not on your Modal account yet.", message: "The film clip model files are not on your Modal account yet.", weights: "downloading" });
      if (window.__film === "territory") throw fail(451, { error: "territory", message: "MiniMax H3 is not available where you are (US, EU, UK, South Korea)." });
      polls = 0; return { job, state: "queued", estimate: { approx: true } };
    }
    if (path === `/v1/effects/modal/h3/status/${job}`) return { job, kind: "film", model: "fl2va", swap: { state: ++polls < 2 ? "queued" : polls < 3 ? "generating" : "done" }, check: { state: "idle" }, ...(window.__speeds && polls >= 3 ? { speeds: window.__speeds, sparse_ran: window.__sparse } : {}) };
    if (path === `/v1/effects/modal/h3/save/${job}`) {
      if (window.__save === "no-storage") throw fail(503, { error: "r2_off", message: "Your Cloudflare R2 isn't connected yet." });
      return { file: { url: saved, name: `syok-h3-film-${job}.mp4` } };
    }
    throw fail(404, { error: "not found" });
  };
  const fake = { signedIn: () => true, isPaid: () => true, api, signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const outside = [], downloads = [];
const beforeGoto = async (page, srv) => {
  await page.addInitScript(fakeBridge, { saved: SAVED_URL, job: JOB });
  await page.route("**/*", async (route) => {
    const rq = route.request(), u = rq.url();
    if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    if (u === SAVED_URL) { downloads.push({ method: rq.method(), headers: rq.headers() }); return route.fulfill({ status: 200, contentType: "video/mp4", body: CLIP, headers: { "access-control-allow-origin": "*" } }); }
    outside.push(u); return route.abort();
  });
};
const text = (page, sel) => page.locator(sel).innerText();
const calls = (page, part) => page.evaluate((p) => window.__calls.filter((c) => c.path.includes(p)), part);
const writes = (page) => page.evaluate(() => window.__calls.filter((c) => c.method !== "GET").length);
const force = (page) => page.evaluate(() => { const b = document.getElementById("film-real"); b.disabled = false; b.click(); });
const taskIs = (page, s) => page.waitForFunction((v) => document.getElementById("film-panel").dataset.task === v, s);
const says = (page, re) => page.waitForFunction((r) => new RegExp(r).test(document.getElementById("film-status").textContent), re.source);
const library = (page) => page.evaluate(() => Object.values(localStorage).join(""));
const pick = async (page, n) => { await page.locator(`#film-list li:nth-child(${n}) button`).click(); await page.selectOption("#film-engine", "h3-modal"); };
const attach = async (page, which) => {
  const png = await page.screenshot({ clip: { x: which === "end" ? 40 : 0, y: 0, width: 320, height: 180 } });
  await page.setInputFiles(`#film-picture-${which}`, { name: `${which}.png`, mimeType: "image/png", buffer: png });
  await page.waitForFunction((w) => document.getElementById(`film-picture-${w}-view`).src.startsWith("data:image/jpeg"), which);
};
const review = async (page) => {
  await page.click("#film-real");
  await page.waitForSelector("#film-confirm:not([hidden])");
  if (await page.isVisible("#film-checks-override")) await page.check("#film-checks-override");
};
const send = async (page) => { await page.check("#film-confirm-check"); await page.click("#film-real"); };

const steps = [
  { name: "the engine is listed with its licence tick, unticked, and the tick is not there for another engine", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    await page.evaluate(() => { document.getElementById("film-panel").dataset.pollMs = "100"; });
    assert.equal(await page.inputValue("#film-engine"), "h3-modal");   // updated: a new shot gets this engine
    await page.selectOption("#film-engine", "h3-fal");
    assert.equal(await page.isHidden("#film-h3-territory"), true);
    await pick(page, 1);
    assert.equal(await page.isChecked("#film-h3-territory"), false);
    assert.match(await text(page, "#film-h3-terms"), /licence does not cover the US, the EU, the UK and South Korea.*checks the visitor's country[\s\S]*I am outside the US, EU, UK and South Korea/);
    assert.ok((await page.getAttribute("#film-h3-territory", "data-tip")).split(" ").length >= 3);
    assert.equal(await page.inputValue("#film-h3-resolution"), "480p");
    assert.deepEqual(await page.$$eval("#film-h3-resolution option", (o) => o.map((x) => x.value)), ["480p", "576p", "736p", "768p", "1080p"]);
  } },
  { name: "the Modal app is not connected: a plain sentence says where, and nothing is sent", async run({ page, assert }) {
    await page.click("#film-real");
    await says(page, /Connect your "Syok Swap H3" Modal app first/);
    assert.match(await text(page, "#film-h3-key"), /Syok Swap, MiniMax H3/);
    await force(page);
    assert.equal(await writes(page), 0);
  } },
  { name: "connected but no licence tick: nothing is sent", async run({ page, assert }) {
    await page.evaluate(() => { window.__key = true; });
    await attach(page, "start");
    await page.fill("#film-prompt", "The street wakes up."); await page.dispatchEvent("#film-prompt", "change");
    await page.click("#film-real");
    await says(page, /Tick "I am outside the US, EU, UK and South Korea" first/);
    assert.equal(await page.isHidden("#film-confirm"), true);
    await force(page);
    assert.equal(await writes(page), 0);
  } },
  { name: "model files still downloading: the message is shown, the press is not counted, and it can be pressed again", async run({ page, assert }) {
    await page.check("#film-h3-territory");
    await review(page);
    const t = await text(page, "#film-confirm-text");   // updated: the cost words now name the one measured run
    for (const re of [/MiniMax H3 on your own Modal account/, /one run is the only guide/, /L40S/, /Words sent: The street wakes up\./]) assert.match(t, re);
    await force(page);
    await says(page, /Confirm the send first/);
    assert.equal(await writes(page), 0, "nothing before the spend tick");
    await page.evaluate(() => { window.__film = "downloading"; });
    await send(page);
    await says(page, /model files are not on your Modal account yet.*no graphics card is charged.*Press Make it real again later/);
    assert.equal((await calls(page, "/h3/film")).length, 1);
    assert.equal(await page.getAttribute("#film-panel", "data-sends"), "0");
    await review(page);
    assert.equal(await page.isChecked("#film-confirm-check"), false);
  } },
  { name: "one press sends one multipart upload; the job is polled, copied into storage and kept in the Library", async run({ page, assert }) {
    await page.evaluate(() => { window.__film = "ok"; });
    await send(page);
    await force(page);
    await taskIs(page, "done");
    await says(page, /It is in your Library/);
    const film = await calls(page, "/h3/film");
    assert.equal(film.length, 2);
    assert.deepEqual(film[1].fields, ["start", "prompt", "territory", "resolution", "length"]);
    assert.deepEqual(film[1].values, { start: "start.jpg image/jpeg true", prompt: "The street wakes up.", territory: "yes", resolution: "480p", length: "5" });
    assert.equal((await calls(page, "/h3/status/")).length, 3);
    assert.equal((await calls(page, "/h3/save/")).length, 1);
    assert.equal(downloads.length, 1); assert.equal(downloads[0].method, "GET"); assert.equal(downloads[0].headers.referer, undefined); assert.equal(downloads[0].headers.cookie, undefined);
    assert.match(await text(page, "#film-result"), /Finished MiniMax H3 clip from your Modal account/);
    assert.equal(await page.getAttribute("#film-h3-link", "href"), SAVED_URL);
    assert.match(await library(page), /: finished video/);
  } },
  { name: "a finished video that cannot be copied to storage waits: Check again brings it in without a second paid send", async run({ page, assert }) {
    await page.evaluate(() => { window.__save = "no-storage"; });
    await pick(page, 2);
    await attach(page, "start"); await attach(page, "end");
    await review(page);
    await send(page);
    await says(page, /could not bring it in: Your Cloudflare R2 isn't connected yet\..*Press Check again/);
    assert.equal(await page.isHidden("#film-h3-link"), true);
    const before = (await calls(page, "/h3/film")).length;
    assert.deepEqual((await calls(page, "/h3/film"))[before - 1].fields, ["start", "end", "prompt", "territory", "resolution", "length"]);
    await page.evaluate(() => { window.__save = "ok"; });
    await page.getByRole("button", { name: "Check again" }).click();
    await says(page, /It is in your Library/);
    assert.equal((await calls(page, "/h3/film")).length, before);
  } },
  { name: "speed test: held at 5 s and 480p, one send with recipe=compare, one plain line under the clip and in Activity, then back to Usual", async run({ page, assert }) {
    await pick(page, 1);
    assert.equal(await page.inputValue("#film-recipe"), "");
    assert.deepEqual(await page.$$eval("#film-recipe option", (o) => o.map((x) => x.textContent)), ["Usual", "Speed test: the same shot three ways in one clip"]);
    const words = (await page.getAttribute("#film-recipe", "data-tip")).split(" ").length;
    assert.ok(words >= 3 && words <= 20);
    await page.selectOption("#film-h3-resolution", "1080p");
    await page.selectOption("#film-recipe", "compare");
    assert.equal(await page.inputValue("#film-h3-resolution"), "480p");
    assert.equal(await page.isDisabled("#film-h3-resolution"), true);
    assert.match(await text(page, "#film-recipe-note"), /always 5 seconds at 480p/);
    assert.match(await text(page, "#film-estimate"), /up to about US\$0\.40 and about 3 to 5 minutes: a guess, not measured/);
    await page.selectOption("#film-recipe", "");
    assert.equal(await page.inputValue("#film-h3-resolution"), "1080p");   // the person's own pick comes back
    await page.selectOption("#film-recipe", "compare");
    await page.evaluate(() => { window.__speeds = [{ name: "usual", steps: 8, seconds: 40.3 }, { name: "half", steps: 4, seconds: 21 }, { name: "sparse", steps: 8, seconds: 24.4 }]; });
    await attach(page, "start");
    const before = await writes(page);
    await review(page);
    assert.match(await text(page, "#film-confirm-text"), /Speed test: film this shot three ways in one clip[\s\S]*US\$0\.40/);
    await force(page);
    assert.equal(await writes(page), before, "nothing before the spend tick");
    await send(page);
    await taskIs(page, "done");
    const film = (await calls(page, "/h3/film")).at(-1);
    assert.deepEqual(film.fields, ["start", "prompt", "territory", "resolution", "length", "recipe"]);
    assert.equal(film.values.recipe, "compare"); assert.equal(film.values.resolution, "480p"); assert.equal(film.values.length, "5");
    await page.waitForSelector("#film-speeds:not([hidden])");
    assert.equal(await text(page, "#film-speeds"), "Usual 40 s, half the steps 21 s, skipping far parts 24 s");
    await page.waitForFunction(() => Object.values(localStorage).join("").includes("half the steps 21 s"));
    assert.equal(await page.inputValue("#film-recipe"), "");
    assert.equal(await page.isDisabled("#film-h3-resolution"), false);
    await says(page, /It is in your Library/);
  } },
  { name: "speed test on an older Modal app (no times in the answer): it says the clip was filmed the usual way only", async run({ page, assert }) {
    await page.evaluate(() => { window.__speeds = null; });
    await pick(page, 1);
    await page.selectOption("#film-recipe", "compare");
    await review(page);
    await send(page);
    await page.waitForFunction(() => /older version/.test(document.getElementById("film-speeds").textContent));
    assert.equal(await text(page, "#film-speeds"), "Your Modal app is an older version, so this clip was filmed the usual way only.");
    await says(page, /It is in your Library/);
  } },
  { name: "speed test when the app could not read the times: it says so, not that the app is old", async run({ page, assert }) {
    await page.evaluate(() => { window.__speeds = []; window.__sparse = null; });
    await pick(page, 1);
    await page.selectOption("#film-recipe", "compare");
    await review(page);
    await send(page);
    await page.waitForFunction(() => /times could not be read/.test(document.getElementById("film-speeds").textContent));
    assert.equal(await text(page, "#film-speeds"), "This clip holds the shot three ways, but the times could not be read. It is not known whether the shortcut in the third part ran.");
    await says(page, /It is in your Library/);
  } },
  { name: "speed test refused while the files download: the choice stays, and the next press really sends the speed test", async run({ page, assert }) {
    await page.evaluate(() => { window.__film = "downloading"; window.__speeds = []; });
    await pick(page, 1);
    await page.selectOption("#film-recipe", "compare");
    await review(page);
    await send(page);
    await says(page, /model files are not on your Modal account yet/);
    assert.equal(await page.inputValue("#film-recipe"), "compare");
    assert.equal(await page.isDisabled("#film-h3-resolution"), true);
    const before = (await calls(page, "/h3/film")).length;
    await page.evaluate(() => { window.__film = "ok"; });
    await review(page);
    assert.match(await text(page, "#film-confirm-text"), /Speed test/);
    await send(page);
    await says(page, /It is in your Library/);
    const film = await calls(page, "/h3/film");
    assert.equal(film.length, before + 1);
    assert.equal(film.at(-1).values.recipe, "compare");
    assert.equal(await page.inputValue("#film-recipe"), "");
  } },
  { name: "not available where you are: one plain sentence, and nothing more is sent", async run({ page, assert }) {
    await page.evaluate(() => { window.__film = "territory"; });
    await pick(page, 3);
    await attach(page, "start");
    await review(page);
    const before = await writes(page);
    await send(page);
    await says(page, /^MiniMax H3 is not available where you are \(.*\), so nothing more is sent\.$/);
    assert.equal(await writes(page), before + 1);
    await page.click("#film-real", { force: true });
    await force(page);
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.reviewable === "false");
    assert.equal(await writes(page), before + 1);
  } },
  { name: "the licence tick is not remembered: after a reload it is unticked; no real host was called; no sideways scroll on a phone", async run({ page, assert }) {
    await page.reload();
    await page.waitForFunction(() => document.getElementById("film-h3-territory") !== null);
    assert.equal(await page.evaluate(() => document.getElementById("film-h3-territory").checked), false);
    assert.deepEqual(outside, []);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
  } },
];

const r = await runPage(steps, { beforeGoto, screenshot: "film-h3-modal.png", timeout: 90000 });
process.exit(r.ok ? 0 : 1);
