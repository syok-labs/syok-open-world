// Ground as tall as a real mountain: the height range, the thinner haze of a long view, map items at mountain height, and the world file name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, validateWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { createTerrain, validateTerrain, applyBrush, sampleHeight, heightRange, MIN_HEIGHT, MAX_HEIGHT, MAX_AMPLITUDE } from '../src/terrain.mjs';
import { skyView, longViewAir, WEATHER_TABLE, LONG_VIEW_METRES, LONG_VIEW_RELIEF, MIN_AIR, WIDE_METRES, WIDE_FLOOR } from '../src/sky.mjs';
import { buildScene } from '../src/editor/scene.mjs';
import { checkRibbon, checkExtrusion, MAX_Y } from '../src/mapitems.mjs';
import { worldFileName, readWorldText } from '../src/viewmaker.mjs';

// a slope from 0 m in the north-west to `top` metres in the south-east
const slope = (size, cell, top) => {
  const t = createTerrain({ size, cell });
  t.heights = t.heights.map((_, k) => Math.round((((k % size) + Math.floor(k / size)) / (2 * (size - 1))) * top * 100) / 100);
  return { ...t, label: 'map_data', position: [-((size - 1) * cell) / 2, 0, -((size - 1) * cell) / 2] };
};
const worldWith = (terrain) => { const w = createWorld('Mountain'); w.layers.ground.label = 'map_data'; w.layers.ground.credit = 'Terrain: test data.'; w.layers.ground.items.push(terrain); return w; };

