// Shops, uses, guessed heights and roof direction on the map's buildings (src/mapshops.mjs, src/mapbuild.mjs with detail): on tiny made tiles
// and on the recorded Petaling Street box (test/fixtures/map/shops14-12820-8048.mvt).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFeatures, buildMap, SINK } from '../src/mapbuild.mjs';
import { shopType, pointUse, placeHash, rowFloors, wallHeight, MAX_SHOPS, PARAPET } from '../src/mapshops.mjs';
import { checkExtrusion, extrusionMesh, roofBox, areaOf, BUILDING_USES, SHOP_TYPES } from '../src/mapitems.mjs';
import { latLonToTileFloat } from '../src/elevation.mjs';
import { createWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { createStore } from '../src/editor/store.mjs';
import { worldToFragment, fragmentToWorld } from '../src/share.mjs';
import { saysMore } from '../site/editor/area-panel.js';
import { encodeTile, rect } from './helpers/mvt-encode.mjs';

// a made tile around the middle of the box: x east and y SOUTH in metres from the middle
const AREA = { lat: 3.144, lon: 101.6977, sideMetres: 300 }, Z = 14;
const mid = latLonToTileFloat(AREA.lat, AREA.lon, Z), TX = Math.floor(mid.x), TY = Math.floor(mid.y);
const cx = Math.round((mid.x - TX) * 4096), cy = Math.round((mid.y - TY) * 4096), M = 4096 / (40075016.686 * Math.cos(AREA.lat * Math.PI / 180) / 2 ** Z);
const px = (x, y) => [cx + Math.round(x * M), cy + Math.round(y * M)];
const R = (x0, y0, x1, y1) => rect(...px(x0, y0), ...px(x1, y1));
const bld = (ring, h = 5, more = {}) => ({ type: 'polygon', props: { render_height: h, ...more }, geometry: [ring] });
const poi = (x, y, cls, subclass = cls, more = {}) => ({ type: 'point', props: { class: cls, subclass, name: 'Never Stored', ...more }, geometry: [px(x, y)] });
const land = (cls, ring) => ({ type: 'polygon', props: { class: cls }, geometry: [ring] });
const made = ({ building = [], points = [], landuse = [] }, extra = {}) => buildFeatures([{ z: Z, x: TX, y: TY,
  bytes: encodeTile({ layers: [{ name: 'building', features: building }, { name: 'poi', features: points }, { name: 'landuse', features: landuse }] }) }], { ...AREA, detail: true, ...extra });
const walls = (b) => Math.round((b.y1 - b.y0 - SINK - (b.roof ?? PARAPET)) * 100) / 100;      // on flat ground

test('what sort of place a point is', () => {
  const of = (c, s = c) => shopType({ class: c, subclass: s });
  assert.deepEqual([of('restaurant'), of('fast_food', 'food_court'), of('cafe'), of('bakery'), of('ice_cream'), of('bar'), of('beer', 'pub'), of('grocery', 'marketplace'), of('shop', 'convenience')], ['f', 'f', 'c', 'c', 'c', 'b', 'b', 'g', 'g']);
  assert.deepEqual([of('clothing_store', 'bag'), of('shop', 'fabric'), of('shop', 'jewelry'), of('pharmacy'), of('hospital', 'clinic'), of('shop', 'optician'), of('lodging', 'hostel'), of('bank'), of('post', 'post_office'), of('office', 'company')], ['w', 'w', 'w', 'm', 'm', 'm', 'h', 'o', 'o', 'o']);
  assert.deepEqual([of('hairdresser'), of('laundry'), of('shop', 'massage'), of('shop', 'toys'), of('library', 'books'), of('alcohol_shop', 'alcohol')], ['r', 'r', 'r', 's', 's', 's']);
  for (const [c, s] of [['gate'], ['parking'], ['bus', 'bus_stop'], ['art_gallery', 'artwork'], ['toilets'], ['atm'], ['bollard'], ['post', 'post_box'], ['office', 'taxi'], ['shop', 'vacant'], ['constructor']]) assert.equal(of(c, s), null, `${c} ${s}`);
  for (const t of ['f', 'c', 'b', 'g', 'w', 'm', 'h', 'o', 'r', 's']) assert.ok(SHOP_TYPES.includes(t));
  assert.equal(pointUse({ class: 'place_of_worship', subclass: 'taoist' }), 'worship');
  assert.equal(pointUse({ class: 'town_hall', subclass: 'courthouse' }), 'public');
  assert.equal(pointUse({ class: 'cafe' }), null);
});

test('shops go to the building they are in, else the wall within 6 m; upstairs, far, doubled and other points do not count', () => {
  const f = made({
    building: [bld(R(0, 0, 10, 20), 12)],
    points: [poi(5, 5, 'cafe'), poi(5.6, 5, 'restaurant'), poi(14, 10, 'bank'), poi(30, 30, 'bar'), poi(2, 15, 'cafe', 'cafe', { level: 2 }), poi(2, 18, 'cafe', 'cafe', { level: -1 }),
      poi(8, 18, 'shop', 'shoes', { level: 0 }), poi(3, 10, 'parking'), poi(-400, 0, 'cafe')],
  });
  const b = f.buildings[0];
  assert.deepEqual(b.shops.map((s) => s[2]), ['c', 'o', 'w'], 'the second point 0.6 m from the first counts once');
  assert.ok(Math.abs(b.shops[0][0]) < 0.8 && Math.abs(b.shops[0][1] + 5) < 0.8, `metres from the middle of the building: ${b.shops[0]}`);
  for (const s of b.shops) for (const v of s.slice(0, 2)) assert.equal(Math.round(v * 10) / 10, v);
  assert.equal(f.report.shops, 3); assert.equal(f.report.shopBuildings, 1); assert.equal(f.report.shopsDropped, 1, 'the bar 22 m away; the point outside the box is not counted');
  assert.equal(JSON.stringify(f).includes('Never Stored'), false, 'no shop name is kept');
});

test('a point in the margin of a tile counts only in the tile it lies in; at most 60 shops a building', () => {
  const f = made({ building: [bld(R(-40, -40, 40, 40), 12)], points: [{ type: 'point', props: { class: 'cafe', subclass: 'cafe' }, geometry: [[-10, cy], [4096, cy]] }] });
  assert.equal(f.report.shops, 0);
  const many = [];
  for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) many.push(poi(-32 + i * 8, -32 + j * 8, 'cafe'));
  const g = made({ building: [bld(R(-40, -40, 40, 40), 12)], points: many });
  assert.equal(g.buildings[0].shops.length, MAX_SHOPS); assert.equal(g.report.shopsDropped, 81 - MAX_SHOPS);
});

