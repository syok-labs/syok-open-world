// The skeleton made for an imported 3D person that has none (src/personrig.mjs), on people built in code (test/helpers/people.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rigPerson, poseJoints, skinPositions, poseQuality, qRot, JOINTS, PARENT } from '../src/personrig.mjs';
import { person, turnedBy, truth, merge, box, THINGS } from './helpers/people.mjs';

const J = (n) => JOINTS.indexOf(n);
const dist = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));
const about = (axis, deg) => { const s = Math.sin((deg * Math.PI) / 360), q = [0, 0, 0, Math.cos((deg * Math.PI) / 360)]; q['xyz'.indexOf(axis)] = s; return q; };
const rot = (turns) => JOINTS.map((n) => turns[n] ?? [0, 0, 0, 1]);
const yaw = (deg, p) => qRot(about('y', deg), p);

test('17 joints, the parents of 3D Studio, and one weight set per mesh that adds up to 1', () => {
  const mesh = person('T'), made = rigPerson([mesh]);
  assert.equal(made.ok, true, made.message);
  assert.deepEqual(made.joints.map((j) => j.name), JOINTS);
  assert.deepEqual(made.joints.map((j) => j.parent), PARENT);
  assert.equal(made.skins.length, 1);
  const w = made.skins[0].weights;
  assert.equal(w.length, (mesh.positions.length / 3) * 4);
  for (let v = 0; v < w.length; v += 4) assert.ok(Math.abs(w[v] + w[v + 1] + w[v + 2] + w[v + 3] - 1) < 1e-5);
  assert.ok(made.skins[0].joints.every((j) => j < 17));
});

test('T-pose, A-pose and arms down, facing any of the four sides: found, faced right, joints near the truth', () => {
  for (const arms of ['T', 'A', 'down']) for (const facing of [0, 90, 180, 270]) {
    const made = rigPerson([turnedBy(person(arms), facing)]), what = `${arms} ${facing}`;
    assert.equal(made.ok, true, `${what}: ${made.message}`);
    assert.equal(made.facing, facing, what);
    assert.equal(made.pose, arms === 'T' ? 'T-pose' : arms === 'A' ? 'A-pose' : 'arms down', what);
    const t = truth(arms);
    // left is the character's left whichever way it faces
    for (const n of ['elbow_L', 'elbow_R', 'knee_L', 'knee_R', 'shoulder_L', 'hips', 'head']) assert.ok(dist(made.joints[J(n)].pos, yaw(facing, t[n])) < 0.06, `${what} ${n} is ${(dist(made.joints[J(n)].pos, yaw(facing, t[n])) * 100).toFixed(1)} cm off`);
  }
});

test('several meshes give the same skeleton as one, and no seam opens between them', () => {
  const whole = person('T'), cut = whole.indices.length / 2;
  const half = (from, to) => { const used = new Map(), positions = [], indices = []; for (const i of whole.indices.subarray(from, to)) { if (!used.has(i)) { used.set(i, used.size); positions.push(...whole.positions.subarray(i * 3, i * 3 + 3)); } indices.push(used.get(i)); } return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) }; };
  const two = [half(0, cut), half(cut, whole.indices.length)], a = rigPerson([whole]), b = rigPerson(two);
  b.joints.forEach((j, i) => assert.ok(dist(j.pos, a.joints[i].pos) < 1e-5 && dist(j.end, a.joints[i].end) < 1e-5, j.name));
  const posed = poseJoints(b.joints, rot({ hip_L: about('x', -45), spine: about('x', 20) }));
  const out = two.map((m, i) => skinPositions(m.positions, b.skins[i], b.joints, posed));
  const at = new Map();
  let gap = 0, shared = 0;
  two.forEach((m, k) => { for (let v = 0; v < m.positions.length / 3; v++) { const key = m.positions.subarray(v * 3, v * 3 + 3).join(), p = [...out[k].subarray(v * 3, v * 3 + 3)]; const was = at.get(key); if (was) { gap = Math.max(gap, dist(was, p)); shared++; } else at.set(key, p); } });
  assert.ok(shared > 10, `${shared}`);
  assert.ok(gap < 1e-5, `seam ${gap}`);
});

