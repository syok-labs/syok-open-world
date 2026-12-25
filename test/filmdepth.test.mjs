// The Film step's depth-guided repaint engines (their rules, prices and router calls), and the record a paid job leaves behind.
// Everything is pure: fake answers, no network, no engine was run. The cases come from pull request #126, which this work replaces.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as D from '../src/filmsend-depth.mjs';
import * as J from '../src/filmjob.mjs';
import * as S from '../src/filmsend.mjs';
import { createShot, transition, buildJobPackage, ENGINE_IDS } from '../src/film.mjs';
import { ADAPTERS, adapterById, adapterFor, canEverSend } from '../src/engines.mjs';
import { addItem, createLibrary } from '../src/library.mjs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const clip = (o = {}) => ({ from: 'shot', type: 'video/mp4', bytes: 3e6, seconds: 5, width: 1280, height: 720, ...o });
const usd = (engine, resolution, c) => D.depthEstimate({ engine, resolution, clip: clip(c) }).usd;
const offered = D.DEPTH_ENGINES.map((e) => ({ id: e.router, connected: true }));
const shot = (engine = 'depth-ws-ltx2', o = {}) => transition(createShot({ id: 's1', cameraId: 'c1', cameraName: 'Wide', start: 0, end: 5, engine, ...o }), 'make_draft');
const ctx = (s = shot(), o = {}) => ({ shot: s, signedIn: true, offered, clip: clip(), fromShot: true, look: null, pkg: buildJobPackage(s), resolution: '480p', ...o });

