// Prompt size and timing fields. These use a FAKE complete(): they prove sizes and that timing is recorded,
// NOT that the live page got faster. Real latency must be measured on the live page (Done: N changes in X s).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNl, summaryText, RETRY_SUMMARY_CHARS } from '../src/nl.mjs';
import { createBridgeComplete, DEFAULT_MAX_TOKENS } from '../src/nl-bridge.mjs';
import { buildPrompt, COMPACT_SHAPES } from '../src/words.mjs';
import { OP_NAMES } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { createWorld } from '../src/world.mjs';
import { memoryAdapter } from '../src/storage.mjs';

// Before this change: system prompt 5782 chars + world summary ~1100 chars (village ~900). Caps below are the stated limits.
const SYSTEM_CAP = 4200, FIRST_PROMPT_CAP = 5600, RETRY_EXTRA_CAP = 2400;
const good = JSON.stringify([{ op: 'add_item', layer: 'build', id: 'lh-1', kind: 'lighthouse', position: [-10, 0, 0] }]);
const scripted = (...r) => { let i = 0; const seen = []; const f = async (m) => { seen.push(structuredClone(m)); return r[Math.min(i++, r.length - 1)]; }; f.seen = seen; return f; };
const sizeOf = (m) => m.reduce((n, x) => n + x.content.length, 0);

test('system prompt stays under the cap and every op has a compact shape', () => {
  const sys = buildPrompt('x', createWorld('w'))[0].content;
  assert.ok(sys.length < SYSTEM_CAP, `system prompt ${sys.length} chars`);
  assert.deepEqual(Object.keys(COMPACT_SHAPES).sort(), [...OP_NAMES].sort());
});
test('first request (system + world + sentence) is under the cap on a village world', async () => {
  const app = createEditorApp({ adapter: memoryAdapter() }); app.newFromTemplate('village');
  const c = scripted(good);
  const r = await createNl({ store: app.nlStore(), complete: c }).run('add a lighthouse on the left side of the harbour');
  assert.equal(r.ok, true);
  assert.ok(sizeOf(c.seen[0]) < FIRST_PROMPT_CAP, `first prompt ${sizeOf(c.seen[0])} chars`);
  assert.ok(c.seen[0][1].content.includes('add a lighthouse on the left side of the harbour'));
});
test('timing fields: per attempt ms, prompt chars, reply chars, total', async () => {
  let t = 0; const now = () => (t += 50);
  const store = createStore(createWorld('w'));
  const r = await createNl({ store, complete: scripted(good), now }).run('add a lighthouse');
  assert.equal(r.ok, true);
  assert.equal(typeof r.elapsedMs, 'number'); assert.equal(r.timing.totalMs, r.elapsedMs);
  assert.equal(r.timing.attempts.length, 1);
  const a = r.timing.attempts[0];
  assert.deepEqual([a.n, a.ok, a.replyChars], [1, true, good.length]);
  assert.ok(a.ms > 0 && a.promptChars > 0); assert.equal(r.timing.promptChars, a.promptChars);
});
test('failures carry timing too, one record per attempt, maxAttempts still limits tries', async () => {
  const store = createStore(createWorld('w'));
  const c = scripted('nope');
  const r = await createNl({ store, complete: c, maxAttempts: 2 }).run('x');
  assert.equal(r.ok, false); assert.equal(r.attempts, 2); assert.equal(c.seen.length, 2);
  assert.equal(r.timing.attempts.length, 2); assert.equal(r.timing.attempts[1].n, 2);
  const e = await createNl({ store, complete: async () => { const x = new Error('down'); x.friendly = true; throw x; } }).run('x');
  assert.equal(e.ok, false); assert.equal(e.attempts, 1); assert.equal(e.timing.attempts.length, 1); assert.equal(e.timing.attempts[0].ok, false);
});
test('a retry does not resend the whole world, and carries the error', async () => {
  const w = createWorld('big');
  for (let i = 0; i < 400; i++) w.layers.ground.items.push({ id: 'i' + i, kind: 'rock', label: 'hand_made', position: [i, 0, 0] });
  const store = createStore(w);
  const c = scripted('not json', good);
  const r = await createNl({ store, complete: c }).run('add a lighthouse');
  assert.equal(r.ok, true); assert.equal(r.attempts, 2);
  const [first, retry] = c.seen;
  assert.ok(first[1].content.length > 1000);
  assert.ok(retry[1].content.length < RETRY_SUMMARY_CHARS + 200, `retry world part ${retry[1].content.length}`);
  assert.ok(retry.at(-1).content.includes('That failed'));
  assert.ok(sizeOf(retry) - sizeOf(first) < RETRY_EXTRA_CAP);
  assert.ok(retry[1].content.includes('add a lighthouse'));
  assert.ok(r.timing.attempts[1].promptChars < r.timing.attempts[0].promptChars + RETRY_EXTRA_CAP);
});
test('summaryText keeps ids, kinds and positions and respects its cap', () => {
  const w = createWorld('w'); w.layers.build.items.push({ id: 'h1', kind: 'house', position: [3.14159, 0, -7] });
  const t = summaryText(w);
  assert.ok(t.includes('h1 house 3.1,-7') && t.includes('build (1)'));
  for (let i = 0; i < 3000; i++) w.layers.ground.items.push({ id: 'i' + i, kind: 'rock', position: [i, 0, i] });
  assert.ok(summaryText(w, 1500).length <= 1500);
});
test('bridge request: caps reply length by default; model and X-Syok-Mode only when asked', async () => {
  const calls = [];
  const bridge = { signedIn: () => true, isPaid: () => true, api: async (p, o) => { calls.push({ p, o }); return { text: 'x' }; } };
  await createBridgeComplete(bridge)([{ role: 'user', content: 'hi' }]);
  const b0 = JSON.parse(calls[0].o.body);
  assert.equal(calls[0].p, '/v1/chat'); assert.equal(b0.maxTokens, DEFAULT_MAX_TOKENS); assert.ok(!('model' in b0)); assert.equal(calls[0].o.headers, undefined);
  assert.equal(b0.bare, true); assert.equal(b0.privateChat, true);
  await createBridgeComplete(bridge, { model: 'm1', mode: 'smart', maxTokens: 500 })([{ role: 'user', content: 'hi' }]);
  const b1 = JSON.parse(calls[1].o.body);
  assert.deepEqual([b1.model, b1.maxTokens, calls[1].o.headers['X-Syok-Mode']], ['m1', 500, 'smart']);
});
