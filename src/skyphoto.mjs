// What a sky photo says about the light: where its sun is, how strong and what colour, and the averages of sky and land. Also the small copy the
// sky light is made from. Pure: no DOM and no three.js. The picture is equirectangular, rows from the top, four values a pixel, linear light.
// Directions follow src/sky.mjs (+x east, +y up, +z south); the pixel in column u (0..1) looks along the angle (u - 0.5) * 360 degrees from +x to +z.
export const LIGHT_WIDTH = 1024, LIGHT_HEIGHT = 512;   // always this size: three.js builds its programs for the size of the sky light
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lum = (r, g, b) => r * 0.2126 + g * 0.7152 + b * 0.0722;

// The value of every possible half float (the form the reader gives, to save memory).
export function halfTable() {
  const out = new Float32Array(65536);
  for (let h = 0; h < 65536; h++) {
    const e = (h >> 10) & 31, m = h & 1023, v = e === 0 ? m * 2 ** -24 : e === 31 ? 65504 : (1 + m / 1024) * 2 ** (e - 15);
    out[h] = h & 0x8000 ? -v : v;
  }
  return out;
}

// The direction of a place in the picture, turned by `turn` degrees about the upright axis.
export function turned([x, y, z], turn = 0) {
  const a = (turn * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [x * c + z * s, y, -x * s + z * c];
}
export function pixelDirection(x, y, width, height) {
  const el = (0.5 - (y + 0.5) / height) * Math.PI, az = ((x + 0.5) / width - 0.5) * 2 * Math.PI;
  return [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)];
}

// { direction, elevationDeg, sunColour, sunStrength, sky, land, mean, cap } of a picture. `at(i)` gives the i-th value of its data.
export function readSky(width, height, at) {
  const half = Math.ceil(height / 2), omega = new Float32Array(height);   // the share of the whole sphere one pixel of a row covers, in steradians
  for (let y = 0; y < height; y++) omega[y] = ((2 * Math.PI) / width) * (Math.PI / height) * Math.cos((0.5 - (y + 0.5) / height) * Math.PI);
  let peak = -1, px = 0, py = 0, sum = 0, area = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4, l = lum(at(i), at(i + 1), at(i + 2));
    sum += Math.min(l, 20) * omega[y]; area += omega[y];
    if (y < half && l > peak) { peak = l; px = x; py = y; }   // the sun is looked for above the horizon: a shiny floor is not it
  }
  const cap = clamp((8 * sum) / area, 4, 20);   // brighter than this belongs to the sun lamp, not to the sky light
  // the middle of the bright spot
  const reach = Math.max(1, width >> 8), middle = [0, 0, 0];
  for (let y = Math.max(0, py - reach); y <= Math.min(half - 1, py + reach); y++) for (let dx = -reach; dx <= reach; dx++) {
    const x = (px + dx + width) % width, i = (y * width + x) * 4, l = lum(at(i), at(i + 1), at(i + 2));
    if (l < peak * 0.25) continue;
    const d = pixelDirection(x, y, width, height);
    for (let k = 0; k < 3; k++) middle[k] += d[k] * l;
  }
  const n = Math.hypot(...middle) || 1, direction = middle[1] > 0 ? middle.map((v) => v / n) : [0, 1, 0];
  // what the spot gives above the cap, and the plain averages of sky and land
  const over = [0, 0, 0], sky = [0, 0, 0], land = [0, 0, 0];
  let skyArea = 0, landArea = 0, mean = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4, r = at(i), g = at(i + 1), b = at(i + 2), l = lum(r, g, b), w = omega[y], k = l > cap ? cap / l : 1;
    if (k < 1 && y < half) { over[0] += r * (1 - k) * w; over[1] += g * (1 - k) * w; over[2] += b * (1 - k) * w; }
    const into = y < half ? sky : land;
    into[0] += r * k * w; into[1] += g * k * w; into[2] += b * k * w;
    if (y < half) skyArea += w; else landArea += w;
    mean += l * k * w;
  }
  for (let k = 0; k < 3; k++) { sky[k] /= skyArea || 1; land[k] /= landArea || 1; }
  const most = Math.max(...over), strength = clamp(lum(...over), 0.3, 6);   // a sky with no sun in it still throws a faint shadow
  return {
    direction, elevationDeg: (Math.asin(clamp(direction[1], -1, 1)) * 180) / Math.PI,
    sunColour: most > 0 ? over.map((v) => v / most) : [1, 0.97, 0.92], sunStrength: strength, sky, land, mean: mean / area, cap,
  };
}

// The 1024 x 512 copy for the sky light, with the sun's own brightness cut off at `cap` (the sun lamp gives that part).
export function lightCopy(width, height, at, cap) {
  const out = new Float32Array(LIGHT_WIDTH * LIGHT_HEIGHT * 4);
  const bx = Math.max(1, Math.floor(width / LIGHT_WIDTH)), by = Math.max(1, Math.floor(height / LIGHT_HEIGHT));
  for (let y = 0; y < LIGHT_HEIGHT; y++) for (let x = 0; x < LIGHT_WIDTH; x++) {
    const sx = Math.floor((x * width) / LIGHT_WIDTH), sy = Math.floor((y * height) / LIGHT_HEIGHT);
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < by; j++) for (let i = 0; i < bx; i++) { const p = (Math.min(height - 1, sy + j) * width + Math.min(width - 1, sx + i)) * 4; r += at(p); g += at(p + 1); b += at(p + 2); }
    const n = bx * by, l = lum(r, g, b) / n, k = (l > cap ? cap / l : 1) / n, o = (y * LIGHT_WIDTH + x) * 4;
    out[o] = r * k; out[o + 1] = g * k; out[o + 2] = b * k; out[o + 3] = 1;
  }
  return out;
}
