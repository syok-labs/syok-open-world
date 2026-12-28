// Film core (src/film.mjs): shot states, engine data, cost estimate, job package. Pure, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DRAFT_SIZE, ENLARGED_SIZE, ESTIMATE_LABEL, ENGINES, ENGINE_IDS, DEFAULT_ENGINE, STATUSES, createShot, transition, canDo, nextActions, setEngine, setPrompt, shotsFromWorld, buildJobPackage, estimateCost } from '../src/film.mjs';

const shot = (o = {}) => createShot({ id: 's1', cameraId: 'cam-1', cameraName: 'Wide', start: 0, end: 4, ...o });

test('sizes: draft 960x544, enlarged exactly double, both multiples of 16', () => {
  assert.deepEqual({ ...DRAFT_SIZE }, { width: 960, height: 544 });
  assert.deepEqual({ ...ENLARGED_SIZE }, { width: 1920, height: 1088 });
  assert.equal(ENLARGED_SIZE.width, DRAFT_SIZE.width * 2); assert.equal(ENLARGED_SIZE.height, DRAFT_SIZE.height * 2);
  assert.equal(544 % 16, 0); assert.notEqual(540 % 16, 0);
});
test('a new shot is a draft with no takes and its whitebox files named', () => {
  const s = shot();
  assert.equal(s.status, 'draft'); assert.deepEqual(s.takes, []); assert.equal(s.engine, DEFAULT_ENGINE); assert.equal(s.seconds, 4);
  assert.deepEqual(s.whiteboxClips, [{ clip: 'Whitebox clip.mp4', depth: 'Depth pass.mp4', cameraPath: 'Camera path.json', start: 0, end: 4 }]);
  assert.deepEqual(STATUSES, ['draft', 'approved', 'retaken', 'dropped', 'enlarged']);
});
test('createShot refuses bad input', () => {
  assert.throws(() => createShot({ cameraId: 'c', start: 0, end: 1 }), /needs an id/);
  assert.throws(() => shot({ end: 0 }), /end time after/);
  assert.throws(() => shot({ start: -1 }), /start time/);
  assert.throws(() => shot({ engine: 'nope' }), /unknown engine/);
  assert.throws(() => shot({ prompt: 5 }), /must be text/);
});
test('draft -> approve is refused until a draft package exists, then allowed; approved -> enlarged; nothing leaves enlarged', () => {
  let s = shot();
  assert.throws(() => transition(s, 'approve'), /Make a draft first/);
  assert.throws(() => transition(s, 'retake'), /Make a draft first/);
  assert.deepEqual(nextActions(s), ['make_draft', 'drop']);
  s = transition(s, 'make_draft'); assert.equal(s.status, 'draft'); assert.equal(s.takes.length, 1);
  assert.deepEqual(s.takes[0], { n: 1, engine: DEFAULT_ENGINE, size: { width: 960, height: 544, unverified: true, source: 'PLAN.md: engine makes a draft at 960 by 544' }, packageBuilt: true, rendered: false });
  assert.throws(() => transition(s, 'make_draft'), /already has a draft waiting/);
  assert.throws(() => transition(s, 'enlarge'), /cannot be enlarged/);
  s = transition(s, 'approve'); assert.equal(s.status, 'approved');
  assert.deepEqual(nextActions(s), ['enlarge']);
  for (const a of ['make_draft', 'approve', 'retake', 'drop']) assert.throws(() => transition(s, a), /approved shot cannot be/);
  s = transition(s, 'enlarge'); assert.equal(s.status, 'enlarged');
  for (const a of ['make_draft', 'approve', 'retake', 'drop', 'enlarge']) assert.throws(() => transition(s, a), /enlarged shot cannot be/);
});
test('retake: draft -> retaken -> new draft (second take) -> approve; drop is final; the old shot object is never changed', () => {
  const s0 = transition(shot(), 'make_draft');
  const s1 = transition(s0, 'retake'); assert.equal(s1.status, 'retaken'); assert.equal(s0.status, 'draft');
  assert.throws(() => transition(s1, 'approve'), /retaken shot cannot be approved/);
  const s2 = transition(s1, 'make_draft'); assert.equal(s2.status, 'draft'); assert.deepEqual(s2.takes.map((t) => t.n), [1, 2]);
  assert.equal(transition(s2, 'approve').status, 'approved');
  const d = transition(s2, 'drop'); assert.equal(d.status, 'dropped');
  for (const a of ['make_draft', 'approve', 'retake', 'drop', 'enlarge']) assert.throws(() => transition(d, a), /dropped shot cannot be/);
  assert.equal(transition(s1, 'drop').status, 'dropped');
  assert.throws(() => transition(s0, 'explode'), /unknown action/);
  assert.throws(() => transition({ status: 'x' }, 'drop'), /not a shot/);
  assert.equal(canDo(s0, 'explode'), false);
});
test('engine can change only while draft or retaken; unknown engine refused', () => {
  const s = shot();
  assert.equal(setEngine(s, 'hosted-own-key').engine, 'hosted-own-key');
  assert.throws(() => setEngine(s, 'x'), /unknown engine/);
  const a = transition(transition(s, 'make_draft'), 'approve');
  assert.throws(() => setEngine(a, 'hosted-own-key'), /only be changed/);
  assert.equal(setPrompt(s, '  a dog  ').prompt, 'a dog');
});
test('engine registry: four routes, Modal is the default, and every unverified fact is flagged', () => {
  assert.deepEqual(ENGINE_IDS, ['wan21-vace-modal', 'hosted-own-key', 'alibaba-wan21-vace-plus', 'modal-ltx-frames', 'wan-modal', 'wanhd-modal', 'depth-fal-ltx2', 'depth-ws-ltx2', 'depth-ws-vace', 'h3-fal', 'h3-magichour', 'h3-modal']); // updated: the two Wan 2.2 engines on the person's own Modal; before that the Modal app MiniMax H3 engine; before that, the two MiniMax H3 engines; the Modal first/last frame engine and the three depth-guided engines are built in
  assert.equal(DEFAULT_ENGINE, 'wan21-vace-modal');
  assert.deepEqual(ENGINE_IDS.filter((i) => ENGINES[i].isDefault), ['wan21-vace-modal']);
  for (const e of Object.values(ENGINES)) {
    for (const k of ['draftSize', 'maxClipSeconds', 'freeAllowance', 'usdPerClipSecond']) assert.equal(e[k].unverified, true, `${e.id}.${k}`);
    assert.ok(e.missing.length >= 2 && e.needs.length >= 1);
  }
  const a = ENGINES['alibaba-wan21-vace-plus'];
  assert.equal(a.maxClipSeconds.value, 5); assert.equal(a.draftSize.label, '720P'); assert.equal(a.freeSeconds.value, 50); assert.deepEqual(a.usdPerClipSecond.value, { low: 0.1, high: 0.1 });
  assert.throws(() => { 'use strict'; ENGINES['hosted-own-key'].name = 'x'; });
});
test('estimate: always labelled, range scales with seconds and retakes (a retake costs the same as the first)', () => {
  const one = estimateCost({ seconds: 5 }), two = estimateCost({ seconds: 5, retakes: 1 });
  assert.equal(one.label, 'estimate, not measured'); assert.equal(ESTIMATE_LABEL, one.label);
  assert.equal(one.engine, DEFAULT_ENGINE);
  // plan: US$30 covers an estimated 160 to 390 five-second drafts
  assert.equal(one.lowUsd, Math.round((30 / 390) * 10000) / 10000); assert.equal(one.highUsd, Math.round((30 / 160) * 10000) / 10000);
  assert.ok(one.lowUsd < one.highUsd);
  assert.equal(two.billedSeconds, 10); assert.ok(Math.abs(two.lowUsd - 2 * one.lowUsd) < 0.0002 && Math.abs(two.highUsd - 2 * one.highUsd) < 0.0002);
  assert.match(one.notes.join(' '), /compared with a real charge/);
});
test('estimate: Alibaba free 50 s once, then US$0.10 a second; clips over 5 s are not allowed', () => {
  const free = estimateCost({ seconds: 5, engine: 'alibaba-wan21-vace-plus', retakes: 1 });
  assert.equal(free.lowUsd, 0); assert.equal(free.highUsd, 0); assert.equal(free.allowed, true);
  const paid = estimateCost({ seconds: 5, engine: 'alibaba-wan21-vace-plus', retakes: 14 }); // 75 s, 50 free
  assert.equal(paid.billedSeconds, 75); assert.equal(paid.lowUsd, 2.5); assert.equal(paid.highUsd, 2.5);
  assert.equal(estimateCost({ seconds: 4, engine: 'alibaba-wan21-vace-plus', freeSecondsLeft: 0 }).lowUsd, 0.4);
  const long = estimateCost({ seconds: 6, engine: 'alibaba-wan21-vace-plus' });
  assert.equal(long.allowed, false); assert.equal(long.lowUsd, null); assert.match(long.notes.join(' '), /5 seconds or less/); assert.equal(long.label, ESTIMATE_LABEL);
});
test('estimate: hosted route has no known price (null, never a guess); bad input refused', () => {
  const h = estimateCost({ seconds: 5, engine: 'hosted-own-key' });
  assert.equal(h.lowUsd, null); assert.equal(h.highUsd, null); assert.equal(h.label, ESTIMATE_LABEL);
  for (const bad of [0, -1, NaN, Infinity, '5', 601]) assert.throws(() => estimateCost({ seconds: bad }), /seconds must be/);
  for (const bad of [-1, 1.5, 21, '1']) assert.throws(() => estimateCost({ seconds: 5, retakes: bad }), /retakes must be/);
  assert.throws(() => estimateCost({ seconds: 5, engine: 'x' }), /unknown engine/);
  assert.throws(() => estimateCost({ seconds: 5, engine: 'alibaba-wan21-vace-plus', freeSecondsLeft: -1 }), /freeSecondsLeft/);
});
test('shotsFromWorld: one shot per camera, ranges from the cut list, state kept on later calls', () => {
  const w = { layers: { shoot: { duration: 8, items: [{ kind: 'camera', id: 'cam-a', name: 'A' }, { kind: 'camera', id: 'cam-b', name: 'B' }, { kind: 'note', id: 'n' }], cuts: [{ camera: 'cam-a', start: 0, end: 5 }, { camera: 'cam-b', start: 5, end: 8 }] } } };
  let shots = shotsFromWorld(w);
  assert.deepEqual(shots.map((s) => [s.id, s.start, s.end, s.seconds]), [['shot-cam-a', 0, 5, 5], ['shot-cam-b', 5, 8, 3]]);
  shots = shots.map((s) => (s.id === 'shot-cam-a' ? transition(s, 'make_draft') : s));
  w.layers.shoot.cuts[0].end = 6; w.layers.shoot.cuts[1].start = 6;
  const again = shotsFromWorld(w, shots);
  assert.equal(again[0].takes.length, 1); assert.equal(again[0].end, 6); assert.equal(again[0].whiteboxClips[0].end, 6); assert.equal(again[1].start, 6);
  w.layers.shoot.items.pop(); w.layers.shoot.items.splice(1, 1);
  assert.deepEqual(shotsFromWorld(w, again).map((s) => s.cameraId), ['cam-a']);
  assert.deepEqual(shotsFromWorld({ layers: { shoot: { items: [{ kind: 'camera', id: 'c' }] } } }).map((s) => [s.start, s.end]), [[0, 10]]);
  assert.throws(() => shotsFromWorld({ layers: {} }), /no shoot layer/);
});
test('job package: names, size, engine, prompt; never sent; Send is off and says what is missing', () => {
  const s = shot();
  const p = buildJobPackage(s);
  assert.deepEqual(p.files, { whiteboxClip: 'Whitebox clip.mp4', depthPass: 'Depth pass.mp4', cameraPath: 'Camera path.json', lookPicture: null });
  assert.deepEqual(p.size, { width: 960, height: 544 }); assert.deepEqual(p.enlargedLater, { width: 1920, height: 1088 });
  assert.equal(p.engine, DEFAULT_ENGINE); assert.equal(p.sent, false); assert.equal(p.send.enabled, false);
  assert.ok(p.send.missing.some((m) => /cannot send/.test(m)) && p.send.missing.some((m) => /Pick MiniMax H3 or Wan 2\.2/.test(m)));   // updated: was "not built"; it now says what to pick
  assert.match(p.prompt, /Wide/); assert.match(p.prompt, /4 seconds/);
  assert.deepEqual(p.range, { start: 0, end: 4, seconds: 4 });
  assert.equal(p.estimate.label, ESTIMATE_LABEL);
  assert.ok(p.warnings.some((w) => /No look picture/.test(w)));
  const q = buildJobPackage(setPrompt(shot({ engine: 'alibaba-wan21-vace-plus', lookPicture: 'look.png' }), 'Rain on a street'));
  assert.equal(q.prompt, 'Rain on a street'); assert.deepEqual(q.size, { width: 1280, height: 720 }); assert.equal(q.files.lookPicture, 'look.png');
  assert.ok(q.send.missing.some((m) => /press Make it real/.test(m)));   // updated: was "the repainting call is not built", which stopped being true
  assert.doesNotMatch(q.send.missing.join(' '), /not built/);
  assert.ok(buildJobPackage(createShot({ id: 'l', cameraId: 'c', start: 0, end: 8, engine: 'alibaba-wan21-vace-plus' })).warnings.some((w) => /5 seconds or less/.test(w)));
});
