import test from 'node:test';
import assert from 'node:assert/strict';
import { triangulate, areaOf, extrusionMesh, ribbonMesh, checkExtrusion, checkRibbon, checkMapItem, isMapItem, MAX_RING_POINTS, MAX_PATH_POINTS, MAX_WIDTH } from '../src/mapitems.mjs';

const triArea = (p, [a, b, c]) => ((p[b][0] - p[a][0]) * (p[c][1] - p[a][1]) - (p[b][1] - p[a][1]) * (p[c][0] - p[a][0])) / 2;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
// geometric normal of the triangle a,b,c in 3D (right-handed, y up)
const normal = (P, i, j, k) => {
  const v = (n) => [P[n * 3], P[n * 3 + 1], P[n * 3 + 2]];
  const [a, b, c] = [v(i), v(j), v(k)], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const L = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]]; // area 76, concave
const ext = (ring, o = {}) => ({ id: 'map-b-0', kind: 'extrusion', label: 'map_data', position: [5, 0, -3], ring, y0: 1, y1: 9, ...o });
const volume = (m) => { let v = 0; const P = m.positions; for (let t = 0; t < m.indices.length; t += 3) { const [a, b, c] = [0, 1, 2].map((k) => m.indices[t + k] * 3); v += (P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c])) / 6; } return v; };

