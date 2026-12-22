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

async function callModel(messages) {
  const res = await fetch(MODEL_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${MODEL_KEY}` },
    body: JSON.stringify({ model: MODEL_NAME, messages, temperature: 0 }),
  });
  if (!res.ok) throw new Error(`model HTTP ${res.status}`);
  const j = await res.json();
  return j.choices?.[0]?.message?.content ?? '';
}

const items = (w) => Object.values(w.layers).reduce((n, l) => n + l.items.length, 0);
const sentences = JSON.parse(readFileSync(new URL('../test/fixtures/sentences.json', import.meta.url), 'utf8'));
const results = [];
for (const s of sentences) {
  const world = createWorld('trial1');
  const r = await wordsToOps({ sentence: s.sentence, world, callModel });
  const usable = r.ok && items(r.world) - items(world) >= 1 && validateWorld(r.world).length === 0;
  results.push({ id: s.id, sentence: s.sentence, ok: r.ok, attempts: r.attempts, usable, errors: r.errors });
  console.log(`${String(s.id).padStart(2)} ok=${r.ok} attempts=${r.attempts} usable=${usable}`);
}
const usableCount = results.filter((r) => r.usable).length;
const mean = results.reduce((a, r) => a + r.attempts, 0) / results.length;
console.log(`usable ${usableCount}/${results.length}, mean attempts ${mean.toFixed(2)}`);
// Pass bar, fixed by the owner before the run (22 Dec 2026): at least 15 of 20 usable AND mean attempts <= 1.5.
const PASS_USABLE = 15, PASS_MEAN = 1.5;
const pass = usableCount >= PASS_USABLE && mean <= PASS_MEAN;
console.log(pass ? 'TRIAL 1 PASS' : `TRIAL 1 FAIL (needs usable >= ${PASS_USABLE} and mean attempts <= ${PASS_MEAN})`);
writeFileSync('results.json', JSON.stringify({ model: MODEL_NAME, usableCount, total: results.length, meanAttempts: mean, pass, results }, null, 2) + '\n');
process.exit(pass ? 0 : 1);
