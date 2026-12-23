// Reference attachments for the project Bible: a plain text, Markdown or Fountain file, a PDF or Word (.docx) file (only its TEXT is kept), or a small image, kept as reference notes in the world file.
// Pure module: no DOM, no network, no third-party code. Nothing is uploaded: the page reads the chosen file in memory and hands its bytes to readReference
// (text, images) or readDocumentReference (PDF, .docx: the page passes in an extractor built on the vendored pdf.js and mammoth; this module only checks what comes back).
// Everything is size-capped and checked again whenever a world is loaded (checkBible calls checkReferences), so a hand-edited file cannot smuggle anything in.
// Text is kept as plain text (control characters removed). An image is kept as base64 only when its first bytes really are PNG, JPEG, GIF or WebP; SVG is refused (it can carry script).
export const MAX_REFERENCES = 10;
export const MAX_REF_NAME = 60;
export const MAX_REF_TEXT_BYTES = 100000;   // a text file larger than this is refused, not cut
export const MAX_REF_IMAGE_BYTES = 150000;  // an image file larger than this is refused
export const MAX_REF_FILE = Math.max(MAX_REF_TEXT_BYTES, MAX_REF_IMAGE_BYTES);   // the page refuses any chosen file bigger than this before reading it
export const MAX_REF_TOTAL = 600000;        // characters of text plus base64 across all references of one Bible
export const REF_TEXT_EXTENSIONS = Object.freeze(['txt', 'md', 'markdown', 'fountain', 'text']);
export const REF_IMAGE_MIMES = Object.freeze(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
export const REF_DOC_EXTENSIONS = Object.freeze(['pdf', 'docx']);
export const MAX_REF_DOC_BYTES = 10000000;  // a PDF or .docx chosen for text extraction may be this big (the kept text is still capped at MAX_REF_TEXT_BYTES characters)
export const MAX_DOC_PAGES = 300;           // a PDF with more pages is refused
export const MAX_DOCX_UNZIPPED = 100000000; // a .docx whose parts add up to more than this once unzipped is refused (zip bomb guard)
export const MAX_DOCX_PART = 30000000;      // ... or whose main document part alone is bigger than this
export const MAX_DOCX_ENTRIES = 5000;
export const MAX_OCR_PAGES = 20;            // OCR (text recognition) reads at most this many PDF pages in one go
export const MAX_OCR_BYTES = 10000000;      // ... from a file of at most this size (a PDF, or a PNG, JPEG or WebP picture)
export const MAX_OCR_PIXELS = 50000000;     // a picture with more pixels than this (width x height, read from its header) is refused before it is decoded
export const OCR_TIMEOUT_MS = 120000;       // one OCR action is stopped after this long
export const OCR_ACCEPT = '.pdf,image/png,image/jpeg,image/webp';
export const REF_ACCEPT = '.txt,.md,.markdown,.fountain,.text,.pdf,.docx,image/png,image/jpeg,image/gif,image/webp';

const ID = /^[A-Za-z0-9_-]{1,40}$/;
const NAME_BAD = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2028\u2029\u2066-\u2069\ufeff]/;
const TEXT_BAD = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2028\u2029\u2066-\u2069\ufeff]/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

const cleanName = (s, max = MAX_REF_NAME) => {
  const base = typeof s === 'string' ? s.split(/[\\/]/).pop() : '';
  return base.replace(new RegExp(NAME_BAD.source, 'g'), '').replace(/\s{2,}/g, ' ').trim().slice(0, max);
};
const cleanText = (s) => s.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(new RegExp(TEXT_BAD.source, 'g'), '').replace(/\n{3,}/g, '\n\n').trim();

// What the first bytes say the file is: 'image/png' and so on, or '' when they match none of the four.
export function sniffImage(b) {
  if (!b || b.length < 12) return '';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) return 'image/gif';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return '';
}
export function bytesToBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function base64ToBytes(text) {
  try { const s = atob(text); const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; } catch { return null; }
}
const extOf = (name) => (/\.([A-Za-z0-9]+)$/.exec(cleanName(name, 1000))?.[1] ?? '').toLowerCase();
const toBytes = (b) => (b instanceof ArrayBuffer ? new Uint8Array(b) : b);

