// e2e for the successor test entry (Alibaba wan3.0-video, never run), with a FAKE bridge and no network. // updated: the upscale recipe box was removed (nothing can run it)
// Proves: the entry is absent from the Film engine list until its switch is applied (risk box first), is listed alone (LTX stays off), keeps Send off with the
// reason in words and an honest note; no enlarging control is offered and the edit files carry no enlarging notes; switching the entry off puts the shot back on the default engine; and in every step no request left the page (bridge calls = 0).
import fs from "node:fs";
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
// updated: the list now holds the Modal engine too, puts the ones that can send first, and ends with the disabled "Modal depth-guided (not built)" entry; the three depth-guided engines are sendable too
// updated: the two MiniMax H3 engines are built in
const BUILT_IN = ["h3-modal", "alibaba-wan21-vace-plus", "modal-ltx-frames", "wan-modal", "wanhd-modal", "depth-fal-ltx2", "depth-ws-ltx2", "depth-ws-vace", "h3-fal", "h3-magichour"];   // updated: the new default is listed first, and the two Wan 2.2 engines   // updated: engines that cannot send are no longer listed
const WITH_TEST = ["h3-modal", "alibaba-wan21-vace-plus", "modal-ltx-frames", "wan-modal", "wanhd-modal", "depth-fal-ltx2", "depth-ws-ltx2", "depth-ws-vace", "h3-fal", "h3-magichour", "alibaba-wan30-video"];   // updated: the new default is listed first, and the two Wan 2.2 engines   // updated: engines that cannot send are no longer listed
const text = (page, sel) => page.locator(sel).innerText();
const engines = (page) => page.$$eval("#film-engine option", (o) => o.map((x) => x.value));
const calls = (page) => page.evaluate(() => window.__bridgeCalls);
const stored = (page) => page.evaluate(() => localStorage.getItem("syok_open_world_advanced"));
const openAdv = async (page) => { if (!(await page.isVisible("#adv-box > p"))) { if (!(await page.evaluate(() => document.getElementById("settings-wrap").open))) await page.click("#settings-wrap > summary"); await page.evaluate(() => { document.getElementById("adv-box").open = true; }); } };
const noTraffic = async (page, assert) => { assert.equal(await calls(page), 0, "no bridge call"); assert.deepEqual(outside, [], "no outside request"); assert.deepEqual(requests, [], "no request to another host"); };
const grab = async (page, id) => { const dl = page.waitForEvent("download"); await page.click(id); const d = await dl; return { name: d.suggestedFilename(), text: fs.readFileSync(await d.path(), "utf8") }; };

