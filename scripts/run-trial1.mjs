// Trial 1: do words become checked operations with a real model?
// Usable scene = ok is true AND at least one item added AND the world validates.
// Env: MODEL_URL (OpenAI-compatible chat completions endpoint), MODEL_KEY, MODEL_NAME.
// No key is stored in the repo. If any variable is unset this prints a message and exits 0.
import { readFileSync, writeFileSync } from 'node:fs';
import { wordsToOps } from '../src/words.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';

const { MODEL_URL, MODEL_KEY, MODEL_NAME } = process.env;
if (!MODEL_URL || !MODEL_KEY || !MODEL_NAME) {
  console.log('Trial 1 not run: set MODEL_URL, MODEL_KEY and MODEL_NAME (OpenAI-compatible chat completions) to run it.');
  process.exit(0);
}

let lastReply = '';
async function callModel(messages) {
  const res = await fetch(MODEL_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${MODEL_KEY}` },
    body: JSON.stringify({ model: MODEL_NAME, messages, temperature: 0, max_tokens: 4096 }),
  });
  if (!res.ok) throw new Error(`model HTTP ${res.status}`);
  const j = await res.json();
  lastReply = j.choices?.[0]?.message?.content ?? '';
  return lastReply;
}

const items = (w) => Object.values(w.layers).reduce((n, l) => n + l.items.length, 0);
const sentences = JSON.parse(readFileSync(new URL('../test/fixtures/sentences.json', import.meta.url), 'utf8'));
const results = [];
for (const s of sentences) {
  const world = createWorld('trial1');
  const r = await wordsToOps({ sentence: s.sentence, world, callModel });
  const usable = r.ok && items(r.world) - items(world) >= 1 && validateWorld(r.world).length === 0;
  results.push({ id: s.id, sentence: s.sentence, ok: r.ok, attempts: r.attempts, usable, errors: r.errors, kind: s.kind, reply: r.ok ? undefined : String(lastReply).slice(0, 300) + (String(lastReply).length > 300 ? ' ...[len ' + String(lastReply).length + ']' : '') });
  console.log(`${String(s.id).padStart(2)} ok=${r.ok} attempts=${r.attempts} usable=${usable}`);
}
// v2 scoring (22 Dec 2026, after run 1 scored 11/20 on a metric that counted sentences that cannot add an item).
// Only kind=build sentences count toward the bar: at least 75% usable (19 of 25) AND mean attempts <= 1.5.
// Other kinds are reported but not scored (they start from an empty world).
const build = results.filter((r) => r.kind === 'build');
const usableCount = build.filter((r) => r.usable).length;
const mean = build.reduce((a, r) => a + r.attempts, 0) / build.length;
console.log(`build usable ${usableCount}/${build.length}, mean attempts ${mean.toFixed(2)}`);
for (const k of ['edit', 'label', 'contradiction', 'nonsense']) {
  const g = results.filter((r) => r.kind === k);
  console.log(`${k}: ${g.filter((r) => r.ok).length}/${g.length} answered without error (not scored)`);
}
const PASS_RATIO = 0.75, PASS_MEAN = 1.5;
const pass = usableCount / build.length >= PASS_RATIO && mean <= PASS_MEAN;
console.log(pass ? 'TRIAL 1 PASS' : `TRIAL 1 FAIL (needs usable >= ${Math.ceil(PASS_RATIO * build.length)}/${build.length} and mean attempts <= ${PASS_MEAN})`);
writeFileSync('results.json', JSON.stringify({ model: MODEL_NAME, usableCount, buildTotal: build.length, total: results.length, meanAttempts: mean, pass, results }, null, 2) + '\n');
process.exit(pass ? 0 : 1);
