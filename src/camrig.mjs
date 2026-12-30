// Camera feel (Scene Builder): where a camera really is at time t. Keyframes, then "follow a person", then handheld shake or gimbal smoothing.
// rigPose(camera, world, t) is the ONE place this is worked out: the live view, the recorded colour clip, the depth pass, the camera path file
// and the shot checks all use it, so they agree exactly. Pure: no DOM, no three.js, no network, no clock and no random numbers.
// World file: an optional `rig` on a camera item: { follow?: cast person, animal or vehicle id, size?, side?, mode?, shake?, shakeSpeed?, smoothing?, seed? }.
// A camera without `rig` behaves as before. This module must not import shoot.mjs or ops.mjs (both import it).
import { travelAt, seatedAt } from './acts.mjs';
import { seatsUsed } from './seats.mjs';
import { checkRoute, sampleRoute, headingOf, MAX_SPEED } from './routes.mjs';
import { castLooks, FIGURE_HEIGHT } from './look.mjs';
import { faceScale } from './face.mjs';
import { shapedGround, standY } from './walkgrid.mjs';
import { isAnimalKind, animalHeight } from './kinds-animals.mjs';
import { buildKind } from './kinds.mjs';

export const RIG_MODES = Object.freeze(['tripod', 'handheld', 'gimbal']);
export const RIG_SIZES = Object.freeze(['wide', 'medium', 'closeup']);
export const RIG_SIDES = Object.freeze(['front', 'behind', 'left', 'right']);
export const RIG_DEFAULTS = Object.freeze({ size: 'medium', side: 'front', mode: 'tripod', shake: 0.4, shakeSpeed: 0.4, smoothing: 0.4, seed: 1 });
export const MAX_SMOOTHING_SECONDS = 1;     // smoothing 1 = a time constant of this many seconds
const FIELDS = ['follow', 'size', 'side', 'mode', 'shake', 'shakeSpeed', 'smoothing', 'seed'];
const isUnit = (v) => typeof v === 'number' && v >= 0 && v <= 1;

// Returns null when valid, otherwise a plain error message.
export function validateRig(rig) {
  if (!rig || typeof rig !== 'object' || Array.isArray(rig)) return 'rig must be an object';
  const u = Object.keys(rig).find((k) => !FIELDS.includes(k)); if (u) return `rig has an unknown field "${u}"`;
  if (rig.follow !== undefined && (typeof rig.follow !== 'string' || !rig.follow)) return 'rig follow must be a cast id';
  if (rig.size !== undefined && !RIG_SIZES.includes(rig.size)) return `rig size must be one of ${RIG_SIZES.join(', ')}`;
  if (rig.side !== undefined && !RIG_SIDES.includes(rig.side)) return `rig side must be one of ${RIG_SIDES.join(', ')}`;
  if (rig.mode !== undefined && !RIG_MODES.includes(rig.mode)) return `rig mode must be one of ${RIG_MODES.join(', ')}`;
  for (const k of ['shake', 'shakeSpeed', 'smoothing']) if (rig[k] !== undefined && !isUnit(rig[k])) return `rig ${k} must be 0..1`;
  if (rig.seed !== undefined && !Number.isSafeInteger(rig.seed)) return 'rig seed must be a whole number';
  return null;
}

// ---- keyframes ----
export const INTERPOLATIONS = Object.freeze(['linear', 'ease']);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const smoothstep = (u) => { const x = clamp(u, 0, 1); return x * x * (3 - 2 * x); };
const lerp = (a, b, u) => a + (b - a) * u;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const RAD = Math.PI / 180;

// FOV in degrees for a sensor dimension (mm) and focal length (mm).
export function fovDegrees(sensor, focalLength) {
  if (!(sensor > 0) || !(focalLength > 0)) throw new Error('sensor and focalLength must be positive numbers');
  return (2 * Math.atan(sensor / (2 * focalLength))) / RAD;
}
const withLens = (camera, position, target, focalLength) => ({ position, target, focalLength,
  hfov: fovDegrees(camera.sensorWidth, focalLength), vfov: fovDegrees(camera.sensorWidth / camera.aspect, focalLength) });

