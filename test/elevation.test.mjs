import test from 'node:test';
import assert from 'node:assert/strict';
import {
  terrariumToMetres, metresToTerrarium, decodeTerrarium, latLonToTile, latLonToTileFloat, tileToLatLon, tilesForBounds,
  areaBounds, zoomForCell, resampleToTerrain, checkBounds, MAX_LAT, MIN_ELEVATION, ELEVATION_CREDIT,
} from '../src/elevation.mjs';
import { validateTerrain, sampleHeight, MAX_HEIGHT, MIN_HEIGHT } from '../src/terrain.mjs';

// Build RGBA pixels from a metres function f(px,py) for a size*size tile.
const pixelsOf = (size, f, alpha = 255) => {
  const a = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const v = f(x, y), k = (y * size + x) * 4;
    if (v === null) { a.set([0, 0, 0, 0], k); continue; }
    a.set([...metresToTerrarium(v), alpha], k);
  }
  return a;
};
const tileOf = (z, x, y, size, f) => ({ z, x, y, ...decodeTerrarium(pixelsOf(size, f), { size }) });

test('terrarium formula: known values', () => {
  assert.equal(terrariumToMetres(128, 0, 0), 0);
  assert.equal(terrariumToMetres(128, 10, 0), 10);
  assert.equal(terrariumToMetres(128, 0, 128), 0.5);
  assert.equal(terrariumToMetres(127, 255, 255), 255.99609375 - 256); // just under sea level
  assert.equal(terrariumToMetres(0, 0, 0), -32768);
  assert.equal(terrariumToMetres(0, 0, 0) + 32768, 0);
  assert.equal(terrariumToMetres(160, 0, 0), 8192); // 160*256-32768
  assert.equal(terrariumToMetres(131, 100, 64), 131 * 256 + 100 + 0.25 - 32768);
});
test('metresToTerrarium round-trips to 1/256 m', () => {
  for (const m of [-418.5, -1, 0, 0.00390625, 12.75, 1234.5, 8848]) {
    const [r, g, b] = metresToTerrarium(m);
    assert.equal(terrariumToMetres(r, g, b), m);
  }
  assert.throws(() => metresToTerrarium(40000));
  assert.throws(() => metresToTerrarium(NaN));
});
test('decodeTerrarium: RGB, RGBA, nodata by alpha and by implausible value', () => {
  const rgb = Uint8Array.from([128, 5, 0, 128, 6, 0, 0, 0, 0, 255, 255, 255]);
  const d = decodeTerrarium(rgb, { size: 2, channels: 3 });
  assert.equal(d.heights[0], 5); assert.equal(d.heights[1], 6);
  assert.ok(Number.isNaN(d.heights[2]), 'all-zero pixel is -32768 = nodata');
  assert.ok(Number.isNaN(d.heights[3]), '255,255,255 is +32767.99 = nodata');
  const rgba = Uint8Array.from([128, 5, 0, 255, 128, 6, 0, 0, 128, 7, 0, 255, 128, 8, 0, 255]);
  const e = decodeTerrarium(rgba, { size: 2 });
  assert.equal(e.heights[0], 5); assert.ok(Number.isNaN(e.heights[1])); assert.equal(e.heights[3], 8);
  assert.equal(terrariumToMetres(...metresToTerrarium(MIN_ELEVATION - 1)) < MIN_ELEVATION, true);
});
test('decodeTerrarium refuses bad input', () => {
  assert.throws(() => decodeTerrarium(new Uint8Array(10), { size: 2 }), /bytes/);
  assert.throws(() => decodeTerrarium(new Uint8Array(12), { size: 2, channels: 5 }), /channels/);
  assert.throws(() => decodeTerrarium(new Uint8Array(16), { size: 0 }), /size/);
  assert.throws(() => decodeTerrarium(null, { size: 2 }));
  assert.throws(() => decodeTerrarium([300, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255], { size: 2 }), /byte/);
});
test('slippy tile index: known tiles', () => {
  assert.deepEqual(latLonToTile(0, 0, 0), { z: 0, x: 0, y: 0 });
  assert.deepEqual(latLonToTile(51.5074, -0.1278, 10), { z: 10, x: 511, y: 340 }); // London
  assert.deepEqual(latLonToTile(3.139, 101.6869, 12), { z: 12, x: 3204, y: 2012 }); // Kuala Lumpur
  assert.deepEqual(latLonToTile(-33.8688, 151.2093, 10), { z: 10, x: 942, y: 614 }); // Sydney
  assert.deepEqual(latLonToTile(40.7128, -74.006, 3), { z: 3, x: 2, y: 3 });
  assert.deepEqual(latLonToTile(0, 0, 1), { z: 1, x: 1, y: 1 });
});
test('tile index edges stay inside the world', () => {
  assert.deepEqual(latLonToTile(MAX_LAT, 180, 5), { z: 5, x: 31, y: 0 });
  assert.deepEqual(latLonToTile(-MAX_LAT, -180, 5), { z: 5, x: 0, y: 31 });
  assert.deepEqual(latLonToTile(0, 180, 2), { z: 2, x: 3, y: 2 });
});
test('tile -> lat/lon -> tile round trip, and known corners', () => {
  const nw = tileToLatLon(0, 0, 0);
  assert.equal(nw.lon, -180); assert.ok(Math.abs(nw.lat - MAX_LAT) < 1e-9);
  assert.deepEqual(tileToLatLon(1, 1, 1), { lat: 0, lon: 0 });
  for (const [x, y, z] of [[511, 340, 10], [3204, 2012, 12], [0, 0, 3], [7, 7, 3]]) {
    const c = tileToLatLon(x + 0.5, y + 0.5, z);
    assert.deepEqual(latLonToTile(c.lat, c.lon, z), { z, x, y });
    const f = latLonToTileFloat(c.lat, c.lon, z);
    assert.ok(Math.abs(f.x - (x + 0.5)) < 1e-9 && Math.abs(f.y - (y + 0.5)) < 1e-9);
  }
});
test('tile maths refuses bad input', () => {
  assert.throws(() => latLonToTile(86, 0, 5), /lat/);
  assert.throws(() => latLonToTile(0, 181, 5), /lon/);
  assert.throws(() => latLonToTile(NaN, 0, 5), /numbers/);
  assert.throws(() => latLonToTile(0, 0, -1), /zoom/);
  assert.throws(() => latLonToTile(0, 0, 1.5), /zoom/);
  assert.throws(() => latLonToTile(0, 0, 16), /zoom/);
  assert.throws(() => tileToLatLon(5, 0, 2), /tile/);
});
test('checkBounds and tilesForBounds', () => {
  assert.equal(checkBounds({ west: 1, south: 1, east: 2, north: 2 }), null);
  assert.match(checkBounds({ west: 2, south: 1, east: 1, north: 2 }), /west/);
  assert.match(checkBounds({ west: 1, south: 2, east: 2, north: 1 }), /south/);
  assert.match(checkBounds({ west: 1, south: 1, east: 200, north: 2 }), /longitudes/);
  assert.match(checkBounds({ west: 1, south: -90, east: 2, north: 2 }), /latitudes/);
  assert.match(checkBounds({ west: 'a', south: 1, east: 2, north: 2 }), /numbers/);
  assert.match(checkBounds(null), /object/);
  assert.throws(() => tilesForBounds({ west: 2, south: 1, east: 1, north: 2 }, 5));
  // one tile when the box sits inside it
  assert.deepEqual(tilesForBounds({ west: 101.682, south: 3.13, east: 101.688, north: 3.14 }, 12), [{ z: 12, x: 3204, y: 2012 }]);
  // the whole world at zoom 1 is 4 tiles, sorted y then x
  assert.deepEqual(tilesForBounds({ west: -179, south: -80, east: 179, north: 80 }, 1), [{ z: 1, x: 0, y: 0 }, { z: 1, x: 1, y: 0 }, { z: 1, x: 0, y: 1 }, { z: 1, x: 1, y: 1 }]);
  // east edge exactly on a tile line does not pull in the next tile
  assert.deepEqual(tilesForBounds({ west: -179, south: 1, east: 0, north: 80 }, 1).map((t) => t.x), [0]);
});
test('areaBounds: centred, metric, refused when absurd', () => {
  const b = areaBounds({ lat: 0, lon: 0, sideMetres: 1000 });
  assert.ok(Math.abs(b.east - 0.0044915764) < 1e-6 && Math.abs(b.north - 0.0044915764) < 1e-6);
  assert.ok(Math.abs(b.east + b.west) < 1e-12);
  const hi = areaBounds({ lat: 60, lon: 10, sideMetres: 1000 }); // lon span doubles at 60 degrees
  assert.ok(Math.abs((hi.east - hi.west) / (hi.north - hi.south) - 2) < 1e-3);
  assert.throws(() => areaBounds({ lat: 0, lon: 0, sideMetres: 0 }), /sideMetres/);
  assert.throws(() => areaBounds({ lat: 0, lon: 0, sideMetres: 1e6 }), /sideMetres/);
  assert.throws(() => areaBounds({ lat: 0, lon: 179.999, sideMetres: 20000 }), /outside the map/);
  assert.throws(() => areaBounds({ lat: 95, lon: 0, sideMetres: 100 }), /lat/);
});
test('zoomForCell', () => {
  assert.equal(zoomForCell(10, 0), 14);   // equator: zoom 14 is 9.55 m/pixel
  assert.equal(zoomForCell(1, 0), 15);    // capped
  assert.ok(zoomForCell(10, 60) <= zoomForCell(10, 0));
  assert.throws(() => zoomForCell(0, 0));
});

