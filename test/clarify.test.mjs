import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clarify, withChoice, RULES, MAX_SENTENCE } from '../src/clarify.mjs';
import { buildPrompt } from '../src/words.mjs';
import { createWorld } from '../src/world.mjs';

const ask = (s) => clarify(s);
test('empty and non-text input asks nothing (the controller already refuses an empty sentence)', () => {
  for (const s of ['', '   ', null, undefined, 5, {}, '!!!', '...']) assert.equal(ask(s), null, String(s));
});
test('one word asks one question with 3 choices; a known kind is named plainly, an unknown word is quoted', () => {
  const q = ask('tree');
  assert.equal(q.rule, 'one_word'); assert.equal(q.question, 'What should I do with tree?'); assert.equal(q.choices.length, 3);
  assert.equal(q.choices[0].append, 'Add a tree in the middle of the world.');
  assert.match(q.choices[1].append, /^Add three trees in a row/);
  assert.equal(ask('Bush').choices[1].append.startsWith('Add three bushes'), true);
  assert.equal(ask('lighthouses').choices[0].append, 'Add a lighthouse in the middle of the world.');
  assert.match(ask('xyzzy').question, /“xyzzy”/);
});
test('vague place: "there", "here", "somewhere" with an add verb and no place asks Where, with 4 choices', () => {
  for (const s of ['add a tree there', 'put a house somewhere', 'build a bridge over here', 'place a lamp anywhere']) {
    const q = ask(s); assert.equal(q?.rule, 'place', s); assert.equal(q.question, 'Where should it go?'); assert.equal(q.choices.length, 4);
  }
});
test('move without a way or a distance asks Which way, with 4 choices', () => {
  for (const s of ['move it', 'move the house', 'push the boat', 'nudge the tent']) { const q = ask(s); assert.equal(q?.rule, 'direction', s); assert.equal(q.choices.length, 4); }
});
test('bigger or smaller with no amount asks How much; the choices follow the direction', () => {
  const big = ask('make the tower taller'), small = ask('make the tower smaller');
  assert.equal(big.rule, 'size'); assert.equal(small.rule, 'size');
  assert.ok(big.choices.every((c) => /bigger|twice|three times/.test(c.append)));
  assert.ok(small.choices.every((c) => /smaller|half|third/.test(c.append)));
});
test('a sentence that already says where, how much or how many is never asked', () => {
  for (const s of ['add a lighthouse on the left', 'add a tree there on the left', 'move the house to the left', 'move the house 5 metres', 'make the tower twice as tall', 'make it 30 percent bigger',
    'add a house at 10, 5', 'add two trees near the pond', 'put a tent somewhere near the pond', 'add a lighthouse', 'remove the boat', 'add trees along the road', 'make it bigger and smaller']) assert.equal(ask(s), null, s);
});
test('every question has 2 to 4 short choices, each with a label and an appended sentence; the rule names are the documented ones', () => {
  const samples = ['tree', 'xyz', 'add a tree there', 'move it', 'make it bigger', 'make it smaller'];
  for (const s of samples) {
    const q = ask(s);
    assert.ok(RULES.includes(q.rule));
    assert.ok(q.choices.length >= 2 && q.choices.length <= 4, s);
    assert.ok(q.question.length <= 60, q.question);
    for (const c of q.choices) { assert.ok(c.label.length > 0 && c.label.length <= 24, c.label); assert.ok(c.append.length > 0 && c.append.length <= 90, c.append); }
    assert.equal(new Set(q.choices.map((c) => c.label)).size, q.choices.length);
  }
});
test('a picked choice is appended to the prompt; an unknown choice or text leaves it alone; the words box limit holds', () => {
  const q = ask('add a tree there');
  assert.equal(withChoice('  add a tree there ', q.choices[1]), 'add a tree there Put it on the left side.');
  assert.equal(withChoice('add a tree there', null), 'add a tree there');
  assert.equal(withChoice('add a tree there', { label: 'x' }), 'add a tree there');
  assert.equal(withChoice(undefined, q.choices[0]), q.choices[0].append);
  assert.equal(withChoice('x'.repeat(600), q.choices[0]).length, MAX_SENTENCE);
});
test('after a pick the sentence is no longer vague, so the same question is not asked twice', () => {
  for (const s of ['tree', 'add a tree there', 'move it', 'make it bigger', 'make it smaller', 'shrink the house']) {
    const q = ask(s);
    for (const c of q.choices) assert.equal(ask(withChoice(s, c)), null, `${s} + ${c.label}`);
  }
});
test('deterministic and pure: the same sentence gives the same answer, and nothing is read from a world or the network', () => {
  for (const s of ['tree', 'add a tree there', 'move it', 'make it bigger']) assert.deepEqual(ask(s), ask(s));
  const src = readFileSync(new URL('../src/clarify.mjs', import.meta.url), 'utf8');
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|Math\.random|Date\.now|import\s*\()/.test(src));
  assert.deepEqual([...src.matchAll(/^import .* from '(.*)';/gm)].map((m) => m[1]), ['./kinds.mjs']);
});
test('the words prompt is not touched by the question: same prompt for the same sentence and world', () => {
  const w = createWorld('w');
  assert.deepEqual(buildPrompt('add a tree there', w), buildPrompt('add a tree there', w));
});
