// A .zip holding one model: a .glb, or a .gltf with its .bin and pictures, or an .fbx / .obj with its pictures. Pure: a Blob in, Files out;
// no DOM, no network. A zip somebody else made is not trusted: the number of entries and what they unpack to are capped, no path may lead
// out of the zip, locked and ZIP64 zips are refused, and only the files the model needs are unpacked, each stopped at the size it said.
import { writeGlb, parseGlb } from './glbimport.mjs';

export const MAX_ZIP_BYTES = 800 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 1000;
const MODEL = /\.(glb|gltf|fbx|obj)$/i;
const SIDE = /\.(mtl|png|jpe?g|webp|bmp|gif)$/i;
export const UNREADABLE = /\.(exr|tiff?|tga|psd|hdr|dds|ktx2?)$/i;
const JUNK = /(^|\/)(__MACOSX\/|\._|\.DS_Store$|Thumbs\.db$|desktop\.ini$)/i;
const DAMAGED = 'That zip file is damaged or cut short.';
const PICTURES = 'image/png image/jpeg image/webp'.split(' ');
const mb = (n) => `${Math.round(n / 1048576)} MB`;
const no = (message) => { const e = new Error(message); e.plain = true; return e; };
const read = async (blob, a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());
const view = (u) => new DataView(u.buffer, u.byteOffset, u.byteLength);

// The list at the end of the zip -> [{ path, method, packed, size, local }] without folders and junk.
export async function listZip(blob) {
  if (blob.size > MAX_ZIP_BYTES) throw no(`That zip file is too big to open here (${mb(blob.size)}). Unzip it and open the model, or choose the mid or low version.`);
  if (blob.size < 22) throw no(DAMAGED);
  const from = Math.max(0, blob.size - 22 - 65535), tail = await read(blob, from, blob.size), tv = view(tail);
  let end = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (tv.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw no(DAMAGED);
  const count = tv.getUint16(end + 10, true), length = tv.getUint32(end + 12, true), at = tv.getUint32(end + 16, true);
  const big = 'That zip is of the very large kind (ZIP64), which this page cannot open. Unzip it on your computer and open the model.';
  if (count === 0xffff || length === 0xffffffff || at === 0xffffffff) throw no(big);
  if (count > MAX_ZIP_ENTRIES) throw no(`That zip holds too many files (${count}; the limit is ${MAX_ZIP_ENTRIES}).`);
  if (at + length > blob.size) throw no(DAMAGED);
  const dir = await read(blob, at, at + length), v = view(dir), out = [], seen = new Set();
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > dir.length || v.getUint32(p, true) !== 0x02014b50) throw no(DAMAGED);
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true), packed = v.getUint32(p + 20, true), size = v.getUint32(p + 24, true);
    const nameLength = v.getUint16(p + 28, true), skip = v.getUint16(p + 30, true) + v.getUint16(p + 32, true), local = v.getUint32(p + 42, true);
    const path = new TextDecoder().decode(dir.subarray(p + 46, p + 46 + nameLength)).replace(/\\/g, '/');
    p += 46 + nameLength + skip;
    if (path.startsWith('/') || /^[a-z]:/i.test(path) || path.includes('\0') || path.split('/').includes('..')) throw no('That zip names a file outside itself, so it was not opened.');
    if (flags & 0x41 || method === 99) throw no('That zip is locked with a password, so it cannot be opened here. Unzip it on your computer first.');
    if (packed === 0xffffffff || size === 0xffffffff || local === 0xffffffff) throw no(big);
    if (path.endsWith('/') || JUNK.test(path)) continue;
    if (seen.has(path)) throw no(DAMAGED);
    seen.add(path);
    out.push({ path, method, packed, size, local });
  }
  return out;
}

async function unpack(blob, e) {
  const head = await read(blob, e.local, e.local + 30);
  if (head.length < 30 || view(head).getUint32(0, true) !== 0x04034b50) throw no(DAMAGED);
  const start = e.local + 30 + view(head).getUint16(26, true) + view(head).getUint16(28, true);
  if (start + e.packed > blob.size) throw no(DAMAGED);
  if (e.method === 0) { if (e.packed !== e.size) throw no(DAMAGED); return read(blob, start, start + e.size); }
  if (e.method !== 8) throw no('That zip is packed in a way this page cannot open. Unzip it on your computer and open the model.');
  const reader = blob.slice(start, start + e.packed).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const out = new Uint8Array(e.size);
  let at = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > e.size) { await reader.cancel(); throw no(DAMAGED); }   // bigger than it said: a trick
      out.set(value, at); at += value.length;
    }
  } catch (err) { throw err.plain ? err : no(DAMAGED); }
  if (at !== e.size) throw no(DAMAGED);
  return out;
}

