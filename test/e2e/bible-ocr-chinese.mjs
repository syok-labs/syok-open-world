// e2e for the optional Simplified Chinese language of Bible OCR (headless Chrome, no network). Fixtures are made here, nothing is checked in: Chinese (and mixed
// Chinese + English) text is drawn onto a canvas IN THE PAGE with the system CJK font and saved as PNG/JPEG.
// Proves: the Chinese language file (chi_sim.traineddata) is NOT requested at page start, after choosing a file, or by an English (default) run; it is requested only
// after "Simplified Chinese" is picked and the OCR button is pressed, from this site; Chinese text comes back as an ordinary text reference with accuracy held to a floor;
// an English picture still reads correctly afterwards (regression); nothing left the local server.
// NOT covered (untested): real scans, multi-column pages, handwriting, vertical text, Traditional Chinese, photos of curved pages.
import { runPage } from "./page.mjs";
import { spawnSync } from "node:child_process";

// Without a Chinese system font the test pictures would be empty boxes and prove nothing: say so and stop (CI installs the font for this step, so it runs there).
const fonts = spawnSync("fc-list", [":lang=zh"], { encoding: "utf8" });
if (fonts.error || !String(fonts.stdout || "").includes("CJK")) { console.log("     no Chinese system font installed: Chinese OCR e2e skipped"); process.exit(0); }

