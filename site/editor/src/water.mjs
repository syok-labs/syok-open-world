// Water for the Look (world.finish): the shapes of a pond, the sea and a fountain, and the sums behind their ripples, their dancing
// light and their rain rings, as plain numbers. Pure: no DOM, no three.js, no clock, no random. ./water-surface.mjs writes the same
// sums for the graphics chip from the tables here, so what is tested here is what is drawn.
import { clampParams } from './kinds.mjs';

export const WATER_KINDS = Object.freeze(['pond', 'sea_water', 'fountain', 'stream']);
export const WATER_COLOUR = '#3a78b5';
export const STONE_COLOUR = '#8d9096';
export const ETA = 1 / 1.33;                       // air into water: how much a look straight through the surface is bent
export const MAX_SWELL = 0.08;                     // metres: the most the sea surface is ever lifted or lowered

// Each wave: direction (x, z), length in metres, height in metres, speed in metres a second. A pond has short small ripples,
// the sea a long swell with ripples on top.
export const WAVES = Object.freeze({
  pond: Object.freeze([[0.96, 0.28, 1.3, 0.008, 0.42], [-0.42, 0.91, 0.83, 0.005, 0.34], [0.55, -0.83, 0.47, 0.0028, 0.27], [-0.99, -0.13, 0.29, 0.0016, 0.2]]),
  sea: Object.freeze([[0.95, 0.31, 9.5, 0.06, 2.4], [0.71, -0.7, 5.2, 0.032, 1.8], [-0.2, 0.98, 2.3, 0.014, 1.1], [0.99, 0.12, 1.1, 0.0065, 0.7]]),
  fountain: Object.freeze([[1, 0, 0.55, 0.003, 0.4], [-0.5, 0.87, 0.41, 0.0025, 0.33], [-0.5, -0.87, 0.33, 0.002, 0.28]]),
});

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const windStrength = (wind) => 1 + 1.4 * Math.abs(clamp(Number.isFinite(wind) ? wind : 0, -1, 1));

// Height of the surface and its slope at (x, z) metres and time t seconds. wind -1..1 makes the waves higher and hurries the ones
// that run with it.
export const WIND_PUSH = 0.6;   // metres a second added to a wave running straight with a full wind
export function wave(flavour, x, z, t, wind = 0) {
  const k = windStrength(wind), w = clamp(Number.isFinite(wind) ? wind : 0, -1, 1);
  let h = 0, dx = 0, dz = 0;
  for (const [ux, uz, length, height, speed] of WAVES[flavour]) {
    const f = (2 * Math.PI) / length, a = height * k, p = (x * ux + z * uz - (speed + w * ux * WIND_PUSH) * t) * f;
    h += a * Math.sin(p);
    const slope = a * f * Math.cos(p);
    dx += slope * ux; dz += slope * uz;
  }
  return { h, dx, dz };
}
// How far the sea surface is lifted at a point `edge` metres from the side of its sheet: nothing at the side, never past MAX_SWELL.
export function swell(x, z, t, wind, edge) {
  const s = clamp(edge / 2, 0, 1);
  return clamp(wave('sea', x, z, t, wind).h, -MAX_SWELL, MAX_SWELL) * s * s * (3 - 2 * s);
}