// 'pdf' or 'docx' when the file name ends so AND the first bytes agree (%PDF- or a zip header); otherwise ''.
export function documentKind(input) {
  const bytes = toBytes(input?.bytes);
  if (!(bytes instanceof Uint8Array) || bytes.length < 5) return '';
  const ext = extOf(input?.name);
  if (ext === 'pdf' && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) return 'pdf';
  if (ext === 'docx' && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return 'docx';
  return '';
}
// The biggest file the page reads for this file name, so it can refuse before reading.
export const refFileLimit = (name) => (REF_DOC_EXTENSIONS.includes(extOf(name)) ? MAX_REF_DOC_BYTES : MAX_REF_FILE);

// Looks at the zip directory of a .docx WITHOUT unzipping anything. Returns an error text or null.
// Refuses: no end-of-directory record, zip64, encrypted parts, too many parts, parts that unzip to more than the caps, no word/document.xml, odd part names.
export function checkDocx(bytes) {
  const bad = 'This is not a valid Word (.docx) file.';
  try {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) return bad;
    const count = dv.getUint16(eocd + 10, true), cdSize = dv.getUint32(eocd + 12, true), cdOffset = dv.getUint32(eocd + 16, true);
    if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) return 'This Word file uses an unsupported zip format.';
    if (count < 1 || count > MAX_DOCX_ENTRIES) return bad;
    if (cdOffset + cdSize > eocd) return bad;
    let p = cdOffset, total = 0, found = false;
    for (let n = 0; n < count; n++) {
      if (p + 46 > bytes.length || dv.getUint32(p, true) !== 0x02014b50) return bad;
      const flags = dv.getUint16(p + 8, true), size = dv.getUint32(p + 24, true), nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
      if (p + 46 + nameLen > bytes.length) return bad;
      if (flags & 1) return 'This Word file is password-protected. Remove the password first.';
      const name = new TextDecoder('utf-8').decode(bytes.subarray(p + 46, p + 46 + nameLen));
      if (name.startsWith('/') || name.includes('..') || name.includes('\\') || name.includes('\u0000')) return bad;
      total += size;
      if (total > MAX_DOCX_UNZIPPED) return 'This Word file is too big once unpacked.';
      if (name === 'word/document.xml') { found = true; if (size > MAX_DOCX_PART) return 'This Word file is too big once unpacked.'; }
      p += 46 + nameLen + extraLen + commentLen;
    }
    return found ? null : bad;
  } catch { return bad; }
}

const weight = (r) => (r.kind === 'text' ? r.text.length : r.data.length);

