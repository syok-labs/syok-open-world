// e2e for the Film panel's third Alibaba send route, wan3.0-video (the successor test entry, router engine wan30): off by default, listed only after the Settings > Advanced switch, 480P first, 2 to 15 s, estimate and confirm before Send, body without control/strength, stage with ?engine=wan30, with a FAKE bridge and a FAKE local router (a node http server on 127.0.0.1).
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
    // updated: the default engine is now MiniMax H3 on the own Modal, so a first press on it reads two things (is it offered here, is the app connected); neither sends anything
    if (req.method === "GET" && (req.url === "/v1/effects/modal/h3/mask/where" || req.url === "/v1/effects/keys")) { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ services: [] })); }
    log.push({ method: req.method, url: req.url, auth: req.headers.authorization || "", body });
    const send = (o, code = 200) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.method === "POST" && req.url === "/v1/qwen/stage?engine=wan30") return send({ url: "oss://fake-bucket/upload/clip-w30.mp4", expiresHours: 48 });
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
const openAdv = async (page) => { if (!(await page.isVisible("#adv-box > p"))) { if (!(await page.evaluate(() => document.getElementById("settings-wrap").open))) await page.click("#settings-wrap > summary"); await page.evaluate(() => { document.getElementById("adv-box").open = true; }); } };
const engines = (page) => page.$$eval("#film-engine option", (o) => o.map((x) => x.value));
const SUCC = "alibaba-wan30-video";