test('the three depth-guided engines are in the registry and the engine list, and can be sent', () => {
  for (const e of D.DEPTH_ENGINES) {
    const a = adapterById(e.id);
    assert.equal(adapterFor(e.id), a); assert.equal(a.depth, true); assert.equal(canEverSend(e.id), true); assert.ok(ENGINE_IDS.includes(e.id), e.id);
    assert.equal(a.provider, e.provider); assert.equal(a.limits.maxSeconds, e.maxSeconds); assert.deepEqual(a.limits.accepts, { clip: true, depth: false, firstFrame: false, lastFrame: false, pictures: 1 });
  }
  assert.deepEqual(ADAPTERS.filter((a) => a.depth).map((a) => a.id), D.DEPTH_IDS);
});
test('which clips can be sent, in plain words', () => {
  const [ltx, , vace] = D.DEPTH_ENGINES;
  assert.equal(D.depthClipProblem(clip()), ''); assert.equal(D.depthClipProblem(clip({ type: 'video/quicktime' })), '');
  assert.match(D.depthClipProblem(null), /Choose a clip/); assert.match(D.depthClipProblem(clip(), ['depth']), /depth clip/);
  assert.match(D.depthClipProblem(clip({ type: 'video/webm' })), /MP4 or MOV/); assert.match(D.depthClipProblem(clip({ bytes: 21 * 1048576 })), /21\.0 MB/);
  assert.match(D.depthClipProblem(clip({ seconds: undefined })), /could not be read/); assert.match(D.depthClipProblem(clip({ seconds: 0.4 })), /shortest/);
  assert.equal(D.depthClipProblem(clip({ seconds: 12 }), [], ltx), ''); assert.match(D.depthClipProblem(clip({ seconds: 12 }), [], vace), /10 s at most/);
  assert.match(D.depthClipProblem(clip({ width: 2000, height: 500 })), /shape cannot be sent/); assert.match(D.depthClipProblem(clip({ width: 40, height: 40 })), /shape/);
  assert.equal(D.lookProblem(null), ''); assert.match(D.lookProblem({ type: 'image/gif', bytes: 1 }), /PNG/);
  assert.match(D.depthPromptProblem('  '), /Describe/); assert.match(D.depthPromptProblem('x'.repeat(2001)), /2001/); assert.equal(D.depthPromptProblem('a cave'), '');
});
test('estimates follow the published prices, never round down, and are labelled estimates', () => {
  assert.equal(usd('depth-fal-ltx2', '576p'), 0.08);                    // 1024 x 576 x 151 = 89.07 megapixels -> 90 x 0.0008 = 0.072
  assert.equal(usd('depth-fal-ltx2', '720p', { seconds: 10 }), 0.23);   // 1280 x 720 x 301 = 277.4 -> 278 x 0.0008 = 0.2224
  assert.equal(usd('depth-ws-ltx2', '480p'), 0.15); assert.equal(usd('depth-ws-ltx2', '720p', { seconds: 10 }), 0.4); assert.equal(usd('depth-ws-ltx2', '480p', { seconds: 2 }), 0.15); assert.equal(usd('depth-ws-ltx2', '480p', { seconds: 5.2 }), 0.18);
  assert.equal(usd('depth-ws-vace', '480p'), 0.3); assert.equal(usd('depth-ws-vace', '480p', { seconds: 5.2 }), 0.45); assert.equal(usd('depth-ws-vace', '720p'), 0.4); assert.equal(usd('depth-ws-vace', '720p', { seconds: 9 }), 0.6);
  assert.match(adapterById('depth-ws-ltx2').estimate(shot(), { resolution: '480p', clip: clip() }).text, /estimate.*25 Dec 2026.*not a bill/);
  assert.throws(() => D.depthEstimate({ engine: 'depth-ws-ltx2', resolution: '576p', clip: clip() }));
});
test('canSend says why: not signed in, not asked yet, a router without the engines, no key, no clip, a long shot', () => {
  const a = adapterById('depth-ws-ltx2');
  assert.deepEqual(a.canSend(ctx()), { ok: true, reasons: [] });
  assert.match(a.canSend(ctx(shot(), { signedIn: false })).reasons[0], /Sign in/);
  assert.match(a.canSend(ctx(shot(), { offered: null })).reasons[0], /has not said yet/);
  assert.match(a.canSend(ctx(shot(), { offered: D.offeredList({}) })).reasons[0], /does not offer this engine yet \(it needs router update #685\)/);
  assert.match(a.canSend(ctx(shot(), { offered: [{ id: 'ws-ltx2', connected: false }] })).reasons[0], /needs your WaveSpeed key/);
  assert.match(adapterById('depth-fal-ltx2').canSend(ctx(shot('depth-fal-ltx2'), { offered: [{ id: 'fal-ltx2', connected: false }] })).reasons[0], /needs your fal\.ai key/);
  assert.match(a.canSend(ctx(shot(), { clip: null })).reasons[0], /record this shot/);
  assert.match(a.canSend(ctx(shot('depth-ws-ltx2', { end: 16 }), { clip: null })).reasons[0], /16 s; the engine takes 1 to 15 s/);
  assert.match(a.canSend(ctx(shot(), { clip: null, fromShot: false })).reasons[0], /Choose a clip/);
  assert.match(a.canSend(ctx(shot(), { look: { from: 'x', type: 'image/gif', bytes: 1 } })).reasons[0], /PNG/);
  assert.deepEqual(D.offeredList({ engines: [{ id: 'ws-ltx2', connected: 'yes' }, null, {}] }), [{ id: 'ws-ltx2', connected: false }]);
});
test('the calls: the clip is lent, the start carries only what is needed, no key anywhere', () => {
  const blob = new Blob(['abc'], { type: 'video/mp4' });
  assert.deepEqual(D.hostCall(blob), { path: '/v1/effects/files?ext=mp4', init: { method: 'PUT', body: blob, headers: { 'Content-Type': 'video/mp4' } } });
  assert.throws(() => D.hostCall(new Blob(['a'], { type: 'text/html' }))); assert.throws(() => D.hostCall(new Blob([], { type: 'video/mp4' })));
  const a = adapterById('depth-ws-ltx2'), s = shot('depth-ws-ltx2', { prompt: ' a cave ' });
  const request = a.buildRequest(s, ctx(s, { clip: clip({ blob }) }));
  assert.deepEqual(request.clip, clip(), 'the bytes are not part of the reviewed request');
  // updated (router contract, syok-ai-router#685): the price is asked first with the body below, and start posts the SAME body plus a request id and the token
  const asked = a.quote({ ...request, videoUrl: 'https://r.example/a.mp4' });
  assert.equal(asked.call.path, '/v1/effects/depth/estimate'); assert.equal(asked.call.init.method, 'POST');
  assert.deepEqual(JSON.parse(asked.call.init.body), { engine: 'ws-ltx2', resolution: '480p', prompt: request.prompt, seconds: 5, width: 1280, height: 720, videoUrl: 'https://r.example/a.mp4' });
  assert.ok(request.prompt.startsWith('a cave'));
  assert.equal(a.quote({ ...request, videoUrl: 'https://r.example/a.mp4', imageUrl: 'https://r.example/b.png' }).body.imageUrl, 'https://r.example/b.png');
  const c = a.start({ requestId: 'req-00000001', send: { ...asked.body, confirmToken: 'tok.sig' } });
  assert.equal(c.path, '/v1/effects/depth/start'); assert.equal(c.init.method, 'POST');
  assert.deepEqual(JSON.parse(c.init.body), { ...JSON.parse(asked.call.init.body), confirmToken: 'tok.sig', requestId: 'req-00000001' });
  for (const bad of [{ send: { ...asked.body, confirmToken: 'tok.sig' } }, { requestId: 'short', send: { confirmToken: 'x' } }, { requestId: 'req-00000001', send: asked.body }, { requestId: 'req-00000001' }]) assert.throws(() => a.start(bad), /price first/);
  assert.ok(D.isRequestId(crypto.randomUUID()));
  assert.equal(a.buildRequest(s, ctx(s, { resolution: '576p' })).resolution, '480p', 'a size the engine does not have is not sent');
  assert.throws(() => a.buildRequest(s, ctx(s, { offered: [] })), /router/);
  assert.equal(D.depthJobCall('w.abcd').path, '/v1/effects/depth/job?job=w.abcd'); assert.equal(D.depthClipCall('f.abcd').path, '/v1/effects/depth/clip?job=f.abcd');
  assert.throws(() => D.depthJobCall('w.ab/c'));
  assert.equal(D.parseDepthStart({ job: 'w.pred1234' }), 'w.pred1234'); for (const j of [null, {}, { job: 'x' }, { job: 'w.a b c d' }]) assert.throws(() => D.parseDepthStart(j), /may have started/);
  assert.equal(D.parseHost({ url: 'https://r.example/a' }), 'https://r.example/a'); assert.throws(() => D.parseHost({ url: 'http://x.example/a' }));
});
test('job answers: working, failed with the engine\'s words, done (the video is then fetched through the router)', () => {
  assert.deepEqual(D.parseDepthJob({ state: 'working' }), { state: 'running', videoUrl: null, error: null });
  assert.deepEqual(D.parseDepthJob({ state: 'failed', error: 'no' }), { state: 'failed', videoUrl: null, error: 'no' });
  assert.throws(() => D.parseDepthJob({ state: 'huh' }), /does not know/);
  const a = adapterById('depth-ws-ltx2'), task = S.createTask({ shotId: 's1', take: 1, taskId: 'w.abcd', now: 0 });
  assert.equal(S.applyPoll(task, a.parseStatus({ state: 'done' }), 1, a.pollOptions).state, 'done');
  assert.equal(S.applyPoll(task, a.parseStatus({ state: 'working' }), 19 * 60000, a.pollOptions).state, 'running');
  assert.match(S.applyPoll(task, a.parseStatus({ state: 'working' }), 21 * 60000, a.pollOptions).error, /20 minutes.*your WaveSpeed account/);
});
test('the confirm text names the engine, what is lent, the words and the estimate', () => {
  const a = adapterById('depth-fal-ltx2'), s = shot('depth-fal-ltx2', { prompt: 'A cave.' });
  const text = a.confirmLines(a.buildRequest(s, ctx(s, { resolution: '576p', look: { from: 'x', type: 'image/png', bytes: 5 } })), 0).join('\n');
  for (const re of [/this shot, recorded just now/, /your own fal\.ai key/, /at 576p/, /look picture/, /lends the files to fal\.ai for an hour/, /Words sent: A cave\./, /US\$0\.08/, /until you tick the box/]) assert.match(text, re);
});
test('a running job survives being saved; a broken text is ignored; its Library record is valid', () => {
  const j = { engine: 'depth-ws-ltx2', job: 'w.pred1234', shotId: 's1', take: 1, title: 'T'.repeat(100), prompt: 'p'.repeat(2000), resolution: '480p', aspect: '', duration: 5, startedAt: 5 };
  assert.deepEqual(J.readJob(J.jobText(j), D.DEPTH_IDS), j);
  for (const t of [null, '', '{', '{}', J.jobText({ ...j, engine: 'gone' }), J.jobText({ ...j, job: 'https://x' })]) assert.equal(J.readJob(t, D.DEPTH_IDS), null);
  assert.equal(J.jobText(null), '');
  const { name, ...rec } = J.finishedRecord(j, 'LTX-2 on WaveSpeed');
  assert.match(name, /\.mp4$/); assert.match(rec.note, /^LTX-2 on WaveSpeed, 480p\. p/);
  assert.equal(addItem(createLibrary(), { ...rec, clip: 'clip-0123456789abcdef0123456789abcdef' }).library.items[0].type, 'take');
});
test('pure modules, byte copies on the site, and one box in the Film step that only talks through the bridge', () => {
  for (const m of ['filmsend-depth.mjs', 'filmjob.mjs', 'engines.mjs']) {
    assert.ok(!/\b(fetch|document|window|localStorage|setTimeout|process)\b/.test(read('src/' + m).replace(/\/\/.*$/gm, '')), m);
    assert.equal(read('site/editor/src/' + m), read('src/' + m), m);
  }
  for (const f of ['site/editor/film-depth.js', 'site/editor/film-library.js']) assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|sendBeacon)\s*\(/.test(read(f)), f);
  assert.match(read('.github/workflows/e2e.yml'), /run: node filmdepth\.mjs/);
});

const quote = (o = {}) => ({ estimateUsd: 0.15, measured: { seconds: 2, width: 320, height: 180 }, confirmToken: 'abc.def', expiresInSeconds: 600, leftToday: 18, dailyCap: 20, ...o });
test('the router\'s price is read strictly, and its figure and measurements replace the page\'s', () => {
  const q = D.parseDepthQuote(quote());
  assert.deepEqual(q, { usd: 0.15, measured: { seconds: 2, width: 320, height: 180 }, confirmToken: 'abc.def', expiresInSeconds: 600, leftToday: 18, dailyCap: 20 });
  for (const bad of [null, {}, quote({ confirmToken: '' }), quote({ estimateUsd: '1' }), quote({ measured: { seconds: 0, width: 1, height: 1 } }), quote({ expiresInSeconds: undefined }), quote({ leftToday: undefined })]) assert.throws(() => D.parseDepthQuote(bad), /nothing can be sent/);
  const same = D.quoteText({ engine: 'depth-ws-ltx2', resolution: '480p', quote: q, pageUsd: 0.15 });
  for (const re of [/US\$0\.15 \(charged as 5 s at 480p\)/, /measured itself: 2 s, 320 by 180/, /18 of 20 left today/, /10 minutes/, /estimate, not measured/]) assert.match(same, re);
  assert.doesNotMatch(same, /more than 10%/);
  assert.equal(D.quoteLine(q), 'US$0.15 · 2 s, 320 by 180 (measured by your router) · 18 of 20 left today · holds for 10 minutes');
  assert.match(D.quoteLine({ ...q, expiresInSeconds: 60 }), /1 minute$/);
  assert.equal(D.startRefusal(new TypeError('Failed to fetch')).text, 'The connection to your router broke, so no answer arrived.');
  assert.doesNotMatch(D.quoteText({ engine: 'depth-ws-ltx2', resolution: '480p', quote: q, pageUsd: 0.14 }), /more than 10%/);
  const other = D.quoteText({ engine: 'depth-ws-ltx2', resolution: '480p', quote: { ...q, usd: 0.3 }, pageUsd: 0.15 });
  assert.match(other, /more than 10% different from the page's first figure \(about US\$0\.15\)/);
  assert.doesNotMatch(other, /charged as/, 'the page\'s own working is not shown beside a figure it does not give');
});
// The same error the page's own bridge (site/bridge.js) throws for a router refusal: the sentence in message and code, the router's short code in data.code.
const refused = (status, data) => Object.assign(new Error(data.message || data.error), { code: data.error, status, data });
const routerSays = (status, code, sentence = `say ${code}`) => refused(status, { error: sentence, code, message: sentence });
test('the real bridge puts the router\'s short code in e.data.code (e.code holds the sentence)', async () => {
  const store = { syok_access_token: 't', syok_token_expiry: String(Date.now() + 3600e3) };
  const root = { localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } },
    sessionStorage: { getItem: () => null, setItem: () => {} }, crypto, location: { origin: 'https://x.example' }, navigator: {},
    fetch: async (u) => (u.includes('/v1/me') ? new Response('{}') : new Response(JSON.stringify({ error: 'It was sent once.', code: 'may_have_started', message: 'It was sent once.' }), { status: 502 })) };
  new Function('window', read('site/bridge.js'))(root);
  const e = await root.SyokOpenWorldBridge.api('/v1/effects/depth/start', { method: 'POST', body: '{}' }).then(() => null, (x) => x);
  assert.deepEqual([e.status, e.code, e.data.code, e.message], [502, 'It was sent once.', 'may_have_started', 'It was sent once.']);
});
test('a refused price: an old router, a clip that cannot be used, the daily cap', () => {
  const old = D.quoteRefusal(refused(404, { error: 'not_found' }));
  assert.equal(old.outdated, true); assert.match(old.text, /Your router needs updating.*Nothing was sent/);
  for (const code of ['file_gone', 'clip_unreadable', 'clip_mismatch']) { const r = D.quoteRefusal(routerSays(400, code)); assert.equal(r.badClip, true); assert.match(r.text, new RegExp(`say ${code} What to do: .*records this shot afresh.*export it again`)); }
  assert.equal(D.quoteRefusal(routerSays(429, 'daily_limit', 'You\'ve reached 20 videos from this tool today.')).text, 'You\'ve reached 20 videos from this tool today.');
  assert.equal(D.quoteRefusal(refused(400, { error: 'no_key', message: 'Add your fal.ai key.' })).text, 'Add your fal.ai key.');
});
test('a start that gave no job: nothing started only when the router says so; everything else may have started', () => {
  const kind = (e, o) => D.startRefusal(e, o).kind;
  const nothing = [routerSays(400, 'request_id'), routerSays(400, 'file_gone'), routerSays(400, 'clip_unreadable'), routerSays(400, 'clip_mismatch'), refused(400, { error: 'no_key', message: 'key' }), refused(400, { error: 'out of credit' }),
    routerSays(409, 'confirm_needed'), routerSays(409, 'confirm_used'), routerSays(429, 'daily_limit'), routerSays(503, 'storage'), refused(401, { error: 'x' }), refused(402, { error: 'paid_feature' }), refused(503, { error: 'paid_feature' }), refused(404, { error: 'not_found' })];
  for (const e of nothing) assert.equal(kind(e), 'nothing', `${e.status} ${e.data.code}`);
  assert.match(D.startRefusal(routerSays(409, 'confirm_needed')).text, /new price/);
  // an unclear first send has NO code (src/depthvideo.ts unclear()), a repeat has may_have_started
  const may = [refused(502, { error: 'The connection broke while sending. The job may have started there.' }), routerSays(502, 'may_have_started'), routerSays(409, 'still_sending'), refused(500, { error: 'x' }), refused(503, {}), refused(409, {}), new TypeError('Failed to fetch'), new Error('Your router did not return a job.')];
  for (const e of may) { assert.equal(kind(e), 'may', e.message); assert.equal(kind(e, { again: true }), 'may', e.message); }
  // Check again: only an answer given after the router looked the id up proves anything
  for (const e of [routerSays(503, 'storage'), refused(401, { error: 'x' }), refused(404, { error: 'not_found' }), routerSays(429, undefined), refused(402, { error: 'paid_feature' })]) assert.equal(kind(e, { again: true }), 'may', `${e.status}`);
  for (const e of [routerSays(409, 'confirm_needed'), routerSays(400, 'file_gone'), routerSays(429, 'daily_limit')]) {
    assert.equal(kind(e, { again: true, ageMs: 60_000 }), 'nothing'); assert.equal(kind(e, { again: true, ageMs: 48 * 3600e3 }), 'forgotten');
  }
});
test('a send is remembered before it is posted, with its request id, and read back as it was', () => {
  const send = { engine: 'ws-ltx2', resolution: '480p', prompt: 'a cave', seconds: 2, width: 320, height: 180, videoUrl: 'https://r.example/a.mp4', confirmToken: 'abc.def' };
  const j = { requestId: 'req-00000001', send, engine: 'depth-ws-ltx2', job: '', shotId: 's1', take: 1, title: 'Wide', prompt: 'a cave', resolution: '480p', aspect: '', duration: 2, startedAt: 5 };
  assert.deepEqual(J.readJob(J.jobText(j), D.DEPTH_IDS), j);
  assert.deepEqual(J.readJob(J.jobText({ ...j, send: { ...send, apiKey: 'never' } }), D.DEPTH_IDS).send, send);
  for (const bad of [{ requestId: 'x' }, { requestId: undefined }, { send: undefined }, { send: { videoUrl: 'https://r.example/a.mp4' } }]) assert.equal(J.readJob(J.jobText({ ...j, ...bad }), D.DEPTH_IDS), null);
});
