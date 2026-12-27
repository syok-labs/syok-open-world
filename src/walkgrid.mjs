// Slope-aware walkable data from a height grid (Phase 7). Pure, no dependencies, never changes its input.
// The ground mesh is the one in src/terrain.mjs terrainMesh: quad (i,j) is two triangles, T0 = (a,b,c) and T1 = (c,b,d) with
// a=(i,j) b=(i,j+1) c=(i+1,j) d=(i+1,j+1). A triangle is walkable when its slope is at most maxDegrees and no hole touches it.
// Encoding: rows[j] is a string with one character per cell i: '0'..'3', bit 0 = T0 walkable, bit 1 = T1 walkable.
// Heights stay in the GLB mesh (and in the height grid); this is the mask a navmesh builder or a game applies to those triangles.
import { buildKind } from './kinds.mjs';
import { validateTerrain, TERRAIN_KIND } from './terrain.mjs';

export const DEFAULT_MAX_SLOPE = 45;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// Height gradient of one triangle: [dh/dx, dh/dz].
function gradient(t, i, j, tri) {
  const { size, cell, heights: h } = t, a = h[j * size + i], b = h[(j + 1) * size + i], c = h[j * size + i + 1], d = h[(j + 1) * size + i + 1];
  return tri === 0 ? [(c - a) / cell, (b - a) / cell] : [(d - b) / cell, (d - c) / cell];
}
// Slope of one triangle in degrees (0 = flat, 90 = vertical).
export function triangleSlope(t, i, j, tri) { const [gx, gz] = gradient(t, i, j, tri); return (Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI; }

// Ground height at a position in the grid's own frame (local x, z from the grid corner), on the same triangle plane as the GLB mesh.
export function groundHeight(t, lx, lz) {
  const { size, cell, heights: h } = t, max = (size - 1) * cell;
  const x = Math.min(max, Math.max(0, lx)), z = Math.min(max, Math.max(0, lz));
  const i = Math.min(size - 2, Math.floor(x / cell)), j = Math.min(size - 2, Math.floor(z / cell)), u = x / cell - i, v = z / cell - j;
  const a = h[j * size + i], b = h[(j + 1) * size + i], c = h[j * size + i + 1], d = h[(j + 1) * size + i + 1];
  return u + v <= 1 ? a + (c - a) * u + (b - a) * v : d + (b - d) * (1 - u) + (c - d) * (1 - v);
}
// What somebody can be on top of, besides the ground itself: a hill marker's mound and a low floor or terrace.
const MOUND = 'hill_marker';
export const FLOOR_KINDS = Object.freeze(['floor_slab', 'raised_ground']);
const HIGHEST_FLOOR = 1.5, NARROWEST_FLOOR = 1;   // taller or thinner than this is a post or a beam, not somewhere to stand
function rises(world) {
  const out = [];
  for (const name of ['ground', 'build']) for (const it of world?.layers?.[name]?.items ?? []) {
    if (!it || (it.kind !== MOUND && !FLOOR_KINDS.includes(it.kind)) || !Array.isArray(it.position)) continue;
    let parts; try { parts = buildKind(it.kind, it.params); } catch { continue; }
    const [w, , d] = parts[0].size, h = Math.max(...parts.map((p) => p.offset[1] + p.size[1] / 2)), [x, y, z] = it.position, a = ((Number(it.rotationY) || 0) * Math.PI) / 180;
    if (it.kind === MOUND) out.push({ mound: true, x, y, z, r: w / 2, h });
    else if (h <= HIGHEST_FLOOR && w >= NARROWEST_FLOOR && d >= NARROWEST_FLOOR) out.push({ x, y, z, w: w / 2, d: d / 2, h, c: Math.cos(a), s: Math.sin(a) });
  }
  return out;
}
// (x, z) -> the height in world metres of what is stood on there: ground that was shaped by hand or words (a level pad under a building
// included), a hill marker's mound, or a floor or terrace that rests on it. null for a world with none of these, so it plays as before.
export function shapedGround(world) {
  const t = (world?.layers?.ground?.items ?? []).find((i) => i.kind === TERRAIN_KIND && i.shaped && !validateTerrain(i));
  const things = rises(world);
  if (!t && !things.some((m) => m.mound || m.y + m.h > 0.05)) return null;
  const [ox, oy, oz] = t?.position ?? [0, 0, 0], end = t ? (t.size - 1) * t.cell : 0;
  return (x, z) => {
    const land = !t || x < ox || z < oz || x > ox + end || z > oz + end ? 0 : oy + groundHeight(t, x - ox, z - oz);
    let top = land;
    for (const m of things) {
      if (m.mound) {
        const q = Math.hypot(x - m.x, z - m.z) / m.r;
        if (q < 1) top = Math.max(top, m.y + (m.h / 2) * (1 + Math.sqrt(1 - q * q)));
      } else if (m.y <= land + 0.15 && m.y + m.h > land + 0.05) {
        const dx = x - m.x, dz = z - m.z;
        if (Math.abs(dx * m.c - dz * m.s) <= m.w && Math.abs(dx * m.s + dz * m.c) <= m.d) top = Math.max(top, m.y + m.h);
      }
    }
    return Math.round(top * 1000) / 1000 || 0;
  };
}
// The height somebody or something with this stored position is drawn at. A stored height of 0 means "on the ground", so worlds need no
// change on disk; any other height was chosen (an upper floor, a platform) and is kept. `ground` is shapedGround(world).
export const standY = (ground, position) => (ground && !position[1] ? ground(position[0], position[2]) : position[1]);
export const triangleAt = (t, lx, lz) => { const i = Math.min(t.size - 2, Math.max(0, Math.floor(lx / t.cell))), j = Math.min(t.size - 2, Math.max(0, Math.floor(lz / t.cell))); return { i, j, tri: (lx / t.cell - i) + (lz / t.cell - j) <= 1 ? 0 : 1 }; };

// ---- polygon overlap (open polygons of [x,z]; used to cut holes out of the triangles) ----
const inPoly = (p, poly) => { let c = false; for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) { const [xi, zi] = poly[i], [xk, zk] = poly[k]; if ((zi > p[1]) !== (zk > p[1]) && p[0] < ((xk - xi) * (p[1] - zi)) / (zk - zi) + xi) c = !c; } return c; };
const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const segCross = (a, b, c, d) => { const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b); return ((o1 > 0) !== (o2 > 0)) && ((o3 > 0) !== (o4 > 0)) && o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0; };
export function polysOverlap(p, q) {
  if (p.some((v) => inPoly(v, q)) || q.some((v) => inPoly(v, p))) return true;
  for (let i = 0; i < p.length; i++) for (let k = 0; k < q.length; k++) if (segCross(p[i], p[(i + 1) % p.length], q[k], q[(k + 1) % q.length])) return true;
  return false;
}

