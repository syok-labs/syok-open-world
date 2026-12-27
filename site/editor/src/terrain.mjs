// Terrain: a deterministic height grid stored as one item (id "terrain") in the ground layer.
// Pure functions, no DOM. Vertex (i,j) sits at world x = i*cell, z = j*cell.
export const TERRAIN_ID = 'terrain';
export const TERRAIN_KIND = 'heightgrid';
// Metres. Heights are always clamped to [MIN_HEIGHT, MAX_HEIGHT]. The range holds real land: below the Dead Sea shore to above Everest,
// so a mountain loaded from map data keeps its true shape (it was -100..100 before, which cut every hill taller than 100 m flat).
export const MIN_HEIGHT = -500;
export const MAX_HEIGHT = 9000;
export const MAX_AMPLITUDE = 100; // the hills createTerrain makes by itself stay as they were: at most this high
export const MIN_SIZE = 2;      // vertices per side
export const MAX_SIZE = 513;
export const TOOLS = ['raise', 'lower', 'smooth', 'flatten', 'paint'];
export const MATERIALS = ['grass', 'dirt', 'sand', 'rock', 'snow', 'path'];   // 'path' is last, so the numbers in older worlds keep their meaning
export const STRENGTH_MAX = 10; // raise/lower: metres per stroke at the brush centre. smooth/flatten: clamped to 0..1.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// mulberry32: small seeded PRNG-free hash noise so the same seed always gives the same ground.
function hash(ix, iz, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296; // 0..1
}
function valueNoise(x, z, seed) {
  const x0 = Math.floor(x), z0 = Math.floor(z);
  const fx = x - x0, fz = z - z0;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash(x0, z0, seed), b = hash(x0 + 1, z0, seed), c = hash(x0, z0 + 1, seed), d = hash(x0 + 1, z0 + 1, seed);
  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sz;
}

// amplitude 0 gives flat ground at height 0. Otherwise heights are in [-amplitude, amplitude], amplitude at most MAX_AMPLITUDE.
export function createTerrain({ size = 33, cell = 1, seed = 0, amplitude = 0 } = {}) {
  if (!Number.isInteger(size) || size < MIN_SIZE || size > MAX_SIZE) throw new Error(`size must be an integer ${MIN_SIZE}..${MAX_SIZE}`);
  if (!(cell > 0) || !Number.isFinite(cell)) throw new Error('cell must be a positive number');
  const amp = clamp(Number.isFinite(amplitude) ? amplitude : 0, 0, MAX_AMPLITUDE);
  const heights = new Array(size * size).fill(0);
  if (amp > 0) {
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const n = valueNoise(i / 8, j / 8, seed) * 0.65 + valueNoise(i / 4, j / 4, seed + 1) * 0.35; // 0..1
      heights[j * size + i] = Math.round((n * 2 - 1) * amp * 1000) / 1000;
    }
  }
  return { id: TERRAIN_ID, kind: TERRAIN_KIND, label: 'generated', size, cell, seed, heights, materials: new Array(size * size).fill(0), palette: [...MATERIALS] };
}

export function validateTerrain(t) {
  if (!t || t.kind !== TERRAIN_KIND) return 'not a heightgrid';
  const { size, cell, heights, materials } = t;
  if (!Number.isInteger(size) || size < MIN_SIZE || size > MAX_SIZE) return 'bad size';
  if (!(cell > 0)) return 'bad cell';
  if (!Array.isArray(heights) || heights.length !== size * size || !heights.every((h) => Number.isFinite(h) && h >= MIN_HEIGHT && h <= MAX_HEIGHT)) return 'bad heights';
  if (!Array.isArray(materials) || materials.length !== size * size || !materials.every((m) => Number.isInteger(m) && m >= 0 && m < MATERIALS.length)) return 'bad materials';
  if (t.shaped !== undefined && t.shaped !== true) return 'bad shaped';
  return null;
}

export function checkBrush(b) {
  if (!b || typeof b !== 'object') return 'brush is not an object';
  if (!TOOLS.includes(b.tool)) return `unknown tool "${b.tool}"`;
  if (!Number.isFinite(b.x) || !Number.isFinite(b.z)) return 'x and z must be numbers';
  if (!Number.isFinite(b.radius) || b.radius <= 0) return 'radius must be a positive number';
  if (b.strength !== undefined && !Number.isFinite(b.strength)) return 'strength must be a number';
  if (b.tool === 'paint' && !MATERIALS.includes(b.material)) return `material must be one of ${MATERIALS.join(', ')}`;
  if (b.height !== undefined && !Number.isFinite(b.height)) return 'height must be a number';
  if (b.core !== undefined && !(Number.isFinite(b.core) && b.core >= 0 && b.core < b.radius)) return 'core must be a number from 0 to less than the radius';
  return null;
}