// Reads a file the person chose. input: { name, type (mime, may be empty), bytes: Uint8Array|ArrayBuffer }.
// Returns { ok: true, ref: { name, kind, text | mime+data } } (no id yet) or { ok: false, message } in plain words. Never throws.
export function readReference(input) {
  try {
    const name = cleanName(input?.name) || 'reference';
    let bytes = input?.bytes;
    if (bytes instanceof ArrayBuffer) bytes = new Uint8Array(bytes);
    if (!(bytes instanceof Uint8Array)) return { ok: false, message: 'Could not read that file.' };
    if (bytes.length === 0) return { ok: false, message: `${name} is empty.` };
    const ext = extOf(input?.name);   // read before the name is shortened
    if (documentKind({ name: input?.name, bytes })) return { ok: false, message: `${name}: PDF and Word files are read by readDocumentReference, not readReference.` };
    const mime = typeof input.type === 'string' ? input.type.toLowerCase() : '';
    const image = sniffImage(bytes);
    if (image) {
      if (bytes.length > MAX_REF_IMAGE_BYTES) return { ok: false, message: `${name} is too big: an image reference can be at most ${Math.round(MAX_REF_IMAGE_BYTES / 1000)} KB. Shrink it first.` };
      return { ok: true, ref: { name, kind: 'image', mime: image, data: bytesToBase64(bytes) } };
    }
    if (REF_DOC_EXTENSIONS.includes(ext)) return { ok: false, message: `${name} is not a real ${ext === 'pdf' ? 'PDF' : 'Word (.docx)'} file.` };   // named like a document but the first bytes disagree
    if (!(REF_TEXT_EXTENSIONS.includes(ext) || mime === 'text/plain' || mime === 'text/markdown' || mime === 'text/x-fountain')) {
      return { ok: false, message: `${name}: only plain text (.txt, .md, .markdown, .fountain), PDF, Word (.docx) and PNG, JPEG, GIF or WebP images can be attached. Older Word (.doc) files are not supported: save as .docx first.` };
    }
    if (bytes.length > MAX_REF_TEXT_BYTES) return { ok: false, message: `${name} is too big: a text reference can be at most ${Math.round(MAX_REF_TEXT_BYTES / 1000)} KB.` };
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return { ok: false, message: `${name} is not plain UTF-8 text.` }; }
    if (text.includes('\u0000')) return { ok: false, message: `${name} looks like a binary file, not text.` };
    text = cleanText(text);
    if (!text) return { ok: false, message: `${name} has no readable text.` };
    return { ok: true, ref: { name, kind: 'text', text } };
  } catch { return { ok: false, message: 'Could not read that file.' }; }
}

// Checks what a PDF or .docx extractor handed back and turns it into a text reference: { ok: true, ref: { name, kind: 'text', text } } or { ok: false, message }.
// input: { name, format: 'pdf' | 'docx', text, pages?, overLimit? }. The text is cleaned exactly like a text file and held to the same cap: refused when longer, never cut. Never throws.
export function acceptExtracted(input) {
  try {
    const name = cleanName(input?.name) || 'reference';
    const label = input?.format === 'pdf' ? 'PDF' : input?.format === 'docx' ? 'Word file' : '';
    if (!label) return { ok: false, message: `${name}: unknown document type.` };
    if (input.pages !== undefined && !(Number.isInteger(input.pages) && input.pages >= 1 && input.pages <= MAX_DOC_PAGES)) return { ok: false, message: `${name} has more than ${MAX_DOC_PAGES} pages.` };
    const tooBig = { ok: false, message: `${name} has too much text: a reference can hold at most ${MAX_REF_TEXT_BYTES} characters of text. Attach a shorter file or a part of it.` };
    if (input.overLimit === true) return tooBig;
    if (typeof input.text !== 'string') return { ok: false, message: `Could not read the text of ${name}.` };
    if (input.text.length > MAX_REF_TEXT_BYTES * 4) return tooBig;
    const text = cleanText(input.text);
    if (!text) return { ok: false, message: input.format === 'pdf' ? `${name} has no selectable text (a scanned PDF is a picture of text: use "Read text from picture (OCR)" to read it).` : `${name} has no readable text.` };
    if (text.length > MAX_REF_TEXT_BYTES) return tooBig;
    return { ok: true, ref: { name, kind: 'text', text } };
  } catch { return { ok: false, message: 'Could not read that file.' }; }
}
const FAILURES = Object.freeze({
  password: (n) => `${n} is password-protected. Remove the password first.`,
  too_many_pages: (n) => `${n} has more than ${MAX_DOC_PAGES} pages.`,
  timeout: (n) => `${n} took too long to read.`,
});
// Reads a PDF or .docx the person chose. input: { name, type, bytes }. extract(format, bytes) is given by the page (the vendored pdf.js / mammoth) and resolves
// { text, pages?, overLimit? }; it may reject with an Error whose .code is 'password', 'too_many_pages', 'timeout' or anything else (said as "could not be read"). Never throws.
export async function readDocumentReference(input, extract) {
  try {
    const name = cleanName(input?.name) || 'reference';
    const bytes = toBytes(input?.bytes);
    if (!(bytes instanceof Uint8Array)) return { ok: false, message: 'Could not read that file.' };
    if (bytes.length === 0) return { ok: false, message: `${name} is empty.` };
    const format = documentKind({ name: input.name, bytes });
    if (!format) return { ok: false, message: `${name} is not a real PDF or Word (.docx) file.` };
    if (bytes.length > MAX_REF_DOC_BYTES) return { ok: false, message: `${name} is too big: a PDF or Word file can be at most ${Math.round(MAX_REF_DOC_BYTES / 1000000)} MB.` };
    if (format === 'docx') { const bad = checkDocx(bytes); if (bad) return { ok: false, message: `${name}: ${bad}` }; }
    if (typeof extract !== 'function') return { ok: false, message: 'Could not read that file.' };
    let out;
    try { out = await extract(format, bytes); } catch (e) {
      const f = FAILURES[e && typeof e === 'object' ? e.code : ''];
      return { ok: false, message: f ? f(name) : `${name} could not be read as a ${format === 'pdf' ? 'PDF' : 'Word (.docx)'} file.` };
    }
    return acceptExtracted({ name: input.name, format, text: out?.text, pages: out?.pages, overLimit: out?.overLimit });
  } catch { return { ok: false, message: 'Could not read that file.' }; }
}

