// The mesh of one building with a front (src/frontmesh.mjs): which way the triangles face, what stays near the outline, closed walls, attributes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { frontMesh, insetRing, PART, WALK } from '../src/frontmesh.mjs';
import { frontsOf, outworks } from '../src/fronts.mjs';
import { bridgeHoles } from '../src/mapitems.mjs';
import { KL, SINGAPORE, house, street } from './helpers/fronts-places.mjs';

const one = (item, where = KL, groundAt) => frontsOf({ buildings: [item], roads: [street(-12)], ...where, ...(groundAt ? { groundAt } : {}) }).list[0];
const outline = (id, ring, more = {}) => ({ id, kind: 'extrusion', label: 'map_data', position: [0, 0, 0], ring, y0: -1, y1: 12, ...more });
const yard = bridgeHoles([[0, 0], [24, 0], [24, 20], [0, 20]], [[[8, 7], [16, 7], [16, 13], [8, 13]]]);
const CASES = {
  square: one(house('sq', -6, 0, 6, 12, { use: 'home', y1: 20 }), SINGAPORE),
  shops: one(house('sh', -6, 0, 6, 14, { use: 'shops' })),
  ell: one(outline('ell', [[-10, 0], [10, 0], [10, 8], [0, 8], [0, 18], [-10, 18]], { use: 'shops' })),
  courtyard: one(outline('yard', yard, { use: 'home' })),
  pitchedAlong: one(house('pa', -4, 0, 4, 18, { roof: 1.8, y1: 9 })),
  pitchedAcross: one(house('pc', -4, 0, 4, 18, { roof: 1.8, y1: 9, ridge: 'across', use: 'shops' })),
  lifted: one(house('li', -6, 0, 6, 12, { y0: 5, y1: 14, bottom: true, use: 'home' })),
  canopy: one(house('ca', -8, -20, 8, -4, { y0: 6.4, y1: 6.75, bottom: true })),
  slope: one(house('sl', -6, 0, 6, 12, { use: 'shops' }), KL, (x, z) => 0.2 * z + 0.05 * x),
};
const rows = (f) => ({ building: 100, bays: f.walls.map((_, i) => 200 + i * 10) });

const ringLength = (ring) => ring.reduce((n, p, i) => n + Math.hypot(ring[(i + 1) % ring.length][0] - p[0], ring[(i + 1) % ring.length][1] - p[1]), 0);

test('the cases are the shapes they are meant to be', () => {
  assert.equal(CASES.shops.style, 'shophouse'); assert.equal(CASES.canopy.style, 'canopy');
  assert.equal(CASES.pitchedAlong.roofed, true); assert.equal(CASES.pitchedAcross.ridge, 'across');
  assert.ok(Object.values(CASES).some((f) => f.walls.some((w) => w.arcade)));
  assert.ok(Object.values(CASES).some((f) => outworks(f).length > 0));
});

