// e2e for the new video engines ("Turn a clip into a finished video"), with a PRETEND router inside the test: no real host is ever called and nothing is spent.
// Proves: hidden until switched on in Settings; nothing is sent before the estimate is ticked; a changed choice takes the tick back; the clip that is lent is the
// Library's own file; one press starts one job; a closed page picks the job up again; the finished video lands in the Library and plays; failures say why.
import { main, openAdvanced, goRoute, reveal } from "./page.mjs";

const HOST = "https://me.example.workers.dev";
const log = [], outside = [];
const mode = { state: "working", clip: 200, start: 200, connected: true, offered: true, id: 1234 };
let media = null, sent = null;                        // the clip made in the page, and the bytes that were lent

const fakeBridge = () => {
  const raw = (path, o = {}) => fetch("https://me.example.workers.dev" + path, { ...o, headers: { "Content-Type": "application/json", Authorization: "Bearer FAKE-ZZZ", ...(o.headers || {}) } });
  const api = async (path, o) => { const r = await raw(path, o), d = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(d.message || d.error), { status: r.status }); return d; };
  const fake = { signedIn: () => true, isPaid: () => true, api, apiRaw: raw, signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const beforeGoto = async (page, srv) => {
  await page.route("**/*", (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
  await page.route(HOST + "/**", async (route) => {
    const rq = route.request(), u = new URL(rq.url()), cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (rq.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const step = u.pathname.replace("/v1/effects/", ""), json = (o, status = 200) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(o) });
    log.push({ method: rq.method(), step, body: step === "depth/start" ? rq.postDataJSON() : null });
    if (step === "depth/engines") return !mode.offered ? json({ error: "not_found" }, 404) : json({ engines: ["fal-ltx2", "ws-ltx2", "ws-vace"].map((id) => ({ id, connected: mode.connected })) });
    if (step === "files") { sent = { ext: u.searchParams.get("ext"), size: rq.postDataBuffer()?.length }; return json({ url: `${HOST}/pub/fx/lent-${u.searchParams.get("ext")}` }); }
    if (step === "depth/start") { if (mode.start === 0) return route.abort(); return mode.start === 200 ? json({ job: "w.pred" + mode.id++ }) : json({ error: mode.start === 500 ? "Something went wrong. Please try again." : "Your WaveSpeed account is out of credit." }, mode.start); }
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
const says = (page, re) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById("repaint-status").textContent), re.source, { timeout: 15000 });
const fast = (page) => page.evaluate(() => { document.getElementById("repaint-panel").dataset.pollMs = "80"; });
const library = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-library") ?? "{\"items\":[]}").items);
const ready = async (page) => { await page.selectOption("#repaint-clip", { label: "Cave walk" }); await page.selectOption("#repaint-engine", "ws-ltx2"); await page.selectOption("#repaint-size", "480p"); await page.fill("#repaint-prompt", "A wet limestone cave at night"); };

const steps = [
  { name: "a clip in the Library; the section is not there while the switch is off, and nothing was asked of the router", async run({ page, assert }) {
    media = Buffer.from(await page.evaluate(makeClip));
    await goRoute(page, "library"); await page.click("#library-box > summary");
    await page.setInputFiles("#library-file", { name: "Cave walk.mp4", mimeType: "video/mp4", buffer: media });
    await page.click("#library-add");
    await page.waitForFunction(() => document.getElementById("library-panel").dataset.files === "1");
    await reveal(page, "#repaint-panel");
    assert.equal(await page.locator("#repaint-panel").evaluate((n) => getComputedStyle(n).display), "none");
    assert.equal(log.length, 0);
  } },
  { name: "switched on in Settings > Advanced with the risk box, it appears in Film with the clip to choose; it still sends nothing", async run({ page, assert }) {
    await openAdvanced(page); await page.check("#adv-depth-on");
    assert.match(await text(page, "#adv-changes"), /Turn ON the new video engines/);
    await page.check("#adv-consent"); await page.click("#adv-apply");
    await reveal(page, "#repaint-panel");
    await page.waitForSelector("#repaint-panel:visible"); await fast(page);
    await page.waitForFunction(() => /key is saved/.test(document.getElementById("repaint-key").textContent));
    assert.match(await text(page, "#repaint-cost"), /Choose a clip/); assert.equal(await page.isDisabled("#repaint-send"), true); assert.equal(await page.isDisabled("#repaint-agree"), true);
    assert.deepEqual([...new Set(log.map((l) => l.step))], ["depth/engines"]);
  } },
  { name: "the estimate is shown first; the button works only after the tick, and any change takes the tick back", async run({ page, assert }) {
    await ready(page);
    assert.match(await text(page, "#repaint-cost"), /About US\$0\.15 \(charged as 5 s at 480p\).*estimate/);
    assert.equal(await page.isDisabled("#repaint-send"), true);
    await page.check("#repaint-agree"); assert.equal(await page.isDisabled("#repaint-send"), false);
    await page.selectOption("#repaint-size", "720p");
    assert.match(await text(page, "#repaint-cost"), /US\$0\.20/); assert.equal(await page.isChecked("#repaint-agree"), false); assert.equal(await page.isDisabled("#repaint-send"), true);
    await page.selectOption("#repaint-size", "480p"); assert.equal(starts(), 0);
    await page.screenshot({ path: new URL("./out/depthengine.png", import.meta.url).pathname });
  } },
  { name: "one press lends the Library's own file and starts one job; it cannot be started twice", async run({ page, assert }) {
    await page.check("#repaint-agree"); await page.locator("#repaint-send").dblclick();
    await says(page, /is working on "Cave walk"/);
    assert.deepEqual(sent, { ext: "mp4", size: media.length }); assert.equal(starts(), 1);
    const b = log.find((l) => l.step === "depth/start").body;
    assert.deepEqual({ ...b, seconds: Math.round(b.seconds) }, { engine: "ws-ltx2", resolution: "480p", prompt: "A wet limestone cave at night", seconds: 2, width: 320, height: 180, videoUrl: HOST + "/pub/fx/lent-mp4" });
    assert.equal(await page.isDisabled("#repaint-send"), true); assert.equal(await page.isDisabled("#repaint-agree"), true);
  } },
  { name: "the page is closed and opened again: the job is picked up; a video that cannot be fetched yet is not lost", async run({ page, assert }) {
    mode.state = "done"; mode.clip = 502;
    await page.reload(); await page.waitForFunction(() => document.getElementById("repaint-panel")?.dataset.job === "waiting");
    await says(page, /finished but could not be brought here yet/);
    await reveal(page, "#repaint-panel");
    mode.clip = 200; await page.click("#repaint-again"); await says(page, /in your Library as take-1/);
    const t = (await library(page)).find((i) => i.id === "take-1");
    assert.equal(t.title, "Cave walk: finished video"); assert.match(t.note, /LTX-2 on WaveSpeed, 480p\. A wet limestone cave/); assert.equal(starts(), 1);
    assert.equal(await page.evaluate(() => document.getElementById("repaint-panel").dataset.job), "");
    await page.reload(); await page.waitForFunction(() => document.getElementById("library-panel").dataset.files === "2");
    await goRoute(page, "library"); await page.click("#library-play-take-1");
    await page.waitForFunction(() => document.getElementById("library-player-media")?.videoWidth === 320); await page.click("#library-player-close");
    assert.equal((await library(page)).length, 2);
  } },
  { name: "what goes wrong is said in plain words: engine failure, no credit, a broken connection", async run({ page, assert }) {
    await reveal(page, "#repaint-panel"); await fast(page);
    const go = async () => { await ready(page); await page.check("#repaint-agree"); await page.click("#repaint-send"); };
    mode.state = "failed"; await go(); await says(page, /The clip was too dark/);
    mode.start = 400; await go(); await says(page, /out of credit/);
    mode.start = 0; await go(); await says(page, /may have started, so check your WaveSpeed account/);
    mode.start = 500; await go(); await says(page, /may have started, so check your WaveSpeed account/);   // a server error is not a refusal
    assert.equal(starts(), 5); assert.equal((await library(page)).length, 2); mode.start = 200;
  } },
  { name: "Stop waiting, then a new send straight away: the new job is followed; another tab cannot start a second one and does not wipe it", async run({ page, assert }) {
    mode.state = "working"; await page.evaluate(() => { document.getElementById("repaint-panel").dataset.pollMs = "1500"; });
    await ready(page); await page.check("#repaint-agree");
    const [two] = await Promise.all([page.waitForEvent("popup"), page.evaluate(() => { window.open("about:blank"); })]); await beforeGoto(two, { url: new URL(page.url()).origin }); await two.addInitScript(fakeBridge);
    await two.addInitScript(() => localStorage.setItem("syok-open-world:entered", "1")); await two.goto(page.url());   // opened before any job runs
    await two.waitForFunction(() => document.querySelector("#repaint-clip")?.options.length > 1);
    await page.bringToFront(); await page.click("#repaint-send"); await says(page, /is working on/);
    await page.click("#repaint-forget"); await says(page, /Stopped waiting/);
    await ready(page); await page.check("#repaint-agree"); await page.click("#repaint-send"); await page.waitForFunction(() => document.getElementById("repaint-panel").dataset.job === "waiting");
    await says(page, /is working on/);
    const n = starts();
    await two.evaluate(() => {   // the second tab still thinks nothing is running
      const set = (id, v, e) => { const x = document.getElementById(id); if (v === true) x.checked = true; else x.value = v; x.dispatchEvent(new Event(e)); };
      set("repaint-clip", [...document.getElementById("repaint-clip").options].find((o) => o.textContent === "Cave walk").value, "change"); set("repaint-prompt", "Another cave", "input"); set("repaint-agree", true, "change");
      document.getElementById("repaint-panel").dataset.pollMs = "80"; document.getElementById("repaint-send").click();
    });
    await two.waitForFunction(() => document.getElementById("repaint-panel").dataset.job === "waiting"); assert.equal(starts(), n);
    await two.close(); mode.state = "done"; await says(page, /in your Library as take-/); assert.equal((await library(page)).length, 3);
  } },
  { name: "a finished video the Library cannot keep can still be saved to the computer, and is not forgotten", async run({ page, assert }) {
    const good = media; media = Buffer.from("not a video the page can read"); mode.type = "video/x-odd";
    await ready(page); await page.check("#repaint-agree"); await page.click("#repaint-send"); await says(page, /the Library could not keep it/);
    const [d] = await Promise.all([page.waitForEvent("download"), page.click("#repaint-rescue")]); assert.match(d.suggestedFilename(), /finished video/);
    assert.equal(await page.evaluate(() => document.getElementById("repaint-panel").dataset.job), "waiting");
    await page.click("#repaint-forget"); assert.equal(await page.isVisible("#repaint-rescue"), false); media = good; mode.type = null; assert.equal((await library(page)).length, 3);
  } },
  { name: "a second clip with the same price takes the tick back; a router without the engines keeps the button off", async run({ page, assert }) {
    await page.setInputFiles("#library-file", { name: "Second clip.mp4", mimeType: "video/mp4", buffer: media });
    if (!(await page.evaluate(() => document.getElementById("library-box").open))) await page.click("#library-box > summary");
    await page.click("#library-add"); await page.waitForFunction(() => [...document.getElementById("repaint-clip").options].some((o) => o.textContent === "Second clip"));
    await ready(page); await page.check("#repaint-agree"); await page.selectOption("#repaint-clip", { label: "Second clip" });
    assert.match(await text(page, "#repaint-cost"), /US\$0\.15/); assert.equal(await page.isChecked("#repaint-agree"), false);
    mode.offered = false; await page.evaluate(() => window.dispatchEvent(new Event("focus"))); await page.waitForFunction(() => /does not offer/.test(document.getElementById("repaint-key").textContent));
    await page.check("#repaint-agree"); assert.equal(await page.isDisabled("#repaint-send"), true); mode.offered = true;
  } },
  { name: "no key saved: the button stays off and says so; the token is nowhere in this browser; no outside host was called", async run({ page, assert }) {
    mode.connected = false; mode.start = 200;
    await page.reload(); await reveal(page, "#repaint-panel");
    await page.waitForFunction(() => /^No /.test(document.getElementById("repaint-key").textContent));
    await ready(page); await page.check("#repaint-agree");
    assert.match(await text(page, "#repaint-key"), /No WaveSpeed key is saved/); assert.equal(await page.isDisabled("#repaint-send"), true);
    assert.equal(await page.evaluate(() => JSON.stringify({ ...localStorage }).includes("FAKE-ZZZ")), false);
    assert.deepEqual(outside, []);
  } },
];
await main(steps, { screenshot: "depthengine-end.png", initScript: fakeBridge, beforeGoto, expectedFailures: [/me\.example\.workers\.dev/, /Failed to load resource: (the server responded with a status of (400|404|500|502)|net::ERR_FAILED)/] });