test('what a building is used for', () => {
  const one = (ring, points = [], landuse = []) => made({ building: [bld(ring, 12)], points, landuse }).buildings[0].use;
  const small = R(0, 0, 10, 20), big = R(0, 0, 30, 30);
  assert.equal(one(small), undefined, 'the map does not say');
  assert.equal(one(small, [poi(5, 5, 'place_of_worship', 'taoist')], [land('commercial', big)]), 'worship');
  assert.equal(one(big, [poi(5, 5, 'lodging', 'hotel')], [land('commercial', big)]), 'hotel');
  assert.equal(one(small, [poi(5, 5, 'lodging', 'hotel')]), undefined, 'a small guest house is only a shop front');
  assert.equal(one(small, [poi(5, 5, 'museum')]), 'public');
  assert.equal(one(small, [], [land('school', big)]), 'public');
  assert.equal(one(small, [], [land('industrial', big)]), 'factory');
  assert.equal(one(small, [], [land('retail', big)]), 'shops');
  assert.equal(one(small, [poi(2, 5, 'cafe'), poi(8, 15, 'bank')]), 'shops');
  assert.equal(one(small, [], [land('residential', big)]), 'home');
  assert.equal(one(small, [poi(5, 5, 'office', 'company')]), 'office');
  assert.equal(one(small, [], [land('retail', R(40, 40, 60, 60))]), undefined, 'land that is not under the middle');
  for (const u of ['worship', 'hotel', 'public', 'factory', 'shops', 'home', 'office']) assert.ok(BUILDING_USES.includes(u));
});

test('heights: only a building the map has none for is guessed; a row of touching houses gets one height, the same every time', () => {
  const row = Array.from({ length: 8 }, (_, i) => bld(R(-40 + i * 6, 0, -34 + i * 6, 20)));
  const layers = { building: [...row, bld(R(40, 40, 50, 60), 21), bld(R(60, 40, 70, 60), 5, { render_min_height: 3 })] };
  const f = made(layers), houses = f.buildings.slice(0, 8);
  assert.equal(f.report.guessedHeights, 8);
  assert.ok(houses.every((b) => b.guess === true));
  assert.equal(new Set(houses.map(walls)).size, 1, 'one height for the row');
  assert.ok([wallHeight(2), wallHeight(3)].includes(walls(houses[0])), `2 or 3 floors, got walls of ${walls(houses[0])} m`);
  assert.equal(f.buildings[8].guess, undefined); assert.equal(f.buildings[8].y1, 21);
  assert.equal(f.buildings[9].guess, undefined, 'a part that starts above the ground is left as it is'); assert.equal(f.buildings[9].y1, 5);
  assert.deepEqual(made(layers).buildings, f.buildings);
  // a smaller box of the same place gives the same answer
  assert.deepEqual(made(layers, { sideMetres: 120 }).buildings.slice(0, 8).map(walls), houses.map(walls));
  const plain = made(layers, { detail: false });
  assert.ok(plain.buildings.every((b) => b.guess === undefined && b.use === undefined && b.shops === undefined && b.ridge === undefined));
  assert.equal('guessedHeights' in plain.report, false);
});

