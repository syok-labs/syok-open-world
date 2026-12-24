import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as J from '../src/splatjob.mjs';
import { MIN_FRAMES } from '../src/capturegate.mjs';
import { normaliseConfig, applyConfig, describeChanges, saveConfig, loadConfig } from '../src/advsettings.mjs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const ep = (o = {}) => ({ name: 'SPLAT', kind: 'gpu', url: 'https://me--syok-splat-example-web.modal.run', ...o });
const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), m }; };
// FAKE data: a list of photo facts, not pictures. Nothing here was measured on a real phone.
const photos = (n = 80, o = {}) => Array.from({ length: n }, (_, i) => ({ name: `IMG_${i}.jpg`, width: 4000, height: 3000, bytes: 3_000_000, blur: 300, ...o }));
beforeEach(() => J.setSplatRuntime('off'));

test('off by default; on only when splatOn is exactly true; ready only with a Cloud GPU endpoint named SPLAT (any case, spaces ignored)', () => {
  assert.equal(J.getSplatRuntime(), 'off');
  assert.equal(J.splatStatus({ connectionsOff: false, endpoints: [ep()] }), 'off');
  assert.equal(J.splatStatus({ splatOn: 'true', endpoints: [ep()] }), 'off');
  assert.equal(J.splatStatus(null), 'off');
  assert.equal(J.splatStatus({ splatOn: true, endpoints: [] }), 'no_endpoint');
  assert.equal(J.splatStatus({ splatOn: true, endpoints: [ep({ kind: 'api' })] }), 'no_endpoint');
  assert.equal(J.splatStatus({ splatOn: true, endpoints: [ep({ name: 'LTX' })] }), 'no_endpoint');
  assert.equal(J.splatStatus({ splatOn: true, endpoints: [ep({ name: ' splat ' })] }), 'ready');
  J.setSplatRuntime('ready'); assert.equal(J.getSplatRuntime(), 'ready');
  J.setSplatRuntime('nonsense'); assert.equal(J.getSplatRuntime(), 'off');
  assert.match(J.splatMissing('off')[0], /switched off/); assert.match(J.splatMissing('no_endpoint')[0], /"SPLAT"/); assert.match(J.splatMissing('ready')[0], /not built/);
});
test('Advanced Settings: splatOn is saved only when on, an old saved text is unchanged, the gate (risk box) applies, and the changes are described', () => {
  const base = { connectionsOff: false, endpoints: [ep()] };
  assert.deepEqual(normaliseConfig(base).config, base);                       // nothing added while off
  assert.deepEqual(normaliseConfig({ ...base, splatOn: false }).config, base); // false is not stored
  assert.equal(normaliseConfig({ ...base, splatOn: true }).config.splatOn, true);
  assert.throws(() => normaliseConfig({ ...base, splatOn: 'yes' }), /must be on or off/);
  assert.throws(() => applyConfig({ ...base, splatOn: true }, { acknowledged: false }), /Tick the box/);
  assert.equal(applyConfig({ ...base, splatOn: true }, { acknowledged: true }).config.splatOn, true);
  assert.match(normaliseConfig({ connectionsOff: false, endpoints: [], splatOn: true }).warnings.join(' '), /no Cloud GPU endpoint named "SPLAT"/);
  assert.deepEqual(normaliseConfig({ ...base, splatOn: true }).warnings, []);
  assert.match(describeChanges(base, { ...base, splatOn: true }).join(' '), /Turn ON the optional "photos to splat".*nothing is sent/);
  assert.match(describeChanges({ ...base, splatOn: true }, base).join(' '), /Turn OFF/);
  const st = memory(); assert.ok(saveConfig(st, { ...base, splatOn: true })); assert.equal(loadConfig(st).splatOn, true);
  assert.ok(!/key|token|secret/i.test(st.m.get('syok_open_world_advanced')));
});
test('the request: defaults, shape, no key, link or file name, and the cost field says unknown', () => {
  const job = J.buildSplatJob({ photos: photos(80) });
  assert.equal(job.ok, true); assert.equal(job.status, 'draft'); assert.deepEqual(job.refusals, []);
  assert.deepEqual(job.request, {
    contract: 'syok-splat-job/1',
    photos: { count: 80, total_bytes: 240_000_000, min_short_side: 3000 },
    params: { sfm: 'colmap', matcher: 'exhaustive', trainer: 'gsplat', iterations: 7000, max_long_side: 1600, output: 'ply' },
    scale: { method: 'typed_by_person', estimator: null },
    gate: { ok: true, warnings: ['overlap_unmeasured'], unmeasured: ['people', 'overlap'] },
  });
  const text = JSON.stringify(job.request);
  assert.ok(!/key|token|secret|https?:|auth|IMG_/i.test(text), 'no key, link or file name');
  assert.equal(job.estimate.text, 'unknown'); assert.equal(job.estimate.label, 'estimate, not measured');
  assert.equal(job.estimate.lowUsd, null); assert.equal(job.estimate.highUsd, null); assert.equal(job.estimate.gpuSeconds, null);
  assert.match(job.estimate.note, /unknown/); assert.match(job.estimate.note, /spending limit/);
  assert.match(job.summary, /does not send/);
  assert.ok(J.describeJob(job).join(' ').includes('Scale: not estimated'));
});
test('the cost stays unknown for any size of job (no made-up figure)', () => {
  for (const [photoCount, iterations] of [[30, 1000], [300, 30000], [undefined, undefined], ['x', 1.5]]) {
    const e = J.estimateSplatCost({ photoCount, iterations });
    assert.equal(e.text, 'unknown'); assert.equal(e.lowUsd, null); assert.equal(e.highUsd, null); assert.equal(e.gpuSeconds, null);
  }
  assert.equal(J.estimateSplatCost().photoCount, null);
});
test('refusals: no list, too few, too many, a big photo, a big total, blurry, people, small, bad entries, bad parameters (each with a code and plain words)', () => {
  const codes = (a) => J.buildSplatJob(a).refusals.map((r) => r.code);
  const refused = (a) => { const j = J.buildSplatJob(a); assert.equal(j.ok, false); assert.equal(j.request, null); assert.equal(j.status, 'refused'); return j; };
  assert.deepEqual(codes({}), ['no_input']); assert.deepEqual(codes({ photos: 'x' }), ['no_input']);
  assert.ok(codes({ photos: photos(MIN_FRAMES - 1) }).includes('too_few_photos'));
  assert.equal(J.MIN_PHOTOS, MIN_FRAMES);
  assert.equal(J.buildSplatJob({ photos: photos(MIN_FRAMES) }).ok, true);          // the gate's minimum is the contract's minimum
  assert.equal(J.buildSplatJob({ photos: photos(J.MAX_PHOTOS) }).ok, true);
  assert.ok(codes({ photos: photos(J.MAX_PHOTOS + 1) }).includes('too_many_photos'));
  assert.ok(codes({ photos: photos(100, { bytes: J.MAX_PHOTO_BYTES + 1 }) }).includes('photo_too_large'));
  assert.equal(J.buildSplatJob({ photos: photos(100, { bytes: J.MAX_PHOTO_BYTES }) }).ok, J.MAX_PHOTO_BYTES * 100 <= J.MAX_TOTAL_BYTES);
  assert.ok(codes({ photos: photos(100, { bytes: 20_000_000 }) }).includes('total_too_large'));
  assert.ok(codes({ photos: photos(100, { blur: 5 }) }).includes('blurry'));
  assert.ok(codes({ photos: photos(100, { people: true }) }).includes('people'));
  assert.ok(codes({ photos: photos(100, { width: 400, height: 300 }) }).includes('low_resolution'));
  assert.ok(codes({ photos: photos(100, { overlap: 0.1 }) }).includes('gaps'));
  assert.ok(codes({ photos: [...photos(60), { name: 'x.txt', bytes: 10, width: 0, height: 0 }] }).includes('bad_file'));
  assert.ok(codes({ photos: [...photos(60), { name: 'x', bytes: 0, width: 10, height: 10 }] }).includes('bad_file'));
  for (const bad of [{ iterations: 999 }, { iterations: 30001 }, { iterations: 7000.5 }, { iterations: '7000' }, { maxLongSide: 639 }, { maxLongSide: 2401 }, { matcher: 'vocab' }]) {
    const j = refused({ photos: photos(80), ...bad }); assert.equal(j.refusals[0].code, 'bad_request', JSON.stringify(bad)); assert.ok(j.refusals[0].message.length > 10);
  }
  for (const r of refused({ photos: photos(10) }).refusals) assert.ok(J.REFUSALS[r.code] !== undefined && r.message.length > 10);
  assert.match(refused({ photos: photos(10) }).summary, /Not ready to send/);
});
test('hostile input does not throw and does not change the input', () => {
  const frozen = Object.freeze(photos(40).map((p) => Object.freeze(p)));
  const copy = JSON.stringify(frozen);
  assert.equal(J.buildSplatJob({ photos: frozen }).ok, true); assert.equal(JSON.stringify(frozen), copy);
  for (const p of [null, undefined, 5, [null], [undefined, 3, 'a'], [{ width: NaN, height: Infinity, bytes: 'many' }], { length: 99 }]) assert.doesNotThrow(() => J.buildSplatJob({ photos: p }), String(p));
  assert.equal(J.buildSplatJob({ photos: [null, undefined, 3] }).ok, false);
  assert.doesNotThrow(() => J.buildSplatJob(null));
  const evil = J.buildSplatJob({ photos: [{ name: 'a\u202eb\n'.repeat(40), bytes: J.MAX_PHOTO_BYTES + 1, width: 1000, height: 1000 }, ...photos(40)] });
  assert.ok(!/[\u202e\n]/.test(evil.refusals.map((r) => r.message).join('')), 'no control or bidi characters leak into the messages');
});
test('the gate runs inside the job: a capture that the gate stops never gets a request, and warnings travel in the request as codes', () => {
  assert.equal(J.buildSplatJob({ photos: photos(80, { blur: 5 }) }).request, null);
  const warn = J.buildSplatJob({ photos: photos(50, { overlap: 0.9, people: false }) });   // 50: "few" warning
  assert.equal(warn.ok, true); assert.deepEqual(warn.request.gate.warnings, ['few']); assert.deepEqual(warn.request.gate.unmeasured, []);
  assert.deepEqual(warn.request.gate.ok, true);
});
test('reading the endpoint answer: states, refusal reasons, a finished result, and a scale estimate is never used', () => {
  assert.deepEqual(J.STATES, ['draft', 'refused', 'queued', 'running', 'succeeded', 'failed']);
  for (const s of ['queued', 'running']) { const r = J.readSplatAnswer({ status: s, job_id: 'a' }); assert.equal(r.ok, false); assert.equal(r.status, s); assert.deepEqual(r.reasons, []); }
  const ref = J.readSplatAnswer({ status: 'refused', reasons: [{ code: 'few_registered' }, { code: 'weird\n', message: 'ignore me' }, null] });
  assert.equal(ref.ok, false); assert.equal(ref.status, 'refused'); assert.equal(ref.reasons[0].message, J.REFUSALS.few_registered);
  assert.equal(ref.reasons[1].code, 'unknown'); assert.ok(!/ignore me/.test(JSON.stringify(ref.reasons)));
  assert.equal(J.readSplatAnswer({ status: 'failed' }).reasons[0].code, 'unknown');
  const done = J.readSplatAnswer({ status: 'succeeded', result: { format: 'ply', bytes: 1000, points: 500, photos_total: 80, photos_registered: 79 }, gpu_seconds: 612.4, scale_estimate: { metres_per_unit: 3 } });
  assert.equal(done.ok, true); assert.deepEqual(done.result, { format: 'ply', bytes: 1000, points: 500, photosTotal: 80, photosRegistered: 79 });
  assert.ok(done.notes.some((n) => /scale/i.test(n)) && done.notes.some((n) => /No real capture has been tested/.test(n)));
  assert.ok(!JSON.stringify(done).includes('metres_per_unit'), 'a scale estimate is dropped');
  assert.equal(done.cost.measured, true); assert.equal(done.cost.gpuSeconds, 612.4); assert.equal(done.cost.usd, null); assert.match(done.cost.text, /unknown in dollars/);
  assert.match(J.readSplatAnswer({ status: 'succeeded', result: { format: 'ply', bytes: 1, photos_total: 100, photos_registered: 50 } }).notes.join(' '), /Only 50 of 100/);
  assert.equal(J.readSplatAnswer({ status: 'succeeded', result: { format: 'ply', bytes: 1 } }).cost.text, 'unknown');
  for (const bad of [null, [], 'x', 3, {}, { status: 'draft' }, { status: 'done' }, { status: 'succeeded' }, { status: 'succeeded', result: { format: 'spz', bytes: 5 } }, { status: 'succeeded', result: { format: 'ply', bytes: 0 } },
    { status: 'succeeded', result: { format: 'ply', bytes: J.MAX_RESULT_BYTES + 1 } }, { status: 'succeeded', result: { format: 'ply', bytes: 5, photos_total: 10, photos_registered: 11 } }, { status: 'succeeded', result: { format: 'ply', bytes: 5, points: -1 } }]) {
    const r = J.readSplatAnswer(bad); assert.equal(r.ok, false, JSON.stringify(bad)); assert.equal(r.status, 'failed'); assert.equal(r.reasons[0].code, 'bad_response');
  }
  for (const g of [-1, 0, NaN, Infinity, '5', 1e9]) assert.equal(J.readSplatAnswer({ status: 'running', gpu_seconds: g }).cost.measured, false, String(g));
});
test('blur measure and size fit: exact on tiny fake pictures', () => {
  assert.equal(J.laplacianVariance(new Float32Array(9).fill(7), 3, 3), 0);                         // flat: no edges
  const dot = new Float32Array(25); dot[12] = 10;                                                   // 5 x 5, one bright centre pixel: interior 3 x 3 holds -40, four +10 and four 0
  assert.ok(Math.abs(J.laplacianVariance(dot, 5, 5) - 2000 / 9) < 1e-9);                             // mean 0, mean of squares 2000 / 9
  assert.equal(J.laplacianVariance(Float32Array.from([0, 0, 0, 0, 10, 0, 0, 0, 0]), 3, 3), 0);       // a single interior value has no spread
  const noisy = Float32Array.from({ length: 64 }, (_, i) => ((i * 37) % 11) * 20), flat = new Float32Array(64).fill(100);
  assert.ok(J.laplacianVariance(noisy, 8, 8) > 100 && J.laplacianVariance(flat, 8, 8) === 0);
  for (const bad of [[new Float32Array(8), 3, 3], [null, 3, 3], [new Float32Array(4), 2, 2], [new Float32Array(9), 3.5, 3], [new Float32Array(9), 3, -3]]) assert.equal(J.laplacianVariance(...bad), null);
  assert.deepEqual(J.fitLongSide(4000, 3000, 256), { width: 256, height: 192 });
  assert.deepEqual(J.fitLongSide(100, 50, 256), { width: 100, height: 50 });                       // never scaled up
  assert.deepEqual(J.fitLongSide(3000, 4000, 256), { width: 192, height: 256 });
  assert.equal(J.fitLongSide(0, 5), null); assert.equal(J.fitLongSide(5.5, 5), null);
});
test('the example endpoint (deploy/modal-splat/app.py) carries the SAME numbers as the contract, and is marked untested', () => {
  const py = read('deploy/modal-splat/app.py'), grab = (re) => { const m = re.exec(py); assert.ok(m, String(re)); return m; };
  assert.equal(grab(/^CONTRACT = "([^"]+)"/m)[1], J.CONTRACT);
  const [, a, b] = grab(/^MIN_PHOTOS, MAX_PHOTOS = (\d+), (\d+)/m); assert.deepEqual([+a, +b], [J.MIN_PHOTOS, J.MAX_PHOTOS]);
  assert.equal(+grab(/^MAX_PHOTO_BYTES = (\d+) \* 1024 \* 1024/m)[1] * 1048576, J.MAX_PHOTO_BYTES);
  grab(/^MAX_TOTAL_BYTES = 1024 \* 1024 \* 1024$/m); assert.equal(J.MAX_TOTAL_BYTES, 1024 ** 3);
  const [, i1, i2, i3] = grab(/^ITER_MIN, ITER_MAX, ITER_DEFAULT = (\d+), (\d+), (\d+)/m); assert.deepEqual([+i1, +i2, +i3], [J.ITERATIONS.min, J.ITERATIONS.max, J.ITERATIONS.default]);
  const [, s1, s2] = grab(/^LONG_SIDE_MIN, LONG_SIDE_MAX = (\d+), (\d+)/m); assert.deepEqual([+s1, +s2], [J.LONG_SIDE.min, J.LONG_SIDE.max]);
  assert.deepEqual(JSON.parse('[' + grab(/^MATCHERS = \(([^)]*)\)/m)[1].replace(/,\s*$/, '') + ']'), [...J.MATCHERS]);
  assert.equal(+grab(/^MIN_REGISTERED_SHARE = ([\d.]+)/m)[1], 0.6);
  assert.match(py, /UNTESTED/); assert.match(read('deploy/modal-splat/README.md'), /UNTESTED/);
  assert.match(py, /requires_proxy_auth=True/);
  // every reason code the example can send is one the page knows
  const block = /^REASONS = \{([\s\S]*?)^\}/m.exec(py)[1];
  const codes = new Set([...block.matchAll(/^\s+"([a-z_]+)":/gm), ...py.matchAll(/refuse\("([a-z_]+)"|"code": "([a-z_]+)"|append\("([a-z_]+)"\)|return None, "([a-z_]+)"|return \["([a-z_]+)"\]/g)].flatMap((m) => m.slice(1).filter(Boolean)));
  assert.ok(codes.size >= 10, 'found the reason codes');
  for (const code of codes) assert.ok(code in J.REFUSALS, code);
  // the licence decisions are in the file, and nothing non-commercial is wired in
  assert.ok(!/graphdeco|from moge|import moge|MoGeModel|depth_anything/i.test(py.replace(/^"""[\s\S]*?"""/, '')), 'no non-commercial trainer or depth model is imported');
  assert.ok(!/(api[_-]?key|token\s*=|secret\s*=|hf_[A-Za-z0-9]{10,})/i.test(py), 'no key in the example');
});
test('no key, token or address is written in the module, and it makes no network call', () => {
  const src = read('src/splatjob.mjs');
  assert.ok(!/fetch\(|XMLHttpRequest|WebSocket|sendBeacon|https?:\/\//.test(src));
  assert.ok(!/localStorage|sessionStorage|document\./.test(src));
});
