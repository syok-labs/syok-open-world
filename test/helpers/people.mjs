// Synthetic people (and things that are not people) built in code for the tests of imported 3D persons: nothing is downloaded.
// A person is 1.75 m: capsules and boxes, y up, facing +z, left is +x; arms "T", "A" or "down". `glb()` writes it as a self-contained GLB,
// without bones or skinned to a skeleton named the Mixamo, Unreal, VRM or 3D Studio way (or not named at all), with turned bone axes.
import { writeGlb } from '../../src/glbimport.mjs';
import { qMul, qRot, skinWeights } from '../../src/personrig.mjs';
import { qBetween } from '../../src/personbones.mjs';

// ---- shapes ----
export function capsule(a, b, r, around = 16, along = 8, cap = 4) {
  const d = b.map((v, i) => v - a[i]), L = Math.hypot(...d), u = d.map((v) => v / L);
  const t = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let e1 = [u[1] * t[2] - u[2] * t[1], u[2] * t[0] - u[0] * t[2], u[0] * t[1] - u[1] * t[0]];
  const l1 = Math.hypot(...e1); e1 = e1.map((v) => v / l1);
  const e2 = [u[1] * e1[2] - u[2] * e1[1], u[2] * e1[0] - u[0] * e1[2], u[0] * e1[1] - u[1] * e1[0]];
  const rings = [];
  for (let i = 0; i <= cap; i++) { const f = -Math.PI / 2 + (Math.PI / 2) * (i / cap); rings.push([r * Math.sin(f), r * Math.cos(f)]); }
  for (let i = 1; i < along; i++) rings.push([(L * i) / along, r]);
  for (let i = 0; i <= cap; i++) { const f = (Math.PI / 2) * (i / cap); rings.push([L + r * Math.sin(f), r * Math.cos(f)]); }
  const pos = [], idx = [];
  for (const [s, rho] of rings) for (let k = 0; k < around; k++) { const an = (k / around) * Math.PI * 2, c = Math.cos(an) * rho, sn = Math.sin(an) * rho; for (let j = 0; j < 3; j++) pos.push(a[j] + u[j] * s + e1[j] * c + e2[j] * sn); }
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < around; k++) { const p = i * around + k, q = i * around + ((k + 1) % around), p2 = p + around, q2 = q + around; idx.push(p, q, p2, q, q2, p2); }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}
export function box(c, size, div = 4) {
  const pos = [], idx = [];
  for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
    const a1 = (axis + 1) % 3, a2 = (axis + 2) % 3, base = pos.length / 3;
    for (let i = 0; i <= div; i++) for (let j = 0; j <= div; j++) { const q = [0, 0, 0]; q[axis] = (sign * size[axis]) / 2; q[a1] = (i / div - 0.5) * size[a1]; q[a2] = (j / div - 0.5) * size[a2]; pos.push(c[0] + q[0], c[1] + q[1], c[2] + q[2]); }
    for (let i = 0; i < div; i++) for (let j = 0; j < div; j++) { const p = base + i * (div + 1) + j, q = p + 1, p2 = p + div + 1, q2 = p2 + 1; if (sign > 0) idx.push(p, q, p2, q, q2, p2); else idx.push(p, p2, q, q, p2, q2); }
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}
export function merge(list) {
  const positions = new Float32Array(list.reduce((n, g) => n + g.positions.length, 0)), indices = new Uint32Array(list.reduce((n, g) => n + g.indices.length, 0));
  let v = 0, i = 0;
  for (const g of list) { positions.set(g.positions, v * 3); for (const k of g.indices) indices[i++] = k + v; v += g.positions.length / 3; }
  return { positions, indices };
}
/** Where the skeleton of the built person really is, per arm style. */
export function truth(arms = 'T') {
  const j = { hips: [0, 0.9, 0], spine: [0, 1.07, 0], chest: [0, 1.26, 0], neck: [0, 1.5, 0], head: [0, 1.57, 0], headTop: [0, 1.75, 0] };
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    const sh = arms === 'down' ? [0.23 * k, 1.415, 0] : [0.17 * k, 1.415, 0];
    const dir = arms === 'T' ? [k, 0, 0] : arms === 'A' ? [k * Math.SQRT1_2, -Math.SQRT1_2, 0] : [0, -1, 0];
    const at = (d) => sh.map((v, i) => v + dir[i] * d);
    Object.assign(j, { [`shoulder_${s}`]: sh, [`elbow_${s}`]: at(0.3), [`wrist_${s}`]: at(0.56), [`hand_${s}`]: at(0.72),
      [`hip_${s}`]: [0.1 * k, 0.9, 0], [`knee_${s}`]: [0.1 * k, 0.49, 0], [`ankle_${s}`]: [0.1 * k, 0.08, 0], [`toe_${s}`]: [0.1 * k, 0.03, 0.17] });
  }
  return j;
}
/** The rest the asked turns are measured from in the tests: arms hanging, the way the plain stand-in figure stands. */
export function standIn() {
  const t = truth('down'), next = { hips: 'spine', spine: 'chest', chest: 'neck', neck: 'head', head: 'headTop' };
  for (const s of ['L', 'R']) Object.assign(next, { [`shoulder_${s}`]: `elbow_${s}`, [`elbow_${s}`]: `wrist_${s}`, [`wrist_${s}`]: `hand_${s}`, [`hip_${s}`]: `knee_${s}`, [`knee_${s}`]: `ankle_${s}`, [`ankle_${s}`]: `toe_${s}` });
  const names = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulder_L', 'elbow_L', 'wrist_L', 'hip_L', 'knee_L', 'ankle_L', 'shoulder_R', 'elbow_R', 'wrist_R', 'hip_R', 'knee_R', 'ankle_R'];
  return { joints: names.map((name) => ({ name, pos: t[name], end: t[next[name]] })) };
}
/** The mesh of a person. detail 1 is about 5,000 triangles. */
export function person(arms = 'T', detail = 1, { flatFeet = false } = {}) {   // flatFeet: feet that point no way, so the front cannot be told
  const t = truth(arms), A = Math.round(16 * detail), n = (v) => Math.max(1, Math.round(v * detail));
  const parts = [capsule([0, 1.64, 0], [0, 1.66, 0], 0.09, A, 2, n(7)), capsule([0, 1.48, 0], [0, 1.57, 0], 0.045, A, n(3), n(3)),
    box([0, 1.175, 0], [0.3, 0.65, 0.18], n(8))];
  for (const s of ['L', 'R']) {
    const k = s === 'L' ? 1 : -1;
    parts.push(capsule([0.1 * k, 0.07, 0], [0.1 * k, 0.93, 0], 0.07, A, n(30), n(4)), box([0.1 * k, 0.03, flatFeet ? 0 : 0.07], [0.1, 0.06, flatFeet ? 0.1 : 0.24], n(3)));
    const sh = t[`shoulder_${s}`], hand = t[`hand_${s}`], dir = hand.map((v, i) => v - sh[i]), l = Math.hypot(...dir);
    parts.push(capsule(sh, sh.map((v, i) => v + (dir[i] / l) * (l - 0.04)), 0.04, A, n(36), n(3)));
  }
  return merge(parts);
}
/** The whole mesh turned so its front is at yaw `deg`. */
export function turnedBy(mesh, deg) {
  const c = Math.round(Math.cos((deg * Math.PI) / 180)), s = Math.round(Math.sin((deg * Math.PI) / 180)), positions = new Float32Array(mesh.positions.length);
  for (let i = 0; i < positions.length; i += 3) { const [x, y, z] = mesh.positions.subarray(i, i + 3); positions.set([x * c + z * s, y, -x * s + z * c], i); }
  return { positions, indices: mesh.indices };
}

