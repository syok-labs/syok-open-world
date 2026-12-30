// "Load this area" with water, green areas, trees, pavements, courtyards, building colours and roofs: on the recorded tiles (rich14-*.mvt,
// test/fixtures/map/) and on tiny made tiles for what the recorded box does not hold.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFeatures, buildMap, areaBox, tileColour, ROOF_RULE } from '../src/mapbuild.mjs';
import { MAX_TREES, PAVEMENT_CLASSES, PAVEMENT_WIDTH } from '../src/maparea.mjs';
import { checkMapItem, mapItemMesh, unpackArea, AREA_COLOURS, MAX_AREA_TRIANGLES } from '../src/mapitems.mjs';
import { latLonToTileFloat } from '../src/elevation.mjs';
import { createWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { createStore } from '../src/editor/store.mjs';
import { buildScene, sceneToGlbParts } from '../src/editor/scene.mjs';
import { levelManifest } from '../src/levelexport.mjs';
import { hidersOf, buildingsOf } from '../src/shotcheck.mjs';
import { keepOut, inside } from '../src/groundcover.mjs';
import { encodeTile, rect } from './helpers/mvt-encode.mjs';

const AREA = { lat: 3.139, lon: 101.6869, sideMetres: 500 };
const tiles = (prefix) => [8048, 8049].map((y) => ({ z: 14, x: 12819, y, bytes: new Uint8Array(readFileSync(new URL(`./fixtures/map/${prefix}-12819-${y}.mvt`, import.meta.url))) }));
const real = buildFeatures(tiles('rich14'), { ...AREA, surroundings: true, detail: true });
// the areas of one cover, with their numbers read back from the saved text
const covers = (areas, c) => areas.filter((a) => a.cover === c).map((a) => ({ ...a, ...unpackArea(a) }));
const world2d = (it, p) => [it.position[0] + p[0], it.position[2] + p[1]];
const inAnyTriangle = (areas, x, z) => areas.some((a) => {
  for (let i = 0; i < a.triangles.length; i += 3) if (inside({ poly: [0, 1, 2].map((k) => [a.points[a.triangles[i + k]][0], a.points[a.triangles[i + k]][2]]) }, x, z)) return true;
  return false;
});
const upward = (a) => { for (let i = 0; i < a.triangles.length; i += 3) { const [A, B, C] = [0, 1, 2].map((k) => a.points[a.triangles[i + k]]); if (!((B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]) > 0)) return false; } return true; };

// a made tile around the middle of the box: coordinates in tile pixels
const Z = 14, mid = latLonToTileFloat(AREA.lat, AREA.lon, Z), TX = Math.floor(mid.x), TY = Math.floor(mid.y);
const cx = Math.round((mid.x - TX) * 4096), cy = Math.round((mid.y - TY) * 4096), M = 4096 / (40075016.686 * Math.cos(AREA.lat * Math.PI / 180) / 2 ** Z);   // pixels per metre
const R = (x0, y0, x1, y1, hole) => rect(cx + Math.round(x0 * M), cy + Math.round(y0 * M), cx + Math.round(x1 * M), cy + Math.round(y1 * M), hole);
const made = (layers, extra = {}) => buildFeatures([{ z: Z, x: TX, y: TY, bytes: encodeTile({ layers }) }], { ...AREA, detail: true, ...extra });
const house = (geometry, props = { render_height: 6 }) => ({ name: 'building', features: [{ type: 'polygon', props, geometry }] });

test('1. water: the recorded lake and river become water surfaces that lie flat and face up', () => {
  const water = covers(real.areas, 'water');
  assert.ok(water.length >= 1 && real.report.surroundings.water >= 3, JSON.stringify(real.report.surroundings));
  for (const a of real.areas.filter((x) => x.cover === 'water')) assert.equal(checkMapItem(a), null);
  for (const a of water) { assert.ok(upward(a)); assert.equal(a.edge.length, a.points.length); assert.ok(a.rings.length); }
  const m = mapItemMesh(real.areas.find((x) => x.cover === 'water'));
  assert.equal(m.uvs.length, (water[0].points.length) * 2);
});

