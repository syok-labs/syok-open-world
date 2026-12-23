// Frozen and black rules, method fixes (docs/threshold-measurements.md, "Frozen and black: the method"): the largest local change for the frozen rule and the brightest 0.1% for the black rule.
// Synthetic frames first, then real H.264 clips made with the ffmpeg on this machine (skipped without one). No LIMITS number was changed; the old tests still pass as they were.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import * as C from '../src/clipcheck.mjs';
import * as K from './helpers/clips.mjs';

const W = 64, H = 36;
const make = (fn) => { const data = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = Math.max(0, Math.min(255, fn(x, y))), i = (y * W + x) * 4; data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255; } return { width: W, height: H, data }; };
const texture = (x, y) => 110 + 40 * Math.sin(x / 5) * Math.cos(y / 4);
// a still textured scene with a bright square (side px) at column cx
const still = (cx, side = 0, add = 60, base = texture) => make((x, y) => base(x, y) + (side && x >= cx && x < cx + side && y >= 16 && y < 16 + side ? add : 0));
const clip = (frames, over = {}) => ({ type: 'video/mp4', bytes: 1e6, duration: 4, width: 960, height: 544, hasAudio: false, frames, ...over });
const want = { seconds: 4, aspect: 960 / 544, expectAudio: false };
const rule = (frames, name) => C.checkClip({ clip: clip(frames), expected: want }).find((r) => r.rule === name);

test('frameLocalDiff: the largest block mean; null for frames that cannot be compared; a one-level change everywhere is 1', () => {
  const a = still(0), b = still(0);
  assert.equal(C.frameLocalDiff(a, b), 0);
  const c = make((x, y) => texture(x, y) + 1);
  assert.ok(Math.abs(C.frameLocalDiff(a, c) - 1) < 0.01);
  const d = still(10, 4, 100);   // a 4 by 4 square (0.7% of the picture) 100 levels brighter: it sits in one or two of the 8 by 8 blocks (8 by 4.5 px)
  assert.ok(C.frameDiff(a, d) < 1, String(C.frameDiff(a, d)));
  assert.ok(C.frameLocalDiff(a, d) > 5, String(C.frameLocalDiff(a, d)));
  assert.equal(C.frameLocalDiff(a, { ...b, width: 8 }), null);
  assert.equal(C.frameLocalDiff(null, b), null);
});
test('lumaPercentile: the brightness that a share of the picture is at or under', () => {
  const f = make((x, y) => (x < 2 ? 200 : 10));   // 2 of 64 columns bright: 3.1%
  assert.equal(C.lumaPercentile(f, 0.5), 10); assert.equal(C.lumaPercentile(f, 0.9), 10); assert.equal(C.lumaPercentile(f, 0.99), 200); assert.equal(C.lumaPercentile(f, 1), 200);
  assert.equal(C.lumaPercentile(make(() => 0), 0.999), 0);
  assert.equal(C.lumaPercentile(null, 0.5), null); assert.equal(C.lumaPercentile({ width: 2, height: 2, data: new Uint8ClampedArray(3) }, 0.5), null);
});

