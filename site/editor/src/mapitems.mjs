// Map items: the three shapes a loaded neighbourhood is made of, with their checks and their triangle meshes.
// Pure: no network, no DOM, no outside dependencies. Coordinates are scene metres (x east, y up, z south), as in src/geo.mjs.
//   extrusion: a building. { id, kind: 'extrusion', label: 'map_data', position: [x, 0, z], ring: [[dx, dz], ...], y0, y1, bottom?, colour? }
//     ring is open (the last corner is not repeated) and relative to position; y0 and y1 are absolute heights (metres) of the
//     lowest and highest point; bottom: true also draws the underside (parts that start above the ground); roof: metres of a pitched roof
//     at the top of y0..y1 (our guess for a small house, not map data); ridge: 'across' (only with roof) runs the ridge along the SHORTER side.
//     use?: one of BUILDING_USES (absent = the map does not say); shops?: [[dx, dz, letter of SHOP_TYPES]] where places are, from position;
//     guess?: true when the map gives no height, so the height is ours (src/mapshops.mjs). A courtyard is part of the ring itself: the ring goes in to the
//     courtyard, round it the other way and back out along the same line (bridgeHoles), so "inside the ring" is false in the courtyard.
//   area: water, grass, wood floor or pavement lying on the ground. { id, kind: 'area', cover, label: 'map_data', position: [0, 0, 0],
//     shapes?: [outline text], lines?: [outline text] with widths?: [metres] (rivers), frame?: [x0, z0, x1, z1] (the loaded box, water only),
//     within?: outline text (the shape the person drew) }. Only outlines are saved (src/areamesh.mjs); a pavement saves none at all.
//   ribbon: a flat road. { id, kind: 'ribbon', label: 'map_data', position: [x, 0, z], path: [[dx, y, dz], ...], width, roadClass?, colour? }
//     path is relative to position in x and z, and absolute in y (the height of the road surface).
import { decodeRing, areaSurface } from './areamesh.mjs';
export const EXTRUSION_KIND = 'extrusion';
export const RIBBON_KIND = 'ribbon';
export const AREA_KIND = 'area';
export const MAP_KINDS = [EXTRUSION_KIND, RIBBON_KIND, AREA_KIND];
export const AREA_COVERS = ['water', 'grass', 'wood', 'pavement'];
export const AREA_COLOURS = Object.freeze({ water: '#3a78b5', grass: '#66a04a', wood: '#46703a', pavement: '#b8b3a8' });
export const ROOF_COLOUR = '#96503c';
export const BUILDING_USES = Object.freeze(['shops', 'office', 'hotel', 'home', 'factory', 'public', 'worship']);
// f restaurant, c cafe or bakery, b bar, g groceries, w clothes and jewellery, m pharmacy or clinic, h hotel, o bank or office, r hairdresser or laundry, s any other shop
export const SHOP_TYPES = Object.freeze(['f', 'c', 'b', 'g', 'w', 'm', 'h', 'o', 'r', 's']);
const MAX_ITEM_SHOPS = 60;
export const MAX_AREA_RINGS = 20000;       // outlines in one area item
export const MAX_RING_POINTS = 200;
export const MAX_PATH_POINTS = 400;
export const MAX_COORD = 20000;      // metres from the origin; a 25 km2 box is at most 5 km across
export const MIN_WIDTH = 0.5;
export const MAX_WIDTH = 60;
export const MAX_Y = 10000;     // above the highest ground the terrain allows (9000 m) plus the tallest building
export const DEFAULT_COLOURS = Object.freeze({ extrusion: '#cdc7bb', ribbon: '#4a4d55' });
const MITRE_LIMIT = 2;               // a corner never pushes the road edge out by more than 2 half-widths
const HEX = /^#[0-9a-fA-F]{6}$/;
const fin = Number.isFinite;
const pt = (p, n) => Array.isArray(p) && p.length === n && p.every(fin) && p.every((v) => Math.abs(v) <= MAX_COORD);

