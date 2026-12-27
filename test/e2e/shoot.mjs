// e2e for the Shoot panel (software GL in headless Chrome: proves the page logic, the files and the pixels it draws, NOT GPU speed or a real GPU's look).
//   1. Starter shoot, add a person, give it a two-point route with the X/Z fields, check the panel says so
//   2. select a camera, move the preview time, "Set keyframe from current view": one Undo step takes it back, Redo puts it back
//   3. cut list: a gap is refused with the shoot.mjs message, a valid change is applied
//   4. Record: colour and depth clips with 240 frames at 24 fps over 10 s, camera path with 240 frames
//   5. the recorder drew the cast at 240 different times along the route (page counters) and the person's colour is in the decoded
//      frames while the camera glyph colour is not (helpers are hidden while recording)
import fs from "node:fs"; import path from "node:path"; import { spawnSync } from "node:child_process";
import { main, OUT } from "./page.mjs";
import { parseMp4 } from "./mp4.mjs";
import { validateCameraPath } from "../../src/package.mjs";
import { castLooks } from "../../src/look.mjs";

const HAVE_FFMPEG = spawnSync("ffmpeg", ["-version"]).status === 0;
const save = async (dl, name) => { const f = path.join(OUT, name); await dl.saveAs(f); return { file: f, buf: fs.readFileSync(f) }; };
const text = (page, sel) => page.locator(sel).innerText();
const PERSON = [0, 229, 255], GLYPH = [255, 0, 255], SKY = [106, 158, 232];
// updated: a crowd is no longer one green colour, everybody in it is dressed differently. These are the tops of the 12 people of crowd-1,
// leaving out any too close to the sky or to the test person's own colour to be told apart.
const CROWD_TOPS = [...new Set([...castLooks(Array.from({ length: 12 }, (_, i) => ({ id: `crowd-1:${i}`, kind: "person" }))).values()].map((l) => l.top))]
  .map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)))
  .filter((c) => [SKY, PERSON].every((o) => Math.hypot(c[0] - o[0], c[1] - o[1], c[2] - o[2]) > 100));
// Pixels of frame n (0-based) of a clip that are close to a colour, and their mean x (H.264 blurs colours, so a tolerance, never an exact match).
function findColour(file, n, colour, tol = 60, width = 1280) {
  const r = spawnSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `select=eq(n\\,${n})`, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 29 });
  if (r.status !== 0 || !r.stdout.length) throw new Error("ffmpeg could not decode frame " + n + ": " + r.stderr);
  let count = 0, sx = 0; const px = r.stdout;
  for (let i = 0; i + 2 < px.length; i += 3) if (Math.hypot(px[i] - colour[0], px[i + 1] - colour[1], px[i + 2] - colour[2]) < tol) { count++; sx += (i / 3) % width; }
  return { count, x: count ? sx / count : null };
}

