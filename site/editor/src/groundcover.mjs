// The film look's small things on the ground: where grass tufts, flowers, pebbles and small stones go. Pure: no DOM, no three.js, no clock,
// no Math.random. The same ground and the same things standing on it always give the same copies. Nothing here depends on the camera.
// Every list is a Float32Array of 16 numbers per copy (column-major), in the ground's own space: x and z from its corner, y the ground height.
import { MATERIALS, TERRAIN_KIND } from './terrain.mjs';
import { groundHeight, triangleSlope, triangleAt } from './walkgrid.mjs';
import { buildKind } from './kinds.mjs';
import { routeOf, castList } from './editor/shoot-panel.mjs';
import { decodeArea } from './mapitems.mjs';
import { ringArea, PAVEMENT_CLASSES, PAVEMENT_WIDTH } from './areamesh.mjs';

// perM2 = copies per square metre where that thing grows; max = the most in one ground (both thinned evenly on a larger ground).
export const COVER = Object.freeze({
  good: Object.freeze({ tufts: { perM2: 8, max: 20000 }, flowers: { perM2: 3, max: 1500 }, pebbles: { perM2: 1.2, max: 1500 }, stones: { perM2: 0.5, max: 600 } }),
  best: Object.freeze({ tufts: { perM2: 18, max: 80000 }, flowers: { perM2: 5, max: 5000 }, pebbles: { perM2: 3, max: 6000 }, stones: { perM2: 0.8, max: 2000 } }),
});
export const COVER_KEYS = Object.freeze(['tufts', 'flowers', 'pebbles', 'stones']);
export const SINK = 0.01;          // copies start this far under the ground, so none floats
const WIDE = { pebbles: 0.05, stones: 0.17 };   // how far each reaches from its middle, metres
const STEEP = 40;                  // degrees: nothing grows on steeper ground
const MARGIN = 0.15;               // metres kept free around a footprint
const LOW = 0.6;                   // only parts that start lower than this cover the ground (a roof or a tree's crown does not)
const M = Object.fromEntries(MATERIALS.map((n, i) => [n, i]));

// ---- seeded numbers ----
export function hash32(a, b = 0, c = 0) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}
export const rand = (a, b, c) => hash32(a, b, c) / 4294967296;
export function seedOf(text) {
  let h = 2166136261;
  for (const ch of String(text)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h | 0;
}
export function noise2(x, z, seed) {
  const x0 = Math.floor(x), z0 = Math.floor(z), fx = x - x0, fz = z - z0, sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = rand(x0, z0, seed), b = rand(x0 + 1, z0, seed), c = rand(x0, z0 + 1, seed), d = rand(x0 + 1, z0 + 1, seed);
  const top = a + (b - a) * sx;
  return top + (c + (d - c) * sx - top) * sz;
}

// ---- what covers the ground: nothing grows there ----
// Shapes in world x,z: { e: [cx, cz, halfX, halfZ, cos, sin, round] }, { line: [ax, az, bx, bz, half] } or { poly: [[x, z]...] }.
export function keepOut(world) {
  const out = [];
  const num = Number.isFinite;
  const paved = (world?.layers?.ground?.items ?? []).some((it) => it?.kind === 'area' && it.cover === 'pavement');   // then a street's blades stop further out
  for (const layer of ['ground', 'build']) {
    for (const it of world?.layers?.[layer]?.items ?? []) {
      if (!it || it.kind === TERRAIN_KIND || !Array.isArray(it.position) || !it.position.every(num)) continue;
      const [x, , z] = it.position, rot = num(it.rotationY) ? it.rotationY : 0, a = (rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
      if (it.kind === 'ribbon' && Array.isArray(it.path)) {
        for (let i = 1; i < it.path.length; i++) out.push({ line: [x + it.path[i - 1][0], z + it.path[i - 1][2], x + it.path[i][0], z + it.path[i][2], (it.width ?? 4) / 2 + MARGIN + (paved && PAVEMENT_CLASSES.includes(it.roadClass) ? PAVEMENT_WIDTH : 0)] });
      } else if (it.kind === 'area') {   // only water: a lawn or wood floor has grass on it, and a pavement lies higher than the blades
        const u = it.cover === 'water' ? decodeArea(it) : null;
        if (u && typeof u !== 'string') {
          for (const ring of u.rings) if (ringArea(ring) > 0) out.push({ poly: ring.map(([dx, dz]) => [x + dx, z + dz]) });   // not the islands
          for (const l of u.lines) for (let i = 1; i < l.pts.length; i++) out.push({ line: [x + l.pts[i - 1][0], z + l.pts[i - 1][1], x + l.pts[i][0], z + l.pts[i][1], l.half] });
        }
      } else if (it.kind === 'extrusion' && Array.isArray(it.ring)) {
        out.push({ poly: it.ring.map(([dx, dz]) => [x + dx, z + dz]) });
      } else if (it.kind === 'dig_block' && Array.isArray(it.size)) {
        out.push({ e: [x, z, it.size[0] / 2, it.size[2] / 2, c, s, false] });
      } else {
        let parts = null;
        try { parts = buildKind(it.kind, it.params); } catch { parts = null; }
        if (!parts) { out.push({ e: [x, z, 0.6, 0.6, 1, 0, true] }); continue; }   // an imported model or an unknown thing: a small ring around it
        for (const p of parts) {
          if (p.offset[1] - p.size[1] / 2 > LOW) continue;
          const [ox, , oz] = p.offset;
          out.push({ e: [x + ox * c + oz * s, z - ox * s + oz * c, p.size[0] / 2 + MARGIN, p.size[2] / 2 + MARGIN, c, s, p.shape === 'cylinder' || p.shape === 'cone' || p.shape === 'sphere'] });
        }
      }
    }
  }
  // routes people, animals and vehicles walk or drive
  let cast = [];
  try { cast = castList(world); } catch { cast = []; }
  for (const m of cast) {
    const r = routeOf(world, m.id);
    if (!r) continue;
    const half = m.kind === 'vehicle' ? 1.2 : m.kind === 'crowd' ? 1.8 : 0.5;
    const pts = r.points.length === 1 ? [r.points[0], r.points[0]] : r.points;
    for (let i = 1; i < pts.length; i++) out.push({ line: [pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], half] });
  }
  // only footprints and route points, to the millimetre: this list travels with the height grid's drawing data
  const mm = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 || 0 : v);
  return out.map((s) => (s.e ? { e: s.e.map(mm) } : s.line ? { line: s.line.map(mm) } : { poly: s.poly.map((p) => p.map(mm)) }));
}