test('triangulate: a square, a concave L and a clockwise ring all cover exactly their area with counter-clockwise triangles', () => {
  for (const ring of [[[0, 0], [10, 0], [10, 10], [0, 10]], L, L.slice().reverse()]) {
    const t = triangulate(ring);
    assert.equal(t.length, ring.length - 2);
    for (const tri of t) assert.ok(triArea(ring, tri) > 0, 'counter-clockwise');
    assert.ok(Math.abs(sum(t.map((x) => triArea(ring, x))) - Math.abs(areaOf(ring))) < 1e-9);
  }
  assert.equal(areaOf(L), 64);
});
test('triangulate: collinear corners are cut through; a two-point ring and a ring on one line are refused (crossing rings are refused earlier, by geo.normaliseFootprint)', () => {
  const withMid = [[0, 0], [5, 0], [10, 0], [10, 10], [0, 10]];
  const t = triangulate(withMid);
  assert.ok(Math.abs(sum(t.map((x) => triArea(withMid, x))) - 100) < 1e-9);
  assert.equal(triangulate([[0, 0], [1, 1]]), null);
  assert.equal(triangulate([[0, 0], [5, 0], [10, 0]]), null, 'all on one line');
});
test('extrusion mesh: closed solid with the exact volume, every wall faces outward, the roof faces up, windings agree with normals', () => {
  for (const ring of [[[0, 0], [10, 0], [10, 10], [0, 10]], L, L.slice().reverse()]) {
    const it = ext(ring, { bottom: true });
    const m = extrusionMesh(it);
    assert.ok(Math.abs(volume(m) - Math.abs(areaOf(ring)) * 8) < 1e-6, 'volume = area x height');
    for (let t = 0; t < m.indices.length; t += 3) {
      const [i, j, k] = [m.indices[t], m.indices[t + 1], m.indices[t + 2]], n = normal(m.positions, i, j, k);
      assert.ok(dot(n, [m.normals[i * 3], m.normals[i * 3 + 1], m.normals[i * 3 + 2]]) > 0, 'winding agrees with the stored normal');
      assert.ok(Math.hypot(...n) > 0, 'no zero-area triangle');
    }
    const roof = m.indices.filter((_, t) => m.normals[m.indices[Math.floor(t / 3) * 3] * 3 + 1] === 1);
    assert.equal(roof.length / 3, ring.length - 2);
    assert.ok(m.positions.every(Number.isFinite) && m.normals.every(Number.isFinite));
  }
  // area of walls = perimeter x height; open solid without bottom has volume of a different sign convention but the same walls
  const m = extrusionMesh(ext(L));
  let wall = 0; for (let t = 0; t < m.indices.length; t += 3) { const n = normal(m.positions, m.indices[t], m.indices[t + 1], m.indices[t + 2]); if (m.normals[m.indices[t] * 3 + 1] === 0) wall += Math.hypot(...n) / 2; }
  assert.ok(Math.abs(wall - 40 * 8) < 1e-6, 'perimeter 40 m x 8 m');
});
test('extrusion mesh: walls point away from the building, roof triangles are above y1, no bottom unless asked', () => {
  const m = extrusionMesh(ext([[0, 0], [10, 0], [10, 10], [0, 10]]));
  const cx = 5, cz = 5;
  for (let t = 0; t < m.indices.length; t += 3) {
    const i = m.indices[t], ny = m.normals[i * 3 + 1];
    if (ny === 0) { const px = m.positions[i * 3], pz = m.positions[i * 3 + 2]; assert.ok(m.normals[i * 3] * (px - cx) + m.normals[i * 3 + 2] * (pz - cz) >= 0, 'outward'); }
    else assert.equal(ny, 1);
  }
  assert.equal(m.positions.length / 3, 4 * 4 + 4, 'four walls and one roof, no bottom');
  assert.equal(extrusionMesh(ext([[0, 0], [10, 0], [10, 10], [0, 10]], { bottom: true })).positions.length / 3, 4 * 4 + 8);
  assert.deepEqual(Math.max(...m.positions.filter((_, i) => i % 3 === 1)), 9);
  assert.deepEqual(Math.min(...m.positions.filter((_, i) => i % 3 === 1)), 1);
});
test('extrusion checks refuse every bad field with a plain reason', () => {
  const ok = ext([[0, 0], [10, 0], [10, 10], [0, 10]]);
  assert.equal(checkExtrusion(ok), null);
  const bad = (o, re) => assert.match(checkExtrusion({ ...ok, ...o }), re);
  bad({ kind: 'box' }, /kind must be/); bad({ id: '' }, /id/); bad({ position: [1, 2] }, /position/); bad({ position: [1, NaN, 2] }, /position/);
  bad({ ring: [[0, 0], [1, 1]] }, /3\.\.200 corners/); bad({ ring: Array.from({ length: MAX_RING_POINTS + 1 }, (_, i) => [i, i % 7]) }, /corners/);
  bad({ ring: [[0, 0], [1, 'x'], [2, 2]] }, /\[dx, dz\]/); bad({ ring: [[0, 0], [1, 0], [2, 0]] }, /zero area/);
  bad({ y0: 5, y1: 5 }, /above y0/); bad({ y0: NaN }, /y0 and y1/); bad({ y1: 10001 }, /y0 and y1/);   // updated: the limit is 10000 m now (ground may be a real mountain); it was 1500 m
  bad({ colour: 'red' }, /colour/); bad({ bottom: 1 }, /bottom/);
  assert.match(checkExtrusion(null), /not an object/);
  assert.throws(() => extrusionMesh({ ...ok, y1: 0 }), /above y0/);
  assert.throws(() => extrusionMesh({ ...ok, ring: [[0, 0], [10, 0], [20, 0]] }), /zero area/);
});
const road = (path, o = {}) => ({ id: 'map-r-0', kind: 'ribbon', label: 'map_data', position: [0, 0, 0], path, width: 4, ...o });
test('ribbon mesh: a straight road is length x width, faces up, windings agree with normals', () => {
  const m = ribbonMesh(road([[0, 1, 0], [10, 1, 0], [30, 2, 0]]));
  let area = 0;
  for (let t = 0; t < m.indices.length; t += 3) { const n = normal(m.positions, m.indices[t], m.indices[t + 1], m.indices[t + 2]); assert.ok(n[1] > 0, 'up'); area += n[1] / 2; }
  assert.ok(Math.abs(area - 30 * 4) < 1e-3, `area ${area}`);
  assert.equal(m.positions.length / 3, 6);
  assert.deepEqual(m.normals, new Array(18).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)));
  assert.equal(m.positions[1], 1); assert.equal(m.positions[16], 2, 'y follows the path');
  assert.deepEqual([m.positions[2], m.positions[5]].sort(), [-2, 2], 'half the width to each side');
});
test('ribbon mesh: a right-angle corner is mitred and keeps the area; a hairpin never throws a spike past the limit', () => {
  const m = ribbonMesh(road([[0, 0, 0], [10, 0, 0], [10, 0, 10]], { width: 2 }));
  let area = 0; for (let t = 0; t < m.indices.length; t += 3) area += normal(m.positions, m.indices[t], m.indices[t + 1], m.indices[t + 2])[1] / 2;
  assert.ok(Math.abs(area - 20 * 2) < 1e-6, `area ${area}`);
  const spike = ribbonMesh(road([[0, 0, 0], [10, 0, 0], [0, 0, 0.5]], { width: 2 }));
  assert.ok(spike.positions.every(Number.isFinite));
  const mid = [spike.positions[6], spike.positions[8]]; // left vertex of the sharp corner
  assert.ok(Math.hypot(mid[0] - 10, mid[1] - 0) <= 1 * 2 + 1e-3, 'corner vertex is at most 2 half-widths from the centre line');
});
test('ribbon checks refuse every bad field', () => {
  const ok = road([[0, 1, 0], [5, 1, 0]]);
  assert.equal(checkRibbon(ok), null);
  const bad = (o, re) => assert.match(checkRibbon({ ...ok, ...o }), re);
  bad({ kind: 'extrusion' }, /kind must be/); bad({ path: [[0, 1, 0]] }, /2\.\.400/); bad({ path: Array.from({ length: MAX_PATH_POINTS + 1 }, (_, i) => [i, 0, 0]) }, /2\.\.400/);
  bad({ path: [[0, 1, 0], [0, 5, 0]] }, /same place/); bad({ path: [[0, 1, 0], [1, 'a', 0]] }, /dx, y, dz/); bad({ path: [[0, 99999, 0], [1, 0, 0]] }, /dx, y, dz/);
  bad({ width: 0.1 }, /width/); bad({ width: MAX_WIDTH + 1 }, /width/); bad({ width: NaN }, /width/); bad({ roadClass: 5 }, /roadClass/);
  assert.throws(() => ribbonMesh({ ...ok, width: 0 }), /width/);
});
test('map item helpers: only extrusion and ribbon are map items; other kinds are not ours to check', () => {
  assert.ok(isMapItem({ kind: 'extrusion' }) && isMapItem({ kind: 'ribbon' }) && !isMapItem({ kind: 'house' }) && !isMapItem(null));
  assert.equal(checkMapItem({ kind: 'house', anything: 1 }), null);
  assert.match(checkMapItem({ kind: 'ribbon' }), /id|position/);
});
