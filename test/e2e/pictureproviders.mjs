// e2e for Picture Maker's engines (#/picture-maker), with a FAKE bridge that records what was sent. No network, no real account.
// Proves: the free engine is the default, sends freeOnly with no tick, and sends nothing when the router cannot promise a free picture;
// the connected providers and Alibaba send nothing without the tick; the answer's maker is named; a data picture survives a reload and goes
// to the Library as a file; the chosen engine is remembered.
import zlib from "node:zlib";
import { runPage } from "./page.mjs";

function png(w, h, rgb) {
  const crc = (b) => { let c, n = ~0; for (const x of b) { c = (n ^ x) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; n = c ^ (n >>> 8); } return (~n) >>> 0; };
  const chunk = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length, 0); o.write(t, 4); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const line = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array(h).fill(line)))), chunk("IEND", Buffer.alloc(0))]);
}
const DATA = `data:image/png;base64,${png(16, 9, [120, 160, 90]).toString("base64")}`;

// The stand-in bridge. localStorage "test:free" is what /v1/keys/free-only answers: "ok" (default), "closed" or "old" (404).
const fakeBridge = `
  window.__calls = [];
  const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
  const api = async (path, opts = {}) => {
    window.__calls.push({ path, method: opts.method || "GET", body: opts.body ? JSON.parse(opts.body) : null });
    const free = localStorage.getItem("test:free") || "ok";
    if (path === "/v1/keys/free-only") return free === "old" ? fail(404, "Not found") : { ok: true, chat: true, pictures: free === "ok" };
    if (path === "/v1/keys") return { providers: [{ provider: "fal", status: "active" }, { provider: "gemini", status: "active" }] };
    if (path === "/v1/qwen/status") return { hasKey: true };
    if (path === "/v1/media") { const b = JSON.parse(opts.body); return b.freeOnly ? { provider: "builtin", model: "flux-test", kind: "image", url: ${JSON.stringify(DATA)} } : { provider: "gemini", model: "nano-test", kind: "image", url: ${JSON.stringify(DATA)} }; }
    return fail(404, "Not found");
  };
  const fake = { signedIn: () => true, isPaid: () => true, api, apiRaw: api, signInUrl: (back) => "/app/?return=" + encodeURIComponent(back), ready: async () => {}, account: () => null, workerUrl: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
`;

const outside = [];
const beforeGoto = async (page, srv) => {
  await page.context().route("**/*", (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    outside.push(u); return route.abort();
  });
};
const posts = (page) => page.evaluate(() => window.__calls.filter((c) => c.method === "POST"));
const text = (page, sel) => page.locator(sel).innerText();
const idle = (page) => page.waitForFunction(() => document.getElementById("pm-stop").hidden);
const cards = (page) => page.locator("#pm-grid > li").count();
const ready = (page) => page.waitForFunction(() => !document.getElementById("pm-generate").disabled);

