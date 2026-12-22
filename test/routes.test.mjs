import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRoute, routeLength, sampleRoute, clampRoute, insideBounds, rerouteAroundBoxes, segmentHitsBox, headingOf } from '../src/routes.mjs';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);
// paths from rerouteAroundBoxes carry a 1 mm seam allowance, so compare to 5 mm
const samePath = (a, b) => { assert.equal(a.length, b.length, JSON.stringify(a)); a.forEach((p, i) => { near(p[0], b[i][0], 0.005); near(p[1], b[i][1], 0.005); }); };

test('checkRoute accepts good routes and names the problem for bad ones', () => {
  assert.equal(checkRoute([[0, 0], [1, 1]]), null);
  assert.match(checkRoute([[0, 0]]), /2\.\./);
  assert.match(checkRoute('x'), /array/);
  assert.match(checkRoute([[0, 0], [1, NaN]]), /point 1/);
  assert.match(checkRoute([[0, 0], [1, 2, 3]]), /point 1/);
  assert.match(checkRoute([[0, 0], [1e9, 0]]), /outside/);
});
test('headings: 0 = +z, 90 = +x, 180 = -z, 270 = -x', () => {
  near(headingOf(0, 1), 0); near(headingOf(1, 0), 90); near(headingOf(0, -1), 180); near(headingOf(-1, 0), 270);
});
test('routeLength sums segments', () => { near(routeLength([[0, 0], [3, 4], [3, 14]]), 15); });
test('sampleRoute at constant speed: start, middle, corner, end, past end', () => {
  const r = [[0, 0], [10, 0], [10, 10]];
  let s = sampleRoute(r, 2, 0); assert.deepEqual(s.position, [0, 0]); near(s.heading, 90); assert.equal(s.done, false);
  s = sampleRoute(r, 2, 2.5); near(s.position[0], 5); near(s.position[1], 0); near(s.distance, 5);
  s = sampleRoute(r, 2, 7.5); near(s.position[0], 10); near(s.position[1], 5); near(s.heading, 0);
  s = sampleRoute(r, 2, 10); assert.deepEqual(s.position, [10, 10]); assert.equal(s.done, true); near(s.heading, 0);
  s = sampleRoute(r, 2, 999); assert.deepEqual(s.position, [10, 10]); assert.equal(s.done, true);
  s = sampleRoute(r, 2, -5); assert.deepEqual(s.position, [0, 0]);
});
test('sampleRoute skips zero-length segments and rejects a zero-length route', () => {
  const s = sampleRoute([[0, 0], [0, 0], [4, 0]], 1, 2); near(s.position[0], 2); near(s.heading, 90);
  assert.throws(() => sampleRoute([[1, 1], [1, 1]], 1, 1), /zero length/);
});
test('sampleRoute loop closes the route and repeats', () => {
  const sq = [[0, 0], [4, 0], [4, 4], [0, 4]]; // perimeter 16
  let s = sampleRoute(sq, 1, 14, { loop: true }); near(s.position[0], 0); near(s.position[1], 2); near(s.heading, 180);
  s = sampleRoute(sq, 1, 18, { loop: true }); near(s.position[0], 2); near(s.position[1], 0);
  assert.equal(s.done, false);
});
test('sampleRoute rejects bad speed and time', () => {
  const r = [[0, 0], [1, 0]];
  for (const sp of [0, -1, NaN, 101, '2']) assert.throws(() => sampleRoute(r, sp, 1), /speed/);
  assert.throws(() => sampleRoute(r, 1, NaN), /t must/);
});
test('clampRoute keeps points inside bounds and does not mutate', () => {
  const b = { minX: 0, minZ: 0, maxX: 10, maxZ: 5 };
  const r = [[-3, 2], [4, 9], [20, -1]]; const snap = structuredClone(r);
  const c = clampRoute(r, b);
  assert.deepEqual(c, [[0, 2], [4, 5], [10, 0]]);
  assert.deepEqual(r, snap);
  assert.ok(c.every((p) => insideBounds(p, b)));
  assert.throws(() => clampRoute(r, { minX: 5, maxX: 1, minZ: 0, maxZ: 1 }), /min < max/);
});
test('segmentHitsBox: through, miss, touching edge, along edge, ending inside', () => {
  const box = { minX: 0, minZ: 0, maxX: 10, maxZ: 10 };
  assert.equal(segmentHitsBox([-5, 5], [15, 5], box), true);
  assert.equal(segmentHitsBox([-5, 15], [15, 15], box), false);
  assert.equal(segmentHitsBox([-5, 10], [15, 10], box), false); // along the top edge
  assert.equal(segmentHitsBox([-5, 15], [5, 5], box), true);
  assert.equal(segmentHitsBox([-5, 5], [0, 5], box), false);    // stops at the wall
  assert.equal(segmentHitsBox([-5, 5], [5, 5], box), true);     // ends inside
  assert.equal(segmentHitsBox([-5, -5], [0, 0], box), false);   // touches corner only
});
test('reroute: clear route is returned unchanged', () => {
  const r = [[0, 0], [10, 0]];
  assert.deepEqual(rerouteAroundBoxes(r, [{ minX: 3, minZ: 5, maxX: 6, maxZ: 8 }]), r);
});
test('reroute: one building straight across the path goes around the nearer side with margin', () => {
  const box = { minX: 4, minZ: -2, maxX: 6, maxZ: 3 }; // spans z -2..3: going north (z -3 after margin) is shorter than south (z 4)
  const out = rerouteAroundBoxes([[0, 0], [10, 0]], [box], { margin: 1 });
  samePath(out, [[0, 0], [3, -3], [7, -3], [10, 0]]);
  for (let i = 1; i < out.length; i++) assert.equal(segmentHitsBox(out[i - 1], out[i], { minX: 3, minZ: -3, maxX: 7, maxZ: 4 }), false);
  assert.ok(routeLength(out) > 10);
});
test('reroute: detour length is the true shortest (two corner path)', () => {
  const out = rerouteAroundBoxes([[0, 0], [10, 0]], [{ minX: 4, minZ: -1, maxX: 6, maxZ: 5 }], { margin: 0 });
  samePath(out, [[0, 0], [4, -1], [6, -1], [10, 0]]);
  near(routeLength(out), Math.hypot(4, 1) + 2 + Math.hypot(4, 1), 0.01);
});
test('reroute: two buildings with a gap too narrow after margin force a path around both', () => {
  const boxes = [{ minX: 4, minZ: -6, maxX: 6, maxZ: -0.4 }, { minX: 4, minZ: 0.4, maxX: 6, maxZ: 6 }]; // 0.8 m gap
  const out = rerouteAroundBoxes([[0, 0], [10, 0]], boxes, { margin: 0.5 }); // grown boxes overlap, gap closed
  for (let i = 1; i < out.length; i++) for (const b of boxes) assert.equal(segmentHitsBox(out[i - 1], out[i], { minX: b.minX - 0.5, minZ: b.minZ - 0.5, maxX: b.maxX + 0.5, maxZ: b.maxZ + 0.5 }), false);
  assert.ok(out.some((p) => Math.abs(p[1]) >= 6.5 - 1e-9), 'goes around the far end');
  const through = rerouteAroundBoxes([[0, 0], [10, 0]], boxes, { margin: 0.2 }); // 0.8 m gap, 0.4 m left open
  assert.deepEqual(through, [[0, 0], [10, 0]]);
});
test('reroute: touching buildings are walked around as one block', () => {
  const boxes = [{ minX: 4, minZ: -3, maxX: 6, maxZ: 0 }, { minX: 4, minZ: 0, maxX: 6, maxZ: 3 }];
  const out = rerouteAroundBoxes([[0, 0], [10, 0]], boxes, { margin: 0 });
  samePath(out, [[0, 0], [4, -3], [6, -3], [10, 0]]);
  for (let i = 1; i < out.length; i++) for (const b of boxes) assert.equal(segmentHitsBox(out[i - 1], out[i], b), false);
  assert.ok(routeLength(out) > 10 && routeLength(out) < 16);
  assert.ok(out.length === 4, 'does not slip through the seam');
});
test('reroute: multi-segment route only fixes the blocked segment and keeps waypoints', () => {
  const out = rerouteAroundBoxes([[0, 0], [5, 0], [5, 10]], [{ minX: 4, minZ: 4, maxX: 6, maxZ: 6 }], { margin: 0 });
  samePath(out.slice(0, 2), [[0, 0], [5, 0]]);
  assert.deepEqual(out[out.length - 1], [5, 10]);
  assert.ok(out.length > 3);
});
test('reroute rejects waypoints inside a building, walled-in goals, bad margin and too many boxes', () => {
  const box = { minX: 0, minZ: 0, maxX: 10, maxZ: 10 };
  assert.throws(() => rerouteAroundBoxes([[5, 5], [20, 5]], [box]), /point 0 is inside/);
  assert.throws(() => rerouteAroundBoxes([[-1, 5], [5, 5]], [box]), /point 1 is inside/);
  assert.throws(() => rerouteAroundBoxes([[-5, 5], [15, 5]], [box], { margin: -1 }), /margin/);
  assert.throws(() => rerouteAroundBoxes([[0, 0], [1, 1]], new Array(201).fill(box)), /at most 200/);
  assert.throws(() => rerouteAroundBoxes([[0, 0], [1, 1]], [{ minX: 1, maxX: 1, minZ: 0, maxZ: 1 }]), /box 0/);
});
test('reroute is deterministic and does not mutate inputs', () => {
  const r = [[0, 0], [10, 0]], b = [{ minX: 4, minZ: -2, maxX: 6, maxZ: 3 }]; const s = structuredClone([r, b]);
  assert.deepEqual(rerouteAroundBoxes(r, b), rerouteAroundBoxes(r, b));
  assert.deepEqual([r, b], s);
});
