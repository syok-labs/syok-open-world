// Ready-made movements for a person, and fitting one to a figure. PURE: no DOM, no three.js, no network (site/editor/movements.js fetches the data).
// The movement list, the data format (decodeClip / encodeClip), retarget and the floor and foot correction are ported from Syok 3D Studio, MIT
// (app/mesh3d-motion.js and app/mesh3d-rig.js of syok-labs/syok-3d-studio). Units here are METRES; the files store tenths of a millimetre.
// The movement DATA (site/editor/movements/) is Quaternius "Universal Animation Library" 1 and 2, Standard, CC0 1.0 (see NOTICE).
//
// How a movement is fitted to a figure (the same rule for every movement and every figure):
//   1. The data holds, for each of the 17 joints, how far the source figure has turned away from its own rest pose, about the world's axes.
//   2. A limb of the figure may rest in another direction. `alignment` turns each limb from the figure's rest direction to the source's first.
//   3. Distances are scaled by leg length.
//   4. Floor: the data says how high the lowest point of each foot and of the whole body is. The figure is lifted or lowered to match, and each leg
//      is corrected with two-bone IK. The knee always bends forward.
import { JOINTS, PARENT } from './skeleton.mjs';

export const FPS = 30, MY_FPS = 15, JN = JOINTS.length, STRIDE = JN * 3 + 9;
const J = Object.fromEntries(JOINTS.map((n, i) => [n, i]));

