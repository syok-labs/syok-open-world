import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../src/ltx.mjs';
import { ENGINE_IDS, ENGINES, OPTIONAL_ENGINES, availableEngineIds, engineInfo, createShot, setEngine, estimateCost, buildJobPackage, serializeShots, applyKept, shotsFromWorld, DEFAULT_ENGINE } from '../src/film.mjs';
import { normaliseConfig, applyConfig, describeChanges, saveConfig, loadConfig, defaults } from '../src/advsettings.mjs';
import { runShotChecks } from '../src/shotchecks.mjs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const ep = (o = {}) => ({ name: 'LTX', kind: 'gpu', url: 'https://me--ltx.modal.run', ...o });
const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), m }; };
const shot = (o = {}) => createShot({ id: 's1', cameraId: 'cam1', cameraName: 'Cam 1', start: 0, end: 4, ...o });
beforeEach(() => L.setLtxRuntime('off'));

test('LTX is off by default and the built-in engine list is exactly what it was', () => {
  assert.equal(L.getLtxRuntime(), 'off');
  assert.deepEqual(ENGINE_IDS, ['wan21-vace-modal', 'hosted-own-key', 'alibaba-wan21-vace-plus', 'modal-ltx-frames', 'wan-modal', 'wanhd-modal', 'depth-fal-ltx2', 'depth-ws-ltx2', 'depth-ws-vace', 'h3-fal', 'h3-magichour', 'h3-modal']); // updated: the two Wan 2.2 engines on the person's own Modal; before that the Modal app MiniMax H3 engine; before that, the two MiniMax H3 engines; the Modal first/last frame engine and the three depth-guided engines are built in
  assert.deepEqual(availableEngineIds(), ENGINE_IDS);
  assert.ok(!ENGINE_IDS.includes('ltx') && !('ltx' in ENGINES));
  assert.equal(engineInfo('ltx'), OPTIONAL_ENGINES.ltx);
  assert.equal(engineInfo('constructor'), null);
});
test('the engine is listed only while switched on (with or without an endpoint), and refused to a shot while off', () => {
  assert.throws(() => setEngine(shot(), 'ltx'), /switched off/);
  assert.throws(() => shot({ engine: 'ltx' }), /switched off/);
  for (const st of ['no_endpoint', 'ready']) { L.setLtxRuntime(st); assert.deepEqual(availableEngineIds(), [...ENGINE_IDS, 'ltx']); assert.equal(setEngine(shot(), 'ltx').engine, 'ltx'); }
  L.setLtxRuntime('nonsense'); assert.equal(L.getLtxRuntime(), 'off');
  assert.throws(() => setEngine(shot(), 'x'), /unknown engine/);
});
test('status: off unless ltxOn is exactly true; no_endpoint without a Cloud GPU endpoint named LTX; ready with one', () => {
  assert.equal(L.ltxStatus({ connectionsOff: false, endpoints: [ep()] }), 'off');
  assert.equal(L.ltxStatus({ ltxOn: 'true', endpoints: [ep()] }), 'off');
  assert.equal(L.ltxStatus(null), 'off');
  assert.equal(L.ltxStatus({ ltxOn: true, endpoints: [] }), 'no_endpoint');
  assert.equal(L.ltxStatus({ ltxOn: true, endpoints: [ep({ kind: 'api' })] }), 'no_endpoint');
  assert.equal(L.ltxStatus({ ltxOn: true, endpoints: [ep({ name: 'Modal' })] }), 'no_endpoint');
  assert.equal(L.ltxStatus({ ltxOn: true, endpoints: [ep({ name: ' ltx ' })] }), 'ready');
});
test('the request builder: defaults, seconds to frames, and the body has no key, link or file', () => {
  assert.deepEqual(L.buildLtxJob({ prompt: ' A quiet street. ' }), { pipeline: 'distilled', prompt: 'A quiet street.', width: 960, height: 512, num_frames: 121, frame_rate: 24, seed: 0 });
  assert.deepEqual([0.1, 2, 5].map((s) => L.framesForSeconds(s)), [9, 49, 121]);
  assert.equal(L.buildLtxJob({ prompt: 'x', seconds: 2, seed: 7, width: 1920, height: 1088 }).num_frames, 49);
  assert.ok(!/key|token|secret|https?:|auth/i.test(JSON.stringify(L.buildLtxJob({ prompt: 'x' }))));
  assert.deepEqual(Object.keys(L.buildLtxJob({ prompt: 'x' })), ['pipeline', 'prompt', 'width', 'height', 'num_frames', 'frame_rate', 'seed']);
});
test('refusals: size not a multiple of 64 (540 and 544 included), out of range, frames not 8k+1, too long, bad prompt, seed, fps, pipeline', () => {
  const bad = (a, re) => assert.throws(() => L.buildLtxJob({ prompt: 'x', ...a }), re, JSON.stringify(a));
  bad({ height: 540 }, /multiple of 64/); bad({ height: 544 }, /multiple of 64/); bad({ width: 970 }, /multiple of 64/);
  bad({ width: 128 }, /outside 256 to 1920/); bad({ height: 1152 }, /outside 256 to 1088/); bad({ width: 3840, height: 2176 }, /outside/);
  bad({ width: 960.5 }, /whole number/); bad({ width: '960' }, /whole number/);
  bad({ frames: 120 }, /8 x k \+ 1/); bad({ frames: 8 }, /8 x k \+ 1/); bad({ frames: 1 }, /8 x k \+ 1|outside/); bad({ frames: 129 }, /outside 9 to 121/); bad({ frames: 0 }, /8 x k|outside/);
  bad({ seconds: 5.1 }, /longer than this builder allows/); bad({ seconds: 0 }, /above 0/); bad({ seconds: -1 }, /above 0/); bad({ seconds: NaN }, /above 0/);
  bad({ fps: 30 }, /fps must be 24/); bad({ seed: -1 }, /seed/); bad({ seed: 1.5 }, /seed/); bad({ seed: 2 ** 31 }, /seed/);
  bad({ pipeline: 'ti2vid_two_stages' }, /Only the "distilled"/);
  assert.throws(() => L.buildLtxJob({ prompt: '' }), /prompt is empty/); assert.throws(() => L.buildLtxJob({ prompt: '   ' }), /prompt is empty/); assert.throws(() => L.buildLtxJob({}), /prompt is empty/);
  assert.throws(() => L.buildLtxJob({ prompt: Array(201).fill('w').join(' ') }), /201 words/);
  assert.ok(L.buildLtxJob({ prompt: Array(200).fill('w').join(' ') }));
  assert.throws(() => L.buildLtxJob({ prompt: 'x'.repeat(2001) }), /characters/);
  assert.deepEqual(L.ltxProblems({ prompt: 'x' }), []);
  assert.ok(L.ltxProblems({ prompt: '', width: 1, height: 2, frames: 3, fps: 4, seed: -1, pipeline: 'q' }).length >= 7);
});
test('limits are consistent: every default and cap passes its own rules, and 540p is not claimed', () => {
  for (const v of [L.LTX_DEFAULT_SIZE.width, L.LTX_DEFAULT_SIZE.height, L.LTX_MAX_SIZE.width, L.LTX_MAX_SIZE.height, L.LTX_MIN_SIZE.width, L.LTX_MIN_SIZE.height]) assert.equal(v % L.LTX_SIZE_DIVISOR, 0);
  assert.equal((L.LTX_MAX_FRAMES - 1) % L.LTX_FRAME_STEP, 0); assert.equal((L.LTX_MIN_FRAMES - 1) % L.LTX_FRAME_STEP, 0);
  assert.equal(L.LTX_MAX_CLIP_SECONDS, 5);
  assert.ok(L.LTX_DEFAULT_SIZE.height <= 540 && L.LTX_DEFAULT_SIZE.height > 480);
});
test('the engine entry: facts nobody measured are marked unverified, the cost is unknown, nothing is free', () => {
  const e = L.LTX_ENGINE;
  assert.equal(e.isDefault, false); assert.equal(e.id, 'ltx'); assert.ok(Object.isFrozen(e));
  assert.equal(e.usdPerClipSecond.value, null); assert.equal(e.usdPerClipSecond.unverified, true);
  assert.equal(e.freeAllowance.value, null);
  assert.equal(e.draftSize.unverified, true);
  assert.ok(e.needs.some((n) => /US\$10M/.test(n)));
  assert.equal(L.ltxEstimate({ seconds: 3 }).text, 'unknown'); assert.equal(L.ltxEstimate({ seconds: 3 }).lowUsd, null);
  assert.match(L.ltxEstimate({ seconds: 3 }).label, /estimate, not measured/);
  assert.ok(L.GPU_USD_PER_SECOND.H100 > 0);
});
test('film estimate for LTX says unknown (never a made-up number) and refuses a shot longer than 5 s', () => {
  const ok = estimateCost({ seconds: 4, engine: 'ltx' });
  assert.equal(ok.lowUsd, null); assert.equal(ok.highUsd, null); assert.equal(ok.allowed, true); assert.equal(ok.label, 'estimate, not measured');
  assert.ok(ok.notes.some((n) => /Cost: unknown/.test(n)));
  const long = estimateCost({ seconds: 6, engine: 'ltx' });
  assert.equal(long.allowed, false); assert.match(long.notes.join(' '), /5 seconds or less/);
});
test('film package for an LTX shot: send is off with the reason for each state, the request is shown, and sent stays false', () => {
  L.setLtxRuntime('no_endpoint');
  const s = { ...shot({ engine: 'ltx', prompt: 'A man walks.' }) };
  let p = buildJobPackage(s);
  assert.equal(p.sent, false); assert.equal(p.send.enabled, false);
  assert.match(p.send.missing.join(' '), /named "LTX"/);
  assert.deepEqual(p.ltx.request, { pipeline: 'distilled', prompt: 'A man walks.', width: 960, height: 512, num_frames: 97, frame_rate: 24, seed: 0 });
  assert.equal(p.ltx.refusal, null);
  assert.deepEqual(p.size, { width: 960, height: 512 });
  assert.match(p.warnings.join(' '), /text only/);
  L.setLtxRuntime('ready'); p = buildJobPackage(s);
  assert.match(p.send.missing.join(' '), /not built in this version/); assert.equal(p.send.enabled, false);
  L.setLtxRuntime('off'); assert.match(buildJobPackage(s).send.missing.join(' '), /switched off/);
  const long = buildJobPackage({ ...s, end: 8, seconds: 8 });
  assert.equal(long.ltx.request, null); assert.match(long.ltx.refusal, /Cut the shot shorter/);
  assert.equal(buildJobPackage(shot()).ltx, undefined);   // other engines get no LTX part
});
test('kept shot states: an LTX row is restored only while LTX is on', () => {
  const world = { layers: { shoot: { items: [{ id: 'cam1', kind: 'camera', name: 'Cam 1' }], duration: 4, cuts: [] } } };
  L.setLtxRuntime('ready');
  const shots = shotsFromWorld(world).map((x) => setEngine(x, 'ltx'));
  const text = serializeShots(world, shots);
  assert.ok(text && JSON.parse(text).shots[0].engine === 'ltx');
  assert.equal(applyKept(text, world, shotsFromWorld(world)).restored, 1);
  L.setLtxRuntime('off');
  const r = applyKept(text, world, shotsFromWorld(world)); assert.equal(r.restored, 0); assert.equal(r.shots[0].engine, DEFAULT_ENGINE);
});
test('shot checks accept an LTX shot without throwing (limits fall back sensibly)', () => {
  L.setLtxRuntime('ready');
  const world = { layers: { shoot: { items: [{ id: 'cam1', kind: 'camera', name: 'Cam 1', keyframes: [{ t: 0, position: [0, 2, 10], target: [0, 1, 0] }] }], duration: 4, cuts: [] } }, layers2: {} };
  assert.doesNotThrow(() => runShotChecks({ world, shot: setEngine(shot(), 'ltx'), engine: 'ltx' }));
});