test('the height range holds a real mountain, and a world with one saves and loads unchanged', () => {
  assert.equal(MIN_HEIGHT, -500); assert.equal(MAX_HEIGHT, 9000);
  const t = slope(33, 100, 1346);
  assert.equal(validateTerrain(t), null);
  assert.deepEqual(heightRange(t), { min: 0, max: 1346 });
  const w = worldWith(t);
  assert.deepEqual(validateWorld(w), []);
  assert.deepEqual(loadWorld(saveWorld(w)), w);
  assert.equal(validateTerrain({ ...t, heights: t.heights.map((h, k) => (k === 5 ? MAX_HEIGHT + 1 : h)) }), 'bad heights');
  assert.equal(validateTerrain({ ...t, heights: t.heights.map((h, k) => (k === 5 ? MIN_HEIGHT - 1 : h)) }), 'bad heights');
});
test('a brush works on high ground, and the hills the tool makes by itself are as low as before', () => {
  const t = slope(33, 4, 1300), before = sampleHeight(t, 64, 64);
  assert.ok(before > 600);
  const up = applyBrush(t, { tool: 'raise', x: 64, z: 64, radius: 10, strength: 5 });
  assert.equal(sampleHeight(up, 64, 64), before + 5);
  assert.equal(MAX_AMPLITUDE, 100);
  const hills = createTerrain({ size: 33, seed: 3, amplitude: 5000 });
  assert.ok(hills.heights.every((h) => Math.abs(h) <= MAX_AMPLITUDE));
});
test('haze: unchanged for every small ground, thinner for a wide or a tall one, never below the floor', () => {
  assert.equal(longViewAir(128), 1); assert.equal(longViewAir(WIDE_METRES), 1);
  // updated: grounds from 200 m to 2 km across had the haze of a small scene, which hid a whole real city block seen from above
  assert.equal(longViewAir(1024, 100), WIDE_FLOOR); assert.equal(longViewAir(LONG_VIEW_METRES, LONG_VIEW_RELIEF), WIDE_FLOOR);
  assert.equal(longViewAir(400), 0.3); assert.equal(longViewAir(400, 0, true), 0.3); assert.equal(longViewAir(1200, 0, true), 0.1);
  // a real place seen whole keeps most of its own colour (0.0027 is the Look's clear haze per metre)
  for (const wide of [250, 400, 1000, 2000, 5000]) { const left = Math.exp(-((0.0027 * longViewAir(wide, 0, true) * wide * 1.25) ** 2)); assert.ok(left > 0.8 && left < 0.92, `${wide} m: ${left}`); }
  assert.equal(longViewAir(0), 1); assert.equal(longViewAir(NaN), 1); assert.equal(longViewAir(-5, 900), 1);
  assert.equal(longViewAir(3000), 0.1); assert.equal(longViewAir(1000, 400), WIDE_FLOOR);
  assert.ok(Math.abs(longViewAir(7200, 1346) - 300 / 7200) < 1e-12);
  assert.equal(longViewAir(1e9), MIN_AIR);
  assert.equal(longViewAir(100, 400), 1);                 // tall but narrow: nothing to thin
  const plain = skyView({ hour: 12, weather: 'clear', amount: 1 });
  assert.deepEqual(skyView({ hour: 12, weather: 'clear', amount: 1 }, 1), plain);
  assert.equal('air' in plain, false);
  const thin = skyView({ hour: 12, weather: 'clear', amount: 1 }, 0.1);
  assert.equal(thin.air, 0.1); assert.ok(Math.abs(thin.fogDensity - WEATHER_TABLE.clear.fogDensity * 0.1) < 1e-12);
  // what the weather adds stays per metre: rain over a mountain hides as much as rain over a street, less only the clear-air part
  const rain = skyView({ hour: 12, weather: 'rain', amount: 1 }), rainThin = skyView({ hour: 12, weather: 'rain', amount: 1 }, 0.1);
  assert.ok(Math.abs(rain.fogDensity - rainThin.fogDensity - WEATHER_TABLE.clear.fogDensity * 0.9) < 1e-12);
  const { fogDensity: a, air: b, ...restThin } = thin, { fogDensity: c, ...restPlain } = plain;
  assert.deepEqual(restThin, restPlain);                  // nothing else about the sky changes
});
test('the scene of a mountain has the thinner haze; the scene of a small ground is exactly as before', () => {
  const small = buildScene(worldWith({ ...createTerrain({ size: 33, cell: 2 }), label: 'map_data' }));
  assert.equal('air' in small.sky, false); assert.equal(small.sky.fogDensity, WEATHER_TABLE.clear.fogDensity);
  const big = buildScene(worldWith(slope(65, 100, 1346)));
  assert.equal(big.sky.air, MIN_AIR);   // updated: a mountain from map data, 6.4 km across: 120 over its width, held at the floor
  assert.ok(big.sky.fogDensity < small.sky.fogDensity / 10);
  const m = big.meshes.find((x) => x.type === 'terrain');
  assert.deepEqual(m.size, [6400, 0, 6400]); assert.deepEqual(m.position, [-3200, 0, -3200]);
});
test('roads and outlines may lie at mountain height', () => {
  assert.equal(MAX_Y, 10000);
  const road = { id: 'r', kind: 'ribbon', label: 'map_data', position: [0, 0, 0], path: [[0, 1346.5, 0], [30, 1350, 0]], width: 4 };
  assert.equal(checkRibbon(road), null);
  assert.match(checkRibbon({ ...road, path: [[0, 10001, 0], [30, 1350, 0]] }), /path point/);
  const lake = { id: 'l', kind: 'extrusion', label: 'map_data', position: [0, 0, 0], ring: [[0, 0], [50, 0], [50, 50]], y0: 2103, y1: 2105.4 };
  assert.equal(checkExtrusion(lake), null);
});
test('the name of a downloaded world file is safe on every computer', () => {
  assert.equal(worldFileName('Gunung Nuang, whole mountain (height 0 = 115 m)'), 'Gunung-Nuang-whole-mountain-height-0-115-m');
  assert.equal(worldFileName('../../etc/passwd'), 'etc-passwd');
  assert.equal(worldFileName('  '), 'world'); assert.equal(worldFileName(undefined), 'world'); assert.equal(worldFileName('...'), 'world');
  assert.ok(worldFileName('x'.repeat(500)).length <= 60);
  for (const n of ['a/b', 'a\\b', 'CON:', 'a\u0000b', 'q?*<>|"']) assert.match(worldFileName(n), /^[A-Za-z0-9 _-]+$/);
  // the text Download world file writes is the text Open a world file reads
  const w = worldWith(slope(9, 100, 500)); const r = readWorldText(saveWorld(w));
  assert.equal(r.ok, true); assert.deepEqual(r.world, w);
  assert.equal(readWorldText('{"not":"a world"}').ok, false);
});
