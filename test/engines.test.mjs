// The Film step's engine registry, its adapters, the words that go with a shot, one shot's frames and the finished-clip check.
// Everything is pure: fake answers, no network, no engine was run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/editor/store.mjs';
import { createWorld } from '../src/world.mjs';
import { starterShootOps, shootFromWorld, frameStates, shotFrames } from '../src/recorder-ui.mjs';
import * as P from '../src/editor/shoot-panel.mjs';
import { createShot, transition, setEngine, buildJobPackage, ENGINE_IDS, DEFAULT_ENGINE, ENGINES, PROMPT_LIMIT, shotsFromWorld, engineInfo } from '../src/film.mjs';
import * as S from '../src/filmsend.mjs';
import * as M from '../src/filmsend-modal.mjs';
import * as D from '../src/filmsend-depth.mjs';
import { setSuccessorRuntime } from '../src/successor.mjs';
import { ADAPTERS, adapterById, adapterFor, canEverSend, firstSendable, engineOptions, replaceGone } from '../src/engines.mjs';

const JPG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', PNG = 'data:image/png;base64,iVBORw0KGgo=';
const MP4 = 'data:video/mp4;base64,' + Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]).toString('base64');
const shot = (o = {}, engine = M.MODAL_ID) => transition(createShot({ id: 's1', cameraId: 'c1', cameraName: 'Wide', start: 0, end: 3, engine, ...o }), 'make_draft');
const ready = () => ({ shot: shot(), startPicture: JPG, endPicture: PNG, signedIn: true });

test('registry: every adapter has the same shape, ids are unique, and every entry is built', () => {
  assert.equal(new Set(ADAPTERS.map((a) => a.id)).size, ADAPTERS.length);
  for (const a of ADAPTERS) {
    for (const k of ['id', 'label', 'needs', 'limits', 'resultKinds', 'canSend', 'estimate', 'buildRequest']) assert.ok(a[k] !== undefined, `${a.id}.${k}`);
    assert.ok(a.needs.key && a.needs.account, a.id);
    assert.ok('clip' in a.limits.accepts && 'depth' in a.limits.accepts && 'firstFrame' in a.limits.accepts && 'lastFrame' in a.limits.accepts && 'pictures' in a.limits.accepts, a.id);
    if (a.built) for (const k of ['start', 'parseStart', 'pollCall', 'parseStatus', 'finalError', 'confirmLines']) assert.equal(typeof a[k], 'function', `${a.id}.${k}`);
  }
  assert.deepEqual(ADAPTERS.filter((a) => !a.built).map((a) => a.id), []);   // updated: the never offered depth-guided Modal entry is gone
  assert.equal(adapterById('nope'), null);
});
test('registry: a new shot gets an engine that can send, and the list puts it first and offers no engine that cannot', () => {
  assert.equal(canEverSend(DEFAULT_ENGINE), false);                  // the data layer's old default has no way to send
  assert.equal(firstSendable(ENGINE_IDS), 'h3-modal');   // updated: a new shot gets MiniMax H3 on the person's own Modal
  const list = engineOptions(ENGINE_IDS);
  assert.equal(list[0].id, 'h3-modal');   // updated: the new default is listed first
  for (const o of list) { assert.ok(canEverSend(o.id), o.id); assert.doesNotMatch(o.label, /not built|cannot send/); }   // updated: was "says which cannot"
  assert.deepEqual(list.map((o) => canEverSend(o.id)), Array(10).fill(true)); // updated: the three that cannot send are no longer listed; the two Wan 2.2 engines can send; before that the Modal app MiniMax H3 engine and the two hosted ones
  assert.equal(shotsFromWorld(worldWithShoot().getWorld(), [], firstSendable())[0].engine, 'h3-modal');   // updated: the new default
});
test('an engine that cannot send names what to pick instead, wherever an old shot or take still shows it', () => {
  for (const id of ['wan21-vace-modal', 'hosted-own-key']) {
    assert.equal(canEverSend(id), false);
    assert.match(engineInfo(id).name, /cannot send: pick MiniMax H3 or Wan 2\.2/);
    assert.match(engineInfo(id).missing.join(' '), /cannot send anything\. Pick MiniMax H3 or Wan 2\.2 under Engine\./);
  }
  for (const e of Object.values(ENGINES)) assert.doesNotMatch([e.name, ...e.needs, ...e.missing].join(' '), /not built/i, e.id);
});
test('registry: the Alibaba routes map to their adapters and build the same requests as before', () => {
  setSuccessorRuntime('on');                                        // the wan3.0 route is off until Settings > Advanced turns it on
  for (const [route, engine] of [['vace', S.SEND_ENGINE], ['videoedit', S.SEND_ENGINE], ['wan30', S.SUCCESSOR_ID]]) {
    const a = adapterFor(engine, route);
    assert.equal(a.id, `alibaba-${route}`); assert.equal(a.route, route);
    const s = shot({ end: 4 }, engine), pkg = buildJobPackage(s), link = 'https://files.example.com/a.mp4';
    const mine = a.buildRequest(s, { pkg, link });
    assert.deepEqual(mine, S.buildSendRequest({ shot: s, pkg, clipLink: link, sendEngine: route }));
    assert.deepEqual(a.start(mine), S.buildStartCall(mine));
    assert.deepEqual(a.canSend({ shot: s, clip: { name: 'a.mp4', type: 'video/mp4', bytes: 9 }, link, signedIn: true }), { ok: true, reasons: [] });
    assert.match(a.canSend({ shot: s, clip: null, link: '', signedIn: false }).reasons[0], /Sign in/);
    assert.equal(a.parseStart({ taskId: 'task-12345678' }).job, 'task-12345678');
    assert.equal(a.estimate({ seconds: 4 }).text, S.sendEstimate({ sendEngine: route, seconds: 4 }).text);
    assert.equal(a.limits.maxSeconds, S.maxSecondsFor(route));
    assert.ok(a.confirmLines(mine, 0).includes(S.ESTIMATE_EXPLAIN_CONFIRM));
  }
  const kept = shot({}, S.SUCCESSOR_ID);
  setSuccessorRuntime('off');
  assert.match(adapterById('alibaba-wan30').canSend({ shot: kept, clip: null, link: '' }).reasons.join(' '), /switched off/);
});

