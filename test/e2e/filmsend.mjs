// e2e for sending from the Film step (Alibaba route), with a FAKE bridge and a FAKE local router (a node http server on 127.0.0.1).
// The page never reaches a real host: every request is intercepted, the router host in the page's own policy is answered by the local mock,
// and any other host is aborted and counted (that count must be 0). Proves: nothing is sent before the confirm step, the confirm step shows the
// labelled estimate, no key or token is in any request address or in the page's storage, polling reaches done and failed, every send needs its own
// confirm, and a failed send is not counted. updated: the silent 2-sends-per-tab cap is gone (owner plan item 1).
import http from "node:http";
import { runPage } from "./page.mjs";

// updated: there is one button now. "Cannot send" = nothing is confirmed, and with the estimate on screen the button is also off.
const cannotSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "false" && ((await page.isHidden("#film-confirm")) || (await page.isDisabled("#film-real")));
const canSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "true" && (await page.isEnabled("#film-real"));
const ROUTER = "https://syok-ai-router.hosehmanagement.workers.dev";   // the host the page's policy already allows (bridge.js calls it)
const TOKEN = "FAKE-TOKEN-ZZZ-0000";                                    // exists only inside the fake bridge's header; it must never reach a URL or storage
const LINK = "https://files.example.com/m/clip1.mp4";
const RESULT = "https://result-fixture.aliyuncs.com/out/fake-result.mp4";   // text only: nothing ever requests it

