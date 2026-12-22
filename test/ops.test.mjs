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
