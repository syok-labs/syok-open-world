// Film send (src/filmsend.mjs + src/filmsend-alibaba.mjs): request, validation, estimate, confirm gate, poll state machine. Pure, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createShot, transition, buildJobPackage, ESTIMATE_LABEL } from '../src/film.mjs';
import * as S from '../src/filmsend.mjs';
import * as A from '../src/filmsend-alibaba.mjs';

const LINK = 'https://files.example.com/m/abc123.mp4';
const CLIP = { name: 'Whitebox clip.mp4', type: 'video/mp4', bytes: 3 * 1048576 };
const drafted = (o = {}) => { let s = createShot({ id: 's1', cameraId: 'c1', cameraName: 'Wide', start: 0, end: 4, engine: S.SEND_ENGINE, ...o }); s = transition(s, 'make_draft'); return s; };
const req = (o = {}) => { const s = drafted(); return S.buildSendRequest({ shot: s, pkg: buildJobPackage(s), clipLink: LINK, ...o }); };

test('limits are the plan\'s: 5 s and 50 MB; every send is confirmed on its own, with no fixed count', () => {
  assert.equal(S.MAX_CLIP_SECONDS, 5); assert.equal(S.MAX_CLIP_BYTES, 50 * 1048576);
  // updated: the silent "2 sends per tab" cap was replaced by the confirm-each-send rule (owner plan item 1)
  assert.equal(S.MAX_SENDS_PER_SESSION, undefined);
  assert.equal(S.SEND_RULE, 'Every send needs its own estimate, your tick and a second press of Make it real. Nothing is ever sent twice by itself.');
  assert.deepEqual(S.TASK_STATES, ['queued', 'running', 'done', 'failed', 'cancelled']);
});
test('checkLink: only a public https .mp4 link is accepted', () => {
  assert.equal(S.checkLink(LINK), '');
  assert.equal(S.checkLink('https://Files.Example.com/M/Clip.MP4'), '');
  for (const bad of ['', '   ', 'http://files.example.com/a.mp4', 'ftp://x.com/a.mp4', 'https://localhost/a.mp4', 'https://127.0.0.1/a.mp4', 'https://[::1]/a.mp4', 'https://intranet/a.mp4', 'https://a.local/a.mp4', 'https://u:p@files.example.com/a.mp4', 'https://files.example.com/a.png', 'https://files.example.com/a b.mp4', 'https://' + 'a'.repeat(2000) + '.com/a.mp4', 5, null]) assert.notEqual(S.checkLink(bad), '', String(bad));
  assert.match(S.checkLink('https://files.example.com/a.png'), /\.mp4/);
});
test('checkClip: MP4 only, not empty, at most 50 MB', () => {
  assert.equal(S.checkClip(CLIP), '');
  assert.equal(S.checkClip({ name: 'a.mp4', type: '', bytes: 10 }), '');
  assert.equal(S.checkClip({ name: 'a.mp4', type: 'video/mp4', bytes: S.MAX_CLIP_BYTES }), '');
  assert.match(S.checkClip({ name: 'a.mp4', type: 'video/mp4', bytes: S.MAX_CLIP_BYTES + 1 }), /50 MB/);
  assert.match(S.checkClip({ name: 'a.mov', type: 'video/quicktime', bytes: 10 }), /MP4/);
  assert.match(S.checkClip({ name: 'a.mp4', type: 'video/webm', bytes: 10 }), /MP4/);
  assert.match(S.checkClip({ name: 'a.mp4', type: 'video/mp4', bytes: 0 }), /empty/);
  assert.match(S.checkClip(null), /Choose the clip file/);
});
test('sendProblems: each rule, in plain words, and nothing when all is well', () => {
  const s = drafted();
  assert.deepEqual(S.sendProblems({ shot: s, clip: CLIP, link: LINK }), []);
  assert.match(S.sendProblems({ shot: { ...s, engine: 'hosted-own-key' }, clip: CLIP, link: LINK })[0], /one engine only/);
  const fresh = { ...createShot({ id: 's2', cameraId: 'c', start: 0, end: 4, engine: S.SEND_ENGINE }) };
  assert.match(S.sendProblems({ shot: fresh, clip: CLIP, link: LINK })[0], /Make a draft first/);
  const long = drafted({ end: 6 }); assert.match(S.sendProblems({ shot: long, clip: CLIP, link: LINK }).join(' '), /5 s or less/);
  assert.match(S.sendProblems({ shot: s, clip: null, link: LINK })[0], /Choose the clip/);
  assert.match(S.sendProblems({ shot: s, clip: CLIP, link: '' })[0], /empty/);
  for (const used of [1, 2, 20]) assert.deepEqual(S.sendProblems({ shot: s, clip: CLIP, link: LINK, used }), []); // updated: no cap on the number of sends
  assert.deepEqual(S.sendProblems({}), ['There is no shot selected.']);
  assert.ok(S.sendProblems({ shot: { ...s, status: 'approved' }, clip: CLIP, link: LINK }).some((x) => /Make a draft/.test(x)));
});
test('buildSendRequest: built from the draft package, no key or token anywhere in it', () => {
  const s = drafted(), r = S.buildSendRequest({ shot: s, pkg: buildJobPackage(s), clipLink: ` ${LINK} ` });
  assert.deepEqual(r, { engine: S.SEND_ENGINE, shotId: 's1', take: 1, videoUrl: LINK, prompt: buildJobPackage(s).prompt, control: 'depth', strength: 1, seconds: 4 });
  assert.ok(!/key|token|secret|bearer/i.test(JSON.stringify(Object.keys(r))));
  assert.equal(S.buildSendRequest({ shot: s, pkg: buildJobPackage(s), clipLink: LINK, strength: 0.8, refImageUrl: 'https://files.example.com/look.png' }).refImageUrl, 'https://files.example.com/look.png');
});
test('buildSendRequest refuses bad input', () => {
  const s = drafted(), pkg = buildJobPackage(s);
  assert.throws(() => S.buildSendRequest({ shot: s, pkg, clipLink: 'http://x.com/a.mp4' }), /https/);
  assert.throws(() => S.buildSendRequest({ shot: s, pkg, clipLink: LINK, strength: 2 }), /strength/);
  assert.throws(() => S.buildSendRequest({ shot: s, pkg, clipLink: LINK, strength: NaN }), /strength/);
  assert.throws(() => S.buildSendRequest({ shot: s, pkg: { ...pkg, shotId: 'other' }, clipLink: LINK }), /does not match/);
  assert.throws(() => S.buildSendRequest({ shot: { ...s, prompt: 'x'.repeat(900) }, pkg: { ...pkg, prompt: 'x'.repeat(900) }, clipLink: LINK }), /800/);
  assert.throws(() => S.buildSendRequest({ shot: s, pkg, clipLink: LINK, refImageUrl: 'https://files.example.com/look.gif' }), /picture/);
  assert.throws(() => S.buildSendRequest({ shot: { ...s, engine: 'wan21-vace-modal' }, pkg, clipLink: LINK }), /one engine only/);
  assert.throws(() => S.buildSendRequest({}), /no shot/);
});
test('the estimate is labelled, and the confirm text always carries it, the link, the limit and the send number', () => {
  const r = req(), e = S.sendEstimate(r);
  assert.equal(e.label, ESTIMATE_LABEL); assert.match(e.text, /estimate, not measured/); assert.equal(e.lowUsd, 0); assert.equal(e.highUsd, 0);
  const longer = S.sendEstimate({ ...r, seconds: 5 }, 0); assert.equal(longer.lowUsd, 0.5);
  const c = S.confirmSummary(r, 1);
  const text = c.lines.join('\n');
  assert.match(text, /estimate, not measured/); assert.ok(text.includes(LINK)); assert.match(text, /your own Alibaba key/);
  assert.ok(c.lines.includes(`${S.SEND_RULE} Sends that started a job in this tab and did not fail: 1. A failed send is not counted.`)); // updated: was "send 2 of 2"

  assert.match(text, /anyone with it can see the clip/);
});
// updated: the two gate tests held the old cap (at most 2, "left", "Limit reached"). The confirm rule is checked as before; the count is now only shown.
test('gate: nothing is sent before confirm, only the exact reviewed request, and every send needs its own confirm', () => {
  const g = S.createGate(), r = req();
  assert.throws(() => g.beginSend(r), /not the request you reviewed/);
  assert.throws(() => g.confirm(), /Review the send first/);
  g.stage(r);
  assert.throws(() => g.beginSend(r), /Confirm the send first/);
  g.confirm(); assert.equal(g.state().confirmed, true);
  assert.throws(() => g.beginSend({ ...r, prompt: 'changed' }), /not the request you reviewed/);
  assert.deepEqual(g.beginSend(r), { n: 1 });
  assert.deepEqual(g.state(), { used: 0, staged: false, confirmed: false });   // nothing is counted until the engine took the job
  assert.throws(() => g.beginSend(r), /not the request you reviewed/);   // a confirmation is used up by its send
  g.stage(r); assert.throws(() => g.beginSend(r), /Confirm the send first/);
  for (let i = 0; i < 6; i++) { g.stage(r); g.confirm(); g.beginSend(r); g.started(); assert.throws(() => g.beginSend(r), /not the request you reviewed/); }
  assert.equal(g.state().used, 6);
});
test('gate: re-staging a different request drops the confirmation; unstage drops it too; a failed job is taken off the count', () => {
  const g = S.createGate(), r = req();
  g.stage(r); g.confirm(); g.stage(r); assert.equal(g.state().confirmed, true);
  g.stage({ ...r, strength: 0.8 }); assert.equal(g.state().confirmed, false);
  g.confirm(); g.unstage(); assert.deepEqual(g.state(), { used: 0, staged: false, confirmed: false });
  const h = S.createGate({ used: 2 }); assert.equal(h.state().used, 2);
  assert.equal(h.started(), 3); assert.equal(h.failed(), 2); assert.equal(h.failed(), 1); assert.equal(h.failed(), 0); assert.equal(h.failed(), 0);
  assert.throws(() => S.createGate({ used: -1 }), /bad gate/); assert.throws(() => S.createGate({ used: 1.5 }), /bad gate/);
});
test('adapter: the draft contract, in one file (path, body, answers in both spellings)', () => {
  const r = req(), c = A.buildStartCall({ ...r, refImageUrl: 'https://files.example.com/l.png' });
  assert.equal(c.path, '/v1/qwen/repaint'); assert.equal(c.init.method, 'POST'); assert.equal(c.init.headers, undefined);
  assert.deepEqual(JSON.parse(c.init.body), { videoUrl: LINK, prompt: r.prompt, control: 'depth', strength: 1, refImageUrl: 'https://files.example.com/l.png', seconds: 4 });
  assert.deepEqual(Object.keys(JSON.parse(A.buildStartCall({ videoUrl: LINK, prompt: 'p', control: 'depth', strength: 1 }).init.body)), ['videoUrl', 'prompt', 'control', 'strength']);
  assert.equal(A.parseStart({ taskId: 'task-1234abcd' }), 'task-1234abcd'); assert.equal(A.parseStart({ output: { task_id: 'task-1234abcd' } }), 'task-1234abcd');
  assert.throws(() => A.parseStart({ error: 'No Alibaba key saved.' }), /No Alibaba key/); assert.throws(() => A.parseStart({ taskId: '../etc' }), /task id/); assert.throws(() => A.parseStart(null), /task id/);
  assert.deepEqual(A.buildPollCall('task-1234abcd'), { path: '/v1/qwen/video/task-1234abcd', init: { method: 'GET' } });
  assert.throws(() => A.buildPollCall('a/b'), /bad task id/);
  assert.deepEqual(A.parsePoll({ state: 'working', videoUrl: null, error: null }), { state: 'running', videoUrl: null, error: null });
  assert.deepEqual(A.parsePoll({ output: { task_status: 'SUCCEEDED', video_url: LINK } }), { state: 'done', videoUrl: LINK, error: null });
  assert.equal(A.parsePoll({ output: { task_status: 'PENDING' } }).state, 'queued');
  assert.equal(A.parsePoll({ state: 'failed', error: 'x' }).error, 'x'); assert.equal(A.parsePoll({ output: { task_status: 'CANCELED' } }).state, 'cancelled');
  assert.throws(() => A.parsePoll({ state: 'weird' }), /does not know/);
});
test('the router path appears only in the adapter, and no module here can reach a network or storage', () => {
  const core = readFileSync(new URL('../src/filmsend.mjs', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.ok(!/\/v1\//.test(core));
  for (const f of ['filmsend.mjs', 'filmsend-alibaba.mjs']) assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|localStorage|sessionStorage|document|window)\b|import\s*\(/.test(readFileSync(new URL('../src/' + f, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '')), f);
});
test('poll machine: queued -> running -> done, then frozen (one result per take)', () => {
  let t = S.createTask({ shotId: 's1', take: 1, taskId: 'task-1234abcd', now: 0 });
  assert.equal(t.state, 'queued');
  t = S.applyPoll(t, { state: 'queued' }, 1000); assert.equal(t.state, 'queued'); assert.equal(t.polls, 1);
  t = S.applyPoll(t, { state: 'running' }, 2000); assert.equal(t.state, 'running');
  const done = S.applyPoll(t, { state: 'done', videoUrl: LINK }, 3000);
  assert.equal(done.state, 'done'); assert.equal(done.resultUrl, LINK); assert.ok(S.isTerminal(done));
  assert.equal(S.applyPoll(done, { state: 'failed', error: 'late' }, 4000), done);   // unchanged
  assert.equal(S.applyPoll(done, { state: 'done', videoUrl: 'https://other.example.com/b.mp4' }, 4000).resultUrl, LINK);
  let results = S.addResult({}, done);
  assert.deepEqual(results, { 's1#1': { url: LINK, taskId: 'task-1234abcd' } });
  assert.throws(() => S.addResult(results, done), /already has its result/);
  assert.deepEqual(Object.keys(S.addResult(results, { ...done, take: 2 })), ['s1#1', 's1#2']);
  assert.throws(() => S.addResult({}, t), /Only a finished job/);
});
test('poll machine: failed from the engine, done without a usable link, timeout, repeated poll errors, cancel', () => {
  const t0 = S.createTask({ shotId: 's1', take: 1, taskId: 'task-1234abcd', now: 0 });
  const f = S.applyPoll(t0, { state: 'failed', error: 'Free quota used up.' }, 10); assert.equal(f.state, 'failed'); assert.equal(f.error, 'Free quota used up.'); assert.equal(f.reason, 'engine');
  assert.equal(S.applyPoll(t0, { state: 'failed', error: null }, 10).error, 'Alibaba could not make this clip.');
  for (const videoUrl of [null, 'http://x.com/a.mp4', 'not a link']) { const x = S.applyPoll(t0, { state: 'done', videoUrl }, 10); assert.equal(x.state, 'failed'); assert.equal(x.reason, 'no_link'); assert.equal(x.resultUrl, null); }
  const to = S.applyPoll(t0, { state: 'running' }, S.POLL_TIMEOUT_MS + 1); assert.equal(to.state, 'failed'); assert.equal(to.reason, 'timeout'); assert.match(to.error, /may still be running/);
  assert.equal(S.applyPoll(t0, { state: 'running' }, S.POLL_TIMEOUT_MS).state, 'running');
  assert.equal(S.applyPoll(t0, { state: 'cancelled' }, 10).state, 'cancelled');
  let e = S.applyPollError(t0, 'offline', 5); e = S.applyPollError(e, 'offline', 6); assert.equal(e.state, 'queued'); assert.equal(e.errors, 2);
  e = S.applyPollError(e, 'offline', 7); assert.equal(e.state, 'failed'); assert.equal(e.reason, 'poll_errors');
  assert.equal(S.applyPoll(S.applyPollError(t0, 'x', 5), { state: 'running' }, 6).errors, 0);   // a good answer resets the count
  assert.equal(S.applyPollError(t0, 'x', S.POLL_TIMEOUT_MS + 1).reason, 'timeout');
  const c = S.cancelTask(t0); assert.equal(c.state, 'cancelled'); assert.equal(c.reason, 'user'); assert.equal(S.cancelTask(c), c);
  assert.equal(S.cancelTask(f), f);
  assert.equal(S.applyPoll(c, { state: 'done', videoUrl: LINK }, 20), c);
});

const OSS = 'oss://dashscope-instant/abc123/2026-12-23/0f8e7d6c/Whitebox_clip.mp4';
test('oss:// clip link: accepted for the clip only, with every other scheme and bad shape refused', () => {
  assert.equal(S.checkClipLink(OSS), '');
  assert.equal(S.checkClipLink(`  ${OSS}  `), '');
  assert.equal(S.checkClipLink('https://files.example.com/a.mp4'), '');
  for (const bad of ['', 'oss://', 'oss://bucket', 'oss://bucket/', 'oss://bucket/a b.mp4', 'oss://u:p@bucket/a.mp4', 'oss://bucket/../a.mp4', 'oss://bucket/a.mp4?x=1', 'oss://bucket/a#b', 'oss://' + 'a'.repeat(2000) + '/x', 'http://files.example.com/a.mp4', 'ftp://x.com/a.mp4', 'file:///etc/passwd', 's3://bucket/a.mp4', 'data:video/mp4;base64,AAAA', 'javascript:alert(1)', 'ossx://bucket/a.mp4', 5, null]) assert.notEqual(S.checkClipLink(bad), '', String(bad));
  assert.match(S.checkClipLink('oss://bucket'), /oss:\/\//);
});
test('oss:// is NOT accepted anywhere else: checkLink, the reference picture and the finished-clip link stay https only', () => {
  assert.notEqual(S.checkLink(OSS), '');
  const s = drafted(), pkg = buildJobPackage(s);
  assert.throws(() => S.buildSendRequest({ shot: s, pkg, clipLink: LINK, refImageUrl: 'oss://bucket/look.png' }), /https/);
  const t = S.applyPoll(S.createTask({ shotId: 's1', take: 1, taskId: 'task-12345678', now: 0 }), { state: 'done', videoUrl: OSS }, 1);
  assert.equal(t.state, 'failed'); assert.equal(t.reason, 'no_link');
});
test('sendProblems and buildSendRequest accept an oss:// clip link and keep every other rule', () => {
  const s = drafted();
  assert.deepEqual(S.sendProblems({ shot: s, clip: CLIP, link: OSS }), []);
  assert.deepEqual(S.sendProblems({ shot: s, clip: CLIP, link: OSS, used: 2 }), []); // updated: no cap
  assert.match(S.sendProblems({ shot: { ...s, status: 'approved' }, clip: CLIP, link: OSS }).join(' '), /Make a draft/);
  assert.match(S.sendProblems({ shot: s, clip: CLIP, link: 's3://b/a.mp4' })[0], /https/);
  const r = S.buildSendRequest({ shot: s, pkg: buildJobPackage(s), clipLink: ` ${OSS} ` });
  assert.equal(r.videoUrl, OSS);
});
test('confirm text for oss:// says Alibaba temporary storage, 48 hours, your own key, and never "anyone with it"; https keeps its warning', () => {
  const s = drafted(), r = S.buildSendRequest({ shot: s, pkg: buildJobPackage(s), clipLink: OSS });
  const text = S.confirmSummary(r, 0).lines.join('\n');
  assert.match(text, /Alibaba's temporary storage for 48 hours under your own Alibaba key/);
  assert.ok(text.includes(OSS)); assert.ok(!/anyone with it/.test(text));
  assert.match(text, /estimate, not measured/); assert.ok(text.includes(S.SEND_RULE)); assert.match(text, /did not fail: 0\./); // updated: was "send 1 of 2"
  assert.match(S.confirmSummary(req(), 0).lines.join('\n'), /anyone with it can see the clip/);
});

// updated: there is no send limit any more, so there is no limit message; what stays is that no wording claims a reload resets anything.
test('later fixes: no send limit message is left, and the confirm text does not claim a reload resets anything', () => {
  const s = drafted();
  assert.deepEqual(S.sendProblems({ shot: s, clip: CLIP, link: LINK, used: 2 }), []);
  assert.ok(!/Limit reached|Reload/i.test(S.confirmSummary(req(), 2).lines.join('\n')));
});

test('estimate wording: plain sentences for a beginner are pinned, and no number or rule moved', () => {
  assert.equal(S.ESTIMATE_EXPLAIN, 'This is an estimate, not a price. The provider measures the real usage and charges for that. Nothing is spent until you confirm and press Make it real again.');
  assert.equal(S.ESTIMATE_EXPLAIN_CONFIRM, 'This is an estimate, not a price. Alibaba measures the real usage and charges your own Alibaba account for that. Nothing is spent until you tick the box and press Make it real again.');
  const r = req(), e = S.sendEstimate(r);
  assert.equal(e.lowUsd, 0); assert.equal(e.highUsd, 0); assert.equal(S.sendEstimate({ ...r, seconds: 5 }, 0).lowUsd, 0.5);   // numbers as before
  assert.ok(S.confirmSummary(r, 0).lines.includes(S.ESTIMATE_EXPLAIN_CONFIRM));
  assert.ok(S.confirmSummary(r, 0).lines.some((l) => l.startsWith('Cost: ') && l.includes('estimate, not measured')));
  const ve = S.confirmSummary({ ...req({ sendEngine: S.SEND_ENGINE_VIDEOEDIT }) }, 0).lines;
  assert.ok(ve.includes(S.ESTIMATE_EXPLAIN_CONFIRM));
});
test('stop waiting wording: the job id is shown, and the page never claims the job was cancelled', () => {
  assert.equal(S.STOP_WARNING, 'Stop waiting only stops this page from asking. It does not cancel the job: the provider may still finish the clip and charge for it.');
  assert.equal(S.STOPPED_NOTE, 'This page stopped asking. The job was NOT cancelled: the provider may still finish the clip and charge for it.');
  const t0 = S.createTask({ shotId: 's1', take: 1, taskId: 'task-abc12345', now: 0 });
  const run = S.taskLine({ ...t0, state: 'running' });
  assert.equal(run, `Take 1: running. ${S.STOP_WARNING} Job id: task-abc12345. ${S.JOB_ID_NOTE}`);
  const stopped = S.taskLine(S.cancelTask(t0));
  assert.equal(stopped, `Take 1: cancelled. ${S.STOPPED_NOTE} Job id: task-abc12345. ${S.JOB_ID_NOTE}`);
  assert.ok(!/cancelled the job|job was cancelled|job is cancelled/i.test(stopped));
  const failed = S.taskLine({ ...t0, state: 'failed', error: 'Free quota used up.' });
  assert.match(failed, /^Take 1: failed\. Free quota used up\. Job id: task-abc12345\./); assert.ok(!failed.includes('Stop waiting'));
  assert.ok(!S.taskLine({ ...t0, state: 'done' }).includes('Stop waiting'));
  assert.equal(S.taskLine(null), '');
  assert.ok(!/\.\./.test(run + stopped + failed), 'no doubled full stops');
  // Stopping builds no call: the adapter has no cancel route at all, so the page cannot cancel at the provider.
  assert.deepEqual(Object.keys(A).filter((k) => /cancel|stop|delete/i.test(k)), []);
});
