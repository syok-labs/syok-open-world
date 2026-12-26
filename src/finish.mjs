// The Look of a world, called `finish` in code (look.mjs is already the look of people): how things are DRAWN and nothing else. It never changes where
// anything is, walking routes, falling, shot checks or any export. Pure: no DOM, no clock, no random.
// Saved in the world as one optional field, world.finish = { style, wear? }; a world without it has the film look.
export const LOOK_STYLES = ['film', 'natural', 'plain'];
export const DEFAULT_STYLE = 'film';
export const LEVELS = ['plain', 'good', 'best'];          // how much is drawn; 'plain' is exactly the drawing of before the Look
export const QUALITIES = ['auto', 'low', 'high'];         // the browser setting "Picture quality"
export const DEFAULT_WEAR = 0.3;                          // how old and weathered surfaces look, 0..1
export const LEVEL_KEY = 'syok-open-world:finish-level';  // test switch: plain | good | best, read once at page start (also ?finish=good)
export const QUALITY_KEY = 'syok-open-world:picture-quality';
export const WEAR_STEP = 0.3;                             // one "older" or "newer" sentence

const isWear = (v) => Number.isFinite(v) && v >= 0 && v <= 1;

// null when `finish` (world.finish, optional) is valid, else a plain message.
export function validateFinish(finish) {
  if (finish === undefined) return null;
  if (!finish || typeof finish !== 'object' || Array.isArray(finish)) return 'finish must be an object';
  for (const k of Object.keys(finish)) if (k !== 'style' && k !== 'wear') return `finish has unknown field "${k}"`;
  if (!LOOK_STYLES.includes(finish.style)) return `finish.style must be one of ${LOOK_STYLES.join(', ')}`;
  if (finish.wear !== undefined && !isWear(finish.wear)) return 'finish.wear must be a number from 0 to 1';
  return null;
}

// { style, wear } of a world, with the usual values filled in.
export function finishOf(world) {
  const f = world?.finish;
  return { style: LOOK_STYLES.includes(f?.style) ? f.style : DEFAULT_STYLE, wear: isWear(f?.wear) ? f.wear : DEFAULT_WEAR };
}

// The level to draw at. A software renderer and a device that is too slow get 'plain' on Auto; a recording is not real time, so it gets 'best' on
// any real graphics chip. Style 'plain' is always level 'plain'.
export function levelFor({ style = DEFAULT_STYLE, quality = 'auto', software = false, slow = false, fast = false, recording = false } = {}) {
  if (style === 'plain') return 'plain';
  if (recording && !software) return 'best';
  if (quality === 'low') return 'good';
  if (quality === 'high') return 'best';
  if (software || slow) return 'plain';
  return fast ? 'best' : 'good';
}

// True for a WebGL renderer name that means the processor, not a graphics chip, does the drawing.
export const isSoftwareRenderer = (name) => /swiftshader|llvmpipe|software|basic render/i.test(String(name ?? ''));

// What every tick of a moving surface is handed. `sky` is scene.sky from buildScene. No clock: the time is handed in separately.
export function envFor(sky, level = 'plain') {
  const weather = sky?.weather && sky.weather !== 'clear' ? { weather: sky.weather, amount: sky.amount ?? 1 } : {};   // only when it is not a clear day
  return { wind: sky?.wind ?? 0, sunDir: [...(sky?.direction ?? [0, 1, 0])], sunColour: [...(sky?.sunColor ?? [1, 1, 1])], level, ...weather };
}

// ---- the one operation: { op: 'set_finish', style?, wear? }. Internal like set_sway: never offered to a model. One op = one Undo step. ----
export function checkSetFinish(o) {
  const unknown = Object.keys(o).find((k) => !['op', 'style', 'wear'].includes(k));
  if (unknown) return `set_finish takes only style and wear, not "${unknown}"`;
  if (o.style === undefined && o.wear === undefined) return 'set_finish needs style and/or wear';
  if (o.style !== undefined && !LOOK_STYLES.includes(o.style)) return `style must be one of ${LOOK_STYLES.join(', ')}`;
  if (o.wear !== undefined && !isWear(o.wear)) return 'wear must be a number from 0 to 1';
  return null;
}
export function applySetFinish(w, o) {
  const now = finishOf(w), style = o.style ?? now.style, wear = o.wear ?? now.wear;
  if (style === DEFAULT_STYLE && wear === DEFAULT_WEAR) delete w.finish;   // the usual look is not stored, so older worlds stay as they were
  else w.finish = { style, ...(wear === DEFAULT_WEAR ? {} : { wear }) };
}