const steps = [
  { name: "off by default: the Film list has the three built-in engines, nothing is stored, and no enlarging control is offered", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    assert.deepEqual(await engines(page), BUILT_IN);
    assert.equal(await stored(page), null);
    await openAdv(page);
    assert.equal(await page.isChecked("#adv-successor-on"), false);
    assert.equal(await page.getAttribute("#settings-panel", "data-successor"), "off");
    assert.equal(await page.locator("[id^=film-upscale]").count(), 0);   // updated: the box is gone
    await noTraffic(page, assert);
  } },
  { name: "ticking the switch alone changes nothing: Apply stays off until the risk box is ticked", async run({ page, assert }) {
    await page.check("#adv-successor-on");
    assert.match(await text(page, "#adv-changes"), /Turn ON the test entry for the planned VACE successor \(Alibaba wan3\.0-video, never run\)/);
    assert.equal(await page.isDisabled("#adv-apply"), true);
    await page.evaluate(() => { const b = document.getElementById("adv-apply"); b.disabled = false; b.click(); });
    assert.match(await text(page, "#adv-status"), /Tick the box/);
    assert.equal(await stored(page), null);
    assert.deepEqual(await engines(page), BUILT_IN);
    await noTraffic(page, assert);
  } },
  { name: "applied: the entry is listed (LTX is not), it shows its never-run note, Send stays off, a draft shows the package and nothing goes out", async run({ page, assert }) {
    await page.check("#adv-consent"); await page.click("#adv-apply");
    assert.deepEqual(JSON.parse(await stored(page)), { connectionsOff: false, endpoints: [], successorOn: true });
    assert.equal(await page.getAttribute("#settings-panel", "data-successor"), "on"); assert.equal(await page.getAttribute("#settings-panel", "data-ltx"), "off");
    assert.deepEqual(await engines(page), WITH_TEST); // updated: same entries, sendable ones first
    await page.selectOption("#film-engine", "alibaba-wan30-video");
    assert.equal(await page.isVisible("#film-engine-note"), true);
    assert.match(await text(page, "#film-engine-note"), /has not been tried/); assert.match(await text(page, "#film-engine-note"), /cannot lock the layout with depth/); assert.match(await text(page, "#film-engine-note"), /Sending is built for it/); assert.doesNotMatch(await text(page, "#film-engine-note"), /not built/);   // updated: sending is now built; the never-run wording stays
    assert.equal(await page.isVisible("#film-send-box"), true, "the send box is there for the test entry (updated: sending is built)");
    assert.equal(await cannotSend(page), true);
    assert.match(await text(page, "#film-send-missing"), /Nothing is sent yet\. Missing: .*Make a draft first.*Choose the clip file/);   // updated: sending is built, so the reasons are the normal ones
    assert.match(await text(page, "#film-estimate"), /US\$[\d.]+ for [\d.]+ billed s of drafts at 480P \(estimate, not measured\)/);   // updated: the estimate follows the send resolution (480P first)
    assert.match(await text(page, "#film-estimate"), /never been run/);
    await page.click("#film-make-draft");
    const pkg = JSON.parse(await text(page, "#film-package"));
    assert.equal(pkg.engine, "alibaba-wan30-video"); assert.equal(pkg.sent, false); assert.equal(pkg.send.enabled, false);
    assert.ok(pkg.warnings.some((w) => /no depth, pose or layout control/.test(w)));
    // updated: there is no separate Send button to force any more. With nothing reviewed, a press of the one button only PREPARES the shot (for this route it saves the clip in storage), so it is not pressed here;
    // that a press without the tick starts no engine job is forced in filmsend.mjs, filmwan30.mjs and filmdepth.mjs. What is checked here: nothing can be sent and no estimate is up.
    assert.equal(await page.isHidden("#film-confirm"), true);
    assert.equal(await cannotSend(page), true);
    const dump = await page.evaluate(() => JSON.stringify({ l: Object.entries(localStorage), s: Object.entries(sessionStorage), c: document.cookie }));
    assert.ok(!/token|secret|password|key=/i.test(dump), "no secret-looking text in storage");
    await noTraffic(page, assert);
  } },
  // updated: the three upscale recipe steps became one: the edit files carry no enlarging notes
  { name: "the edit files are saved with no enlarging notes", async run({ page, assert }) {
    for (const id of ["edl", "otio", "fcpxml"]) assert.doesNotMatch((await grab(page, `#edit-export-${id}`)).text, /upscale/i, id);
    await noTraffic(page, assert);
  } },
  { name: "phone width: the new boxes do not make the page scroll sideways", async run({ page, assert }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await openAdv(page);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
    await page.setViewportSize({ width: 1280, height: 800 });
  } },
  { name: "turning the entry off again removes it, puts the shot back on the default engine, and a reload keeps it off", async run({ page, assert }) {
    await openAdv(page);
    await page.uncheck("#adv-successor-on"); await page.check("#adv-consent");
    assert.match(await text(page, "#adv-changes"), /Turn OFF the successor test entry/);
    await page.click("#adv-apply");
    assert.equal(await page.getAttribute("#settings-panel", "data-successor"), "off");
    assert.equal(JSON.parse(await stored(page)).successorOn, undefined);
    assert.deepEqual(await engines(page), BUILT_IN);
    assert.equal(await page.inputValue("#film-engine"), "h3-modal"); // updated: back to the default engine, which can send
    // updated: the default engine now has its own note, so instead of "hidden": the test entry's note is gone and only the Modal one shows
    assert.doesNotMatch(await text(page, "#film-engine-note"), /has not been tried|wan3\.0/);
    assert.match(await text(page, "#film-engine-note"), /MiniMax H3 on your own Modal account/);   // updated: the default engine's note
    await page.reload({ waitUntil: "load" });
    assert.deepEqual(await engines(page), BUILT_IN);
    await noTraffic(page, assert);
  } },
];

const r = await runPage(steps, { beforeGoto, initScript: fakeBridge, screenshot: "filmnext.png" });
process.exit(r.ok ? 0 : 1);
