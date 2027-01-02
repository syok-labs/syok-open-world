// The quick private copy of plain data (src/plaincopy.mjs): what the store hands out after every change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyPlain } from '../src/plaincopy.mjs';
import { TEMPLATE_NAMES, buildTemplate } from '../src/templates.mjs';
import { createStore } from '../src/editor/store.mjs';

test('the same as structuredClone, down to the order of the fields', () => {
  for (const v of [1, 'a', null, true, [], {}, [1, 2, 3], [[1, 2], [3, [4]]], [1, null, 'x'], [null, { a: 1 }], { b: { c: [1, { d: null }] }, a: [0.1, -0] }, JSON.parse('{"__proto__": {"x": 1}, "y": [2]}')]) {
    const c = copyPlain(v);
    assert.deepStrictEqual(c, structuredClone(v)); assert.equal(JSON.stringify(c), JSON.stringify(v));
  }
  assert.equal(copyPlain(JSON.parse('{"__proto__": {"x": 1}}')).x, undefined, 'a field of that name stays a field');
  for (const id of TEMPLATE_NAMES) { const w = buildTemplate(id); assert.equal(JSON.stringify(copyPlain(w)), JSON.stringify(w), id); }
});

test('a copy is private: changing any part of it changes nothing in the original', () => {
  const v = { list: [[1, 2], [3, 4]], flat: [1, 2, 3], deep: { er: { s: 'x' } } }, before = JSON.stringify(v), c = copyPlain(v);
  c.list[0][0] = 9; c.list.push(1); c.flat[1] = 7; c.deep.er.s = 'y'; c.extra = true;
  assert.equal(JSON.stringify(v), before);
  const store = createStore(buildTemplate(TEMPLATE_NAMES[0])), first = JSON.stringify(store.getWorld()), mine = store.getWorld();
  for (const layer of Object.values(mine.layers)) for (const item of layer.items ?? []) { if (item.position) item.position[0] += 5; item.id += 'x'; }
  assert.equal(JSON.stringify(store.getWorld()), first);
});
