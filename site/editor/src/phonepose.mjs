// Phone as the camera, the maths. Pure: no DOM, no three.js, no network, no clock.
// The phone only turns the camera (and slides it with a finger). Where the camera stands comes from the camera's own keyframe: a tripod.
// The result is ordinary keyframes, so the recorded clip, the depth pass and the camera path file are the same every time, and the camera's
// own feel (handheld, gimbal: src/camrig.mjs) is applied on top exactly as for any other camera.
export const SAMPLE_HZ = 10;               // keyframes per second in a saved take
export const MAX_TAKE_SECONDS = 60;
export const MAX_TAKE_KEYS = MAX_TAKE_SECONDS * SAMPLE_HZ + 1;
export const MAX_DOLLY = 50;               // metres
export const POSE_HZ = 30;

const RAD = Math.PI / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, p = 1000) => Math.round(v * p) / p + 0;

// A pose message from the phone -> { a, b, g, s, f, r }, or null when it is not one.
export function cleanPose(m) {
  if (!m || typeof m !== 'object' || ![m.a, m.b, m.g].every(Number.isFinite)) return null;
  const n = (v, lim) => (Number.isFinite(v) ? clamp(v, -lim, lim) : 0);
  return { a: n(m.a, 720), b: n(m.b, 360), g: n(m.g, 360), s: n(m.s, 360), f: n(m.f, MAX_DOLLY), r: n(m.r, MAX_DOLLY) };
}

const mulQ = ([ax, ay, az, aw], [bx, by, bz, bw]) => [ax * bw + aw * bx + ay * bz - az * by, ay * bw + aw * by + az * bx - ax * bz,
  az * bw + aw * bz + ax * by - ay * bx, aw * bw - ax * bx - ay * by - az * bz];
const axis = (x, y, z, angle) => { const s = Math.sin(angle / 2); return [x * s, y * s, z * s, Math.cos(angle / 2)]; };
const rotate = (q, v) => mulQ(mulQ(q, [...v, 0]), [-q[0], -q[1], -q[2], q[3]]).slice(0, 3);
// The way the back of the phone points, from the browser's orientation angles (degrees) and the screen's turn: { yaw, pitch } in radians.
// The same convention as three.js device controls: around up by alpha, then tilt by beta, then roll by gamma; the phone's back is its view.
export function viewAngles({ a, b, g, s = 0 }) {
  let q = mulQ(mulQ(axis(0, 1, 0, a * RAD), axis(1, 0, 0, b * RAD)), axis(0, 0, 1, -g * RAD));
  q = mulQ(mulQ(q, axis(1, 0, 0, -Math.PI / 2)), axis(0, 0, 1, -s * RAD));
  const [x, y, z] = rotate(q, [0, 0, -1]);
  return { yaw: Math.atan2(x, z), pitch: Math.asin(clamp(y, -1, 1)) };
}
const turn = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

// base: { position, target, focalLength } where the camera stood when the phone was centred. centre: the phone's pose at that moment.
// -> the camera now: turned as much as the phone has turned since, slid by f metres forward and r metres to the right.
export function phoneCamera(base, centre, pose) {
  const d = [0, 1, 2].map((i) => base.target[i] - base.position[i]), len = Math.hypot(...d) || 1;
  const was = viewAngles(centre), now = viewAngles(pose);
  const yaw = Math.atan2(d[0], d[2]) + turn(was.yaw, now.yaw);
  const pitch = clamp(Math.asin(clamp(d[1] / len, -1, 1)) + (now.pitch - was.pitch), -89 * RAD, 89 * RAD);
  const ahead = [Math.sin(yaw), 0, Math.cos(yaw)], right = [-ahead[2], 0, ahead[0]];
  const position = [0, 1, 2].map((i) => base.position[i] + ahead[i] * pose.f + right[i] * pose.r);
  const target = [position[0] + Math.sin(yaw) * Math.cos(pitch) * len, position[1] + Math.sin(pitch) * len, position[2] + Math.cos(yaw) * Math.cos(pitch) * len];
  return { position, target, focalLength: base.focalLength };
}

// Steadying while the phone is live: a simple lag towards the newest pose. (The saved clip is smoothed by camrig.mjs, without lag.)
export function steady(prev, next, dt, tau) {
  if (!prev || !(tau > 0)) return next;
  const k = 1 - Math.exp(-Math.max(0, dt) / tau), mix = (a, b) => a.map((v, i) => v + (b[i] - v) * k);
  return { position: mix(prev.position, next.position), target: mix(prev.target, next.target), focalLength: next.focalLength };
}

// Recorded samples [{ t (seconds from the start), position, target, focalLength }] -> keyframes at SAMPLE_HZ, times strictly rising.
export function takeKeyframes(samples, seconds) {
  const end = Math.min(seconds, MAX_TAKE_SECONDS, samples.length ? samples[samples.length - 1].t : 0);
  const out = [];
  let j = 0;
  for (let i = 0; i <= Math.floor(end * SAMPLE_HZ + 1e-9) && samples.length; i++) {
    const t = i / SAMPLE_HZ;
    while (j + 1 < samples.length && samples[j + 1].t <= t) j++;
    const s = samples[j];
    out.push({ t: round(t), position: s.position.map((v) => round(v)), target: s.target.map((v) => round(v)), focalLength: round(s.focalLength) });
  }
  return out;
}

// The operations that save a take: the camera's new keyframes, and a cut list when the world has none yet. One apply = one Undo step.
export function takeOps(world, id, keyframes) {
  const shoot = world.layers.shoot, ops = [{ op: 'set_take', id, keyframes }];
  if (!Array.isArray(shoot.cuts) || !shoot.cuts.length) {
    const end = shoot.duration ?? Math.max(1, Math.ceil(keyframes[keyframes.length - 1].t));
    ops.push({ op: 'set_cut_list', cuts: [{ camera: id, start: 0, end }], duration: end });
  }
  return ops;
}

// ---- operation set_take (internal, registered in ops.mjs): { op:'set_take', id, keyframes } replaces one camera's move. ----
const vec = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x) && Math.abs(x) <= 1e5);
export function checkSetTake(o) {
  const u = Object.keys(o).find((k) => !['op', 'id', 'keyframes'].includes(k)); if (u) return `unknown field "${u}"`;
  if (typeof o.id !== 'string' || !o.id) return 'set_take needs id (a camera)';
  const k = o.keyframes;
  if (!Array.isArray(k) || !k.length || k.length > MAX_TAKE_KEYS) return `set_take needs 1 to ${MAX_TAKE_KEYS} keyframes`;
  const good = k.every((f, i) => f && typeof f === 'object' && Number.isFinite(f.t) && f.t >= 0 && f.t <= MAX_TAKE_SECONDS && (!i || f.t > k[i - 1].t)
    && vec(f.position) && vec(f.target) && Number.isFinite(f.focalLength) && f.focalLength >= 8 && f.focalLength <= 400);
  return good ? true : 'every keyframe needs a rising time t, position, target and focalLength';
}
export function applySetTake(w, o, i) {
  const cam = w.layers.shoot.items.find((x) => x.id === o.id && x.kind === 'camera');
  if (!cam) throw new Error(`operation ${i}: no camera "${o.id}"`);
  cam.keyframes = o.keyframes.map((f) => ({ t: f.t, position: [...f.position], target: [...f.target], focalLength: f.focalLength }));
  cam.interpolation = 'linear';
  cam.position = [...cam.keyframes[0].position];
}
