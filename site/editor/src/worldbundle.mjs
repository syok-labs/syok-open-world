// A world file with everything in it (.world.zip): the world text, the imported 3D models and the captured scan. Pure: bytes in, bytes out.
//   manifest.json  { format:'syok-open-world-bundle', version:1, files:[{ path, kind:'model'|'scan', name, size, sha256 }], missing:[names] }
//   world.json     the world text, exactly as Save writes it
//   models/<sha256>.glb, scan/<sha256>.<ply|splat|spz>
//   credits.txt, only when the world has Sketchfab or Syok Community models: who to credit, for a person who opens the zip by hand (this page does not read it)
// A file that came from somebody else is not trusted: only the paths named in the manifest are read, each one is checked against its size and
// hash, and the world is checked like any other world.
import { zipStore } from './zip.mjs';
import { saveWorld, loadWorld } from './world.mjs';
import { creditsFileText } from './model-credits.mjs';
import { usedModels, MAX_MODEL_BYTES, readModel } from './glbimport.mjs';
import { MAX_BYTES as MAX_SCAN_BYTES, SPLAT_KIND, FORMATS } from './splatlayer.mjs';

export const BUNDLE_FORMAT = 'syok-open-world-bundle';
export const BUNDLE_VERSION = 1;
export const MAX_BUNDLE_BYTES = 800 * 1024 * 1024;
export const MAX_BUNDLE_FILES = 200;
const MAX_TEXT = 24 * 1024 * 1024;
const BAD = 'That file is not a world file from this page, or it is damaged. Nothing was changed.';

export const scanItem = (world) => (world?.layers?.ground?.items ?? []).find((it) => it && it.kind === SPLAT_KIND) ?? null;
/** The files a world needs beside its text. */
export function wantedFiles(world) {
  const models = new Map();
  for (const it of usedModels(world)) if (!models.has(it.model.hash)) models.set(it.model.hash, { hash: it.model.hash, name: it.model.name });
  const scan = scanItem(world);
  return { models: [...models.values()], scan: scan ? { name: scan.fileName, format: scan.format } : null };
}
export const needsBundle = (world) => { const w = wantedFiles(world); return w.models.length > 0 || !!w.scan; };
export const isZip = (head) => head?.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 3 && head[3] === 4;

export async function sha256Bytes(bytes) {
  return [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const enc = new TextEncoder(), dec = new TextDecoder('utf-8', { fatal: true });

/** models: [{ name, bytes }]; scan: { name, format, bytes } or null; missing: names of files that could not be found. */
export async function buildBundle(world, { models = [], scan = null, missing = [] } = {}) {
  const text = saveWorld(world);
  const files = [], entries = [];
  const add = async (kind, name, bytes, folder, ext) => {
    const sha256 = await sha256Bytes(bytes), path = `${folder}/${sha256}.${ext}`;
    if (files.some((f) => f.path === path)) return;
    files.push({ path, kind, name, size: bytes.length, sha256 }); entries.push({ name: path, data: bytes });
  };
  for (const m of models) await add('model', m.name, m.bytes, 'models', 'glb');
  if (scan) await add('scan', scan.name, scan.bytes, 'scan', scan.format);
  const manifest = { format: BUNDLE_FORMAT, version: BUNDLE_VERSION, files, missing };
  const credits = creditsFileText(world);
  return zipStore([{ name: 'manifest.json', data: enc.encode(JSON.stringify(manifest)) }, { name: 'world.json', data: enc.encode(text) }, ...entries,
    ...(credits ? [{ name: 'credits.txt', data: enc.encode(credits) }] : [])]);
}

// The list of files at the end of a zip. Only "stored" (0) and "deflate" (8) entries, no ZIP64, no encryption.
function directory(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= 0 && i >= bytes.length - 22 - 65535; i--) if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error(BAD);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count > MAX_BUNDLE_FILES + 3) throw new Error(BAD);
  const out = new Map();
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw new Error(BAD);
    const flags = view.getUint16(at + 8, true), method = view.getUint16(at + 10, true), packed = view.getUint32(at + 20, true), size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true), extra = view.getUint16(at + 30, true), comment = view.getUint16(at + 32, true), local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    out.set(name, { flags, method, packed, size, local });
    at += 46 + nameLength + extra + comment;
  }
  return out;
}
async function unpack(bytes, view, e, limit) {
  if (!e || e.flags & 1 || e.size > limit || e.local + 30 > bytes.length || view.getUint32(e.local, true) !== 0x04034b50) throw new Error(BAD);
  const start = e.local + 30 + view.getUint16(e.local + 26, true) + view.getUint16(e.local + 28, true);
  if (start + e.packed > bytes.length) throw new Error(BAD);
  const data = bytes.subarray(start, start + e.packed);
  if (e.method === 0) { if (e.packed !== e.size) throw new Error(BAD); return data; }
  if (e.method !== 8) throw new Error(BAD);
  // a zip somebody packed again: unpacked a piece at a time, and stopped as soon as it is bigger than it said
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const out = new Uint8Array(e.size);
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > e.size) { await reader.cancel(); throw new Error(BAD); }
    out.set(value, at); at += value.length;
  }
  if (at !== e.size) throw new Error(BAD);
  return out;
}

