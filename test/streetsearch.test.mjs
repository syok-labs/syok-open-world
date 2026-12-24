import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeName, midpointAlong, createStreetCollector, searchStreets, flyTo, MIN_QUERY, MAX_STREETS } from '../src/streetsearch.mjs';
import { buildFeatures, buildMap } from '../src/mapbuild.mjs';
import { makeProjection } from '../src/geo.mjs';
import { latLonToTileFloat, tileToLatLon } from '../src/elevation.mjs';
import { encodeTile } from './helpers/mvt-encode.mjs';

const KL = { lat: 3.139, lon: 101.6869, sideMetres: 500 };
const proj = makeProjection(KL.lat, KL.lon);
const TILES = [{ z: 14, x: 12819, y: 8048 }, { z: 14, x: 12819, y: 8049 }];
const px = (t, east, north) => { const ll = proj.toLatLon(east, north), f = latLonToTileFloat(ll.lat, ll.lon, 14); return [Math.round((f.x - t.x) * 4096), Math.round((f.y - t.y) * 4096)]; };
const which = (n) => TILES.find((t) => { const nw = tileToLatLon(t.x, t.y, 14), se = tileToLatLon(t.x + 1, t.y + 1, 14); const ll = proj.toLatLon(0, n); return ll.lat <= nw.lat && ll.lat > se.lat; });
const named = (t, name, east0, north, east1, props = {}) => ({ type: 'line', props: { name, class: 'tertiary', ...props }, geometry: [[px(t, east0, north), px(t, east1, north)]] });
const tile = (t, nameFeatures = [], roads = []) => ({ ...t, bytes: encodeTile({ layers: [{ name: 'building', features: [] }, { name: 'transportation', features: roads }, { name: 'transportation_name', features: nameFeatures }] }) });
const noName = (t) => ({ ...t, bytes: encodeTile({ layers: [{ name: 'building', features: [] }, { name: 'transportation', features: [] }] }) });

