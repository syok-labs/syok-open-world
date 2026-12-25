// Film send, second route wan2.7-videoedit (src/videoedit.mjs + the engine switch in filmsend.mjs, filmsend-alibaba.mjs, clipupload.mjs).
// Pure, no network. The default route 'vace' must be byte-for-byte what it was: those tests live in filmsend.test.mjs and are untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createShot, transition, buildJobPackage } from '../src/film.mjs';
import * as S from '../src/filmsend.mjs';
import * as A from '../src/filmsend-alibaba.mjs';
import * as V from '../src/videoedit.mjs';
import * as U from '../src/clipupload.mjs';
import { runShotChecks, blockers } from '../src/shotchecks.mjs';
import { createStore } from '../src/editor/store.mjs';
import { createWorld } from '../src/world.mjs';
import { shotsFromWorld } from '../src/film.mjs';

const LINK = 'https://files.example.com/m/abc123.mp4';
const drafted = (o = {}) => { let s = createShot({ id: 's1', cameraId: 'c1', cameraName: 'Wide', start: 0, end: 8, engine: S.SEND_ENGINE, ...o }); return transition(s, 'make_draft'); };
const vreq = (o = {}, so = {}) => { const s = drafted(so); return S.buildSendRequest({ shot: s, pkg: buildJobPackage(s), clipLink: LINK, sendEngine: 'videoedit', ...o }); };

