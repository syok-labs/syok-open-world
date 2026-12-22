import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, saveWorld, loadWorld, validateWorld, LAYERS } from '../src/world.mjs';

test('a new world has the five layers, each labelled', () => {
  const w = createWorld('t');
  assert.deepEqual(Object.keys(w.layers), LAYERS);
  assert.equal(LAYERS.length, 5);
});
test('save then load returns the same world, and a second save is byte-identical', () => {
  const w = createWorld('Town');
  w.layers.build.items.push({ id: 'a', kind: 'box', label: 'generated', position: [1, 2, 3] });
  w.layers.ground.label = 'map_data';
  w.layers.ground.credit = '© OpenStreetMap contributors. Data under the Open Database Licence (ODbL 1.0)'; // map_data now needs a credit line
  const text = saveWorld(w);
  const back = loadWorld(text);
  assert.deepEqual(back, w);
  assert.equal(saveWorld(back), text);
});
test('invalid worlds are refused', () => {
  const w = createWorld('x'); delete w.layers.cast;
  assert.ok(validateWorld(w).some((e) => e.includes('cast')));
  const w2 = createWorld('x'); w2.layers.ground.label = 'invented';
  assert.throws(() => saveWorld(w2));
  const w3 = createWorld('x'); w3.layers.build.items.push({ id: 'a' }, { id: 'a' });
  assert.ok(validateWorld(w3).some((e) => e.includes('duplicate')));
  assert.throws(() => loadWorld('{"format":"other"}'));
});