// ---- the catalogue: [id, name, loop, frames, place in its group's file (bytes)] ----
const GROUPS = [
  ['everyday', 'Everyday', 110280, [
    ['stand', 'Stand and breathe', 1, 76, 0], ['talk', 'Stand and talk', 1, 89, 9120], ['fold-arms', 'Stand with folded arms', 1, 76, 19800],
    ['phone', 'Talk on the phone', 1, 89, 28920], ['yes', 'Thumbs up (yes)', 0, 76, 39600], ['no', 'Shake head no', 1, 76, 48720],
    ['lean', 'Lean on a railing', 1, 76, 57840], ['lean-call', 'Lean on a railing and call', 0, 76, 66960],
    ['torch', 'Hold up a torch', 1, 39, 76080], ['lantern', 'Hold up a lantern', 1, 76, 80760],
    ['use', 'Reach out and use something', 0, 61, 89880], ['pick-up', 'Pick up from a table', 0, 26, 97200], ['eat', 'Eat or drink', 0, 41, 100320], ['open-chest', 'Open a chest', 0, 42, 105240]]],
  ['walk', 'Walk, run and swim', 52440, [
    ['walk', 'Walk', 1, 41, 0], ['walk-formal', 'Walk formally', 1, 41, 4920], ['walk-carry', 'Walk carrying something', 1, 61, 9840],
    ['jog', 'Jog', 1, 29, 17160], ['sprint', 'Sprint', 1, 21, 20640], ['sneak', 'Sneak', 1, 61, 23160],
    ['zombie-walk', 'Zombie walk', 1, 41, 30480], ['swim', 'Swim', 1, 41, 35400], ['tread-water', 'Tread water', 1, 101, 40320]]],
  ['jump', 'Jump and climb', 54600, [
    ['jump-start', 'Jump: take off', 0, 41, 0], ['jump-air', 'Jump: in the air', 1, 76, 4920], ['jump-land', 'Jump: land', 0, 39, 14040],
    ['ninja-start', 'Ninja jump: take off', 0, 30, 18720], ['ninja-air', 'Ninja jump: in the air', 1, 61, 22320], ['ninja-land', 'Ninja jump: land', 0, 39, 29640],
    ['roll', 'Forward roll', 0, 45, 34320], ['climb', 'Climb onto a ledge (1 m)', 0, 21, 39720],
    ['slide-start', 'Slide: go down', 0, 26, 42240], ['slide', 'Slide', 1, 61, 45360], ['slide-end', 'Slide: get up', 0, 16, 52680]]],
  ['fight', 'Fight and magic', 143160, [
    ['jab', 'Punch: jab', 0, 27, 0], ['cross', 'Punch: cross', 0, 31, 3240], ['hook', 'Punch: hook', 0, 15, 6960], ['hook-back', 'Punch: hook, step back', 0, 19, 8760],
    ['hit-chest', 'Get hit in the chest', 0, 11, 11040], ['hit-head', 'Get hit on the head', 0, 14, 12360], ['knockback', 'Get knocked back', 0, 26, 14040], ['defeated', 'Fall down defeated', 0, 73, 17160],
    ['sword-ready', 'Sword: ready', 1, 51, 25920], ['sword-lunge', 'Sword: lunge', 0, 47, 32040], ['sword-a', 'Sword: swing 1', 0, 14, 37680], ['sword-a-back', 'Sword: swing 1, step back', 0, 30, 39360],
    ['sword-b', 'Sword: swing 2', 0, 17, 42960], ['sword-b-back', 'Sword: swing 2, step back', 0, 32, 45000], ['sword-c', 'Sword: swing 3', 0, 61, 48840],
    ['sword-combo', 'Sword: three swings', 0, 91, 56160], ['sword-heavy', 'Sword: heavy swings', 0, 131, 67080], ['sword-dash', 'Sword: dash', 0, 48, 82800], ['sword-block', 'Sword: block', 0, 38, 88560],
    ['shield', 'Shield: guard', 1, 76, 93120], ['shield-break', 'Shield: guard broken', 0, 33, 102240], ['shield-bash', 'Shield: bash', 0, 26, 106200], ['shield-dash', 'Shield: dash', 0, 34, 109320],
    ['throw', 'Throw overhand', 0, 41, 113400],
    ['spell-start', 'Spell: raise the hand', 0, 17, 118320], ['spell-hold', 'Spell: hold', 1, 64, 120360], ['spell-cast', 'Spell: cast', 0, 16, 128040], ['spell-end', 'Spell: lower the hand', 0, 14, 129960],
    ['zombie-stand', 'Zombie: stand', 1, 41, 131640], ['zombie-scratch', 'Zombie: scratch', 0, 55, 136560]]],
  ['sit', 'Sit, crouch and lie', 41760, [
    ['sit-down', 'Sit down', 0, 40, 0], ['sit', 'Sit', 1, 51, 4800], ['sit-talk', 'Sit and talk', 1, 89, 10920], ['stand-up', 'Stand up from a chair', 0, 32, 21600],
    ['crouch', 'Crouch and wait', 1, 89, 25440], ['get-up', 'Get up from lying down', 0, 47, 36120]]],
  ['dance', 'Dance', 3720, [['dance', 'Dance', 1, 31, 0]]],
  ['work', 'Work', 71280, [
    ['fix', 'Kneel and fix something', 0, 157, 0], ['drive', 'Drive', 1, 51, 18840], ['push', 'Push something heavy', 1, 81, 24960], ['chop', 'Chop a tree', 1, 30, 34680],
    ['plant', 'Plant a seed', 0, 84, 38280], ['water', 'Water the plants', 0, 115, 48360], ['harvest', 'Harvest', 0, 76, 62160]]],
];
export const CATALOG = [], BY_ID = new Map(), GROUP_BYTES = {};
const PLACE = new Map();
for (const [group, groupLabel, bytes, list] of GROUPS) {
  GROUP_BYTES[group] = bytes;
  for (const [id, name, loop, frames, at] of list) {
    const e = Object.freeze({ id, name, group, groupLabel, loop: !!loop, seconds: Math.round(((frames - 1) / FPS) * 100) / 100 });
    CATALOG.push(e); BY_ID.set(id, e); PLACE.set(id, { at, frames, group });
  }
}
export const groupOf = (id) => BY_ID.get(id)?.group ?? null;
// Movements that walk or run: while a route is walked they are timed by the distance walked, so the feet do not slide.
export const GAITS = Object.freeze(['walk', 'walk-formal', 'walk-carry', 'jog', 'sprint', 'sneak', 'zombie-walk']);

