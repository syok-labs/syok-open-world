// The two MiniMax H3 engines of "Make it real": requests, answers, estimates and problems. Pure: fake answers, no network, no engine was run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createShot, transition, buildJobPackage, estimateCost, engineInfo, serializeShots, applyKept, ENGINE_IDS } from '../src/film.mjs';
import { adapterById, adapterFor, canEverSend, firstSendable, engineOptions, NEW_SHOT_ENGINE } from '../src/engines.mjs';
import { applyPoll, createTask, taskLine } from '../src/filmsend.mjs';
import * as H from '../src/filmsend-h3.mjs';
import { readJob } from '../src/filmjob.mjs';

const JPG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', PNG = 'data:image/png;base64,iVBORw0KGgo=';
const shot = (engine, end = 3) => transition(createShot({ id: 's1', cameraId: 'c1', cameraName: 'Wide', start: 0, end, engine }), 'make_draft');
const ctx = (engine, over = {}) => ({ shot: shot(engine), signedIn: true, connected: true, startPicture: JPG, endPicture: '', ...(engine === 'h3-modal' ? { territory: true } : {}), ...over });   // updated: the Modal engine also needs the person's licence tick

test('the three engines are listed, can send, say MiniMax H3, and a new shot gets the own-Modal one', () => {
  assert.deepEqual(H.H3_IDS, ['h3-fal', 'h3-magichour', 'h3-modal']);   // updated: the Modal app engine
  assert.equal(NEW_SHOT_ENGINE, 'h3-modal');   // updated: MiniMax H3 on the person's own Modal is the default
  assert.equal(firstSendable(ENGINE_IDS), 'h3-modal');   // updated: the new default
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
    assert.match(why({ connected: false }), id === 'h3-modal' ? /Connect your "Syok Swap H3" Modal app first/ : /key first, in Syok AI/);   // updated: the Modal app is connected, not a key saved
    assert.match(why({ connected: null }), /has not been checked yet/);
    assert.match(why({ startPicture: '' }), /Attach a realistic start picture/);
    assert.match(why({ startPicture: 'https://x.example/a.jpg' }), /from your device/);
    assert.match(why({ startPicture: 'data:image/jpeg;base64,' + 'A'.repeat(14000000) }), /too big/);
    assert.match(why({ shot: shot(id, 16) }), /15 s or less/);
    assert.throws(() => a.buildRequest(shot(id), { ...ctx(id, { connected: false }), pkg: { prompt: 'A street.' } }), id === 'h3-modal' ? /Modal app first/ : /key first/);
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

// ---------- MiniMax H3 on the person's own Modal app ----------
const JOB = '0123456789abcdef';
const modal = () => adapterById('h3-modal');
const modalRequest = (over = {}) => modal().buildRequest(shot('h3-modal'), { ...ctx('h3-modal', over), pkg: { prompt: ' The street wakes up: café. ' } });
const routerError = (status, data) => Object.assign(new Error(data.message || data.error), { status, code: data.error, data });

test('Modal: the engine says what it is, offers the app\'s sizes with 480p first and takes an end picture', () => {
  const e = H.h3Engine('h3-modal');
  assert.equal(e.label, 'MiniMax H3 on your own Modal account: first and last picture');
  assert.deepEqual([...e.resolutions], ['480p', '576p', '736p', '768p', '1080p']);
  assert.equal(e.lastPicture, true); assert.match(e.note, /run once from this page, on 27 Dec 2026: 5 s at 480p took 102 seconds and cost at most about US\$0\.18 on the owner's account\. One run, so it is a guide, not a price\./); assert.match(e.note, /Syok Swap H3/);   // updated: one real run was made
  for (const id of ['h3-fal', 'h3-magichour']) assert.match(H.h3Engine(id).note, /never run from this page/);
  assert.equal(H.h3KeyCall('h3-modal').path, '/v1/effects/keys');
  assert.equal(H.parseH3Key('h3-modal', { services: [{ provider: 'modalh3', connected: true }] }), true);
  assert.equal(H.parseH3Key('h3-modal', { services: [{ provider: 'magichour', connected: true }] }), false);
  assert.equal(H.parseH3Key('h3-magichour', { services: [{ provider: 'modalh3', connected: true }] }), false);
});

test('Modal: without the licence tick, or after a country refusal, nothing can be built or sent', () => {
  assert.equal(H.H3_TERRITORY_TICK, 'I am outside the US, EU, UK and South Korea');
  for (const territory of [false, undefined, 'yes']) {
    assert.match(modal().canSend(ctx('h3-modal', { territory })).reasons.join(), /Tick "I am outside the US, EU, UK and South Korea" first/);
    assert.throws(() => modalRequest({ territory }), /I am outside/);
  }
  assert.throws(() => modalRequest({ blocked: true }), /not available where you are/);
  assert.throws(() => H.h3ModalStart({ ...modalRequest(), territory: false }), /I am outside/);
  assert.match(modal().canSend(ctx('h3-modal', { startPicture: `data:image/jpeg;base64,${'A'.repeat(11400000)}` })).reasons.join(), /start picture is over 8 MB/);
});

test('Modal: one multipart send with the route\'s fields, the end picture only when there is one', async () => {
  const read = async (req) => {
    const call = modal().start(req);
    assert.equal(call.path, '/v1/effects/modal/h3/film'); assert.equal(call.init.method, 'POST');
    assert.match(call.init.headers['Content-Type'], /^multipart\/form-data; boundary=syok-h3-[0-9a-f]{32}$/);
    assert.ok(call.init.body instanceof Blob && call.init.body.size > 0, 'a Blob, so the upload has a length');
    return new Response(call.init.body, { headers: call.init.headers }).formData();   // parsed back by the platform's own reader
  };
  const one = await read(modalRequest());
  assert.deepEqual([...one.keys()], ['start', 'prompt', 'territory', 'resolution', 'length']);
  assert.equal(one.get('prompt'), 'The street wakes up: café.'); assert.equal(one.get('territory'), 'yes'); assert.equal(one.get('resolution'), '480p'); assert.equal(one.get('length'), '5');
  assert.equal(one.get('start').name, 'start.jpg'); assert.equal(one.get('start').type, 'image/jpeg');
  assert.deepEqual(Buffer.from(await one.get('start').arrayBuffer()), Buffer.from(JPG.split(',')[1], 'base64'));
  const two = await read(modalRequest({ endPicture: PNG, resolution: '768p' }));
  assert.deepEqual([...two.keys()], ['start', 'end', 'prompt', 'territory', 'resolution', 'length']);
  assert.equal(two.get('end').name, 'end.png'); assert.equal(two.get('resolution'), '768p');
  assert.deepEqual(Buffer.from(await two.get('end').arrayBuffer()), Buffer.from(PNG.split(',')[1], 'base64'));
});

test('Modal: the start answer, the status reading and the copy into storage', () => {
  const a = modal();
  assert.deepEqual(a.parseStart({ job: JOB, state: 'queued', estimate: { approx: true } }), { taskId: JOB, job: JOB, done: null });
  for (const bad of [{}, { job: 'nope' }, null]) assert.throws(() => a.parseStart(bad), /may have started/);
  assert.deepEqual(a.pollCall({ job: JOB }), { path: `/v1/effects/modal/h3/status/${JOB}`, init: { method: 'GET' } });
  assert.throws(() => a.pollCall({ job: '../x' }), /bad job code/);
  const status = (state, message = null) => ({ job: JOB, kind: 'film', model: 'fl2va', swap: { state, message }, check: { state: 'idle' } });
  assert.equal(a.parseStatus(status('queued')).state, 'queued');
  assert.equal(a.parseStatus(status('generating')).state, 'running');
  assert.equal(a.parseStatus(status('done')).state, 'done');
  assert.equal(a.parseStatus(status('error', 'The film clip failed. Press again to make a new one.')).error, 'MiniMax H3 on Modal: The film clip failed. Press again to make a new one.');
  for (const bad of [status('idle'), { ...status('done'), kind: 'swap' }, {}]) assert.throws(() => a.parseStatus(bad), /does not know/);
  const t = createTask({ shotId: 's1', take: 1, taskId: JOB, now: 0 });
  assert.equal(applyPoll(t, a.parseStatus(status('done')), 1, a.pollOptions).state, 'done');
  assert.equal(applyPoll(t, a.parseStatus(status('generating')), 60 * 60000, a.pollOptions).state, 'running', 'waits past the app\'s own 60 minute limit');
  assert.equal(applyPoll(t, a.parseStatus(status('generating')), 76 * 60000, a.pollOptions).state, 'failed');
  assert.deepEqual(H.h3ModalSaveCall(JOB), { path: `/v1/effects/modal/h3/save/${JOB}`, init: { method: 'POST', body: '{}' } });
  assert.equal(H.parseH3ModalSave({ file: { url: 'https://me.acc.workers.dev/m/abc.mp4' } }), 'https://me.acc.workers.dev/m/abc.mp4');
  assert.throws(() => H.parseH3ModalSave({ file: { url: 'http://x/a.mp4' } }), /did not give a link/);
  assert.match(taskLine({ take: 1, state: 'running', provider: 'MiniMax H3 on Modal', taskId: JOB }), /look in your Modal account/);
});

test('Modal: 451 is one plain sentence, 409 downloading shows the message, 400 and 413 are the router\'s own words', () => {
  const a = modal();
  const e451 = routerError(451, { error: 'territory', message: 'MiniMax H3 is not available where you are (US, EU, UK, South Korea).' });
  assert.equal(a.refusal(e451), H.H3_TERRITORY_REFUSED); assert.equal(a.stopped(e451), true);
  assert.equal((H.H3_TERRITORY_REFUSED.match(/\./g) || []).length, 1, 'one sentence');
  const e409 = routerError(409, { error: 'The film clip model files are not on your Modal account yet.', message: 'The film clip model files are not on your Modal account yet.', weights: 'downloading' });
  assert.match(a.refusal(e409), /^MiniMax H3 on Modal: The film clip model files are not on your Modal account yet\. No clip was started and no graphics card is charged\. Press Make it real again later\.$/);
  assert.equal(a.stopped(e409), false);
  for (const e of [routerError(400, { error: 'x', message: 'Describe the clip in 3 to 2000 characters.' }), routerError(413, { error: 'That upload is over 96 MB. Use smaller pictures.' }), routerError(409, { error: 'Something else.' }), new Error('offline')]) {
    assert.equal(a.refusal(e), ''); assert.equal(a.stopped(e), false);
  }
});

// updated: the estimate's words changed because one real run was made
test('Modal: the estimate gives only the one measured run, and the confirm lines say who pays and where the clip goes', () => {
  const v = modal().estimate({ seconds: 3 }, { resolution: '736p' });
  assert.equal(v.usd, null); assert.equal(v.billedSeconds, 5); assert.equal(v.resolution, '736p');
  for (const re of [/MiniMax H3 on your own Modal account, 5 s at 736p/, /one run is the only guide \(estimate, not a bill\)/, /On 27 Dec 2026, 5 s at 480p took 102 seconds and cost at most about US\$0\.18/, /Other lengths and sizes were not timed/, /L40S/, /US\$0\.000553 a second \(modal\.com\/pricing, read 23 Dec 2026\)/, /free credit may cover it/]) assert.match(v.text, re);
  assert.equal(estimateCost({ seconds: 8, engine: 'h3-modal' }).lowUsd, null);
  const lines = modal().confirmLines(modalRequest(), 0).join(' ');
  for (const re of [/MiniMax H3/, /your own Modal account/, /sent to your own Modal app/, /Cloudflare storage and kept there 3 days/, /download starts instead and no clip is made/, /tick the box/]) assert.match(lines, re);
  assert.match(buildJobPackage(shot('h3-modal')).needs.join(), /Syok Swap H3/);
});

test('speed test: only the own Modal app takes it, held at 5 s and 480p, and only it sends recipe=compare', async () => {
  const a = modal(), usual = modalRequest(), cmp = a.buildRequest(shot('h3-modal'), { ...ctx('h3-modal'), pkg: { prompt: 'A street.' }, resolution: '1080p', recipe: 'compare' });
  assert.equal(cmp.recipe, 'compare'); assert.equal(cmp.duration, 5); assert.equal(cmp.resolution, '480p');
  assert.equal('recipe' in usual, false);
  const fields = async (r) => { const { init } = a.start(r); return [...(await new Response(init.body, { headers: init.headers }).formData()).entries()].filter(([, v]) => typeof v === 'string'); };
  assert.deepEqual((await fields(cmp)).filter(([k]) => k === 'recipe'), [['recipe', 'compare']]);
  assert.deepEqual((await fields(usual)).map(([k]) => k), ['prompt', 'territory', 'resolution', 'length']);
  assert.throws(() => a.buildRequest(shot('h3-modal'), { ...ctx('h3-modal', { territory: false }), pkg: { prompt: 'A street.' }, recipe: 'compare' }), /Tick/);
  const fal = adapterById('h3-fal').buildRequest(shot('h3-fal'), { ...ctx('h3-fal'), pkg: { prompt: 'A street.' }, recipe: 'compare' });
  assert.equal('recipe' in fal, false);
  const v = a.estimate(shot('h3-modal'), { recipe: 'compare' });
  assert.equal(v.usd, 0.4); assert.match(v.text, /up to about US\$0\.40 and about 3 to 5 minutes: a guess, not measured/);
  const lines = a.confirmLines(cmp, 0).join(' ');
  for (const re of [/Speed test: film this shot three ways in one clip, 5 s each/, /always 5 seconds at 480p/, /US\$0\.40/, /tick the box/]) assert.match(lines, re);
});

test('speed test: the times are read from the status answer and said in one plain line', () => {
  const a = modal(), speeds = [{ name: 'usual', steps: 8, seconds: 40.2 }, { name: 'half', steps: 4, seconds: 21 }, { name: 'sparse', steps: 8, seconds: 24 }];
  const done = a.parseStatus({ kind: 'film', swap: { state: 'done' }, speeds, sparse_ran: true });
  assert.deepEqual(done.speeds, speeds); assert.equal(done.sparseRan, true);
  assert.equal('speeds' in a.parseStatus({ kind: 'film', swap: { state: 'done' } }), false);                 // no key: an older app
  assert.deepEqual(a.parseStatus({ kind: 'film', swap: { state: 'done' }, speeds: [] }).speeds, []);        // an empty list: a new app that could not read them
  assert.equal(H.h3SpeedsLine(speeds, true), 'Usual 40 s, half the steps 21 s, skipping far parts 24 s');
  assert.equal(H.h3SpeedsLine([...speeds].reverse(), true), 'Usual 40 s, half the steps 21 s, skipping far parts 24 s');
  assert.equal(H.h3SpeedsLine(speeds, false), 'Usual 40 s, half the steps 21 s, skipping far parts 24 s. Skipping far parts did not run, so the third part was filmed the usual way.');
  assert.match(H.h3SpeedsLine(speeds, null), /24 s\. It is not known whether the shortcut in the third part ran\.$/);
  assert.equal(H.h3SpeedsLine([{ name: 'usual', seconds: null }, { name: 'half', seconds: 9.44 }], true), 'Half the steps 9.4 s');   // only what is there
  assert.equal(H.h3SpeedsLine([], true), 'This clip holds the shot three ways, but the times could not be read');
});

test('speed test: a remembered job still says it was one', () => {
  const rec = { engine: 'h3-modal', job: '0123456789abcdef', shotId: 's', take: 1, title: 't', prompt: 'p', resolution: '480p', aspect: '', duration: 5, startedAt: 1, recipe: 'compare' };
  assert.equal(readJob(JSON.stringify(rec), ['h3-modal']).recipe, 'compare');
  assert.equal('recipe' in readJob(JSON.stringify({ ...rec, recipe: undefined }), ['h3-modal']), false);
});
