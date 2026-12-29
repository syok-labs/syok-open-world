// The bones an imported 3D person already has (src/personbones.mjs): matched to the 17 joints, and posed with their own rest turned right.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { qMul, qRot, JOINTS, PARENT } from '../src/personrig.mjs';
import { mapBones, poseBones, restOfBones, readName } from '../src/personbones.mjs';
import { skeleton, truth, standIn, THINGS } from './helpers/people.mjs';

const J = (n) => JOINTS.indexOf(n);
const sub = (a, b) => a.map((v, k) => v - b[k]), add = (a, b) => a.map((v, k) => v + b[k]), len = (a) => Math.hypot(...a);
const unit = (a) => a.map((v) => v / len(a));
const about = (axis, deg) => { const q = [0, 0, 0, Math.cos((deg * Math.PI) / 360)]; q['xyz'.indexOf(axis)] = Math.sin((deg * Math.PI) / 360); return q; };
const yaw = (deg, p) => qRot(about('y', deg), p);
const STYLES = ['mixamo', 'rpm', 'unreal', 'vrm', 'studio', 'unnamed'];

// where every node of a posed tree is, in the file's own units
function positions(nodes, posed = { rotations: {}, translations: {} }) {
  const parent = new Array(nodes.length).fill(-1);
  nodes.forEach((n, i) => { for (const c of n.children ?? []) parent[c] = i; });
  const done = [];
  const at = (i) => {
    if (done[i]) return done[i];
    const n = nodes[i], q = posed.rotations[i] ?? n.rotation ?? [0, 0, 0, 1], t = posed.translations[i] ?? n.translation ?? [0, 0, 0], s = n.scale ?? [1, 1, 1];
    if (parent[i] < 0) return (done[i] = { p: t, q, s });
    const up = at(parent[i]);
    return (done[i] = { p: add(up.p, qRot(up.q, t.map((v, k) => v * up.s[k]))), q: qMul(up.q, q), s: s.map((v, k) => v * up.s[k]) });
  };
  return nodes.map((_, i) => at(i).p);
}

test('bone names of different makers read the same', () => {
  for (const [name, side, base] of [['mixamorig:LeftForeArm', 'L', 'forearm'], ['mixamorigRightUpLeg', 'R', 'upleg'], ['lowerarm_l', 'L', 'lowerarm'], ['J_Bip_R_UpperArm', 'R', 'upperarm'], ['J_Bip_C_Spine', null, 'spine'], ['spine_01', null, 'spine1'], ['DEF-thigh.L', 'L', 'thigh'], ['upper_arm.R', 'R', 'upperarm'], ['shoulder_L', 'L', 'shoulder']])
    assert.deepEqual(readName(name), { side, base }, name);
});

test('Mixamo, Ready Player Me, Unreal, VRM, 3D Studio and unnamed skeletons: the 17 joints are found', () => {
  for (const style of STYLES) for (const arms of ['T', 'A', 'down']) for (const facing of [0, 90, 180, 270]) {
    const made = skeleton(style, { arms, yaw: facing, cm: style === 'mixamo' }), got = mapBones(made.nodes, { bones: made.joints }), what = `${style} ${arms} ${facing}`;
    assert.equal(got.ok, true, `${what}: ${got.message}`);
    assert.deepEqual(got.missing, [], what);
    // each joint found is the bone that really is there
    const t = truth(arms);
    for (const n of JOINTS.filter((x) => !['spine', 'chest'].includes(x))) assert.ok(len(sub(made.at[got.map[n]], yaw(facing, t[n]))) < 1e-9, `${what}: ${n} -> ${made.names[got.map[n]]}`);
  }
});

test('a VRM file\'s own list of bones is used, whatever the bones are called', () => {
  const made = skeleton('vrm', { unnamed: true });
  const names = skeleton('vrm').names, index = (n) => names.indexOf(n);
  const humanBones = { hips: { node: index('J_Bip_C_Hips') }, spine: { node: index('J_Bip_C_Spine') }, head: { node: index('J_Bip_C_Head') } };
  for (const [s, w] of [['L', 'left'], ['R', 'right']]) for (const [a, b] of [['UpperArm', 'UpperArm'], ['LowerArm', 'LowerArm'], ['Hand', 'Hand'], ['UpperLeg', 'UpperLeg'], ['LowerLeg', 'LowerLeg'], ['Foot', 'Foot']]) humanBones[`${w}${a}`] = { node: index(`J_Bip_${s}_${b}`) };
  const got = mapBones(made.nodes, { extensions: { VRMC_vrm: { humanoid: { humanBones } } } });
  assert.equal(got.how, 'vrm');
  assert.equal(got.map.elbow_R, index('J_Bip_R_LowerArm'));
});

test('skeletons that are not a person\'s are refused in plain words', () => {
  const chain = Array.from({ length: 6 }, (_, i) => ({ name: `link_${i}`, translation: [0, 0.2, 0], children: i < 5 ? [i + 1] : [] }));
  for (const nodes of [chain, [], [{ name: 'crate', mesh: 0 }]]) {
    const got = mapBones(nodes);
    assert.equal(got.ok, false);
    assert.ok(got.message.length > 10 && !/undefined/.test(got.message), got.message);
  }
});