function checkCommon(it) {
  if (!it || typeof it !== 'object') return 'item is not an object';
  if (typeof it.id !== 'string' || !it.id) return 'item needs an id';
  if (!(Array.isArray(it.position) && it.position.length === 3 && it.position.every(fin) && it.position.every((v) => Math.abs(v) <= MAX_COORD))) return 'position must be [x, y, z] numbers';
  if (it.colour !== undefined && !(typeof it.colour === 'string' && HEX.test(it.colour))) return 'colour must look like #rrggbb';
  return null;
}
export function checkExtrusion(it) {
  const e = checkCommon(it); if (e) return e;
  if (it.kind !== EXTRUSION_KIND) return `kind must be "${EXTRUSION_KIND}"`;
  if (!Array.isArray(it.ring) || it.ring.length < 3 || it.ring.length > MAX_RING_POINTS) return `ring must hold 3..${MAX_RING_POINTS} corners`;
  if (!it.ring.every((p) => pt(p, 2))) return 'every ring corner must be [dx, dz] with finite numbers';
  if (!fin(it.y0) || !fin(it.y1) || Math.abs(it.y0) > MAX_Y || Math.abs(it.y1) > MAX_Y) return `y0 and y1 must be numbers within ±${MAX_Y} m`;
  if (!(it.y1 > it.y0)) return 'y1 must be above y0';
  if (it.bottom !== undefined && typeof it.bottom !== 'boolean') return 'bottom must be true or false';
  if (it.roof !== undefined && !(fin(it.roof) && it.roof > 0 && it.roof < it.y1 - it.y0)) return 'roof must be a height above 0 and lower than the building';
  if (it.use !== undefined && !BUILDING_USES.includes(it.use)) return `use must be one of ${BUILDING_USES.join(', ')}`;
  if (it.shops !== undefined) {
    if (!Array.isArray(it.shops) || it.shops.length > MAX_ITEM_SHOPS) return `shops must be a list of at most ${MAX_ITEM_SHOPS}`;
    if (!it.shops.every((s) => Array.isArray(s) && s.length === 3 && pt(s.slice(0, 2), 2) && SHOP_TYPES.includes(s[2]))) return `every shop must be [dx, dz, type], the type one of ${SHOP_TYPES.join(', ')}`;
  }
  if (it.guess !== undefined && it.guess !== true) return 'guess must be true, or left out';
  if (it.ridge !== undefined && !(it.ridge === 'across' && it.roof !== undefined)) return 'ridge can only be "across", on a building with a roof';
  if (Math.abs(areaOf(it.ring)) < 0.01) return 'ring has zero area';
  return null;
}
export function checkRibbon(it) {
  const e = checkCommon(it); if (e) return e;
  if (it.kind !== RIBBON_KIND) return `kind must be "${RIBBON_KIND}"`;
  if (!Array.isArray(it.path) || it.path.length < 2 || it.path.length > MAX_PATH_POINTS) return `path must hold 2..${MAX_PATH_POINTS} points`;
  if (!it.path.every((p) => pt(p, 3) && Math.abs(p[1]) <= MAX_Y)) return 'every path point must be [dx, y, dz] with finite numbers';
  for (let i = 1; i < it.path.length; i++) if (Math.hypot(it.path[i][0] - it.path[i - 1][0], it.path[i][2] - it.path[i - 1][2]) < 0.001) return 'path has two points in the same place';
  if (!fin(it.width) || it.width < MIN_WIDTH || it.width > MAX_WIDTH) return `width must be ${MIN_WIDTH}..${MAX_WIDTH} m`;
  if (it.roadClass !== undefined && typeof it.roadClass !== 'string') return 'roadClass must be text';
  return null;
}
// An area item holds only outlines (src/areamesh.mjs); the surface is built from them and the ground when it is drawn.
// -> { cover, rings, lines: [{ pts, half }], frame?, within? } in metres, or an error sentence.
export function decodeArea(it) {
  const list = (v) => v === undefined || (Array.isArray(v) && v.length <= MAX_AREA_RINGS);
  if (!list(it.shapes) || !list(it.lines)) return `shapes and lines must be lists of at most ${MAX_AREA_RINGS} outlines`;
  const rings = (it.shapes ?? []).map((t) => decodeRing(t)), lines = (it.lines ?? []).map((t) => decodeRing(t, 2));
  if (rings.includes(null) || lines.includes(null)) return 'an outline is damaged';
  if (lines.length && !(Array.isArray(it.widths) && it.widths.length === lines.length && it.widths.every((w) => fin(w) && w >= MIN_WIDTH && w <= MAX_WIDTH))) return `every line needs a width of ${MIN_WIDTH}..${MAX_WIDTH} m`;
  if (it.cover !== 'pavement' && !rings.length && !lines.length) return 'the area has no outline';
  if (it.frame !== undefined && !pt(it.frame, 4)) return 'frame must be [x0, z0, x1, z1]';
  const within = it.within === undefined ? undefined : decodeRing(it.within);
  if (within === null) return 'the drawn outline is damaged';
  return { cover: it.cover, rings, lines: lines.map((pts, i) => ({ pts, half: it.widths[i] / 2 })), ...(it.frame ? { frame: it.frame } : {}), ...(within ? { within } : {}) };
}
export function checkArea(it) {
  const e = checkCommon(it); if (e) return e;
  if (it.kind !== AREA_KIND) return `kind must be "${AREA_KIND}"`;
  if (!AREA_COVERS.includes(it.cover)) return `cover must be one of ${AREA_COVERS.join(', ')}`;
  const u = decodeArea(it);
  return typeof u === 'string' ? u : null;
}
export const isMapItem = (it) => !!it && MAP_KINDS.includes(it.kind);
// Error string for a map item of either kind, or null. Items of other kinds return null (they are not ours to check).
export function checkMapItem(it) {
  if (!isMapItem(it)) return null;
  return it.kind === EXTRUSION_KIND ? checkExtrusion(it) : it.kind === AREA_KIND ? checkArea(it) : checkRibbon(it);
}