// ---- things that are not people ----
export const THINGS = {
  chair: () => merge([box([0, 0.45, 0], [0.5, 0.06, 0.5]), box([0, 0.75, -0.22], [0.5, 0.55, 0.05]), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => box([0.22 * x, 0.21, 0.22 * z], [0.05, 0.42, 0.05]))]),
  car: () => merge([box([0, 0.65, 0], [1.8, 0.6, 4.2], 8), box([0, 1.2, -0.2], [1.6, 0.5, 2], 8), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => capsule([0.8 * x, 0.33, 1.4 * z], [0.95 * x, 0.33, 1.4 * z], 0.33))]),
  table: () => merge([box([0, 0.74, 0], [1.4, 0.05, 0.8]), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => box([0.65 * x, 0.36, 0.35 * z], [0.07, 0.72, 0.07]))]),
  crate: () => box([0, 0.5, 0], [1, 1, 1], 6),
  tree: () => merge([capsule([0, 0, 0], [0, 1.6, 0], 0.1), capsule([0, 2.1, 0], [0, 2.101, 0], 0.7, 20, 2, 10)]),
  lamp: () => merge([capsule([0, 0, 0], [0, 2.6, 0], 0.05), box([0, 2.7, 0], [0.3, 0.2, 0.3])]),
};

