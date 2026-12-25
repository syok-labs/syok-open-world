// e2e for the recorder: click "Starter 3-camera shoot", then "Record", and check the three downloads.
//   - Whitebox clip.mp4 and Depth pass.mp4: valid ftyp first, non-zero size, 240 video samples, 24 fps, 10 s, codec as reported by the page
//   - ffprobe (when installed) and ffmpeg (when installed) confirm the same numbers and decode the first depth frame
//   - Camera path.json: valid by src/package.mjs, 240 frames
//   - second run with VideoEncoder removed: no codec, so the PNG fallback is offered and its zip is valid
// Headless Chrome here draws with software GL (SwiftShader): this proves the pipeline and the file structure, NOT GPU speed or how a real GPU looks.
import fs from "node:fs"; import path from "node:path"; import { spawnSync } from "node:child_process";
import { main, OUT } from "./page.mjs";
import { parseMp4, CODEC_BOX } from "./mp4.mjs";
import { validateCameraPath } from "../../src/package.mjs";

const tool = (name) => spawnSync(name, ["-version"]).status === 0;
const HAVE_FFPROBE = tool("ffprobe"), HAVE_FFMPEG = tool("ffmpeg");
console.log(`ffprobe: ${HAVE_FFPROBE ? "yes" : "no (using the built-in reader only)"}; ffmpeg: ${HAVE_FFMPEG ? "yes" : "no"}`);
const FFPROBE_NAME = { avc: "h264", vp9: "vp9", av1: "av1" };
const save = async (dl, name) => { const f = path.join(OUT, name); await dl.saveAs(f); return { file: f, buf: fs.readFileSync(f), suggested: dl.suggestedFilename() }; };
const noOutside = (assert, responses, url) => { const origin = new URL(url).origin; for (const r of responses) assert.ok(r.url.startsWith(origin) || r.url.startsWith("data:") || r.url.startsWith("blob:"), "request outside the page's own server: " + r.url); };

function checkClip(assert, got, codec, label) {
  assert.ok(got.buf.length > 0, `${label}: empty file`);
  const m = parseMp4(got.buf);
  assert.equal(m.topLevel[0], "ftyp", `${label}: ftyp first`);
  assert.ok(m.topLevel.includes("moov") && m.topLevel.includes("mdat"), `${label}: moov and mdat present: ${m.topLevel}`);
  assert.equal(m.video.codecBox, CODEC_BOX[codec], `${label}: sample entry ${m.video.codecBox} for codec ${codec}`);
  assert.equal(m.video.samples, 240, `${label}: frames`);
  assert.ok(Math.abs(m.video.seconds - 10) < 0.01, `${label}: duration ${m.video.seconds}`);
  assert.ok(Math.abs(m.video.fps - 24) < 0.01, `${label}: fps ${m.video.fps}`);
  if (HAVE_FFPROBE) {
    const p = spawnSync("ffprobe", ["-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=codec_name,r_frame_rate,avg_frame_rate,nb_read_frames,width,height:format=duration,format_name", "-of", "json", got.file]);
    assert.equal(p.status, 0, `${label}: ffprobe failed: ${p.stderr}`);
    const j = JSON.parse(p.stdout), s = j.streams[0];
    assert.equal(s.codec_name, FFPROBE_NAME[codec], `${label}: ffprobe codec`);
    assert.equal(s.nb_read_frames, "240", `${label}: ffprobe decoded frames`);
    assert.equal(s.r_frame_rate, "24/1", `${label}: ffprobe fps`);
    assert.ok(Math.abs(Number(j.format.duration) - 10) < 0.05, `${label}: ffprobe duration ${j.format.duration}`);
    assert.match(j.format.format_name, /mp4/, `${label}: container`);
    console.log(`     ${label}: ffprobe ${s.codec_name} ${s.width}x${s.height} ${s.r_frame_rate} ${s.nb_read_frames} frames ${Number(j.format.duration).toFixed(3)} s`);
  }
  return m;
}