// ---- dancing light ----
const fract = (v) => v - Math.floor(v);
export function hash2(x, z) {
  let a = fract(x * 0.1031), b = fract(z * 0.103), c = fract(x * 0.0973);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return [fract((a + b) * c), fract((a + c) * b)];
}
// The bright net on the bed of sunlit water: the borders between drifting cells. 0 (dark) .. 1 (bright line).
export function caustic(u, v0, t) {
  const x = u + 0.22 * Math.sin(v0 * 2.3 + t * 0.7), z = v0 + 0.22 * Math.sin(u * 1.9 - t * 0.6);   // bends the cell borders into curves
  const cx = Math.floor(x), cz = Math.floor(z);
  let near = 8, next = 8;
  for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) {
    const [a, b] = hash2(cx + i, cz + k);
    const px = cx + i + 0.5 + 0.42 * Math.sin(t * 0.9 + 6.2831853 * a), pz = cz + k + 0.5 + 0.42 * Math.sin(t * 1.1 + 6.2831853 * b);
    const d = Math.hypot(px - x, pz - z);
    if (d < near) { next = near; near = d; } else if (d < next) next = d;
  }
  const v = clamp(1 - (next - near) / 0.34, 0, 1);
  return v * v * v;
}
// How strong the dancing light is: needs a high sun and a clear enough sky. sunUp = the up part of the direction to the sun
// (-1..1); weather and amount (0..1) as in world.sky. 0 at night and under full cloud, rain or snow.
const CLOUD = { clear: 0, overcast: 1, rain: 1.2, snow: 1.2, fog: 0.9 };
export function causticStrength(sunUp, weather = 'clear', amount = 1) {
  const step = (a, b, v) => { const s = clamp((v - a) / (b - a), 0, 1); return s * s * (3 - 2 * s); };
  const cloud = (CLOUD[weather] ?? 0) * clamp(Number.isFinite(amount) ? amount : 1, 0, 1);
  return step(0.05, 0.75, sunUp) * (1 - step(0.1, 0.7, cloud));
}

// ---- rain ----
export const RING_CELL = 0.6;   // metres: one drop at a time in each square of this size
// Brightness -1..1 of the rain rings at (x, z) and time t: a ring grows from each drop and fades.
export function rainRing(x, z, t) {
  let sum = 0;
  for (let layer = 0; layer < 2; layer++) {
    const sx = x / RING_CELL + layer * 0.5, sz = z / RING_CELL + layer * 0.5;
    const cx = Math.floor(sx), cz = Math.floor(sz);
    const [a, b] = hash2(cx + layer * 17, cz + layer * 31);
    const age = fract(t * 1.3 + a + b), mx = cx + 0.3 + 0.4 * a, mz = cz + 0.3 + 0.4 * b;
    const off = Math.hypot(sx - mx, sz - mz) - age * 0.3;
    if (Math.abs(off) < 0.05) sum += Math.sin((off / 0.05) * Math.PI) * (1 - age);
  }
  return clamp(sum, -1, 1);
}

// ---- depth ----
export const pondDepth = (radius) => clamp(0.18 * radius, 0.25, 1.2);
// Depth under a point `edge` metres from the rim, for a bed that is only drawn (no real hole in the ground).
export function drawnDepth(edge, reach, deepest) {
  const s = clamp(edge / Math.max(0.01, reach), 0, 1);
  return deepest * s * (2 - s);
}

// The real ground under the water, from the vertex positions of the drawn height grid (a square grid, row by row along x).
// Returns { n, cell, x0, z0, heights: Float32Array } or null when the positions are not such a grid.
export function groundGrid(positions) {
  const n = Math.round(Math.sqrt((positions?.length ?? 0) / 3));
  if (n < 2 || n * n * 3 !== positions.length) return null;
  const cell = positions[3] - positions[0], x0 = positions[0], z0 = positions[2];
  if (!(cell > 0) || Math.abs(positions[n * 3 + 2] - z0 - cell) > 1e-4) return null;
  const heights = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) heights[i] = positions[i * 3 + 1];
  return { n, cell, x0, z0, heights };
}
// Height of that ground at (x, z), or null off the grid.
export function groundAt(grid, x, z) {
  const u = (x - grid.x0) / grid.cell, v = (z - grid.z0) / grid.cell;
  if (u < 0 || v < 0 || u > grid.n - 1 || v > grid.n - 1) return null;
  const i = Math.min(grid.n - 2, Math.floor(u)), k = Math.min(grid.n - 2, Math.floor(v)), a = u - i, b = v - k, h = (q, r) => grid.heights[r * grid.n + q];
  return (h(i, k) * (1 - a) + h(i + 1, k) * a) * (1 - b) + (h(i, k + 1) * (1 - a) + h(i + 1, k + 1) * a) * b;
}