test('heights: a shed has one floor, a lone small house one or two, a very large roof two tall floors, and walls never end below their floors', () => {
  const f = made({ building: [bld(R(-100, -100, -95, -95)), bld(R(0, 0, 8, 12)), bld(R(40, -90, 90, -40))] });
  const [shed, house, large] = f.buildings;
  assert.equal(walls(shed), wallHeight(1));
  assert.ok([wallHeight(1), wallHeight(2)].includes(walls(house)));
  assert.equal(walls(large), 9); assert.equal(large.roof, undefined);
  for (const b of f.buildings) assert.equal(checkExtrusion(b), null);
});

test('how many floors: shops, shop land or three narrow houses give 2 or 3; the hash is steady', () => {
  const facts = { size: 1, narrow: 1, shops: false, commercial: false, area: 100 };
  const over = (more) => new Set(Array.from({ length: 200 }, (_, i) => rowFloors({ ...facts, ...more, key: [i * 17, i * 31] })));
  assert.deepEqual([...over({})].sort(), [1, 2]);
  assert.deepEqual([...over({ shops: true })].sort(), [2, 3]);
  assert.deepEqual([...over({ commercial: true })].sort(), [2, 3]);
  assert.deepEqual([...over({ size: 4, narrow: 3 })].sort(), [2, 3]);
  assert.deepEqual([...over({ size: 2, narrow: 0 })], [2]);
  assert.deepEqual([...over({ area: 500 })], [2]);
  assert.equal(placeHash(52000000, 33000000), placeHash(52000000, 33000000));
});

test('roofs: a house with neighbours against its long sides has its ridge across; one alone, or back to back, does not', () => {
  const terrace = made({ building: [0, 1, 2].map((i) => bld(R(-9 + i * 6, 0, -3 + i * 6, 20))) }).buildings;
  assert.ok(terrace.every((b) => b.roof && b.ridge === 'across'), JSON.stringify(terrace.map((b) => [b.roof, b.ridge])));
  const alone = made({ building: [bld(R(0, 0, 6, 20))] }).buildings[0];
  assert.equal(alone.ridge, undefined);
  const backs = made({ building: [bld(R(0, 0, 6, 20)), bld(R(0, 20, 6, 40))] }).buildings;
  assert.ok(backs.every((b) => b.ridge === undefined));
  // the mesh: the ridge (the highest points) lies along the shorter side when across, along the longer one otherwise
  const span = (it) => { const m = extrusionMesh(it), top = [];
    for (let i = 0; i < m.positions.length; i += 3) if (Math.abs(m.positions[i + 1] - it.y1) < 1e-3) top.push([m.positions[i], m.positions[i + 2]]);
    return [0, 1].map((k) => Math.max(...top.map((p) => p[k])) - Math.min(...top.map((p) => p[k]))); };
  const [ax, az] = span(terrace[1]), [bx, bz] = span(alone);
  assert.ok(ax > 4 && az < 1, `across: ${ax} x ${az}`);
  assert.ok(bz > 18 && bx < 1, `along: ${bx} x ${bz}`);
  const r = roofBox(alone.ring), s = roofBox(alone.ring, true);
  assert.equal(s.hl, r.hw); assert.equal(s.hw, r.hl);
});

test('the checks of the new fields, in plain words', () => {
  const ok = { id: 'map-b-0', kind: 'extrusion', label: 'map_data', position: [0, 0, 0], ring: [[0, 0], [5, 0], [5, 9], [0, 9]], y0: -1, y1: 8, roof: 1 };
  assert.equal(checkExtrusion({ ...ok, use: 'shops', shops: [[1, 2, 'f']], guess: true, ridge: 'across' }), null);
  const bad = (more, re) => assert.match(checkExtrusion({ ...ok, ...more }), re);
  bad({ use: 'castle' }, /use must be one of/);
  bad({ shops: 'cafe' }, /at most 60/);
  bad({ shops: Array.from({ length: 61 }, () => [0, 0, 'c']) }, /at most 60/);
  bad({ shops: [[1, 2, 'z']] }, /every shop/);
  bad({ shops: [[1, NaN, 'c']] }, /every shop/);
  bad({ guess: 'yes' }, /guess/);
  bad({ ridge: 'along' }, /ridge/);
  bad({ ridge: 'across', roof: undefined }, /ridge/);
});

