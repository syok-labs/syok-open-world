// Baked motion: what "falling and colliding" leaves in a world file, and how it is read back. Pure data: no physics library here, so a saved
// world plays the same motion every time, in any browser, with or without the library.
//   item.loose = true            a thing that can fall and be pushed (ground and build layers)
//   item.push  = [vx, vz]        a short push at the start of the shot, metres a second
//   world.motion = { version: 1, rate, seconds, key, tracks: [{ layer, id, pivot: [x,y,z], frames: [x,y,z,qx,qy,qz,qw, ...] }] }
// A frame is where the thing's middle is (pivot: the middle, seen from the item's origin, as placed), and how it has turned from the way
// it was placed. The middle is stored because it moves smoothly while a thing spins; the origin does not. The first frame is at time 0;
// after the last frame the thing stays where it is. "key" is a fingerprint of everything the motion was worked out from: when the world no longer matches
// it, the motion is not played and is worked out again.
import { kindDef } from './kinds.mjs';

export const MOTION_VERSION = 1;
export const MOTION_RATE = 15;       // samples a second: between two samples the middle of a falling thing is at most about 5 mm off a straight line
export const MAX_LOOSE = 60;
export const MAX_SECONDS = 20;
export const MAX_PUSH = 20;
export const LOOSE_LAYERS = ['ground', 'build'];
export const FLAT_KINDS = ['road', 'pond', 'hill_marker', 'sea_water', 'rail_track', 'railway_track', 'heightgrid'];

export const canBeLoose = (layer, item) => LOOSE_LAYERS.includes(layer) && !!item && !item.model && !FLAT_KINDS.includes(item.kind) && !!kindDef(item.kind);

export function looseItems(world) {
  const out = [];
  for (const layer of LOOSE_LAYERS) for (const item of world.layers[layer]?.items ?? []) if (item.loose === true && canBeLoose(layer, item)) out.push({ layer, item });
  return out;
}

// Fields that never change how things move, so renaming or repainting a thing keeps the motion.
const LOOKS = new Set(['name', 'label', 'material', 'colour', 'look']);
export function motionKey(world, seconds) {
  const inputs = [seconds, MOTION_RATE, ...LOOSE_LAYERS.map((l) => world.layers[l]?.items ?? [])];
  const text = JSON.stringify(inputs, (k, v) => (LOOKS.has(k) ? undefined : v));
  let a = 0x811c9dc5, b = 0x01000193;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = Math.imul(b ^ c, 0x85ebca6b) >>> 0; }
  return `${a.toString(16)}-${b.toString(16)}-${text.length}`;
}

// The motion to play for a shot of this length, or null when there is none or the world has changed since it was worked out.
export function currentMotion(world, seconds) {
  const m = world.motion;
  return m && looseItems(world).length && m.key === motionKey(world, seconds) ? m : null;
}

// v turned by the quaternion q.
export function turnVector([x, y, z, w], [a, b, c]) {
  const tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a);
  return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx];
}

// Where a track has its item's origin at time t, and how far it has turned: { position: [x,y,z], turn: [x,y,z,w] }.
export function poseAt({ frames, pivot }, rate, t) {
  const n = frames.length / 7, f = Math.min(n - 1, Math.max(0, t * rate));
  const i = Math.floor(f), j = Math.min(n - 1, i + 1), u = f - i, a = i * 7, b = j * 7;
  const position = [0, 1, 2].map((k) => frames[a + k] + (frames[b + k] - frames[a + k]) * u);
  const dot = [3, 4, 5, 6].reduce((s, k) => s + frames[a + k] * frames[b + k], 0), sign = dot < 0 ? -1 : 1;
  const q = [3, 4, 5, 6].map((k) => frames[a + k] + (sign * frames[b + k] - frames[a + k]) * u);
  const len = Math.hypot(...q) || 1;
  const turn = q.map((v) => v / len), arm = turnVector(turn, pivot);
  return { position: position.map((v, k) => v - arm[k]), turn };
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// Errors for a motion record on its own (also used by the set_motion operation).
export function motionError(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return 'motion must be an object';
  if (m.version !== MOTION_VERSION) return 'motion version is not known';
  if (!(isNum(m.rate) && m.rate >= 1 && m.rate <= 60)) return 'motion rate must be 1 to 60';
  if (!(isNum(m.seconds) && m.seconds > 0 && m.seconds <= MAX_SECONDS)) return `motion seconds must be up to ${MAX_SECONDS}`;
  if (typeof m.key !== 'string' || m.key.length > 80) return 'motion key must be text';
  if (!Array.isArray(m.tracks) || m.tracks.length > MAX_LOOSE) return `motion tracks must be a list of at most ${MAX_LOOSE}`;
  for (const t of m.tracks) {
    if (!t || !LOOSE_LAYERS.includes(t.layer) || typeof t.id !== 'string') return 'a motion track needs a layer and an id';
    if (!Array.isArray(t.pivot) || t.pivot.length !== 3 || !t.pivot.every(isNum)) return 'a motion track needs a pivot of 3 numbers';
    const f = t.frames;
    if (!Array.isArray(f) || f.length < 7 || f.length % 7 || f.length / 7 > m.rate * MAX_SECONDS + 1 || !f.every(isNum)) return 'motion frames must be sets of 7 numbers';
  }
  return null;
}

export const pushError = (p) => (Array.isArray(p) && p.length === 2 && p.every((v) => isNum(v) && Math.abs(v) <= MAX_PUSH) ? null : `push must be [x,z] up to ${MAX_PUSH}`);

export function checkMotion(world, errors) {
  for (const layer of LOOSE_LAYERS) for (const it of world.layers?.[layer]?.items ?? []) {
    if (it?.loose !== undefined && typeof it.loose !== 'boolean') errors.push(`${layer}/${it.id}: loose must be true or false`);
    if (it?.push !== undefined && pushError(it.push)) errors.push(`${layer}/${it.id}: ${pushError(it.push)}`);
  }
  if (world.motion !== undefined) { const e = motionError(world.motion); if (e) errors.push(e); }
}

// ---- the two operations (used by the editor, never offered to a model) ----
export function checkSetLoose(o) {
  if (!LOOSE_LAYERS.includes(o.layer) || typeof o.id !== 'string' || typeof o.loose !== 'boolean') return 'set_loose needs layer (ground or build), id and loose (true or false)';
  return o.push === undefined || o.push === null ? true : pushError(o.push) ?? true;
}
export function applySetLoose(w, o, i) {
  const it = w.layers[o.layer].items.find((x) => x.id === o.id);
  if (!it) throw new Error(`operation ${i}: no item "${o.id}"`);
  if (!o.loose) { delete it.loose; delete it.push; return; }
  if (!canBeLoose(o.layer, it)) throw new Error(`operation ${i}: "${o.id}" cannot be made loose`);
  it.loose = true;
  if (o.push === null) delete it.push; else if (o.push !== undefined) it.push = [...o.push];
}
export const checkSetMotion = (o) => (o.motion === null ? true : motionError(o.motion) ?? true);
export function applySetMotion(w, o) { if (o.motion === null) delete w.motion; else w.motion = o.motion; }
