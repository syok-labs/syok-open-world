// Share and remix links: a whole world packed into the part of a web address after the "#" (the fragment).
// Browsers never send the fragment to any server, so a link carries the world without uploading it anywhere.
// Pure JavaScript, no dependencies, no network, no DOM. Format:  #world=1.<base64url of DEFLATE(UTF-8 of compact world JSON)>
//   "1." is the format number. DEFLATE is RFC 1951 (the same compression as zip and gzip); we write fixed-Huffman blocks and read all three block kinds.
// Limits: the packed text is at most 100 KB (102400 characters); the unpacked world at most 8 MB (a guard against "zip bombs").
import { validateWorld } from './world.mjs';
import { sketchfabCredits, PROVIDED_LINE } from './sketchfab-refs.mjs';
import { usedModels, personModelItems } from './glbimport.mjs';
import { FAB, FAB_SENTENCE } from './fab-refs.mjs';

export const PREFIX = '#world=';
export const FORMAT_NUMBER = 1;
export const MAX_FRAGMENT_CHARS = 100 * 1024;
export const MAX_UNPACKED_BYTES = 8 * 1024 * 1024;
export const REMIX_SUFFIX = ' (remix)';

// Map notice: shown next to the share button and packed inside the link when the world holds map-derived data (label map_data).
// It is a plain reminder of the map data's licence, not legal advice.
export const MAP_NOTICE = '(c) OpenStreetMap contributors, ODbL: the map layer in this link stays under the Open Database Licence';
export const NOTICE_KEY = 'shareNotice';
// True when any layer, or any item, is labelled map_data (the same test as checkMapCredits in geo.mjs).
export function hasMapData(world) {
  for (const layer of Object.values(world?.layers ?? {})) {
    if (!layer || typeof layer !== 'object') continue;
    if (layer.label === 'map_data' || (Array.isArray(layer.items) && layer.items.some((it) => it && it.label === 'map_data'))) return true;
  }
  return false;
}

// Captured place notice: a world with a captured splat item (src/splatlayer.mjs) carries ONLY the item's metadata: label, file name, point count, scale, levelling and credit
// (and the collision proxy grid if one was made). The splat file itself is never in a link, a saved file or a version, so the person who opens the link must have the same file.
export const CAPTURED_NOTICE = 'This world has a captured place: the link carries its label, file name, scale, levelling and credit only, NOT the splat file. To see it, whoever opens the link needs the same file';
export const hasCaptured = (world) => (world?.layers?.ground?.items ?? []).some((it) => it && it.kind === 'splat');
// Imported models (src/glbimport.mjs): a link carries each model's id, name, size and place, never the file. Without the file the person sees a labelled box.
export const MODEL_NOTICE = 'This world has imported 3D models: the link carries their names, ids and places only, NOT the model files. Whoever opens the link sees a labelled box until they pick the same file';
// A model with an origin is downloaded again by whoever opens the link, so it asks for no file. A Fab model is never fetched, so it does.
export const hasModels = (world) => usedModels(world).some((it) => !it.origin || it.origin.from === FAB);
const fabNotice = (world) => {
  const names = usedModels(world).filter((it) => it.origin?.from === FAB).map((it) => it.model.name);
  return names.length ? `Fab models in this world: ${[...new Set(names)].join(', ')}. ${FAB_SENTENCE.replace(/\.$/, '')}` : null;
};
// Models from Sketchfab: their credit goes in the link. The file does not, so whoever opens it downloads them with their own sign-in.
export const sketchfabNotice = (world) => { const lines = sketchfabCredits(world); return lines.length ? `${PROVIDED_LINE}: ${lines.join('; ')}` : null; };
// The one notice text for a world (map reminder, captured note, models note), or null when none applies. Map-only worlds get exactly MAP_NOTICE, as before.
export const noticeFor = (world) => [hasMapData(world) ? MAP_NOTICE : null, hasCaptured(world) ? CAPTURED_NOTICE : null, hasModels(world) ? MODEL_NOTICE + (personModelItems(world).some((it) => !it.origin || it.origin.from === FAB) ? ' (a person shows as the simple figure until then)' : '') : null, fabNotice(world), sketchfabNotice(world)].filter(Boolean).join('. ') || null;