test('frozen: a still scene with a small bright thing moving over 0.5% of the picture is NOT frozen any more; the same scene held still still blocks', () => {
  const moving = Array.from({ length: 8 }, (_, i) => still(4 + i * 6, 3, 40));   // 3 by 3 px of 64 by 36 = 0.4%, 40 levels brighter
  const meanOnly = moving.slice(1).map((f, i) => C.frameDiff(moving[i], f));
  assert.ok(meanOnly.every((d) => d <= C.LIMITS.frozenDiff), 'the mean alone would call every pair the same picture: ' + meanOnly);
  assert.equal(rule(moving, 'clip_frozen').ok, true);
  assert.equal(rule(Array.from({ length: 8 }, () => still(10, 3, 40)), 'clip_frozen').severity, 'block');
  assert.equal(rule(Array.from({ length: 8 }, () => still(0)), 'clip_frozen').severity, 'block');
});
test('frozen: sensor-like noise on a held picture is still frozen (the old rule\'s mean limit is unchanged and the local limit has room above it)', () => {
  let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const noisy = Array.from({ length: 8 }, () => make((x, y) => texture(x, y) + (rnd() - 0.5) * 1.4));   // plus or minus 0.7 level, rounded to whole levels
  const pairs = noisy.slice(1).map((f, i) => [C.frameDiff(noisy[i], f), C.frameLocalDiff(noisy[i], f)]);
  assert.ok(pairs.every(([m, l]) => m <= C.LIMITS.frozenDiff && l <= C.FROZEN_LOCAL_DIFF), JSON.stringify(pairs));
  assert.equal(rule(noisy, 'clip_frozen').severity, 'block');
});
test('frozen: half the pairs the same still warns; a pair that changes in one block only counts as moving, and the old half-level test shape stays frozen', () => {
  const held = still(10, 4), moved = still(30, 4);
  const frames = [held, held, held, held, held, moved, held, held];   // pairs: 4 same, then moved/held twice differ in one block, then same
  const r = rule(frames, 'clip_frozen');
  assert.equal(r.ok, false); assert.equal(r.severity, 'warn');   // 5 of 7 pairs the same
  const halfLevel = Array.from({ length: 8 }, (_, i) => make((x, y) => 100 + (i % 2) * (x < W * 0.45 ? 1 : 0)));
  assert.equal(rule(halfLevel, 'clip_frozen').severity, 'block');
});
test('frozen: the existing numbers did not move', () => {
  assert.equal(Object.keys(C.LIMITS).length, 13); assert.equal(C.LIMITS.frozenDiff, 0.5); assert.equal(C.LIMITS.blackLuma, 16);
  assert.equal(C.FROZEN_LOCAL_DIFF, 1.5); assert.equal(C.BLACK_BRIGHT_LUMA, 32); assert.equal(C.BLACK_BRIGHT_PERCENTILE, 0.999);
});

test('black: a dark scene with something lit in it is not black; a truly black or dim flat or noisy frame still is', () => {
  const dark = (x, y) => 10 + 3 * Math.sin(x / 5);
  const night = (cx) => make((x, y) => dark(x, y) + (x >= cx && x < cx + 3 && y >= 16 && y < 19 ? 150 : 0));   // a lit 3 by 3 px thing (0.4%) on a mean-10 picture
  const lit = Array.from({ length: 8 }, (_, i) => night(4 + i * 6));
  assert.ok(C.lumaOf(lit[0]) <= C.LIMITS.blackLuma, 'its mean is under the black limit, as before');
  assert.equal(rule(lit, 'clip_black').ok, true);
  const flat = (v) => Array.from({ length: 8 }, (_, i) => make(() => v + (i % 2) * 3));
  assert.equal(rule(flat(0), 'clip_black').severity, 'block'); assert.equal(rule(flat(8), 'clip_black').severity, 'block'); assert.equal(rule(flat(13), 'clip_black').severity, 'block');
  let seed = 3; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const noisyBlack = Array.from({ length: 8 }, () => make(() => rnd() * 24));   // black with noise up to 24: brightest 0.1% under 32
  assert.equal(rule(noisyBlack, 'clip_black').severity, 'block');
  assert.equal(rule(Array.from({ length: 8 }, () => make(texture)).map((f, i) => (i % 2 ? make((x, y) => texture(x, y) + 1) : f)), 'clip_black').ok, true);   // a bright scene: unchanged
});
test('black: the brightest-0.1% edge: 32 counts as dim (black), 33 as lit (not black); the frame mean limit of 16 still applies first', () => {
  const spot = (v) => make((x, y) => (x < 2 && y < 2 ? v : 5));   // 4 of 2304 px = 0.17%: the brightest 0.1% is the spot
  assert.equal(rule(Array.from({ length: 8 }, () => spot(32)), 'clip_black').severity, 'block');
  assert.equal(rule(Array.from({ length: 8 }, () => spot(34)), 'clip_black').ok, true);
  assert.equal(rule(Array.from({ length: 8 }, () => make(() => 17)), 'clip_black').ok, true);   // mean over 16: never black, spot or not
});
test('black: a mixed clip counts frames one by one (5 of 8 black frames warns, the lit ones do not count)', () => {
  const lit = make((x, y) => (x < 3 && y < 3 ? 200 : 6)), black = make(() => 4);
  const r = rule([black, lit, black, lit, black, lit, black, black].map((f, i) => (i % 2 ? f : f)), 'clip_black');
  assert.equal(r.severity, 'warn'); assert.match(r.message, /^5 of 8 sampled frames are black/);
});