// Returns an error text, or null when the list of references is well formed. checkId(id) may veto an id already used elsewhere in the Bible.
export function checkReferences(list, checkId = () => null) {
  if (!Array.isArray(list) || list.length > MAX_REFERENCES) return `bible references must be a list of at most ${MAX_REFERENCES}`;
  let total = 0;
  const ids = new Set();
  for (const r of list) {
    if (!isObj(r)) return 'a reference is not an object';
    const keys = r.kind === 'image' ? ['id', 'name', 'kind', 'mime', 'data'] : ['id', 'name', 'kind', 'text'];
    const u = Object.keys(r).find((k) => !keys.includes(k)); if (u) return `reference has an unknown field "${u}"`;
    if (typeof r.id !== 'string' || !ID.test(r.id)) return 'reference id must be 1 to 40 letters, digits, - or _';
    if (ids.has(r.id)) return `reference id "${r.id}" is used twice`;
    ids.add(r.id);
    const veto = checkId(r.id); if (veto) return veto;
    if (typeof r.name !== 'string' || !r.name.trim() || r.name.length > MAX_REF_NAME || NAME_BAD.test(r.name)) return `reference "${r.id}" needs a name of at most ${MAX_REF_NAME} characters without control characters`;
    if (r.kind === 'text') {
      if (typeof r.text !== 'string' || !r.text) return `reference "${r.id}": text must be text`;
      if (r.text.length > MAX_REF_TEXT_BYTES) return `reference "${r.id}": text is longer than ${MAX_REF_TEXT_BYTES} characters`;
      if (TEXT_BAD.test(r.text)) return `reference "${r.id}": text has control characters`;
    } else if (r.kind === 'image') {
      if (!REF_IMAGE_MIMES.includes(r.mime)) return `reference "${r.id}": image type must be one of ${REF_IMAGE_MIMES.join(', ')}`;
      if (typeof r.data !== 'string' || r.data.length > Math.ceil(MAX_REF_IMAGE_BYTES / 3) * 4 || r.data.length % 4 !== 0 || !BASE64.test(r.data)) return `reference "${r.id}": image data is not valid base64 or is too big`;
      const bytes = base64ToBytes(r.data);
      if (!bytes || bytes.length > MAX_REF_IMAGE_BYTES) return `reference "${r.id}": image data is not valid or is too big`;
      if (sniffImage(bytes) !== r.mime) return `reference "${r.id}": the image bytes are not a real ${r.mime}`;
    } else return `reference "${r.id}": kind must be "text" or "image"`;
    total += weight(r);
  }
  if (total > MAX_REF_TOTAL) return `bible references are too big together: at most ${MAX_REF_TOTAL} characters`;
  return null;
}

