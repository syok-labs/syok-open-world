// The film look's ground shapes and colours, as plain numbers: the small shapes that are copied over the ground (grass tuft, flower, pebble,
// stone), the irregular rock, the grassy mound, the soft colour variation of the ground and its fine bumps. Pure: no DOM, no three.js,
// no clock, no Math.random.
import { MATERIALS, MATERIAL_COLOURS } from './terrain.mjs';
import { rand, noise2, hash32 } from './groundcover.mjs';
import { grassShade } from './surfacerules.mjs';

export const srgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
export const linear = (hex) => srgb(hex).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));   // colours as three.js lights them

// Each ground colour (same order as MATERIALS) is broken up between a darker and a lighter cousin. bump = how strong the fine bumps look.
export const GROUND_LOOK = Object.freeze([
  { dark: grassShade('#3f7a34'), light: grassShade('#83ab4c'), bump: 0.55 },   // grass
  { dark: '#6e5137', light: '#a5875f', bump: 0.8 },    // dirt
  { dark: '#c6ae74', light: '#e8d8a6', bump: 0.35 },   // sand
  { dark: '#64676d', light: '#a6a49d', bump: 1.3 },    // rock
  { dark: '#dbe4ee', light: '#fbfcfd', bump: 0.2 },    // snow
  { dark: '#9b8468', light: '#cbb899', bump: 0.7 },    // path
].map(Object.freeze));
if (GROUND_LOOK.length !== MATERIALS.length || MATERIAL_COLOURS.length !== MATERIALS.length) throw new Error('GROUND_LOOK needs one entry per ground material');

// A square picture of smooth noise that repeats without a seam, 4 numbers (0..255) per point:
// r = the value, g and b = its slope along x and z (128 = flat), a = a second, finer value.
export function noiseTile(size = 128, seed = 5) {
  const wrap = (n, x, z, s) => {
    const x0 = Math.floor(x), z0 = Math.floor(z), fx = x - x0, fz = z - z0, sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
    const at = (i, j) => rand(((i % n) + n) % n, ((j % n) + n) % n, s);
    const top = at(x0, z0) + (at(x0 + 1, z0) - at(x0, z0)) * sx, bot = at(x0, z0 + 1) + (at(x0 + 1, z0 + 1) - at(x0, z0 + 1)) * sx;
    return top + (bot - top) * sz;
  };
  const value = new Float32Array(size * size), fine = new Float32Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const u = i / size, v = j / size;
    value[j * size + i] = wrap(8, u * 8, v * 8, seed) * 0.55 + wrap(16, u * 16, v * 16, seed + 1) * 0.3 + wrap(32, u * 32, v * 32, seed + 2) * 0.15;
    fine[j * size + i] = wrap(32, u * 32, v * 32, seed + 3) * 0.6 + wrap(64, u * 64, v * 64, seed + 4) * 0.4;
  }
  const out = new Uint8Array(size * size * 4), byte = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const at = (i, j) => value[((j + size) % size) * size + ((i + size) % size)];
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = (j * size + i) * 4;
    out[k] = byte(value[j * size + i] * 255);
    out[k + 1] = byte(128 + (at(i + 1, j) - at(i - 1, j)) * 640);
    out[k + 2] = byte(128 + (at(i, j + 1) - at(i, j - 1)) * 640);
    out[k + 3] = byte(fine[j * size + i] * 255);
  }
  return out;
}

