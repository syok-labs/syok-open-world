// What a person does, and when: the `acts` of a cast person and the world's own `moves`, and the pose they give at any time. PURE: no DOM, no
// network, no clock, no random numbers. Same world and same time = same pose.
//   item.acts  = [{ do: movement id or "my:KEY", at: seconds, speed?: 0.25..4 }]   sorted by `at`, all different
//   world.moves = { KEY: { name, text, fps: 15, frames, loop: false, data: base64 (movements.mjs encodeClip), far?: 2-16 } }
// At time t the act is the last one with at <= t. A looping one repeats; a one-shot holds its last frame. With no act yet a person walks their
// route ("walk", "jog" or "sprint" by the speed, timed by the distance so the feet do not slide) or stands. A change blends over BLEND seconds.
import { BY_ID, GAITS, MAX_FAR, MY_FPS, STRIDE, SOURCE_LEG, clipOf, clipFromBase64, decodeClip, retarget, legLength, fittedClip, groupOf, qMul, qNorm, qRot, qBetween } from './movements.mjs';
import { restOf, outlineOf, JOINTS, PARENT } from './skeleton.mjs';
import { figureScale } from './look.mjs';
import { sampleRoute } from './routes.mjs';

export const MAX_ACTS = 20, MAX_MOVES = 20, MIN_SPEED = 0.25, MAX_SPEED = 4, MAX_AT = 3600, BLEND = 0.3;
export const MIN_FRAMES = 2, MAX_FRAMES = 450;
export const MY_ID = /^my:[a-z0-9]{8}$/;
const KEY = /^[a-z0-9]{8}$/, JN = JOINTS.length;
const WALK_UP_TO = 2.2, JOG_UP_TO = 4.6; // metres a second, for a figure of the standard height
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// ---- checks ----
// Returns null when valid, otherwise a plain error message. `moves` (the world's) may be left out: then "my:" ids are not looked up.
export function validateActs(list, moves) {
  if (!Array.isArray(list)) return 'acts must be a list';
  if (list.length > MAX_ACTS) return `a person can have at most ${MAX_ACTS} acts`;
  let last = -1;
  for (const a of list) {
    if (!a || typeof a !== 'object' || Array.isArray(a)) return 'every act must be an object';
    const extra = Object.keys(a).find((k) => !['do', 'at', 'speed'].includes(k));
    if (extra) return `unknown act field "${extra}" (allowed: do, at, speed)`;
    if (typeof a.do !== 'string' || !(BY_ID.has(a.do) || MY_ID.test(a.do))) return `there is no movement "${String(a.do).slice(0, 40)}"`;
    if (moves !== undefined && a.do.startsWith('my:') && !Object.hasOwn(moves, a.do.slice(3))) return `this world has no movement "${a.do}"`;
    if (!isNum(a.at) || a.at < 0 || a.at > MAX_AT || Math.round(a.at * 100) / 100 !== a.at) return `act "at" must be seconds from 0 to ${MAX_AT} with at most 2 decimals`;
    if (a.at <= last) return 'acts must be in time order, each at its own time';
    last = a.at;
    if (a.speed !== undefined && !(isNum(a.speed) && a.speed >= MIN_SPEED && a.speed <= MAX_SPEED)) return `act speed must be from ${MIN_SPEED} to ${MAX_SPEED}`;
  }
  return null;
}
export function validateMoves(moves) {
  if (!moves || typeof moves !== 'object' || Array.isArray(moves)) return 'moves must be an object';
  const keys = Object.keys(moves);
  if (keys.length > MAX_MOVES) return `a world can keep at most ${MAX_MOVES} movements of its own`;
  for (const k of keys) {
    const m = moves[k], say = (text) => `movement "${k.slice(0, 20)}": ${text}`;
    if (!KEY.test(k)) return say('its key must be 8 small letters or digits');
    if (!m || typeof m !== 'object' || Array.isArray(m)) return say('it must be an object');
    const extra = Object.keys(m).find((x) => !['name', 'text', 'fps', 'frames', 'loop', 'data', 'far'].includes(x));
    if (extra) return say(`unknown field "${extra}"`);
    if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > 60) return say('name must be 1 to 60 characters');
    if (typeof m.text !== 'string' || m.text.length > 300) return say('text must be at most 300 characters');
    if (m.fps !== MY_FPS) return say(`fps must be ${MY_FPS}`);
    if (!Number.isInteger(m.frames) || m.frames < MIN_FRAMES || m.frames > MAX_FRAMES) return say(`frames must be a whole number from ${MIN_FRAMES} to ${MAX_FRAMES}`);
    if (m.loop !== false) return say('loop must be false');
    if (m.far !== undefined && !(Number.isInteger(m.far) && m.far >= 2 && m.far <= MAX_FAR)) return say(`far must be a whole number from 2 to ${MAX_FAR}`);
    const bytes = m.frames * STRIDE * 2;
    if (typeof m.data !== 'string' || m.data.length !== Math.ceil(bytes / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(m.data) || (m.data.length / 4) * 3 - (m.data.endsWith('==') ? 2 : m.data.endsWith('=') ? 1 : 0) !== bytes) return say('its data does not match its frames');
  }
  return null;
}

