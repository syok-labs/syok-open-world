import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { coverHeight, coverLookup } from '../src/cover.mjs';

const world = (items) => applyOperations(createWorld('t'), items.map(([id, kind, x, z, params]) => ({ op: 'add_item', layer: 'build', id, kind, position: [x, 0, z], ...(params ? { params } : {}) })), { internal: true });
const near = (a, b) => assert.ok(a !== null && Math.abs(a - b) < 0.011, `${a} is not ${b}`);

test('cover: open sky is null; a roof slopes; an awning and a ceiling count', () => {
  const w = world([['h', 'house', 0, 0], ['s', 'shop', 30, 0], ['c', 'ceiling', -30, 0, { width: 6, depth: 4 }]]);
  assert.equal(coverHeight(w, 15, 15), null);
  near(coverHeight(w, 0, 0), 5);                 // the point of the house roof
  assert.ok(coverHeight(w, 3, 0) < 5 && coverHeight(w, 3, 0) >= 3);
  near(coverHeight(w, 30, 5.2), 3);              // under nothing but the shop's awning
  near(coverHeight(w, -30, 1), 0);             // a ceiling counts at the height it was put (here the ground)
});

test('cover: a turned building is asked in its own directions, and a wall or a post shelters nobody', () => {
  const w = applyOperations(world([['b', 'container', 0, 0], ['f', 'wall', 20, 0]]), [{ op: 'rotate_item', layer: 'build', id: 'b', rotationY: 90 }]);
  const at = coverLookup(w);
  near(at(0, 5), 2.6);
  assert.equal(at(5, 0), null);
  assert.equal(at(20, 0), null);
});