test('the sentences under the Load button, singular and plural', () => {
  assert.deepEqual(saysMore({ shops: 1, guessedHeights: 1 }), ['1 shop, cafe or other place from the map is on the buildings.', 'The map has no height for 1 building, so its height is our guess.']);
  assert.deepEqual(saysMore({ shops: 12, guessedHeights: 7 }), ['12 shops, cafes and other places from the map are on the buildings.', 'The map has no height for 7 buildings, so theirs is our guess.']);
  assert.deepEqual(saysMore({ shops: 0, guessedHeights: 0 }), []);
  assert.deepEqual(saysMore({ streetRoofs: 1 }), ['1 covered street got a roof on posts, which is our guess.']);
  assert.deepEqual(saysMore({ roofs: 2, streetRoofs: 3, shops: 1 }), ['2 small houses got a pitched roof, which is our guess.', '3 covered streets got a roof on posts, which is our guess.', '1 shop, cafe or other place from the map is on the buildings.']);
  assert.deepEqual(saysMore({ streetRoofs: 0 }), []);
});

const bytes = new Uint8Array(readFileSync(new URL('./fixtures/map/shops14-12820-8048.mvt', import.meta.url)));
const REAL = [{ z: 14, x: 12820, y: 8048, bytes }];

test('recorded Petaling Street: shops, uses and rows of shop houses, kept through load, save and a share link', () => {
  assert.ok(bytes.length < 60 * 1024);
  const { op, report } = buildMap({ ...AREA, vectorTiles: REAL, surroundings: true, detail: true, clearOthers: true });
  // updated: two long thin outlines with no height that a street runs through are now roofs on posts, cut into 19 and 2 pieces (226 - 2 + 21 = 245).
  // They held three places: one of them has no other building within 6 m (214 - 1 = 213 shops, 18 + 1 dropped), the other two went to neighbours
  // that had shops already (161 - 2 = 159). They are no longer buildings with a guessed number of floors (106 - 2 = 104).
  assert.equal(op.buildings.length, 245); assert.equal(report.buildings, 226, 'a roof in pieces is counted once'); assert.equal(report.shops, 213); assert.equal(report.shopBuildings, 159); assert.equal(report.shopsDropped, 19); assert.equal(report.guessedHeights, 104);
  assert.equal(report.streetRoofs, 2);
  const roofs = op.buildings.filter((b) => b.bottom);
  assert.equal(roofs.length, 21);
  for (const b of roofs) {
    assert.ok(b.y0 > 0 && b.y1 > b.y0, `${b.id} is raised above the flat ground`);
    assert.equal(b.guess, true); assert.equal(b.use, undefined); assert.equal(b.shops, undefined); assert.equal(b.roof, undefined);
  }
  assert.equal(new Set(op.buildings.map((b) => b.id)).size, op.buildings.length, 'ids are unique');
  // without detail the same two outlines are plain blocks: the pieces cover what they covered
  const plain = buildMap({ ...AREA, vectorTiles: REAL, surroundings: true, detail: false, clearOthers: true }).op.buildings;
  const size = (list) => list.reduce((n, b) => n + Math.abs(areaOf(b.ring)), 0);
  for (const [id, pieces] of [['map-b-0', roofs.filter((b) => !['map-b-47', 'map-b-244'].includes(b.id))], ['map-b-47', roofs.filter((b) => ['map-b-47', 'map-b-244'].includes(b.id))]]) {
    const old = size(plain.filter((b) => b.id === id));
    assert.equal(pieces.length, id === 'map-b-0' ? 19 : 2);
    assert.ok(old > 100 && Math.abs(size(pieces) - old) < old * 0.02, `${id}: ${size(pieces)} of ${old}`);
  }
  assert.equal(op.buildings.reduce((n, b) => n + (b.shops?.length ?? 0), 0), report.shops);
  assert.ok(op.buildings.filter((b) => b.use === 'shops').length > 150);
  for (const b of op.buildings) { assert.equal(checkExtrusion(b), null); extrusionMesh(b); }
  const guessed = op.buildings.filter((b) => b.guess && !b.bottom);   // updated: a roof over a street is a guess too, but has no floors
  assert.equal(guessed.length, report.guessedHeights);
  assert.ok(guessed.filter((b) => [wallHeight(2), wallHeight(3)].includes(walls(b))).length > 0.9 * guessed.length, 'shop houses of 2 and 3 floors');
  assert.ok(guessed.some((b) => b.ridge === 'across'));
  const store = createStore(createWorld('p'));
  assert.notEqual(store.apply([op], { internal: true }).ok, false);
  const w = store.getWorld(), kept = (x) => x.layers.build.items.map((b) => [b.use, b.shops, b.guess, b.ridge]);
  assert.deepEqual(kept(w).map((k) => k[1]), op.buildings.map((b) => b.shops));
  const text = saveWorld(w), again = loadWorld(text).world ?? loadWorld(text);
  assert.deepEqual(kept(again), kept(w));
  assert.deepEqual(kept(fragmentToWorld(worldToFragment(w)).world ?? fragmentToWorld(worldToFragment(w))), kept(w));
});
