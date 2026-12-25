// Dig: a box of solid rock that a person places in the world and carves into caves, tunnels, arches and overhangs.
// Pure: no DOM, no three.js, no network, no clock and no random numbers. The field and the surface use only + - * /, sqrt and
// integer hashing, so the same strokes give the same numbers on every computer.
// A dig block is ONE optional item of the build layer:
//   { id, kind:'dig_block', label, position:[x,y,z] (middle of its base), rotationY?, size:[width,height,depth] (whole metres), strokes, name?, material? }
// The shape is stored as the list of strokes, never as the filled grid. A stroke is a flat list of numbers in the block's own
// metres (x and z from the middle, y up from the base): [code, radius, x,y,z] is a ball, [code, radius, x1,y1,z1, x2,y2,z2] a capsule.
// code: 0 carve, 1 fill, 2 cave, 3 tunnel, 4 arch, 5 overhang (2 to 5 carve, and remember which ready shape they came from).
import { TERRAIN_ID, TERRAIN_KIND, validateTerrain, sampleHeight } from './terrain.mjs';

export const DIG_KIND = 'dig_block';
export const CELL = 0.5;
export const MAX_BLOCKS = 4, MAX_STROKES = 200;
export const SIZE_MIN = Object.freeze([6, 4, 6]), SIZE_MAX = Object.freeze([32, 16, 32]), DEFAULT_SIZE = Object.freeze([12, 8, 12]);
export const RADIUS_MIN = 0.4, RADIUS_MAX = 8, REACH_MAX = 64, BRUSH_MIN = 0.5, BRUSH_MAX = 4;
export const CARVE = 0, FILL = 1;
export const SHAPES = Object.freeze({ cave: 2, tunnel: 3, arch: 4, overhang: 5 });
export const ROCK_COLOUR = '#8d857a';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r2 = (v) => Math.round(v * 100) / 100 || 0;
const r3 = (v) => Math.round(v * 1000) / 1000 || 0;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const isDigItem = (it) => !!it && it.kind === DIG_KIND;
export const digItems = (world) => (world?.layers?.build?.items ?? []).filter(isDigItem);

// ---------- checks ----------
const isVec = (p) => Array.isArray(p) && p.length === 3 && p.every(isNum) && p.every((v) => Math.abs(v) <= 100000);
export function strokeError(s) {
  if (!Array.isArray(s) || (s.length !== 5 && s.length !== 8) || !s.every(isNum)) return 'a stroke is 5 or 8 numbers';
  if (!Number.isInteger(s[0]) || s[0] < 0 || s[0] > 5) return 'a stroke starts with 0 to 5';
  if (s[1] < RADIUS_MIN || s[1] > RADIUS_MAX) return `a stroke radius is ${RADIUS_MIN} to ${RADIUS_MAX} metres`;
  for (let i = 2; i < s.length; i++) if (Math.abs(s[i]) > REACH_MAX) return `a stroke stays within ${REACH_MAX} metres of the block`;
  return null;
}
export function strokesError(list) {
  if (!Array.isArray(list)) return 'strokes must be a list';
  if (list.length > MAX_STROKES) return `a rock block takes at most ${MAX_STROKES} strokes`;
  for (const s of list) { const e = strokeError(s); if (e) return e; }
  return null;
}
export const sizeError = (s) => (Array.isArray(s) && s.length === 3 && s.every((v, i) => Number.isInteger(v) && v >= SIZE_MIN[i] && v <= SIZE_MAX[i])
  ? null : `size must be whole metres from ${SIZE_MIN.join(' x ')} to ${SIZE_MAX.join(' x ')}`);
const FIELDS = ['id', 'kind', 'label', 'position', 'rotationY', 'size', 'strokes', 'name', 'material'];
export function validateDigItem(it) {
  const unknown = Object.keys(it).find((k) => !FIELDS.includes(k));
  if (unknown) return `unknown field "${unknown}"`;
  if (!isVec(it.position)) return 'position must be [x,y,z] numbers';
  if (it.rotationY !== undefined && !isNum(it.rotationY)) return 'rotationY must be a number';
  return sizeError(it.size) ?? strokesError(it.strokes);
}
export function checkDigItems(layers) {
  const out = [];
  for (const [name, layer] of Object.entries(layers ?? {})) {
    const list = (Array.isArray(layer?.items) ? layer.items : []).filter(isDigItem);
    if (list.length && name !== 'build') out.push(`${name}: a rock block belongs in the build layer`);
    if (list.length > MAX_BLOCKS) out.push(`a world takes at most ${MAX_BLOCKS} rock blocks`);
    for (const it of list) { const err = validateDigItem(it); if (err) out.push(`${name} item "${it.id}": ${err}`); }
  }
  return out;
}