// Real clips from the ffmpeg on this machine: the same synthetic scenes the measurements use (docs/threshold-measurements.md), at a smaller size.
const real = { skip: K.hasFfmpeg ? false : 'ffmpeg is not installed here' };
const RW = 480, RH = 272, FPS = 24;
const bg = (x, y) => 110 + 40 * Math.sin(x / 37) * Math.cos(y / 29) + 20 * Math.sin((x + y) / 11);
const synth = (o) => (i) => {
  const b = Buffer.alloc(RW * RH * 3), t = i / FPS, lv = o.level ?? 1;
  for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) { const v = Math.max(0, Math.min(255, bg(x, y) * lv)), p = (y * RW + x) * 3; b[p] = b[p + 1] = b[p + 2] = v; }
  if (o.area) { const side = Math.sqrt(o.area * RW * RH), cx = 50 + ((t * 30) % (RW - 150)); for (let y = Math.round(RH / 2 - side / 2); y < RH / 2 + side / 2; y++) for (let x = Math.round(cx - side / 2); x < cx + side / 2; x++) { const p = (y * RW + x) * 3; b[p] = b[p + 1] = b[p + 2] = Math.max(0, Math.min(255, b[p] + o.contrast)); } }
  for (let k = 0; k < (o.lights || 0); k++) { const cx = (k * 97 + 30) % RW, cy = (k * 47 + 40) % RH; for (let y = cy; y < cy + 6; y++) for (let x = cx; x < cx + 6; x++) { const p = (y * RW + x) * 3; b[p] = b[p + 1] = b[p + 2] = 230; } }
  return b;
};
test('real clips: a still scene with a bright thing moving over 0.5% or 1% of the picture is not frozen; a held frame and the same scene with nothing moving are', real, () => {
  const dir = K.tmpDir();
  try {
    const enc = (name, o) => K.readClipFile(K.encodeFrames(dir, name, { width: RW, height: RH, fps: FPS, count: FPS * 3, frame: synth(o) }));
    const verdict = (c) => C.checkClip({ clip: c, expected: { seconds: Math.round(c.duration), aspect: RW / RH, expectAudio: false } }).find((r) => r.rule === 'clip_frozen');
    for (const a of [0.001, 0.005, 0.01]) {
      const c = enc('m' + a, { area: a, contrast: 60 });
      const pairs = c.frames.slice(1).map((f, i) => C.frameDiff(c.frames[i], f));
      if (a <= 0.005) assert.ok(pairs.every((d) => d <= C.LIMITS.frozenDiff), `the mean alone calls ${a} frozen: ${pairs}`);
      assert.equal(verdict(c).ok, true, `${a * 100}% thing moving`);
    }
    assert.equal(verdict(enc('still', {})).severity, 'block');
    assert.equal(verdict(K.readClipFile(K.makeClip(dir, 'held', { src: 'testsrc2', size: '320x180', seconds: 3, vf: 'trim=end_frame=1,loop=loop=-1:size=1,setpts=N/24/TB' }))).severity, 'block');
    assert.equal(verdict(K.readClipFile(K.makeClip(dir, 'mov', { src: 'testsrc2', size: '320x180', seconds: 3 }))).ok, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('real clips: a dark scene (mean about 10) with a lit thing and a night scene with lights are not black; black, almost black and noisy black still block', real, () => {
  const dir = K.tmpDir();
  try {
    const enc = (name, o) => K.readClipFile(K.encodeFrames(dir, name, { width: RW, height: RH, fps: FPS, count: FPS * 3, frame: synth(o) }));
    const verdict = (c) => C.checkClip({ clip: c, expected: { seconds: Math.round(c.duration), aspect: RW / RH, expectAudio: false } }).find((r) => r.rule === 'clip_black');
    const dark = enc('dark', { level: 0.1, area: 0.05, contrast: 40 }), night = enc('night', { level: 0.05, lights: 30, area: 0.02, contrast: 100 });
    for (const c of [dark, night]) assert.ok(c.frames.every((f) => C.lumaOf(f) <= C.LIMITS.blackLuma), 'mean is under the black limit, so only the new method can save it');
    assert.equal(verdict(dark).ok, true); assert.equal(verdict(night).ok, true);
    const mk = (name, o) => K.readClipFile(K.makeClip(dir, name, { src: 'color=c=black', size: '320x180', seconds: 3, ...o }));
    assert.equal(verdict(mk('black', {})).severity, 'block');
    assert.equal(verdict(K.readClipFile(K.makeClip(dir, 'g', { src: 'color=c=0x080808', size: '320x180', seconds: 3 }))).severity, 'block');
    // heavier noise is NOT called black: at 320 by 180 and 960 by 544, noise 40 and 80 have a brightest 0.1% of 40 and 33 to 35 (docs/threshold-measurements.md, part D), a visible static picture
    for (const n of [20, 25]) assert.equal(verdict(mk('noise' + n, { vf: `noise=alls=${n}:allf=t` })).severity, 'block', `black with noise ${n}`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// Measured, no method change (docs/threshold-measurements.md, "Frozen: how small or faint a mover can be before the check misses it"): these pin the known gap and the reason a finer grid was not adopted.
test('real clips: a mover of 0.03% at +10 levels still reads frozen (known gap); 0.2% at +30 and 0.1% at +40 are caught; camera noise 5 on a held picture stays frozen and a 32 by 32 grid sees far more of that noise', real, () => {
  const dir = K.tmpDir();
  try {
    const enc = (name, o) => K.readClipFile(K.encodeFrames(dir, name, { width: RW, height: RH, fps: FPS, count: FPS * 3, frame: synth(o) }));
    const verdict = (c) => C.checkClip({ clip: c, expected: { seconds: Math.round(c.duration), aspect: RW / RH, expectAudio: false } }).find((r) => r.rule === 'clip_frozen');
    assert.equal(verdict(enc('tiny', { area: 0.0003, contrast: 10 })).severity, 'block', 'known gap: too small and too faint to see');
    assert.equal(verdict(enc('small', { area: 0.002, contrast: 30 })).ok, true);
    assert.equal(verdict(enc('faint', { area: 0.001, contrast: 40 })).ok, true);
    const raw = synth({})(0), file = dir + '/noise5.mp4';   // the held textured scene of the measurements, with ffmpeg temporal noise 5 (fixed seed), then H.264 at crf 23
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${RW}x${RH}`, '-r', String(FPS), '-i', '-', '-vf', 'noise=alls=5:allf=t:all_seed=7919', '-c:v', 'libx264', '-crf', '23', '-pix_fmt', 'yuv420p', '-an', file], { input: Buffer.concat(Array.from({ length: FPS * 3 }, () => raw)), maxBuffer: 1 << 30 });
    assert.equal(r.status, 0, String(r.stderr));
    const noisy = K.readClipFile(file);
    assert.equal(verdict(noisy).severity, 'block', 'held picture with noise 5 is frozen');
    const worst = (g) => Math.max(...noisy.frames.slice(1).map((f, i) => C.frameLocalDiff(noisy.frames[i], f, g)));
    assert.ok(worst(8) <= C.FROZEN_LOCAL_DIFF, 'grid 8: ' + worst(8));
    assert.ok(worst(32) > 1.5 * worst(8), `a finer grid sees much more of the same noise (measured 0.76 against 1.65): ${worst(8)} and ${worst(32)}`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