const sniff = (b) => (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg'
  : b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 ? 'image/webp' : '');
// A path written inside a .gltf, looked up from the .gltf's own folder. null when it leads outside the zip or is a web address.
export function besidePath(folder, uri) {
  let u = String(uri);
  if (/^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('/')) return null;
  try { u = decodeURIComponent(u); } catch { /* as written */ }
  const out = folder ? folder.split('/') : [];
  for (const part of u.replace(/\\/g, '/').split('/')) {
    if (part === '..') { if (!out.length) return null; out.pop(); } else if (part && part !== '.') out.push(part);
  }
  return out.join('/');
}
const dataUri = (uri) => {
  const m = /^data:[^,]*;base64,/.exec(uri);
  if (!m) return null;
  let s;
  try { s = atob(uri.slice(m[0].length)); } catch { throw no('That model file is damaged: its packed data cannot be read.'); }
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
};

// One .glb from a .gltf and its parts. get(path) -> bytes or null. A picture of a kind the page cannot read is left out, with every place
// that used it. -> { glb, unreadable: [names], lost: [names] }
export async function packGltf(text, folder, get) {
  let json;
  try { json = JSON.parse(new TextDecoder().decode(text)); } catch { throw no('That .gltf file is damaged: it cannot be read.'); }
  if (!json || typeof json !== 'object' || !String(json.asset?.version ?? '').startsWith('2')) throw no('Only glTF 2.0 models can be read.');
  const parts = [], unreadable = [], lost = [];
  let size = 0;
  const push = (b) => { const at = size; parts.push([at, b]); size = (size + b.length + 3) & ~3; return at; };
  const fetched = async (uri) => { const d = dataUri(uri); if (d) return d; const path = besidePath(folder, uri); return path === null ? null : get(path); };
  const bases = [];
  for (const b of json.buffers ?? []) {
    const data = typeof b.uri === 'string' ? await fetched(b.uri) : null;
    if (!data || data.length < b.byteLength) throw no('A part of that model (its .bin file) is missing from the zip.');
    bases.push(push(data.subarray(0, b.byteLength)));
  }
  const views = (json.bufferViews ?? []).map((v) => ({ ...v, buffer: 0, byteOffset: (v.byteOffset ?? 0) + (bases[v.buffer] ?? 0) }));
  const kept = [], imageAt = new Map();
  for (const [i, img] of (json.images ?? []).entries()) {
    if (typeof img.uri !== 'string') {
      if (!PICTURES.includes(img.mimeType)) { unreadable.push(img.name ?? `picture ${i + 1}`); continue; }
      imageAt.set(i, kept.length); kept.push(img); continue;
    }
    const name = img.uri.startsWith('data:') ? `picture ${i + 1}` : img.uri.split('/').pop().slice(0, 60);
    if (UNREADABLE.test(name)) { unreadable.push(name); continue; }
    const data = await fetched(img.uri);
    if (!data) { lost.push(name); continue; }
    const mimeType = sniff(data);
    if (!mimeType) { unreadable.push(name); continue; }
    const { uri: _uri, ...rest } = img;
    views.push({ buffer: 0, byteOffset: push(data), byteLength: data.length });
    imageAt.set(i, kept.length); kept.push({ ...rest, mimeType, bufferView: views.length - 1 });
  }
  if (kept.length !== (json.images ?? []).length) dropTextures(json, imageAt);
  else if (json.images) for (const t of json.textures ?? []) if (t.source !== undefined) t.source = imageAt.get(t.source);
  const bin = new Uint8Array(size);
  for (const [at, b] of parts) bin.set(b, at);
  json.buffers = [{ byteLength: size }];
  json.bufferViews = views;
  if (kept.length) json.images = kept; else delete json.images;
  return { glb: writeGlb(json, bin), unreadable, lost };
}
// Textures whose picture was left out go too, with every material entry that pointed at them; the rest are numbered again.
function dropTextures(json, imageAt) {
  const textureAt = new Map(), textures = [];
  for (const [i, t] of (json.textures ?? []).entries()) {
    const next = { ...t, extensions: { ...t.extensions } };
    if (next.source !== undefined) { if (imageAt.has(next.source)) next.source = imageAt.get(next.source); else delete next.source; }
    const webp = next.extensions.EXT_texture_webp;
    if (webp) { if (imageAt.has(webp.source)) next.extensions.EXT_texture_webp = { ...webp, source: imageAt.get(webp.source) }; else delete next.extensions.EXT_texture_webp; }
    if (!Object.keys(next.extensions).length) delete next.extensions;
    if (next.source === undefined && !next.extensions?.EXT_texture_webp) continue;
    textureAt.set(i, textures.length); textures.push(next);
  }
  const walk = (o) => {
    for (const [key, v] of Object.entries(o ?? {})) {
      if (!v || typeof v !== 'object') continue;
      if (/Texture$/.test(key) && Number.isInteger(v.index)) { if (textureAt.has(v.index)) v.index = textureAt.get(v.index); else delete o[key]; } else walk(v);
    }
  };
  for (const m of json.materials ?? []) walk(m);
  if (textures.length) json.textures = textures; else delete json.textures;
}

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const unreadableNote = (names) => (names.length ? `${count(names.length, 'picture')} of a kind this page cannot read (such as EXR or TIFF) ${names.length === 1 ? 'was' : 'were'} left out.` : '');

