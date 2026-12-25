// "Later list" fixes: camera follow after a removal, Auto cut and written actions, imported models in exports and shot checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';

const apply = (w, ops) => applyOperations(w, ops, { internal: true });
const cam = (id, position, target = [0, 1.2, 0], focalLength = 35, rig) => ({ op: 'add_camera', id, name: id.toUpperCase(), focalLength, keyframes: [{ t: 0, position, target, focalLength }] });

// ---- item 4 ----
const followed = () => apply(createWorld('f'), [{ op: 'add_cast', id: 'ana', kind: 'person', name: 'Ana', position: [0, 0, 0] }, cam('c1', [0, 2, 8]), cam('c2', [3, 2, 8]),
  { op: 'set_rig', id: 'c1', rig: { follow: 'ana' } }, { op: 'set_rig', id: 'c2', rig: { follow: 'ana', mode: 'handheld' } }]);
const rigs = (w) => w.layers.shoot.items.map((c) => c.rig ?? null);

test('removing a followed person stops the cameras following, by every route, and one Undo brings both back', () => {
  for (const op of [{ op: 'remove_cast', id: 'ana' }, { op: 'remove_item', layer: 'cast', id: 'ana' }]) {
    const store = createStore(followed()), before = structuredClone(store.getWorld());
    store.apply([op], { internal: true });
    assert.deepEqual(rigs(store.getWorld()), [null, { mode: 'handheld' }], op.op);
    assert.deepEqual(validateWorld(store.getWorld()), []);
    store.undo();
    assert.deepEqual(store.getWorld(), before, `${op.op}: one Undo restores the person and the follow`);
    assert.equal(store.historySize().undo, 0);
  }
});

