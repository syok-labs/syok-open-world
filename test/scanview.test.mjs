// src/scanview.mjs on MADE-UP point sets. It proves the rules, not anything about real captures (scripts/measure-scan-view.mjs judges a real one).
import test from 'node:test';
import assert from 'node:assert/strict';
import { findUp, findUpFor, firstPhotoView, turnView, madeByScan, levelCentres, standingView, arriveUpright } from '../src/scanview.mjs';
import { matrixFromEuler, checkLevelFields } from '../src/splatlevel.mjs';
import { tablePlace } from './helpers/table-scan.mjs';

const flat = (pts) => Float32Array.from(pts.flat());
const turn = (pts, deg) => { const R = matrixFromEuler(deg); return pts.map(([x, y, z]) => [0, 1, 2].map((k) => R[k * 3] * x + R[k * 3 + 1] * y + R[k * 3 + 2] * z)); };
const angle = (a, b) => (Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180) / Math.PI;

function check(deg) {
  const pts = turn(tablePlace(), deg), up = turn([[0, 1, 0]], deg)[0];
  const found = findUp(flat(pts));
  assert.equal(found.flat, true);
  assert.ok(angle(found.up, up) < 5, `up is ${angle(found.up, up).toFixed(1)} degrees out for ${deg}`);
  const level = levelCentres(flat(pts), found.up), v = standingView(level);
  const ys = [], xs = [], zs = [];
  for (let i = 0; i < level.length; i += 3) { xs.push(level[i]); ys.push(level[i + 1]); zs.push(level[i + 2]); }
  for (const [k, a] of [[0, xs], [2, zs]]) assert.ok(v.position[k] > Math.min(...a) && v.position[k] < Math.max(...a), 'the eye is over the floor');
  assert.ok(v.position[1] > v.ground + 1 && v.position[1] < v.ground + 4, `eye height ${v.position[1] - v.ground}`);
  assert.ok(v.target[1] >= v.ground && v.target[1] < v.position[1], 'it looks slightly down');
  // the table is at the middle of the made-up floor
  const mid = [0, 1, 2].map((k) => [xs, ys, zs][k].reduce((s, x) => s + x, 0) / xs.length);
  assert.ok(Math.hypot(v.target[0] - mid[0], v.target[2] - mid[2]) < 1.5, 'it looks at the table');
}

test('a flat field with a table: up is found and the view stands inside, looking at the table', () => check([0, 0, 0]));
test('the same field turned any way gives the same answer', () => { for (const deg of [[25, 40, -15], [90, 0, 0], [0, 0, 90], [-130, 70, 20]]) check(deg); });
test('the same field upside down is stood the right way up', () => check([180, 0, 0]));
test('a tall thin thing is not wide and flat: no guess', () => {
  const pts = [];
  for (let i = 0; i < 3000; i++) pts.push([(i % 10) / 10, (i / 3000) * 8, (Math.floor(i / 10) % 10) / 10]);
  assert.equal(findUp(flat(pts)).flat, false);
});
test('too few points: no guess and no view', () => {
  assert.equal(findUp(new Float32Array(30)).flat, false);
  assert.equal(findUp(null).flat, false);
  assert.equal(standingView(new Float32Array(30)), null);
});

