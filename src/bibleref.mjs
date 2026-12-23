// Reference attachments for the project Bible: a plain text, Markdown or Fountain file, or a small image, kept as reference notes in the world file.
// Pure module: no DOM, no network, no third-party code. Nothing is uploaded: the page reads the chosen file in memory and hands its bytes to readReference.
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
export const REF_ACCEPT = '.txt,.md,.markdown,.fountain,.text,image/png,image/jpeg,image/gif,image/webp';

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
    const ext = (/\.([A-Za-z0-9]+)$/.exec(cleanName(input?.name, 1000))?.[1] ?? '').toLowerCase();   // read before the name is shortened
    const mime = typeof input.type === 'string' ? input.type.toLowerCase() : '';
    const image = sniffImage(bytes);
    if (image) {
      if (bytes.length > MAX_REF_IMAGE_BYTES) return { ok: false, message: `${name} is too big: an image reference can be at most ${Math.round(MAX_REF_IMAGE_BYTES / 1000)} KB. Shrink it first.` };
      return { ok: true, ref: { name, kind: 'image', mime: image, data: bytesToBase64(bytes) } };
    }
    if (!(REF_TEXT_EXTENSIONS.includes(ext) || mime === 'text/plain' || mime === 'text/markdown' || mime === 'text/x-fountain')) {
      return { ok: false, message: `${name}: only plain text (.txt, .md, .markdown, .fountain) and PNG, JPEG, GIF or WebP images can be attached. PDF and Word files are not supported yet.` };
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