// ---------- the two operations (internal: the typed-words prompt never offers them) ----------
const badFields = (o, allowed) => { const u = Object.keys(o).filter((k) => k !== 'op' && !allowed.includes(k)); return u.length ? `unknown field "${u[0]}" (allowed: ${allowed.join(', ')})` : null; };
const hasId = (o) => (typeof o.id === 'string' && o.id && o.id.length <= 80 ? null : `${o.op} needs id`);
const optional = (v, check) => (v === undefined ? null : check(v));
export const checkAddDig = (o) => hasId(o) || badFields(o, ['id', 'position', 'size', 'rotationY', 'strokes'])
  || (isVec(o.position) ? null : 'position must be [x,y,z] numbers') || sizeError(o.size)
  || optional(o.rotationY, (v) => (isNum(v) ? null : 'rotationY must be a number')) || optional(o.strokes, strokesError) || true;
export const checkSetDig = (o) => hasId(o) || badFields(o, ['id', 'size', 'strokes', 'add'])
  || optional(o.size, sizeError) || optional(o.strokes, strokesError) || optional(o.add, strokesError)
  || (Object.keys(o).length > 2 ? null : 'set_dig needs something to change') || true;
const copy = (list) => list.map((s) => [...s]);
export function applyAddDig(world, o, i) {
  const items = world.layers.build.items;
  if (items.some((x) => x.id === o.id)) throw new Error(`operation ${i}: id "${o.id}" exists`);
  if (digItems(world).length >= MAX_BLOCKS) throw new Error(`operation ${i}: a world takes at most ${MAX_BLOCKS} rock blocks`);
  items.push({ id: o.id, kind: DIG_KIND, label: 'hand_made', position: [...o.position], ...(o.rotationY ? { rotationY: o.rotationY } : {}), size: [...o.size], strokes: copy(o.strokes ?? []) });
}
export function applySetDig(world, o, i) {
  const it = world.layers.build.items.find((x) => x.id === o.id && isDigItem(x));
  if (!it) throw new Error(`operation ${i}: no rock block "${o.id}"`);
  if (o.size) it.size = [...o.size];
  if (o.strokes) it.strokes = copy(o.strokes);
  if (o.add) {
    if (it.strokes.length + o.add.length > MAX_STROKES) throw new Error(`operation ${i}: a rock block takes at most ${MAX_STROKES} strokes`);
    it.strokes.push(...copy(o.add));
  }
}
export function freeDigId(world) {
  const used = new Set((world?.layers?.build?.items ?? []).map((i) => i.id));
  let n = 1;
  while (used.has(`dig-${n}`)) n++;
  return `dig-${n}`;
}

// ---------- the block's own directions ----------
// The same turn three.js makes for rotation.y. The quarter turns are exact, so a block that faces a side stays exact.
function cosSin(deg) {
  const d = ((deg % 360) + 360) % 360;
  if (d === 0) return [1, 0];
  if (d === 90) return [0, 1];
  if (d === 180) return [-1, 0];
  if (d === 270) return [0, -1];
  const a = (d * Math.PI) / 180;
  return [Math.cos(a), Math.sin(a)];
}
export function toWorld(item, x, y, z) {
  const [c, s] = cosSin(item.rotationY ?? 0), p = item.position;
  return [p[0] + x * c + z * s, p[1] + y, p[2] - x * s + z * c];
}
export function toLocal(item, x, y, z) {
  const [c, s] = cosSin(item.rotationY ?? 0), p = item.position, dx = x - p[0], dz = z - p[2];
  return [dx * c - dz * s, y - p[1], dx * s + dz * c];
}

// ---------- the field: below 0 is rock ----------
// Samples every CELL metres over the block, with one empty sample all round, so the surface is always closed.
const gridOf = (size) => ({ nx: size[0] / CELL + 3, ny: size[1] / CELL + 3, nz: size[2] / CELL + 3, x0: -size[0] / 2 - CELL, y0: -CELL, z0: -size[2] / 2 - CELL });

function hash(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const ease = (t) => t * t * (3 - 2 * t);
// Smooth lumps 0..1, one lump every `step` metres.
function noise(x, y, z, step) {
  const fx = x / step, fy = y / step, fz = z / step;
  const i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz);
  const u = ease(fx - i), v = ease(fy - j), w = ease(fz - k);
  const mix = (a, b, t) => a + (b - a) * t;
  return mix(mix(mix(hash(i, j, k), hash(i + 1, j, k), u), mix(hash(i, j + 1, k), hash(i + 1, j + 1, k), u), v),
    mix(mix(hash(i, j, k + 1), hash(i + 1, j, k + 1), u), mix(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u), v), w);
}

