// The "made with AI" mark written into exported pictures and videos: the IPTC "digital source type" in an XMP packet inside the file.
// Pure: bytes in, bytes out; no DOM, no network. It is a label other software can read, NOT a signed content credential (C2PA): anyone can
// remove it. The words and addresses are IPTC's own, read on 27 Dec 2026 at https://cv.iptc.org/newscodes/digitalsourcetype/ and
// https://iptc.org/news/iptc-publishes-metadata-guidance-for-ai-generated-synthetic-media/
const BASE = 'http://cv.iptc.org/newscodes/digitalsourcetype/';
export const MADE = 'trainedAlgorithmicMedia';          // "Created using Generative AI"
export const MIXED = 'compositeSynthetic';              // "Composite including generative AI elements"
const EDITED = 'compositeWithTrainedAlgorithmicMedia';  // "Edited using Generative AI" (only read here)
export const AI_LINE = 'Made with AI';                  // the optional line on the picture itself

const text = new TextEncoder(), latin = new TextDecoder('latin1');
export const xmpFor = (kind = MADE) => `<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" Iptc4xmpExt:DigitalSourceType="${BASE}${kind}"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const ascii = (bytes, at, n) => latin.decode(bytes.subarray(at, at + n));
const u32 = (bytes, at) => new DataView(bytes.buffer, bytes.byteOffset + at, 4).getUint32(0);
const u32le = (bytes, at) => new DataView(bytes.buffer, bytes.byteOffset + at, 4).getUint32(0, true);
const be = (n) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b; };
const le = (n) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
let table = null;
function crc32(bytes) {
  table ??= Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  let c = 0xffffffff; for (const b of bytes) c = table[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// The mark a file carries: MADE, MIXED, EDITED or ''. Looks at the start and the end, where metadata lives.
const SPAN = 262144;
export function readAiMark(bytes) {
  const look = bytes.length <= SPAN * 2 ? latin.decode(bytes) : latin.decode(bytes.subarray(0, SPAN)) + latin.decode(bytes.subarray(bytes.length - SPAN));
  return new RegExp(`digitalsourcetype/(${EDITED}|${MADE}|${MIXED})`).exec(look)?.[1] ?? '';
}

// MP4 and MOV: a top level "uuid" box with XMP's own id, added at the end, so no position inside the file moves.
const XMP_UUID = Uint8Array.from('BE7ACFCB97A942E89C71999491E3AFAC'.match(/../g), (h) => parseInt(h, 16));
function markMp4(bytes, xmp) {
  let at = 0;
  while (at + 8 <= bytes.length) {
    let size = u32(bytes, at);
    if (size === 0) { const whole = bytes.slice(); whole.set(be(bytes.length - at), at); bytes = whole; size = bytes.length - at; }   // "to the end of the file" must end somewhere
    else if (size === 1) size = u32(bytes, at + 8) * 2 ** 32 + u32(bytes, at + 12);
    if (size < 8) return null;
    at += size;
  }
  if (at !== bytes.length) return null;   // a cut-off file: leave it exactly as it is
  return join(bytes, be(8 + 16 + xmp.length), text.encode('uuid'), XMP_UUID, xmp);
}
// JPEG: an APP1 segment right after the start of the image (after the JFIF one when there is one).
function markJpeg(bytes, xmp) {
  const body = join(text.encode('http://ns.adobe.com/xap/1.0/\0'), xmp);
  let at = 2;
  if (bytes[2] === 0xff && bytes[3] === 0xe0) at = 4 + ((bytes[4] << 8) | bytes[5]);
  return join(bytes.subarray(0, at), Uint8Array.of(0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255), body, bytes.subarray(at));
}
// PNG: an iTXt chunk after the header chunk.
function markPng(bytes, xmp) {
  const at = 8 + 12 + u32(bytes, 8), data = join(text.encode('XML:com.adobe.xmp\0\0\0\0\0'), xmp), typed = join(text.encode('iTXt'), data);
  return join(bytes.subarray(0, at), be(data.length), typed, be(crc32(typed)), bytes.subarray(at));
}
// WebP: an "XMP " chunk, and the extended header that says it is there.
function markWebp(bytes, xmp) {
  const chunks = [];
  for (let at = 12; at + 8 <= bytes.length;) { const n = u32le(bytes, at + 4); chunks.push({ type: ascii(bytes, at, 4), data: bytes.subarray(at + 8, at + 8 + n) }); at += 8 + n + (n & 1); }
  let head = chunks.find((c) => c.type === 'VP8X');
  if (head) { head.data = head.data.slice(); head.data[0] |= 0x04; }
  else {
    const lossy = chunks.find((c) => c.type === 'VP8 '), lossless = chunks.find((c) => c.type === 'VP8L');
    let w, h, alpha = 0;
    if (lossy) { w = (lossy.data[6] | (lossy.data[7] << 8)) & 0x3fff; h = (lossy.data[8] | (lossy.data[9] << 8)) & 0x3fff; }
    else if (lossless) { const b = u32le(lossless.data, 1); w = (b & 0x3fff) + 1; h = ((b >>> 14) & 0x3fff) + 1; alpha = (b >>> 28) & 1 ? 0x10 : 0; }
    else return null;
    const data = new Uint8Array(10); data[0] = 0x04 | alpha; data.set(le(w - 1).subarray(0, 3), 4); data.set(le(h - 1).subarray(0, 3), 7);
    head = { type: 'VP8X', data }; chunks.unshift(head);
  }
  chunks.push({ type: 'XMP ', data: xmp });
  const body = join(text.encode('WEBP'), ...chunks.flatMap((c) => [text.encode(c.type), le(c.data.length), c.data, new Uint8Array(c.data.length & 1)]));
  return join(text.encode('RIFF'), le(body.length), body);
}

// Which of the four this is, by its first bytes.
export function formatOf(bytes) {
  if (bytes.length < 16) return '';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpeg';
  if (bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG') return 'png';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'webp';
  if (ascii(bytes, 4, 4) === 'ftyp') return 'mp4';
  return '';
}
// The file with the mark, or null when this kind of file cannot carry it here. A file that already says so is returned unchanged.
export function markAiBytes(bytes, kind = MADE) {
  const format = formatOf(bytes);
  if (!format) return null;
  if (readAiMark(bytes)) return bytes;
  const write = { mp4: markMp4, jpeg: markJpeg, png: markPng, webp: markWebp }[format];
  return write(bytes, text.encode(xmpFor(kind)));
}