// ---- skeletons ----
const L = (s, o) => o.replace('#', s === 'L' ? 'Left' : 'Right').replace('~', s.toLowerCase());
// [name, parent name, joint of truth() or a point of its own]
function bones(style, t) {
  const out = [], add = (name, parent, at) => out.push({ name, parent, at: typeof at === 'string' ? t[at] : at });
  const mid = (a, b, k) => t[a].map((v, i) => v + (t[b][i] - v) * k);
  if (style === 'mixamo' || style === 'rpm') {
    const p = style === 'mixamo' ? 'mixamorig:' : '', n = (x) => p + x;
    add(n('Hips'), null, 'hips'); add(n('Spine'), n('Hips'), 'spine'); add(n('Spine1'), n('Spine'), mid('spine', 'chest', 0.5)); add(n('Spine2'), n('Spine1'), 'chest');
    add(n('Neck'), n('Spine2'), 'neck'); add(n('Head'), n('Neck'), 'head'); add(n('HeadTop_End'), n('Head'), 'headTop');
    for (const s of ['L', 'R']) {
      const x = (v) => n(L(s, v));
      add(x('#Shoulder'), n('Spine2'), mid('neck', `shoulder_${s}`, 0.35)); add(x('#Arm'), x('#Shoulder'), `shoulder_${s}`); add(x('#ForeArm'), x('#Arm'), `elbow_${s}`); add(x('#Hand'), x('#ForeArm'), `wrist_${s}`); add(x('#HandIndex1'), x('#Hand'), `hand_${s}`);
      add(x('#UpLeg'), n('Hips'), `hip_${s}`); add(x('#Leg'), x('#UpLeg'), `knee_${s}`); add(x('#Foot'), x('#Leg'), `ankle_${s}`); add(x('#ToeBase'), x('#Foot'), `toe_${s}`);
    }
  } else if (style === 'unreal') {
    add('root', null, [0, 0, 0]); add('pelvis', 'root', 'hips'); add('spine_01', 'pelvis', 'spine'); add('spine_02', 'spine_01', mid('spine', 'chest', 0.5)); add('spine_03', 'spine_02', 'chest');
    add('neck_01', 'spine_03', 'neck'); add('head', 'neck_01', 'head');
    for (const s of ['L', 'R']) {
      const x = (v) => L(s, v);
      add(x('clavicle_~'), 'spine_03', mid('neck', `shoulder_${s}`, 0.35)); add(x('upperarm_~'), x('clavicle_~'), `shoulder_${s}`); add(x('upperarm_twist_01_~'), x('upperarm_~'), mid(`shoulder_${s}`, `elbow_${s}`, 0.5));
      add(x('lowerarm_~'), x('upperarm_~'), `elbow_${s}`); add(x('hand_~'), x('lowerarm_~'), `wrist_${s}`); add(x('index_01_~'), x('hand_~'), `hand_${s}`);
      add(x('thigh_~'), 'pelvis', `hip_${s}`); add(x('calf_~'), x('thigh_~'), `knee_${s}`); add(x('foot_~'), x('calf_~'), `ankle_${s}`); add(x('ball_~'), x('foot_~'), `toe_${s}`);
    }
  } else if (style === 'vrm') {
    const c = (x) => `J_Bip_C_${x}`;
    add(c('Hips'), null, 'hips'); add(c('Spine'), c('Hips'), 'spine'); add(c('Chest'), c('Spine'), mid('spine', 'chest', 0.5)); add(c('UpperChest'), c('Chest'), 'chest'); add(c('Neck'), c('UpperChest'), 'neck'); add(c('Head'), c('Neck'), 'head');
    for (const s of ['L', 'R']) {
      const x = (v) => `J_Bip_${s}_${v}`;
      add(x('Shoulder'), c('UpperChest'), mid('neck', `shoulder_${s}`, 0.35)); add(x('UpperArm'), x('Shoulder'), `shoulder_${s}`); add(x('LowerArm'), x('UpperArm'), `elbow_${s}`); add(x('Hand'), x('LowerArm'), `wrist_${s}`);
      add(x('UpperLeg'), c('Hips'), `hip_${s}`); add(x('LowerLeg'), x('UpperLeg'), `knee_${s}`); add(x('Foot'), x('LowerLeg'), `ankle_${s}`); add(x('ToeBase'), x('Foot'), `toe_${s}`);
    }
  } else { // the 17 of 3D Studio's own export
    add('hips', null, 'hips'); add('spine', 'hips', 'spine'); add('chest', 'spine', 'chest'); add('neck', 'chest', 'neck'); add('head', 'neck', 'head');
    for (const s of ['L', 'R']) { add(`shoulder_${s}`, 'chest', `shoulder_${s}`); add(`elbow_${s}`, `shoulder_${s}`, `elbow_${s}`); add(`wrist_${s}`, `elbow_${s}`, `wrist_${s}`); add(`hip_${s}`, 'hips', `hip_${s}`); add(`knee_${s}`, `hip_${s}`, `knee_${s}`); add(`ankle_${s}`, `knee_${s}`, `ankle_${s}`); }
  }
  return out;
}
const inv = (q) => [-q[0], -q[1], -q[2], q[3]];
/** The glTF nodes of a skeleton. turnedAxes: each bone's y points along it, with a roll of its own (no two tools agree). cm: an "Armature" node at 0.01, bones in cm, lying on -90° about x, as Mixamo's files are. */
export function skeleton(style, { arms = 'T', turnedAxes = true, cm = false, yaw = 0, unnamed = false } = {}) {
  const t = truth(arms), list = bones(style === 'unnamed' ? 'mixamo' : style, t);
  const by = new Map(list.map((b, i) => [b.name, i]));
  const turn = [0, Math.sin((yaw * Math.PI) / 360), 0, Math.cos((yaw * Math.PI) / 360)];
  const at = list.map((b) => qRot(turn, b.at));
  const world = list.map((b, i) => {
    if (!turnedAxes) return [0, 0, 0, 1];
    const child = list.findIndex((c) => c.parent === b.name && !/twist/.test(c.name));
    const along = child >= 0 ? at[child].map((v, k) => v - at[i][k]) : [0, 1, 0];
    const roll = (i * 0.73) % (Math.PI * 2);
    return qMul(qBetween([0, 1, 0], along), [0, Math.sin(roll / 2), 0, Math.cos(roll / 2)]);
  });
  const k = cm ? 0.01 : 1, armature = cm ? [-Math.SQRT1_2, 0, 0, Math.SQRT1_2] : [0, 0, 0, 1];
  const nodes = list.map((b, i) => {
    const p = b.parent === null ? -1 : by.get(b.parent), pq = p < 0 ? armature : world[p], pp = p < 0 ? [0, 0, 0] : at[p];
    return { name: style === 'unnamed' || unnamed ? `bone_${i}` : b.name, translation: qRot(inv(pq), at[i].map((v, c) => v - pp[c])).map((v) => v / k), rotation: qMul(inv(pq), world[i]), children: list.map((c, j) => (c.parent === b.name ? j : -1)).filter((j) => j >= 0) };
  });
  const count = nodes.length;
  nodes.push({ name: 'Armature', rotation: armature, scale: [k, k, k], children: [by.get(list[0].name)] });
  // inverse bind matrices, column-major: (T R S)^-1 = S^-1 R^-1 T^-1
  const inverse = list.map((b, i) => {
    const cols = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((e) => qRot(inv(world[i]), e).map((v) => v / k)), move = qRot(inv(world[i]), at[i]).map((v) => -v / k);
    return [...cols[0], 0, ...cols[1], 0, ...cols[2], 0, ...move, 1];
  });
  return { nodes, joints: [...Array(count).keys()], root: count, inverse, at, names: list.map((b) => b.name), list };
}