// ---- the movement behind an id ----
const myClips = new Map();   // data text -> decoded clip
function clipFor(entry, id) {
  if (!id.startsWith('my:')) return clipOf(id);
  const m = entry.moves?.[id.slice(3)];
  if (!m) return null;
  const held = `${m.far ?? 1}:${m.data}`;
  let c = myClips.get(held);
  if (!c) {
    c = { ...decodeClip(clipFromBase64(m.data), m.frames, m.far), loop: false, fps: MY_FPS };
    c.key = `my${myClips.size}:${m.far ?? 1}:${m.frames}:${m.data.length}:${m.data.slice(-24)}:${hash(m.data)}`;
    if (myClips.size >= 40) myClips.delete(myClips.keys().next().value);
    myClips.set(held, c);
  }
  return c;
}
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h; };
const LEG_SCALE = legLength(restOf({ build: 'average' }).joints.map((j) => j.pos)) / SOURCE_LEG;
// Walking and running are timed by the distance walked. How far the body has moved by each frame is read from the figure's own feet: between
// two frames it goes forward by as much as the foot point lowest on the ground goes back. Then each foot, while it is down, is held where it
// landed (two-bone IK on the leg): the data's own small slide at landing would otherwise show.
const SOLE = [[0, -0.08, -0.085], [0, -0.08, 0.165]];   // heel and toe of a shoe, from the ankle
const LEGS = [['hip_L', 'knee_L', 'ankle_L'], ['hip_R', 'knee_R', 'ankle_R']].map((l) => l.map((n) => JOINTS.indexOf(n)));
const DOWN = 0.02;   // metres: a foot point this low is on the ground
const sub = (a, b) => a.map((v, k) => v - b[k]), add = (a, b) => a.map((v, k) => v + b[k]), times = (a, s) => a.map((v) => v * s);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], size = (a) => Math.hypot(...a), unit = (a) => times(a, 1 / (size(a) || 1));
function walkOf(out, rest, soles) {
  const F = out.frames, loop = F - 1;
  const frames = Array.from({ length: F }, (_, f) => {
    const R = [], P = [];
    for (let j = 0; j < JN; j++) {
      const q = Array.from(out.rot.subarray((f * JN + j) * 4, (f * JN + j) * 4 + 4)), p = PARENT[j];
      if (p < 0) { R.push(q); P.push([out.root[f * 3], out.root[f * 3 + 1], out.root[f * 3 + 2]]); } else { R.push(qNorm(qMul(R[p], q))); P.push(add(P[p], qRot(R[p], sub(rest[j].pos, rest[p].pos)))); }
    }
    const sole = LEGS.map(([, , a], i) => soles[i].map((s) => add(P[a], qRot(R[a], s))));
    return { R, P, sole };
  });
  const step = [];
  for (let f = 0; f < loop; f++) {
    let best = null, low = Infinity;
    for (let i = 0; i < 2; i++) for (let n = 0; n < 2; n++) { const a = frames[f].sole[i][n], b = frames[f + 1].sole[i][n], y = Math.max(a[1], b[1]); if (y < low) { low = y; best = a[2] - b[2]; } }
    step.push(low < DOWN ? Math.max(0, best) : null);
  }
  const travel = new Float32Array(F);
  let last = step.find((v) => v !== null) ?? 0;
  for (let f = 0; f < loop; f++) { last = step[f] ?? last; travel[f + 1] = travel[f] + last; }
  const stride = travel[loop];
  // hold each foot: over one stay on the ground, the point that carries it keeps one place in the world
  for (let i = 0; i < 2; i++) {
    const down = Array.from({ length: loop }, (_, f) => Math.min(frames[f].sole[i][0][1], frames[f].sole[i][1][1]) < DOWN);
    const first = down.indexOf(false);
    if (first < 0) continue;
    let run = [];
    for (let n = 1; n <= loop; n++) {
      const f = (first + n) % loop;
      if (down[f]) { run.push({ f, gone: first + n >= loop ? stride : 0 }); continue; }
      if (run.length) hold(out, frames, rest, travel, i, run);
      run = [];
    }
    if (run.length) hold(out, frames, rest, travel, i, run);
  }
  for (let j = 0; j < JN * 4; j++) out.rot[loop * JN * 4 + j] = out.rot[j];   // the last frame is the first again
  return travel;
}
function hold(out, frames, rest, travel, i, run) {
  const world = ({ f, gone }, n) => { const p = frames[f].sole[i][n]; return [p[0], p[1], p[2] + travel[f] + gone]; };
  const flat = run.filter((r) => frames[r.f].sole[i].every((p) => p[1] < DOWN));
  const mean = (list) => times(list.reduce(add, [0, 0, 0]), 1 / list.length);
  const base = flat.length ? flat : [run[Math.floor(run.length / 2)]];
  const anchor = [0, 1].map((n) => mean(base.map((r) => world(r, n))));
  for (const r of run) {
    const { R, P, sole } = frames[r.f];
    const w = sole[i].map((p) => Math.max(0, DOWN - p[1]) + 1e-4), by = [0, 1].map((n) => sub(anchor[n], world(r, n)));
    const move = [0, 1, 2].map((k) => (k === 1 ? 0 : (by[0][k] * w[0] + by[1][k] * w[1]) / (w[0] + w[1])));
    const [h, kn, a] = LEGS[i], l1 = size(sub(rest[kn].pos, rest[h].pos)), l2 = size(sub(rest[a].pos, rest[kn].pos)), H = P[h];
    const to = sub(add(P[a], move), H), dist = Math.min(Math.max(size(to), Math.abs(l1 - l2) + 1e-6), (l1 + l2) * 0.9999), dir = unit(to);
    const bend = unit(add(sub(sub(P[kn], H), times(dir, dot(sub(P[kn], H), dir))), [0, 0, 0.02]));
    const x = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), y = Math.sqrt(Math.max(0, l1 * l1 - x * x)), K = add(H, add(times(dir, x), times(bend, y))), E = add(H, times(dir, dist));
    const hip = qNorm(qMul(qBetween(sub(P[kn], H), sub(K, H)), R[h])), knee = qNorm(qMul(qBetween(sub(P[a], P[kn]), sub(E, K)), R[kn]));
    const p = R[PARENT[h]], inv = (q) => [-q[0], -q[1], -q[2], q[3]];
    out.rot.set(qNorm(qMul(inv(p), hip)), (r.f * JN + h) * 4);
    out.rot.set(qNorm(qMul(inv(hip), knee)), (r.f * JN + kn) * 4);
    out.rot.set(qNorm(qMul(inv(knee), R[a])), (r.f * JN + a) * 4);
  }
}
// The clip fitted to this person's figure, with how far it has walked by each frame (figure metres).
function fit(entry, id) {
  const clip = clipFor(entry, id);
  if (!clip) return null;
  const own = entry.own;   // a person drawn as the user's own 3D model: the movement is fitted to its skeleton and its soles (ownfigure.mjs)
  return fittedClip(`${clip.key ?? id}|${own ? own.key : entry.look.build}`, () => {
    const rig = own ? own.rig : restOf(entry.look), out = retarget(clip, rig, { spot: true, outline: own ? own.outline : outlineOf(entry.look) });
    const travel = GAITS.includes(id) ? walkOf(out, rig.joints, own ? own.soles : [SOLE, SOLE]) : null;
    return { ...out, travel, fps: clip.fps, loop: clip.loop };
  });
}