// The keyframed state at time t, with no rig. Holds the first keyframe before it and the last keyframe after it.
export function keyPose(camera, t, mode = camera.interpolation) {
  if (!INTERPOLATIONS.includes(mode)) throw new Error(`interpolation must be one of ${INTERPOLATIONS.join(', ')}`);
  const ks = camera.keyframes;
  if (!ks.length) throw new Error(`camera ${camera.id} has no keyframes`);
  if (!Number.isFinite(t)) throw new Error('t must be a number');
  let s;
  if (t <= ks[0].t) s = ks[0];
  else if (t >= ks[ks.length - 1].t) s = ks[ks.length - 1];
  else {
    let i = 0;
    while (ks[i + 1].t < t) i++;
    const a = ks[i], b = ks[i + 1];
    const raw = (t - a.t) / (b.t - a.t);
    const u = mode === 'ease' ? smoothstep(raw) : raw;
    const l3 = (p, q) => [lerp(p[0], q[0], u), lerp(p[1], q[1], u), lerp(p[2], q[2], u)];
    s = { position: l3(a.position, b.position), target: l3(a.target, b.target), focalLength: lerp(a.focalLength, b.focalLength, u) };
  }
  return withLens(camera, [...s.position], [...s.target], s.focalLength);
}

// ---- gimbal: a centred, Gaussian-weighted average of the keyframed move. It adds no lag and softens starts, stops and turns. ----
const TAPS = 60;   // on each side
function smoothedKeys(camera, t, tau) {
  if (!(tau > 0) || camera.keyframes.length < 2) return keyPose(camera, t);
  let w = 0, pos = [0, 0, 0], dir = [0, 0, 0], dist = 0, focal = 0;
  for (let i = -TAPS; i <= TAPS; i++) {
    const off = (i / TAPS) * 2.5 * tau, g = Math.exp(-(off * off) / (2 * tau * tau));
    const p = keyPose(camera, t + off), d = sub(p.target, p.position), len = Math.hypot(...d) || 1;
    w += g; pos = add(pos, mul(p.position, g)); dir = add(dir, mul(d, g / len)); dist += len * g; focal += p.focalLength * g;
  }
  const n = Math.hypot(...dir);
  if (n < 1e-6 * w) return keyPose(camera, t);   // looking every way at once has no average
  const position = mul(pos, 1 / w);
  return withLens(camera, position, add(position, mul(dir, dist / w / n)), focal / w);
}

// ---- the followed person (same route rules as the Shoot panel's buildCastPlan and poseAt; a test holds them together) ----
const FRAMING = { // cover = how much of the person's height fills the picture top to bottom; aim = where the camera looks, as a fraction of height
  wide: { cover: 1.8, aim: 0.6, lift: 0.1 }, medium: { cover: 0.8, aim: 0.72, lift: 0 }, closeup: { cover: 0.36, aim: 0.9, lift: 0 } };
// An animal or a vehicle is often longer than it is tall: its whole size counts, and a close-up keeps more of it than of a person.
const THING_FRAMING = { wide: { cover: 1.8, aim: 0.55, lift: 0.15 }, medium: { cover: 1.1, aim: 0.65, lift: 0.1 }, closeup: { cover: 0.7, aim: 0.75, lift: 0.05 } };
export const VEHICLE_HEIGHT = 1.7, VEHICLE_LENGTH = 4.2;   // the whitebox vehicle (worlddraw.mjs)
export const canFollow = (kind) => kind === 'person' || kind === 'vehicle' || isAnimalKind(kind);
const lengths = new Map();
function lengthOf(kind) {
  if (kind === 'vehicle') return VEHICLE_LENGTH;
  if (!lengths.has(kind)) { const z = buildKind(kind).flatMap((p) => [p.offset[2] - p.size[2] / 2, p.offset[2] + p.size[2] / 2]); lengths.set(kind, Math.max(...z) - Math.min(...z)); }
  return lengths.get(kind);
}
const SIDE_DEGREES = { front: 0, left: 90, behind: 180, right: -90 };   // added to the way the person faces
const TURN_SECONDS = 0.75;   // the camera takes this long, either side of a corner, to swing round with the person

function routeFor(world, id) {
  const p = `route~${id}~`, pts = []; let speed = 1.4, start = 0;
  for (const i of world?.layers?.events?.items ?? []) {
    if (typeof i.id !== 'string' || !i.id.startsWith(p)) continue;
    const n = i.id.slice(p.length);
    if (i.kind === 'route_point' && /^\d+$/.test(n)) pts.push([Number(n), [i.position[0], i.position[2]]]);
    else if (i.kind === 'route_speed' && n === 'speed') { speed = i.position[0]; start = i.position[1] > 0 ? i.position[1] : 0; }
  }
  const points = pts.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  if (checkRoute(points) || !(speed > 0 && speed <= MAX_SPEED)) return null;
  return points.some((q, i) => i && (q[0] !== points[i - 1][0] || q[1] !== points[i - 1][1])) ? { points, speed, start } : null;
}