// Page-side counter of draw calls on the VIEWPORT's own canvas (the recorder draws on canvases that are never in the page). While the recorder runs the viewport
// must not be drawn: two renderers drawing the same scene at once is what made the recording time depend on how busy the machine was (the old fallback flake).
const countViewportDraws = () => {
  window.__viewportDraws = 0; window.__viewportDrawsWhileRecording = 0;
  // "recording" = the status line shows a frame count that is not the last one (the last one stays on screen a moment after the drawing has finished)
  const recording = () => { const m = /frame (\d+) of (\d+)/.exec(document.getElementById("record-status")?.textContent || ""); return !!m && Number(m[1]) < Number(m[2]); };
  for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!C) continue;
    for (const fn of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced", "drawRangeElements"]) {
      const orig = C.prototype[fn]; if (!orig) continue;
      C.prototype[fn] = function (...a) { if (this.canvas && this.canvas.parentElement && this.canvas.parentElement.id === "viewport") { window.__viewportDraws++; if (recording()) window.__viewportDrawsWhileRecording++; } return orig.apply(this, a); };
    }
  }
};
const viewportDraws = (page) => page.evaluate(() => window.__viewportDraws);
const steps = [
  { name: "Starter 3-camera shoot then Record: three downloads, valid MP4s with 240 frames at 24 fps over 10 s", async run({ page, url, assert, responses }) {
    await page.waitForSelector("#record");
    assert.equal(await page.isEnabled("#record"), true);
    await page.click("#record");
    await page.waitForFunction(() => /Add cameras first/.test(document.getElementById("record-status").textContent));
    await page.click("#starter-shoot");
    await page.waitForFunction(() => /Starter shoot ready/.test(document.getElementById("record-status").textContent));
    const dls = []; page.on("download", (d) => dls.push(d));
    await page.click("#record");
    await page.waitForFunction(() => /Colour clip: frame [1-9]/.test(document.getElementById("record-status").textContent), null, { timeout: 280000 });
    await page.waitForFunction(() => document.documentElement.dataset.recorded || /Recording stopped|cannot write any video/.test(document.getElementById("record-status").textContent), null, { timeout: 280000 });
    const status = await page.locator("#record-status").innerText();
    assert.ok(await page.evaluate(() => !!document.documentElement.dataset.recorded), "recording did not finish: " + status);
    const info = JSON.parse(await page.evaluate(() => document.documentElement.dataset.recorded));
    console.log("     page reports:", JSON.stringify(info));
    console.log("     page says:", status);
    await page.waitForFunction(() => true); await new Promise((r) => setTimeout(r, 1500));
    assert.deepEqual(dls.map((d) => d.suggestedFilename()), ["Whitebox clip.mp4", "Depth pass.mp4", "Camera path.json"]);
    const [clip, depth, cp] = await Promise.all(dls.map((d, i) => save(d, ["clip.mp4", "depth.mp4", "path.json"][i])));
    assert.ok(["avc", "vp9", "av1"].includes(info.codec), "codec " + info.codec);
    assert.equal(info.frames, 240); assert.equal(info.fps, 24);
    // the depth range follows the set, not the editor's helpers (the move handles are huge and once stretched it to 1000 m, which made the depth clip almost flat)
    assert.ok(info.depthFar < 300, "depth range is stretched: far " + info.depthFar);
    assert.equal(info.clipBytes, clip.buf.length); assert.equal(info.depthBytes, depth.buf.length);
    checkClip(assert, clip, info.codec, "colour clip");
    checkClip(assert, depth, info.codec, "depth clip");
    assert.ok(info.depthNear > 0 && info.depthFar > info.depthNear);
    const pathText = cp.buf.toString("utf8");
    assert.equal(validateCameraPath(pathText), null);
    assert.equal(JSON.parse(pathText).frames.length, 240);
    if (HAVE_FFMPEG) { // first depth frame: grey, with real spread between near and far (not a flat image)
      const r = spawnSync("ffmpeg", ["-v", "error", "-i", depth.file, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 28 });
      assert.equal(r.status, 0, "ffmpeg decode: " + r.stderr);
      const px = r.stdout; let lo = 255, hi = 0, colourful = 0;
      for (let i = 0; i + 2 < px.length; i += 3) { const a = px[i], b = px[i + 1], c = px[i + 2]; lo = Math.min(lo, a); hi = Math.max(hi, a); if (Math.max(a, b, c) - Math.min(a, b, c) > 12) colourful++; }
      console.log(`     depth frame 0: grey range ${lo}..${hi}, colourful pixels ${colourful} of ${px.length / 3}`);
      assert.ok(colourful < px.length / 3 * 0.01, "depth frame is not grey");
      assert.ok(hi - lo >= 40, `depth frame has no depth spread (${lo}..${hi})`);
    }
    assert.equal(await page.evaluate(() => window.__viewportDrawsWhileRecording), 0, "the viewport was drawn while the recorder was drawing the shoot");
    const resumed = await viewportDraws(page); await new Promise((r) => setTimeout(r, 500));
    assert.ok((await viewportDraws(page)) > resumed, "the viewport draws again after the recording");
    noOutside(assert, responses, url);
  } },
];
const fallback = [
  { name: "no video encoder in the browser: clear message, PNG fallback offered, zip is valid", async run({ page, url, assert, responses }) {
    await page.click("#starter-shoot");
    await page.waitForFunction(() => /Starter shoot ready/.test(document.getElementById("record-status").textContent));
    await page.click("#record");
    await page.waitForFunction(() => /cannot write any video/.test(document.getElementById("record-status").textContent), null, { timeout: 60000 });
    await new Promise((r) => setTimeout(r, 300));
    assert.ok((await viewportDraws(page)) > 0, "the draw counter sees the viewport's own draws");
    assert.equal(await page.isVisible("#record-frames"), true);
    assert.equal(await page.evaluate(() => !!document.documentElement.dataset.recorded), false);
    const dl = page.waitForEvent("download", { timeout: 280000 });
    await page.click("#record-frames");
    await page.waitForFunction(() => /PNG frames: frame [1-9]/.test(document.getElementById("record-status").textContent), null, { timeout: 60000 });
    const z = await save(await dl, "frames.zip");
    assert.equal(await page.evaluate(() => window.__viewportDrawsWhileRecording), 0, "the viewport was drawn while the PNG frames were drawn");
    assert.equal(z.suggested, "Whitebox frames.zip");
    assert.deepEqual([...z.buf.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
    const t = spawnSync("unzip", ["-Z1", z.file]);
    if (t.status === 0) {
      const names = t.stdout.toString().trim().split("\n");
      assert.equal(names.length, 241); assert.equal(names[0], "Whitebox frame 000.png"); assert.equal(names[239], "Whitebox frame 239.png"); assert.equal(names[240], "Camera path.json");
      assert.equal(spawnSync("unzip", ["-tq", z.file]).status, 0, "unzip -t");
      const png = spawnSync("unzip", ["-p", z.file, "Whitebox frame 000.png"], { maxBuffer: 1 << 28 }).stdout;
      assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    } else console.log("     unzip not installed: only the zip header was checked");
    noOutside(assert, responses, url);
  } },
];
const second = process.argv[2] === "fallback";
await main(second ? fallback : steps, second
  ? { screenshot: "record-fallback.png", timeout: 290000, initScript: `delete window.VideoEncoder; (${countViewportDraws.toString()})();` }
  : { screenshot: "record.png", timeout: 290000, initScript: `(${countViewportDraws.toString()})();` });