// ---- which movement, and since when ----
const sizeOf = (entry) => (entry.scale ?? 1) * figureScale(entry.look);
function routeSpan(route) {
  let length = 0;
  for (let i = 1; i < route.points.length; i++) length += Math.hypot(route.points[i][0] - route.points[i - 1][0], route.points[i][1] - route.points[i - 1][1]);
  const start = route.start ?? 0;
  return { start, end: start + length / route.speed };
}
function stateAt(entry, ref) {
  const acts = entry.acts ?? [];
  let i = -1;
  while (i + 1 < acts.length && acts[i + 1].at <= ref) i++;
  if (i >= 0) return { id: acts[i].do, start: acts[i].at, speed: acts[i].speed ?? 1, act: true };
  if (entry.route) {
    const { start, end } = routeSpan(entry.route);
    if (ref >= start && ref < end) {
      const v = entry.route.speed / sizeOf(entry);
      return { id: v <= WALK_UP_TO ? 'walk' : v <= JOG_UP_TO ? 'jog' : 'sprint', start, speed: 1, act: false };
    }
    if (ref >= end) return { id: 'stand', start: end, speed: 1, act: false };
  }
  return { id: 'stand', start: 0, speed: 1, act: false };
}
const smooth = (x) => x * x * (3 - 2 * x);
// { id, since (seconds it has been doing this), speed, blend (0..1: how far it has taken over from what came before) }
export function actAt(entry, t) {
  const s = stateAt(entry, t);
  return { id: s.id, since: Math.max(0, t - s.start), speed: s.speed, blend: s.start > 0 ? clamp((t - s.start) / BLEND, 0, 1) : 1 };
}

