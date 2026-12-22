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

import { KINDS } from '../src/kinds.mjs';
import { TOOLS } from '../src/terrain.mjs';
import { WEATHER } from '../src/sky.mjs';
import { readFileSync } from 'node:fs';

test('system prompt lists every kind with every parameter and range, and the terrain and sky ops', () => {
  const sys = buildPrompt('x', createWorld('w'))[0].content;
  for (const k of Object.values(KINDS)) {
    assert.ok(sys.includes(`- ${k.name}:`), `kind ${k.name} missing`);
    for (const p of k.params) assert.ok(sys.includes(`${p.name} ${p.min}..${p.max} (default ${p.default})`), `${k.name}.${p.name} missing`);
  }
  for (const n of ['terrain_create', 'terrain_brush', 'set_sky', 'set_params', 'rotate_item', 'move_item']) assert.ok(sys.includes(n), n);
  for (const t of TOOLS) assert.ok(sys.includes(`"${t}"`), t);
  for (const w of WEATHER) assert.ok(sys.includes(`"${w}"`), w);
});
test('model-facing loop refuses a misspelled kind, feeds the error back, then accepts the fix', async () => {
  const bad = JSON.stringify([{ op: 'add_item', layer: 'build', id: 'h', kind: 'cottage' }]);
  const fix = JSON.stringify([{ op: 'add_item', layer: 'build', id: 'h', kind: 'house', params: { width: 9 }, rotationY: 45 }]);
  const m = scripted(bad, fix);
  const r = await wordsToOps({ sentence: 's', world: createWorld(), callModel: m });
  assert.equal(r.ok, true); assert.equal(r.attempts, 2);
  assert.ok(m.seen[1].at(-1).content.includes('unknown kind "cottage"'));
  assert.deepEqual(r.world.layers.build.items[0].params, { width: 9 });
});
test('every kind is reachable through the words loop', async () => {
  for (const name of Object.keys(KINDS)) {
    const r = await wordsToOps({ sentence: 's', world: createWorld(), callModel: scripted(JSON.stringify([{ op: 'add_item', layer: 'build', id: 'a', kind: name }])) });
    assert.equal(r.ok, true, name); assert.equal(r.attempts, 1);
  }
});
test('sentences fixture: ids unique, 10+ new build sentences present, trial pass bar untouched', () => {
  const s = JSON.parse(readFileSync(new URL('./fixtures/sentences.json', import.meta.url), 'utf8'));
  assert.equal(new Set(s.map((x) => x.id)).size, s.length);
  assert.ok(s.filter((x) => x.kind === 'build' && x.id >= 33).length >= 10);
  const script = readFileSync(new URL('../scripts/run-trial1.mjs', import.meta.url), 'utf8');
  assert.ok(script.includes('PASS_RATIO = 0.75, PASS_MEAN = 1.5'));
});
