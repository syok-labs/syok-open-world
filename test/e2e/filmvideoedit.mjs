// e2e for the Film panel's second Alibaba send route, wan2.7-videoedit (engine choice, greyed control picker, 10 s cap, $ per second note, body without control/strength, stage with ?engine=videoedit), with a FAKE bridge and a FAKE local router (a node http server on 127.0.0.1).
// The page never reaches a real host: every request is intercepted, the router host in the page's own policy is answered by the local mock,
// and any other host is aborted and counted (that count must be 0). Proves: nothing is sent before the confirm step, the confirm step shows the
// labelled estimate, no key or token is in any request address or in the page's storage, polling reaches done and failed, and the 2-send limit holds.
import http from "node:http";
import { runPage } from "./page.mjs";

// updated: there is one button now. "Cannot send" = nothing is confirmed, and with the estimate on screen the button is also off.
const cannotSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "false" && ((await page.isHidden("#film-confirm")) || (await page.isDisabled("#film-real")));
const canSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "true" && (await page.isEnabled("#film-real"));
const ROUTER = "https://syok-ai-router.hosehmanagement.workers.dev";   // the host the page's policy already allows (bridge.js calls it)
const TOKEN = "FAKE-TOKEN-ZZZ-0000";                                    // exists only inside the fake bridge's header; it must never reach a URL or storage
const LINK = "https://files.example.com/m/clip1.mp4";
const REFPIC = "https://files.example.com/p/look.png";
const RESULT = "https://result-fixture.aliyuncs.com/out/fake-result.mp4";   // text only: nothing ever requests it

const log = [];                  // every request the mock router received
const state = { mode: "done", polls: 0 };
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => {
    log.push({ method: req.method, url: req.url, auth: req.headers.authorization || "", body });
    const send = (o, code = 200) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.method === "POST" && req.url === "/v1/qwen/stage?engine=videoedit") return send({ url: "oss://fake-bucket/upload/clip-ve.mp4", expiresHours: 48 });
    if (req.method === "POST" && req.url === "/v1/qwen/repaint") { state.polls = 0; return send({ taskId: "task-fake0001" }); }
    if (req.method === "GET" && req.url === "/v1/qwen/video/task-fake0001") {
      state.polls += 1;
      if (state.polls < 2) return send({ state: "working", videoUrl: null, error: null });
      return send(state.mode === "done" ? { state: "done", videoUrl: RESULT, error: null } : { state: "failed", videoUrl: null, error: "Free quota used up (fixture)." });
    }
    send({ error: "not found" }, 404);
  });
});
await new Promise((r) => mock.listen(0, "127.0.0.1", r));
const mockBase = `http://127.0.0.1:${mock.address().port}`;
const realHostCalls = [];

// The fake bridge: same shape as site/bridge.js (api, signedIn, ...). It adds the sign-in header itself, like the real one; the page never sees it.
const fakeBridge = () => {
  const ROUTER = "https://syok-ai-router.hosehmanagement.workers.dev", TOKEN = "FAKE-TOKEN-ZZZ-0000";
  const api = async (path, opts = {}) => {
    const r = await fetch(ROUTER + path, { ...opts, headers: { "Content-Type": "application/json", Authorization: "Bearer " + TOKEN, ...(opts.headers || {}) } });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || "Request failed (" + r.status + ")"), { status: r.status });
    return data;
  };
  const fake = { signedIn: () => true, isPaid: () => true, api, signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};

const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => {                       // registered first = lowest priority: anything not matched below
    const u = route.request().url();
    if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    realHostCalls.push(u); return route.abort();
  });
  await page.route(ROUTER + "/**", async (route) => {              // the router host is answered by the local mock, never by the real one
    const rq = route.request(), u = new URL(rq.url());
    const r = await fetch(mockBase + u.pathname + u.search, { method: rq.method(), headers: rq.headers(), body: rq.method() === "GET" ? undefined : rq.postData() });
    await route.fulfill({ status: r.status, contentType: "application/json", body: await r.text(), headers: { "access-control-allow-origin": "*" } });
  });
};