// The frame (with fraction) a state shows at time t.
function frameOf(entry, s, f, t) {
  if (entry.route && GAITS.includes(s.id)) {
    const span = routeSpan(entry.route);
    const stride = f.travel?.[f.frames - 1] ?? 0;
    if (stride > 0.05 && (!s.act || (t >= span.start && t < span.end))) {   // timed by the distance walked: the feet stay where they are put
      const d = (entry.route.speed * clamp(t - span.start, 0, span.end - span.start)) / (entry.own ? (entry.scale ?? 1) : sizeOf(entry));   // an own model is already its real height
      const x = d - Math.floor(d / stride) * stride;
      let lo = 0, hi = f.frames - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (f.travel[mid] <= x) lo = mid; else hi = mid; }
      const step = f.travel[hi] - f.travel[lo];
      return lo + (step > 1e-9 ? clamp((x - f.travel[lo]) / step, 0, 1) : 0);
    }
  }
  const length = (f.frames - 1) / f.fps;
  let time = Math.max(0, t - s.start) * s.speed;
  if (!s.act && s.id === 'stand') time += phaseOfText(entry.id) * length;   // people standing together do not breathe together
  time = f.loop ? time - Math.floor(time / length) * length : Math.min(time, length);
  return time * f.fps;
}
const phaseOfText = (id) => hash(String(id ?? '')) / 4294967296;
function sample(f, frame) {
  const i = clamp(Math.floor(frame), 0, f.frames - 1), j = Math.min(f.frames - 1, i + 1), a = clamp(frame - i, 0, 1);
  const rot = [];
  for (let k = 0; k < JN; k++) rot.push(mix(f.rot, (i * JN + k) * 4, f.rot, (j * JN + k) * 4, a));
  return { rot, root: [0, 1, 2].map((k) => f.root[i * 3 + k] * (1 - a) + f.root[j * 3 + k] * a) };
}
// Somebody who was told nothing stands square on both feet, as the figure is built, and only breathes: the ready "stand" has one foot forward,
// which looks like a person stopped in mid-step. (Asked for by name, "stand" plays as it is.)
const EASE = new Set(['hips', 'hip_L', 'knee_L', 'ankle_L', 'hip_R', 'knee_R', 'ankle_R'].map((n) => JOINTS.indexOf(n)));
function atEase(pose, rest) {
  return { rot: pose.rot.map((q, j) => (EASE.has(j) ? [0, 0, 0, 1] : q)), root: rest.joints[0].pos.slice() };
}
function mix(p, i, q, j, a) {
  const sign = p[i] * q[j] + p[i + 1] * q[j + 1] + p[i + 2] * q[j + 2] + p[i + 3] * q[j + 3] < 0 ? -a : a;
  const x = p[i] * (1 - a) + q[j] * sign, y = p[i + 1] * (1 - a) + q[j + 1] * sign, z = p[i + 2] * (1 - a) + q[j + 2] * sign, w = p[i + 3] * (1 - a) + q[j + 3] * sign, n = Math.hypot(x, y, z, w) || 1;
  return [x / n, y / n, z / n, w / n];
}
function poseOf(entry, s, t, depth) {
  const f = fit(entry, s.id);
  if (!f) return null;
  const now = s.act || s.id !== 'stand' ? sample(f, frameOf(entry, s, f, t)) : atEase(sample(f, frameOf(entry, s, f, t)), restOf(entry.look));
  const w = s.start > 0 ? clamp((t - s.start) / BLEND, 0, 1) : 1;
  if (w >= 1 || depth > MAX_ACTS + 2) return now;
  const before = poseOf(entry, stateAt(entry, s.start - 1e-6), t, depth + 1);
  if (!before) return now;
  const a = smooth(w);
  return { rot: now.rot.map((q, k) => mix(before.rot[k], 0, q, 0, a)), root: now.root.map((v, k) => before.root[k] * (1 - a) + v * a) };
}
// { rot: [17 local quaternions], root: [x,y,z] of the hips from the person's feet, in metres of the figure before its size is applied }, or null
// while the movement's data is not loaded (then the page draws the older walk). `entry` is one of the cast plan (shoot-panel.mjs buildCastPlan).
export function bodyAt(entry, t) {
  if (entry?.kind !== 'person' || !entry.look) return null;
  return poseOf(entry, stateAt(entry, t), t, 0);
}

