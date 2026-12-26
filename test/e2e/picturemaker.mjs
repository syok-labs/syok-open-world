// e2e for Picture Maker (#/picture-maker), with a FAKE bridge and a FAKE local router (a node http server on 127.0.0.1). No real call is ever made.
// Proves: the page opens from the sidebar, nothing is sent before the estimate and the tick, Images = N makes N calls, each control shows up in the body,
// errors are shown in plain words and stop the run, results can be downloaded, reused and kept in the Library, no outside request, 390 px has no sideways scroll.
import http from "node:http"; import zlib from "node:zlib";
import { runPage } from "./page.mjs";

const ROUTER = "https://syok-ai-router.hosehmanagement.workers.dev";
const PIC = "https://result-fixture.aliyuncs.com/out/";   // answered inside the test; nothing leaves this machine

// A tiny PNG made here (no downloads).
function png(w, h, rgb) {
  const crc = (b) => { let c, n = ~0; for (const x of b) { c = (n ^ x) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; n = c ^ (n >>> 8); } return (~n) >>> 0; };
  const chunk = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length, 0); o.write(t, 4); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const line = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array(h).fill(line)))), chunk("IEND", Buffer.alloc(0))]);
}

const log = [];
const state = { hasKey: false, failAt: 0, images: 0 };
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => {
    log.push({ method: req.method, url: req.url, body });
    const send = (o, code = 200) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    if (req.method === "GET" && req.url === "/v1/qwen/status") return send({ hasKey: state.hasKey });
    if (req.method === "GET" && req.url === "/v1/keys/free-only") return send({ ok: true, pictures: true });   // updated: the page opens on the free engine, which asks this first
    if (req.method === "POST" && req.url === "/v1/qwen/image") {
      state.images += 1;
      if (state.failAt && state.images >= state.failAt) return send({ error: "Alibaba is rate-limiting this key for a moment. Try again in a few seconds.", status: 429 }, 502);
      return send({ url: `${PIC}pic${state.images}.png`, keyOut: false });
    }
    send({ error: "not found" }, 404);
  });
});
await new Promise((r) => mock.listen(0, "127.0.0.1", r));
const mockBase = `http://127.0.0.1:${mock.address().port}`;
const outside = [];

const fakeBridge = () => {
  const ROUTER = "https://syok-ai-router.hosehmanagement.workers.dev";
  const api = async (path, opts = {}) => {
    const r = await fetch(ROUTER + path, { ...opts, headers: { "Content-Type": "application/json", ...(opts.headers || {}) } });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || "Request failed (" + r.status + ")"), { status: r.status });
    return data;
  };
  const fake = { signedIn: () => localStorage.getItem("test:signed-out") !== "1", isPaid: () => true, api, apiRaw: api, signInUrl: () => "/app/?return=here", ready: async () => {}, account: () => null, workerUrl: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
  localStorage.setItem("test:ran", "1");
};

const beforeGoto = async (page, srv) => {
  const ctx = page.context();   // routes for every tab of this browser context
  await ctx.route("**/*", (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    outside.push(u); return route.abort();
  });
  await ctx.route(PIC + "**", (route) => route.fulfill({ status: 200, contentType: "image/png", body: png(16, 9, [217, 119, 87]) }));
  await ctx.route(ROUTER + "/**", async (route) => {
    const rq = route.request(), u = new URL(rq.url());
    const r = await fetch(mockBase + u.pathname + u.search, { method: rq.method(), headers: { "content-type": "application/json" }, body: rq.method() === "GET" ? undefined : rq.postData() });
    await route.fulfill({ status: r.status, contentType: "application/json", body: await r.text(), headers: { "access-control-allow-origin": "*" } });
  });
};

const R = "#route-picture-maker";
const text = (page, sel) => page.locator(sel).innerText();
const sent = () => log.filter((l) => l.method === "POST").map((l) => JSON.parse(l.body));
const idle = (page) => page.waitForFunction(() => document.getElementById("pm-stop").hidden);
const sendNow = async (page) => { await page.click("#pm-generate"); await page.check("#pm-tick"); await page.click("#pm-send"); await idle(page); };