// The way the person faces, averaged over a window of time, so a corner turns the camera gradually and never jumps.
function headingAround(route, t, half) {
  const legs = []; let time = 0, prev = null;
  for (let i = 1; i < route.points.length; i++) {
    const dx = route.points[i][0] - route.points[i - 1][0], dz = route.points[i][1] - route.points[i - 1][1], len = Math.hypot(dx, dz);
    if (!len) continue;
    let h = headingOf(dx, dz);
    if (prev !== null) h = prev + ((((h - prev) % 360) + 540) % 360) - 180;   // unwrapped: the short way round
    legs.push({ from: time, to: time + len / route.speed, h }); time += len / route.speed; prev = h;
  }
  legs[0].from = -Infinity; legs[legs.length - 1].to = Infinity;
  let sum = 0;
  for (const l of legs) sum += l.h * Math.max(0, Math.min(l.to, t + half) - Math.max(l.from, t - half));
  return sum / (2 * half);
}

// Who a rig follows (a person, an animal or a vehicle): { id, kind, height (metres), length? (animals and vehicles), position(t) -> feet [x,y,z], heading(t, halfWindow) -> degrees }, or null
// (no follow, or that person has been removed: then the camera behaves as if it followed nobody).
export function followed(world, id) {
  const cast = world?.layers?.cast?.items ?? [];
  const m = id ? cast.find((i) => i.id === id && canFollow(i.kind)) : null;
  if (!m) return null;
  const route = routeFor(world, id);
  const ground = !m.position[1] ? shapedGround(world) : null;
  const person = m.kind === 'person';
  const tall = !person ? (m.kind === 'vehicle' ? VEHICLE_HEIGHT : animalHeight(m.kind)) : m.face ? FIGURE_HEIGHT * faceScale(m) : castLooks(cast).get(id).height;
  // a movement of the world's own that travels carries the followed person too (the same as poseAt)
  const seats = person && m.acts?.length ? seatsUsed(world, m.acts) : null;
  const acting = person && m.acts?.length ? { kind: 'person', acts: m.acts, moves: world.moves ?? {}, route, scale: m.scale ?? 1, look: { ...castLooks(cast).get(id), height: tall }, base: { position: [m.position[0], standY(ground, m.position), m.position[2]], heading: m.heading ?? 0 }, ...(seats ? { seats } : {}) } : null;
  const moved = (t, p) => {
    if (!acting) return p;
    const [dx, dz] = travelAt(acting, t);
    if (!dx && !dz) return p;
    return [p[0] + dx, ground ? ground(p[0] + dx, p[2] + dz) : p[1], p[2] + dz];
  };
  const standing = (t) => { if (!route) return moved(t, [m.position[0], standY(ground, m.position), m.position[2]]); const s = sampleRoute(route.points, route.speed, t - route.start); return moved(t, [s.position[0], ground ? ground(s.position[0], s.position[1]) : m.position[1], s.position[1]]); };
  const facing = (t, half) => (route ? headingAround(route, t - route.start, half) : (m.heading ?? 0));
  // sitting on something turns them and takes them to the seat (acts.mjs), so the camera goes with them
  const sat = (t, half) => seatedAt(acting, t, { position: standing(t), heading: facing(t, half) });
  return { id, kind: m.kind, height: tall * (m.scale ?? 1), ...(person ? {} : { length: lengthOf(m.kind) * (m.scale ?? 1) }),
    position: (t) => (seats ? sat(t, TURN_SECONDS).position : standing(t)),
    heading: (t, half = TURN_SECONDS) => (seats ? sat(t, half).heading : facing(t, half)) };
}

