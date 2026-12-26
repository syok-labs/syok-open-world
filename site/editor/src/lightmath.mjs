// The numbers of the Look's three light passes: soft corner shadows, sun rays and lens blur (site/editor/finish-light.js only draws with them).
// Pure: no DOM, no clock, no random. The same numbers in always give the same numbers out, so a recorded shot repeats exactly.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---- soft corner shadows ----
// radius: how far (metres) a thing can be and still shade a spot. fade: they thin out between these distances from the camera.
export const CORNERS = Object.freeze({ radius: 0.7, strength: 0.8, power: 2.2, bias: 0.1, fadeFrom: 40, fadeTo: 90, good: Object.freeze({ samples: 6, scale: 0.25 }), best: Object.freeze({ samples: 10, scale: 0.5 }) });
// A fixed spiral of n points in a circle of radius 1, as [x, y] pairs. No point sits at the middle.
export function spiral(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((i + 0.5) / n), a = i * Math.PI * (3 - Math.sqrt(5));
    out.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return out;
}

// ---- sun rays ----
// steps: looks toward the sun per spot. reach: how wide the bright patch of sky round the sun is; spread: how far from the sun the rays fade out
// (both as parts of the picture's height).
export const RAYS = Object.freeze({ strength: 1.1, decay: 0.96, reach: 0.34, spread: 0.6, 
  // good is drawn all the time on small graphics chips: a quarter of the size, few looks, and only under an open sky (clouds up to `cloudMost`)
  good: Object.freeze({ steps: 16, scale: 0.25, cloudMost: 0.25, add: 0.7 }), best: Object.freeze({ steps: 40, scale: 0.5 }) });
// How strong the rays are, 0..strength. None at night, under full cloud, in fog or when turned off; strongest when the sun is low.
export function rayStrength({ elevationDeg = 45, weather = 'clear', amount = 1, rays = 0 } = {}) {
  if (!(rays > 0) || !Number.isFinite(elevationDeg)) return 0;
  const risen = smooth(-1, 3, elevationDeg);
  const height = 1 - 0.7 * smooth(12, 45, elevationDeg);
  const much = clamp(Number.isFinite(amount) ? amount : 1, 0, 1);
  const open = weather === 'clear' ? 1 : weather === 'fog' ? (much > 0 ? 0 : 1) : Math.max(0, 1 - much * 1.2);
  return RAYS.strength * clamp(rays, 0, 1) * risen * height * open;
}
// The same for one level: at `good` the rays are left out altogether once there is more than a little cloud, rain or snow.
export function rayStrengthAt(level, sky = {}) {
  const most = RAYS[level]?.cloudMost;
  if (most !== undefined && sky.weather !== undefined && sky.weather !== 'clear' && (sky.amount ?? 1) > most) return 0;
  return rayStrength(sky);
}
// Where the sun is in the picture. `view` is the direction to the sun as the camera sees it ([right, up, backward]), `projection` the 16 numbers of the
// camera's projection. Returns { x, y, show }: x and y run 0..1 across and up the picture; show is 0 with the sun behind the camera or far outside.
export function sunOnScreen(view, projection) {
  const ahead = -view[2];
  if (!(ahead > 0.05)) return { x: 0.5, y: 0.5, show: 0 };
  const nx = (projection[0] * view[0] + projection[8] * view[2]) / ahead, ny = (projection[5] * view[1] + projection[9] * view[2]) / ahead;
  const show = (1 - smooth(1, 1.6, Math.max(Math.abs(nx), Math.abs(ny)))) * smooth(0.05, 0.3, ahead);
  return { x: (nx + 1) / 2, y: (ny + 1) / 2, show };
}

// ---- lens blur ----
// boost: a real lens of these numbers blurs very little at this picture size, so it is made stronger. most: the largest blur radius, as a part of the
// picture's height. From wide to shut the blur goes from full to none.
export const BLUR = Object.freeze({ boost: 3, most: 0.016, wide: 2.8, shut: 16, samples: 40 });
// 'f/2.8' or 2.8 -> 2.8; anything else -> null.
export function fNumber(aperture) {
  const v = typeof aperture === 'number' ? aperture : Number(/^f\/(\d+(?:\.\d+)?)$/.exec(String(aperture))?.[1]);
  return Number.isFinite(v) && v > 0 ? v : null;
}
// The blur of one camera: { focus (m), k, most } in pixels of a picture `height` pixels high, or null when nothing blurs.
// focalLength in mm, vfov in degrees, focus = metres from the camera to what it looks at.
export function lensBlur({ aperture, focalLength, vfov, focus, height } = {}) {
  const n = fNumber(aperture);
  if (n === null || !(focalLength > 0) || !(vfov > 0 && vfov < 180) || !(focus > 0) || !(height > 0)) return null;
  const gain = clamp((BLUR.shut - n) / (BLUR.shut - BLUR.wide), 0, 1);
  if (gain === 0) return null;
  const sensor = 2 * focalLength * Math.tan((vfov * Math.PI) / 360), s = Math.max(focus * 1000, focalLength * 2); // mm
  const k = (0.5 * BLUR.boost * gain * focalLength * focalLength * height) / (n * (s - focalLength) * sensor);
  return { focus: s / 1000, k, most: BLUR.most * height };
}
// The blur radius, in pixels, of something `distance` metres ahead. Negative for things nearer than the focus.
export function blurRadius(blur, distance) {
  if (!blur || !(distance > 0)) return 0;
  const r = (blur.k * (distance - blur.focus)) / distance;
  return clamp(r, -blur.most, blur.most);
}
