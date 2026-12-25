// Visible weather: the particle numbers, the sentence reader, the Film words, the stored wind and the director's one step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RAIN_MAX, SNOW_MAX, seeds, particleCount, weatherWords, weatherIntent, seeingDistance } from '../src/weather.mjs';
import { createWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { checkSky, skyView } from '../src/sky.mjs';
import { wants, parseIntents, compileIntents } from '../src/director.mjs';
import { buildJobPackage, shotsFromWorld } from '../src/film.mjs';
import { addCameraOps } from '../src/editor/shoot-panel.mjs';

test('particle counts follow the strength and are capped; nothing falls when clear or at strength 0', () => {
  assert.equal(particleCount(undefined), 0);
  assert.equal(particleCount({ weather: 'clear', amount: 1 }), 0);
  assert.equal(particleCount({ weather: 'rain', amount: 0 }), 0);
  assert.equal(particleCount({ weather: 'fog', amount: 1 }), 0);
  assert.equal(particleCount({ weather: 'rain', amount: 7 }), RAIN_MAX);
  assert.equal(particleCount({ weather: 'snow', amount: 0.5 }), SNOW_MAX / 2);
});

test('the same seed gives the same particles', () => {
  assert.deepEqual(seeds(50, 7), seeds(50, 7));
  assert.notDeepEqual(seeds(50, 7), seeds(50, 8));
  assert.ok(seeds(500, 7).every((v) => v >= 0 && v < 1));
});

test('whole weather sentences are read; anything about more than weather is left alone', () => {
  assert.deepEqual(weatherIntent('Make it rain hard.'), { weather: 'rain', amount: 1 });
  assert.deepEqual(weatherIntent('light snow'), { weather: 'snow', amount: 0.3 });
  assert.deepEqual(weatherIntent('add fog'), { weather: 'fog', amount: 0.6 });
  assert.deepEqual(weatherIntent('stop the rain'), { weather: 'clear', amount: 1, wind: 0 });
  assert.deepEqual(weatherIntent('rain with strong wind from the right'), { weather: 'rain', amount: 0.6, wind: -0.9 });
  for (const s of ['add a snowman', 'add a rain barrel', 'make it rain and add a house', 'the man walks in the rain', 'make it windy', '']) assert.equal(weatherIntent(s), null, s);
});

test('the director does weather as one checked set_sky with no model', () => {
  const w = createWorld('w');
  assert.equal(wants('make it rain hard', w), true);
  const r = compileIntents(w, parseIntents('make it rain hard', w));
  assert.equal(r.ok, true);
  assert.deepEqual(r.ops, [{ op: 'set_sky', weather: 'rain', amount: 1 }]);
  assert.equal(r.message, 'Heavy rain is pouring down and the ground is soaked.');
});

test('wind is stored only once set, is kept by later changes, and is checked', () => {
  const w = createWorld('w');
  const rain = applyOperations(w, [{ op: 'set_sky', weather: 'rain' }]);
  assert.equal(Object.hasOwn(rain.sky, 'wind'), false);
  const windy = applyOperations(rain, [{ op: 'set_sky', wind: 5 }]);
  assert.equal(windy.sky.wind, 1);
  assert.equal(applyOperations(windy, [{ op: 'set_sky', hour: 9 }]).sky.wind, 1);
  assert.equal(loadWorld(saveWorld(windy)).sky.wind, 1);
  assert.match(checkSky({ hour: 1, weather: 'rain', amount: 1, wind: 2 }), /wind/);
  assert.equal(skyView(rain.sky).wind, 0);
  assert.throws(() => applyOperations(w, [{ op: 'set_sky', wind: 'gale' }]));
});

test('the Film prompt says the weather; a clear sky adds nothing', () => {
  let w = createWorld('w');
  w = applyOperations(w, addCameraOps(w, { position: [0, 2, 8], target: [0, 1, 0] }).ops);
  const [shot] = shotsFromWorld(w);
  const dry = buildJobPackage({ ...shot, prompt: 'A quiet street' }, { world: w });
  const wet = applyOperations(w, [{ op: 'set_sky', weather: 'rain', amount: 1, wind: 0.8 }]);
  const pkg = buildJobPackage({ ...shot, prompt: 'A quiet street' }, { world: wet });
  assert.equal(weatherWords(w.sky), '');
  assert.equal(pkg.prompt, `${dry.prompt}. Heavy rain is pouring down and the ground is soaked. A strong wind drives it sideways.`);
  assert.equal(seeingDistance(0.03), 58);
});
