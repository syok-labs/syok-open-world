// Measures the starting limits in src/shotchecks.mjs and src/clipcheck.mjs against shoots built from the app's own templates and against real clips made with ffmpeg.
// Prints the tables in docs/threshold-measurements.md. No network, nothing paid. Run: node scripts/measure-thresholds.mjs   (CHROME_PATH=/usr/bin/google-chrome adds a real-browser column)
import fs from 'node:fs';
import * as H from '../test/helpers/shoots.mjs';
import * as K from '../test/helpers/clips.mjs';
import * as C from '../src/clipcheck.mjs';
import * as P from '../src/editor/shoot-panel.mjs';
import { LIMITS as SL, TOP_DOWN_DEGREES as TD } from '../src/shotchecks.mjs';

const NUM = ['subject_in_frame', 'shot_length', 'lens_range', 'cut_jump', 'camera_speed'];
const range = (a, d = 2) => (a.length ? (Math.min(...a) === Math.max(...a) ? Math.min(...a).toFixed(d) : `${Math.min(...a).toFixed(d)}..${Math.max(...a).toFixed(d)}`) : '-');
const table = (head, rows) => { console.log('| ' + head.join(' | ') + ' |'); console.log('|' + head.map(() => '---').join('|') + '|'); for (const r of rows) console.log('| ' + r.join(' | ') + ' |'); console.log(); };

// ---------- A. shots ----------
console.log('## A. Shot checks: numbers measured on 18 templates x each shot\n');
console.log(`Limits now: speed > ${SL.maxCameraSpeed} m/s, lens ${SL.minHfov}..${SL.maxHfov} deg across, shot >= ${SL.minShotSeconds} s, subject in frame >= ${SL.minInFrameFraction * 100}%, cut flip >= ${SL.flipDegrees} deg within ${SL.samePlaceMetres} m\n`);
const rows = [];
const run = (name, kind, build) => {
  const fired = {}, frac = [], speed = [], hmin = [], hmax = [];
  for (const t of H.TEMPLATE_NAMES) {
    const q = H.standing(t), { cam, seconds, o } = build(q); const r = H.check(q.s, cam, seconds, o), m = H.measure(q.s, cam, seconds);
    for (const x of r) if (!x.ok && NUM.includes(x.rule)) fired[`${x.rule}(${x.severity})`] = (fired[`${x.rule}(${x.severity})`] ?? 0) + 1;
    const f = H.inFrameFraction(r); if (f !== null) frac.push(f * 100); speed.push(m.speed); hmin.push(m.hfovMin); hmax.push(m.hfovMax);
  }
  rows.push([name, kind, range(speed, 1), `${range(hmin, 1)} to ${range(hmax, 1)}`, range(frac, 0), Object.entries(fired).map(([k, v]) => `${k} x${v}`).join(', ') || 'none']);
};
const fn = (k) => (q) => H.SENSIBLE[k](q.s, q.at);
for (const k of Object.keys(H.SENSIBLE)) run(k, 'sensible', fn(k));
run('walk_track_1.4', 'sensible', (q) => H.walkShot(q.s, q.id, { speed: 1.4, follow: true }));
run('walk_static_1.4', 'sensible', (q) => H.walkShot(q.s, q.id, { speed: 1.4, follow: false }));
run('run_track_4', 'sensible', (q) => H.walkShot(q.s, q.id, { speed: 4, follow: true }));
run('run_static_4', 'sensible', (q) => H.walkShot(q.s, q.id, { speed: 4, follow: false }));
run('bike_track_8', 'sensible', (q) => H.walkShot(q.s, q.id, { speed: 8, follow: true }));
run('car_track_14 (50 km/h)', 'sensible', (q) => H.walkShot(q.s, q.id, { speed: 14, follow: true }));
run('car_track_22 (80 km/h)', 'sensible', (q) => H.walkShot(q.s, q.id, { speed: 22, follow: true }));
run('car_pass_static_14', 'sensible', (q) => H.walkShot(q.s, q.id, { speed: 14, follow: false }));
run('ease_dolly_40m_4s', 'sensible', (q) => { const [x, z] = q.at; H.add(q.s, 'c', [H.kf(0, [x, 1.6, z + 50], [x, 1.2, z]), H.kf(4, [x, 1.6, z + 10], [x, 1.2, z])], { interpolation: 'ease' }); return { cam: 'c', seconds: 4 }; });
const bad = (name, f) => run(name, 'bad', f);
bad('aimed_away', (q) => { const [x, z] = q.at; H.add(q.s, 'c', [H.kf(0, [x, 1.6, z + 8], [x, 1.6, z + 30]), H.kf(4, [x, 1.6, z + 8], [x, 1.6, z + 30])]); return { cam: 'c', seconds: 4 }; });
bad('shot_0.5s', (q) => { const [x, z] = q.at; H.add(q.s, 'c', [H.kf(0, [x, 1.6, z + 8], [x, 1.2, z]), H.kf(0.5, [x, 1.6, z + 8], [x, 1.2, z])]); return { cam: 'c', seconds: 0.5 }; });
bad('lens_14mm', (q) => { const [x, z] = q.at; H.add(q.s, 'c', [H.kf(0, [x, 1.6, z + 8], [x, 1.2, z], 14), H.kf(4, [x, 1.6, z + 8], [x, 1.2, z], 14)]); return { cam: 'c', seconds: 4 }; });
bad('lens_200mm', (q) => { const [x, z] = q.at; H.add(q.s, 'c', [H.kf(0, [x, 1.6, z + 30], [x, 1.2, z], 200), H.kf(4, [x, 1.6, z + 30], [x, 1.2, z], 200)]); return { cam: 'c', seconds: 4 }; });
bad('fly_past_30ms', (q) => { const [x, z] = q.at; H.add(q.s, 'c', [H.kf(0, [x - 60, 6, z + 10], [x, 1.2, z]), H.kf(4, [x + 60, 6, z + 10], [x, 1.2, z])]); return { cam: 'c', seconds: 4 }; });
table(['shot', 'kind', 'camera m/s', 'lens deg across', 'subject in frame %', 'numeric rules that fired (of 18 templates)'], rows);

