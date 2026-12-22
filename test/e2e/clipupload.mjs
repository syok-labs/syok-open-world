// e2e for Film "Upload clip", with a FAKE bridge and a FAKE local router (node http server on 127.0.0.1). The page never reaches a real host.
// It really records the starter shoot (software GL), then proves: the Upload button is off before a clip exists, the uploaded bytes are exactly the
// recorded MP4 (ftyp, same size as the recorder reported), the request is PUT /v1/store/files?name=...mp4 with Content-Type video/mp4 and the bridge's
// header, the returned https link fills the link box, the paste box still works, a router refusal is shown in plain words and leaves the link alone,
// and NOTHING is sent to the Alibaba route (no /v1/qwen request at all) because Send still needs Review and the confirm box.
import http from "node:http";
import { runPage } from "./page.mjs";

const ROUTER = "https://syok-ai-router.hosehmanagement.workers.dev";
const TOKEN = "FAKE-TOKEN-ZZZ-0000";
const URL_BACK = "https://syok-ai-router.hosehmanagement.workers.dev/m/fakeid01.mp4";
const log = [];
const state = { mode: "ok" };
const mock = http.createServer((req, res) => {
  const chunks = []; req.on("data", (c) => chunks.push(c)); req.on("end", () => {
    const body = Buffer.concat(chunks);
    log.push({ method: req.method, url: req.url, auth: req.headers.authorization || "", type: req.headers["content-type"] || "", body });
    const send = (o, code = 200) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.method === "PUT" && req.url.startsWith("/v1/store/files?")) {
      if (state.mode === "toobig") return send({ error: "too_big", message: "That file is over 25 MB (paid plans allow 90 MB). Shrink or trim it first." }, 413);
      if (state.mode === "nolink") return send({ file: { name: "x.mp4" } }, 201);
      return send({ file: { id: "fakeid01", name: "Whitebox clip.mp4", url: URL_BACK, size: body.length }, usedBytes: body.length, quotaBytes: 1e9 }, 201);
    }
    send({ error: "not found" }, 404);
  });
});
await new Promise((r) => mock.listen(0, "127.0.0.1", r));
const mockBase = `http://127.0.0.1:${mock.address().port}`;
const realHostCalls = [];

const fakeBridge = () => {
  const ROUTER = "https://syok-ai-router.hosehmanagement.workers.dev", TOKEN = "FAKE-TOKEN-ZZZ-0000";
  const api = async (path, opts = {}) => {      // same shape as site/bridge.js: JSON default Content-Type that opts.headers replaces, bearer added here
    const r = await fetch(ROUTER + path, { ...opts, headers: { "Content-Type": "application/json", Authorization: "Bearer " + TOKEN, ...(opts.headers || {}) } });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.message || data.error || "Request failed (" + r.status + ")"), { status: r.status });
    return data;
  };
  const fake = { signedIn: () => true, isPaid: () => true, api, signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};

const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    realHostCalls.push(u); return route.abort();
  });
  await page.route(ROUTER + "/**", async (route) => {
    const rq = route.request(), u = new URL(rq.url());
    const r = await fetch(mockBase + u.pathname + u.search, { method: rq.method(), headers: rq.headers(), body: rq.method() === "GET" ? undefined : rq.postDataBuffer() });
    await route.fulfill({ status: r.status, contentType: "application/json", body: await r.text(), headers: { "access-control-allow-origin": "*" } });
  });
};
const text = (page, sel) => page.locator(sel).innerText();
const puts = () => log.filter((l) => l.method === "PUT");
let recorded = null;