// ---- small shapes ----
function builder() {
  const positions = [], normals = [], colors = [], sway = [], indices = [];
  return {
    vertex(p, n, c, s = 0) { positions.push(...p); normals.push(...n); colors.push(...c); sway.push(s); return positions.length / 3 - 1; },
    tri(a, b, c) { indices.push(a, b, c); },
    done(withSway = false) { return { positions: new Float32Array(positions), normals: new Float32Array(normals), colors: new Float32Array(colors), indices: new Uint32Array(indices), ...(withSway ? { sway: new Float32Array(sway) } : {}) }; },
  };
}
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
export const TUFT = Object.freeze({ good: { blades: 4 }, best: { blades: 7 } });
export const TUFT_HEIGHT = 0.24;
// One tuft: a few bent blades that start at one spot. Each blade is 3 triangles, drawn from both sides (lit as if it faced up, like the ground).
export function tuftShape(level = 'good', seed = 3) {
  const b = builder(), { blades } = TUFT[level] ?? TUFT.good;
  const low = linear(grassShade('#47782f')), high = linear(grassShade('#9fbf52'));
  for (let k = 0; k < blades; k++) {
    const turn = (k / blades + rand(k, 1, seed) * 0.12) * Math.PI * 2, dx = Math.cos(turn), dz = Math.sin(turn);
    const h = TUFT_HEIGHT * (0.45 + 0.65 * rand(k, 2, seed)), lean = 0.04 + 0.11 * rand(k, 3, seed), from = 0.02 + 0.12 * rand(k, 4, seed), w = 0.009 + 0.007 * rand(k, 5, seed);
    const at = (up, out, side, bend) => [dx * (from + lean * out) - dz * side, h * up, dz * (from + lean * out) + dx * side, bend];
    const pts = [at(0, 0, -w, 0), at(0, 0, w, 0), at(0.6, 0.45, -w * 0.65, 0.4), at(0.6, 0.45, w * 0.65, 0.4), at(1, 1.15, 0, 1)];
    const ids = pts.map(([x, y, z, s]) => b.vertex([x, y, z], [0, 1, 0], mix(low, high, y / h), s));
    for (const [i, j, l] of [[0, 1, 2], [2, 1, 3], [2, 3, 4]]) { b.tri(ids[i], ids[j], ids[l]); b.tri(ids[i], ids[l], ids[j]); }
  }
  return b.done(true);
}
export const FLOWER_COLOURS = Object.freeze(['#f7f3e8', '#f2cf3a', '#e8e2ff', '#e98aa6']);
// A thin stalk and a small flat head of four petals. colour = the petal colour.
export function flowerShape(colour = FLOWER_COLOURS[0]) {
  const b = builder(), stalk = linear('#4d7a30'), petal = linear(colour), eye = linear('#d99a20'), h = 0.29;
  const s = [b.vertex([-0.006, 0, 0], [0, 1, 0], stalk, 0), b.vertex([0.006, 0, 0], [0, 1, 0], stalk, 0), b.vertex([0, h, 0], [0, 1, 0], stalk, 1)];
  b.tri(s[0], s[1], s[2]); b.tri(s[0], s[2], s[1]);
  const mid = b.vertex([0, h + 0.008, 0], [0, 1, 0], eye, 1);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
    const p = b.vertex([c * 0.058 - sn * 0.028, h, sn * 0.058 + c * 0.028], [0, 1, 0], petal, 1), q = b.vertex([c * 0.058 + sn * 0.028, h, sn * 0.058 - c * 0.028], [0, 1, 0], petal, 1);
    b.tri(mid, q, p); b.tri(mid, p, q);
  }
  return b.done(true);
}

// ---- stones ----
function icosphere(detail) {
  const t = (1 + Math.sqrt(5)) / 2;
  const unit = (p) => { const l = Math.hypot(...p); return p.map((v) => v / l); };
  const verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(unit);
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let d = 0; d < detail; d++) {
    const seen = new Map();
    const half = (a, b) => { const k = a < b ? `${a},${b}` : `${b},${a}`; if (!seen.has(k)) seen.set(k, verts.push(unit(verts[a].map((v, i) => v + verts[b][i]))) - 1); return seen.get(k); };
    faces = faces.flatMap(([a, b, c]) => { const ab = half(a, b), bc = half(b, c), ca = half(c, a); return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]; });
  }
  return { verts, faces };
}
function noise3(x, y, z, seed) {
  const y0 = Math.floor(y), f = y - y0, s = f * f * (3 - 2 * f);
  const lo = noise2(x, z, hash32(seed, y0) | 0), hi = noise2(x, z, hash32(seed, y0 + 1) | 0);
  return lo + (hi - lo) * s;
}
// A ball pushed in and out, with flat faces. It stays inside x, z: -radius..radius and y: 0..height.
export function stoneShape({ radius, height, seed = 1, detail = 1, colour = '#99948a', sink = 0.12 }) {
  const { verts, faces } = icosphere(detail), base = linear(colour);
  // two flat cuts give the stone broad faces, as broken rock has
  const cuts = [0, 1, 2].map((k) => { const a = rand(k, 21, seed) * Math.PI * 2, up = rand(k, 22, seed) * 1.2 - 0.2, l = Math.hypot(1, up); return { n: [Math.cos(a) / l, up / l, Math.sin(a) / l], d: 0.5 + 0.2 * rand(k, 23, seed) }; });
  const pts = verts.map(([x, y, z]) => {
    const n = noise3(x * 1.3 + 7, y * 1.3 + 7, z * 1.3 + 7, seed) * 0.75 + noise3(x * 3.5 + 3, y * 3.5 + 3, z * 3.5 + 3, seed ^ 99) * 0.25;
    let r = Math.min(1, 0.5 + 0.7 * n);   // never outside the plain ball
    for (const c of cuts) { const along = x * c.n[0] + y * c.n[1] + z * c.n[2]; if (along * r > c.d) r = c.d / along; }
    const yy = Math.max(-1 + sink, y * r);
    return [x * r * radius, ((yy + 1 - sink) / (2 - sink)) * height, z * r * radius];
  });
  // stretched to fill the kind's own box exactly (x, z: -radius..radius, y: 0..height): the view frames what it draws, so a stone that
  // were smaller than the plain ball would move the camera when the look changes
  [[-radius, radius], [0, height], [-radius, radius]].forEach(([to0, to1], axis) => {
    const lo = Math.min(...pts.map((p) => p[axis])), hi = Math.max(...pts.map((p) => p[axis]));
    for (const p of pts) p[axis] = to0 + ((p[axis] - lo) / (hi - lo)) * (to1 - to0);
  });
  const positions = new Float32Array(faces.length * 9), normals = new Float32Array(faces.length * 9), colors = new Float32Array(faces.length * 9), indices = new Uint32Array(faces.length * 3);
  faces.forEach((f, n) => {
    const [a, b, c] = f.map((i) => pts[i]);
    const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
    const nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...nn) || 1;
    const shade = 0.88 + 0.24 * rand(n, 4, seed), high = (a[1] + b[1] + c[1]) / (3 * height);
    [a, b, c].forEach((p, k) => {
      const o = n * 9 + k * 3;
      positions.set(p, o); normals.set(nn.map((v) => v / l), o);
      colors.set(base.map((v) => v * shade * (0.75 + 0.35 * high)), o);
      indices[n * 3 + k] = n * 3 + k;
    });
  });
  return { positions, normals, colors, indices };
}

