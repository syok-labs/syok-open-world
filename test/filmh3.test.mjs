// The two MiniMax H3 engines of "Make it real": requests, answers, estimates and problems. Pure: fake answers, no network, no engine was run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createShot, transition, buildJobPackage, estimateCost, engineInfo, serializeShots, applyKept, ENGINE_IDS } from '../src/film.mjs';
import { adapterById, adapterFor, canEverSend, firstSendable, engineOptions, NEW_SHOT_ENGINE } from '../src/engines.mjs';
import { applyPoll, createTask, taskLine } from '../src/filmsend.mjs';
import * as H from '../src/filmsend-h3.mjs';

const JPG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', PNG = 'data:image/png;base64,iVBORw0KGgo=';
const shot = (engine, end = 3) => transition(createShot({ id: 's1', cameraId: 'c1', cameraName: 'Wide', start: 0, end, engine }), 'make_draft');
const ctx = (engine, over = {}) => ({ shot: shot(engine), signedIn: true, connected: true, startPicture: JPG, endPicture: '', ...over });

test('both engines are listed, can send, say MiniMax H3, and the engine of a new shot is unchanged', () => {
  assert.deepEqual(H.H3_IDS, ['h3-fal', 'h3-magichour']);
  assert.equal(NEW_SHOT_ENGINE, 'modal-ltx-frames');
  assert.equal(firstSendable(ENGINE_IDS), 'modal-ltx-frames');
  for (const id of H.H3_IDS) {
    assert.ok(ENGINE_IDS.includes(id)); assert.equal(canEverSend(id), true); assert.equal(adapterFor(id).id, id);
    for (const s of [engineInfo(id).name, adapterById(id).label, adapterById(id).provider, engineInfo(id).uiNote]) assert.match(s, /MiniMax H3/);
    assert.ok(engineOptions(ENGINE_IDS).some((o) => o.id === id && !o.disabled && /MiniMax H3/.test(o.label)));
  }
  assert.match(adapterById('h3-fal').label, /fal\.ai key: first and last picture/);
  assert.match(adapterById('h3-magichour').label, /Magic Hour key: start picture/);
});

test('canSend says in plain words what is missing', () => {
  for (const id of H.H3_IDS) {
    const a = adapterById(id), why = (o) => a.canSend(ctx(id, o)).reasons.join(' | ');
    assert.deepEqual(a.canSend(ctx(id)), { ok: true, reasons: [] });
    assert.match(why({ signedIn: false }), /Sign in to Syok AI first/);
    assert.match(why({ connected: false }), /key first, in Syok AI/);
    assert.match(why({ connected: null }), /has not been checked yet/);
    assert.match(why({ startPicture: '' }), /Attach a realistic start picture/);
    assert.match(why({ startPicture: 'https://x.example/a.jpg' }), /from your device/);
    assert.match(why({ startPicture: 'data:image/jpeg;base64,' + 'A'.repeat(14000000) }), /too big/);
    assert.match(why({ shot: shot(id, 16) }), /15 s or less/);
    assert.throws(() => a.buildRequest(shot(id), { ...ctx(id, { connected: false }), pkg: { prompt: 'A street.' } }), /key first/);
    assert.equal(why({ endPicture: '' }), '', 'the end picture is never required');
  }
});

test('fal.ai: the request is the router\'s shape, with the end picture only when there is one', () => {
  const a = adapterById('h3-fal'), s = shot('h3-fal');
  const r = a.buildRequest(s, { ...ctx('h3-fal'), pkg: { prompt: ' The street wakes up. ' } });
  assert.equal(r.duration, 5); assert.equal(r.resolution, '480p');
  assert.deepEqual(a.start(r), { path: '/v1/fal/run', init: { method: 'POST', body: JSON.stringify({ kind: 'video', model: 'minimax-h3', prompt: 'The street wakes up.', images: [JPG], duration: 5, resolution: '480p' }) } });
  const two = a.buildRequest(s, { ...ctx('h3-fal', { endPicture: PNG }), pkg: { prompt: 'Go on.' }, resolution: '768p' });
  assert.deepEqual(JSON.parse(a.start(two).init.body), { kind: 'video', model: 'minimax-h3', prompt: 'Go on.', images: [JPG], endImage: PNG, duration: 5, resolution: '768p' });
  assert.equal(a.buildRequest(shot('h3-fal', 7.2), { ...ctx('h3-fal', { shot: shot('h3-fal', 7.2) }), pkg: { prompt: 'Go on.' }, resolution: '4k' }).duration, 8);
  assert.throws(() => a.buildRequest(s, { ...ctx('h3-fal'), pkg: { prompt: '' } }), /Write one sentence/);
});

