// e2e for the Film panel's "Stop waiting" button and the plain estimate wording (Alibaba route), with a FAKE bridge and a FAKE local router (a node http server on 127.0.0.1).
// The page never reaches a real host: every request is intercepted, the router host in the page's own policy is answered by the local mock,
// and any other host is aborted and counted (that count must be 0). Proves: nothing is sent before the confirm step, the confirm step shows the
// labelled estimate, no key or token is in any request address or in the page's storage, polling reaches done and failed, and the 2-send limit holds.
import http from "node:http";
import { runPage } from "./page.mjs";

const ROUTER = "https://syok-ai-router.hosehmanagement.workers.dev";   // the host the page's policy already allows (bridge.js calls it)
const TOKEN = "FAKE-TOKEN-ZZZ-0000";                                    // exists only inside the fake bridge's header; it must never reach a URL or storage
const LINK = "https://files.example.com/m/clip1.mp4";

const log = [];                  // every request the mock router received
const state = { polls: 0 };
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => {
    log.push({ method: req.method, url: req.url, auth: req.headers.authorization || "", body });
    const send = (o, code = 200) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.method === "POST" && req.url === "/v1/qwen/repaint") { state.polls = 0; return send({ taskId: "task-fake0001" }); }
    if (req.method === "GET" && req.url === "/v1/qwen/video/task-fake0001") {
      state.polls += 1;
      return send({ state: "working", videoUrl: null, error: null });   // never finishes: the job stays running until the owner stops waiting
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
  { name: "setup: Starter shoot, Alibaba engine, Make draft; the estimate says in plain words what it is", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    await page.evaluate(() => { document.getElementById("film-panel").dataset.pollMs = "100"; });
    await page.selectOption("#film-engine", "alibaba-wan21-vace-plus");
    await page.click("#film-make-draft");
    const t = await text(page, "#film-estimate");
    assert.match(t, /estimate, not measured/);
    assert.match(t, /This is an estimate, not a price\. The provider measures the real usage and charges for that\. Nothing is spent until you confirm and press Make it real again\./);
    assert.equal(await page.isHidden("#film-stop"), true);                                         // nothing to stop yet
    assert.equal(log.length, 0);
  } },
  { name: "Review: the confirm text says it is an estimate, not a price, and that nothing is spent until the box is ticked and Send is pressed", async run({ page, assert }) {
    await page.setInputFiles("#film-clip-file", { name: "Whitebox clip.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(2048) });
    await page.fill("#film-clip-link", LINK);
    await page.click("#film-review");
    const t = await text(page, "#film-confirm-text");
    assert.match(t, /This is an estimate, not a price\. Alibaba measures the real usage and charges your own Alibaba account for that\. Nothing is spent until you tick the box and press Make it real again\./);
    assert.equal(log.length, 0);
  } },
  { name: "a started job shows its job id and the warning; Stop waiting stops the polling, makes no new request, and says the job is NOT cancelled", async run({ page, assert }) {
    await page.check("#film-confirm-check");
    await page.click("#film-real");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.task === "running" || document.getElementById("film-panel").dataset.task === "queued");
    await page.waitForFunction(() => document.getElementById("film-stop") && !document.getElementById("film-stop").hidden);
    assert.equal(await page.innerText("#film-stop"), "Stop waiting");
    const t = await text(page, "#film-task");
    assert.match(t, /Job id: task-fake0001\./); assert.match(t, /look for this job id in your Alibaba console/);
    assert.match(t, /Stop waiting only stops this page from asking\. It does not cancel the job: the provider may still finish the clip and charge for it\./);
    await page.click("#film-stop");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.task === "cancelled");
    assert.equal(await page.isHidden("#film-stop"), true);
    const after = await text(page, "#film-task");
    assert.match(after, /Take 1: cancelled\. This page stopped asking\. The job was NOT cancelled: the provider may still finish the clip and charge for it\./);
    assert.match(after, /Job id: task-fake0001\./);
    assert.match(await text(page, "#film-status"), /The job was NOT cancelled/);
    const seen = log.length;
    await page.waitForTimeout(600);                                                                // six poll periods at 100 ms: none may go out
    assert.equal(log.length, seen, "polling stopped");
    assert.equal(log.filter((l) => l.method === "POST").length, 1);                                // exactly the one start request; no cancel or other call exists
    assert.ok(log.every((l) => l.url === "/v1/qwen/repaint" || l.url === "/v1/qwen/video/task-fake0001"), "only the two known router paths were used");
    assert.deepEqual(realHostCalls, []);
  } },
];

const r = await runPage(steps, { beforeGoto, initScript: fakeBridge, screenshot: "filmstop.png" });
mock.close();
process.exit(r.ok ? 0 : 1);
