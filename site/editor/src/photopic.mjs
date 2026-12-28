// "Photo picture": the plain sums behind the photo of the view (size, time left, limits, the words, texture and pose maths).
// Pure: no DOM, no three.js, no clock, no Math.random. The browser parts are site/editor/photo-copy.js (the copier) and
// site/editor/photo-picture.js (the panel); site/vendor/pathtracer/ does the light bouncing.
import { noiseTile, GROUND_LOOK, linear } from './groundshapes.mjs';
import { MATERIAL_COLOURS } from './terrain.mjs';

export const QUALITY = Object.freeze({ quick: 60, fine: 300 });
export const WIDTHS = Object.freeze([960, 1280, 1920]);
export const MAX_HEIGHT = 2160;
export const NO_WEBGPU = 'Photo picture needs WebGPU, which this browser does not offer here. Open this page in a current Chrome or Edge on a computer.';
export const NO_START = 'The photo picture did not start on this graphics chip. Close other tabs, then try a smaller size in a current Chrome or Edge.';
export const STALLED = 'The photo picture stopped getting further on this graphics chip. You can save what you see.';
export const LOST = 'The graphics chip stopped the photo picture, often because memory ran out. Try the smaller size.';
export const GROUND_PHOTO_NOTE = 'The ground inside the sky photo cannot catch shadows here.';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---- size and time ----

// The picture's size in the view's own shape: `width` wide, unless that would make it taller than MAX_HEIGHT.
export function pictureSize(aspect, width) {
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 16 / 9, even = (v) => Math.max(2, Math.round(v / 2) * 2);
  const height = width / a;
  return height <= MAX_HEIGHT ? { width: even(width), height: even(height) } : { width: even(MAX_HEIGHT * a), height: MAX_HEIGHT };
}

// One long line cut into lines that fit (fits(text) says so), at spaces where there are any and never dropping a character.
export function wrapLine(text, fits) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(' ').filter(Boolean)) {
    const joined = line ? `${line} ${word}` : word;
    if (fits(joined)) { line = joined; continue; }
    if (line) lines.push(line);
    line = '';
    for (const c of word) { if (line && !fits(line + c)) { lines.push(line); line = ''; } line += c; }
  }
  if (line) lines.push(line);
  return lines;
}

// The size picked by itself: 1280 only for a large view on a computer with plenty of memory, else 960.
export const autoWidth = ({ viewWidth = 0, memory = 0 } = {}) => (viewWidth >= 1280 && memory >= 8 ? 1280 : 960);

// Seconds still to go. `first` and `now` are { passes, ms }: the first time a pass was reported, and the latest.
// null until there are two different passes to measure between: a guess from nothing would be made-up progress.
export function secondsLeft(first, now, target) {
  if (!first || !now || !(now.passes > first.passes) || !(now.ms > first.ms)) return null;
  return Math.max(0, (target - now.passes) * (now.ms - first.ms) / (now.passes - first.passes) / 1000);
}

export function timeWords(seconds) {
  if (seconds === null || seconds === undefined) return '';
  if (seconds < 8) return 'a few seconds left';
  if (seconds < 100) return `about ${Math.round(seconds / 5) * 5} seconds left`;
  if (seconds < 3600) return `about ${Math.round(seconds / 60)} minutes left`;
  return 'over an hour left';
}

export function passLine(passes, target, seconds) {
  const words = timeWords(seconds);
  return `Pass ${Math.min(target, Math.floor(passes))} of ${target}${words ? `, ${words}` : ''}`;
}

// ---- limits ----

// The copied scene's largest store on the graphics chip takes 120 bytes for each stored triangle (measured with three-mesh-bvh 0.10.1
// for unshared corners; shared corners take about 30). 130 leaves a little room. Above 1,500,000 the preparing alone takes too long.
export const BYTES_PER_TRIANGLE = 130;
export const MAX_STORED = 1_500_000;
export const MAX_DRAWN = 6_000_000;

export function triangleLimit({ maxBinding = 134_217_728, memory = 0 } = {}) {
  const stored = Math.min(MAX_STORED, Math.floor(maxBinding / BYTES_PER_TRIANGLE));
  return memory > 0 && memory <= 4 ? Math.min(stored, 600_000) : stored;
}

