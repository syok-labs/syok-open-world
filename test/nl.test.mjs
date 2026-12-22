import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNl, summarizeWorld } from '../src/nl.mjs';
import { createBridgeComplete } from '../src/nl-bridge.mjs';
import { createVoice } from '../src/voice.mjs';
import { createStore } from '../src/editor/store.mjs';
import { createWorld } from '../src/world.mjs';

const good = JSON.stringify([{ op: 'add_item', layer: 'ground', id: 't1', kind: 'tree' }]);
const scripted = (...r) => { let i = 0; const seen = []; const f = async (m) => { seen.push(structuredClone(m)); return r[Math.min(i++, r.length - 1)]; }; f.seen = seen; return f; };

test('success on first try', async () => {
  const store = createStore(createWorld('w'));
  const r = await createNl({ store, complete: scripted(good) }).run('add a tree');
  assert.deepEqual([r.ok, r.applied, r.attempts, r.error], [true, 1, 1, null]);
  assert.equal(store.getWorld().layers.ground.items.length, 1);
});
test('retry after invalid', async () => {
  const store = createStore(createWorld('w'));
  const c = scripted('[{"op":"explode"}]', good);
  const r = await createNl({ store, complete: c }).run('add a tree');
  assert.equal(r.ok, true); assert.equal(r.attempts, 2);
  assert.ok(c.seen[1].at(-1).content.includes('unknown operation'));
});
test('gives up after maxAttempts, store unchanged', async () => {
  const store = createStore(createWorld('w')); const before = JSON.stringify(store.getWorld());
  const r = await createNl({ store, complete: scripted('nope'), maxAttempts: 2 }).run('x');
  assert.equal(r.ok, false); assert.equal(r.attempts, 2); assert.ok(r.error);
  assert.equal(JSON.stringify(store.getWorld()), before); assert.equal(store.canUndo(), false);
});
test('summary size cap and prompt uses summary', async () => {
  const w = createWorld('big');
  for (let i = 0; i < 2000; i++) w.layers.ground.items.push({ id: 'i' + i, kind: 'rock', label: 'hand_made', position: [i, 0, 0] });
  const s = summarizeWorld(w, 3000);
  assert.ok(JSON.stringify(s).length <= 3000); assert.equal(s.layers.ground.count, 2000);
  const store = createStore(w); const c = scripted(JSON.stringify([{ op: 'add_item', layer: 'ground', id: 'new1', kind: 'tree' }]));
  const r = await createNl({ store, complete: c, summaryChars: 3000 }).run('add');
  assert.equal(r.ok, true); assert.ok(c.seen[0][1].content.length < 4000);
});
test('empty sentence refused', async () => {
  const r = await createNl({ store: createStore(createWorld()), complete: scripted(good) }).run('  ');
  assert.equal(r.ok, false);
});
test('friendly error from complete is passed through, store unchanged', async () => {
  const store = createStore(createWorld());
  const bridge = { signedIn: () => false, isPaid: () => true, api: async () => ({}) };
  const r = await createNl({ store, complete: createBridgeComplete(bridge) }).run('add a tree');
  assert.equal(r.ok, false); assert.match(r.error, /sign in/i); assert.equal(store.canUndo(), false);
});
test('bridge complete: success, route and body', async () => {
  let call;
  const bridge = { signedIn: () => true, isPaid: () => true, api: async (p, o) => { call = [p, JSON.parse(o.body)]; return { text: good }; } };
  assert.equal(await createBridgeComplete(bridge)([{ role: 'user', content: 'hi' }]), good);
  assert.equal(call[0], '/v1/chat'); assert.equal(call[1].privateChat, true); assert.equal(call[1].messages[0].content, 'hi');
});
test('bridge complete: not paid, 401, 402, network, empty are friendly', async () => {
  const mk = (api, extra = {}) => createBridgeComplete({ signedIn: () => true, isPaid: () => true, api, ...extra });
  await assert.rejects(createBridgeComplete({ signedIn: () => true, isPaid: () => false, api: async () => ({}) })([]), (e) => e.friendly && /paid/i.test(e.message));
  await assert.rejects(mk(async () => { throw Object.assign(new Error('x'), { status: 401 }); })([]), (e) => e.code === 'signed_out');
  await assert.rejects(mk(async () => { throw Object.assign(new Error('x'), { status: 402 }); })([]), (e) => e.code === 'not_paid');
  await assert.rejects(mk(async () => { throw new TypeError('Failed to fetch'); })([]), (e) => e.friendly && e.code === 'network' && !/Failed to fetch/.test(e.message));
  await assert.rejects(mk(async () => ({ text: '  ' }))([]), (e) => e.code === 'empty');
  await assert.rejects(createBridgeComplete(null)([]), (e) => e.friendly);
});
test('voice unsupported', async () => {
  const v = createVoice({ root: {} });
  assert.equal(v.supported, false);
  const r = await v.listen(); assert.equal(r.ok, false); assert.match(r.error, /not supported/i);
});
test('voice with fake recognizer: result, error, end', async () => {
  const mkRoot = (fire) => ({ SpeechRecognition: class { start() { setTimeout(() => fire(this), 0); } } });
  const ok = await createVoice({ root: mkRoot((r) => r.onresult({ results: [[{ transcript: ' add a tree ' }]] })) }).listen();
  assert.deepEqual(ok, { ok: true, text: 'add a tree' });
  const bad = await createVoice({ root: mkRoot((r) => r.onerror({ error: 'not-allowed' })) }).listen();
  assert.equal(bad.ok, false); assert.match(bad.error, /permission/i);
  const ended = await createVoice({ root: mkRoot((r) => r.onend()) }).listen();
  assert.equal(ended.ok, false);
});