test('1b. water on a slope: the ground is levelled, never raised, a river never runs uphill, the given terrain is untouched', () => {
  const size = 65, cell = 500 / 64, heights = Array.from({ length: size * size }, (_, k) => Math.round(((k % size) * 0.4) * 1000) / 1000);   // higher to the east
  const terrain = { id: 'map-terrain', kind: 'heightgrid', size, cell, position: [-250, 0, -250], heights, materials: new Array(size * size).fill(0) };
  const copy = [...heights];
  const f = made([{ name: 'water', features: [{ type: 'polygon', props: { class: 'lake' }, geometry: [R(-80, -80, -20, -20)] }] },
    { name: 'waterway', features: [{ type: 'line', props: { class: 'river' }, geometry: [[[cx - Math.round(150 * M), cy + Math.round(60 * M)], [cx + Math.round(150 * M), cy + Math.round(60 * M)]]] }] }],
  { surroundings: true, terrainItem: terrain });
  assert.deepEqual(terrain.heights, copy);
  assert.ok(f.terrain.heights.every((h, i) => h <= copy[i]));
  const water = covers(f.areas, 'water');
  assert.ok(water.length);
  const pts = water.flatMap((a) => a.points);
  const lake = pts.filter((p) => p[2] < 0);
  assert.ok(Math.max(...lake.map((p) => p[1])) - Math.min(...lake.map((p) => p[1])) < 0.02, 'a lake is flat');
  const river = pts.filter((p) => p[2] > 40).sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < river.length; i++) assert.ok(river[i][1] >= river[i - 1][1] - 0.02, 'the river falls towards the low side only');
});

test('2. green: the recorded grass and wood are ground areas, a park inside the box is drawn, a commercial block is not', () => {
  assert.ok(covers(real.areas, 'grass').length >= 1 && covers(real.areas, 'wood').length >= 1);
  for (const a of real.areas) {
    assert.equal(checkMapItem(a), null);
    const u = unpackArea(a);
    assert.ok(u.triangles.length / 3 <= MAX_AREA_TRIANGLES); assert.ok(upward(u));
  }
  const f = made([{ name: 'landuse', features: [{ type: 'polygon', props: { class: 'commercial' }, geometry: [R(0, 0, 50, 50)] }] },
    { name: 'park', features: [{ type: 'polygon', props: { class: 'public_park' }, geometry: [R(-90, -90, -30, -30)] }] }], { surroundings: true });
  assert.deepEqual(f.areas.map((a) => a.cover), ['grass']);
});

test('3. trees: in woods and parks only, the same every time, capped, never on a road, pavement, building or water', () => {
  assert.ok(real.trees.length > 20 && real.trees.length <= MAX_TREES);
  assert.equal(real.report.surroundings.trees, real.trees.length);
  assert.deepEqual(buildFeatures(tiles('rich14'), { ...AREA, surroundings: true, detail: true }).trees, real.trees);
  const water = covers(real.areas, 'water');
  for (const t of real.trees) {
    const [x, , z] = t.position;
    assert.equal(t.kind, 'tree'); assert.equal(t.label, 'map_data');
    assert.ok(!inAnyTriangle(water, x, z), `${t.id} in water`);
    for (const b of real.buildings) assert.ok(!inside({ poly: b.ring.map((p) => world2d(b, p)) }, x, z), `${t.id} inside ${b.id}`);
    for (const r of real.roads) for (let i = 1; i < r.path.length; i++) {
      const a = [r.position[0] + r.path[i - 1][0], r.position[2] + r.path[i - 1][2]], b = [r.position[0] + r.path[i][0], r.position[2] + r.path[i][2]];
      const dx = b[0] - a[0], dz = b[1] - a[1], k = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      assert.ok(Math.hypot(x - a[0] - dx * k, z - a[1] - dz * k) > r.width / 2 + (PAVEMENT_CLASSES.includes(r.roadClass) ? PAVEMENT_WIDTH : 0), `${t.id} on ${r.id}`);
    }
  }
});