// ---- plain words ----
const plain = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const ALIAS = {
  'sit': 'sit', 'sit down': 'sit-down', 'take a seat': 'sit-down', 'stand up': 'stand-up', 'get up': 'get-up', 'stand': 'stand', 'wait': 'stand', 'idle': 'stand',
  'talk': 'talk', 'speak': 'talk', 'chat': 'talk', 'sit and chat': 'sit-talk', 'walk': 'walk', 'run': 'jog', 'jog': 'jog', 'sprint': 'sprint', 'sneak': 'sneak', 'swim': 'swim',
  'dance': 'dance', 'jump': 'jump-start', 'roll': 'roll', 'climb': 'climb', 'crouch': 'crouch', 'kneel': 'fix', 'fix': 'fix', 'drive': 'drive', 'push': 'push',
  'eat': 'eat', 'drink': 'eat', 'phone': 'phone', 'call on the phone': 'phone', 'pick up': 'pick-up', 'pick something up': 'pick-up', 'pick it up': 'pick-up',
  'open a chest': 'open-chest', 'fold arms': 'fold-arms', 'cross arms': 'fold-arms', 'fold her arms': 'fold-arms', 'fold his arms': 'fold-arms', 'fold their arms': 'fold-arms',
  'nod': 'yes', 'thumbs up': 'yes', 'shake head': 'no', 'shake her head': 'no', 'shake his head': 'no', 'shake their head': 'no',
  'punch': 'jab', 'throw': 'throw', 'fall down': 'defeated', 'chop': 'chop', 'chop a tree': 'chop', 'plant': 'plant', 'water the plants': 'water', 'harvest': 'harvest',
  'call out': 'lean-call', 'lean': 'lean', 'use': 'use',
};
// "sits", "sitting", "picks" -> the plain verb
const verbs = (w) => {
  const out = [w];
  if (w.endsWith('ies')) out.push(`${w.slice(0, -3)}y`);
  if (w.endsWith('es')) out.push(w.slice(0, -2));
  if (w.endsWith('s')) out.push(w.slice(0, -1));
  if (w.endsWith('ing')) { const s = w.slice(0, -3); out.push(s, `${s}e`); if (s.at(-1) === s.at(-2)) out.push(s.slice(0, -1)); }
  return out;
};
// An id, a plain name, or everyday words ("sits down", "is dancing") -> the catalogue entry, or null.
export function findMovement(words) {
  const k = plain(words);
  if (!k) return null;
  const named = BY_ID.get(String(words).trim().toLowerCase()) ?? CATALOG.find((e) => plain(e.name) === k || plain(e.id) === k);
  if (named) return named;
  const tokens = k.replace(/^(?:(?:and|then|she|he|they|it|is|are|starts?|begins?)\s+)+/, '').split(' ');
  if (tokens.length > 6) return null;
  for (const first of verbs(tokens[0] ?? '')) {
    const phrase = [first, ...tokens.slice(1)].join(' ');
    const hit = ALIAS[phrase] ?? ALIAS[phrase.replace(/ (?:on|in|at|to|by) (?:a|an|the) .*$/, '')] ?? ALIAS[phrase.replace(/ (?:quietly|slowly|happily|there|now|again)$/, '')];
    const e = hit ? BY_ID.get(hit) : CATALOG.find((x) => plain(x.name) === phrase);
    if (e) return e;
  }
  return null;
}

