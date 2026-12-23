// Pins the measurements in docs/threshold-measurements.md: the starting limits in src/shotchecks.mjs and src/clipcheck.mjs were run against shoots built from the app's own
// templates and against real clips; these tests keep the cases that measurement turned up. Nothing here is a big file: shoots and frames are built in code, and the few real clips
// are made by the ffmpeg on the machine (skipped when there is none).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as H from './helpers/shoots.mjs';
import * as K from './helpers/clips.mjs';
import * as C from '../src/clipcheck.mjs';
import { LIMITS as SL } from '../src/shotchecks.mjs';

const NUM = ['subject_in_frame', 'shot_length', 'lens_range', 'cut_jump', 'camera_speed'];
const by = (r, rule) => r.find((x) => x.rule === rule);
const firedNumeric = (r) => r.filter((x) => !x.ok && NUM.includes(x.rule)).map((x) => `${x.rule}:${x.severity}`);

test('the limits are exactly the ones that were measured and kept (change one only with new numbers in docs/threshold-measurements.md)', () => {
  assert.deepEqual({ ...SL }, { minShotSeconds: 1, minHfov: 15, maxHfov: 90, maxCameraSpeed: 15, flipDegrees: 120, samePlaceMetres: 10, minInFrameFraction: 0.5 });
  assert.deepEqual({ ...C.LIMITS }, { lengthTolerance: 0.1, lengthToleranceMin: 0.25, lengthBlockFraction: 0.5, aspectTolerance: 0.02, aspectBlockFraction: 0.15, minWidth: 256, minHeight: 144, blackLuma: 16, blackWarnFraction: 0.5, blackBlockFraction: 0.9, frozenDiff: 0.5, frozenWarnFraction: 0.5, frozenBlockFraction: 1 });
});