test('Modal canSend: each missing thing is said in plain words', () => {
  const a = adapterById(M.MODAL_ID);
  assert.deepEqual(a.canSend(ready()), { ok: true, reasons: [] });
  const why = (o) => a.canSend({ ...ready(), ...o }).reasons.join(' | ');
  assert.match(why({ signedIn: false }), /Sign in to Syok AI/);
  assert.match(why({ startPicture: undefined }), /Attach a realistic start picture/);
  assert.match(why({ endPicture: '' }), /Attach a realistic end picture/);
  assert.match(why({ startPicture: 'https://files.example.com/a.jpg' }), /from your device/);
  assert.match(why({ endPicture: 'data:image/jpeg;base64,' + 'A'.repeat(M.MAX_PICTURE_CHARS + 4) }), /too big/);
  assert.match(why({ shot: shot({ end: 6 }) }), /5 s or less/);
  assert.match(why({ shot: createShot({ id: 's2', cameraId: 'c', start: 0, end: 3, engine: M.MODAL_ID }) }), /Make a draft first/);
  assert.match(why({ shot: shot({}, S.SEND_ENGINE) }), /Pick the Modal/);
  assert.match(why({ shot: null }), /no shot selected/);
});
test('Modal request: exactly the router body, with data: pictures and nothing else (no video, no key)', () => {
  const a = adapterById(M.MODAL_ID), s = shot();
  const r = a.buildRequest(s, { pkg: { prompt: '  A dog runs.  ' }, startPicture: JPG, endPicture: PNG, aspect: 16 / 9 });
  const call = a.start(r);
  assert.equal(call.path, '/v1/gen/run'); assert.equal(call.init.method, 'POST'); assert.equal(call.init.headers, undefined);
  assert.deepEqual(JSON.parse(call.init.body), { provider: 'modal', model: 'ltx-i2v', raw: true, prompt: 'A dog runs.', images: [JPG], lastImage: PNG, aspect: '16:9', duration: 3, resolution: '480p' });
  assert.equal(a.buildRequest(shot({ end: 4.5 }), { pkg: { prompt: 'abc' }, startPicture: JPG, endPicture: PNG, aspect: 9 / 16, resolution: '720p' }).duration, 5);
  assert.equal(a.buildRequest(s, { pkg: { prompt: 'abc' }, startPicture: JPG, endPicture: PNG, aspect: 9 / 16 }).aspect, '9:16');
  assert.equal(a.buildRequest(s, { pkg: { prompt: 'abc' }, startPicture: JPG, endPicture: PNG, aspect: 1 }).aspect, '1:1');
  const bad = (o) => () => a.buildRequest(s, { pkg: { prompt: 'abc' }, startPicture: JPG, endPicture: PNG, ...o });
  assert.throws(bad({ pkg: { prompt: 'ab' } }), /one sentence/);
  assert.throws(bad({ pkg: { prompt: 'x'.repeat(2001) } }), /2001 characters/);
  assert.throws(bad({ resolution: '1080p' }), /resolution/);
  assert.throws(bad({ endPicture: undefined }), /end picture/);
});
test('Modal limits: the lengths, sizes and caps are stated', () => {
  const { limits } = adapterById(M.MODAL_ID);
  assert.equal(limits.maxSeconds, 5); assert.equal(limits.promptChars, 2000);
  assert.deepEqual(limits.accepts, { clip: false, depth: false, firstFrame: true, lastFrame: true, pictures: 0 });
  assert.deepEqual(M.sizeFor(), { width: 768, height: 448 }); assert.deepEqual(M.sizeFor('720p', '9:16'), { width: 576, height: 1024 });
  assert.throws(() => M.sizeFor('4k'), /resolution/);
});
test('Modal answers: pending, done, a data: clip, and what counts as the end of a job', () => {
  const a = adapterById(M.MODAL_ID), JOB = 'eyJ' + 'a'.repeat(120);
  assert.deepEqual(a.parseStart({ pending: true, status: 'queued', job: JOB }), { taskId: JOB, job: JOB, done: null });
  assert.equal(a.parseStart({ url: MP4 }).done.videoUrl, MP4);
  assert.deepEqual(a.parseStatus({ pending: true, status: 'processing', job: JOB }), { state: 'running', videoUrl: null, error: null, job: JOB });
  assert.equal(a.parseStatus({ pending: true, status: 'pending', job: JOB }).state, 'queued');
  assert.equal(a.parseStatus({ url: MP4 }).state, 'done');
  for (const junk of [{}, null, { pending: true }, { pending: true, job: 'no spaces allowed here' }]) assert.throws(() => a.parseStatus(junk), /does not know/);
  assert.throws(() => a.parseStatus({ error: 'Modal said no.' }), /Modal said no/);
  assert.deepEqual(a.pollCall({ job: JOB }), { path: '/v1/gen/job?job=' + JOB, init: { method: 'GET' } });
  assert.throws(() => a.pollCall({ job: 'x/../y' }), /bad job/);
  for (const m of ['Modal couldn’t make this one. Try again.', 'Modal couldn\'t make this one', 'Modal refused this one', 'Modal finished but sent no video']) assert.ok(a.finalError(new Error(m)), m);
  assert.ok(!a.finalError(new Error('Could not reach Modal')));
});
test('Modal job: a data: MP4 finishes the task, anything unexpected fails it, and no job code is shown', () => {
  const a = adapterById(M.MODAL_ID), task = { ...S.createTask({ shotId: 's1', take: 1, taskId: 'eyJjob1234', now: 0 }), provider: 'Modal' };
  const done = S.applyPoll(task, { state: 'done', videoUrl: MP4 }, 1, a.pollOptions);
  assert.equal(done.state, 'done'); assert.equal(done.resultUrl, MP4);
  for (const url of ['data:video/mp4;base64,AAAAAAAAAAAAAAAAAAAAAA==', 'data:text/html;base64,PGh0bWw+', 'http://files.example.com/a.mp4', 'https://files.example.com/a.exe', '']) {
    const t = S.applyPoll(task, { state: 'done', videoUrl: url }, 1, a.pollOptions);
    assert.equal(t.state, 'failed', url); assert.equal(t.reason, 'no_link'); assert.match(t.error, /^Modal said/);
  }
  assert.ok(!S.taskLine(task).includes('eyJjob1234')); assert.match(S.taskLine(task), /Modal dashboard/);
});
test('finished clip check: https .mp4 or a data: MP4 under the size limit; other apps still refuse data:', () => {
  assert.equal(S.checkResultVideo(MP4), ''); assert.equal(S.checkResultVideo('https://files.example.com/a.mp4'), '');
  assert.equal(S.dataClipBytes(MP4), 16);
  const big = 'data:video/mp4;base64,AAAAGGZ0eXBpc29t' + 'A'.repeat(Math.ceil((S.MAX_RESULT_BYTES + 3) / 3) * 4);
  assert.match(S.checkResultVideo(big), /over 60 MB/);
  assert.match(S.checkResultVideo('data:video/mp4;base64,not base64!!!!!'), /not readable/);
  assert.match(S.checkResultVideo('data:video/mp4;base64,' + 'A'.repeat(24)), /not an MP4/);
  assert.notEqual(S.checkLink(MP4), '');
});
test('estimate: labelled an estimate, with the GPU rate, its source and date', () => {
  const e = adapterById(M.MODAL_ID).estimate({ seconds: 3 });
  assert.equal(e.label, 'estimate, not measured');
  assert.equal(e.lowUsd, 0.04); assert.equal(e.highUsd, 0.57);
  for (const bit of ['estimate, not measured', 'US$0.04', 'US$0.57', '0.000747', '0.001192', 'modal.com/pricing', '24 Dec 2026']) assert.ok(e.text.includes(bit), bit);
  assert.equal(M.modalEstimate({ retakes: 2 }).lowUsd, 0.13);
  assert.throws(() => M.modalEstimate({ retakes: -1 }), /retakes/);
  const lines = adapterById(M.MODAL_ID).confirmLines({ duration: 5, seconds: 4, resolution: '480p', aspect: '16:9', prompt: 'A dog.' }, 0).join('\n');
  assert.match(lines, /your shot is 4 s; the engine only makes 3 s or 5 s/); assert.match(lines, /not guaranteed/); assert.match(lines, /Words sent: A dog\./);
  assert.ok(lines.includes(S.SEND_RULE));
  assert.equal(ENGINES[M.MODAL_ID].usdPerClipSecond.value, null);
});

