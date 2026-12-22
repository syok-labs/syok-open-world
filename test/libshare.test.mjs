import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { osmCreditLine } from '../src/geo.mjs';
import { createStore } from '../src/editor/store.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import * as S from '../src/share.mjs';
import * as L from '../src/library.mjs';

const NOTICE = '(c) OpenStreetMap contributors, ODbL: the map layer in this link stays under the Open Database Licence';
function mapWorld(name = 'Mapped') {
  const w = createWorld(name);
  w.layers.build.credit = osmCreditLine();
  w.layers.build.items.push({ id: 'map-b-0', kind: 'extrusion', label: 'map_data', position: [0, 0, 0], ring: [[0, 0], [10, 0], [10, 10], [0, 10]], y0: 0, y1: 8 });
  assert.deepEqual(validateWorld(w), []);
  return w;
}
const plain = () => applyOperations(createWorld('Plain'), [{ op: 'add_item', layer: 'build', id: 'house-1', kind: 'house', position: [1, 0, 1] }]);

test('the notice text is fixed', () => { assert.equal(S.MAP_NOTICE, NOTICE); });
test('hasMapData: layer label, item label, or neither', () => {
  assert.equal(S.hasMapData(plain()), false);
  assert.equal(S.hasMapData(mapWorld()), true);
  const w = createWorld('L'); w.layers.ground.label = 'map_data'; w.layers.ground.credit = osmCreditLine();
  assert.equal(S.hasMapData(w), true);
  assert.equal(S.hasMapData(null), false);
});
test('a world with map data carries the notice inside the link, and it comes back out', () => {
  const back = S.fragmentToWorld(S.worldToFragment(mapWorld()));
  assert.equal(back[S.NOTICE_KEY], NOTICE);
  assert.deepEqual(validateWorld(back), []);
});
test('a world without map data gets no notice, and a stale one is dropped', () => {
  assert.equal(S.fragmentToWorld(S.worldToFragment(plain()))[S.NOTICE_KEY], undefined);
  const stale = { ...plain(), [S.NOTICE_KEY]: NOTICE };
  assert.equal(S.fragmentToWorld(S.worldToFragment(stale))[S.NOTICE_KEY], undefined);
});
test('packing never changes the world it was given', () => {
  const w = mapWorld(); const before = JSON.stringify(w);
  S.worldToFragment(w); assert.equal(JSON.stringify(w), before);
});

test('store.replace is one undo step and a bad world changes nothing', () => {
  const st = createStore(plain());
  st.replace(mapWorld('Other'));
  assert.equal(st.getWorld().name, 'Other'); assert.deepEqual(st.historySize(), { undo: 1, redo: 0 });
  assert.throws(() => st.replace({ nope: 1 }), /invalid world/);
  assert.equal(st.getWorld().name, 'Other'); assert.equal(st.historySize().undo, 1);
  assert.equal(st.undo(), true); assert.equal(st.getWorld().name, 'Plain');
  assert.equal(st.redo(), true); assert.equal(st.getWorld().name, 'Other');
});
test('save a version then restore it through the app, and Undo brings the later world back', () => {
  const app = createEditorApp({ adapter: { get: async () => null, put: async () => {} } }); app.openWorld(plain());
  let lib = L.createLibrary();
  const saved = L.saveVersion(lib, app.nlStore().getWorld(), 'First'); lib = saved.library;
  app.nlStore().apply([{ op: 'add_item', layer: 'build', id: 'house-2', kind: 'house', position: [5, 0, 5] }]);
  assert.equal(app.nlStore().getWorld().layers.build.items.length, 2);
  const r = app.restoreWorld(L.restoreVersion(lib, saved.id));
  assert.equal(r.ok, true);
  assert.equal(app.nlStore().getWorld().layers.build.items.length, 1);
  assert.equal(app.canUndo(), true); app.undo();
  assert.equal(app.nlStore().getWorld().layers.build.items.length, 2);
  assert.equal(app.restoreWorld({ bad: true }).ok, false);
});