const FROM = standIn();
const POSES = {
  walk: { hip_L: about('x', -30), knee_L: about('x', 10), hip_R: about('x', 25), knee_R: about('x', 45), shoulder_L: about('x', 25), shoulder_R: about('x', -25), elbow_R: about('x', -30) },
  sit: { hips: about('y', 30), spine: about('x', 10), hip_L: about('x', -85), knee_L: about('x', 85), hip_R: about('x', -85), knee_R: about('x', 85), elbow_L: about('x', -70), elbow_R: about('x', -70) },
  arms: { chest: about('z', 15), shoulder_L: about('z', 140), elbow_L: about('z', 30), shoulder_R: about('x', -90), elbow_R: about('y', 60) },
};
// Where each joint should be: the model's own bone lengths, pointed the way the asked pose points them.
function expected(made, map, pose, facing, hips) {
  const turn = [];
  JOINTS.forEach((n, j) => { turn[j] = PARENT[j] < 0 ? pose[n] ?? [0, 0, 0, 1] : qMul(turn[PARENT[j]], pose[n] ?? [0, 0, 0, 1]); });
  const rest = (n) => yaw(-facing, made.at[map[n]]), want = { hips };
  for (const s of ['L', 'R']) {
    const root = (n) => add(hips, qRot(turn[0], sub(rest(n), rest('hips'))));
    // a shoulder rides on the back: hips, then spine, then chest turn it
    const chest = add(add(hips, qRot(turn[0], sub(rest('spine'), rest('hips')))), qRot(turn[J('spine')], sub(rest('chest'), rest('spine'))));
    want[`shoulder_${s}`] = add(chest, qRot(turn[J('chest')], sub(rest(`shoulder_${s}`), rest('chest'))));
    want[`hip_${s}`] = root(`hip_${s}`);
    for (const [a, b] of [[`shoulder_${s}`, `elbow_${s}`], [`elbow_${s}`, `wrist_${s}`], [`hip_${s}`, `knee_${s}`], [`knee_${s}`, `ankle_${s}`]]) {
      const along = unit(sub(FROM.joints[J(b)].pos, FROM.joints[J(a)].pos));
      want[b] = add(want[a], qRot(turn[J(a)], along).map((v) => v * len(sub(rest(b), rest(a)))));
    }
  }
  return want;
}

test('its own bones take the asked pose: elbows and knees within 1 cm, whatever its rest, bone axes, units and front', () => {
  let worst = 0;
  for (const style of STYLES) for (const arms of ['T', 'A', 'down']) for (const facing of [0, 90, 180, 270]) {
    const cm = style === 'mixamo', made = skeleton(style, { arms, yaw: facing, cm }), { map } = mapBones(made.nodes, { bones: made.joints });
    const rest = restOfBones(made.nodes, map, { floor: 0, from: FROM });
    for (const [name, pose] of Object.entries(POSES)) {
      const hips = [0, 0.75, 0.1], got = poseBones(map, rest, JOINTS.map((n) => pose[n] ?? [0, 0, 0, 1]), hips);
      const now = positions(made.nodes, got).map((p) => yaw(-facing, p));
      // the movement was made for the stand-in's legs (0.82 m); this body's are as long, so the hips go where asked
      const want = expected(made, map, pose, facing, hips);
      for (const [n, p] of Object.entries(want)) {
        const off = len(sub(now[map[n]], p));
        worst = Math.max(worst, off);
        assert.ok(off < 0.01, `${style} ${arms} ${facing} ${name}: ${n} is ${(off * 100).toFixed(1)} cm off`);
      }
    }
  }
  assert.ok(worst < 0.001, `worst ${worst}`);
});

test('fingers, twist bones and collar bones keep their rest; nothing asked leaves it standing as it was', () => {
  const made = skeleton('unreal'), { map } = mapBones(made.nodes, { bones: made.joints });
  const got = poseBones(map, made.nodes, JOINTS.map(() => [0, 0, 0, 1]));
  const moved = Object.keys(got.rotations).map(Number);
  assert.deepEqual(moved.sort((a, b) => a - b), Object.values(map).sort((a, b) => a - b));
  for (const n of ['index_01_l', 'clavicle_l', 'upperarm_twist_01_l', 'ball_r']) assert.ok(!moved.includes(made.names.indexOf(n)), n);
  const before = positions(made.nodes), after = positions(made.nodes, got);
  before.forEach((p, i) => assert.ok(len(sub(p, after[i])) < 1e-6));
});

test('a movement without its own rest turns the bones from their own rest, and works from the node list alone', () => {
  const made = skeleton('mixamo', { cm: true }), { map } = mapBones(made.nodes);
  const got = poseBones(map, made.nodes, JOINTS.map((n) => (n === 'elbow_L' ? about('y', -90) : [0, 0, 0, 1])));
  const now = positions(made.nodes, got), t = truth('T');
  assert.ok(len(sub(now[map.wrist_L], add(t.elbow_L, [0, 0, 0.26]))) < 1e-6);
});

test('things with no skeleton are not mistaken for one', () => {
  assert.equal(mapBones(Object.keys(THINGS).map((name) => ({ name, mesh: 0 }))).ok, false);
});