export class ShareError extends Error { constructor(code, message) { super(message); this.name = 'ShareError'; this.code = code; } }

// ---------- base64url ----------
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_INDEX = Object.fromEntries([...B64].map((c, i) => [c, i]));
export function toBase64Url(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '') + (i + 2 < bytes.length ? B64[n & 63] : '');
  }
  return out;
}
export function fromBase64Url(text) {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) throw new ShareError('bad_link', 'This link is damaged: it has characters a share link never contains.');
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < text.length; i += 4) {
    const a = B64_INDEX[text[i]], b = B64_INDEX[text[i + 1]], c = text[i + 2] === undefined ? 0 : B64_INDEX[text[i + 2]], d = text[i + 3] === undefined ? 0 : B64_INDEX[text[i + 3]];
    const n = (a << 18) | (b << 12) | (c << 6) | d;
    out[o++] = (n >> 16) & 255;
    if (text[i + 2] !== undefined) out[o++] = (n >> 8) & 255;
    if (text[i + 3] !== undefined) out[o++] = n & 255;
  }
  return out;
}

// ---------- DEFLATE writer (LZ77 + fixed Huffman) ----------
const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

function bitWriter() {
  const bytes = []; let acc = 0, n = 0;
  return {
    bits(value, count) { for (let i = 0; i < count; i++) { acc |= ((value >> i) & 1) << n; if (++n === 8) { bytes.push(acc); acc = 0; n = 0; } } },
    // Huffman codes go out most significant bit first
    code(value, count) { for (let i = count - 1; i >= 0; i--) { acc |= ((value >> i) & 1) << n; if (++n === 8) { bytes.push(acc); acc = 0; n = 0; } } },
    finish() { if (n) bytes.push(acc); return Uint8Array.from(bytes); }
  };
}
function fixedLit(w, sym) {
  if (sym < 144) w.code(0x30 + sym, 8);
  else if (sym < 256) w.code(0x190 + (sym - 144), 9);
  else if (sym < 280) w.code(sym - 256, 7);
  else w.code(0xc0 + (sym - 280), 8);
}
const lenSym = (len) => { let i = 28; while (LEN_BASE[i] > len) i--; return i; };
const distSym = (d) => { let i = 29; while (DIST_BASE[i] > d) i--; return i; };

export function deflate(data) {
  const w = bitWriter();
  w.bits(1, 1); w.bits(1, 2);                       // final block, fixed Huffman
  const WINDOW = 32768, MAXCHAIN = 48, HBITS = 15;
  const head = new Int32Array(1 << HBITS).fill(-1), prev = new Int32Array(data.length).fill(-1);
  const hash = (i) => ((data[i] << 10) ^ (data[i + 1] << 5) ^ data[i + 2]) & ((1 << HBITS) - 1);
  const insert = (i) => { if (i + 2 < data.length) { const h = hash(i); prev[i] = head[h]; head[h] = i; } };
  let i = 0;
  while (i < data.length) {
    let bestLen = 0, bestDist = 0;
    if (i + 2 < data.length) {
      let cand = head[hash(i)], chain = 0;
      while (cand >= 0 && i - cand <= WINDOW && chain++ < MAXCHAIN) {
        let l = 0; const max = Math.min(258, data.length - i);
        while (l < max && data[cand + l] === data[i + l]) l++;
        if (l > bestLen) { bestLen = l; bestDist = i - cand; if (l === max) break; }
        cand = prev[cand];
      }
    }
    if (bestLen >= 3) {
      const ls = lenSym(bestLen), ds = distSym(bestDist);
      fixedLit(w, 257 + ls); w.bits(bestLen - LEN_BASE[ls], LEN_EXTRA[ls]);
      w.code(ds, 5); w.bits(bestDist - DIST_BASE[ds], DIST_EXTRA[ds]);
      for (let k = 0; k < bestLen; k++) insert(i + k);
      i += bestLen;
    } else { fixedLit(w, data[i]); insert(i); i++; }
  }
  fixedLit(w, 256);
  return w.finish();
}