// Falloff: 1 at the centre, 0 at and beyond the radius, smooth in between.
export function falloff(d, radius) {
  if (d >= radius) return 0;
  const t = 1 - d / radius;
  return t * t * (3 - 2 * t);
}

// Returns a new terrain; the input is never changed. Strength defaults to 1.
export function applyBrush(terrain, brush) {
  const e = validateTerrain(terrain); if (e) throw new Error('terrain: ' + e);
  const be = checkBrush(brush); if (be) throw new Error('brush: ' + be);
  const { size, cell } = terrain;
  const out = { ...terrain, heights: terrain.heights.slice(), materials: terrain.materials.slice() };
  const src = terrain.heights;
  const raw = brush.strength ?? 1;
  const s = brush.tool === 'smooth' || brush.tool === 'flatten' || brush.tool === 'paint' ? clamp(raw, 0, 1) : clamp(raw, 0, STRENGTH_MAX);
  const r = brush.radius, core = brush.core ?? 0;   // inside `core` metres the brush works at full strength, then it fades out to nothing at the radius
  const i0 = Math.max(0, Math.floor((brush.x - r) / cell)), i1 = Math.min(size - 1, Math.ceil((brush.x + r) / cell));
  const j0 = Math.max(0, Math.floor((brush.z - r) / cell)), j1 = Math.min(size - 1, Math.ceil((brush.z + r) / cell));
  let target = brush.height;
  if (brush.tool === 'flatten' && target === undefined) target = sampleHeight(terrain, brush.x, brush.z);
  target = clamp(target ?? 0, MIN_HEIGHT, MAX_HEIGHT);
  const matIndex = brush.tool === 'paint' ? MATERIALS.indexOf(brush.material) : 0;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const d = Math.hypot(i * cell - brush.x, j * cell - brush.z);
    const w = falloff(Math.max(0, d - core), r - core);
    if (w <= 0) continue;
    const k = j * size + i;
    let h = src[k];
    if (brush.tool === 'raise') h += s * w;
    else if (brush.tool === 'lower') h -= s * w;
    else if (brush.tool === 'flatten') h += (target - h) * s * w;
    else if (brush.tool === 'smooth') {
      let sum = 0, n = 0;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + di, nj = j + dj;
        if (ni >= 0 && nj >= 0 && ni < size && nj < size) { sum += src[nj * size + ni]; n++; }
      }
      h += (sum / n - h) * s * w;
    } else if (brush.tool === 'paint' && s * w >= 0.25) out.materials[k] = matIndex;
    out.heights[k] = clamp(Math.round(h * 1e3) / 1e3, MIN_HEIGHT, MAX_HEIGHT);   // to the millimetre, so saved files and links stay short
  }
  if (brush.tool !== 'paint' && out.heights.some((h, k) => h !== src[k])) out.shaped = true;   // shaped by hand or words: walking people then follow the ground
  return out;
}

// Bilinear height at a world position; positions outside the grid use the nearest edge.
export function sampleHeight(terrain, x, z) {
  const { size, cell, heights } = terrain;
  const fx = clamp(x / cell, 0, size - 1), fz = clamp(z / cell, 0, size - 1);
  const i = Math.min(Math.floor(fx), size - 2), j = Math.min(Math.floor(fz), size - 2);
  const tx = fx - i, tz = fz - j;
  const h = (a, b) => heights[b * size + a];
  const top = h(i, j) * (1 - tx) + h(i + 1, j) * tx;
  const bot = h(i, j + 1) * (1 - tx) + h(i + 1, j + 1) * tx;
  return top * (1 - tz) + bot * tz;
}

// SRGB hex colour per material index (same order as MATERIALS). Used by the page and the GLB export.
export const MATERIAL_COLOURS = ['#5a9e4b', '#8b6b4a', '#d9c58b', '#8a8d91', '#f2f5f7', '#b9a48c'];

