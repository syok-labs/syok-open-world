// Vehicles keep to the roads and go round what is in the way (src/drive.mjs, and the automatic step in src/navmesh.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { driveLeg, roadSegments, roadWay } from '../src/drive.mjs';
import { expandRouteOps, walkWarnings } from '../src/navmesh.mjs';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { addCastOps, addWaypointOps, routeOf } from '../src/editor/shoot-panel.mjs';

const apply = (w, ops) => applyOperations(w, ops, { internal: true });
// two roads that meet in an L: along x at z=0, then along z at x=40
const roads = () => apply(createWorld('t'), [
  { op: 'add_item', layer: 'build', id: 'road-1', kind: 'road', position: [0, 0, 0], params: { length: 80, width: 6 } },
  { op: 'add_item', layer: 'build', id: 'road-2', kind: 'road', position: [40, 0, 40], params: { length: 80, width: 6 } },
  { op: 'rotate_item', layer: 'build', id: 'road-2', rotationY: 90 }]);
const drive = (w, from, to) => {
  let now = apply(w, addCastOps(w, 'vehicle', { at: from }).ops);
  now = apply(now, addWaypointOps(now, 'vehicle-1', from));
  const ops = addWaypointOps(now, 'vehicle-1', to), r = expandRouteOps(now, ops, { internal: true });
  return { world: apply(now, [...ops, ...(r?.ops ?? [])]), r };
};
const onRoad = ([x, z]) => Math.abs(z) <= 3.01 || Math.abs(x - 40) <= 3.01;
const along = (points) => points.flatMap((p, i) => (i ? Array.from({ length: 41 }, (_, k) => [points[i - 1][0] + ((p[0] - points[i - 1][0]) * k) / 40, points[i - 1][1] + ((p[1] - points[i - 1][1]) * k) / 40]) : [p]));

test('a vehicle sent from one road to another drives along both, turning where they meet', () => {
  assert.equal(roadSegments(roads()).length, 2);
  const { world, r } = drive(roads(), [-30, 0], [40, 50]);
  const route = routeOf(world, 'vehicle-1').points;
  assert.deepEqual([route[0], route.at(-1)], [[-30, 0], [40, 50]]);
  assert.ok(route.length >= 3, `it turns: ${JSON.stringify(route)}`);
  assert.ok(along(route).every(onRoad), `it stays on the road: ${JSON.stringify(route)}`);
  assert.match(r.note, /along the road/);
});

test('with no road it drives straight, or round what is in the way, keeping its width clear', () => {
  const empty = drive(createWorld('t'), [0, -20], [0, 20]);
  assert.equal(routeOf(empty.world, 'vehicle-1').points.length, 2);
  const w = apply(createWorld('t'), [{ op: 'add_item', layer: 'build', id: 'house-1', kind: 'house', position: [0, 0, 0] }]);
  const { world, r } = drive(w, [0, -20], [0, 20]);
  const route = routeOf(world, 'vehicle-1').points;
  assert.ok(route.length > 2);
  assert.ok(along(route).every(([x, z]) => Math.abs(x) > 4 || Math.abs(z) > 3.5), `clear of the house: ${JSON.stringify(route)}`);
  assert.match(r.note, /drives around/);
  assert.deepEqual(walkWarnings(world), []);
});

test('a road far away is not used; a leg through a house says so in Check shots', () => {
  const s = roadSegments(roads());
  assert.equal(roadWay(s, [-30, 30], [0, 30]), null);
  assert.equal(driveLeg(roads(), [-30, 30], [0, 30], [], s).points.length, 2);
  let w = apply(createWorld('t'), [{ op: 'add_item', layer: 'build', id: 'house-1', kind: 'house', position: [0, 0, 0] }, { op: 'add_cast', id: 'vehicle-1', kind: 'vehicle', position: [0, 0, -20] },
    { op: 'add_item', layer: 'events', id: 'route~vehicle-1~0', kind: 'route_point', position: [0, 0, -20] }, { op: 'add_item', layer: 'events', id: 'route~vehicle-1~1', kind: 'route_point', position: [0, 0, 20] }]);
  assert.equal(walkWarnings(w)[0].code, 'drives_through');
});

test('the road way is the same as comparing every road with every other, on random maps and street grids, asked twice over', async () => {
  const { roadWay } = await import('../src/drive.mjs');
  const { slowRoadWay } = await import('./helpers/roadway-slow.mjs');
  let seed = 1, found = 0; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let m = 0; m < 90; m++) {
    const n = 5 + Math.floor(rnd() * 100), spread = 60 + rnd() * 300, grid = m % 3 === 0;
    const segs = Array.from({ length: n }, () => {
      let x = (rnd() - 0.5) * spread, z = (rnd() - 0.5) * spread, a = rnd() * 2 * Math.PI, l = 5 + rnd() * 30;
      if (grid) { x = Math.round(x / 20) * 20; z = Math.round(z / 20) * 20; a = rnd() < 0.5 ? 0 : Math.PI / 2; l = 10; }
      return { a: [x - Math.cos(a) * l, z - Math.sin(a) * l], b: [x + Math.cos(a) * l, z + Math.sin(a) * l], half: 1.5 + rnd() * 2 };
    });
    for (let q = 0; q < 12; q++) {
      const s = segs[Math.floor(rnd() * n)], u = segs[Math.floor(rnd() * n)];
      const from = [s.a[0] + rnd() * 6 - 3, s.a[1] + rnd() * 6 - 3], to = [u.b[0] + rnd() * 6 - 3, u.b[1] + rnd() * 6 - 3];
      const want = slowRoadWay(segs, from, to);
      if (want) found++;
      assert.deepEqual(roadWay(segs, from, to), want, `map ${m}, trip ${q}`);
      assert.deepEqual(roadWay(segs, from, to), want, `map ${m}, trip ${q} again`);
    }
  }
  assert.ok(found > 200, String(found));
});

test('three thousand road pieces are searched in well under a second or two, and a change to a road is seen', async () => {
  const { driveLeg } = await import('../src/drive.mjs');
  const items = Array.from({ length: 3000 }, (_, i) => ({ id: `r${i}`, kind: 'road', position: [(i % 100) * 20, 0, Math.floor(i / 100) * 20], rotationY: i % 2 ? 90 : 0, params: { width: 5, length: 44 } }));
  const world = { layers: { build: { items } } };
  let t = performance.now();
  assert.equal(driveLeg(world, [0, 0], [200, 200], []).road, true);
  driveLeg(world, [40, 0], [300, 400], []);
  assert.ok(performance.now() - t < 2000, `${Math.round(performance.now() - t)} ms`);
  for (const it of items) it.position = [it.position[0], 0, it.position[2] + 1000];
  assert.equal(driveLeg(world, [0, 0], [200, 200], []).road, false);
  assert.equal(driveLeg(world, [0, 1000], [200, 1200], []).road, true);
});
