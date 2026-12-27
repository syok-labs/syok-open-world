// The read-only history View replay draws from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/editor/store.mjs';
import { createWorld } from '../src/world.mjs';

test('history holds every step still on the undo list, oldest first, and reading it changes nothing', () => {
  const store = createStore(createWorld('t'));
  assert.equal(store.history().length, 1);
  for (const id of ['a', 'b']) store.apply([{ op: 'add_item', layer: 'build', id, kind: 'bench', position: [0, 0, 0] }]);
  const h = store.history();
  assert.deepEqual([0, 1, 2].map((i) => h.at(i).layers.build.items.length), [0, 1, 2]);
  h.at(2).layers.build.items.length = 0;
  assert.equal(store.getWorld().layers.build.items.length, 2);
  assert.deepEqual(store.historySize(), { undo: 2, redo: 0 });
  store.undo();
  assert.equal(store.history().length, 2);
});