test('constants: default route stays vace; videoedit is 2 to 10 s, 720P or 1080P, US$0.10 and 0.15 per second', () => {
  assert.equal(V.DEFAULT_SEND_ENGINE, 'vace'); assert.deepEqual([...V.SEND_ENGINES], ['vace', 'videoedit', 'wan30']);   // updated: the third route wan30 (successor test entry) was added; vace stays the default
  assert.equal(V.VIDEOEDIT.model, 'wan2.7-videoedit'); assert.equal(V.VIDEOEDIT.minSeconds, 2); assert.equal(V.VIDEOEDIT.maxSeconds, 10);
  assert.deepEqual([...V.VIDEOEDIT.resolutions], ['720P', '1080P']); assert.deepEqual({ ...V.VIDEOEDIT.usdPerSecond }, { '720P': 0.10, '1080P': 0.15 });
  assert.equal(S.MAX_CLIP_SECONDS, 5);   // the vace cap is untouched
  assert.equal(V.maxSecondsFor('vace'), 5); assert.equal(V.maxSecondsFor('videoedit'), 10);
  assert.throws(() => V.maxSecondsFor('other'), /unknown send engine/);
});
test('control picker: usable for vace, greyed out with a one-line reason for videoedit', () => {
  assert.equal(V.controlDisabledReason('vace'), '');
  const r = V.controlDisabledReason('videoedit'); assert.match(r, /no depth, pose or strength control/); assert.ok(!r.includes('\n'));
  assert.deepEqual([...S.CONTROLS], ['depth', 'posebodyface', 'posebody', 'scribble']);
});
test('sendProblems: videoedit takes 2 to 10 s and mp4 or mov; vace still refuses over 5 s', () => {
  const clip = { name: 'a.mov', type: 'video/quicktime', bytes: 1000 };
  assert.deepEqual(S.sendProblems({ shot: drafted(), clip, link: LINK, sendEngine: 'videoedit' }), []);
  assert.match(S.sendProblems({ shot: drafted(), clip, link: LINK })[0] ?? '', /5 s or less/);   // default route: 8 s refused AND .mov refused
  assert.ok(S.sendProblems({ shot: drafted(), clip, link: LINK }).some((x) => /MP4 file/.test(x)));
  assert.match(S.sendProblems({ shot: drafted({ end: 11 }), clip, link: LINK, sendEngine: 'videoedit' }).join(' '), /2 to 10 s/);
  assert.match(S.sendProblems({ shot: drafted({ end: 1 }), clip, link: LINK, sendEngine: 'videoedit' }).join(' '), /2 to 10 s/);
  assert.deepEqual(S.sendProblems({ shot: drafted({ end: 10 }), clip: { ...clip, name: 'a.mp4', type: 'video/mp4' }, link: LINK, sendEngine: 'videoedit' }), []);
  assert.match(S.sendProblems({ shot: drafted(), clip: { name: 'a.webm', type: 'video/webm', bytes: 5 }, link: LINK, sendEngine: 'videoedit' }).join(' '), /MP4 or MOV/);
  assert.match(S.sendProblems({ shot: drafted(), clip: { name: 'a.mp4', type: 'video/mp4', bytes: S.MAX_CLIP_BYTES + 1 }, link: LINK, sendEngine: 'videoedit' }).join(' '), /50 MB/);
});
test('buildSendRequest: videoedit has the send engine and resolution and NO control, strength or reference picture', () => {
  const r = vreq({ resolution: '1080P', strength: 0.5, control: 'posebody', refImageUrl: 'https://files.example.com/l.png' });
  assert.deepEqual(r, { engine: S.SEND_ENGINE, sendEngine: 'videoedit', shotId: 's1', take: 1, videoUrl: LINK, prompt: buildJobPackage(drafted()).prompt, seconds: 8, resolution: '1080P' });
  assert.ok(!('control' in r) && !('strength' in r) && !('refImageUrl' in r));
  assert.equal(vreq().resolution, '720P');
  assert.throws(() => vreq({ resolution: '480P' }), /720P or 1080P/);
  assert.throws(() => S.buildSendRequest({ shot: drafted(), pkg: buildJobPackage(drafted()), clipLink: LINK, sendEngine: 'nope' }), /unknown send engine/);
});
test('buildSendRequest: vace is unchanged, and now also checks the control value', () => {
  const s = drafted({ end: 4 }), pkg = buildJobPackage(s);
  const r = S.buildSendRequest({ shot: s, pkg, clipLink: LINK });
  assert.deepEqual(r, { engine: S.SEND_ENGINE, shotId: 's1', take: 1, videoUrl: LINK, prompt: pkg.prompt, control: 'depth', strength: 1, seconds: 4 });
  assert.equal(S.buildSendRequest({ shot: s, pkg, clipLink: LINK, control: 'scribble' }).control, 'scribble');
  assert.throws(() => S.buildSendRequest({ shot: s, pkg, clipLink: LINK, control: 'wild' }), /control must be/);
  assert.throws(() => S.buildSendRequest({ shot: drafted(), pkg: buildJobPackage(drafted()), clipLink: LINK }), /5 s or less/);   // 8 s on vace is still refused
});
/* updated: Alibaba bills the clip sent in as well as the video that comes out, so every videoedit estimate is twice what it was. */
test('estimate: US$0.10 per second at 720P, US$0.15 at 1080P, labelled, with the $ per second note in the confirm text', () => {
  const a = S.sendEstimate(vreq({ resolution: '720P' })), b = S.sendEstimate(vreq({ resolution: '1080P' }));
  assert.equal(a.lowUsd, 1.6); assert.equal(a.highUsd, 1.6); assert.equal(b.lowUsd, 2.4);
  for (const e of [a, b]) { assert.match(e.text, /estimate, not measured/); assert.match(e.text, /US\$0\.10 per second at 720P and US\$0\.15 per second at 1080P/); }
  assert.match(a.text, /US\$1\.60 for 16 billed s at 720P \(8 s of clip in plus 8 s out\)/); assert.match(b.text, /US\$2\.40 for 16 billed s at 1080P/);
  assert.equal(V.videoeditEstimate({ seconds: 10, resolution: '1080P', retakes: 1 }).lowUsd, 6);
  assert.throws(() => V.videoeditEstimate({ seconds: 11 }), /2 to 10 s/); assert.throws(() => V.videoeditEstimate({ seconds: 4, resolution: 'x' }), /resolution/);
  const text = S.confirmSummary(vreq(), 0).lines.join('\n');
  assert.match(text, /wan2\.7-videoedit, 720P, no depth or pose control/); assert.ok(!/wan2\.1-vace-plus/.test(text)); assert.match(text, /US\$0\.10 per second/);
  assert.equal(S.sendEstimate({ ...vreq(), sendEngine: undefined, seconds: 5, control: 'depth', strength: 1 }, 0).lowUsd, 0.5);   // vace estimate path unchanged
});
test('gate: changing the route, resolution or length drops the confirmation', () => {
  const g = S.createGate(), r = vreq(); g.stage(r); g.confirm();
  g.stage({ ...r, resolution: '1080P' }); assert.equal(g.state().confirmed, false);
  g.confirm(); assert.throws(() => g.beginSend(r), /not the request you reviewed/);
});
test('adapter: videoedit body has engine, resolution and seconds and no control or strength; vace body is unchanged', () => {
  const c = A.buildStartCall(vreq({ resolution: '1080P' }));
  assert.equal(c.path, '/v1/qwen/repaint'); assert.equal(c.init.method, 'POST');
  assert.deepEqual(JSON.parse(c.init.body), { engine: 'videoedit', videoUrl: LINK, prompt: buildJobPackage(drafted()).prompt, resolution: '1080P', seconds: 8 });
  assert.ok(!/control|strength/.test(c.init.body));
  assert.deepEqual(Object.keys(JSON.parse(A.buildStartCall({ videoUrl: LINK, prompt: 'p', control: 'depth', strength: 1 }).init.body)), ['videoUrl', 'prompt', 'control', 'strength']);   // no engine field on the default route
});
test('stage: videoedit adds ?engine=videoedit and accepts mp4 or mov only; the default call is unchanged', () => {
  const mp4 = { size: 100, type: 'video/mp4' }, mov = { size: 100, type: 'video/quicktime' }, webm = { size: 100, type: 'video/webm' };
  assert.deepEqual(U.buildStageCall({ blob: mp4 }).path, '/v1/qwen/stage');
  assert.equal(U.buildStageCall({ blob: mp4, engine: 'vace' }).path, '/v1/qwen/stage');
  assert.equal(U.buildStageCall({ blob: mp4, engine: 'videoedit' }).path, '/v1/qwen/stage?engine=videoedit');
  assert.equal(U.buildStageCall({ blob: mov, engine: 'videoedit' }).init.headers['Content-Type'], 'video/quicktime');
  assert.throws(() => U.buildStageCall({ blob: mov }), /MP4 or WebM/);
  assert.throws(() => U.buildStageCall({ blob: webm, engine: 'videoedit' }), /MP4 or MOV/);
  assert.equal(U.buildStageCall({ blob: webm }).path, '/v1/qwen/stage');
  assert.throws(() => U.buildStageCall({ blob: mp4, engine: 'x' }), /unknown send engine/);
  assert.equal(U.checkStage({ type: 'video/quicktime', bytes: 10 }, 'videoedit'), '');
  assert.match(U.checkStage({ type: 'video/mp4', bytes: U.MAX_STAGE_BYTES + 1 }, 'videoedit'), /at most 20 MB/);
});
test('Check this shot: an 8 s shot is blocked at the Alibaba 5 s cap, and passes when the page passes the videoedit 10 s cap', () => {
  const kf = (t) => ({ t, position: [0, 1.6, 8], target: [0, 1, 0], focalLength: 35 });
  const st = createStore(createWorld('T'));
  st.apply([{ op: 'add_camera', id: 'cam-a', name: 'Camera A', focalLength: 35, keyframes: [kf(0), kf(8)] }, { op: 'set_cut_list', cuts: [{ camera: 'cam-a', start: 0, end: 8 }], duration: 8, fps: 24 }]);
  const w = st.getWorld(), shot = shotsFromWorld(w)[0], len = (r) => r.find((x) => x.rule === 'shot_length');
  const plain = runShotChecks({ world: w, shot, engine: S.SEND_ENGINE });
  assert.equal(len(plain).ok, false); assert.equal(len(plain).severity, 'block');
  const ve = runShotChecks({ world: w, shot, engine: S.SEND_ENGINE, maxClipSeconds: V.VIDEOEDIT.maxSeconds, engineName: V.VIDEOEDIT.model });
  assert.equal(len(ve).ok, true); assert.match(len(ve).message, /up to 10 s/);
  const long = runShotChecks({ world: w, shot: { ...shot, end: 11 }, engine: S.SEND_ENGINE, maxClipSeconds: 10, engineName: V.VIDEOEDIT.model });
  assert.match(len(long).message, /wan2\.7-videoedit takes clips of 10 s or less/);
  assert.ok(blockers(plain).length > 0);
});
test('no network, no key in the new module; it names no router path', () => {
  const code = readFileSync(new URL('../src/videoedit.mjs', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|document|window)\b|import\s*\(|\/v1\/|key|token|Bearer/i.test(code));
});

// ---- optional reference picture (the only extra field the router's videoedit route takes: refImageUrl -> reference_image) ----
const REF = 'https://files.example.com/p/look.png';
test('videoeditRefProblem: blank is fine, a public https picture is fine, everything else gets one plain sentence', () => {
  for (const v of [undefined, null, '', '   ']) assert.equal(V.videoeditRefProblem(v), '');
  for (const v of [REF, ' https://cdn.example.org/a/b.JPG ', 'https://x.example.com/a.jpeg', 'https://x.example.com/a.webp?v=1']) assert.equal(V.videoeditRefProblem(v), '', v);
  for (const v of ['http://files.example.com/a.png', 'https://localhost/a.png', 'https://10.0.0.1/a.png', 'https://user:pw@files.example.com/a.png', 'https://files.example.com/a.gif', 'https://files.example.com/a.mp4', 'https://files.example.com/a b.png', 'oss://b/a.png', 'ftp://x.example.com/a.png', 'https://[::1]/a.png', 'https://nodot/a.png', 'https://' + 'a'.repeat(2000) + '.example.com/a.png']) { const m = V.videoeditRefProblem(v); assert.ok(m && !m.includes('\n'), v); }
  assert.match(V.videoeditRefProblem(5), /must be text/);
});
test('videoedit request (argument videoeditRef; the plain refImageUrl is still ignored, see above): no ref keeps today\'s keys exactly; a good ref adds only refImageUrl; a bad ref is refused; vace is untouched', () => {
  const base = ['engine', 'prompt', 'resolution', 'sendEngine', 'seconds', 'shotId', 'take', 'videoUrl'].sort();
  for (const r of [undefined, '', '  ']) assert.deepEqual(Object.keys(vreq({ videoeditRef: r })).sort(), base);
  assert.deepEqual(vreq({ videoeditRef: undefined }), vreq());
  const r = vreq({ videoeditRef: ` ${REF} ` }); assert.equal(r.refImageUrl, REF); assert.deepEqual(Object.keys(r).sort(), [...base, 'refImageUrl'].sort());
  assert.throws(() => vreq({ videoeditRef: 'https://files.example.com/a.gif' }), /\.png, \.jpg or \.webp/);
  assert.throws(() => vreq({ videoeditRef: 'http://files.example.com/a.png' }), /public https link/);
  assert.ok(!('negativePrompt' in r) && !('seed' in r));   // the router's repaint route does not accept these, so the page never sends them
});
test('start call: videoedit body carries refImageUrl only when set, never control or strength; confirm text names the picture', () => {
  const body = (req) => JSON.parse(A.buildStartCall(req).init.body);
  assert.deepEqual(Object.keys(body(vreq())).sort(), ['engine', 'prompt', 'resolution', 'seconds', 'videoUrl']);
  const b = body(vreq({ videoeditRef: REF })); assert.equal(b.refImageUrl, REF); assert.deepEqual(Object.keys(b).sort(), ['engine', 'prompt', 'refImageUrl', 'resolution', 'seconds', 'videoUrl']);
  assert.ok(!('control' in b) && !('strength' in b));
  assert.ok(S.confirmSummary(vreq({ videoeditRef: REF })).lines.some((l) => l.includes(REF)));
  assert.ok(!S.confirmSummary(vreq()).lines.some((l) => /Reference picture/.test(l)));
});

test('videoedit refuses a fractional length with a plain sentence that says how to fix it; whole numbers pass and the body is unchanged', () => {
  for (const s of [2.5, 4.5, 9.999, 3.0001]) {
    const m = V.videoeditSecondsProblem(s);
    assert.match(m, /whole number of seconds/); assert.match(m, /Change the shot length/); assert.ok(m.includes(`${s} s`)); assert.ok(!m.includes('\n'));
  }
  assert.match(V.videoeditSecondsProblem(4.5), /for example 5 s/);
  for (const s of [2, 3, 4, 4.0, 10]) assert.equal(V.videoeditSecondsProblem(s), '');
  assert.match(V.videoeditSecondsProblem(1.5), /2 to 10 s/);   // out of range is still the range sentence
  assert.match(V.videoeditSecondsProblem(10.5), /2 to 10 s/);
  const clip = { name: 'a.mp4', type: 'video/mp4', bytes: 1000 };
  assert.match(S.sendProblems({ shot: drafted({ end: 4.5 }), clip, link: LINK, sendEngine: 'videoedit' }).join(' '), /whole number of seconds/);
  assert.throws(() => vreq({}, { end: 4.5 }), /whole number of seconds/);
  assert.throws(() => V.videoeditEstimate({ seconds: 4.5 }), /whole number of seconds/);
  assert.deepEqual(vreq({}, { end: 4 }), { engine: S.SEND_ENGINE, sendEngine: 'videoedit', shotId: 's1', take: 1, videoUrl: LINK, prompt: buildJobPackage(drafted({ end: 4 })).prompt, seconds: 4, resolution: '720P' });
  assert.deepEqual(S.sendProblems({ shot: drafted({ end: 4 }), clip, link: LINK, sendEngine: 'videoedit' }), []);
  // the default route is untouched: vace still takes a fractional length up to 5 s
  assert.deepEqual(S.sendProblems({ shot: drafted({ end: 4.5 }), clip, link: LINK }), []);
});