test('normalizeName: case, accents and spaces do not matter', () => {
  assert.equal(normalizeName('  JALAN   Pudú '), 'jalan pudu');
  assert.equal(normalizeName('Rue de l’Église'), 'rue de l’eglise');
  assert.equal(normalizeName(undefined), '');
  assert.equal(normalizeName(42), '42');
});
test('midpointAlong lies on the line, half way by length, not at the average of the corners', () => {
  assert.deepEqual(midpointAlong([[0, 0], [10, 0]]), [5, 0]);
  const m = midpointAlong([[0, 0], [10, 0], [10, 2], [10, 4]]);   // length 14, half = 7 along the first leg
  assert.deepEqual(m, [7, 0]);
  assert.deepEqual(midpointAlong([[3, 4], [3, 4]]), [3, 4]);
  assert.equal(midpointAlong([]), null);
});
test('collector: pieces of one name merge whatever the case, the longest piece decides the point, bad input is ignored', () => {
  const c = createStreetCollector();
  c.add('Jalan Tun Razak', 'primary', [[0, 0], [10, 0]]);
  c.add(['JALAN TUN RAZAK', 'Tun Razak Road'], 'secondary', [[0, 50], [100, 50]]);
  c.add('Jalan Pudu', 'minor', [[0, 0], [30, 0]]);
  c.add('', 'minor', [[0, 0], [1, 0]]); c.add(null, 'minor', [[0, 0], [1, 0]]); c.add('One point', 'minor', [[0, 0]]); c.add('x'.repeat(500), 'minor', [[0, 0], [1, 0]]);
  const l = c.list();
  assert.deepEqual(l.map((s) => [s.name, s.class, s.length]), [['JALAN TUN RAZAK', 'secondary', 110], ['Jalan Pudu', 'minor', 30]]);
  assert.deepEqual([l[0].x, l[0].z], [50, 50]);
  assert.ok(l[0].keys.includes('tun razak road'));
});
test('collector keeps at most MAX_STREETS names and counts what it dropped', () => {
  const c = createStreetCollector();
  for (let i = 0; i < MAX_STREETS + 7; i++) c.add('Street ' + i, 'minor', [[0, 0], [1, 0]]);
  assert.equal(c.list().length, MAX_STREETS); assert.equal(c.dropped, 7);
  c.add('Street 3', 'minor', [[0, 0], [5, 0]]);               // a known name still merges when full
  assert.equal(c.dropped, 7);
});
test('search ranks exact, then prefix, then contains; longer street first inside a rank; one result per name', () => {
  const c = createStreetCollector();
  const add = (n, len) => c.add(n, 'minor', [[0, 0], [len, 0]]);
  add('Jalan Raja', 50); add('Jalan Raja Chulan', 300); add('Lorong Raja Muda', 200); add('Raja', 10); add('Jalan Pudu', 90); add('JALAN RAJA', 20);
  const s = c.list();
  assert.deepEqual(searchStreets(s, 'raja').map((r) => [r.name, r.rank]), [['Raja', 0], ['Jalan Raja Chulan', 2], ['Lorong Raja Muda', 2], ['Jalan Raja', 2]]);
  assert.deepEqual(searchStreets(s, 'JALAN RAJA').map((r) => [r.name, r.rank]), [['Jalan Raja', 0], ['Jalan Raja Chulan', 1]]);
  assert.deepEqual(searchStreets(s, 'jalan').map((r) => r.name), ['Jalan Raja Chulan', 'Jalan Pudu', 'Jalan Raja']);
  assert.deepEqual(searchStreets(s, 'jalan').map((r) => r.rank), [1, 1, 1]);
});
test('search: accents and case are ignored in both the query and the names, aliases match, short or empty text finds nothing, limit holds', () => {
  const c = createStreetCollector();
  c.add(['Jalan Pudú', 'Pudu Road'], 'minor', [[0, 0], [10, 0]]);
  for (let i = 0; i < 12; i++) c.add('Jalan Bukit ' + i, 'minor', [[0, 0], [10 + i, 0]]);
  const s = c.list();
  assert.equal(searchStreets(s, 'pudu')[0].name, 'Jalan Pudú');
  assert.equal(searchStreets(s, 'PUDÚ ROAD')[0].name, 'Jalan Pudú');
  assert.equal(searchStreets(s, 'jalan pudu')[0].rank, 0);
  assert.deepEqual(searchStreets(s, ''), []); assert.deepEqual(searchStreets(s, 'j'), []); assert.deepEqual(searchStreets(s, '   '), []);
  assert.equal(MIN_QUERY, 2);
  assert.equal(searchStreets(s, 'bukit').length, 8);
  assert.equal(searchStreets(s, 'bukit', { limit: 3 }).length, 3);
  assert.deepEqual(searchStreets(s, 'bukit', { limit: 0 }), []);
  assert.deepEqual(searchStreets(s, 'zzzz'), []);
  assert.deepEqual(searchStreets(null, 'bukit'), []);
});
test('flyTo keeps the viewing direction, clamps the distance, and refuses non-numbers', () => {
  const r = flyTo({ x: 100, y: 50, z: 100 }, { x: 0, y: 0, z: 0 }, { x: 10, y: 2, z: -20 });
  const d = Math.hypot(r.position.x - 10, r.position.y - 2, r.position.z + 20);
  assert.ok(Math.abs(d - 150) < 1e-9, `distance ${d}`);
  assert.deepEqual(r.target, { x: 10, y: 2, z: -20 });
  const near = flyTo({ x: 1, y: 1, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 5, y: 0, z: 5 });
  assert.ok(Math.abs(Math.hypot(near.position.x - 5, near.position.y, near.position.z - 5) - 40) < 1e-9);
  const same = flyTo({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 });
  assert.ok(same.position.y > 1);
  assert.throws(() => flyTo({ x: NaN, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }));
  assert.throws(() => flyTo(null, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }));
});

