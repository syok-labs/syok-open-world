// Captured ground layer (Phase 6, browser-only first part): checks a Gaussian-splat file the user picked from their own device,
// works out the real-scale factor from one known distance, and builds/validates the world-file item that remembers it.
// Pure: no DOM, no three.js, no network. The file is a user-chosen local upload; this module only reads its HEADER (and for .spz
// the first 16 bytes after unzipping), so it never decodes points and a hostile file cannot make it allocate more than a few kilobytes.
// (The levelling fields rotation, groundPoint, levelled, levelMethod are named here but checked in src/splatlevel.mjs checkSplatLevels, called by world.mjs and ops.mjs, so this module stays import-free.)
// What the world file keeps: label 'captured', file name, format, point count, scale, a credit line. NOT the splat itself.

export const FORMATS = ['ply', 'splat', 'spz', 'ksplat'];
export const MAX_BYTES = 500 * 1024 * 1024;     // refuse files above this (about 2 million full-quality splats; compress to .spz for more)
export const MAX_POINTS = 3_000_000;            // refuse above this: a weak laptop cannot sort more every frame
export const MIN_POINTS = 100;                  // fewer is not a place
export const HEADER_BYTES = 64 * 1024;          // the browser reads only this much to inspect a file
export const SCALE_MIN = 0.01, SCALE_MAX = 1000; // same range the design note gives for the scale of a captured layer
export const KNOWN_MIN = 0.05, KNOWN_MAX = 1000; // the typed distance in metres
export const MIN_MEASURED = 1e-6;                // two clicks closer than this (in world units) are the same point
export const SPLAT_KIND = 'splat';
export const SPLAT_ID = 'captured-1';            // one captured layer to start with
export const DEFAULT_CREDIT = { source: 'own capture', licence: 'own capture, all rights kept by the person who took the photos' };