// ---- Advanced Settings ----
test('settings: ltxOn is written only when on, an old saved text is unchanged, and a wrong type is refused', () => {
  const before = { connectionsOff: false, endpoints: [ep({ name: 'Modal' })] };
  assert.deepEqual(normaliseConfig(before).config, before);
  assert.ok(!('ltxOn' in normaliseConfig({ ...before, ltxOn: false }).config));
  assert.equal(normaliseConfig({ ...before, ltxOn: true }).config.ltxOn, true);
  for (const bad of ['yes', 1, null, {}]) assert.throws(() => normaliseConfig({ ...before, ltxOn: bad }), /Turn on LTX/);
  assert.ok(!('ltxOn' in defaults()));
  const store = memory(); saveConfig(store, { ...before, ltxOn: true });
  assert.deepEqual(JSON.parse(store.m.get('syok_open_world_advanced')), { connectionsOff: false, endpoints: before.endpoints, ltxOn: true });
  assert.equal(loadConfig(store).ltxOn, true);
});
test('settings: Apply needs the risk box for LTX as for everything else; on without an endpoint warns', () => {
  const cfg = { connectionsOff: false, endpoints: [], ltxOn: true };
  assert.throws(() => applyConfig(cfg), /Tick the box/);
  const r = applyConfig(cfg, { acknowledged: true });
  assert.equal(r.config.ltxOn, true); assert.match(r.warnings.join(' '), /no Cloud GPU endpoint named "LTX"/);
  assert.deepEqual(applyConfig({ ...cfg, endpoints: [ep()] }, { acknowledged: true }).warnings, []);
});
test('settings: describeChanges says plainly that LTX goes on or off', () => {
  const off = { connectionsOff: false, endpoints: [] }, on = { ...off, ltxOn: true };
  assert.match(describeChanges(off, on).join(' '), /Turn ON the optional LTX video engine.*nothing is sent from this page/);
  assert.match(describeChanges(on, off).join(' '), /Turn OFF the optional LTX video engine/);
  assert.deepEqual(describeChanges(on, on), []);
});

