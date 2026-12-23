// e2e for PDF and Word (.docx) Bible references (headless Chrome, software GL, no network). Proves: a small generated PDF and a small generated docx are attached, their TEXT
// is read in the page (pdf.js in a same-origin worker, mammoth), kept as ordinary text references, saved as ONE undo step and survive Save + reload + Load; the two libraries are
// requested only after such a file is chosen (never at page start, never for a text file); a scanned-style PDF with no text, a broken PDF, a PDF over the text cap, a password-flagged
// docx, a text file renamed .pdf and an old .doc are refused in plain words and change nothing; and neither the files nor the libraries made any request outside the local server.
import zlib from "node:zlib";
import { runPage } from "./page.mjs";

const outside = [], local = [];
const beforeGoto = async (page, srv) => {
  page.context().on("request", (r) => local.push(r.url()));
  await page.route("**/*", async (route) => { const u = route.request().url(); if (u.startsWith(srv.url) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue(); outside.push(u); return route.abort(); });
};
const text = (page, sel) => page.locator(sel).innerText();
const ds = (page, key) => page.getAttribute("#bible-panel", `data-${key}`);
const attach = (page, file) => page.setInputFiles("#bible-ref-file", file);
const libs = () => local.filter((u) => /\/vendor\/(pdfjs|mammoth)\//.test(u)).map((u) => u.replace(/^.*\/vendor\//, ""));

// ---- fixtures, built here: no file is checked in ----
function makePdf(lines) {   // Helvetica, 45 text lines per page (text outside the page is not read by pdf.js), one empty page when there are no lines; correct xref table
  const esc = (s) => s.replace(/[\\()]/g, "\\$&");
  const pages = []; for (let i = 0; i < Math.max(lines.length, 1); i += 45) pages.push(lines.slice(i, i + 45));
  const n = pages.length, objs = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + 2 * i} 0 R`).join(" ")}] /Count ${n} >>`];
  pages.forEach((pl, i) => {
    const stream = pl.length ? `BT /F1 12 Tf 14 TL 50 740 Td ${pl.map((l) => `(${esc(l)}) Tj T*`).join(" ")} ET` : "";
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${4 + 2 * i} 0 R /Resources << /Font << /F1 ${3 + 2 * n} 0 R >> >> >>`, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  let out = "%PDF-1.4\n"; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
function makeZip(parts, { encrypted = false } = {}) {   // parts: [name, string]; deflated, with real CRCs
  const chunks = [], cd = []; let off = 0;
  for (const [name, content] of parts) {
    const nb = Buffer.from(name), raw = Buffer.from(content), data = zlib.deflateRawSync(raw), crc = zlib.crc32(raw);
    const flags = encrypted ? 1 : 0;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(flags, 6); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nb.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(flags, 8); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nb.length, 28); c.writeUInt32LE(off, 42);
    cd.push(Buffer.concat([c, nb])); chunks.push(lh, nb, data); off += lh.length + nb.length + data.length;
  }
  const dir = Buffer.concat(cd), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(parts.length, 8); e.writeUInt16LE(parts.length, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...chunks, dir, e]);
}
const makeDocx = (paragraphs, opts) => makeZip([
  ["[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
  ["_rels/.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
  ["word/document.xml", `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join("")}</w:body></w:document>`],
], opts);

const PDF = makePdf(["Reference sheet", "The hero wears a red coat.", "Rain at night, neon signs."]);
const DOCX = makeDocx(["Character notes", "Mara is a courier who never sleeps."]);

const steps = [
  { name: "at page start and after a plain text file, neither pdf.js nor mammoth is requested; the file input now accepts .pdf and .docx but still no svg or .doc", async run({ page, assert }) {
    await page.waitForSelector("#bible-ref-file", { state: "attached" });
    const accept = await page.getAttribute("#bible-ref-file", "accept");
    assert.match(accept, /\.pdf/); assert.match(accept, /\.docx/); assert.ok(!/svg|\.doc,|\.doc$/.test(accept), accept);
    assert.deepEqual(libs(), [], "nothing loaded at page start");
    await attach(page, { name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("plain note") });
    await page.waitForFunction(() => document.getElementById("bible-panel").dataset.references === "1");
    assert.deepEqual(libs(), [], "a text file loads no document library");
  } },
  { name: "attach a PDF: pdf.js and its worker load now, the text is listed as a text reference, nothing saved yet", async run({ page, assert }) {
    await attach(page, { name: "sheet.pdf", mimeType: "application/pdf", buffer: PDF });
    await page.waitForFunction(() => document.getElementById("bible-panel").dataset.references === "2", null, { timeout: 60000 });
    assert.match(await text(page, "#bible-status"), /Attached sheet\.pdf\. Not saved yet/);
    await page.locator("#bible-ref-r2 summary").click();
    const t = await text(page, "#bible-ref-r2 pre");
    assert.match(t, /Reference sheet/); assert.match(t, /The hero wears a red coat\./); assert.match(t, /Rain at night, neon signs\./);
    assert.match(await text(page, "#bible-ref-r2"), /text, \d+ characters/);
    assert.deepEqual(libs().sort(), ["pdfjs/pdf.min.mjs", "pdfjs/pdf.worker.min.mjs"], "only pdf.js and its worker, from our own folder");
    assert.equal(await ds(page, "dirty"), "true"); assert.equal(await page.isEnabled("#undo"), false);
  } },
  { name: "attach a Word file: mammoth loads now, its text is listed", async run({ page, assert }) {
    await attach(page, { name: "cast.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: DOCX });
    await page.waitForFunction(() => document.getElementById("bible-panel").dataset.references === "3", null, { timeout: 60000 });
    assert.match(await text(page, "#bible-status"), /Attached cast\.docx\. Not saved yet/);
    await page.locator("#bible-ref-r3 summary").click();
    const t = await text(page, "#bible-ref-r3 pre");
    assert.match(t, /Character notes/); assert.match(t, /Mara is a courier who never sleeps\./);
    assert.ok(libs().includes("mammoth/mammoth.browser.min.js"));
  } },
  { name: "refused with a plain message and nothing added: a PDF with no text, a broken PDF, a PDF over the text cap, a password-flagged docx, a docx that is not a zip, a text file renamed .pdf, an old .doc", async run({ page, assert }) {
    const huge = makePdf(Array.from({ length: 1200 }, (_, i) => `Line ${i} ` + "x".repeat(95)));
    const cases = [
      [{ name: "scan.pdf", mimeType: "application/pdf", buffer: makePdf([]) }, /no selectable text/],
      [{ name: "broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 this is not a pdf at all") }, /could not be read as a PDF/],
      [{ name: "huge.pdf", mimeType: "application/pdf", buffer: huge }, /too much text/],
      [{ name: "locked.docx", mimeType: "application/octet-stream", buffer: makeDocx(["secret"], { encrypted: true }) }, /password-protected/],
      [{ name: "fake.docx", mimeType: "application/octet-stream", buffer: Buffer.from("PK\u0003\u0004 not really a zip file") }, /not a valid Word/],
      [{ name: "text.pdf", mimeType: "application/pdf", buffer: Buffer.from("just some words") }, /not a real PDF/],
      [{ name: "old.doc", mimeType: "application/msword", buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) }, /\.doc\) files are not supported/],
    ];
    for (const [file, re] of cases) {
      await attach(page, file);
      await page.waitForFunction((src) => new RegExp(src).test(document.getElementById("bible-status").textContent), re.source, { timeout: 15000 }).catch(async (e) => { throw new Error(file.name + " -> status: " + (await text(page, "#bible-status")) + " / refs " + (await page.locator("#bible-references .note").allInnerTexts()).join("|")); });
      assert.match(await text(page, "#bible-status"), re, file.name);
      assert.equal(await page.getAttribute("#bible-status", "data-ok"), "false", file.name);
      assert.equal(await ds(page, "references"), "3", file.name + " added nothing: " + (await text(page, "#bible-references")).slice(-200));
      assert.ok(await page.isEnabled("#bible-ref-file"), "the input is usable again after " + file.name);
    }
    assert.ok(!/at .*\.mjs|Exception|Error:/.test(await text(page, "#bible-status")), "no library error text is shown");
  } },
  { name: "Save Bible: one undo step; Undo removes all three, Redo brings them back; Save to this browser, reload, Load: the extracted text is still there", async run({ page, assert }) {
    await page.click("#bible-save");
    assert.equal(await ds(page, "dirty"), "false"); assert.equal(await ds(page, "references"), "3");
    await page.click("#undo");
    await page.waitForFunction(() => document.getElementById("bible-panel").dataset.references === "0");
    await page.click("#redo");
    await page.waitForFunction(() => document.getElementById("bible-panel").dataset.references === "3");
    await page.click("#save");
    await page.reload({ waitUntil: "load" });
    await page.click("#load");
    await page.waitForFunction(() => document.getElementById("bible-panel").dataset.references === "3");
    await page.locator("#bible-ref-r2 summary").click();
    assert.match(await text(page, "#bible-ref-r2 pre"), /The hero wears a red coat\./);
    await page.locator("#bible-ref-r3 summary").click();
    assert.match(await text(page, "#bible-ref-r3 pre"), /Mara is a courier/);
  } },
  { name: "every request stayed on the local server: the page, pdf.js, its worker and mammoth made none outside", async run({ assert }) {
    assert.deepEqual(outside, []);
    assert.ok(local.every((u) => /^(http:\/\/127\.0\.0\.1:\d+\/|data:|blob:)/.test(u)), local.filter((u) => !/^(http:\/\/127\.0\.0\.1:\d+\/|data:|blob:)/.test(u)).join(", "));
  } },
];

const r = await runPage(steps, { beforeGoto, screenshot: "bible-docs.png", timeout: 60000 });
process.exit(r.ok ? 0 : 1);