const bases = new Map();   // size -> { rock, rough }: the uncarved block and the lumps that roughen every stroke
function baseOf(size) {
  const key = size.join(',');
  let got = bases.get(key);
  if (got) return got;
  const g = gridOf(size), rock = new Float64Array(g.nx * g.ny * g.nz), rough = new Float64Array(rock.length);
  const [w, h, d] = size, round = Math.min(2, Math.min(w, h, d) / 3), taper = Math.min(2, Math.min(w, d) * 0.12);
  let n = 0;
  for (let k = 0; k < g.nz; k++) for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++, n++) {
    const x = g.x0 + i * CELL, y = g.y0 + j * CELL, z = g.z0 + k * CELL;
    const big = noise(x + 40, y, z + 40, 2.5), small = noise(x, y + 40, z, 1.2);
    rough[n] = (big - 0.5) * 0.5 + (small - 0.5) * 0.3;
    // a rounded box that narrows towards the top, its corners rounded above ground only, then eaten into by the lumps
    const t = clamp(y / h, 0, 1) * taper;
    const qx = Math.abs(x) - (w / 2 - t - round), qz = Math.abs(z) - (d / 2 - t - round);
    const qy = Math.max(y - (h - round), -1000);
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
    let v = Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - round;
    v += big * 1.1 + small * 0.35;
    v = Math.max(v, -y - 0.001);   // flat underneath
    if (i === 0 || j === 0 || k === 0 || i === g.nx - 1 || j === g.ny - 1 || k === g.nz - 1) v = Math.max(v, CELL);
    rock[n] = v;
  }
  got = { rock, rough };
  if (bases.size >= 4) bases.delete(bases.keys().next().value);
  bases.set(key, got);
  return got;
}

function applyStroke(f, rough, size, g, s) {
  const [code, r] = s, ax = s[2], ay = s[3], az = s[4];
  const bx = s.length === 8 ? s[5] : ax, by = s.length === 8 ? s[6] : ay, bz = s.length === 8 ? s[7] : az;
  const pad = r + 1.5;
  const lo = (a, b, o) => Math.max(1, Math.floor((Math.min(a, b) - pad - o) / CELL));
  const hi = (a, b, o, n) => Math.min(n - 2, Math.ceil((Math.max(a, b) + pad - o) / CELL));
  const dx = bx - ax, dy = by - ay, dz = bz - az, len2 = dx * dx + dy * dy + dz * dz;
  const fill = code === FILL, halfW = size[0] / 2 - 0.01, halfD = size[2] / 2 - 0.01, top = size[1] - 0.01;
  const i1 = hi(ax, bx, g.x0, g.nx), j1 = hi(ay, by, g.y0, g.ny), k1 = hi(az, bz, g.z0, g.nz);
  for (let k = lo(az, bz, g.z0); k <= k1; k++) for (let j = lo(ay, by, g.y0); j <= j1; j++) for (let i = lo(ax, bx, g.x0); i <= i1; i++) {
    const n = i + g.nx * (j + g.ny * k);
    const x = g.x0 + i * CELL, y = g.y0 + j * CELL, z = g.z0 + k * CELL;
    let t = len2 > 0 ? ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / len2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = x - ax - dx * t, py = y - ay - dy * t, pz = z - az - dz * t;
    const dist = Math.sqrt(px * px + py * py + pz * pz) - r + rough[n] * Math.min(1, r / 2);
    if (fill) {   // never outside the block's own box
      const box = Math.max(Math.abs(x) - halfW, -y - 0.001, y - top, Math.abs(z) - halfD);
      const v = dist > box ? dist : box;
      if (v < f[n]) f[n] = v;
    } else if (-dist > f[n]) f[n] = -dist;
  }
}

// Where two samples that are rock touch only across the diagonal of a small square, the surface would pinch into an edge shared
// by four faces. Making one more of the square rock keeps every edge shared by exactly two. Rock is only added, so this ends.
function unpinch(f, g) {
  const step = [1, g.nx, g.nx * g.ny], count = [g.nx, g.ny, g.nz];
  for (let again = true; again;) {
    again = false;
    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3, v = (axis + 2) % 3, du = step[u], dv = step[v];
      for (let c = 0; c < count[v] - 1; c++) for (let b = 0; b < count[u] - 1; b++) for (let a = 0; a < count[axis]; a++) {
        const n = a * step[axis] + b * du + c * dv;
        const p = f[n] < 0, q = f[n + du] < 0, r = f[n + dv] < 0, s = f[n + du + dv] < 0;
        if (p === s && q === r && p !== q) { f[p ? n + du : n] = -0.05; again = true; }
      }
    }
  }
}

