// Which model files can be brought in, and the checks made BEFORE a file is read by a 3D reader. Pure: no DOM, no three.js, no network.
// A file a person opens is not trusted: it has a size limit, numbers inside it that decide how much memory is taken are checked first,
// and a file can never point the page at another address (site/editor/model-convert.js only answers with the other files picked with it).
import { MAX_MODEL_BYTES, MAX_TRIANGLES } from './glbimport.mjs';

export const PLAIN_EXT = ['glb', 'gltf'];                 // read as they are
export const CONVERT_EXT = ['obj', 'stl', 'fbx'];         // turned into a GLB in the page first
export const SIDE_EXT = ['mtl', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'];   // files that travel with an OBJ or FBX
export const MAX_FILES = 100;
export const MAX_FBX_UNPACKED = 400 * 1024 * 1024;        // what the packed lists inside an FBX may unpack to, together
export const MAX_CURVE_ORDER = 16;                        // how smooth a drawn curve in an FBX may say it is (real files: 2 to 5)
export const PICTURE_SIDE = 2048;                         // larger pictures are made this small
export const ACCEPT = [...PLAIN_EXT, ...CONVERT_EXT, ...SIDE_EXT].map((e) => `.${e}`).join(',');
export const LIMITS_TEXT = 'You can bring in a GLB, glTF, OBJ, STL or FBX model, up to 50 MB with its pictures and up to 1,000,000 triangles. '
  + 'For an OBJ, pick the .obj, its .mtl and its pictures together. TGA, TIFF and PSD pictures cannot be read.';

export const extOf = (name) => /\.([a-z0-9]+)$/i.exec(String(name ?? ''))?.[1].toLowerCase() ?? '';
export const baseName = (path) => String(path ?? '').split(/[?#]/)[0].split(/[\\/]/).pop();
const mb = (n) => `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`;
const fmt = (n) => n.toLocaleString('en-US');
const no = (message) => ({ ok: false, message });

// files: [{ name, size }]. Sorts what was picked or dropped into the one model and the files that go with it.
export function sortModelFiles(files) {
  const list = [...(files ?? [])];
  if (!list.length) return no('No file was chosen.');
  if (list.length > MAX_FILES) return no(`That is too many files at once (the limit is ${MAX_FILES}).`);
  const models = list.filter((f) => [...PLAIN_EXT, ...CONVERT_EXT].includes(extOf(f.name)));
  if (!models.length) return no('Pick a .glb, .gltf, .obj, .stl or .fbx file (for an OBJ, pick its .mtl and pictures with it).');
  if (models.length > 1) return no('Pick one model at a time: these files hold more than one model.');
  const main = models[0], sides = list.filter((f) => f !== main && SIDE_EXT.includes(extOf(f.name))), left = list.filter((f) => f !== main && !sides.includes(f));
  const total = [main, ...sides].reduce((n, f) => n + (f.size || 0), 0);
  if (sides.length && total > MAX_MODEL_BYTES) return no(`Those files are too large together (${mb(total)}; the limit is ${mb(MAX_MODEL_BYTES)}).`);
  return { ok: true, main, sides, left: left.map((f) => f.name), convert: CONVERT_EXT.includes(extOf(main.name)) };
}

// A binary STL says how many triangles it holds; a reader takes memory for that number, so it must fit the file.
export function checkStl(bytes) {
  if (bytes.length < 15) return no('That file is too short to be an STL model.');
  const count = bytes.length >= 84 ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(80, true) : -1;
  const binary = count >= 0 && 84 + count * 50 === bytes.length;
  if (!binary) {
    // The reader takes a file as text only when exactly "solid" starts within its first five bytes. Anything else it reads as binary,
    // with the triangle count at byte 80 believed, so the same rule is used here.
    const text = [0, 1, 2, 3, 4].some((at) => String.fromCharCode(...bytes.subarray(at, at + 5)) === 'solid');
    if (!text || bytes.subarray(0, 512).includes(0)) return no('That STL file is damaged: its size does not match what it says is inside.');
    return { ok: true, binary: false };
  }
  if (!count) return no('That model has nothing to show (no triangles).');
  if (count > MAX_TRIANGLES) return no(`That model is too detailed (${fmt(count)} triangles; the limit is ${fmt(MAX_TRIANGLES)}). Make it simpler first, then import it.`);
  return { ok: true, binary: true, triangles: count };
}

const FBX_MAGIC = 'Kaydara FBX Binary  \u0000';
const ELEMENT = { f: 4, d: 8, l: 8, i: 4, b: 1, c: 1 }, SCALAR = { Y: 2, C: 1, B: 1, I: 4, F: 4, D: 8, L: 8 };
const DAMAGED = 'That FBX file is damaged.';
const TOO_SMOOTH = 'That FBX file holds a curve far more complex than a real one. It was not opened.';
// A curve is worked out from its "Order" property, in a loop as long as that number says. No curve is ever needed for a model, so the
// property is renamed: the reader then finds no order and leaves the curve empty.
// -> {} when there is none, or { bytes (a changed copy to read instead), curves (how many) }.
function dropCurves(bytes, spots) {
  if (!spots.length) return {};
  const out = bytes.slice();
  for (const at of spots) out[at] = 0x78;                       // "Order" -> "Ordex"
  return { bytes: out, curves: spots.length };
}
const orderTooHigh = (value) => parseInt(value, 10) > MAX_CURVE_ORDER;

// A text FBX: its reader takes a property from a line that starts with tabs and then its name.
function checkTextFbx(bytes) {
  const text = new TextDecoder().decode(bytes.subarray(0, 4096));
  if (!/FBXHeaderExtension|; FBX /.test(text)) return no('That file is not an FBX model this page can read.');
  const spots = [];
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  for (let line = bom; line < bytes.length;) {
    let p = line;
    while (bytes[p] === 9) p++;
    let end = p;
    while (end < bytes.length && bytes[end] !== 10 && bytes[end] !== 13) end++;
    if (bytes[p] === 79 && String.fromCharCode(...bytes.subarray(p, p + 6)) === 'Order:') {
      if (orderTooHigh(new TextDecoder().decode(bytes.subarray(p + 6, Math.min(end, p + 70))).trim().replace(/^"/, ''))) return no(TOO_SMOOTH);
      spots.push(p + 4);
    }
    line = end + 1;
  }
  return { ok: true, binary: false, ...dropCurves(bytes, spots) };
}

// A binary FBX is walked record by record exactly as three.js's reader walks it (site/vendor/three, FBXLoader BinaryParser), adding up
// what its lists would take once unpacked: a record this walk skipped, and the reader did not, would never be checked.
export function checkFbx(bytes) {
  const head = String.fromCharCode(...bytes.subarray(0, FBX_MAGIC.length));
  if (head !== FBX_MAGIC) return checkTextFbx(bytes);
  if (bytes.length < 27) return no('That FBX file is damaged (it is cut short).');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), version = v.getUint32(23, true), wide = version >= 7500;
  if (version < 6400) return no('That FBX file is too old to read. Save it again as FBX 2014 or newer.');
  const word = (at) => (wide ? Number(v.getBigUint64(at, true)) : v.getUint32(at, true));
  const w = wide ? 8 : 4, spots = [];
  // Where the reader stops looking for more records: the closing part of the file.
  const atFooter = (at) => (bytes.length % 16 === 0 ? ((at + 176) & ~0xf) >= bytes.length : at + 176 >= bytes.length);
  let unpacked = 0, nodes = 0;
  // -> { next: where the reader is afterwards, empty: it was the record that closes a list }
  const walk = (at, depth) => {
    if (depth > 64 || ++nodes > 500000) throw new Error('deep');
    const end = word(at), count = word(at + w), nameAt = at + 3 * w;
    let p = nameAt + 1 + v.getUint8(nameAt);
    if (p > bytes.length) throw new Error('cut');
    if (end === 0) return { next: p, empty: true };
    if (end > bytes.length || end <= at) throw new Error('cut');
    const zero = bytes.subarray(nameAt + 1, p).indexOf(0);
    const isOrder = new TextDecoder().decode(bytes.subarray(nameAt + 1, zero < 0 ? p : nameAt + 1 + zero)) === 'Order';
    const rAt = isOrder ? nameAt + 1 + bytes.subarray(nameAt + 1, p).indexOf(0x4f) + 4 : 0;   // the last letter of "Order", 4 after its "O"
    for (let i = 0; i < count; i++) {
      const type = String.fromCharCode(bytes[p++]);
      if (SCALAR[type]) {
        if (isOrder && i === 0 && orderTooHigh(scalar(type, p))) throw new Error('curve');
        p += SCALAR[type];
      } else if (type === 'S' || type === 'R') {
        const length = v.getUint32(p, true);
        if (isOrder && i === 0 && orderTooHigh(new TextDecoder().decode(bytes.subarray(p + 4, p + 4 + Math.min(length, 64))))) throw new Error('curve');
        p += 4 + length;
      } else if (ELEMENT[type]) {
        const length = v.getUint32(p, true), encoding = v.getUint32(p + 4, true), packed = v.getUint32(p + 8, true);
        unpacked += length * ELEMENT[type];
        if (unpacked > MAX_FBX_UNPACKED) throw new Error('big');
        if (isOrder && i === 0) throw new Error('curve');        // a list where one number belongs
        p += 12 + (encoding ? packed : length * ELEMENT[type]);
      } else throw new Error('cut');
      if (p > end) throw new Error('cut');
    }
    while (p < end) p = walk(p, depth + 1).next;
    if (p > end) throw new Error('cut');
    if (isOrder) spots.push(rAt);
    return { next: p, empty: false };
  };
  const scalar = (type, p) => (type === 'I' ? v.getInt32(p, true) : type === 'Y' ? v.getInt16(p, true) : type === 'L' ? Number(v.getBigInt64(p, true))
    : type === 'D' ? v.getFloat64(p, true) : type === 'F' ? v.getFloat32(p, true) : bytes[p]);
  try {
    for (let at = 27; at + 3 * w < bytes.length;) {
      const r = walk(at, 0); at = r.next;
      if (r.empty && atFooter(at)) break;
    }
  } catch (e) {
    if (e.message === 'big') return no('That FBX file says it holds far more than a model this size can. It was not opened.');
    if (e.message === 'curve') return no(TOO_SMOOTH);
    return no(DAMAGED);
  }
  return { ok: true, binary: true, unpacked, ...dropCurves(bytes, spots) };
}

// The only addresses a model reader may open: what is packed in the file, or one of the files picked with it (by name, whatever folder
// the model says). -> the address to use, or null when the file was not picked.
export function resolveSide(url, sides) {
  const u = String(url);
  if (/^(data|blob):/i.test(u)) return u;
  let name = baseName(u);
  try { name = decodeURIComponent(name); } catch { /* as written */ }
  return sides.get(name.toLowerCase()) ?? null;
}

// OBJ and STL files carry no unit, so a very large one is read as millimetres (STL) or centimetres (OBJ). FBX says its unit
// (cm per unit). -> { scale, note }
export function unitScale(ext, longest, fbxUnit) {
  if (ext === 'fbx') {
    const k = Number.isFinite(fbxUnit) && fbxUnit > 0 && fbxUnit <= 100000 ? fbxUnit / 100 : 0.01;
    return { scale: k, note: '' };
  }
  if (ext === 'stl' && longest > 30) return { scale: 0.001, note: 'Its numbers were read as millimetres.' };
  if (ext === 'obj' && longest > 100) return { scale: 0.01, note: 'Its numbers were read as centimetres.' };
  return { scale: 1, note: '' };
}
