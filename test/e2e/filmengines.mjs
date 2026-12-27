// e2e for the Film step's "Make it real" button and its swappable engines, with a FAKE bridge and a FAKE local router (node http on 127.0.0.1).
// Proves: a new shot gets an engine that can send; one button prepares the shot and shows a labelled estimate; nothing is sent without the tick;
// a failed send is not counted and does not block the next; the Modal first/last frame request is exactly the router's shape; a clip that comes back
// as data plays only when Play is pressed; the Alibaba route records ONE shot, not the whole shoot; and no real host is called.
// No engine is run: the "finished clip" is the shot clip this very page recorded and uploaded to the fake router.
import http from "node:http";
import { runPage } from "./page.mjs";

// updated: there is one button now. "Cannot send" = nothing is confirmed, and with the estimate on screen the button is also off.
const cannotSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "false" && ((await page.isHidden("#film-confirm")) || (await page.isDisabled("#film-real")));
const canSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "true" && (await page.isEnabled("#film-real"));
const ROUTER = "https://syok-ai-router.hosehmanagement.workers.dev";   // the host the page's policy already allows
const TOKEN = "FAKE-TOKEN-ZZZ-0000";
const RESULT = "https://result-fixture.aliyuncs.com/out/fake-result.mp4";   // text only: nothing ever requests it
const JOB = "eyJmYWtlIjoiam9iIn0" + "a".repeat(100);                         // longer than an Alibaba task id, like the router's

const log = [];
const state = { clip: null, modalMode: "fail", polls: 0 };
const mock = http.createServer((req, res) => {
  const chunks = []; req.on("data", (c) => chunks.push(c)); req.on("end", () => {
    const raw = Buffer.concat(chunks), body = req.url.startsWith("/v1/qwen/stage") ? "" : raw.toString();
    log.push({ method: req.method, url: req.url, auth: req.headers.authorization || "", body });
    const send = (o, code = 200) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.method === "POST" && req.url === "/v1/qwen/stage") { state.clip = raw; return send({ url: "oss://dashscope-instant/fake0001/shot.mp4", expiresHours: 48 }); }
    if (req.method === "POST" && req.url === "/v1/qwen/repaint") return send({ taskId: "task-fake0001" });
    if (req.method === "GET" && req.url === "/v1/qwen/video/task-fake0001") return send({ state: "done", videoUrl: RESULT, error: null });
    if (req.method === "POST" && req.url === "/v1/gen/run") {
      state.polls = 0;
      if (state.modalMode === "fail") return send({ error: "Modal couldn't make this one (fixture)." }, 502);
      return send({ pending: true, status: "queued", job: JOB });
    }
    if (req.method === "GET" && req.url === "/v1/gen/job?job=" + JOB) {
      state.polls += 1;
      if (state.polls < 2) return send({ pending: true, status: "processing", job: JOB });
      return send({ url: "data:video/mp4;base64," + state.clip.toString("base64") });
    }
    send({ error: "not found" }, 404);
  });
});
await new Promise((r) => mock.listen(0, "127.0.0.1", r));
const mockBase = `http://127.0.0.1:${mock.address().port}`;
const realHostCalls = [];