// The block with its strokes applied, before unpinching. Strokes are applied one after another, so a list that only had strokes
// added starts from the one before and applies the new ones: the same numbers as doing all of them, and much quicker.
const applied = [];   // newest first: { size, strokes: each written out, f }
function carved(item) {
  const size = item.size.join(), each = item.strokes.map((s) => s.join());
  let from = null;
  for (const a of applied) if (a.size === size && a.strokes.length <= each.length && (!from || a.strokes.length > from.strokes.length) && a.strokes.every((s, i) => s === each[i])) from = a;
  const { rock, rough } = baseOf(item.size), g = gridOf(item.size), f = Float64Array.from(from ? from.f : rock);
  for (let i = from ? from.strokes.length : 0; i < item.strokes.length; i++) applyStroke(f, rough, item.size, g, item.strokes[i]);
  applied.unshift({ size, strokes: each, f });
  applied.length = Math.min(applied.length, 6);
  return f;
}

const fields = new Map();   // content -> { f, g }
// Writing the strokes out costs real time when it is asked for thousands of spots, so it is done once per list. A list is only ever
// replaced or added to, never edited in place, so its length and the size tell whether it still stands.
const keys = new WeakMap();
function contentKey(item) {
  const size = item.size.join(), got = keys.get(item.strokes);
  if (got && got.n === item.strokes.length && got.size === size) return got.key;
  const key = JSON.stringify([item.size, item.strokes]);
  keys.set(item.strokes, { n: item.strokes.length, size, key });
  return key;
}
export function fieldOf(item) {
  const key = contentKey(item);
  let got = fields.get(key);
  if (got) return got;
  const g = gridOf(item.size), { rough } = baseOf(item.size), f = Float64Array.from(carved(item));
  unpinch(f, g);
  got = { f, g };
  if (fields.size >= 6) fields.delete(fields.keys().next().value);
  fields.set(key, got);
  return got;
}

// Is this spot of the block's own space rock? Blends the eight samples round it, as the surface does.
export function rockAtLocal(item, x, y, z) {
  const { f, g } = fieldOf(item);
  const fx = (x - g.x0) / CELL, fy = (y - g.y0) / CELL, fz = (z - g.z0) / CELL;
  if (!(fx >= 0 && fy >= 0 && fz >= 0 && fx < g.nx - 1 && fy < g.ny - 1 && fz < g.nz - 1)) return false;
  const i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz), u = fx - i, v = fy - j, w = fz - k;
  const at = (a, b, c) => f[a + g.nx * (b + g.ny * c)];
  const mix = (a, b, t) => a + (b - a) * t;
  return mix(mix(mix(at(i, j, k), at(i + 1, j, k), u), mix(at(i, j + 1, k), at(i + 1, j + 1, k), u), v),
    mix(mix(at(i, j, k + 1), at(i + 1, j, k + 1), u), mix(at(i, j + 1, k + 1), at(i + 1, j + 1, k + 1), u), v), w) < 0;
}
// The dig block whose rock holds this spot of the world, or null. A spot in a cave or tunnel is not in rock.
export const rockAt = (world, x, y, z) => digItems(world).find((it) => rockAtLocal(it, ...toLocal(it, x, y, z))) ?? null;
// The dig block whose rock a straight move from a to b passes into (looked at every quarter metre), or null.
export function rockBetween(world, a, b) {
  if (!digItems(world).length) return null;
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], n = Math.min(2000, Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy + dz * dz) / 0.25)));
  for (let i = 0; i <= n; i++) { const hit = rockAt(world, a[0] + (dx * i) / n, a[1] + (dy * i) / n, a[2] + (dz * i) / n); if (hit) return hit; }
  return null;
}

