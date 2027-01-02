// The fronts of a world (src/frontscene.mjs) and what the scene does with them (src/editor/scene.mjs): kept between edits, only the changed ground laid
// out again, the front number on each building, and the paving in front of the shops, which never covers a road.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { creditFor } from '../src/mapplan.mjs';
import { createTerrain, TERRAIN_KIND } from '../src/terrain.mjs';
import { worldFronts, forecourts, frontsOn } from '../src/frontscene.mjs';
import { weathered } from '../src/fronts.mjs';
import { buildScene } from '../src/editor/scene.mjs';
import { pointInShape } from '../src/polygon.mjs';
import { materialFor } from '../src/materials.mjs';
import { KL, house, row } from './helpers/fronts-places.mjs';

const ribbon = (id, pts, width = 8, roadClass = 'minor') => ({ id, kind: 'ribbon', label: 'map_data', position: [0, 0, 0], path: pts.map(([x, z]) => [x, 0.32, z]), width, roadClass });
// the row of shop houses, a house further east, their street, and a lane and a footpath that come close to the fronts
const ways = [
  ribbon('map-r-0', [[-60, -6], [60, -6]]),
  ribbon('map-r-1', [[-10.2, -2], [-10.2, 30]], 2.4, 'service'),   // a lane right beside the end of the row
  ribbon('map-r-2', [[0, -6], [0.4, 0.2]], 2, 'path'),             // a path that runs up to the middle shop
];
const load = (more = {}) => {
  const w = applyOperations(createWorld(), [{ op: 'load_map', sources: ['osm_ofm'], credit: creditFor(['osm_ofm']), clearOthers: true,
    buildings: [...row(), house('far', 30, 0, 40, 10, { use: 'home' })].map((b, i) => ({ ...b, id: `map-b-${i}` })), roads: ways, areas: [{ id: 'map-a-0', kind: 'area', label: 'map_data', position: [0, 0, 0], cover: 'pavement' }], ...more }], { internal: true });
  w.place = { ...(w.place ?? {}), ...KL };
  return w;
};
const without = (w) => ({ ...w, layers: { ...w.layers, ground: { ...w.layers.ground, items: w.layers.ground.items.filter((i) => i.kind !== TERRAIN_KIND) } } });
const withTerrain = (w, terrain) => { const out = structuredClone(without(w)); out.layers.ground.items.push(terrain); return out; };
const ground = (bump) => {
  const t = { ...createTerrain({ size: 33, cell: 4 }), position: [-64, 0, -64] };
  if (bump) t.heights[bump[1] * 33 + bump[0]] = 1.5;
  return t;
};

test('the same object while nothing changed, and only the buildings on changed ground are laid out again', () => {
  const w = withTerrain(load(), ground());
  const a = worldFronts(w);
  assert.equal(a.list.length, 4); assert.equal(a.region, 'my'); assert.equal(a.asia, true);
  assert.deepEqual(a.index, { 'map-b-0': 0, 'map-b-1': 1, 'map-b-2': 2, 'map-b-3': 3 });
  assert.equal(worldFronts(structuredClone(w)), a);
  // one height of the grid by a back corner of the far house (x 40, z 12)
  const b = worldFronts(withTerrain(load(), ground([26, 19])));
  assert.notEqual(b, a);
  for (const i of [0, 1, 2]) assert.equal(b.list[i], a.list[i], `building ${i} is the same object`);
  assert.notEqual(b.list[3], a.list[3]);
  assert.notDeepEqual(b.list[3], a.list[3]);
});

test('no fronts when they are switched off or there are no map buildings', () => {
  const w = load();
  assert.equal(frontsOn(w), true);
  assert.equal(worldFronts({ ...w, fronts: false }), null);
  assert.equal(worldFronts(createWorld()), null);
  assert.deepEqual(forecourts(null), []);
});

test('a material colour or the map\'s colour (toned down) is the front\'s colour', () => {
  const w = structuredClone(load());
  w.layers.build.items[0].colour = '#123456';
  w.layers.build.items[1].material = 'brick';
  const got = worldFronts(w).list;
  assert.equal(got[0].colour, weathered('#123456'));
  assert.equal(got[1].colour, materialFor('brick').colour);
  assert.ok(got[1].walls.flatMap((x) => x.bays).every((b) => b.colour === got[1].colour), 'one colour all over');
});

