import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.mjs';
import { applyOperations, checkOperation } from '../src/ops.mjs';

test('valid operations change a copy, never the original', () => {
  const w = createWorld('x');
  const out = applyOperations(w, [
    { op: 'add_item', layer: 'build', id: 'b1', kind: 'building', label: 'generated' },
    { op: 'move_item', layer: 'build', id: 'b1', position: [4, 0, 2] },
    { op: 'set_label', layer: 'ground', label: 'captured' },
  ]);
  assert.equal(w.layers.build.items.length, 0);
  assert.deepEqual(out.layers.build.items[0].position, [4, 0, 2]);
  assert.equal(out.layers.ground.label, 'captured');
});
test('bad operations are refused and nothing is half-applied', () => {
  const w = createWorld('x');
  assert.ok(checkOperation({ op: 'delete_everything' }));
  assert.ok(checkOperation({ op: 'add_item', layer: 'sky', id: 'a', kind: 'k' }));
  assert.ok(checkOperation({ op: 'move_item', layer: 'build', id: 'a', position: [1, 2] }));
  assert.throws(() => applyOperations(w, [{ op: 'add_item', layer: 'build', id: 'a', kind: 'k' }, { op: 'remove_item', layer: 'build', id: 'zzz' }]));
  assert.equal(w.layers.build.items.length, 0);
  assert.throws(() => applyOperations(w, [{ op: 'add_item', layer: 'build', id: 'a', kind: 'k' }, { op: 'add_item', layer: 'build', id: 'a', kind: 'k' }]));
});

import { KINDS, KIND_NAMES, ALIASES } from '../src/kinds.mjs';
const add = (id, kind, extra = {}) => ({ op: 'add_item', layer: 'build', id, kind, ...extra });

test('every one of the kinds is reachable by add_item, with params, and refused when misspelled (strict mode)', () => {
  assert.ok(KIND_NAMES.length >= 30);
  for (const name of KIND_NAMES) {
    const k = KINDS[name];
    const params = Object.fromEntries(k.params.map((s) => [s.name, s.max]));
    const w = applyOperations(createWorld('x'), [add('i', name, { params, rotationY: 90 })], { strictKinds: true });
    assert.deepEqual(w.layers.build.items[0].params, params, name);
    assert.equal(w.layers.build.items[0].rotationY, 90);
    assert.throws(() => applyOperations(createWorld('x'), [add('i', name + 'x')], { strictKinds: true }), /unknown kind/, name);
    assert.throws(() => applyOperations(createWorld('x'), [add('i', name.toUpperCase() + '_')], { strictKinds: true }), /unknown kind/, name);
  }
  for (const a of Object.keys(ALIASES)) applyOperations(createWorld('x'), [add('i', a)], { strictKinds: true });
});
test('params with a misspelled kind are refused even outside strict mode', () => {
  assert.throws(() => applyOperations(createWorld('x'), [add('i', 'hous', { params: { width: 5 } })]), /unknown kind/);
  applyOperations(createWorld('x'), [add('i', 'mystery')]); // legacy free-form kind still accepted by the editor path
});
test('unknown param names and non-numbers are refused; out-of-range numbers are clamped', () => {
  const w0 = createWorld('x');
  assert.throws(() => applyOperations(w0, [add('i', 'tree', { params: { hieght: 5 } })]), /no parameter "hieght"/);
  assert.throws(() => applyOperations(w0, [add('i', 'tree', { params: { height: '5' } })]), /finite number/);
  assert.throws(() => applyOperations(w0, [add('i', 'tree', { params: { height: null } })]), /finite number/);
  assert.throws(() => applyOperations(w0, [add('i', 'tree', { params: [1] })]), /object/);
  assert.throws(() => applyOperations(w0, [add('i', 'tree', { rotationY: 'left' })]), /rotationY/);
  assert.throws(() => applyOperations(w0, [add('i', 'tree', { position: [1, 2] })]), /position/);
  const w = applyOperations(w0, [add('i', 'tree', { params: { height: 1e6, crownRadius: -3 }, rotationY: -90 })]);
  assert.deepEqual(w.layers.build.items[0].params, { height: KINDS.tree.params[0].max, crownRadius: KINDS.tree.params[1].min });
  assert.equal(w.layers.build.items[0].rotationY, 270);
});
test('set_params merges, rotate_item and move_item work, bad ones are refused and nothing is half-applied', () => {
  const w0 = applyOperations(createWorld('x'), [add('h', 'house', { params: { width: 10 } })]);
  const w1 = applyOperations(w0, [{ op: 'set_params', layer: 'build', id: 'h', params: { depth: 9, height: 1e9 } }, { op: 'rotate_item', layer: 'build', id: 'h', rotationY: 450 }]);
  assert.deepEqual(w1.layers.build.items[0].params, { width: 10, depth: 9, height: KINDS.house.params[2].max });
  assert.equal(w1.layers.build.items[0].rotationY, 90);
  assert.deepEqual(w0.layers.build.items[0].params, { width: 10 });
  assert.throws(() => applyOperations(w0, [{ op: 'set_params', layer: 'build', id: 'h', params: { radius: 2 } }]), /no parameter "radius"/);
  assert.throws(() => applyOperations(w0, [{ op: 'set_params', layer: 'build', id: 'zzz', params: { width: 2 } }]), /no item/);
  assert.throws(() => applyOperations(w0, [{ op: 'set_params', layer: 'build', id: 'h' }]), /set_params/);
  assert.throws(() => applyOperations(w0, [{ op: 'rotate_item', layer: 'build', id: 'h', rotationY: NaN }]), /rotationY/);
  assert.throws(() => applyOperations(w0, [{ op: 'rotate_item', layer: 'build', id: 'zzz', rotationY: 1 }]), /no item/);
  const legacy = applyOperations(createWorld('x'), [add('m', 'mystery')]);
  assert.throws(() => applyOperations(legacy, [{ op: 'set_params', layer: 'build', id: 'm', params: { a: 1 } }]), /unknown kind/);
});
test('set_sky stores clamped sky values and refuses bad weather', () => {
  const w = applyOperations(createWorld('x'), [{ op: 'set_sky', hour: 30, weather: 'rain', amount: 2 }]);
  assert.deepEqual(w.sky, { hour: 24, weather: 'rain', amount: 1 });
  assert.equal(applyOperations(w, [{ op: 'set_sky', hour: 6 }]).sky.weather, 'rain');
  assert.throws(() => applyOperations(createWorld('x'), [{ op: 'set_sky', weather: 'hail' }]), /set_sky/);
  assert.throws(() => applyOperations(createWorld('x'), [{ op: 'set_sky' }]), /set_sky/);
});