const newItem = () => ({ scale: 1, position: [0, 0, 0] });
const upNow = (patch, up) => { const R = matrixFromEuler(patch.rotation); return angle([0, 1, 2].map((k) => R[k * 3] * up[0] + R[k * 3 + 1] * up[1] + R[k * 3 + 2] * up[2]), [0, 1, 0]); };
test('a scan arriving in a world: upright, its ground at height 0, marked as done by the page', () => {
  const deg = [200, 30, 15], pts = turn(tablePlace(), deg), up = turn([[0, 1, 0]], deg)[0];
  const r = arriveUpright({ item: newItem(), centres: flat(pts) });
  assert.ok(upNow(r.patch, up) < 5);
  assert.equal(r.patch.levelMethod, 'auto');
  assert.equal(checkLevelFields({ ...newItem(), ...r.patch }), null);
  const R = matrixFromEuler(r.patch.rotation), heights = pts.map((p) => R[3] * p[0] + R[4] * p[1] + R[5] * p[2] + r.patch.position[1]).sort((a, b) => a - b);
  assert.ok(Math.abs(heights[Math.floor(heights.length / 10)]) < 0.2, 'the floor is at height 0');
  const turned = arriveUpright({ item: newItem(), centres: flat(pts), flipped: true });
  assert.ok(upNow(turned.patch, up) > 175, '"Upside down" is kept');
});
test('a scan arriving that already stands right, or is not wide and flat, is not moved', () => {
  assert.deepEqual(arriveUpright({ item: newItem(), centres: flat(tablePlace()) }), { flat: true, patch: null });
  assert.deepEqual(arriveUpright({ item: newItem(), centres: new Float32Array(30) }), { flat: false });
  assert.deepEqual(arriveUpright({ item: newItem(), centres: null }), { flat: false });
});

// A place made on the person's own app is y up already: a guess from its points may tilt it a little, never turn it over.
test('a made place is never turned upside down, and one said to be upright is not turned at all', () => {
  const over = flat(turn(tablePlace(), [180, 0, 0]));   // the points alone say up is -y
  assert.ok(findUp(over).up[1] < 0);
  assert.deepEqual(findUpFor(over, { yUp: true }).up, [0, 1, 0]);
  assert.deepEqual(findUpFor(over, { keep: true }).up, [0, 1, 0]);
  for (const hint of [{ keep: true }, { yUp: true }]) {
    const r = arriveUpright({ item: newItem(), centres: over, ...hint });
    assert.ok(r.patch.rotation.every((d) => Math.abs(d) < 0.01), `not turned: ${r.patch.rotation}`);
  }
  const small = flat(turn(tablePlace(), [20, 0, 0]));
  assert.ok(findUpFor(small, { yUp: true }).up[1] < 0.99, 'a small tilt is still taken out');
  assert.equal(madeByScan('syok-scan-0123456789abcdef.spz'), true);
  assert.equal(madeByScan('syok-scan-0123456789abcdef (1).ply'), true);
  assert.equal(madeByScan('my-scan.spz'), false);
});

test('a place made by our own job opens where its first photo was taken, tipped to what lies ahead', () => {
  const pts = [];
  for (let i = 0; i < 400; i++) pts.push([((i % 20) - 9.5) * 0.1, -1 - (i % 7) * 0.05, -3 - (i % 5) * 0.1]);   // things on a low table ahead
  for (let i = 0; i < 400; i++) pts.push([(i % 20) - 10, 0.2, 2 + (i % 9)]);                                      // and what is behind, which must not count
  const v = firstPhotoView(flat(pts));
  assert.deepEqual(v.position, [0, 0, 0]);
  assert.equal(v.target[0], 0); assert.ok(v.target[2] < -2.5 && v.target[1] < -0.9 && v.target[1] > -1.4, String(v.target));
  const steep = firstPhotoView(flat(pts.map(([x, y, z]) => [x, y * 20, z])));
  assert.ok(Math.abs(Math.atan2(steep.target[1], -steep.target[2]) * 180 / Math.PI + 35) < 0.01, 'never tipped more than 35 degrees down');
  const quarter = turnView(v, matrixFromEuler([0, 90, 0]));
  assert.ok(quarter.target[0] < -2.5 && Math.abs(quarter.target[2]) < 1e-9, 'it turns with the scan');
});
test('nothing ahead of 0,0,0, or too few points: the file did not come from there, so no such view', () => {
  assert.equal(firstPhotoView(flat(Array.from({ length: 300 }, (_, i) => [i % 5, 0, 3 + (i % 7)]))), null);
  assert.equal(firstPhotoView(new Float32Array(30)), null); assert.equal(firstPhotoView(null), null); assert.equal(turnView(null, []), null);
});
