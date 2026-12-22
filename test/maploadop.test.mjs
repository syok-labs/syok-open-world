import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMap } from '../src/mapbuild.mjs';
import { checkOperation, applyOperations, OP_NAMES, OP_SHAPES } from '../src/ops.mjs';
import { createWorld, validateWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { createStore } from '../src/editor/store.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { memoryAdapter } from '../src/storage.mjs';
import { checkMapCredits, collectCredits } from '../src/geo.mjs';
import { CREDIT_SOURCES } from '../src/mapplan.mjs';
import { GEONAMES_CREDIT } from '../src/cities.mjs';
import { latLonToTileFloat, metresToTerrarium, decodeTerrarium } from '../src/elevation.mjs';
import { makeProjection } from '../src/geo.mjs';
import { createNl } from '../src/nl.mjs';
import { encodeTile, rect } from './helpers/mvt-encode.mjs';

const KL = { lat: 3.139, lon: 101.6869, sideMetres: 500 };
const proj = makeProjection(KL.lat, KL.lon);
const T0 = { z: 14, x: 12819, y: 8048 }, T1 = { z: 14, x: 12819, y: 8049 };
const px = (t, e, n) => { const ll = proj.toLatLon(e, n), f = latLonToTileFloat(ll.lat, ll.lon, 14); return [Math.round((f.x - t.x) * 4096), Math.round((f.y - t.y) * 4096)]; };
const ext = (t, e0, n0, e1, n1) => [px(t, e0, n1), px(t, e1, n1), px(t, e1, n0), px(t, e0, n0)];
function tiles(buildings = 3, roads = 2) {
  const mk = (t, on) => ({ ...t, bytes: encodeTile({ layers: [
    { name: 'building', features: on ? Array.from({ length: buildings }, (_, i) => ({ type: 'polygon', props: { render_height: 6 + i }, geometry: [ext(t, -100 + i * 30, -60, -80 + i * 30, -40)] })) : [] },
    { name: 'transportation', features: on ? Array.from({ length: roads }, (_, i) => ({ type: 'line', props: { class: 'minor' }, geometry: [[px(t, -200, -100 + i * 40), px(t, 200, -100 + i * 40)]] })) : [] },
  ] }) });
  return [mk(T0, false), mk(T1, true)];
}
function terrain(h = 40) { const p = new Uint8Array(512 * 512 * 4); for (let k = 0; k < 512 * 512; k++) { const [r, g, b] = metresToTerrarium(h + (k % 512) * 0.02); p.set([r, g, b, 255], k * 4); } return [{ z: 12, x: 3204, y: 2012, ...decodeTerrarium(p, { size: 512, channels: 4 }) }]; }
const make = (o = {}) => buildMap({ ...KL, vectorTiles: tiles(), terrainTiles: terrain(), terrainProvider: 'mapterhorn', ...o }).op;
const clone = (x) => structuredClone(x);

test('load_map is internal: not offered to the words feature, refused by default, accepted only with { internal: true }', () => {
  const op = make();
  assert.ok(!OP_NAMES.includes('load_map') && !('load_map' in OP_SHAPES));
  assert.match(checkOperation(op), /unknown operation "load_map"/);
  assert.equal(checkOperation(op, { internal: true }), null);
  assert.throws(() => applyOperations(createWorld('w'), [op]), /unknown operation "load_map"/);
  assert.throws(() => applyOperations(createWorld('w'), [op], { strictKinds: true }), /unknown operation/);
  const store = createStore(createWorld('w'));
  assert.throws(() => store.apply([op]), /unknown operation/, 'a plain store.apply (what the words feature uses) cannot load a map');
  assert.equal(store.canUndo(), false);
});
test('load_map checks: every bad field is refused with a reason, and nothing changes', () => {
  const good = make();
  const bad = (mut, re) => { const o = clone(good); mut(o); assert.match(checkOperation(o, { internal: true }), re); };
  bad((o) => { o.extra = 1; }, /unknown field "extra"/);
  bad((o) => { o.sources = []; }, /sources must list/);
  bad((o) => { o.sources = ['osm_ofm', 'osm_ofm']; }, /twice/);
  bad((o) => { o.sources = ['nope']; }, /sources must list/);
  bad((o) => { o.credit = 5; }, /credit must be text/);
  bad((o) => { o.credit = ''; }, /empty/);
  bad((o) => { o.credit = 'Map data'; }, /missing "OpenStreetMap contributors"/);
  bad((o) => { o.credit = o.credit.replace('Mapterhorn', 'x'); }, /missing "Mapterhorn"/);
  bad((o) => { o.credit = o.credit + 'x'.repeat(2000); }, /longer than 2000/);
  bad((o) => { o.clearOthers = 'yes'; }, /clearOthers/);
  bad((o) => { o.buildings = {}; }, /must be lists/);
  bad((o) => { delete o.terrain; o.buildings = []; o.roads = []; }, /nothing to load/);
  bad((o) => { o.terrain.id = 'ground'; }, /id "terrain"/);
  bad((o) => { o.terrain.label = 'hand_made'; }, /label "map_data"/);
  bad((o) => { o.terrain.heights = [1]; }, /terrain: bad heights/);
  bad((o) => { o.terrain.position = [0, 0]; }, /terrain position/);
  bad((o) => { o.buildings[0].id = 'house-1'; }, /extrusion id must look like map-b-0/);
  bad((o) => { o.buildings[1].id = o.buildings[0].id; }, /used twice/);
  bad((o) => { o.buildings[0].label = 'hand_made'; }, /label "map_data"/);
  bad((o) => { o.buildings[0].y1 = o.buildings[0].y0; }, /above y0/);
  bad((o) => { o.roads[0].width = 0; }, /width/);
  bad((o) => { o.roads[0].id = 'map-b-7'; }, /ribbon id must look like map-r-0/);
  bad((o) => { o.buildings.push(null); }, /not an object/);
  const w = createWorld('w'), before = JSON.stringify(w);
  const o = clone(good); o.roads[0].width = 0;
  assert.throws(() => applyOperations(w, [o], { internal: true }), /bad fields for "load_map"/);
  assert.equal(JSON.stringify(w), before);
});
test('applying load_map: credit on the layers, map data replaced on a second load, hand-made work kept unless clearOthers', () => {
  const base = createWorld('w');
  const mine = applyOperations(base, [{ op: 'add_item', layer: 'build', id: 'my-house', kind: 'house', position: [1, 0, 1] }, { op: 'add_item', layer: 'ground', id: 'my-pond', kind: 'pond', position: [2, 0, 2] }, { op: 'terrain_create', size: 5, cell: 1 }]);
  const op = make();
  const w1 = applyOperations(mine, [op], { internal: true });
  assert.deepEqual(validateWorld(w1), []); assert.deepEqual(checkMapCredits(w1), []);
  const ids = (w, l) => w.layers[l].items.map((i) => i.id);
  assert.deepEqual(ids(w1, 'build').slice(0, 1), ['my-house'], 'hand-made house kept');
  assert.ok(ids(w1, 'ground').includes('my-pond'));
  assert.equal(w1.layers.ground.items.filter((i) => i.id === 'terrain').length, 1);
  assert.equal(w1.layers.ground.items.find((i) => i.id === 'terrain').label, 'map_data', 'the hand terrain was replaced by the map terrain');
  assert.equal(w1.layers.ground.credit, op.credit); assert.equal(w1.layers.build.credit, op.credit);
  const w2 = applyOperations(w1, [make({ vectorTiles: tiles(1, 0), terrainTiles: null })], { internal: true });
  assert.equal(w2.layers.build.items.filter((i) => i.kind === 'extrusion').length, 1, 'the old buildings are gone');
  assert.equal(w2.layers.ground.items.filter((i) => i.kind === 'ribbon' || i.id === 'terrain').length, 0, 'old roads and terrain are gone');
  assert.equal(w2.layers.ground.credit, undefined, 'no map data left on the ground layer, so no credit there');
  assert.ok(!w2.layers.build.credit.includes('Terrain'), 'the credit follows what is loaded now');
  assert.deepEqual(checkMapCredits(w2), []);
  const w3 = applyOperations(w1, [make({ clearOthers: true })], { internal: true });
  assert.ok(!ids(w3, 'build').includes('my-house') && !ids(w3, 'ground').includes('my-pond'));
  assert.deepEqual(w3.layers.cast.items, mine.layers.cast.items, 'cast, shoot and events layers are never touched');
  assert.equal(w1.layers.build.items.length, 1 + 3, 'the input world is never changed');
});
test('the store: one load is one undo step, undo and redo restore it exactly', () => {
  const store = createStore(createWorld('w'));
  const empty = JSON.stringify(store.getWorld());
  store.apply([make()], { internal: true });
  assert.deepEqual(store.historySize(), { undo: 1, redo: 0 });
  const loaded = JSON.stringify(store.getWorld());
  assert.ok(store.undo()); assert.equal(JSON.stringify(store.getWorld()), empty);
  assert.ok(store.redo()); assert.equal(JSON.stringify(store.getWorld()), loaded);
});
test('the words feature cannot reach load_map: a model that answers with it is refused', async () => {
  const store = createStore(createWorld('w'));
  const op = make();
  const nl = createNl({ store: { getWorld: () => store.getWorld(), apply: (ops) => store.apply(ops) }, complete: async () => JSON.stringify([op]) });
  const r = await nl.run('load kuala lumpur');
  assert.equal(r.ok, false); assert.equal(r.applied, 0);
  assert.match(r.error, /unknown operation "load_map"/);
  assert.equal(store.getWorld().layers.build.items.length, 0); assert.equal(store.canUndo(), false);
  // control: the same reply with an ordinary operation is applied, so the refusal above is about load_map and not about the harness
  const ok = createNl({ store: { getWorld: () => store.getWorld(), apply: (ops) => store.apply(ops) }, complete: async () => JSON.stringify([{ op: 'add_item', layer: 'build', id: 'h1', kind: 'house' }]) });
  assert.equal((await ok.run('add a house')).ok, true);
});
test('a world file with a malformed map item, or map data without a credit, is invalid', () => {
  const w = applyOperations(createWorld('w'), [make()], { internal: true });
  assert.deepEqual(validateWorld(w), []);
  const noCredit = clone(w); delete noCredit.layers.build.credit;
  assert.match(validateWorld(noCredit).join(';'), /layer "build" holds map_data but has no credit line/);
  const badItem = clone(w); badItem.layers.build.items[0].ring = [[0, 0], [1, 1]];
  assert.match(validateWorld(badItem).join(';'), /build item "map-b-0": ring must hold 3\.\.200 corners/);
  const badRoad = clone(w); badRoad.layers.ground.items.find((i) => i.kind === 'ribbon').width = -1;
  assert.match(validateWorld(badRoad).join(';'), /ground item "map-r-0": width/);
});
test('the editor app: loadMap draws trimeshes and terrain, selection and nudging work on a loaded building, undo takes it all back', () => {
  const app = createEditorApp({ adapter: memoryAdapter() });
  const before = app.getScene().meshes.length;
  const r = app.loadMap(make({ clearOthers: true }));
  assert.equal(r.ok, true); assert.match(r.message, /Loaded 3 buildings and 2 road pieces with terrain\. Undo takes it back\./);
  const sc = app.getScene();
  const tri = sc.meshes.filter((m) => m.type === 'trimesh');
  assert.equal(tri.length, 5); assert.equal(sc.meshes.filter((m) => m.type === 'terrain').length, 1); assert.equal(sc.meshes.length, 6);
  for (const m of tri) { assert.ok(m.trimesh.positions.length > 0 && m.trimesh.indices.length % 3 === 0); assert.ok(m.kind === 'extrusion' || m.kind === 'ribbon'); assert.equal(m.label, 'map_data'); }
  assert.notEqual(tri.find((m) => m.kind === 'extrusion').colour, tri.find((m) => m.kind === 'ribbon').colour);
  const b = tri.find((m) => m.kind === 'extrusion');
  assert.equal(app.getScene().meshes.find((m) => m.id === b.id).trimesh.positions, app.getScene().meshes.find((m) => m.id === b.id).trimesh.positions, 'same arrays for the same unchanged item');
  app.select('build', b.id);
  assert.match(app.selectedItem().kind, /extrusion/);
  const x0 = app.selectedItem().position[0];
  assert.equal(app.nudgeSelected(3, 0).ok, true);
  assert.equal(Math.round((app.selectedItem().position[0] - x0) * 100) / 100, 3);
  assert.equal(app.getScene().meshes.find((m) => m.id === b.id).selected, true);
  app.undo(); app.undo();
  assert.equal(app.getScene().meshes.length, before);
  assert.equal(app.loadMap({ op: 'add_item' }).ok, false);
  assert.equal(app.loadMap(null).ok, false);
  const bad = make(); bad.credit = 'x';
  assert.equal(app.loadMap(bad).ok, false); assert.equal(app.getScene().meshes.length, before, 'a refused load changes nothing');
});
function parseGlb(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let o = 12, json = null;
  while (o < u8.byteLength) { const len = dv.getUint32(o, true), type = dv.getUint32(o + 4, true); if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(u8.subarray(o + 8, o + 8 + len))); o += 8 + len; }
  return json;
}
test('GLB export of a loaded neighbourhood carries the credit and the official validator accepts it with no errors or warnings', async () => {
  const app = createEditorApp({ adapter: memoryAdapter() });
  app.loadMap(make({ clearOthers: true }));
  const e = app.exportGlb();
  assert.equal(e.ok, true);
  const json = parseGlb(e.bytes);
  const credit = app.credits();
  assert.equal(credit.length, 1);
  assert.deepEqual(json.asset.extras.credits, credit);
  assert.equal(json.asset.copyright, credit[0]);
  for (const t of ['OpenStreetMap contributors', 'ODbL', 'OpenFreeMap', 'OpenMapTiles', 'Mapterhorn']) assert.ok(json.asset.copyright.includes(t), t);
  assert.equal(json.nodes.length, 3 + 2 + 1, 'a node per building, per road piece and for the terrain (one material)');
  const validator = await import('gltf-validator');
  const rep = await validator.validateBytes(e.bytes);
  assert.equal(rep.issues.numErrors, 0, JSON.stringify(rep.issues.messages));
  assert.equal(rep.issues.numWarnings, 0, JSON.stringify(rep.issues.messages));
  // a world without map data exports with no credit at all
  const plain = createEditorApp({ adapter: memoryAdapter() }).exportGlb();
  assert.equal(parseGlb(plain.bytes).asset.extras, undefined);
});
test('save and load keep the map data and its credit', async () => {
  const adapter = memoryAdapter();
  const app = createEditorApp({ adapter });
  app.loadMap(make({ clearOthers: true }));
  const credit = app.credits();
  assert.equal((await app.save()).ok, true);
  const app2 = createEditorApp({ adapter });
  assert.equal((await app2.load()).ok, true);
  assert.deepEqual(app2.credits(), credit);
  assert.equal(app2.getScene().meshes.filter((m) => m.type === 'trimesh').length, 5);
  const text = saveWorld(applyOperations(createWorld('w'), [make()], { internal: true }));
  assert.deepEqual(loadWorld(text).layers.build.credit, make().credit, 'the file format round-trips the credit');
});
test('credit wording: the OpenFreeMap line carries OpenStreetMap and ODbL; the GeoNames line in mapplan agrees with the one in cities', () => {
  assert.ok(CREDIT_SOURCES.osm_ofm.text.includes('© OpenStreetMap contributors') && CREDIT_SOURCES.osm_ofm.text.includes('ODbL 1.0'));
  const g = CREDIT_SOURCES.geonames.text;
  for (const part of ['City data: GeoNames (geonames.org)', 'CC BY 4.0', 'creativecommons.org/licenses/by/4.0']) { assert.ok(g.includes(part), part); assert.ok(GEONAMES_CREDIT.includes(part), part); }
  assert.ok(!/https?:\/\//.test(g));
});
