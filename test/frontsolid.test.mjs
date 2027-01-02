// The map buildings' fronts as ordinary shapes, for "Photo picture" (src/frontsolid.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { frontsOf } from '../src/fronts.mjs';
import { frontMesh } from '../src/frontmesh.mjs';
import { frontSolid, solidTown } from '../src/frontsolid.mjs';

const box = (id, x, w, d, h, more = {}) => ({ id, position: [x, 0, 0], ring: [[0, 0], [w, 0], [w, d], [0, d]], y0: 0, y1: h, ...more });
const roads = [{ pts: [[-40, -7], [200, -7]], width: 7, roadClass: 'minor' }];
const fronts = (b) => frontsOf({ buildings: [b], roads, lat: 3.14, lon: 101.7, paving: true }).list[0];
const BUILDINGS = {
  shops: fronts(box('a', 0, 24, 12, 11, { use: 'shops' })),
  flats: fronts(box('b', 40, 30, 12, 24, { use: 'home' })),
  house: fronts(box('c', 80, 9, 8, 7.5, { use: 'home', roof: 2, ridge: 'along' })),
  office: fronts(box('d', 120, 20, 20, 40, { use: 'office' })),
};
const SURFACES = ['wall', 'glass', 'inside', 'frame', 'sign', 'lit'];

const corner = (p, i) => [p.positions[i * 3], p.positions[i * 3 + 1], p.positions[i * 3 + 2]];
const triangles = (pieces, want) => pieces.filter((p) => !want || want.includes(p.surface)).flatMap((p) => {
  const out = [];
  for (let i = 0; i < p.indices.length; i += 3) out.push({ p, k: [p.indices[i], p.indices[i + 1], p.indices[i + 2]] });
  return out;
});
const all = (pieces) => pieces.reduce((n, p) => n + p.indices.length / 3, 0);
// panes of the upper floors: each is one rectangle of two triangles
const windows = (front, pieces) => triangles(pieces, ['glass', 'lit']).filter(({ p, k }) => k.every((i) => corner(p, i)[1] > front.base + front.ground)).length / 2;

test('the four buildings are the kinds this file means to test', () => {
  assert.equal(BUILDINGS.shops.style, 'shophouse');
  assert.ok(BUILDINGS.shops.walls.some((w) => w.arcade), 'a covered walk');
  assert.equal(BUILDINGS.flats.style, 'flats');
  assert.ok(BUILDINGS.flats.walls.some((w) => w.bays.some((b) => b.balcony)));
  assert.equal(BUILDINGS.house.roofed, true);
  assert.equal(BUILDINGS.office.style, 'office');
});

for (const [name, front] of Object.entries(BUILDINGS)) for (const near of [false, true]) test(`${name}, ${near ? 'near' : 'far'}: every triangle faces the way its normals say, with no bad numbers`, () => {
  const pieces = frontSolid(front, { near });
  assert.ok(pieces.length > 1);
  for (const p of pieces) {
    assert.ok(SURFACES.includes(p.surface), p.surface);
    const n = p.positions.length / 3;
    assert.equal(p.normals.length, n * 3);
    for (const list of [p.positions, p.normals, p.colours ?? [], p.uvs ?? []]) assert.ok(list.every(Number.isFinite), `${p.surface}: a bad number`);
    assert.equal(!!p.colours, ['wall', 'inside', 'frame'].includes(p.surface), `${p.surface}: colours`);
    if (p.colours) assert.equal(p.colours.length, n * 3);
    assert.equal(!!p.uvs, p.surface === 'sign');
    assert.ok(p.indices.every((i) => i < n));
  }
  for (const { p, k } of triangles(pieces)) {
    const [a, b, c] = k.map((i) => corner(p, i)), x = [0, 1, 2].map((i) => b[i] - a[i]), y = [0, 1, 2].map((i) => c[i] - a[i]);
    const face = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    for (const i of k) {
      const m = [p.normals[i * 3], p.normals[i * 3 + 1], p.normals[i * 3 + 2]];
      assert.ok(Math.abs(Math.hypot(...m) - 1) < 1e-4, 'a normal is not one long');
      assert.ok(face[0] * m[0] + face[1] * m[1] + face[2] * m[2] > 0, `${p.surface}: a triangle faces against its normal`);
    }
  }
});

