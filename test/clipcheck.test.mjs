// Clip check (src/clipcheck.mjs): synthetic frames, no video, no DOM, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/clipcheck.mjs';

const frame = (w, h, rgb) => { const data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { data[i * 4] = rgb[0]; data[i * 4 + 1] = rgb[1]; data[i * 4 + 2] = rgb[2]; data[i * 4 + 3] = 255; } return { width: w, height: h, data }; };
const moving = (n, w = 16, h = 9) => Array.from({ length: n }, (_, i) => frame(w, h, [20 + i * 25, 40 + i * 20, 60]));
const good = (over = {}) => ({ type: 'video/mp4', bytes: 1e6, duration: 5, width: 960, height: 544, hasAudio: false, frames: moving(8), ...over });
const exp = { seconds: 5, aspect: 960 / 544, expectAudio: false };
const by = (rs, rule) => rs.find((r) => r.rule === rule);

test('a good clip passes every rule, in RULES order, and the summary says so', () => {
  const rs = C.checkClip({ clip: good(), expected: exp });
  assert.deepEqual(rs.map((r) => r.rule), [...C.RULES]);
  assert.ok(rs.every((r) => r.ok), JSON.stringify(rs.filter((r) => !r.ok)));
  assert.equal(C.summariseClip(rs), 'All clip checks passed.');
  assert.deepEqual(C.clipBlockers(rs), []);
});
test('length: within the tolerance passes, a little off warns, far off blocks', () => {
  assert.ok(by(C.checkClip({ clip: good({ duration: 5.4 }), expected: exp }), 'clip_length').ok);
  const w = by(C.checkClip({ clip: good({ duration: 4 }), expected: exp }), 'clip_length');
  assert.equal(w.ok, false); assert.equal(w.severity, 'warn'); assert.match(w.message, /too short by 1 s/);
  const b = by(C.checkClip({ clip: good({ duration: 12 }), expected: exp }), 'clip_length');
  assert.equal(b.severity, 'block'); assert.match(b.message, /too long/);
  assert.equal(by(C.checkClip({ clip: good({ duration: NaN }), expected: exp }), 'clip_length').severity, 'block');
  assert.equal(by(C.checkClip({ clip: good({ duration: Infinity }), expected: exp }), 'clip_length').severity, 'block');
});
test('size: the wrong shape warns or blocks, a tiny picture warns, unreadable blocks', () => {
  assert.ok(by(C.checkClip({ clip: good(), expected: exp }), 'clip_size').ok);
  const w = by(C.checkClip({ clip: good({ width: 1000, height: 544 }), expected: exp }), 'clip_size');
  assert.equal(w.ok, false); assert.equal(w.severity, 'warn');
  assert.equal(by(C.checkClip({ clip: good({ width: 540, height: 960 }), expected: exp }), 'clip_size').severity, 'block');
  assert.match(by(C.checkClip({ clip: good({ width: 160, height: 90 }), expected: { ...exp, aspect: 16 / 9 } }), 'clip_size').message, /too small/);
  assert.equal(by(C.checkClip({ clip: good({ width: 0 }), expected: exp }), 'clip_size').severity, 'block');
});
test('black frames: a few are fine, most warn, nearly all block', () => {
  const dark = frame(16, 9, [0, 0, 0]);
  assert.ok(by(C.checkClip({ clip: good({ frames: [dark, ...moving(7)] }), expected: exp }), 'clip_black').ok);
  assert.equal(by(C.checkClip({ clip: good({ frames: [...Array(5).fill(dark), ...moving(3)] }), expected: exp }), 'clip_black').severity, 'warn');
  const all = by(C.checkClip({ clip: good({ frames: Array(8).fill(dark) }), expected: exp }), 'clip_black');
  assert.equal(all.severity, 'block'); assert.match(all.message, /8 of 8/);
});
test('frozen frames: identical pictures block, some identical warn, moving passes', () => {
  const f = frame(16, 9, [90, 120, 150]);
  assert.equal(by(C.checkClip({ clip: good({ frames: Array(8).fill(f) }), expected: exp }), 'clip_frozen').severity, 'block');
  assert.equal(by(C.checkClip({ clip: good({ frames: [f, f, f, f, f, ...moving(3)] }), expected: exp }), 'clip_frozen').severity, 'warn');
  assert.ok(by(C.checkClip({ clip: good({ frames: moving(8) }), expected: exp }), 'clip_frozen').ok);
});
test('no frames: black and frozen cannot be judged and say so (a warning, never a pass)', () => {
  const rs = C.checkClip({ clip: good({ frames: [] }), expected: exp });
  assert.equal(by(rs, 'clip_black').ok, false); assert.equal(by(rs, 'clip_frozen').ok, false);
  assert.equal(by(C.checkClip({ clip: good({ frames: [{ width: 4, height: 4, data: new Uint8ClampedArray(3) }] }), expected: exp }), 'clip_black').ok, false);
});
test('audio: only matters when sound cues are expected; missing and unknown both warn', () => {
  const e = { ...exp, expectAudio: true };
  assert.ok(by(C.checkClip({ clip: good({ hasAudio: true }), expected: e }), 'clip_audio').ok);
  assert.match(by(C.checkClip({ clip: good({ hasAudio: false }), expected: e }), 'clip_audio').message, /no sound track/);
  assert.match(by(C.checkClip({ clip: good({ hasAudio: null }), expected: e }), 'clip_audio').message, /could not tell/);
  assert.ok(by(C.checkClip({ clip: good({ hasAudio: false }), expected: exp }), 'clip_audio').ok);
});
test('the existing upload guard is asked, never bypassed: a file it refuses is reported as such', () => {
  const rs = C.checkClip({ clip: good({ type: 'video/quicktime' }), expected: exp });
  assert.equal(by(rs, 'clip_file').ok, false); assert.match(by(rs, 'clip_file').message, /upload guard would refuse.*MP4 or WebM/);
  assert.match(by(C.checkClip({ clip: good({ bytes: 30 * 1048576 }), expected: exp }), 'clip_file').message, /at most 20 MB/);
  assert.match(by(C.checkClip({ clip: good({ head: new Uint8Array(12) }), expected: exp }), 'clip_file').message, /does not look like an MP4/);
});
test('a missing or odd clip never throws', () => {
  assert.equal(C.checkClip({})[0].severity, 'block');
  assert.equal(C.checkClip()[0].rule, 'clip_file');
  assert.doesNotThrow(() => C.checkClip({ clip: { frames: 'x' }, expected: null }));
});
test('limits can be tightened but the defaults are frozen', () => {
  assert.ok(Object.isFrozen(C.LIMITS) && Object.isFrozen(C.RULES));
  assert.equal(by(C.checkClip({ clip: good({ duration: 5.4 }), expected: exp, limits: { lengthTolerance: 0, lengthToleranceMin: 0.1 } }), 'clip_length').ok, false);
});
test('sampleTimes, sampleSize, lumaOf and frameDiff', () => {
  assert.deepEqual(C.sampleTimes(4, 4), [0.5, 1.5, 2.5, 3.5]);
  assert.deepEqual(C.sampleTimes(0), []); assert.deepEqual(C.sampleTimes(NaN), []);
  assert.equal(C.sampleTimes(10, 999).length, C.MAX_SAMPLES);
  assert.deepEqual(C.sampleSize(1920, 1080), { width: 160, height: 90 });
  assert.equal(C.sampleSize(0, 5), null);
  assert.equal(Math.round(C.lumaOf(frame(2, 2, [255, 255, 255]))), 255);
  assert.equal(C.lumaOf({ width: 2, height: 2, data: new Uint8ClampedArray(4) }), null);
  assert.equal(C.frameDiff(frame(2, 2, [0, 0, 0]), frame(2, 2, [100, 100, 100])), 100);
  assert.equal(C.frameDiff(frame(2, 2, [0, 0, 0]), frame(3, 2, [0, 0, 0])), null);
});
test('audioInMp4 reads the sound track from the boxes; non-MP4 gives null', () => {
  const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const box = (type, ...kids) => { const body = kids.flat(); return [...u32(8 + body.length), ...[...type].map((c) => c.charCodeAt(0)), ...body]; };
  const hdlr = (h) => box('hdlr', [0, 0, 0, 0, 0, 0, 0, 0], [...h].map((c) => c.charCodeAt(0)), new Array(12).fill(0));
  const trak = (h) => box('trak', box('mdia', hdlr(h)));
  const mp4 = (...tr) => new Uint8Array([...box('ftyp', [...'isom'].map((c) => c.charCodeAt(0)), [0, 0, 0, 0]), ...box('mdat', [1, 2, 3, 4]), ...box('moov', ...tr)]);
  assert.equal(C.audioInMp4(mp4(trak('vide'), trak('soun'))), true);
  assert.equal(C.audioInMp4(mp4(trak('vide'))), false);
  assert.equal(C.audioInMp4(new Uint8Array(100)), null);
  assert.equal(C.audioInMp4(new Uint8Array([1, 2, 3])), null);
  assert.equal(C.audioInMp4('x'), null);
  const bad = mp4(trak('vide')); bad[0] = 255;   // a nonsense first box size stops the walk, never loops or throws
  assert.equal(C.audioInMp4(bad), null);
});
test('expectedFromShot: seconds from the shot, aspect from its camera, sound expected only when a cue falls inside the shot', async () => {
  const { buildTemplate } = await import('../src/templates.mjs');
  const { createStore } = await import('../src/editor/store.mjs');
  const { shotsFromWorld } = await import('../src/film.mjs');
  const s = createStore(buildTemplate('seaside_town'));
  s.apply([{ op: 'add_cast', id: 'p1', kind: 'person', position: [0, 0, 0] }, { op: 'add_camera', id: 'cam1', aspect: 2, keyframes: [{ t: 0, position: [0, 2, 10], target: [0, 1, 0], focalLength: 35 }] }, { op: 'set_cut_list', cuts: [{ camera: 'cam1', start: 0, end: 4 }], duration: 4, fps: 24 }]);
  let w = s.getWorld(); const shot = shotsFromWorld(w)[0];
  assert.deepEqual(C.expectedFromShot({ world: w, shot }), { seconds: 4, aspect: 2, expectAudio: false });
  const { setShotCuesOps, shotsOf, newCue } = await import('../src/soundshots.mjs');
  const so = shotsOf(w)[0]; const cue = { ...newCue(w, so, 'ambience', []), what: 'wind', start: 0, end: 2 };
  const sc = setShotCuesOps(w, so.id, [cue]); assert.ok(sc.ok, sc.errors.join(' ')); s.apply(sc.ops, { internal: true }); w = s.getWorld();
  assert.equal(C.expectedFromShot({ world: w, shot }).expectAudio, true);
  assert.deepEqual(C.expectedFromShot({ world: w, shot, wholeShoot: true }), { seconds: 4, aspect: 2, expectAudio: true });
  assert.deepEqual(C.expectedFromShot({}), { seconds: null, aspect: null, expectAudio: false });
});

