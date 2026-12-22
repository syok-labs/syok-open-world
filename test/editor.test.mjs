import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { createSelection } from '../src/editor/selection.mjs';
import { buildScene, sceneToGlbParts, SELECTED_COLOUR, LABEL_COLOURS } from '../src/editor/scene.mjs';
import { buildKind } from '../src/kinds.mjs';
import { TEMPLATE_NAMES, buildTemplate } from '../src/templates.mjs';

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
  // one mesh per part of the item's kind, in layer order, items in world order
  const keys = a.meshes.map((m) => m.key);
  assert.equal(keys[0], 'ground/g1#0');
  assert.deepEqual([...new Set(a.meshes.map((m) => `${m.layer}/${m.id}`))], ['ground/g1', 'build/b1', 'build/t1', 'cast/x']);
  assert.equal(new Set(keys).size, keys.length, 'keys are unique');
  const of = (id) => a.meshes.filter((m) => m.id === id);
  assert.equal(of('b1').length, buildKind('building').length);          // "building" is an alias of house
  assert.equal(of('t1').length, buildKind('tree').length);
  assert.deepEqual(of('b1').map((m) => m.type), buildKind('house').map((p) => p.shape));
  assert.deepEqual(of('t1').map((m) => m.colour), buildKind('tree').map((p) => p.colour));
  // items whose kind is not a parametric kind still draw something, coloured by label
  assert.equal(of('g1').length, 1); assert.equal(of('g1')[0].type, 'plane'); assert.equal(of('g1')[0].colour, LABEL_COLOURS.captured);
  assert.equal(of('x').length, 1); assert.equal(of('x')[0].type, 'box'); assert.equal(of('x')[0].colour, LABEL_COLOURS.hand_made);
});

test('mesh list follows kind parts, item position, rotationY and params', () => {
  const world = createWorld('t');
  world.layers.build.items.push({ id: 'h', kind: 'house', label: 'generated', position: [10, 1, 20], params: { width: 12, depth: 5 } });
  const parts = buildKind('house', { width: 12, depth: 5 });
  const m = buildScene(world).meshes;
  assert.equal(m.length, parts.length);
  parts.forEach((p, i) => {
    assert.deepEqual(m[i].size, p.size);
    assert.deepEqual(m[i].position, [10 + p.offset[0], 1 + p.offset[1], 20 + p.offset[2]].map((v) => Math.round(v * 1e6) / 1e6));
    assert.deepEqual(m[i].rotation, [0, 0, 0]);
  });
  assert.equal(m[0].size[0], 12); assert.equal(m[0].size[2], 5);
  // out-of-range params are clamped exactly as kinds.mjs does
  world.layers.build.items[0].params = { width: 9999 };
  assert.equal(buildScene(world).meshes[0].size[0], 30);
  // rotating 90 degrees turns offsets about Y (three.js convention: +x goes to -z)
  world.layers.build.items[0].params = { width: 8, depth: 6 };
  world.layers.build.items[0].position = [0, 0, 0]; world.layers.build.items[0].rotationY = 90;
  const rot = buildScene(world).meshes, flat = buildKind('house', { width: 8, depth: 6 });
  rot.forEach((q, i) => {
    const [x, y, z] = flat[i].offset;
    assert.ok(Math.abs(q.position[0] - z) < 1e-5 && Math.abs(q.position[1] - y) < 1e-5 && Math.abs(q.position[2] + x) < 1e-5, `part ${i}`);
    assert.deepEqual(q.rotation, [0, 90, 0]);
  });
  // junk rotation or position is ignored, never NaN
  world.layers.build.items[0].rotationY = 'x'; world.layers.build.items[0].position = [1, 2];
  for (const q of buildScene(world).meshes) assert.ok(q.position.every(Number.isFinite) && q.rotation[1] === 0);
});

test('every template builds a deterministic, JSON-safe, finite scene of more than its item count', () => {
  for (const name of TEMPLATE_NAMES) {
    const w = buildTemplate(name), s = buildScene(w), s2 = buildScene(structuredClone(w));
    assert.equal(JSON.stringify(s), JSON.stringify(s2), name);
    const items = Object.values(w.layers).reduce((n, l) => n + l.items.length, 0);
    assert.ok(s.meshes.length > items, `${name}: ${s.meshes.length} meshes for ${items} items`);
    for (const m of s.meshes) assert.ok([...m.position, ...m.size, ...m.rotation].every(Number.isFinite) && /^#[0-9a-f]{6}$/i.test(m.colour), `${name} ${m.key}`);
  }
});

test('glb parts mirror the scene mesh for mesh', () => {
  const s = buildScene(buildTemplate('village'));
  const parts = sceneToGlbParts(s);
  assert.equal(parts.length, s.meshes.length);
  parts.forEach((p, i) => { assert.equal(p.id, s.meshes[i].key); assert.equal(p.kind, s.meshes[i].type); assert.deepEqual(p.position, s.meshes[i].position); assert.equal(p.color, s.meshes[i].colour); });
});

test('scene marks the selected mesh and positions follow ops', () => {
  const store = createStore(createWorld('t'));
  store.apply([add('a'), add('b')]);
  store.apply([{ op: 'move_item', layer: 'build', id: 'b', position: [7, 0, -2] }]);
  const s = buildScene(store.getWorld(), { layer: 'build', id: 'b' });
  const b = s.meshes.find((m) => m.id === 'b'), a = s.meshes.find((m) => m.id === 'a');
  assert.equal(b.position[0], 7 + buildKind('building')[0].offset[0]); assert.equal(b.position[2], -2 + buildKind('building')[0].offset[2]);
  assert.equal(b.selected, true); assert.equal(b.colour, SELECTED_COLOUR);
  assert.equal(a.selected, false); assert.notEqual(a.colour, SELECTED_COLOUR);
  assert.ok(s.meshes.filter((x) => x.id === 'b').every((x) => x.selected && x.colour === SELECTED_COLOUR), 'every part of the selected item is marked');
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
  for (const f of ['store', 'selection', 'scene', 'app']) {
    const src = fs.readFileSync(new URL(`../src/editor/${f}.mjs`, import.meta.url), 'utf8');
    assert.ok(!/from\s+['"]three/.test(src) && !/\bdocument\b|\bwindow\b/.test(src), f);
  }
});
