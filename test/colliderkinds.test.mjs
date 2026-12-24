import test from 'node:test';
import assert from 'node:assert/strict';
import { localBoxes, blocksWalker, AGENT, MULTI_KINDS, MAX_BOXES_PER_OBJECT, ROOF } from '../src/colliderkinds.mjs';
import { buildKind, KINDS, HIDDEN_KINDS } from '../src/kinds.mjs';
import { measure } from './support/truth.mjs';

const inBox = (b, x, y, z) => x >= b.min[0] && x <= b.max[0] && y >= b.min[1] && y <= b.max[1] && z >= b.min[2] && z <= b.max[2];
const inAny = (boxes, x, y, z) => boxes.some((b) => inBox(b, x, y, z));
const oneBox = (kind, params) => { const ps = buildKind(kind, params).filter((p) => p.size[0] > 0 && p.size[1] > 0 && p.size[2] > 0); return { min: [0, 1, 2].map((k) => Math.min(...ps.map((p) => p.offset[k] - p.size[k] / 2))), max: [0, 1, 2].map((k) => Math.max(...ps.map((p) => p.offset[k] + p.size[k] / 2))) }; };

test('the stated walker numbers', () => {
  assert.deepEqual({ ...AGENT }, { height: 1.8, radius: 0.3, stepUp: 0.5, maxSlopeDegrees: 45 });
  assert.deepEqual([...MULTI_KINDS], ['arch', 'stairs', 'bridge', 'pier', 'gazebo', 'bus_stop', 'swing_set', 'house']);
});

test('every listed kind gives several boxes, within the cap; other kinds give null (one box around the parts)', () => {
  const count = {};
  for (const k of MULTI_KINDS) { const b = localBoxes(k, {}); assert.ok(Array.isArray(b) && b.length >= 2 && b.length <= MAX_BOXES_PER_OBJECT, k); count[k] = b.length; }
  assert.deepEqual(count, { arch: 3, stairs: 8, bridge: 5, pier: 11, gazebo: 9, bus_stop: 7, swing_set: 7, house: 3 });
  for (const k of [...Object.keys(KINDS), ...Object.keys(HIDDEN_KINDS)]) if (!MULTI_KINDS.includes(k)) assert.equal(localBoxes(k, {}), null, k);
  assert.equal(localBoxes('nope', {}), null);
  assert.equal(localBoxes('building', {}).length, 3, 'the alias building is a house');
  assert.equal(localBoxes('stairs', { steps: 30 }).length, 30);
  for (const k of MULTI_KINDS) for (const b of localBoxes(k, {})) assert.ok([0, 1, 2].every((i) => b.max[i] > b.min[i] && b.min[1] >= 0), `${k} box is real and on or above the ground`);
});

test('house: walls box plus a roof peak of exactly two approximate boxes, inside the walls footprint, above head height', () => {
  const [walls, r1, r2] = localBoxes('house', {});
  assert.equal(walls.approximate, undefined); assert.equal(r1.approximate, true); assert.equal(r2.approximate, true);
  assert.deepEqual([walls.min, walls.max], [[-4, 0, -3], [4, 3, 3]]);
  assert.equal(ROOF.lowerScale, 1); assert.equal(ROOF.upperScale, 0.4);
  assert.deepEqual([r1.min[1], r1.max[1], r2.min[1], r2.max[1]], [3, 4, 4, 5], 'two slices of the 2 m roof, on top of the 3 m walls');
  assert.ok(r2.max[0] - r2.min[0] < r1.max[0] - r1.min[0], 'the peak is narrower');
  for (const h of [2, 12]) { const [w, a] = localBoxes('house', { height: h }); assert.ok(a.min[1] >= AGENT.height, 'the roof never blocks a walker'); assert.equal(w.max[1], h); }
});