test('fal.ai: start and poll answers', () => {
  const a = adapterById('h3-fal'), job = 'eyJzIjoiaHR0cHMifQ_-' + 'a'.repeat(300);
  assert.deepEqual(a.parseStart({ pending: true, status: 'IN_QUEUE', job }), { taskId: job, job, done: null });
  const now = a.parseStart({ url: 'https://v3b.fal.media/files/a.mp4', kind: 'video' });
  assert.equal(now.job, null); assert.equal(now.done.videoUrl, 'https://v3b.fal.media/files/a.mp4');
  assert.deepEqual(a.pollCall({ job }), { path: `/v1/fal/job?job=${job}`, init: { method: 'GET' } });
  assert.equal(a.parseStatus({ pending: true, status: 'IN_PROGRESS', job }).state, 'running');
  assert.throws(() => a.parseStart({ error: 'no_key' }), /no_key/);
  assert.equal(a.finalError(new Error('fal.ai couldn\'t finish this one: bad picture')), true);
  assert.equal(a.finalError(new Error('Couldn\'t reach fal.ai. Try again in a moment.')), false);
  const t = applyPoll(createTask({ shotId: 's1', take: 1, taskId: job, now: 0 }), a.parseStatus({ url: 'https://v3b.fal.media/files/a.mp4' }), 1, a.pollOptions);
  assert.equal(t.state, 'done');
});

test('Magic Hour: upload, upload through the router, one start, then the status', () => {
  const a = adapterById('h3-magichour');
  const r = a.buildRequest(shot('h3-magichour'), { ...ctx('h3-magichour', { endPicture: PNG }), pkg: { prompt: 'Go on.' }, resolution: '720p' });
  assert.equal(r.endPicture, '', 'no end picture for Magic Hour');
  assert.deepEqual(H.mhPicture(r.startPicture), { type: 'image/jpeg', extension: 'jpg', base64: '/9j/4AAQSkZJRg==' });
  assert.deepEqual(JSON.parse(H.mhUploadUrlCall('jpg').init.body), { items: [{ type: 'image', extension: 'jpg' }] });
  assert.deepEqual(H.parseMhUpload({ items: [{ upload_url: 'https://videos.magichour.ai/u?sig=1', file_path: 'api-assets/x.jpg' }] }), { uploadUrl: 'https://videos.magichour.ai/u?sig=1', filePath: 'api-assets/x.jpg' });
  assert.throws(() => H.parseMhUpload({ items: [] }), /upload address/);
  const put = H.mhPutCall('https://videos.magichour.ai/u?sig=1&x=2', { type: 'image/jpeg' });
  assert.equal(put.path, '/v1/effects/magichour/upload?to=https%3A%2F%2Fvideos.magichour.ai%2Fu%3Fsig%3D1%26x%3D2');
  assert.equal(put.init.method, 'PUT'); assert.equal(put.init.headers['Content-Type'], 'image/jpeg');
  assert.deepEqual(a.start({ ...r, filePath: 'api-assets/x.jpg' }), { path: '/v1/effects/magichour/image-to-video', init: { method: 'POST', body: JSON.stringify({ imageFilePath: 'api-assets/x.jpg', endSeconds: 5, model: 'minimax-h3', resolution: '720p', prompt: 'Go on.' }) } });
  assert.deepEqual(a.parseStart({ id: 'clx123abc', creditsCharged: 40 }), { taskId: 'clx123abc', job: 'clx123abc', done: null, credits: 40 });
  assert.throws(() => a.parseStart({}), /may have started/);
  assert.equal(a.pollCall({ job: 'clx123abc' }).path, '/v1/effects/magichour/video/clx123abc');
  assert.equal(a.parseStatus({ state: 'queued' }).state, 'queued');
  assert.equal(a.parseStatus({ state: 'rendering' }).state, 'running');
  assert.deepEqual(a.parseStatus({ state: 'complete', downloadUrl: 'https://videos.magichour.ai/a.mp4', creditsCharged: 40 }), { state: 'done', videoUrl: 'https://videos.magichour.ai/a.mp4', error: null, job: null, credits: 40 });
  assert.match(a.parseStatus({ state: 'error', error: 'bad picture' }).error, /^MiniMax H3 on Magic Hour: bad picture/);
});