// Keeps only the references that pass checkReferences one by one (and fit the caps in order), giving every kept one a free id. claimId(want) -> a unique id.
export function normalizeReferences(list, claimId) {
  const used = new Set();
  const claim = claimId ?? ((want) => {
    let id = typeof want === 'string' && ID.test(want) && !used.has(want) ? want : null;
    for (let n = 1; !id; n++) if (!used.has(`r${n}`)) id = `r${n}`;
    used.add(id); return id;
  });
  const out = [];
  let total = 0;
  for (const r of Array.isArray(list) ? list : []) {
    if (out.length >= MAX_REFERENCES || !isObj(r)) continue;
    const name = cleanName(r.name);
    if (!name) continue;
    let item;
    if (r.kind === 'text') item = { id: 'x', name, kind: 'text', text: typeof r.text === 'string' ? cleanText(r.text) : '' };
    else if (r.kind === 'image') item = { id: 'x', name, kind: 'image', mime: r.mime, data: r.data };
    else continue;
    if (checkReferences([item])) continue;
    if (total + weight(item) > MAX_REF_TOTAL) continue;
    total += weight(item);
    out.push({ ...item, id: claim(r.id) });
  }
  return out;
}

// Adds a file read by readReference to a list of references. Returns { ok, references, message }; the list is never changed in place.
export function addReference(list, read, claimId) {
  if (!read?.ok) return { ok: false, references: list, message: read?.message ?? 'Could not read that file.' };
  const have = Array.isArray(list) ? list : [];
  if (have.length >= MAX_REFERENCES) return { ok: false, references: have, message: `You can keep at most ${MAX_REFERENCES} references. Remove one first.` };
  if (have.reduce((n, r) => n + weight(r), 0) + weight(read.ref) > MAX_REF_TOTAL) return { ok: false, references: have, message: 'The references would be too big together. Remove one first.' };
  const next = normalizeReferences([...have, read.ref], claimId);
  if (next.length !== have.length + 1) return { ok: false, references: have, message: 'That file could not be added.' };
  return { ok: true, references: next, message: `Attached ${read.ref.name}. Not saved yet.` };
}

// ---- OCR (reading text from a scanned PDF or a picture) ----
// The recogniser itself (site/editor/ocr.js, built on the vendored tesseract.js) lives in the page; this part is pure: it checks what goes in and what comes back,
// and the result is an ordinary text reference with exactly the caps and checks of every other text reference (same cleaning, 100 KB, refused and never cut).

// Width and height in pixels from the header of a PNG, JPEG or WebP, or null when they cannot be read. Reads only the header: nothing is decoded.
export function imageSize(input) {
  const b = toBytes(input);
  if (!(b instanceof Uint8Array)) return null;
  try {
    const kind = sniffImage(b);
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let w = 0, h = 0;
    if (kind === 'image/png') {
      if (b.length < 24 || dv.getUint32(8) !== 13 || dv.getUint32(12) !== 0x49484452) return null;   // the first chunk must be IHDR
      w = dv.getUint32(16); h = dv.getUint32(20);
    } else if (kind === 'image/jpeg') {
      let p = 2;
      while (p + 9 < b.length) {
        if (b[p] !== 0xff) { p++; continue; }
        const m = b[p + 1];
        if (m === 0xff) { p++; continue; }
        if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { p += 2; continue; }
        const len = dv.getUint16(p + 2);
        if (len < 2) return null;
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { h = dv.getUint16(p + 5); w = dv.getUint16(p + 7); break; }
        p += 2 + len;
      }
    } else if (kind === 'image/webp') {
      const tag = String.fromCharCode(b[12], b[13], b[14], b[15]);
      if (tag === 'VP8X' && b.length >= 30) { w = 1 + (b[24] | (b[25] << 8) | (b[26] << 16)); h = 1 + (b[27] | (b[28] << 8) | (b[29] << 16)); }
      else if (tag === 'VP8L' && b.length >= 25 && b[20] === 0x2f) { const v = dv.getUint32(21, true); w = 1 + (v & 0x3fff); h = 1 + ((v >>> 14) & 0x3fff); }
      else if (tag === 'VP8 ' && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) { w = dv.getUint16(26, true) & 0x3fff; h = dv.getUint16(28, true) & 0x3fff; }
    }
    return w > 0 && h > 0 ? { width: w, height: h } : null;
  } catch { return null; }
}