test('buildFeatures reads transportation_name: names, scene coordinates, merged across the tile seam, cut to the box, other features skipped', () => {
  const N = which(200), S = which(-100), other = (t) => TILES.find((x) => x !== t);
  assert.notEqual(N, S, 'north 200 and north -100 lie in different tiles');
  const f = buildFeatures([
    tile(N, [named(N, 'Jalan Tun Razak', -100, 200, 100), named(N, 'Far Away Road', 400, 200, 600), { type: 'point', props: { name: 'A Point' }, geometry: [px(N, 0, 200)] }, { type: 'line', props: { class: 'minor' }, geometry: [[px(N, 0, 190), px(N, 50, 190)]] }]),
    tile(S, [named(S, 'jalan tun razak', -50, -100, 50), named(S, 'Lorong Ünik', 0, -150, 40, { name_en: 'Unique Lane' })]),
  ], KL);
  assert.deepEqual(f.streets.map((s) => s.name).sort(), ['Jalan Tun Razak', 'Lorong Ünik']);
  const razak = f.streets.find((s) => s.name === 'Jalan Tun Razak');
  assert.ok(Math.abs(razak.x) < 1 && Math.abs(razak.z + 200) < 1, `${razak.x},${razak.z}`);   // longest piece: 200 m at north 200 = scene z -200
  assert.equal(razak.y, 0); assert.equal(razak.class, 'tertiary');
  assert.ok(razak.length >= 290 && razak.length <= 310, `${razak.length}`);
  assert.deepEqual(searchStreets(f.streets, 'unique lane').map((s) => s.name), ['Lorong Ünik']);
  assert.deepEqual(searchStreets(f.streets, 'unik').map((s) => s.name), ['Lorong Ünik']);
  assert.ok(!f.streets.some((s) => /Far Away|Point/.test(s.name)));
});
test('buildFeatures: a tile without the name layer gives an empty street list, and the roads and buildings are unchanged by the new layer', () => {
  const [a, b] = TILES;
  const plain = buildFeatures([noName(a), noName(b)], KL);
  assert.deepEqual(plain.streets, []);
  const withNames = buildFeatures([tile(a, [named(a, 'X Road', 0, 0, 50)]), tile(b)], KL);
  assert.deepEqual(withNames.roads, plain.roads); assert.deepEqual(withNames.buildings, plain.buildings);
  assert.deepEqual(withNames.report, plain.report);
});
test('buildMap hands the street list back beside the operation, and the operation does not carry it into the world', () => {
  const a = which(0), b = TILES.find((x) => x !== a), road = (t) => [{ type: 'line', props: { class: 'minor' }, geometry: [[px(t, -50, 0), px(t, 50, 0)]] }];
  const r = buildMap({ ...KL, vectorTiles: [tile(a, [named(a, 'Jalan Satu', -50, 0, 50)], road(a)), tile(b)], terrainTiles: null });
  assert.equal(r.streets.length, 1);
  assert.ok(!('streets' in r.op) && !JSON.stringify(r.op).includes('Jalan Satu'));
});
test('the recorded Kuala Lumpur tiles have no name layer: the street list is empty and nothing throws', () => {
  const read = (f) => new Uint8Array(readFileSync(new URL('./fixtures/map/' + f, import.meta.url)));
  const f = buildFeatures([{ ...TILES[0], bytes: read('v14-12819-8048.mvt') }, { ...TILES[1], bytes: read('v14-12819-8049.mvt') }], KL);
  assert.deepEqual(f.streets, []); assert.equal(f.buildings.length, 43);
});

// ---- the shipped page copies ----
const site = (p) => readFileSync(new URL('../site/' + p, import.meta.url), 'utf8');
test('site: the module copy is byte for byte, the panel and editor use it, and no new network call, host or file name is introduced', () => {
  assert.equal(site('editor/src/streetsearch.mjs'), readFileSync(new URL('../src/streetsearch.mjs', import.meta.url), 'utf8'));
  const panel = site('editor/area-panel.js'), ed = site('editor/editor.js'), mod = site('editor/src/streetsearch.mjs');
  assert.match(panel, /from '\.\/src\/streetsearch\.mjs'/); assert.match(ed, /import \{ flyTo \} from '\.\/src\/streetsearch\.mjs'/);
  for (const t of [panel, mod]) assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b|import\s*\(/.test(t));
  assert.match(panel, /new CustomEvent\('syok:fly-to'/); assert.match(ed, /addEventListener\('syok:fly-to'/);
  const h = site('index.html');
  assert.ok(!/street/i.test(h), 'the page file itself is unchanged: the box is drawn by the Area panel');
});
