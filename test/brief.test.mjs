import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkBible, normalizeBible, mergeImport, parseScreenplay } from '../src/bible.mjs';
import * as B from '../src/bible.mjs';
import { guardKeep, briefPromptText, describesWanted, BRIEF_PROMPT_MAX } from '../src/brief.mjs';
import { applyOperations } from '../src/ops.mjs';
import { buildTemplate } from '../src/templates.mjs';
import { saveWorld, loadWorld } from '../src/world.mjs';
import { createStore } from '../src/editor/store.mjs';
import { compileIntents, directorPrompt, DIRECTOR_PROMPT_MAX } from '../src/director.mjs';
import { createNl } from '../src/nl.mjs';
import { pictureOps, readDescription } from '../src/picturebuild.mjs';

const base = () => ({ characters: [], locations: [], style: '' });
const withBrief = (brief, world = buildTemplate('seaside_town')) => applyOperations(world, [{ op: 'set_bible', bible: normalizeBible({ ...base(), brief }) }], { internal: true });
const ids = (w) => [...w.layers.ground.items, ...w.layers.build.items].map((i) => i.id);

test('brief: the words are kept exactly as typed, up to 1,500 characters', () => {
  const words = '  A quiet  harbour.\nThen a storm.  ';
  assert.equal(normalizeBible({ ...base(), brief: { words } }).brief.words, words);
  assert.equal(normalizeBible({ ...base(), brief: { words: 'x'.repeat(2000) } }).brief.words.length, B.MAX_BRIEF_WORDS);
  assert.equal(normalizeBible({ ...base(), brief: { words: 'a\u202eb\u0007c' } }).brief.words, 'abc');
});

test('brief: lines are cleaned, capped at 12, not repeated, and carry who wrote them', () => {
  const b = normalizeBible({ ...base(), brief: { keep: ['  the \u0001lighthouse ', 'The Lighthouse', '', { text: 'the pier', by: 'ai' }, ...Array.from({ length: 20 }, (_, i) => `line ${i}`)], avoid: [{ text: 'rain', by: 'someone' }], first: 'f'.repeat(400) } }).brief;
  assert.equal(b.keep.length, B.MAX_BRIEF_LINES);
  assert.deepEqual(b.keep.slice(0, 2), [{ text: 'the lighthouse', by: 'you' }, { text: 'the pier', by: 'ai' }]);
  assert.equal(b.avoid[0].by, 'you');
  assert.equal(b.first.length, B.MAX_BRIEF_FIRST);
  assert.deepEqual(B.BRIEF_BY, { you: 'you said', ai: 'guessed' });
});

test('brief: an empty brief and an old world are unchanged; bad briefs are refused', () => {
  assert.equal('brief' in normalizeBible(base()), false);
  assert.equal('brief' in normalizeBible({ ...base(), brief: { words: '  ', keep: [''] } }), false);
  const old = buildTemplate('seaside_town');
  const loaded = loadWorld(saveWorld(old));
  assert.deepEqual(loaded.world ?? loaded, old);
  assert.equal(checkBible(base()), null);
  assert.match(checkBible({ ...base(), brief: { keep: [{ text: 'a' }] } }), /text and by/);
  assert.match(checkBible({ ...base(), brief: { extra: 1 } }), /unknown field/);
});

test('brief: saved by the one set_bible operation, one Undo step, survives the file and a screenplay import', () => {
  const store = createStore(buildTemplate('seaside_town'));
  store.apply([{ op: 'set_bible', bible: normalizeBible({ ...base(), brief: { words: 'A harbour.', keep: ['lighthouse'] } }) }], { internal: true });
  assert.equal(store.getWorld().bible.brief.words, 'A harbour.');
  const back = loadWorld(saveWorld(store.getWorld()));
  assert.equal((back.world ?? back).bible.brief.keep[0].text, 'lighthouse');
  assert.equal(mergeImport(store.getWorld().bible, parseScreenplay('INT. HALL - DAY\n')).bible.brief.words, 'A harbour.');
  store.undo();
  assert.equal(store.getWorld().bible, undefined);
});

test('keep: a removal is refused, the rest is applied, and one plain line says so', () => {
  const w = withBrief({ keep: ['the lighthouse'] });
  const r = guardKeep(w, [{ op: 'remove_item', layer: 'build', id: 'lighthouse-1' }, { op: 'remove_item', layer: 'build', id: 'pier-1' }]);
  assert.deepEqual(r.ops, [{ op: 'remove_item', layer: 'build', id: 'pier-1' }]);
  assert.equal(r.line, 'Kept the lighthouse, because your brief says to keep it.');
  assert.ok(ids(applyOperations(w, r.ops)).includes('lighthouse-1'));
});

test('keep: a rename is refused, by name or by id, whole words only, any case', () => {
  let w = withBrief({ keep: ['The old BEACON please'] });
  w = applyOperations(w, [{ op: 'set_name', layer: 'build', id: 'lighthouse-1', name: 'old beacon' }], { internal: true });
  const r = guardKeep(w, [{ op: 'set_name', layer: 'build', id: 'lighthouse-1', name: 'Tower' }]);
  assert.equal(r.ops.length, 0);
  assert.match(r.line, /^Kept the old beacon, because/);
  assert.equal(guardKeep(withBrief({ keep: ['lighthouses'] }), [{ op: 'remove_item', layer: 'build', id: 'lighthouse-1' }]).ops.length, 0);
  assert.equal(guardKeep(withBrief({ keep: ['the light'] }), [{ op: 'remove_item', layer: 'build', id: 'lighthouse-1' }]).ops.length, 1);
  assert.equal(guardKeep(withBrief({ keep: ['boat 2'] }), [{ op: 'remove_item', layer: 'build', id: 'boat-1' }]).ops.length, 1);
});

