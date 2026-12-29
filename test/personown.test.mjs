// A cast person drawn as the user's own imported 3D model: the field, the operation, every place that lists model files, and feet on the floor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, validateWorld, loadWorld, saveWorld } from '../src/world.mjs';
import { applyOperations, OP_NAMES, AGENT_OPS } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { usedModels, modelItems, personModelItems, applyPlaceModel } from '../src/glbimport.mjs';
import { mayLeave, fabModels } from '../src/leaving.mjs';
import { wantedFiles, buildBundle, readBundle, sha256Bytes } from '../src/worldbundle.mjs';
import { sketchfabCredits } from '../src/sketchfab-refs.mjs';
import { worldToFragment, fragmentToWorld } from '../src/share.mjs';
import { checkWorld } from '../src/worldcheck.mjs';
import { buildCastPlan } from '../src/editor/shoot-panel.mjs';
import { bodyAt } from '../src/acts.mjs';
import { ownFigure } from '../src/ownfigure.mjs';
import { rigPerson, skinWeights } from '../src/personrig.mjs';
import { qMul, qNorm, qRot } from '../src/movements.mjs';
import { JOINTS, PARENT, JOINT, jointedParts, wrapPoints } from '../src/skeleton.mjs';
import { lookFromId } from '../src/look.mjs';
import { pickTool } from '../src/toolpick.mjs';
import { toolById } from '../src/toolbook.mjs';
import { loadAll } from './movements-help.mjs';
import { person, glb } from './helpers/people.mjs';

loadAll();
const HASH = 'c'.repeat(64);
const scene = () => applyOperations(createWorld('w'), [{ op: 'add_cast', id: 'person-1', kind: 'person', name: 'Mei', position: [0, 0, 0] }, { op: 'add_cast', id: 'car-1', kind: 'vehicle', position: [3, 0, 0] }]);
const set = (world, fields, id = 'person-1') => applyOperations(world, [{ op: 'set_person_model', id, ...fields }], { internal: true });
const mei = (w) => w.layers.cast.items.find((c) => c.id === 'person-1');
const worn = (origin) => set(scene(), { model: HASH, name: 'My hero', size: 10, ...(origin ? { origin } : {}) });
const FAB = { from: 'fab', name: 'Old Hero' };
const SKETCHFAB = { from: 'sketchfab', id: 'a1b2c3d4e5f6478899aabbccddeeff00', author: 'Ann Maker', licence: 'by', name: 'Old Hero' };

test('set_person_model: one Undo step, null goes back, never in the typed-words operations, open to outside agents', () => {
  assert.ok(!OP_NAMES.includes('set_person_model') && AGENT_OPS.set_person_model);
  const before = scene(), after = set(before, { model: HASH });
  assert.equal(mei(after).model, HASH);
  assert.equal(mei(after).modelInfo, undefined);
  assert.deepEqual(validateWorld(after), []);
  assert.deepEqual(set(after, { model: null }), before, 'a world without the model is exactly as before');
  assert.equal(mei(loadWorld(saveWorld(after))).model, HASH);
  const store = createStore(before);
  store.apply([{ op: 'set_person_model', id: 'person-1', model: HASH, facing: 90 }], { internal: true });
  assert.deepEqual(mei(store.getWorld()).modelInfo, { name: 'My 3D person', facing: 90 });
  store.undo();
  assert.equal(mei(store.getWorld()).model, undefined);
  assert.throws(() => applyOperations(before, [{ op: 'set_person_model', id: 'person-1', model: HASH }]), 'not an ordinary operation');
  for (const bad of [{ id: 'nobody', model: HASH }, { id: 'car-1', model: HASH }, { id: 'person-1' }, { id: 'person-1', model: 'abc' }, { id: 'person-1', model: HASH, facing: 45 }, { id: 'person-1', model: null, name: 'x' },
    { id: 'person-1', model: HASH, url: 'x' }, { id: 'person-1', model: HASH, origin: { from: 'fab' } }]) assert.throws(() => set(before, bad, bad.id), JSON.stringify(bad));
});

test('what is known about a file is taken from the world, so its Fab mark is not lost', () => {
  const w = scene();
  applyPlaceModel(w, { op: 'place_model', id: 'model-1', model: { hash: HASH, name: 'Old Hero', size: 10, bounds: [1, 1, 1] }, position: [0, 0, 0], origin: FAB }, 0);
  assert.deepEqual(mei(set(w, { model: HASH })).modelInfo, { name: 'Old Hero', size: 10, origin: FAB });
});

test('the list of used models has both things that stand and people; a person without one adds nothing', () => {
  assert.deepEqual(usedModels(scene()), []);
  const w = worn(FAB);
  assert.deepEqual(modelItems(w), []);
  assert.deepEqual(usedModels(w), [{ id: 'person-1', kind: 'model', person: true, model: { hash: HASH, name: 'My hero', size: 10 }, origin: FAB }]);
  assert.deepEqual(personModelItems(set(scene(), { model: HASH })).map((m) => m.model.name), ['3D person of Mei']);
});

test('a person’s Fab model obeys the same ways out as any other', () => {
  const w = worn(FAB);
  assert.deepEqual([...fabModels(w)], [[HASH, 'My hero']]);
  for (const way of ['link', 'room']) assert.deepEqual(mayLeave(way, { world: w, hash: HASH }), { send: false, fab: true, name: 'My hero' });
  for (const way of ['download', 'storage']) assert.equal(mayLeave(way, { world: w, hash: HASH }).send, true);
});

