// e2e for the Captured panel (headless Chrome, software GL, no network). Uses a SYNTHETIC splat (4,000 points on a flat 10 m square, made in memory by
// test/helpers/synthetic-splat.mjs): it proves the page and the code path, NOT anything about real phone captures. Proves: no splat renderer is requested until a
// file is picked; bad files are refused with a reason; a picked .ply is drawn (pixels differ from the hidden view) and labelled captured with its point count;
// two clicked points plus a typed distance set the scale and the SAME two clicks then measure that distance; add / hide are one Undo step each; Save then reload
// keeps label, scale and file name but not the splat (the page says to pick the file again); picking it again restores the drawing and keeps the scale;
// the ground can be levelled (clicked points, typed up direction) and stays at height 0 when the scale changes, one Undo step each; a coarse collision proxy is made, shows in the
// level export as a captured ground heightfield, goes stale when the scale changes, and goes away with a different file; share link and Versions say the splat file is not kept;
// the page made no request outside its own server.
import zlib from "node:zlib";
import fs from "node:fs";
import { runPage, reveal } from "./page.mjs";
import { ply, splat, planePoints } from "../helpers/synthetic-splat.mjs";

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

// ---- levelling helpers: the file's points are made in node with the same generator, and moved with an independent rotation (not the page's code) ----
const TILT = 25;
const TILTED = planePoints(4000, 10, TILT);
const rotVec = ([ax, ay, az], v) => {
  const d = Math.PI / 180; let [x, y, z] = v;
  let c = Math.cos(az * d), s = Math.sin(az * d); [x, y] = [x * c - y * s, x * s + y * c];
  c = Math.cos(ay * d); s = Math.sin(ay * d); [x, z] = [x * c + z * s, -x * s + z * c];
  c = Math.cos(ax * d); s = Math.sin(ax * d); [y, z] = [y * c - z * s, y * s + z * c];
  return [x, y, z];
};
const placement = async (page) => ({ rot: JSON.parse(await page.getAttribute("#captured-panel", "data-rotation")), pos: JSON.parse(await page.getAttribute("#captured-panel", "data-position")), scale: await num(page, "data-scale") });
const placeY = (pl, p) => rotVec(pl.rot, [p[0] * pl.scale, p[1] * pl.scale, p[2] * pl.scale])[1] + pl.pos[1];
const groundSpread = async (page) => { const pl = await placement(page); const ys = TILTED.map((p) => placeY(pl, [p.x, p.y, p.z])); return { max: Math.max(...ys.map(Math.abs)), range: Math.max(...ys) - Math.min(...ys) }; };
let clickLevel;
let withSplat = 0, firstScale = 0, A, B, m1;
const sparkSeen = (responses) => responses.filter((r) => /vendor\/spark\//.test(r.url));

// ---- "From photos" section (src/splatjob.mjs): FAKE photos drawn in the page; nothing about real phone photos ----
const openAdv = async (page) => { if (!(await page.isVisible("#adv-box > p"))) { if (!(await page.evaluate(() => document.getElementById("settings-wrap").open))) await page.click("#settings-wrap > summary"); await page.evaluate(() => { document.getElementById("adv-box").open = true; }); } };
// Gives the photo input n PNG pictures (1000 x 800): "sharp" ones are random coloured tiles (many edges), "soft" ones are one smooth gradient (no edges).
const givePhotos = (page, sharp, soft) => page.evaluate(async ({ sharp, soft }) => {
  const dt = new DataTransfer(); let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < sharp + soft; i++) {
    const c = document.createElement("canvas"); c.width = 1000; c.height = 800; const g = c.getContext("2d");
    if (i < sharp) { for (let y = 0; y < 800; y += 20) for (let x = 0; x < 1000; x += 20) { g.fillStyle = `rgb(${rnd() * 255 | 0},${rnd() * 255 | 0},${rnd() * 255 | 0})`; g.fillRect(x, y, 20, 20); } }
    else { const gr = g.createLinearGradient(0, 0, 1000, 0); gr.addColorStop(0, "#335"); gr.addColorStop(1, "#ccd"); g.fillStyle = gr; g.fillRect(0, 0, 1000, 800); }
    dt.items.add(new File([await new Promise((r) => c.toBlob(r, "image/png"))], `p${i}.png`, { type: "image/png" }));
  }
  const inp = document.getElementById("photos-files"); inp.files = dt.files; inp.dispatchEvent(new Event("change", { bubbles: true }));
}, { sharp, soft });
const photosDone = (page, state) => page.waitForFunction((st) => document.getElementById("captured-panel").dataset.photosState === st, state, { timeout: 25000 });