test('keep: a replacement under the same id is dropped with the refused removal; people are kept by name', () => {
  const w = withBrief({ keep: ['lighthouse'] });
  const item = w.layers.build.items.find((i) => i.id === 'lighthouse-1');
  const r = guardKeep(w, [{ op: 'remove_item', layer: 'build', id: item.id }, { op: 'add_item', layer: 'build', item: { ...item, kind: 'house' } }]);
  assert.equal(r.ops.length, 0);
  let c = applyOperations(w, [{ op: 'add_cast', id: 'p1', kind: 'person', position: [0, 0, 0], name: 'Anna' }], { internal: true });
  c = applyOperations(c, [{ op: 'set_bible', bible: normalizeBible({ ...base(), brief: { keep: ['Anna'] } }) }], { internal: true });
  assert.equal(guardKeep(c, [{ op: 'remove_cast', id: 'p1' }]).line, 'Kept Anna, because your brief says to keep it.');
});

test('keep: hand edits are never blocked, and with no brief nothing changes', () => {
  const store = createStore(withBrief({ keep: ['lighthouse'] }));
  store.apply([{ op: 'remove_item', layer: 'build', id: 'lighthouse-1' }]);
  assert.ok(!ids(store.getWorld()).includes('lighthouse-1'));
  const ops = [{ op: 'remove_item', layer: 'build', id: 'lighthouse-1' }];
  assert.equal(guardKeep(buildTemplate('seaside_town'), ops).ops, ops);
});

test('keep: the director answer goes through the rule and does not claim the refused change', () => {
  const w = withBrief({ keep: ['Anna'] }, applyOperations(buildTemplate('seaside_town'), [{ op: 'add_cast', id: 'p1', kind: 'person', position: [0, 0, 0], name: 'Anna' }], { internal: true }));
  const r = compileIntents(w, [{ do: 'rename', who: 'Anna', name: 'Bea' }]);
  assert.equal(r.ok, false);
  assert.equal(r.message, 'Kept Anna, because your brief says to keep it.');
});

test('keep: the words box refuses a kept removal, applies the rest, and sends Keep and Avoid with the request', async () => {
  const store = createStore(withBrief({ keep: ['lighthouse'], avoid: ['neon signs'] }));
  let asked = '';
  const complete = async (messages) => { asked = JSON.stringify(messages); return JSON.stringify([{ op: 'remove_item', layer: 'build', id: 'lighthouse-1' }, { op: 'remove_item', layer: 'build', id: 'pier-1' }]); };
  const r = await createNl({ store, complete }).run('take away the lighthouse and the pier');
  assert.equal(r.ok, true, r.error);
  assert.equal(r.applied, 1);
  assert.equal(r.note, 'Kept the lighthouse, because your brief says to keep it.');
  assert.ok(ids(store.getWorld()).includes('lighthouse-1') && !ids(store.getWorld()).includes('pier-1'));
  assert.match(asked, /never remove or rename\): lighthouse/);
  assert.match(asked, /avoid: neon signs/);
});

test('keep: building from a picture leaves the kept thing in the scene', () => {
  const w = withBrief({ keep: ['lighthouse'] });
  const ops = pictureOps(w, readDescription(JSON.stringify({ sky: { hour: 8, weather: 'clear' }, ground: { material: 'grass', hills: 0 }, items: [{ kind: 'house', x: 0, z: 0 }] })), { replace: true });
  assert.ok(!ops.some((o) => o.op === 'remove_item' && o.id === 'lighthouse-1'));
  assert.ok(ops.some((o) => o.op === 'remove_item' && o.id === 'pier-1'));
  assert.equal(ops.kept, 'Kept the lighthouse, because your brief says to keep it.');
});

test('brief: the director prompt carries Keep and Avoid within its 2,000 character cap; without a brief it is unchanged', () => {
  const plain = buildTemplate('seaside_town');
  const many = Array.from({ length: 12 }, (_, i) => `thing number ${i} ${'x'.repeat(100)}`);
  const full = withBrief({ keep: ['lighthouse'], avoid: ['neon'] });
  assert.match(directorPrompt(full), /keep \(never remove or rename\): lighthouse\nBrief, avoid: neon/);
  assert.ok(directorPrompt(withBrief({ keep: many, avoid: many })).length <= DIRECTOR_PROMPT_MAX);
  assert.ok(briefPromptText(withBrief({ keep: many, avoid: many })).length <= BRIEF_PROMPT_MAX);
  assert.ok(!directorPrompt(plain).includes('Brief,'));
});

test('brief offer: only a description of what is wanted counts', () => {
  for (const s of ['I want a quiet harbour town at dawn', 'make me a foggy village with a lighthouse', 'a cosy cabin in the snowy woods']) assert.equal(describesWanted(s), true, s);
  for (const s of ['check my world', 'remove the lighthouse from the pier', 'add a red car', 'what can you do here today?', 'open the story bible']) assert.equal(describesWanted(s), false, s);
});