test('after posing, elbows and knees are where the asked pose puts them (within 1 cm), and the mesh goes with them', () => {
  const asked = { elbow_L: about('y', -80), shoulder_R: about('z', 45), hip_L: about('x', -60), knee_L: about('x', 70), hip_R: about('x', 20), knee_R: about('x', 30) };
  for (const facing of [0, 90, 180, 270]) {
    const mesh = turnedBy(person('T'), facing), made = rigPerson([mesh]);
    // the same turns, said about the model's own axes
    const turns = rot(Object.fromEntries(Object.entries(asked).map(([n, q]) => [n, [...yaw(facing, q.slice(0, 3)), q[3]]])));
    const posed = poseJoints(made.joints, turns);
    const pos = (n) => made.joints[J(n)].pos, vec = (a, b) => pos(b).map((v, k) => v - pos(a)[k]), plus = (a, b) => a.map((v, k) => v + b[k]);
    const local = (v) => yaw(-facing, v), world = (v) => yaw(facing, v);
    const elbow = plus(pos('shoulder_L'), vec('shoulder_L', 'elbow_L'));   // nothing above it turns
    assert.ok(dist(posed.pos[J('elbow_L')], elbow) < 0.01);
    const wrist = plus(elbow, world(qRot(about('y', -80), local(vec('elbow_L', 'wrist_L')))));
    assert.ok(dist(posed.pos[J('wrist_L')], wrist) < 0.01);
    const knee = plus(pos('hip_L'), world(qRot(about('x', -60), local(vec('hip_L', 'knee_L')))));
    assert.ok(dist(posed.pos[J('knee_L')], knee) < 0.01);
    // the skin around the wrist has really moved with it: the ring of points nearest the joint stays as far from it
    const skinned = skinPositions(mesh.positions, made.skins[0], made.joints, posed);
    let checked = 0;
    for (let v = 0; v < mesh.positions.length / 3; v++) {
      const rest = [...mesh.positions.subarray(v * 3, v * 3 + 3)];
      if (dist(rest, pos('wrist_L')) > 0.06) continue;
      checked++;
      assert.ok(Math.abs(dist([...skinned.subarray(v * 3, v * 3 + 3)], posed.pos[J('wrist_L')]) - dist(rest, pos('wrist_L'))) < 0.012);
    }
    assert.ok(checked > 10);
  }
});

test('the bend test of 3D Studio: single 45° bends flip no triangles to speak of and keep edges between ×0.45 and ×2', () => {
  for (const arms of ['T', 'A', 'down']) {
    const mesh = person(arms), made = rigPerson([mesh]);
    for (const [n, q] of [['elbow_L', about('y', -45)], ['knee_L', about('x', 45)], ['shoulder_R', about('z', 45)], ['shoulder_R', about('z', -45)], ['hip_L', about('x', -45)], ['neck', about('y', 45)]]) {
      const got = poseQuality(mesh.positions, skinPositions(mesh.positions, made.skins[0], made.joints, poseJoints(made.joints, rot({ [n]: q }))), mesh.indices);
      assert.ok(got.flippedFraction < 0.005 && got.maxEdgeStretch < 2 && got.minEdgeRatio > 0.45, `${arms} ${n}: ${JSON.stringify(got)}`);
    }
  }
});

test('the same model gives the same skeleton and weights every time', () => {
  const a = rigPerson([person('A')]), b = rigPerson([person('A')]);
  assert.deepEqual(b.joints, a.joints);
  assert.deepEqual(b.skins, a.skins);
});

test('things that are not people are refused in plain words', () => {
  for (const [name, make] of Object.entries(THINGS)) {
    const got = rigPerson([make()]);
    assert.equal(got.ok, false, `${name} was taken for a person`);
    assert.match(got.message, /^This does not look like a standing character: /, name);
  }
  assert.equal(rigPerson([]).ok, false);
  assert.equal(rigPerson([{ positions: new Float32Array(36).fill(NaN) }]).ok, false);
});

test('feet that point no way: it says what it needs, and takes the answer', () => {
  // the same person with the feet cut off flush with the legs
  const t = person('T'), feet = merge([t]);
  for (let i = 0; i < feet.positions.length; i += 3) if (feet.positions[i + 1] < 0.09) feet.positions[i + 2] = Math.max(-0.07, Math.min(0.07, feet.positions[i + 2]));
  const got = rigPerson([feet]);
  assert.equal(got.ok, false);
  assert.equal(got.needFacing, true);
  assert.match(got.message, /could not tell which way this character faces.*Say which side/);
  const told = rigPerson([feet], { facing: 0 });
  assert.equal(told.ok, true, told.message);
  assert.ok(told.joints[J('elbow_L')].pos[0] > 0);
  assert.equal(rigPerson([feet], { facing: 45 }).ok, false);
});
