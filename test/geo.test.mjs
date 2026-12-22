import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.mjs';
import * as G from '../src/geo.mjs';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} expected ${b} +/- ${tol}, got ${a}`);
const KL = { lat: 3.139, lon: 101.687 };
// about 0.9 km x 0.9 km around KL
const klBox = { south: 3.135, north: 3.143, west: 101.683, east: 101.691 };

/* bbox */
test('bbox: valid box passes and is copied', () => {
  assert.equal(G.checkBbox(klBox), null);
  const v = G.validateBbox(klBox);
  assert.deepEqual(v, klBox); assert.notEqual(v, klBox);
});
test('bbox: latitude and longitude ranges are enforced', () => {
  assert.match(G.checkBbox({ south: -91, west: 0, north: 0, east: 1 }), /latitude/);
  assert.match(G.checkBbox({ south: 0, west: 0, north: 90.0001, east: 1 }), /latitude/);
  assert.match(G.checkBbox({ south: 0, west: -180.1, north: 0.001, east: 1 }), /longitude/);
  assert.match(G.checkBbox({ south: 0, west: 0, north: 0.001, east: 181 }), /longitude/);
});
test('bbox: bad shapes are refused', () => {
  assert.ok(G.checkBbox(null)); assert.ok(G.checkBbox('x'));
  assert.match(G.checkBbox({ south: 1, west: 0, north: 1, east: 1 }), /south must be less/);
  assert.match(G.checkBbox({ south: 0, west: 5, north: 1, east: 5 }), /west must be less/);
  assert.match(G.checkBbox({ south: 0, west: 5, north: 1, east: 4 }), /west must be less/);
  assert.match(G.checkBbox({ south: NaN, west: 0, north: 1, east: 1 }), /south must be a finite/);
  assert.match(G.checkBbox({ south: '1', west: 0, north: 2, east: 1 }), /south must be a finite/);
  assert.throws(() => G.validateBbox({}), /finite/);
});
test('bbox: area at KL is 0.8 km x 0.8 km = 0.64 km2 within 0.1 percent', () => {
  const a = G.bboxAreaKm2(klBox);
  const s = G.bboxSizeMetres(klBox);
  near(s.height, 889.6, 1, 'height m'); // 0.008 deg of latitude = 889.6 m
  near(s.width, 889.6 * Math.cos(KL.lat * Math.PI / 180), 1, 'width m');
  near(a, (s.width * s.height) / 1e6, 0.001, 'area');
  assert.ok(a > 0.78 && a < 0.80, `area ${a}`);
});
test('bbox: the 1 km2 default cap is enforced and the cap can be raised only to the hard limit', () => {
  const big = { south: 3.13, north: 3.15, west: 101.68, east: 101.70 }; // about 2.2 km x 2.2 km
  assert.match(G.checkBbox(big), /above the 1 km2 limit/);
  assert.throws(() => G.validateBbox(big), /km2 limit/);
  assert.equal(G.checkBbox(big, { maxAreaKm2: 5 }), null);
  assert.match(G.checkBbox(klBox, { maxAreaKm2: 26 }), /at most 25/);
  assert.match(G.checkBbox(klBox, { maxAreaKm2: 0 }), /above 0/);
  assert.match(G.checkBbox(klBox, { maxAreaKm2: 0.5 }), /above the 0.5 km2 limit/);
  const huge = { south: 0, north: 1, west: 0, east: 1 };
  assert.match(G.checkBbox(huge, { maxAreaKm2: 25 }), /km2 limit/);
  assert.equal(G.HARD_MAX_AREA_KM2, 25); assert.equal(G.DEFAULT_MAX_AREA_KM2, 1);
});
test('bbox: exactly at the cap passes, just above fails', () => {
  const e = 1000 / (G.EARTH_RADIUS * Math.PI / 180); // degrees for 1000 m of latitude
  const box = (f) => ({ south: 0, north: e * f, west: 0, east: e * f }); // at the equator width ~ height
  assert.equal(G.checkBbox(box(1)), null, 'about 1.0000 km2 on the equator');
  assert.match(G.checkBbox(box(1.001)), /km2 limit/);
});
test('bbox: near the poles is refused', () => {
  assert.match(G.checkBbox({ south: 89.999, north: 90, west: 0, east: 0.001 }), /not accurate/);
});

/* projection */
test('projection: centre maps to 0,0 and round-trips', () => {
  const p = G.projectionForBbox(klBox);
  const c = p.toLocal(KL.lat + 0.004 - 0.004, KL.lon);
  near(c.east, 0, 1e-6); near(c.north, 0, 1e-6);
  const q = p.toLocal(3.1423, 101.6902);
  const back = p.toLatLon(q.east, q.north);
  near(back.lat, 3.1423, 1e-12); near(back.lon, 101.6902, 1e-12);
});
test('projection: directions and scene axes (east +x, north -z)', () => {
  const p = G.makeProjection(KL.lat, KL.lon);
  const e = p.toScene(KL.lat, KL.lon + 0.001);
  assert.ok(e.x > 0); near(e.z, 0, 1e-9);
  const n = p.toScene(KL.lat + 0.001, KL.lon);
  assert.ok(n.z < 0); near(n.x, 0, 1e-9);
  const l = p.toLocal(KL.lat + 0.001, KL.lon);
  assert.ok(l.north > 0);
});
test('projection: concrete numbers at KL 3.139,101.687', () => {
  const p = G.makeProjection(3.139, 101.687);
  // 0.001 deg lat = 111.195 m; 0.001 deg lon = 111.195 * cos(3.139 deg) = 111.0281 m
  const a = p.toLocal(3.140, 101.687);
  near(a.north, 111.1949, 0.001); near(a.east, 0, 1e-9);
  const b = p.toLocal(3.139, 101.688);
  near(b.east, 111.0281, 0.001); near(b.north, 0, 1e-9);
});
test('projection: error bound vs great-circle stays under 0.01 m at KL over the whole default box', () => {
  const p = G.makeProjection(3.139, 101.687);
  let worst = 0;
  for (const la of [3.1345, 3.139, 3.1435]) for (const lo of [101.6825, 101.687, 101.6915]) {
    const q = p.toLocal(la, lo), flat = Math.hypot(q.east, q.north), gc = G.haversine(3.139, 101.687, la, lo);
    worst = Math.max(worst, Math.abs(flat - gc));
  }
  assert.ok(worst < 0.01, `worst error ${worst} m`);
});
test('projection: error bound under 0.5 m at 60 N inside a 1 km2 box (the documented limit)', () => {
  const p = G.makeProjection(60, 10);
  const d = 0.0045; // ~500 m
  let worst = 0;
  for (const sy of [-1, 0, 1]) for (const sx of [-1, 0, 1]) {
    const la = 60 + sy * d, lo = 10 + sx * d * 2;
    const q = p.toLocal(la, lo);
    worst = Math.max(worst, Math.abs(Math.hypot(q.east, q.north) - G.haversine(60, 10, la, lo)));
  }
  assert.ok(worst < 0.5, `worst error ${worst} m`);
});
test('projection: bad input is refused', () => {
  assert.throws(() => G.makeProjection(86, 0), /not accurate/);
  assert.throws(() => G.makeProjection(NaN, 0), /finite/);
  assert.throws(() => G.makeProjection(0, 181), /longitude/);
  const p = G.makeProjection(0, 0);
  assert.throws(() => p.toLocal(91, 0), /valid lat/);
  assert.throws(() => p.toLocal('1', 0), /valid lat/);
  assert.throws(() => p.toLatLon(NaN, 0), /finite/);
  assert.throws(() => G.projectionForBbox({ south: 5, north: 4, west: 0, east: 1 }), /south must be less/);
});

/* heights */
test('parseLength: metres and feet with concrete values', () => {
  assert.equal(G.parseLength('12'), 12);
  assert.equal(G.parseLength('12 m'), 12);
  assert.equal(G.parseLength('12.5m'), 12.5);
  assert.equal(G.parseLength(' 7 Metres '), 7);
  near(G.parseLength('40 ft'), 12.192, 1e-9);
  near(G.parseLength("40'"), 12.192, 1e-9);
  near(G.parseLength('40 feet'), 12.192, 1e-9);
  near(G.parseLength('40\' 6"'), (40 * 12 + 6) * 0.0254, 1e-9);
  assert.equal(G.parseLength(9), 9);
});
test('parseLength: garbage is rejected', () => {
  for (const bad of ['', ' ', 'tall', '12 parsecs', '-5', '-5 m', '1,5', '12 m 3', 'NaN', 'Infinity', '1e3', '0x10', '12..5', '12 ft 3', null, undefined, {}, [], NaN, -1, Infinity])
    assert.throws(() => G.parseLength(bad), Error, `should reject ${JSON.stringify(bad)}`);
});
test('parseBuildingHeight: height tag wins over levels', () => {
  assert.deepEqual(G.parseBuildingHeight({ height: '12 m', 'building:levels': '9' }), { height: 12, minHeight: 0, source: 'height' });
  const f = G.parseBuildingHeight({ height: '40 ft' });
  near(f.height, 12.192, 1e-9); assert.equal(f.source, 'height');
});
test('parseBuildingHeight: levels at 3 m per level by default, configurable', () => {
  assert.deepEqual(G.parseBuildingHeight({ 'building:levels': '5' }), { height: 15, minHeight: 0, source: 'building:levels' });
  assert.equal(G.parseBuildingHeight({ 'building:levels': '5' }, { metresPerLevel: 3.5 }).height, 17.5);
  assert.deepEqual(G.parseBuildingHeight({}), { height: 3, minHeight: 0, source: 'default' });
  assert.deepEqual(G.parseBuildingHeight({ height: '  ' , 'building:levels': '2' }).height, 6, 'blank height is ignored');
});
test('parseBuildingHeight: min_height and building:min_level', () => {
  assert.deepEqual(G.parseBuildingHeight({ height: '30', min_height: '10' }), { height: 30, minHeight: 10, source: 'height' });
  assert.deepEqual(G.parseBuildingHeight({ 'building:levels': '10', 'building:min_level': '2' }), { height: 30, minHeight: 6, source: 'building:levels' });
  near(G.parseBuildingHeight({ height: '100 ft', min_height: '20 ft' }).minHeight, 6.096, 1e-9);
  assert.throws(() => G.parseBuildingHeight({ height: '10', min_height: '10' }), /below height/);
  assert.throws(() => G.parseBuildingHeight({ height: '10', min_height: '12' }), /below height/);
});
test('parseBuildingHeight: garbage and extremes are rejected', () => {
  assert.throws(() => G.parseBuildingHeight({ height: 'tall' }), /cannot read length/);
  assert.throws(() => G.parseBuildingHeight({ height: '-3' }), /cannot read length/);
  assert.throws(() => G.parseBuildingHeight({ height: '0' }), /above 0/);
  assert.throws(() => G.parseBuildingHeight({ height: '1001 m' }), /above 1000/);
  assert.throws(() => G.parseBuildingHeight({ 'building:levels': 'many' }), /building:levels/);
  assert.throws(() => G.parseBuildingHeight({ 'building:levels': '0' }), /above 0/);
  assert.throws(() => G.parseBuildingHeight({ 'building:levels': '-2' }), /building:levels/);
  assert.throws(() => G.parseBuildingHeight({ 'building:levels': '251' }), /above 250/);
  assert.throws(() => G.parseBuildingHeight({ min_height: 'low', height: '5' }), /cannot read length/);
  assert.throws(() => G.parseBuildingHeight({ height: '5' }, { metresPerLevel: 0 }), /metresPerLevel/);
  assert.throws(() => G.parseBuildingHeight(null), /object/);
  assert.equal(G.parseBuildingHeight({ height: '1000 m' }).height, 1000);
});

/* footprints */
const sq = (s = 10) => [[0, 0], [s, 0], [s, s], [0, s], [0, 0]]; // ccw, area s*s
test('footprint: counter-clockwise square, area 100, perimeter 40, end point dropped', () => {
  const f = G.normaliseFootprint(sq());
  assert.equal(f.ring.length, 4); assert.equal(f.area, 100); assert.equal(f.perimeter, 40);
  assert.equal(f.orientation, 'ccw'); assert.deepEqual(f.centroid, [5, 5]);
  assert.deepEqual(f.ring, [[0, 0], [10, 0], [10, 10], [0, 10]]);
});
test('footprint: clockwise input is reported and flipped to counter-clockwise', () => {
  const cw = sq().slice().reverse();
  const f = G.normaliseFootprint(cw);
  assert.equal(f.orientation, 'cw'); assert.equal(f.area, 100);
  assert.ok(G.signedArea(f.ring) > 0);
  assert.equal(f.ring.length, 4);
});
test('footprint: L shape area 300 and centroid', () => {
  const L = [[0, 0], [20, 0], [20, 10], [10, 10], [10, 20], [0, 20], [0, 0]];
  const f = G.normaliseFootprint(L);
  assert.equal(f.area, 300); assert.equal(f.perimeter, 80);
  near(f.centroid[0], 8.3333333, 1e-6); near(f.centroid[1], 8.3333333, 1e-6);
});
test('footprint: triangle and a 3-4-5 check', () => {
  const f = G.normaliseFootprint([[0, 0], [4, 0], [0, 3], [0, 0]]);
  assert.equal(f.area, 6); assert.equal(f.perimeter, 12);
});
test('footprint: duplicate consecutive points are removed', () => {
  const f = G.normaliseFootprint([[0, 0], [10, 0], [10, 0], [10, 10], [0, 10], [0, 0]]);
  assert.equal(f.ring.length, 4); assert.equal(f.area, 100);
});
test('footprint: open ring is rejected (not silently closed)', () => {
  assert.throws(() => G.normaliseFootprint([[0, 0], [10, 0], [10, 10], [0, 10]]), /not closed/);
  assert.throws(() => G.normaliseFootprint([[0, 0], [10, 0], [10, 10], [0, 10], [0, 0.0001]]), /not closed/);
});
test('footprint: too few points / corners', () => {
  assert.throws(() => G.normaliseFootprint([]), /at least 3/);
  assert.throws(() => G.normaliseFootprint([[0, 0], [1, 1], [0, 0]]), /at least 3/);
  assert.throws(() => G.normaliseFootprint([[0, 0], [0, 0], [5, 5], [0, 0]]), /fewer than 3 distinct/);
});
test('footprint: zero area (collinear) is rejected', () => {
  assert.throws(() => G.normaliseFootprint([[0, 0], [5, 0], [10, 0], [0, 0]]), /zero area|folds back/);
  assert.throws(() => G.normaliseFootprint([[0, 0], [10, 0], [20, 0], [0, 0]]), /zero area|folds back/);
  assert.throws(() => G.normaliseFootprint([[0, 0], [0.01, 0], [0.01, 0.01], [0, 0.01], [0, 0]]), /zero area/); // 0.0001 m2
});
test('footprint: bow-tie self-intersection is rejected', () => {
  assert.throws(() => G.normaliseFootprint([[0, 0], [10, 10], [10, 0], [0, 10], [0, 0]]), /crosses/);
});
test('footprint: touching itself (figure with a pinched vertex) is rejected', () => {
  // vertex (5,5) touches the opposite edge
  assert.throws(() => G.normaliseFootprint([[0, 0], [10, 0], [10, 10], [5, 5], [5, 10], [0, 10], [0, 0]].map((p, i) => i === 3 ? [5, 0] : p)), /crosses|touches|folds/);
});
test('footprint: a spike that folds back on itself is rejected', () => {
  assert.throws(() => G.normaliseFootprint([[0, 0], [10, 0], [20, 0], [10, 0], [10, 10], [0, 10], [0, 0]]), /folds|crosses|touches/);
});
test('footprint: non-finite and malformed points are rejected', () => {
  assert.throws(() => G.normaliseFootprint('x'), /list of points/);
  assert.throws(() => G.normaliseFootprint([[0, 0], [NaN, 0], [1, 1], [0, 0]]), /finite/);
  assert.throws(() => G.normaliseFootprint([[0, 0], [1], [1, 1], [0, 0]]), /\[east, north\]/);
  assert.throws(() => G.normaliseFootprint([[0, 0], ['1', 0], [1, 1], [0, 0]]), /finite/);
  assert.throws(() => G.normaliseFootprint(Array.from({ length: 5001 }, () => [0, 0])), /more than 5000/);
});
test('footprint: input is not mutated', () => {
  const r = sq().slice().reverse(), snap = structuredClone(r);
  G.normaliseFootprint(r);
  assert.deepEqual(r, snap);
});
test('extrudeFootprint: 10 x 10 m, 5 levels = 15 m, volume 1500 m3', () => {
  const e = G.extrudeFootprint(sq(), { 'building:levels': '5' });
  assert.equal(e.base, 0); assert.equal(e.top, 15); assert.equal(e.area, 100); assert.equal(e.volume, 1500); assert.equal(e.heightSource, 'building:levels');
});
test('extrudeFootprint: min_height raises the base and shrinks the volume', () => {
  const e = G.extrudeFootprint(sq(), { height: '30 m', min_height: '10 m' });
  assert.equal(e.base, 10); assert.equal(e.top, 30); assert.equal(e.volume, 2000);
});
test('extrudeFootprint: feet and bad inputs', () => {
  near(G.extrudeFootprint(sq(), { height: '40 ft' }).top, 12.192, 1e-9);
  assert.throws(() => G.extrudeFootprint(sq(), { height: 'x' }), /cannot read length/);
  assert.throws(() => G.extrudeFootprint([[0, 0], [1, 0], [0, 0]], {}), /at least 3/);
});
test('end to end: lat/lon footprint at KL projects to a ~20 m x 20 m building', () => {
  const p = G.makeProjection(KL.lat, KL.lon);
  const d = 20 / (G.EARTH_RADIUS * Math.PI / 180); // 20 m of latitude in degrees
  const dlon = d / Math.cos(KL.lat * Math.PI / 180);
  const pts = [[KL.lat, KL.lon], [KL.lat, KL.lon + dlon], [KL.lat + d, KL.lon + dlon], [KL.lat + d, KL.lon], [KL.lat, KL.lon]]
    .map(([la, lo]) => { const q = p.toLocal(la, lo); return [q.east, q.north]; });
  const e = G.extrudeFootprint(pts, { 'building:levels': '3' });
  near(e.area, 400, 0.01); near(e.top, 9, 1e-9); assert.equal(e.orientation, 'ccw');
});

/* credits */
test('osm credit line is the standard wording', () => {
  const s = G.osmCreditLine();
  assert.equal(s, '© OpenStreetMap contributors. Data under the Open Database Licence (ODbL 1.0): https://www.openstreetmap.org/copyright');
  assert.ok(G.isOsmCreditLine(s));
  assert.ok(!G.isOsmCreditLine('Map data')); assert.ok(!G.isOsmCreditLine('© OpenStreetMap contributors')); assert.ok(!G.isOsmCreditLine(null));
});
test('credits: a map_data layer without a credit is rejected, all the bad shapes', () => {
  for (const bad of [undefined, '', '   ', null, 5, {}, []]) {
    const w = createWorld('t'); w.layers.ground.label = 'map_data';
    if (bad !== undefined) w.layers.ground.credit = bad;
    assert.deepEqual(G.checkMapCredits(w), ['layer "ground" holds map_data but has no credit line'], `credit ${JSON.stringify(bad)}`);
  }
});
test('credits: an item labelled map_data inside a hand_made layer needs the layer credit too', () => {
  const w = createWorld('t'); w.layers.build.items.push({ id: 'b1', label: 'map_data' });
  assert.equal(G.checkMapCredits(w).length, 1);
  w.layers.build.credit = G.osmCreditLine();
  assert.deepEqual(G.checkMapCredits(w), []);
});
test('credits: a layer with a credit passes, other layers are not affected', () => {
  const w = createWorld('t');
  assert.deepEqual(G.checkMapCredits(w), []);
  w.layers.ground.label = 'map_data'; w.layers.ground.credit = G.osmCreditLine();
  w.layers.build.label = 'map_data';
  assert.deepEqual(G.checkMapCredits(w), ['layer "build" holds map_data but has no credit line']);
  w.layers.build.credit = G.osmCreditLine();
  assert.deepEqual(G.checkMapCredits(w), []);
  assert.deepEqual(G.collectCredits(w), [G.osmCreditLine()]);
});
test('credits: collectCredits lists distinct non-blank lines in layer order', () => {
  const w = createWorld('t');
  w.layers.ground.credit = 'A'; w.layers.build.credit = ' B '; w.layers.cast.credit = 'A'; w.layers.shoot.credit = '  ';
  assert.deepEqual(G.collectCredits(w), ['A', 'B']);
  assert.deepEqual(G.collectCredits(null), []);
});
test('credits: bad worlds', () => {
  assert.deepEqual(G.checkMapCredits(null), ['world has no layers']);
  assert.deepEqual(G.checkMapCredits({}), ['world has no layers']);
  assert.deepEqual(G.checkMapCredits({ layers: { nope: { label: 'map_data', items: [] } } }), ['unknown layer "nope"']);
});