// ---------- the surface ----------
// One point in every small cube that the surface passes through, at the average of where it crosses the cube's edges, and a four-sided
// face round every sample edge that goes from rock to air. Points are in the block's own space; faces turn their front to the air.
export function surfaceOfField(f, g) {
  const { nx, ny, nz } = g, cx = nx - 1, cy = ny - 1, cz = nz - 1;
  const point = new Int32Array(cx * cy * cz).fill(-1), positions = [], indices = [];
  const corner = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const val = new Array(8);
  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
    const n = i + nx * (j + ny * k);
    let mask = 0;
    for (let c = 0; c < 8; c++) { val[c] = f[n + corner[c]]; if (val[c] < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, count = 0;
    for (const [a, b] of EDGES) {
      if ((val[a] < 0) === (val[b] < 0)) continue;
      const t = val[a] / (val[a] - val[b]);
      sx += (a & 1) + ((b & 1) - (a & 1)) * t;
      sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
      sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
      count++;
    }
    point[i + cx * (j + cy * k)] = positions.length / 3;
    positions.push(g.x0 + (i + sx / count) * CELL, g.y0 + (j + sy / count) * CELL, g.z0 + (k + sz / count) * CELL);
  }
  const P = positions;
  const dist2 = (a, b) => (P[a * 3] - P[b * 3]) ** 2 + (P[a * 3 + 1] - P[b * 3 + 1]) ** 2 + (P[a * 3 + 2] - P[b * 3 + 2]) ** 2;
  const quad = (a, b, c, d) => { if (dist2(a, c) <= dist2(b, d)) indices.push(a, b, c, a, c, d); else indices.push(a, b, d, b, c, d); };
  const cell = (i, j, k) => point[i + cx * (j + cy * k)];
  for (let k = 0; k < cz; k++) for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
    const n = i + nx * (j + ny * k), here = f[n] < 0;
    // along x, y and z: the four cubes round the edge, in order round the axis
    if (j && k && here !== f[n + 1] < 0) {
      const a = cell(i, j - 1, k - 1), b = cell(i, j, k - 1), c = cell(i, j, k), d = cell(i, j - 1, k);
      if (here) quad(a, b, c, d); else quad(a, d, c, b);
    }
    if (i && k && here !== f[n + nx] < 0) {
      const a = cell(i - 1, j, k - 1), b = cell(i - 1, j, k), c = cell(i, j, k), d = cell(i, j, k - 1);
      if (here) quad(a, b, c, d); else quad(a, d, c, b);
    }
    if (i && j && here !== f[n + nx * ny] < 0) {
      const a = cell(i - 1, j - 1, k), b = cell(i, j - 1, k), c = cell(i, j, k), d = cell(i - 1, j, k);
      if (here) quad(a, b, c, d); else quad(a, d, c, b);
    }
  }
  return { positions, indices };
}
function normalsOf(positions, indices) {
  const n = new Array(positions.length).fill(0);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const p of [a, b, c]) { n[p] += x; n[p + 1] += y; n[p + 2] += z; }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.sqrt(n[i] * n[i] + n[i + 1] * n[i + 1] + n[i + 2] * n[i + 2]) || 1;
    n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
  }
  return n;
}

const surfaces = new Map();   // the same block gives back the same arrays, so the page only rebuilds what changed
export function digSurface(item) {
  const key = contentKey(item);
  let got = surfaces.get(key);
  if (got) return got;
  const { f, g } = fieldOf(item), { positions, indices } = surfaceOfField(f, g);
  got = { positions, indices, normals: normalsOf(positions, indices) };
  if (surfaces.size >= 8) surfaces.delete(surfaces.keys().next().value);
  surfaces.set(key, got);
  return got;
}

// ---------- the stand-in of plain boxes: for walking routes and level files ----------
// The body band (the first BODY metres) is what stops feet: fine squares, rock if it is rock anywhere at walking height.
// Above it, one metre bands of one metre squares. Boxes are in the block's own space.
export const BODY = 2;
function rectangles(cols, rows, solid) {
  const used = new Uint8Array(cols * rows), out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (used[r * cols + c] || !solid[r * cols + c]) continue;
    let w = 1, h = 1;
    while (c + w < cols && solid[r * cols + c + w] && !used[r * cols + c + w]) w++;
    grow: while (r + h < rows) { for (let x = c; x < c + w; x++) if (!solid[(r + h) * cols + x] || used[(r + h) * cols + x]) break grow; h++; }
    for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) used[y * cols + x] = 1;
    out.push([c, r, w, h]);
  }
  return out;
}
const boxCache = new Map();
export function digBoxes(item) {
  const key = contentKey(item);
  let got = boxCache.get(key);
  if (got) return got;
  const [w, h, d] = item.size, out = [];
  const band = (y0, y1, step, heights) => {
    const cols = Math.ceil(w / step), rows = Math.ceil(d / step), solid = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = -w / 2 + (c + 0.5) * step, z = -d / 2 + (r + 0.5) * step;
      solid[r * cols + c] = heights.some((y) => rockAtLocal(item, x, y, z)) ? 1 : 0;
    }
    for (const [c, r, cw, rh] of rectangles(cols, rows, solid)) out.push({ x0: -w / 2 + c * step, x1: -w / 2 + (c + cw) * step, y0, y1, z0: -d / 2 + r * step, z1: -d / 2 + (r + rh) * step });
  };
  band(0, BODY, 0.5, [0.75, 1.25, 1.75]);
  for (let y = BODY; y < h; y++) band(y, y + 1, 1, [y + 0.25, y + 0.75]);
  got = out;
  if (boxCache.size >= 8) boxCache.delete(boxCache.keys().next().value);
  boxCache.set(key, got);
  return got;
}

