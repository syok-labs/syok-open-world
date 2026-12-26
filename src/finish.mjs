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

// Watches how long drawn frames take and says when "Auto" should change level. A step down after three seconds of slow frames; a step up only after
// a long run of quick ones, and never again once it has stepped down, so the picture does not flicker between two levels.
export const SLOW_MS = 50, FAST_MS = 22, SKIP_FRAMES = 8;
export function createPace() {
  let skip = SKIP_FRAMES, slowFor = 0, slow = 0, fast = 0, dropped = false, level = null;
  const settle = (next) => { level = next; skip = SKIP_FRAMES; slowFor = slow = fast = 0; return next; };
  return {
    level: () => level,
    // ms: how long the last frame took; current: the level it was drawn at. Returns the new level, or null when nothing changes.
    sample(ms, current) {
      if (current === 'plain' || !Number.isFinite(ms) || ms > 2000) return null; // over two seconds: the tab was asleep, not slow
      if (skip > 0) { skip--; return null; }   // the first frames after a change build shaders
      if (ms > SLOW_MS) { slow++; slowFor += ms; fast = 0; } else { slow = 0; slowFor = 0; fast = ms <= FAST_MS ? fast + 1 : 0; }
      if (slow >= 10 && slowFor >= 3000) { dropped = true; return settle(current === 'best' ? 'good' : 'plain'); }
      if (fast >= 90 && current === 'good' && !dropped) return settle('best');
      return null;
    },
    reset() { dropped = false; settle(null); },
  };
}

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
