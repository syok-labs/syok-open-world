// e2e for the looks of cast people (software GL in headless Chrome):
//   1. twelve added people: every one is drawn in their own colours, seen in the pixels of the 3D view
//   2. the look fields change a person, one Undo step each; the automatic look comes back; a bad height is refused
//   3. names: on by default, the switch takes them out of the view; a clip and a depth pass recorded with names on and somebody selected are
//      the same picture as with names off and nobody selected, over the same depth range
import fs from "node:fs"; import path from "node:path"; import { spawnSync } from "node:child_process";
import { main, OUT } from "./page.mjs";
import { applyOperations } from "../../src/ops.mjs";
import { createWorld } from "../../src/world.mjs";
import { worldToFragment } from "../../src/share.mjs";

// a floor and one camera that looks at the row of people for half a second
const WORLD = applyOperations(createWorld("Looks test"), [{ op: "terrain_create", size: 33, cell: 1 },
  { op: "add_camera", id: "cam", name: "Front", focalLength: 28, aspect: 16 / 9, keyframes: [{ t: 0, position: [16, 1.6, 26], target: [16, 1.1, 16], focalLength: 28 }] },
  { op: "set_cut_list", cuts: [{ camera: "cam", start: 0, end: 0.5 }], duration: 0.5 }]);

const HAVE_FFMPEG = spawnSync("ffmpeg", ["-version"]).status === 0;
const change = async (page, sel, v) => { await page.fill(sel, v); await page.dispatchEvent(sel, "change"); };
const shot = (page, name) => page.locator("#viewport canvas").screenshot({ path: path.join(OUT, name) });
const settle = (page) => page.evaluate(() => { const d = document.querySelector("#viewport canvas").dataset, n = Number(d.draws || 0); return new Promise((r) => { const t = setInterval(() => { if (Number(d.draws || 0) > n + 1) { clearInterval(t); r(); } }, 50); }); });
// How many pixels of a picture are near-white on a dark plate (label text) and how many strong colours it has.
const pixels = (page, png) => page.evaluate(async (b64) => {
  const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
  const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const g = c.getContext("2d"); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, img.width, img.height).data, hues = new Map(); let hash = 0;
  for (let i = 0; i < d.length; i += 4) {
    const [r, gg, b] = [d[i], d[i + 1], d[i + 2]], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b); hash = (Math.imul(hash, 31) + r * 65536 + gg * 256 + b) | 0;
    if (mx - mn < 60) continue;
    const h = mx === r ? ((gg - b) / (mx - mn) + 6) % 6 : mx === gg ? (b - r) / (mx - mn) + 2 : (r - gg) / (mx - mn) + 4, k = Math.floor(h * 4); hues.set(k, (hues.get(k) || 0) + 1);
  }
  return { hash, hues: [...hues.values()].filter((n) => n > 60).length };
}, png.toString("base64"));

async function record(page, stem) {
  const dls = [], on = (d) => dls.push(d); page.on("download", on);
  await page.evaluate(() => { delete document.documentElement.dataset.recorded; });
  await page.click("#record");
  await page.waitForFunction(() => document.documentElement.dataset.recorded || /Recording stopped|cannot write any video/.test(document.getElementById("record-status").textContent), null, { timeout: 280000 });
  const info = JSON.parse(await page.evaluate(() => document.documentElement.dataset.recorded || "null"));
  if (!info) throw new Error(await page.locator("#record-status").innerText());
  await page.waitForTimeout(1500); page.off("download", on);
  const files = []; for (const [i, n] of ["clip", "depth"].entries()) { const f = path.join(OUT, `${stem}-${n}.mp4`); await dls[i].saveAs(f); files.push(f); }
  return { info, files };
}
const frames = (file) => { const r = spawnSync("ffmpeg", ["-v", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 30 }); if (r.status !== 0) throw new Error(String(r.stderr)); return r.stdout; };

