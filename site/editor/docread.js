// Reads the TEXT of a PDF or a Word (.docx) file chosen for a Bible reference, inside this page. Nothing is uploaded and no request is made:
// the two libraries are our own pinned copies (site/vendor/pdfjs = pdf.js, Apache-2.0; site/vendor/mammoth = mammoth, BSD-2-Clause), loaded by a constant
// relative path and ONLY when such a file is chosen, never at page start. Pictures, scanned pages (no OCR) and layout are not read: plain text only.
// Result is checked again by readDocumentReference in ./src/bibleref.mjs, which holds it to the same caps as a text file.
import { MAX_REF_TEXT_BYTES, MAX_DOC_PAGES } from './src/bibleref.mjs';

const PDFJS = '../vendor/pdfjs/pdf.min.mjs';
const PDFJS_WORKER = '../vendor/pdfjs/pdf.worker.min.mjs';
const MAMMOTH = '../vendor/mammoth/mammoth.browser.min.js';
const TIMEOUT_MS = 60000;
const fail = (code) => Object.assign(new Error(code), { code });

async function pdfText(bytes) {
  const pdfjs = await import(PDFJS);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(PDFJS_WORKER, import.meta.url).href;
  const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, enableXfa: false, useSystemFonts: false, disableFontFace: true, useWorkerFetch: false, verbosity: 0 });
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