console.log('Starter 3-camera shoot (src/recorder-ui.mjs), person at the origin, numeric rules per camera across 18 templates:\n');
const st = {}; for (const t of H.TEMPLATE_NAMES) for (const s of H.starter(t).shots) { const k = s.cam; st[k] ??= { n: 0, fired: {} }; st[k].n++; for (const x of s.results) if (!x.ok && NUM.includes(x.rule)) st[k].fired[x.rule] = (st[k].fired[x.rule] ?? 0) + 1; }
table(['camera', 'templates', 'numeric rules fired'], Object.entries(st).map(([k, v]) => [k, v.n, Object.entries(v.fired).map(([a, b]) => `${a} x${b}`).join(', ') || 'none']));

// cut flip sweep
console.log('Cut flip: two cameras 8 m from the same person, second one moved round by this many degrees:\n');
const flips = [];
for (const deg of [45, 90, 110, 119, 121, 150, 180]) {
  const q = H.standing('empty_field'), [x, z] = q.at, p = (a) => [x + Math.sin((a * Math.PI) / 180) * 8, 1.6, z + Math.cos((a * Math.PI) / 180) * 8];
  q.s.apply([{ op: 'add_camera', id: 'a', name: 'a', keyframes: [H.kf(0, p(0), [x, 1.2, z]), H.kf(2, p(0), [x, 1.2, z])] }, { op: 'add_camera', id: 'b', name: 'b', keyframes: [H.kf(2, p(deg), [x, 1.2, z]), H.kf(4, p(deg), [x, 1.2, z])] }, { op: 'set_cut_list', cuts: [{ camera: 'a', start: 0, end: 2 }, { camera: 'b', start: 2, end: 4 }], duration: 4, fps: 24 }]);
  flips.push([deg, H.check(q.s, 'b', 4, { keepCuts: true }).find((r) => r.rule === 'cut_jump').ok ? 'passes' : 'warns']);
}
table(['degrees', 'cut_jump'], flips);

