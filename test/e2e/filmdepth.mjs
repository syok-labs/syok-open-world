// e2e for the depth-guided repaint engines behind the Film step's "Make it real" button, with a PRETEND router inside the test: no real host is ever called,
// no engine is run and nothing is spent. The cases come from pull request #126, which this work replaces.
// Proves: a router without the engines, or without the key, keeps Send off and says why; nothing is sent before the estimate is ticked and a changed choice takes
// the tick back; the clip that is lent is this shot (recorded by the page) or the Library's own file; one press starts one job; a closed page picks the job up again;
// the finished video lands in the Library and plays; failures say why and a job that may have started is never sent again by itself.
// The pretend router enforces the router's money rules (syok-ai-router#685): a price first, then start with the same body plus a request id and the confirm
// token; a known request id is answered without sending again. `engineSends` counts the videos the pretend engine was really asked to make.
import { main, goRoute, reveal } from "./page.mjs";

// updated: there is one button now. "Cannot send" = nothing is confirmed, and with the estimate on screen the button is also off.
const cannotSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "false" && ((await page.isHidden("#film-confirm")) || (await page.isDisabled("#film-real")));
const canSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "true" && (await page.isEnabled("#film-real"));
const HOST = "https://me.example.workers.dev";
const log = [], outside = [];
const mode = { state: "working", clip: 200, start: 200, connected: true, offered: true, id: 1234, hold: null, oldContract: false, usd: null, measured: null, ttl: 600, estimateError: null, startError: null };
const tokens = new Map(), jobs = new Map();   // confirm token -> { subject, until, used }; request id -> { job, state }
let engineSends = 0;
let media = null, sent = [];                          // the clip made in the page, and the files that were lent

// What the router reads out of a body: exactly these names, and only files this router lent.
const bodyProblem = (b) => {
  const names = Object.keys(b).sort().join();
  if (names !== "engine,height,prompt,resolution,seconds,videoUrl,width" && names !== "engine,height,imageUrl,prompt,resolution,seconds,videoUrl,width") return "unknown fields: " + names;
  if (!["fal-ltx2", "ws-ltx2", "ws-vace"].includes(b.engine) || !b.prompt || !b.videoUrl.startsWith(HOST + "/pub/fx/")) return "bad input";
  return "";
};
const subject = (b) => JSON.stringify([b.engine, b.resolution, b.videoUrl, b.imageUrl ?? "", b.prompt, b.seconds, b.width, b.height]);

