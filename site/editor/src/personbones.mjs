// An imported 3D person that already HAS a skeleton: which of its bones are our 17 joints, and how to turn its OWN bones into a pose.
// Read by name (Mixamo, Ready Player Me, VRM, Unreal, Blender, 3D Studio's export) or, for unnamed bones, by the human layout of the
// tree. Pure: no three.js, no DOM. Name matching was informed by reading kimodo-qwen-adapter's kimodo_glb.py (Apache-2.0); written anew here.
//
// nodes = a glTF node list: [{ name?, children?: [index], translation?, rotation?, scale?, matrix? }].
// map   = { joint name: node index }. Our "shoulder" is the upper arm's joint and "hip" the thigh's (a collar bone stays at rest).
import { JOINTS, PARENT, qMul, qRot } from './personrig.mjs';

// ------------------------------------------------------------------ small maths
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a); return l > 1e-12 ? a.map((v) => v / l) : [0, 0, 0]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const qInv = (q) => [-q[0], -q[1], -q[2], q[3]];
const qNorm = (q) => { const l = Math.hypot(...q) || 1; return q.map((v) => v / l); };
const qY = (yaw) => [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
/** The smallest turn that takes direction a to direction b. */
export function qBetween(a, b) {
  const u = unit(a), v = unit(b), d = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  if (d > 1 - 1e-12) return [0, 0, 0, 1];
  if (d < -1 + 1e-9) return [...unit(cross(u, Math.abs(u[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), 0];
  return qNorm([...cross(u, v), 1 + d]);
}

// ------------------------------------------------------------------ the tree at rest
function trs(node) {
  if (node.matrix) {
    const m = node.matrix, s = [len([m[0], m[1], m[2]]), len([m[4], m[5], m[6]]), len([m[8], m[9], m[10]])];
    const r = [m[0] / s[0], m[4] / s[1], m[8] / s[2], m[1] / s[0], m[5] / s[1], m[9] / s[2], m[2] / s[0], m[6] / s[1], m[10] / s[2]];
    const t = r[0] + r[4] + r[8];
    let q;
    if (t > 0) { const k = Math.sqrt(t + 1) * 2; q = [(r[7] - r[5]) / k, (r[2] - r[6]) / k, (r[3] - r[1]) / k, k / 4]; }
    else if (r[0] > r[4] && r[0] > r[8]) { const k = Math.sqrt(1 + r[0] - r[4] - r[8]) * 2; q = [k / 4, (r[1] + r[3]) / k, (r[2] + r[6]) / k, (r[7] - r[5]) / k]; }
    else if (r[4] > r[8]) { const k = Math.sqrt(1 + r[4] - r[0] - r[8]) * 2; q = [(r[1] + r[3]) / k, k / 4, (r[5] + r[7]) / k, (r[2] - r[6]) / k]; }
    else { const k = Math.sqrt(1 + r[8] - r[0] - r[4]) * 2; q = [(r[2] + r[6]) / k, (r[5] + r[7]) / k, k / 4, (r[3] - r[1]) / k]; }
    return { t: [m[12], m[13], m[14]], q: qNorm(q), s };
  }
  return { t: node.translation ?? [0, 0, 0], q: node.rotation ?? [0, 0, 0, 1], s: node.scale ?? [1, 1, 1] };
}
function tree(nodes) {
  const parent = new Array(nodes.length).fill(-1);
  nodes.forEach((n, i) => { for (const c of n.children ?? []) if (nodes[c] && c !== i) parent[c] = i; });
  const order = [], seen = new Set();
  const walk = (i) => { if (seen.has(i)) return; seen.add(i); order.push(i); for (const c of nodes[i].children ?? []) if (parent[c] === i) walk(c); };
  nodes.forEach((n, i) => { if (parent[i] < 0) walk(i); });
  const local = nodes.map(trs), q = [], p = [], s = [];
  for (const i of order) {
    const a = parent[i], l = local[i];
    if (a < 0) { q[i] = l.q; p[i] = [...l.t]; s[i] = [...l.s]; continue; }
    q[i] = qNorm(qMul(q[a], l.q));
    p[i] = add(p[a], qRot(q[a], l.t.map((v, k) => v * s[a][k])));
    s[i] = l.s.map((v, k) => v * s[a][k]);
  }
  return { parent, order, local, q, p, s };
}
const under = (t, i, a) => { for (let k = t.parent[i]; k >= 0; k = t.parent[k]) if (k === a) return true; return false; };

// ------------------------------------------------------------------ 1. by name
// { side: 'L' | 'R' | null, base } from a bone's name, whatever the maker's habit.
export function readName(name) {
  let n = String(name ?? '').replace(/^.*[|:]/, '');
  n = n.replace(/^(mixamorig\d*_?|DEF[-_]|ORG[-_]|J_Bip_|Bip0*1[ _]?|CC_Base_)/i, '');
  n = n.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  const words = n.toLowerCase().split(/[\s_.\-]+/).filter(Boolean);
  let side = null;
  const rest = words.filter((w) => {
    if (w === 'left' || (w === 'l' && words.length > 1)) { side = 'L'; return false; }
    if (w === 'right' || (w === 'r' && words.length > 1)) { side = 'R'; return false; }
    return w !== 'c';
  });
  return { side, base: rest.join('').replace(/0+(\d)/g, '$1') };
}
// Best first. The first name found wins, so "leftarm" beats the collar bone "leftshoulder".
const LIMBS = {
  shoulder: ['upperarm', 'uparm', 'arm', 'shoulder'], elbow: ['forearm', 'lowerarm', 'elbow'], wrist: ['hand', 'wrist'],
  hip: ['upperleg', 'upleg', 'thigh', 'hip'], knee: ['lowerleg', 'shin', 'calf', 'knee', 'leg'], ankle: ['foot', 'ankle'],
};
const MIDDLE = { hips: ['hips', 'pelvis', 'hip'], neck: ['neck', 'neck1'], head: ['head'] };
function byName(nodes, t) {
  const read = nodes.map((n) => readName(n.name)), map = {};
  const find = (side, base) => t.order.find((i) => read[i].side === side && read[i].base === base);
  for (const [joint, names] of Object.entries(MIDDLE)) for (const b of names) { const i = find(null, b); if (i !== undefined) { map[joint] = i; break; } }
  for (const side of ['L', 'R']) for (const [joint, names] of Object.entries(LIMBS)) for (const b of names) { const i = find(side, b); if (i !== undefined) { map[`${joint}_${side}`] = i; break; } }
  const back = t.order.filter((i) => !read[i].side && /^(spine\d*|chest|upperchest)$/.test(read[i].base) && (map.hips === undefined || under(t, i, map.hips)) && (map.neck === undefined || !under(t, i, map.neck)));
  if (back.length) { map.spine = back[0]; if (back.length > 1) map.chest = back[back.length - 1]; }
  return map;
}
// VRM files say outright which node is which bone.
function byVrm(extensions) {
  const one = extensions?.VRMC_vrm?.humanoid?.humanBones, old = extensions?.VRM?.humanoid?.humanBones;
  if (!one && !old) return null;
  const at = {};
  if (one) for (const [bone, v] of Object.entries(one)) at[bone] = v?.node;
  else for (const b of old) at[b.bone] = b.node;
  const map = {};
  const put = (j, ...bones) => { for (const b of bones) if (Number.isInteger(at[b])) { map[j] = at[b]; return; } };
  put('hips', 'hips'); put('spine', 'spine'); put('chest', 'upperChest', 'chest'); put('neck', 'neck'); put('head', 'head');
  for (const [side, w] of [['L', 'left'], ['R', 'right']]) {
    put(`shoulder_${side}`, `${w}UpperArm`); put(`elbow_${side}`, `${w}LowerArm`); put(`wrist_${side}`, `${w}Hand`);
    put(`hip_${side}`, `${w}UpperLeg`); put(`knee_${side}`, `${w}LowerLeg`); put(`ankle_${side}`, `${w}Foot`);
  }
  return map;
}

// ------------------------------------------------------------------ 2. by the shape of the tree (unnamed bones)
function byLayout(t, bones) {
  const is = new Set(bones ?? t.order);
  const kids = (i) => t.order.filter((c) => t.parent[c] === i && is.has(c));
  const below = new Map();
  for (const i of [...t.order].reverse()) below.set(i, (below.get(i) ?? 0) + 1), t.parent[i] >= 0 && below.set(t.parent[i], (below.get(t.parent[i]) ?? 0) + below.get(i));
  const P = t.p, ys = [...is].map((i) => P[i][1]), H = Math.max(...ys) - Math.min(...ys);
  if (!(H > 0)) return {};
  const reach = (i, f) => Math.max(f(P[i]), ...kids(i).map((c) => reach(c, f)));
  // from a bone towards its hand or foot: always the child with the most bones under it, and of equals the farthest one (so twist bones are passed by)
  const chain = (i) => {
    const out = [i];
    for (let k = i; out.length < 8;) {
      const c = kids(k);
      if (!c.length) break;
      const from = P[k];
      k = c.reduce((a, b) => (below.get(b) > below.get(a) || (below.get(b) === below.get(a) && len(sub(P[b], from)) > len(sub(P[a], from))) ? b : a));
      out.push(k);
    }
    return out;
  };
  for (const hips of t.order.filter((i) => is.has(i))) {
    const c = kids(hips);
    if (c.length < 3) continue;
    const down = c.filter((k) => -reach(k, (p) => -p[1]) < P[hips][1] - 0.3 * H), up = c.filter((k) => !down.includes(k)).sort((a, b) => reach(b, (p) => p[1]) - reach(a, (p) => p[1]))[0];
    if (down.length < 2 || up === undefined) continue;
    // up the back to where the arms leave it
    const back = [];
    let k = up, arms = null, neck = null;
    for (let n = 0; n < 10 && k !== undefined; n++) {
      back.push(k);
      const q = kids(k);
      if (q.length >= 3) {
        const sideways = (x) => reach(x, (p) => Math.hypot(p[0] - P[k][0], p[2] - P[k][2]));
        const sorted = [...q].sort((a, b) => sideways(b) - sideways(a));
        arms = sorted.slice(0, 2); neck = sorted.slice(2).sort((a, b) => reach(b, (p) => p[1]) - reach(a, (p) => p[1]))[0];
        break;
      }
      k = q[0];
    }
    if (!arms || neck === undefined) continue;
    const legs = down.slice(0, 2).map(chain);
    if (legs.some((l) => l.length < 3)) continue;
    // toes point forward; without them a glTF model faces +z by the format's own rule
    let fz = 0, fx = 0;
    for (const l of legs) if (l[3] !== undefined) { fx += P[l[3]][0] - P[l[2]][0]; fz += P[l[3]][2] - P[l[2]][2]; }
    if (Math.hypot(fx, fz) < 0.02 * H) { fx = 0; fz = 1; }
    const leftness = (i) => { const [x, , z] = sub(P[i], P[hips]); return x * fz - z * fx; };
    const map = { hips, spine: back[0], head: kids(neck).length ? chain(neck)[1] : neck };
    if (back.length > 1) map.chest = back[back.length - 1];
    if (map.head !== neck) map.neck = neck;
    const [l0, l1] = legs.sort((a, b) => leftness(b[1]) - leftness(a[1]));
    for (const [side, l] of [['L', l0], ['R', l1]]) { map[`hip_${side}`] = l[0]; map[`knee_${side}`] = l[1]; map[`ankle_${side}`] = l[2]; }
    const reachLeft = (i) => { const c = chain(i); return leftness(c[Math.min(2, c.length - 1)]); };
    const [a0, a1] = arms.sort((a, b) => reachLeft(b) - reachLeft(a)).map(chain);
    for (const [side, a] of [['L', a0], ['R', a1]]) {
      // a collar bone is shorter than the upper arm that follows it
      const skip = a.length >= 4 && len(sub(P[a[1]], P[a[0]])) < 0.75 * len(sub(P[a[2]], P[a[1]])) ? 1 : 0;
      if (a.length - skip < 2) continue;
      map[`shoulder_${side}`] = a[skip]; map[`elbow_${side}`] = a[skip + 1];
      if (a[skip + 2] !== undefined) map[`wrist_${side}`] = a[skip + 2];
    }
    return map;
  }
  return {};
}

const NEEDED = ['hips', 'shoulder_L', 'elbow_L', 'hip_L', 'knee_L', 'shoulder_R', 'elbow_R', 'hip_R', 'knee_R'];
const ORDERED = [['hips', 'spine'], ['spine', 'chest'], ['chest', 'neck'], ['neck', 'head'], ['hips', 'head'],
  ...['L', 'R'].flatMap((s) => [['hips', `shoulder_${s}`], [`shoulder_${s}`, `elbow_${s}`], [`elbow_${s}`, `wrist_${s}`], ['hips', `hip_${s}`], [`hip_${s}`, `knee_${s}`], [`knee_${s}`, `ankle_${s}`]])];
function missingIn(t, map) {
  for (const [a, b] of ORDERED) if (map[a] !== undefined && map[b] !== undefined && !under(t, map[b], map[a])) delete map[b];
  return JOINTS.filter((j) => map[j] === undefined);
}
const usable = (map) => NEEDED.every((j) => map[j] !== undefined) && (map.spine !== undefined || map.chest !== undefined) && new Set(Object.values(map)).size === Object.keys(map).length;

/** nodes (+ opts.bones: indices of the skin's joints, opts.extensions: the file's own, for VRM) -> { ok, map, missing, how, message }. */
export function mapBones(nodes, opts = {}) {
  const bad = (message, map = {}, missing = [...JOINTS]) => ({ ok: false, map, missing, message });
  if (!Array.isArray(nodes) || !nodes.length) return bad('This model has no bones.');
  const t = tree(nodes);
  let best = null;
  for (const [how, make] of [['vrm', () => byVrm(opts.extensions)], ['names', () => byName(nodes, t)], ['layout', () => byLayout(t, opts.bones)]]) {
    const map = make();
    if (!map) continue;
    const missing = missingIn(t, map);
    if (usable(map)) return { ok: true, map, missing, how, message: missing.length ? `Its own skeleton is used. It has no ${missing.join(', ')}, so those stay still.` : 'Its own skeleton is used.' };
    if (!best || missing.length < best.missing.length) best = { map, missing };
  }
  return bad(`The bones of this model could not be matched to a human body (not found: ${best.missing.join(', ')}).`, best.map, best.missing);
}

// ------------------------------------------------------------------ 3. posing its own bones
/**
 * What poseBones needs about the model at rest. opts: floor = the height of the soles in the model's own units (default the lowest bone),
 * scale = model units per metre (default 1), from = { joints:[{pos,end}] } the rest that bodyRot is relative to (the movement core's
 * restOf(look)); without it bodyRot is relative to this model's own rest.
 */
export function restOfBones(nodes, map, opts = {}) {
  const t = tree(nodes), at = (j) => (map[j] === undefined ? null : t.p[map[j]]);
  const l = sub(at('shoulder_L'), at('shoulder_R')), h = sub(at('hip_L'), at('hip_R')), across = add(l, h);
  const facing = Math.atan2(-across[2], across[0]);   // the yaw of its front: cross(left, up)
  const scale = opts.scale ?? 1, hips = at('hips');
  const floor = opts.floor ?? Math.min(...Object.values(map).map((i) => t.p[i][1]));
  const origin = [hips[0], floor, hips[2]];
  const back = qInv(qY(facing));
  const toCharacter = (p) => qRot(back, sub(p, origin)).map((v) => v / scale);
  // each joint's rest position and the point it reaches to, in the character frame (metres)
  const tip = (j, side) => {
    const i = map[j];
    if (i === undefined) return null;
    const own = `${j.split('_')[0]}_${side}`;
    const next = { [`shoulder_${side}`]: `elbow_${side}`, [`elbow_${side}`]: `wrist_${side}`, [`hip_${side}`]: `knee_${side}`, [`knee_${side}`]: `ankle_${side}` }[own];
    if (next && map[next] !== undefined) return t.p[map[next]];
    const kids = (nodes[i].children ?? []).filter((c) => t.parent[c] === i);
    if (!kids.length) return null;
    const mid = kids.reduce((a, c) => add(a, t.p[c]), [0, 0, 0]).map((v) => v / kids.length);
    return len(sub(mid, t.p[i])) > 1e-9 ? mid : null;
  };
  const joints = JOINTS.map((name, j) => {
    const side = name.endsWith('_L') ? 'L' : name.endsWith('_R') ? 'R' : null, i = map[name];
    const pos = i === undefined ? null : toCharacter(t.p[i]), end = side ? tip(name, side) : null;
    return { name, parent: PARENT[j], pos, end: end ? toCharacter(end) : null };
  });
  return { tree: t, facing, origin, scale, joints, from: opts.from ?? null };
}
const LIMB = /^(shoulder|elbow|wrist|hip|knee)_/;
const quatAt = (rot, j) => (!rot ? [0, 0, 0, 1] : typeof rot[0] === 'number' ? [rot[j * 4], rot[j * 4 + 1], rot[j * 4 + 2], rot[j * 4 + 3]] : rot[j]);
/**
 * The 17 turns in the character frame for a body whose rest is `joints`, when `rot` is relative to the rest `from`: a limb first turns from
 * its own rest direction to the source's, so it ends up pointing where the source's points (3D Studio's rule). Trunk, head and feet are only
 * turned. -> world turns, one per joint.
 */
export function worldTurns(rot, joints, from) {
  const W = [];
  for (let j = 0; j < JOINTS.length; j++) W.push(PARENT[j] < 0 ? quatAt(rot, j) : qNorm(qMul(W[PARENT[j]], quatAt(rot, j))));
  if (!from) return W;
  const A = [];
  for (let j = 0; j < JOINTS.length; j++) {
    const a = joints[j], b = from.joints[j];
    const own = LIMB.test(JOINTS[j]) && a.pos && a.end && b.end ? qBetween(sub(a.end, a.pos), sub(b.end, b.pos)) : null;
    // a hand with no finger bones is carried like its forearm
    A.push(own ?? (/^wrist_/.test(JOINTS[j]) ? A[PARENT[j]] : [0, 0, 0, 1]));
  }
  return W.map((w, j) => qNorm(qMul(w, A[j])));
}
const legLength = (joints, side) => { const [h, k, a] = ['hip', 'knee', 'ankle'].map((n) => joints[JOINTS.indexOf(`${n}_${side}`)]); return a.pos ? len(sub(k.pos, h.pos)) + len(sub(a.pos, k.pos)) : len(sub(k.pos, h.pos)) * 2; };
/** Where the hips go (character frame, metres): `root` as given, or scaled by leg length when it was made for the rest `from`. */
export function hipsFor(joints, from, root) {
  if (!root) return [...joints[0].pos];
  if (!from) return [...root];
  const k = (legLength(joints, 'L') + legLength(joints, 'R')) / (legLength(from.joints, 'L') + legLength(from.joints, 'R'));
  return joints[0].pos.map((v, i) => v + k * (root[i] - from.joints[0].pos[i]));
}
/**
 * bodyRot = 17 local quaternions and root = hips in metres, as bodyAt() gives them. rest = restOfBones(...), or the node list itself.
 * -> { rotations: { node index: local quaternion }, translations: { node index: local position } } for the model's OWN bones; every other
 * node (fingers, twist bones, collar bones) keeps its rest and is not listed.
 */
export function poseBones(map, rest, bodyRot, root) {
  const r = Array.isArray(rest) ? restOfBones(rest, map) : rest, t = r.tree;
  const W = worldTurns(bodyRot, r.joints, r.from);
  const face = qY(r.facing), joint = new Map(Object.entries(map).map(([name, i]) => [i, JOINTS.indexOf(name)]));
  const q = [], p = [], rotations = {}, translations = {};
  const hips = add(r.origin, qRot(face, hipsFor(r.joints, r.from, root).map((v) => v * r.scale)));
  for (const i of t.order) {
    const a = t.parent[i], l = t.local[i], j = joint.get(i);
    const pq = a < 0 ? [0, 0, 0, 1] : q[a], pp = a < 0 ? [0, 0, 0] : p[a], ps = a < 0 ? [1, 1, 1] : t.s[a];
    q[i] = j === undefined ? qNorm(qMul(pq, l.q)) : qNorm(qMul(qMul(qMul(face, W[j]), qInv(face)), t.q[i]));
    p[i] = add(pp, qRot(pq, l.t.map((v, k) => v * ps[k])));
    if (j === undefined) continue;
    rotations[i] = qNorm(qMul(qInv(pq), q[i]));
    if (j === 0) { translations[i] = qRot(qInv(pq), sub(hips, pp)).map((v, k) => v / ps[k]); p[i] = hips; }
  }
  return { rotations, translations };
}