test('estimates: fal.ai is seconds times the page price with its date; Magic Hour gives no price', () => {
  const s = { seconds: 3 }, fal = adapterById('h3-fal'), mh = adapterById('h3-magichour');
  assert.equal(fal.estimate(s).usd, 0.25); assert.equal(fal.estimate(s, { resolution: '768p' }).usd, 0.3);
  assert.match(fal.estimate(s).text, /US\$0\.25.*MiniMax H3.*5 s at 480p.*26 Dec 2026.*estimate, not a bill/);
  assert.match(fal.estimate(s, { retakes: 2 }).text, /About US\$0\.75 .*3 runs/);
  assert.equal(mh.estimate(s).usd, null);
  for (const re of [/MiniMax H3/, /price in Magic Hour credits is not known to this page/, /credits it charged afterwards/, /free credits may cover it/]) assert.match(mh.estimate(s).text, re);
  assert.equal(estimateCost({ seconds: 8, engine: 'h3-fal' }).lowUsd, 0.4);
  assert.equal(estimateCost({ seconds: 8, engine: 'h3-magichour' }).lowUsd, null);
  assert.equal(estimateCost({ seconds: 16, engine: 'h3-fal' }).allowed, false);
  for (const id of H.H3_IDS) {
    const r = adapterById(id).buildRequest(shot(id), { ...ctx(id), pkg: { prompt: 'Go on.' } });
    const lines = adapterById(id).confirmLines(r, 0).join(' ');
    assert.match(lines, /MiniMax H3/); assert.match(lines, /tick the box/); assert.match(lines, /your shot is 3 s/);
  }
});

test('the job package, the kept shot state and the job line', () => {
  for (const id of H.H3_IDS) {
    const p = buildJobPackage(shot(id));
    assert.match(p.engineName, /MiniMax H3/); assert.equal(p.sent, false);
    const world = { layers: { shoot: { items: [{ kind: 'camera', id: 'c1' }] } } };
    const back = applyKept(serializeShots(world, [shot(id)]), world, [createShot({ id: 's1', cameraId: 'c1', start: 0, end: 3 })]);
    assert.equal(back.shots[0].engine, id);
  }
  const line = taskLine({ take: 1, state: 'running', provider: 'MiniMax H3 on fal.ai', taskId: 'abc' });
  assert.match(line, /look in your fal\.ai account/); assert.doesNotMatch(line, /Alibaba/);
});

test('a finished video is downloaded only from the hosts the page policy names, in one plain GET', () => {
  const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
  const csp = /content="connect-src ([^"]*)"/.exec(read('site/index.html'))[1].split(/\s+/);
  for (const h of H.H3_CLIP_HOSTS) assert.ok(csp.includes('https://' + h), h);
  const t = read('site/editor/film-h3.js').replace(/\/\/.*$/gm, '');
  assert.equal((t.match(/\bfetch\s*\(/g) || []).length, 1, 'exactly one fetch call');
  assert.match(t, /window\.fetch\(url, \{ credentials: 'omit', referrerPolicy: 'no-referrer' \}\)/);
  assert.ok(!/XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|import\s*\(|localStorage|sessionStorage|Authorization|https?:\/\//.test(t));
  assert.ok(!/\/v1\//.test(t), 'router paths live in src/filmsend-h3.mjs');
});