test('4. pavements: beside streets of class primary to minor only, above the road, none across another street', () => {
  assert.ok(covers(real.areas, 'pavement').length && real.report.surroundings.pavedStreets > 0);
  const line = (cls, pts) => ({ type: 'line', props: { class: cls }, geometry: [pts.map(([x, z]) => [cx + Math.round(x * M), cy + Math.round(z * M)])] });
  const roads = (features) => made([{ name: 'transportation', features }], { surroundings: true });
  const one = roads([line('minor', [[-100, 0], [100, 0]])]);
  const pave = covers(one.areas, 'pavement');
  assert.equal(pave.length, 1);
  const half = one.roads[0].width / 2;
  for (const p of pave[0].points) { assert.ok(Math.abs(p[2]) >= half - 0.2 && Math.abs(p[2]) <= half + PAVEMENT_WIDTH + 0.2); assert.ok(p[1] > one.roads[0].position[1] + one.roads[0].path[0][1]); }
  assert.equal(covers(roads([line('path', [[-100, 0], [100, 0]])]).areas, 'pavement').length, 0, 'a path stays as it is');
  const cross = roads([line('minor', [[-100, 0], [100, 0]]), line('minor', [[0, -100], [0, 100]])]);
  for (const [x, z] of [[0, half + 0.9], [0, -half - 0.9], [half + 0.9, 0], [-half - 0.9, 0]]) assert.ok(!inAnyTriangle(covers(cross.areas, 'pavement'), x, z), `pavement across the junction at ${x},${z}`);
  assert.ok(inAnyTriangle(covers(cross.areas, 'pavement'), 40, half + 0.9));
});

test('5. courtyards are open: no roof over them, walls inside, no seam wall; without detail they stay filled', () => {
  const layers = [house([R(-30, -30, 30, 30), R(-10, -10, 10, 10, true)])];
  const f = made(layers), b = f.buildings[0];
  assert.equal(f.report.courtyards, 1); assert.equal(f.report.holesIgnored, 0); assert.equal(checkMapItem(b), null);
  const ring = b.ring.map((p) => world2d(b, p));
  assert.ok(!inside({ poly: ring }, 0, 0), 'the middle is outside the footprint'); assert.ok(inside({ poly: ring }, 20, 0));
  const m = mapItemMesh(b);
  let roof = 0, inner = 0;
  for (let i = 0; i < m.indices.length; i += 3) {
    const [A, B, C] = [0, 1, 2].map((k) => [0, 1, 2].map((c) => m.positions[m.indices[i + k] * 3 + c]));
    const ny = m.normals[m.indices[i] * 3 + 1];
    if (ny > 0.9) roof += Math.abs((B[0] - A[0]) * (C[2] - A[2]) - (C[0] - A[0]) * (B[2] - A[2])) / 2;
    else if ([A, B, C].every((p) => Math.abs(p[0]) < 11 && Math.abs(p[2]) < 11)) inner++;
  }
  assert.ok(Math.abs(roof - (60 * 60 - 20 * 20)) < 150, `roof ${roof}`);
  assert.equal(inner, 8, 'four walls face the courtyard, and no wall runs across the seam');
  const plain = made(layers, { detail: false });
  assert.equal(plain.report.holesIgnored, 1); assert.equal(plain.buildings[0].ring.length, 4);
});

test('6. building colours: the tile\'s own when it is a valid colour, else today\'s look', () => {
  assert.equal(tileColour('#AbCdEf'), '#abcdef'); assert.equal(tileColour('#f80'), '#ff8800'); assert.equal(tileColour('lightgreen'), '#a8d5a0');
  for (const bad of ['', 'constructor', '#12345', 'rgb(1,2,3)', 7, null, undefined]) assert.equal(tileColour(bad), null, String(bad));
  const one = (colour) => made([house([R(0, 0, 40, 40)], { render_height: 20, ...(colour ? { colour } : {}) })]).buildings[0];
  assert.equal(one('#336699').colour, '#336699'); assert.equal('colour' in one('nonsense'), false); assert.equal('colour' in one(), false);
});