// top-down cut: a ground camera 8 m away on each side of the person, then a camera looking down at them
console.log('Cut with a camera that looks (almost) straight down: ground camera 8 m from the person on the side shown, then the top camera 8 m above them; first column is how far the top camera sits sideways from straight above:\n');
const topRows = [], ground8 = (a) => [Math.sin((a * Math.PI) / 180) * 8, 1.6, Math.cos((a * Math.PI) / 180) * 8];
const cutWarns = (posA, posB) => { const q = H.standing('empty_field'), [x, z] = q.at, P = (o) => [x + o[0], o[1], z + o[2]];
  q.s.apply([{ op: 'add_camera', id: 'a', name: 'a', keyframes: [H.kf(0, P(posA), [x, 1.2, z]), H.kf(2, P(posA), [x, 1.2, z])] }, { op: 'add_camera', id: 'b', name: 'b', keyframes: [H.kf(2, P(posB), [x, 1.2, z]), H.kf(4, P(posB), [x, 1.2, z])] }, { op: 'set_cut_list', cuts: [{ camera: 'a', start: 0, end: 2 }, { camera: 'b', start: 2, end: 4 }], duration: 4, fps: 24 }]);
  return !H.check(q.s, 'b', 4, { keepCuts: true }).find((r) => r.rule === 'cut_jump').ok; };
for (const [label, off] of [['exactly above', [0, 0]], ['0.5 m east', [0.5, 0]], ['0.5 m north', [0, 0.5]], ['0.5 m west', [-0.5, 0]], ['0.5 m south', [0, -0.5]]]) topRows.push([label, ...[0, 90, 180, 270].map((side) => (cutWarns(ground8(side), [off[0], 9.2, off[1]]) ? 'warns' : 'passes'))]);
table(['top camera', 'ground camera south', 'east', 'north', 'west'], topRows);
console.log(`Steepness (TOP_DOWN_DEGREES = ${TD} deg): top camera 8 m above the target, ground camera 8 m south, top camera on the opposite (north) side so a real flip would be 180 deg; the last column is how far the heading turns when that camera moves 0.5 m sideways:\n`);
const pitchRows = [];
for (const p of [30, 45, 60, 70, 74, 76, 80, 85, 89]) { const d = 8 / Math.tan((p * Math.PI) / 180); pitchRows.push([p, d.toFixed(2), cutWarns(ground8(0), [0, 9.2, -d]) ? 'warns' : 'passes (heading not compared)', `${((Math.atan(0.5 / d) * 180) / Math.PI).toFixed(0)}`]); }
table(['looks down at (deg)', 'sideways from above (m)', 'cut to it from the ground camera on the opposite side', 'heading turn for a 0.5 m shift (deg)'], pitchRows);

// ---------- B. clips ----------
if (!K.hasFfmpeg) { console.log('ffmpeg not found: part B skipped'); process.exit(0); }
console.log('## B. Clip checks: real H.264 clips made with ffmpeg, read like site/editor/clip-reader.js\n');
console.log(`Limits now: black luma <= ${C.LIMITS.blackLuma} (warn at ${C.LIMITS.blackWarnFraction * 100}% of frames, block at ${C.LIMITS.blackBlockFraction * 100}%), same picture when mean change <= ${C.LIMITS.frozenDiff} (warn at ${C.LIMITS.frozenWarnFraction * 100}% of pairs, block at all), length tolerance ${C.LIMITS.lengthTolerance * 100}% or ${C.LIMITS.lengthToleranceMin} s\n`);
const dir = K.tmpDir(), W = 960, Hh = 544, FPS = 24;
const bg = (x, y) => 110 + 40 * Math.sin(x / 37) * Math.cos(y / 29) + 20 * Math.sin((x + y) / 11);
let seed = 1; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };   // fixed seed: the noise clips are the same every run
const synth = (o) => (i) => { const b = Buffer.alloc(W * Hh * 3), t = i / FPS, dx = Math.round((o.drift || 0) * t), lv = o.level ?? 1;
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) { const v = Math.max(0, Math.min(255, bg(x + dx, y) * lv + (o.noise ? (rnd() - 0.5) * 2 * o.noise : 0))), p = (y * W + x) * 3; b[p] = b[p + 1] = b[p + 2] = v; }
  if (o.area) { const side = Math.sqrt(o.area * W * Hh), cx = 100 + ((t * 60) % (W - 300)); for (let y = Math.round(Hh / 2 - side / 2); y < Hh / 2 + side / 2; y++) for (let x = Math.round(cx - side / 2); x < cx + side / 2; x++) { const p = (y * W + x) * 3; b[p] = b[p + 1] = b[p + 2] = Math.max(0, Math.min(255, b[p] + o.contrast)); } }
  for (let k = 0; k < (o.lights || 0); k++) { const cx = (k * 173 + 60) % W, cy = (k * 89 + 80) % Hh; for (let y = cy; y < cy + 10; y++) for (let x = cx; x < cx + 10; x++) { const p = (y * W + x) * 3; b[p] = b[p + 1] = b[p + 2] = 230; } }
  return b; };
