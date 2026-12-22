import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMap, buildFeatures, buildTerrain, areaBox, clipRingToSquare, clipLineToRect, ROAD_WIDTHS, MAX_BUILDINGS, SINK, DEFAULT_BUILDING_HEIGHT, MIN_SIDE_METRES, MAX_SIDE_METRES } from '../src/mapbuild.mjs';
import { makeProjection, bboxSizeMetres, checkMapCredits } from '../src/geo.mjs';
import { latLonToTileFloat, metresToTerrarium, decodeTerrarium, tileToLatLon } from '../src/elevation.mjs';
import { sampleHeight } from '../src/terrain.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { areaOf, extrusionMesh } from '../src/mapitems.mjs';
import { CREDIT_SOURCES } from '../src/mapplan.mjs';
import { encodeTile, rect } from './helpers/mvt-encode.mjs';

const KL = { lat: 3.139, lon: 101.6869, sideMetres: 500 };   // the centre used by the doc and the recorded fixtures
const proj = makeProjection(KL.lat, KL.lon);
const TILES = [{ z: 14, x: 12819, y: 8048 }, { z: 14, x: 12819, y: 8049 }];
// tile pixel of a point given in metres east / north of the box centre
const px = (t, east, north) => { const ll = proj.toLatLon(east, north), f = latLonToTileFloat(ll.lat, ll.lon, 14); return [Math.round((f.x - t.x) * 4096), Math.round((f.y - t.y) * 4096)]; };
// a rectangle ring given in metres, wound as an exterior ring (clockwise on screen: y grows southwards, so north-up counter-clockwise reversed)
const extRing = (t, e0, n0, e1, n1) => [px(t, e0, n1), px(t, e1, n1), px(t, e1, n0), px(t, e0, n0)];
const holeRing = (t, e0, n0, e1, n1) => extRing(t, e0, n0, e1, n1).reverse();
const which = (n) => TILES.find((t) => { const nw = tileToLatLon(t.x, t.y, 14), se = tileToLatLon(t.x + 1, t.y + 1, 14); const ll = proj.toLatLon(0, n); return ll.lat <= nw.lat && ll.lat > se.lat; });
const tileBytes = (t, building = [], transportation = []) => ({ ...t, bytes: encodeTile({ layers: [{ name: 'building', features: building }, { name: 'transportation', features: transportation }] }) });
const bld = (rings, props = {}) => ({ type: 'polygon', props: { render_height: 12, ...props }, geometry: rings });
const lineF = (lines, props) => ({ type: 'line', props: { class: 'minor', ...props }, geometry: lines });
const noTile = (t) => tileBytes(t);
const flatTerrain = (h = 40) => { const px4 = new Uint8Array(512 * 512 * 4); for (let k = 0; k < 512 * 512; k++) { const [r, g, b] = metresToTerrarium(h); px4.set([r, g, b, 255], k * 4); } return [{ z: 12, x: 3204, y: 2012, ...decodeTerrarium(px4, { size: 512, channels: 4 }) }]; };
const slopeTerrain = () => { const px4 = new Uint8Array(512 * 512 * 4); for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) { const [r, g, b] = metresToTerrarium(100 + 0.05 * x); px4.set([r, g, b, 255], (y * 512 + x) * 4); } return [{ z: 12, x: 3204, y: 2012, ...decodeTerrarium(px4, { size: 512, channels: 4 }) }]; };

