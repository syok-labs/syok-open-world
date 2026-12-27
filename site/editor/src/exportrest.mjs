// What an export takes from the shot besides the shapes: where fallen things come to rest, and how the cameras move. Pure: no DOM, no network.
import { currentMotion, looseItems, poseAt, turnVector } from './motion.mjs';
import { previewDuration } from './editor/shoot-panel.mjs';
import { rigPose } from './camrig.mjs';
import { eulerToQuat } from './glb.mjs';

export const CAMERA_RATE = 15;   // samples a second for a moving camera
const mulQ = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];

// Map "layer/id" -> { turn, move(point) } for every thing that has fallen or been pushed, at the end of its motion. Empty when the world's
// motion is out of date (it is then not played in the page either).
export function restPoses(world) {
  const out = new Map();
  const motion = currentMotion(world, previewDuration(world));
  if (!motion) return out;
  const items = new Map(looseItems(world).map(({ layer, item }) => [`${layer}/${item.id}`, item]));
  for (const track of motion.tracks) {
    const key = `${track.layer}/${track.id}`, item = items.get(key);
    if (!item) continue;
    const end = poseAt(track, motion.rate, 1e9), origin = item.position ?? [0, 0, 0];
    out.set(key, { turn: end.turn, move: (p) => turnVector(end.turn, p.map((v, k) => v - origin[k])).map((v, k) => v + end.position[k]) });
  }
  return out;
}
// GLB parts (ids "layer/itemId#n...") moved to where their things come to rest.
export function partsAtRest(parts, rests) {
  if (!rests.size) return parts;
  return parts.map((part) => {
    const rest = rests.get(String(part.id).split('#')[0]);
    if (!rest) return part;
    const r = part.rotation ?? [0, 0, 0];
    return { ...part, position: rest.move(part.position ?? [0, 0, 0]), rotation: mulQ(rest.turn, r.length === 3 ? eulerToQuat(r) : r) };
  });
}

// The quaternion of a glTF camera (which looks down its own -z, y up) standing at `position` and looking at `target`.
export function lookTurn(position, target) {
  const unit = (v) => { const n = Math.hypot(...v); return n > 1e-9 ? v.map((x) => x / n) : null; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const z = unit(position.map((v, k) => v - target[k])) ?? [0, 0, 1];
  const x = unit(cross([0, 1, 0], z)) ?? [1, 0, 0];   // straight up or down: keep east to the right
  const y = cross(z, x);
  const [m00, m10, m20] = x, [m01, m11, m21] = y, [m02, m12, m22] = z, trace = m00 + m11 + m22;
  if (trace > 0) { const s = 2 * Math.sqrt(trace + 1); return [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
  if (m00 > m11 && m00 > m22) { const s = 2 * Math.sqrt(1 + m00 - m11 - m22); return [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  if (m11 > m22) { const s = 2 * Math.sqrt(1 + m11 - m00 - m22); return [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11); return [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
}
// Every camera of the world as { name, yfov (radians), aspect, near, far, samples: [{ t, position, rotation }] } for sceneToGlb. A camera that
// does not move has one sample; one with several keyframes, or a follow or hand-held rig, is sampled along the whole shot.
export function cameraMoves(world) {
  const seconds = previewDuration(world), out = [];
  for (const c of world.layers?.shoot?.items ?? []) {
    if (c?.kind !== 'camera' || !c.keyframes?.length) continue;
    try {
      const moves = c.keyframes.length > 1 || (c.rig && (c.rig.follow || c.rig.mode === 'handheld'));
      const n = moves ? Math.ceil(seconds * CAMERA_RATE) : 0;
      let prev = null, yfov = 0;
      const samples = Array.from({ length: n + 1 }, (_, i) => {
        const t = n ? (i / n) * seconds : 0, pose = rigPose(c, world, t);
        let q = lookTurn(pose.position, pose.target);
        if (prev && q.reduce((s, v, k) => s + v * prev[k], 0) < 0) q = q.map((v) => -v);
        prev = q; if (!i) yfov = (pose.vfov * Math.PI) / 180;
        return { t, position: pose.position, rotation: q };
      });
      out.push({ name: c.name || c.id, yfov, aspect: c.aspect ?? 16 / 9, near: c.near ?? 0.1, far: c.far ?? 1000, samples });
    } catch { /* a damaged camera is left out, as the page does not draw it either */ }
  }
  return out;
}
