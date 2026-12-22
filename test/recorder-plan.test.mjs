import test from 'node:test';
import assert from 'node:assert/strict';
import { recorderSchedule, encodeDepth8, decodeDepth8, linearViewDepth, fitDepthRange, depthPassDescriptor, MAX_RECORD_FRAMES } from '../src/recorder-plan.mjs';
import { threeCameraShoot, stateAtFrame, createShoot, createCamera } from '../src/shoot.mjs';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);
const deepFreeze = (o) => { Object.values(o).forEach((v) => v && typeof v === 'object' && deepFreeze(v)); return Object.freeze(o); };

test('three-camera 10 s clip at 24 fps: 240 frames, cuts at frames 96 and 168', () => {
  const p = recorderSchedule(threeCameraShoot({ fps: 24 }));
  assert.equal(p.frames, 240);
  assert.equal(p.schedule.length, 240);
  assert.deepEqual(p.cuts.map((c) => [c.camera, c.firstFrame, c.frameCount]), [['cam-wide', 0, 96], ['cam-mid', 96, 72], ['cam-close', 168, 72]]);
  assert.deepEqual(p.schedule.filter((f) => f.cut).map((f) => [f.index, f.camera]), [[96, 'cam-mid'], [168, 'cam-close']]);
  assert.deepEqual(p.schedule.filter((f) => f.keyFrame).map((f) => f.index), [0, 96, 168]);
  assert.equal(p.schedule[95].camera, 'cam-wide');
  assert.equal(p.schedule[96].camera, 'cam-mid');
  assert.equal(p.schedule[0].cut, false);
  assert.equal(p.schedule[0].keyFrame, true);
});

test('frame index, time and duration are exact: t = i / fps, every frame lasts 1 / fps, indices 0..n-1 in order', () => {
  const p = recorderSchedule(threeCameraShoot({ fps: 30 }));
  assert.equal(p.frames, 300);
  p.schedule.forEach((f, i) => { assert.equal(f.index, i); assert.equal(f.t, i / 30); assert.equal(f.duration, 1 / 30); });
  near(p.schedule[299].t + p.schedule[299].duration, 10);
});

test('at the shoot own fps the schedule agrees with stateAtFrame for every frame', () => {
  for (const fps of [1, 24, 25, 30, 60]) {
    const shoot = threeCameraShoot({ fps });
    const p = recorderSchedule(shoot);
    assert.equal(p.frames, shoot.frames);
    for (const f of p.schedule) {
      const s = stateAtFrame(shoot, f.index);
      assert.equal(f.camera, s.camera, `fps ${fps} frame ${f.index}`);
      assert.equal(f.t, s.t);
    }
  }
});

test('fps can be overridden: a 24 fps shoot recorded at 30 fps keeps the cuts at 4 s and 7 s', () => {
  const p = recorderSchedule(threeCameraShoot({ fps: 24 }), 30);
  assert.equal(p.fps, 30);
  assert.equal(p.frames, 300);
  assert.deepEqual(p.cuts.map((c) => c.firstFrame), [0, 120, 210]);
  assert.equal(p.schedule[119].camera, 'cam-wide');
  assert.equal(p.schedule[120].camera, 'cam-mid');
  assert.equal(p.schedule[120].t, 4);
});

test('every frame belongs to exactly one cut and cut frame counts add up to the total, at odd fps too', () => {
  const shoot = createShoot({ duration: 10, fps: 24, cameras: threeCameraShoot().cameras, cuts: [{ camera: 'cam-wide', start: 0, end: 3.3 }, { camera: 'cam-mid', start: 3.3, end: 6.7 }, { camera: 'cam-close', start: 6.7, end: 10 }] });
  for (const fps of [7, 23, 29, 59, 120]) {
    const p = recorderSchedule(shoot, fps);
    assert.equal(p.cuts.reduce((n, c) => n + c.frameCount, 0), p.frames);
    assert.equal(p.schedule.length, p.frames);
    assert.ok(p.cuts.every((c) => c.frameCount >= 0));
  }
});

test('same camera used in two consecutive cuts still counts as an edit point', () => {
  const cam = createCamera({ id: 'a', keyframes: [{ t: 0, position: [0, 1, 5], target: [0, 1, 0], focalLength: 35 }] });
  const shoot = createShoot({ duration: 2, fps: 10, cameras: [cam], cuts: [{ camera: 'a', start: 0, end: 1 }, { camera: 'a', start: 1, end: 2 }] });
  const p = recorderSchedule(shoot);
  assert.deepEqual(p.schedule.filter((f) => f.cut).map((f) => f.index), [10]);
});

test('deterministic and does not change its input', () => {
  const shoot = deepFreeze(threeCameraShoot({ fps: 24 }));
  const a = JSON.stringify(recorderSchedule(shoot));
  assert.equal(a, JSON.stringify(recorderSchedule(shoot)));
});