const spec = [
  ['moving (testsrc2)', () => K.makeClip(dir, 'a', { src: 'testsrc2', audio: 'tone' })],
  ['moving, slow zoom (mandelbrot)', () => K.makeClip(dir, 'b', { src: 'mandelbrot', audio: 'tone' })],
  ['almost black (colour 8,8,8)', () => K.makeClip(dir, 'c', { src: 'color=c=0x080808', audio: 'tone' })],
  ['black (colour 0,0,0)', () => K.makeClip(dir, 'd', { src: 'color=c=black', audio: 'tone' })],
  ['frozen (one frame held)', () => K.makeClip(dir, 'e', { src: 'testsrc2', vf: 'trim=end_frame=1,loop=loop=-1:size=1,setpts=N/24/TB', audio: 'tone' })],
  ['no audio track', () => K.makeClip(dir, 'f', { src: 'testsrc2' })],
  ['silent audio track', () => K.makeClip(dir, 'g', { src: 'testsrc2', audio: 'silent' })],
  ['short 1.0 s', () => K.makeClip(dir, 'h', { src: 'testsrc2', seconds: 1, audio: 'tone' })],
  ['short 0.5 s', () => K.makeClip(dir, 'i', { src: 'testsrc2', seconds: 0.5, audio: 'tone' })],
  ['short 0.3 s', () => K.makeClip(dir, 'j', { src: 'testsrc2', seconds: 0.3, audio: 'tone' })],
  ['short 0.2 s', () => K.makeClip(dir, 'k', { src: 'testsrc2', seconds: 0.2, audio: 'tone' })],
];
for (const a of [0.001, 0.0025, 0.005, 0.01, 0.02, 0.05]) spec.push([`still scene, small thing moving, ${a * 100}% of the picture`, () => K.encodeFrames(dir, 'm' + a, { width: W, height: Hh, fps: FPS, count: FPS * 4, frame: synth({ area: a, contrast: 60 }) })]);
for (const l of [0.1, 0.15, 0.2, 0.3]) spec.push([`dark scene, texture at ${l * 100}% brightness, a lit thing (5% of the picture) moving`, () => K.encodeFrames(dir, 'd' + l, { width: W, height: Hh, fps: FPS, count: FPS * 4, frame: synth({ level: l, area: 0.05, contrast: 40 }) })]);
spec.push(['night: 30 bright lights on a very dark picture, a lit thing (2%) moving', () => K.encodeFrames(dir, 'n', { width: W, height: Hh, fps: FPS, count: FPS * 4, frame: synth({ level: 0.05, lights: 30, area: 0.02, contrast: 100 }) })]);
const exp = { seconds: 4, aspect: W / Hh, expectAudio: true };
const out = spec.map(([name, make]) => { const clip = K.readClipFile(make()), s = K.stats(clip), r = C.checkClip({ clip, expected: { ...exp, seconds: Math.round(clip.duration) || 1 } }); return [name, clip.duration.toFixed(2), clip.hasAudio, `${s.lumaMin.toFixed(1)}..${s.lumaMax.toFixed(1)}`, `${s.diffMin.toFixed(2)} / ${s.diffMean.toFixed(2)} / ${s.diffMax.toFixed(2)}`, r.filter((x) => !x.ok && x.rule !== 'clip_length').map((x) => `${x.rule.slice(5)}:${x.severity}`).join(' ') || 'none']; });
table(['clip', 'seconds', 'audio track', 'mean brightness (limit black <= 16)', 'change between frames min / mean / max (limit same <= 0.5)', 'rules failed (length compared with its own length)'], out);

