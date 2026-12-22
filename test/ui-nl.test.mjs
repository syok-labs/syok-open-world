import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNlController, READY_MESSAGE } from '../src/editor/ui-nl.mjs';
import { createNl } from '../src/nl.mjs';
import { createBridgeComplete } from '../src/nl-bridge.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { memoryAdapter } from '../src/storage.mjs';

const phases = (c) => { const p = []; c.subscribe((s) => p.push(s.phase)); return p; };
const lighthouse = JSON.stringify([{ op: 'add_item', layer: 'build', id: 'lh-1', kind: 'lighthouse', position: [0, 0, 0] }]);

test('starts idle with a ready message', () => {
  const c = createNlController({ nl: { run: async () => ({}) } });
  assert.deepEqual([c.state().phase, c.state().message], ['idle', READY_MESSAGE]);
  assert.equal(c.voiceSupported, false);
});
test('success goes working -> done with the honest message', async () => {
  const c = createNlController({ nl: { run: async () => ({ ok: true, applied: 3 }) } }); const p = phases(c);
  assert.equal((await c.submit(' add trees ')).ok, true);
  assert.deepEqual(p, ['working', 'done']); assert.equal(c.state().message, 'Done: 3 changes. Undo reverses it.');
  const one = createNlController({ nl: { run: async () => ({ ok: true, applied: 1 }) } }); await one.submit('x');
  assert.equal(one.state().message, 'Done: 1 change. Undo reverses it.');
});
test('status line shows the measured time when nl.run reports elapsedMs', async () => {
  const c = createNlController({ nl: { run: async () => ({ ok: true, applied: 3, elapsedMs: 4210 }) } }); await c.submit('x');
  assert.equal(c.state().message, 'Done: 3 changes in 4.2 s. Undo reverses it.');
  const one = createNlController({ nl: { run: async () => ({ ok: true, applied: 1, elapsedMs: 60400 }) } }); await one.submit('x');
  assert.equal(one.state().message, 'Done: 1 change in 60.4 s. Undo reverses it.');
});
test('trimmed sentence is passed to nl.run', async () => {
  let got; const c = createNlController({ nl: { run: async (s) => { got = s; return { ok: true, applied: 1 }; } } });
  await c.submit('  hi  '); assert.equal(got, 'hi');
});
test('nl error text is shown as is; a throw becomes a friendly message', async () => {
  const c = createNlController({ nl: { run: async () => ({ ok: false, error: 'Please sign in to Syok AI to use words and voice.' }) } });
  await c.submit('x'); assert.deepEqual([c.state().phase, c.state().message], ['error', 'Please sign in to Syok AI to use words and voice.']);
  const t = createNlController({ nl: { run: async () => { throw new Error('boom secret'); } } });
  await t.submit('x'); assert.equal(t.state().phase, 'error'); assert.ok(!/boom/.test(t.state().message));
});
test('empty input is an error and does not call nl', async () => {
  let n = 0; const c = createNlController({ nl: { run: async () => { n++; return { ok: true, applied: 1 }; } } });
  assert.equal((await c.submit('   ')).ok, false); assert.equal(n, 0); assert.equal(c.state().phase, 'error');
});
test('a second submit while working is ignored', async () => {
  let release, n = 0; const c = createNlController({ nl: { run: () => { n++; return new Promise((r) => { release = r; }); } } });
  const first = c.submit('a'); assert.equal((await c.submit('b')).ignored, true);
  release({ ok: true, applied: 1 }); await first; assert.equal(n, 1); assert.equal(c.state().phase, 'done');
});
test('voice: unsupported, success, failure', async () => {
  const none = createNlController({ nl: { run: async () => ({}) } });
  assert.equal((await none.listen()).ok, false); assert.match(none.state().message, /not supported/);
  const ok = createNlController({ nl: { run: async () => ({}) }, voice: { supported: true, listen: async () => ({ ok: true, text: 'add a tree' }) } });
  assert.equal(ok.voiceSupported, true); assert.deepEqual(await ok.listen(), { ok: true, text: 'add a tree' });
  const bad = createNlController({ nl: { run: async () => ({}) }, voice: { supported: true, listen: async () => ({ ok: false, error: 'Microphone permission was denied.' }) } });
  assert.equal((await bad.listen()).ok, false); assert.equal(bad.state().message, 'Microphone permission was denied.');
});
test('end to end with the real app: signed out, then signed in; undo reverses it', async () => {
  const app = createEditorApp({ adapter: memoryAdapter() });
  const count = () => app.getScene().meshes.length;
  const before = count();
  const out = createNlController({ nl: createNl({ store: app.nlStore(), complete: createBridgeComplete({ signedIn: () => false, isPaid: () => true, api: async () => ({}) }) }) });
  await out.submit('add a lighthouse'); assert.match(out.state().message, /sign in/i); assert.equal(count(), before); assert.equal(app.canUndo(), false);
  const unpaid = createNlController({ nl: createNl({ store: app.nlStore(), complete: createBridgeComplete({ signedIn: () => true, isPaid: () => false, api: async () => ({}) }) }) });
  await unpaid.submit('add a lighthouse'); assert.match(unpaid.state().message, /paid/i);
  const net = createNlController({ nl: createNl({ store: app.nlStore(), complete: createBridgeComplete({ signedIn: () => true, isPaid: () => true, api: async () => { throw new TypeError('Failed to fetch'); } }) }) });
  await net.submit('add a lighthouse'); assert.match(net.state().message, /Could not reach/);
  const inn = createNlController({ nl: createNl({ store: app.nlStore(), complete: createBridgeComplete({ signedIn: () => true, isPaid: () => true, api: async () => ({ text: lighthouse }) }) }) });
  await inn.submit('add a lighthouse');
  assert.match(inn.state().message, /^Done: 1 change in \d+\.\d s\. Undo reverses it\.$/); assert.ok(count() > before);
  app.undo(); assert.equal(count(), before);
  app.newFromTemplate('village'); // the store view follows a swapped world
  const b2 = count(); await inn.submit('again'); assert.ok(count() > b2);
});
