// "Make a model from a picture": the request, each answer, the status, the estimate words and the engine list. No network: every answer is a stand-in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as M from '../src/picturemesh.mjs';
import { toolById } from '../src/toolbook.mjs';
import { pickTool } from '../src/toolpick.mjs';
import { GPU_USD_PER_SECOND } from '../src/ltx.mjs';
import { PRIVACY } from '../src/frontdoor.mjs';

const JOB = '0123456789abcdef';
const e = () => M.meshEngine('trellis2-modal');
const picture = (type = 'image/png', size = 5) => new Blob([new Uint8Array(size).fill(7)], { type });
const failure = (status, data) => Object.assign(new Error(data.message || data.error), { status, code: data.error, data });
const formOf = async (call) => new Response(call.init.body, { headers: call.init.headers }).formData();

test('the engine list: one engine today, with everything another engine would need', () => {
  assert.deepEqual(M.MESH_ENGINES.map((x) => x.name), ['TRELLIS.2 on your own Modal account']);
  for (const x of M.MESH_ENGINES) {
    for (const k of ['id', 'name', 'note', 'key', 'where', 'notConnected']) assert.ok(typeof x[k] === 'string' && x[k], k);
    for (const k of ['estimate', 'send', 'poll', 'save', 'started', 'status', 'saved', 'refusal', 'connected', 'keyCall']) assert.equal(typeof x[k], 'function', k);
  }
  assert.match(e().note, /one textured 3D model from one picture.*back of the object is guessed.*TRELLIS\.2 \(MIT licence\)/);
  assert.match(e().note, /Built with DINOv3\.$/);   // Meta's DINOv3 licence asks for these words where its weights are passed on; shown here to be safe
  assert.equal(M.MESH_LICENCE_LINE, 'Not for military or weapon-related uses: the licence of a model this depends on forbids them.');
  assert.match(readFileSync(new URL('../NOTICE', import.meta.url), 'utf8'), /TRELLIS\.2[\s\S]*DINOv3[\s\S]*military/);
  assert.match(PRIVACY.find((p) => p.id === 'model').text, /picture you chose.*your own Modal account.*after you tick/);
});

test('the request: one multipart upload with the picture unchanged, the detail and an optional seed', async () => {
  for (const [type, ext] of [['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp']]) {
    const call = e().send({ picture: picture(type), detail: 'high' });
    assert.equal(call.path, '/v1/effects/modal/mesh'); assert.equal(call.init.method, 'POST');
    assert.match(call.init.headers['Content-Type'], /^multipart\/form-data; boundary=syok-mesh-[0-9a-f]{32}$/);
    const form = await formOf(call);
    assert.deepEqual([...form.keys()], ['picture', 'detail']);
    assert.equal(form.get('detail'), 'high'); assert.equal(form.get('picture').name, `picture.${ext}`); assert.equal(form.get('picture').type, type);
    assert.deepEqual(new Uint8Array(await form.get('picture').arrayBuffer()), new Uint8Array(5).fill(7));
  }
  const seeded = await formOf(e().send({ picture: picture(), detail: 'standard', seed: 42 }));
  assert.deepEqual([...seeded.keys()], ['picture', 'detail', 'seed']); assert.equal(seeded.get('seed'), '42');
  assert.throws(() => e().send({ picture: picture('image/gif'), detail: 'standard' }), /JPG, PNG or WebP/);
  assert.throws(() => e().send({ picture: picture('image/png', M.MESH_MAX_PICTURE_BYTES + 1), detail: 'standard' }), /over 10 MB/);
  assert.equal(M.meshPictureProblem(picture('image/png', M.MESH_MAX_PICTURE_BYTES)), '');
  assert.throws(() => e().send({ picture: null, detail: 'standard' }), /Choose a picture/);
  assert.throws(() => e().send({ picture: picture(), detail: 'best' }), /Standard or High/);
  assert.throws(() => e().send({ picture: picture(), detail: 'high', seed: 1.5 }), /whole number/);
});

test('connected or not', () => {
  assert.deepEqual(e().keyCall(), { path: '/v1/effects/keys', init: { method: 'GET' } });
  assert.equal(e().connected({ services: [{ provider: 'modalh3', connected: true }] }), true);
  for (const a of [{ services: [{ provider: 'modalh3', connected: false }] }, { services: [{ provider: 'fal', connected: true }] }, {}, null]) assert.equal(e().connected(a), false);
  assert.match(e().notConnected, /^Your Modal app is not connected: connect it in the main Syok app under Providers \(the same Modal app MiniMax H3 uses\)\.$/);
});

