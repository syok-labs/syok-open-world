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

// ---- sentences, read with no model. Returns { style } or null (the sentence is somebody else's). ----
const IT = '(?:it|this|everything|(?:the )?(?:scene|world|picture))';
const SENTENCES = [
  ['film', [`make ${IT} look (?:like (?:a )?(?:film|movie)|cinematic|real|realistic|more real)`, '(?:use (?:the )?)?film look', 'turn (?:on (?:the )?film look|(?:the )?film look (?:back )?on)']],
  ['natural', [`make ${IT} look natural`, '(?:use (?:the )?)?natural look']],
  ['plain', [`make ${IT} look plain`, '(?:use (?:the )?)?plain look', 'turn (?:off (?:the )?film look|(?:the )?film look off)', 'no film look']],
].map(([style, list]) => [style, new RegExp(`^(?:${list.join('|')})$`)]);
export function parseFinish(sentence) {
  const s = String(sentence ?? '').toLowerCase().replace(/[.!?,]+/g, ' ').replace(/\bplease\b/g, ' ').replace(/\s+/g, ' ').trim();
  const found = SENTENCES.find(([, re]) => re.test(s));
  return found ? { style: found[0] } : null;
}
