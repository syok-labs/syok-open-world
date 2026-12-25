// e2e for Check this clip (Film panel). No network, no bridge. It really records the starter shoot (software GL) and checks that clip, then checks clips made in the page
// (all black, frozen grey, and a moving one) as files, plus a file that is not a video. Proves: the results list shows every rule in plain words, a real recorded clip passes
// black/frozen/size, bad clips are flagged "Fix first", results are advice only (Send is not unlocked or locked by them), the upload guard is still asked, the file is never uploaded,
// and the page called no outside host.
import { runPage } from "./page.mjs";

// updated: there is one button now. "Cannot send" = nothing is confirmed, and with the estimate on screen the button is also off.
const cannotSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "false" && ((await page.isHidden("#film-confirm")) || (await page.isDisabled("#film-real")));
const canSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "true" && (await page.isEnabled("#film-real"));
const outside = [];
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const text = (page, sel) => page.locator(sel).innerText();
const rule = async (page, r) => ({ ok: await page.getAttribute(`#film-clipcheck li[data-rule="${r}"]`, "data-ok"), severity: await page.getAttribute(`#film-clipcheck li[data-rule="${r}"]`, "data-severity"), text: await text(page, `#film-clipcheck li[data-rule="${r}"]`) });
// A WebM clip made inside the page: kind = black | grey | moving, about 2 seconds, 320 by 180.
const makeClip = (page, kind) => page.evaluate(async (k) => {
  const c = document.createElement("canvas"); c.width = 320; c.height = 180; const g = c.getContext("2d");
  const stream = c.captureStream(15), rec = new MediaRecorder(stream, { mimeType: "video/webm" }), chunks = [];
  rec.ondataavailable = (e) => chunks.push(e.data);
  const done = new Promise((r) => { rec.onstop = r; }); rec.start();
  const t0 = performance.now();
  await new Promise((resolve) => { const tick = () => { const t = performance.now() - t0; g.fillStyle = k === "black" ? "#000" : k === "grey" ? "#808080" : `hsl(${(t / 5) % 360},80%,50%)`; g.fillRect(0, 0, 320, 180); if (k === "moving") { g.fillStyle = "#fff"; g.fillRect((t / 10) % 300, 80, 20, 20); } if (t < 2200) requestAnimationFrame(tick); else resolve(); }; tick(); });
  rec.stop(); await done;
  const buf = new Uint8Array(await new Blob(chunks, { type: "video/webm" }).arrayBuffer());
  return Array.from(buf);
}, kind);
const pick = (page, name, type, bytes) => page.setInputFiles("#film-clipcheck-file", { name, mimeType: type, buffer: Buffer.from(bytes) });
let recorded = null;