// ---------- INFLATE (stored, fixed and dynamic blocks) ----------
function huffman(lengths) {
  const count = new Uint16Array(16), symbol = new Uint16Array(lengths.length);
  for (const l of lengths) count[l]++;
  count[0] = 0;
  let left = 1;
  for (let len = 1; len < 16; len++) { left = left * 2 - count[len]; if (left < 0) throw new ShareError('bad_link', 'This link is damaged (its compressed data is invalid).'); }
  const offs = new Uint16Array(16);
  for (let len = 1; len < 15; len++) offs[len + 1] = offs[len] + count[len];
  lengths.forEach((l, s) => { if (l) symbol[offs[l]++] = s; });
  return { count, symbol };
}
const FIXED_LIT = (() => { const l = new Uint8Array(288); l.fill(8, 0, 144); l.fill(9, 144, 256); l.fill(7, 256, 280); l.fill(8, 280, 288); return huffman(l); })();
const FIXED_DIST = huffman(new Uint8Array(30).fill(5));
const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

export function inflate(input, maxBytes = MAX_UNPACKED_BYTES) {
  const bad = (m = 'This link is damaged (its compressed data is invalid).') => new ShareError('bad_link', m);
  let pos = 0, bitBuf = 0, bitCnt = 0;
  const out = []; let outLen = 0;
  const need = (n) => { while (bitCnt < n) { if (pos >= input.length) throw bad('This link is cut short: part of it is missing.'); bitBuf |= input[pos++] << bitCnt; bitCnt += 8; } };
  const bits = (n) => { if (n === 0) return 0; need(n); const v = bitBuf & ((1 << n) - 1); bitBuf >>>= n; bitCnt -= n; return v; };
  const decode = (h) => {
    let code = 0, first = 0, index = 0;
    for (let len = 1; len < 16; len++) {
      code |= bits(1);
      const c = h.count[len];
      if (code - c < first) return h.symbol[index + (code - first)];
      index += c; first += c; first <<= 1; code <<= 1;
    }
    throw bad();
  };
  const push = (b) => { if (++outLen > maxBytes) throw new ShareError('too_big', `This link unpacks to more than ${maxBytes / 1048576} MB, which is more than a world can be. It was not opened.`); out.push(b); };
  let last;
  do {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitBuf = 0; bitCnt = 0;
      if (pos + 4 > input.length) throw bad('This link is cut short: part of it is missing.');
      const len = input[pos] | (input[pos + 1] << 8), nlen = input[pos + 2] | (input[pos + 3] << 8);
      if ((len ^ 0xffff) !== nlen) throw bad();
      pos += 4;
      if (pos + len > input.length) throw bad('This link is cut short: part of it is missing.');
      for (let k = 0; k < len; k++) push(input[pos++]);
    } else if (type === 1 || type === 2) {
      let lit = FIXED_LIT, dist = FIXED_DIST;
      if (type === 2) {
        const nlen = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
        if (nlen > 286 || ndist > 30) throw bad();
        const cl = new Uint8Array(19);
        for (let k = 0; k < ncode; k++) cl[CL_ORDER[k]] = bits(3);
        const clh = huffman(cl);
        const lengths = new Uint8Array(nlen + ndist);
        for (let k = 0; k < nlen + ndist;) {
          const sym = decode(clh);
          if (sym < 16) lengths[k++] = sym;
          else {
            let rep, val = 0;
            if (sym === 16) { if (k === 0) throw bad(); val = lengths[k - 1]; rep = 3 + bits(2); }
            else if (sym === 17) rep = 3 + bits(3); else rep = 11 + bits(7);
            if (k + rep > nlen + ndist) throw bad();
            while (rep--) lengths[k++] = val;
          }
        }
        if (!lengths[256]) throw bad();
        lit = huffman(lengths.subarray(0, nlen)); dist = huffman(lengths.subarray(nlen));
      }
      for (;;) {
        const sym = decode(lit);
        if (sym < 256) push(sym);
        else if (sym === 256) break;
        else {
          const s = sym - 257; if (s >= 29) throw bad();
          const len = LEN_BASE[s] + bits(LEN_EXTRA[s]);
          const ds = decode(dist); if (ds >= 30) throw bad();
          const d = DIST_BASE[ds] + bits(DIST_EXTRA[ds]);
          if (d > outLen) throw bad();
          for (let k = 0; k < len; k++) push(out[outLen - d]);
        }
      }
    } else throw bad();
  } while (!last);
  return Uint8Array.from(out);
}