const steps = [
  { name: "before any recording: Upload clip is off and says to record first; nothing requested", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    await page.selectOption("#film-engine", "alibaba-wan21-vace-plus");
    assert.equal(await page.isVisible("#film-upload"), true);
    assert.equal(await page.isDisabled("#film-upload"), true);
    assert.match(await text(page, "#film-upload-note"), /Press Record in the Shoot panel first, or paste a link/);
    assert.equal(log.length, 0);
  } },
  { name: "record the starter shoot for real; the clip is kept in memory and Upload clip turns on, still nothing sent", async run({ page, assert }) {
    await page.click("#record");
    await page.waitForFunction(() => document.documentElement.dataset.recorded || /Recording stopped|cannot write any video/.test(document.getElementById("record-status").textContent), null, { timeout: 280000 });
    recorded = JSON.parse(await page.evaluate(() => document.documentElement.dataset.recorded || "null"));
    assert.ok(recorded && recorded.clipBytes > 1000, "the page did not record: " + await text(page, "#record-status"));
    await page.waitForFunction(() => !document.getElementById("film-upload").disabled);
    assert.match(await text(page, "#film-upload-note"), /Ready: "Whitebox clip\.mp4"/);
    assert.equal(log.length, 0);
    assert.equal(await page.inputValue("#film-clip-link"), "");
  } },
  { name: "Upload clip: one PUT with the exact recorded bytes, and the returned link fills the link box", async run({ page, assert }) {
    await page.click("#film-upload");
    await page.waitForFunction(() => document.getElementById("film-clip-link").value !== "");
    assert.equal(puts().length, 1);
    const p = puts()[0];
    assert.equal(p.url, "/v1/store/files?name=Whitebox%20clip.mp4");
    assert.equal(p.type, "video/mp4");
    assert.equal(p.auth, "Bearer " + TOKEN);
    assert.equal(p.body.length, recorded.clipBytes, "uploaded size equals the recorder's clip size");
    assert.equal(p.body.subarray(4, 8).toString("latin1"), "ftyp");
    assert.equal(await page.inputValue("#film-clip-link"), URL_BACK);
    assert.match(await text(page, "#film-status"), /Clip saved to your own storage.*Nothing was sent to an engine/);
    assert.equal(await page.isDisabled("#film-send"), true);                                      // upload is not a send: Review and confirm are still needed
  } },
  { name: "nothing goes to the Alibaba route: Send stays off until Review and the confirm box, and no /v1/qwen request exists", async run({ page, assert }) {
    await page.click("#film-make-draft");
    await page.setInputFiles("#film-clip-file", { name: "Whitebox clip.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(2048) });
    assert.equal(await page.isEnabled("#film-review"), true);
    assert.equal(await page.isDisabled("#film-send"), true);
    assert.match(await text(page, "#film-send-missing"), /press "Review before sending"/);
    assert.equal(log.filter((l) => l.url.startsWith("/v1/qwen")).length, 0);
  } },
  { name: "router refuses (too big): the router's plain words are shown and the link box is left as it was", async run({ page, assert }) {
    state.mode = "toobig"; await page.fill("#film-clip-link", "https://files.example.com/m/mine.mp4");
    await page.click("#film-upload");
    await page.waitForFunction(() => /over 25 MB/.test(document.getElementById("film-status").textContent));
    assert.equal(puts().length, 2);
    assert.equal(await page.inputValue("#film-clip-link"), "https://files.example.com/m/mine.mp4");
    assert.equal(await page.isEnabled("#film-upload"), true);                                     // the owner can try again or paste a link
  } },
  { name: "answer without a link: plain error, nothing filled; then the paste box still works", async run({ page, assert }) {
    state.mode = "nolink"; await page.fill("#film-clip-link", "");
    await page.click("#film-upload");
    await page.waitForFunction(() => /no public https link came back/.test(document.getElementById("film-status").textContent));
    assert.equal(await page.inputValue("#film-clip-link"), "");
    await page.fill("#film-clip-link", "https://files.example.com/m/pasted.mp4");
    assert.equal(await page.isEnabled("#film-review"), true);
  } },
  { name: "no key or token in any request address, nothing stored, no real host, no Alibaba request", async run({ page, assert }) {
    for (const l of log) assert.ok(!l.url.includes(TOKEN) && !/token|key|secret/i.test(l.url), l.url);
    assert.equal(log.filter((l) => l.auth).length, log.length);
    const dump = await page.evaluate(() => JSON.stringify({ l: Object.entries(localStorage), s: Object.entries(sessionStorage), c: document.cookie }));
    assert.ok(!dump.includes(TOKEN) && !dump.includes("fakeid01"), "token or link found in storage");
    assert.deepEqual(realHostCalls, []);
    assert.equal(log.every((l) => l.method === "PUT" && l.url.startsWith("/v1/store/files?")), true);
  } },
];

const r = await runPage(steps, { beforeGoto, initScript: fakeBridge, screenshot: "clipupload.png", timeout: 290000, expectedFailures: [/HTTP 413: .*\/v1\/store\/files/, /console error: Failed to load resource.*413/] });
mock.close();
process.exit(r.ok ? 0 : 1);
