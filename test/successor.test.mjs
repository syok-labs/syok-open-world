import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as S from '../src/successor.mjs';
import { setLtxRuntime } from '../src/ltx.mjs';
import { ENGINE_IDS, ENGINES, OPTIONAL_ENGINES, availableEngineIds, engineInfo, createShot, setEngine, estimateCost, buildJobPackage, serializeShots, applyKept, shotsFromWorld } from '../src/film.mjs';
import { normaliseConfig, applyConfig, describeChanges, saveConfig, loadConfig, defaults } from '../src/advsettings.mjs';
import { runShotChecks } from '../src/shotchecks.mjs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), m }; };
const shot = (o = {}) => createShot({ id: 's1', cameraId: 'cam1', cameraName: 'Cam 1', start: 0, end: 4, ...o });
beforeEach(() => { S.setSuccessorRuntime('off'); setLtxRuntime('off'); });

test('off by default: the built-in list is exactly what it was, and the entry is in OPTIONAL_ENGINES only', () => {
  assert.equal(S.getSuccessorRuntime(), 'off');
  assert.deepEqual(ENGINE_IDS, ['wan21-vace-modal', 'hosted-own-key', 'alibaba-wan21-vace-plus', 'modal-ltx-frames', 'wan-modal', 'wanhd-modal', 'depth-fal-ltx2', 'depth-ws-ltx2', 'depth-ws-vace', 'h3-fal', 'h3-magichour', 'h3-modal']); // updated: the two Wan 2.2 engines on the person's own Modal; before that the Modal app MiniMax H3 engine; before that, the two MiniMax H3 engines; the Modal first/last frame engine and the three depth-guided engines are built in
  assert.deepEqual(availableEngineIds(), ENGINE_IDS);
  assert.ok(!(S.SUCCESSOR_ID in ENGINES) && !ENGINE_IDS.includes(S.SUCCESSOR_ID));
  assert.equal(engineInfo(S.SUCCESSOR_ID), OPTIONAL_ENGINES[S.SUCCESSOR_ID]); assert.equal(OPTIONAL_ENGINES[S.SUCCESSOR_ID], S.SUCCESSOR_ENGINE);
  assert.deepEqual(Object.keys(OPTIONAL_ENGINES), ['ltx', S.SUCCESSOR_ID]);
});
test('listed only while its own switch is on (LTX is independent); refused to a shot while off', () => {
  assert.throws(() => setEngine(shot(), S.SUCCESSOR_ID), /successor test entry is switched off/);
  assert.throws(() => shot({ engine: S.SUCCESSOR_ID }), /switched off/);
  S.setSuccessorRuntime('on');
  assert.deepEqual(availableEngineIds(), [...ENGINE_IDS, S.SUCCESSOR_ID]);
  assert.equal(setEngine(shot(), S.SUCCESSOR_ID).engine, S.SUCCESSOR_ID);
  setLtxRuntime('ready'); assert.deepEqual(availableEngineIds(), [...ENGINE_IDS, 'ltx', S.SUCCESSOR_ID]);
  S.setSuccessorRuntime('nonsense'); assert.equal(S.getSuccessorRuntime(), 'off'); assert.ok(!availableEngineIds().includes(S.SUCCESSOR_ID));
  assert.throws(() => setEngine(shot(), 'x'), /unknown engine/);
});
test('status: on only when successorOn is exactly true', () => {
  for (const c of [null, {}, { successorOn: false }, { successorOn: 'true' }, { successorOn: 1 }, { ltxOn: true }]) assert.equal(S.successorStatus(c), 'off');
  assert.equal(S.successorStatus({ successorOn: true }), 'on');
});
test('the entry is data only and says honestly that it has never been run', () => {
  const e = S.SUCCESSOR_ENGINE;
  assert.equal(e.neverRun, true); assert.equal(e.isDefault, false); assert.equal(e.optional, true);
  assert.match(e.name, /never run/); assert.match(e.uiNote, /never been tried|Test entry, never run/); assert.match(e.uiNote, /cannot lock the layout with depth/); assert.match(e.uiNote, /Sending is built for it/); assert.doesNotMatch(e.uiNote, /not built/);   // updated: sending is now built (router engine wan30), so the old claim is gone; the never-run wording stays
  assert.deepEqual(e.modelNames, { standard: 'wan3.0-video', prime: 'wan3.0-video-prime' });
  assert.equal(e.maxClipSeconds.value, 15);
  assert.equal(e.usdPerClipSecond.unverified, true); assert.equal(e.freeAllowance.value, null); assert.equal(e.freeAllowance.unverified, true);
  assert.equal(e.draftSize.unverified, true);
  assert.ok(Object.isFrozen(e));
  assert.deepEqual(S.SUCCESSOR_PRICE_PER_SECOND, { '480P': 0.05, '720P': 0.10, '1080P': 0.20 });
});
test('estimate: input plus output are both billed, labelled "estimate, not measured", never a free part promised', () => {
  const r = S.successorEstimate({ seconds: 5 });
  assert.equal(r.label, 'estimate, not measured'); assert.equal(r.billedSeconds, 10); assert.equal(r.lowUsd, 1); assert.equal(r.highUsd, 1);
  assert.match(r.note, /input plus output/); assert.match(r.note, /never been run/);
  assert.equal(S.successorEstimate({ seconds: 5, resolution: '480P' }).lowUsd, 0.5);
  assert.throws(() => S.successorEstimate({ seconds: 0 }), /above 0/); assert.throws(() => S.successorEstimate({ seconds: 5, resolution: '4K' }), /resolution must be/); assert.throws(() => S.successorEstimate({ seconds: 5, resolution: 'toString' }), /resolution must be/);
  S.setSuccessorRuntime('on');
  const e = estimateCost({ seconds: 5, engine: S.SUCCESSOR_ID, retakes: 1 });
  assert.equal(e.label, 'estimate, not measured'); assert.equal(e.billedSeconds, 10); assert.equal(e.lowUsd, 2); assert.equal(e.allowed, true);
  assert.ok(e.notes.some((n) => /never been run|never run/.test(n)));
  const long = estimateCost({ seconds: 16, engine: S.SUCCESSOR_ID }); assert.equal(long.allowed, false); assert.match(long.notes[1], /15 seconds or less/);
});
test('the job package: send is off, the reason is in words, no key or link, and the warning about layout is shown', () => {
  S.setSuccessorRuntime('on');
  const pkg = buildJobPackage(setEngine(shot(), S.SUCCESSOR_ID));
  assert.equal(pkg.engine, S.SUCCESSOR_ID); assert.equal(pkg.sent, false); assert.equal(pkg.send.enabled, false);
  assert.match(pkg.send.missing.join(' '), /Make draft sends nothing.*never been run/); assert.doesNotMatch(pkg.send.missing.join(' '), /not built/);   // updated: sending is built; the package still never sends and the never-run wording stays assert.match(pkg.warnings.join(' '), /no depth, pose or layout control/);
  assert.ok(!/key|token|https?:/i.test(JSON.stringify({ ...pkg, needs: undefined, prompt: undefined })));
  assert.ok(pkg.needs.some((n) => /Settings > Advanced/.test(n)) && pkg.needs.some((n) => /router/.test(n)));
  assert.deepEqual(pkg.size, { width: 1280, height: 720 });
});
test('shot checks accept the entry like any engine (the 15 second limit applies)', () => {
  S.setSuccessorRuntime('on');
  const s = setEngine(shot({ end: 4 }), S.SUCCESSOR_ID);
  assert.doesNotThrow(() => runShotChecks({ world: { layers: { shoot: { items: [] } } }, shot: s, engine: s.engine }));
});
test('kept shot states: a saved shot using the entry is restored only while it is on', () => {
  S.setSuccessorRuntime('on');
  const world = { layers: { shoot: { items: [{ kind: 'camera', id: 'cam1', name: 'Cam 1' }], duration: 4, cuts: [] } } };
  const shots = shotsFromWorld(world, []);
  const text = serializeShots(world, [setEngine({ ...shots[0], prompt: 'x' }, S.SUCCESSOR_ID)]);
  assert.ok(text && text.includes(S.SUCCESSOR_ID));
  assert.equal(applyKept(text, world, shotsFromWorld(world, [])).restored, 1);
  S.setSuccessorRuntime('off');
  assert.equal(applyKept(text, world, shotsFromWorld(world, [])).restored, 0, 'not restored while off');
});
test('Advanced settings: successorOn is written only when true, validated, shown in the change list, and an old saved text is unchanged', () => {
  assert.deepEqual(defaults(), { connectionsOff: false, endpoints: [] });
  assert.deepEqual(normaliseConfig({ connectionsOff: false, endpoints: [] }).config, { connectionsOff: false, endpoints: [] });
  assert.deepEqual(normaliseConfig({ connectionsOff: false, endpoints: [], successorOn: false }).config, { connectionsOff: false, endpoints: [] });
  assert.deepEqual(normaliseConfig({ connectionsOff: false, endpoints: [], successorOn: true }).config, { connectionsOff: false, endpoints: [], successorOn: true });
  assert.deepEqual(normaliseConfig({ connectionsOff: false, endpoints: [], ltxOn: true, successorOn: true }).config, { connectionsOff: false, endpoints: [], ltxOn: true, successorOn: true });
  assert.throws(() => normaliseConfig({ connectionsOff: false, endpoints: [], successorOn: 'yes' }), /must be on or off/);
  assert.throws(() => applyConfig({ connectionsOff: false, endpoints: [], successorOn: true }, { acknowledged: false }), /Tick the box/);
  const on = describeChanges(defaults(), { connectionsOff: false, endpoints: [], successorOn: true }); assert.equal(on.length, 1); assert.match(on[0], /Turn ON the test entry.*wan3\.0-video, never run/); assert.match(on[0], /only after you review the estimate and tick the confirm box; it has never been run/);   // updated: sending is built
  assert.match(describeChanges({ connectionsOff: false, endpoints: [], successorOn: true }, defaults())[0], /Turn OFF the successor test entry/);
  assert.deepEqual(describeChanges(defaults(), defaults()), []);
  const st = memory(); assert.equal(saveConfig(st, { connectionsOff: false, endpoints: [], successorOn: true }), true);
  assert.deepEqual(JSON.parse(st.getItem('syok_open_world_advanced')), { connectionsOff: false, endpoints: [], successorOn: true });
  assert.deepEqual(loadConfig(st), { connectionsOff: false, endpoints: [], successorOn: true });
});
test('the wording names the real Alibaba model and the facts it rests on, and not a model nobody could verify', () => {
  const code = read('src/successor.mjs');
  assert.ok(code.includes("'wan3.0-video'") && code.includes("'wan3.0-video-prime'"));
  assert.ok(!/wan3\.5|wan4|wan3\.0-video-pro\b|wan3\.0-turbo|happyhorse-2/i.test(code), 'no invented model name');
  assert.match(code, /NEVER BEEN RUN/); assert.match(code, /per-workspace address/);
});
