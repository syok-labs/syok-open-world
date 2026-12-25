// The Scene Builder seam: what old worlds load as, the camera rig surviving set_camera, the stub operations refused, and a removed person taking their words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, saveWorld, loadWorld, validateWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { addCastOps, removeCastOps, addWaypointOps } from '../src/editor/shoot-panel.mjs';
import { buildScene } from '../src/editor/scene.mjs';

const cue = (id, cast) => ({ id, kind: 'sound_dialogue', cast, text: 'Hello', t: 1 });
const row = (id, cast) => ({ id, kind: 'action_row', label: 'hand_made', position: [0, 0, 0], cast, start: 0, end: 2, text: 'Waves' });
const two = () => {
  let w = createWorld('w');
  for (let i = 0; i < 2; i++) w = applyOperations(w, addCastOps(w, 'person').ops);
  w = applyOperations(w, [{ op: 'set_sound', items: [cue('snd-1', 'person-1'), cue('snd-2', 'person-2'), { id: 'snd-3', kind: 'sound_music', mood: 'calm', start: 0, end: 4 }] }], { internal: true });
  w.layers.events.items.push(row('act-1', 'person-1'), row('act-2', 'person-2'));
  return w;
};
const eventIds = (w) => w.layers.events.items.map((i) => i.id).filter((i) => !i.startsWith('route~')).sort();

test('a world without the new fields saves and loads unchanged', () => {
  const text = saveWorld(createWorld('old'));
  assert.equal(saveWorld(loadWorld(text)), text);
});

for (const [name, ops] of [
  ['the Shoot panel delete', (w) => removeCastOps(w, 'person-1')],
  ['remove_cast', () => [{ op: 'remove_cast', id: 'person-1' }]],
  ['remove_item (the Delete button)', () => [{ op: 'remove_item', layer: 'cast', id: 'person-1' }]],
]) {
  test(`${name} takes that person's spoken lines and action rows, and nobody else's`, () => {
    let w = two();
    w = applyOperations(w, addWaypointOps(w, 'person-1', [1, 1]));
    const after = applyOperations(w, ops(w));
    assert.deepEqual(eventIds(after), ['act-2', 'snd-2', 'snd-3']);
    assert.deepEqual(eventIds(w), ['act-1', 'act-2', 'snd-1', 'snd-2', 'snd-3'], 'the input world is not changed');
    assert.deepEqual(validateWorld(after), []);
  });
}

test('set_camera and add_keyframe keep the camera rig; a bad rig is refused on load', () => {
  let w = applyOperations(createWorld('w'), [{ op: 'add_camera', id: 'cam-1' }]);
  const rig = { follow: 'person-1', mode: 'handheld', shake: 0.3, seed: 7 };
  w.layers.shoot.items[0].rig = rig;
  w = applyOperations(w, [{ op: 'set_camera', id: 'cam-1', focalLength: 50 }]);
  assert.deepEqual(w.layers.shoot.items[0].rig, rig);
  assert.equal(w.layers.shoot.items[0].focalLength, 50);
  w = applyOperations(w, [{ op: 'add_keyframe', camera: 'cam-1', t: 0, position: [1, 2, 3], target: [0, 0, 0] }]);
  assert.deepEqual(w.layers.shoot.items[0].rig, rig);
  assert.deepEqual(loadWorld(saveWorld(w)).layers.shoot.items[0].rig, rig);
  w.layers.shoot.items[0].rig = { shake: 9 };
  assert.match(validateWorld(w).join(), /rig shake/);
});

test('cast role is kept and length checked', () => {
  let w = applyOperations(createWorld('w'), addCastOps(createWorld('w'), 'person').ops);
  w = applyOperations(w, [{ op: 'set_cast', id: 'person-1', role: 'captain' }]);
  assert.equal(w.layers.cast.items[0].role, 'captain');
  assert.throws(() => applyOperations(w, [{ op: 'set_cast', id: 'person-1', role: 'x'.repeat(61) }]), /role/);
});

test('action rows and model items are checked and are not drawn as shapes; the package operations are internal; those not built yet say so', () => {
  const w = createWorld('w');
  w.layers.events.items.push(row('act-1', 'person-1'));
  w.layers.build.items.push({ id: 'm-1', kind: 'model', position: [0, 0, 0], model: { hash: 'a'.repeat(64), name: 'chair.glb', size: 10 } });
  assert.deepEqual(validateWorld(w), []);
  assert.equal(buildScene(w).meshes.length, 0);
  w.layers.events.items[0].end = 0; w.layers.build.items[0].model.hash = 'no';
  assert.equal(validateWorld(w).length, 2);
  for (const op of ['set_actions', 'set_rig', 'place_model']) {
    assert.throws(() => applyOperations(createWorld('w'), [{ op }]), /unknown operation/);
    // updated: set_actions (people package) and set_rig (camera feel package) are built, so a bare one is refused for what it is missing; place_model is still a stub
    assert.throws(() => applyOperations(createWorld('w'), [{ op }], { internal: true }), { set_actions: /needs items/, set_rig: /set_rig needs id/, place_model: /not built yet/ }[op]);
  }
});