test('7. roofs (our guess): small low near-rectangles only', () => {
  const one = (geom, props) => made([house(geom, props)]).buildings[0];
  const small = one([R(0, 0, 8, 12)]);
  assert.ok(small.roof > 0.5); assert.equal(checkMapItem(small), null);
  const m = mapItemMesh(small);
  assert.ok(m.slopes.length > 0);
  assert.ok(Math.abs(Math.max(...m.positions.filter((_, i) => i % 3 === 1)) - small.y1) < 1e-6, 'the ridge is at the top');
  assert.equal('roof' in one([R(0, 0, 8, 12)], { render_height: ROOF_RULE.maxHeight + 5 }), false, 'tall');
  assert.equal('roof' in one([R(0, 0, 30, 30)]), false, 'large');
  assert.equal('roof' in one([[...R(0, 0, 20, 6).slice(0, 2), [cx + Math.round(20 * M), cy + Math.round(20 * M)]]]), false, 'a triangle');
  const P = (pts) => [pts.map(([x, z]) => [cx + Math.round(x * M), cy + Math.round(z * M)])];
  assert.equal('roof' in one(P([[0, 0], [12, 0], [12, 6], [8, 6], [8, 10], [0, 10]])), false, 'an L shape: a gable over it would hang over the empty corner');
  assert.ok(real.report.roofs > 0);
});

test('old behaviour: without the new choices the recorded tiles give exactly what they gave', () => {
  const a = buildFeatures(tiles('rich14'), AREA), b = buildFeatures(tiles('v14'), AREA);
  assert.deepEqual(a, b);
  assert.equal('areas' in a, false);
});

const loadOp = (extra = {}) => buildMap({ ...AREA, vectorTiles: tiles('rich14'), surroundings: true, detail: true, clearOthers: true, ...extra });

test('the whole load: one Undo step, saved and opened byte for byte, drawn and exported', () => {
  const { op } = loadOp();
  assert.ok(op.areas.length && op.trees.length);
  const store = createStore(createWorld('t'));
  const before = saveWorld(store.getWorld());
  const res = store.apply([op], { internal: true });
  assert.notEqual(res.ok, false, JSON.stringify(res.errors ?? res));
  const w = store.getWorld(), text = saveWorld(w);
  assert.equal(saveWorld(loadWorld(text).world ?? loadWorld(text)), text);
  // the numbers of an area are text, so a loaded neighbourhood still fits the browser's storage (about 5 million characters, two bytes each)
  assert.ok(text.length < 1_000_000, `saved world is ${text.length} characters`);
  const scene = buildScene(w);
  const areas = scene.meshes.filter((m) => m.kind === 'area');
  assert.equal(areas.length, op.areas.length);
  assert.equal(areas.find((m) => m.cover === 'water').colour, AREA_COLOURS.water);
  const roofed = scene.meshes.find((m) => m.trimesh?.tint);
  assert.ok(roofed && roofed.trimesh.tint.length === roofed.trimesh.positions.length);
  const parts = sceneToGlbParts(scene);
  assert.equal(parts.filter((p) => String(p.id).includes('map-a-')).length, op.areas.length, 'every area is in the GLB');
  assert.ok(parts.some((p) => p.colours), 'the roof colour goes into the GLB');
  const level = levelManifest(w);
  assert.equal(level.ok, true);
  assert.ok(level.warnings.some((t) => /Water, parks and pavements/.test(t)));
  assert.ok(level.manifest);
  assert.ok(keepOut(w).some((s) => s.poly), 'nothing grows in the water');
  const hiders = hidersOf(w);
  assert.ok([...hiders.solids, ...buildingsOf(w)].every((b) => !String(b.id).startsWith('map-a-')), 'water and green hide nothing in the shot check');
  assert.ok(level.manifest.colliders.every((c) => !c.source.includes('map-a-')), 'and block no route');
  assert.match(String(op.areas[0].points), /^-?\d+( -?\d+)*$/);
  store.undo();
  assert.equal(saveWorld(store.getWorld()), before);
});
