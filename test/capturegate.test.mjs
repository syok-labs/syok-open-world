import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCapture, summarise, MIN_FRAMES, GOOD_FRAMES, MAX_FRAMES } from '../src/capturegate.mjs';

const frame = (i, o = {}) => ({ name: `IMG_${i}.jpg`, width: 1920, height: 1080, blur: 300, overlap: 0.75, people: false, ...o });
const good = (n = 100) => Array.from({ length: n }, (_, i) => frame(i));
const codes = (r) => r.problems.map((p) => p.code);

test('a good capture passes with no problems', () => {
  const r = checkCapture({ frames: good() });
  assert.equal(r.ok, true); assert.deepEqual(r.problems, []); assert.equal(r.stats.meanOverlap, 0.75);
  assert.equal(summarise(r), 'Looks good: ready to send.');
});
test('never throws on junk input', () => {
  for (const x of [undefined, null, 5, 'a', {}, { frames: 'x' }, { frames: [null, 3, 'a', {}, { width: 'a' }] }, { frames: [{ width: NaN, height: 1 }] }, []]) {
    const r = checkCapture(x); assert.equal(typeof r.ok, 'boolean'); assert.ok(Array.isArray(r.problems)); assert.ok(Array.isArray(r.advice));
  }
  assert.equal(checkCapture(null).ok, false);
  assert.deepEqual(codes(checkCapture({})), ['no_input']);
});
test('too few frames stops, a few warns', () => {
  const a = checkCapture({ frames: good(MIN_FRAMES - 1) }); assert.equal(a.ok, false); assert.ok(codes(a).includes('too_few'));
  const b = checkCapture({ frames: good(MIN_FRAMES) }); assert.equal(b.ok, true); assert.ok(codes(b).includes('few'));
  assert.equal(checkCapture({ frames: good(GOOD_FRAMES) }).ok, true);
});
test('blur: over a quarter blurry stops, a few warns, none measured warns', () => {
  const f = good(); for (let i = 0; i < 26; i++) f[i].blur = 10;
  assert.ok(codes(checkCapture({ frames: f })).includes('blurry')); assert.equal(checkCapture({ frames: f }).ok, false);
  const g = good(); g[0].blur = 10;
  const r = checkCapture({ frames: g }); assert.equal(r.ok, true); assert.ok(codes(r).includes('some_blurry')); assert.match(r.problems[0].message, /IMG_0\.jpg/);
  const h = good().map((x) => ({ ...x, blur: undefined })); assert.ok(codes(checkCapture({ frames: h })).includes('blur_unmeasured'));
});
test('exactly 25% blurry does not stop', () => {
  const f = good(); for (let i = 0; i < 25; i++) f[i].blur = 99;
  assert.equal(checkCapture({ frames: f }).ok, true);
});
test('people: over 30% stops, some warns with a privacy tip', () => {
  const f = good(); for (let i = 0; i < 31; i++) f[i].people = true;
  assert.equal(checkCapture({ frames: f }).ok, false); assert.ok(codes(checkCapture({ frames: f })).includes('people'));
  const g = good(); g[3].people = true; const r = checkCapture({ frames: g });
  assert.equal(r.ok, true); assert.ok(r.advice.some((a) => /faces/.test(a)));
});
test('overlap: gaps stop, low average warns, unmeasured warns, bad values ignored', () => {
  const f = good(); for (let i = 0; i < 21; i++) f[i].overlap = 0.2;
  assert.ok(codes(checkCapture({ frames: f })).includes('gaps')); assert.equal(checkCapture({ frames: f }).ok, false);
  const g = good().map((x) => ({ ...x, overlap: 0.55 })); const r = checkCapture({ frames: g });
  assert.equal(r.ok, true); assert.ok(codes(r).includes('low_overlap'));
  assert.ok(codes(checkCapture({ frames: good().map((x) => ({ ...x, overlap: undefined })) })).includes('overlap_unmeasured'));
  const h = good(); h[0].overlap = 5; h[1].overlap = NaN; assert.ok(codes(checkCapture({ frames: h })).includes('bad_overlap'));
});
test('resolution: small stops when most are small, warns otherwise; mixed sizes warn', () => {
  assert.ok(codes(checkCapture({ frames: good().map((x) => ({ ...x, width: 640, height: 480 })) })).includes('low_resolution'));
  assert.equal(checkCapture({ frames: good().map((x) => ({ ...x, width: 640, height: 480 })) }).ok, false);
  const f = good(); f[0].width = 640; f[0].height = 480; const r = checkCapture({ frames: f }); assert.equal(r.ok, true); assert.ok(codes(r).includes('low_resolution'));
  const g = good(); for (let i = 0; i < 30; i++) { g[i].width = 1280; g[i].height = 720; }
  assert.ok(codes(checkCapture({ frames: g })).includes('mixed_sizes'));
});
test('entries without a size stop and are named', () => {
  const f = good(); f[2] = { name: 'notes.txt' }; const r = checkCapture({ frames: f });
  assert.equal(r.ok, false); assert.match(r.problems.find((p) => p.code === 'bad_entries').message, /notes\.txt/);
});
test('capped at MAX_FRAMES with a warning, and message lists at most five names', () => {
  const r = checkCapture({ frames: good(MAX_FRAMES + 10) }); assert.equal(r.stats.used, MAX_FRAMES); assert.ok(codes(r).includes('too_many'));
  const f = good(); for (let i = 0; i < 30; i++) f[i].blur = 1;
  const m = checkCapture({ frames: f }).problems.find((p) => p.code === 'blurry').message; assert.match(m, /and 25 more/);
});
test('summarise wording', () => {
  assert.match(summarise(checkCapture({ frames: good(5) })), /^Not ready: 1 problem to fix first/);
  const g = good(); g[0].people = true; assert.match(summarise(checkCapture({ frames: g })), /^Can go ahead, with 1 thing to look at/);
  assert.equal(summarise(null), 'No result.');
});
test('does not change its input', () => {
  const f = good(40); const s = JSON.stringify(f); checkCapture({ frames: f }); assert.equal(JSON.stringify(f), s);
});