// ---------- clip_silent: advice about a sound track that exists but is silent ----------
const want = { seconds: 5, aspect: 960 / 544, expectAudio: true };
const lv = (peakDb, rmsDb = peakDb - 8) => ({ peakDb, rmsDb });
test('levelOfSamples: peak and rms in dBFS over all channels; silence is -120; nothing to measure is null', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);
  const half = C.levelOfSamples([new Float32Array([0.5, -0.5, 0.5, -0.5])]);
  near(half.peakDb, -6.0206); near(half.rmsDb, -6.0206);
  const two = C.levelOfSamples([new Float32Array([1, 0, 0, 0]), new Float32Array([0, 0, 0, 0])]);   // one full-scale sample in 8: rms is 1 / sqrt(8)
  near(two.peakDb, 0); near(two.rmsDb, -9.0309);
  assert.deepEqual(C.levelOfSamples([new Float32Array(100)]), { peakDb: C.DB_FLOOR, rmsDb: C.DB_FLOOR });
  assert.equal(C.DB_FLOOR, -120);
  assert.equal(C.levelOfSamples([]), null); assert.equal(C.levelOfSamples([new Float32Array(0)]), null); assert.equal(C.levelOfSamples('x'), null);
  assert.equal(C.levelOfSamples([new Float32Array([NaN, 1])]), null);
  assert.equal(C.levelOfSamples([null]), null);
});
test('clip_silent: a measured silent track warns (never blocks); a measured audible one passes; the limits are -60 dBFS at the loudest point or -70 dBFS on average', () => {
  assert.equal(C.SILENT_PEAK_DB, -60); assert.equal(C.SILENT_RMS_DB, -70); assert.deepEqual([...C.ADVICE_RULES], ['clip_silent']);
  const run = (peakDb) => by(C.checkClip({ clip: good({ hasAudio: true, audioLevel: lv(peakDb) }), expected: want }), 'clip_silent');
  const s = run(-120); assert.equal(s.ok, false); assert.equal(s.severity, 'warn'); assert.match(s.message, /sound track but it is silent/); assert.match(s.message, /-120 dB/); assert.match(s.message, /retake it or add the sound yourself/);
  assert.equal(run(-60).ok, false);        // at the limit counts as silent
  assert.equal(run(-59.9).ok, true);
  assert.equal(run(-56).ok, true); assert.equal(run(-61).ok, false);
  const both = (peakDb, rmsDb) => by(C.checkClip({ clip: good({ hasAudio: true, audioLevel: lv(peakDb, rmsDb) }), expected: want }), 'clip_silent');
  assert.equal(both(-59, -70).ok, false);   // a faint steady hiss: the peak is over -60 but the average is at the average limit
  assert.equal(both(-59, -69.9).ok, true); assert.equal(both(-30, -64).ok, true);
  assert.equal(both(-61, -50).ok, false);   // (cannot happen in real sound, the average is never over the peak, but each limit stands on its own)
  assert.match(both(-120, -120).message, /loudest point is -120 dB and its average is -120 dB/);
  const ok = run(-12); assert.equal(ok.ok, true); assert.match(ok.message, /not silent/); assert.match(ok.message, /-12 dB/);
  assert.ok(C.clipBlockers(C.checkClip({ clip: good({ hasAudio: true, audioLevel: lv(-120) }), expected: want })).length === 0, 'advice only: a silent track never blocks');
});
test('clip_silent only appears when the page measured the sound, a sound track exists and the shot expects sound; every other result is exactly as before', () => {
  const rules = (c, e = want) => C.checkClip({ clip: c, expected: e }).map((r) => r.rule);
  assert.deepEqual(rules(good({ hasAudio: true })), [...C.RULES]);                                   // not measured: no row
  assert.deepEqual(rules(good({ hasAudio: true, audioLevel: null })), [...C.RULES]);
  assert.deepEqual(rules(good({ hasAudio: true, audioLevel: lv(-120) })), [...C.RULES, 'clip_silent']);
  assert.deepEqual(rules(good({ hasAudio: false, audioLevel: lv(-120) })), [...C.RULES]);            // no track: the old "no sound track" warning is the answer
  assert.deepEqual(rules(good({ hasAudio: null, audioLevel: lv(-120) })), [...C.RULES]);
  assert.deepEqual(rules(good({ hasAudio: true, audioLevel: lv(-120) }), { ...want, expectAudio: false }), [...C.RULES]);   // no sound cues: silence is fine
  assert.deepEqual(rules(good({ hasAudio: true, audioLevel: { peakDb: 'x', rmsDb: 1 } })), [...C.RULES]);
  // the existing rows do not change when a level is added
  const before = C.checkClip({ clip: good({ hasAudio: true }), expected: want }), after = C.checkClip({ clip: good({ hasAudio: true, audioLevel: lv(-12) }), expected: want }).slice(0, C.RULES.length);
  assert.deepEqual(after, before);
  assert.ok(Object.isFrozen(C.ADVICE_RULES));
});