const steps = [
  { name: "off by default: the successor entry is not listed, nothing is stored, nothing is requested", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    await page.evaluate(() => { document.getElementById("film-panel").dataset.pollMs = "100"; });
    assert.ok(!(await engines(page)).includes(SUCC));
    assert.equal(await page.evaluate(() => localStorage.getItem("syok_open_world_advanced")), null);
    assert.equal(log.length, 0);
  } },
  { name: "switch on in Settings Advanced (risk box first): the entry is listed, and its send route is wan3.0-video, fixed, 480P first, 15 s cap, per-second note, control greyed out", async run({ page, assert }) {
    await openAdv(page);
    await page.check("#adv-successor-on");
    assert.equal(await page.isDisabled("#adv-apply"), true);
    await page.check("#adv-consent"); await page.click("#adv-apply");
    assert.ok((await engines(page)).includes(SUCC));
    await page.selectOption("#film-engine", SUCC);
    await page.click("#film-make-draft");
    assert.equal(await page.isVisible("#film-send-box"), true);
    assert.equal(await page.inputValue("#film-send-engine"), "wan30"); assert.equal(await page.isDisabled("#film-send-engine"), true);
    assert.equal(await page.getAttribute("#film-panel", "data-send-engine"), "wan30");
    assert.equal(await page.isDisabled("#film-control"), true);
    assert.match(await text(page, "#film-control-why"), /wan3\.0-video has no depth, pose or strength control/);
    assert.match(await text(page, "#film-length-note"), /Longest shot for this route: 15 s \(shortest 2 s\)\..*US\$0\.05 per billed second at 480P.*never been run/);
    assert.deepEqual(await page.$$eval("#film-resolution option", (o) => o.map((x) => x.value)), ["480P", "720P", "1080P"]);
    assert.equal(await page.inputValue("#film-resolution"), "480P");
    assert.match(await text(page, "#film-estimate"), /US\$\d+\.\d\d for \d+ billed s of drafts at 480P \(estimate, not measured\)/);
    assert.match(await text(page, "#film-estimate"), /input plus output/);
    assert.equal(await cannotSend(page), true);
    assert.equal(log.length, 0);
  } },
  { name: "Upload clip stages with the engine wan30 query (mp4), fills the oss link, starts no engine job", async run({ page, assert }) {
    await page.evaluate(() => { const b = new Blob([new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8])], { type: "video/mp4" }); document.dispatchEvent(new CustomEvent("syok-clip-ready", { detail: { blob: b, name: "clip.mp4" } })); });
    await page.waitForFunction(() => !document.getElementById("film-upload").disabled);
    await page.click("#film-upload");
    await page.waitForFunction(() => document.getElementById("film-clip-link").value.startsWith("oss:"));
    assert.equal(log.length, 1); assert.equal(log[0].url, "/v1/qwen/stage?engine=wan30");
  } },
  { name: "first send: estimate and confirm come first, a change drops the confirmation, the body is engine wan30 plus 480P plus seconds and nothing else", async run({ page, assert }) {
    await page.setInputFiles("#film-clip-file", { name: "clip.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(2048) });
    const before = sends().length;
    await page.click("#film-real");
    const t = await text(page, "#film-confirm-text");
    assert.match(t, /wan3\.0-video, 480P, no depth or pose control, a test route that has never been run/); assert.match(t, /US\$\d+\.\d\d for \d+ billed s at 480P/); assert.match(t, /estimate, not measured/); assert.match(t, /spent/i);
    assert.equal(await cannotSend(page), true);
    await page.check("#film-confirm-check");
    assert.equal(await canSend(page), true);
    await page.selectOption("#film-resolution", "720P");
    assert.equal(await cannotSend(page), true, "a change drops the confirmation");
    await page.selectOption("#film-resolution", "480P");
    await page.click("#film-real"); await page.check("#film-confirm-check");
    assert.equal(sends().length, before, "nothing sent before the second press");
    await page.click("#film-real");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.task === "done");
    const start = sends().find((l) => l.url === "/v1/qwen/repaint");
    const body = JSON.parse(start.body);
    assert.deepEqual(Object.keys(body).sort(), ["engine", "prompt", "resolution", "seconds", "videoUrl"]);
    assert.equal(body.engine, "wan30"); assert.equal(body.resolution, "480P"); assert.ok(Number.isInteger(body.seconds) && body.seconds >= 2 && body.seconds <= 15); assert.ok(body.videoUrl.startsWith("oss:"));
    assert.ok(!/control|strength|seed|promptExtend|negative/i.test(start.body));
    assert.equal(start.auth, "Bearer " + TOKEN);
    assert.ok((await text(page, "#film-result")).includes(RESULT));
  } },
  { name: "second send (retake): 720P and a reference picture are added, still no control or strength; a third send is not capped but needs its own confirm", async run({ page, assert }) {
    await page.click("#film-retake"); await page.click("#film-make-draft");
    await page.selectOption("#film-resolution", "720P");
    await page.fill("#film-ref-image", REFPIC);
    await page.fill("#film-clip-link", LINK);
    await page.click("#film-real"); await page.check("#film-confirm-check");
    await page.click("#film-real");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.sends === "2");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.task === "done");
    const body = JSON.parse(sends().filter((l) => l.url === "/v1/qwen/repaint").pop().body);
    assert.deepEqual(Object.keys(body).sort(), ["engine", "prompt", "refImageUrl", "resolution", "seconds", "videoUrl"]);
    assert.equal(body.engine, "wan30"); assert.equal(body.resolution, "720P"); assert.equal(body.refImageUrl, REFPIC); assert.equal(body.videoUrl, LINK);
    await page.click("#film-retake"); await page.click("#film-make-draft");
    // updated: the 2-sends cap is gone; a third send is possible, and only after its own estimate and tick
    assert.doesNotMatch(await text(page, "#film-send-missing"), /Limit reached/);
    const count = sends().length;
    await page.click("#film-real");
    assert.match(await text(page, "#film-confirm-text"), /Every send needs its own estimate.*did not fail: 2\./);
    assert.equal(await cannotSend(page), true);
    await page.evaluate(() => { const b = document.getElementById("film-real"); b.disabled = false; b.click(); });   // no tick: nothing goes out
    assert.equal(sends().length, count);
    assert.equal(await cannotSend(page), true);
  } },
  { name: "switch off again: the entry disappears, the shot goes back to the default engine, no key in any request, no real host called", async run({ page, assert }) {
    await openAdv(page);
    await page.uncheck("#adv-successor-on"); await page.check("#adv-consent"); await page.click("#adv-apply");
    assert.ok(!(await engines(page)).includes(SUCC));
    assert.equal(await page.isHidden("#film-send-engine"), true);
    const n = log.length;
    await page.evaluate(() => { const b = document.getElementById("film-real"); b.disabled = false; b.click(); });
    assert.equal(log.length, n, "a forced click sends nothing");
    for (const l of log) { assert.ok(!l.url.includes(TOKEN) && !/token|key|secret/i.test(l.url), l.url); assert.ok(!l.body.includes(TOKEN), "body of " + l.url); }
    assert.deepEqual(realHostCalls, []);
  } },
];

const r = await runPage(steps, { beforeGoto, initScript: fakeBridge, screenshot: "filmwan30.png" });
mock.close();
process.exit(r.ok ? 0 : 1);