// ---------- A. shots ----------
test('the starter 3-camera shoot fires no numeric rule on any of the 14 templates; its close-up is not called "nobody in frame" (measured false alarm, fixed)', () => {
  assert.equal(H.TEMPLATE_NAMES.length, 14);
  for (const t of H.TEMPLATE_NAMES) for (const s of H.starter(t).shots) assert.deepEqual(firedNumeric(s.results), [], `${t} ${s.cam}`);
});
test('sensible shots (static, close-ups, dolly, orbit, crane, zoom, walking, running, bike, car at 50 km/h) fire no numeric rule on any template; only a car followed at 80 km/h warns on speed', () => {
  const walk = (o) => (q) => H.walkShot(q.s, q.id, o);
  const cases = {
    ...Object.fromEntries(Object.keys(H.SENSIBLE).map((k) => [k, (q) => H.SENSIBLE[k](q.s, q.at)])),
    walk_track: walk({ speed: 1.4, follow: true }), walk_static: walk({ speed: 1.4, follow: false }), run_track: walk({ speed: 4, follow: true }), run_static: walk({ speed: 4, follow: false }),
    bike_track: walk({ speed: 8, follow: true }), car_track_14: walk({ speed: 14, follow: true }), car_track_22: walk({ speed: 22, follow: true }),
  };
  for (const [name, build] of Object.entries(cases)) for (const t of H.TEMPLATE_NAMES) {
    const q = H.standing(t), { cam, seconds } = build(q), fired = firedNumeric(H.check(q.s, cam, seconds));
    assert.deepEqual(fired, name === 'car_track_22' ? ['camera_speed:warn'] : [], `${name} on ${t}`);
  }
});
test('a person who runs past a still camera is in frame for about 82% of a 6 s shot (measured), so it passes the 50% limit', () => {
  const q = H.standing('empty_field'), { cam, seconds } = H.walkShot(q.s, q.id, { speed: 4, follow: false }), f = H.inFrameFraction(H.check(q.s, cam, seconds));
  assert.ok(f >= 0.8 && f <= 0.85, String(f));
});
test('bad shots are caught: aimed away blocks, 0.5 s, 14 mm, 200 mm and a 30 m/s fly-past warn', () => {
  const mk = (name, kfs, seconds) => { const q = H.standing('empty_field'); const [px, pz] = q.at; H.add(q.s, 'c', kfs(px, pz)); return H.check(q.s, 'c', seconds); };
  const still = (a, b, f = 35) => (px, pz) => [H.kf(0, a(px, pz), b(px, pz), f), H.kf(4, a(px, pz), b(px, pz), f)];
  const eye = (px, pz) => [px, 1.6, pz + 8], at = (px, pz) => [px, 1.2, pz];
  assert.deepEqual(firedNumeric(mk('away', still(eye, (px, pz) => [px, 1.6, pz + 30]), 4)), ['subject_in_frame:block']);
  assert.deepEqual(firedNumeric(mk('short', (px, pz) => [H.kf(0, eye(px, pz), at(px, pz)), H.kf(0.5, eye(px, pz), at(px, pz))], 0.5)), ['shot_length:warn']);
  assert.deepEqual(firedNumeric(mk('14mm', still(eye, at, 14), 4)), ['lens_range:warn']);
  assert.deepEqual(firedNumeric(mk('200mm', still((px, pz) => [px, 1.6, pz + 30], at, 200), 4)), ['lens_range:warn']);
  assert.deepEqual(firedNumeric(mk('fast', (px, pz) => [H.kf(0, [px - 60, 6, pz + 10], at(px, pz)), H.kf(4, [px + 60, 6, pz + 10], at(px, pz))], 4)), ['camera_speed:warn']);
});
test('the edges of the limits are where they are written: speed 14.9 passes and 15.1 warns; lens 18 mm (90 deg) passes and 17 mm warns; 135 mm passes and 150 mm warns; 1.0 s passes and 0.9 s warns', () => {
  const run = (kfs, seconds, focal) => { const q = H.standing('empty_field'); H.add(q.s, 'c', kfs(...q.at)); return firedNumeric(H.check(q.s, 'c', seconds)); };
  const line = (v) => (px, pz) => [H.kf(0, [px - (v * 4) / 2, 1.6, pz + 12], [px, 1.2, pz]), H.kf(4, [px + (v * 4) / 2, 1.6, pz + 12], [px, 1.2, pz])];
  assert.deepEqual(run(line(14.9), 4), []); assert.deepEqual(run(line(15.1), 4), ['camera_speed:warn']);
  const lens = (f) => (px, pz) => [H.kf(0, [px, 1.6, pz + 8], [px, 1.2, pz], f), H.kf(4, [px, 1.6, pz + 8], [px, 1.2, pz], f)];
  assert.deepEqual(run(lens(18), 4), []); assert.deepEqual(run(lens(17), 4), ['lens_range:warn']);
  assert.deepEqual(run(lens(135), 4), []); assert.deepEqual(run(lens(150), 4), ['lens_range:warn']);
  const len = (s) => (px, pz) => [H.kf(0, [px, 1.6, pz + 8], [px, 1.2, pz]), H.kf(s, [px, 1.6, pz + 8], [px, 1.2, pz])];
  assert.deepEqual(run(len(1), 1), []); assert.deepEqual(run(len(0.9), 0.9), ['shot_length:warn']);
});
test('an "ease" move peaks at 1.5 times its average speed (measured), so 40 m in 4 s (10 m/s on average) reaches exactly the 15 m/s limit and does not warn, 44 m does', () => {
  const run = (m) => { const q = H.standing('empty_field'), [x, z] = q.at; H.add(q.s, 'c', [H.kf(0, [x, 1.6, z + 12 + m], [x, 1.2, z]), H.kf(4, [x, 1.6, z + 12], [x, 1.2, z])], { interpolation: 'ease' }); return [H.measure(q.s, 'c', 4).speed, firedNumeric(H.check(q.s, 'c', 4))]; };
  const [a, fa] = run(40); assert.ok(a > 14.9 && a <= 15.0001, String(a)); assert.deepEqual(fa, []);
  const [b, fb] = run(44); assert.ok(b > 16, String(b)); assert.deepEqual(fb, ['camera_speed:warn']);
});
test('cut flip: two cameras on the same person pass up to 119 degrees apart and warn from 121', () => {
  for (const [deg, ok] of [[45, true], [90, true], [110, true], [119, true], [121, false], [150, false], [180, false]]) {
    const q = H.standing('empty_field'), [x, z] = q.at, p = (a) => [x + Math.sin((a * Math.PI) / 180) * 8, 1.6, z + Math.cos((a * Math.PI) / 180) * 8];
    q.s.apply([{ op: 'add_camera', id: 'a', name: 'a', keyframes: [H.kf(0, p(0), [x, 1.2, z]), H.kf(2, p(0), [x, 1.2, z])] }, { op: 'add_camera', id: 'b', name: 'b', keyframes: [H.kf(2, p(deg), [x, 1.2, z]), H.kf(4, p(deg), [x, 1.2, z])] }, { op: 'set_cut_list', cuts: [{ camera: 'a', start: 0, end: 2 }, { camera: 'b', start: 2, end: 4 }], duration: 4, fps: 24 }]);
    assert.equal(by(H.check(q.s, 'b', 4, { keepCuts: true }), 'cut_jump').ok, ok, `${deg} degrees`);
  }
});
test('subject in frame: a 85 mm close-up on a head 3 m away counts the person as in frame, and a second person 200 m away does not change that', () => {
  const q = H.standing('empty_field'), [x, z] = q.at;
  H.add(q.s, 'c', [H.kf(0, [x + 3, 1.65, z], [x, 1.65, z], 85), H.kf(6, [x + 3, 1.65, z], [x, 1.65, z], 85)]);
  q.s.apply([{ op: 'add_cast', id: 'far', kind: 'person', name: 'Far', position: [x + 200, 0, z], heading: 0, scale: 1 }]);
  const r = H.check(q.s, 'c', 6);
  assert.equal(r.length, 7);
  assert.equal(by(r, 'subject_in_frame').ok, true, 'the person standing 3 m away at 85 mm is in frame (head and chest)');
});

