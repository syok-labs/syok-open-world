// e2e for the two MiniMax H3 engines of "Make it real", with a FAKE bridge and no network. Proves: without a key a plain sentence is shown and
// nothing is sent; with a key nothing is sent before the tick; one press sends once; a pending job is polled; the finished video is downloaded
// with a plain GET and lands in the Library; a video whose file host cannot be read is still offered as a link. No engine was run.
import { runPage } from "./page.mjs";

const CLIP = Buffer.from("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", "base64");   // a tiny stand-in video: five seconds of one colour
const FAL_URL = "https://v3b.fal.media/files/stand-in/out.mp4", MH_URL = "https://videos.magichour.ai/stand-in/output.mp4?sig=1", LOST_URL = "https://v3b.fal.media/files/stand-in/gone.mp4";

const fakeBridge = (urls) => {
  window.__calls = []; window.__keys = { fal: false, mh: false }; window.__falUrl = urls.fal; let polls = 0;
  const api = async (path, o = {}) => {
    const body = typeof o.body === "string" ? JSON.parse(o.body) : o.body ? { bytes: o.body.size, type: o.body.type } : null;
    window.__calls.push({ method: o.method || "GET", path, body });
    if (path === "/v1/fal/status") return { connected: window.__keys.fal, models: ["minimax-h3"] };
    if (path === "/v1/effects/keys") return { services: [{ provider: "magichour", connected: window.__keys.mh }] };
    if (path === "/v1/fal/run") { polls = 0; return { pending: true, status: "IN_QUEUE", job: "stand-in-fal-job" }; }
    if (path === "/v1/fal/job?job=stand-in-fal-job") return ++polls < 2 ? { pending: true, status: "IN_PROGRESS", job: "stand-in-fal-job" } : { url: window.__falUrl, kind: "video" };
    if (path === "/v1/effects/magichour/upload-urls") return { items: [{ upload_url: "https://videos.magichour.ai/api-assets/in.jpg?sig=1", file_path: "api-assets/in.jpg" }] };
    if (path.startsWith("/v1/effects/magichour/upload?to=")) return { ok: true };
    if (path === "/v1/effects/magichour/image-to-video") { polls = 0; return { id: "standinmh1", creditsCharged: 40 }; }
    if (path === "/v1/effects/magichour/video/standinmh1") return ++polls < 2 ? { state: "rendering", downloadUrl: null } : { state: "complete", downloadUrl: urls.mh, creditsCharged: 40 };
    throw Object.assign(new Error("not found"), { status: 404 });
  };
  const fake = { signedIn: () => true, isPaid: () => true, api, signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const outside = [], downloads = [];
const beforeGoto = async (page, srv) => {
  await page.addInitScript(fakeBridge, { fal: FAL_URL, mh: MH_URL });
  await page.route("**/*", async (route) => {
    const rq = route.request(), u = rq.url();
    if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    const cors = { "access-control-allow-origin": "*" };
    if (u === FAL_URL || u === MH_URL) { downloads.push({ url: u, method: rq.method(), headers: rq.headers() }); return route.fulfill({ status: 200, contentType: "video/mp4", body: CLIP, headers: cors }); }
    if (u === LOST_URL) return route.fulfill({ status: 404, body: "gone", headers: cors });
    outside.push(u); return route.abort();
  });
};
const text = (page, sel) => page.locator(sel).innerText();
const sent = (page, path) => page.evaluate((p) => window.__calls.filter((c) => c.method !== "GET" && c.path.startsWith(p)), path);
const writes = (page) => page.evaluate(() => window.__calls.filter((c) => c.method !== "GET").length);
const force = (page) => page.evaluate(() => { const b = document.getElementById("film-real"); b.disabled = false; b.click(); });
const taskIs = (page, s) => page.waitForFunction((v) => document.getElementById("film-panel").dataset.task === v, s);
const says = (page, re) => page.waitForFunction((r) => new RegExp(r).test(document.getElementById("film-status").textContent), re.source);
const library = (page) => page.evaluate(() => Object.values(localStorage).join(""));
const pick = async (page, n, engine) => { await page.locator(`#film-list li:nth-child(${n}) button`).click(); await page.selectOption("#film-engine", engine); };
const attach = async (page, which) => {
  const png = await page.screenshot({ clip: { x: which === "end" ? 40 : 0, y: 0, width: 320, height: 180 } });
  await page.setInputFiles(`#film-picture-${which}`, { name: `${which}.png`, mimeType: "image/png", buffer: png });
  await page.waitForFunction((w) => document.getElementById(`film-picture-${w}-view`).src.startsWith("data:image/jpeg"), which);
};

const steps = [
  { name: "both MiniMax H3 engines are listed; a new shot starts on MiniMax H3 on the own Modal", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    await page.evaluate(() => { document.getElementById("film-panel").dataset.pollMs = "100"; });
    assert.equal(await page.inputValue("#film-engine"), "h3-modal");   // updated: the new default
    const names = await page.$$eval("#film-engine option", (o) => o.filter((x) => x.value.startsWith("h3-")).map((x) => x.textContent));
    assert.deepEqual(names, ["MiniMax H3 on your own Modal account: first and last picture", "MiniMax H3 on your fal.ai key: first and last picture", "MiniMax H3 on your Magic Hour key: start picture"]);   // updated: the Modal app engine is the default, so it is listed first
  } },
  { name: "no key: a plain sentence and nothing is sent, for either engine", async run({ page, assert }) {
    for (const [engine, re] of [["h3-fal", /Save your fal\.ai key first/], ["h3-magichour", /Save your Magic Hour key first/]]) {
      await pick(page, 1, engine);
      await page.click("#film-real");
      await says(page, re);
      assert.match(await text(page, "#film-h3-key"), re);
      assert.equal(await page.isHidden("#film-confirm"), true);
      await force(page);
      await page.waitForFunction(() => document.getElementById("film-panel").dataset.sendReady === "false");
      assert.match(await text(page, "#film-estimate"), /MiniMax H3/);
    }
    assert.equal(await writes(page), 0);
  } },
  { name: "fal.ai with a key: draft size 480p is the default, the estimate names the price and its date, and nothing is sent before the tick", async run({ page, assert }) {
    await page.evaluate(() => { window.__keys.fal = true; window.__keys.mh = true; });
    await pick(page, 1, "h3-fal");
    assert.equal(await page.inputValue("#film-h3-resolution"), "480p");
    assert.deepEqual(await page.$$eval("#film-h3-resolution option", (o) => o.map((x) => x.value)), ["480p", "768p"]);
    assert.ok((await page.getAttribute("#film-h3-resolution", "data-tip")).split(" ").length >= 3);
    await page.click("#film-real");
    await says(page, /Attach a realistic start picture/);
    await attach(page, "start");
    await page.fill("#film-prompt", "The street wakes up."); await page.dispatchEvent("#film-prompt", "change");
    await page.click("#film-real");
    await page.waitForSelector("#film-confirm:not([hidden])");
    const t = await text(page, "#film-confirm-text");
    for (const re of [/MiniMax H3 on fal\.ai/, /About US\$0\.\d\d/, /26 Dec 2026/, /estimate, not a bill/, /Words sent: The street wakes up\./]) assert.match(t, re);
    await force(page);
    await says(page, /Confirm the send first/);
    assert.equal(await writes(page), 0);
  } },
  { name: "one press sends once; the job is polled and the finished video is kept in the Library", async run({ page, assert }) {
    await page.check("#film-confirm-check");
    await page.click("#film-real");
    await force(page);   // a second press while the first runs sends nothing more
    await taskIs(page, "done");
    await says(page, /It is in your Library/);
    const runs = await sent(page, "/v1/fal/run");
    assert.equal(runs.length, 1);
    assert.deepEqual(Object.keys(runs[0].body), ["kind", "model", "prompt", "images", "duration", "resolution"]);
    assert.equal(runs[0].body.model, "minimax-h3"); assert.equal(runs[0].body.duration, 5); assert.equal(runs[0].body.resolution, "480p");
    assert.match(runs[0].body.images[0], /^data:image\/jpeg;base64,/);
    assert.equal(await page.evaluate(() => window.__calls.filter((c) => c.path.startsWith("/v1/fal/job")).length), 2);
    assert.equal(downloads.length, 1); assert.equal(downloads[0].method, "GET"); assert.equal(downloads[0].headers.referer, undefined); assert.equal(downloads[0].headers.cookie, undefined);
    assert.match(await text(page, "#film-result"), /Finished MiniMax H3 clip from your fal\.ai account/);
    assert.match(await library(page), /: finished video/);
    await force(page);
    assert.equal((await sent(page, "/v1/fal/run")).length, 1);
  } },
  { name: "Magic Hour: no end picture, the price is said to be unknown, then upload, one start, poll and Library", async run({ page, assert }) {
    await pick(page, 2, "h3-magichour");
    assert.equal(await page.isHidden("#film-picture-end"), true);
    await page.click("#film-real");
    await says(page, /Attach a realistic start picture/);
    await attach(page, "start");
    await page.click("#film-real");
    await page.waitForSelector("#film-confirm:not([hidden])");
    assert.match(await text(page, "#film-confirm-text"), /price in Magic Hour credits is not known to this page.*free credits may cover it/);
    await force(page);
    assert.equal((await sent(page, "/v1/effects/magichour")).length, 0, "not even the upload before the tick");
    await page.check("#film-confirm-check");
    // this camera's shot fails one of the page's own shot checks; the person's "send anyway" tick is the existing way past it
    if (await page.isVisible("#film-checks-override")) await page.check("#film-checks-override");
    await page.click("#film-real");
    await taskIs(page, "done");
    await says(page, /It is in your Library/);
    const all = await sent(page, "/v1/effects/magichour");
    assert.deepEqual(all.map((c) => c.method + " " + c.path.split("?")[0]), ["POST /v1/effects/magichour/upload-urls", "PUT /v1/effects/magichour/upload", "POST /v1/effects/magichour/image-to-video"]);
    assert.equal(all[1].body.type, "image/jpeg");
    assert.deepEqual(Object.keys(all[2].body), ["imageFilePath", "endSeconds", "model", "resolution", "prompt"]);
    assert.equal(all[2].body.model, "minimax-h3"); assert.equal(all[2].body.imageFilePath, "api-assets/in.jpg"); assert.equal(all[2].body.endSeconds, 5);
    assert.match(await text(page, "#film-result"), /Finished MiniMax H3 clip from your Magic Hour account.*charged 40 credits/);
  } },
  { name: "a finished video this page cannot download is offered as a link, not lost and not sent again", async run({ page, assert }) {
    await page.evaluate((u) => { window.__falUrl = u; }, LOST_URL);
    await pick(page, 3, "h3-fal");
    await page.click("#film-real");
    await says(page, /Attach a realistic start picture/);
    await attach(page, "start"); await attach(page, "end");
    await page.click("#film-real");
    await page.waitForSelector("#film-confirm:not([hidden])");
    await page.check("#film-confirm-check");
    await page.click("#film-real");
    await says(page, /could not bring it in/);
    assert.match(await text(page, "#film-status"), /MiniMax H3/);
    assert.equal(await page.getAttribute("#film-h3-link", "href"), LOST_URL);
    assert.match(await text(page, "#film-result"), /open the link and save it soon/);
    const runs = await sent(page, "/v1/fal/run");
    assert.equal(runs.length, 2); assert.match(runs[1].body.endImage, /^data:image\/jpeg;base64,/);
  } },
  { name: "no real host was called and the phone width has no sideways scroll", async run({ page, assert }) {
    assert.deepEqual(outside, []);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("#film-real").scrollIntoViewIfNeeded();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
  } },
];

const r = await runPage(steps, { beforeGoto, screenshot: "film-h3.png", timeout: 90000, expectedFailures: [/HTTP 404: .*gone\.mp4/, { re: /console error: Failed to load resource.*404/ }] });
process.exit(r.ok ? 0 : 1);