test('a share link names a person’s model and its Fab sentence; the mark survives the link', () => {
  const back = fragmentToWorld(worldToFragment(worn(FAB)));
  assert.equal(mei(back).model, HASH);
  assert.match(back.shareNotice, /a person shows as the simple figure until then/);
  assert.match(back.shareNotice, /Fab models in this world: My hero\. Fab lets you share/);
  assert.equal(mayLeave('room', { world: back, hash: HASH }).send, false);
  assert.ok(!/imported 3D models/.test(fragmentToWorld(worldToFragment(scene())).shareNotice ?? ''));
});

test('a world file asks for the person’s model and carries it', async () => {
  const bytes = glb(), hash = await sha256Bytes(bytes), w = set(scene(), { model: hash, name: 'hero.glb' });
  assert.deepEqual(wantedFiles(w).models, [{ hash, name: 'hero.glb' }]);
  const back = await readBundle(await buildBundle(w, { models: [{ name: 'hero.glb', bytes }] }));
  assert.equal(mei(back.world).model, hash);
  assert.deepEqual(back.models.map((m) => m.hash), [hash]);
});

test('a Sketchfab person is credited', () => {
  assert.equal(sketchfabCredits(worn(SKETCHFAB)).length, 1);
  assert.match(sketchfabCredits(worn(SKETCHFAB))[0], /Ann Maker/);
});

test('Check my world counts a person’s missing model', () => {
  const row = (files) => checkWorld(worn(), { modelFiles: files }).rows.find((r) => r.id === 'models');
  assert.match(row([]).why, /not in this browser for My hero/);
  assert.match(row([HASH]).why, /has its file/);
});

test('the tool book reaches it', () => {
  assert.equal(toolById('person-own-model').effect, 'changes');
  for (const s of ['use my own 3d person', 'use my own character', 'back to the simple figure']) assert.equal(pickTool(s)?.tool.id, 'person-own-model', s);
});

// The body of a test person as the page reads it: its worked-out skeleton, and each point's strongest joint.
const body = (() => {
  const mesh = person('T'), rig = rigPerson([mesh]), w = skinWeights({ pos: mesh.positions, idx: mesh.indices }, { names: rig.joints.map((j) => j.name), pos: rig.joints.map((j) => j.pos), end: rig.joints.map((j) => j.end), height: 1.75 });
  const owner = Uint8Array.from({ length: mesh.positions.length / 3 }, (_, i) => { let best = 0; for (let k = 1; k < 4; k++) if (w.w[i * 4 + k] > w.w[i * 4 + best]) best = k; return w.idx[i * 4 + best]; });
  return ownFigure(rig.joints, [{ positions: mesh.positions, owner }], 'test-body');
})();
function lowestSole(entry, t) {
  const pose = bodyAt(entry, t), rest = body.rig.joints, R = [], P = [];
  for (let j = 0; j < JOINTS.length; j++) {
    const p = PARENT[j];
    if (p < 0) { R.push(pose.rot[0]); P.push(pose.root); continue; }
    R.push(qNorm(qMul(R[p], pose.rot[j])));
    P.push(qRot(R[p], rest[j].pos.map((v, k) => v - rest[p].pos[k])).map((v, k) => v + P[p][k]));
  }
  return Math.min(...['ankle_L', 'ankle_R'].flatMap((n, i) => { const a = JOINTS.indexOf(n); return body.soles[i].map((s) => P[a][1] + qRot(R[a], s)[1]); }));
}

test('an own model standing, sitting, crouching, dancing and walking keeps a foot on the floor, at any height of the look', () => {
  const acts = [{ do: 'stand', at: 0 }, { do: 'sit', at: 2 }, { do: 'crouch', at: 6 }, { do: 'dance', at: 10 }, { do: 'walk', at: 14 }];
  for (const height of [1.2, 1.75, 2]) {
    const w = applyOperations(scene(), [{ op: 'set_look', id: 'person-1', height }, { op: 'act_person', id: 'person-1', acts }, { op: 'set_person_model', id: 'person-1', model: HASH }], { internal: true });
    const entry = { ...buildCastPlan(w)[0], own: body };
    assert.equal(entry.model, HASH);
    for (const t of [0.5, 4, 5, 8, 9, 11, 12, 15, 16.3]) assert.ok(Math.abs(lowestSole(entry, t)) < 0.06, `${height} m at ${t} s: ${lowestSole(entry, t).toFixed(3)}`);
  }
});

test('a sitting figure’s skirt hangs close under the lap, not as a bowl behind and below the hips', () => {
  const look = { ...lookFromId('a'), build: 'average', bottom: 'skirt' }, part = jointedParts(look).find((p) => p.shape === 'wrap');
  const turn = Array.from({ length: 17 }, () => [0, 0, 0, 1]), about = (d) => [Math.sin((d * Math.PI) / 360), 0, 0, Math.cos((d * Math.PI) / 360)];
  for (const side of ['L', 'R']) { turn[JOINT[`hip_${side}`]] = about(-90); turn[JOINT[`knee_${side}`]] = about(90); }
  const points = wrapPoints(part, look, turn, [0, 0.5, 0]);
  let lowest = 9;
  for (let i = 1; i < points.length; i += 3) lowest = Math.min(lowest, points[i]);
  assert.ok(lowest > 0.35, `hips at 0.5 m, lowest cloth ${lowest.toFixed(3)} m (it hung to 0.27 m before)`);
});
