import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeTile, groupRings } from '../src/mvt.mjs';
import { buildFeatures, areaBox } from '../src/mapbuild.mjs';
import { planTileJson, planVectorTiles, planTerrain, versionFromTileJson, hostFor, checkPlan } from '../src/mapplan.mjs';
import { extrusionMesh, ribbonMesh } from '../src/mapitems.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { buildMap } from '../src/mapbuild.mjs';
import { decodeTerrarium, metresToTerrarium } from '../src/elevation.mjs';

const dir = new URL('./fixtures/map/', import.meta.url);
const bytes = (f) => new Uint8Array(readFileSync(new URL(f, dir)));
const AREA = { lat: 3.139, lon: 101.6869, sideMetres: 500 };
const vector = () => [{ z: 14, x: 12819, y: 8048, bytes: bytes('v14-12819-8048.mvt') }, { z: 14, x: 12819, y: 8049, bytes: bytes('v14-12819-8049.mvt') }];

test('the recorded TileJSON gives the version, and the plan names exactly the three addresses that were recorded', () => {
  const tj = JSON.parse(readFileSync(new URL('tilejson.json', dir), 'utf8'));
  assert.equal(versionFromTileJson(tj), '20261220_080001_pt');
  const box = areaBox(AREA);
  const urls = [...planVectorTiles(box, '20261220_080001_pt').requests, ...planTerrain(box).requests].map((r) => 'https://' + hostFor(r.hostKey) + r.path);
  assert.deepEqual(urls, ['https://tiles.openfreemap.org/planet/20261220_080001_pt/14/12819/8048.pbf', 'https://tiles.openfreemap.org/planet/20261220_080001_pt/14/12819/8049.pbf', 'https://tiles.mapterhorn.com/12/3204/2012.webp']);
  assert.equal(hostFor(planTileJson().hostKey) + planTileJson().path, 'tiles.openfreemap.org/planet');
  assert.deepEqual(checkPlan(planVectorTiles(box, '20261220_080001_pt')), []);
});
test('real OpenFreeMap tiles decode: layers, extent 4096, 64 unit buffer, building and road properties as documented', () => {
  for (const t of vector()) {
    const d = decodeTile(t.bytes);
    assert.deepEqual(Object.keys(d.layers).sort(), ['building', 'transportation']);
    assert.equal(d.layers.building.extent, 4096);
    for (const f of d.layers.building.features) { assert.equal(f.type, 'polygon'); assert.ok(Number.isInteger(f.props.render_height) || f.props.render_height === undefined || typeof f.props.render_height === 'number'); }
    const rings = d.layers.building.features.flatMap((f) => f.geometry);
    assert.ok(rings.every((r) => r.every(([x, y]) => x >= -64 && x <= 4160 && y >= -64 && y <= 4160)), 'inside the 64 unit buffer');
    const g = d.layers.building.features.map((f) => groupRings(f.geometry));
    assert.equal(g.reduce((n, x) => n + x.orphanHoles, 0), 0);
    assert.ok(d.layers.transportation.features.every((f) => (f.type === 'line' || f.type === 'polygon') && typeof f.props.class === 'string'));
    assert.ok(d.layers.transportation.features.some((f) => f.type === 'line'));
  }
});
test('real tiles build the neighbourhood: counts, heights, widths, and every mesh is buildable', () => {
  const f = buildFeatures(vector(), AREA);
  assert.equal(f.buildings.length, 43); assert.equal(f.roads.length, 185);
  // the counts of what was left out are for the cut-down tiles (the full tiles also hold thousands of buildings far from the box)
  assert.equal(f.report.holesIgnored, 3);
  assert.deepEqual(f.report.skipped, { 'hidden from 3D by the map data': 7, 'outside the box': 63, 'outside this tile': 16, 'road class "rail" is not drawn': 17, 'road class "transit" is not drawn': 4, tunnel: 10 });
  const heights = f.buildings.map((b) => Math.round((b.y1 - b.y0 - 1) * 100) / 100);
  assert.ok(Math.max(...heights) > 20 && Math.min(...heights) >= 3, `building heights ${Math.min(...heights)}..${Math.max(...heights)}`);
  for (const b of f.buildings) { assert.ok(b.position.every((v) => Math.abs(v) < 260)); const m = extrusionMesh(b); assert.ok(m.indices.length >= 3 * (b.ring.length - 2)); }
  for (const r of f.roads) { assert.ok(r.path.every((p) => Math.abs(p[0] + r.position[0]) <= 250 && Math.abs(p[2] + r.position[2]) <= 250), 'cut at the box edge'); ribbonMesh(r); }
  const classes = new Set(f.roads.map((r) => r.roadClass));
  for (const c of ['primary', 'minor', 'service']) assert.ok(classes.has(c), c);
  assert.equal(JSON.stringify(buildFeatures(vector(), AREA)), JSON.stringify(f), 'same tiles, same result');
});
test('the real neighbourhood becomes a valid world with its credit', () => {
  const px = new Uint8Array(512 * 512 * 4); for (let k = 0; k < 512 * 512; k++) px.set([...metresToTerrarium(50), 255], k * 4);
  const { op, report } = buildMap({ ...AREA, vectorTiles: vector(), terrainTiles: [{ z: 12, x: 3204, y: 2012, ...decodeTerrarium(px, { size: 512, channels: 4 }) }], clearOthers: true });
  const w = applyOperations(createWorld('Kuala Lumpur'), [op], { internal: true });
  assert.deepEqual(validateWorld(w), []);
  assert.equal(w.layers.build.items.length, 43); assert.equal(w.layers.ground.items.length, 1 + 185);
  assert.match(w.layers.build.credit, /OpenStreetMap contributors.*ODbL.*OpenFreeMap.*Mapterhorn/);
  assert.ok(JSON.stringify(w).length < 400_000, `world is ${JSON.stringify(w).length} bytes`);
  assert.equal(report.terrain.zoom, 12);
});
test('the terrain fixture: a real Mapterhorn webp, and the independently decoded expected grid', () => {
  const webp = bytes('t12-3204-2012.webp');
  assert.equal(webp.length, 100698); assert.equal(new TextDecoder().decode(webp.subarray(0, 4)), 'RIFF'); assert.equal(new TextDecoder().decode(webp.subarray(8, 12)), 'WEBP');
  const e = JSON.parse(readFileSync(new URL('terrain-expected.json', dir), 'utf8'));
  assert.equal(e.size, 65); assert.equal(e.heights.length, 65 * 65); assert.equal(Math.min(...e.heights), 0);
  assert.ok(Math.max(...e.heights) > 20 && Math.max(...e.heights) < 100);
});
