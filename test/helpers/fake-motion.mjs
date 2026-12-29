// A made-up answer of the movement model, in the shape of POST /motion's result: a person who is our figure with the arms straight out (a
// T-pose), SCALE times as large. turn = how far each joint has turned from that pose about the world's axes. `world` holds the joints' true
// places at every frame, for tests to compare with. The model was not run.
import { restOf, JOINTS, PARENT } from '../../src/skeleton.mjs';
import { qNorm, qRot } from '../../src/movements.mjs';

export const SCALE = 1.15;
export const ID = [0, 0, 0, 1];
export const turnAbout = (axis, deg) => { const h = (deg * Math.PI) / 360, s = Math.sin(h) / Math.hypot(...axis); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(h)]; };
const add = (a, b) => a.map((v, k) => v + b[k]), sub = (a, b) => a.map((v, k) => v - b[k]), times = (a, s) => a.map((v) => v * s);

export function tPose() {
  const fig = restOf({ build: 'average' }).joints, pos = fig.map((j) => [...j.pos]), end = fig.map((j) => [...j.end]);
  for (const [side, x] of [['L', 1], ['R', -1]]) {
    const s = JOINTS.indexOf(`shoulder_${side}`), e = s + 1, w = s + 2, len = (a, b) => Math.hypot(...sub(a, b));
    const upper = len(pos[e], pos[s]), lower = len(pos[w], pos[e]), hand = len(end[w], pos[w]), at = (d) => add(pos[s], [x * d, 0, 0]);
    pos[e] = at(upper); pos[w] = at(upper + lower); end[s] = [...pos[e]]; end[e] = [...pos[w]]; end[w] = at(upper + lower + hand);
  }
  return { pos: pos.map((p) => times(p, SCALE)), end: end.map((p) => times(p, SCALE)) };
}

const b64 = (typed) => Buffer.from(typed.buffer).toString('base64');
// pose(frame) -> { turns: { joint: quaternion } }; sit(frame) 0..1 lowers the hips by the length of the thigh; walk: metres along +z over the clip.
export function fakeMotion({ frames = 31, pose = () => ({ turns: {} }), sit = null, walk = 0 } = {}) {
  const rest = tPose(), turn = new Int16Array(frames * 17 * 4), root = new Float32Array(frames * 3), world = [];
  const thigh = rest.pos[JOINTS.indexOf('hip_L')][1] - rest.pos[JOINTS.indexOf('knee_L')][1];
  const stand = rest.pos[0];
  for (let f = 0; f < frames; f++) {
    let { turns } = pose(f);
    if (walk) {   // legs swinging while the body goes forward; the knees stay straight, so the hips dip a little to keep a foot down
      const swing = 20 * Math.sin((f / 30) * Math.PI * 2);
      turns = { hip_L: turnAbout([1, 0, 0], swing), knee_L: turnAbout([1, 0, 0], swing), hip_R: turnAbout([1, 0, 0], -swing), knee_R: turnAbout([1, 0, 0], -swing) };
    }
    const T = JOINTS.map((n) => qNorm(turns[n] ?? ID));
    const hips = [stand[0], stand[1] - (sit ? sit(f) * thigh : 0), stand[2] + (walk ? (walk * f) / (frames - 1) : 0)];
    if (walk) { const leg = stand[1] - rest.pos[JOINTS.indexOf('ankle_L')][1], swing = (20 * Math.PI / 180) * Math.sin((f / 30) * Math.PI * 2); hips[1] -= leg * (1 - Math.cos(swing)); }
    const at = [hips];
    for (let j = 1; j < 17; j++) at.push(add(at[PARENT[j]], qRot(T[PARENT[j]], sub(rest.pos[j], rest.pos[PARENT[j]]))));
    // ankles keep their feet level, as a model's would
    world.push(at);
    root.set(hips, f * 3);
    T.forEach((q, j) => turn.set(q.map((v) => Math.round(v * 32767)), (f * 17 + j) * 4));
  }
  const round = (list) => list.map((p) => p.map((v) => Math.round(v * 1e5) / 1e5));
  const out = { version: 1, fps: 30, frames, joints: [...JOINTS], rest: { pos: round(rest.pos), end: round(rest.end) }, turn: b64(turn), root: b64(root), contacts: Buffer.alloc(frames * 4, 1).toString('base64'), foot_cleanup: true };
  Object.defineProperty(out, 'world', { value: world, enumerable: false });
  return out;
}