// Tests below use one 16-pixel tile at zoom 12 (about 611 m per pixel) and an area centred in it.
const C = tileToLatLon(3204.5, 2012.5, 12), AREA = { lat: C.lat, lon: C.lon, sideMetres: 2000, size: 5 };
test('resample: flat tile gives flat valid terrain in the terrain.mjs format', () => {
  const t = tileOf(12, 3204, 2012, 16, () => 55);
  const { terrain, report } = resampleToTerrain([t], { ...AREA, size: 9 });
  assert.equal(validateTerrain(terrain), null);
  assert.equal(terrain.label, 'map_data'); assert.equal(terrain.kind, 'heightgrid'); assert.equal(terrain.id, 'terrain');
  assert.equal(terrain.size, 9); assert.equal(terrain.cell, 250);
  assert.ok(terrain.heights.every((h) => h === 0));
  assert.equal(report.minMetres, 55); assert.equal(report.maxMetres, 55); assert.equal(report.baseline, 55);
  assert.equal(report.nodata, 0); assert.equal(report.clipped, 0); assert.equal(report.credit, ELEVATION_CREDIT); assert.equal(report.zoom, 12);
  const abs = resampleToTerrain([t], { ...AREA, size: 9, mode: 'absolute' });
  assert.ok(abs.terrain.heights.every((h) => h === 55)); assert.equal(abs.report.baseline, 0);
});
test('resample: a west-east ramp rises eastward, constant north-south, and sampleHeight agrees', () => {
  const t = tileOf(12, 3204, 2012, 16, (x) => x); // 1 m per pixel eastward
  const { terrain } = resampleToTerrain([t], { ...AREA, mode: 'absolute' });
  for (let j = 0; j < 5; j++) for (let i = 1; i < 5; i++) assert.ok(terrain.heights[j * 5 + i] > terrain.heights[j * 5 + i - 1], `row ${j} col ${i} rises`);
  for (let i = 0; i < 5; i++) assert.ok(Math.abs(terrain.heights[i] - terrain.heights[4 * 5 + i]) < 0.01, 'north-south constant');
  // the tile centre is pixel coordinate 8, between the centres of px 7 (value 7) and px 8 (value 8) -> 7.5 m
  assert.ok(Math.abs(terrain.heights[12] - 7.5) < 0.01, `centre ${terrain.heights[12]}`);
  assert.ok(Math.abs(sampleHeight(terrain, 2 * terrain.cell, 2 * terrain.cell) - 7.5) < 0.01);
  // 1000 m east of centre = 1.64 px further -> about 9.14 m
  assert.ok(Math.abs(terrain.heights[2 * 5 + 4] - (7.5 + 1000 / (9783.94 / 16))) < 0.05, `east edge ${terrain.heights[14]}`);
});
test('resample: tilt direction. a north-south ramp grows with j (z grows south)', () => {
  const t = tileOf(12, 3204, 2012, 16, (x, y) => y);
  const { terrain } = resampleToTerrain([t], { ...AREA, mode: 'absolute' });
  for (let j = 1; j < 5; j++) assert.ok(terrain.heights[j * 5] > terrain.heights[(j - 1) * 5], 'height grows with j (south)');
  for (let j = 0; j < 5; j++) assert.ok(Math.abs(terrain.heights[j * 5] - terrain.heights[j * 5 + 4]) < 0.01, 'east-west constant');
  assert.ok(Math.abs(terrain.heights[12] - 7.5) < 0.01);
});
test('resample: nodata pixels and missing tiles are filled and counted; nodata is never blended in', () => {
  const t = tileOf(12, 3204, 2012, 16, (x) => (x < 8 ? null : 70));
  const r = resampleToTerrain([t], { ...AREA, size: 9, mode: 'absolute', fill: -5 });
  assert.ok(r.report.nodata > 0 && r.report.nodata < 81, `nodata ${r.report.nodata}`);
  assert.equal(r.terrain.heights.filter((h) => h === -5).length, r.report.nodata);
  assert.ok(r.terrain.heights.some((h) => h === 70));
  assert.ok(r.terrain.heights.every((h) => h === -5 || h === 70), 'only fill or valid values appear');
  assert.ok(r.terrain.heights[0] === -5 && r.terrain.heights[8] === 70, 'west edge nodata, east edge valid');
  // area spills outside the one supplied tile -> the missing tile is nodata
  const big = resampleToTerrain([tileOf(12, 3204, 2012, 16, () => 10)], { ...AREA, sideMetres: 20000, size: 9, mode: 'absolute' });
  assert.ok(big.report.nodata > 0 && big.terrain.heights.some((h) => h === 10));
  // default fill is 0, and fill is clamped to the terrain range
  assert.equal(resampleToTerrain([t], { ...AREA, size: 9, mode: 'absolute' }).terrain.heights[0], 0);
  assert.equal(resampleToTerrain([t], { ...AREA, size: 9, mode: 'absolute', fill: -999 }).terrain.heights[0], MIN_HEIGHT);   // updated: the lowest allowed height is MIN_HEIGHT (-500 m now, it was -100 m)
});
test('resample: nothing valid at all throws', () => {
  assert.throws(() => resampleToTerrain([tileOf(12, 3204, 2012, 4, () => null)], AREA), /no valid elevation/);
  assert.throws(() => resampleToTerrain([tileOf(12, 10, 10, 4, () => 1)], AREA), /no valid elevation/);
});
// updated: the terrain range now holds real mountains (MIN_HEIGHT -500 m to MAX_HEIGHT 9000 m; it was -100 to 100 m), so the relief that is
// clamped here is taller than that range, and a 500 m hill, which used to be cut flat at 100 m, must now come through whole.
test('resample: relative mode clamps relief taller than the terrain range and reports it; a 500 m hill is kept whole', () => {
  const t = tileOf(12, 3204, 2012, 16, (x) => (x < 8 ? -1000 : 8900));   // 9900 m from a deep sea floor to a peak: taller than the range
  const r = resampleToTerrain([t], { ...AREA, size: 9 });
  assert.equal(validateTerrain(r.terrain), null);
  assert.equal(Math.min(...r.terrain.heights), 0); assert.equal(Math.max(...r.terrain.heights), MAX_HEIGHT);
  assert.ok(r.report.clipped > 0); assert.equal(r.report.maxMetres, 8900); assert.equal(r.report.minMetres, -1000);
  const hill = resampleToTerrain([tileOf(12, 3204, 2012, 16, (x) => (x < 8 ? 0 : 500))], { ...AREA, size: 9 });
  assert.equal(Math.max(...hill.terrain.heights), 500); assert.equal(hill.report.clipped, 0);
  const a = resampleToTerrain([tileOf(12, 3204, 2012, 16, () => 8999)], { ...AREA, size: 9, mode: 'absolute' });
  assert.ok(a.terrain.heights.every((h) => h === 8999)); assert.equal(a.report.clipped, 0);
  const low = resampleToTerrain([tileOf(12, 3204, 2012, 16, () => -700)], { ...AREA, size: 9, mode: 'absolute' });
  assert.ok(low.terrain.heights.every((h) => h === MIN_HEIGHT)); assert.equal(low.report.clipped, 81);
});
test('resample: relative mode keeps shape: lowest vertex is exactly 0', () => {
  const t = tileOf(12, 3204, 2012, 16, (x) => 40 + x);
  const r = resampleToTerrain([t], { ...AREA, size: 9 });
  assert.equal(Math.min(...r.terrain.heights), 0);
  assert.ok(Math.abs(r.report.baseline - r.report.minMetres) < 1e-9);
});
test('resample: deterministic and does not change its input tiles', () => {
  const tiles = [tileOf(12, 3204, 2012, 16, (x, y) => x + y)], snap = tiles.map((t) => ({ ...t, heights: [...t.heights] }));
  const o = { ...AREA, size: 7, mode: 'absolute' };
  assert.deepEqual(resampleToTerrain(tiles, o), resampleToTerrain(tiles, o));
  assert.deepEqual(tiles.map((t) => ({ ...t, heights: [...t.heights] })), snap);
});
test('resample refuses bad input', () => {
  const t = tileOf(12, 3204, 2012, 4, () => 1), o = { lat: 3.1395, lon: 101.6865, sideMetres: 200 };
  assert.throws(() => resampleToTerrain([], o), /non-empty/);
  assert.throws(() => resampleToTerrain([t], { ...o, size: 1 }), /size/);
  assert.throws(() => resampleToTerrain([t], { ...o, size: 9999 }), /size/);
  assert.throws(() => resampleToTerrain([t], { ...o, mode: 'x' }), /mode/);
  assert.throws(() => resampleToTerrain([t], { ...o, fill: NaN }), /fill/);
  assert.throws(() => resampleToTerrain([t], { ...o, sideMetres: -1 }), /sideMetres/);
  assert.throws(() => resampleToTerrain([t, { ...t, z: 11 }], o), /one zoom/);
  assert.throws(() => resampleToTerrain([t, { ...t, x: 3205, size: 2, heights: new Float32Array(4) }], o), /one size/);
  assert.throws(() => resampleToTerrain([t], { ...o, sideMetres: 20001 }), /sideMetres/);
  assert.throws(() => resampleToTerrain([{ ...t, x: 99999 }], o), /outside the world/);
  assert.throws(() => resampleToTerrain([{ ...t, heights: new Float32Array(3) }], o), /bad size/);
  assert.throws(() => resampleToTerrain([t], { ...o, lat: 100 }), /lat/);
});
test('tilesForBounds: a box straddling a tile line returns both tiles', () => {
  assert.deepEqual(tilesForBounds({ west: 101.68, south: 3.13, east: 101.69, north: 3.14 }, 12), [{ z: 12, x: 3204, y: 2012 }, { z: 12, x: 3205, y: 2012 }]);
});
test('zoomForCell: very coarse cell gives zoom 0', () => {
  assert.equal(zoomForCell(1e9, 0), 0);
});