// Deterministic mesh for a height grid. Vertex (i,j) is at (i*cell, height, j*cell), index j*size+i.
// Returns plain arrays: positions and normals (3 per vertex), indices (3 per triangle, counter-clockwise seen from above),
// and groups: one { material, indices } per material that is used, so each can become its own coloured mesh.
// A quad takes the material of its vertex (i,j). Normals come from central differences (one-sided on the edges).
export function terrainMesh(terrain) {
  const e = validateTerrain(terrain); if (e) throw new Error('terrain: ' + e);
  const { size, cell, heights, materials } = terrain;
  const positions = new Array(size * size * 3), normals = new Array(size * size * 3);
  const at = (i, j) => heights[clamp(j, 0, size - 1) * size + clamp(i, 0, size - 1)];
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = (j * size + i) * 3;
    positions[k] = i * cell; positions[k + 1] = heights[j * size + i]; positions[k + 2] = j * cell;
    const dx = (at(i + 1, j) - at(i - 1, j)) / ((Math.min(i + 1, size - 1) - Math.max(i - 1, 0)) * cell);
    const dz = (at(i, j + 1) - at(i, j - 1)) / ((Math.min(j + 1, size - 1) - Math.max(j - 1, 0)) * cell);
    const len = Math.hypot(dx, 1, dz);
    normals[k] = r6(-dx / len); normals[k + 1] = r6(1 / len); normals[k + 2] = r6(-dz / len);
  }
  const indices = [], byMat = new Map();
  for (let j = 0; j < size - 1; j++) for (let i = 0; i < size - 1; i++) {
    const a = j * size + i, b = a + size, c = a + 1, d = b + 1;
    const tri = [a, b, c, c, b, d];
    indices.push(...tri);
    const m = materials[a];
    if (!byMat.has(m)) byMat.set(m, []);
    byMat.get(m).push(...tri);
  }
  const groups = [...byMat.keys()].sort((x, y) => x - y).map((m) => ({ material: m, indices: byMat.get(m) }));
  return { positions, normals, indices, groups };
}
const r6 = (n) => { const v = Math.round(n * 1e6) / 1e6; return v === 0 ? 0 : v; };