const steps = [
  { name: "the Captured panel is on the page and says what is and is not saved; no splat renderer has been requested yet", async run({ page, assert, responses }) {
    // updated: the app frame puts a 260 px sidebar left of the 3D view, and the prompt box floats over its lower part. The window is larger here (1680x760, was 1280x640; the view keeps the same 2:1 shape as before) so that every click below still lands on the view and not on a floating card.
    // Nothing asserted is changed.
    await page.setViewportSize({ width: 1680, height: 760 });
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
  // updated: why - the scan's file is now kept in this browser, so after a reload it comes back by itself. The old rule (pick the file again) still
  // holds when the browser has no copy, which the second half checks by taking the copy away first.
  { name: "Save, reload, Load: label, scale and file name come back with the kept scan; with no kept copy the page says to pick the file again", async run({ page, assert }) {
    await page.click("#save");
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector("#captured-panel #captured-file", { state: "attached" });
    assert.equal(await page.getAttribute("#captured-panel", "data-label"), "none");
    await page.click("#load");
    await page.waitForFunction(() => document.getElementById("captured-panel").dataset.drawn === "true", null, { timeout: 60000 });
    assert.equal(await page.getAttribute("#captured-panel", "data-restored"), "true");
    await page.evaluate(async () => {
      const { getAsset, removeClip } = await import(new URL("editor/clipstore.js", location.href).href);
      for (const key of JSON.parse(await getAsset("splat-kept"))) await removeClip(key);
    });
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector("#captured-panel #captured-file", { state: "attached" });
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
  { name: "a file tilted 25 degrees: not levelled at first, so the proxy and typed-up buttons say what is missing", async run({ page, assert }) {
    await page.setInputFiles("#captured-file", file("tilted.ply", Buffer.from(ply(4000, 10, TILT))));
    await page.waitForFunction(() => document.getElementById("captured-panel").dataset.file === "tilted.ply" && document.getElementById("captured-panel").dataset.state === "ready", null, { timeout: 60000 });
    // updated: a new scan is now stood upright by the page, as a second Undo step. One Undo gives the file's own way back; picking the same file again then frames the view as before.
    assert.equal(await page.getAttribute("#captured-panel", "data-level-method"), "auto");
    await page.click("#undo");
    assert.equal(await page.getAttribute("#captured-panel", "data-rotation"), "[0,0,0]");
    await page.setInputFiles("#captured-file", file("tilted.ply", Buffer.from(ply(4000, 10, TILT))));
    await page.waitForFunction(() => document.getElementById("captured-status").textContent.startsWith("Loaded tilted.ply again"), null, { timeout: 60000 });
    assert.equal(await page.getAttribute("#captured-panel", "data-levelled"), "false");
    assert.match(await text(page, "#captured-info"), /not levelled \(the ground may be tilted\)/);
    assert.equal(await page.isDisabled("#captured-proxy"), true, "no proxy before levelling");
    assert.match(await text(page, "#captured-proxy-info"), /Level the ground first/);
    assert.ok(Number(await page.getAttribute("#captured-panel", "data-centres")) === 3969, "all 3,969 centre points were read from the file");
    const g = await groundSpread(page); assert.ok(g.range > 4, `the tilted ground spans ${g.range} m in height before levelling (10 m x sin 25 = 4.2)`);
  } },
  { name: "level from clicked points: four clicks on the ground, one Undo step; the tilt shrinks from 25 degrees to what the clicks measure and the clicked points themselves land at height 0", async run({ page, assert }) {
    await page.click("#captured-level-pick");
    await page.locator("#viewport").scrollIntoViewIfNeeded(); await ping(page);
    const b = await page.locator("#viewport canvas").boundingBox();
    for (const [fx, fy] of [[0.5, 0.62], [0.7, 0.62], [0.5, 0.72], [0.62, 0.55]]) { await page.mouse.move(b.x + b.width * fx, b.y + b.height * fy); await page.mouse.down(); await page.mouse.up(); await ping(page); }
    const picks = JSON.parse(await page.getAttribute("#captured-panel", "data-level-picks")); assert.equal(picks.length, 4);
    assert.equal(await page.isDisabled("#captured-level-points"), false);
    const undoBefore = await page.evaluate(() => document.getElementById("undo").disabled);
    await page.click("#captured-level-points");
    assert.match(await text(page, "#captured-status"), /Levelled from 4 clicked points \(they were tilted [\d.]+ degrees\)/);
    assert.equal(await page.getAttribute("#captured-panel", "data-levelled"), "true"); assert.equal(await page.getAttribute("#captured-panel", "data-level-method"), "points");
    const pl = await placement(page);
    // the clicked points were on the old placement (rotation 0, scale 1, position 0), so they are file points as they stand; they must now be on the ground
    for (const p of picks) assert.ok(Math.abs(placeY(pl, p)) < 0.2, `a clicked point is at height ${placeY(pl, p)}`);
    clickLevel = await groundSpread(page);
    assert.ok(clickLevel.range < 1.5, `after levelling the 10 m square spans ${clickLevel.range} m in height (was 4.2); the click accuracy of a splat sets this`);
    assert.ok(Math.abs(pl.rot[0]) > 5, "a rotation about x was applied");
    assert.match(await text(page, "#captured-info"), /levelled by clicked ground points \(ground at height 0\)/);
    assert.equal(undoBefore, false);
  } },
  { name: "level from a typed up direction: the exact up of the tilted file puts every point of the file on height 0 (checked with independent maths), scale 1", async run({ page, assert }) {
    const a = (TILT * Math.PI) / 180;
    await page.fill("#captured-up-x", "0"); await page.fill("#captured-up-y", String(Math.cos(a))); await page.fill("#captured-up-z", String(Math.sin(a)));
    await page.click("#captured-level-up");
    assert.match(await text(page, "#captured-status"), /Levelled from the typed up direction/);
    assert.equal(await page.getAttribute("#captured-panel", "data-level-method"), "up");
    const g = await groundSpread(page); assert.ok(g.max < 1e-3, `every file point within ${g.max} m of height 0`);
    const info = JSON.parse(await page.getAttribute("#captured-panel", "data-level-info")); assert.equal(info.centres, 3969);
  } },
  { name: "setting the real scale afterwards keeps the ground at height 0 (the height is derived, not fixed); Undo of the scale and of the levelling are one step each", async run({ page, assert }) {
    await pickTwo(page);
    await page.fill("#captured-known", "4"); await page.click("#captured-scale");
    const s2 = await num(page, "data-scale"); assert.ok(s2 > 0 && Math.abs(s2 - 1) > 1e-3, `the scale changed to ${s2}`);
    let g = await groundSpread(page); assert.ok(g.max < 1e-3 * Math.max(1, s2), `after the scale change the file is within ${g.max} m of height 0`);
    await page.click("#undo");
    assert.equal(await num(page, "data-scale"), 1);
    g = await groundSpread(page); assert.ok(g.max < 1e-3, `after Undo of the scale: ${g.max}`);
    await page.click("#undo");   // undoes the typed levelling: back to the clicked levelling
    assert.equal(await page.getAttribute("#captured-panel", "data-level-method"), "points");
    const again = await groundSpread(page); assert.ok(Math.abs(again.range - clickLevel.range) < 1e-9, "the clicked levelling is back exactly");
    await page.click("#redo");
    assert.equal(await page.getAttribute("#captured-panel", "data-level-method"), "up");
    g = await groundSpread(page); assert.ok(g.max < 1e-3);
  } },
  { name: "bad levelling input is refused with a reason and changes nothing: 0,0,0 and an empty box", async run({ page, assert }) {
    const before = await page.getAttribute("#captured-panel", "data-rotation");
    await page.fill("#captured-up-x", "0"); await page.fill("#captured-up-y", "0"); await page.fill("#captured-up-z", "0"); await page.click("#captured-level-up");
    assert.match(await text(page, "#captured-status"), /cannot be 0, 0, 0/);
    await page.fill("#captured-up-z", ""); await page.click("#captured-level-up");
    assert.match(await text(page, "#captured-status"), /three numbers/);
    assert.equal(await page.getAttribute("#captured-panel", "data-rotation"), before);
  } },
  { name: "collision proxy: made from the points at a 0.5 m cell, one Undo step; heights are all about 0 on the known flat ground; Export level writes it as a captured ground heightfield", async run({ page, assert }) {
    assert.equal(await page.isDisabled("#captured-proxy"), false);
    await page.selectOption("#captured-cell", "0.5");
    await page.click("#captured-proxy");
    assert.match(await text(page, "#captured-status"), /Made a collision proxy: \d+ x \d+ points, cell 0\.5 m/);
    assert.equal(await page.getAttribute("#captured-panel", "data-proxy"), "current");
    assert.equal(await page.isDisabled("#terrain-tool"), true, "the terrain brushes are off for a captured proxy");
    const size = await num(page, "data-proxy-size"); assert.ok(size >= 20 && size <= 24, `grid ${size}`);
    assert.match(await text(page, "#captured-proxy-info"), /It matches the place as it is now\. Coarse: one height per cell, no walls or ceilings/);
    const dl = page.waitForEvent("download"); await page.click("#export-level"); const d = await dl;
    const m = JSON.parse(fs.readFileSync(await d.path(), "utf8"));
    const c = m.colliders.find((x) => x.shape === "heightfield");
    assert.ok(c, "a ground heightfield collider is in the level file"); assert.equal(c.label, "captured"); assert.equal(c.approximate, true); assert.equal(c.cell, 0.5); assert.equal(c.size[0], size);
    assert.ok(Math.abs(c.minHeight) < 0.06 && Math.abs(c.maxHeight) < 0.06, `proxy heights ${c.minHeight} to ${c.maxHeight} on ground known to be flat at 0`);
    assert.equal(m.walkable[0].source, "ground/terrain");
  } },
  { name: "the proxy goes stale when the scale changes (and says so), Undo makes it current again, Remove proxy is one Undo step", async run({ page, assert }) {
    await pickTwo(page); await page.fill("#captured-known", "3"); await page.click("#captured-scale");
    assert.equal(await page.getAttribute("#captured-panel", "data-proxy"), "stale");
    assert.match(await text(page, "#captured-proxy-info"), /OUT OF DATE/);
    await page.click("#undo");
    assert.equal(await page.getAttribute("#captured-panel", "data-proxy"), "current");
    await page.click("#captured-proxy-remove");
    assert.equal(await page.getAttribute("#captured-panel", "data-proxy"), "none");
    await page.click("#undo");
    assert.equal(await page.getAttribute("#captured-panel", "data-proxy"), "current");
  } },
  { name: "a share link and a saved Version say the splat file is not in them and keep the captured metadata", async run({ page, assert }) {
    await reveal(page, "#share-notice");   // updated: the entry screen is closed here (saved project), so the shell is on and the notice sits in the Share menu, which has to be opened first
    assert.equal(await page.isVisible("#share-notice"), true);
    assert.match(await text(page, "#share-notice-text"), /NOT the splat file/);
    await page.click("#share-make");
    assert.match(await page.inputValue("#share-link"), /#world=/);
    await page.evaluate(() => { const d = document.getElementById("versions-box"); if (d) d.open = true; });
    await page.fill("#versions-name", "with the room"); await page.click("#versions-save");
    await page.waitForFunction(() => document.getElementById("versions-list").innerText.includes("with the room"), null, { timeout: 5000 });
    const row = await text(page, "#versions-list");
    assert.match(row, /Captured place "tilted\.ply": scale [\d.]+( \(not checked\))?, levelled\. The splat file is not kept in a version\./);
    assert.match(await text(page, "#versions-box"), /the splat file is never kept in a version/);
    assert.match(await text(page, "#share-panel"), /the splat file is never in a link/);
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
  { name: "a different file replaces the captured place and takes the old collision proxy with it", async run({ page, assert }) {
    assert.equal(await page.getAttribute("#captured-panel", "data-proxy"), "none");
  } },
  { name: "photos to splat: hidden by default, and the panel has no send button", async run({ page, assert }) {
    assert.equal(await page.getAttribute("#captured-panel", "data-splat"), "off");
    assert.equal(await page.isVisible("#photos-box"), false);
    assert.equal(await page.locator("#photos-box button").count(), 0, "no button at all: sending is not built");
  } },
  { name: "switched on without an endpoint named SPLAT the section stays hidden; with one (risk box, Apply) it shows", async run({ page, assert }) {
    await page.setViewportSize({ width: 640, height: 480 });   // updated: the photo checks decode and measure 40 pictures on the page's own thread; with the splat still drawn in a full-window 3D view on software GL they starved and timed out, so this group of steps runs in a smaller window (nothing asserted changes)
    await openAdv(page);
    assert.equal(await page.isChecked("#adv-splat-on"), false);
    await page.check("#adv-splat-on");
    assert.match(await text(page, "#adv-changes"), /Turn ON the optional "photos to splat"/);
    assert.equal(await page.isDisabled("#adv-apply"), true, "Apply needs the risk box");
    await page.check("#adv-consent"); await page.click("#adv-apply");
    assert.equal(await page.getAttribute("#settings-panel", "data-splat"), "no_endpoint");
    assert.equal(await page.getAttribute("#captured-panel", "data-splat"), "no_endpoint");
    assert.equal(await page.isVisible("#photos-box"), false, "no endpoint: still hidden");
    await page.click("#adv-preset-splat");
    assert.equal(await page.inputValue("#adv-name"), "SPLAT"); assert.equal(await page.inputValue("#adv-kind"), "gpu");
    await page.fill("#adv-url", "https://me--syok-splat-example-web.modal.run"); await page.click("#adv-add");
    await page.check("#adv-consent"); await page.click("#adv-apply");
    assert.equal(await page.getAttribute("#captured-panel", "data-splat"), "ready");
    await page.locator("#captured-panel").scrollIntoViewIfNeeded();
    assert.equal(await page.isVisible("#photos-box"), true);
    assert.match(await text(page, "#photos-box"), /From photos \(needs your own GPU endpoint\)/);
    assert.match(await text(page, "#photos-box"), /Sending is not built: nothing leaves this page and nothing is spent/);
    assert.equal(await page.locator("#photos-box button").count(), 0);
    const saved = JSON.parse(await page.evaluate(() => localStorage.getItem("syok_open_world_advanced")));
    assert.equal(saved.splatOn, true); assert.ok(!/token|secret|password|key=/i.test(JSON.stringify(saved)));
  } },
  { name: "40 sharp fake photos pass the check on this device: the request is shown, the cost says unknown, and nothing is sent", async run({ page, assert }) {
    await givePhotos(page, 40, 0); await photosDone(page, "ready");
    assert.equal(await page.getAttribute("#captured-panel", "data-photos-count"), "40");
    assert.equal(await page.getAttribute("#captured-panel", "data-photos-cost"), "unknown");
    const req = JSON.parse(await text(page, "#photos-request"));
    assert.equal(req.contract, "syok-splat-job/1"); assert.equal(req.photos.count, 40); assert.equal(req.photos.min_short_side, 800);
    assert.deepEqual(req.params, { sfm: "colmap", matcher: "exhaustive", trainer: "gsplat", iterations: 7000, max_long_side: 1600, output: "ply" });
    assert.deepEqual(req.scale, { method: "typed_by_person", estimator: null });
    assert.deepEqual(req.gate.unmeasured, ["people", "overlap"]);
    assert.ok(!/p\d+\.png|https?:|key|token/i.test(JSON.stringify(req)), "no file name, address or key in the request");
    assert.match(await text(page, "#photos-lines"), /Scale: not estimated/); assert.match(await text(page, "#photos-lines"), /Cost: unknown/);
    assert.match(await text(page, "#photos-lines"), /Sending to your endpoint is not built/);
    assert.match(await text(page, "#photos-progress"), /Nothing was sent/);
    await page.setViewportSize({ width: 390, height: 800 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), "no sideways scroll at 390 px with the section open");
    await page.setViewportSize({ width: 640, height: 480 });   // updated: back to the smaller window used by this group of steps (was 1280x800)
  } },
  { name: "too few photos, and half blurry photos, are refused with a reason and give no request", async run({ page, assert }) {
    await givePhotos(page, 5, 0); await photosDone(page, "refused");
    assert.match(await text(page, "#photos-gate"), /STOP: Only 5 usable pictures; at least 30/);
    assert.match(await text(page, "#photos-request"), /No request/);
    await givePhotos(page, 20, 20); await photosDone(page, "refused");
    assert.match(await text(page, "#photos-gate"), /STOP: 20 of 40 pictures \(50%\) are blurry/);
    assert.match(await text(page, "#photos-request"), /No request/);
    const blurs = await page.evaluate(async () => { const m = await import("./editor/src/splatjob.mjs"); return [m.laplacianVariance(new Float32Array(25).fill(1), 5, 5)]; });
    assert.deepEqual(blurs, [0]);
  } },
  { name: "switching it off hides the section and clears what it showed; no photo or request left the page", async run({ page, assert }) {
    await openAdv(page);
    await page.uncheck("#adv-splat-on"); await page.check("#adv-consent");
    assert.match(await text(page, "#adv-changes"), /Turn OFF the optional "photos to splat"/);
    await page.click("#adv-apply");
    assert.equal(await page.getAttribute("#captured-panel", "data-splat"), "off");
    assert.equal(await page.isVisible("#photos-box"), false);
    assert.equal(await text(page, "#photos-request").catch(() => ""), "");
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem("syok_open_world_advanced"))).splatOn, undefined);
    assert.deepEqual(outside, []);
  } },
  { name: "the page made no request outside its own server while doing all of this", async run({ assert }) {
    assert.deepEqual(outside, []);
  } },
];
const r = await runPage(steps, { beforeGoto, screenshot: "captured.png", timeout: 30000 });
process.exit(r.ok ? 0 : 1);