for (const [name, front] of Object.entries(BUILDINGS)) test(`${name}: panes lie inside the walls, and near and far have the same windows`, () => {
  const far = frontSolid(front, { near: false }), near = frontSolid(front, { near: true });
  assert.ok(windows(front, far) > 0);
  assert.equal(windows(front, near), windows(front, far));
  for (const pieces of [far, near]) for (const { p, k } of triangles(pieces, ['glass', 'lit'])) for (const i of k) {
    const [x, y, z] = corner(p, i).map((v, j) => v + (j === 1 ? 0 : front.at[j]));
    if (p.normals[i * 3 + 1]) continue;
    assert.ok(y >= front.base - 0.01 && y <= front.top + 0.01, `a pane at height ${y}`);
    // along one of the walls, and at most as deep as the covered walk and what is behind it
    const inside = front.walls.some((w) => w.edges.some((e) => {
      const t = [(e.b[0] - e.a[0]) / e.len, (e.b[1] - e.a[1]) / e.len], u = (x - e.a[0]) * t[0] + (z - e.a[1]) * t[1], d = -((x - e.a[0]) * e.n[0] + (z - e.a[1]) * e.n[1]);
      return u >= -0.01 && u <= e.len + 0.01 && d >= -0.03 && d <= 4.6;
    }));
    assert.ok(inside, `a pane outside every wall at ${[x, y, z]}`);
  }
});

test('near walls are cut open: there are far more triangles, and shops have something behind them', () => {
  const far = frontSolid(BUILDINGS.shops, { near: false }), near = frontSolid(BUILDINGS.shops, { near: true });
  assert.ok(triangles(near).length > 3 * triangles(far).length);
  assert.ok(near.some((p) => p.surface === 'inside') && near.some((p) => p.surface === 'frame'));
});

test('the boards over the shops take their words from inside the signs picture', () => {
  for (const near of [false, true]) {
    const signs = frontSolid(BUILDINGS.shops, { near }).filter((p) => p.surface === 'sign');
    assert.equal(signs.length, 1);
    assert.ok(signs[0].uvs.every((v) => v >= 0 && v <= 1));
  }
});

test('a free material gets the walls, and the roof, as white pieces of their own', () => {
  const pieces = frontSolid(BUILDINGS.house, { near: true, own: true, ownRoof: true });
  for (const own of ['walls', 'roof']) {
    const p = pieces.find((q) => q.own === own);
    assert.ok(p && p.surface === 'wall', own);
    assert.ok(p.colours.every((v) => v === 1), `${own}: not white`);
  }
  assert.ok(frontSolid(BUILDINGS.house, {}).every((p) => !p.own));
});

test('plain boxes that real parts stand in front of are left out, up to the floor given', () => {
  const front = BUILDINGS.flats, count = (hidden) => triangles(frontSolid(front, { near: false, hidden }), ['wall']).length;
  assert.ok(count(2) < count(0));
  assert.ok(count(front.floors + 1) < count(2));
});

test('the same front gives the same shapes', () => {
  for (const front of Object.values(BUILDINGS)) for (const near of [false, true]) assert.deepEqual(frontSolid(front, { near }), frontSolid(front, { near }));
});

test('bare walls: no windows, and never more triangles than the building has on the page', () => {
  for (const [name, front] of Object.entries(BUILDINGS)) {
    const pieces = frontSolid(front, { bare: true });
    assert.deepEqual(pieces.map((p) => p.surface), ['wall'], name);
    assert.ok(all(pieces) <= frontMesh(front).indices.length / 3, `${name}: ${all(pieces)} against ${frontMesh(front).indices.length / 3}`);
  }
});

test('a town takes as much detail as the picture still holds: cut out near, laid on farther off, bare when it is full', () => {
  const list = Object.values(BUILDINGS).map((front, i) => ({ front, far: [70, 20, 0, 300, 59, 61, 100, 5][i % 8], own: frontMesh(front).indices.length / 3, with: {} }));
  const grade = (pieces, { front }) => ['near', 'far', 'bare'].find((g) => all(pieces) === all(frontSolid(front, { near: g === 'near', bare: g === 'bare' })));
  const roomy = solidTown(list, 1e7);
  assert.deepEqual(roomy.map((p, i) => grade(p, list[i])), list.map((b) => (b.far <= 60 ? 'near' : 'far')));
  const full = solidTown(list, 0);
  assert.ok(full.every((p, i) => grade(p, list[i]) === 'bare'));
  assert.ok(full.reduce((n, p) => n + all(p), 0) <= list.reduce((n, b) => n + b.own, 0), 'a town whose plain blocks fit always fits');
  // in between: whatever the room, it is never passed, and the nearest building is never in less detail than one farther off
  const order = { bare: 0, far: 1, near: 2 }, most = roomy.reduce((n, p) => n + all(p), 0) - list.reduce((n, b) => n + b.own, 0);
  for (const room of [200, 1000, 3000, most / 2, most - 1]) {
    const got = solidTown(list, room), nearest = list.map((b, i) => [b.far, order[grade(got[i], b)]]).sort((a, b) => a[0] - b[0]);
    assert.ok(got.reduce((n, p) => n + all(p), 0) - list.reduce((n, b) => n + b.own, 0) <= room, `room ${room}`);
    const first = nearest.findIndex(([, g]) => g === 0);
    assert.ok(first < 0 || nearest.slice(first).every(([, g]) => g === 0), `room ${room}: ${nearest}`);
  }
});