test('the answers to a send: 200, 400, 409, 413, not connected, and one that may have started', () => {
  assert.deepEqual(e().started({ job: JOB, state: 'queued', estimate: {} }), { job: JOB });
  assert.throws(() => e().started({ state: 'queued' }), /may have started/);
  assert.deepEqual(e().refusal(failure(400, { message: 'Choose a picture.' })), { message: 'Choose a picture. Nothing was started.', unsure: false });
  const wait = e().refusal(failure(409, { weights: 'downloading', message: 'The mesh model files are downloading.' }));
  assert.equal(wait.unsure, false);
  assert.match(wait.message, /^The mesh model files are downloading\. No model was started and no graphics card is charged\. Press Make the model again later\.$/);
  assert.match(e().refusal(failure(413, { error: 'That upload is over 96 MB.' })).message, /too big.*nothing was started/);
  assert.deepEqual(e().refusal(failure(400, { error: 'no_key', message: 'Connect your Modal app first.' })), { message: 'Connect your Modal app first. Nothing was started.', unsure: false });
  for (const err of [failure(502, { error: 'Modal took too long.' }), new Error('Failed to fetch')]) {
    const r = e().refusal(err);
    assert.equal(r.unsure, true); assert.match(r.message, /may have started, so look in your Modal dashboard/);
  }
});

test('the status is read from the job\'s paid stage, and only for a mesh job', () => {
  assert.deepEqual(e().poll(JOB), { path: `/v1/effects/modal/mesh/status/${JOB}`, init: { method: 'GET' } });
  const read = (swap) => e().status({ job: JOB, kind: 'mesh', swap });
  assert.deepEqual(read({ state: 'queued' }), { state: 'queued', error: null });
  assert.deepEqual(read({ state: 'generating' }), { state: 'running', error: null });
  assert.deepEqual(read({ state: 'done' }), { state: 'done', error: null });
  assert.deepEqual(read({ state: 'error', message: 'No credit left.' }), { state: 'failed', error: 'No credit left.' });
  assert.throws(() => e().status({ kind: 'film', swap: { state: 'done' } }), /does not know/);
  assert.throws(() => e().status({ error: 'Unknown job.' }), /Unknown job/);
  for (const bad of ['', 'where', '../x', null]) assert.throws(() => e().poll(bad), /bad job code/);
});

test('saving: one call, and only an https link is accepted', () => {
  assert.deepEqual(e().save(JOB), { path: `/v1/effects/modal/mesh/save/${JOB}`, init: { method: 'POST', body: '{}' } });
  assert.equal(e().saved({ file: { url: 'https://me.stand-in.workers.dev/m/a.glb' } }), 'https://me.stand-in.workers.dev/m/a.glb');
  for (const a of [{}, { file: { url: 'http://x/a.glb' } }, { file: {} }]) assert.throws(() => e().saved(a), /did not give a link/);
});

test('the estimate gives the one measured time, says High was not timed, gives the L40S price a second and calls itself an estimate', () => {
  for (const [detail, name] of [['standard', 'Standard'], ['high', 'High']]) {
    const t = e().estimate(detail);
    assert.ok(t.startsWith(`One model at ${name} detail: `), t);
    assert.match(t, detail === 'high' ? /High has not been timed, so no total can be given/ : /took about 90 seconds, which is about US\$0\.08 with the minute the card stays on afterwards, plus the time to start it/);
    assert.ok(t.includes(`L40S graphics card costs US$${GPU_USD_PER_SECOND.L40S} a second`), t);
    assert.match(t, /bills your own account.*monthly free credit may cover it.*estimate, not a price/);
    assert.doesNotMatch(t, /total is/);
  }
});

test('the kept record of a paid run, and the model name', () => {
  const rec = { engine: 'trellis2-modal', job: JOB, name: 'chair (from a picture)', startedAt: 5 };
  assert.deepEqual(M.readMeshJob(JSON.stringify(rec)), rec);
  for (const bad of ['', '{', undefined, JSON.stringify({ ...rec, job: 'x' }), JSON.stringify({ ...rec, engine: 'gone' })]) assert.equal(M.readMeshJob(bad), null);
  assert.equal(M.meshName('my chair.final.PNG'), 'my chair.final (from a picture)');
  assert.equal(M.meshName(''), 'picture (from a picture)');
});

test('the tool book: it changes the world, spends, and a plain sentence opens it', () => {
  const t = toolById('picture-model');
  assert.deepEqual([t.name, t.effect, t.spends, t.where.control], ['Model from a picture', 'changes', true, 'picmesh-box']);
  assert.equal(pickTool('make a 3D model from this picture')?.tool.id, 'picture-model');
  assert.equal(pickTool('build from a photo')?.tool.id, 'start-picture');
  assert.equal(pickTool('make a picture of this')?.tool.id, 'picture-maker');
});