// The hill marker: a grassy mound of the kind's own size (radius across, height tall, standing on the ground), with soft patches of colour.
export function moundShape({ radius, height, seed = 1, level = 'good' }) {
  const b = builder(), rings = level === 'best' ? 24 : 14, around = level === 'best' ? 64 : 36, look = GROUND_LOOK[0];
  const dark = linear(look.dark), light = linear(look.light), base = linear(grassShade(MATERIAL_COLOURS[0])), half = height / 2;
  for (let i = 0; i <= rings; i++) {
    const v = (i / rings) * Math.PI, y = Math.cos(v), ring = Math.sin(v);   // the same ellipsoid as the plain ball
    for (let k = 0; k <= around; k++) {
      const u = ((k % around) / around) * Math.PI * 2, x = Math.cos(u) * ring, z = Math.sin(u) * ring;
      const p = [x * radius, half + y * half, z * radius];
      const nx = x / radius, ny = y / half, nz = z / radius, l = Math.hypot(nx, ny, nz) || 1;
      const t = noise2(p[0] / 1.6, p[2] / 1.6, seed) * 0.65 + noise2(p[0] / 0.45, p[2] / 0.45, seed + 1) * 0.35;
      b.vertex(p, [nx / l, ny / l, nz / l], mix(mix(dark, light, t), base, 0.25));
    }
  }
  for (let i = 0; i < rings; i++) for (let k = 0; k < around; k++) {
    const a = i * (around + 1) + k, c = a + 1, d = a + around + 1, e = d + 1;
    b.tri(a, c, d); b.tri(c, e, d);
  }
  return b.done();
}
// Where tufts stand on that mound (only its upper part shows above the ground).
export function moundTufts({ radius, height, seed = 1, level = 'good' }) {
  const half = height / 2, perM2 = level === 'best' ? 8 : 3, max = level === 'best' ? 4000 : 1200;
  const count = Math.min(max, Math.round(Math.PI * radius * radius * perM2));
  const m4 = new Float32Array(count * 16);
  for (let q = 0; q < count; q++) {
    const d = Math.sqrt((q + rand(q, 1, seed)) / count) * 0.97, a = q * 2.399963 + rand(q, 2, seed) * 0.5;
    const turn = rand(q, 3, seed) * Math.PI * 2, s = 0.6 + 0.6 * rand(q, 4, seed), o = q * 16;
    m4[o] = Math.cos(turn) * s; m4[o + 2] = -Math.sin(turn) * s; m4[o + 5] = s; m4[o + 8] = Math.sin(turn) * s; m4[o + 10] = Math.cos(turn) * s;
    m4[o + 12] = Math.cos(a) * d * radius; m4[o + 13] = half + Math.sqrt(1 - d * d) * half - 0.02; m4[o + 14] = Math.sin(a) * d * radius; m4[o + 15] = 1;
  }
  return m4;
}