// ---- shapes ----
// A shape is { positions, normals, indices, uvs } in the item's own space. For water uvs = [metres from the water's edge, depth].
function shape(positions, normals, uvs, indices) {
  return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), uvs: Float32Array.from(uvs), indices: Uint32Array.from(indices) };
}

// A flat round sheet of water at height y. deepest = how deep its drawn bed is in the middle.
export function disc(radius, y, deepest, around, rings) {
  const positions = [0, y, 0], normals = [0, 1, 0], uvs = [radius, drawnDepth(radius, radius * 0.6, deepest)], indices = [];
  for (let r = 1; r <= rings; r++) {
    const d = radius * (r / rings);
    for (let i = 0; i < around; i++) {
      const a = (i / around) * 2 * Math.PI, edge = Math.max(0, radius - d);
      positions.push(Math.cos(a) * d, y, Math.sin(a) * d); normals.push(0, 1, 0); uvs.push(edge, drawnDepth(edge, radius * 0.6, deepest));
    }
  }
  const at = (r, i) => 1 + (r - 1) * around + (i % around);
  for (let i = 0; i < around; i++) indices.push(0, at(1, i + 1), at(1, i));
  for (let r = 1; r < rings; r++) for (let i = 0; i < around; i++) indices.push(at(r, i), at(r, i + 1), at(r + 1, i), at(r, i + 1), at(r + 1, i + 1), at(r + 1, i));
  return shape(positions, normals, uvs, indices);
}

// A flat rectangle of water at height y, centred, w by d metres.
export function sheet(w, d, y, deepest, cols, rows) {
  const positions = [], normals = [], uvs = [], indices = [];
  const reach = Math.min(6, Math.min(w, d) * 0.3);
  for (let k = 0; k <= rows; k++) for (let i = 0; i <= cols; i++) {
    const x = -w / 2 + (w * i) / cols, z = -d / 2 + (d * k) / rows, edge = Math.max(0, Math.min(w / 2 - Math.abs(x), d / 2 - Math.abs(z)));
    positions.push(x, y, z); normals.push(0, 1, 0); uvs.push(edge, drawnDepth(edge, reach, deepest));
  }
  for (let k = 0; k < rows; k++) for (let i = 0; i < cols; i++) {
    const a = k * (cols + 1) + i, b = a + 1, c = a + cols + 1, e = c + 1;
    indices.push(a, c, b, b, c, e);
  }
  return shape(positions, normals, uvs, indices);
}

// A solid ring turned about the up axis from a side profile [[radius, height], ...], drawn from the outside in. Flat-sided in the
// profile (every step has its own corners), round about the axis.
export function ring(profile, around) {
  const positions = [], normals = [], uvs = [], indices = [];
  for (let s = 0; s + 1 < profile.length; s++) {
    const [r0, y0] = profile[s], [r1, y1] = profile[s + 1];
    const len = Math.hypot(r1 - r0, y1 - y0);
    if (!len) continue;
    const nr = (y1 - y0) / len, ny = (r0 - r1) / len, base = positions.length / 3;
    for (let i = 0; i <= around; i++) {
      const a = (i / around) * 2 * Math.PI, c = Math.cos(a), n = Math.sin(a);
      positions.push(c * r0, y0, n * r0, c * r1, y1, n * r1); normals.push(c * nr, ny, n * nr, c * nr, ny, n * nr); uvs.push(i / around, 0, i / around, 1);
    }
    for (let i = 0; i < around; i++) { const a = base + i * 2; indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  }
  return shape(positions, normals, uvs, indices);
}

// A ball, for the drop of water on top of a fountain.
export function ball(radius, y, around, rings) {
  const positions = [], normals = [], uvs = [], indices = [];
  for (let k = 0; k <= rings; k++) {
    const b = (k / rings) * Math.PI;
    for (let i = 0; i <= around; i++) {
      const a = (i / around) * 2 * Math.PI, n = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)];
      positions.push(n[0] * radius, y + n[1] * radius, n[2] * radius); normals.push(...n); uvs.push(radius, 0);
    }
  }
  for (let k = 0; k < rings; k++) for (let i = 0; i < around; i++) {
    const a = k * (around + 1) + i, c = a + around + 1;
    indices.push(a, a + 1, c, a + 1, c + 1, c);
  }
  return shape(positions, normals, uvs, indices);
}