const fakeBridge = () => {
  const raw = (path, o = {}) => fetch("https://me.example.workers.dev" + path, { ...o, headers: { "Content-Type": "application/json", Authorization: "Bearer FAKE-ZZZ", ...(o.headers || {}) } });
  const api = async (path, o) => { const r = await raw(path, o), d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(d.message || d.error), { code: d.error, status: r.status, data: d }); return d; };
  const fake = { signedIn: () => true, isPaid: () => true, api, apiRaw: raw, signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const beforeGoto = async (page, srv) => {
  await page.route("**/*", (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
  await page.route(HOST + "/**", async (route) => {
    const rq = route.request(), u = new URL(rq.url()), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (rq.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const step = u.pathname.replace("/v1/effects/", ""), json = (o, status = 200) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(o) });
    const body = step === "depth/start" || step === "depth/estimate" ? rq.postDataJSON() : null;
    log.push({ method: rq.method(), step, body });
    const refuse = (status, code, message = `The pretend router says ${code}.`) => json(code ? { error: message, code, message } : { error: message }, status);
    if (step === "depth/engines") {   // the answer is fixed when the request arrives, as a real router's would be; mode.hold delays only its delivery
      const [body, status] = !mode.offered ? [{ error: "not_found" }, 404] : [{ engines: ["fal-ltx2", "ws-ltx2", "ws-vace"].map((id) => ({ id, connected: mode.connected })) }, 200];
      await mode.hold; return json(body, status);
    }
    if (step === "files") { const b = rq.postDataBuffer(); sent.push({ ext: u.searchParams.get("ext"), size: b?.length, head: b?.subarray(4, 8).toString() }); return json({ url: `${HOST}/pub/fx/lent-${u.searchParams.get("ext")}` }); }
    if (step === "depth/estimate") {
      if (mode.oldContract) return json({ error: "not_found" }, 404);
      if (mode.estimateError) return refuse(...mode.estimateError);
      const problem = bodyProblem(body); if (problem) return json({ error: problem }, 400);
      const measured = mode.measured ?? { seconds: body.seconds, width: body.width, height: body.height }, confirmToken = `tok${tokens.size + 1}.sig`;
      tokens.set(confirmToken, { subject: subject(body), until: Date.now() + mode.ttl * 1000, used: false });
      return json({ estimateUsd: mode.usd ?? 0.15, measured, confirmToken, expiresInSeconds: mode.ttl, leftToday: 20 - jobs.size % 20, dailyCap: 20 });
    }
    if (step === "depth/start") {
      const { requestId, confirmToken, ...rest } = body;
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(requestId ?? "")) return refuse(400, "request_id");
      const known = jobs.get(requestId);
      if (known) return known.job ? json({ job: known.job, repeated: true }) : refuse(502, "may_have_started");
      if (mode.startError) return refuse(...mode.startError);
      if (mode.start === "never arrived") return route.abort();
      const problem = bodyProblem(rest); if (problem) return json({ error: problem }, 400);
      const t = tokens.get(confirmToken);
      if (!t || t.until < Date.now() || t.subject !== subject(rest)) return refuse(409, "confirm_needed");
      if (t.used) return refuse(409, "confirm_used");
      if (mode.start === 400) return json({ error: "Your WaveSpeed account is out of credit." }, 400);   // a clear refusal by the engine: not remembered
      t.used = true; engineSends++;
      if (mode.start === 500) { jobs.set(requestId, { job: "" }); return json({ error: "Something went wrong. Please try again." }, 500); }
      const job = "w.pred" + mode.id++; jobs.set(requestId, { job });
      return mode.start === "lost" ? route.abort() : json({ job });
    }
    if (step === "depth/job") return json({ state: mode.state, error: mode.state === "failed" ? "The clip was too dark." : null });
    if (step === "depth/clip") return mode.clip === 200 ? route.fulfill({ status: 200, headers: cors, contentType: mode.type || "video/mp4", body: media }) : json({ error: "Couldn't fetch the finished video." }, mode.clip);
    return json({ error: "not_found" }, 404);
  });
};
const makeClip = () => (async () => {                 // 2 s of 320 by 180
  const mb = await import("./vendor/mediabunny/mediabunny.min.mjs"), canvas = new OffscreenCanvas(320, 180), g = canvas.getContext("2d");
  const o = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() });
  const v = new mb.CanvasSource(canvas, { codec: "avc", quality: mb.QUALITY_HIGH }); o.addVideoTrack(v, { frameRate: 24 });
  await o.start(); for (let i = 0; i < 48; i++) { g.fillStyle = `rgb(${i * 5},80,120)`; g.fillRect(0, 0, 320, 180); await v.add(i / 24, 1 / 24); }
  await o.finalize(); return [...new Uint8Array(o.target.buffer)];
})();
const text = (page, sel) => page.locator(sel).innerText();
const starts = () => log.filter((l) => l.step === "depth/start").length;
const estimates = () => log.filter((l) => l.step === "depth/estimate").length;
const posted = (step) => log.filter((l) => l.step === step).map((l) => l.body);
const running = (page) => page.waitForFunction(() => document.getElementById("film-panel").dataset.task === "running");
const forget = async (page) => { await page.click("#film-kept-forget"); await says(page, /Forgotten here/); };
const says = (page, re) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById("film-status").textContent), re.source, { timeout: 30000 });
const fast = (page, ms = 80) => page.evaluate((v) => { document.getElementById("film-panel").dataset.pollMs = String(v); }, ms);
const library = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-library") ?? "{\"items\":[]}").items);
const force = (page) => page.evaluate(() => { const b = document.getElementById("film-real"); b.disabled = false; b.click(); });
const toFilm = async (page) => { await reveal(page, "#film-real"); await page.waitForTimeout(1000); if (await page.getAttribute("#film-panel", "data-shots") === "0") { await reveal(page, "#starter-shoot"); await page.click("#starter-shoot"); await reveal(page, "#film-real"); } await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3"); await page.locator("#film-list li:nth-child(1) button").click(); };
const pickEngine = async (page, id = "depth-ws-ltx2") => { await page.selectOption("#film-engine", id); await page.waitForFunction(() => document.getElementById("film-depth-clip").options.length > 1); };
// Pick the Library clip and the words, then Make it real -> the estimate with its tick box.
const review = async (page, clip = "Cave walk") => {
  await page.selectOption("#film-depth-clip", { label: clip }); await page.selectOption("#film-depth-size", "480p");
  await page.fill("#film-prompt", "A wet limestone cave at night"); await page.dispatchEvent("#film-prompt", "change");
  await page.click("#film-real"); await page.waitForSelector("#film-confirm:not([hidden])", { timeout: 60000 });
};
const go = async (page) => { await review(page); await page.check("#film-confirm-check"); await page.click("#film-real"); };

const steps = [
  { name: "a clip in the Library; a router without these engines keeps Send off and says so", async run({ page, assert }) {
    media = Buffer.from(await page.evaluate(makeClip));
    await goRoute(page, "library"); await page.click("#library-box > summary");
    await page.setInputFiles("#library-file", { name: "Cave walk.mp4", mimeType: "video/mp4", buffer: media });
    await page.click("#library-add");
    await page.waitForFunction(() => document.getElementById("library-panel").dataset.files === "1");
    assert.equal(log.length, 0);
    mode.offered = false;
    await toFilm(page); await pickEngine(page);
    await page.waitForFunction(() => /does not offer this engine yet \(it needs router update #685\)/.test(document.getElementById("film-depth-key").textContent));
    await page.selectOption("#film-depth-clip", { label: "Cave walk" });
    await page.click("#film-real"); await says(page, /Not ready yet: .*does not offer this engine/);
    assert.equal(await page.isHidden("#film-confirm"), true); await force(page);
    await page.waitForFunction(() => !document.getElementById("film-real").disabled);   // that press is over, so the next step's message comes from its own press
    assert.deepEqual([...new Set(log.map((l) => l.step))], ["depth/engines"]);
  } },
  { name: "no key saved: the button stays off and says which key is needed", async run({ page, assert }) {
    mode.offered = true; mode.connected = false;
    await page.click("#film-real"); await says(page, /needs your WaveSpeed key/);
    assert.match(await text(page, "#film-depth-key"), /needs your WaveSpeed key/);
    assert.equal(await page.isHidden("#film-confirm"), true); assert.equal(starts(), 0);
    mode.connected = true;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForFunction(() => /key is saved/.test(document.getElementById("film-depth-key").textContent));
  } },
  { name: "a key saved while the page is still asking is noticed: the page asks once more", async run({ page }) {
    const back = () => page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const key = (re) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById("film-depth-key").textContent), re.source, { timeout: 15000 });
    mode.connected = false; await back(); await key(/needs your WaveSpeed key/);
    let release; mode.hold = new Promise((r) => { release = r; });
    const asked = () => log.filter((l) => l.step === "depth/engines").length, n = asked();
    await back();
    while (asked() === n) await page.waitForTimeout(20);
    mode.connected = true;   // saved in another tab; the answer still on its way says otherwise
    await back();
    release(); mode.hold = null;
    await key(/key is saved/);
  } },
  { name: "Make it real records THIS shot and shows the estimate; the lent file is that clip; nothing starts before the tick", async run({ page, assert }) {
    await page.selectOption("#film-depth-clip", "");
    await page.fill("#film-prompt", "A wet limestone cave at night"); await page.dispatchEvent("#film-prompt", "change");
    await page.click("#film-real"); await page.waitForSelector("#film-confirm:not([hidden])", { timeout: 90000 });
    const t = await text(page, "#film-confirm-text");
    for (const re of [/this shot, recorded just now/, /your own WaveSpeed key/, /US\$0\.15 \(charged as 5 s at 480p\)/, /estimate, not measured/, /measured itself: [\d.]+ s, \d+ by \d+/, /20 of 20 left today/, /holds for 10 minutes/]) assert.match(t, re);
    assert.match(await text(page, "#film-estimate"), /US\$0\.15, your router's price for the file it measured/);
    assert.match(await text(page, "#film-confirm-price"), /^US\$0\.15 · [\d.]+ s, \d+ by \d+ \(measured by your router\) · 20 of 20 left today · holds for 10 minutes$/);
    assert.equal(await cannotSend(page), true); await force(page);   // pressing without the tick does nothing
    await page.waitForTimeout(300);
    // one press = the file lent once and one price asked; nothing started
    assert.equal(estimates(), 1); assert.equal(starts(), 0); assert.equal(sent.length, 1); assert.equal(engineSends, 0);
    assert.ok(Number(await page.getAttribute("#film-panel", "data-shot-clip-frames")) < 240, "one shot, not the whole shoot");
  } },
  { name: "any change takes the tick back: the size, then the clip, then the look picture list", async run({ page, assert }) {
    for (const [sel, v] of [["#film-depth-size", "720p"], ["#film-depth-clip", { label: "Cave walk" }]]) {
      if (await page.isHidden("#film-confirm")) { await page.click("#film-real"); await page.waitForSelector("#film-confirm:not([hidden])"); }
      await page.check("#film-confirm-check"); assert.equal(await canSend(page), true);
      await page.selectOption(sel, v);
      assert.equal(await page.isHidden("#film-confirm"), true, sel); assert.equal(await cannotSend(page), true, sel);
    }
    assert.equal(starts(), 0);
  } },
  { name: "an older router without the price question: it is told to update and never gets a start", async run({ page, assert }) {
    mode.oldContract = true; await page.selectOption("#film-depth-clip", { label: "Cave walk" }); await page.selectOption("#film-depth-size", "480p");
    await page.click("#film-real"); await says(page, /Your router needs updating.*Nothing was sent/);
    assert.match(await text(page, "#film-depth-key"), /Your router needs updating/);
    assert.equal(await page.isHidden("#film-confirm"), true);
    const asked = estimates(); await force(page);   // forced: it only asks the price again
    await page.waitForFunction(() => !document.getElementById("film-real").disabled); assert.equal(estimates(), asked + 1);   // that press is over before the next step
    await says(page, /needs updating/);
    assert.equal(starts(), 0); assert.equal(engineSends, 0); mode.oldContract = false;
  } },
  { name: "each refused price is said in plain words and nothing is sent: a clip the router cannot use, the daily cap", async run({ page, assert }) {
    for (const [status, code] of [[400, "file_gone"], [400, "clip_unreadable"], [400, "clip_mismatch"]]) {
      mode.estimateError = [status, code]; await page.click("#film-real"); await says(page, new RegExp(`says ${code}.*What to do: press Make it real again`));
      assert.equal(await page.isHidden("#film-confirm"), true, code);
    }
    mode.estimateError = [429, "daily_limit", "You've reached 20 videos from this tool today. It opens again at midnight UTC. Nothing was sent."];
    await page.click("#film-real"); await says(page, /reached 20 videos.*midnight UTC/);
    mode.estimateError = null; assert.equal(starts(), 0);
  } },
  { name: "the router measures something else: its figure replaces the page's and the difference is said; an old price clears the tick and is asked again", async run({ page, assert }) {
    mode.usd = 0.4; mode.ttl = 2;
    const n = estimates(); await review(page);
    assert.match(await text(page, "#film-confirm-text"), /US\$0\.40, worked out by your router.*more than 10% different from the page's first figure \(about US\$0\.15\)/);
    assert.match(await text(page, "#film-estimate"), /US\$0\.40/); assert.doesNotMatch(await text(page, "#film-estimate"), /US\$0\.15/);
    await page.check("#film-confirm-check");
    await says(page, /older than ten minutes/);
    assert.equal(await page.isHidden("#film-confirm"), true); assert.equal(await page.isChecked("#film-confirm-check"), false);
    assert.equal(estimates(), n + 1); assert.equal(starts(), 0);
    mode.usd = null; mode.ttl = 600; await review(page); assert.equal(estimates(), n + 2);
    assert.equal(starts(), 0); assert.equal(engineSends, 0);
  } },
  { name: "the second press starts exactly once, with the same body as the price plus a request id and the token; no new lending", async run({ page, assert }) {
    await fast(page);
    await page.selectOption("#film-depth-size", "720p"); await page.selectOption("#film-depth-size", "480p");   // a change takes the tick back
    assert.equal(await page.isHidden("#film-confirm"), true);
    sent = []; await review(page); const lent = sent.length, n = estimates();
    await page.check("#film-confirm-check"); await page.locator("#film-real").dblclick();
    await says(page, /Started|is working/);
    await running(page);
    assert.deepEqual(sent, [{ ext: "mp4", size: media.length, head: "ftyp" }]); assert.equal(lent, 1); assert.equal(estimates(), n); assert.equal(starts(), 1); assert.equal(engineSends, 1);
    const asked = posted("depth/estimate").at(-1), { requestId, confirmToken, ...b } = posted("depth/start")[0];
    assert.match(requestId, /^[0-9a-f-]{36}$/); assert.ok(tokens.get(confirmToken).used);
    assert.deepEqual(b, asked);
    assert.deepEqual(Object.keys(b), ["engine", "resolution", "prompt", "seconds", "width", "height", "videoUrl"]);
    assert.deepEqual([b.engine, b.resolution, Math.round(b.seconds), b.width, b.height, b.videoUrl], ["ws-ltx2", "480p", 2, 320, 180, HOST + "/pub/fx/lent-mp4"]);
    assert.ok(b.prompt.startsWith("A wet limestone cave at night"));
    assert.equal(await cannotSend(page), true); assert.equal(await page.isDisabled("#film-real"), true);
  } },
  { name: "the page is closed and opened again: the job is picked up; a video that cannot be fetched yet is not lost", async run({ page, assert }) {
    mode.state = "done"; mode.clip = 502;
    await page.reload(); await says(page, /finished but could not be brought here yet/);
    await reveal(page, "#film-real");
    assert.match(await text(page, "#film-kept-note"), /is not in your Library yet/);
    mode.clip = 200; await page.click("#film-kept-again"); await says(page, /It is in your Library as/);
    const items = await library(page), t = items.find((i) => /finished video$/.test(i.title));
    assert.ok(t, "kept"); assert.equal(t.type, "take"); assert.match(t.note, /LTX-2 on WaveSpeed.*480p\. A wet limestone cave/); assert.equal(items.length, 2); assert.equal(starts(), 1);
    assert.equal(await page.isHidden("#film-kept"), true);
    await page.reload(); await page.waitForFunction(() => document.getElementById("library-panel").dataset.files === "2");
    await goRoute(page, "library"); await page.click(`#library-play-${t.id}`);
    await page.waitForFunction(() => document.getElementById("library-player-media")?.videoWidth === 320); await page.click("#library-player-close");
    assert.equal((await library(page)).length, 2); assert.equal(starts(), 1);
  } },
  { name: "what goes wrong is said in plain words: engine failure, no credit, and every refusal the router names", async run({ page, assert }) {
    await toFilm(page); await pickEngine(page); await fast(page);
    mode.state = "failed"; await go(page); await says(page, /The clip was too dark/);
    assert.equal(await page.isHidden("#film-kept"), true, "a job the engine gave up on is not kept");
    mode.start = 400; await go(page); await says(page, /out of credit\. This failed send is not counted\./);
    assert.doesNotMatch(await text(page, "#film-status"), /may have started/);
    mode.start = 200;
    for (const [status, code, then] of [[409, "confirm_needed", /new price/], [409, "confirm_used", /new price/], [429, "daily_limit", /not counted/], [400, "file_gone", /What to do/], [400, "clip_unreadable", /What to do/], [400, "clip_mismatch", /What to do/], [503, "storage", /not counted/]]) {
      mode.startError = [status, code]; await go(page); await says(page, new RegExp(`says ${code}`));
      assert.match(await text(page, "#film-status"), then, code);
      assert.doesNotMatch(await text(page, "#film-status"), /may have started/, code);
      assert.equal(await page.isHidden("#film-kept"), true, code); assert.equal(await page.isHidden("#film-confirm"), true, code);
    }
    mode.startError = null; assert.equal(engineSends, 2); assert.equal((await library(page)).length, 2);
  } },
  { name: "a lost answer: it may have started; Check again posts the same request id and never makes a second video, even after a reload", async run({ page, assert }) {
    const before = engineSends;
    mode.start = "lost"; await go(page); await says(page, /may have started, so look in your WaveSpeed account before you send again.*Press Check again/);
    await page.waitForSelector("#film-kept:not([hidden])"); assert.match(await text(page, "#film-kept-note"), /It may have started/);
    const first = posted("depth/start").at(-1);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("syok-open-world:syok-open-world:film-job")));
    assert.deepEqual([stored.job, stored.requestId], ["", first.requestId], "written down with the job");
    // nothing else can be sent while it is open, and the page does not post by itself
    const n = starts(); await go(page); await says(page, /is still waiting/); assert.equal(starts(), n);
    await page.reload(); await page.waitForSelector("#film-kept:not([hidden])", { state: "attached" }); await page.waitForTimeout(500); assert.equal(starts(), n);
    mode.start = 200; await toFilm(page); await fast(page); mode.state = "working"; await page.click("#film-kept-again"); await running(page);
    assert.equal(starts(), n + 1); assert.deepEqual(posted("depth/start").at(-1), first, "same id, same body, same token");
    assert.equal(engineSends, before + 1, "never a second video");
    mode.state = "done"; await says(page, /It is in your Library as/); assert.equal((await library(page)).length, 3); assert.equal(await page.isHidden("#film-kept"), true);
  } },
  { name: "a server error and a send still in flight keep the same id; the router's answer that it does not know the request ends it", async run({ page, assert }) {
    await pickEngine(page); const before = engineSends;
    mode.start = 500; await go(page); await says(page, /Something went wrong.*may have started, so look in your WaveSpeed account/);
    const id = posted("depth/start").at(-1).requestId;
    mode.start = 200; await page.click("#film-kept-again"); await says(page, /says may_have_started/);
    assert.equal(posted("depth/start").at(-1).requestId, id); assert.equal(engineSends, before + 1); await forget(page);
    mode.startError = [409, "still_sending"]; await go(page); await says(page, /says still_sending.*may have started/);
    const second = posted("depth/start").at(-1).requestId; assert.notEqual(second, id, "a new confirmed send has its own id");
    mode.startError = [503, "storage"]; await page.click("#film-kept-again"); await says(page, /says storage.*may have started/);   // says nothing about the first post
    assert.equal(posted("depth/start").at(-1).requestId, second); assert.equal(await page.isVisible("#film-kept"), true);
    mode.startError = [409, "confirm_needed"]; await page.click("#film-kept-again"); await says(page, /says confirm_needed.*Nothing was started/);
    assert.equal(await page.isHidden("#film-kept"), true); mode.startError = null;
    // never arrived at all: Check again sends that one video, once, with the price that was confirmed
    mode.start = "never arrived"; await go(page); await says(page, /may have started/);
    const third = posted("depth/start").at(-1); mode.start = 200; mode.state = "working";
    await fast(page); await page.click("#film-kept-again"); await running(page);
    assert.deepEqual(posted("depth/start").at(-1), third); assert.equal(engineSends, before + 2);
    mode.state = "done"; await says(page, /It is in your Library as/); assert.equal((await library(page)).length, 4);
  } },
  { name: "Stop waiting keeps the job; a second send is refused until it is forgotten; then the new job is followed", async run({ page, assert }) {
    mode.state = "working"; await go(page); await page.waitForSelector("#film-stop:not([hidden])");
    await page.click("#film-stop"); await page.waitForSelector("#film-kept:not([hidden])");
    const n = starts();
    await go(page); await says(page, /is still waiting.*Forget this video/); assert.equal(starts(), n);
    await page.click("#film-kept-forget"); await says(page, /Forgotten here/); assert.equal(await page.isHidden("#film-kept"), true);
    await go(page); await page.waitForFunction(() => document.getElementById("film-panel").dataset.task === "running"); assert.equal(starts(), n + 1);
    mode.state = "done"; await says(page, /It is in your Library as/); assert.equal((await library(page)).length, 5);
  } },
  { name: "another tab cannot start a second job while one is running, and does not wipe it", async run({ page, assert }) {
    mode.state = "working";
    const [two] = await Promise.all([page.waitForEvent("popup"), page.evaluate(() => { window.open("about:blank"); })]); await beforeGoto(two, { url: new URL(page.url()).origin }); await two.addInitScript(fakeBridge);
    await two.addInitScript(() => localStorage.setItem("syok-open-world:entered", "1")); await two.goto(page.url());   // opened before any job runs
    await toFilm(two); await pickEngine(two); await review(two);
    await page.bringToFront(); await fast(page, 1500); await go(page); await page.waitForFunction(() => document.getElementById("film-panel").dataset.task === "running");
    const n = starts();
    await two.bringToFront(); if (await two.isHidden("#film-confirm")) await review(two);
    await two.check("#film-confirm-check"); await two.click("#film-real"); await says(two, /is still waiting/); assert.equal(starts(), n);
    await two.close(); await page.bringToFront(); mode.state = "done"; await says(page, /It is in your Library as/); assert.equal((await library(page)).length, 6);
  } },
  { name: "a finished video the Library cannot keep can still be saved to the computer, and is not forgotten", async run({ page, assert }) {
    const good = media; media = Buffer.from("not a video the page can read"); mode.type = "video/x-odd";
    await fast(page); sent = []; await review(page); await page.check("#film-confirm-check"); await page.click("#film-real"); await says(page, /the Library could not keep it/);
    const [d] = await Promise.all([page.waitForEvent("download"), page.click("#film-kept-save")]); assert.equal(d.suggestedFilename(), "Finished clip.mp4");
    assert.equal(await page.isVisible("#film-kept"), true);
    await page.click("#film-kept-forget"); assert.equal(await page.isVisible("#film-kept-save"), false); media = good; mode.type = null;
    assert.equal((await library(page)).length, 6);
  } },
  { name: "the token is nowhere in this browser; no outside host was called", async run({ page, assert }) {
    assert.equal(await page.evaluate(() => JSON.stringify({ ...localStorage }).includes("FAKE-ZZZ")), false);
    assert.deepEqual(outside, []);
    for (const [w, h, name] of [[1366, 768, "filmdepth-desktop.png"], [390, 844, "filmdepth-phone.png"]]) {
      await page.setViewportSize({ width: w, height: h }); await page.locator("#film-real").scrollIntoViewIfNeeded();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, name);
      await page.screenshot({ path: new URL("out/" + name, import.meta.url).pathname });
    }
  } },
];
await main(steps, { screenshot: "filmdepth-end.png", initScript: fakeBridge, beforeGoto, timeout: 90000, expectedFailures: [/me\.example\.workers\.dev/, /Failed to load resource: (the server responded with a status of (400|404|409|429|500|502|503)|net::ERR_FAILED)/] });