// signed area of [x, z] points (positive when counter-clockwise in the x-z plane read as x right, z up)
export function areaOf(ring) {
  let s = 0;
  for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; s += p[0] * q[1] - q[0] * p[1]; }
  return s / 2;
}
const cross2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function inTri(p, a, b, c) { // inside or on the edge of a counter-clockwise triangle
  return cross2(a, b, p) >= -1e-9 && cross2(b, c, p) >= -1e-9 && cross2(c, a, p) >= -1e-9;
}

// Ear clipping for a simple polygon without holes. Input: [x, z] points in any winding. Returns triangles as index
// triples into the INPUT order, wound counter-clockwise in the x-z plane (x right, z up), or null when the shape cannot be cut
// (a shape that crosses itself). Cost grows with the square of the corner count; MAX_RING_POINTS keeps it small.
export function triangulate(ring) {
  const n = ring.length;
  if (n < 3) return null;
  const idx = ring.map((_, i) => i);
  if (areaOf(ring) < 0) idx.reverse();
  const tris = [];
  let guard = 0;
  while (idx.length > 3) {
    if (guard++ > n * n) return null;
    let cut = false;
    for (let k = 0; k < idx.length; k++) {
      const ia = idx[(k + idx.length - 1) % idx.length], ib = idx[k], ic = idx[(k + 1) % idx.length];
      const a = ring[ia], b = ring[ib], c = ring[ic];
      const cr = cross2(a, b, c);
      if (cr <= 1e-12) continue;                       // reflex or flat corner: not an ear
      let ear = true;
      for (const j of idx) { if (j === ia || j === ib || j === ic) continue; const p = ring[j]; if (inTri(p, a, b, c) && !(p[0] === a[0] && p[1] === a[1]) && !(p[0] === b[0] && p[1] === b[1]) && !(p[0] === c[0] && p[1] === c[1])) { ear = false; break; } }
      if (!ear) continue;
      tris.push([ia, ib, ic]); idx.splice(k, 1); cut = true; break;
    }
    if (!cut) {
      // only flat (collinear) corners are left: drop one and go on, otherwise the shape is not a simple polygon
      const flat = idx.findIndex((_, k) => Math.abs(cross2(ring[idx[(k + idx.length - 1) % idx.length]], ring[idx[k]], ring[idx[(k + 1) % idx.length]])) <= 1e-12);
      if (flat < 0) return null;
      idx.splice(flat, 1);
    }
  }
  const [a, b, c] = idx;
  if (cross2(ring[a], ring[b], ring[c]) > 1e-12) tris.push([a, b, c]);
  return tris.length ? tris : null;
}