// ---- writing a GLB ----
export function glb({ arms = 'T', detail = 1, style = null, facing = 0, flatFeet = false, ...options } = {}) {
  const mesh = turnedBy(person(arms, detail, { flatFeet }), facing);
  const chunks = [], views = [], accessors = [];
  let size = 0;
  const put = (array, type, componentType, extra = {}) => {
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    views.push({ buffer: 0, byteOffset: size, byteLength: bytes.length });
    chunks.push([size, bytes]); size += (bytes.length + 3) & ~3;
    accessors.push({ bufferView: views.length - 1, componentType, count: array.length / { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[type], type, ...extra });
    return accessors.length - 1;
  };
  const P = mesh.positions, min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i++) { min[i % 3] = Math.min(min[i % 3], P[i]); max[i % 3] = Math.max(max[i % 3], P[i]); }
  const attributes = { POSITION: put(P, 'VEC3', 5126, { min, max }) };
  const indices = put(mesh.indices, 'SCALAR', 5125);
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'body', mesh: 0 }],
    meshes: [{ primitives: [{ attributes, indices, material: 0 }] }], materials: [{ name: 'skin', pbrMetallicRoughness: { baseColorFactor: [0.75, 0.4, 0.25, 1], metallicFactor: 0, roughnessFactor: 0.8 } }] };
  if (style) {
    const sk = skeleton(style, { arms, yaw: facing, ...options }), t = truth(arms), turn = [0, Math.sin((facing * Math.PI) / 360), 0, Math.cos((facing * Math.PI) / 360)];
    // weights from the true skeleton: each of the 17 joints is the bone the style has there
    const names = ['hips', 'spine', 'chest', 'neck', 'head', 'shoulder_L', 'elbow_L', 'wrist_L', 'hip_L', 'knee_L', 'ankle_L', 'shoulder_R', 'elbow_R', 'wrist_R', 'hip_R', 'knee_R', 'ankle_R'];
    const ends = ['spine', 'chest', 'neck', 'head', 'headTop', 'elbow_L', 'wrist_L', 'hand_L', 'knee_L', 'ankle_L', 'toe_L', 'elbow_R', 'wrist_R', 'hand_R', 'knee_R', 'ankle_R', 'toe_R'];
    const boneAt = names.map((n) => sk.list.findIndex((b) => b.at.every((v, k) => v === t[n][k])));
    if (boneAt.includes(-1)) throw new Error(`the ${style} skeleton has no bone for ${names[boneAt.indexOf(-1)]}`);
    const w = skinWeights({ pos: P, idx: mesh.indices }, { names, pos: names.map((n) => qRot(turn, t[n])), end: ends.map((n) => qRot(turn, t[n])), height: 1.75 });
    attributes.JOINTS_0 = put(Uint8Array.from(w.idx, (j) => boneAt[j]), 'VEC4', 5121);
    attributes.WEIGHTS_0 = put(w.w, 'VEC4', 5126);
    json.nodes = [...sk.nodes, { name: 'body', mesh: 0, skin: 0 }].map((n) => (n.children?.length === 0 ? (({ children, ...rest }) => rest)(n) : n));
    json.skins = [{ joints: sk.joints, inverseBindMatrices: put(new Float32Array(sk.inverse.flat()), 'MAT4', 5126) }];
    json.scenes[0].nodes = [sk.root, json.nodes.length - 1];
  }
  const bin = new Uint8Array(size);
  for (const [at, bytes] of chunks) bin.set(bytes, at);
  Object.assign(json, { accessors, bufferViews: views, buffers: [{ byteLength: size }] });
  return writeGlb(json, bin);
}
/** A thing (not a person) as a GLB. */
export function thingGlb(name) {
  const g = THINGS[name]();
  const bin = new Uint8Array(g.positions.byteLength + g.indices.byteLength);
  bin.set(new Uint8Array(g.positions.buffer)); bin.set(new Uint8Array(g.indices.buffer), g.positions.byteLength);
  return writeGlb({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: g.positions.length / 3, type: 'VEC3', min: [-3, 0, -3], max: [3, 3, 3] }, { bufferView: 1, componentType: 5125, count: g.indices.length, type: 'SCALAR' }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: g.positions.byteLength }, { buffer: 0, byteOffset: g.positions.byteLength, byteLength: g.indices.byteLength }], buffers: [{ byteLength: bin.length }] }, bin);
}
