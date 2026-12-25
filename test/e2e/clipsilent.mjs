// e2e for the silent sound track advice (clip_silent) in Check this clip. Real MP4 files made with the system ffmpeg (a silent AAC track, a normal tone, no sound track at all),
// read by the real site/editor/clip-reader.js in headless Chrome, which decodes the sound with its own decoder. Proves: with a sound cue in the shot, a silent track is a warning
// (never "Fix first", never touches Send), a normal track passes, a clip with no track gets the old missing-sound warning and no silent row, and nothing leaves the page.
import { spawnSync } from "node:child_process"; import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { runPage } from "./page.mjs";

// Without ffmpeg there are no test clips to make: say so and stop (CI installs ffmpeg for this step, so it runs there).
if (spawnSync("ffmpeg", ["-version"]).error) { console.log("     ffmpeg not installed: silent sound track e2e skipped"); process.exit(0); }

// updated: there is one button now. "Cannot send" = nothing is confirmed, and with the estimate on screen the button is also off.
const cannotSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "false" && ((await page.isHidden("#film-confirm")) || (await page.isDisabled("#film-real")));
const canSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "true" && (await page.isEnabled("#film-real"));
const outside = [];
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "syok-silent-"));
const make = (name, audio) => {
  const out = path.join(dir, name + ".mp4");
  const a = audio === "silent" ? ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo"] : audio === "tone" ? ["-f", "lavfi", "-i", "sine=f=440:r=44100"] : [];
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=320x180:r=24", ...a, "-t", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", ...(audio ? ["-c:a", "aac", "-shortest"] : ["-an"]), out]);
  if (r.status) throw new Error("ffmpeg failed: " + r.stderr.toString());
  return fs.readFileSync(out);
};
const text = (page, sel) => page.locator(sel).innerText();
const row = async (page, r) => (await page.locator(`#film-clipcheck li[data-rule="${r}"]`).count()) ? { ok: await page.getAttribute(`#film-clipcheck li[data-rule="${r}"]`, "data-ok"), severity: await page.getAttribute(`#film-clipcheck li[data-rule="${r}"]`, "data-severity"), text: await text(page, `#film-clipcheck li[data-rule="${r}"]`) } : null;
const pick = async (page, name, bytes) => { await page.setInputFiles("#film-clipcheck-file", { name, mimeType: "video/mp4", buffer: bytes }); await page.waitForFunction((n) => document.getElementById("film-clipcheck-summary").textContent.includes(n), name, { timeout: 60000 }); };

const steps = [
  { name: "Starter shoot with a music cue in the first shot", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    await page.click("#sound-add-music"); await page.click("#sound-save");
    await page.waitForFunction(() => /Saved 1 cue/.test(document.getElementById("sound-status").textContent));
    assert.equal(await page.isVisible("#film-clipcheck-box"), true);
  } },
  { name: "a clip with a silent sound track is a warning, not Fix first", async run({ page, assert }) {
    await pick(page, "silent.mp4", make("silent", "silent"));
    const audio = await row(page, "clip_audio"); assert.equal(audio.ok, "true", audio.text);   // the track exists, as the old check says
    const s = await row(page, "clip_silent"); assert.ok(s, "no clip_silent row");
    assert.equal(s.ok, "false"); assert.equal(s.severity, "warn"); assert.match(s.text, /^Warning: The clip has a sound track but it is silent/);
    assert.deepEqual(await page.locator("#film-clipcheck li").evaluateAll((l) => l.map((x) => x.dataset.rule)), ["clip_file", "clip_length", "clip_size", "clip_black", "clip_frozen", "clip_audio", "clip_silent"]);
  } },
  { name: "a clip with a normal sound track passes the silent check", async run({ page, assert }) {
    await pick(page, "tone.mp4", make("tone", "tone"));
    const s = await row(page, "clip_silent"); assert.ok(s, "no clip_silent row");
    assert.equal(s.ok, "true", s.text); assert.match(s.text, /^OK: The sound track is not silent/);
  } },
  { name: "a clip with no sound track keeps the old warning and gets no silent row", async run({ page, assert }) {
    await pick(page, "none.mp4", make("none", null));
    const a = await row(page, "clip_audio"); assert.equal(a.ok, "false"); assert.match(a.text, /no sound track/);
    assert.equal(await row(page, "clip_silent"), null);
  } },
  { name: "advice only and nothing left the page", async run({ page, assert }) {
    assert.equal(await cannotSend(page), true);
    assert.equal(await page.getAttribute("#film-panel", "data-send-ready"), "false");
    assert.deepEqual(outside, []);
  } },
];

const r = await runPage(steps, { beforeGoto, screenshot: "clipsilent.png", timeout: 120000 });
process.exit(r.ok ? 0 : 1);