// ---------- B. clips ----------
// An MP4 with the boxes the reader walks: ftyp, then moov with one trak per handler type.
const box = (type, ...parts) => { const body = Buffer.concat(parts), h = Buffer.alloc(8); h.writeUInt32BE(8 + body.length); h.write(type, 4, 'latin1'); return Buffer.concat([h, body]); };
const trak = (handler) => box('trak', box('mdia', box('hdlr', Buffer.concat([Buffer.alloc(8), Buffer.from(handler, 'latin1'), Buffer.alloc(12)]))));
const mp4 = (...handlers) => new Uint8Array(Buffer.concat([box('ftyp', Buffer.from('isom0000isom', 'latin1')), box('moov', ...handlers.map(trak))]));
test('sound track: only whether a sound track EXISTS is checked, so a silent track passes (a known gap, see docs/threshold-measurements.md)', () => {
  assert.equal(C.audioInMp4(mp4('vide', 'soun')), true);
  assert.equal(C.audioInMp4(mp4('vide')), false);
});

const flat = (luma, w = 16, h = 9) => { const data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = luma; data[i * 4 + 3] = 255; } return { width: w, height: h, data }; };
const clip = (frames, over = {}) => ({ type: 'video/mp4', bytes: 1e6, duration: 4, width: 960, height: 544, hasAudio: true, frames, ...over });
const want = { seconds: 4, aspect: 960 / 544, expectAudio: true };
const rule = (frames, name, over) => by(C.checkClip({ clip: clip(frames, over), expected: want }), name);
test('black: mean brightness 16 or under counts as black (measured: real black decodes to 0 to 8, a lit scene to 100 and up), 17 does not; with 8 frames, 7 black warns and 8 block', () => {
  const lit = (l) => Array.from({ length: 8 }, (_, i) => flat(l + (i % 2) * 3));   // brightness alternates so the picture is not also frozen
  assert.equal(rule(lit(0), 'clip_black').severity, 'block');
  assert.equal(rule(lit(13), 'clip_black').severity, 'block');       // 13 and 16: both at or under the limit
  assert.equal(rule([...lit(13).slice(0, 7), flat(120)], 'clip_black').severity, 'warn');   // 7 of 8 is 0.875: under the 0.9 block share
  assert.equal(rule(lit(17), 'clip_black').ok, true);
  assert.equal(rule(lit(110), 'clip_black').ok, true);
});
test('frozen: a mean change of 0.5 or less between sampled frames counts as the same picture (measured: a held frame decodes to exactly 0.00, real moving clips 3 to 11)', () => {
  const step = (d) => Array.from({ length: 8 }, (_, i) => flat(100 + i * d));
  assert.equal(rule(step(0), 'clip_frozen').severity, 'block');
  assert.equal(rule(step(4), 'clip_frozen').ok, true);
});
test('frozen at half a level: a picture where 45% of pixels change by one level is the same picture; 55% is not', () => {
  const mix = (share) => (i) => { const f = flat(100); for (let p = 0; p < f.width * f.height * share; p++) { const v = 100 + (i % 2); f.data[p * 4] = f.data[p * 4 + 1] = f.data[p * 4 + 2] = v; } return f; };
  const seq = (share) => Array.from({ length: 8 }, (_, i) => mix(share)(i));
  assert.equal(rule(seq(0.45), 'clip_frozen').severity, 'block');
  assert.equal(rule(seq(0.55), 'clip_frozen').ok, true);
});
test('very short clips: the 8 sample times repeat the same decoded frame below about 0.17 s at 24 fps, so a clip of 0.3 s still passes the frozen rule, 0.17 s and 0.1 s warn and one frame blocks', () => {
  const sampled = (seconds, fps = 24) => { const n = Math.max(1, Math.round(seconds * fps)); return C.sampleTimes(seconds).map((t) => flat(40 + 5 * Math.min(n - 1, Math.floor(t * fps + 1e-9)))); };
  assert.equal(rule(sampled(1), 'clip_frozen').ok, true);
  assert.equal(rule(sampled(0.5), 'clip_frozen').ok, true);
  assert.equal(rule(sampled(0.3), 'clip_frozen').ok, true);
  assert.equal(rule(sampled(0.17), 'clip_frozen').severity, 'warn');
  assert.equal(rule(sampled(0.1), 'clip_frozen').severity, 'warn');    // 2 decoded frames: 6 of the 7 neighbouring pairs are the same frame
  assert.equal(rule(sampled(0.04), 'clip_frozen').severity, 'block');  // one frame only
});
test('length: a video model\'s frame counts (8n+1 frames at 24 fps, 4n+1 at 16 fps) land within the tolerance of a whole-second shot, so none of them is warned', () => {
  for (const [fps, step] of [[24, 8], [16, 8], [24, 4], [16, 4]]) for (const shot of [2, 3, 4, 5, 6, 8, 10]) {
    const best = Math.round((shot * fps - 1) / step) * step + 1, d = best / fps;
    assert.equal(by(C.checkClip({ clip: clip(Array.from({ length: 8 }, (_, i) => flat(50 + i * 10)), { duration: d }), expected: { ...want, seconds: shot } }), 'clip_length').ok, true, `${shot} s at ${fps} fps, ${step}n+1 frames = ${d} s`);
  }
});