const steps = [
  { name: "the page opens from the sidebar with its start state; without a key Generate is off and says why", async run({ page, assert }) {
    await page.locator('a[href="#/picture-maker"]:visible, [data-route="picture-maker"]:visible:not(section)').first().click();
    await page.waitForSelector(`${R} #pm-prompt`);
    await page.selectOption("#pm-engine", "alibaba");   // updated: Alibaba is no longer the only engine nor the default; this file tests that engine
    assert.equal(await text(page, "#pm-empty h2"), "Start with a place");
    assert.equal(await page.locator(`${R} .pm-card`).count(), 4);
    assert.equal(await page.getAttribute("#pm-count-4", "aria-pressed"), "true");
    assert.equal(await page.inputValue("#pm-aspect"), "16:9");
    await page.waitForFunction(() => /No Qwen/.test(document.getElementById("pm-why").textContent));
    await page.click("#pm-example-1");
    assert.match(await page.inputValue("#pm-prompt"), /timber tea house/);
    assert.equal(await page.isDisabled("#pm-generate"), true);
    assert.equal(sent().length, 0);
  } },
  { name: "after a key is added, Check again turns Generate on", async run({ page, assert }) {
    state.hasKey = true;
    await page.click("#pm-recheck");
    await page.waitForFunction(() => !document.getElementById("pm-generate").disabled);
    assert.equal(await page.isHidden("#pm-why"), true);
  } },
  { name: "estimate first: Send stays off until the tick, a forced click sends nothing, any change takes the estimate back", async run({ page, assert }) {
    await page.click("#pm-generate");
    assert.match(await text(page, "#pm-estimate"), /4 pictures x US\$0\.035 = about US\$0\.14 \(estimate, not a bill\).*4 December 2026/);
    assert.equal(await page.isDisabled("#pm-send"), true);
    await page.evaluate(() => { const b = document.getElementById("pm-send"); b.disabled = false; b.click(); });
    await page.check("#pm-tick");
    assert.equal(await page.isEnabled("#pm-send"), true);
    await page.click("#pm-count-2");
    assert.equal(await page.isHidden("#pm-confirm"), true);
    await page.click("#pm-generate");
    assert.equal(await page.isChecked("#pm-tick"), false);
    assert.match(await text(page, "#pm-estimate"), /^2 pictures x/);
    await page.click("#pm-cancel");
    assert.equal(sent().length, 0);
  } },
  { name: "Images = 3 makes three calls with the chosen aspect, improve prompt and film lighting in the body; three results show", async run({ page, assert }) {
    await page.fill("#pm-prompt", "A quiet harbour");
    await page.click("#pm-count-3");
    await page.selectOption("#pm-aspect", "9:16");
    await page.click("#pm-light");
    await sendNow(page);
    const b = sent();
    assert.equal(b.length, 3);
    for (const x of b) assert.deepEqual(x, { prompt: "A quiet harbour. Cinematic film lighting, soft warm key light, gentle haze and deep shadows.", model: "qwen-image-2.0", size: "928*1664", promptExtend: true });
    assert.equal(await page.locator(`${R} #pm-grid > li`).count(), 3);
    assert.equal(await page.isHidden("#pm-empty"), true);
    assert.match(await text(page, "#pm-status"), /3 pictures made/);
    await page.waitForFunction(() => [...document.querySelectorAll("#pm-grid img")].every((i) => i.complete && i.naturalWidth === 16));
    assert.match(await text(page, "#pm-grid > li:first-child .pm-prompt-used"), /A quiet harbour/);
  } },
  { name: "switches off: promptExtend false, no lighting phrase, 1:1 size, one call", async run({ page, assert }) {
    await page.click("#pm-light"); await page.click("#pm-improve");
    await page.click("#pm-count-1"); await page.selectOption("#pm-aspect", "1:1");
    const n = sent().length;
    await sendNow(page);
    assert.equal(sent().length, n + 1);
    assert.deepEqual(sent().at(-1), { prompt: "A quiet harbour", model: "qwen-image-2.0", size: "1328*1328", promptExtend: false });
  } },
  { name: "Download is a real link to the picture, in a new tab, with a file name", async run({ page, assert }) {
    const a = page.locator("#pm-download-0");
    assert.equal(await a.getAttribute("href"), `${PIC}pic4.png`);
    assert.equal(await a.getAttribute("download"), "a-quiet-harbour.png");
    assert.equal(await a.getAttribute("target"), "_blank");
    assert.equal(await a.getAttribute("rel"), "noopener noreferrer");
    // The click is stopped just before the browser follows it: a download request cannot be intercepted, and no request may leave this machine.
    await page.evaluate(() => document.addEventListener("click", (e) => { const l = e.target.closest("a[download]"); if (l) { window.__followed = l.href; e.preventDefault(); } }));
    await a.click();
    assert.equal(await page.evaluate(() => window.__followed), `${PIC}pic4.png`);
  } },
  { name: "references: a device picture and a result are added, shown with remove, and switch the body to editing (at most 3)", async run({ page, assert }) {
    await page.setInputFiles("#pm-ref-file", { name: "wide.png", mimeType: "image/png", buffer: png(3000, 100, [10, 20, 30]) });
    await page.waitForFunction(() => document.querySelectorAll("#pm-refs li").length === 1);
    assert.equal(await page.isDisabled("#pm-aspect"), true); assert.equal(await page.isDisabled("#pm-improve"), true);
    assert.equal(await page.isVisible("#pm-ref-note"), true);
    await page.click("#pm-use-0");
    assert.equal(await page.locator("#pm-refs li").count(), 2);
    await sendNow(page);
    const b = sent().at(-1);
    assert.deepEqual(Object.keys(b), ["prompt", "model", "images"]);
    assert.match(b.images[0], /^data:image\/jpeg;base64,/);
    assert.equal(b.images[1], `${PIC}pic4.png`);
    const width = await page.evaluate((src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i.naturalWidth); i.src = src; }), b.images[0]);
    assert.equal(width, 2048);
    await page.setInputFiles("#pm-ref-file", [0, 1].map((i) => ({ name: `r${i}.png`, mimeType: "image/png", buffer: png(8, 8, [i, i, i]) })));
    await page.waitForFunction(() => /Only 3/.test(document.getElementById("pm-status").textContent));
    assert.equal(await page.locator("#pm-refs li").count(), 3);
    assert.equal(await page.isDisabled("#pm-ref-add"), true);
    for (let i = 0; i < 3; i++) await page.click("#pm-ref-remove-0");
    assert.equal(await page.isHidden("#pm-refs"), true);
    assert.equal(await page.isEnabled("#pm-aspect"), true);
    await page.setInputFiles("#pm-ref-file", { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
    await page.waitForFunction(() => /not a PNG/.test(document.getElementById("pm-status").textContent));
  } },
  { name: "a router error stops the run, is shown in plain words and nothing is retried", async run({ page, assert }) {
    const n = sent().length, cards = await page.locator("#pm-grid > li").count();
    state.failAt = state.images + 2;
    await page.click("#pm-count-4");
    await sendNow(page);
    assert.equal(sent().length, n + 2);
    assert.match(await text(page, "#pm-status"), /rate-limiting this key.*1 of 4 made; nothing more was sent\./);
    assert.equal(await page.locator("#pm-grid > li").count(), cards + 1);
    state.failAt = 0;
  } },
  { name: "Send to Library keeps a record, and the Library page lists it and survives its own next change", async run({ page, assert }) {
    await page.click("#pm-library-0");
    await page.waitForFunction(() => document.getElementById("pm-library-0").textContent === "In Library");
    assert.equal(await page.isDisabled("#pm-library-0"), true);
    await page.click("#pm-library-1");
    await page.waitForFunction(() => document.getElementById("pm-library-1").textContent === "In Library");
    const lib = await page.evaluate(() => JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-library")));
    assert.equal(lib.items.length, 2);
    assert.equal(lib.items[0].type, "reference");
    assert.match(lib.items[0].source, /result-fixture\.aliyuncs\.com/);
    await page.waitForFunction(() => document.getElementById("library-panel").dataset.count === "2");
  } },
  { name: "the Activity log has a row per call; results and their Library mark are still there after a reload", async run({ page, assert }) {
    const rows = await page.evaluate(() => JSON.parse(localStorage.getItem("syok-open-world:activity:log")));
    const pics = rows.filter((r) => r.task === "Picture");
    assert.equal(pics.length, sent().length);
    assert.equal(pics.filter((r) => r.status === "Failed").length, 1);
    const n = await page.locator("#pm-grid > li").count();
    await page.reload();
    await page.waitForFunction((k) => document.querySelectorAll("#pm-grid > li").length === k, n);
    assert.equal(await text(page, "#pm-library-0"), "In Library");
  } },
  { name: "390 x 844: no sideways scroll, with results and with the estimate open", async run({ page, assert }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.fill("#pm-prompt", "A quiet harbour");
    await page.click("#pm-generate");
    const over = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, ...["#route-picture-maker", "#route-picture-maker .pm"].map((s) => { const n = document.querySelector(s); return n.scrollWidth - n.clientWidth; })]);
    assert.ok(over.every((v) => v <= 0), JSON.stringify(over));
    await page.click("#pm-cancel");
    await page.setViewportSize({ width: 1280, height: 640 });
  } },
  { name: "signed out: Generate is off, the reason and a Sign in link are shown; no outside request was made", async run({ page, assert }) {
    const n = sent().length;
    await page.evaluate(() => localStorage.setItem("test:signed-out", "1"));
    await page.reload();
    await page.waitForSelector("#pm-signin:visible");
    await page.fill("#pm-prompt", "x");
    assert.equal(await page.isDisabled("#pm-generate"), true);
    assert.match(await text(page, "#pm-why"), /Sign in first/);
    assert.match(await page.getAttribute("#pm-signin", "href"), /\/app\/\?return=/);
    assert.equal(sent().length, n);
    assert.deepEqual(outside, []);
  } },
];

const r = await runPage(steps, { beforeGoto, initScript: fakeBridge, screenshot: "picturemaker.png", expectedFailures: [/HTTP 502: .*\/v1\/qwen\/image/, /console error: Failed to load resource: .*502/], path: process.env.PM_PATH || "" });
mock.close();
process.exit(r.ok ? 0 : 1);