// ---- small maths (quaternions are [x, y, z, w]) ----
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mulS = (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(a[0], a[1], a[2]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = len(a); return l > 1e-12 ? mulS(a, 1 / l) : [0, 0, 0]; };
export const qMul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const qInv = (q) => [-q[0], -q[1], -q[2], q[3]];
export const qNorm = (q) => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
export const qRot = (q, v) => { const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]); return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]; };
// The smallest turn that takes direction a to direction b.
export function qBetween(a, b) {
  const u = unit(a), v = unit(b), d = dot(u, v);
  if (d > 1 - 1e-12) return [0, 0, 0, 1];
  if (d < -1 + 1e-9) { const p = unit(cross(u, Math.abs(u[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])); return [p[0], p[1], p[2], 0]; }
  const c = cross(u, v); return qNorm([c[0], c[1], c[2], 1 + d]);
}

// ---- the data format ----
// Per frame, 16-bit numbers: 17 rotations x 3 (the three smaller parts of the local quaternion, 15 bits each, and which part was left out in the two
// top bits), then hips minus rest (0.1 mm), distance travelled (0.5 mm), lowest point of body, left foot and right foot (0.1 mm).
const U_POS = 0.0001, U_TRAVEL = 0.0005, Q15 = 32767, R2 = Math.SQRT1_2;
function packQuat(q, out, o) {
  let big = 0; for (let k = 1; k < 4; k++) if (Math.abs(q[k]) > Math.abs(q[big])) big = k;
  const s = q[big] < 0 ? -1 : 1, v = [];
  for (let k = 0; k < 4; k++) if (k !== big) v.push(Math.round(((clamp(q[k] * s, -R2, R2) / R2 + 1) / 2) * Q15));
  out[o] = v[0] | ((big & 1) << 15); out[o + 1] = v[1] | ((big >> 1) << 15); out[o + 2] = v[2];
}
function unpackQuat(a, o) {
  const big = (a[o] >> 15) | ((a[o + 1] >> 15) << 1), v = [a[o] & Q15, a[o + 1] & Q15, a[o + 2] & Q15].map((x) => ((x / Q15) * 2 - 1) * R2), q = [0, 0, 0, 0];
  let i = 0, s = 0;
  for (let k = 0; k < 4; k++) if (k !== big) { q[k] = v[i++]; s += q[k] * q[k]; }
  q[big] = Math.sqrt(Math.max(0, 1 - s));
  return qNorm(q);
}
// clip = { frames, D: [frame][joint] world turn from rest, hips: [frame] metres from rest, travel: [frame] metres, low: [frame] [body, left foot, right foot] metres }
// far: a whole number that makes the travel steps that many times larger, for a movement that goes further than 16 m (a world's own ones only)
export function encodeClip(c, far = 1) {
  const out = new Uint16Array(c.frames * STRIDE), i16 = (v) => { const r = Math.round(v); if (!(r >= -32768 && r <= 32767)) throw new Error('a distance does not fit the movement format'); return r & 0xffff; };
  for (let f = 0; f < c.frames; f++) {
    const o = f * STRIDE;
    for (let j = 0; j < JN; j++) packQuat(qNorm(PARENT[j] < 0 ? c.D[f][j] : qMul(qInv(c.D[f][PARENT[j]]), c.D[f][j])), out, o + j * 3);
    for (let k = 0; k < 3; k++) { out[o + JN * 3 + k] = i16(c.hips[f][k] / U_POS); out[o + JN * 3 + 3 + k] = i16(c.travel[f][k] / (U_TRAVEL * far)); out[o + JN * 3 + 6 + k] = i16(c.low[f][k] / U_POS); }
  }
  return out;
}
export function decodeClip(a, frames, far = 1) {
  if (!(Number.isInteger(frames) && frames > 0 && a.length >= frames * STRIDE)) throw new Error('the movement data is incomplete');
  const c = { frames, D: [], hips: [], travel: [], low: [] }, s16 = (v) => (v << 16) >> 16;
  for (let f = 0; f < frames; f++) {
    const o = f * STRIDE, D = [];
    for (let j = 0; j < JN; j++) { const l = unpackQuat(a, o + j * 3); D.push(PARENT[j] < 0 ? l : qNorm(qMul(D[PARENT[j]], l))); }
    c.D.push(D);
    const g = (b, u) => [0, 1, 2].map((k) => s16(a[o + JN * 3 + b + k]) * u);
    c.hips.push(g(0, U_POS)); c.travel.push(g(3, U_TRAVEL * far)); c.low.push(g(6, U_POS));
  }
  return c;
}
// The world file keeps a movement as base64 of those 16-bit numbers, little endian.
export const MAX_FAR = 16;
export const farOf = (travel) => Math.max(1, Math.ceil(travel.reduce((n, p) => Math.max(n, ...p.map(Math.abs)), 0) / (U_TRAVEL * 32000)));
export function clipToBase64(u16) {
  let s = '';
  for (const v of u16) s += String.fromCharCode(v & 255, v >> 8);
  return btoa(s);
}
export function clipFromBase64(text) {
  const s = atob(text), out = new Uint16Array(s.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = s.charCodeAt(i * 2) | (s.charCodeAt(i * 2 + 1) << 8);
  return out;
}

// The source figure's rest pose (T-pose), metres: what every movement is measured from. Anyone making a "my:" movement scales distances to it.
const mm = (list) => Object.freeze(list.map((p) => Object.freeze(p.map((v) => v / 1000))));
export const SOURCE_REST = Object.freeze({
  pos: mm([[0, 916.7, -50.1], [0, 1173.6, -0.4], [0, 1314.8, -4.9], [0, 1487.6, -10.5], [0, 1568.7, 5.1], [191.9, 1440.8, -65.4], [466.3, 1440.8, -70.1], [738.9, 1440.8, -65.4], [89, 932.1, 1.4], [89, 531.8, -1.4], [89, 103.7, -35.8], [-191.9, 1440.8, -65.4], [-466.3, 1440.8, -70.1], [-738.9, 1440.8, -65.4], [-89, 932.1, 1.4], [-89, 531.8, -1.4], [-89, 103.7, -35.8]]),
  end: mm([[0, 1173.6, -0.4], [0, 1314.8, -4.9], [0, 1487.6, -10.5], [0, 1568.7, 5.1], [0, 1768.7, 5.1], [466.3, 1440.8, -70.1], [738.9, 1440.8, -65.4], [860.5, 1441.2, -60.2], [89, 531.8, -1.4], [89, 103.7, -35.8], [89, 15.2, 113.2], [-466.3, 1440.8, -70.1], [-738.9, 1440.8, -65.4], [-860.5, 1441.2, -60.2], [-89, 531.8, -1.4], [-89, 103.7, -35.8], [-89, 15.2, 113.2]]),
});

// ---- the loaded data ----
const buffers = new Map(), clips = new Map(), fitted = new Map();
// The bytes of one group's file (site/editor/movements/<group>.bin). Refused when it is not the whole file.
export function setMovementData(group, buffer) {
  if (!Object.hasOwn(GROUP_BYTES, group)) throw new Error(`there is no movement group "${String(group).slice(0, 20)}"`);
  if (!buffer || buffer.byteLength !== GROUP_BYTES[group]) throw new Error(`the movement file "${group}" is incomplete`);
  buffers.set(group, buffer);
  for (const [id, e] of BY_ID) if (e.group === group) { clips.delete(id); }
  fitted.clear();
}
export function forgetMovementData() { buffers.clear(); clips.clear(); fitted.clear(); }
export const movementReady = (id) => (String(id).startsWith('my:') ? true : buffers.has(groupOf(id)));
// A built-in movement's decoded data, or null while its group is not loaded.
export function clipOf(id) {
  const p = PLACE.get(id);
  if (!p || !buffers.has(p.group)) return null;
  let c = clips.get(id);
  if (!c) { c = { ...decodeClip(new Uint16Array(buffers.get(p.group), p.at, p.frames * STRIDE), p.frames), id, loop: BY_ID.get(id).loop, fps: FPS }; clips.set(id, c); }
  return c;
}
// The retargeted movement for one figure shape, kept: everyone of the same build shares it.
export function fittedClip(key, make) {
  let v = fitted.get(key);
  if (!v) { v = make(); if (fitted.size >= 300) fitted.delete(fitted.keys().next().value); fitted.set(key, v); }
  return v;
}

// ---- fitting a movement to a figure ----
export const ALIGNED = ['shoulder_L', 'elbow_L', 'wrist_L', 'shoulder_R', 'elbow_R', 'wrist_R', 'hip_L', 'knee_L', 'hip_R', 'knee_R'].map((n) => J[n]);
const LEGS = [[J.hip_L, J.knee_L, J.ankle_L], [J.hip_R, J.knee_R, J.ankle_R]];
const ARMS = [[J.shoulder_L, J.elbow_L, J.wrist_L], [J.shoulder_R, J.elbow_R, J.wrist_R]];
export const legLength = (pos) => { let s = 0; for (const [h, k, a] of LEGS) s += len(sub(pos[k], pos[h])) + len(sub(pos[a], pos[k])); return s / 2; };
export const SOURCE_LEG = legLength(SOURCE_REST.pos);
const alignment = (rig, source) => rig.joints.map((jt, j) => (ALIGNED.includes(j) ? qBetween(sub(jt.end, jt.pos), sub(source.end[j], source.pos[j])) : [0, 0, 0, 1]));
// Without an outline of the body the bone ends stand in for it.
const boneOutline = (rig) => ({ floor: Math.min(rig.joints[J.ankle_L].end[1], rig.joints[J.ankle_R].end[1]), pts: rig.joints.map((j, i) => ({ j: i, by: [[i, 1, sub(j.end, j.pos)]] })) });

// A movement for one figure. rig = { joints: [{ pos, end }] } (metres); opts = { spot: play on the spot, outline: { floor, pts } }.
// Returns { frames, rot: Float32Array(frames*17*4) local quaternions, root: Float32Array(frames*3) hips in metres, footError: metres }.
export function retarget(clip, rig, opts = {}) {
  const src = SOURCE_REST, P = rig.joints.map((j) => j.pos), A = alignment(rig, src), S = legLength(P) / SOURCE_LEG, F = clip.frames, O = opts.outline ?? boneOutline(rig);
  const feet = LEGS.map(([, , a]) => O.pts.filter((p) => p.j === a)), hands = ARMS.map(([, , a]) => O.pts.filter((p) => p.j === a));
  const off = P.map((p, j) => (PARENT[j] < 0 ? p : sub(p, P[PARENT[j]]))), rot = new Float32Array(F * JN * 4), rootOut = new Float32Array(F * 3), prev = [];
  let footError = 0;
  // Two-bone IK: moves the end of a limb up by d; the foot or hand keeps its angle. ahead: a straight limb bends forward (1, knee) or backward (-1, elbow).
  const reach = ([h, kn, a], d, D, W, pos, ahead) => {
    if (Math.abs(d) < 1e-7) return;
    const l1 = len(off[kn]), l2 = len(off[a]), H = pos[h], to = sub([pos[a][0], pos[a][1] + d, pos[a][2]], H), dist = clamp(len(to), Math.abs(l1 - l2) * 1.001 + 1e-9, (l1 + l2) * 0.9995), dir = unit(to);
    const side = (v) => sub(v, mulS(dir, dot(v, dir))), bend = unit(add(side(sub(pos[kn], H)), mulS(unit(side(qRot(D[ahead > 0 ? kn : J.chest], [0, 0, ahead]))), 0.04 * (l1 + l2))));
    const x = clamp((l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), -l1, l1), y = Math.sqrt(Math.max(0, l1 * l1 - x * x)), K = add(H, add(mulS(dir, x), mulS(bend, y))), E = add(H, mulS(dir, dist));
    W[h] = qNorm(qMul(qBetween(sub(pos[kn], H), sub(K, H)), W[h])); W[kn] = qNorm(qMul(qBetween(sub(pos[a], pos[kn]), sub(E, K)), W[kn])); pos[kn] = K; pos[a] = E;
  };
  const lowest = (pts, W, pos) => { let m = Infinity; for (const p of pts) { let y = 0; for (const [j, w, v] of p.by) y += w * (pos[j][1] + qRot(W[j], v)[1]); if (y < m) m = y; } return m; };
  const near = (h) => { const x = clamp((0.26 - h) / 0.2, 0, 1); return x * x * (3 - 2 * x); };   // the floor only matters close to it
  const poseAt = (f) => {
    const D = clip.D[f], W = D.map((d, j) => qNorm(qMul(d, A[j]))), pos = new Array(JN), tr = clip.travel[f], low = clip.low[f];
    pos[0] = [P[0][0] + S * (clip.hips[f][0] + (opts.spot ? 0 : tr[0])), P[0][1] + S * (clip.hips[f][1] + tr[1]), P[0][2] + S * (clip.hips[f][2] + (opts.spot ? 0 : tr[2]))];
    for (let j = 1; j < JN; j++) pos[j] = add(pos[PARENT[j]], qRot(W[PARENT[j]], off[j]));
    const want = low.map((v) => O.floor + S * v), lowS = Math.min(low[1], low[2]), wt = [1, 2].map((i) => Math.exp(-(low[i] - lowS) / 0.02)), k = clamp((lowS - low[0]) / 0.04, 0, 1), onBody = k * k * (3 - 2 * k);   // 0 = on its feet, 1 = lying or leaning on something else
    const need = feet.map((p, i) => want[i + 1] - lowest(p, W, pos)), byFeet = Number.isFinite(need[0] + need[1]) ? (need[0] * wt[0] + need[1] * wt[1]) / (wt[0] + wt[1]) : 0, body = lowest(O.pts, W, pos), lift = byFeet * (1 - onBody) + (Number.isFinite(body) ? want[0] - body : 0) * onBody;
    return { D, W, pos, want, wt, onBody, lift: Math.max(lift * near(low[0]), Number.isFinite(body) && onBody > 0 ? (O.floor - body) * onBody : -Infinity) };
  };
  const poses = Array.from({ length: F }, (_, f) => poseAt(f)), liftAt = (f) => poses[clamp(f, 0, F - 1)].lift;
  for (let f = 0; f < F; f++) {
    const { D, W, pos, want, wt, onBody } = poses[f], move = (dy) => { for (const p of pos) p[1] += dy; };
    move((liftAt(f - 1) + 2 * liftAt(f) + liftAt(f + 1)) / 4);   // eased over the neighbouring frames
    for (let pass = 0; pass < 3; pass++) {
      const need = feet.map((p, i) => { const d = want[i + 1] - lowest(p, W, pos); return Number.isFinite(d) ? Math.max((d < 0 ? d * (1 - onBody) : d) * near(clip.low[f][i + 1]), O.floor - lowest(p, W, pos)) : 0; });
      let drop = 0;   // a foot that carries weight but is out of reach: the hips come down until the leg is long enough
      LEGS.forEach(([h, kn, a], i) => { const full = (len(off[kn]) + len(off[a])) * 0.999, x = pos[a][0] - pos[h][0], z = pos[a][2] - pos[h][2], y = pos[h][1] - (pos[a][1] + need[i]), r = full * full - x * x - z * z; if (r > 0) drop = Math.max(drop, (y - Math.sqrt(r)) * wt[i] * (1 - onBody)); });
      if (drop > 0) { move(-drop); need[0] += drop; need[1] += drop; }
      LEGS.forEach((L, i) => reach(L, need[i], D, W, pos, 1));
    }
    ARMS.forEach((L, i) => { const d = O.floor - lowest(hands[i], W, pos); if (d > 0 && Number.isFinite(d)) reach(L, d, D, W, pos, -1); });
    if (onBody === 0) feet.forEach((p, i) => { if (clip.low[f][i + 1] > 0.06) return; const e = Math.abs(lowest(p, W, pos) - want[i + 1]); if (Number.isFinite(e)) footError = Math.max(footError, e); });
    for (let j = 0; j < JN; j++) {
      let q = qNorm(PARENT[j] < 0 ? W[j] : qMul(qInv(W[PARENT[j]]), W[j]));
      if (prev[j] && q[0] * prev[j][0] + q[1] * prev[j][1] + q[2] * prev[j][2] + q[3] * prev[j][3] < 0) q = q.map((v) => -v);
      prev[j] = q; rot.set(q, (f * JN + j) * 4);
    }
    rootOut.set(pos[0], f * 3);
  }
  return { frames: F, rot, root: rootOut, footError };
}
