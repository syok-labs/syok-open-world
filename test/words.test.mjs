import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt, extractJson, wordsToOps } from '../src/words.mjs';
import { createWorld } from '../src/world.mjs';
import { OP_NAMES } from '../src/ops.mjs';

const good = [{ op: 'add_item', layer: 'ground', id: 't1', kind: 'tree' }];
const scripted = (...replies) => { let i = 0; const seen = []; const f = async (m) => { seen.push(structuredClone(m)); return replies[Math.min(i++, replies.length - 1)]; }; f.seen = seen; return f; };

test('prompt lists every op from ops.mjs and the world', () => {
  const [sys, user] = buildPrompt('add a tree', createWorld('w'));
  for (const n of OP_NAMES) assert.ok(sys.content.includes(n));
  assert.ok(user.content.includes('add a tree') && user.content.includes('syok-open-world'));
});
test('clean JSON', async () => {
  const r = await wordsToOps({ sentence: 's', world: createWorld(), callModel: scripted(JSON.stringify(good)) });
  assert.equal(r.ok, true); assert.equal(r.attempts, 1); assert.equal(r.world.layers.ground.items.length, 1);
});
test('fenced JSON', async () => {
  const r = await wordsToOps({ sentence: 's', world: createWorld(), callModel: scripted('```json\n' + JSON.stringify(good) + '\n```') });
  assert.equal(r.ok, true);
});
test('prose around JSON', async () => {
  const r = await wordsToOps({ sentence: 's', world: createWorld(), callModel: scripted('Sure! Here you go: ' + JSON.stringify(good) + ' Hope that helps [really].') });
  assert.equal(r.ok, true);
});
test('invalid op then fixed on retry, error text fed back', async () => {
  const m = scripted('[{"op":"explode","layer":"ground"}]', JSON.stringify(good));
  const r = await wordsToOps({ sentence: 's', world: createWorld(), callModel: m });
  assert.equal(r.ok, true); assert.equal(r.attempts, 2); assert.equal(r.errors.length, 1);
  const last = m.seen[1].at(-1).content;
  assert.ok(last.includes('unknown operation "explode"'));
});
test('never valid -> ok:false after retries', async () => {
  const r = await wordsToOps({ sentence: 's', world: createWorld(), callModel: scripted('not json at all'), maxRetries: 2 });
  assert.equal(r.ok, false); assert.equal(r.attempts, 3); assert.equal(r.errors.length, 3);
});
test('original world never mutated', async () => {
  const w = createWorld(); const before = JSON.stringify(w);
  const r = await wordsToOps({ sentence: 's', world: w, callModel: scripted(JSON.stringify(good)) });
  assert.equal(JSON.stringify(w), before); assert.notEqual(r.world, w);
  await wordsToOps({ sentence: 's', world: w, callModel: scripted('nope'), maxRetries: 0 });
  assert.equal(JSON.stringify(w), before);
});
test('extractJson handles brackets inside strings', () => {
  assert.deepEqual(extractJson('x [{"a":"]"}] y'), [{ a: ']' }]);
});