const fakeBridge = () => {
  const ROUTER = "https://syok-ai-router.hosehmanagement.workers.dev", TOKEN = "FAKE-TOKEN-ZZZ-0000";
  const api = async (path, opts = {}) => {      // same shape as site/bridge.js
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
const posts = (path) => log.filter((l) => l.method === "POST" && l.url === path);
const panel = (page, name) => page.getAttribute("#film-panel", name);
const force = (page) => page.evaluate(() => { const b = document.getElementById("film-real"); b.disabled = false; b.click(); });
const taskIs = (page, s) => page.waitForFunction((v) => document.getElementById("film-panel").dataset.task === v, s);

const steps = [
  { name: "a new shot gets an engine that can send; the list leads with it and offers no engine that cannot send", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    await page.evaluate(() => { document.getElementById("film-panel").dataset.pollMs = "100"; });
    assert.equal(await page.inputValue("#film-engine"), "h3-modal");   // updated: the new default
    const opts = await page.$$eval("#film-engine option", (o) => o.map((x) => ({ value: x.value, label: x.textContent, off: x.disabled })));
    assert.equal(opts[0].value, "h3-modal");   // updated: the new default is listed first
    assert.ok(!opts.some((o) => o.off || /not built/.test(o.label)), "no switched-off entry");   // updated: was "ends with the disabled depth-guided entry"
    await page.selectOption("#film-engine", "modal-ltx-frames");   // updated: this file is about the LTX engine, which is now picked by hand
    assert.equal(await page.isEnabled("#film-real"), true);
    assert.match(await text(page, "#film-engine-note"), /camera move between the two pictures is NOT guaranteed/);
    assert.equal(log.length, 0);
  } },
  { name: "Make it real without pictures draws the shot's first and last frame and says what is missing; nothing is sent", async run({ page, assert }) {
    await page.click("#film-real");
    await page.waitForFunction(() => /Attach a realistic start picture/.test(document.getElementById("film-status").textContent));
    for (const id of ["#film-frame-start", "#film-frame-end"]) assert.match(await page.getAttribute(id, "src"), /^data:image\/png;base64,/, id);
    assert.notEqual(await page.getAttribute("#film-frame-start", "src"), await page.getAttribute("#film-frame-end", "src"), "the camera or cast moved");
    assert.equal(await page.isHidden("#film-confirm"), true);
    await force(page);
    assert.equal(log.length, 0);
  } },
  { name: "the Alibaba route: one button records THIS shot only, saves it, and shows the estimate; no engine job before the tick", async run({ page, assert }) {
    await page.locator("#film-list li:nth-child(3) button").click();
    await page.selectOption("#film-engine", "alibaba-wan21-vace-plus");
    await page.click("#film-real");
    await page.waitForSelector("#film-confirm:not([hidden])", { timeout: 90000 });
    assert.equal(posts("/v1/qwen/stage").length, 1);
    assert.equal(posts("/v1/qwen/repaint").length, 0);
    assert.equal(state.clip.subarray(4, 8).toString(), "ftyp");
    const seconds = Number(/: ([\d.]+) s,/.exec(await text(page, "#film-list li:nth-child(3) button"))[1]);
    const frames = Number(await panel(page, "data-shot-clip-frames"));
    assert.equal(frames, Math.round(seconds * 24));
    assert.ok(frames < 240, "not the whole 10 s shoot");
    assert.match(await text(page, "#film-confirm-text"), /estimate, not measured/);
    assert.equal(await cannotSend(page), true);
    await force(page);
    assert.equal(posts("/v1/qwen/repaint").length, 0);
    await page.check("#film-confirm-check");
    await page.click("#film-real");
    await taskIs(page, "done");
    assert.equal(posts("/v1/qwen/repaint").length, 1);
    assert.equal(JSON.parse(posts("/v1/qwen/repaint")[0].body).videoUrl, "oss://dashscope-instant/fake0001/shot.mp4");
    assert.equal(await panel(page, "data-sends"), "1");
  } },
  { name: "Modal: attach two pictures, Make it real shows the labelled estimate with the GPU rate and its date; Send stays off until the tick", async run({ page, assert }) {
    await page.locator("#film-list li:nth-child(1) button").click();
    const a = await page.screenshot({ clip: { x: 0, y: 0, width: 320, height: 180 } }), b = await page.screenshot({ clip: { x: 40, y: 40, width: 320, height: 180 } });
    await page.setInputFiles("#film-picture-start", { name: "start.png", mimeType: "image/png", buffer: a });
    await page.setInputFiles("#film-picture-end", { name: "end.png", mimeType: "image/png", buffer: b });
    await page.waitForFunction(() => document.getElementById("film-picture-start-view").src.startsWith("data:image/jpeg") && document.getElementById("film-picture-end-view").src.startsWith("data:image/jpeg"));
    await page.fill("#film-prompt", "The street wakes up."); await page.dispatchEvent("#film-prompt", "change");
    await page.click("#film-real");
    await page.waitForSelector("#film-confirm:not([hidden])");
    const t = await text(page, "#film-confirm-text");
    for (const re of [/estimate, not measured/, /US\$0\.04/, /US\$0\.000747 a second/, /modal\.com\/pricing, read 24 Dec 2026/, /camera move between the two pictures is not guaranteed/, /Words sent: The street wakes up\./]) assert.match(t, re);
    assert.equal(await cannotSend(page), true);
    await force(page);
    assert.match(await text(page, "#film-status"), /Confirm the send first/);
    assert.equal(posts("/v1/gen/run").length, 0);
  } },
  { name: "a failed send is not counted and does not block the next one", async run({ page, assert }) {
    state.modalMode = "fail";
    await page.check("#film-confirm-check");
    await page.click("#film-real");
    await page.waitForFunction(() => /This failed send is not counted/.test(document.getElementById("film-status").textContent));
    assert.equal(posts("/v1/gen/run").length, 1);
    assert.equal(await panel(page, "data-sends"), "1", "still only the Alibaba one");
    assert.equal(await page.isEnabled("#film-real"), true);
    assert.equal(await cannotSend(page), true, "the confirmation was used up");
  } },
  { name: "Modal send: exactly the router's request; the job is polled; the data: clip is not loaded until Play is pressed", async run({ page, assert }) {
    state.modalMode = "ok";
    await page.click("#film-real");
    await page.waitForSelector("#film-confirm:not([hidden])");
    await page.check("#film-confirm-check");
    await page.click("#film-real");
    await taskIs(page, "done");
    assert.equal(posts("/v1/gen/run").length, 2);
    const start = posts("/v1/gen/run")[1], body = JSON.parse(start.body);
    assert.deepEqual(Object.keys(body), ["provider", "model", "raw", "prompt", "images", "lastImage", "aspect", "duration", "resolution"]);
    assert.equal(body.provider, "modal"); assert.equal(body.model, "ltx-i2v"); assert.equal(body.raw, true); assert.ok(body.prompt.startsWith("The street wakes up."));
    assert.equal(body.images.length, 1); assert.match(body.images[0], /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/); assert.match(body.lastImage, /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/); assert.notEqual(body.images[0], body.lastImage);
    assert.equal(body.aspect, "16:9"); assert.ok(body.duration === 3 || body.duration === 5); assert.equal(body.resolution, "480p");
    assert.equal(start.auth, "Bearer " + TOKEN);
    assert.equal(log.filter((l) => l.method === "GET" && l.url === "/v1/gen/job?job=" + JOB).length, 2);
    assert.equal(await panel(page, "data-sends"), "2");
    assert.match(await text(page, "#film-result"), /Finished clip from your Modal account \(\d+\.\d MB\)/);
    assert.ok(!(await text(page, "#film-task")).includes(JOB), "no job code on screen");
    assert.equal(await page.getAttribute("#film-result-video", "src"), null);
    assert.equal(await page.isHidden("#film-result-video"), true);
    await page.click("#film-result-play");
    assert.match(await page.getAttribute("#film-result-video", "src"), /^blob:/);
    await page.waitForFunction(() => document.getElementById("film-result-video").videoWidth > 0);
    const dl = page.waitForEvent("download"); await page.click("#film-result-save");
    assert.equal((await dl).suggestedFilename(), "Finished clip.mp4");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.clipChecked !== "");   // the clip check ran on the result
    // the finished clip is also kept in the Library (record in this browser's storage, the file in its database)
    await page.waitForFunction(() => /finished video/.test(localStorage.getItem("syok-open-world:library") || Object.values(localStorage).join("")));
  } },
  { name: "no token in any address or body, no picture or token stored, no real host called", async run({ page, assert }) {
    for (const l of log) assert.ok(!l.url.includes(TOKEN) && !l.body.includes(TOKEN), l.url);
    assert.equal(log.filter((l) => l.auth).length, log.length);
    const dump = await page.evaluate(() => JSON.stringify({ l: Object.entries(localStorage), s: Object.entries(sessionStorage), c: document.cookie }));
    assert.ok(!dump.includes(TOKEN) && !dump.includes("data:image") && !dump.includes("data:video") && !dump.includes("fake0001"));
    assert.deepEqual(realHostCalls, []);
  } },
  { name: "screenshots: desktop 1366 by 768 and phone 390 by 844, with no sideways scroll", async run({ page, assert }) {
    for (const [w, h, name] of [[1366, 768, "filmengines-desktop.png"], [390, 844, "filmengines-phone.png"]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.locator("#film-real").scrollIntoViewIfNeeded();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, name);
      await page.screenshot({ path: new URL("out/" + name, import.meta.url).pathname });
      await page.locator("#film-result").scrollIntoViewIfNeeded();
      await page.screenshot({ path: new URL("out/result-" + name, import.meta.url).pathname });
    }
  } },
];

const r = await runPage(steps, { beforeGoto, initScript: fakeBridge, screenshot: "filmengines.png", timeout: 90000, expectedFailures: [/HTTP 502: .*\/v1\/gen\/run/, { browser: "chromium", re: /console error: Failed to load resource.*502/ }] });
mock.close();
process.exit(r.ok ? 0 : 1);