// ---- handheld: a few sine waves whose phases and speeds come from the seed ----
function seeded(seed, channel, k) {
  let h = (Math.imul((seed % 2147483647) | 0, 374761393) + Math.imul(channel + 1, 668265263) + Math.imul(k + 1, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519); h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const WAVES = [[1, 0.62], [1.93, 0.26], [3.1, 0.12]];   // [times the base frequency, share of the movement]
function wobble(seed, channel, t, hz) {   // -1..1
  let v = 0;
  WAVES.forEach(([m, a], k) => { v += a * Math.sin(2 * Math.PI * (t * hz * m * (0.85 + 0.3 * seeded(seed, channel, k + 10)) + seeded(seed, channel, k))); });
  return v;
}
export const SHAKE_METRES = 0.06, SHAKE_DEGREES = 1.6;   // the most a shake of strength 1 moves and turns the camera
function shaken(pose, camera, rig, t) {
  const strength = rig.shake ?? RIG_DEFAULTS.shake;
  if (!strength) return pose;
  const seed = rig.seed ?? RIG_DEFAULTS.seed, hz = 0.4 + 2.4 * (rig.shakeSpeed ?? RIG_DEFAULTS.shakeSpeed);
  const d = sub(pose.target, pose.position), len = Math.hypot(...d);
  const yaw = Math.atan2(d[0], d[2]) + wobble(seed, 0, t, hz) * SHAKE_DEGREES * strength * RAD;
  const pitch = clamp(Math.asin(clamp(d[1] / (len || 1), -1, 1)) + wobble(seed, 1, t, hz) * SHAKE_DEGREES * strength * RAD, -89.5 * RAD, 89.5 * RAD);
  const position = add(pose.position, [2, 3, 4].map((c) => wobble(seed, c, t, hz) * SHAKE_METRES * strength));
  const target = add(position, [Math.sin(yaw) * Math.cos(pitch) * len, Math.sin(pitch) * len, Math.cos(yaw) * Math.cos(pitch) * len]);
  return withLens(camera, position, target, pose.focalLength);
}

// The camera at time t: { position, target, focalLength, hfov, vfov }. `camera` is a shoot camera (or a camera item); `world` is only
// read when the rig follows somebody. Following: the camera keeps the distance that gives the chosen shot size, on the chosen side,
// looking at the person's body; what the keyframes do AFTER the first one (move, turn, zoom) is added on top.
export function rigPose(camera, world, t) {
  const rig = camera.rig;
  if (!rig) return keyPose(camera, t);
  const tau = rig.mode === 'gimbal' ? (rig.smoothing ?? RIG_DEFAULTS.smoothing) * MAX_SMOOTHING_SECONDS : 0;
  let pose = smoothedKeys(camera, t, tau);
  const who = followed(world, rig.follow);
  if (who) {
    const size = rig.size ?? RIG_DEFAULTS.size, frame = (who.length ? THING_FRAMING : FRAMING)[size], first = camera.keyframes[0];
    const lens = fovDegrees(camera.sensorWidth / camera.aspect, first.focalLength);
    const framed = who.length ? Math.max(who.height, who.length * 0.7) : who.height;
    // never inside it: at least half its length and a little more
    const distance = Math.max(who.length ? who.length / 2 + 0.7 : 0.5, (frame.cover * framed) / (2 * Math.tan((lens * RAD) / 2)));
    const facing = (who.heading(t, Math.max(TURN_SECONDS, 2 * tau)) + SIDE_DEGREES[rig.side ?? RIG_DEFAULTS.side]) * RAD;
    const aim = add(who.position(t), [0, frame.aim * who.height, 0]);
    const position = add(add(aim, [Math.sin(facing) * distance, frame.lift * distance, Math.cos(facing) * distance]), sub(pose.position, first.position));
    let target = add(aim, sub(pose.target, first.target));
    if (Math.hypot(...sub(target, position)) < 1e-3) target = aim;
    pose = withLens(camera, position, target, pose.focalLength);
  }
  return rig.mode === 'handheld' ? shaken(pose, camera, rig, t) : pose;
}

// ---- operation set_rig (internal, registered in ops.mjs): { op:'set_rig', id: camera id, rig: {...} or null }. One op = one Undo step. ----
export function checkSetRig(o) {
  const u = Object.keys(o).find((k) => !['op', 'id', 'rig'].includes(k)); if (u) return `unknown field "${u}"`;
  if (typeof o.id !== 'string' || !o.id) return 'set_rig needs id (a camera)';
  if (o.rig === null) return true;
  return validateRig(o.rig) ?? true;
}
export function applySetRig(w, o, i) {
  const cam = w.layers.shoot.items.find((x) => x.id === o.id && x.kind === 'camera');
  if (!cam) throw new Error(`operation ${i}: no camera "${o.id}"`);
  if (o.rig === null) { delete cam.rig; return; }
  if (o.rig.follow && !w.layers.cast.items.some((x) => x.id === o.rig.follow && canFollow(x.kind))) throw new Error(`operation ${i}: there is no person "${o.rig.follow}" (or animal or vehicle) to follow`);
  cam.rig = { ...o.rig };
}
