// e2e for the optional LTX engine (Phase 8), with a FAKE bridge and no network. Proves: LTX is absent from the Film engine list while off;
// switching it on needs the risk box and then lists it but keeps Send off (no endpoint, then with one: sending is not built); the package shows the
// request it would send; switching it off removes it again; and in every step no request left the page (fake bridge calls = 0, outside requests = 0).
import { runPage } from "./page.mjs";

// updated: there is one button now. "Cannot send" = nothing is confirmed, and with the estimate on screen the button is also off.
const cannotSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "false" && ((await page.isHidden("#film-confirm")) || (await page.isDisabled("#film-real")));
const canSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "true" && (await page.isEnabled("#film-real"));
const outside = [];
const fakeBridge = () => {
  window.__bridgeCalls = 0;
  const api = async () => { window.__bridgeCalls += 1; return { ok: true }; };
  const fake = { signedIn: () => true, isPaid: () => true, api, apiRaw: api, signInUrl: () => "/app/", ready: async () => {}, account: () => null };
  Object.defineProperty(window, "SyokOpenWorldBridge", { get: () => fake, set: () => {}, configurable: true });
};
const requests = [];
const beforeGoto = async (page, srv) => {
  page.on("request", (r) => { const u = r.url(); if (!u.startsWith(srv.url) && !u.startsWith("data:") && !u.startsWith("blob:")) requests.push(u); });
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const text = (page, sel) => page.locator(sel).innerText();
// updated: the list now holds the Modal engine too, puts the ones that can send first, and ends with the disabled "Modal depth-guided (not built)" entry; the three depth-guided engines are sendable too
// updated: the two MiniMax H3 engines are built in
const BUILT_IN = ["h3-modal", "alibaba-wan21-vace-plus", "modal-ltx-frames", "wan-modal", "wanhd-modal", "depth-fal-ltx2", "depth-ws-ltx2", "depth-ws-vace", "h3-fal", "h3-magichour"];   // updated: the new default is listed first, and the two Wan 2.2 engines   // updated: engines that cannot send are no longer listed
const WITH_LTX = ["h3-modal", "alibaba-wan21-vace-plus", "modal-ltx-frames", "wan-modal", "wanhd-modal", "depth-fal-ltx2", "depth-ws-ltx2", "depth-ws-vace", "h3-fal", "h3-magichour", "ltx"];   // updated: the new default is listed first, and the two Wan 2.2 engines   // updated: engines that cannot send are no longer listed
const engines = (page) => page.$$eval("#film-engine option", (o) => o.map((x) => x.value));
const calls = (page) => page.evaluate(() => window.__bridgeCalls);
const stored = (page) => page.evaluate(() => localStorage.getItem("syok_open_world_advanced"));
const openAdv = async (page) => { if (!(await page.isVisible("#adv-box > p"))) { if (!(await page.evaluate(() => document.getElementById("settings-wrap").open))) await page.click("#settings-wrap > summary"); await page.evaluate(() => { document.getElementById("adv-box").open = true; }); } };
const noTraffic = async (page, assert) => { assert.equal(await calls(page), 0, "no bridge call"); assert.deepEqual(outside, [], "no outside request"); assert.deepEqual(requests, [], "no request to another host"); };

const steps = [
  { name: "LTX off by default: the Film engine list has the three built-in engines only, and nothing is stored", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    assert.deepEqual(await engines(page), BUILT_IN);
    assert.equal(await stored(page), null);
    await openAdv(page);
    assert.equal(await page.isChecked("#adv-ltx-on"), false);
    assert.equal(await page.getAttribute("#settings-panel", "data-ltx"), "off");
    await noTraffic(page, assert);
  } },
  { name: "ticking LTX alone changes nothing: Apply stays off until the risk box is ticked, and a forced click does nothing", async run({ page, assert }) {
    await page.check("#adv-ltx-on");
    assert.match(await text(page, "#adv-changes"), /Turn ON the optional LTX video engine/);
    assert.equal(await page.isDisabled("#adv-apply"), true);
    await page.evaluate(() => { const b = document.getElementById("adv-apply"); b.disabled = false; b.click(); });
    assert.match(await text(page, "#adv-status"), /Tick the box/);
    assert.equal(await stored(page), null);
    assert.deepEqual(await engines(page), BUILT_IN);
    await noTraffic(page, assert);
  } },
  { name: "on without an endpoint: LTX is listed, a draft shows the request, Send stays off and says what is missing", async run({ page, assert }) {
    await page.check("#adv-consent"); await page.click("#adv-apply");
    assert.deepEqual(JSON.parse(await stored(page)), { connectionsOff: false, endpoints: [], ltxOn: true });
    assert.equal(await page.getAttribute("#settings-panel", "data-ltx"), "no_endpoint");
    assert.match(await text(page, "#adv-status"), /no Cloud GPU endpoint named "LTX"/);
    assert.deepEqual(await engines(page), WITH_LTX);
    await page.selectOption("#film-engine", "ltx");
    assert.equal(await page.isHidden("#film-send-box"), true, "no Alibaba send box for LTX");
    assert.equal(await cannotSend(page), true);
    assert.match(await text(page, "#film-send-missing"), /Nothing is sent yet\..*named "LTX"/);
    assert.match(await text(page, "#film-estimate"), /unknown for \d+(\.\d+)? s of drafts \(estimate, not measured\)/);
    await page.click("#film-make-draft");
    const pkg = JSON.parse(await text(page, "#film-package"));
    assert.equal(pkg.engine, "ltx"); assert.equal(pkg.sent, false); assert.equal(pkg.send.enabled, false);
    assert.equal(pkg.ltx.refusal, null);
    assert.deepEqual(Object.keys(pkg.ltx.request), ["pipeline", "prompt", "width", "height", "num_frames", "frame_rate", "seed"]);
    assert.equal(pkg.ltx.request.width, 960); assert.equal(pkg.ltx.request.height, 512); assert.equal((pkg.ltx.request.num_frames - 1) % 8, 0);
    assert.equal(await cannotSend(page), true);
    await page.evaluate(() => { const b = document.getElementById("film-real"); b.disabled = false; b.click(); });   // forced click: nothing may go out
    await noTraffic(page, assert);
  } },
  { name: "on with an endpoint saved as LTX: still no send (sending is not built), the reason is in words, no key is stored", async run({ page, assert }) {
    await openAdv(page);
    await page.click("#adv-preset-ltx");
    assert.equal(await page.inputValue("#adv-name"), "LTX"); assert.equal(await page.inputValue("#adv-kind"), "gpu");
    await page.fill("#adv-url", "https://me--syok-ltx-example-ltx-generate.modal.run"); await page.click("#adv-add");
    assert.equal(await page.locator("#adv-list li").count(), 1);
    await page.check("#adv-consent"); await page.click("#adv-apply");
    assert.equal(await page.getAttribute("#settings-panel", "data-ltx"), "ready");
    assert.deepEqual(JSON.parse(await stored(page)), { connectionsOff: false, endpoints: [{ name: "LTX", kind: "gpu", url: "https://me--syok-ltx-example-ltx-generate.modal.run" }], ltxOn: true });
    assert.equal(await page.inputValue("#film-engine"), "ltx");
    assert.match(await text(page, "#film-send-missing"), /not built in this version/);
    assert.equal(await cannotSend(page), true);
    await page.evaluate(() => { const b = document.getElementById("film-real"); b.disabled = false; b.click(); });
    assert.equal(await cannotSend(page), true);
    const dump = await page.evaluate(() => JSON.stringify({ l: Object.entries(localStorage), s: Object.entries(sessionStorage), c: document.cookie }));
    assert.ok(!/token|secret|password|key=|Modal-Key/i.test(dump), "no secret-looking text in storage");
    await noTraffic(page, assert);
  } },
  { name: "the request builder refuses a 540-high size in words, inside the page, and no request goes out", async run({ page, assert }) {
    const bad = await page.evaluate(async () => { const m = await import("./editor/src/ltx.mjs"); try { m.buildLtxJob({ prompt: "x", height: 540 }); return "built"; } catch (e) { return e.message; } });
    assert.match(bad, /multiple of 64/);
    await noTraffic(page, assert);
  } },
  { name: "turning LTX off again removes it from the list, puts the shot back on the default engine, and nothing went out", async run({ page, assert }) {
    await openAdv(page);
    await page.uncheck("#adv-ltx-on"); await page.check("#adv-consent");
    assert.match(await text(page, "#adv-changes"), /Turn OFF the optional LTX video engine/);
    await page.click("#adv-apply");
    assert.equal(await page.getAttribute("#settings-panel", "data-ltx"), "off");
    assert.deepEqual(JSON.parse(await stored(page)).ltxOn, undefined);
    assert.deepEqual(await engines(page), BUILT_IN);
    assert.equal(await page.inputValue("#film-engine") !== "ltx", true);
    await page.reload({ waitUntil: "load" });
    assert.deepEqual(await engines(page), BUILT_IN);
    await noTraffic(page, assert);
  } },
];

const r = await runPage(steps, { beforeGoto, initScript: fakeBridge, screenshot: "ltx.png" });
process.exit(r.ok ? 0 : 1);
