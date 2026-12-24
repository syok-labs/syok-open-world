// e2e for the Captured panel (headless Chrome, software GL, no network). Uses a SYNTHETIC splat (4,000 points on a flat 10 m square, made in memory by
// test/helpers/synthetic-splat.mjs): it proves the page and the code path, NOT anything about real phone captures. Proves: no splat renderer is requested until a
// file is picked; bad files are refused with a reason; a picked .ply is drawn (pixels differ from the hidden view) and labelled captured with its point count;
// two clicked points plus a typed distance set the scale and the SAME two clicks then measure that distance; add / hide are one Undo step each; Save then reload
// keeps label, scale and file name but not the splat (the page says to pick the file again); picking it again restores the drawing and keeps the scale;
// the page made no request outside its own server.
import zlib from "node:zlib";
import { runPage } from "./page.mjs";
import { ply, splat } from "../helpers/synthetic-splat.mjs";

const outside = [];
const beforeGoto = async (page, srv) => {
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
// Minimal PNG reader (8-bit RGB or RGBA, not interlaced): enough to count coloured pixels in a screenshot.
function decodePng(buf) {
  let p = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString("ascii", p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; if (data[8] !== 8 || data[12] !== 0) throw new Error("unsupported png"); }
    if (type === "IDAT") idat.push(data);
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0, b = y ? out[(y - 1) * stride + x] : 0, c = x >= bpp && y ? out[(y - 1) * stride + x - bpp] : 0;
      let v = row[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * stride + x] = v & 255;
    }
  }
  return { w, h, bpp, data: out };
}
// Pixels that are clearly the synthetic splat's two colours (blue 0.15/0.55/0.9 or yellow 0.95/0.85/0.2), as opposed to the dark viewport, grey ground and shapes.
async function splatPixels(page) {
  const { w, h, bpp, data } = decodePng(await page.locator("#viewport").screenshot());
  let n = 0;
  for (let i = 0; i < w * h; i++) { const r = data[i * bpp], g = data[i * bpp + 1], b = data[i * bpp + 2]; if ((b > 170 && r < 90 && g > 90) || (r > 190 && g > 160 && b < 110)) n++; }
  return n;
}
const num = (page, attr) => page.getAttribute("#captured-panel", attr).then(Number);
const text = (page, sel) => page.locator(sel).innerText();
const PLY = ply(4000, 10);
const file = (name = "synthetic-plane.ply", buffer = Buffer.from(PLY)) => ({ name, mimeType: "application/octet-stream", buffer });
const ping = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
// scrolls the viewport into view (pressing a button below it scrolls the page) and clicks two spots on the splat
async function pickTwo(page) {
  await page.click("#captured-pick");
  await page.locator("#viewport").scrollIntoViewIfNeeded(); await ping(page);
  const b = await page.locator("#viewport canvas").boundingBox();
  for (const [fx, fy] of [[0.5, 0.62], [0.7, 0.62]]) { await page.mouse.move(b.x + b.width * fx, b.y + b.height * fy); await page.mouse.down(); await page.mouse.up(); await ping(page); }
}
let withSplat = 0, firstScale = 0, A, B, m1;
const sparkSeen = (responses) => responses.filter((r) => /vendor\/spark\//.test(r.url));

const steps = [
  { name: "the Captured panel is on the page and says what is and is not saved; no splat renderer has been requested yet", async run({ page, assert, responses }) {
    await page.waitForSelector("#captured-panel #captured-file", { state: "attached" });
    const t = await text(page, "#captured-panel");
    assert.match(t, /NOT the splat itself/); assert.match(t, /pick the same file again/); assert.match(t, /Untested on real phone captures/);
    assert.equal(await page.getAttribute("#captured-panel", "data-label"), "none");
    assert.equal(sparkSeen(responses).length, 0, "Spark is not loaded at page start");
    assert.equal(await page.isVisible("#captured-badge"), false);
  } },
  { name: "bad files are refused with a reason and nothing changes: a text file named .ply, a plain point cloud, a .splat of the wrong size, a wrong extension", async run({ page, assert, responses }) {
    const bad = [
      [file("notes.ply", Buffer.from("hello, this is not a ply file")), /not a \.ply file/],
      [file("cloud.ply", Buffer.from("ply\nformat binary_little_endian 1.0\nelement vertex 500\nproperty float x\nproperty float y\nproperty float z\nend_header\n" + "x".repeat(6000))), /plain point cloud/],
      [file("odd.splat", Buffer.alloc(32 * 500 + 5)), /multiple of 32/],
      [{ name: "photo.png", mimeType: "image/png", buffer: Buffer.alloc(100) }, /Pick a \.ply, \.splat or \.spz/],
    ];
    for (const [f, re] of bad) {
      await page.setInputFiles("#captured-file", f);
      await page.waitForFunction((s) => document.getElementById("captured-status").textContent.length > 0 && document.getElementById("captured-panel").dataset.ok === "false", null, { timeout: 5000 });
      assert.match(await text(page, "#captured-status"), re);
      assert.equal(await page.getAttribute("#captured-panel", "data-label"), "none");
      await page.evaluate(() => { document.getElementById("captured-panel").dataset.ok = ""; });
    }
    assert.equal(sparkSeen(responses).length, 0, "a refused file never loads the renderer");
  } },
  { name: "a synthetic .ply loads: the point count is shown, the layer is labelled captured, the badge shows, the renderer file comes from this site, and the splat is really drawn", async run({ page, assert, responses }) {
    await ping(page);
    const before = await splatPixels(page);
    await page.setInputFiles("#captured-file", file());
    await page.waitForFunction(() => document.getElementById("captured-panel").dataset.drawn === "true", null, { timeout: 60000 });
    assert.equal(await page.getAttribute("#captured-panel", "data-label"), "captured");
    assert.equal(await num(page, "data-count"), 3969);
    assert.match(await text(page, "#captured-info"), /synthetic-plane\.ply: 3,969 points, labelled captured, scale 1, not checked yet/);
    assert.equal(await page.isVisible("#captured-badge"), true);
    assert.equal(await page.getAttribute("#captured-panel", "data-scale-set"), "false");
    assert.ok(sparkSeen(responses).some((r) => /spark\.module\.min\.js$/.test(r.url) && r.status === 200), "Spark came from our own vendor folder");
    for (let k = 0; k < 20; k++) await ping(page);
    withSplat = await splatPixels(page);
    assert.ok(withSplat > before + 3000, `the splat is drawn: ${withSplat} splat-coloured pixels (was ${before} before it loaded, from the template's own blue and yellow)`);
  } },
  { name: "scale step: two clicks on the splat and a typed 5 m set the scale; the splat's drawn size follows its own file geometry", async run({ page, assert }) {
    await pickTwo(page);
    A = (await page.getAttribute("#captured-panel", "data-pick-a")).split(",").map(Number); B = (await page.getAttribute("#captured-panel", "data-pick-b")).split(",").map(Number);
    m1 = await num(page, "data-measured");
    for (const p of [A, B]) { assert.ok(Math.abs(p[1]) < 0.3, `a picked point lies on the plane (y=${p[1]})`); assert.ok(Math.abs(p[0]) <= 5.5 && Math.abs(p[2]) <= 5.5, "inside the 10 m square"); }
    assert.ok(Math.abs(Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]) - m1) < 1e-3);
    assert.ok(m1 > 0.5 && m1 < 12, `measured ${m1}`);
    assert.ok(Math.abs((await num(page, "data-extent")) - 10) < 0.3, "at scale 1 the drawn square is the file's 10 m");
    await page.fill("#captured-known", "5");
    await page.click("#captured-scale");
    assert.match(await text(page, "#captured-status"), /Scale set to/);
    firstScale = await num(page, "data-scale");
    // the typed distance is the real distance between the two picked points: at the old scale 1 they were m1 apart in the file's own units, so the new scale is 5 / m1
    assert.ok(Math.abs(firstScale - 5 / m1) < 1e-5 * firstScale + 1e-6, `scale ${firstScale} = 5 / ${m1}`);
    assert.equal(await page.getAttribute("#captured-panel", "data-scale-set"), "true");
    // independent of the panel's own number: the splat's drawn width is now the file's 10 m times that scale, and those two points (file distance m1) are 5 m apart in what is drawn
    assert.ok(Math.abs((await num(page, "data-extent")) - 10 * firstScale) < 0.3 * firstScale, `drawn width ${await num(page, "data-extent")} vs 10 x ${firstScale}`);
    assert.ok(Math.abs(m1 * firstScale - 5) < 1e-4);
  } },
  { name: "absurd answers are refused and change nothing: 0 m, 5000 m, -3 m", async run({ page, assert }) {
    const before = await num(page, "data-scale");
    await pickTwo(page);
    for (const v of ["0", "5000", "-3"]) { await page.fill("#captured-known", v); await page.click("#captured-scale"); assert.match(await text(page, "#captured-status"), /between 0\.05 and 1000 metres/); assert.equal(await num(page, "data-scale"), before); }
    await page.click("#captured-pick");   // abandon the measurement
  } },
  { name: "Undo steps: Hide is one step, Undo shows it again; the whole add is one step (Undo removes the layer, Redo brings it back drawn)", async run({ page, assert }) {
    await page.check("#captured-hide");
    assert.equal(await page.getAttribute("#captured-panel", "data-drawn"), "false");
    assert.equal(await page.isVisible("#captured-badge"), false);
    for (let k = 0; k < 10; k++) await ping(page);
    const hiddenPixels = await splatPixels(page);
    assert.ok(hiddenPixels < withSplat - 3000, `hidden: ${hiddenPixels} vs shown ${withSplat}`);
    await page.click("#undo");
    assert.equal(await page.getAttribute("#captured-panel", "data-drawn"), "true");
    // undo the scale step (it is one step), then the add (one step)
    await page.click("#undo");
    assert.equal(await page.getAttribute("#captured-panel", "data-scale-set"), "false");
    assert.equal(await num(page, "data-scale"), 1);
    await page.click("#undo");
    assert.equal(await page.getAttribute("#captured-panel", "data-label"), "none");
    assert.equal(await page.getAttribute("#captured-panel", "data-drawn"), "false");
    await page.click("#redo"); await page.click("#redo");
    assert.equal(await page.getAttribute("#captured-panel", "data-drawn"), "true");
    assert.equal(await num(page, "data-scale"), firstScale);
  } },
  { name: "Save, reload, Load: label, scale and file name come back; the splat does not, and the page says to pick the file again", async run({ page, assert }) {
    await page.click("#save");
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector("#captured-panel #captured-file", { state: "attached" });
    assert.equal(await page.getAttribute("#captured-panel", "data-label"), "none");
    await page.click("#load");
    await page.waitForFunction(() => document.getElementById("captured-panel").dataset.label === "captured", null, { timeout: 10000 });
    assert.equal(await page.getAttribute("#captured-panel", "data-file"), "synthetic-plane.ply");
    assert.ok(Math.abs((await num(page, "data-scale")) - firstScale) < 1e-9);
    assert.equal(await page.getAttribute("#captured-panel", "data-scale-set"), "true");
    assert.equal(await page.getAttribute("#captured-panel", "data-drawn"), "false");
    assert.match(await text(page, "#captured-info"), /The file itself is not saved in the world: pick "synthetic-plane\.ply" again to draw it/);
    assert.equal(await page.isVisible("#captured-badge"), false);
    await page.setInputFiles("#captured-file", file());
    await page.waitForFunction(() => document.getElementById("captured-panel").dataset.drawn === "true", null, { timeout: 60000 });
    assert.ok(Math.abs((await num(page, "data-scale")) - firstScale) < 1e-9, "the saved scale is kept when the same file is picked again");
    assert.match(await text(page, "#captured-status"), /your saved scale/);
  } },
  { name: "a .splat file (the 32-byte format) loads too, and Remove takes the layer away in one undoable step", async run({ page, assert }) {
    await page.setInputFiles("#captured-file", { name: "plane.splat", mimeType: "application/octet-stream", buffer: Buffer.from(splat(4000, 10)) });
    await page.waitForFunction(() => document.getElementById("captured-panel").dataset.file === "plane.splat" && document.getElementById("captured-panel").dataset.drawn === "true", null, { timeout: 60000 });
    assert.equal(await num(page, "data-count"), 3969);
    assert.equal(await num(page, "data-scale"), 1, "a different file starts at scale 1, not at the old file's scale");
    await page.click("#captured-remove");
    assert.equal(await page.getAttribute("#captured-panel", "data-label"), "none");
    await page.click("#undo");
    assert.equal(await page.getAttribute("#captured-panel", "data-label"), "captured");
  } },
  { name: "the page made no request outside its own server while doing all of this", async run({ assert }) {
    assert.deepEqual(outside, []);
  } },
];
const r = await runPage(steps, { beforeGoto, screenshot: "captured.png", timeout: 30000 });
process.exit(r.ok ? 0 : 1);