// ---- files ----
test('src/ltx.mjs holds no network call, storage, key, token or web address', () => {
  const t = read('src/ltx.mjs');
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|localStorage|sessionStorage)\b|import\s*\(|\bimport\b.*from/.test(t));
  assert.ok(!/https?:\/\//.test(t) && !/hf_[A-Za-z0-9]{10}|sk-[A-Za-z0-9]{10}/.test(t));
});
test('deploy/modal-ltx/app.py uses the same limits as src/ltx.mjs and holds no secret', () => {
  const py = read('deploy/modal-ltx/app.py'), num = (name) => { const m = new RegExp(`^${name} = (\\d+)$`, 'm').exec(py); assert.ok(m, name); return Number(m[1]); };
  assert.equal(num('SIZE_DIVISOR'), L.LTX_SIZE_DIVISOR); assert.equal(num('FRAME_STEP'), L.LTX_FRAME_STEP); assert.equal(num('FPS'), L.LTX_FPS); assert.equal(num('MAX_SEED'), L.LTX_MAX_SEED);
  const t = /^MIN_W, MIN_H, MAX_W, MAX_H = (\d+), (\d+), (\d+), (\d+)$/m.exec(py); assert.deepEqual(t.slice(1).map(Number), [L.LTX_MIN_SIZE.width, L.LTX_MIN_SIZE.height, L.LTX_MAX_SIZE.width, L.LTX_MAX_SIZE.height]);
  const f = /^MIN_FRAMES, MAX_FRAMES = (\d+), (\d+)$/m.exec(py); assert.deepEqual(f.slice(1).map(Number), [L.LTX_MIN_FRAMES, L.LTX_MAX_FRAMES]);
  const w = /^MAX_PROMPT_WORDS, MAX_PROMPT_CHARS = (\d+), (\d+)$/m.exec(py); assert.deepEqual(w.slice(1).map(Number), [L.LTX_MAX_PROMPT_WORDS, L.LTX_MAX_PROMPT_CHARS]);
  assert.match(py, new RegExp(`^PIPELINE = "${L.LTX_PIPELINE}"$`, 'm'));
  assert.ok(!/hf_[A-Za-z0-9]{10}|Bearer [A-Za-z0-9]|ak-[A-Za-z0-9]{8}|as-[A-Za-z0-9]{8}|sk-[A-Za-z0-9]{10}/.test(py + read('deploy/modal-ltx/README.md')), 'no token in the example');
  assert.match(py, /requires_proxy_auth=True/); assert.match(py, /UNTESTED/); assert.match(read('deploy/modal-ltx/README.md'), /UNTESTED/);
  assert.match(py, /modal\.Secret\.from_name\(HF_SECRET_NAME\)/);
});
test('docs/film-successor.md has the LTX licence verdict and what is not verified', () => {
  const d = read('docs/film-successor.md');
  for (const re of [/## 7\. LTX/, /LTX-2\.x Community License/, /10,000,000|US\$10M/, /Not verified/i, /Apache/]) assert.match(d, re);
});