const steps = [
  { name: "before any clip: the check box says so, the recorded-clip button is off, nothing is listed", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    assert.equal(await page.isVisible("#film-clipcheck-box"), true);
    assert.equal(await page.isDisabled("#film-clipcheck-recorded"), true);
    assert.match(await text(page, "#film-clipcheck-summary"), /No clip checked for this shot yet\. Choose a clip file, or record one first/);
    assert.equal(await page.locator("#film-clipcheck li").count(), 0);
  } },
  { name: "an all-black clip: black frames and the frozen picture are flagged Fix first; length and size are still read", async run({ page, assert }) {
    await pick(page, "black.webm", "video/webm", await makeClip(page, "black"));
    await page.waitForFunction(() => document.querySelectorAll("#film-clipcheck li").length === 6, null, { timeout: 60000 });
    assert.deepEqual((await page.locator("#film-clipcheck li").evaluateAll((l) => l.map((x) => x.dataset.rule))), ["clip_file", "clip_length", "clip_size", "clip_black", "clip_frozen", "clip_audio"]);
    const b = await rule(page, "clip_black"); assert.equal(b.ok, "false"); assert.equal(b.severity, "block"); assert.match(b.text, /^Fix first: \d+ of \d+ sampled frames are black/);
    assert.equal((await rule(page, "clip_frozen")).severity, "block");
    assert.match((await rule(page, "clip_size")).text, /320 by 180/);
    assert.match((await rule(page, "clip_length")).text, /The clip is \d(\.\d)? s/);
    assert.equal((await rule(page, "clip_file")).ok, "true");
    assert.match(await text(page, "#film-clipcheck-summary"), /Check this clip \(black\.webm\): \d+ problems? found in the clip/);
  } },
  { name: "a flat grey clip is not black but IS frozen; a moving clip is neither", async run({ page, assert }) {
    await pick(page, "grey.webm", "video/webm", await makeClip(page, "grey"));
    await page.waitForFunction(() => /grey\.webm/.test(document.getElementById("film-clipcheck-summary").textContent), null, { timeout: 60000 });
    assert.equal((await rule(page, "clip_black")).ok, "true");
    assert.equal((await rule(page, "clip_frozen")).severity, "block");
    await pick(page, "moving.webm", "video/webm", await makeClip(page, "moving"));
    await page.waitForFunction(() => /moving\.webm/.test(document.getElementById("film-clipcheck-summary").textContent), null, { timeout: 60000 });
    assert.equal((await rule(page, "clip_black")).ok, "true");
    assert.equal((await rule(page, "clip_frozen")).ok, "true", (await rule(page, "clip_frozen")).text);
  } },
  { name: "the picture shape is compared with the camera: a 16:9 clip against the starter cameras passes; a file that is not a video is reported, not crashed on", async run({ page, assert }) {
    assert.equal((await rule(page, "clip_size")).ok, "true");
    await pick(page, "notes.txt", "text/plain", Buffer.from("this is not a video at all"));
    await page.waitForFunction(() => /notes\.txt/.test(document.getElementById("film-clipcheck-summary").textContent), null, { timeout: 60000 });
    const f = await rule(page, "clip_file"); assert.equal(f.ok, "false"); assert.match(f.text, /upload guard would refuse this file: The clip must be an MP4 or WebM video/);
    assert.equal((await rule(page, "clip_length")).severity, "block");
    assert.equal((await rule(page, "clip_size")).severity, "block");
  } },
  { name: "record the starter shoot for real, then Check the recorded clip: file, size, black and frozen all pass; length is compared with the whole shoot", async run({ page, assert }) {
    await page.click("#record");
    await page.waitForFunction(() => document.documentElement.dataset.recorded || /Recording stopped|cannot write any video/.test(document.getElementById("record-status").textContent), null, { timeout: 280000 });
    recorded = JSON.parse(await page.evaluate(() => document.documentElement.dataset.recorded || "null"));
    assert.ok(recorded && recorded.clipBytes > 1000, "the page did not record: " + await text(page, "#record-status"));
    await page.waitForFunction(() => !document.getElementById("film-clipcheck-recorded").disabled);
    await page.click("#film-clipcheck-recorded");
    await page.waitForFunction(() => /Whitebox clip\.mp4/.test(document.getElementById("film-clipcheck-summary").textContent), null, { timeout: 120000 });
    for (const r of ["clip_file", "clip_size", "clip_black", "clip_frozen", "clip_audio"]) { const x = await rule(page, r); assert.equal(x.ok, "true", `${r}: ${x.text}`); }
    const len = await rule(page, "clip_length"); assert.equal(len.ok, "true", len.text);
    assert.match(await text(page, "#film-status"), /against the whole shoot/);
    assert.match((await rule(page, "clip_size")).text, new RegExp(`${recorded.width} by ${recorded.height}`));
  } },
  { name: "advice only: the check never unlocks Send or the upload, and results stay with the shot they were made for", async run({ page, assert }) {
    assert.equal(await cannotSend(page), true);
    assert.equal(await page.getAttribute("#film-panel", "data-send-ready"), "false");
    const first = await page.getAttribute("#film-panel", "data-selected");
    await page.click("#film-list li:nth-child(2) button");
    assert.notEqual(await page.getAttribute("#film-panel", "data-selected"), first);
    assert.equal(await page.locator("#film-clipcheck li").count(), 0);
    await page.click(`#film-list li:nth-child(1) button`);
    assert.equal(await page.locator("#film-clipcheck li").count(), 6);
  } },
  { name: "the page called no outside host (the clip is read on this device)", async run({ assert }) { assert.deepEqual(outside, []); } },
];

const r = await runPage(steps, { beforeGoto, screenshot: "clipcheck.png", timeout: 290000 });
process.exit(r.ok ? 0 : 1);