// ---------- ready-made shapes: each a list of strokes, sized to the block. +z is the block's front. ----------
export function shapeStrokes(name, size) {
  const code = SHAPES[name], [w, h, d] = size;
  if (code === undefined) return [];
  const s = (r, ...p) => [code, r2(clamp(r, RADIUS_MIN, RADIUS_MAX)), ...p.map(r2)];
  if (name === 'cave') {   // one mouth at the front, wider inside, floor at ground level
    const r = clamp(Math.min(w * 0.2, h * 0.32, d * 0.2), 1.2, 4), y = r * 0.6;
    return [s(r, 0, y, d / 2 + 1.5, 0, y, 0), s(r * 1.2, -r * 0.2, y, -r * 0.3)];
  }
  if (name === 'tunnel') {
    const r = clamp(Math.min(w * 0.18, h * 0.3), 1.1, 3.5), y = r * 0.6;
    return [s(r, 0, y, d / 2 + 2, 0, y, -d / 2 - 2)];
  }
  if (name === 'arch') {   // a wide way through, with the rock thinned in front and behind so that two legs and a top are left
    const r = clamp(Math.min(w * 0.33, h * 0.6), 1.5, 8), y = h * 0.2, trim = clamp(d * 0.28, 1, 8), out = [s(r, 0, y, d / 2 + 2, 0, y, -d / 2 - 2)];
    const step = trim * 1.3, rows = Math.ceil(h / step) + 1;
    for (const z of [d / 2, -d / 2]) for (let i = 0; i < rows; i++) { const at = (i * h) / (rows - 1); out.push(s(trim, -w / 2 - 1, at, z, w / 2 + 1, at, z)); }
    return out;
  }
  // overhang: the foot of the front is cut far back, so that the rock above juts out over it
  const r = clamp(Math.min(h * 0.42, d * 0.3), 1.2, 8), y = h * 0.24;
  return [s(r, -w / 2 - 2, y, d * 0.42, w / 2 + 2, y, d * 0.42), s(r * 0.8, -w / 2 - 2, y * 0.6, d * 0.27, w / 2 + 2, y * 0.6, d * 0.27), s(r, -w / 2 - 2, y * 0.7, d * 0.55, w / 2 + 2, y * 0.7, d * 0.55)];
}
export const shapesIn = (item) => Object.keys(SHAPES).filter((name) => item.strokes.some((s) => s[0] === SHAPES[name]));

// A bigger or smaller block with every stroke scaled with it, or null when it is already at the limit.
export function scaledDig(item, k) {
  const size = item.size.map((v, i) => clamp(Math.round(v * k), SIZE_MIN[i], SIZE_MAX[i]));
  if (size.every((v, i) => v === item.size[i])) return null;
  const f = size.map((v, i) => v / item.size[i]), rf = Math.min(...f) === 1 ? Math.max(...f) : k < 1 ? Math.min(...f) : Math.max(1, Math.min(...f));
  const strokes = item.strokes.map((s) => s.map((v, i) => (i === 0 ? v : i === 1 ? r2(clamp(v * rf, RADIUS_MIN, RADIUS_MAX)) : r2(clamp(v * f[(i - 2) % 3], -REACH_MAX, REACH_MAX)))));
  return { size, strokes };
}

// ---------- where a block stands ----------
export function groundAt(world, x, z) {
  const t = world?.layers?.ground?.items?.find((i) => i.id === TERRAIN_ID && i.kind === TERRAIN_KIND && !validateTerrain(i));
  if (!t) return 0;
  const [tx, ty, tz] = t.position ?? [0, 0, 0];
  return ty + sampleHeight(t, x - tx, z - tz);
}
// The lowest ground under the block, so that no edge of it floats.
export function baseY(world, x, z, size, rotationY = 0) {
  const at = { position: [x, 0, z], rotationY };
  let low = Infinity;
  for (const u of [-0.4, 0, 0.4]) for (const v of [-0.4, 0, 0.4]) { const p = toWorld(at, u * size[0], 0, v * size[2]); low = Math.min(low, groundAt(world, p[0], p[2])); }
  return r3(low);
}
export function addDigOp(world, x, z, { size = DEFAULT_SIZE, rotationY = 0, shape = null } = {}) {
  return { op: 'add_dig', id: freeDigId(world), position: [r3(x), baseY(world, x, z, size, rotationY), r3(z)], size: [...size], ...(rotationY ? { rotationY } : {}), strokes: shape ? shapeStrokes(shape, size) : [] };
}
export const overlaps = (item, x, z, reach = 0) => { const [lx, , lz] = toLocal(item, x, 0, z); return Math.abs(lx) <= item.size[0] / 2 + reach && Math.abs(lz) <= item.size[2] / 2 + reach; };

