// Relief view of the ground: the numbers behind it. Pure and deterministic: no DOM, no three.js, nothing about the world is changed.
// The grid is the one of terrain.mjs: size x size heights in rows, vertex (i,j) at (i*cell, height, j*cell). x runs east, z runs south.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const FLAT_BELOW = 0.05;   // metres between lowest and highest under which the ground counts as flat
// The light comes from the north-west (towards -x and -z), half way up the sky.
export const LIGHT = Object.freeze([-0.5, Math.SQRT1_2, -0.5]);
// Soft height colours, sRGB 0..1, from the lowest ground to the highest.
export const STOPS = Object.freeze(['#8fbf9f', '#bdd39a', '#e6da9e', '#d9b48a', '#c2988c', '#e9e4e0'].map((h) => Object.freeze([1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255))));
export const STEPS = Object.freeze([0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000]);
const MOST_LINES = 10;

export function reliefStats(heights) {
  let min = Infinity, max = -Infinity;
  for (const h of heights) { if (h < min) min = h; if (h > max) max = h; }
  return { min, max, flat: !(max - min >= FLAT_BELOW) };
}

// The way the ground faces at vertex (i,j): a unit vector, from the neighbours (one sided on the edges).
export function normalAt(size, cell, heights, i, j) {
  const i0 = Math.max(i - 1, 0), i1 = Math.min(i + 1, size - 1), j0 = Math.max(j - 1, 0), j1 = Math.min(j + 1, size - 1);
  const dx = (heights[j * size + i1] - heights[j * size + i0]) / ((i1 - i0) * cell);
  const dz = (heights[j1 * size + i] - heights[j0 * size + i]) / ((j1 - j0) * cell);
  const len = Math.hypot(dx, 1, dz);
  return [-dx / len, 1 / len, -dz / len];
}
export const slopeDegrees = (normal) => Math.acos(clamp(normal[1], -1, 1)) * 180 / Math.PI;

// How bright a piece of ground is: slopes facing the light are brighter, slopes facing away are darker, and steep ground is a little darker.
export function shadeOf(normal) {
  const lit = Math.max(0, normal[0] * LIGHT[0] + normal[1] * LIGHT[1] + normal[2] * LIGHT[2]);
  return (0.4 + 0.8 * lit) * (1 - 0.25 * (1 - normal[1]));
}

// t from 0 (lowest) to 1 (highest) -> [r, g, b], sRGB 0..1.
export function heightColour(t) {
  const at = clamp(Number.isFinite(t) ? t : 0, 0, 1) * (STOPS.length - 1), k = Math.min(STOPS.length - 2, Math.floor(at)), f = at - k;
  return [0, 1, 2].map((c) => STOPS[k][c] + (STOPS[k + 1][c] - STOPS[k][c]) * f);
}

// One colour per vertex: the height colour times the shade. Float32Array of sRGB values 0..1, three per vertex.
export function reliefColours({ size, cell, heights }) {
  const { min, max, flat } = reliefStats(heights), out = new Float32Array(size * size * 3);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = j * size + i, colour = heightColour(flat ? 0 : (heights[k] - min) / (max - min)), shade = shadeOf(normalAt(size, cell, heights, i, j));
    for (let c = 0; c < 3; c++) out[k * 3 + c] = clamp(colour[c] * shade, 0, 1);
  }
  return out;
}

// The height between two contour lines: the smallest round step that gives at most about ten lines. 0 for flat ground.
export function contourStep(range) {
  if (!(range >= FLAT_BELOW)) return 0;
  return STEPS.find((s) => range / s <= MOST_LINES) ?? STEPS.at(-1);
}

// The contour lines as pairs of points [x, y, z, x, y, z, ...], cut through the same two triangles per square that the ground is drawn with.
export function contourSegments({ size, cell, heights }, step) {
  const out = [];
  if (!(step > 0)) return out;
  const tri = (ids) => {
    const h = ids.map((k) => heights[k]), lo = Math.min(...h), hi = Math.max(...h);
    for (let n = Math.floor(lo / step) + 1; n * step <= hi; n++) {
      const level = n * step, ends = [];
      for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
        if ((h[a] >= level) === (h[b] >= level)) continue;
        const t = (level - h[a]) / (h[b] - h[a]), ka = ids[a], kb = ids[b];
        const x = (ka % size) + ((kb % size) - (ka % size)) * t, z = Math.floor(ka / size) + (Math.floor(kb / size) - Math.floor(ka / size)) * t;
        ends.push(x * cell, level, z * cell);
      }
      if (ends.length === 6) out.push(...ends);
    }
  };
  for (let j = 0; j < size - 1; j++) for (let i = 0; i < size - 1; i++) {
    const a = j * size + i, b = a + size;
    tri([a, b, a + 1]); tri([a + 1, b, b + 1]);
  }
  return out;
}

export const metres = (v) => { const r = Math.round(v * 10) / 10; return `${r === 0 ? 0 : r} m`; };
// The words of the small key. `ground` is reliefStats plus the step, or null when there is no ground.
export function reliefKeyText(ground) {
  if (!ground) return 'There is no ground yet.';
  if (ground.flat) return 'This ground is flat.';
  return `Lowest ${metres(ground.min)}, highest ${metres(ground.max)}. Lines every ${metres(ground.step)}.`;
}