test('schedule rejects bad input with plain messages', () => {
  const shoot = threeCameraShoot();
  assert.throws(() => recorderSchedule(null), /shoot must be an object/);
  assert.throws(() => recorderSchedule(shoot, 0), /fps must be an integer 1..120/);
  assert.throws(() => recorderSchedule(shoot, 24.5), /fps must be an integer/);
  assert.throws(() => recorderSchedule(shoot, 121), /fps must be an integer/);
  assert.throws(() => recorderSchedule({ ...shoot, cuts: [{ camera: 'cam-wide', start: 0, end: 5 }] }), /cuts end at 5/);
  assert.throws(() => recorderSchedule({ ...shoot, cuts: [{ camera: 'nope', start: 0, end: 10 }] }), /unknown camera/);
  assert.throws(() => recorderSchedule({ ...shoot, duration: 0 }), /duration/);
  const long = createShoot({ duration: 600, fps: 1, cameras: shoot.cameras, cuts: [{ camera: 'cam-wide', start: 0, end: 600 }] });
  assert.throws(() => recorderSchedule(long, 120), new RegExp(`limit is ${MAX_RECORD_FRAMES}`));
});

test('depth encoding: near is 255, far is 0, midpoint is 128, outside the range clamps', () => {
  assert.equal(encodeDepth8(1, 1, 101), 255);
  assert.equal(encodeDepth8(101, 1, 101), 0);
  assert.equal(encodeDepth8(51, 1, 101), 128); // 255 * 0.5 = 127.5 rounds up
  assert.equal(encodeDepth8(0.2, 1, 101), 255);
  assert.equal(encodeDepth8(5000, 1, 101), 0);
});

test('depth is monotonic: farther never gets brighter', () => {
  let prev = 256;
  for (let z = 0.5; z <= 120; z += 0.37) { const b = encodeDepth8(z, 1, 101); assert.ok(b <= prev); prev = b; }
});

test('decode inverts encode to within half a step, for every byte exactly', () => {
  const n = 2, f = 52;
  for (let b = 0; b <= 255; b++) assert.equal(encodeDepth8(decodeDepth8(b, n, f), n, f), b);
  const half = ((f - n) / 255) / 2;
  for (let z = n; z <= f; z += 0.173) assert.ok(Math.abs(decodeDepth8(encodeDepth8(z, n, f), n, f) - z) <= half + 1e-9);
});

test('depth functions reject bad input', () => {
  assert.throws(() => encodeDepth8(1, 0, 10), /near must be a number greater than 0/);
  assert.throws(() => encodeDepth8(1, 5, 5), /far must be a number greater than near/);
  assert.throws(() => encodeDepth8(NaN, 1, 10), /z must be a number/);
  assert.throws(() => decodeDepth8(256, 1, 10), /byte must be an integer 0..255/);
  assert.throws(() => decodeDepth8(1.5, 1, 10), /byte must be an integer/);
  assert.throws(() => linearViewDepth(1.1, 1, 10), /buffer must be a number 0..1/);
});

test('raw depth-buffer value to view distance: 0 is near, 1 is far, and it is non-linear in between', () => {
  near(linearViewDepth(0, 0.1, 1000), 0.1);
  near(linearViewDepth(1, 0.1, 1000), 1000, 1e-6);
  // half the buffer range is only about 0.2 m away for near 0.1, far 1000
  near(linearViewDepth(0.5, 0.1, 1000), (0.1 * 1000) / (1000 - 0.5 * 999.9), 1e-9);
  assert.ok(linearViewDepth(0.5, 0.1, 1000) < 0.21);
});

test('fitDepthRange: padded min and max, near never below minNear, far always above near', () => {
  const r = fitDepthRange([4, 10, 30]);
  near(r.near, 4 - 1.3); near(r.far, 30 + 1.3);
  assert.equal(fitDepthRange([0.02, 5], { margin: 0.5, minNear: 0.1 }).near, 0.1);
  const same = fitDepthRange([7, 7], { margin: 0 });
  assert.ok(same.far > same.near);
  assert.throws(() => fitDepthRange([]), /non-empty list/);
  assert.throws(() => fitDepthRange([1, -2]), /positive/);
  assert.throws(() => fitDepthRange([1, 2], { margin: 2 }), /margin/);
});

test('depth descriptor for the three-camera shoot: widest camera range, 8-bit, warns that 1000 m is coarse', () => {
  const d = depthPassDescriptor(threeCameraShoot());
  assert.equal(d.encoding, 'linear-8bit-near-white');
  assert.equal(d.bits, 8);
  assert.equal(d.near, 0.1);
  assert.equal(d.far, 1000);
  near(d.stepMetres, 999.9 / 255);
  assert.equal(d.nearByte, 255); assert.equal(d.farByte, 0);
  assert.deepEqual(d.cameras, ['cam-wide', 'cam-mid', 'cam-close']);
  assert.match(d.warning, /each 8-bit step is 3\.92 m/);
});

test('depth descriptor with a fitted range has no warning and a fine step', () => {
  const d = depthPassDescriptor(threeCameraShoot(), fitDepthRange([3, 35]));
  assert.equal(d.warning, null);
  assert.ok(d.stepMetres < 0.2);
  assert.throws(() => depthPassDescriptor(threeCameraShoot(), { near: 10, far: 5 }), /far must be a number greater than near/);
  assert.throws(() => depthPassDescriptor(threeCameraShoot(), 'x'), /range must be/);
});