test('arch: the doorway between the posts is open, the one-box version was solid there', () => {
  const boxes = localBoxes('arch', {}), single = oneBox('arch', {});
  assert.ok(inBox(single, 0, 1, 0), 'the single box filled the doorway');
  for (const y of [0.1, 1, 2, 3.5, 4.5]) assert.equal(inAny(boxes, 0, y, 0), false, `doorway free at y=${y}`);
  for (const x of [-2.5, 2.5]) assert.equal(inAny(boxes, x, 2, 0), true, 'the posts are solid');
  assert.equal(inAny(boxes, 0, 5.5, 0), true, 'the lintel is solid');
  assert.deepEqual(boxes.map((b) => blocksWalker(b, 'arch')), [true, true, false], 'posts block the ground, the lintel is overhead');
});

test('bridge: deck, rails and two end piers; open under the span, deck is above head height', () => {
  const boxes = localBoxes('bridge', {}), single = oneBox('bridge', {});
  assert.ok(inBox(single, 0, 1, 0), 'the single box was solid under the deck');
  assert.equal(inAny(boxes, 0, 1, 0), false); assert.equal(inAny(boxes, 0, 0.1, 1.5), false);
  assert.equal(inAny(boxes, 0, 2.2, 0), true, 'deck'); assert.equal(inAny(boxes, -9.5, 1, 0), true, 'end pier');
  assert.deepEqual(boxes.map((b) => blocksWalker(b, 'bridge')), [false, false, false, true, true], 'only the two piers block the ground (the deck is at 2 m, above the 1.8 m head)');
});

test('stairs: one box per step, rising, never a hole (they are climbed)', () => {
  const b = localBoxes('stairs', {});
  assert.equal(b.length, 8);
  b.forEach((x, i) => { assert.ok(Math.abs(x.max[1] - 0.2 * (i + 1)) < 1e-9); assert.equal(blocksWalker(x, 'stairs'), false); });
  assert.equal(blocksWalker(b[7], 'house'), true, 'the same box on another kind would block');
});

test('pier: deck plus posts; gazebo: floor, columns, roof; bus stop: back, roof, posts, bench; swing set: bar, legs, seats', () => {
  const pier = localBoxes('pier', {});
  assert.equal(pier.length, 11); assert.equal(pier.filter((b) => b.approximate).length, 10, 'ten round posts are approximate');
  assert.equal(blocksWalker(pier[0], 'pier'), true, 'a 1 m deck cannot be walked under');
  const g = localBoxes('gazebo', {});
  assert.deepEqual(g.map((b) => blocksWalker(b, 'gazebo')), [false, true, true, true, true, true, true, false, false], 'the 0.2 m floor is stepped on, six columns block, the roof is overhead');
  const bus = localBoxes('bus_stop', {});
  assert.deepEqual(bus.map((b) => blocksWalker(b, 'bus_stop')), [true, false, true, true, true, true, false], 'back, 2 posts, bench and sign pole block; the roof (2.5 m up) and the sign plate (2.6 m up) do not');
  const sw = localBoxes('swing_set', {});
  assert.equal(sw.length, 7); assert.equal(sw.every((b) => b.max[0] - b.min[0] > 0.05), true, 'the 3 cm chains are left out');
});

test('measured: several boxes fit the real solid better than one box, for every listed kind and three parameter sets', () => {
  const sets = { defaults: {}, small: { width: 3, depth: 3, height: 2, roofHeight: 0.5, radius: 1.5, length: 4, steps: 2, thickness: 0.4, levels: 1 }, large: { width: 12, depth: 9, height: 6, roofHeight: 4, radius: 5, length: 16, steps: 14, thickness: 2 } };
  const minCovered = { arch: 0.99, stairs: 0.99, bridge: 0.99, pier: 0.97, gazebo: 0.55, bus_stop: 0.99, swing_set: 0.7, house: 0.85 };
  for (const k of MULTI_KINDS) for (const [name, ps] of Object.entries(sets)) {
    const m = measure(k, ps, 0.2);
    assert.ok(m.iouMulti > m.iouSingle, `${k}/${name}: several boxes IoU ${m.iouMulti.toFixed(3)} must beat one box ${m.iouSingle.toFixed(3)}`);
    assert.ok(m.covered >= minCovered[k], `${k}/${name}: boxes cover ${m.covered.toFixed(3)} of the real solid, stated minimum ${minCovered[k]}`);
  }
});