const thousands = (n) => String(Math.round(n / 1000) * 1000).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

// null when the view fits, otherwise the sentence to show before anything starts. stored: triangles kept once for each shape;
// drawn: triangles counted once for each copy of a shape.
export function tooBig({ stored, drawn }, limits = {}) {
  const max = triangleLimit(limits), most = limits.memory > 0 && limits.memory <= 4 ? MAX_DRAWN / 2 : MAX_DRAWN;
  if (stored > max) return `This world has ${thousands(stored)} triangles of shapes, more than a photo picture can hold here (about ${thousands(max)}). Remove some things and try again.`;
  if (drawn > most) return `This world shows ${thousands(drawn)} triangles, more than a photo picture can work through here (about ${thousands(most)}). Remove some things and try again.`;
  return null;
}

// ---- what a photo picture cannot draw ----

export const LEFT_OUT = Object.freeze({
  rain: 'falling rain',
  snow: 'falling snow',
  effects: 'fire and smoke effects',
  splats: 'captured scans',
  haze: 'the far haze',
  shader: 'some special surfaces',
});

export function leftOutLine(kinds) {
  const words = Object.keys(LEFT_OUT).filter((k) => [...kinds].includes(k)).map((k) => LEFT_OUT[k]);
  return words.length ? `Not in the photo picture: ${words.join(', ')}.` : '';
}

// ---- texture maths ----

// Position in metres to picture coordinates, one direction for each triangle (the choice the page's own surfaces make).
// positions: corners of unshared triangles (9 numbers each). offset is added first (after stretch); size is the part's size.
export function boxUv(positions, { stretch = [1, 1, 1], offset = [0, 0, 0], size = [1, 1, 1], tile = [1, 1], round = false, grain = false } = {}) {
  const n = positions.length / 3, uv = new Float32Array(n * 2), p = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i + 2 < n; i += 3) {
    for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) p[k][c] = positions[(i + k) * 3 + c] * stretch[c] + offset[c];
    const [a, b, c] = p;
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const N = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const len3 = Math.hypot(...N) || 1, x = Math.abs(N[0]) / len3, y = Math.abs(N[1]) / len3, z = Math.abs(N[2]) / len3;
    let angle0 = 0;
    p.forEach((v, k) => {
      let u, w, len;
      if (round && y < 0.75) {
        const r = (size[0] + size[2]) * 0.25;
        let angle = Math.atan2(v[0] - offset[0], v[2] - offset[2]);
        if (k === 0) angle0 = angle;
        else if (angle - angle0 > Math.PI) angle -= 2 * Math.PI;
        else if (angle0 - angle > Math.PI) angle += 2 * Math.PI;
        u = angle * r; w = v[1]; len = [size[0], size[1]];
      } else if (y > x && y > z) { u = v[0]; w = v[2]; len = [size[0], size[2]]; }
      else if (x > z) { u = v[2]; w = v[1]; len = [size[2], size[1]]; }
      else { u = v[0]; w = v[1]; len = [size[0], size[1]]; }
      if (grain && len[1] > len[0]) [u, w] = [w, u];
      uv[(i + k) * 2] = u / tile[0]; uv[(i + k) * 2 + 1] = w / tile[1];
    });
  }
  return uv;
}

// A height picture (red of RGBA bytes) to a surface-direction picture. strength: metres from black to white; tile: metres it covers.
export function bumpToNormal(data, width, height, strength, tile = [1, 1]) {
  const out = new Uint8Array(width * height * 4), at = (x, y) => data[(((y + height) % height) * width + ((x + width) % width)) * 4] / 255 * strength;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) / (2 * tile[0] / width), dy = (at(x, y + 1) - at(x, y - 1)) / (2 * tile[1] / height), l = Math.hypot(dx, dy, 1), k = (y * width + x) * 4;
    out[k] = Math.round((-dx / l * 0.5 + 0.5) * 255); out[k + 1] = Math.round((-dy / l * 0.5 + 0.5) * 255); out[k + 2] = Math.round((1 / l * 0.5 + 0.5) * 255); out[k + 3] = 255;
  }
  return out;
}