// ---------- D. frozen and black: the method (largest local change, brightest 0.1%) ----------
console.log('## D. Frozen and black: the method. Per clip: the three numbers the rules look at and the verdict\n');
console.log(`Frozen: a pair of sampled frames is "the same picture" when the mean change is <= ${C.LIMITS.frozenDiff} AND the largest change of any one block (the frame cut ${C.FROZEN_GRID} by ${C.FROZEN_GRID}) is <= ${C.FROZEN_LOCAL_DIFF}. Black: a frame is black when its mean is <= ${C.LIMITS.blackLuma} AND its brightest 0.1% is <= ${C.BLACK_BRIGHT_LUMA}.\n`);
const enc = (name, o) => K.encodeFrames(dir, name, { width: W, height: Hh, fps: FPS, count: FPS * 4, frame: synth(o) });
const dspec = [];
for (const a of [0.001, 0.0025, 0.005, 0.01, 0.02, 0.05]) dspec.push([`still scene, small bright thing (${a * 100}% of the picture) moving`, () => enc('fm' + a, { area: a, contrast: 60 })]);
for (const c of [20, 30, 40]) dspec.push([`still scene, small thing (0.5%) moving, only ${c} levels brighter than its surroundings`, () => enc('fc' + c, { area: 0.005, contrast: c })]);
dspec.push(['still scene, nothing moving (made in code)', () => enc('fs0', {})]);
for (const nz of [1, 2, 4, 8]) dspec.push([`still scene with sensor noise of plus or minus ${nz} levels, nothing moving`, () => enc('fn' + nz, { noise: nz })]);
dspec.push(['frozen (one frame held)', () => K.makeClip(dir, 'fe', { src: 'testsrc2', vf: 'trim=end_frame=1,loop=loop=-1:size=1,setpts=N/24/TB', audio: 'tone' })]);
dspec.push(['moving (testsrc2)', () => K.makeClip(dir, 'fa', { src: 'testsrc2', audio: 'tone' })]);
dspec.push(['moving, slow zoom (mandelbrot)', () => K.makeClip(dir, 'fb', { src: 'mandelbrot', audio: 'tone' })]);
dspec.push(['black (colour 0,0,0)', () => K.makeClip(dir, 'k0', { src: 'color=c=black', audio: 'tone' })]);
dspec.push(['almost black (colour 8,8,8)', () => K.makeClip(dir, 'k8', { src: 'color=c=0x080808', audio: 'tone' })]);
dspec.push(['black with noise (ffmpeg noise 20)', () => K.makeClip(dir, 'kn', { src: 'color=c=black', vf: 'noise=alls=20:allf=t', audio: 'tone' })]);
dspec.push(['black with heavy noise (ffmpeg noise 40)', () => K.makeClip(dir, 'kn4', { src: 'color=c=black', vf: 'noise=alls=40:allf=t', audio: 'tone' })]);
dspec.push(['black with heavy noise (ffmpeg noise 80)', () => K.makeClip(dir, 'kn8', { src: 'color=c=black', vf: 'noise=alls=80:allf=t', audio: 'tone' })]);
dspec.push(['dark texture only, 5% brightness, nothing lit', () => enc('d05', { level: 0.05 })]);
dspec.push(['dark texture only, 10% brightness, nothing lit', () => enc('d10', { level: 0.1 })]);
dspec.push(['dark texture only, 15% brightness, nothing lit', () => enc('d15', { level: 0.15 })]);
dspec.push(['dark scene, 10% brightness, a lit thing (5%) moving', () => enc('t10', { level: 0.1, area: 0.05, contrast: 40 })]);
dspec.push(['dark scene, 10% brightness, a lit thing (0.5%) moving', () => enc('t105', { level: 0.1, area: 0.005, contrast: 40 })]);
dspec.push(['dark scene, 10% brightness, a lit thing (0.1%) moving', () => enc('t101', { level: 0.1, area: 0.001, contrast: 40 })]);
for (const n of [1, 5, 30]) dspec.push([`night: ${n} bright light${n > 1 ? 's' : ''} on a very dark picture, a lit thing (2%) moving`, () => enc('nt' + n, { level: 0.05, lights: n, area: 0.02, contrast: 100 })]);
const mm = (a) => (Math.min(...a) === Math.max(...a) ? Math.min(...a).toFixed(2) : `${Math.min(...a).toFixed(2)}..${Math.max(...a).toFixed(2)}`);
const rowsD = dspec.map(([name, make]) => {
  const clip = K.readClipFile(make()), fr = clip.frames, pairs = fr.slice(1).map((f, i) => [C.frameDiff(fr[i], f), C.frameLocalDiff(fr[i], f)]);
  const r = C.checkClip({ clip, expected: { seconds: Math.round(clip.duration), aspect: W / Hh, expectAudio: false } });
  return [name, mm(fr.map(C.lumaOf)), mm(fr.map((f) => C.lumaPercentile(f, C.BLACK_BRIGHT_PERCENTILE))), mm(pairs.map((x) => x[0])), mm(pairs.map((x) => x[1])), r.filter((x) => !x.ok && ['clip_black', 'clip_frozen'].includes(x.rule)).map((x) => `${x.rule.slice(5)}:${x.severity}`).join(' ') || 'none'];
});
table(['clip', 'mean brightness (black needs <= 16)', 'brightest 0.1% (black needs <= 32)', 'mean change between frames (same needs <= 0.5)', 'largest block change (same needs <= 1.5)', 'black / frozen rules failed'], rowsD);

