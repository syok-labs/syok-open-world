// Film send, third route wan3.0-video (router engine 'wan30'): the successor test entry gets a real "Send to engine".
// Pure, no network, no key. Covers: the exact request body, the estimate numbers, off-by-default gating, refusal while the switch is off, the stage call,
// the unchanged vace and videoedit bodies, and the honest wording (never run stays true; "not built" is gone).
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createShot, setEngine, transition, buildJobPackage } from '../src/film.mjs';
import * as S from '../src/filmsend.mjs';
import * as A from '../src/filmsend-alibaba.mjs';
import * as V from '../src/videoedit.mjs';
import * as U from '../src/clipupload.mjs';
import * as W from '../src/successor.mjs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const LINK = 'https://files.example.com/m/abc123.mp4';
const OSS = 'oss://fake-bucket/upload/clip-w30.mp4';
const REF = 'https://files.example.com/p/look.png';
const clip = { name: 'clip.mp4', type: 'video/mp4', bytes: 1000 };
beforeEach(() => W.setSuccessorRuntime('on'));
const shotOf = (end = 8) => transition(setEngine(createShot({ id: 's1', cameraId: 'c1', cameraName: 'Wide', start: 0, end }), W.SUCCESSOR_ID), 'make_draft');
const wreq = (o = {}, end = 8) => { const s = shotOf(end); return S.buildSendRequest({ shot: s, pkg: buildJobPackage(s), clipLink: LINK, sendEngine: 'wan30', ...o }); };

