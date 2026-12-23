import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScreenplay, mergeImport, normalizeBible, checkBible, emptyBible, setBibleOp, MAX_CHARACTERS, MAX_LOCATIONS, MAX_SCENES, MAX_INPUT, MAX_NAME, MAX_TEXT, MAX_STYLE } from '../src/bible.mjs';
import { createWorld, validateWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { applyOperations, checkOperation, OP_NAMES, OP_SHAPES } from '../src/ops.mjs';
import { COMPACT_SHAPES } from '../src/words.mjs';
import { summaryText } from '../src/nl.mjs';
import { createEditorApp } from '../src/editor/app.mjs';

const SCRIPT = `Title: Test

INT. KITCHEN - NIGHT

Anna stirs a pot.

ANNA
(quietly)
Is it ready?

BOB (V.O.)
Almost.
Really.

CUT TO:

EXT. STREET - DAY

Rain.

@mcDonald
Hi.

INT. KITCHEN - DAY

ANNA
Again.
`;
const I = { internal: true };

test('parser: scenes, headings, action, dialogue per character, parentheticals and transitions', () => {
  const p = parseScreenplay(SCRIPT);
  assert.deepEqual(p.scenes.map((s) => s.heading), ['', 'INT. KITCHEN - NIGHT', 'EXT. STREET - DAY', 'INT. KITCHEN - DAY']);
  const k = p.scenes[1];
  assert.deepEqual(k.action, ['Anna stirs a pot.', 'CUT TO:']);
  assert.deepEqual(k.dialogue, [{ character: 'Anna', lines: ['Is it ready?'] }, { character: 'Bob', lines: ['Almost.', 'Really.'] }]);
  assert.deepEqual(p.characters, ['Anna', 'Bob', 'mcDonald']);
  assert.deepEqual(p.locations, ['Kitchen', 'Street']);
  assert.equal(p.truncated, false);
});
test('parser: empty, blank, non-string and no-heading input', () => {
  for (const v of ['', '   \n\n', null, undefined, 42, {}]) assert.deepEqual(parseScreenplay(v), { scenes: [], characters: [], locations: [], truncated: false });
  const p = parseScreenplay('just some words\nand more\n\nJOE\nhello there');
  assert.equal(p.scenes.length, 1); assert.equal(p.scenes[0].heading, '');
  assert.deepEqual(p.characters, ['Joe']); assert.deepEqual(p.locations, []);
});
test('parser: a heading needs a blank line before it; INTENSE is not INT.; forced heading with a dot', () => {
  const p = parseScreenplay('INTENSE stare.\n\nINT HOUSE\n\n.SNIPER NEST - DAWN\n\nX');
  assert.deepEqual(p.scenes.map((s) => s.heading), ['', 'INT HOUSE', 'SNIPER NEST - DAWN']);
  assert.deepEqual(p.locations, ['House', 'Sniper Nest']);
});
test('parser: hostile text: control characters, direction overrides, huge lines, huge input, thousands of scenes and names', () => {
  const p = parseScreenplay('INT. \u0007BELL\u202e ROOM\u0000 - DAY\n\n\u0001EVE\u200b\nhi\u0008 there\n');
  assert.equal(p.scenes[0].heading, 'INT. BELL ROOM - DAY');
  assert.deepEqual(p.characters, ['Eve']); assert.deepEqual(p.scenes[0].dialogue, [{ character: 'Eve', lines: ['hi there'] }]);
  const big = parseScreenplay('x'.repeat(5e6));
  assert.equal(big.truncated, true); assert.ok(big.scenes[0].action[0].length <= 500);
  const many = parseScreenplay(Array.from({ length: 5000 }, (_, i) => `INT. PLACE ${i} - DAY\n\nPERSON ${i}\nline`).join('\n\n'));
  assert.ok(many.scenes.length <= MAX_SCENES); assert.ok(many.characters.length <= MAX_CHARACTERS); assert.ok(many.locations.length <= MAX_LOCATIONS);
  assert.equal(many.truncated, true);
  const long = parseScreenplay('A'.repeat(300) + '\nhello');
  assert.deepEqual(long.characters, []);                 // a name longer than 40 characters is not a cue
  const spam = parseScreenplay('\n\nHERO\n' + 'x\n'.repeat(5000));
  assert.ok(spam.scenes[0].dialogue[0].lines.length <= 200);
  for (const s of ['<script>alert(1)</script>', '{"__proto__":{"x":1}}', 'constructor\n\nPROTO\n__proto__']) assert.doesNotThrow(() => parseScreenplay(s));
  assert.equal(({}).x, undefined);
  assert.ok(MAX_INPUT >= 100000);
});
test('parser: transitions and lines ending in punctuation are not characters; same name in a different case is one character', () => {
  const p = parseScreenplay('INT. A - DAY\n\nFADE OUT.\n\nSMASH CUT TO:\n\nWHAT!\nsome text\n\nann\nlower\n\nANN\nupper\n\nAnn\nmixed');
  assert.deepEqual(p.characters, ['Ann']);
});
test('Bible: normalize cleans, dedupes, caps and gives ids; check agrees', () => {
  const n = normalizeBible({ characters: [{ name: ' Anna\u0007 ', description: 'x'.repeat(999), look: 'red\u202e coat' }, { name: 'anna' }, { name: '' }, null, 7, { name: 'B'.repeat(200), id: 'c1' }], locations: [{ name: 'Pier', link: 'cam-1', note: 'n' }], style: 'a\r\nb\u0000' + 'z'.repeat(5000) });
  assert.equal(n.characters.length, 2);
  assert.equal(n.characters[0].name, 'Anna'); assert.equal(n.characters[0].description.length, MAX_TEXT); assert.equal(n.characters[0].look, 'red coat');
  assert.equal(n.characters[1].name.length, MAX_NAME); assert.notEqual(n.characters[0].id, n.characters[1].id);
  assert.equal(n.style.length, MAX_STYLE); assert.ok(n.style.startsWith('a\nb'));
  assert.equal(checkBible(n), null);
  assert.equal(checkBible(normalizeBible(undefined)), null);
  assert.equal(checkBible(normalizeBible('nope')), null);
  const lots = normalizeBible({ characters: Array.from({ length: 500 }, (_, i) => ({ name: 'c' + i })), locations: Array.from({ length: 500 }, (_, i) => ({ name: 'l' + i })) });
  assert.equal(lots.characters.length, MAX_CHARACTERS); assert.equal(lots.locations.length, MAX_LOCATIONS);
});
test('Bible check refuses bad shapes', () => {
  const ok = { characters: [{ id: 'c1', name: 'A' }], locations: [], style: '' };
  assert.equal(checkBible(ok), null);
  const bad = [null, [], { ...ok, extra: 1 }, { ...ok, style: 3 }, { ...ok, characters: 'x' }, { ...ok, characters: [{ id: 'c1' }] }, { ...ok, characters: [{ id: 'c1', name: 'A' }, { id: 'c1', name: 'B' }] },
    { ...ok, characters: [{ id: 'c1', name: 'A' }, { id: 'c2', name: 'a' }] }, { ...ok, characters: [{ id: 'bad id!', name: 'A' }] }, { ...ok, characters: [{ id: 'c1', name: 'A', hair: 'x' }] },
    { ...ok, characters: [{ id: 'c1', name: 'A', look: 5 }] }, { ...ok, characters: [{ id: 'c1', name: 'A', look: 'a\u0000b' }] }, { ...ok, style: 'a\u0000' }, { ...ok, style: 'x'.repeat(MAX_STYLE + 1) },
    { ...ok, locations: [{ id: 'c1', name: 'Same id as a character' }] }, { ...ok, locations: [{ id: 'l1', name: 'P', link: 'x'.repeat(81) }] }];
  for (const b of bad) assert.equal(typeof checkBible(b), 'string', JSON.stringify(b)?.slice(0, 60));
});
test('import merge: adds new names only, keeps edits, reports counts', () => {
  const base = normalizeBible({ characters: [{ name: 'Anna', description: 'the cook' }], locations: [], style: 'noir' });
  const r = mergeImport(base, parseScreenplay(SCRIPT));
  assert.deepEqual(r.bible.characters.map((c) => c.name), ['Anna', 'Bob', 'mcDonald']);
  assert.equal(r.bible.characters[0].description, 'the cook'); assert.equal(r.bible.style, 'noir');
  assert.deepEqual([r.addedCharacters, r.addedLocations, r.skipped], [2, 2, 1]);
  const again = mergeImport(r.bible, parseScreenplay(SCRIPT));
  assert.deepEqual([again.addedCharacters, again.addedLocations], [0, 0]); assert.deepEqual(again.bible, r.bible);
  assert.equal(checkBible(r.bible), null);
  assert.deepEqual(mergeImport(undefined, undefined).bible, emptyBible());
});
test('world: a world with no Bible loads and saves unchanged; a Bible round-trips; a bad Bible is refused', () => {
  const w = createWorld('Old');
  assert.deepEqual(validateWorld(w), []); assert.ok(!('bible' in loadWorld(saveWorld(w))));
  const w2 = { ...w, bible: normalizeBible({ characters: [{ name: 'A', look: 'tall' }], locations: [{ name: 'Pier', link: 'gone' }], style: 's' }) };
  assert.deepEqual(loadWorld(saveWorld(w2)).bible, w2.bible);
  assert.ok(validateWorld({ ...w, bible: { characters: 1 } }).length > 0);
  assert.throws(() => loadWorld(JSON.stringify({ ...w, bible: [] })), /bible/);
});
test('set_bible is an internal op: not offered to words, refused without internal, replaces the whole Bible, rejects bad fields', () => {
  assert.ok(!OP_NAMES.includes('set_bible') && !('set_bible' in OP_SHAPES) && !('set_bible' in COMPACT_SHAPES));
  const op = setBibleOp({ characters: [{ name: 'A' }], locations: [], style: '' });
  assert.match(checkOperation(op), /unknown operation/);
  assert.throws(() => applyOperations(createWorld('N'), [op]), /unknown operation/);
  const w = applyOperations(createWorld('N'), [op], I);
  assert.equal(w.bible.characters[0].name, 'A'); assert.deepEqual(validateWorld(w), []);
  const w2 = applyOperations(w, [setBibleOp(emptyBible())], I);
  assert.deepEqual(w2.bible.characters, []);
  assert.match(checkOperation({ op: 'set_bible' }, I), /bible/);
  assert.match(checkOperation({ op: 'set_bible', bible: emptyBible(), more: 1 }, I), /unknown field/);
  assert.match(checkOperation({ op: 'set_bible', bible: { characters: [{ id: 'c1', name: 'A' }, { id: 'c1', name: 'B' }], locations: [], style: '' } }, I), /twice/);
  const dirty = applyOperations(createWorld('N'), [{ op: 'set_bible', bible: emptyBible() }], I);
  assert.deepEqual(dirty.bible, emptyBible());
});
test('app: setBible is ONE undo step, redo works, other edits do not touch the Bible', async () => {
  const app = createEditorApp({});
  assert.deepEqual(app.bible(), emptyBible());
  const before = app.nlStore().getWorld();
  const r = app.setBible(setBibleOp({ characters: [{ name: 'Anna', description: 'cook' }], locations: [{ name: 'Pier', link: 'x' }], style: 'warm' }));
  assert.equal(r.ok, true); assert.equal(app.bible().characters.length, 1);
  assert.equal(app.setBible({ op: 'add_item' }).ok, false);
  assert.equal(app.setBible({ op: 'set_bible', bible: { characters: 5 } }).ok, false);
  app.undo(); assert.deepEqual(app.bible(), emptyBible()); assert.deepEqual(app.nlStore().getWorld(), before);
  app.redo(); assert.equal(app.bible().style, 'warm');
});
test('words feature: the world summary the model sees (nl.mjs) does not carry the Bible, so prompt sizes are unchanged', () => {
  const w = applyOperations(createWorld('N'), [setBibleOp({ characters: [{ name: 'Zed Unique' }], locations: [], style: 'Unique style words' })], I);
  assert.equal(summaryText(w), summaryText(createWorld('N')));
  assert.ok(!summaryText(w).includes('Zed Unique'));
});
