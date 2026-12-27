// What really changed between two worlds (src/worlddiff.mjs): the line the person reads after the AI has worked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { diffWorld, changeLine, MAX_LINE, NOTHING } from '../src/worlddiff.mjs';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';

const add = (id, kind, x = 0, layer = 'build') => ({ op: 'add_item', layer, id, kind, position: [x, 0, 0] });
const base = () => applyOperations(createWorld('w'), [add('b1', 'bench'), add('r1', 'rock', 4), { op: 'add_cast', id: 'p1', kind: 'person', name: 'Mei', position: [0, 0, 2] }]);
const line = (before, ops, opts = { internal: true }) => changeLine(diffWorld(before, applyOperations(before, ops, opts)));

test('equal worlds are "Nothing changed.", whatever order their keys are in', () => {
  const w = base();
  assert.equal(changeLine(diffWorld(w, structuredClone(w))), NOTHING);
  const turned = JSON.parse(JSON.stringify(w)); turned.layers.build.items[0] = Object.fromEntries(Object.entries(turned.layers.build.items[0]).reverse());
  assert.equal(diffWorld(w, turned).same, true);
  assert.equal(NOTHING, 'Nothing changed.');
});
test('operations that leave the world as it was are "Nothing changed."', () => {
  const w = base();
  for (const ops of [
    [{ op: 'move_item', layer: 'build', id: 'b1', position: [0, 0, 0] }],
    [{ op: 'rotate_item', layer: 'build', id: 'b1', rotationY: 360 }],
    [{ op: 'set_sky', hour: 12, weather: 'clear' }],
    [{ op: 'set_params', layer: 'build', id: 'b1', params: {} }],
    [add('tmp', 'tree'), { op: 'remove_item', layer: 'build', id: 'tmp' }],
  ]) assert.equal(line(w, ops), NOTHING, JSON.stringify(ops));
});
test('added, removed, moved and changed things are counted by kind', () => {
  const w = base();
  assert.equal(line(w, [add('t1', 'tree'), add('t2', 'tree', 3), { op: 'move_item', layer: 'build', id: 'b1', position: [1, 0, 1] }]), 'Added 2 trees and moved 1 bench.');
  assert.equal(line(w, [{ op: 'remove_item', layer: 'build', id: 'r1' }]), 'Removed 1 rock.');
  assert.equal(line(w, [{ op: 'rotate_item', layer: 'build', id: 'b1', rotationY: 90 }]), 'Moved 1 bench.');
  assert.equal(line(w, [{ op: 'set_params', layer: 'build', id: 'b1', params: { length: 3 } }]), 'Changed 1 bench.');
  const d = diffWorld(w, applyOperations(w, [add('t1', 'tree')]));
  assert.deepEqual(d.added, [{ noun: 'tree', proper: false, one: false, count: 1 }]);
  assert.equal(d.same, false);
});
test('people and vehicles are called by name, or counted by kind', () => {
  const w = base();
  assert.equal(line(w, [{ op: 'set_cast', id: 'p1', position: [5, 0, 5] }]), 'Moved Mei.');
  assert.equal(line(w, [{ op: 'add_cast', id: 'p2', kind: 'person', position: [1, 0, 1] }, { op: 'add_cast', id: 'p3', kind: 'person', position: [2, 0, 1] }, { op: 'add_cast', id: 'v1', kind: 'vehicle', position: [6, 0, 6] }]), 'Added 2 people and 1 vehicle.');
  assert.equal(line(w, [{ op: 'remove_cast', id: 'p1' }]), 'Removed Mei.');
});
test('cameras and their points, cuts and walking routes', () => {
  const w = base();
  const key = (t, x) => ({ t, position: [x, 2, 8], target: [0, 1, 0] });
  const cam = applyOperations(w, [{ op: 'add_camera', id: 'camera-1', keyframes: [key(0, 0)] }]);
  assert.equal(line(w, [{ op: 'add_camera', id: 'camera-1' }]), 'Added 1 camera.');
  assert.equal(line(cam, [{ op: 'add_keyframe', camera: 'camera-1', ...key(2, 3) }]), 'Added 1 camera point.');
  assert.equal(line(cam, [{ op: 'set_camera', id: 'camera-1', focalLength: 85 }]), 'Changed 1 camera.');
  assert.equal(line(cam, [{ op: 'set_cut_list', cuts: [{ camera: 'camera-1', start: 0, end: 4 }] }]), 'Changed the camera cuts and the shot length.');
  const walked = structuredClone(w);
  walked.layers.events.items.push({ id: 'route~p1~0', kind: 'route_point', label: 'hand_made', position: [0, 0, 0] }, { id: 'route~p1~1', kind: 'route_point', label: 'hand_made', position: [4, 0, 0] });
  assert.equal(changeLine(diffWorld(w, walked)), 'Changed 1 walking route.');
});
test('sky, ground, sound cues, story bible, look and falling motion', () => {
  const w = base();
  assert.equal(line(w, [{ op: 'set_sky', hour: 22 }]), 'Changed the time of day.');
  assert.equal(line(w, [{ op: 'set_sky', weather: 'rain' }]), 'Changed the weather.');
  assert.equal(line(w, [{ op: 'terrain_create', size: 9 }]), 'Added the ground.');
  const flat = applyOperations(w, [{ op: 'terrain_create', size: 9 }]);
  assert.equal(line(flat, [{ op: 'terrain_brush', tool: 'raise', x: 4, z: 4, radius: 3 }]), 'Changed the ground.');
  assert.equal(line(w, [{ op: 'set_sound', items: [{ id: 's1', kind: 'sound_music', mood: 'calm', start: 0, end: 2 }] }]), 'Added 1 music cue.');
  assert.equal(line(w, [{ op: 'set_bible', bible: { characters: [{ id: 'c1', name: 'Mei' }], locations: [], style: '' } }]), 'Changed the story bible.');
  assert.equal(line(w, [{ op: 'set_finish', style: 'plain' }]), 'Changed the look.');
  const moving = { ...w, motion: { rate: 10 } };
  assert.equal(changeLine(diffWorld(w, moving)), 'Changed the falling motion.');
});
test('a part of the world this file does not know is never silently ignored', () => {
  const w = base();
  assert.equal(changeLine(diffWorld(w, { ...w, fireworks: { count: 3 } })), 'Changed the fireworks.');
  const layer = structuredClone(w); layer.layers.build.note_book = 'x';
  assert.equal(changeLine(diffWorld(w, layer)), 'Changed the note book of the build layer.');
  const more = structuredClone(w); more.layers.sea = { label: 'hand_made', items: [{ id: 's', kind: 'sea_serpent' }] };
  assert.match(changeLine(diffWorld(w, more)), /^Added 1 sea serpent and changed the label of the sea layer\.$/);
  const field = structuredClone(w); field.layers.build.items[0].glitter = true;
  assert.equal(changeLine(diffWorld(w, field)), 'Changed 1 bench.');
});
test('the line is one sentence under 160 characters, however much changed, and the same every time', () => {
  const w = createWorld('w');
  const kinds = ['house', 'tower', 'bridge', 'road', 'tree', 'lighthouse', 'pier', 'boat', 'wall', 'fence', 'lamp_post', 'bench', 'car', 'rock', 'tent', 'shop', 'warehouse', 'stairs'];
  const big = applyOperations(w, [...kinds.flatMap((k, i) => [add(`a-${i}`, k), add(`b-${i}`, k, 2)]), { op: 'set_sky', hour: 3, weather: 'snow', amount: 0.5, wind: 1 }]);
  big.name = 'x'; big.extra_one = 1; big.extra_two = 2;
  const said = changeLine(diffWorld(w, big));
  assert.ok(said.length < MAX_LINE, `${said.length}: ${said}`);
  assert.match(said, /^Added .+\.$/);
  assert.equal(changeLine(diffWorld(w, big)), said);
  const long = structuredClone(w); for (let i = 0; i < 5; i++) long[`a_very_long_part_name_number_${i}_${'z'.repeat(60)}`] = 1;
  assert.ok(changeLine(diffWorld(w, long)).length < MAX_LINE);
});