// ---- numbers of the picture. Pure, so they are tested without a graphics chip. ----
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// How bright the film is exposed, by the height of the sun in degrees: a little more at sunset, more again at night.
export function exposureFor(elevationDeg) {
  const e = Number.isFinite(elevationDeg) ? elevationDeg : 45;
  if (e <= 10) return 1.15 + 0.35 * clamp((10 - e) / 16, 0, 1);
  return 1.15 - 0.15 * clamp((e - 10) / 30, 0, 1);
}
// Half the width of the ground the sun's shadows cover, from how far the camera is from what it looks at.
export const shadowRadiusFor = (distance) => clamp(distance * 0.75, 12, 60);
// The weak cool light of the night: across the sky from the sun that has set, never lower than a third of the way up.
export function moonFor(sky) {
  const [x = 0, y = -1, z = 0] = sky?.direction ?? [], up = Math.max(Math.abs(y), 0.45), n = Math.hypot(x, up, z);
  return { direction: [-x / n, up / n, z / n], colour: [0.55, 0.66, 1], intensity: 0.6 * (sky?.lightMultiplier ?? 1) };
}
// Pixels drawn per page pixel: `good` is held to 1.25 for small graphics chips. `base` is what the view uses without the Look.
export const pixelRatioFor = (level, base) => (level === 'good' ? Math.min(base, 1.25) : level === 'best' ? Math.min(base, 2) : base);

// Watches how long drawn frames take and says when "Auto" should change level. Frame times snap to the screen's refresh (16.7, 33.3, 50.0, 66.7 ms),
// so no limit sits on one of those numbers. `best` is a trial: it is kept only while frames take 40 ms or less, and once given up it is not tried
// again. `good` is given up only when frames take longer than 58 ms. Slow time is added up and quick frames take theirs away again, so a mostly slow
// picture is found out even when a quick frame comes now and then.
export const BEST_SLOW_MS = 40, GOOD_SLOW_MS = 58, BEST_SLOW_FOR = 1500, GOOD_SLOW_FOR = 3000, FAST_MS = 22, SKIP_FRAMES = 8;
export function createPace() {
  let skip = SKIP_FRAMES, slowFor = 0, slow = 0, fast = 0, dropped = false, level = null;
  const settle = (next) => { level = next; skip = SKIP_FRAMES; slowFor = slow = fast = 0; return next; };
  return {
    level: () => level,
    // ms: how long the last frame took; current: the level it was drawn at. Returns the new level, or null when nothing changes.
    sample(ms, current) {
      if (current === 'plain' || !Number.isFinite(ms) || ms > 2000) return null; // over two seconds: the tab was asleep, not slow
      if (skip > 0) { skip--; return null; }   // the first frames after a change build shaders
      const best = current === 'best';
      if (ms > (best ? BEST_SLOW_MS : GOOD_SLOW_MS)) { slow++; slowFor += ms; }
      else { slowFor = Math.max(0, slowFor - ms); if (!slowFor) slow = 0; }
      fast = ms <= FAST_MS ? fast + 1 : 0;
      if (slow >= 10 && slowFor >= (best ? BEST_SLOW_FOR : GOOD_SLOW_FOR)) { dropped = true; return settle(best ? 'good' : 'plain'); }
      if (fast >= 90 && current === 'good' && !dropped) return settle('best');
      return null;
    },
    reset() { dropped = false; settle(null); },
  };
}

