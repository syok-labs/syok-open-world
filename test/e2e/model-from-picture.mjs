// e2e for "Make a model from a picture" (TRELLIS.2 on the person's own Modal), with a FAKE bridge and no network. Proves: the words box opens it;
// without the Modal app a plain sentence is shown and nothing is sent; without the tick nothing is sent; with it one press sends exactly one
// multipart upload; "model files still downloading" is shown and a second press is allowed; the job is polled, saved into storage, fetched, placed in
// the world and kept with the person's files; one Undo removes it; Stop waiting and a failed save never cause a second paid send. No engine was run.
import { runPage, reveal } from "./page.mjs";
import { texturedGlb } from "../helpers/textured-glb.mjs";

const GLB = Buffer.from(texturedGlb());
const SAVED_URL = "https://me.stand-in.workers.dev/m/standin1.glb", JOB = "0123456789abcdef";

const fakeBridge = ({ saved, job }) => {
  window.__calls = []; window.__key = false; window.__send = "ok"; window.__save = "ok"; window.__hold = false; let polls = 0;
  const fail = (status, data) => Object.assign(new Error(data.message || data.error), { status, code: data.error, data });
  const api = async (path, o = {}) => {
    const call = { method: o.method || "GET", path };
    if (o.body instanceof Blob) {
      const form = await new Response(o.body, { headers: o.headers }).formData();
      call.fields = [...form.keys()];
      call.values = Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : `${v.name} ${v.type} ${v.size}`]));
    }
    window.__calls.push(call);
    if (path === "/v1/effects/keys") return { services: [{ provider: "modalh3", connected: window.__key }] };
    if (path === "/v1/effects/modal/mesh") {
      if (window.__send === "downloading") throw fail(409, { weights: "downloading", message: "The mesh model files are not on your Modal account yet; their download has started." });
      polls = 0; return { job, state: "queued", estimate: { approx: true } };
    }
    if (path === `/v1/effects/modal/mesh/status/${job}`) { polls += 1; return { job, kind: "mesh", swap: { state: window.__hold || polls < 2 ? "queued" : polls < 3 ? "generating" : "done" } }; }
    if (path === `/v1/effects/modal/mesh/save/${job}`) {
      if (window.__save === "no-storage") throw fail(503, { error: "r2_off", message: "Your Cloudflare R2 isn't connected yet." });
      return { file: { url: saved, name: `syok-mesh-${job}.glb` } };
    }
    if (/^\/v1\/(me|usage)/.test(path)) return {};
    throw fail(404, { error: "not found" });
  };
  const fake = { signedIn: () => true, isPaid: () => true, api, signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const outside = [], downloads = [];
const beforeGoto = async (page, srv) => {
  await page.addInitScript(fakeBridge, { saved: SAVED_URL, job: JOB });
  await page.route("**/*", async (route) => {
    const rq = route.request(), u = rq.url();
    if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    if (u === SAVED_URL) { downloads.push({ method: rq.method(), headers: rq.headers() }); return route.fulfill({ status: 200, contentType: "model/gltf-binary", body: GLB, headers: { "access-control-allow-origin": "*" } }); }
    outside.push(u); return route.abort();
  });
};
const calls = (page, part) => page.evaluate((p) => window.__calls.filter((c) => c.path.includes(p)), part);
const sends = (page) => page.evaluate(() => window.__calls.filter((c) => c.path === "/v1/effects/modal/mesh"));
const writes = (page) => page.evaluate(() => window.__calls.filter((c) => c.method !== "GET" && c.path.startsWith("/v1/effects/")).length);
const says = (page, re) => page.waitForFunction((r) => new RegExp(r).test(document.getElementById("picmesh-status").textContent), re.source);
const force = (page) => page.evaluate(() => { const b = document.getElementById("picmesh-make"); b.disabled = false; b.click(); });
const state = (page) => page.getAttribute("#picmesh-box", "data-state");
const models = (page) => page.evaluate(() => JSON.parse(document.getElementById("glbimport-panel").dataset.models ?? "[]"));
const waitModels = (page, n) => page.waitForFunction((k) => { const m = JSON.parse(document.getElementById("glbimport-panel").dataset.models ?? "[]"); return m.length === k && m.every((x) => x.state === "ready"); }, n, { timeout: 60000 });
const stored = (page) => page.evaluate(() => Object.entries(localStorage).map(([k, v]) => `${k} ${v}`).join("\n"));
const logRows = (page) => page.evaluate(() => { const k = Object.keys(localStorage).find((n) => n.endsWith("activity:log")); return JSON.parse(localStorage.getItem(k) ?? "[]").filter((r) => r.task === "Model from a picture").map((r) => r.status).reverse(); });
const open = async (page) => { await reveal(page, "#picmesh-make"); if (!(await page.evaluate(() => document.getElementById("picmesh-box").open))) await page.click("#picmesh-box > summary"); };
const choose = async (page) => {
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 160, height: 120 } });
  await page.setInputFiles("#picmesh-file", { name: "chair.png", mimeType: "image/png", buffer: png });
  await page.waitForFunction(() => document.getElementById("picmesh-view").naturalWidth === 160);
  return png.length;
};
const review = async (page) => { await page.click("#picmesh-make"); await page.waitForSelector("#picmesh-tick-row:not([hidden])"); };
const send = async (page) => { await page.check("#picmesh-tick"); await page.click("#picmesh-make"); };

