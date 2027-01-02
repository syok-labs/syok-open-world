// e2e for the default "Make it real" engine and the two Wan 2.2 engines, with a FAKE bridge and no network. Proves: a new shot starts on MiniMax H3 on
// the person's own Modal and nothing is asked of the router until a press; Wan sends no end picture, nothing before the tick and one job per press; a
// "not available where you are" answer moves a shot the page chose to Wan 2.2 with one line and sends nothing by itself; a hand-picked engine is never
// changed; the refusal is remembered for new shots and saved shots keep their engine. No engine was run.
import { runPage } from "./page.mjs";

const CLIP = Buffer.from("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", "base64");   // a tiny stand-in video: five seconds of one colour
const JOB = "eyJwIjoibW9kYWwiLCJpZCI6InN0YW5kaW4ifQ", LINE = "MiniMax H3 is not available where you are, so this shot now uses Wan 2.2, which has no such limit.";   // updated: the fallback is Wan 2.2 again (the owner's decision, 27 Dec 2026)

const fakeBridge = ({ job, clip }) => {
  window.__calls = []; let polls = 0;
  const fail = (status, data) => Object.assign(new Error(data.message || data.error), { status, code: data.error, data });
  const refused = () => fail(451, { error: "territory", message: "MiniMax H3 is not available where you are (US, EU, UK, South Korea)." });
  const api = async (path, o = {}) => {
    window.__calls.push({ method: o.method || "GET", path, body: typeof o.body === "string" ? o.body : "" });
    const mode = window.localStorage.getItem("stand-in:mode") || "";
    if (path === "/v1/effects/keys") return { services: [{ provider: "modalh3", connected: true }] };
    if (path === "/v1/effects/modal/h3/mask/where") throw mode === "where" ? refused() : fail(404, { error: "Unknown job." });
    if (path === "/v1/effects/modal/h3/film") throw mode === "film" ? refused() : fail(500, { error: "not expected" });
    if (path === "/v1/gen/run") { polls = 0; return { pending: true, status: "queued", job }; }
    if (path === `/v1/gen/job?job=${job}`) return ++polls < 2 ? { pending: true, status: "running", job } : { url: clip };
    throw fail(404, { error: "not found" });
  };
  const fake = { signedIn: () => true, isPaid: () => true, api, signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const outside = [];
const beforeGoto = async (page, srv) => {
  await page.addInitScript(fakeBridge, { job: JOB, clip: `data:video/mp4;base64,${CLIP.toString("base64")}` });
  await page.route("**/*", async (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
    outside.push(u); return route.abort();
  });
};
const text = (page, sel) => page.locator(sel).innerText();
const writes = (page) => page.evaluate(() => window.__calls.filter((c) => c.method !== "GET").map((c) => c.path));
const force = (page) => page.evaluate(() => { const b = document.getElementById("film-real"); b.disabled = false; b.click(); });
const says = (page, re) => page.waitForFunction((r) => new RegExp(r).test(document.getElementById("film-status").textContent), re.source);
const choose = (page, n) => page.locator(`#film-list li:nth-child(${n}) button`).click();
const engine = (page) => page.inputValue("#film-engine");
const mode = (page, m) => page.evaluate((v) => window.localStorage.setItem("stand-in:mode", v), m);
const start = async (page) => {
  await page.click("#starter-shoot");
  await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
  await page.evaluate(() => { document.getElementById("film-panel").dataset.pollMs = "100"; });
};
const attach = async (page, which) => {
  const png = await page.screenshot({ clip: { x: which === "end" ? 40 : 0, y: 0, width: 320, height: 180 } });
  await page.setInputFiles(`#film-picture-${which}`, { name: `${which}.png`, mimeType: "image/png", buffer: png });
  await page.waitForFunction((w) => document.getElementById(`film-picture-${w}-view`).src.startsWith("data:image/jpeg"), which);
};
const review = async (page) => {
  await page.click("#film-real");
  await page.waitForSelector("#film-confirm:not([hidden])");
  if (await page.isVisible("#film-checks-override")) await page.check("#film-checks-override");
};

const steps = [
  { name: "a new shot starts on MiniMax H3 on the own Modal, with the one measured run in its note, and nothing is asked of the router", async run({ page, assert }) {
    await start(page);
    assert.equal(await engine(page), "h3-modal");
    assert.match(await text(page, "#film-engine-note"), /run twice from this page\. On 27 Dec 2026, 5 s at 480p took 102 seconds and cost at most about US\$0\.18/);
    assert.match(await text(page, "#film-estimate"), /two runs are the only guide \(estimate, not a bill\)/);
    assert.match(await text(page, "#film-h3-key"), /checked when you press Make it real/);
    assert.equal(await page.evaluate(() => window.__calls.length), 0);
  } },
  { name: "Wan 2.2 by hand: an attached end picture is not sent and the screen says so; nothing goes before the tick; one press starts one job, kept in the Library", async run({ page, assert }) {
    await choose(page, 2);
    await page.click("#film-make-draft");   // the draft is made while MiniMax H3 is selected; it is sent with Wan 2.2 further down
    assert.match(await text(page, "#film-takes"), /Take 1: MiniMax H3 on your own Modal account/);
    await page.selectOption("#film-engine", "modal-ltx-frames");
    await attach(page, "start"); await attach(page, "end");
    assert.equal(await page.isHidden("#film-end-unsent"), true);
    await page.selectOption("#film-engine", "wanhd-modal");
    assert.match(await text(page, "#film-estimate"), /US\$0\.33 to US\$0\.81/);   // updated: the low end is now the measured 443 s
    assert.match(await text(page, "#film-engine-note"), /about 7 to 15 minutes, and costs the most/);   // updated: the measured run came in under 8 minutes
    assert.match(await text(page, "#film-engine-note"), /took 443 seconds and cost about US\$1\.03.*camera turned the other way from the words/);
    await page.selectOption("#film-engine", "wan-modal");
    assert.match(await text(page, "#film-engine-note"), /took 134 seconds and cost about US\$0\.20.*people came out smeared/);
    assert.equal(await page.isVisible("#film-end-unsent"), true);
    assert.equal(await page.isHidden("#film-picture-end"), true);
    assert.equal(await page.inputValue("#film-modal-resolution"), "480p");
    await page.fill("#film-prompt", "The street wakes up."); await page.dispatchEvent("#film-prompt", "change");
    await review(page);
    assert.match(await text(page, "#film-confirm-text"), /Wan 2\.2 on your own Modal account.*No end picture is sent.*US\$0\.03 to US\$0\.29/);
    await force(page);
    await says(page, /Confirm the send first/);
    assert.deepEqual(await writes(page), []);
    await page.check("#film-confirm-check"); await page.click("#film-real");
    await force(page);
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.task === "done");
    await says(page, /It is in your Library/);
    assert.deepEqual(await writes(page), ["/v1/gen/run"]);
    assert.match(await text(page, "#film-takes"), /Take 1: Wan 2\.2 on your own Modal account: start picture, draft/, "a sent take names the engine it was sent with");
    const body = JSON.parse(await page.evaluate(() => window.__calls.find((c) => c.path === "/v1/gen/run").body));
    assert.deepEqual(Object.keys(body), ["provider", "model", "raw", "prompt", "images", "aspect", "duration", "resolution"]);
    assert.deepEqual([body.provider, body.model, body.duration, body.resolution, body.images.length], ["modal", "wan-i2v", 5, "480p", 1]);
  } },
  { name: "refused at the first press: one line, the shot moves to Wan 2.2, nothing is sent", async run({ page, assert }) {
    await mode(page, "where");
    await choose(page, 1);
    assert.equal(await engine(page), "h3-modal");
    await page.click("#film-real");
    await says(page, /now uses Wan 2\.2, which/);   // updated: the fallback is Wan 2.2 again (the owner's decision)
    assert.equal(await text(page, "#film-status"), LINE);
    assert.equal(await engine(page), "wan-modal");   // updated: the fallback is Wan 2.2 again (the owner's decision)
    assert.equal(await page.isHidden("#film-confirm"), true);
    assert.deepEqual(await writes(page), ["/v1/gen/run"], "only the Wan job sent before");
    assert.equal(await page.evaluate(() => window.__calls.filter((c) => c.path.includes("/h3/status/") || c.path.includes("/h3/film")).length), 0);
  } },
  { name: "a hand-picked MiniMax H3 is never changed: it says it is not available and sends nothing", async run({ page, assert }) {
    await choose(page, 3);
    await page.selectOption("#film-engine", "modal-ltx-frames");
    await page.selectOption("#film-engine", "h3-modal");
    await page.click("#film-real");
    await says(page, /so nothing more is sent/);
    assert.equal(await engine(page), "h3-modal");
    assert.deepEqual(await writes(page), ["/v1/gen/run"]);
  } },
  { name: "remembered in this browser: saved shots keep their engine, and new shots start on Wan 2.2", async run({ page, assert }) {
    await page.reload();
    await start(page);
    await choose(page, 1); assert.equal(await engine(page), "wan-modal");   // updated: the fallback is Wan 2.2 again (the owner's decision)
    await choose(page, 2); assert.match(await text(page, "#film-takes"), /Take 1: Wan 2\.2 on your own Modal account: start picture/, "a sent take still names its engine after a reload");
    await choose(page, 3); assert.equal(await engine(page), "h3-modal", "the hand-picked one is kept");
    await page.evaluate(() => window.localStorage.removeItem("syok-open-world:film-shots"));
    await page.reload();
    await start(page);
    for (const n of [1, 2, 3]) { await choose(page, n); assert.equal(await engine(page), "wan-modal", `shot ${n}`); }   // updated: the fallback is Wan 2.2 again (the owner's decision)
  } },
  { name: "refused only at the send: the one press is not repeated, the shot moves to Wan 2.2 and waits for the person", async run({ page, assert }) {
    await page.evaluate(() => window.localStorage.clear());
    await mode(page, "film");
    await page.reload();
    await start(page);
    assert.equal(await engine(page), "h3-modal");
    await attach(page, "start");
    await page.check("#film-h3-territory");
    await review(page);
    await page.check("#film-confirm-check"); await page.click("#film-real");
    await says(page, /now uses Wan 2\.2, which/);   // updated: the fallback is Wan 2.2 again (the owner's decision)
    assert.equal(await text(page, "#film-status"), LINE);
    assert.equal(await engine(page), "wan-modal");   // updated: the fallback is Wan 2.2 again (the owner's decision)
    assert.equal(await page.isHidden("#film-confirm"), true);
    await force(page);
    await page.waitForSelector("#film-confirm:not([hidden])");   // a press on the Wan 2.2 shot shows its own estimate and asks for a new tick
    assert.equal(await page.isChecked("#film-confirm-check"), false);
    assert.deepEqual(await writes(page), ["/v1/effects/modal/h3/film"]);
  } },
  { name: "no real host was called and there is no sideways scroll on a phone", async run({ page, assert }) {
    assert.deepEqual(outside, []);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
  } },
];

const r = await runPage(steps, { beforeGoto, screenshot: "film-default.png", timeout: 90000 });
process.exit(r.ok ? 0 : 1);