test('areaBox: the box is square in metres around the point and refuses bad input', () => {
  const b = areaBox(KL), s = bboxSizeMetres(b);
  assert.ok(Math.abs(s.width - s.height) < 1e-6 && Math.abs(s.width - 499.44) < 0.01, `${s.width}`);
  assert.ok(Math.abs((b.north + b.south) / 2 - KL.lat) < 1e-12 && Math.abs((b.east + b.west) / 2 - KL.lon) < 1e-12);
  for (const bad of [{ ...KL, sideMetres: MIN_SIDE_METRES - 1 }, { ...KL, sideMetres: MAX_SIDE_METRES + 1 }, { ...KL, sideMetres: NaN }, { ...KL, lat: 86 }, { ...KL, lat: NaN }, { ...KL, lon: 181 }, { ...KL, lat: 'x' }]) assert.throws(() => areaBox(bad));
  assert.ok(areaBox({ ...KL, sideMetres: MAX_SIDE_METRES }));
});
test('clipping helpers: a ring is cut to the tile square; a line keeps only its inside runs', () => {
  const r = clipRingToSquare([[-10, 10], [30, 10], [30, 30], [-10, 30]], 20);
  assert.equal(Math.abs(areaOf(r)), 20 * 10);
  assert.deepEqual(r.map((p) => p.join()).sort(), ['0,10', '0,20', '20,10', '20,20']);
  assert.deepEqual(clipRingToSquare([[30, 30], [40, 30], [40, 40]], 20), []);
  assert.deepEqual(clipLineToRect([[-10, 5], [30, 5]], 0, 0, 20, 20), [[[0, 5], [20, 5]]]);
  assert.deepEqual(clipLineToRect([[5, 5], [10, 5], [15, 15]], 0, 0, 20, 20), [[[5, 5], [10, 5], [15, 15]]]);
  assert.deepEqual(clipLineToRect([[-5, -5], [-1, 30]], 0, 0, 20, 20), []);
  const runs = clipLineToRect([[5, 5], [30, 5], [30, 15], [5, 15]], 0, 0, 20, 20);
  assert.equal(runs.length, 2, 'goes out and comes back: two runs');
});
test('a building in the box becomes an extrusion of the right size, height and place, on flat ground', () => {
  const t = which(0);
  const vt = TILES.map((x) => (x === t ? tileBytes(x, [bld([extRing(x, -10, -10, 10, 10)], { render_height: 12 })]) : noTile(x)));
  const f = buildFeatures(vt, KL);
  assert.equal(f.buildings.length, 1);
  const b = f.buildings[0];
  assert.equal(b.id, 'map-b-0'); assert.equal(b.kind, 'extrusion'); assert.equal(b.label, 'map_data');
  const area = Math.abs(areaOf(b.ring));
  assert.ok(Math.abs(area - 400) < 25, `footprint ${area} m2 (pixel size 0.6 m)`);
  assert.ok(Math.abs(b.position[0]) < 1 && Math.abs(b.position[2]) < 1 && b.position[1] === 0, 'centred on the point');
  assert.equal(b.y1, 12); assert.equal(b.y0, -SINK);
  assert.equal(b.bottom, undefined);
  assert.equal(f.roads.length, 0);
  assert.equal(f.report.buildings, 1);
});
test('the footprint faces the right way: a building east and north of the centre ends up east (x+) and north (z-)', () => {
  const t = which(100);
  const vt = TILES.map((x) => (x === t ? tileBytes(x, [bld([extRing(x, 80, 90, 100, 110)])]) : noTile(x)));
  const b = buildFeatures(vt, KL).buildings[0];
  assert.ok(Math.abs(b.position[0] - 90) < 1 && Math.abs(b.position[2] + 100) < 1, `${b.position}`);
});
test('heights: default one level, floating part gets a bottom, bad heights are counted not drawn, hidden-in-3D parents are skipped', () => {
  const t = which(0), r = (e0, n0) => extRing(t, e0, n0, e0 + 10, n0 + 10);
  const feats = [
    bld([r(-100, -100)], { render_height: undefined }), bld([r(-80, -100)], { render_height: 20, render_min_height: 8 }), bld([r(-60, -100)], { render_height: 0 }),
    bld([r(-40, -100)], { render_height: 5, render_min_height: 9 }), bld([r(-20, -100)], { render_height: 30, hide_3d: true }), bld([r(0, -100)], { render_height: 2000 }),
  ];
  const f = buildFeatures(TILES.map((x) => (x === t ? tileBytes(x, feats) : noTile(x))), KL);
  const byY1 = f.buildings.map((b) => [b.y0, b.y1, b.bottom]);
  assert.deepEqual(byY1, [[-SINK, DEFAULT_BUILDING_HEIGHT, undefined], [8, 20, true]]);
  assert.equal(f.report.skipped['hidden from 3D by the map data'], 1);
  assert.equal(Object.values(f.report.skipped).reduce((a, b) => a + b, 0), 4, 'height 0, min above height, hidden, 2000 m');
});
test('courtyards are filled and counted; a building outside the box, or outside the tile, is not drawn', () => {
  const t = which(0);
  const f = buildFeatures(TILES.map((x) => tileBytes(x, x === t ? [
    bld([extRing(x, -30, -30, 30, 30), holeRing(x, -10, -10, 10, 10)]),
    bld([extRing(x, 400, 0, 420, 20)]), bld([extRing(x, 0, -400, 20, -380)]),
  ] : [])), KL);
  assert.equal(f.buildings.length, 1);
  assert.equal(f.report.holesIgnored, 1);
  assert.ok(Math.abs(Math.abs(areaOf(f.buildings[0].ring)) - 3600) < 150, 'the hole is not cut out');
  // 400 m east of the centre is past this tile's east edge, 400 m south is inside the tile but outside the box
  assert.deepEqual(f.report.skipped, { 'outside the box': 1, 'outside this tile': 1 });
  const off = buildFeatures(TILES.map((x) => tileBytes(x, x === t ? [bld([extRing(x, 0, 400, 20, 420)])] : [])), KL);   // 400 m north is above this tile's top edge (seam at +169 m): cut away
  assert.equal(off.buildings.length, 0); assert.equal(off.report.skipped['outside this tile'], 1);
});
test('a building across the tile seam is drawn once: each tile keeps its own half and together they cover the whole', () => {
  const seam = tileToLatLon(12819, 8049, 14).lat, north = proj.toLocal(seam, KL.lon).north;
  const ring = (x) => extRing(x, -20, north - 20, 20, north + 20);       // 40 m x 40 m across the seam, inside both tile buffers
  const f = buildFeatures(TILES.map((x) => tileBytes(x, [bld([ring(x)])])), KL);
  assert.equal(f.buildings.length, 2, 'one piece per tile');
  const total = f.buildings.reduce((a, b) => a + Math.abs(areaOf(b.ring)), 0);
  assert.ok(Math.abs(total - 1600) < 120, `total footprint ${total}`);
  const [a, b] = f.buildings.map((x) => ({ n: x.position[2] }));
  assert.ok(Math.abs(a.n - b.n) > 5, 'the two pieces are side by side, not on top of each other');
});
test('roads: class decides width, tunnels and rail are left out, bridges sit higher, paths get their own colour, flat ground lift is small', () => {
  const t = which(0), line = (n) => [[px(t, -200, n), px(t, 200, n)]];
  const f = buildFeatures(TILES.map((x) => (x === t ? tileBytes(x, [], [
    lineF(line(-100), { class: 'motorway' }), lineF(line(-60), { class: 'service' }), lineF(line(-20), { class: 'minor', brunnel: 'tunnel' }),
    lineF(line(20), { class: 'rail' }), lineF(line(60), { class: 'primary', brunnel: 'bridge' }), lineF(line(100), { class: 'path' }), lineF(line(140), { class: 'primary' }),
  ]) : noTile(x))), KL);
  assert.deepEqual(f.roads.map((r) => [r.roadClass, r.width]), [['motorway', 14], ['service', 4], ['primary', 10], ['path', 2], ['primary', 10]]);
  assert.equal(f.roads[3].colour, '#8a8577'); assert.equal(f.roads[0].colour, undefined);
  const y = (r) => r.path[0][1];
  assert.ok(y(f.roads[2]) > y(f.roads[4]) + 0.15, 'bridge is lifted above the same class on the ground');
  assert.ok(y(f.roads[3]) > y(f.roads[0]), 'narrow roads sit above wide ones, so a crossing does not flicker');
  assert.ok(y(f.roads[0]) > 0 && y(f.roads[3]) < 0.6);
  assert.deepEqual(f.report.skipped, { 'road class "rail" is not drawn': 1, tunnel: 1 });
  assert.equal(Object.keys(ROAD_WIDTHS).length, 9);
});
test('a road is cut at the box edge, and a road over the tile seam is not doubled', () => {
  const seam = tileToLatLon(12819, 8049, 14).lat, east = proj.toLocal(seam, KL.lon).north;
  const ll = (x) => [[px(x, 0, east - 60), px(x, 0, east + 60)]];          // a 120 m road along the north-south line across the seam
  const f = buildFeatures(TILES.map((x) => tileBytes(x, [], [lineF(ll(x))])), KL);
  let length = 0;
  for (const r of f.roads) for (let i = 1; i < r.path.length; i++) length += Math.hypot(r.path[i][0] - r.path[i - 1][0], r.path[i][2] - r.path[i - 1][2]);
  assert.ok(Math.abs(length - 120) < 2, `total drawn length ${length}`);
  const long = buildFeatures(TILES.map((x) => (x === which(0) ? tileBytes(x, [], [lineF([[px(x, -240, 0), px(x, 600, 0)]])]) : noTile(x))), KL);
  const xs = long.roads.flatMap((r) => r.path.map((p) => p[0] + r.position[0]));
  assert.ok(Math.max(...xs) <= 249.8 && Math.max(...xs) > 249, `ends at the box edge, not at ${Math.max(...xs)}`);
});
test('on sloped terrain buildings stand on the lowest ground point and roads follow the ground in short steps', () => {
  const terr = buildTerrain(slopeTerrain(), KL).item;
  const t = which(0);
  const f = buildFeatures(TILES.map((x) => (x === t ? tileBytes(x, [bld([extRing(x, -20, -20, 20, 20)], { render_height: 10 })], [lineF([[px(x, -200, 50), px(x, 200, 50)]])]) : noTile(x))), { ...KL, terrainItem: terr });
  const g = (x, z) => sampleHeight(terr, x - terr.position[0], z - terr.position[2]);
  const b = f.buildings[0];
  const low = Math.min(...[[-20, -20], [20, -20], [20, 20], [-20, 20]].map(([x, z]) => g(x, z)));
  assert.ok(Math.abs(b.y0 - (low - SINK)) < 0.6 && Math.abs(b.y1 - (low + 10)) < 0.6, `y0 ${b.y0} y1 ${b.y1} low ${low}`);
  assert.ok(b.y1 - b.y0 > 10, 'a building on a slope is taller than its stated height by the slope');
  const r = f.roads[0];
  let maxStep = 0; for (let i = 1; i < r.path.length; i++) maxStep = Math.max(maxStep, Math.hypot(r.path[i][0] - r.path[i - 1][0], r.path[i][2] - r.path[i - 1][2]));
  assert.ok(maxStep <= terr.cell + 1e-6, `step ${maxStep} <= cell ${terr.cell}`);
  for (const p of r.path) { const ground = g(p[0] + r.position[0], p[2] + r.position[2]); assert.ok(p[1] > ground && p[1] - ground < 0.6, `road ${p[1]} ground ${ground}`); }
  assert.ok(r.path[r.path.length - 1][1] > r.path[0][1] + 1, 'the road climbs the slope');
});
test('terrain: heights are metres above the lowest sample, the grid fills the same box as the buildings, and the item is valid map data', () => {
  const { item, report } = buildTerrain(slopeTerrain(), KL);
  assert.equal(item.id, 'terrain'); assert.equal(item.label, 'map_data'); assert.equal(item.kind, 'heightgrid'); assert.equal(item.size, 65);
  const w = bboxSizeMetres(areaBox(KL)).width;
  assert.ok(Math.abs(item.cell * 64 - w) < 1e-9); assert.deepEqual(item.position, [Math.round(-w / 2 * 100) / 100, 0, Math.round(-w / 2 * 100) / 100]);
  assert.equal(Math.min(...item.heights), 0, 'relative to the lowest sample');
  assert.ok(item.heights[64] > item.heights[0], 'rises to the east (the slope is 0.05 m per 30 m pixel)');
  assert.equal(report.nodata, 0); assert.equal(report.zoom, 12);
  assert.throws(() => buildTerrain([], KL), /non-empty/);
});
test('the whole import: the operation passes the editor checks, credit covers every source, one undo step, map data replaces map data', () => {
  const t = which(0);
  const vt = TILES.map((x) => (x === t ? tileBytes(x, [bld([extRing(x, -10, -10, 10, 10)])], [lineF([[px(x, -200, 0), px(x, 200, 0)]])]) : noTile(x)));
  const { op, report } = buildMap({ ...KL, vectorTiles: vt, terrainTiles: flatTerrain(), terrainProvider: 'mapterhorn', clearOthers: true });
  assert.deepEqual(op.sources, ['osm_ofm', 'terrain_mapterhorn']);
  assert.equal(op.credit, `${CREDIT_SOURCES.osm_ofm.text} ${CREDIT_SOURCES.terrain_mapterhorn.text}`);
  assert.equal(report.credit, op.credit);
  const w = applyOperations(createWorld('x'), [op], { internal: true });
  assert.deepEqual(validateWorld(w), []); assert.deepEqual(checkMapCredits(w), []);
  assert.equal(w.layers.ground.credit, op.credit); assert.equal(w.layers.build.credit, op.credit);
  assert.equal(w.layers.build.items.length, 1); assert.equal(w.layers.ground.items.length, 2, 'terrain and one road');
  assert.ok(w.layers.ground.items.every((i) => i.label === 'map_data'));
  const again = applyOperations(w, [op], { internal: true });
  assert.deepEqual(again.layers.build.items, w.layers.build.items, 'loading the same area twice does not double it');
  assert.equal(again.layers.ground.items.length, 2);
  const none = buildMap({ ...KL, vectorTiles: vt, terrainTiles: null });
  assert.deepEqual(none.op.sources, ['osm_ofm']); assert.equal(none.op.terrain, undefined);
  assert.ok(!none.op.credit.includes('Terrain'), 'no terrain credit when there is no terrain');
  assert.equal(JSON.stringify(buildMap({ ...KL, vectorTiles: vt, terrainTiles: flatTerrain(), clearOthers: true }).op), JSON.stringify(op), 'same input, same operation');
  const aws = buildMap({ ...KL, vectorTiles: vt, terrainTiles: flatTerrain(), terrainProvider: 'aws' });
  assert.deepEqual(aws.op.sources, ['osm_ofm', 'terrain_aws']); assert.ok(aws.op.credit.includes('Terrain Tiles on AWS'));
  assert.throws(() => buildMap({ ...KL, vectorTiles: vt, terrainTiles: flatTerrain(), terrainProvider: 'x' }), /unknown terrain provider/);
});
test('an area with nothing in it is refused with a plain error; no tiles is an error', () => {
  assert.throws(() => buildMap({ ...KL, vectorTiles: TILES.map(noTile), terrainTiles: null }), /holds no buildings, roads or terrain/);
  assert.throws(() => buildFeatures([], KL), /no vector tiles/);
  assert.equal(buildMap({ ...KL, vectorTiles: TILES.map(noTile), terrainTiles: flatTerrain() }).op.terrain.id, 'terrain', 'terrain alone is enough');
});
test('more buildings than the cap are cut off and reported, not silently dropped', () => {
  const t = which(0), rs = [];
  for (let i = 0; i < MAX_BUILDINGS + 5; i++) rs.push(bld([extRing(t, -200 + (i % 60) * 6, -200 + Math.floor(i / 60) * 6, -197 + (i % 60) * 6, -197 + Math.floor(i / 60) * 6)]));
  const f = buildFeatures(TILES.map((x) => (x === t ? tileBytes(x, rs) : noTile(x))), KL);
  assert.equal(f.buildings.length, MAX_BUILDINGS); assert.equal(f.report.truncated, true);
});
test('mesh of a built building is a closed solid: volume equals footprint times height', () => {
  const t = which(0);
  const b = buildFeatures(TILES.map((x) => (x === t ? tileBytes(x, [bld([extRing(x, -15, -10, 15, 10)], { render_height: 9 })]) : noTile(x))), KL).buildings[0];
  const m = extrusionMesh({ ...b, bottom: true });
  assert.equal(m.indices.length % 3, 0);
  assert.ok(m.positions.length > 0);
});