// Gentle ripples for still water, as a surface-direction picture that repeats.
export function rippleNormals(size = 256) {
  const h = new Float32Array(size * size);
  for (const [a, b, k, phase] of [[1, 2, 0.5, 0], [3, -1, 0.35, 1.7], [-4, 5, 0.2, 2.9], [7, 3, 0.12, 0.4], [-6, -9, 0.08, 4.1]])
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] += k * Math.sin((a * x + b * y) / size * 2 * Math.PI + phase);
  const bytes = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) bytes[i * 4] = Math.round(clamp(h[i] / 2.6 + 0.5, 0, 1) * 255);
  return bumpToNormal(bytes, size, size, 0.5, [5, 5]);
}

// ---- the ground ----

export const GROUND_METRES = 36;   // one picture of ground covers this; 30 paving slabs of 1.2 m fit in it
const encode = (v) => Math.round(255 * clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055, 0, 1));
export const luminance = (c) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;

// The mean colour (linear) of each ground paint as the page mixes it, and the paint colours themselves (linear) to recognise them by.
export const PAINT = Object.freeze(GROUND_LOOK.map((g, i) => {
  const dark = linear(g.dark), light = linear(g.light);
  return Object.freeze({ paint: linear(MATERIAL_COLOURS[i]), dark, light, mean: dark.map((v, k) => (v + light[k]) / 2) });
}));

export function paintOf(r, g, b) {
  let best = 0, far = Infinity;
  PAINT.forEach((p, i) => { const d = (p.paint[0] - r) ** 2 + (p.paint[1] - g) ** 2 + (p.paint[2] - b) ** 2; if (d < far) { far = d; best = i; } });
  return best;
}

// A picture of ground: patches many metres wide down to grains. tones: value 0..1 for each pixel.
export function groundTones(size = 1024) {
  const noise = noiseTile(128), out = new Float32Array(size * size);
  const at = (u, v, channel) => {
    u *= 128; v *= 128;
    const x = Math.floor(u), y = Math.floor(v), fx = u - x, fy = v - y, g = (i, j) => noise[((((j % 128) + 128) % 128) * 128 + (((i % 128) + 128) % 128)) * 4 + channel];
    return ((g(x, y) * (1 - fx) + g(x + 1, y) * fx) * (1 - fy) + (g(x, y + 1) * (1 - fx) + g(x + 1, y + 1) * fx) * fy) / 255;
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const t = at(u, v, 0) * 0.5 + at(v * 4, u * 4, 0) * 0.3 + at(u * 19, v * 19, 3) * 0.2;
    out[y * size + x] = clamp((t - 0.5) * 2.4 + 0.5, 0, 1);
  }
  return out;
}

// The ground picture for one paint: its dark and light (linear, one of PAINT's) mixed by the tones, as sRGB bytes.
export function groundColours(tones, size, { dark, light }) {
  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < tones.length; i++) {
    const t = tones[i];
    for (let c = 0; c < 3; c++) out[i * 4 + c] = encode(dark[c] + (light[c] - dark[c]) * t);
    out[i * 4 + 3] = 255;
  }
  return out;
}

// One grey picture for ground with several paints at once: the colours come from the corners, the picture only varies them.
// gain: what the corner colours must be multiplied by, because a picture cannot be brighter than white.
export function groundGrey(tones, size) {
  const out = new Uint8Array(size * size * 4), top = 1.3;
  for (let i = 0; i < tones.length; i++) { const v = encode((0.7 + 0.6 * tones[i]) / top); out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v; out[i * 4 + 3] = 255; }
  return { data: out, gain: top };
}

// Rain darkens the ground and snow whitens it (the numbers of wetSnowShader in finish.mjs). colour is linear.
export function wetSnow(colour, wet = 0, snow = 0) {
  const white = [0.85, 0.88, 0.93];
  return colour.map((v, i) => v * (1 - 0.45 * wet) * (1 - 0.75 * snow) + white[i] * 0.75 * snow);
}

// ---- water ----