// ---- the paint, drawn smoothly ----
// The paint is one material per point, so drawing it square by square makes a path look like a row of steps. paintedMesh draws the same
// ground (every height the same) with the squares along a border cut into smaller ones, each new point taking the paint that counts most
// round it (a smooth blend of the nine points nearest to it). Nothing is saved: the grid and its paint stay as they are.
export const PAINT_STEP = 0.5;   // metres: how fine a border is drawn
const spline = (d) => [0.5 * (0.5 - d) ** 2, 0.75 - d * d, 0.5 * (0.5 + d) ** 2];
function paintAt(terrain, u, v) {   // u, v in grid squares: how much each paint counts there, and which counts most
  const { size, materials } = terrain, i = Math.round(u), j = Math.round(v), wu = spline(u - i), wv = spline(v - j), sum = new Array(MATERIALS.length).fill(0);
  for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) sum[materials[clamp(j + b - 1, 0, size - 1) * size + clamp(i + a - 1, 0, size - 1)]] += wu[a] * wv[b];
  let best = materials[j * size + i];
  for (let m = 0; m < sum.length; m++) if (sum[m] > sum[best] + 1e-9) best = m;
  return { best, sum };
}
// { positions, normals, paint (a material number per point), indices, groups: [{ material, indices }] }. Ground of one paint is exactly terrainMesh.
// The grid's own points come first, in their usual order; the extra ones follow (gridPositions gives the grid back).
export function paintedMesh(terrain) {
  const base = terrainMesh(terrain), { size, cell, materials } = terrain, n = Math.min(4, Math.max(2, Math.ceil(cell / PAINT_STEP)));
  const mixed = (i, j) => {   // is there a border within reach of the square (i, j)?
    const m = materials[j * size + i];
    for (let b = Math.max(0, j - 1); b <= Math.min(size - 1, j + 2); b++) for (let a = Math.max(0, i - 1); a <= Math.min(size - 1, i + 2); a++) if (materials[b * size + a] !== m) return true;
    return false;
  };
  const { positions, normals } = base, paint = materials.slice(), indices = [], byMat = new Map(), made = new Map(), counts = new Map(), cuts = new Map();
  const flat = (m, a, b, c) => {
    indices.push(a, b, c);
    if (!byMat.has(m)) byMat.set(m, []);
    byMat.get(m).push(a, b, c);
  };
  // a new point a fraction f of the way from point p to point q, painted m
  const between = (p, q, f, m) => {
    const key = `${p},${q},${m}`;
    let k = cuts.get(key);
    if (k !== undefined) return k;
    k = positions.length / 3;
    for (let x = 0; x < 3; x++) positions.push(r6(positions[p * 3 + x] * (1 - f) + positions[q * 3 + x] * f));
    const nn = [0, 1, 2].map((x) => normals[p * 3 + x] * (1 - f) + normals[q * 3 + x] * f), len = Math.hypot(...nn) || 1;
    normals.push(...nn.map((x) => r6(x / len)));
    paint[k] = m;
    cuts.set(key, k);
    return k;
  };
  // one small triangle. Where two paints meet inside it, it is cut along the line where they count the same, so a border runs straight
  const tri = (a, b, c) => {
    const p = paint[a], q = paint[b], r = paint[c];
    if (p === q && q === r) return flat(p, a, b, c);
    if (p !== q && q !== r && p !== r) return flat(p, a, b, c);   // three paints in one tiny triangle: it takes the first
    const [l, m, n] = q === r ? [a, b, c] : p === r ? [b, c, a] : [c, a, b];   // l is the odd one out; the order keeps the facing
    const own = paint[l], other = paint[m];
    const lead = (k) => counts.get(k)[own] - counts.get(k)[other];
    const cut = (to) => {   // the fraction of the way from l to `to` where the two paints count the same, never on a corner
      const f = lead(l) / (lead(l) - lead(to));
      return Number.isFinite(f) ? clamp(f, 0.02, 0.98) : 0.5;
    };
    const fm = cut(m), fn = cut(n);
    flat(own, l, between(l, m, fm, own), between(l, n, fn, own));
    const em = between(l, m, fm, other), en = between(l, n, fn, other);
    flat(other, em, m, n); flat(other, em, n, en);
  };
  for (let j = 0; j < size - 1; j++) for (let i = 0; i < size - 1; i++) {
    const a = j * size + i, b = a + size, c = a + 1, d = b + 1;
    if (!mixed(i, j)) {   // one paint round about: the square as it always was
      const m = materials[a];
      indices.push(a, b, c, c, b, d);
      if (!byMat.has(m)) byMat.set(m, []);
      byMat.get(m).push(a, b, c, c, b, d);
      continue;
    }
    // the small points of this square, on the same two flat triangles as the square itself, so no height changes
    const id = (s, t) => {
      const gu = i * n + s, gv = j * n + t;
      if (gu % n === 0 && gv % n === 0) {
        const k = (gv / n) * size + gu / n, at = paintAt(terrain, gu / n, gv / n);
        paint[k] = at.best; counts.set(k, at.sum);
        return k;
      }
      const key = `${gu},${gv}`;
      let k = made.get(key);
      if (k !== undefined) return k;
      const u = s / n, v = t / n, first = u + v <= 1;
      const [p, q, r, wp, wq, wr] = first ? [a, b, c, 1 - u - v, v, u] : [c, b, d, 1 - v, 1 - u, u + v - 1];
      k = positions.length / 3;
      for (let x = 0; x < 3; x++) positions.push(r6(positions[p * 3 + x] * wp + positions[q * 3 + x] * wq + positions[r * 3 + x] * wr));
      const nn = [0, 1, 2].map((x) => normals[p * 3 + x] * wp + normals[q * 3 + x] * wq + normals[r * 3 + x] * wr), len = Math.hypot(...nn) || 1;
      normals.push(...nn.map((x) => r6(x / len)));
      const at = paintAt(terrain, gu / n, gv / n);
      paint[k] = at.best; counts.set(k, at.sum);
      made.set(key, k);
      return k;
    };
    for (let t = 0; t < n; t++) for (let s = 0; s < n; s++) {
      const p = id(s, t), q = id(s, t + 1), r = id(s + 1, t), w = id(s + 1, t + 1);
      tri(p, q, r); tri(r, q, w);
    }
  }
  return { positions, normals, paint, indices, groups: [...byMat.keys()].sort((x, y) => x - y).map((m) => ({ material: m, indices: byMat.get(m) })) };
}

// Highest and lowest vertex height, for the panel read-out.
export function heightRange(terrain) {
  let min = Infinity, max = -Infinity;
  for (const h of terrain.heights) { if (h < min) min = h; if (h > max) max = h; }
  return { min, max };
}

// The grid's own points out of a drawn ground geometry (worlddraw.mjs says how many there are): what reads heights off it uses these.
export const gridPositions = (geometry) => { const a = geometry.attributes.position.array, n = geometry.userData?.gridPoints; return n ? a.subarray(0, n * 3) : a; };