// ---------- C. silent sound tracks (the clip_silent advice) ----------
console.log('## C. Sound level of the sound track: AAC clips made with ffmpeg, decoded to 32-bit float, judged by checkClip (advice clip_silent)\n');
console.log(`Limits now: the loudest point (peak) at or under ${C.SILENT_PEAK_DB} dBFS, or the average level (rms) at or under ${C.SILENT_RMS_DB} dBFS, counts as silent. To read the same files with the real site/editor/clip-reader.js in Chrome: node scripts/measure-chrome-audio.mjs <the audio-list.json written to the temp folder ${dir.replace(/[^/]*$/, '...')}>\n`);
const speech = (db) => [`speech-like sound, loudest point ${db} dB before encoding`, K.speechLike(db)];
const sounds = [speech(-6), speech(-20), speech(-35), speech(-45), speech(-50), speech(-55), speech(-60), speech(-65), speech(-70), speech(-80), speech(-90), ['room tone only, white noise at -50 dB', K.roomTone(-50)], ['room tone only, white noise at -65 dB', K.roomTone(-65)], ['room tone only, white noise at -80 dB', K.roomTone(-80)], ['silent AAC track (anullsrc)', 'silent']];
const listFile = [];
const rowsC = sounds.map(([name, a], i) => {
  const f = K.makeClip(dir, 'snd' + i, { src: 'testsrc2', audio: a, seconds: 4, size: '320x180' }), lv = C.levelOfSamples(K.readAudioFile(f)), clip = { ...K.readClipFile(f), audioLevel: lv };
  const r = C.checkClip({ clip, expected: { seconds: Math.round(clip.duration), aspect: 320 / 180, expectAudio: true } }).find((x) => x.rule === 'clip_silent');
  listFile.push({ n: name.slice(0, 21), f, peak: lv.peakDb.toFixed(1), rms: lv.rmsDb.toFixed(1) });
  return [name, lv.peakDb.toFixed(1), lv.rmsDb.toFixed(1), r.ok ? 'passes' : 'warns: silent'];
});
fs.writeFileSync(dir + '/audio-list.json', JSON.stringify(listFile));
table(['sound track', 'peak dBFS (ffmpeg decode)', 'rms dBFS', 'clip_silent'], rowsC);
