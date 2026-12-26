// The numbers of the Look's three light passes (src/lightmath.mjs), which level draws which (src/finish.mjs), and the sun-ray sentences.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CORNERS, RAYS, BLUR, spiral, rayStrength, rayStrengthAt, sunOnScreen, fNumber, lensBlur, blurRadius } from '../src/lightmath.mjs';
import { LIGHT_LEVELS, DEFAULT_RAYS, ADDED_RAYS, RAYS_STEP, raysOf, finishOf, validateFinish, checkSetFinish, parseFinish } from '../src/finish.mjs';
import { createWorld, validateWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { buildScene } from '../src/editor/scene.mjs';
import { compileIntents, parseIntents } from '../src/director.mjs';

test('which level draws which pass: the small graphics chip gets the sun rays only, plain gets nothing', () => {
  assert.deepEqual(LIGHT_LEVELS, { corners: ['best'], rays: ['good', 'best'], blur: ['best'] });
  assert.ok(Object.values(LIGHT_LEVELS).every((l) => !l.includes('plain')));
});

test('the pattern of looks is the same every time and stays inside its circle', () => {
  for (const n of [CORNERS.good.samples, CORNERS.best.samples, BLUR.samples]) {
    const a = spiral(n);
    assert.deepEqual(a, spiral(n)); assert.equal(a.length, n);
    assert.ok(a.every(([x, y]) => { const r = Math.hypot(x, y); return r > 0 && r <= 1; }));
  }
});

test('sun rays: strongest with a low sun; none at night, under full cloud, in fog or turned off', () => {
  const at = (more) => rayStrength({ elevationDeg: 8, weather: 'clear', rays: 0.4, ...more });
  assert.ok(at({}) > 0 && at({}) <= RAYS.strength);
  assert.ok(at({}) > at({ elevationDeg: 30 }) && at({ elevationDeg: 30 }) > at({ elevationDeg: 60 }));
  for (const none of [{ elevationDeg: -1 }, { elevationDeg: -40 }, { weather: 'overcast', amount: 1 }, { weather: 'rain', amount: 1 }, { weather: 'snow', amount: 1 }, { weather: 'fog', amount: 0.2 }, { rays: 0 }]) assert.equal(at(none), 0, JSON.stringify(none));
  assert.ok(at({ weather: 'overcast', amount: 0.4 }) > 0 && at({ weather: 'overcast', amount: 0.4 }) < at({}));
  assert.ok(at({ rays: 1 }) > at({ rays: 0.7 }));
});

test('sun rays at good are cheap: a quarter of the size, few looks, and left out once the sky is more than a little cloudy', () => {
  assert.ok(RAYS.good.scale === 0.25 && RAYS.good.steps <= 16);
  const sky = (more) => ({ elevationDeg: 8, rays: 0.4, weather: 'clear', amount: 1, ...more });
  assert.ok(rayStrengthAt('good', sky()) > 0);
  assert.ok(rayStrengthAt('good', sky({ weather: 'overcast', amount: 0.2 })) > 0);
  for (const weather of ['overcast', 'rain', 'snow']) assert.equal(rayStrengthAt('good', sky({ weather, amount: 0.5 })), 0, weather);
  assert.ok(rayStrengthAt('best', sky({ weather: 'overcast', amount: 0.5 })) > 0);
  assert.equal(rayStrengthAt('good', sky({ elevationDeg: -5 })), 0, 'night');
});

test('where the sun is in the picture: nothing behind the camera or far to the side', () => {
  const p = [1.5, 0, 0, 0, 0, 2.5, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0];
  assert.deepEqual(sunOnScreen([0, 0, -1], p), { x: 0.5, y: 0.5, show: 1 });
  assert.equal(sunOnScreen([0, 0, 1], p).show, 0);
  assert.equal(sunOnScreen([1, 0, 0], p).show, 0);
  assert.equal(sunOnScreen([0.95, 0, -0.31], p).show, 0);
  const near = sunOnScreen([0.3, 0.45, -0.84], p);
  assert.ok(near.y > 1 && near.show > 0 && near.show < 1, 'just above the picture still shines in');
});

test('lens blur from the aperture: clear at f/2.8, barely at f/8, none at f/16 or without one; what is looked at stays sharp', () => {
  assert.equal(fNumber('f/2.8'), 2.8);
  for (const bad of [undefined, null, '', '2.8x', 'f/0']) assert.equal(fNumber(bad), null, String(bad));
  const lens = (aperture, more = {}) => lensBlur({ aperture, focalLength: 35, vfov: 32.3, focus: 5, height: 720, ...more });
  assert.equal(lens('f/16'), null); assert.equal(lens('f/22'), null); assert.equal(lens(undefined), null);
  const far = (a) => blurRadius(lens(a), 1000);
  assert.ok(far('f/2.8') > 3.5, String(far('f/2.8')));
  assert.ok(far('f/8') > 0.3 && far('f/8') < 1.5, String(far('f/8')));
  assert.equal(blurRadius(lens('f/2.8'), 5), 0);
  assert.ok(blurRadius(lens('f/2.8'), 1) < 0, 'nearer than the focus');
  assert.equal(blurRadius(lens('f/1.8', { focalLength: 85, focus: 3, vfov: 13.6 }), 1000), BLUR.most * 720, 'never larger than the cap');
});

test('sun-ray sentences, and sentences that are not about them', () => {
  for (const s of ['add sun rays', 'Add some sun rays, please.', 'turn on the sun rays', 'turn the sun rays back on', 'sunrays on']) assert.deepEqual(parseFinish(s), { raysAtLeast: ADDED_RAYS }, s);
  for (const s of ['more sun rays', 'add more sun rays', 'make the sun rays stronger']) assert.deepEqual(parseFinish(s), { raysStep: RAYS_STEP }, s);
  for (const s of ['less sun rays', 'softer sun rays']) assert.deepEqual(parseFinish(s), { raysStep: -RAYS_STEP }, s);
  for (const s of ['no sun rays', 'turn off the sun rays', 'turn the sun rays off', 'remove the sun rays', 'no more sunbeams']) assert.deepEqual(parseFinish(s), { rays: 0 }, s);
  for (const s of ['add a sun lounger', 'add sun rays to the flag', 'put a ray on the sand', 'no sun', 'make it sunny', 'turn off the rain', 'add more trees']) assert.equal(parseFinish(s), null, s);
});

test('the strength is saved only when it is not the usual one, and older worlds load unchanged', () => {
  const w = createWorld('x');
  assert.equal(raysOf(w), DEFAULT_RAYS);
  const set = (from, o) => applyOperations(from, [{ op: 'set_finish', ...o }], { internal: true });
  assert.deepEqual(set(w, { rays: 0 }).finish, { style: 'film', rays: 0 });
  assert.deepEqual(set(set(w, { rays: 0 }), { style: 'natural' }).finish, { style: 'natural', rays: 0 });
  assert.equal(set(set(w, { rays: 1 }), { rays: DEFAULT_RAYS }).finish, undefined);
  assert.deepEqual(loadWorld(saveWorld(set(w, { rays: 1 }))).finish, { style: 'film', rays: 1 });
  assert.deepEqual(finishOf(set(w, { rays: 1 })), { style: 'film', wear: 0.3 });
  for (const bad of [2, -1, '1', null]) { assert.equal(typeof validateFinish({ style: 'film', rays: bad }), 'string'); assert.equal(typeof checkSetFinish({ op: 'set_finish', rays: bad }), 'string'); }
  assert.equal(validateWorld({ ...w, finish: { style: 'plain' } }).length, 0);
  assert.ok(!('rays' in buildScene(w).sky), 'a world without the field builds the same sky as before');
  assert.equal(buildScene(set(w, { rays: 0 })).sky.rays, 0);
});

test('a sentence does it with no model call, as one set of changes', () => {
  const w = createWorld('x');
  const run = (from, words) => compileIntents(from, parseIntents(words, from), {});
  const off = run(w, 'no sun rays');
  assert.deepEqual(off.ops, [{ op: 'set_finish', rays: 0 }]);
  assert.match(off.message, /sun rays off/);
  assert.deepEqual(run(w, 'add sun rays').ops, [{ op: 'set_finish', rays: ADDED_RAYS }]);
  assert.deepEqual(run(w, 'more sun rays').ops, [{ op: 'set_finish', rays: 0.7 }]);
  const plain = applyOperations(w, [{ op: 'set_finish', style: 'plain' }], { internal: true });
  assert.match(run(plain, 'add sun rays').message, /not show with the plain look/);
});