// What is seen down into each water of src/water-surface.mjs (test/photopic.test.mjs holds these against that file).
const lin = (r, g, b) => [r ** 2.2, g ** 2.2, b ** 2.2];
export const WATER = Object.freeze({
  pond: { sand: lin(0.56, 0.49, 0.34), deep: lin(0.06, 0.23, 0.24), lost: [2.3, 1.3, 1.35], roughness: 0.05 },
  sea: { sand: lin(0.70, 0.64, 0.46), deep: lin(0.03, 0.21, 0.36), lost: [1.5, 0.65, 0.45], roughness: 0.07 },
  fountain: { sand: lin(0.52, 0.62, 0.62), deep: lin(0.14, 0.45, 0.56), lost: [2.4, 1.0, 0.7], roughness: 0.08 },
  jet: { sand: lin(0.62, 0.82, 0.92), deep: lin(0.62, 0.82, 0.92), lost: [0, 0, 0], roughness: 0.45 },
});

export function waterColour(flavour, depth) {
  const w = WATER[flavour] ?? WATER.pond;
  return w.sand.map((bed, i) => { const through = Math.exp(-Math.max(0, depth) * w.lost[i]); return bed * through + w.deep[i] * (1 - through); });
}

// ---- lit windows at night ----

const fract = (v) => v - Math.floor(v);
export function surfHash(x, y, z) {
  const p = [x, y, z].map((v) => fract(v * 0.3183099 + 0.1) * 17);
  return fract(p[0] * p[1] * p[2] * (p[0] + p[1] + p[2]));
}
// How brightly one lit window shines, 0 (dark) to 1, as surfacedraw.mjs decides it. A long band of glass gets the average of its panes.
export function windowShine(offset, size, seed) {
  if (Math.max(size[0], size[2]) >= 2.5) return 0.7 * 0.825;
  const cell = offset.map((v) => Math.floor(v * 3) + seed);
  return surfHash(...cell) >= 0.3 ? 0.65 + 0.35 * surfHash(cell[0] + 7, cell[1] + 7, cell[2] + 7) : 0;
}

// ---- people and animals: the pose as it is now ----

// Morph targets first (as the graphics card does), then the skeleton. Every list is flat: 3 numbers a corner for positions,
// 4 a corner for skinIndex and skinWeight. matrices: for each bone its world matrix times its inverse bind matrix (16 numbers,
// column by column). bind / bindInverse: the mesh's own two matrices. Returns new positions.
export function posed(positions, { morphs = [], influences = [], relative = false, skinIndex = null, skinWeight = null, matrices = [], bind = null, bindInverse = null } = {}) {
  const n = positions.length / 3, out = Float32Array.from(positions);
  morphs.forEach((morph, m) => {
    const w = influences[m] ?? 0;
    if (!w) return;
    for (let i = 0; i < n * 3; i++) out[i] += w * (relative ? morph[i] : morph[i] - positions[i]);
  });
  if (!skinIndex) return out;
  const apply = (e, x, y, z) => {
    const d = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
    return [(e[0] * x + e[4] * y + e[8] * z + e[12]) * d, (e[1] * x + e[5] * y + e[9] * z + e[13]) * d, (e[2] * x + e[6] * y + e[10] * z + e[14]) * d];
  };
  for (let i = 0; i < n; i++) {
    const [bx, by, bz] = apply(bind, out[i * 3], out[i * 3 + 1], out[i * 3 + 2]);
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 4; k++) {
      const w = skinWeight[i * 4 + k];
      if (!w) continue;
      const p = apply(matrices[skinIndex[i * 4 + k]], bx, by, bz);
      x += w * p[0]; y += w * p[1]; z += w * p[2];
    }
    out.set(apply(bindInverse, x, y, z), i * 3);
  }
  return out;
}

// A mirrored copy turns triangles inside out: swap two corners of each one. list is flat, `item` numbers a corner.
export function flipWinding(list, item) {
  for (let t = 0; t + 3 * item <= list.length; t += 3 * item) for (let c = 0; c < item; c++) { const a = t + item + c, b = t + 2 * item + c, v = list[a]; list[a] = list[b]; list[b] = v; }
  return list;
}
