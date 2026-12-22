import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { createSelection } from '../src/editor/selection.mjs';
import { buildScene, SELECTED_COLOUR } from '../src/editor/scene.mjs';

const add = (id, kind = 'building', layer = 'build') => ({ op: 'add_item', layer, id, kind, label: 'generated' });

test('undo/redo round trip restores the exact world', () => {
  const store = createStore(createWorld('t'));
  const w0 = store.getWorld();
  store.apply([add('a'), add('b', 'tree')]);
  const w1 = store.getWorld();
  store.apply([{ op: 'move_item', layer: 'build', id: 'a', position: [1, 2, 3] }]);
  const w2 = store.getWorld();
  assert.notDeepEqual(w1, w2);
  assert.ok(store.undo()); assert.deepEqual(store.getWorld(), w1);
  assert.ok(store.undo()); assert.deepEqual(store.getWorld(), w0);
  assert.equal(store.undo(), false);
  assert.ok(store.redo()); assert.deepEqual(store.getWorld(), w1);
  assert.ok(store.redo()); assert.deepEqual(store.getWorld(), w2);
  assert.equal(store.redo(), false);
});

test('one op batch is one undo step', () => {
  const store = createStore(createWorld('t'));
  store.apply([add('a'), add('b'), add('c')]);
  assert.equal(store.historySize().undo, 1);
  store.undo();
  assert.equal(store.getWorld().layers.build.items.length, 0);
});

test('a new op after undo clears redo', () => {
  const store = createStore(createWorld('t'));
  store.apply([add('a')]);
  store.apply([add('b')]);
  store.undo();
  assert.equal(store.canRedo(), true);
  store.apply([add('c')]);
  assert.equal(store.canRedo(), false);
  assert.equal(store.redo(), false);
  assert.deepEqual(store.getWorld().layers.build.items.map((i) => i.id), ['a', 'c']);
});

test('a refused batch changes nothing and adds no history', () => {
  const store = createStore(createWorld('t'));
  store.apply([add('a')]);
  const before = store.getWorld();
  assert.throws(() => store.apply([add('b'), { op: 'move_item', layer: 'build', id: 'nope', position: [0, 0, 0] }]));
  assert.throws(() => store.apply([]));
  assert.deepEqual(store.getWorld(), before);
  assert.deepEqual(store.historySize(), { undo: 1, redo: 0 });
});

test('store result equals ops.mjs result', () => {
  const ops1 = [add('a'), add('b', 'tree'), { op: 'set_label', layer: 'ground', label: 'captured' }];
  const ops2 = [{ op: 'move_item', layer: 'build', id: 'a', position: [5, 0, 5] }, { op: 'remove_item', layer: 'build', id: 'b' }];
  const base = createWorld('t');
  const store = createStore(base);
  store.apply(ops1); store.apply(ops2);
  assert.deepEqual(store.getWorld(), applyOperations(applyOperations(base, ops1), ops2));
});

test('getWorld returns copies; outside mutation cannot corrupt the store', () => {
  const store = createStore(createWorld('t'));
  store.apply([add('a')]);
  const w = store.getWorld(); w.layers.build.items.length = 0;
  assert.equal(store.getWorld().layers.build.items.length, 1);
});

test('invalid initial world is refused', () => {
  assert.throws(() => createStore({ nope: 1 }));
});

test('subscribers fire on apply, undo and redo', () => {
  const store = createStore(createWorld('t'));
  let n = 0; store.subscribe(() => n++);
  store.apply([add('a')]); store.undo(); store.redo();
  assert.equal(n, 3);
});

test('selection select/clear/reconcile', () => {
  const store = createStore(createWorld('t'));
  const sel = createSelection();
  store.apply([add('a')]);
  sel.select('build', 'a');
  assert.deepEqual(sel.get(), { layer: 'build', id: 'a' });
  assert.ok(sel.isSelected('build', 'a'));
  sel.reconcile(store.getWorld()); assert.ok(sel.get());
  store.undo(); sel.reconcile(store.getWorld());
  assert.equal(sel.get(), null);
  assert.throws(() => sel.select('', 'a'));
  sel.select('build', 'x'); sel.clear(); assert.equal(sel.get(), null);
});

test('scene description is deterministic, JSON-safe and ordered by layer', () => {
  const store = createStore(createWorld('t'));
  store.apply([add('b1'), { op: 'add_item', layer: 'ground', id: 'g1', kind: 'ground', label: 'captured' }, add('t1', 'tree'), { op: 'add_item', layer: 'cast', id: 'x', kind: 'mystery' }]);
  const w = store.getWorld();
  const a = buildScene(w), b = buildScene(structuredClone(w));
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
  assert.deepEqual(a.meshes.map((m) => m.key), ['ground/g1', 'build/b1', 'build/t1', 'cast/x']);
  const m = Object.fromEntries(a.meshes.map((x) => [x.id, x]));
  assert.equal(m.g1.type, 'plane'); assert.equal(m.t1.type, 'cone'); assert.equal(m.x.type, 'box');
  assert.equal(m.g1.colour, '#3a86ff'); assert.equal(m.b1.colour, '#f4a261');
});

test('scene marks the selected mesh and positions follow ops', () => {
  const store = createStore(createWorld('t'));
  store.apply([add('a'), add('b')]);
  store.apply([{ op: 'move_item', layer: 'build', id: 'b', position: [7, 0, -2] }]);
  const s = buildScene(store.getWorld(), { layer: 'build', id: 'b' });
  const b = s.meshes.find((m) => m.id === 'b'), a = s.meshes.find((m) => m.id === 'a');
  assert.deepEqual(b.position, [7, 0, -2]);
  assert.equal(b.selected, true); assert.equal(b.colour, SELECTED_COLOUR);
  assert.equal(a.selected, false); assert.notEqual(a.colour, SELECTED_COLOUR);
});

test('scene does not alias world data', () => {
  const store = createStore(createWorld('t'));
  store.apply([add('a')]);
  const w = store.getWorld(); const s = buildScene(w);
  s.meshes[0].position[0] = 99;
  assert.deepEqual(w.layers.build.items[0].position, [0, 0, 0]);
});

test('pure editor modules import no three.js or DOM', async () => {
  const fs = await import('node:fs');
  for (const f of ['store', 'selection', 'scene']) {
    const src = fs.readFileSync(new URL(`../src/editor/${f}.mjs`, import.meta.url), 'utf8');
    assert.ok(!/from\s+['"]three/.test(src) && !/\bdocument\b|\bwindow\b/.test(src), f);
  }
});