// ---- the three kinds ----
const water = (flavour) => ({ colour: WATER_COLOUR, kind: 'water', texture: flavour, roughness: 0.12, metalness: 0 });
const stone = () => ({ colour: STONE_COLOUR, kind: 'stone', roughness: 0.9, metalness: 0 });

/**
 * The detailed shape of one water item at level 'good' or 'best', or null (draw the plain flat parts). An item with a material
 * preset keeps the plain parts: the person asked for that stuff, not for water.
 */
export function waterRich(item, ctx) {
  const level = ctx?.level;
  if ((level !== 'good' && level !== 'best') || !WATER_KINDS.includes(item?.kind) || item.material) return null;
  const best = level === 'best', p = clampParams(item.kind, item.params);
  if (item.kind === 'pond') {
    const r = p.radius, around = best ? 96 : 48, lip = r * 0.1;
    return { meshes: [
      { ...disc(r, 0.12, pondDepth(r), around, best ? 8 : 4), surface: water('pond'), castShadow: false },
      // the stone rim: a low rounded kerb from the old outer edge in to the water
      { ...ring([[r * 1.1, 0], [r * 1.1, 0.07], [r + lip * 0.7, 0.14], [r + lip * 0.2, 0.14], [r - 0.01, 0.1]], around), surface: stone() },
    ] };
  }
  if (item.kind === 'sea_water') {
    const cell = best ? 1 : 3, cols = clamp(Math.ceil(p.width / cell), 8, best ? 120 : 40), rows = clamp(Math.ceil(p.depth / cell), 8, best ? 120 : 40);
    return { meshes: [{ ...sheet(p.width, p.depth, 0.1, 2.5, cols, rows), surface: water('sea'), castShadow: false }] };
  }
  if (item.kind === 'stream') {
    const L = p.length, W = p.width, cols = clamp(Math.ceil(L), 8, best ? 120 : 60);
    const moved = (mesh, dz) => { for (let i = 2; i < mesh.positions.length; i += 3) mesh.positions[i] += dz; return mesh; };
    const bank = Math.min(0.3, W * 0.14);
    return { meshes: [
      { ...sheet(L, W - bank, 0.1, 0.5, cols, best ? 12 : 6), surface: water('pond'), castShadow: false },
      // a low stone bank on each side, just proud of the water
      ...[-1, 1].map((side) => ({ ...moved(sheet(L, bank, 0.13, 0.5, cols, 1), side * (W - bank) / 2), surface: stone() })),
    ] };
  }
  const r = p.radius, h = p.height, around = best ? 64 : 32;
  return { meshes: [
    { ...disc(r - 0.18, 0.55, 0.45, around, best ? 6 : 3), surface: water('fountain'), castShadow: false },
    { ...ring([[r - 0.02, 0], [r, 0.06], [r, 0.5], [r - 0.04, 0.6], [r - 0.16, 0.62], [r - 0.2, 0.5]], around), surface: stone() },
    { ...ring([[0.36, 0.5], [0.3, 0.66], [0.25, 0.74], [0.21, 0.5 + h * 0.8], [0.33, 0.5 + h * 0.94], [0.33, 0.5 + h], [0, 0.5 + h]], best ? 32 : 16), surface: stone() },
    { ...ball(0.4, h + 0.9, best ? 24 : 16, best ? 16 : 10), surface: water('jet'), castShadow: false },
    // at 'best': the water's light thrown on the pillar that stands in it, just above the surface. Only light, so finishOnly.
    ...(best ? [{ ...ring([[0.31, 0.55], [0.265, 0.72], [0.262, 0.95]], 32), surface: { colour: '#dff6ff', kind: 'water_light' }, castShadow: false, finishOnly: true }] : []),
  ] };
}