const BUCKET = 4;
const boundsOf = (s) => {
  if (s.e) { const r = Math.hypot(s.e[2], s.e[3]); return [s.e[0] - r, s.e[1] - r, s.e[0] + r, s.e[1] + r]; }
  if (s.line) { const [ax, az, bx, bz, h] = s.line; return [Math.min(ax, bx) - h, Math.min(az, bz) - h, Math.max(ax, bx) + h, Math.max(az, bz) + h]; }
  const xs = s.poly.map((p) => p[0]), zs = s.poly.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
};
export function inside(s, x, z) {
  if (s.e) {
    const [cx, cz, hx, hz, c, sn, round] = s.e, dx = x - cx, dz = z - cz, lx = dx * c - dz * sn, lz = dx * sn + dz * c;
    return round ? (lx / hx) ** 2 + (lz / hz) ** 2 <= 1 : Math.abs(lx) <= hx && Math.abs(lz) <= hz;
  }
  if (s.line) {
    const [ax, az, bx, bz, h] = s.line, dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz;
    const t = l ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l)) : 0;
    return Math.hypot(x - ax - dx * t, z - az - dz * t) <= h;
  }
  let c = false;
  const p = s.poly;
  for (let i = 0, k = p.length - 1; i < p.length; k = i++) if ((p[i][1] > z) !== (p[k][1] > z) && x < ((p[k][0] - p[i][0]) * (z - p[i][1])) / (p[k][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
// A fast "is this point covered" over the whole list, restricted to the rectangle of the ground.
export function blockerIndex(shapes, [x0, z0, x1, z1]) {
  const cols = Math.max(1, Math.ceil((x1 - x0) / BUCKET)), rows = Math.max(1, Math.ceil((z1 - z0) / BUCKET)), cells = new Map();
  for (const s of shapes) {
    const [a, b, c, d] = boundsOf(s);
    if (c < x0 || d < z0 || a > x1 || b > z1) continue;
    for (let j = Math.max(0, Math.floor((b - z0) / BUCKET)); j <= Math.min(rows - 1, Math.floor((d - z0) / BUCKET)); j++) {
      for (let i = Math.max(0, Math.floor((a - x0) / BUCKET)); i <= Math.min(cols - 1, Math.floor((c - x0) / BUCKET)); i++) {
        const k = j * cols + i;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(s);
      }
    }
  }
  return (x, z) => cells.get(Math.floor((z - z0) / BUCKET) * cols + Math.floor((x - x0) / BUCKET))?.some((s) => inside(s, x, z)) ?? false;
}

// ---- where the copies go ----
// How much of each thing grows on the ground of one point of the grid (0 = none). edge = a path point next to something else.
function share(material, edge) {
  if (material === M.grass) return { tufts: 1, flowers: 1, pebbles: 0, stones: 0.04 };
  if (material === M.dirt) return { tufts: 0.04, flowers: 0, pebbles: 1, stones: 0.15 };
  if (material === M.rock) return { tufts: 0.03, flowers: 0, pebbles: 0.3, stones: 1 };
  if (material === M.sand) return { tufts: 0.004, flowers: 0, pebbles: 0.02, stones: 0.03 };
  if (material === M.snow) return { tufts: 0.002, flowers: 0, pebbles: 0, stones: 0.02 };
  return { tufts: 0, flowers: 0, pebbles: edge ? 0.8 : 0.03, stones: 0 };   // path: stones along its edges
}

// terrain: a height grid item. origin: [x, y, z] of its corner in the world. blocked(x, z) in world metres, or nothing.
// level: 'good' | 'best'. Returns { tufts, flowers, pebbles, stones } (Float32Array); empty arrays at any other level.
export function groundCover({ terrain, origin = [0, 0, 0], blocked = () => false, level = 'good', seed = 0 }) {
  const limit = COVER[level];
  const empty = () => Object.fromEntries(COVER_KEYS.map((k) => [k, new Float32Array(0)]));
  if (!limit || !terrain) return empty();
  const { size, cell, materials } = terrain, [ox, , oz] = origin, end = (size - 1) * cell;
  // the ground around each grid point: a square of one cell, cut off at the edges
  const shares = new Array(size * size), area = Object.fromEntries(COVER_KEYS.map((k) => [k, 0]));
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = j * size + i, m = materials[k];
    const edge = m === M.path && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([di, dj]) => { const a = i + di, b = j + dj; return a >= 0 && b >= 0 && a < size && b < size && materials[b * size + a] !== M.path; });
    const sh = shares[k] = share(m, edge);
    const a = cell * cell * (i === 0 || i === size - 1 ? 0.5 : 1) * (j === 0 || j === size - 1 ? 0.5 : 1);
    for (const key of COVER_KEYS) area[key] += a * sh[key] * (key === 'flowers' ? 0.12 : 1);   // flowers grow in patches, about an eighth of the grass
  }
  const out = {};
  COVER_KEYS.forEach((key, n) => {
    const { perM2, max } = limit[key];
    const density = area[key] > 0 ? Math.min(perM2, (max * (key === 'tufts' ? 1.2 : 0.97)) / area[key]) : 0;   // tufts: some are left out by the thinner patches below
    const list = [];
    const salt = hash32(seed, n + 1, 977) | 0;
    for (let j = 0; j < size && density > 0; j++) for (let i = 0; i < size; i++) {
      const k = j * size + i, sh = shares[k][key];
      if (!sh) continue;
      const x0 = Math.max(0, (i - 0.5) * cell), x1 = Math.min(end, (i + 0.5) * cell), z0 = Math.max(0, (j - 0.5) * cell), z1 = Math.min(end, (j + 0.5) * cell);
      const want = density * sh * (x1 - x0) * (z1 - z0);
      const count = Math.floor(want + rand(k, -1, salt));
      for (let c = 0; c < count; c++) {
        const lx = x0 + rand(k, c * 5, salt) * (x1 - x0), lz = z0 + rand(k, c * 5 + 1, salt) * (z1 - z0);
        if (key === 'flowers' && noise2(lx / 3.5, lz / 3.5, salt ^ 41) < 0.66) continue;                       // patches
        if (key === 'tufts' && rand(k, c * 5 + 4, salt) > 0.35 + 1.1 * noise2(lx / 2.2, lz / 2.2, salt ^ 17)) continue;   // thicker and thinner grass
        if (blocked(ox + lx, oz + lz)) continue;
        const at = triangleAt(terrain, lx, lz);
        if (triangleSlope(terrain, at.i, at.j, at.tri) > STEEP && key !== 'stones') continue;
        const turn = rand(k, c * 5 + 2, salt) * Math.PI * 2, r = rand(k, c * 5 + 3, salt), scale = 0.65 + 0.75 * r * r;
        // a stone is wide: on a slope it is set deeper, or its downhill side would stand clear of the ground
        const deep = WIDE[key] ? WIDE[key] * scale * Math.tan((triangleSlope(terrain, at.i, at.j, at.tri) * Math.PI) / 180) : 0;
        list.push(lx, groundHeight(terrain, lx, lz) - SINK - deep, lz, turn, scale);
      }
    }
    const total = list.length / 5, keep = Math.min(total, max);
    const m4 = new Float32Array(keep * 16);
    for (let q = 0; q < keep; q++) {
      const at = Math.floor((q * total) / keep) * 5, [x, y, z, turn, s] = [list[at], list[at + 1], list[at + 2], list[at + 3], list[at + 4]];
      const cos = Math.cos(turn) * s, sin = Math.sin(turn) * s, o = q * 16;
      m4[o] = cos; m4[o + 2] = -sin; m4[o + 5] = s; m4[o + 8] = sin; m4[o + 10] = cos; m4[o + 12] = x; m4[o + 13] = y; m4[o + 14] = z; m4[o + 15] = 1;
    }
    out[key] = m4;
  });
  return out;
}