// ---------- words: the sentences read with no model ----------
const LEAD = '^(?:(?:please|now|can you|could you) )*';
const NAMES = '(cave|tunnel|(?:rock |stone )?arch|overhang|(?:rock|dig) block)';
const PLACE_PREP = '(behind|by|near|beside|next to|close to|in front of|at|on)';
const MAKE = new RegExp(`${LEAD}(add|put|make|create|build|dig|carve|cut|hollow out|give me|i want|i need) (?:me )?(?:(?:a|an|one|some|another) )?(?:(?:new|small|big|large|little|huge) )?${NAMES}`
  + `(?: (?:in|into|through|under) (?:(?:the|a|an|this|that) )?(hill|hillside|rock block|dig block|rock|block|cliff|mountain|it))?`
  + `(?: ${PLACE_PREP} (?:(?:the|a|an|my|that|this) )?((?:(?!and\\b)[a-z0-9' -]){1,40}))?(?: please)?$`);
const CARVE_ROCK = new RegExp(`${LEAD}(?:carve|dig|hollow out)(?: into)? (?:the|this|that) (?:rock block|dig block|rock|block|cliff)(?: please)?$`);
const SIZE_ASK = new RegExp(`${LEAD}make (?:the |this |that )?${NAMES} (?:(?:a bit|a little|much) )?(bigger|larger|smaller)(?: please)?$`);
const FILL_ASK = new RegExp(`${LEAD}(?:fill(?: in| up)?) (?:the |this |that )?${NAMES}(?: (?:in|back|up))?(?: please)?$`);
const REMOVE_ASK = new RegExp(`${LEAD}(?:remove|delete|get rid of|take away) (?:the |this |that )?${NAMES}(?: please)?$`);
const shapeWord = (name) => (/block$/.test(name) ? 'block' : name.replace(/^(?:rock|stone) /, ''));

// Returns an intent { verb:'make'|'size'|'fill'|'remove', shape, ... } or null. The world decides whether "the cave" means a dig block.
export function digIntent(sentence, world) {
  if (typeof sentence !== 'string' || sentence.length > 140) return null;
  const text = sentence.toLowerCase().replace(/[’]/g, "'").replace(/[.!?]+$/g, '').replace(/\s+/g, ' ').trim();
  const make = MAKE.exec(text);
  if (make) {
    const [, verb, name, into, prep, place] = make, shape = shapeWord(name);
    // "add an arch" is the built arch of the Build panel; a rock arch, or a carved or dug one, is ours
    if (name === 'arch' && !/^(?:carve|dig|cut|hollow out)$/.test(verb) && !into) return null;
    return { verb: 'make', shape, ...(into ? { into } : {}), ...(place ? { prep, place: place.trim() } : {}) };
  }
  if (CARVE_ROCK.test(text)) return { verb: 'make', shape: 'cave', into: 'rock' };
  const blocks = digItems(world);
  if (!blocks.length) return null;
  const size = SIZE_ASK.exec(text), fill = size ? null : FILL_ASK.exec(text), remove = size || fill ? null : REMOVE_ASK.exec(text);
  const m = size ?? fill ?? remove;
  if (!m) return null;
  const name = m[1], shape = shapeWord(name);
  if (name === 'arch' && !blocks.some((b) => shapesIn(b).includes('arch'))) return null;   // the built arch
  if (size) return { verb: 'size', shape, factor: size[2] === 'smaller' ? 0.8 : 1.25 };
  return { verb: fill ? 'fill' : 'remove', shape };
}

const SAY = { cave: 'a cave', tunnel: 'a tunnel', arch: 'a rock arch', overhang: 'an overhang' };