// ---- travel ----
// How far "my:" movements made with a path have carried the person by time t, [x, z] in world metres. Only while no route is under way:
// with a route, only after it has been walked to its end.
export function travelAt(entry, t) {
  const acts = entry?.acts;
  const out = [0, 0];
  if (!acts?.length || entry.kind !== 'person') return out;
  let span = null, heading = entry.base?.heading ?? 0;
  if (entry.route) { span = routeSpan(entry.route); heading = sampleRoute(entry.route.points, entry.route.speed, 1e9).heading; }
  const h = (heading * Math.PI) / 180, c = Math.cos(h), sn = Math.sin(h), k = LEG_SCALE * sizeOf(entry);
  for (let i = 0; i < acts.length && acts[i].at <= t; i++) {
    const a = acts[i];
    if (!a.do.startsWith('my:')) continue;
    const from = span ? Math.max(a.at, span.end) : a.at, to = Math.min(t, acts[i + 1]?.at ?? Infinity);
    if (!(to > from)) continue;
    const clip = clipFor(entry, a.do);
    if (!clip) continue;
    const at = (time) => {
      const x = clamp((time - a.at) * (a.speed ?? 1) * clip.fps, 0, clip.frames - 1), lo = Math.floor(x), hi = Math.min(clip.frames - 1, lo + 1), u = x - lo;
      return [0, 2].map((d) => clip.travel[lo][d] * (1 - u) + clip.travel[hi][d] * u);
    };
    const p = at(from), q = at(to), dx = (q[0] - p[0]) * k, dz = (q[1] - p[1]) * k;
    out[0] += dx * c + dz * sn; out[1] += dz * c - dx * sn;
  }
  return out;
}

// The movement groups (files) a world needs to draw its people.
export function neededGroups(world) {
  const out = new Set();
  for (const m of world?.layers?.cast?.items ?? []) {
    if (m.kind !== 'person' && m.kind !== 'crowd') continue;
    out.add('everyday'); out.add('walk');
    for (const a of m.acts ?? []) { const g = groupOf(a.do); if (g) out.add(g); }
  }
  return [...out];
}