// Joins holes into their outer ring so the whole is one ring (see "extrusion" above). outer and holes: open [x, z] rings in any winding.
// Returns the joined ring (counter-clockwise outside, clockwise round each hole), or null when a hole cannot be joined without crossing an edge.
export function bridgeHoles(outer, holes) {
  let ring = areaOf(outer) < 0 ? outer.slice().reverse() : outer.slice();
  const list = holes.map((h) => (areaOf(h) > 0 ? h.slice().reverse() : h.slice())).sort((a, b) => Math.max(...b.map((p) => p[0])) - Math.max(...a.map((p) => p[0])));
  const crosses = (a, b, c, d) => cross2(a, b, c) * cross2(a, b, d) < -1e-12 && cross2(c, d, a) * cross2(c, d, b) < -1e-12;
  const clear = (a, b, rings) => !rings.some((r) => r.some((c, i) => crosses(a, b, c, r[(i + 1) % r.length])));
  // does the direction from corner i towards q go into the solid? (the corner may be met twice after an earlier bridge)
  const entering = (i, q) => { const a = ring[(i + ring.length - 1) % ring.length], b = ring[i], c = ring[(i + 1) % ring.length], l = cross2(a, b, q) > 0, m = cross2(b, c, q) > 0; return cross2(a, b, c) > 0 ? l && m : l || m; };
  for (let h = 0; h < list.length; h++) {
    const hole = list[h], m = hole.reduce((best, p, i) => (p[0] > hole[best][0] ? i : best), 0), at = hole[m];
    const order = ring.map((p, i) => [Math.hypot(p[0] - at[0], p[1] - at[1]), i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const found = order.find(([d, i]) => d > 1e-6 && entering(i, at) && clear(at, ring[i], [ring, ...list.slice(h)]));
    if (!found) return null;
    const i = found[1];
    ring = [...ring.slice(0, i + 1), ...hole.slice(m), ...hole.slice(0, m + 1), ...ring.slice(i)];
  }
  return ring;
}

// The smallest rectangle (turned as needed) round a ring: { c: [x, z], u: [x, z] along the long side, hl, hw (half sizes), fill: share of it the ring covers }.
// With across, u runs along the short side instead (and hl, hw change places): the frame of a roof whose ridge runs across.
export function roofBox(ring, across = false) {
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-6) continue;
    const ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
    const s = ring.map((p) => p[0] * ux + p[1] * uz), t = ring.map((p) => -p[0] * uz + p[1] * ux);
    const s0 = Math.min(...s), s1 = Math.max(...s), t0 = Math.min(...t), t1 = Math.max(...t), size = (s1 - s0) * (t1 - t0);
    if (best && size >= best.size) continue;
    const sm = (s0 + s1) / 2, tm = (t0 + t1) / 2, long = s1 - s0 >= t1 - t0;
    best = { size, c: [sm * ux - tm * uz, sm * uz + tm * ux], u: long ? [ux, uz] : [-uz, ux], hl: Math.max(s1 - s0, t1 - t0) / 2, hw: Math.min(s1 - s0, t1 - t0) / 2 };
  }
  if (!best || !(best.size > 0)) return null;
  const { c, u, hl, hw } = best;
  return { c, ...(across ? { u: [-u[1], u[0]], hl: hw, hw: hl } : { u, hl, hw }), fill: Math.abs(areaOf(ring)) / best.size };
}

// ---- meshes: { positions, normals, indices } as flat arrays, relative to the item's position (the scene places it) ----
const r4 = (n) => { const v = Math.round(n * 1e4) / 1e4; return v === 0 ? 0 : v; };
export function extrusionMesh(it) {
  const e = checkExtrusion(it); if (e) throw new Error(`extrusion "${it?.id}": ${e}`);
  const ring = areaOf(it.ring) < 0 ? it.ring.slice().reverse() : it.ring; // counter-clockwise in x-z
  const tris = triangulate(ring);
  if (!tris) throw new Error(`extrusion "${it.id}": footprint cannot be cut into triangles`);
  const positions = [], normals = [], indices = [], slopes = [];
  const { y0 } = it, y1 = it.y1 - (it.roof ?? 0);     // y1 = the top of the walls
  const n = ring.length;
  const key = (p, q) => `${p[0]},${p[1]} ${q[0]},${q[1]}`;
  const edges = new Set(ring.map((p, i) => key(p, ring[(i + 1) % n])));
  for (let i = 0; i < n; i++) { // walls: outward normal of a counter-clockwise ring in x-z is (dz, -dx)
    const p = ring[i], q = ring[(i + 1) % n], dx = q[0] - p[0], dz = q[1] - p[1], len = Math.hypot(dx, dz);
    if (len < 1e-9 || edges.has(key(q, p))) continue;   // the line into a courtyard is walked both ways: it is not a wall
    const nx = dz / len, nz = -dx / len, b = positions.length / 3;
    positions.push(p[0], y0, p[1], q[0], y0, q[1], q[0], y1, q[1], p[0], y1, p[1]);
    for (let k = 0; k < 4; k++) normals.push(nx, 0, nz);
    indices.push(b, b + 2, b + 1, b, b + 3, b + 2);
  }
  const cap = (y, ny, flip) => {
    const b = positions.length / 3;
    for (const p of ring) { positions.push(p[0], y, p[1]); normals.push(0, ny, 0); }
    for (const [a, c, d] of tris) indices.push(b + a, flip ? b + d : b + c, flip ? b + c : b + d);
  };
  const box = it.roof ? roofBox(ring, it.ridge === 'across') : null;
  if (box) {
    // a gable roof over the rectangle round the footprint: two slopes, two end walls and a ceiling that closes it
    const { c, u, hl, hw } = box, at = (s, t, y) => [c[0] + u[0] * s - u[1] * t, y, c[1] + u[1] * s + u[0] * t];
    const face = (pts, out, slope) => {
      const [a, b, d] = pts, v = [0, 1, 2].map((k) => b[k] - a[k]), w = [0, 1, 2].map((k) => d[k] - a[k]);
      let nn = [v[1] * w[2] - v[2] * w[1], v[2] * w[0] - v[0] * w[2], v[0] * w[1] - v[1] * w[0]];
      const list = nn[0] * out[0] + nn[1] * out[1] + nn[2] * out[2] < 0 ? (nn = nn.map((x) => -x), pts.slice().reverse()) : pts;
      const l = Math.hypot(...nn) || 1, base = positions.length / 3;
      for (const p of list) { positions.push(...p); normals.push(...nn.map((x) => x / l)); if (slope) slopes.push(positions.length / 3 - 1); }
      for (let k = 1; k + 1 < list.length; k++) indices.push(base, base + k, base + k + 1);
    };
    for (const side of [-1, 1]) {
      face([at(-hl, side * hw, y1), at(hl, side * hw, y1), at(hl, 0, it.y1), at(-hl, 0, it.y1)], [-u[1] * side, 1, u[0] * side], true);
      face([at(side * hl, -hw, y1), at(side * hl, hw, y1), at(side * hl, 0, it.y1)], [u[0] * side, 0, u[1] * side], false);
    }
    face([at(-hl, -hw, y1), at(hl, -hw, y1), at(hl, hw, y1), at(-hl, hw, y1)], [0, -1, 0], false);
  } else cap(it.y1, 1, true);                 // roof: counter-clockwise in x-z points down in 3D, so reverse for an upward face
  if (it.bottom) cap(y0, -1, false);
  return { positions: positions.map(r4), normals, indices, ...(slopes.length ? { slopes } : {}) };
}