const SPLAT_BYTES = 32;      // the .splat format: 32 bytes per point
const PLY_SIZES = { char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
const PLY_NEEDED = ['x', 'y', 'z', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3', 'opacity'];
const fmtN = (n) => n.toLocaleString('en-US');

// Which scan an item (or an inspected file) means: two different scans can have one file name.
export const splatKeyOf = (item) => `splat:${item.format}:${item.count}:${item.fileName}`;

export const formatOf = (fileName) => {
  const m = /\.([A-Za-z0-9]+)$/.exec(String(fileName ?? ''));
  const ext = m ? m[1].toLowerCase() : '';
  return FORMATS.includes(ext) ? ext : null;
};
const refuse = (message) => ({ ok: false, message });
const limits = (count, size) => {
  if (size > MAX_BYTES) return `The file is ${Math.round(size / 1048576)} MB; the limit is ${MAX_BYTES / 1048576} MB. Compress it to .spz first.`;
  if (count > MAX_POINTS) return `The file has ${fmtN(count)} points; the limit is ${fmtN(MAX_POINTS)}. Thin it out or compress it first.`;
  if (count < MIN_POINTS) return `The file has only ${fmtN(count)} points; at least ${MIN_POINTS} are needed to be a place.`;
  return null;
};

// ---- .ply (binary little-endian, the Gaussian-splat layout every trainer writes) ----
export function parsePlyHeader(head, size) {
  const bytes = head instanceof Uint8Array ? head : new Uint8Array(head);
  const limit = Math.min(bytes.length, HEADER_BYTES);
  let text = '';
  for (let i = 0; i < limit; i++) text += String.fromCharCode(bytes[i]);
  const endMark = /end_header\r?\n/.exec(text);
  if (!text.startsWith('ply') || !endMark) return refuse('This is not a .ply file the page can read (no complete header found).');
  const headerLen = endMark.index + endMark[0].length;
  const lines = text.slice(0, endMark.index).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('comment') && !l.startsWith('obj_info'));
  if (lines[0] !== 'ply') return refuse('This is not a .ply file the page can read.');
  if (lines[1] !== 'format binary_little_endian 1.0') return refuse('Only binary little-endian .ply files are read (this one is ASCII or big-endian).');
  let count = null, stride = 0, firstElement = true, inVertex = false;
  const names = [];
  for (const l of lines.slice(2)) {
    const p = l.split(/\s+/);
    if (p[0] === 'element') {
      if (!firstElement) break;       // the point data must come first, so everything after it is ignored
      if (p[1] !== 'vertex' || !/^\d+$/.test(p[2] ?? '')) return refuse('The first element of the .ply must be "vertex" with a whole number of points.');
      count = Number(p[2]); inVertex = true; firstElement = false;
    } else if (p[0] === 'property' && inVertex) {
      if (p[1] === 'list') return refuse('A .ply with list properties on its points is not a splat file.');
      const sz = PLY_SIZES[p[1]];
      if (!sz || !p[2]) return refuse(`The .ply has a property type the page does not know (${p[1]}).`);
      names.push(p[2]); stride += sz;
    } else if (p[0] !== 'property') return refuse(`Unexpected line in the .ply header: "${l.slice(0, 40)}".`);
  }
  if (count === null) return refuse('The .ply has no points.');
  const missing = PLY_NEEDED.filter((n) => !names.includes(n));
  if (missing.length) return refuse(`This .ply is a plain point cloud, not a Gaussian splat (missing ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? ', ...' : ''}).`);
  const lim = limits(count, size); if (lim) return refuse(lim);
  if (size < headerLen + count * stride) return refuse('The file is shorter than its header says, so it is cut off or damaged.');
  return { ok: true, format: 'ply', count, stride, headerBytes: headerLen };
}

// ---- .splat (32 bytes per point, no header) ----
export function parseSplatSize(size) {
  if (!Number.isInteger(size) || size <= 0) return refuse('The file is empty.');
  if (size % SPLAT_BYTES !== 0) return refuse(`A .splat file is made of 32-byte points; this one's size is not a multiple of 32, so it is damaged or another format.`);
  const count = size / SPLAT_BYTES;
  const lim = limits(count, size); if (lim) return refuse(lim);
  return { ok: true, format: 'splat', count };
}

// ---- .ksplat (GaussianSplats3D's packed layout: a 4096 byte header, then 1024 bytes for each section, then the points) ----
// The reader takes memory for the numbers a header claims and stops dead on numbers that disagree, so every one of them must fit the file
// and each other before it sees the file. Byte sizes are those of the pinned reader (Spark 2.4.0, ksplat.rs).
const KS_SECTIONS = 60;                                            // all section headers must sit in the first 64 KB, which is what is read here
const KS_POINT = [[44, 4], [24, 2], [24, 1]], KS_SH = [0, 9, 24, 45];   // per packing level: bytes a point, bytes a colour-detail number
export function parseKsplatHeader(head, size) {
  if (!head || head.length < 4096 || size < 4096) return refuse('The .ksplat file is too short to have a header.');
  const dv = new DataView(head.buffer, head.byteOffset, head.byteLength), u32 = (at) => dv.getUint32(at, true);
  const major = head[0], minor = head[1], sections = u32(4), used = u32(8), count = u32(16), packing = dv.getUint16(20, true);
  if (major !== 0 || minor < 1 || packing > 2) return refuse('This is not an .ksplat file this page can read.');
  if (sections < 1 || 4096 + sections * 1024 > size) return refuse('The .ksplat file is cut off or damaged.');
  const lim = limits(count, size); if (lim) return refuse(lim);
  if (sections > KS_SECTIONS) return refuse(`This .ksplat is split into more parts than the page reads (the limit is ${KS_SECTIONS}).`);
  if (4096 + sections * 1024 > head.length || used > sections) return refuse('The .ksplat file is damaged.');
  let room = 0, listed = 0, bytes = 4096 + sections * 1024;
  for (let i = 0; i < sections; i++) {
    const at = 4096 + i * 1024, points = u32(at), most = u32(at + 4), bucketSize = u32(at + 8), buckets = u32(at + 12);
    const bucketBytes = dv.getUint16(at + 20, true), full = u32(at + 32), partial = u32(at + 36), sh = dv.getUint16(at + 40, true);
    if ((room += most) > MAX_POINTS * 2) return refuse('The .ksplat file says it holds far more than it can. It was not opened.');
    if (points > most || sh > 3 || buckets > MAX_POINTS || full > buckets || partial > buckets || full * bucketSize > MAX_POINTS * 2) return refuse('The .ksplat file is damaged: its parts do not agree.');
    listed += points;
    bytes += most * (KS_POINT[packing][0] + KS_SH[sh] * KS_POINT[packing][1]) + buckets * bucketBytes + partial * 4;
  }
  if (listed > count) return refuse('The .ksplat file is damaged: its parts hold more points than it says.');
  if (bytes > size) return refuse('The .ksplat file is shorter than its header says, so it is cut off or damaged.');
  return { ok: true, format: 'ksplat', count };
}

// ---- .spz (gzip, then a 16-byte header: 'NGSP', version, points, SH degree, fractional bits, flags, reserved) ----
export function parseSpzHeader(raw, size) {
  if (!raw || raw.length < 16) return refuse('The .spz file is too short to have a header.');
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  if (dv.getUint32(0, true) !== 0x5053474e) return refuse('This is not an .spz file (the magic number is wrong).');
  const version = dv.getUint32(4, true), count = dv.getUint32(8, true), sh = raw[12];
  if (version < 1 || version > 4) return refuse(`This .spz is version ${version}; the page reads versions 1 to 4.`);
  if (sh > 4) return refuse('This .spz declares an impossible colour detail level.');
  const lim = limits(count, size); if (lim) return refuse(lim);
  return { ok: true, format: 'spz', count, version };
}

// First 16 bytes of a gzip stream, unzipped with the browser's (or Node's) own DecompressionStream; the rest is never unzipped.
export async function unzipPrefix(head, n = 16) {
  if (typeof DecompressionStream === 'undefined') return null;
  const ds = new DecompressionStream('gzip');
  const w = ds.writable.getWriter();
  w.write(head).catch(() => {}); w.close().catch(() => {});
  const r = ds.readable.getReader();
  const out = new Uint8Array(n); let got = 0;
  try {
    while (got < n) {
      const { value, done } = await r.read();
      if (done) break;
      const take = Math.min(value.length, n - got); out.set(value.subarray(0, take), got); got += take;
    }
  } catch { /* a cut stream after the first bytes is expected: only the prefix is wanted */ }
  try { await r.cancel(); } catch { /* ignore */ }
  return got >= n ? out : null;
}

// head: the first HEADER_BYTES of the file (Uint8Array); size: the whole file's byte length. Never throws.
export async function inspectSplat({ fileName, head, size, ksplat = false }) {   // ksplat: only the Captured panel reads that one
  try {
    const format = formatOf(fileName);
    if (!format || (format === 'ksplat' && !ksplat)) return refuse('Pick a .ply, .splat or .spz file.');
    if (!Number.isFinite(size) || size <= 0) return refuse('The file is empty.');
    if (size > MAX_BYTES) return refuse(limits(1, size));
    let r;
    if (format === 'ply') r = parsePlyHeader(head, size);
    else if (format === 'splat') r = parseSplatSize(size);
    else if (format === 'ksplat') r = parseKsplatHeader(head, size);
    else {
      if (!head || head.length < 2 || head[0] !== 0x1f || head[1] !== 0x8b) return refuse('This .spz is not zipped the way .spz files are (no gzip marker).');
      const raw = await unzipPrefix(head);
      r = raw ? parseSpzHeader(raw, size) : refuse('The .spz header could not be read (damaged, or this browser cannot unzip).');
    }
    return r.ok ? { ...r, fileName: safeName(fileName), size, message: `${fmtN(r.count)} points, ${r.format}, ${(size / 1048576).toFixed(1)} MB.` } : r;
  } catch (e) { return refuse(`Could not read that file: ${e.message}`); }
}

// What to say when the reader gives up part way: its own words ("unreachable") mean nothing to the person.
export const DAMAGED_SCAN = 'This scan is damaged: the reader could not finish it.';
export function readFailure(error) {
  const message = String(error?.message ?? error ?? '');
  return /unreachable|out of bounds|call stack|too much recursion|capacity overflow|Worker terminate/i.test(message) ? DAMAGED_SCAN : message;
}

// A file name with no folders and no control characters, short enough for the world file.
export const safeName = (name) => String(name ?? '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120) || 'captured';

// ---- real scale: the person clicks two points on the splat and types the real distance between them, in metres ----
// measured: distance between the two clicked points as drawn NOW (already includes `current`), in world units.
// Returns { ok, scale, factor } or { ok:false, message }. Absurd answers are refused, never clamped.
export function scaleFromDistance({ measured, known, current = 1 }) {
  if (![measured, known, current].every(Number.isFinite)) return refuse('Pick two points and type a distance in metres first.');
  if (!(known >= KNOWN_MIN && known <= KNOWN_MAX)) return refuse(`The real distance must be between ${KNOWN_MIN} and ${KNOWN_MAX} metres.`);
  if (!(current >= SCALE_MIN && current <= SCALE_MAX)) return refuse('The current scale is outside the allowed range.');
  if (!(measured > MIN_MEASURED)) return refuse('The two points are the same spot. Click two different points.');
  const factor = known / measured, scale = current * factor;
  if (!(scale >= SCALE_MIN && scale <= SCALE_MAX)) return refuse(`That would make the scale ${scale < SCALE_MIN ? 'under ' + SCALE_MIN : 'over ' + SCALE_MAX} (a factor of ${Number(factor.toPrecision(3))}). Check the distance you typed and the two points you clicked.`);
  return { ok: true, scale: Number(scale.toPrecision(9)), factor };
}
export const distance = (a, b) => (Array.isArray(a) && Array.isArray(b) && a.length === 3 && b.length === 3 ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : NaN);

// ---- the world-file item ----
const ITEM_FIELDS = ['id', 'kind', 'label', 'fileName', 'format', 'count', 'position', 'scale', 'scaleSet', 'knownMetres', 'hidden', 'credit', 'rotation', 'groundPoint', 'levelled', 'levelMethod'];
export function checkSplatItem(it) {
  if (!it || typeof it !== 'object' || Array.isArray(it)) return 'a captured item must be an object';
  const u = Object.keys(it).find((k) => !ITEM_FIELDS.includes(k)); if (u) return `unknown field "${u}"`;
  if (it.kind !== SPLAT_KIND) return `kind must be "${SPLAT_KIND}"`;
  if (it.id !== SPLAT_ID) return `id must be "${SPLAT_ID}" (one captured layer for now)`;
  if (it.label !== 'captured') return 'label must be "captured"';
  if (typeof it.fileName !== 'string' || !it.fileName || it.fileName.length > 120 || /[\\/\u0000-\u001f]/.test(it.fileName)) return 'fileName must be a plain file name (no folders)';
  if (!FORMATS.includes(it.format) || formatOf(it.fileName) !== it.format) return 'format must be ply, splat, spz or ksplat and match the file name';
  if (!Number.isInteger(it.count) || it.count < MIN_POINTS || it.count > MAX_POINTS) return `count must be a whole number from ${MIN_POINTS} to ${MAX_POINTS}`;
  if (!Array.isArray(it.position) || it.position.length !== 3 || !it.position.every(Number.isFinite) || it.position.some((v) => Math.abs(v) > 100000)) return 'position must be three finite numbers';
  if (!Number.isFinite(it.scale) || it.scale < SCALE_MIN || it.scale > SCALE_MAX) return `scale must be from ${SCALE_MIN} to ${SCALE_MAX}`;
  if (it.scaleSet !== undefined && typeof it.scaleSet !== 'boolean') return 'scaleSet must be true or false';
  if (it.knownMetres !== undefined && !(Number.isFinite(it.knownMetres) && it.knownMetres >= KNOWN_MIN && it.knownMetres <= KNOWN_MAX)) return 'knownMetres is outside the allowed range';
  if (it.hidden !== undefined && typeof it.hidden !== 'boolean') return 'hidden must be true or false';
  const c = it.credit;
  if (!c || typeof c !== 'object' || Array.isArray(c)) return 'a credit (source and licence) is required, like map credits';
  if (Object.keys(c).some((k) => !['source', 'licence'].includes(k))) return 'credit holds only source and licence';
  for (const k of ['source', 'licence']) if (typeof c[k] !== 'string' || !c[k].trim() || c[k].length > 300) return `credit ${k} must be a short non-empty text`;
  return null;
}

export function makeSplatItem({ fileName, format, count, scale = 1, scaleSet = false, knownMetres, hidden = false, position = [0, 0, 0], credit = DEFAULT_CREDIT }) {
  const item = { id: SPLAT_ID, kind: SPLAT_KIND, label: 'captured', fileName: safeName(fileName), format, count, position: [...position], scale, scaleSet, hidden, credit: { source: String(credit.source ?? '').trim(), licence: String(credit.licence ?? '').trim() } };
  if (scaleSet && knownMetres !== undefined) item.knownMetres = knownMetres;
  const bad = checkSplatItem(item); if (bad) throw new Error(bad);
  return item;
}
// The internal operation the panel applies (one op = one Undo step). item null removes the captured layer.
// terrain (optional): the collision proxy (src/splatproxy.mjs), a heightgrid labelled captured; null takes the proxy away; left out keeps the proxy as it is.
// Removing the captured layer (item null) always takes its proxy with it. The proxy itself is checked by checkProxyTerrain in src/ops.mjs.
export const setCapturedOp = (item, terrain) => {
  const op = { op: 'set_captured', item: item === null ? null : structuredClone(item) };
  if (terrain !== undefined) op.terrain = terrain === null ? null : structuredClone(terrain);
  return op;
};
export const checkSetCaptured = (o) => {
  const u = Object.keys(o).find((k) => k !== 'op' && k !== 'item' && k !== 'terrain'); if (u) return `unknown field "${u}" (allowed: item, terrain)`;
  if (o.item === null) return o.terrain ? 'a collision proxy needs a captured place to belong to' : null;
  return checkSplatItem(o.item);
};
// World check: at most one splat item, in the ground layer only, well formed.
export function checkSplatItems(layers) {
  const out = [];
  for (const [name, layer] of Object.entries(layers ?? {})) for (const it of layer?.items ?? []) {
    if (!it || it.kind !== SPLAT_KIND) continue;
    if (name !== 'ground') { out.push(`${name} item "${it.id}": a splat can only be in the ground layer`); continue; }
    const e = checkSplatItem(it); if (e) out.push(`ground item "${it.id}": ${e}`);
  }
  if ((layers?.ground?.items ?? []).filter((x) => x?.kind === SPLAT_KIND).length > 1) out.push('ground: only one captured splat is allowed for now');
  return out;
}
export const findSplatItem = (world) => (world?.layers?.ground?.items ?? []).find((x) => x?.kind === SPLAT_KIND) ?? null;

// One sentence for the panel, honest about what is and is not saved.
export function describeItem(it) {
  if (!it) return 'No captured place yet.';
  const scale = it.scaleSet ? `scale ${it.scale} (set from ${it.knownMetres} m)` : `scale ${it.scale}, not checked yet: the size is a guess until you set it`;
  const how = { up: 'levelled by a typed up direction', points: 'levelled by clicked ground points', auto: 'stood upright by the page' };
  const level = it.levelled ? `${how[it.levelMethod]} (ground at height 0)` : 'not levelled (the ground may be tilted)';
  return `${it.fileName}: ${fmtN(it.count)} points, labelled captured, ${scale}, ${level}.`;
}
