import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCastMember, makeCastMember, generateCrowd, CAST_KINDS, MAX_CROWD } from '../src/cast.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { sampleRoute } from '../src/routes.mjs';

const good = { id: 'a1', kind: 'person', label: 'hand_made', position: [1, 0, 2], heading: 90, scale: 1, name: 'Ana' };
const dist = (a, b) => Math.hypot(a.position[0] - b.position[0], a.position[2] - b.position[2]);

test('a good member validates, for every kind', () => {
  assert.equal(validateCastMember(good), null);
  assert.equal(validateCastMember({ ...good, kind: 'vehicle' }), null);
  assert.equal(validateCastMember({ ...good, kind: 'crowd', count: 60 }), null);
  assert.deepEqual(CAST_KINDS, ['person', 'vehicle', 'crowd']);
});
test('each bad field gives its own plain message', () => {
  const bad = (patch, re) => assert.match(validateCastMember({ ...good, ...patch }), re);
  assert.match(validateCastMember(null), /not an object/);
  bad({ id: '' }, /id/); bad({ id: 5 }, /id/);
  bad({ kind: 'dragon' }, /kind must be/);
  bad({ label: 'fake' }, /label/);
  bad({ position: [1, 2] }, /position/); bad({ position: [1, NaN, 2] }, /position/); bad({ position: [1e9, 0, 0] }, /out of range/); bad({ position: [0, 5000, 0] }, /out of range/);
  bad({ heading: -1 }, /heading/); bad({ heading: 360 }, /heading/); bad({ heading: '90' }, /heading/);
  bad({ scale: 0 }, /scale/); bad({ scale: 11 }, /scale/); bad({ scale: NaN }, /scale/);
  bad({ name: 'x'.repeat(61) }, /name/);
  bad({ count: 3 }, /only for crowd/);
  bad({ kind: 'crowd' }, /crowd count/); bad({ kind: 'crowd', count: 0 }, /crowd count/); bad({ kind: 'crowd', count: 61 }, /crowd count/); bad({ kind: 'crowd', count: 2.5 }, /crowd count/);
});
test('makeCastMember fills defaults, wraps heading and does not change its input', () => {
  const input = { id: 'p', kind: 'person', position: [0, 0, 0], heading: -90 };
  const snap = structuredClone(input);
  const m = makeCastMember(input);
  assert.deepEqual(input, snap);
  assert.equal(m.heading, 270); assert.equal(m.scale, 1); assert.equal(m.label, 'hand_made');
  assert.equal(makeCastMember({ ...input, heading: 720 }).heading, 0);
  assert.throws(() => makeCastMember({ ...input, kind: 'x' }), /kind/);
});
test('cast members fit the world file cast layer', () => {
  const w = createWorld('t');
  w.layers.cast.items.push(good, ...generateCrowd({ count: 5, area: { rect: { minX: 0, minZ: 0, maxX: 20, maxZ: 20 } } }));
  assert.deepEqual(validateWorld(w), []);
});
test('generateCrowd: same seed same crowd, different seed differs, count exact for 1 and 60', () => {
  const area = { rect: { minX: 0, minZ: 0, maxX: 40, maxZ: 40 } };
  const a = generateCrowd({ count: 20, area, seed: 5 }), b = generateCrowd({ count: 20, area, seed: 5 }), c = generateCrowd({ count: 20, area, seed: 6 });
  assert.deepEqual(a, b); assert.notDeepEqual(a, c);
  assert.equal(generateCrowd({ count: 1, area }).length, 1);
  assert.equal(generateCrowd({ count: 60, area, seed: 1 }).length, MAX_CROWD);
});
test('generateCrowd: everyone inside the rectangle, valid, unique ids, never closer than radius', () => {
  const r = { minX: -10, minZ: 5, maxX: 10, maxZ: 25 }, radius = 1.5;
  for (const seed of [0, 1, 2, 99]) {
    const crowd = generateCrowd({ count: 60, area: { rect: r }, seed, radius, idPrefix: 'x' });
    assert.equal(new Set(crowd.map((m) => m.id)).size, 60);
    for (const m of crowd) {
      assert.equal(validateCastMember(m), null);
      assert.ok(m.position[0] >= r.minX && m.position[0] <= r.maxX && m.position[2] >= r.minZ && m.position[2] <= r.maxZ);
    }
    for (let i = 0; i < crowd.length; i++) for (let j = i + 1; j < crowd.length; j++) assert.ok(dist(crowd[i], crowd[j]) >= radius - 0.01, `seed ${seed}: ${i},${j}`); // 0.01: positions are rounded to 1 mm
  }
});
test('generateCrowd along a route: near the line, facing along it, spaced', () => {
  const route = [[0, 0], [30, 0], [30, 30]];
  const crowd = generateCrowd({ count: 25, area: { route, spread: 2 }, seed: 3, radius: 0.8 });
  for (const m of crowd) {
    const [x, , z] = m.position;
    const dLine = Math.min(Math.abs(z), Math.abs(x - 30));
    assert.ok(dLine <= 2.001, `${x},${z} is ${dLine} from the line`);
    assert.ok([90, 0].some((h) => Math.abs(m.heading - h) < 0.01), `heading ${m.heading}`);
  }
  for (let i = 0; i < crowd.length; i++) for (let j = i + 1; j < crowd.length; j++) assert.ok(dist(crowd[i], crowd[j]) >= 0.79);
  assert.equal(sampleRoute(route, 1, 0).heading, 90);
});
test('generateCrowd refuses what it cannot do honestly', () => {
  const area = { rect: { minX: 0, minZ: 0, maxX: 40, maxZ: 40 } };
  assert.throws(() => generateCrowd({ count: 0, area }), /count/);
  assert.throws(() => generateCrowd({ count: 61, area }), /count/);
  assert.throws(() => generateCrowd({ count: 2.5, area }), /count/);
  assert.throws(() => generateCrowd({ count: 5 }), /area/);
  assert.throws(() => generateCrowd({ count: 5, area: { rect: area.rect, route: [[0, 0], [1, 1]] } }), /exactly one/);
  assert.throws(() => generateCrowd({ count: 5, area, radius: 0.01 }), /radius/);
  assert.throws(() => generateCrowd({ count: 5, area, radius: 11 }), /radius/);
  assert.throws(() => generateCrowd({ count: 5, area: { rect: { minX: 0, minZ: 0, maxX: 5000, maxZ: 5000 } } }), /larger/);
  assert.throws(() => generateCrowd({ count: 5, area: { route: [[0, 0]] } }), /route needs/);
  assert.throws(() => generateCrowd({ count: 5, area: { route: [[1, 1], [1, 1]] } }), /zero length/);
  assert.throws(() => generateCrowd({ count: 5, area: { route: [[0, 0], [5, 0]], spread: 99 } }), /spread/);
  // 10 people 3 m apart cannot fit in 2 x 2 m
  assert.throws(() => generateCrowd({ count: 10, area: { rect: { minX: 0, minZ: 0, maxX: 2, maxZ: 2 } }, radius: 3 }), /could not place 10/);
});