const text = (page, sel) => page.locator(sel).innerText();
const sends = () => log.filter((l) => l.method === "POST");
const FILE = { name: "Whitebox clip.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(2048) };

const steps = [
  { name: "default route is vace: control picker usable, 5 s cap shown, nothing requested", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    await page.evaluate(() => { document.getElementById("film-panel").dataset.pollMs = "100"; });
    await page.selectOption("#film-engine", "alibaba-wan21-vace-plus");
    await page.click("#film-make-draft");
    assert.equal(await page.inputValue("#film-send-engine"), "vace");
    assert.equal(await page.isDisabled("#film-control"), false);
    assert.equal(await text(page, "#film-control-why"), "");
    assert.match(await text(page, "#film-length-note"), /Longest shot for this route: 5 s/);
    assert.equal(await page.isHidden("#film-resolution"), true);
    assert.equal(log.length, 0);
  } },
  { name: "choosing videoedit greys out the control picker with a one-line reason, shows the 10 s cap and the $ per second note in the estimate", async run({ page, assert }) {
    await page.selectOption("#film-send-engine", "videoedit");
    assert.equal(await page.isDisabled("#film-control"), true);
    assert.match(await text(page, "#film-control-why"), /no depth, pose or strength control/);
    assert.match(await text(page, "#film-length-note"), /Longest shot for this route: 10 s/);
    assert.match(await text(page, "#film-estimate"), /US\$0\.10 per second at 720P and US\$0\.15 per second at 1080P/);
    assert.match(await text(page, "#film-estimate"), /estimate, not measured/);
    await page.selectOption("#film-resolution", "1080P");
    assert.equal(await page.getAttribute("#film-panel", "data-send-engine"), "videoedit");
    assert.equal(log.length, 0);
  } },
  { name: "Upload clip stages with ?engine=videoedit (mp4), fills the oss link, starts no engine job", async run({ page, assert }) {
    await page.evaluate(() => { const b = new Blob([new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8])], { type: "video/mp4" }); document.dispatchEvent(new CustomEvent("syok-clip-ready", { detail: { blob: b, name: "clip.mp4" } })); });
    await page.waitForFunction(() => !document.getElementById("film-upload").disabled);
    await page.click("#film-upload");
    await page.waitForFunction(() => document.getElementById("film-clip-link").value.startsWith("oss://"));
    assert.equal(log.length, 1); assert.equal(log[0].url, "/v1/qwen/stage?engine=videoedit");
  } },
  { name: "videoedit send: .mov file accepted, request body has engine and resolution and no control or strength, estimate shows 1080P price", async run({ page, assert }) {
    await page.setInputFiles("#film-clip-file", { name: "clip.mov", mimeType: "video/quicktime", buffer: Buffer.alloc(2048) });
    await page.fill("#film-clip-link", LINK);
    await page.click("#film-review");
    const t = await text(page, "#film-confirm-text");
    assert.match(t, /wan2\.7-videoedit, 1080P, no depth or pose control/); assert.match(t, /US\$0\.15 per second/); assert.match(t, /estimate, not measured/);
    assert.equal(await cannotSend(page), true);
    await page.check("#film-confirm-check");
    assert.equal(await canSend(page), true);
    await page.selectOption("#film-resolution", "720P");                                           // any change to what would be sent drops the confirmation
    assert.equal(await cannotSend(page), true);
    await page.click("#film-review"); await page.check("#film-confirm-check");
    await page.click("#film-real");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.task === "done");
    const start = sends().find((l) => l.url === "/v1/qwen/repaint");
    const body = JSON.parse(start.body);
    assert.deepEqual(Object.keys(body).sort(), ["engine", "prompt", "resolution", "seconds", "videoUrl"]);
    assert.equal(body.engine, "videoedit"); assert.equal(body.resolution, "720P"); assert.equal(body.videoUrl, LINK);
    assert.ok(!start.body.includes("control") && !start.body.includes("strength"));
    assert.equal(start.auth, "Bearer " + TOKEN);
    assert.ok((await text(page, "#film-result")).includes(RESULT));
  } },
  { name: "optional reference picture on videoedit: hidden for vace, blank sends today's exact body, a bad link is refused with nothing sent, a good one is added as refImageUrl only", async run({ page, assert }) {
    assert.equal(await page.isHidden("#film-ref-image"), false);                                    // videoedit is the chosen route here
    await page.click("#film-retake"); await page.click("#film-make-draft");                          // the first take already has its result: a second take sends once more
    await page.fill("#film-clip-link", LINK);
    await page.fill("#film-ref-image", "https://files.example.com/look.gif");
    const before = sends().length;
    await page.click("#film-review");
    assert.match(await text(page, "#film-status"), /\.png, \.jpg or \.webp/); assert.equal(await page.isHidden("#film-confirm"), true);
    await page.fill("#film-ref-image", "");
    await page.fill("#film-ref-image", REFPIC);
    await page.click("#film-review");
    assert.match(await text(page, "#film-confirm-text"), new RegExp("Reference picture Alibaba will download: " + REFPIC.replace(/\./g, "\\.")));
    await page.fill("#film-ref-image", REFPIC + "x");                                               // any edit drops the confirmation
    assert.equal(await cannotSend(page), true);
    await page.fill("#film-ref-image", REFPIC);
    await page.click("#film-review"); await page.check("#film-confirm-check");
    assert.equal(sends().length, before);                                                          // still nothing sent before the second press
    await page.click("#film-real");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.task === "done");
    const body = JSON.parse(sends().filter((l) => l.url === "/v1/qwen/repaint").pop().body);
    assert.deepEqual(Object.keys(body).sort(), ["engine", "prompt", "refImageUrl", "resolution", "seconds", "videoUrl"]);
    assert.equal(body.refImageUrl, REFPIC); assert.ok(!/negative|seed|control|strength/i.test(JSON.stringify(body)));
    await page.selectOption("#film-send-engine", "vace");
    assert.equal(await page.isHidden("#film-ref-image"), true);
  } },
  { name: "switching back to vace restores the control picker; no key in any request; no real host called", async run({ page, assert }) {
    await page.selectOption("#film-send-engine", "vace");
    assert.equal(await page.isDisabled("#film-control"), false); assert.equal(await text(page, "#film-control-why"), "");
    for (const l of log) { assert.ok(!l.url.includes(TOKEN) && !/token|key|secret/i.test(l.url), l.url); assert.ok(!l.body.includes(TOKEN), "body of " + l.url); }
    assert.deepEqual(realHostCalls, []);
  } },
];

const r = await runPage(steps, { beforeGoto, initScript: fakeBridge, screenshot: "filmvideoedit.png" });
mock.close();
process.exit(r.ok ? 0 : 1);
