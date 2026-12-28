// Free assets from Poly Haven (polyhaven.com): sky photos, materials and things, all CC0. What each export does: docs/polyhaven.md.
// Pure: no DOM, no storage and no network of its own. createPolyhaven is handed the function that gets an address and the two that keep
// things, so tests stand in for the service. A screen that shows any of this must show the credit CREDIT.
import { ASSET_ID, FROM, isAssetId } from './polyhaven-refs.mjs';
import { writeGlb, readModel, tooBigText, MAX_MODEL_BYTES, MAX_TRIANGLES } from './glbimport.mjs';

export { ASSET_ID, FROM, isAssetId, textureRef, textureId, checkSkyPicture, checkOrigin, SKY_SIZES } from './polyhaven-refs.mjs';

export const HOSTS = Object.freeze({ api: 'api.polyhaven.com', files: 'dl.polyhaven.org', pictures: 'cdn.polyhaven.com' });
// The hosts the page reads bytes from, so they are on its connect-src list. Pictures from the third are shown as ordinary images.
export const CONNECT_HOSTS = Object.freeze([HOSTS.api, HOSTS.files]);
export const CREDIT = 'Free assets from Poly Haven';
export const LIST_AGE_MS = 12 * 60 * 60 * 1000;
export const TYPES = Object.freeze({ sky: 'hdris', material: 'textures', thing: 'models' });
const SCHEME = 'https:';
const SEARCH_LIMIT = 50, SEARCH_MAX = 100, WORDS_MAX = 100;
const TIMEOUT_MS = 180_000;

export function allowedUrl(url) {
  if (typeof url !== 'string') return false;
  let u;
  try { u = new URL(url); } catch { return false; }
  return u.protocol === SCHEME && Object.values(HOSTS).includes(u.hostname) && !u.port && !u.username && !u.password;
}

// Every failure the person may see is one of these: its message is plain words.
class Plain extends Error {}
const kindOf = (type) => {
  const kind = Object.hasOwn(TYPES, type) ? type : Object.keys(TYPES).find((k) => TYPES[k] === type);
  if (!kind) throw new Plain('That is not a kind of free asset.');
  return kind;
};
const goodId = (id) => {
  if (!isAssetId(id)) throw new Plain('That is not a Poly Haven asset name.');
  return id;
};
const address = (host, path) => SCHEME + '//' + host + path;
export const listUrl = (type) => address(HOSTS.api, `/assets?t=${TYPES[kindOf(type)]}`);
export const filesUrl = (id) => address(HOSTS.api, `/files/${goodId(id)}`);
export function searchUrl(words, type, limit = SEARCH_LIMIT) {
  const n = Number.isFinite(limit) ? Math.min(SEARCH_MAX, Math.max(1, Math.floor(limit))) : SEARCH_LIMIT;
  const q = encodeURIComponent(String(words ?? '').trim().slice(0, WORDS_MAX).toWellFormed());
  return address(HOSTS.api, `/search?q=${q}&type=${TYPES[kindOf(type)]}&limit=${n}`);
}
export const thumbUrl = (id) => address(HOSTS.pictures, `/asset_img/thumbs/${goodId(id)}.png?width=256&height=256`);

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const texts = (v) => (Array.isArray(v) ? v.filter((t) => typeof t === 'string') : []);

// The service's list (an object keyed by asset id) -> our entries, sorted by name.
export function shapeCatalogue(type, json) {
  const kind = kindOf(type), out = [];
  for (const [id, a] of Object.entries(isObject(json) ? json : {})) {
    if (!isAssetId(id) || !isObject(a)) continue;
    const entry = {
      id, name: typeof a.name === 'string' && a.name ? a.name : id.replace(/_/g, ' '), kind,
      group: typeof a.category === 'string' ? a.category.split('/')[0] : '', tags: texts(a.tags), thumb: thumbUrl(id),
    };
    if (Array.isArray(a.dimensions) && a.dimensions.length && a.dimensions.every((v) => Number.isFinite(v) && v >= 0)) entry.sizeMm = [...a.dimensions];
    if (kind === 'thing' && Number.isFinite(a.polycount)) entry.triangles = a.polycount;
    out.push(entry);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id, 'en'));
}
// Can this thing be imported (src/glbimport.mjs limits)? The list gives triangles only; the byte size is known once its files are read.
export const fitsImport = (entry) => !!entry && !(entry.triangles > MAX_TRIANGLES) && !(entry.totalBytes > MAX_MODEL_BYTES);