let bytes = 0;
const steps = [
  { name: "the words box opens it and names the tool; the licence line is visible and every control has a tip; nothing is called", async run({ page, assert }) {
    await page.waitForSelector("#glbimport-panel[data-mounted=true]", { state: "attached" });
    await page.fill("#nl-input", "make a 3D model from this picture");
    await page.click("#nl-build");
    await page.waitForFunction(() => /^Opened Model from a picture: /.test(document.getElementById("tool-opened")?.textContent ?? ""));
    await page.waitForFunction(() => document.getElementById("picmesh-box").open);
    await open(page);
    assert.equal(await page.locator("#picmesh-licence").isVisible(), true);
    assert.equal(await page.locator("#picmesh-licence").innerText(), "Not for military or weapon-related uses: the licence of a model this depends on forbids them.");
    assert.match(await page.locator("#picmesh-note").innerText(), /back of the object is guessed.*never run from this page.*TRELLIS\.2 \(MIT licence\)/);
    assert.match(await page.locator("#picmesh-note").innerText(), /Built with DINOv3\./);
    const tips = await page.$$eval("#picmesh-box :is(summary, input, select, button, a)", (all) => all.map((n) => [n.id || n.tagName, n.dataset.tip ?? "", (n.textContent || "").trim()]));
    assert.equal(tips.length, 10);
    for (const [id, tip, label] of tips) { const n = tip.split(/\s+/).filter(Boolean).length; assert.ok(n >= 3 && n <= 20 && tip.endsWith(".") && tip !== label, `${id}: "${tip}"`); }
    assert.deepEqual(await page.$$eval("#picmesh-engine option", (o) => o.map((x) => x.textContent)), ["TRELLIS.2 on your own Modal account"]);
    assert.deepEqual(await page.$$eval("#picmesh-detail option", (o) => o.map((x) => x.textContent)), ["Standard", "High"]);
    assert.equal(await writes(page), 0);
  } },
  { name: "the Modal app is not connected: one plain sentence, and nothing is sent", async run({ page, assert }) {
    await page.evaluate(() => { document.getElementById("picmesh-box").dataset.pollMs = "100"; });
    bytes = await choose(page);
    await page.click("#picmesh-make");
    await says(page, /^Your Modal app is not connected: connect it in the main Syok app under Providers \(the same Modal app MiniMax H3 uses\)\.$/);
    assert.equal(await page.isHidden("#picmesh-tick"), true);
    await force(page);
    await says(page, /not connected/);
    assert.equal(await writes(page), 0);
  } },
  { name: "connected: the first press shows the estimate and a tick box; without the tick nothing is sent", async run({ page, assert }) {
    await page.evaluate(() => { window.__key = true; });
    await review(page);
    const t = await page.locator("#picmesh-estimate").innerText();
    for (const re of [/no time has been measured/, /L40S graphics card costs US\$0\.000553 a second/, /your own account.*free credit may cover it/, /estimate, not a price/]) assert.match(t, re);
    assert.equal(await page.isChecked("#picmesh-tick"), false);
    assert.equal(await page.locator("#picmesh-make").isDisabled(), true);
    await force(page);   // even a forced press without the tick only checks again
    await page.waitForSelector("#picmesh-tick-row:not([hidden])");
    assert.equal(await writes(page), 0);
  } },
  { name: "model files still downloading: the message is shown and it can be pressed again", async run({ page, assert }) {
    await page.evaluate(() => { window.__send = "downloading"; });
    await send(page);
    await says(page, /download has started\. No model was started and no graphics card is charged\. Press Make the model again later\./);
    assert.equal((await sends(page)).length, 1);
    assert.equal(await state(page), "idle");
    assert.equal(await page.locator("#picmesh-make").isDisabled(), false);
    await review(page);
    assert.equal(await page.isChecked("#picmesh-tick"), false);
    assert.deepEqual(await logRows(page), ["Failed"]);
  } },
  { name: "one press sends one multipart upload; polled, saved, fetched, placed in the world and kept; one Undo removes it", async run({ page, assert }) {
    await page.evaluate(() => { window.__send = "ok"; });
    await send(page);
    await force(page); await force(page);
    await says(page, /is in your world and in your Library/);
    await waitModels(page, 1);
    const all = await sends(page);
    assert.equal(all.length, 2, "one for the refused press, one for this one");
    assert.deepEqual(all[1].fields, ["picture", "detail"]);
    assert.deepEqual(all[1].values, { picture: `picture.png image/png ${bytes}`, detail: "standard" });
    assert.equal((await calls(page, "/mesh/status/")).length, 3);
    assert.equal((await calls(page, "/mesh/save/")).length, 1);
    assert.equal(downloads.length, 1); assert.equal(downloads[0].method, "GET"); assert.equal(downloads[0].headers.referer, undefined); assert.equal(downloads[0].headers.cookie, undefined);
    assert.equal(await page.getAttribute("#picmesh-link", "href"), SAVED_URL);
    assert.match(await stored(page), /chair \(from a picture\)/);
    assert.deepEqual(await logRows(page), ["Failed", "Started", "Succeeded"]);
    assert.equal(await page.evaluate(() => new Promise((done) => { const r = indexedDB.open("syok-open-world-clips"); r.onsuccess = () => { const q = r.result.transaction("meta").objectStore("meta").getAll(); q.onsuccess = () => done(q.result.filter((m) => m.kind === "model").length); }; })), 1);
    await page.click("#undo");
    await waitModels(page, 0);
  } },
  { name: "Stop waiting stops asking; Check again brings the model in without a second paid send", async run({ page, assert }) {
    await open(page);
    await page.evaluate(() => { window.__hold = true; });
    await review(page);
    await send(page);
    await page.waitForSelector("#picmesh-stop:not([hidden])");
    await page.click("#picmesh-stop");
    await says(page, /Stopped waiting/);
    const asked = (await calls(page, "/mesh/status/")).length;
    await page.waitForTimeout(500);
    assert.ok((await calls(page, "/mesh/status/")).length <= asked + 1);
    assert.equal(await page.locator("#picmesh-make").isDisabled(), true, "no new paid run while one is waiting");
    await force(page);
    const before = (await sends(page)).length;
    await page.evaluate(() => { window.__hold = false; window.__save = "no-storage"; });
    await page.click("#picmesh-again");
    await says(page, /not in your world yet: Your Cloudflare R2 isn't connected yet\..*Press Check again/);
    await page.evaluate(() => { window.__save = "ok"; });
    await page.click("#picmesh-again");
    await says(page, /is in your world/);
    await waitModels(page, 1);
    assert.equal((await sends(page)).length, before);
    assert.equal(await page.isHidden("#picmesh-again"), true);
  } },
  { name: "a run not yet in the world is remembered over a reload; no real host was called; no sideways scroll on a phone", async run({ page, assert }) {
    await open(page);
    await page.evaluate(() => { window.__hold = true; });
    await choose(page);
    await review(page);
    await send(page);
    await page.waitForSelector("#picmesh-stop:not([hidden])");
    await page.reload();
    await page.waitForSelector("#glbimport-panel[data-mounted=true]", { state: "attached" });
    await page.waitForFunction(() => /from an earlier press is not in your world yet/.test(document.getElementById("picmesh-status").textContent));
    await open(page);
    await page.click("#picmesh-forget");
    await says(page, /Forgotten here/);
    assert.equal((await sends(page)).length, 0);
    assert.deepEqual(outside, []);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
  } },
];

const r = await runPage(steps, { beforeGoto, screenshot: "model-from-picture.png", timeout: 90000 });
process.exit(r.ok ? 0 : 1);