/** -> { world, models: [{ hash, name, bytes }], scan: { name, format, bytes } | null, missing: [names] }. Throws a plain message. */
export async function readBundle(bytes) {
  if (bytes.length > MAX_BUNDLE_BYTES) throw new Error('That world file is too big to open here. Nothing was changed.');
  if (!isZip(bytes)) throw new Error(BAD);
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), dir = directory(bytes);
    const manifest = JSON.parse(dec.decode(await unpack(bytes, view, dir.get('manifest.json'), MAX_TEXT)));
    if (manifest?.format !== BUNDLE_FORMAT || !Array.isArray(manifest.files) || manifest.files.length > MAX_BUNDLE_FILES) throw new Error(BAD);
    if (manifest.version !== BUNDLE_VERSION) throw new Error('That world file was made by a newer version of this page. Reload the page and try again. Nothing was changed.');
    const world = loadWorld(dec.decode(await unpack(bytes, view, dir.get('world.json'), MAX_TEXT)));
    const want = wantedFiles(world), models = [];
    const seen = new Set();
    let scan = null, total = 0;
    for (const f of manifest.files) {
      if (!f || typeof f.name !== 'string' || !/^[0-9a-f]{64}$/.test(f.sha256) || !Number.isSafeInteger(f.size)) throw new Error(BAD);
      const isScan = f.kind === 'scan';
      if (seen.has(`${f.kind}:${f.sha256}`)) throw new Error(BAD);   // our own files list each one once; again and again would unpack it again and again
      seen.add(`${f.kind}:${f.sha256}`);
      if (!isScan && f.kind !== 'model') continue;
      total += f.size;
      if (total > MAX_BUNDLE_BYTES) throw new Error(BAD);
      const format = isScan ? String(f.path).split('.').pop() : 'glb';
      if (isScan && !FORMATS.includes(format)) throw new Error(BAD);
      const data = await unpack(bytes, view, dir.get(`${isScan ? 'scan' : 'models'}/${f.sha256}.${format}`), isScan ? MAX_SCAN_BYTES : MAX_MODEL_BYTES);
      if (data.length !== f.size || await sha256Bytes(data) !== f.sha256) throw new Error(BAD);
      if (isScan) { if (want.scan && want.scan.name === f.name && want.scan.format === format) scan = { name: f.name, format, bytes: data }; continue; }
      const wanted = want.models.find((m) => m.hash === f.sha256);
      if (!wanted) continue;                                       // a file the world does not use is not taken in
      if (!readModel(data, 'model.glb').ok) throw new Error(BAD);
      models.push({ hash: f.sha256, name: wanted.name, bytes: data });
    }
    const missing = [...want.models.filter((m) => !models.some((x) => x.hash === m.hash)).map((m) => m.name), ...(want.scan && !scan ? [want.scan.name] : [])];
    return { world, models, scan, missing };
  } catch (e) {
    throw new Error(/Nothing was changed\.$/.test(e.message) ? e.message : BAD);
  }
}

export const sizeWords = (n) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
/** "2 models and a captured scan", or '' for a world that needs no files. */
export function carriedWords(models, scan) {
  const parts = [models ? `${models} imported model${models === 1 ? '' : 's'}` : '', scan ? 'the captured scan' : ''].filter(Boolean);
  return parts.join(' and ');
}