const log = [];                  // every request the mock router received
const state = { mode: "done", polls: 0 };
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => {
    log.push({ method: req.method, url: req.url, auth: req.headers.authorization || "", body });
    const send = (o, code = 200) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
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
const reviewable = (page) => page.getAttribute("#film-panel", "data-reviewable").then((v) => v === "true");
const sends = () => log.filter((l) => l.method === "POST");
const FILE = { name: "Whitebox clip.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(2048) };

const steps = [
  { name: "setup: Starter shoot, Alibaba engine, Make draft; Send is off and says what is missing; nothing requested", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    await page.evaluate(() => { document.getElementById("film-panel").dataset.pollMs = "100"; });
    assert.equal(await page.isHidden("#film-send-box"), true);                                   // other engines: no send box
    await page.selectOption("#film-engine", "alibaba-wan21-vace-plus");
    assert.equal(await page.isVisible("#film-send-box"), true);
    assert.equal(await cannotSend(page), true);
    assert.match(await text(page, "#film-send-missing"), /Missing: Make a draft first/);
    await page.click("#film-make-draft");
    assert.equal(await cannotSend(page), true);
    assert.match(await text(page, "#film-send-missing"), /Missing: Choose the clip file.*The clip link is empty/);
    assert.equal(await reviewable(page), false);   // updated: there is no second "Review before sending" button any more
    assert.equal(await page.locator("#film-review").count(), 0);
    assert.equal(log.length, 0);
  } },
  { name: "bad clip or link keeps Review and Send off, with the reason in plain words", async run({ page, assert }) {
    await page.setInputFiles("#film-clip-file", { name: "clip.mov", mimeType: "video/quicktime", buffer: Buffer.alloc(10) });
    assert.match(await text(page, "#film-send-missing"), /must be an MP4/);
    await page.setInputFiles("#film-clip-file", FILE);
    await page.fill("#film-clip-link", "http://files.example.com/m/clip1.mp4");
    assert.match(await text(page, "#film-send-missing"), /public https link/);
    await page.fill("#film-clip-link", "https://files.example.com/m/clip1.png");
    assert.match(await text(page, "#film-send-missing"), /\.mp4/);
    assert.equal(await reviewable(page), false); assert.equal(await cannotSend(page), true);
    await page.click("#film-real");                                                  // updated: the first press of the one button shows no estimate either
    assert.equal(await page.isHidden("#film-confirm"), true); assert.match(await text(page, "#film-status"), /Not ready yet:.*\.mp4/);
    await page.fill("#film-clip-link", LINK);
    assert.equal(await reviewable(page), true);
    assert.equal(await cannotSend(page), true);                                      // a good link alone is not enough: no confirm yet
    assert.match(await text(page, "#film-send-missing"), /press "Make it real"/);
    assert.equal(log.length, 0);
  } },
  { name: "Review shows the labelled estimate; Send stays off and a forced click sends nothing until the box is ticked", async run({ page, assert }) {
    await page.click("#film-real");                                                  // updated: first press = the estimate (was "Review before sending")
    const t = await text(page, "#film-confirm-text");
    assert.match(t, /estimate, not measured/); assert.ok(t.includes(LINK)); assert.match(t, /Every send needs its own estimate, your tick/); assert.match(t, /did not fail: 0\./); assert.match(t, /your own Alibaba key/); // updated: was "send 1 of 2"
    assert.equal(await page.isVisible("#film-confirm"), true);
    assert.equal(await cannotSend(page), true);
    await page.evaluate(() => { const b = document.getElementById("film-real"); b.disabled = false; b.click(); });   // force past the disabled button: the handler itself must refuse
    assert.equal(await cannotSend(page), true);                                      // and the page puts the button back off
    assert.match(await text(page, "#film-status"), /Confirm the send first/);
    assert.equal(log.length, 0);
    await page.check("#film-confirm-check");
    assert.equal(await canSend(page), true);
    assert.match(await text(page, "#film-send-missing"), /^Ready: this exact request was confirmed/);
    await page.fill("#film-clip-link", LINK);                       // editing the link (even to the same text) drops the confirmation
    assert.equal(await cannotSend(page), true); assert.equal(await page.isHidden("#film-confirm"), true);
    assert.equal(await page.isChecked("#film-confirm-check"), false);
    assert.equal(log.length, 0);
  } },
  { name: "send 1 (fixture says failed): one request goes out, the poll reaches failed, and the reason is shown", async run({ page, assert }) {
    state.mode = "failed";
    await page.click("#film-real"); await page.check("#film-confirm-check");
    await page.click("#film-real");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.task === "failed");
    assert.equal(sends().length, 1);
    const start = sends()[0];
    assert.equal(start.url, "/v1/qwen/repaint");
    const body = JSON.parse(start.body);
    assert.deepEqual(Object.keys(body).sort(), ["control", "prompt", "seconds", "strength", "videoUrl"]);
    assert.equal(body.videoUrl, LINK); assert.equal(body.control, "depth"); assert.equal(body.strength, 1); assert.ok(body.prompt.length > 0);
    assert.equal(start.auth, "Bearer " + TOKEN);                                                  // the bridge, not the panel, added it
    assert.ok(log.filter((l) => l.method === "GET").length >= 2);
    assert.match(await text(page, "#film-task"), /Take 1: failed\. Free quota used up \(fixture\)\./);
    assert.equal(await page.isHidden("#film-result"), true);
    assert.equal(await page.getAttribute("#film-panel", "data-sends"), "0"); // updated: a failed send is not counted (was "1")
    assert.equal(await cannotSend(page), true);                                      // the confirmation was used up by that send
    assert.equal(await page.isHidden("#film-confirm"), true);
  } },
  { name: "send 2 (fixture says done): poll reaches done and the returned clip link is shown, once", async run({ page, assert }) {
    state.mode = "done";
    await page.click("#film-real");
    assert.match(await text(page, "#film-confirm-text"), /did not fail: 0\./); // updated: the failed one is not counted (was "send 2 of 2")
    await page.check("#film-confirm-check");
    await page.click("#film-real");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.task === "done");
    assert.equal(sends().length, 2);
    assert.equal(await page.isVisible("#film-result"), true);
    assert.ok((await text(page, "#film-result")).includes(RESULT));
    assert.match(await text(page, "#film-status"), /Alibaba finished the clip/);
    assert.equal(await page.getAttribute("#film-panel", "data-sends"), "1"); // updated: only the send that did not fail (was "2")
  } },
  // updated: this step was "a third send is refused" (2 per tab). Now: a take with a result is still not sent again, and a new draft can be sent with a new confirm.
  { name: "no cap: a take with its result is not sent again; a new draft needs its own confirm and then sends once; the tab keeps a count only", async run({ page, assert }) {
    assert.equal(await reviewable(page), false);
    assert.match(await text(page, "#film-send-missing"), /This take already has its result/);
    let before = log.length;
    await page.evaluate(() => { const b = document.getElementById("film-real"); b.disabled = false; b.click(); });   // forced: at most a new draft and its estimate, never a send
    assert.equal(log.length, before);
    await page.click("#film-retake"); await page.click("#film-make-draft");
    await page.click("#film-real");
    assert.match(await text(page, "#film-confirm-text"), /did not fail: 1\./);
    before = log.length;
    await page.evaluate(() => { const b = document.getElementById("film-real"); b.disabled = false; b.click(); });   // no tick: nothing goes out
    assert.equal(log.length, before);
    await page.check("#film-confirm-check"); await page.click("#film-real");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.task === "done");
    assert.equal(sends().length, 3);
    assert.equal(await page.getAttribute("#film-panel", "data-sends"), "2");
    assert.equal(await page.evaluate(() => window.sessionStorage.getItem("syok_film_sends")), "2");
  } },
  { name: "the Activity log holds one row when each send starts and one when it ends, with the estimate that was shown", async run({ page, assert }) {
    const rows = await page.evaluate(() => JSON.parse(localStorage.getItem("syok-open-world:activity:log") || "[]"));
    const film = (Array.isArray(rows) ? rows : rows.rows || []).filter((r) => r.task === "Film: send to engine");
    assert.deepEqual(film.map((r) => r.status), ["Succeeded", "Started", "Succeeded", "Started", "Failed", "Started"]);   // newest first
    assert.ok(film.every((r) => r.detail.includes("US$")), JSON.stringify(film.map((r) => r.detail)));
    assert.ok(!JSON.stringify(film).includes(TOKEN) && !JSON.stringify(film).includes(LINK));
  } },
  { name: "no key or token in any request address, request body or storage; the page called no real host", async run({ page, assert, url }) {
    for (const l of log) { assert.ok(!l.url.includes(TOKEN) && !/token|key|secret/i.test(l.url), l.url); assert.ok(!l.body.includes(TOKEN) && !/token|key|secret/i.test(l.body), "body of " + l.url); }
    assert.equal(log.filter((l) => l.auth).length, log.length);                                   // every call carried the bridge's header, nowhere else
    const dump = await page.evaluate(() => JSON.stringify({ l: Object.entries(localStorage), s: Object.entries(sessionStorage), c: document.cookie }));
    assert.ok(!dump.includes(TOKEN), "token found in storage");
    assert.deepEqual(JSON.parse(dump).s.map((e) => e[0]).filter((k) => k.startsWith("syok_film")), ["syok_film_sends"]);
    assert.ok(!dump.includes(LINK), "the link is not stored");
    assert.deepEqual(realHostCalls, []);
    assert.equal(log.filter((l) => l.method === "GET").every((l) => /^\/v1\/qwen\/video\/task-fake0001$/.test(l.url)), true);
  } },
];

const r = await runPage(steps, { beforeGoto, initScript: fakeBridge, screenshot: "filmsend.png" });
mock.close();
process.exit(r.ok ? 0 : 1);
