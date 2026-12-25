// "Later list" fixes: camera follow after a removal, Auto cut and written actions, imported models in exports and shot checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { autoCutPlan } from '../src/multicam.mjs';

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

// ---- item 5 ----
// A wide camera sees everyone; Ben's own camera is at the side. Ben only has a written action: no line, no movement.
const acting = (rows) => apply(createWorld('a'), [{ op: 'add_cast', id: 'ana', kind: 'person', name: 'Ana', position: [-4, 0, 0] }, { op: 'add_cast', id: 'ben', kind: 'person', name: 'Ben', position: [4, 0, 0] },
  cam('wide', [0, 1.5, 14]), cam('ben-cam', [5.6, 1.4, 0.9], [4, 1.2, 0]), { op: 'set_actions', items: rows }]);

test('Auto cut counts a written action as something happening, and keeps the 2 second hold and the 30 degree rule', () => {
  assert.equal(autoCutPlan(acting([])).length, 1, 'nothing happens: one camera holds');
  const plan = autoCutPlan(acting([{ id: 'act-1', cast: 'ben', start: 4, end: 8, text: 'waves both arms' }]));
  assert.deepEqual(plan.map((c) => c.camera), ['wide', 'ben-cam']);
  assert.equal(plan[1].start, 4);
  assert.match(plan[1].why, /^Ben is busy$/);
  const early = autoCutPlan(acting([{ id: 'act-1', cast: 'ben', start: 0, end: 8, text: 'waves' }]));
  assert.ok(early[1].start >= 2, 'the first camera is held at least 2 s');
  // a second camera within 30 degrees of the first is not cut to
  const close = apply(createWorld('a2'), [{ op: 'add_cast', id: 'ben', kind: 'person', name: 'Ben', position: [0, 0, 0] }, cam('wide', [0, 1.5, 14]), cam('near', [1, 1.5, 6]),
    { op: 'set_actions', items: [{ id: 'act-1', cast: 'ben', start: 3, end: 8, text: 'waves' }] }]);
  assert.equal(autoCutPlan(close).length, 1);
});