/** blob: the .zip; cap: how many bytes may be unpacked. -> { files: [File (the model first), ...File], notes: [sentences] }. Throws a plain message. */
export async function openModelZip(blob, { cap }) {
  const list = await listZip(blob);
  const models = list.filter((e) => MODEL.test(e.path));
  if (!models.length) throw no(list.some((e) => /\.zip$/i.test(e.path)) ? 'That zip holds another zip inside. Unzip it on your computer and open the inner one.' : 'That zip holds no model (.glb, .gltf, .fbx or .obj).');
  if (models.length > 1) throw no(`That zip holds ${models.length} models (${models.slice(0, 3).map((e) => e.path.split('/').pop()).join(', ')}${models.length > 3 ? ' and more' : ''}). Unzip it on your computer and open one at a time.`);
  const main = models[0], name = main.path.split('/').pop(), folder = main.path.includes('/') ? main.path.slice(0, main.path.lastIndexOf('/')) : '';
  let total = 0;
  const open = async (e) => {
    total += e.size;
    if (total > cap) throw no(`What is in that zip is too large for this device (over ${mb(cap)}). Choose the mid or low version if there is one.`);
    return unpack(blob, e);
  };
  const notes = [], add = (s) => { if (s) notes.push(s); };
  if (/\.glb$/i.test(name)) return { files: [new File([await open(main)], name)], notes };
  if (/\.gltf$/i.test(name)) {
    const byPath = new Map(list.map((e) => [e.path, e])), done = new Map();
    const get = async (path) => { const e = byPath.get(path); if (!e) return null; if (!done.has(path)) done.set(path, await open(e)); return done.get(path); };
    const packed = await packGltf(await open(main), folder, get);
    add(unreadableNote(packed.unreadable));
    if (packed.lost.length) add(`${count(packed.lost.length, 'picture')} it names ${packed.lost.length === 1 ? 'is' : 'are'} not in the zip: ${packed.lost.slice(0, 4).join(', ')}.`);
    parseGlb(packed.glb);
    return { files: [new File([packed.glb], name.replace(/\.gltf$/i, '.glb'))], notes };
  }
  // an OBJ or FBX names its pictures by file name; the ones in its own folder win over others of the same name
  const sides = new Map();
  const near = (e) => (folder === '' || e.path.startsWith(`${folder}/`) ? 0 : 1);
  for (const e of [...list].sort((a, b) => near(a) - near(b))) {
    const base = e.path.split('/').pop();
    if (SIDE.test(base) && !sides.has(base.toLowerCase())) sides.set(base.toLowerCase(), [base, e]);
  }
  if (sides.size > 99) throw no('That zip holds too many pictures to open at once (the limit is 99).');
  const files = [new File([await open(main)], name)];
  for (const [base, e] of sides.values()) files.push(new File([await open(e)], base));
  add(unreadableNote(list.filter((e) => UNREADABLE.test(e.path)).map((e) => e.path)));
  return { files, notes };
}
