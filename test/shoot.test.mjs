import test from 'node:test';
import assert from 'node:assert/strict';
import { fovDegrees, createCamera, validateCamera, addKeyframe, sampleCamera, validateCutList, createShoot, stateAt, stateAtFrame, threeCameraShoot, apertureLabel, parseAperture, smoothstep, FOCAL_MIN, FOCAL_MAX, SENSOR_MIN, FSTOP_MAX } from '../src/shoot.mjs';

const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);
const kf = (t, p, tg = [0, 0, 0], fl = 35) => ({ t, position: p, target: tg, focalLength: fl });

test('field of view: 50 mm and 24 mm on a 36 mm sensor, and 35 mm horizontal and vertical at 16:9', () => {
  near(fovDegrees(36, 50), 39.5978, 0.001);
  near(fovDegrees(36, 24), 73.7398, 0.001);
  const c = createCamera({ id: 'a', focalLength: 35, sensorWidth: 36, aspect: 16 / 9 });
  near(c.hfov, 54.4322, 0.001);
  near(c.vfov, 32.2688, 0.001); // sensor height 20.25 mm
  assert.equal(c.sensorHeight, 20.25);
  assert.equal(validateCamera(c), null);
});
test('longer lens gives a narrower view and a smaller sensor gives a narrower view for the same lens', () => {
  assert.ok(createCamera({ id: 'a', focalLength: 85 }).hfov < createCamera({ id: 'b', focalLength: 35 }).hfov);
  assert.ok(createCamera({ id: 'a', sensorWidth: 24 }).hfov < createCamera({ id: 'b', sensorWidth: 36 }).hfov);
});
test('lens values are clamped, never rejected silently out of range', () => {
  const c = createCamera({ id: 'a', focalLength: 1000, sensorWidth: 1, near: -5, far: 0 });
  assert.equal(c.focalLength, FOCAL_MAX);
  assert.equal(c.sensorWidth, SENSOR_MIN);
  assert.equal(createCamera({ id: 'b', focalLength: 1 }).focalLength, FOCAL_MIN);
  assert.ok(c.near > 0 && c.far > c.near);
  assert.equal(validateCamera(c), null);
  assert.equal(createCamera({ id: 'd', focalLength: NaN }).focalLength, 35);
});
test('camera creation refuses bad ids, apertures and interpolation modes', () => {
  assert.throws(() => createCamera({}), /id/);
  assert.throws(() => createCamera({ id: 'a', aperture: '2.8' }), /f\/2\.8/);
  assert.throws(() => createCamera({ id: 'a', aperture: `f/${FSTOP_MAX + 1}` }), /aperture/);
  assert.throws(() => createCamera({ id: 'a', interpolation: 'cubic' }), /interpolation/);
  assert.equal(parseAperture('f/1.8'), 1.8);
  assert.equal(apertureLabel(2.84), 'f/2.8');
  assert.equal(apertureLabel(0.1), 'f/0.7');
});
test('validateCamera catches a tampered FOV and out-of-order keyframes', () => {
  const c = createCamera({ id: 'a' });
  assert.match(validateCamera({ ...c, hfov: 10 }), /do not match/);
  assert.match(validateCamera({ ...c, keyframes: [kf(2, [0, 0, 0]), kf(1, [0, 0, 0])] }), /strictly increase/);
  assert.match(validateCamera({ ...c, focalLength: 5 }), /focalLength/);
  assert.match(validateCamera(null), /not an object/);
});
test('keyframes are sorted, duplicates and bad vectors throw, and addKeyframe does not mutate', () => {
  const c = createCamera({ id: 'a', keyframes: [kf(5, [1, 1, 1]), kf(1, [0, 0, 0])] });
  assert.deepEqual(c.keyframes.map((k) => k.t), [1, 5]);
  assert.throws(() => addKeyframe(c, kf(5, [2, 2, 2])), /two keyframes/);
  assert.throws(() => addKeyframe(c, { t: 2, position: [0, 0], target: [0, 0, 0] }), /position/);
  assert.throws(() => addKeyframe(c, kf(-1, [0, 0, 0])), /t must be/);
  const d = addKeyframe(c, kf(3, [9, 9, 9]));
  assert.equal(c.keyframes.length, 2);
  assert.deepEqual(d.keyframes.map((k) => k.t), [1, 3, 5]);
});
test('linear interpolation: exact midpoint, holds before the first and after the last keyframe', () => {
  const c = createCamera({ id: 'a', keyframes: [kf(0, [0, 0, 0], [0, 0, 0], 24), kf(4, [8, 4, -4], [0, 2, 0], 48)] });
  const mid = sampleCamera(c, 2);
  assert.deepEqual(mid.position, [4, 2, -2]);
  assert.deepEqual(mid.target, [0, 1, 0]);
  assert.equal(mid.focalLength, 36);
  near(mid.hfov, fovDegrees(36, 36), 1e-9);
  assert.deepEqual(sampleCamera(c, -5).position, [0, 0, 0]);
  assert.deepEqual(sampleCamera(c, 99).position, [8, 4, -4]);
  assert.equal(sampleCamera(c, 1).focalLength, 30);
});
test('ease interpolation: smoothstep values at 25%, 50% and 75%, flat at the ends', () => {
  const c = createCamera({ id: 'a', interpolation: 'ease', keyframes: [kf(0, [0, 0, 0]), kf(4, [100, 0, 0])] });
  assert.equal(sampleCamera(c, 1).position[0], 100 * 0.15625); // 3*0.0625 - 2*0.015625 = 0.15625
  assert.equal(sampleCamera(c, 2).position[0], 50);
  assert.equal(sampleCamera(c, 3).position[0], 84.375);
  assert.ok(sampleCamera(c, 0.1).position[0] < 100 * (0.1 / 4)); // slower than linear near the start
  assert.equal(smoothstep(-1), 0);
  assert.equal(smoothstep(2), 1);
  assert.equal(sampleCamera(c, 2, 'linear').position[0], 50);
  assert.equal(sampleCamera(c, 1, 'linear').position[0], 25);
  assert.throws(() => sampleCamera(c, 1, 'bounce'), /interpolation/);
});
test('sampling a camera with no keyframes or a bad time throws', () => {
  assert.throws(() => sampleCamera(createCamera({ id: 'a' }), 0), /no keyframes/);
  const c = createCamera({ id: 'a', keyframes: [kf(0, [0, 0, 0])] });
  assert.throws(() => sampleCamera(c, NaN), /number/);
});
test('cut list validation: gaps, overlaps, unknown camera, short or long, backwards', () => {
  const cams = [createCamera({ id: 'a' }), createCamera({ id: 'b' })];
  const ok = [{ camera: 'a', start: 0, end: 4 }, { camera: 'b', start: 4, end: 10 }];
  assert.equal(validateCutList(ok, cams, 10), null);
  assert.match(validateCutList([{ camera: 'a', start: 0, end: 4 }, { camera: 'b', start: 5, end: 10 }], cams, 10), /gap from 4 to 5/);
  assert.match(validateCutList([{ camera: 'a', start: 0, end: 5 }, { camera: 'b', start: 4, end: 10 }], cams, 10), /overlaps/);
  assert.match(validateCutList([{ camera: 'a', start: 1, end: 10 }], cams, 10), /gap from 0 to 1/);
  assert.match(validateCutList([{ camera: 'a', start: 0, end: 9 }], cams, 10), /before the clip ends/);
  assert.match(validateCutList([{ camera: 'a', start: 0, end: 11 }], cams, 10), /past the clip end/);
  assert.match(validateCutList([{ camera: 'z', start: 0, end: 10 }], cams, 10), /unknown camera/);
  assert.match(validateCutList([{ camera: 'a', start: 4, end: 4 }], cams, 10), /end must be after start/);
  assert.match(validateCutList([], cams, 10), /at least one/);
  assert.match(validateCutList(ok, cams, 0), /duration/);
  assert.match(validateCutList([{ camera: 'a', start: 'x', end: 4 }], cams, 10), /numbers/);
});
test('createShoot refuses bad fps, duplicate camera ids, bad cuts and cuts to a camera with no keyframes', () => {
  const a = createCamera({ id: 'a', keyframes: [kf(0, [0, 0, 0])] });
  const cuts = [{ camera: 'a', start: 0, end: 10 }];
  assert.throws(() => createShoot({ fps: 0, cameras: [a], cuts }), /fps/);
  assert.throws(() => createShoot({ fps: 24.5, cameras: [a], cuts }), /fps/);
  assert.throws(() => createShoot({ cameras: [a, a], cuts }), /unique/);
  assert.throws(() => createShoot({ cameras: [a], cuts: [{ camera: 'a', start: 0, end: 9 }] }), /before the clip ends/);
  assert.throws(() => createShoot({ cameras: [createCamera({ id: 'a' })], cuts }), /no keyframes/);
  assert.throws(() => createShoot({ cameras: [{ ...a, hfov: 1 }], cuts }), /do not match/);
});
test('3-camera 10 s clip at 24 fps has 240 frames mapped to the right cameras', () => {
  const s = threeCameraShoot({ fps: 24 });
  assert.equal(s.frames, 240);
  assert.equal(s.cameras.length, 3);
  const counts = {};
  for (let f = 0; f < 240; f++) { const id = stateAtFrame(s, f).camera; counts[id] = (counts[id] || 0) + 1; }
  assert.deepEqual(counts, { 'cam-wide': 96, 'cam-mid': 72, 'cam-close': 72 });
  assert.equal(stateAtFrame(s, 0).camera, 'cam-wide');
  assert.equal(stateAtFrame(s, 95).camera, 'cam-wide');
  assert.equal(stateAtFrame(s, 96).camera, 'cam-mid');   // 4.0 s
  assert.equal(stateAtFrame(s, 167).camera, 'cam-mid');
  assert.equal(stateAtFrame(s, 168).camera, 'cam-close'); // 7.0 s
  assert.equal(stateAtFrame(s, 239).camera, 'cam-close');
});
test('frame order is monotonic: each camera is active for one unbroken run of frames', () => {
  const s = threeCameraShoot({ fps: 30 });
  assert.equal(s.frames, 300);
  const seq = []; for (let f = 0; f < s.frames; f++) { const id = stateAtFrame(s, f).camera; if (seq[seq.length - 1] !== id) seq.push(id); }
  assert.deepEqual(seq, ['cam-wide', 'cam-mid', 'cam-close']);
});
test('stateAt snaps time to the frame grid and clamps outside the clip', () => {
  const s = threeCameraShoot({ fps: 24 });
  assert.equal(stateAt(s, 3.99).camera, 'cam-wide');
  assert.equal(stateAt(s, 4).camera, 'cam-mid');
  assert.equal(stateAt(s, 4).frame, 96);
  assert.equal(stateAt(s, 4.03).frame, 96);   // 4.03 s is inside frame 96 (4.0..4.0417)
  assert.equal(stateAt(s, 4.05).frame, 97);
  assert.equal(stateAt(s, -3).frame, 0);
  assert.equal(stateAt(s, 500).frame, 239);
  assert.equal(stateAt(s, 500).camera, 'cam-close');
  assert.throws(() => stateAt(s, NaN), /number/);
  assert.throws(() => stateAtFrame(s, 1.5), /integer/);
});
test('interpolated state inside the clip: wide camera at 2 s is halfway, mid camera ease at 5.5 s is halfway', () => {
  const s = threeCameraShoot({ fps: 24 });
  const w = stateAt(s, 2); // frame 48 -> t=2.0, wide keys 0..4 linear
  assert.deepEqual(w.position, [-15, 7, 17.5]);
  const m = stateAt(s, 5.5); // frame 132 -> t=5.5, mid keys 4..7 ease, u=0.5 -> smoothstep 0.5
  assert.deepEqual(m.position, [4.5, 2, 7]);
  assert.equal(m.focalLength, 42.5);
  near(m.hfov, fovDegrees(36, 42.5), 1e-9);
  const last = stateAt(s, 9.99);
  assert.equal(last.camera, 'cam-close');
  near(last.t, 239 / 24, 1e-12);
});
test('the same cut boundary falls on the same frame at 24, 25 and 30 fps', () => {
  for (const fps of [24, 25, 30, 60]) {
    const s = threeCameraShoot({ fps });
    assert.equal(s.frames, 10 * fps);
    assert.equal(stateAtFrame(s, 4 * fps - 1).camera, 'cam-wide');
    assert.equal(stateAtFrame(s, 4 * fps).camera, 'cam-mid');
    assert.equal(stateAtFrame(s, 7 * fps).camera, 'cam-close');
  }
});
test('fractional cut times work at 24 fps and the shoot copies its inputs', () => {
  const a = createCamera({ id: 'a', keyframes: [kf(0, [0, 0, 0])] }), b = createCamera({ id: 'b', keyframes: [kf(0, [1, 1, 1])] });
  const cuts = [{ camera: 'a', start: 0, end: 2.5 }, { camera: 'b', start: 2.5, end: 5 }];
  const s = createShoot({ duration: 5, fps: 24, cameras: [a, b], cuts });
  assert.equal(s.frames, 120);
  assert.equal(stateAtFrame(s, 59).camera, 'a');
  assert.equal(stateAtFrame(s, 60).camera, 'b');
  cuts[0].end = 99;
  assert.equal(s.cuts[0].end, 2.5);
});
