import test from 'node:test';
import assert from 'node:assert/strict';
import { normalAt, slopeDegrees, shadeOf, heightColour, STOPS, reliefStats, reliefColours, contourStep, contourSegments, reliefKeyText, metres } from '../src/relief.mjs';
import { createTerrain } from '../src/terrain.mjs';

// a 3 x 3 grid from a height rule, 2 m between points
const grid = (f) => ({ size: 3, cell: 2, heights: [0, 1, 2].flatMap((j) => [0, 1, 2].map((i) => f(i * 2, j * 2))) });
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

test('slope: flat ground is 0 degrees, a rise of one metre a metre is 45, edges included', () => {
  const flat = grid(() => 3), ramp = grid((x) => x);
  for (const [i, j] of [[0, 0], [1, 1], [2, 2]]) {
    near(slopeDegrees(normalAt(3, 2, flat.heights, i, j)), 0);
    near(slopeDegrees(normalAt(3, 2, ramp.heights, i, j)), 45);
  }
});

test('shading: the light comes from the north-west', () => {
  const facing = (f) => shadeOf(normalAt(3, 2, grid(f).heights, 1, 1));
  const flat = facing(() => 0);
  const northWest = facing((x, z) => (x + z) / 2), southEast = facing((x, z) => -(x + z) / 2);   // ground rising away from the side it faces
  assert.ok(northWest > flat && flat > southEast, `${northWest} ${flat} ${southEast}`);
  assert.ok(facing((x) => x / 2) > facing((x) => -x / 2), 'a west face is lit, an east face is not');
  assert.ok(facing((x, z) => z / 2) > facing((x, z) => -z / 2), 'a north face is lit, a south face is not');
});

test('colour: soft height colours run from the first to the last stop, and higher ground gets a higher colour', () => {
  assert.deepEqual(heightColour(0), [...STOPS[0]]);
  heightColour(1).forEach((v, c) => near(v, STOPS.at(-1)[c]));
  assert.deepEqual(heightColour(-4), heightColour(0));
  assert.deepEqual(heightColour(NaN), heightColour(0));
  const g = grid((x) => x), c = reliefColours(g);
  assert.equal(c.length, 27);
  assert.ok(c.every((v) => v >= 0 && v <= 1));
  assert.notDeepEqual([...c.slice(0, 3)], [...c.slice(6, 9)]);
});

test('contour step: a round step that gives at most ten lines', () => {
  for (const [range, step] of [[0, 0], [0.01, 0], [0.8, 0.1], [4, 0.5], [10, 1], [11, 2], [47, 5], [180, 20], [900, 100], [8000, 1000]]) assert.equal(contourStep(range), step, String(range));
});

test('contour lines lie on their level, at the right place', () => {
  const g = grid((x) => x), seg = contourSegments(g, 1);
  assert.ok(seg.length > 0 && seg.length % 6 === 0);
  const levels = new Set();
  for (let i = 0; i < seg.length; i += 3) { near(seg[i], seg[i + 1]); levels.add(seg[i + 1]); }
  assert.deepEqual([...levels].sort(), [1, 2, 3, 4]);
  assert.deepEqual(contourSegments(g, 0), []);
});

test('key text: heights and step in plain words', () => {
  assert.equal(reliefKeyText({ min: -2.04, max: 41.96, step: 5, flat: false }), 'Lowest -2 m, highest 42 m. Lines every 5 m.');
  assert.equal(metres(-0.01), '0 m');
  assert.equal(reliefKeyText(null), 'There is no ground yet.');
});

test('flat ground says so, has one colour and no lines', () => {
  const t = createTerrain({ size: 9, cell: 2 }), s = reliefStats(t.heights);
  assert.equal(s.flat, true);
  assert.equal(reliefKeyText({ ...s, step: contourStep(s.max - s.min) }), 'This ground is flat.');
  assert.deepEqual(contourSegments(t, contourStep(0)), []);
  const c = reliefColours(t);
  assert.equal(new Set(Array.from({ length: c.length / 3 }, (_, i) => `${c[i * 3]},${c[i * 3 + 1]},${c[i * 3 + 2]}`)).size, 1);
});

test('working the relief out changes nothing in the ground', () => {
  const t = createTerrain({ size: 9, cell: 2, seed: 3, amplitude: 6 }), before = JSON.stringify(t);
  reliefColours(t); contourSegments(t, 1); reliefStats(t.heights);
  assert.equal(JSON.stringify(t), before);
});
