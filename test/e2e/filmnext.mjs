// e2e for the successor test entry (Alibaba wan3.0-video, never run) and the upscale recipe option, with a FAKE bridge and no network.
// Proves: the entry is absent from the Film engine list until its switch is applied (risk box first), is listed alone (LTX stays off), keeps Send off with the
// reason in words and an honest note; the upscale tick box writes only comment lines into the EDL / OTIO / Final Cut XML downloads; a bad shape gives a plain
// sentence and no notes; switching the entry off puts the shot back on the default engine; and in every step no request left the page (bridge calls = 0).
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
  { name: "off by default: the Film list has the three built-in engines, nothing is stored, and the upscale option is off", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    assert.deepEqual(await engines(page), BUILT_IN);
    assert.equal(await stored(page), null);
    await openAdv(page);
    assert.equal(await page.isChecked("#adv-successor-on"), false);
    assert.equal(await page.getAttribute("#settings-panel", "data-successor"), "off");
    assert.equal(await page.isChecked("#film-upscale-on"), false);
    assert.equal(await page.getAttribute("#film-panel", "data-upscale"), "");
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
  { name: "upscale option: a plan for the selected shot's engine is shown, the recipe is plain text, and the tick box off writes nothing", async run({ page, assert }) {
    assert.match(await text(page, "#film-upscale-note"), /Plan for .*\(1280 by 720 from Alibaba wan3\.0-video/);
    assert.match(await text(page, "#film-upscale-note"), /stretched by 0\.74 percent/); assert.match(await text(page, "#film-upscale-note"), /Not written into the edit files until you tick the box/);
    assert.match(await text(page, "#film-upscale-recipe"), /^mkdir frames out_frames\nffmpeg -i input\.mp4 /); assert.match(await text(page, "#film-upscale-recipe"), /realesrgan-ncnn-vulkan -i frames -o out_frames -n realesr-animevideov3 -s 2 -f png/);
    assert.deepEqual(await page.$$eval("#film-upscale-method option", (o) => o.map((x) => x.value)), ["realesrgan-ncnn", "realesrgan-python"]);
    assert.match(await text(page, "#film-upscale-method"), /\(MIT\)[\s\S]*\(BSD-3-Clause\)/);
    assert.equal(await page.inputValue("#film-upscale-fps"), "30");
    assert.equal(await page.getAttribute("#film-panel", "data-upscale"), "");
    const edl = await grab(page, "#edit-export-edl");
    assert.doesNotMatch(edl.text, /UPSCALE/);
    await noTraffic(page, assert);
  } },
  { name: "tick the upscale box: the EDL, OTIO and Final Cut XML downloads carry the recipe as notes only, and the clips are the same", async run({ page, assert }) {
    const before = { edl: (await grab(page, "#edit-export-edl")).text, otio: JSON.parse((await grab(page, "#edit-export-otio")).text), fcp: (await grab(page, "#edit-export-fcpxml")).text };
    await page.check("#film-upscale-on");
    const data = JSON.parse(await page.getAttribute("#film-panel", "data-upscale"));
    assert.deepEqual(data, { target: "hd-1088", method: "realesrgan-ncnn", model: "realesr-animevideov3", fps: 30, width: 1280, height: 720, seconds: data.seconds });
    const edl = await grab(page, "#edit-export-edl");
    assert.match(edl.text, /\n\* UPSCALE PLAN \(plan only: nothing was run, nothing is upscaled by this page\): 1280x720 to 1920x1088 with Real-ESRGAN, portable program/);
    assert.ok(edl.text.indexOf("* UPSCALE PLAN") < edl.text.indexOf("001  AX")); assert.equal((edl.text.match(/^\d{3}  AX /gm) || []).length, 3);
    assert.equal(edl.text.split("\n").filter((l) => !l.startsWith("* UPSCALE")).join("\n").replace("\n\n\n", "\n\n"), before.edl, "only comment lines were added");
    const otio = JSON.parse((await grab(page, "#edit-export-otio")).text);
    assert.ok(Array.isArray(otio.metadata.syok_upscale_plan) && otio.metadata.syok_upscale_plan.some((l) => /^UPSCALE LICENCE: .*MIT/.test(l)));
    assert.deepEqual({ ...otio, metadata: {} }, { ...before.otio, metadata: {} });
    const fcp = (await grab(page, "#edit-export-fcpxml")).text;
    assert.match(fcp, /<fcpxml version="1\.10">\n  <!--\n/); assert.equal((fcp.match(/<asset-clip /g) || []).length, 3);
    assert.equal(fcp.replace(/\n  <!--\n[\s\S]*?\n  -->/, ""), before.fcp);
    assert.match(await page.locator("#status").innerText(), /with the upscale recipe as notes; nothing was upscaled/);
    await noTraffic(page, assert);
  } },
  { name: "the python route and other targets give the right recipe; a frame rate the plan cannot use gives a plain sentence and writes no notes", async run({ page, assert }) {
    await page.selectOption("#film-engine", "ltx").catch(() => {});   // not listed (LTX is off): the call is ignored
    await page.selectOption("#film-upscale-method", "realesrgan-python");
    assert.match(await text(page, "#film-upscale-recipe"), /^python inference_realesrgan_video\.py -i input\.mp4 -n realesr-animevideov3 -s 1\.512 --suffix out -o results/);
    await page.selectOption("#film-upscale-target", "qhd-1440");
    assert.match(await text(page, "#film-upscale-recipe"), /-s 2 --suffix out/); assert.doesNotMatch(await text(page, "#film-upscale-recipe"), /scale=/);
    await page.selectOption("#film-upscale-target", "uhd-2176");
    assert.match(await text(page, "#film-upscale-note"), /^Plan for /); assert.match(await text(page, "#film-upscale-recipe"), /-s 3\.023 --suffix out/); assert.match(await text(page, "#film-upscale-recipe"), /scale=3840:2176:flags=lanczos/);
    await page.fill("#film-upscale-fps", "0");
    assert.match(await text(page, "#film-upscale-note"), /^No plan: The frame rate must be a number from 1 to 120\./);
    assert.equal(await page.getAttribute("#film-panel", "data-upscale"), "", "no plan, no data");
    assert.equal(await page.isHidden("#film-upscale-recipe"), true);
    const edl = await grab(page, "#edit-export-edl");
    assert.doesNotMatch(edl.text, /UPSCALE/);
    await noTraffic(page, assert);
  } },
  { name: "phone width: the new boxes do not make the page scroll sideways", async run({ page, assert }) {
    await page.fill("#film-upscale-fps", "30"); await page.selectOption("#film-upscale-target", "hd-1088");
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
