// e2e for "Check this shot" in the Film panel (software GL, headless Chrome). A saved world whose only camera sits inside a building is loaded;
// the Alibaba route is set up with a fake bridge and a fake local router (127.0.0.1). Proves: the list shows a "Fix first" result before the
// Send button, a blocked shot cannot be sent (even by a forced click) until the camera is moved or "Send anyway" is ticked, a fixed shot sends,
// the existing Review text, confirm box and send count are unchanged, and the page makes zero requests to any outside host.
import http from "node:http";
import { runPage } from "./page.mjs";
import { createWorld } from "../../src/world.mjs";
import { makeEnvelope } from "../../src/storage.mjs";
import { applyOperations } from "../../src/ops.mjs";

// updated: there is one button now. "Cannot send" = nothing is confirmed, and with the estimate on screen the button is also off.
const cannotSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "false" && ((await page.isHidden("#film-confirm")) || (await page.isDisabled("#film-real")));
const canSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "true" && (await page.isEnabled("#film-real"));
const ROUTER = "https://syok-ai-router.hosehmanagement.workers.dev";
const TOKEN = "FAKE-TOKEN-ZZZ-0000";
const LINK = "https://files.example.com/m/clip1.mp4";
const KEY = "syok-open-world:syok-open-world-project";
const log = [], realHostCalls = [];
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => {
    log.push({ method: req.method, url: req.url, body });
    const send = (o, code = 200) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.method === "POST" && req.url === "/v1/qwen/repaint") return send({ taskId: "task-fake0001" });
    if (req.method === "GET" && req.url === "/v1/qwen/video/task-fake0001") return send({ state: "done", videoUrl: "https://result-fixture.aliyuncs.com/out/x.mp4", error: null });
    send({ error: "not found" }, 404);
  });
});
await new Promise((r) => mock.listen(0, "127.0.0.1", r));
const mockBase = `http://127.0.0.1:${mock.address().port}`;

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
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); realHostCalls.push(u); return route.abort(); });
  await page.route(ROUTER + "/**", async (route) => {
    const rq = route.request(), u = new URL(rq.url());
    const r = await fetch(mockBase + u.pathname + u.search, { method: rq.method(), headers: rq.headers(), body: rq.method() === "GET" ? undefined : rq.postData() });
    await route.fulfill({ status: r.status, contentType: "application/json", body: await r.text(), headers: { "access-control-allow-origin": "*" } });
  });
};

const kf = (t, p) => ({ t, position: p, target: [10, 1.5, 0], focalLength: 35 });
function world(cameraAt) {
  const w = createWorld("Check this shot");
  w.layers.build.items.push({ id: "house-1", kind: "house", label: "hand_made", position: [0, 0, 0], params: { width: 8, depth: 6, height: 3 } });
  return applyOperations(w, [{ op: "add_camera", id: "cam-a", name: "Camera A", keyframes: [kf(0, cameraAt), kf(4, cameraAt)] }, { op: "set_cut_list", cuts: [{ camera: "cam-a", start: 0, end: 4 }], duration: 4, fps: 24 }]);
}
async function loadWorld(page, w) {
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, makeEnvelope(w)]);
  await page.click("#load");
  await page.waitForFunction(() => /Loaded your saved project/.test(document.getElementById("status").textContent));
}
const text = (page, sel) => page.locator(sel).innerText();
const sends = () => log.filter((l) => l.method === "POST");
const FILE = { name: "Whitebox clip.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(2048) };
async function readyToSend(page) {              // Review + confirm, exactly as before this feature existed
  await page.click("#film-review");
  await page.check("#film-confirm-check");
}

const steps = [
  { name: "a camera inside a building: the list says Fix first, before the Send button; the summary counts it", async run({ page, assert }) {
    await page.waitForSelector("#film-panel #film-list", { state: "attached" });
    await loadWorld(page, world([1, 1.6, 1]));
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "1");
    await page.evaluate(() => { document.getElementById("film-panel").dataset.pollMs = "100"; });
    await page.selectOption("#film-engine", "alibaba-wan21-vace-plus");
    const items = await page.locator("#film-checks li").allInnerTexts();
    assert.equal(items.length, 7);
    assert.ok(items.some((t) => /^Fix first: Camera A is inside "house-1" at 0 s/.test(t)), items.join(" | "));
    assert.equal(await page.locator('#film-checks li[data-rule="camera_inside_solid"][data-severity="block"][data-ok="false"]').count(), 1);
    assert.match(await text(page, "#film-checks-summary"), /1 problem to fix before sending/);
    assert.equal(await page.isVisible("#film-checks-override-box"), true);
    const order = await page.evaluate(() => { const l = document.getElementById("film-checks"), s = document.getElementById("film-real"); return !!(l.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING); });
    assert.equal(order, true);
    assert.equal(log.length, 0);
  } },
  { name: "blocked: Make draft, clip and link, Review and confirm all work as before, but Send stays off and a forced click sends nothing", async run({ page, assert }) {
    await page.click("#film-make-draft");
    await page.setInputFiles("#film-clip-file", FILE);
    await page.fill("#film-clip-link", LINK);
    await readyToSend(page);
    assert.match(await text(page, "#film-confirm-text"), /estimate, not measured/);
    assert.match(await text(page, "#film-confirm-text"), /did not fail: 0\./); /* updated: was "send 1 of 2"; the 2-sends cap is gone */
    assert.equal(await cannotSend(page), true);
    assert.match(await text(page, "#film-send-missing"), /Check this shot found a problem to fix first/);
    await page.evaluate(() => { const b = document.getElementById("film-real"); b.disabled = false; b.click(); });
    assert.equal(await cannotSend(page), true);
    assert.match(await text(page, "#film-status"), /Check this shot found a problem/);
    assert.equal(sends().length, 0); assert.equal(log.length, 0);
    assert.equal(await page.getAttribute("#film-panel", "data-sends"), "0");
  } },
  { name: "Send anyway: ticking it turns Send on, unticking turns it off again; nothing is sent yet", async run({ page, assert }) {
    await page.check("#film-checks-override");
    assert.equal(await canSend(page), true);
    await page.uncheck("#film-checks-override");
    assert.equal(await cannotSend(page), true);
    assert.equal(log.length, 0);
  } },
  { name: "fixing the camera (moved outside) clears the block and takes the override back; the confirmed shot then sends once", async run({ page, assert }) {
    await page.check("#film-checks-override");
    await loadWorld(page, world([0, 1.6, 20]));                      // same camera id: the shot and its draft are kept
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.checksBlocked === "0");
    assert.equal(await page.locator("#film-checks li[data-ok='false'][data-severity='block']").count(), 0);
    assert.equal(await page.isHidden("#film-checks-override-box"), true);
    assert.equal(await page.isChecked("#film-checks-override"), false);
    assert.match(await text(page, "#film-checks-summary"), /All checks passed|warning/);
    await page.fill("#film-clip-link", LINK);
    await readyToSend(page);
    assert.equal(await canSend(page), true, await text(page, "#film-send-missing"));
    await page.click("#film-real");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.task === "done");
    assert.equal(sends().length, 1);
    assert.equal(await page.getAttribute("#film-panel", "data-sends"), "1");
  } },
  { name: "the page called no real host", async run({ assert }) {
    assert.deepEqual(realHostCalls, []);
    for (const l of log) assert.ok(!l.url.includes(TOKEN) && !l.body.includes(TOKEN));
  } },
];
const r = await runPage(steps, { beforeGoto, initScript: fakeBridge, screenshot: "shotchecks.png" });
mock.close();
process.exit(r.ok ? 0 : 1);