test('constants: wan30 is a third route, vace stays the default, 2 to 15 s, 480P first', () => {
  assert.equal(V.DEFAULT_SEND_ENGINE, 'vace'); assert.deepEqual([...V.SEND_ENGINES], ['vace', 'videoedit', 'wan30']);
  assert.equal(V.maxSecondsFor('wan30'), 15); assert.equal(V.minSecondsFor('wan30'), 2);
  assert.deepEqual([...V.resolutionsFor('wan30')], ['480P', '720P', '1080P']); assert.equal(V.defaultResolutionFor('wan30'), '480P');
  assert.deepEqual([...V.resolutionsFor('videoedit')], ['720P', '1080P']); assert.equal(V.defaultResolutionFor('videoedit'), '720P');   // videoedit unchanged
  assert.match(V.controlDisabledReason('wan30'), /no depth, pose or strength control/); assert.equal(V.controlDisabledReason('vace'), '');
  assert.equal(S.shotEngineFor('wan30'), W.SUCCESSOR_ID); assert.equal(S.shotEngineFor('videoedit'), S.SEND_ENGINE); assert.equal(S.shotEngineFor('vace'), S.SEND_ENGINE);
});
test('request: engine wan30, resolution defaults to 480P, whole seconds, no control or strength, refImageUrl only when given', () => {
  const r = wreq();
  assert.deepEqual(r, { engine: W.SUCCESSOR_ID, sendEngine: 'wan30', shotId: 's1', take: 1, videoUrl: LINK, prompt: buildJobPackage(shotOf()).prompt, seconds: 8, resolution: '480P' });
  assert.ok(!('control' in r) && !('strength' in r) && !('refImageUrl' in r));
  assert.equal(wreq({ resolution: '1080P' }).resolution, '1080P');
  assert.throws(() => wreq({ resolution: '4K' }), /resolution must be one of 480P, 720P, 1080P/);
  assert.equal(wreq({ videoeditRef: REF }).refImageUrl, REF);
  assert.throws(() => wreq({ videoeditRef: 'https://files.example.com/x.gif' }), /\.png, \.jpg or \.webp/);
  assert.equal(wreq({ clipLink: OSS }).videoUrl, OSS);
});
test('body sent to the router: exactly engine, videoUrl, prompt, resolution, seconds (+ refImageUrl); no control, strength, seed or promptExtend', () => {
  const call = A.buildStartCall(wreq());
  assert.equal(call.path, '/v1/qwen/repaint'); assert.equal(call.init.method, 'POST'); assert.ok(!call.init.headers);
  assert.deepEqual(JSON.parse(call.init.body), { engine: 'wan30', videoUrl: LINK, prompt: buildJobPackage(shotOf()).prompt, resolution: '480P', seconds: 8 });
  assert.deepEqual(Object.keys(JSON.parse(call.init.body)), ['engine', 'videoUrl', 'prompt', 'resolution', 'seconds']);
  assert.deepEqual(Object.keys(JSON.parse(A.buildStartCall(wreq({ videoeditRef: REF, resolution: '720P' })).init.body)), ['engine', 'videoUrl', 'prompt', 'resolution', 'seconds', 'refImageUrl']);
  assert.ok(!/control|strength|seed|promptExtend|negative/i.test(call.init.body));
  // the two older routes are byte for byte what they were
  const v = { sendEngine: 'videoedit', videoUrl: LINK, prompt: 'p', resolution: '720P', seconds: 4 };
  assert.equal(A.buildStartCall(v).init.body, JSON.stringify({ engine: 'videoedit', videoUrl: LINK, prompt: 'p', resolution: '720P', seconds: 4 }));
  assert.equal(A.buildStartCall({ videoUrl: LINK, prompt: 'p', control: 'depth', strength: 1, seconds: 4 }).init.body, JSON.stringify({ videoUrl: LINK, prompt: 'p', control: 'depth', strength: 1, seconds: 4 }));
});
test('length rule: a whole number from 2 to 15, refused with a plain sentence before any call', () => {
  for (const [end, ok] of [[1, false], [2, true], [15, true], [16, false], [4.5, false]]) {
    const s = shotOf(end), p = S.sendProblems({ shot: s, clip, link: LINK, sendEngine: 'wan30' });
    assert.equal(p.length === 0, ok, String(end));
    if (!ok) assert.match(p.join(' '), end === 4.5 ? /whole number of seconds/ : /2 to 15 s/);
  }
  assert.throws(() => wreq({}, 16), /2 to 15 s/); assert.throws(() => wreq({}, 4.5), /whole number/);
  assert.equal(W.successorSecondsProblem(7), ''); assert.match(W.successorSecondsProblem(NaN), /2 to 15 s/);
});
test('estimate: input plus output are billed at the per-second price of the chosen resolution; labelled; never a free part', () => {
  const e = (o) => S.sendEstimate(wreq(o));
  assert.equal(e({}).lowUsd, 0.8); assert.equal(e({}).billedSeconds, 16);                        // 8 s in + 8 s out = 16 s at US$0.05
  assert.equal(e({ resolution: '720P' }).lowUsd, 1.6); assert.equal(e({ resolution: '1080P' }).lowUsd, 3.2);
  assert.equal(e({}).highUsd, e({}).lowUsd);
  for (const x of [e({}), e({ resolution: '1080P' })]) { assert.match(x.text, /estimate, not measured/); assert.match(x.text, /never been run/); assert.match(x.text, /no free part counted/); assert.equal(x.label, 'estimate, not measured'); }
  assert.match(e({}).text, /US\$0\.80 for 16 billed s at 480P \(8 s of clip in plus 8 s out, at US\$0\.05 a second\)/);
  assert.equal(W.successorEstimate({ seconds: 2, resolution: '480P' }).lowUsd, 0.2);
  assert.equal(W.successorEstimate({ seconds: 5, resolution: '480P', retakes: 1 }).lowUsd, 1);
  assert.equal(W.successorEstimate({ seconds: 5 }).lowUsd, 1);                                       // the old default (720P, no retakes) is unchanged
  assert.throws(() => W.successorEstimate({ seconds: 5, retakes: 21 }), /retakes/);
});
test('confirm text: names the model, the resolution, the estimate and that the route has never been run; it says each send is confirmed on its own', () => {
  const t = S.confirmSummary(wreq(), 0).lines.join('\n');
  assert.match(t, /wan3\.0-video, 480P, no depth or pose control, a test route that has never been run/); assert.ok(!/wan2\.1-vace-plus|wan2\.7/.test(t));
  assert.match(t, /Cost: US\$0\.80 for 16 billed s at 480P/); assert.match(t, /estimate, not measured/); assert.match(t, /Every send needs its own estimate/); assert.match(t, /did not fail: 0\./); // updated: was "send 1 of 2"
  assert.match(S.confirmSummary(wreq({ clipLink: OSS }), 1).lines.join('\n'), /temporary storage for 48 hours/);
});
test('gating: off by default; while the switch is off a send is refused with the reason and nothing can be built', () => {
  const s = shotOf(), pkg = buildJobPackage(s);   // a shot can only be given the entry while it is on, so build it first
  W.setSuccessorRuntime('off');
  assert.equal(W.getSuccessorRuntime(), 'off');
  assert.throws(() => setEngine(createShot({ id: 's2', cameraId: 'c2', cameraName: 'B', start: 0, end: 4 }), W.SUCCESSOR_ID), /switched off/);
  const p = S.sendProblems({ shot: s, clip, link: LINK, sendEngine: 'wan30' });
  assert.match(p.join(' '), /successor test entry is switched off.*Settings > Advanced/);
  assert.throws(() => S.buildSendRequest({ shot: s, pkg, clipLink: LINK, sendEngine: 'wan30' }), /switched off/);
  assert.throws(() => S.buildSendRequest({ shot: s, pkg: { shotId: 's1', engine: W.SUCCESSOR_ID }, clipLink: LINK, sendEngine: 'wan30' }), /switched off/);
  W.setSuccessorRuntime('on');
  assert.deepEqual(S.sendProblems({ shot: s, clip, link: LINK, sendEngine: 'wan30' }), []);
  W.setSuccessorRuntime('nonsense'); assert.match(S.sendProblems({ shot: s, clip, link: LINK, sendEngine: 'wan30' }).join(' '), /switched off/);   // anything but on is off
});
test('the route belongs to the successor shot engine only; the other two routes still need the Alibaba vace shot engine', () => {
  const vace = transition(createShot({ id: 's1', cameraId: 'c1', cameraName: 'Wide', start: 0, end: 4, engine: S.SEND_ENGINE }), 'make_draft');
  assert.match(S.sendProblems({ shot: vace, clip, link: LINK, sendEngine: 'wan30' }).join(' '), /needs the successor test entry/);
  assert.throws(() => S.buildSendRequest({ shot: vace, pkg: buildJobPackage(vace), clipLink: LINK, sendEngine: 'wan30' }), /successor test entry/);
  const w = shotOf(4);
  assert.match(S.sendProblems({ shot: w, clip, link: LINK, sendEngine: 'videoedit' }).join(' '), /one engine only/);
  assert.match(S.sendProblems({ shot: w, clip, link: LINK }).join(' '), /one engine only/);
  assert.deepEqual(S.sendProblems({ shot: vace, clip, link: LINK }), []);
  assert.throws(() => S.buildSendRequest({ shot: w, pkg: buildJobPackage(vace), clipLink: LINK, sendEngine: 'wan30' }), /does not match/);
});
test('draft first, a link, and a clip file still apply', () => {
  const fresh = setEngine(createShot({ id: 's1', cameraId: 'c1', cameraName: 'Wide', start: 0, end: 4 }), W.SUCCESSOR_ID);
  assert.match(S.sendProblems({ shot: fresh, clip, link: LINK, sendEngine: 'wan30' }).join(' '), /Make a draft first/);
  const s = shotOf(4);
  assert.match(S.sendProblems({ shot: s, clip: null, link: LINK, sendEngine: 'wan30' }).join(' '), /Choose the clip file/);
  assert.match(S.sendProblems({ shot: s, clip, link: '', sendEngine: 'wan30' }).join(' '), /empty/);
  assert.deepEqual(S.sendProblems({ shot: s, clip, link: LINK, used: 2, sendEngine: 'wan30' }), []); // updated: no cap
  assert.match(S.sendProblems({ shot: s, clip: { ...clip, name: 'a.webm', type: 'video/webm' }, link: LINK, sendEngine: 'wan30' }).join(' '), /MP4 or MOV/);
  assert.deepEqual(S.sendProblems({ shot: s, clip: { name: 'a.mov', type: 'video/quicktime', bytes: 9 }, link: LINK, sendEngine: 'wan30' }), []);
});
test('confirm gate: changing the resolution or the route drops the confirmation, and only the reviewed request can be sent', () => {
  const g = S.createGate(), r = wreq(); g.stage(r); g.confirm();
  assert.doesNotThrow(() => g.beginSend(r));
  const g2 = S.createGate(); g2.stage(r); g2.confirm(); g2.stage(wreq({ resolution: '720P' }));
  assert.throws(() => g2.beginSend(wreq({ resolution: '720P' })), /Confirm the send first/);
  const g3 = S.createGate(); g3.stage(r); g3.confirm(); assert.throws(() => g3.beginSend(wreq({ resolution: '1080P' })), /not the request you reviewed/);
});
test('stage call: ?engine=wan30, mp4 only (the router stages MP4 or WebM and the engine needs an .mp4 or .mov link); older calls unchanged', () => {
  const blob = { type: 'video/mp4', size: 100 };
  assert.deepEqual(U.buildStageCall({ blob, engine: 'wan30' }), { path: '/v1/qwen/stage?engine=wan30', init: { method: 'POST', body: blob, headers: { 'Content-Type': 'video/mp4' } } });
  assert.equal(U.buildStageCall({ blob }).path, '/v1/qwen/stage'); assert.equal(U.buildStageCall({ blob, engine: 'videoedit' }).path, '/v1/qwen/stage?engine=videoedit');
  assert.match(U.checkStage({ type: 'video/webm', bytes: 5 }, 'wan30'), /MP4 file/); assert.equal(U.checkStage({ type: 'video/webm', bytes: 5 }), '');
  assert.match(U.checkStage({ type: 'video/mp4', bytes: U.MAX_STAGE_BYTES + 1 }, 'wan30'), /at most 20 MB/);
  assert.throws(() => U.buildStageCall({ blob, engine: 'nope' }), /unknown send engine/);
});
test('honest wording: never run stays true, "sending is not built" is gone, needs and missing say what is real', () => {
  const e = W.SUCCESSOR_ENGINE;
  assert.equal(e.neverRun, true); assert.match(e.name, /never run/); assert.match(e.uiNote, /never run/); assert.match(e.uiNote, /Send to engine is built for it/);
  assert.doesNotMatch(e.uiNote + W.SUCCESSOR_WARNING + W.successorMissing('on').join(' '), /not built/i);
  assert.match(W.successorMissing('on').join(' '), /never been run/); assert.match(W.successorMissing('off').join(' '), /switched off/);
  assert.ok(e.needs.some((n) => /wan30 engine/.test(n)) && !e.needs.some((n) => /does not exist yet/.test(n)));
  const code = read('src/successor.mjs'); assert.match(code, /NEVER BEEN RUN/); assert.ok(!/Sending for this route is not built/.test(code));
  const pkg = buildJobPackage(shotOf(4)); assert.equal(pkg.sent, false); assert.equal(pkg.send.enabled, false);   // Make draft still never sends
});
test('the editor only calls the router through the bridge: no new host, no URL or secret in the new code', () => {
  for (const f of ['src/successor.mjs', 'src/filmsend.mjs', 'src/filmsend-alibaba.mjs', 'src/clipupload.mjs', 'src/videoedit.mjs']) {
    const t = read(f).split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    assert.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|process\.env|localStorage/.test(t), f);
  }
  assert.equal(A.START_PATH, '/v1/qwen/repaint'); assert.equal(A.pollPath('task-fake0001'), '/v1/qwen/video/task-fake0001');
  assert.equal(U.STAGE_PATH, '/v1/qwen/stage');
  assert.equal(read('site/editor/src/videoedit.mjs'), read('src/videoedit.mjs')); assert.equal(read('site/editor/src/successor.mjs'), read('src/successor.mjs')); assert.equal(read('site/editor/src/filmsend.mjs'), read('src/filmsend.mjs'));
});