// Real clips from the ffmpeg on this machine (skipped without one). Small and short so the test is quick.
const real = { skip: K.hasFfmpeg ? false : 'ffmpeg is not installed here' };
test('real clips: moving passes; black and almost black block; a held frame blocks; no audio warns; a silent track passes; short clips are read', real, () => {
  const dir = K.tmpDir();
  try {
    const mk = (name, o) => K.readClipFile(K.makeClip(dir, name, { size: '320x180', seconds: 3, audio: 'tone', ...o }));
    const run = (c, over = {}) => C.checkClip({ clip: c, expected: { seconds: Math.round(c.duration * 10) / 10, aspect: 320 / 180, expectAudio: true, ...over } });
    const failed = (r) => r.filter((x) => !x.ok).map((x) => `${x.rule}:${x.severity}`);
    assert.deepEqual(failed(run(mk('moving', { src: 'testsrc2' }))), []);
    assert.deepEqual(failed(run(mk('black', { src: 'color=c=black' }))), ['clip_black:block', 'clip_frozen:block']);
    assert.deepEqual(failed(run(mk('dark', { src: 'color=c=0x080808' }))), ['clip_black:block', 'clip_frozen:block']);
    assert.deepEqual(failed(run(mk('frozen', { src: 'testsrc2', vf: 'trim=end_frame=1,loop=loop=-1:size=1,setpts=N/24/TB' }))), ['clip_frozen:block']);
    assert.deepEqual(failed(run(mk('noaudio', { src: 'testsrc2', audio: null }))), ['clip_audio:warn']);
    const silent = mk('silent', { src: 'testsrc2', audio: 'silent' });
    assert.equal(silent.hasAudio, true); assert.deepEqual(failed(run(silent)), []);
    assert.deepEqual(failed(run(mk('short', { src: 'testsrc2', seconds: 0.5 }))), []);
    const wrong = run(mk('moving2', { src: 'testsrc2' }), { seconds: 10 });
    assert.equal(by(wrong, 'clip_length').severity, 'block');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