await main([
  { name: "twelve people are drawn in many different colours", async run({ page, assert }) {
    await page.waitForSelector("#shoot-add-person");
    for (let i = 0; i < 12; i++) await page.click("#shoot-add-person");
    assert.equal(await page.getAttribute("#shoot-panel", "data-cast"), "12");
    const seen = new Set();
    for (let i = 1; i <= 12; i++) {
      await page.click(`#shoot-select-person-${i}`);
      seen.add(await page.evaluate(() => ["height", "build", "top", "bottom", "bottomColour", "head", "headColour", "skin"].map((f) => document.getElementById(`shoot-look-${f}`).value).join()));
    }
    assert.equal(seen.size, 12, "the look fields of two people are the same");
    // spread them out in a row and look at them from the front
    for (let i = 1; i <= 12; i++) { await page.click(`#shoot-select-person-${i}`); await page.fill("#shoot-wp-x", String(i + 9.5)); await page.fill("#shoot-wp-z", "16"); await page.click("#shoot-wp-add"); }
    await settle(page);
    const p = await pixels(page, await shot(page, "looks-twelve.png"));
    console.log("     strong hues in the view:", p.hues);
    assert.ok(p.hues >= 6, `only ${p.hues} strong hues in the view`);
  } },
  { name: "look fields: one Undo step each, automatic look, bad height refused, keyboard stays on the field", async run({ page, assert }) {
    await page.click("#shoot-select-person-1");
    const value = (f) => page.locator(`#shoot-look-${f}`).inputValue(), status = () => page.locator("#shoot-status").innerText();
    const before = await value("head"), pick = before === "sun_hat" ? "cap" : "sun_hat";
    assert.equal(await page.locator("#shoot-look-clear").isDisabled(), true);
    await page.selectOption("#shoot-look-head", pick); assert.equal(await value("head"), pick); assert.match(await status(), /Changed the look of person-1/);
    await page.focus("#shoot-look-carry"); await page.selectOption("#shoot-look-carry", "guitar_case"); assert.equal(await value("carry"), "guitar_case");
    assert.equal(await page.evaluate(() => document.activeElement.id), "shoot-look-carry");
    await page.click("#undo"); assert.equal(await value("carry"), "none"); assert.equal(await value("head"), pick);
    const h = await value("height"); await change(page, "#shoot-look-height", "9"); assert.match(await status(), /height must be/); assert.equal(await value("height"), h);
    await page.click("#shoot-look-clear"); assert.equal(await value("head"), before);
  } },
  { name: "names: the switch works in the view, and names and the selection ring are never in the clip, the depth pass or the depth range", async run({ page, assert }) {
    await page.click("#shoot-select-person-1");
    assert.equal(await page.locator("#shoot-names").isChecked(), true);
    await settle(page); const on = await pixels(page, await shot(page, "looks-names-on.png"));
    const a = await record(page, "looks-on");
    await page.click("#shoot-select-cam"); await page.uncheck("#shoot-names");
    await settle(page); const off = await pixels(page, await shot(page, "looks-names-off.png"));
    assert.notEqual(on.hash, off.hash, "the switch changed nothing in the view");
    const b = await record(page, "looks-off");
    assert.equal(a.info.frames, 12); assert.deepEqual([a.info.depthNear, a.info.depthFar], [b.info.depthNear, b.info.depthFar]);
    if (HAVE_FFMPEG) for (const i of [0, 1]) {
      // the first frame is exact; later ones may differ by the encoder's own rounding (its rate control is not repeatable), never by a label or a ring
      const x = frames(a.files[i]), y = frames(b.files[i]), one = a.info.width * a.info.height * 3, what = ["clip", "depth"][i]; let most = 0;
      assert.equal(x.length, one * 12); assert.equal(y.length, x.length); assert.ok(x.subarray(0, one).equals(y.subarray(0, one)), `${what}: the first frame differs with names on`);
      for (let f = 1; f < 12; f++) { let n = 0; for (let k = f * one; k < (f + 1) * one; k += 3) if (Math.abs(x[k] - y[k]) > 40) n++; most = Math.max(most, n); }
      console.log(`     ${what}: clearly different pixels in any later frame: ${most} of ${one / 3}`); assert.ok(most < 50, `${what}: ${most} pixels of a later frame differ`); // one name plate is over 700 pixels here
    }
    else console.log("     ffmpeg not installed: the clips were not compared");
    await page.check("#shoot-names");
  } },
], { path: worldToFragment(WORLD), screenshot: "looks.png", timeout: 290000 });
