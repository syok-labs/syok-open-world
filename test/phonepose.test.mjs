// Phone as the camera (src/phonepose.mjs): which way the phone turns the camera, finger dolly, the saved take and its one operation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { viewAngles, phoneCamera, cleanPose, takeKeyframes, takeOps, steady, SAMPLE_HZ, MAX_TAKE_KEYS } from '../src/phonepose.mjs';
import { applyOperations, checkOperation } from '../src/ops.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { createStore } from '../src/editor/store.mjs';

const upright = { a: 0, b: 90, g: 0, s: 0, f: 0, r: 0 };                 // held up, looking ahead
const base = { position: [0, 2, 0], target: [0, 2, -10], focalLength: 35 };
const near = (got, want, what) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-6, `${what}: ${got} is not ${want}`));

test('the back of the phone is the view: turning left turns left, tipping up looks up, a sideways screen is undone', () => {
  const v = viewAngles(upright);
  assert.ok(Math.abs(v.pitch) < 1e-9);
  near(phoneCamera(base, upright, upright).target, base.target, 'centred: the camera is where it was');
  near(phoneCamera(base, upright, { ...upright, a: 90 }).target, [-10, 2, 0], 'a quarter turn left looks to -x');
  near(phoneCamera(base, upright, { ...upright, a: 270 }).target, [10, 2, 0], 'a quarter turn right looks to +x');
  const up = phoneCamera(base, upright, { ...upright, b: 120 });
  near(up.target, [0, 7, -10 * Math.cos(Math.PI / 6)], '30 degrees up');
  assert.ok(Math.abs(viewAngles({ a: 0, b: 0, g: -90, s: 90 }).pitch - viewAngles({ a: 0, b: 90, g: 0, s: 0 }).pitch) < 1e-6, 'held sideways is still level');
});

test('a finger slides the camera along the way it looks; the length of the view and the lens stay', () => {
  const c = phoneCamera(base, upright, { ...upright, f: 3, r: 2 });
  near(c.position, [2, 2, -3], 'three ahead, two to the right');
  near(c.target, [2, 2, -13], 'the look moves with it');
  assert.equal(c.focalLength, 35);
});

test('a pose from the wire is checked and bounded', () => {
  assert.equal(cleanPose(null), null);
  assert.equal(cleanPose({ a: 'x', b: 1, g: 1 }), null);
  assert.equal(cleanPose({ a: NaN, b: 1, g: 1 }), null);
  assert.deepEqual(cleanPose({ a: 1, b: 2, g: 3, f: 1e9, r: -1e9 }), { a: 1, b: 2, g: 3, s: 0, f: 50, r: -50 });
});

test('a take becomes evenly timed keyframes, at most a minute', () => {
  const samples = Array.from({ length: 61 }, (_, i) => ({ t: i / 30, position: [i, 2, 0], target: [i, 2, -5], focalLength: 35 }));
  const k = takeKeyframes(samples, 10);
  assert.equal(k.length, 2 * SAMPLE_HZ + 1);
  assert.deepEqual(k.map((f) => f.t).slice(0, 3), [0, 0.1, 0.2]);
  assert.equal(k[10].position[0], 30);
  assert.equal(takeKeyframes([], 10).length, 0);
  const long = Array.from({ length: 3000 }, (_, i) => ({ t: i / 30, position: [0, 2, 0], target: [0, 2, -5], focalLength: 35 }));
  assert.equal(takeKeyframes(long, 600).length, MAX_TAKE_KEYS);
});

test('set_take replaces one camera move as ONE Undo step, adds a cut list only when there is none, and is owner-only', () => {
  const w = applyOperations(createWorld('p'), [{ op: 'add_camera', id: 'cam-1', interpolation: 'ease', keyframes: [{ t: 0, position: [0, 2, 0], target: [0, 2, -5], focalLength: 35 }] }]);
  const keys = takeKeyframes([0, 1, 2].map((t) => ({ t, position: [t, 2, 0], target: [t, 2, -5], focalLength: 35 })), 10);
  const ops = takeOps(w, 'cam-1', keys);
  assert.deepEqual(ops.map((o) => o.op), ['set_take', 'set_cut_list']);
  assert.match(checkOperation(ops[0]), /unknown operation/, 'not offered to words, agents or guests');
  const store = createStore(w);
  store.apply(ops, { internal: true });
  assert.equal(store.historySize().undo, 1);
  const after = store.getWorld(), cam = after.layers.shoot.items[0];
  assert.deepEqual(validateWorld(after), []);
  assert.equal(cam.keyframes.length, 21);
  assert.equal(cam.interpolation, 'linear');
  assert.deepEqual(takeOps(after, 'cam-1', keys).map((o) => o.op), ['set_take']);
  store.undo();
  assert.deepEqual(store.getWorld(), w);
  assert.throws(() => store.apply([{ op: 'set_take', id: 'nope', keyframes: keys }], { internal: true }), /no camera/);
  for (const bad of [[], [keys[1], keys[0]], [{ ...keys[0], t: -1 }], [{ ...keys[0], focalLength: 1 }]]) assert.ok(checkOperation({ op: 'set_take', id: 'cam-1', keyframes: bad }, { internal: true }));
});

test('steadying only lags while live', () => {
  const a = { position: [0, 0, 0], target: [0, 0, -1], focalLength: 35 }, b = { position: [1, 0, 0], target: [1, 0, -1], focalLength: 35 };
  assert.equal(steady(a, b, 0.033, 0), b);
  const s = steady(a, b, 0.1, 0.4).position[0];
  assert.ok(s > 0 && s < 1);
});