const steps = [
  { name: "Starter shoot, add a person, route of two waypoints, preview", async run({ page, assert }) {
    await page.waitForSelector("#shoot-add-person");
    await page.click("#starter-shoot");
    await page.waitForFunction(() => /Starter shoot ready/.test(document.getElementById("record-status").textContent));
    assert.equal(await page.getAttribute("#shoot-panel", "data-cameras"), "3");
    assert.equal(await page.getAttribute("#shoot-panel", "data-cast"), "0");
    await page.click("#shoot-add-person");
    assert.equal(await page.getAttribute("#shoot-panel", "data-cast"), "1");
    // updated: people no longer all wear one colour, and an arm is thinner than the old capsule, so this one is tall, stout and dressed all over in the colour the pixel checks below look for (their numbers are unchanged)
    await page.selectOption("#shoot-look-build", "heavy"); await page.selectOption("#shoot-look-bottom", "sarong"); await page.selectOption("#shoot-look-head", "headscarf");
    await page.fill("#shoot-look-height", "2"); await page.dispatchEvent("#shoot-look-height", "change");
    for (const f of ["top", "bottomColour", "headColour", "skin"]) { await page.fill(`#shoot-look-${f}`, "#00e5ff"); await page.dispatchEvent(`#shoot-look-${f}`, "change"); assert.match(await text(page, "#shoot-status"), /Changed the look of person-1/); }
    assert.match(await text(page, "#shoot-route-info"), /has no route/);
    await page.fill("#shoot-wp-x", "-3"); await page.fill("#shoot-wp-z", "0"); await page.click("#shoot-wp-add");
    assert.match(await text(page, "#shoot-route-info"), /1 waypoint/);
    await page.fill("#shoot-wp-x", "3"); await page.fill("#shoot-wp-z", "0"); await page.click("#shoot-wp-add");
    assert.match(await text(page, "#shoot-route-info"), /walks 2 waypoints at 1\.4 m\/s/);
    await page.fill("#shoot-speed", "0"); await page.dispatchEvent("#shoot-speed", "change");
    assert.match(await text(page, "#shoot-status"), /Speed must be above 0/);
    await page.fill("#shoot-speed", "1.4"); await page.dispatchEvent("#shoot-speed", "change");
    await page.fill("#shoot-crowd-count", "61"); await page.click("#shoot-add-crowd");
    assert.match(await text(page, "#shoot-status"), /whole number from 1 to 60/);
    assert.equal(await page.getAttribute("#shoot-panel", "data-cast"), "1");
    await page.fill("#shoot-crowd-count", "12"); await page.click("#shoot-add-crowd");
    assert.equal(await page.getAttribute("#shoot-panel", "data-cast"), "2");
    await page.click("#shoot-select-person-1"); // back to the person for the rest of the steps
    await page.click("#shoot-add-vehicle");
    assert.equal(await page.getAttribute("#shoot-panel", "data-cast"), "3");
    await page.click("#undo"); // one apply = one undo step: the vehicle is gone, the crowd stays
    assert.equal(await page.getAttribute("#shoot-panel", "data-cast"), "2");
    await page.click("#shoot-play"); await page.waitForTimeout(400);
    assert.notEqual(await text(page, "#shoot-time"), "0.00 s"); await page.click("#shoot-play");
    assert.equal(await page.getAttribute("#shoot-play", "aria-pressed"), "false");
  } },
  { name: "keyframe from the current view: one Undo step, Redo; cut list gap refused, valid change applied", async run({ page, assert }) {
    await page.click("#shoot-select-cam-wide");
    assert.match(await text(page, "#shoot-keyframe-info"), /0 s, 4 s/);
    await page.fill("#shoot-scrub", "2"); await page.dispatchEvent("#shoot-scrub", "input");
    await page.click("#shoot-keyframe");
    assert.match(await text(page, "#shoot-keyframe-info"), /0 s, 2 s, 4 s/);
    await page.click("#shoot-keyframe");
    assert.match(await text(page, "#shoot-status"), /already has a keyframe at 2 s/);
    await page.click("#undo");
    assert.match(await text(page, "#shoot-keyframe-info"), /0 s, 4 s/);
    await page.click("#redo");
    assert.match(await text(page, "#shoot-keyframe-info"), /0 s, 2 s, 4 s/);
    await page.fill("#shoot-cut-start-1", "5"); // cam-mid now starts at 5: a gap from 4 to 5
    await page.click("#shoot-cuts-apply");
    assert.match(await text(page, "#shoot-status"), /gap from 4 to 5/);
    await page.fill("#shoot-cut-start-1", "4"); await page.fill("#shoot-cut-end-0", "4");
    await page.click("#shoot-cuts-apply");
    assert.match(await text(page, "#shoot-status"), /Cut list updated/);
    await page.fill("#shoot-scrub", "0"); await page.dispatchEvent("#shoot-scrub", "input");
  } },
  { name: "Record: 240 frames in both clips, camera path 240, cast drawn at 240 times along the route, glyphs hidden", async run({ page, assert, responses, url }) {
    const dls = []; page.on("download", (d) => dls.push(d));
    await page.click("#record");
    await page.waitForFunction(() => document.documentElement.dataset.recorded || /Recording stopped|cannot write any video/.test(document.getElementById("record-status").textContent), null, { timeout: 280000 });
    const info = JSON.parse(await page.evaluate(() => document.documentElement.dataset.recorded || "null"));
    assert.ok(info, "recording did not finish: " + await text(page, "#record-status"));
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(info.frames, 240); assert.equal(info.fps, 24);
    assert.deepEqual(dls.map((d) => d.suggestedFilename()), ["Whitebox clip.mp4", "Depth pass.mp4", "Camera path.json"]);
    const [clip, depth, cp] = await Promise.all(dls.map((d, i) => save(d, ["shoot-clip.mp4", "shoot-depth.mp4", "shoot-path.json"][i])));
    for (const [label, got] of [["colour", clip], ["depth", depth]]) {
      const m = parseMp4(got.buf);
      assert.equal(m.video.samples, 240, `${label} clip frames`);
      assert.ok(Math.abs(m.video.seconds - 10) < 0.01 && Math.abs(m.video.fps - 24) < 0.01, `${label} clip ${m.video.seconds} s at ${m.video.fps}`);
    }
    assert.equal(validateCameraPath(cp.buf.toString("utf8")), null);
    assert.equal(JSON.parse(cp.buf.toString("utf8")).frames.length, 240);
    // what the recorder did with the cast: it set the cast time for 240 distinct frame times in each of the two passes
    const r = JSON.parse(await page.getAttribute("#shoot-panel", "data-cast-render"));
    console.log("     cast render counters:", JSON.stringify(r));
    assert.equal(r.calls, 480); assert.equal(r.distinctTimes, 240);
    assert.deepEqual(r.first.position, [-3, 0, 0]);
    assert.ok(Math.abs(r.last.position[0] - 3) < 1e-9, "the person ends at the second waypoint: " + r.last.position);
    if (HAVE_FFMPEG) {
      // Wide cut is frames 0..95 (the person walks left to right on screen), the medium cut starts at frame 96 and sees the person close up.
      const f12 = findColour(clip.file, 12, PERSON), f72 = findColour(clip.file, 72, PERSON), f110 = findColour(clip.file, 110, PERSON);
      let glyph = 0; for (const n of [0, 12, 24, 72, 100, 150, 239]) glyph += findColour(clip.file, n, GLYPH).count;
      const tops = CROWD_TOPS.map((c) => findColour(clip.file, 12, c, 40).count); console.log(`     crowd top pixels frame 12 = ${tops}`);
      assert.ok(tops.filter((n) => n > 20).length >= 3 && tops.reduce((x, n) => x + n, 0) > 200, "the crowd (instanced, dressed person by person) is not in the recorded frames: " + tops);
      console.log(`     person pixels: frame 12 = ${f12.count} (x ${f12.x && Math.round(f12.x)}), frame 72 = ${f72.count} (x ${f72.x && Math.round(f72.x)}), frame 110 = ${f110.count}; camera-glyph pixels over 7 frames = ${glyph}`);
      assert.ok(f12.count > 50 && f72.count > 30, "the person is not in the wide frames");
      assert.ok(f72.x - f12.x > 50, `the person did not move across the frame (x ${f12.x} to ${f72.x})`);
      assert.ok(f110.count > 2000, "the person is not close up in the medium cut");
      assert.equal(glyph, 0, "camera glyph colour found in the recording: helpers were not hidden");
    } else console.log("     ffmpeg not installed: pixel checks skipped");
    const origin = new URL(url).origin; for (const x of responses) assert.ok(x.url.startsWith(origin) || x.url.startsWith("data:") || x.url.startsWith("blob:"), "request outside the page's own server: " + x.url);
  } },
];
await main(steps, { screenshot: "shoot.png", timeout: 290000 });
