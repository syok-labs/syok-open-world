import test from 'node:test';
import assert from 'node:assert/strict';
import { shotsFromWorld, transition, setPrompt, setEngine, KEEP_FORMAT, KEEP_VERSION, worldKey, serializeShots, applyKept, keptIsFor, MAX_KEEP_PROMPT } from '../src/film.mjs';

const world = (ids = ['cam-a', 'cam-b']) => ({ layers: { shoot: { duration: 10, items: ids.map((id) => ({ id, kind: 'camera', name: id })), cuts: [] } } });
const fresh = (w = world()) => shotsFromWorld(w);
const worked = () => {
  const [a, b] = fresh();
  const a2 = transition(transition(setPrompt(a, '  Rain on a street '), 'make_draft'), 'approve');
  return [a2, transition(transition(b, 'make_draft'), 'retake')];
};

test('worldKey is the sorted camera ids; no shoot layer or no cameras gives an empty key', () => {
  assert.equal(worldKey(world(['b', 'a'])), 'a|b');
  assert.equal(worldKey({}), ''); assert.equal(worldKey(null), ''); assert.equal(worldKey(world([])), '');
});
test('untouched shots store nothing', () => { assert.equal(serializeShots(world(), fresh()), null); });
test('round trip: state, engine, prompt and draft count come back; the world must be the same', () => {
  const w = world(), text = serializeShots(w, worked());
  assert.ok(keptIsFor(text, w)); assert.ok(!keptIsFor(text, world(['cam-a', 'cam-z'])));
  const r = applyKept(text, w, fresh(w));
  assert.equal(r.restored, 2);
  assert.equal(r.shots[0].status, 'approved'); assert.equal(r.shots[0].prompt, 'Rain on a street'); assert.equal(r.shots[0].takes.length, 1);
  assert.equal(r.shots[1].status, 'retaken');
  assert.deepEqual(r.shots[0].takes[0], { n: 1, engine: 'wan21-vace-modal', size: { width: 960, height: 544, unverified: true, source: 'PLAN.md: engine makes a draft at 960 by 544' }, packageBuilt: true, rendered: false });
  assert.equal(transition(r.shots[1], 'make_draft').status, 'draft');   // restored shots still obey the state rules
});
test('the engine is kept', () => {
  const w = world(), [a] = fresh(w);
  const s = setEngine(transition(transition(a, 'make_draft'), 'retake'), 'alibaba-wan21-vace-plus');
  assert.equal(applyKept(serializeShots(w, [s, fresh(w)[1]]), w, fresh(w)).shots[0].engine, 'alibaba-wan21-vace-plus');
});
test('only plain fields are stored: no takes objects, links, keys or tokens', () => {
  const [a] = worked(); a.clipUrl = 'oss://x'; a.token = 'secret'; a.takes[0].url = 'https://x/y.mp4?Signature=abc';
  const text = serializeShots(world(), [a]);
  assert.ok(!/oss:|https|Signature|secret|token|url/i.test(text));
  assert.deepEqual(Object.keys(JSON.parse(text).shots[0]).sort(), ['cameraId', 'engine', 'prompt', 'status', 'takes']);
});
test('hostile or corrupt stored text is ignored, never thrown on', () => {
  const w = world(), s = fresh(w), good = JSON.parse(serializeShots(w, worked()));
  const bad = [null, undefined, 5, '', 'not json', '{', '[]', 'null', '"x"', '{"format":"other"}', 'x'.repeat(500000),
    JSON.stringify({ ...good, format: 'nope' }), JSON.stringify({ ...good, version: 2 }), JSON.stringify({ ...good, world: 'cam-z' }), JSON.stringify({ ...good, shots: 'x' }),
    JSON.stringify({ ...good, shots: new Array(300).fill(good.shots[0]) })];
  for (const raw of bad) { const r = applyKept(raw, w, s); assert.equal(r.restored, 0); assert.equal(r.shots, s); }
  assert.equal(keptIsFor('{', w), false);
});
test('bad rows are skipped one by one; good rows still apply', () => {
  const w = world(), s = fresh(w), good = JSON.parse(serializeShots(w, worked()));
  const rows = [
    { ...good.shots[0], status: 'bogus' }, { ...good.shots[0], engine: 'evil' }, { ...good.shots[0], takes: -1 }, { ...good.shots[0], takes: 1.5 },
    { ...good.shots[0], takes: 9999 }, { ...good.shots[0], prompt: 5 }, { ...good.shots[0], prompt: 'x'.repeat(MAX_KEEP_PROMPT + 1) },
    { ...good.shots[0], status: 'approved', takes: 0 }, null, 7, 'x', { cameraId: ['cam-a'] },
  ];
  for (const row of rows) { const r = applyKept(JSON.stringify({ ...good, shots: [row, good.shots[1]] }), w, s); assert.equal(r.restored, 1, JSON.stringify(row)); assert.equal(r.shots[0], s[0]); assert.equal(r.shots[1].status, 'retaken'); }
  const proto = applyKept(JSON.stringify({ format: KEEP_FORMAT, version: KEEP_VERSION, world: 'cam-a|cam-b', shots: [{ cameraId: '__proto__', status: 'draft' }] }), w, s);
  assert.equal(proto.restored, 0);
});
test('a shot for a camera that no longer exists is ignored', () => {
  const w = world(), text = serializeShots(w, worked()), w2 = world(['cam-a', 'cam-b']);
  w2.layers.shoot.items.pop();
  assert.equal(applyKept(text, w2, fresh(w2)).restored, 0);   // different camera set, so a different world
});