// 'pdf' or 'image' when the first bytes say so (a PDF named .pdf, or a real PNG, JPEG or WebP; GIF is not read by OCR), otherwise ''.
export function ocrKind(input) {
  const bytes = toBytes(input?.bytes);
  if (!(bytes instanceof Uint8Array)) return '';
  if (documentKind({ name: input?.name, bytes }) === 'pdf') return 'pdf';
  const m = sniffImage(bytes);
  return m === 'image/png' || m === 'image/jpeg' || m === 'image/webp' ? 'image' : '';
}

// Page range for a PDF, typed by the person: '' (every page), '3' or '2-5'. numPages (optional) is the real page count of the PDF.
// Returns { ok: true, from, to, count } (to is null for '' while numPages is unknown) or { ok: false, message }. At most MAX_OCR_PAGES pages.
export function parsePageRange(text, numPages) {
  const t = typeof text === 'string' ? text.trim() : '';
  const known = Number.isInteger(numPages) && numPages >= 1;
  let from = 1, to = known ? numPages : null;
  if (t) {
    const m = /^(\d{1,5})(?:\s*-\s*(\d{1,5}))?$/.exec(t);
    if (!m) return { ok: false, message: 'Type the pages as a number or a range, for example 3 or 2-5.' };
    from = Number(m[1]); to = m[2] === undefined ? from : Number(m[2]);
    if (from < 1 || to < from) return { ok: false, message: 'The page range must start at 1 or higher and not end before it starts.' };
  }
  if (known && (from > numPages || to > numPages)) return { ok: false, message: `This PDF has ${numPages} page${numPages === 1 ? '' : 's'}.` };
  if (to !== null && to - from + 1 > MAX_OCR_PAGES) return { ok: false, message: `Text recognition reads at most ${MAX_OCR_PAGES} pages at a time. Type a range of ${MAX_OCR_PAGES} pages or fewer, for example 1-${MAX_OCR_PAGES}.` };
  if (to === null) return { ok: true, from, to, count: null };
  return { ok: true, from, to, count: to - from + 1 };
}

const OCR_FAILURES = Object.freeze({
  timeout: () => `Reading the text took longer than ${OCR_TIMEOUT_MS / 1000} seconds, so it was stopped. Try fewer pages or a smaller picture.`,
  password: (n) => `${n} is password-protected. Remove the password first.`,
  too_many_pages: () => `Text recognition reads at most ${MAX_OCR_PAGES} pages at a time. Type a range of ${MAX_OCR_PAGES} pages or fewer, for example 1-${MAX_OCR_PAGES}.`,
  image_too_big: (n) => `${n} has too many pixels to read (over ${MAX_OCR_PIXELS / 1000000} million). Shrink it first.`,
  engine: () => 'The text recognition engine could not start in this browser.',
});

