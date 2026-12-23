// e2e for OCR (reading text from a picture) in Bible references (headless Chrome, software GL, no network). Fixtures are made here, nothing is checked in:
// text is drawn onto a canvas IN THE PAGE and saved as PNG, WebP and JPEG, and a 3-page scanned-style PDF (pages that are only JPEG pictures, no text layer) is built in code.
// Proves: nothing OCR-related (tesseract engine, worker, wasm core, language file) is requested at page start, after choosing a file, or after a refused file; pressing
// "Read text from picture (OCR)" loads exactly the four vendored files from this site; a PNG, a WebP and a scanned PDF page range come back as ordinary text references
// (accuracy against the known text is printed and held to a floor); the text is saved as ONE undo step and survives Save + reload + Load; refusals (21 pages, bad range,
// GIF, a fake PNG, a blank page, over 10 MB) are plain and add nothing; and no request left the local server.
import { runPage } from "./page.mjs";

const outside = [], local = [];
const beforeGoto = async (page, srv) => {
  page.context().on("request", (r) => local.push(r.url()));
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const text = (page, sel) => page.locator(sel).innerText();
const ds = (page, key) => page.getAttribute("#bible-panel", `data-${key}`);
const engine = () => [...new Set(local.filter((u) => /\/vendor\/tesseract\//.test(u)).map((u) => u.replace(/^.*\/vendor\/tesseract\//, "")))].sort();
const ENGINE_FILES = ["eng.traineddata", "tesseract-core-simd-lstm.wasm.js", "tesseract.esm.min.js", "worker.min.js"];
const press = async (page, file, pages = "") => {
  await page.setInputFiles("#bible-ocr-file", file);
  await page.fill("#bible-ocr-pages", pages);
  await page.click("#bible-ocr-run");
};
const done = (page, n) => page.waitForFunction((k) => document.getElementById("bible-panel").dataset.references === String(k) && document.getElementById("bible-panel").dataset.ocr === "idle", n, { timeout: 110000 });
const idle = (page) => page.waitForFunction(() => document.getElementById("bible-panel").dataset.ocr === "idle", null, { timeout: 110000 });

// ---- accuracy: 1 - (edit distance / length of the known text), spaces and line breaks counted as one space ----
const norm = (s) => s.replace(/\s+/g, " ").trim();
function lev(a, b) { let prev = Array.from({ length: b.length + 1 }, (_, j) => j); for (let i = 1; i <= a.length; i++) { const cur = [i]; for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; } return prev[b.length]; }
const accuracy = (got, want) => 1 - lev(norm(got), norm(want)) / norm(want).length;
const FLOOR = 0.95;
const accuracies = {};

const PNG_LINES = ["The hero wears a red coat.", "Rain falls on the neon city at night.", "Mara walks to the old harbour."];
const WEBP_LINES = ["Chapter Two: The Harbour", "A courier waits beside the iron gate.", "Nobody sleeps before the morning bell."];
const ROUGH_LINES = ["Notes from the location scout.", "The old cinema has a broken staircase.", "Bring torches and spare batteries.", "Meet at the harbour gate at six."];
const PAGES = [["Page one of the scanned report.", "The budget was approved in March.", "Delivery begins in the second week."],
  ["Second page: location notes.", "The warehouse has three loading docks.", "Fog is expected after midnight."],
  ["Third page: cast list.", "Mara is played by an unknown actor.", "The narrator speaks very softly."]];

// draws the lines in the page (canvas) and returns the picture bytes in the format asked for
const picture = async (page, lines, mime, { w = 1275, h = 1650, size = 38 } = {}) => {
  const b64 = await page.evaluate(([lines, mime, w, h, size]) => {
    const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.fillStyle = "#111"; x.font = `${size}px sans-serif`; x.textBaseline = "top";
    lines.forEach((l, i) => x.fillText(l, 80, 90 + i * (size * 1.8)));
    return c.toDataURL(mime, 0.92).split(",")[1];
  }, [lines, mime, w, h, size]);
  return Buffer.from(b64, "base64");
};
// a rougher "photo of a page": small type, slightly turned, blurred, with noise and strong JPEG compression
const degraded = async (page, lines) => {
  const b64 = await page.evaluate((lines) => {
    const w = 1275, h = 800, c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d");
    x.fillStyle = "#f4f1e8"; x.fillRect(0, 0, w, h); x.save(); x.translate(60, 60); x.rotate(0.012); x.filter = "blur(0.7px)"; x.fillStyle = "#222"; x.font = "26px serif"; x.textBaseline = "top";
    lines.forEach((l, i) => x.fillText(l, 0, i * 48)); x.restore();
    const d = x.getImageData(0, 0, w, h); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < d.data.length; i += 4) { const n = (rnd() - 0.5) * 50; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; }
    x.putImageData(d, 0, 0);
    return c.toDataURL("image/jpeg", 0.5).split(",")[1];
  }, lines);
  return Buffer.from(b64, "base64");
};
// a PDF whose pages are only pictures (JPEG, DCTDecode): no text layer at all
function makeScannedPdf(jpegs, w, h) {
  const objs = [], parts = [];
  const add = (b) => { objs.push(b); return objs.length; };
  const n = jpegs.length;
  add(Buffer.from("<< /Type /Catalog /Pages 2 0 R >>")); add(Buffer.from(`<< /Type /Pages /Kids [${jpegs.map((_, i) => `${3 + 3 * i} 0 R`).join(" ")}] /Count ${n} >>`));
  jpegs.forEach((jpg, i) => {
    const base = 3 + 3 * i, content = `q 612 0 0 792 0 0 cm /Im0 Do Q`;
    add(Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${base + 1} 0 R /Resources << /XObject << /Im0 ${base + 2} 0 R >> >> >>`));
    add(Buffer.from(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    add(Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`, "latin1"), jpg, Buffer.from("\nendstream")]));
  });
  let out = Buffer.from("%PDF-1.4\n"); const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out = Buffer.concat([out, Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from("\nendobj\n")]); });
  const x = out.length;
  return Buffer.concat([out, Buffer.from(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`)]);
}
function makeBlankPdf(pages) {   // pages with nothing on them (no text, no picture)
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Kids [${Array.from({ length: pages }, (_, i) => `${3 + i} 0 R`).join(" ")}] /Count ${pages} >>`];
  for (let i = 0; i < pages; i++) objs.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>");
  let out = "%PDF-1.4\n"; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

let PNG, WEBP, SCAN, BLANK_PNG, ROUGH;
const steps = [
  { name: "fixtures: text drawn in the page becomes a PNG, a WebP and a 3-page picture-only PDF (no text layer)", async run({ page, assert }) {
    await page.waitForSelector("#bible-ocr-file", { state: "attached" });
    PNG = await picture(page, PNG_LINES, "image/png"); WEBP = await picture(page, WEBP_LINES, "image/webp");
    const jpegs = []; for (const p of PAGES) jpegs.push(await picture(page, p, "image/jpeg"));
    SCAN = makeScannedPdf(jpegs, 1275, 1650); BLANK_PNG = await picture(page, [], "image/png", { w: 600, h: 400 }); ROUGH = await degraded(page, ROUGH_LINES);
    assert.equal(PNG.subarray(1, 4).toString(), "PNG"); assert.equal(WEBP.subarray(8, 12).toString(), "WEBP"); assert.ok(SCAN.length > 20000 && !SCAN.includes("/Font") && !SCAN.includes(" Tj"), "the scanned PDF has no font and no text operators");
  } },
  { name: "at page start and after choosing a file, no OCR engine file is requested; the button is disabled until a file is chosen; the input accepts only PDF, PNG, JPEG, WebP", async run({ page, assert }) {
    assert.deepEqual(engine(), [], "nothing loaded at page start");
    assert.equal(await page.isDisabled("#bible-ocr-run"), true);
    const accept = await page.getAttribute("#bible-ocr-file", "accept");
    assert.equal(accept, ".pdf,image/png,image/jpeg,image/webp");
    await page.setInputFiles("#bible-ocr-file", { name: "page.png", mimeType: "image/png", buffer: PNG });
    assert.equal(await page.isDisabled("#bible-ocr-run"), false);
    assert.match(await text(page, "#bible-panel"), /OCR can make mistakes/);
    await page.waitForTimeout(500);
    assert.deepEqual(engine(), [], "choosing a file does not start the engine");
    assert.ok(!local.some((u) => /\/vendor\/pdfjs\//.test(u)), "no pdf.js either");
  } },
  { name: "refused before the engine starts, nothing added: a fake PNG, a GIF, a blank-named text file, a bad page range, a 21-page PDF without a range, a range past the end", async run({ page, assert }) {
    const cases = [
      [{ name: "fake.png", mimeType: "image/png", buffer: Buffer.from("not a picture at all") }, "", /reads a scanned PDF or a PNG, JPEG or WebP/],
      [{ name: "anim.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a\u0001\u0000\u0001\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000;") }, "", /reads a scanned PDF or a PNG, JPEG or WebP/],
      [{ name: "scan.pdf", mimeType: "application/pdf", buffer: SCAN }, "two", /Type the pages as a number or a range/],
      [{ name: "scan.pdf", mimeType: "application/pdf", buffer: SCAN }, "3-1", /not end before it starts/],
      [{ name: "scan.pdf", mimeType: "application/pdf", buffer: SCAN }, "1-25", /at most 20 pages/],
      [{ name: "long.pdf", mimeType: "application/pdf", buffer: makeBlankPdf(21) }, "", /at most 20 pages/],
      [{ name: "scan.pdf", mimeType: "application/pdf", buffer: SCAN }, "2-9", /This PDF has 3 pages/],
    ];
    for (const [file, pages, re] of cases) {
      // clear the old message first: the previous case left a refusal in the status line, and without this the wait below could match that stale text before the new press has changed it
      await page.evaluate(() => { const s = document.getElementById("bible-status"); s.textContent = ""; s.removeAttribute("data-ok"); });
      await press(page, file, pages); await idle(page);
      await page.waitForFunction((src) => new RegExp(src).test(document.getElementById("bible-status").textContent), re.source, { timeout: 30000 }).catch(async () => { throw new Error(file.name + " (" + pages + ") -> status: " + (await text(page, "#bible-status"))); });
      assert.equal(await page.getAttribute("#bible-status", "data-ok"), "false", file.name + pages);
      assert.equal(await ds(page, "references"), "0", file.name + " added nothing");
    }
    assert.deepEqual(engine(), [], "none of these started the engine");
  } },
  { name: "a file over 10 MB is refused when chosen, before anything is read", async run({ page, assert }) {
    await page.setInputFiles("#bible-ocr-file", { name: "huge.png", mimeType: "image/png", buffer: Buffer.alloc(10000001, 1) });
    assert.match(await text(page, "#bible-status"), /too big for text recognition \(over 10 MB\)/);
    assert.equal(await page.isDisabled("#bible-ocr-run"), true);
    assert.deepEqual(engine(), []);
  } },
  { name: "press the button with a PNG: exactly the four vendored engine files load from this site, the text becomes an ordinary text reference named (OCR), accuracy held to a floor", async run({ page, assert }) {
    const t0 = Date.now();
    await press(page, { name: "page.png", mimeType: "image/png", buffer: PNG }); await done(page, 1);
    console.log(`     PNG read in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    assert.deepEqual(engine(), ENGINE_FILES);
    assert.match(await text(page, "#bible-status"), /Attached page\.png \(OCR\)\. Not saved yet\. OCR can make mistakes/);
    await page.locator("#bible-ref-r1 summary").click();
    const got = await text(page, "#bible-ref-r1 pre"); const acc = accuracy(got, PNG_LINES.join(" ")); accuracies.png = acc;
    console.log(`     PNG accuracy ${(acc * 100).toFixed(1)}%: ${JSON.stringify(norm(got))}`);
    assert.ok(acc >= FLOOR, `PNG accuracy ${acc}`);
    assert.match(await text(page, "#bible-ref-r1"), /text, \d+ characters/);
    assert.equal(await ds(page, "dirty"), "true"); assert.equal(await page.isEnabled("#undo"), false);
  } },
  { name: "a WebP picture is read too (a second run starts a fresh engine and ends it)", async run({ page, assert }) {
    await press(page, { name: "photo.webp", mimeType: "image/webp", buffer: WEBP }); await done(page, 2);
    assert.match(await text(page, "#bible-status"), /Attached photo\.webp \(OCR\)/);
    await page.locator("#bible-ref-r2 summary").click();
    const got = await text(page, "#bible-ref-r2 pre"); const acc = accuracy(got, WEBP_LINES.join(" ")); accuracies.webp = acc;
    console.log(`     WebP accuracy ${(acc * 100).toFixed(1)}%: ${JSON.stringify(norm(got))}`);
    assert.ok(acc >= FLOOR, `WebP accuracy ${acc}`);
    assert.deepEqual(engine(), ENGINE_FILES);
  } },
  { name: "a scanned PDF (no text layer): pages 2-3 are read, page 1 is not; the plain PDF reader still says it has no selectable text and points to OCR", async run({ page, assert }) {
    await page.setInputFiles("#bible-ref-file", { name: "scan.pdf", mimeType: "application/pdf", buffer: SCAN });
    await page.waitForFunction(() => /no selectable text/.test(document.getElementById("bible-status").textContent), null, { timeout: 60000 });
    assert.match(await text(page, "#bible-status"), /use "Read text from picture \(OCR\)"/);
    assert.equal(await ds(page, "references"), "2");
    const t0 = Date.now();
    await press(page, { name: "scan.pdf", mimeType: "application/pdf", buffer: SCAN }, "2-3"); await done(page, 3);
    console.log(`     2 scanned pages read in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    assert.match(await text(page, "#bible-status"), /Attached scan\.pdf \(OCR p2-3\)/);
    await page.locator("#bible-ref-r3 summary").click();
    const got = await text(page, "#bible-ref-r3 pre"); const acc = accuracy(got, [...PAGES[1], ...PAGES[2]].join(" ")); accuracies.pdf = acc;
    console.log(`     PDF pages 2-3 accuracy ${(acc * 100).toFixed(1)}%: ${JSON.stringify(norm(got))}`);
    assert.ok(acc >= FLOOR, `PDF accuracy ${acc}`);
    assert.ok(!/scanned report/.test(got), "page 1 was not read");
  } },
  { name: "a rougher photo (small type, turned, blurred, noisy, JPEG quality 0.5) is read with a lower floor; the accuracy is printed", async run({ page, assert }) {
    await press(page, { name: "rough.jpg", mimeType: "image/jpeg", buffer: ROUGH }); await done(page, 4);
    assert.match(await text(page, "#bible-status"), /Attached rough\.jpg \(OCR\)/);
    await page.locator("#bible-ref-r4 summary").click();
    const got = await text(page, "#bible-ref-r4 pre"); const acc = accuracy(got, ROUGH_LINES.join(" ")); accuracies.rough = acc;
    console.log(`     rough JPEG accuracy ${(acc * 100).toFixed(1)}%: ${JSON.stringify(norm(got))}`);
    assert.ok(acc >= 0.9, `rough JPEG accuracy ${acc}`);
  } },
  { name: "a blank picture gives a plain 'no text' message and adds nothing", async run({ page, assert }) {
    await press(page, { name: "blank.png", mimeType: "image/png", buffer: BLANK_PNG }); await idle(page);
    await page.waitForFunction(() => /No text could be read from blank\.png/.test(document.getElementById("bible-status").textContent), null, { timeout: 60000 });
    assert.equal(await page.getAttribute("#bible-status", "data-ok"), "false");
    assert.equal(await ds(page, "references"), "4");
    assert.ok(await page.isEnabled("#bible-ocr-file") && await page.isEnabled("#bible-ref-file"), "inputs usable again");
  } },
  { name: "Save Bible: one undo step; Undo removes all four, Redo brings them back; Save to this browser, reload, Load: the OCR text is still there and passes the load checks", async run({ page, assert }) {
    await page.click("#bible-save");
    assert.equal(await ds(page, "dirty"), "false"); assert.equal(await ds(page, "references"), "4");
    await page.click("#undo");
    await page.waitForFunction(() => document.getElementById("bible-panel").dataset.references === "0");
    await page.click("#redo");
    await page.waitForFunction(() => document.getElementById("bible-panel").dataset.references === "4");
    await page.click("#save");
    await page.reload({ waitUntil: "load" });
    await page.click("#load");
    await page.waitForFunction(() => document.getElementById("bible-panel").dataset.references === "4");
    await page.locator("#bible-ref-r1 summary").click();
    assert.match(await text(page, "#bible-ref-r1 pre"), /red coat/);
    assert.match(await text(page, "#bible-ref-r1"), /page\.png \(OCR\)/);
  } },
  { name: "after the reload nothing from the engine loads again by itself; every request stayed on the local server; accuracy summary", async run({ page, assert }) {
    const before = local.length;
    await page.waitForTimeout(500);
    assert.equal(local.length, before);
    assert.deepEqual(outside, []);
    assert.ok(local.every((u) => /^(http:\/\/127\.0\.0\.1:\d+\/|data:|blob:)/.test(u)), local.filter((u) => !/^(http:\/\/127\.0\.0\.1:\d+\/|data:|blob:)/.test(u)).join(", "));
    assert.ok(!local.some((u) => /jsdelivr|unpkg|cdn/i.test(u)));
    console.log("     accuracy:", JSON.stringify(Object.fromEntries(Object.entries(accuracies).map(([k, v]) => [k, +(v * 100).toFixed(1)]))));
  } },
  { name: "the 120 second limit (clock moved forward): the run is stopped with a plain message, adds nothing, the inputs work again and the late engine messages do not overwrite the answer", async run({ page, assert }) {
    await page.clock.install();
    await press(page, { name: "slow.png", mimeType: "image/png", buffer: PNG });
    await page.waitForFunction(() => /Starting the text recognition engine|Reading the picture/.test(document.getElementById("bible-status").textContent), null, { timeout: 30000 });
    await page.clock.fastForward(125000);
    await page.waitForFunction(() => /took longer than 120 seconds/.test(document.getElementById("bible-status").textContent), null, { timeout: 30000 });
    await page.clock.runFor(5000); await new Promise((r) => setTimeout(r, 4000));
    assert.match(await text(page, "#bible-status"), /Reading the text took longer than 120 seconds, so it was stopped\. Try fewer pages or a smaller picture\./);
    assert.equal(await page.getAttribute("#bible-status", "data-ok"), "false");
    assert.equal(await ds(page, "ocr"), "idle"); assert.equal(await ds(page, "references"), "4");
    assert.ok(await page.isEnabled("#bible-ocr-file") && await page.isEnabled("#bible-ref-file"), "inputs usable again");
  } },
];

const r = await runPage(steps, { beforeGoto, screenshot: "bible-ocr.png", timeout: 120000 });
process.exit(r.ok ? 0 : 1);