const steps = [
  { name: "the free picture maker is the default: no tick, the screen says nothing is charged", async run({ page, assert }) {
    await page.locator('a[href="#/picture-maker"]:visible, [data-route="picture-maker"]:visible:not(section)').first().click();
    await page.waitForSelector("#pm-engine");
    assert.equal(await page.inputValue("#pm-engine"), "free");
    assert.match(await text(page, "#pm-engine-note"), /Nothing is charged/);
    await page.fill("#pm-prompt", "A quiet harbour");
    await page.click("#pm-count-2");
    await ready(page);
    assert.equal(await page.isVisible("#pm-generate .pm-tag"), false);
    assert.equal((await posts(page)).length, 0);
    await page.click("#pm-generate");
    await page.waitForFunction(() => /2 pictures made/.test(document.getElementById("pm-status").textContent));
    assert.equal(await page.isHidden("#pm-confirm"), true);
    const sent = await posts(page);
    assert.equal(sent.length, 2);
    for (const c of sent) assert.deepEqual([c.path, c.body], ["/v1/media", { kind: "image", prompt: "A quiet harbour", aspect: "16:9", raw: false, freeOnly: true }]);
    assert.match(await text(page, "#pm-status"), /by Built-in Cloudflare AI \(flux-test\)/);
    assert.match(await text(page, "#pm-grid > li:first-child .pm-by"), /Kept in this browser/);
  } },
  { name: "a picture that came as data is still there after a reload and goes to the Library as a file", async run({ page, assert }) {
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll("#pm-grid img").length === 2);
    await page.waitForFunction(() => [...document.querySelectorAll("#pm-grid img")].every((i) => i.complete && i.naturalWidth === 16));
    assert.equal(await page.getAttribute("#pm-download-0", "download"), "a-quiet-harbour.png");
    assert.doesNotMatch(await page.evaluate(() => localStorage.getItem("syok-open-world:picture-maker:results")), /base64/);
    await page.click("#pm-library-0");
    await page.waitForFunction(() => document.getElementById("pm-library-0").textContent === "In Library");
    const lib = await page.evaluate(() => JSON.parse(localStorage.getItem("syok-open-world:syok-open-world-library")));
    assert.equal(lib.items.length, 1);
    assert.ok(lib.items[0].clip, "the file is kept, not only words");
  } },
  { name: "the free picture maker cannot use your own pictures: it says so, sends nothing and offers the engine that can", async run({ page, assert }) {
    await page.click("#pm-use-0");
    await page.fill("#pm-prompt", "Make it evening");
    assert.match(await text(page, "#pm-why"), /cannot use your own pictures/);
    assert.equal(await page.isDisabled("#pm-generate"), true);
    await page.click("#pm-other-engine");
    assert.equal(await page.inputValue("#pm-engine"), "providers");
    await ready(page);
    assert.equal((await posts(page)).length, 0);
  } },
  { name: "connected providers send nothing without the tick, even a forced click; then send the pictures without freeOnly", async run({ page, assert }) {
    await page.click("#pm-count-1");
    await page.click("#pm-generate");
    assert.match(await text(page, "#pm-estimate"), /price not known to this page.*\(fal\.ai, Gemini\)/);
    assert.equal(await page.isDisabled("#pm-send"), true);
    await page.evaluate(() => { const b = document.getElementById("pm-send"); b.disabled = false; b.click(); });
    assert.equal((await posts(page)).length, 0);
    await page.check("#pm-tick");
    await page.click("#pm-send");
    await idle(page);
    const sent = await posts(page);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].path, "/v1/media");
    assert.deepEqual(Object.keys(sent[0].body), ["kind", "prompt", "images"]);
    assert.match(sent[0].body.images[0], /^data:image\//);
    assert.match(await text(page, "#pm-status"), /1 picture made by Gemini \(nano-test\)/);
    await page.click("#pm-ref-remove-0");
  } },
  { name: "the chosen engine is remembered; Alibaba sends nothing without the tick", async run({ page, assert }) {
    await page.selectOption("#pm-engine", "alibaba");
    await page.reload();
    await page.waitForFunction(() => document.getElementById("pm-engine")?.value === "alibaba");
    await page.fill("#pm-prompt", "A quiet harbour");
    await ready(page);
    await page.click("#pm-generate");
    assert.match(await text(page, "#pm-estimate"), /US\$0\.035/);
    await page.evaluate(() => { const b = document.getElementById("pm-send"); b.disabled = false; b.click(); });
    assert.equal((await posts(page)).length, 0);
    await page.click("#pm-cancel");
  } },
  { name: "a router that cannot promise a free picture, or an account without a plan, gets nothing sent", async run({ page, assert }) {
    await page.selectOption("#pm-engine", "free");
    for (const [mode, words] of [["old", /cannot promise a free picture/], ["closed", /paid Syok plan or free trial/]]) {
      await page.evaluate((m) => localStorage.setItem("test:free", m), mode);
      await page.reload();
      await page.fill("#pm-prompt", "A quiet harbour");
      await page.waitForFunction((s) => new RegExp(s).test(document.getElementById("pm-why").textContent), words.source);
      assert.equal(await page.isDisabled("#pm-generate"), true);
      assert.equal((await posts(page)).length, 0);
    }
    // it changed after the page was opened: asked again right before sending
    await page.evaluate(() => localStorage.setItem("test:free", "ok"));
    await page.click("#pm-recheck");
    await ready(page);
    await page.evaluate(() => localStorage.setItem("test:free", "old"));
    await page.click("#pm-generate");
    await page.waitForFunction(() => /Nothing was sent/.test(document.getElementById("pm-status").textContent));
    assert.equal((await posts(page)).length, 0);
    assert.ok(await cards(page) >= 3);
  } },
  { name: "390 x 844: no sideways scroll; no outside request was made", async run({ page, assert }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.selectOption("#pm-engine", "providers");
    const over = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, ...["#route-picture-maker", "#route-picture-maker .pm"].map((s) => { const n = document.querySelector(s); return n.scrollWidth - n.clientWidth; })]);
    assert.ok(over.every((v) => v <= 0), JSON.stringify(over));
    assert.deepEqual(outside, []);
  } },
];

const r = await runPage(steps, { beforeGoto, initScript: fakeBridge, screenshot: "pictureproviders.png" });
process.exit(r.ok ? 0 : 1);
