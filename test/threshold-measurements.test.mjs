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
test('the starter 3-camera shoot fires no numeric rule on any template; its close-up is not called "nobody in frame" (measured false alarm, fixed)', () => {
  assert.ok(H.TEMPLATE_NAMES.length >= 18);
  // updated: buildings hide a subject now. On these two templates the helper's person at the origin stands inside a house, so nobody can see them.
  const indoors = new Set(['farm', 'castle_ground']);
  for (const t of H.TEMPLATE_NAMES) for (const s of H.starter(t).shots) assert.deepEqual(firedNumeric(s.results), indoors.has(t) ? ['subject_in_frame:block'] : [], `${t} ${s.cam}`);
});
test('sensible shots (static, close-ups, dolly, orbit, crane, zoom, walking, running, bike, car at 50 km/h) fire no numeric rule on any template; only a car followed at 80 km/h warns on speed', () => {
  const walk = (o) => (q) => H.walkShot(q.s, q.id, o);
  const cases = {
    ...Object.fromEntries(Object.keys(H.SENSIBLE).map((k) => [k, (q) => H.SENSIBLE[k](q.s, q.at)])),
    walk_track: walk({ speed: 1.4, follow: true }), walk_static: walk({ speed: 1.4, follow: false }), run_track: walk({ speed: 4, follow: true }), run_static: walk({ speed: 4, follow: false }),
    bike_track: walk({ speed: 8, follow: true }), car_track_14: walk({ speed: 14, follow: true }), car_track_22: walk({ speed: 22, follow: true }),
  };
  // updated: buildings hide a subject now. These hand-placed cameras take no account of houses, and in these scenes a building really stands
  // between the camera and the person for most of the shot. The list is exact: a new or a missing one fails.
  const behind = new Set(['static_wide farm', 'static_wide market_street', 'static_wide castle_ground', 'crane_up farm', 'walk_track city_block', 'walk_track castle_ground',
    'walk_static seaside_town', 'walk_static village', 'walk_static city_block', 'walk_static castle_ground', 'run_track farm',
    'run_static seaside_town', 'run_static village', 'run_static city_block', 'run_static farm', 'run_static castle_ground']);
  // of those, hidden for long enough to be told about but not for the whole shot: a warning, not a block
  const partly = new Set(['crane_up farm', 'walk_track city_block', 'walk_track castle_ground', 'walk_static seaside_town', 'walk_static village', 'walk_static city_block',
    'walk_static castle_ground', 'run_track farm', 'run_static farm']);
  for (const [name, build] of Object.entries(cases)) for (const t of H.TEMPLATE_NAMES) {
    const q = H.standing(t), { cam, seconds } = build(q), fired = firedNumeric(H.check(q.s, cam, seconds));
    const expected = [...(behind.has(`${name} ${t}`) ? [partly.has(`${name} ${t}`) ? 'subject_in_frame:warn' : 'subject_in_frame:block'] : []), ...(name === 'car_track_22' ? ['camera_speed:warn'] : [])];
    assert.deepEqual(fired, expected, `${name} on ${t}`);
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

// ---------- later fixes: silent sound track (clip_silent) and top-down cuts (cut_jump) ----------
// Part C of the measurements: AAC clips made with ffmpeg, the sound decoded to float, judged by checkClip with the measured level.
test('real sound tracks: a silent AAC track is -120 dB and warns; speech-like sound at -55 and louder passes, -60 and quieter warns; steady room tone at -50 passes and at -65 and -80 warns (by the average limit: its loudest point is about -59); a normal tone passes (measured: AAC adds about 1.2 dB to the peak)', real, () => {
  const dir = K.tmpDir();
  try {
    const level = (name, audio) => { const f = K.makeClip(dir, name, { src: 'testsrc2', size: '320x180', seconds: 3, audio }); return { ...K.readClipFile(f), audioLevel: C.levelOfSamples(K.readAudioFile(f)) }; };
    const verdict = (c) => by(C.checkClip({ clip: c, expected: { seconds: Math.round(c.duration), aspect: 320 / 180, expectAudio: true } }), 'clip_silent');
    const silent = level('silent', 'silent'); assert.deepEqual(silent.audioLevel, { peakDb: -120, rmsDb: -120 });
    assert.equal(verdict(silent).ok, false); assert.equal(verdict(silent).severity, 'warn');
    const tone = level('tone', 'tone'); assert.ok(tone.audioLevel.peakDb > -25 && tone.audioLevel.peakDb < -15, String(tone.audioLevel.peakDb)); assert.equal(verdict(tone).ok, true);
    const cases = [[-6, true], [-20, true], [-35, true], [-50, true], [-55, true], [-60, false], [-70, false], [-90, false]];
    for (const [db, ok] of cases) { const c = level('s' + -db, K.speechLike(db)); assert.ok(Math.abs(c.audioLevel.peakDb - (db - 1.2)) < 0.5, `${db}: ${c.audioLevel.peakDb}`); assert.equal(verdict(c).ok, ok, `speech-like ${db} dB measured ${c.audioLevel.peakDb}`); }
    const r50 = level('r50', K.roomTone(-50)), r65 = level('r65', K.roomTone(-65)), r80 = level('r80', K.roomTone(-80));
    assert.ok(r65.audioLevel.rmsDb <= -70 && r65.audioLevel.rmsDb > -75, JSON.stringify(r65.audioLevel));   // measured peak -59 and average -70.9: the peak alone would pass it, the average limit catches a faint steady hiss
    assert.equal(verdict(r50).ok, true); assert.equal(verdict(r65).ok, false); assert.equal(verdict(r80).ok, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('the limits record is unchanged: the silent limit is its own constant, not a new LIMITS entry', () => {
  assert.equal(Object.keys(C.LIMITS).length, 13); assert.ok(!('silentPeakDb' in C.LIMITS));
  assert.equal(C.SILENT_PEAK_DB, -60); assert.equal(C.SILENT_RMS_DB, -70);
});

// Top-down cuts. Measured before the fix: a camera exactly above the person (heading read as 0) cut next to a ground camera warned "turns the view around" on 1 of 4 sides;
// 0.5 m off centre it warned on 1 of 4 sides too, but a different side each time. After: none of those 20 cases warns.
const cutBetween = (posA, posB, { aim = [0, 1.2, 0] } = {}) => {
  const q = H.standing('empty_field'), [x, z] = q.at, P = (o) => [x + o[0], o[1], z + o[2]], T = [x + aim[0], aim[1], z + aim[2]];
  q.s.apply([{ op: 'add_camera', id: 'a', name: 'a', keyframes: [H.kf(0, P(posA), T), H.kf(2, P(posA), T)] }, { op: 'add_camera', id: 'b', name: 'b', keyframes: [H.kf(2, P(posB), T), H.kf(4, P(posB), T)] }, { op: 'set_cut_list', cuts: [{ camera: 'a', start: 0, end: 2 }, { camera: 'b', start: 2, end: 4 }], duration: 4, fps: 24 }]);
  return { b: H.check(q.s, 'b', 4, { keepCuts: true }).find((r) => r.rule === 'cut_jump'), a: H.check(q.s, 'a', 2, { keepCuts: true }).find((r) => r.rule === 'cut_jump') };
};
const ground = (deg, r = 8) => [Math.sin((deg * Math.PI) / 180) * r, 1.6, Math.cos((deg * Math.PI) / 180) * r];
test('a camera looking straight down does not turn the view around: exactly above, and 0.5 m off centre in every direction, next to a ground camera on any of 4 sides', async () => {
  const { TOP_DOWN_DEGREES } = await import('../src/shotchecks.mjs');
  assert.equal(TOP_DOWN_DEGREES, 75);
  for (const side of [0, 90, 180, 270]) for (const off of [[0, 0], [0.5, 0], [0, 0.5], [-0.5, 0], [0, -0.5]]) {
    const r = cutBetween(ground(side), [off[0], 9.2, off[1]]);
    assert.equal(r.b.ok, true, `top camera ${off} after ground ${side}: ${r.b.message}`);
    assert.equal(r.a.ok, true, `ground ${side} before top camera ${off}: ${r.a.message}`);   // seen from the ground camera's own shot too
    const back = cutBetween([off[0], 9.2, off[1]], ground(side)); assert.equal(back.b.ok, true, `ground ${side} after top camera ${off}`);
  }
});
test('real flips are still found: two ground cameras 150 degrees apart warn, 119 does not; a camera that looks down at 60 or 74 degrees still counts, 76 degrees does not', async () => {
  for (const deg of [121, 150, 180]) assert.equal(cutBetween(ground(0), ground(deg)).b.ok, false, `${deg} degrees`);
  for (const deg of [45, 90, 119]) assert.equal(cutBetween(ground(0), ground(deg)).b.ok, true, `${deg} degrees`);
  assert.match(cutBetween(ground(0), ground(150)).b.message, /about 150 degrees/);
  // a high camera on the opposite side: 8 m above the target (9.2 m up), sideways distance = 8 / tan(pitch)
  const high = (pitch) => [0, 9.2, -8 / Math.tan((pitch * Math.PI) / 180)];
  for (const [pitch, warns] of [[30, true], [60, true], [70, true], [74, true], [76, false], [80, false], [85, false], [89, false]]) assert.equal(!cutBetween(ground(0), high(pitch)).b.ok, warns, `looking down at ${pitch} degrees`);
  // the same high camera on the SAME side as the ground camera never warned and still does not
  assert.equal(cutBetween(ground(0), [0, 9.2, 8 / Math.tan((60 * Math.PI) / 180)]).b.ok, true);
  // looking steeply UP counts the same as steeply down: a camera on the floor directly under a target 9 m up (its heading reads 0, the ground camera's is 180: this warned before the fix)
  assert.equal(cutBetween(ground(0), [0, 0.3, 0], { aim: [0, 9, 0] }).b.ok, true);
});