// The operations and the status line for an intent. `find(ref)` returns the things the words could name, each { at:[x,z], rot, box, label };
// `centre` is the middle of the view and `viewFrom` where the person looks from. Returns { ops, message } or { error }.
export function compileDig(world, intent, { centre = [0, 0], viewFrom = null, find = () => [] } = {}) {
  const blocks = digItems(world);
  const away = (b) => (b.position[0] - centre[0]) ** 2 + (b.position[2] - centre[1]) ** 2;
  const nearest = (list) => [...list].sort((a, b) => away(a) - away(b))[0];
  const holding = (shape) => nearest(blocks.filter((b) => shapesIn(b).includes(shape))) ?? nearest(blocks);
  const { verb, shape } = intent;

  if (verb === 'size') {
    const b = holding(shape), next = scaledDig(b, intent.factor);
    if (!next) return { error: `Dig: that rock is already as ${intent.factor > 1 ? 'big' : 'small'} as it can be.` };
    return { ops: [{ op: 'set_dig', id: b.id, ...next }], message: `Dig made the ${shape === 'block' ? 'rock block' : shape} ${intent.factor > 1 ? 'bigger' : 'smaller'}: the rock is now ${next.size[0]} by ${next.size[1]} by ${next.size[2]} metres.` };
  }
  if (verb === 'fill') {
    const b = holding(shape);
    const tagged = shape !== 'block' && shapesIn(b).includes(shape);
    const keep = b.strokes.filter((s) => (tagged ? s[0] !== SHAPES[shape] : s[0] === FILL));
    if (keep.length === b.strokes.length) return { error: 'Dig: there is nothing carved to fill.' };
    return { ops: [{ op: 'set_dig', id: b.id, strokes: keep }], message: tagged ? `Dig filled the ${shape}.` : 'Dig filled everything that was carved out of the rock block.' };
  }
  if (verb === 'remove') {
    const b = holding(shape);
    const others = b.strokes.filter((s) => s[0] !== SHAPES[shape]);
    // only that shape in it (or nothing but hand strokes under its name): the whole block goes
    if (shape === 'block' || !shapesIn(b).includes(shape) || !others.some((s) => s[0] !== FILL)) return { ops: [{ op: 'remove_item', layer: 'build', id: b.id }], message: 'Dig removed the rock block.' };
    return { ops: [{ op: 'set_dig', id: b.id, strokes: others }], message: `Dig filled the ${shape} and kept the rest of the rock.` };
  }

  // make
  const what = SAY[shape] ?? 'a rock block';
  let spot = null, where = '', rot = null, thing = null;
  const into = ['rock block', 'dig block', 'rock', 'block', 'cliff', 'it'].includes(intent.into);
  const word = intent.place ?? (into ? null : intent.into ?? null);
  if (word) {
    thing = find(word)[0] ?? null;
    if (thing) {
      const prep = intent.place ? intent.prep : 'at', { x0, x1, z0, z1 } = thing.box, gap = 1.5;
      const [c, s] = cosSin(thing.rot);
      let lx = (x0 + x1) / 2, lz = (z0 + z1) / 2;
      if (prep === 'behind') lz = z0 - gap - DEFAULT_SIZE[2] / 2;
      else if (prep !== 'at' && prep !== 'on') lz = z1 + gap + DEFAULT_SIZE[2] / 2;
      spot = [thing.at[0] + lx * c + lz * s, thing.at[1] - lx * s + lz * c];
      rot = thing.rot;
      where = `${intent.place ? prep === 'behind' ? 'behind' : prep === 'at' || prep === 'on' ? 'at' : 'beside' : 'at'} the ${thing.label}`;
    }
  }
  const found = !!spot;
  if (!spot) {
    spot = [...centre];
    where = word ? `in the middle of your view, because I could not find “${word}”` : 'in the middle of your view';
  }
  // into a block that is there already: the words point at the rock, or the spot is on one
  const old = shape === 'block' ? null : into && !found ? nearest(blocks) : blocks.find((b) => overlaps(b, spot[0], spot[1])) ?? null;
  if (old) {
    const add = shapeStrokes(shape, old.size);
    if (old.strokes.length + add.length > MAX_STROKES) return { error: `Dig: that rock block already holds ${MAX_STROKES} strokes.` };
    if (shapesIn(old).includes(shape)) return { error: `Dig: that rock already has ${what}. Say “make the ${shape} bigger”, or “add a rock block” for a second one.` };
    return { ops: [{ op: 'set_dig', id: old.id, add }], message: `Dig carved ${what} into the rock block.` };
  }
  if (blocks.length >= MAX_BLOCKS) return { error: `Dig: a world holds at most ${MAX_BLOCKS} rock blocks. Say “remove the rock block” first.` };
  if (rot === null) rot = viewFrom ? (Math.round((Math.atan2(viewFrom[0] - spot[0], viewFrom[1] - spot[1]) * 180) / Math.PI / 90) * 90 + 360) % 360 : 0;
  // never one block inside another: step aside until there is room
  for (let i = 0; i < 2 * MAX_BLOCKS && blocks.some((b) => overlaps(b, spot[0], spot[1], 4)); i++) spot[0] += DEFAULT_SIZE[0] + 2;
  const op = addDigOp(world, spot[0], spot[1], { rotationY: rot, shape: shape === 'block' ? null : shape });
  return { ops: [op], message: shape === 'block' ? `Dig added a rock block ${where}.` : `Dig added a rock block with ${what} ${where}.` };
}