// An area lying on the ground, built from its outlines. context: { terrain, minus: water rings, pavement: rings worked out from the roads }.
export function areaMesh(it, { terrain = null, minus = [], pavement = [] } = {}) {
  const e = checkArea(it); if (e) throw new Error(`area "${it?.id}": ${e}`);
  const area = decodeArea(it);
  if (it.cover === 'pavement') area.rings = pavement;
  const green = it.cover === 'grass' || it.cover === 'wood';
  return areaSurface(area, { terrain, minus: green ? minus : [] });
}

// A flat strip along path with `width` metres, mitred at corners (limited), facing up.
export function ribbonMesh(it) {
  const e = checkRibbon(it); if (e) throw new Error(`ribbon "${it?.id}": ${e}`);
  const P = it.path, n = P.length, half = it.width / 2;
  const dir = []; // unit direction of each segment in x-z
  for (let i = 0; i < n - 1; i++) { const dx = P[i + 1][0] - P[i][0], dz = P[i + 1][2] - P[i][2], l = Math.hypot(dx, dz); dir.push([dx / l, dz / l]); }
  const positions = [], normals = [], indices = [];
  for (let i = 0; i < n; i++) {
    const d0 = dir[Math.max(0, i - 1)], d1 = dir[Math.min(n - 2, i)];
    // left normal of a direction (dx, dz) is (dz, -dx): the side of a counter-clockwise turn
    const n0 = [d0[1], -d0[0]], n1 = [d1[1], -d1[0]];
    let mx = n0[0] + n1[0], mz = n0[1] + n1[1];
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-9) { mx = n1[0]; mz = n1[1]; } else { mx /= ml; mz /= ml; }
    const dot = Math.max(mx * n1[0] + mz * n1[1], 1 / MITRE_LIMIT);  // miter length = half / dot, capped
    const k = half / dot;
    positions.push(P[i][0] + mx * k, P[i][1], P[i][2] + mz * k, P[i][0] - mx * k, P[i][1], P[i][2] - mz * k);
    normals.push(0, 1, 0, 0, 1, 0);
  }
  for (let i = 0; i < n - 1; i++) { const l0 = i * 2, r0 = l0 + 1, l1 = l0 + 2, r1 = l0 + 3; indices.push(l0, r0, l1, r0, r1, l1); }
  return { positions: positions.map(r4), normals, indices };
}
export function mapItemMesh(it, context) { return it.kind === EXTRUSION_KIND ? extrusionMesh(it) : it.kind === AREA_KIND ? areaMesh(it, context) : ribbonMesh(it); }
