// Optional text recognition (OCR) for Bible references: reads the text of a scanned PDF page range or of a PNG, JPEG or WebP picture, inside this page.
// Nothing is uploaded and no request leaves the site: the engine is our own pinned copy of tesseract.js (Apache-2.0) with its WebAssembly core and English language file (and, only when the person picks Simplified Chinese, one more), all under site/vendor/tesseract (see policy/vendor.json), loaded by constant same-origin paths and ONLY when the person presses
// "Read text from picture (OCR)", never at page start. Every path is set explicitly (worker, core, language folder) and the engine's own cache is off, so it
// has nothing to look up elsewhere. PDF pages are drawn by docread.js (pdf.js) and passed in as renderPages.
// What goes in and what comes out is checked by readOcrReference in ./src/bibleref.mjs: the same caps as a text file, 20 pages, 10 MB, 120 seconds.
import { OCR_TIMEOUT_MS, MAX_OCR_PIXELS, MAX_REF_TEXT_BYTES } from './src/bibleref.mjs';

const TESSERACT = '../vendor/tesseract/tesseract.esm.min.js';
const FOLDER = new URL('../vendor/tesseract/', import.meta.url).href;
const WORKER = FOLDER + 'worker.min.js';
const CORE = FOLDER + 'tesseract-core-simd-lstm.wasm.js';
// English is the default. Simplified Chinese reads with the Chinese file AND the English file together (Chinese pages often hold Latin letters and digits);
// the Chinese file is fetched only when that language is picked. Same-origin, vendored, never anything else.
const LANGS = { eng: 'eng', chi_sim: 'chi_sim+eng' };
const MAX_SIDE = 4000;   // a bigger picture is shrunk to this on its longest side before reading
const fail = (code) => Object.assign(new Error(code), { code });

// Draws a PNG, JPEG or WebP onto a white canvas (so a transparent background reads as paper), shrunk when very large. The header size was already checked by readOcrReference.
async function imageCanvas(bytes) {
  const mime = bytes[0] === 0x89 ? 'image/png' : bytes[0] === 0xff ? 'image/jpeg' : 'image/webp';
  let bmp;
  try { bmp = await createImageBitmap(new Blob([bytes], { type: mime })); } catch { throw fail('corrupt'); }
  try {
    if (bmp.width * bmp.height > MAX_OCR_PIXELS) throw fail('image_too_big');
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * k)); canvas.height = Math.max(1, Math.round(bmp.height * k));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally { bmp.close?.(); }
}
const canvasBlob = (canvas) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(fail('corrupt'))), 'image/png'));

// recognizeText(kind, bytes, { range: { from, to } | null }, { renderPages, onProgress }) for readOcrReference.
// renderPages(bytes, rangeText, onPage, stopped) is renderPdfPages from ./docread.js. onProgress(message) gets short plain-words progress.
export async function recognizeText(kind, bytes, { range, lang = 'eng' } = {}, { renderPages, onProgress: progress = () => {} } = {}) {
  if (!Object.hasOwn(LANGS, lang)) throw fail('engine');
  let worker = null, timedOut = false, finished = false, timer;
  const onProgress = (m) => { if (!finished && !timedOut) progress(m); };   // a late message must never overwrite the final answer
  let rejectEngine;
  const engineFailed = new Promise((_, reject) => { rejectEngine = reject; });
  engineFailed.catch(() => {});
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => { timedOut = true; try { worker?.terminate(); } catch { /* gone */ } reject(fail('timeout')); }, OCR_TIMEOUT_MS); });
  deadline.catch(() => {});
  const body = async () => {
    // The engine starts at the first page or picture to read, so a bad page range is refused before anything is loaded.
    const start = async () => {
      if (timedOut) throw fail('timeout');
      if (worker) return worker;
      onProgress('Starting the text recognition engine (loaded from this site only)...');
      let Tesseract;
      try { Tesseract = (await import(TESSERACT)).default; } catch { throw fail('engine'); }
      try {
        worker = await Tesseract.createWorker(LANGS[lang], 1, {
          workerPath: WORKER, corePath: CORE, langPath: FOLDER, workerBlobURL: false, cacheMethod: 'none', gzip: false,
          errorHandler: () => rejectEngine(fail('engine')),   // without this the engine throws inside the page
          logger: () => {},
        }, {});
      } catch { throw fail('engine'); }
      if (timedOut) { try { worker.terminate(); } catch { /* gone */ } throw fail('timeout'); }   // the deadline passed while it started: do not leave it running
      return worker;
    };
    const read = async (canvas) => {
      const blob = await canvasBlob(canvas);
      const { data } = await (await start()).recognize(blob);
      return typeof data?.text === 'string' ? data.text : '';
    };
    if (kind === 'image') {
      onProgress('Reading the picture...');
      return { text: await read(await imageCanvas(bytes)) };
    }
    if (typeof renderPages !== 'function') throw fail('engine');
    const parts = []; let length = 0, overLimit = false;
    const rangeText = !range || range.to === null ? '' : range.from === range.to ? String(range.from) : `${range.from}-${range.to}`;
    const done = await renderPages(bytes, rangeText, async (canvas, n) => {
      if (overLimit) return true;
      onProgress(`Reading page ${n}...`);
      const t = await read(canvas);
      parts.push(t); length += t.length;
      if (length > MAX_REF_TEXT_BYTES * 2) { overLimit = true; return true; }   // far over the cap: stop reading
    }, () => timedOut);
    return overLimit ? { text: '', from: done.from, to: done.to, overLimit: true } : { text: parts.join('\n\n'), from: done.from, to: done.to };
  };
  try { return await Promise.race([body(), deadline, engineFailed]); }
  finally { finished = true; clearTimeout(timer); try { worker?.terminate(); } catch { /* already gone */ } }
}
