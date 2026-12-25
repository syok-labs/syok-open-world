// Surface patterns for the Film look: wood grain, brick courses, speckle and so on, made in the browser by filling pixel arrays. No file is
// downloaded, no clock, no random: the same name and size always give the same bytes. Pure: no DOM, no three.js.
//
// makePattern(name, size) -> { width, height, tile:[w,h], colour, data, mean }
//   colour  RGBA bytes (sRGB): a TINT that multiplies the part's own colour, so one set serves every colour. `mean` is its average in linear
//           light per channel; the material divides by it, so a patterned part is as bright on average as the plain one.
//   data    RGBA bytes: R = height (bump), G = how rough (multiplies the material's roughness), B = mortar joint (drawn grey whatever the part's colour), A unused (255).
//   tile    the size in real metres that one copy of the pattern covers (u first), so a brick is brick-sized on any wall.
// Every pattern repeats without a seam.

const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

// A number in 0..1 from whole numbers: the same on every machine.
export function hash2(x, y, seed = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const mod = (a, n) => ((a % n) + n) % n;
// Smooth noise that repeats every `px` by `py` cells. u, v are 0..1 across the tile.
function noise(u, v, px, py, seed) {
  const x = u * px, y = v * py, ix = Math.floor(x), iy = Math.floor(y), fx = smooth(x - ix), fy = smooth(y - iy);
  const at = (i, j) => hash2(mod(i, px), mod(j, py), seed);
  return lerp(lerp(at(ix, iy), at(ix + 1, iy), fx), lerp(at(ix, iy + 1), at(ix + 1, iy + 1), fx), fy);
}
const fbm = (u, v, px, py, seed, octaves = 3) => {
  let s = 0, a = 1, total = 0;
  for (let o = 0; o < octaves; o++) { s += a * noise(u, v, px << o, py << o, seed + o * 17); total += a; a *= 0.55; }
  return s / total;
};
// Courses of blocks, every other course shifted: which block a point is in, and how far it is from that block's edge (in metres).
function courses(u, v, [tw, th], cols, rows, shift, jitter, seed) {
  const row = Math.floor(v * rows), y = v * rows - row;
  const off = (row % 2) * shift + (jitter ? (hash2(row, 7, seed) - 0.5) * jitter : 0);
  const cx = u * cols + off, col = Math.floor(cx), x = cx - col;
  return { id: hash2(mod(col, cols), row, seed + 3), edge: Math.min(Math.min(x, 1 - x) * (tw / cols), Math.min(y, 1 - y) * (th / rows)), x, y };
}

// Each entry: tile in metres, and at(u, v) -> [r, g, b, height, rough, joint], all 0..1 (r, g, b before the mean is taken out).
export const PATTERNS = Object.freeze({
  // planks run along u
  wood: { tile: [1.2, 0.6], at(u, v) {
    const plank = Math.floor(v * 4), y = v * 4 - plank, id = hash2(plank, 1, 11);
    const warp = fbm(u, v, 3, 8, 21) * 0.9 + id * 5;
    const grain = Math.abs(Math.sin((y * 5 + warp * 2.2) * Math.PI));
    const fine = noise(u, v, 8, 96, 31);
    const gap = Math.min(y, 1 - y) * 0.15 < 0.003 ? 1 : 0;
    const t = clamp(0.74 + id * 0.16 + grain * 0.14 + (fine - 0.5) * 0.16) * (gap ? 0.55 : 1);
    return [t, t * lerp(0.93, 1, grain), t * lerp(0.86, 0.98, grain), gap ? 0.1 : 0.55 + grain * 0.2 + fine * 0.1, clamp(0.85 + (1 - grain) * 0.15)];
  } },
  // 4 bricks of 240 mm by 8 courses of 75 mm, mortar lines about 10 mm
  brick: { tile: [0.96, 0.6], at(u, v) {
    const c = courses(u, v, [0.96, 0.6], 4, 8, 0.5, 0, 5), mortar = c.edge < 0.0065, grit = fbm(u, v, 48, 32, 8, 2);
    if (mortar) { const g = 0.93 + (grit - 0.5) * 0.14; return [g, g, g, 0.15 + grit * 0.1, 1, 1]; }
    const t = 0.56 + c.id * 0.26 + (grit - 0.5) * 0.22 + (fbm(u, v, 8, 6, 9) - 0.5) * 0.14;
    return [t, t * (0.93 + hash2(Math.floor(c.id * 997), 2, 1) * 0.04), t * 0.91, 0.75 + (grit - 0.5) * 0.25, clamp(0.85 + grit * 0.15)];
  } },
  // cast concrete: soft blotches, fine speckle, a few small holes
  concrete: { tile: [2, 2], at(u, v) {
    const blot = fbm(u, v, 5, 5, 41), speck = noise(u, v, 96, 96, 42), hole = noise(u, v, 48, 48, 43) > 0.86 ? 1 : 0;
    const t = 0.83 + (blot - 0.5) * 0.3 + (speck - 0.5) * 0.14 - hole * 0.2;
    return [t, t, t * 0.985, 0.6 + (speck - 0.5) * 0.3 - hole * 0.4, clamp(0.9 + blot * 0.1)];
  } },
  plaster: { tile: [1.5, 1.5], at(u, v) {
    const blot = fbm(u, v, 4, 4, 51), bump = fbm(u, v, 32, 32, 52, 2);
    const t = 0.9 + (blot - 0.5) * 0.14 + (bump - 0.5) * 0.1;
    return [t, t * 0.995, t * 0.98, bump, clamp(0.9 + blot * 0.1)];
  } },
  // dressed stone: 3 uneven blocks by 4 courses of 300 mm
  stone: { tile: [1.8, 1.2], at(u, v) {
    const c = courses(u, v, [1.8, 1.2], 3, 4, 0.45, 0.3, 61), grit = fbm(u, v, 24, 16, 62), chip = fbm(u, v, 9, 6, 63);
    const edge = c.edge + (chip - 0.5) * 0.02;
    if (edge < 0.008) { const g = 0.62 + (grit - 0.5) * 0.2; return [g, g * 0.98, g * 0.94, 0.1, 1]; }
    const t = 0.66 + c.id * 0.28 + (grit - 0.5) * 0.3 + (chip - 0.5) * 0.12;
    return [t * (0.97 + c.id * 0.03), t, t * (1.02 - c.id * 0.05), clamp(0.45 + smooth(clamp(edge / 0.05)) * 0.3 + (grit - 0.5) * 0.4), clamp(0.85 + grit * 0.15)];
  } },
  // roof tiles: rounded lower edges, each row lapping the one under it (v runs up the slope)
  rooftile: { tile: [1.2, 1.2], at(u, v) {
    const c = courses(u, v, [1.2, 1.2], 6, 5, 0.5, 0, 71), grit = fbm(u, v, 40, 40, 72, 2);
    const curve = Math.sin(c.x * Math.PI), lip = c.y < 0.13 * (1.6 - curve) ? 1 : 0, side = Math.min(c.x, 1 - c.x) < 0.05 ? 1 : 0;
    const t = (0.68 + c.id * 0.24 + (grit - 0.5) * 0.2 + curve * 0.08) * (lip ? 0.62 : 1) * (side ? 0.8 : 1);
    return [t, t * 0.97, t * 0.95, clamp(curve * 0.45 + (1 - c.y) * 0.5 - side * 0.2), clamp(0.8 + grit * 0.2)];
  } },
  // brushed metal: long fine strokes along u
  metal: { tile: [0.8, 0.4], at(u, v) {
    const stroke = noise(u, v, 4, 128, 81), fine = noise(u, v, 16, 64, 82), blot = fbm(u, v, 4, 3, 83);
    const t = 0.9 + (stroke - 0.5) * 0.12 + (blot - 0.5) * 0.08;
    return [t, t, t, 0.5 + (stroke - 0.5) * 0.3, clamp(0.72 + fine * 0.2 + blot * 0.16)];
  } },
  // painted timber, iron or plastic: nearly even, so paint stays paint
  paint: { tile: [1, 1], at(u, v) {
    const blot = fbm(u, v, 4, 4, 91), peel = noise(u, v, 40, 40, 92);
    const t = 0.95 + (blot - 0.5) * 0.08 + (peel - 0.5) * 0.04;
    return [t, t, t, 0.5 + (peel - 0.5) * 0.3, clamp(0.82 + blot * 0.18)];
  } },
  asphalt: { tile: [1.2, 1.2], at(u, v) {
    const grit = noise(u, v, 80, 80, 101), stone = hash2(Math.floor(u * 64), Math.floor(v * 64), 102), blot = fbm(u, v, 3, 3, 103);
    const t = 0.66 + (grit - 0.5) * 0.3 + (stone > 0.92 ? 0.18 : 0) + (blot - 0.5) * 0.16;
    return [t, t, t, 0.4 + (grit - 0.5) * 0.7 + (stone > 0.92 ? 0.2 : 0), clamp(0.85 + grit * 0.15)];
  } },
  // woven cloth
  fabric: { tile: [0.32, 0.32], at(u, v) {
    const a = Math.sin(u * 40 * 2 * Math.PI), b = Math.sin(v * 40 * 2 * Math.PI), weave = (a * b + 1) / 2, blot = fbm(u, v, 3, 3, 111);
    const t = 0.82 + weave * 0.14 + (blot - 0.5) * 0.14;
    return [t, t, t, weave, 1];
  } },
  grass: { tile: [2, 2], at(u, v) {
    const clump = fbm(u, v, 7, 7, 121), blade = noise(u, v, 96, 48, 122), dry = fbm(u, v, 4, 4, 123);
    const t = 0.7 + (clump - 0.5) * 0.42 + (blade - 0.5) * 0.32;
    return [t * (0.96 + dry * 0.1), t, t * (1 - dry * 0.08), clamp(clump * 0.4 + blade * 0.6), 1];
  } },
  sand: { tile: [1.5, 1.5], at(u, v) {
    const ripple = fbm(u, v, 5, 9, 131), grain = noise(u, v, 96, 96, 132), pebble = noise(u, v, 40, 40, 133) > 0.85 ? 1 : 0;
    const t = 0.85 + (ripple - 0.5) * 0.24 + (grain - 0.5) * 0.18 - pebble * 0.16;
    return [t, t * 0.99, t * 0.97, clamp(ripple * 0.5 + grain * 0.3 + pebble * 0.3), 1];
  } },
});
export const PATTERN_NAMES = Object.freeze(Object.keys(PATTERNS));
export const PATTERN_SIZE = Object.freeze({ good: 128, best: 256 });   // pixels a side

const byte = (v) => Math.round(clamp(v) * 255);
const toLinear = (b) => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };

export function makePattern(name, size = PATTERN_SIZE.good) {
  const p = PATTERNS[name];
  if (!p) return null;
  const colour = new Uint8Array(size * size * 4), data = new Uint8Array(size * size * 4), sum = [0, 0, 0];
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const [r, g, b, height, rough, joint = 0] = p.at((i + 0.5) / size, (j + 0.5) / size), k = (j * size + i) * 4;
    colour[k] = byte(r); colour[k + 1] = byte(g); colour[k + 2] = byte(b); colour[k + 3] = 255;
    data[k] = byte(height); data[k + 1] = byte(rough); data[k + 2] = byte(joint); data[k + 3] = 255;
    sum[0] += toLinear(colour[k]); sum[1] += toLinear(colour[k + 1]); sum[2] += toLinear(colour[k + 2]);
  }
  return { width: size, height: size, tile: [...p.tile], colour, data, mean: sum.map((v) => v / (size * size)) };
}

// Bytes of graphics memory one pattern takes (two textures with their smaller copies).
export const patternBytes = (size) => Math.round(size * size * 4 * 2 * (4 / 3));
