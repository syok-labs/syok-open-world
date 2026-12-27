// Clothes and hair by a typed sentence, with no model (src/lookwords.mjs through the director).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIntents, compileIntents } from '../src/director.mjs';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { castLooks } from '../src/look.mjs';

const apply = (w, ops) => applyOperations(w, ops, { internal: true });
const two = () => apply(createWorld('t'), [{ op: 'add_cast', id: 'person-1', kind: 'person', name: 'Mei', position: [0, 0, 0] }, { op: 'add_cast', id: 'person-2', kind: 'person', name: 'Sam', position: [3, 0, 0] }]);
const looks = (w) => castLooks(w.layers.cast.items);
function say(w, sentence, context = {}) {
  const intents = parseIntents(sentence, w);
  assert.equal(intents?.[0]?.do, 'dress', `"${sentence}" is read without a model: ${JSON.stringify(intents)}`);
  const r = compileIntents(w, intents, context);
  assert.ok(r.ok, `${sentence}: ${r.message}`);
  return { world: apply(w, r.ops), message: r.message };
}

test('clothes, hair, hats, carried things, build and height are set by sentence', () => {
  const cases = [
    ['give Mei a red jacket', { top: '#d62828' }], ['Mei wears a blue skirt', { bottom: 'skirt', bottomColour: '#1d4ed8' }], ['make Mei\u2019s hair blonde', { headColour: '#d9b45a' }],
    ['give Mei long black hair', { head: 'long_hair', headColour: '#1c1c1c' }], ['put a sun hat on Mei', { head: 'sun_hat' }], ['change Mei\u2019s shirt to green', { top: '#2e9e44' }],
    ['give Mei a backpack', { carry: 'backpack' }], ['make Mei slim', { build: 'slim' }], ['make Mei 1.9 metres tall', { height: 1.9 }], ['make Mei bald', { head: 'bald' }],
    ['dress Mei in yellow', { top: '#ffd23f' }], ['give Mei a pink dress', { bottom: 'skirt', top: '#ff8fb3', bottomColour: '#ff8fb3' }], ['give Mei an orange shirt and grey trousers', { top: '#f77f00', bottom: 'trousers', bottomColour: '#8a8a8a' }],
  ];
  for (const [sentence, want] of cases) {
    const w = two(), got = looks(say(w, sentence).world);
    for (const [k, v] of Object.entries(want)) assert.equal(got.get('person-1')[k], v, `${sentence}: ${k}`);
    assert.deepEqual(got.get('person-2'), looks(w).get('person-2'), `${sentence} leaves Sam alone`);
  }
});

test('her means the one chosen, everyone means everyone, and taking off and reset work', () => {
  let w = say(two(), 'make her hair red', { selected: 'person-2' }).world;
  assert.equal(looks(w).get('person-2').headColour, '#d62828');
  w = say(w, 'everyone wears white shirts').world;
  assert.deepEqual([...looks(w).values()].map((l) => l.top), ['#f2f2f2', '#f2f2f2']);
  w = say(say(w, 'give Sam a backpack').world, 'take off Sam\u2019s backpack').world;
  assert.equal(looks(w).get('person-2').carry, 'none');
  w = say(w, 'reset Sam\u2019s look').world;
  assert.equal(w.layers.cast.items[1].look, undefined);
  assert.match(compileIntents(w, parseIntents('give her a red jacket', w), {}).message, /Who do you mean/);
});

test('sentences about things that are not people are left alone', () => {
  for (const s of ['make the roof red', 'give me a red car', 'put a bench on the road', 'make the house taller', 'change the sky to orange', 'give Bob a red jacket', 'make her cape softer', 'put a red hat on the table'])
    assert.notEqual(parseIntents(s, two())?.[0]?.do, 'dress', s);
});