// The land drawn around a world's own height grid, so it is part of a larger land and not a square in the void. `positions` are the grid's points
// (n x n, row by row, as the ground mesh has them). From each edge point the land slopes over `skirt` metres down to `level`, then runs flat out to
// `far` metres from the middle. Returns { positions, indices, edge } (edge: the grid point each of the first ring's vertices sits on), or null.
export function surroundShape(positions, level, far = 900, skirt = 14) {
  const n = Math.round(Math.sqrt((positions?.length ?? 0) / 3));
  if (n < 2 || n * n * 3 !== positions.length) return null;
  const edge = [];
  for (let i = 0; i < n - 1; i++) edge.push(i);                          // once round the grid's rim
  for (let k = 0; k < n - 1; k++) edge.push(k * n + n - 1);
  for (let i = n - 1; i > 0; i--) edge.push((n - 1) * n + i);
  for (let k = n - 1; k > 0; k--) edge.push(k * n);
  const m = edge.length, out = new Float32Array(m * 9), indices = [];
  const x0 = positions[0], z0 = positions[2], x1 = positions[(n * n - 1) * 3], z1 = positions[(n * n - 1) * 3 + 2];
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, grow = Math.max(far / ((Math.min(x1 - x0, z1 - z0)) / 2 + skirt), 1.5);
  edge.forEach((p, j) => {
    const i = p % n, k = Math.floor(p / n), x = positions[p * 3], z = positions[p * 3 + 2];
    const bx = x + (i === 0 ? -skirt : i === n - 1 ? skirt : 0), bz = z + (k === 0 ? -skirt : k === n - 1 ? skirt : 0);
    out.set([x, positions[p * 3 + 1], z], j * 3);
    out.set([bx, level, bz], (m + j) * 3);
    out.set([cx + (bx - cx) * grow, level, cz + (bz - cz) * grow], (2 * m + j) * 3);
    const next = (j + 1) % m;
    for (const ring of [0, m]) indices.push(ring + j, ring + next, ring + m + j, ring + next, ring + m + next, ring + m + j);
  });
  return { positions: out, indices, edge };
}

// The moonlight that fills a night: how much of it there is at this height of the sun (0 by day, 1 once the sun is well down).
export const nightShare = (elevationDeg) => clamp((4 - (Number.isFinite(elevationDeg) ? elevationDeg : 45)) / 10, 0, 1);

// ---- sentences, read with no model. Returns { style }, { wearStep }, { wear } or null (the sentence is somebody else's). ----
const IT = '(?:it|this|everything|(?:the )?(?:scene|world|picture))';
const SENTENCES = [
  ['film', [`make ${IT} look (?:like (?:a )?(?:film|movie)|cinematic|real|realistic|more real)`, '(?:use (?:the )?)?film look', 'turn (?:on (?:the )?film look|(?:the )?film look (?:back )?on)']],
  ['natural', [`make ${IT} look natural`, '(?:use (?:the )?)?natural look']],
  ['plain', [`make ${IT} look plain`, '(?:use (?:the )?)?plain look', 'turn (?:off (?:the )?film look|(?:the )?film look off)', 'no film look']],
].map(([style, list]) => [style, new RegExp(`^(?:${list.join('|')})$`)]);
export function parseFinish(sentence) {
  const s = String(sentence ?? '').toLowerCase().replace(/[.!?,]+/g, ' ').replace(/\bplease\b/g, ' ').replace(/\s+/g, ' ').trim();
  const found = SENTENCES.find(([, re]) => re.test(s));
  if (found) return { style: found[0] };
  if (new RegExp(`^make ${IT} look (?:older|more worn|more weathered)$`).test(s)) return { wearStep: WEAR_STEP };
  if (new RegExp(`^make ${IT} look (?:newer|less worn|less weathered)$`).test(s)) return { wearStep: -WEAR_STEP };
  if (new RegExp(`^make ${IT} look (?:brand )?new$`).test(s)) return { wear: 0 };
  return null;
}

// Who throws a shadow: glass and anything else seen through lets the sun pass (it still catches the shadows of other things).
export const castsShadow = (material) => !(material?.transparent || material?.transmission > 0);

// Wet or snowy ground, added to a ground material's shader after all its colouring. `uniforms` is { uWet, uSnow }, each { value: 0..1 };
// at zero it changes nothing. The height grid (weather-view.js) and the endless ground (finish-scene.js) use the same.
export function wetSnowShader(shader, uniforms) {
  Object.assign(shader.uniforms, uniforms);
  shader.fragmentShader = `uniform float uWet, uSnow;\n${shader.fragmentShader}`.replace('#include <alphamap_fragment>',
    'diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.45 * uWet), vec3(0.85, 0.88, 0.93), 0.75 * uSnow);\n#include <alphamap_fragment>');
}