// ---------- the link ----------
// world -> "#world=1.xxxx". Throws ShareError('too_big') with a plain message when the packed text is over 100 KB.
export function worldToFragment(world) {
  const errors = validateWorld(world);
  if (errors.length) throw new ShareError('bad_world', `This world cannot be shared because it is not valid: ${errors[0]}`);
  const { [NOTICE_KEY]: _old, motion: _motion, ...rest } = world;   // an old notice never lingers once the map data (or captured place) is gone; baked motion is left out to keep links short and is worked out again
  const notice = noticeFor(world);
  const packed = notice ? { ...rest, [NOTICE_KEY]: notice } : rest;
  const bytes = new TextEncoder().encode(JSON.stringify(packed));
  const text = `${FORMAT_NUMBER}.${toBase64Url(deflate(bytes))}`;
  if (text.length > MAX_FRAGMENT_CHARS) throw new ShareError('too_big', `This world is too big for a link: it packs to ${Math.ceil(text.length / 1024)} KB and the limit is ${MAX_FRAGMENT_CHARS / 1024} KB. Save it as a file instead, or remove some objects.`);
  return PREFIX + text;
}
export const hasShare = (hash) => typeof hash === 'string' && hash.startsWith(PREFIX);

// "#world=..." (or a whole address ending in it) -> world. remix: true adds " (remix)" to the name so a copy is never mistaken for the original.
export function fragmentToWorld(hashOrUrl, { remix = true } = {}) {
  if (typeof hashOrUrl !== 'string') throw new ShareError('bad_link', 'This is not a share link.');
  const at = hashOrUrl.indexOf(PREFIX);
  if (at < 0) throw new ShareError('bad_link', 'This address has no shared world in it (it should end with #world=...).');
  const text = hashOrUrl.slice(at + PREFIX.length).split('#')[0];
  if (text.length > MAX_FRAGMENT_CHARS) throw new ShareError('too_big', `This link is longer than ${MAX_FRAGMENT_CHARS / 1024} KB, which is more than a share link can be. It was not opened.`);
  const m = /^(\d+)\.(.*)$/.exec(text);
  if (!m) throw new ShareError('bad_link', 'This link is damaged: it does not start with a format number.');
  if (Number(m[1]) !== FORMAT_NUMBER) throw new ShareError('bad_version', `This link was made by a newer version (format ${m[1]}). Update this page and try again.`);
  const bytes = inflate(fromBase64Url(m[2]));
  let world;
  try { world = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw new ShareError('bad_link', 'This link is damaged: what it holds is not readable.'); }
  const errors = validateWorld(world);
  if (errors.length) throw new ShareError('bad_world', `This link holds a world that is not valid: ${errors[0]}`);
  if (remix && !String(world.name).endsWith(REMIX_SUFFIX)) world.name = `${world.name}${REMIX_SUFFIX}`;
  return world;
}

// Address (without any existing fragment) + the fragment for the world: a ready-to-paste link.
export function shareLink(baseUrl, world) {
  const base = String(baseUrl).split('#')[0];
  return base + worldToFragment(world);
}
