// Duplicate (src/duplicate.mjs): the copy, where it goes, the one Undo step, the keys and the typed sentence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations, checkOperation } from '../src/ops.mjs';
import { planCopy, copyable } from '../src/duplicate.mjs';
import { parseIntents, compileIntents, answer } from '../src/director.mjs';
import { keyAction } from '../src/editor/keys.mjs';

const run = (w, ops) => applyOperations(w, ops, { internal: true });
const find = (w, layer, id) => w.layers[layer].items.find((x) => x.id === id);
const base = () => run(createWorld('t'), [
  { op: 'add_item', layer: 'build', id: 'bench-1', kind: 'bench', position: [0, 0, 0], rotationY: 90 },
  { op: 'add_item', layer: 'build', id: 'house-1', kind: 'house', position: [6, 0, 0] },
  { op: 'set_name', layer: 'build', id: 'house-1', name: 'Red House' },
  { op: 'add_cast', id: 'person-1', kind: 'person', position: [0, 0, 8], name: 'Mei' },
  { op: 'add_cast', id: 'crowd-1', kind: 'crowd', position: [20, 0, 20], count: 5 },
  { op: 'add_effect', id: 'campfire-1', effect: 'campfire', position: [-8, 0, 0] },
  { op: 'add_camera', id: 'camera-1', name: 'Camera 1' },
  { op: 'add_keyframe', camera: 'camera-1', t: 0, position: [0, 2, 12], target: [0, 1, 0] },
]);
const copyOf = (w, layer, id) => { const p = planCopy(w, layer, id); assert.equal(p.error, undefined); return [run(w, [p.op]), p]; };

test('a copy has a new id and name, keeps everything else and leaves the original alone', () => {
  const w = base(), [next, p] = copyOf(w, 'build', 'house-1');
  assert.equal(p.id, 'house-2'); assert.equal(p.name, 'Red House 2');
  const { id: _a, name: _b, position: at, ...was } = find(w, 'build', 'house-1'), { id: _c, name: _d, position: now, ...is } = find(next, 'build', 'house-2');
  assert.deepEqual(is, was); assert.notDeepEqual(now, at);
  assert.deepEqual(find(next, 'build', 'house-1'), find(w, 'build', 'house-1'));
  assert.deepEqual(validateWorld(next), []);
  const [again, q] = copyOf(next, 'build', 'house-2');
  assert.equal(q.id, 'house-3'); assert.equal(q.name, 'Red House 3'); assert.equal(again.layers.build.items.length, 4);
});

test('the copy stands on clear ground: it touches no other thing', () => {
  const w = base(), [next] = copyOf(w, 'build', 'bench-1');
  const b = find(next, 'build', 'bench-2').position;
  assert.ok(Math.hypot(b[0], b[2]) > 1, 'not on top of the original');
  assert.ok(Math.abs(b[0] - 6) > 3 || Math.abs(b[2]) > 3, 'not inside the house');
  // walled in on the right: the copy goes the other way
  const walled = run(createWorld('t'), [
    { op: 'add_item', layer: 'build', id: 'bench-1', kind: 'bench', position: [0, 0, 0] },
    { op: 'add_item', layer: 'build', id: 'house-1', kind: 'house', position: [6, 0, 0] }]);
  assert.ok(planCopy(walled, 'build', 'bench-1').op.position[0] < 0);
});

test('a cast member, a crowd, an effect and a camera can be copied too', () => {
  let w = base();
  for (const [layer, id, newId] of [['cast', 'person-1', 'person-2'], ['cast', 'crowd-1', 'crowd-2'], ['events', 'campfire-1', 'campfire-2'], ['shoot', 'camera-1', 'camera-2']]) {
    const [next, p] = copyOf(w, layer, id);
    assert.equal(p.id, newId); assert.ok(find(next, layer, newId)); w = next;
  }
  assert.equal(find(w, 'cast', 'person-2').name, 'Mei 2');
  assert.equal(find(w, 'cast', 'crowd-2').count, 5);
  const cam = find(w, 'shoot', 'camera-2');
  assert.equal(cam.name, 'Camera 2');
  assert.deepEqual(cam.position, cam.keyframes[0].position);
  assert.notDeepEqual(cam.keyframes[0].position, find(w, 'shoot', 'camera-1').keyframes[0].position);
  assert.deepEqual(validateWorld(w), []);
});

test('the ground, plan lines and unknown ids are not copied, and the operation is internal', () => {
  const w = base();
  assert.equal(copyable('ground', { kind: 'heightgrid', position: [0, 0, 0] }), false);
  assert.equal(copyable('events', { kind: 'route_point', position: [0, 0, 0] }), false);
  assert.match(planCopy(w, 'build', 'nothing').error, /Click an object first/);
  const op = planCopy(w, 'build', 'bench-1').op;
  assert.match(checkOperation(op), /unknown operation/);
  assert.throws(() => run(w, [{ ...op, newId: 'house-1' }]), /exists/);
});

test('Ctrl+D and Cmd+D copy only with something selected', () => {
  for (const mod of [{ ctrlKey: true }, { metaKey: true }]) assert.deepEqual(keyAction({ key: 'd', ...mod }, { hasSelection: true }), { type: 'duplicate' });
  assert.equal(keyAction({ key: 'd', ctrlKey: true }, { hasSelection: false }), null);
  assert.equal(keyAction({ key: 'd', ctrlKey: true }, { hasSelection: true, typing: true }), null);
  assert.equal(keyAction({ key: 'd' }, { hasSelection: true }), null);
});

test('typed sentences copy without a model: by name, by kind, the selected one, and it asks which', () => {
  const w = base();
  const say = (s, ctx = {}, world = w) => compileIntents(world, parseIntents(s, world), ctx);
  for (const s of ['duplicate the bench', 'make a copy of Mei', 'copy the Red House', 'duplicate the campfire', 'clone camera 1', 'duplicate the crowd']) {
    const r = say(s);
    assert.equal(r.ok, true, `${s}: ${r.message}`); assert.equal(r.ops[0].op, 'copy_item'); assert.ok(r.select, s);
  }
  assert.equal(say('duplicate this', { selected: 'bench-1' }).select.id, 'bench-2');
  assert.match(say('duplicate it').message, /Click the thing/);
  assert.match(say('duplicate the dragon').message, /nothing called/);
  const two = say('copy the bench').ops.length && run(w, say('copy the bench').ops);
  const q = say('duplicate the bench', {}, two);
  assert.equal(q.ask.choices.length, 2);
  assert.equal(say('duplicate the bench', {}, two).ok, false);
  const picked = compileIntents(two, answer(parseIntents('duplicate the bench', two), q.ask, 'bench-2'));
  assert.equal(picked.select.id, 'bench-3');
  for (const s of ['copy the map credits', 'copy a picture into a scene', 'duplicate this world', 'copy the link']) assert.notEqual(parseIntents(s, w)?.[0]?.do, 'duplicate', s);
});

test('the name a copy is announced by works in a typed sentence, when there are several of a kind', () => {
  let w = base();
  w = run(w, compileIntents(w, parseIntents('duplicate the bench', w), {}).ops);
  for (const [said, id] of [['duplicate bench 2', 'bench-3'], ['copy Bench 1', 'bench-3']]) {
    const r = compileIntents(w, parseIntents(said, w), {});
    assert.equal(r.ok, true, `${said}: ${r.message}`); assert.equal(r.select.id, id);
  }
});
