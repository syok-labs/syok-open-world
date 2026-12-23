// Reads the TEXT of a PDF or a Word (.docx) file chosen for a Bible reference, inside this page. Nothing is uploaded and no request is made:
// the two libraries are our own pinned copies (site/vendor/pdfjs = pdf.js, Apache-2.0; site/vendor/mammoth = mammoth, BSD-2-Clause), loaded by a constant
// relative path and ONLY when such a file is chosen, never at page start. Pictures, scanned pages (no OCR) and layout are not read: plain text only.
// Result is checked again by readDocumentReference in ./src/bibleref.mjs, which holds it to the same caps as a text file.
import { MAX_REF_TEXT_BYTES, MAX_DOC_PAGES, parsePageRange } from './src/bibleref.mjs';

const PDFJS = '../vendor/pdfjs/pdf.min.mjs';
const PDFJS_WORKER = '../vendor/pdfjs/pdf.worker.min.mjs';
const MAMMOTH = '../vendor/mammoth/mammoth.browser.min.js';
const TIMEOUT_MS = 60000;
const fail = (code) => Object.assign(new Error(code), { code });

async function loadPdfjs() {
  const pdfjs = await import(PDFJS);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(PDFJS_WORKER, import.meta.url).href;
  return pdfjs;
}
const openPdf = (pdfjs, bytes) => pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, enableXfa: false, useSystemFonts: false, disableFontFace: true, useWorkerFetch: false, verbosity: 0 });

async function pdfText(bytes) {
  const pdfjs = await loadPdfjs();
  const task = openPdf(pdfjs, bytes);
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; task.destroy().catch(() => {}); }, TIMEOUT_MS);
  try {
    let pdf;
    try { pdf = await task.promise; } catch (e) { throw fail(timedOut ? 'timeout' : e?.name === 'PasswordException' ? 'password' : 'corrupt'); }
    if (pdf.numPages > MAX_DOC_PAGES) throw fail('too_many_pages');
    const parts = []; let length = 0;
    for (let n = 1; n <= pdf.numPages; n++) {
      if (timedOut) throw fail('timeout');
      let content;
      try { content = await (await pdf.getPage(n)).getTextContent(); } catch { throw fail(timedOut ? 'timeout' : 'corrupt'); }
      let page = '';
      for (const it of content.items) if (typeof it.str === 'string') page += it.str + (it.hasEOL ? '\n' : '');
      parts.push(page); length += page.length;
      if (length > MAX_REF_TEXT_BYTES * 2) return { text: '', pages: pdf.numPages, overLimit: true };   // far over the cap: stop reading
    }
    return { text: parts.join('\n\n'), pages: pdf.numPages };
  } finally { clearTimeout(timer); try { await task.destroy(); } catch { /* already gone */ } }
}

async function docxText(bytes) {
  await import(MAMMOTH);   // a classic script bundle: it sets globalThis.mammoth
  const mammoth = globalThis.mammoth;
  if (!mammoth || typeof mammoth.extractRawText !== 'function') throw fail('corrupt');
  try {
    const out = await mammoth.extractRawText({ arrayBuffer: bytes.slice().buffer });
    return { text: typeof out?.value === 'string' ? out.value : '' };
  } catch { throw fail('corrupt'); }
}

// extract(format, bytes) for readDocumentReference: format is 'pdf' or 'docx'.
export async function extractDocument(format, bytes) {
  if (format === 'pdf') return pdfText(bytes);
  if (format === 'docx') return docxText(bytes);
  throw fail('unsupported');
}

// For OCR of a scanned PDF: draws the pages of a typed page range ('' = all, '3', '2-5'; at most 20) one at a time onto a white canvas and hands each to
// onPage(canvas, pageNumber) (it may return true to stop early). Nothing is kept: the canvas is emptied after every page. stopped() is checked between pages (the OCR deadline).
// Resolves { pages: the PDF's page count, from, to }. Rejects with code 'range' (message says why), 'password', 'timeout' or 'corrupt'.
export async function renderPdfPages(bytes, rangeText, onPage, stopped = () => false) {
  const pdfjs = await loadPdfjs();
  const task = openPdf(pdfjs, bytes);
  try {
    let pdf;
    try { pdf = await task.promise; } catch (e) { throw fail(e?.name === 'PasswordException' ? 'password' : 'corrupt'); }
    const r = parsePageRange(rangeText, pdf.numPages);
    if (!r.ok) throw Object.assign(new Error(r.message), { code: 'range' });
    for (let n = r.from; n <= r.to; n++) {
      if (stopped()) throw fail('timeout');
      let page;
      try { page = await pdf.getPage(n); } catch { throw fail('corrupt'); }
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(4, Math.max(1, 2200 / base.width), Math.sqrt(16000000 / (base.width * base.height)));   // about 2200 pixels wide, never over 16 million pixels
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width)); canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      try { await page.render({ canvasContext: ctx, canvas, viewport }).promise; } catch { throw fail('corrupt'); }
      let stop = false;
      try { stop = (await onPage(canvas, n)) === true; } finally { canvas.width = 0; canvas.height = 0; page.cleanup(); }
      if (stop) break;
    }
    return { pages: pdf.numPages, from: r.from, to: r.to };
  } finally { try { await task.destroy(); } catch { /* already gone */ } }
}