for (const [name, front] of Object.entries(CASES)) {
  test(`${name}: attributes, triangles, corners and walls`, () => {
    const m = frontMesh(front, rows(front)), n = m.positions.length / 3;
    assert.ok(n > 0 && m.indices.length % 3 === 0);
    assert.equal(m.normals.length, n * 3); assert.equal(m.uv.length, n * 2); assert.equal(m.ref.length, n * 4); assert.equal(m.wall.length, n * 4);
    for (const a of [m.positions, m.normals, m.uv, m.ref, m.wall]) assert.ok(a.every(Number.isFinite), 'no NaN');
    assert.ok(m.indices.every((i) => i < n));
    assert.ok(m.roofFrom >= 0 && m.roofFrom <= m.indices.length && m.roofFrom % 3 === 0);
    const P = (i) => [0, 1, 2].map((k) => m.positions[i * 3 + k]), N = (i) => [0, 1, 2].map((k) => m.normals[i * 3 + k]);
    let wrong = 0;
    for (let t = 0; t < m.indices.length; t += 3) {
      const ids = [m.indices[t], m.indices[t + 1], m.indices[t + 2]], [a, b, c] = ids.map(P);
      const x = [0, 1, 2].map((k) => b[k] - a[k]), y = [0, 1, 2].map((k) => c[k] - a[k]);
      const face = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
      if (Math.hypot(...face) < 1e-6) continue;
      for (const i of ids) if (N(i).reduce((s, v, k) => s + v * face[k], 0) <= 0) wrong++;
    }
    assert.equal(wrong, 0, 'every triangle faces the way its normals say');
    // nothing further out than the largest overhang (an awning: 1.35 m)
    const [x0, z0, x1, z1] = front.box;
    for (let i = 0; i < n; i++) {
      const [x, , z] = P(i), wx = x + front.at[0], wz = z + front.at[2];
      assert.ok(wx > x0 - 1.4 && wx < x1 + 1.4 && wz > z0 - 1.4 && wz < z1 + 1.4, `corner ${wx} ${wz}`);
    }
    // the walls close: their edges are the outline, and the mesh draws each one once (the way in to a courtyard is no wall)
    const edges = front.walls.flatMap((w) => w.edges);
    const seam = front.ring.reduce((s, p, i) => { const q = front.ring[(i + 1) % front.ring.length]; return front.ring.some((a, j) => { const b = front.ring[(j + 1) % front.ring.length]; return a[0] === q[0] && a[1] === q[1] && b[0] === p[0] && b[1] === p[1]; }) ? s + Math.hypot(q[0] - p[0], q[1] - p[1]) : s; }, 0);
    assert.ok(Math.abs(edges.reduce((s, e) => s + e.len, 0) - (ringLength(front.ring) - seam)) < 1e-6);
    assert.equal(seam > 0, name === 'courtyard');
    let drawn = 0;
    const seen = new Set();
    for (let t = 0; t < m.indices.length; t += 6) {
      const i = m.indices[t];
      if (m.ref[i * 4 + 3] !== PART.wall || !(m.wall[i * 4 + 2] > 0)) continue;
      const wall = front.walls.findIndex((_, k) => 200 + k * 10 === m.ref[i * 4 + 1]);
      assert.ok(wall >= 0, 'the wall\'s own rows');
      assert.equal(m.ref[i * 4], 100);
      assert.equal(m.ref[i * 4 + 2], front.walls[wall].bays.length + (front.walls[wall].arcade ? WALK : 0), 'WALK exactly on covered-walk walls');
      const j = m.indices[t + 1];
      drawn += Math.hypot(m.positions[j * 3] - m.positions[i * 3], m.positions[j * 3 + 2] - m.positions[i * 3 + 2]);
      seen.add(wall);
    }
    assert.ok(Math.abs(drawn - edges.reduce((s, e) => s + e.len, 0)) < 1e-3, `walls drawn: ${drawn}`);
    assert.equal(seen.size, front.walls.length);
  });
}

test('insetRing moves an outline inwards, or says no', () => {
  const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.deepEqual(insetRing(square, 1), [[1, 1], [9, 1], [9, 9], [1, 9]]);
  assert.equal(insetRing(square, 6), null, 'nothing is left');
  assert.equal(insetRing([[0, 0], [20, 0], [0, 0.4]], 0.2), null, 'a needle');
});

test('a courtyard has its parapet round the outline and round the yard, and none across the roof', () => {
  const front = CASES.courtyard, m = frontMesh(front, rows(front));
  assert.ok(front.parapet > 0.15);
  // the way in to the yard: the only edges of the outline that are walked both ways
  const ring = front.ring, ways = [];
  ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; if (ring.some((a, j) => { const b = ring[(j + 1) % ring.length]; return a[0] === q[0] && a[1] === q[1] && b[0] === p[0] && b[1] === p[1]; })) ways.push([p, q]); });
  assert.equal(ways.length, 2);
  const [p, q] = ways[0], mid = [(p[0] + q[0]) / 2 - front.at[0], (p[1] + q[1]) / 2 - front.at[2]];
  const near = (part) => { let n = 0; for (let t = 0; t < m.indices.length; t += 3) {
    const ids = [m.indices[t], m.indices[t + 1], m.indices[t + 2]];
    if (m.ref[ids[0] * 4 + 3] !== part) continue;
    // the middle of each side of the triangle
    for (let k = 0; k < 3; k++) { const a = ids[k], b = ids[(k + 1) % 3]; const x = (m.positions[a * 3] + m.positions[b * 3]) / 2, z = (m.positions[a * 3 + 2] + m.positions[b * 3 + 2]) / 2; if (Math.hypot(x - mid[0], z - mid[1]) < 0.5) n++; }
  } return n; };
  assert.equal(near(PART.trim), 0, 'no parapet along the way in');
  // the roof deck lies a parapet below the top, and covers the roof but not the yard
  let deck = 0;
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => m.indices[t + k]);
    if (m.ref[a * 4 + 3] !== PART.flat) continue;
    for (const i of [a, b, c]) assert.ok(Math.abs(m.positions[i * 3 + 1] - (front.top - front.parapet)) < 1e-4);
    deck += Math.abs((m.positions[b * 3] - m.positions[a * 3]) * (m.positions[c * 3 + 2] - m.positions[a * 3 + 2]) - (m.positions[c * 3] - m.positions[a * 3]) * (m.positions[b * 3 + 2] - m.positions[a * 3 + 2])) / 2;
  }
  // 24 x 20 less the 8 x 6 yard is 432 m2; the parapet, 0.2 m thick, takes 0.2 x (88 + 28) less the corners
  assert.ok(deck > 400 && deck < 415, `deck ${deck}`);
});