// ---- how sharp ----
// 2K pictures for things and materials (Lau, 28 Dec 2026). 1K where they would cost too much: a device with little memory (4 GB or less, as far as
// the browser tells), or a world that already holds MANY_SHARP different things with 2K pictures (about 65 MB of graphics memory each).
export const SHARP = '2k', LIGHT = '1k', MANY_SHARP = 12;
export const materialSize = (memoryGB) => (memoryGB <= 4 ? LIGHT : SHARP);
export function thingSize(memoryGB, items = []) {
  if (materialSize(memoryGB) === LIGHT) return LIGHT;
  const sharp = new Set(items.filter((i) => i?.origin && i.origin.from !== 'sketchfab' && i.origin.from !== 'fab' && i.origin.size !== LIGHT).map((i) => i.origin.id));
  return sharp.size >= MANY_SHARP ? LIGHT : SHARP;
}

// ---- which files of an asset ----
const goodFile = (f) => isObject(f) && allowedUrl(f.url) && typeof f.md5 === 'string' && /^[0-9a-f]{32}$/i.test(f.md5) && Number.isFinite(f.size) && f.size >= 0;
const bare = (f) => ({ url: f.url, md5: f.md5.toLowerCase(), size: f.size });
const pixels = (s) => (/^\d+k$/.test(s) ? Number(s.slice(0, -1)) : NaN);
// The asked size, else the nearest smaller one, else the nearest larger, among the sizes that hold a usable file of this format.
function pickSize(sizes, asked, format) {
  if (!isObject(sizes)) return null;
  const want = pixels(asked);
  const have = Object.keys(sizes).filter((s) => pixels(s) > 0 && goodFile(sizes[s]?.[format])).sort((a, b) => pixels(a) - pixels(b));
  const size = have.includes(asked) ? asked : have.filter((s) => pixels(s) < want).pop() ?? have[0];
  return size ? { size, file: sizes[size][format] } : null;
}
const no = (message) => ({ ok: false, message });
export function pickSkyFile(files, size = '2k') {
  const got = pickSize(files?.hdri, size, 'hdr');
  if (!got) return no('Poly Haven has no sky photo file for this one that the page can use.');
  const { url, md5: sum } = bare(got.file);   // here `size` is the size's name; the bytes are totalBytes
  return { ok: true, size: got.size, url, md5: sum, totalBytes: got.file.size };
}
export function pickMaterialFiles(files, size = SHARP) {
  const colour = pickSize(files?.Diffuse, size, 'jpg');
  if (!colour) return no('Poly Haven has no colour picture for this material that the page can use.');
  const map = (name) => { const got = pickSize(files[name], colour.size, 'jpg'); return got ? bare(got.file) : null; };
  const out = { ok: true, size: colour.size, colour: bare(colour.file), normal: map('nor_gl'), arm: map('arm') };
  out.totalBytes = [out.colour, out.normal, out.arm].reduce((n, f) => n + (f?.size ?? 0), 0);
  return out;
}
export function pickThingFiles(files, size = SHARP) {
  const got = pickSize(files?.gltf, size, 'gltf');
  if (!got) return no('Poly Haven has no model file for this thing that the page can use.');
  const include = Object.entries(isObject(got.file.include) ? got.file.include : {});
  if (!include.every(([, f]) => goodFile(f))) return no('Part of this thing is missing at Poly Haven, so it cannot be used.');
  const parts = include.map(([path, f]) => ({ path, ...bare(f) }));
  return { ok: true, size: got.size, gltf: bare(got.file), parts, totalBytes: parts.reduce((n, p) => n + p.size, got.file.size) };
}