// slopeData(terrain, origin:[x,z], holes: [[x,z]...][], maxDegrees) -> the manifest block, or null for a damaged grid.
// holes are in world x,z; origin is where grid vertex (0,0) sits in the world.
export function slopeData(terrain, origin, holes = [], maxDegrees = DEFAULT_MAX_SLOPE) {
  if (validateTerrain(terrain)) return null;
  const max = isNum(maxDegrees) && maxDegrees > 0 && maxDegrees < 90 ? maxDegrees : DEFAULT_MAX_SLOPE;
  const { size, cell } = terrain, n = size - 1, ox = origin[0], oz = origin[1];
  const mask = new Uint8Array(n * n), cut = new Uint8Array(n * n);
  let steep = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) for (let tri = 0; tri < 2; tri++) {
    if (triangleSlope(terrain, i, j, tri) <= max + 1e-9) mask[j * n + i] |= 1 << tri; else steep++;
  }
  let cutCount = 0;
  for (const hole of holes) {
    if (!Array.isArray(hole) || hole.length < 3) continue;
    const xs = hole.map((p) => p[0] - ox), zs = hole.map((p) => p[1] - oz);
    const i0 = Math.max(0, Math.floor(Math.min(...xs) / cell)), i1 = Math.min(n - 1, Math.floor(Math.max(...xs) / cell));
    const j0 = Math.max(0, Math.floor(Math.min(...zs) / cell)), j1 = Math.min(n - 1, Math.floor(Math.max(...zs) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const A = [ox + i * cell, oz + j * cell], B = [A[0], A[1] + cell], C = [A[0] + cell, A[1]], D = [A[0] + cell, A[1] + cell];
      const tris = [[A, B, C], [C, B, D]];
      for (let tri = 0; tri < 2; tri++) {
        const bit = 1 << tri, k = j * n + i;
        if (mask[k] & bit && polysOverlap(tris[tri].map((p) => [p[0], p[1]]), hole)) { mask[k] &= ~bit; if (!(cut[k] & bit)) { cut[k] |= bit; cutCount++; } }
      }
    }
  }
  const rows = []; let walkable = 0;
  for (let j = 0; j < n; j++) { let s = ''; for (let i = 0; i < n; i++) { const m = mask[j * n + i]; s += String(m); walkable += (m & 1) + ((m >> 1) & 1); } rows.push(s); }
  return { maxDegrees: max, origin: [ox, oz], cell, cells: [n, n], rows, triangles: { total: 2 * n * n, walkable, steep, cutByHoles: cutCount } };
}

// Is the ground at world (x, z) walkable according to a slope block? false outside the grid.
export function cellWalkable(slope, x, z) {
  const lx = x - slope.origin[0], lz = z - slope.origin[1], n = slope.cells[0], c = slope.cell;
  if (!(lx >= 0 && lz >= 0 && lx <= n * c && lz <= n * c)) return false;
  const i = Math.min(n - 1, Math.floor(lx / c)), j = Math.min(n - 1, Math.floor(lz / c)), tri = (lx / c - i) + (lz / c - j) <= 1 ? 0 : 1;
  return ((slope.rows[j].charCodeAt(i) - 48) >> tri & 1) === 1;
}

// The walkable triangles as world positions [[x,y,z],[x,y,z],[x,y,z]] (counter-clockwise seen from above), for a navmesh builder. originY is the grid's world y.
export function walkableTriangles(terrain, slope, originY = 0) {
  const out = [], n = slope.cells[0], c = slope.cell, [ox, oz] = slope.origin, h = terrain.heights, s = terrain.size;
  const P = (i, j) => [ox + i * c, originY + h[j * s + i], oz + j * c];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const m = slope.rows[j].charCodeAt(i) - 48;
    if (m & 1) out.push([P(i, j), P(i, j + 1), P(i + 1, j)]);
    if (m & 2) out.push([P(i + 1, j), P(i, j + 1), P(i + 1, j + 1)]);
  }
  return out;
}