const outside = [], local = [];
const beforeGoto = async (page, srv) => {
  page.context().on("request", (r) => local.push(r.url()));
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const text = (page, sel) => page.locator(sel).innerText();
const ds = (page, key) => page.getAttribute("#bible-panel", `data-${key}`);
const engine = () => [...new Set(local.filter((u) => /\/vendor\/tesseract\//.test(u)).map((u) => u.replace(/^.*\/vendor\/tesseract\//, "")))].sort();
const done = (page, n) => page.waitForFunction((k) => document.getElementById("bible-panel").dataset.references === String(k) && document.getElementById("bible-panel").dataset.ocr === "idle", n, { timeout: 110000 });
const press = async (page, file, lang) => { await page.setInputFiles("#bible-ocr-file", file); await page.selectOption("#bible-ocr-lang", lang); await page.click("#bible-ocr-run"); };

// accuracy = 1 - edit distance / length of the known text, all whitespace removed (Tesseract puts spaces between Chinese characters)
const norm = (s) => [...s.replace(/\s+/g, "")];
function lev(a, b) { let prev = Array.from({ length: b.length + 1 }, (_, j) => j); for (let i = 1; i <= a.length; i++) { const cur = [i]; for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; } return prev[b.length]; }
const accuracy = (got, want) => { const w = norm(want); return 1 - lev(norm(got), w) / w.length; };
const FLOOR_ZH = 0.9, FLOOR_MIXED = 0.85;
const accuracies = {};

const ZH_LINES = ["主角穿着一件红色的外套。", "夜晚的霓虹城市下着大雨。", "玛拉沿着旧港口慢慢走去。"];
const MIXED_LINES = ["第二章：港口 Harbour", "信使在铁门旁等候。", "天亮之前没有人入睡。"];
const EN_LINES = ["The hero wears a red coat.", "Rain falls on the neon city at night.", "Mara walks to the old harbour."];

const picture = async (page, lines, mime, font) => {
  const b64 = await page.evaluate(async ([lines, mime, font]) => {
    await document.fonts.load(`40px ${font}`);
    const w = 1275, h = 700, size = 44, c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.fillStyle = "#111"; x.font = `${size}px ${font}`; x.textBaseline = "top";
    lines.forEach((l, i) => x.fillText(l, 80, 90 + i * (size * 1.9)));
    return c.toDataURL(mime, 0.92).split(",")[1];
  }, [lines, mime, font]);
  return Buffer.from(b64, "base64");
};
let ZH, MIXED, EN;
const steps = [
  { name: "fixtures: Chinese, mixed Chinese + English and English text drawn in the page (system CJK font) become pictures", async run({ page, assert }) {
    await page.waitForSelector("#bible-ocr-lang", { state: "attached" });
    ZH = await picture(page, ZH_LINES, "image/png", "'Noto Sans CJK SC', sans-serif");
    MIXED = await picture(page, MIXED_LINES, "image/jpeg", "'Noto Sans CJK SC', sans-serif");
    EN = await picture(page, EN_LINES, "image/png", "sans-serif");
    assert.equal(ZH.subarray(1, 4).toString(), "PNG"); assert.ok(ZH.length > 5000);
  } },
  { name: "English is the default language; the selector offers exactly English and Simplified Chinese; at page start and after choosing a file or the Chinese option no engine file is requested", async run({ page, assert }) {
    assert.equal(await page.inputValue("#bible-ocr-lang"), "eng");
    assert.deepEqual(await page.$$eval("#bible-ocr-lang option", (o) => o.map((x) => x.value)), ["eng", "chi_sim"]);
    await page.setInputFiles("#bible-ocr-file", { name: "zh.png", mimeType: "image/png", buffer: ZH });
    await page.selectOption("#bible-ocr-lang", "chi_sim");
    await page.waitForTimeout(600);
    assert.deepEqual(engine(), [], "nothing loaded yet");
    await page.selectOption("#bible-ocr-lang", "eng");
  } },
  { name: "an English run (default) loads the four English-only files and NOT chi_sim.traineddata (regression)", async run({ page, assert }) {
    await press(page, { name: "en.png", mimeType: "image/png", buffer: EN }, "eng"); await done(page, 1);
    assert.deepEqual(engine(), ["eng.traineddata", "tesseract-core-simd-lstm.wasm.js", "tesseract.esm.min.js", "worker.min.js"]);
    await page.locator("#bible-ref-r1 summary").click();
    const got = await text(page, "#bible-ref-r1 pre"), want = EN_LINES.join(" ");
    const a = 1 - lev([...got.replace(/\s+/g, " ").trim()], [...want]) / want.length; accuracies.english = a;
    console.log(`     English accuracy ${(a * 100).toFixed(1)}%: ${JSON.stringify(got.replace(/\s+/g, " ").trim())}`);
    assert.ok(a >= 0.95, `English accuracy ${a}`);
  } },
  { name: "pick Simplified Chinese and press the button: chi_sim.traineddata is now fetched from this site; Chinese text comes back as an ordinary text reference with accuracy above the floor", async run({ page, assert }) {
    const t0 = Date.now();
    await press(page, { name: "zh.png", mimeType: "image/png", buffer: ZH }, "chi_sim"); await done(page, 2);
    console.log(`     Chinese PNG read in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    assert.ok(engine().includes("chi_sim.traineddata"), "the Chinese file was fetched only now");
    assert.ok(local.filter((u) => /chi_sim\.traineddata/.test(u)).every((u) => u.startsWith("http://127.0.0.1:")), "from this site");
    assert.match(await text(page, "#bible-status"), /Attached zh\.png \(OCR\)/);
    await page.locator("#bible-ref-r2 summary").click();
    const got = await text(page, "#bible-ref-r2 pre"); const acc = accuracy(got, ZH_LINES.join("")); accuracies.chinese = acc;
    console.log(`     Chinese accuracy ${(acc * 100).toFixed(1)}%: ${JSON.stringify(norm(got).join(""))}`);
    assert.ok(acc >= FLOOR_ZH, `Chinese accuracy ${acc}`);
  } },
  { name: "mixed Chinese + English text (JPEG) is read with the Chinese language, accuracy above a lower floor", async run({ page, assert }) {
    await press(page, { name: "mixed.jpg", mimeType: "image/jpeg", buffer: MIXED }, "chi_sim"); await done(page, 3);
    await page.locator("#bible-ref-r3 summary").click();
    const got = await text(page, "#bible-ref-r3 pre"); const acc = accuracy(got, MIXED_LINES.join("")); accuracies.mixed = acc;
    console.log(`     mixed accuracy ${(acc * 100).toFixed(1)}%: ${JSON.stringify(norm(got).join(""))}`);
    assert.ok(acc >= FLOOR_MIXED, `mixed accuracy ${acc}`);
  } },
  { name: "English again after Chinese still works (the language is per run, English stays the default after a reload)", async run({ page, assert }) {
    await press(page, { name: "en2.png", mimeType: "image/png", buffer: EN }, "eng"); await done(page, 4);
    await page.locator("#bible-ref-r4 summary").click();
    assert.match(await text(page, "#bible-ref-r4 pre"), /red coat/);
    await page.reload({ waitUntil: "load" });
    assert.equal(await page.inputValue("#bible-ocr-lang"), "eng");
  } },
  { name: "every request stayed on the local server; accuracy summary", async run({ page, assert }) {
    assert.deepEqual(outside, []);
    assert.ok(local.every((u) => /^(http:\/\/127\.0\.0\.1:\d+\/|data:|blob:)/.test(u)));
    console.log("     accuracy:", JSON.stringify(Object.fromEntries(Object.entries(accuracies).map(([k, v]) => [k, +(v * 100).toFixed(1)]))));
  } },
];
const r = await runPage(steps, { beforeGoto, screenshot: "bible-ocr-chinese.png", timeout: 120000 });
process.exit(r.ok ? 0 : 1);
