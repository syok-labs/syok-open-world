// e2e for the frozen and black method fixes in Check this clip. Real MP4 files made with the system ffmpeg, read by the real site/editor/clip-reader.js in headless Chrome:
// a still scene with a small bright thing moving is NOT frozen, the same scene held still is Fix first, a dark scene with a lit thing is not black, a truly black clip still is.
// Advice only: the send stays disabled by the shoot, never by this check, and nothing leaves the page.
import { spawnSync } from "node:child_process"; import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { runPage } from "./page.mjs";

// Without ffmpeg there are no test clips to make: say so and stop (CI installs ffmpeg before this step, so it runs there).
if (spawnSync("ffmpeg", ["-version"]).error) { console.log("     ffmpeg not installed: frozen and black method e2e skipped"); process.exit(0); }

// updated: there is one button now. "Cannot send" = nothing is confirmed, and with the estimate on screen the button is also off.
const cannotSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "false" && ((await page.isHidden("#film-confirm")) || (await page.isDisabled("#film-real")));
const canSend = async (page) => (await page.getAttribute("#film-panel", "data-send-ready")) === "true" && (await page.isEnabled("#film-real"));
const outside = [];
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "syok-methods-"));
// A held textured picture (one frame of testsrc2 repeated), optionally darkened to this brightness factor, with an optional small thing (side px square, grey level) sliding across it.
const make = (name, { dark = 1, thing = 0, level = 255, black = false } = {}) => {
  const out = path.join(dir, name + ".mp4"), W = 480, H = 272;
  const base = black ? `color=c=black:s=${W}x${H}:r=24[bg]` : `testsrc2=s=${W}x${H}:r=24,trim=end_frame=1,loop=loop=-1:size=1,setpts=N/24/TB${dark < 1 ? `,lutyuv=y=val*${dark}:u=128:v=128` : ""}[bg]`;
  const graph = thing ? `${base};color=c=0x${level.toString(16).padStart(2, "0").repeat(3)}:s=${thing}x${thing}:r=24[fg];[bg][fg]overlay=x='60+mod(t*70,300)':y=130:shortest=0` : base.replace("[bg]", "");
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", graph.includes("[") ? "nullsrc=s=16x16:r=24" : graph, ...(graph.includes("[") ? ["-filter_complex", graph] : []), "-t", "3", "-c:v", "libx264", "-crf", "23", "-pix_fmt", "yuv420p", "-an", out]);
  if (r.status) throw new Error("ffmpeg failed: " + r.stderr.toString());
  return fs.readFileSync(out);
};
const text = (page, sel) => page.locator(sel).innerText();
const row = async (page, r) => ({ ok: await page.getAttribute(`#film-clipcheck li[data-rule="${r}"]`, "data-ok"), severity: await page.getAttribute(`#film-clipcheck li[data-rule="${r}"]`, "data-severity"), text: await text(page, `#film-clipcheck li[data-rule="${r}"]`) });
const pick = async (page, name, bytes) => { await page.setInputFiles("#film-clipcheck-file", { name, mimeType: "video/mp4", buffer: bytes }); await page.waitForFunction((n) => document.getElementById("film-clipcheck-summary").textContent.includes(n), name, { timeout: 60000 }); };

const steps = [
  { name: "Starter shoot", async run({ page, assert }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => document.getElementById("film-panel").dataset.shots === "3");
    assert.equal(await page.isVisible("#film-clipcheck-box"), true);
  } },
  { name: "a still scene with a small bright thing moving is not called frozen", async run({ page, assert }) {
    await pick(page, "thing.mp4", make("thing", { thing: 12, level: 255 }));   // 12 by 12 of 480 by 272 = 0.11% of the picture; the mean change between frames is 0.27 or less, so the mean alone called it frozen
    const f = await row(page, "clip_frozen"); assert.equal(f.ok, "true", f.text); assert.match(f.text, /^OK: The picture changes from frame to frame/);
    const b = await row(page, "clip_black"); assert.equal(b.ok, "true", b.text);
  } },
  { name: "the same scene with nothing moving is Fix first as frozen", async run({ page, assert }) {
    await pick(page, "held.mp4", make("held", {}));
    const f = await row(page, "clip_frozen"); assert.equal(f.ok, "false"); assert.equal(f.severity, "block"); assert.match(f.text, /^Fix first: Every sampled frame is the same picture/);
  } },
  { name: "a dark scene with a lit thing is not called black", async run({ page, assert }) {
    await pick(page, "dark.mp4", make("dark", { dark: 0.1, thing: 40, level: 150 }));
    const b = await row(page, "clip_black"); assert.equal(b.ok, "true", b.text); assert.match(b.text, /^OK: /);
  } },
  { name: "a truly black clip and an almost black clip are still Fix first", async run({ page, assert }) {
    await pick(page, "black.mp4", make("black", { black: true }));
    const b = await row(page, "clip_black"); assert.equal(b.ok, "false"); assert.equal(b.severity, "block"); assert.match(b.text, /^Fix first: \d+ of \d+ sampled frames are black/);
    await pick(page, "dim.mp4", make("dim", { dark: 0.03 }));
    const d = await row(page, "clip_black"); assert.equal(d.ok, "false"); assert.equal(d.severity, "block");
  } },
  { name: "advice only and nothing left the page", async run({ page, assert }) {
    assert.equal(await cannotSend(page), true);
    assert.equal(await page.getAttribute("#film-panel", "data-send-ready"), "false");
    assert.deepEqual(outside, []);
  } },
];

const r = await runPage(steps, { beforeGoto, screenshot: "clipmethods.png", timeout: 150000 });
process.exit(r.ok ? 0 : 1);