function worldWithShoot() {
  const s = createStore(createWorld('Test'));
  s.apply(starterShootOps(s.getWorld()).ops);
  return s;
}
test('one shot\'s frames: that camera only, its own time span, shoot time kept for posing the cast', () => {
  const w = worldWithShoot().getWorld();
  const shoot = shootFromWorld(w), cut = shoot.cuts[1];
  const one = shotFrames(w, { cameraId: cut.camera, start: cut.start, end: cut.end });
  assert.equal(one.states.length, Math.round((cut.end - cut.start) * shoot.fps));
  assert.ok(one.states.every((f) => f.camera === cut.camera));
  assert.equal(one.states[0].t, cut.start); assert.equal(one.states[0].index, 0); assert.equal(one.states[0].keyFrame, true);
  assert.ok(one.states.length < frameStates(shoot).states.length);
  assert.throws(() => shotFrames(w, { cameraId: cut.camera, start: 900, end: 901 }), /no frames/);
  assert.throws(() => shotFrames(createWorld('x'), {}), /no shoot layer|Add cameras|cut list/);
});

test('prompt: the draft package carries the words and says when notes were left out', () => {
  const store = worldWithShoot();
  const cam = store.getWorld().layers.shoot.items.find((i) => i.kind === 'camera');
  store.apply(P.addCastOps(store.getWorld(), 'person', { at: [0, 0] }).ops);
  const world = structuredClone(store.getWorld());
  Object.assign(world.layers.cast.items[0], { name: 'Mei', role: 'the baker' });
  world.layers.events.items.push({ id: 'act-1', kind: 'action_row', label: 'hand_made', position: [0, 0, 0], cast: world.layers.cast.items[0].id, start: 0, end: 3, text: 'waves' });
  const base = { id: 's1', cameraId: cam.id, cameraName: 'Wide', start: 0, end: 3, engine: M.MODAL_ID };
  assert.match(buildJobPackage({ ...createShot(base), prompt: 'A quiet shop.' }, { world }).prompt, /^A quiet shop\. Mei \(the baker.*Mei: waves\./);
  // each engine takes its own number of characters: the Modal limit is longer than the send routes' 800
  assert.ok(buildJobPackage({ ...createShot(base), prompt: 'z'.repeat(795) }, { world }).prompt.length > PROMPT_LIMIT);
  const full = buildJobPackage({ ...createShot({ ...base, engine: S.SEND_ENGINE }), prompt: 'z'.repeat(795) }, { world });
  assert.equal(full.prompt, 'z'.repeat(795)); assert.ok(full.warnings.some((w) => /did not fit/.test(w)), full.warnings.join(' '));
});

test('an A-B-A cut: three shots, each sendable with its own span of its camera and nothing of the others', () => {
  const store = worldWithShoot();
  const [a, b] = store.getWorld().layers.shoot.items.filter((i) => i.kind === 'camera').map((c) => c.id);
  const cuts = [{ camera: a, start: 0, end: 3 }, { camera: b, start: 3, end: 5 }, { camera: a, start: 5, end: 9 }];
  store.apply([{ op: 'set_cut_list', cuts, duration: 9 }]);
  const world = store.getWorld();
  const shots = shotsFromWorld(world, [], M.MODAL_ID).map((s) => transition(s, 'make_draft'));
  assert.deepEqual(shots.map((s) => [s.id, s.cameraId, s.start, s.end, s.seconds, s.engine]), [
    [`shot-${a}`, a, 0, 3, 3, M.MODAL_ID], [`shot-${b}`, b, 3, 5, 2, M.MODAL_ID], [`shot-${a}~2`, a, 5, 9, 4, M.MODAL_ID]]);
  const offered = D.DEPTH_ENGINES.map((e) => ({ id: e.router, connected: true }));
  for (const [i, s] of shots.entries()) {
    const { shoot, states } = shotFrames(world, s);                       // what the recorder films for this shot
    assert.equal(states.length, cuts[i].end * shoot.fps - cuts[i].start * shoot.fps, s.id);
    assert.equal(states[0].t, cuts[i].start, s.id); assert.ok(states.at(-1).t < cuts[i].end, s.id);
    assert.ok(states.every((f) => f.camera === s.cameraId), s.id);
    const modal = adapterById(M.MODAL_ID), mctx = { shot: s, signedIn: true, startPicture: JPG, endPicture: PNG };
    assert.deepEqual(modal.canSend(mctx).reasons, [], s.id);
    assert.equal(modal.buildRequest(s, { ...mctx, pkg: buildJobPackage(s, { world }) }).seconds, s.seconds, s.id);
    const d = setEngine({ ...s, status: 'retaken' }, 'depth-ws-ltx2'), draft = transition(d, 'make_draft');
    const clip = { from: 'shot', type: 'video/mp4', bytes: 1000, seconds: states.length / shoot.fps, width: 960, height: 544 };
    const dctx = { shot: draft, signedIn: true, offered, clip, fromShot: true, look: null, pkg: buildJobPackage(draft, { world }), resolution: '480p' };
    assert.deepEqual(adapterById('depth-ws-ltx2').canSend(dctx).reasons, [], s.id);
    assert.equal(adapterById('depth-ws-ltx2').buildRequest(draft, dctx).clip.seconds, s.seconds, s.id);
  }
});

test('an old shot that names an engine that cannot send is moved to the default one, others are left alone', () => {
  const shots = ['wan21-vace-modal', 'hosted-own-key', 'h3-modal'].map((engine, i) => ({ id: `s${i}`, engine, status: 'approved', takes: [{ n: 1, engine }] }));
  const r = replaceGone(shots, 'h3-modal');
  assert.equal(r.moved, 2);
  assert.deepEqual(r.shots.map((s) => s.engine), ['h3-modal', 'h3-modal', 'h3-modal']);
  assert.equal(r.shots[0].takes[0].engine, 'wan21-vace-modal');
  assert.equal(r.shots[2], shots[2]);
});