// Checks what the recogniser handed back and turns it into an ordinary text reference: { ok: true, ref: { name, kind: 'text', text } } or { ok: false, message }.
// input: { name, kind: 'pdf' | 'image', text, from?, to?, overLimit? }. The text is cleaned exactly like a text file and held to the same cap: refused when longer, never cut. Never throws.
export function acceptOcr(input) {
  try {
    const base = cleanName(input?.name) || 'reference';
    const pdf = input?.kind === 'pdf';
    if (!pdf && input?.kind !== 'image') return { ok: false, message: `${base}: unknown file type.` };
    const okPage = (n) => Number.isInteger(n) && n >= 1 && n <= 99999;
    const ranged = pdf && okPage(input.from) && okPage(input.to) && input.to >= input.from && input.to - input.from + 1 <= MAX_OCR_PAGES;
    if (pdf && (input.from !== undefined || input.to !== undefined) && !ranged) return { ok: false, message: `${base}: the recogniser returned a bad page range.` };
    const suffix = ranged ? (input.from === input.to ? ` (OCR p${input.from})` : ` (OCR p${input.from}-${input.to})`) : ' (OCR)';
    const name = cleanName(input.name, Math.max(1, MAX_REF_NAME - suffix.length)) + suffix;
    const tooBig = { ok: false, message: `${name} has too much text: a reference can hold at most ${MAX_REF_TEXT_BYTES} characters of text. Read fewer pages.` };
    if (input.overLimit === true) return tooBig;
    if (typeof input.text !== 'string') return { ok: false, message: `Could not read any text from ${base}.` };
    if (input.text.length > MAX_REF_TEXT_BYTES * 4) return tooBig;
    const text = cleanText(input.text);
    if (!text) return { ok: false, message: `No text could be read from ${base}. The picture may be too small, too blurry or not in English.` };
    if (text.length > MAX_REF_TEXT_BYTES) return tooBig;
    return { ok: true, ref: { name, kind: 'text', text } };
  } catch { return { ok: false, message: 'Could not read that file.' }; }
}

// Reads text from a scanned PDF or a PNG, JPEG or WebP picture the person chose. input: { name, type, bytes, pages (the typed page range, PDF only) }.
// recognize(kind, bytes, { range, lang }) is given by the page (the vendored tesseract.js) and resolves { text, from?, to?, overLimit? }; it may reject with an Error whose .code is
// 'timeout', 'password', 'range' (its message says why), 'too_many_pages', 'image_too_big', 'engine' or anything else (said as "could not be read"). Never throws.
export const OCR_LANGS = Object.freeze(['eng', 'chi_sim']);   // English (default) and Simplified Chinese; anything else is refused
export async function readOcrReference(input, recognize) {
  try {
    const name = cleanName(input?.name) || 'reference';
    const bytes = toBytes(input?.bytes);
    if (!(bytes instanceof Uint8Array)) return { ok: false, message: 'Could not read that file.' };
    if (bytes.length === 0) return { ok: false, message: `${name} is empty.` };
    const kind = ocrKind({ name: input.name, bytes });
    if (!kind) return { ok: false, message: `${name}: text recognition reads a scanned PDF or a PNG, JPEG or WebP picture.` };
    if (bytes.length > MAX_OCR_BYTES) return { ok: false, message: `${name} is too big: a file for text recognition can be at most ${Math.round(MAX_OCR_BYTES / 1000000)} MB.` };
    const lang = input?.lang === undefined || input.lang === '' ? 'eng' : input.lang;
    if (!OCR_LANGS.includes(lang)) return { ok: false, message: 'Choose English or Simplified Chinese for text recognition.' };
    let range = null;
    if (kind === 'pdf') { range = parsePageRange(input.pages); if (!range.ok) return { ok: false, message: range.message }; }
    else {
      const size = imageSize(bytes);
      if (!size) return { ok: false, message: `${name} is not a readable picture.` };
      if (size.width * size.height > MAX_OCR_PIXELS) return { ok: false, message: OCR_FAILURES.image_too_big(name) };
    }
    if (typeof recognize !== 'function') return { ok: false, message: 'Could not read that file.' };
    let out;
    try { out = await recognize(kind, bytes, { range: range ? { from: range.from, to: range.to } : null, lang }); } catch (e) {
      const code = e && typeof e === 'object' ? e.code : '';
      if (code === 'range' && typeof e.message === 'string' && e.message.length < 200) return { ok: false, message: e.message };   // the page range does not fit the real PDF: the message comes from parsePageRange
      const f = OCR_FAILURES[code];
      return { ok: false, message: f ? f(name) : `Could not read the text of ${name}.` };
    }
    return acceptOcr({ name: input.name, kind, text: out?.text, from: out?.from, to: out?.to, overLimit: out?.overLimit });
  } catch { return { ok: false, message: 'Could not read that file.' }; }
}