// ---- MD5 (RFC 1321), because the browser's own crypto has none. Used only to check a download against the service's list. ----
const SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const SINES = Int32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0);
export function md5(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const h = new Int32Array([0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476]), m = new Int32Array(16);
  const block = (from, at) => {
    for (let i = 0; i < 16; i++) { const o = at + i * 4; m[i] = from[o] | (from[o + 1] << 8) | (from[o + 2] << 16) | (from[o + 3] << 24); }
    let a = h[0], b = h[1], c = h[2], d = h[3];
    for (let i = 0; i < 64; i++) {
      const round = i >> 4;
      const f = round === 0 ? (b & c) | (~b & d) : round === 1 ? (d & b) | (~d & c) : round === 2 ? b ^ c ^ d : c ^ (b | ~d);
      const g = round === 0 ? i : round === 1 ? (5 * i + 1) & 15 : round === 2 ? (3 * i + 5) & 15 : (7 * i) & 15;
      const x = (a + f + SINES[i] + m[g]) | 0, s = SHIFTS[round * 4 + (i & 3)];
      a = d; d = c; c = b; b = (b + ((x << s) | (x >>> (32 - s)))) | 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d;
  };
  const whole = data.length - (data.length % 64);
  for (let at = 0; at < whole; at += 64) block(data, at);
  const rest = data.length - whole, tail = new Uint8Array(rest < 56 ? 64 : 128), v = new DataView(tail.buffer);
  tail.set(data.subarray(whole));
  tail[rest] = 0x80;
  v.setUint32(tail.length - 8, (data.length * 8) >>> 0, true);
  v.setUint32(tail.length - 4, Math.floor(data.length / 0x20000000), true);
  for (let at = 0; at < tail.length; at += 64) block(tail, at);
  return [...h].map((word) => [0, 8, 16, 24].map((s) => ((word >>> s) & 255).toString(16).padStart(2, '0')).join('')).join('');
}
export const checkMd5 = (bytes, hex) => typeof hex === 'string' && md5(bytes) === hex.toLowerCase();

// ---- one self-contained .glb from a glTF description and its parts ----
const pad4 = (n) => (n + 3) & ~3;
const pictureType = (bytes) => (bytes[0] === 0x89 && bytes[1] === 0x50 ? 'image/png' : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg'
  : bytes[0] === 0x52 && bytes[8] === 0x57 ? 'image/webp' : null);
// gltfJson = the parsed .gltf; parts = Map of the relative path it names -> Uint8Array. The same input always gives the same bytes (the
// model's id is the hash of them). Throws an Error with a plain message.
export function packGlb(gltfJson, parts) {
  if (!isObject(gltfJson)) throw new Error('That model file is damaged: its description cannot be read.');
  const json = structuredClone(gltfJson), blocks = [];
  let length = 0;
  const push = (b) => { const at = length; blocks.push([at, b]); length = pad4(at + b.length); return at; };
  const part = (uri) => {
    let path = uri;
    if (typeof uri === 'string' && !parts.has(path)) { try { path = decodeURIComponent(uri); } catch { /* keep it as written */ } }
    const bytes = parts.get(path);
    if (!bytes) throw new Error('Part of that model is missing, so it cannot be used.');
    return bytes;
  };
  const bases = (json.buffers ?? []).map((b) => {
    const bytes = part(b.uri);
    if (!(bytes.length >= b.byteLength)) throw new Error('That model file is damaged: part of its data is missing.');
    return push(bytes.subarray(0, b.byteLength));
  });
  const views = (json.bufferViews ?? []).map((v) => {
    if (bases[v.buffer] === undefined) throw new Error('That model file is damaged: part of its data is missing.');
    return { ...v, buffer: 0, byteOffset: (v.byteOffset ?? 0) + bases[v.buffer] };
  });
  if (json.images) json.images = json.images.map((img) => {
    if (img.uri === undefined) return img;   // already inside a buffer
    const { uri, ...rest } = img, bytes = part(uri), mimeType = rest.mimeType ?? pictureType(bytes);
    if (!mimeType) throw new Error('A picture inside that model cannot be read (only PNG, JPG and WebP pictures work).');
    views.push({ buffer: 0, byteOffset: push(bytes), byteLength: bytes.length });
    return { ...rest, mimeType, bufferView: views.length - 1 };
  });
  json.bufferViews = views;
  json.buffers = [{ byteLength: length }];
  const bin = new Uint8Array(length);
  for (const [at, b] of blocks) bin.set(b, at);
  return writeGlb(json, bin);
}

// ---- the service, with what was already downloaded kept ----
// get(url, init) works like the browser's own request function. keepGet(key) -> the kept value or nothing; keepPut(key, value) keeps a
// Uint8Array or a string. Both may be async, and either may fail: the asset still arrives, it is only downloaded again next time.
export function createPolyhaven({ fetch: get, keepGet = async () => null, keepPut = async () => false, now = Date.now } = {}) {
  const kept = async (key) => { try { return await keepGet(key); } catch { return null; } };
  const keep = async (key, value) => { try { await keepPut(key, value); } catch { /* nothing kept: downloaded again next time */ } };

  async function download(url) {
    if (!allowedUrl(url)) throw new Plain('That address is not one of Poly Haven\'s, so nothing was asked.');
    let answer;
    try { answer = await get(url, { method: 'GET', credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT_MS) }); }
    catch { throw new Plain('Poly Haven could not be reached. Check your internet connection and try again.'); }
    if (answer.url && !allowedUrl(answer.url)) throw new Plain('Poly Haven sent the request somewhere else, so it was stopped.');
    if (answer.status === 429) throw new Plain('Poly Haven is busy. Wait a minute and try again.');
    if (answer.status === 404) throw new Plain('Poly Haven no longer has that.');
    if (!answer.ok) throw new Plain('Poly Haven did not answer properly. Try again in a moment.');
    try { return new Uint8Array(await answer.arrayBuffer()); } catch { throw new Plain('The download from Poly Haven stopped part way. Try again.'); }
  }
  async function downloadJson(url) {
    const bytes = await download(url);
    try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Plain('Poly Haven sent an answer that cannot be read.'); }
  }
  // { at, value } kept as text, or null.
  async function keptRecord(key) {
    try { const r = JSON.parse(await kept(key)); return isObject(r) && Number.isFinite(r.at) && r.value ? r : null; } catch { return null; }
  }
  // A kept answer younger than LIST_AGE_MS is used as it is. An older one is asked for again, and still used when that fails.
  async function listed(key, make, force = false) {
    const old = await keptRecord(key), age = old ? now() - old.at : NaN;
    if (!force && age >= 0 && age < LIST_AGE_MS) return { value: old.value, fromKeep: true };
    try {
      const value = await make();
      await keep(key, JSON.stringify({ at: now(), value }));
      return { value, fromKeep: false };
    } catch (e) {
      if (old && !force) return { value: old.value, fromKeep: true };
      throw e;
    }
  }
  const listKey = (kind) => `ph-list-${TYPES[kind]}`;
  const entries = async (kind) => (await listed(listKey(kind), async () => {
    const out = shapeCatalogue(kind, await downloadJson(listUrl(kind)));
    if (!out.length) throw new Plain('Poly Haven sent an empty list. Try again in a moment.');
    return out;
  })).value;

  async function alreadyKept(f) {
    let v = await kept(`ph-${f.md5}`);
    if (v instanceof ArrayBuffer) v = new Uint8Array(v);
    return v instanceof Uint8Array && checkMd5(v, f.md5) ? v : null;
  }
  // The bytes of every file, in order. onStart(bytes to download) is called once, before anything is downloaded.
  async function filesOf(list, onStart) {
    const have = await Promise.all(list.map(alreadyKept));
    const todo = list.reduce((n, f, i) => n + (have[i] ? 0 : f.size), 0);
    if (todo) await onStart?.(todo);
    return Promise.all(list.map(async (f, i) => {
      if (have[i]) return have[i];
      const bytes = await download(f.url);
      if (!checkMd5(bytes, f.md5)) throw Object.assign(new Plain('The download from Poly Haven arrived damaged. Try again.'), { damaged: true });
      await keep(`ph-${f.md5}`, bytes);
      return bytes;
    }));
  }
  // Reads the asset's file list and hands it to `use`. A kept list that no longer matches the files is asked for once more.
  async function withFiles(id, use) {
    const key = `ph-files-${goodId(id)}`, make = async () => {
      const json = await downloadJson(filesUrl(id));
      if (!isObject(json)) throw new Plain('Poly Haven sent an answer that cannot be read.');
      return json;
    };
    const first = await listed(key, make);
    try { return await use(first.value); }
    catch (e) {
      if (!first.fromKeep || !e.damaged) throw e;
      return use((await listed(key, make, true)).value);
    }
  }
  const must = (picked) => { if (!picked.ok) throw new Plain(picked.message); return picked; };
  const safely = async (work) => {
    try { return { ok: true, ...(await work()) }; }
    catch (e) { return no(e instanceof Plain ? e.message : 'Something went wrong with that free asset. Try again.'); }
  };

  return {
    catalogue: (type) => safely(async () => ({ entries: await entries(kindOf(type)) })),
    // Poly Haven's own search, in its order. No words = the whole list.
    search: (words, type, limit) => safely(async () => {
      const kind = kindOf(type), all = await entries(kind);
      if (!String(words ?? '').trim()) return { entries: all };
      const json = await downloadJson(searchUrl(words, kind, limit)), byId = new Map(all.map((e) => [e.id, e]));
      if (!Array.isArray(json?.results)) throw new Plain('Poly Haven sent an answer that cannot be read.');
      return { entries: json.results.map((r) => byId.get(r?.slug)).filter(Boolean) };
    }),
    sky: (id, size = '2k', { onStart } = {}) => safely(() => withFiles(id, async (files) => {
      const f = must(pickSkyFile(files, size)), [bytes] = await filesOf([{ url: f.url, md5: f.md5, size: f.totalBytes }], onStart);
      return { id, size: f.size, bytes, totalBytes: f.totalBytes };
    })),
    material: (id, size = SHARP, { onStart } = {}) => safely(() => withFiles(id, async (files) => {
      const f = must(pickMaterialFiles(files, size)), maps = [f.colour, f.normal, f.arm];
      const got = await filesOf(maps.filter(Boolean), onStart);
      const [colour, normal, arm] = maps.map((m) => (m ? got.shift() : null));
      return { id, size: f.size, colour, normal, arm, mimeType: 'image/jpeg', totalBytes: f.totalBytes };
    })),
    thing: (id, size = SHARP, { onStart } = {}) => safely(() => withFiles(id, async (files) => {
      let f = must(pickThingFiles(files, size));
      if (tooBigText(f.totalBytes)) f = must(pickThingFiles(files, LIGHT));   // too large with sharp pictures: the lighter ones
      const big = tooBigText(f.totalBytes);
      if (big) throw new Plain(big);
      const [text, ...rest] = await filesOf([f.gltf, ...f.parts], onStart);
      let glb;
      try { glb = packGlb(JSON.parse(new TextDecoder().decode(text)), new Map(f.parts.map((p, i) => [p.path, rest[i]]))); }
      catch { throw new Plain('That thing could not be put together, so it was not added.'); }
      const read = readModel(glb, `${id}.glb`);
      if (!read.ok) throw new Plain(read.message);
      const known = (await keptRecord(listKey('thing')))?.value;
      const name = (Array.isArray(known) && known.find((e) => e.id === id)?.name) || id.replace(/_/g, ' ');
      return { glb: read.glb, name, triangles: read.triangles, totalBytes: f.totalBytes, origin: { from: FROM, id, size: f.size } };
    })),
  };
}