test('the scene gives every building its front number, and switched off it is what it was', () => {
  const w = load(), on = buildScene(w), off = buildScene({ ...w, fronts: false });
  const blocks = on.meshes.filter((m) => m.kind === 'extrusion');
  assert.equal(blocks.length, 4);
  for (const m of blocks) assert.equal(on.fronts.list[m.front].id, m.id);
  assert.ok(!('fronts' in off));
  assert.ok(off.meshes.every((m) => !('front' in m)));
  // the same meshes but for the number, and for the pavement, which now also covers the ground in front of the shops
  const bare = (list) => list.filter((m) => m.cover !== 'pavement').map(({ front, ...m }) => m);
  assert.deepEqual(bare(on.meshes), bare(off.meshes));
  const paved = (s) => s.meshes.find((m) => m.cover === 'pavement').trimesh.indices.length;
  assert.ok(paved(on) > paved(off));
});

const toLine = (x, z, pts) => Math.min(...pts.slice(1).map((b, i) => {
  const a = pts[i], dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz, t = l ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0;
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}));

test('the paving in front of the shops reaches towards the street and never lies on a road, a lane or a path', () => {
  const w = load(), fronts = worldFronts(w);
  const roads = ways.map((r) => ({ pts: r.path.map((p) => [p[0], p[2]]), width: r.width }));
  assert.ok(fronts.list.some((f) => f.walls.some((x) => x.court)));
  const rings = forecourts(fronts, roads);
  assert.ok(rings.length > 0);
  let samples = 0;
  for (const ring of rings) {
    assert.ok(ring.length > 2);
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
    for (let x = Math.min(...xs) + 0.05; x < Math.max(...xs); x += 0.1) for (let z = Math.min(...zs) + 0.05; z < Math.max(...zs); z += 0.1) {
      if (!pointInShape(x, z, ring)) continue;
      samples++;
      for (const r of roads) assert.ok(toLine(x, z, r.pts) >= r.width / 2 - 0.15, `paving on a road at ${x.toFixed(2)} ${z.toFixed(2)}`);
    }
  }
  assert.ok(samples > 500, `${samples}`);
  // in the scene, pavement lies on a road only where the street's own pavement already did without the fronts
  const pieces = (s) => { const m = s.meshes.find((x) => x.cover === 'pavement').trimesh, P = m.positions, I = m.indices, out = [];
    for (let t = 0; t < I.length; t += 3) out.push([0, 1, 2].map((k) => [P[I[t + k] * 3], P[I[t + k] * 3 + 2]]));
    return out; };
  const before = pieces(buildScene({ ...w, fronts: false }));
  for (const tri of pieces(buildScene(w))) {
    const x = (tri[0][0] + tri[1][0] + tri[2][0]) / 3, z = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
    if (roads.some((r) => toLine(x, z, r.pts) < r.width / 2 - 0.15)) assert.ok(before.some((old) => pointInShape(x, z, old)), `new pavement on a road at ${x.toFixed(2)} ${z.toFixed(2)}`);
  }
});

test('paving only where the world has pavements', () => {
  const w = load({ areas: [] });
  const f = worldFronts(w);
  assert.ok(f.list.every((x) => x.walls.every((y) => !y.court)));
  assert.deepEqual(forecourts(f), []);
});

test('a building too large for a front keeps its plain block, and its neighbours keep their own fronts', () => {
  const w = load(), plain = structuredClone(w);
  plain.layers.build.items.push({ ...structuredClone(w.layers.build.items[0]), id: 'huge', position: [3000, 0, 3000], ring: [[0, 0], [9000, 0], [9000, 9000], [0, 9000]], y1: 50 });
  const fronts = worldFronts(plain), scene = buildScene(plain), mesh = scene.meshes.find((m) => m.id === 'huge');
  assert.equal(fronts.index.huge, undefined);
  assert.ok(mesh, 'it is still drawn'); assert.equal(mesh.front, undefined);
  for (const m of scene.meshes.filter((x) => x.kind === 'extrusion' && x.id !== 'huge')) assert.equal(scene.fronts.list[m.front].id, m.id);
});

test('paving round a knot of roads stays within its steps and never fails', () => {
  const w = load(), fronts = worldFronts(w);
  const knot = Array.from({ length: 400 }, (_, i) => ({ pts: Array.from({ length: 400 }, (_, k) => [-20 + ((k * 7 + i) % 60), -12 + ((k * 5 + i * 3) % 14)]), width: 2 }));
  const t = Date.now(), rings = forecourts({ ...fronts }, knot);
  assert.ok(Array.isArray(rings) && rings.every((r) => r.length > 2 && r.flat().every(Number.isFinite)));
  assert.ok(Date.now() - t < 20000, 'it ends');
});
