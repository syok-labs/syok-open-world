import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assetQuery, linkNote, withLinks, attachRoute } from '../src/wordsinput.mjs';
import { addGuesses, guessMessages, PER_LIST } from '../src/briefguess.mjs';
import { filmWorld, filmWorldId, FILM_WORLDS } from '../src/filmworld.mjs';
import { readNotes, lookPrompt, MAX_NOTES } from '../src/lookvision.mjs';
import { keepTargets, guardKeep } from '../src/brief.mjs';
import { step, initialState } from '../src/talk.mjs';
import { createBridgeComplete } from '../src/nl-bridge.mjs';
import { visible } from '../src/connectors.mjs';
import { aiInput, changesNothing, trackStore, STOPPED } from '../site/editor/ai-changes.js';
import { withPicker } from '../src/toolpick.mjs';
import { compileIntents, parseIntents } from '../src/director.mjs';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { normalizeBible } from '../src/bible.mjs';
import { buildTemplate } from '../src/templates.mjs';

test('words: "find a wooden table" is a shelf search; finding your own things is not', () => {
  assert.deepEqual(assetQuery('find a wooden table'), { kind: 'thing', words: 'wooden table' });
  assert.deepEqual(assetQuery('Please search for a sunset sky.'), { kind: 'sky', words: 'sunset' });
  assert.deepEqual(assetQuery('find some brick textures'), { kind: 'material', words: 'brick' });
  for (const s of ['find the bench', 'find Mei', 'find a street', 'find a house by the pier', 'add a wooden table', '']) assert.equal(assetQuery(s), null, s);
});

test('words: the free shelf is picked for it through the tool picker', async () => {
  let sent = 0;
  const ctl = withPicker({ state: () => ({ phase: 'idle' }), subscribe: () => () => {}, submit: async () => { sent++; return { ok: true }; }, handles: () => false, listen() {}, voiceSupported: false }, { open: () => 'opened' });
  assert.equal(ctl.handles('find a wooden table'), true);
  await ctl.submit('find a wooden table');
  assert.equal(sent, 0, 'nothing is sent to the builder');
});

test('words: a web link is explained and never passed on', async () => {
  const video = linkNote('https://www.youtube.com/watch?v=abc');
  assert.match(video, /never opens or reads web links/);
  assert.match(video, /View Maker/);
  assert.match(linkNote('make it like www.example.com/page please'), /Nothing was built/);
  assert.equal(linkNote('add a red house'), '');
  const seen = [];
  const ctl = withLinks({ state: () => ({ phase: 'idle' }), subscribe: () => () => {}, submit: async (s) => { seen.push(s); return { ok: true }; }, handles: () => false });
  assert.equal((await ctl.submit('https://example.com')).ok, false);
  await ctl.submit('add a tree');
  assert.deepEqual(seen, ['add a tree']);
});

test('words: each attached file goes to the tool that reads it, or is told where to go', () => {
  assert.equal(attachRoute({ name: 'a.png', type: 'image/png' }).to, 'picture');
  for (const name of ['a.txt', 'a.pdf', 'a.docx', 'a.fountain', 'a.gif']) assert.equal(attachRoute({ name }).to, 'bible', name);
  for (const [name, where] of [['a.mp4', /View Maker/], ['a.glb', /Import my model/], ['a.spz', /Splat Viewer/], ['a.zip', /cannot be attached/]]) {
    const r = attachRoute({ name });
    assert.equal(r.to, '', name); assert.match(r.note, where);
  }
});

const harbour = () => applyOperations(buildTemplate('seaside_town'), [{ op: 'set_bible', bible: normalizeBible({ characters: [], locations: [], style: '', brief: { keep: ['the tall white tower'] } }) }], { internal: true });

test('keep: a line that only describes a thing protects it and says which one it meant', () => {
  const w = harbour();
  const meant = keepTargets(w, 'the tall white tower');
  assert.equal(meant.size, 1);
  const [thing, how] = [...meant][0];
  assert.equal(thing.item.kind, 'lighthouse');
  assert.equal(how.how, 'meant');
  const r = guardKeep(w, [{ op: 'remove_item', layer: thing.layer, id: thing.id }]);
  assert.equal(r.ops.length, 0);
  assert.match(r.line, /I took “tall white tower” to mean/);
});

test('brief: the AI adds lines marked as its own and never changes yours', () => {
  const mine = { words: 'a quiet harbour', keep: [{ text: 'the pier', by: 'you' }] };
  const r = addGuesses(mine, JSON.stringify({ keep: ['The Pier', 'the boats'], avoid: ['rain'], outOfScope: Array.from({ length: 9 }, (_, i) => `x${i}`) }));
  assert.deepEqual(r.brief.keep, [{ text: 'the pier', by: 'you' }, { text: 'the boats', by: 'ai' }]);
  assert.equal(r.brief.outOfScope.length, PER_LIST);
  assert.equal(r.added, 2 + PER_LIST);
  assert.equal(mine.keep.length, 1);
  assert.equal(addGuesses(mine, 'sorry, I cannot').ok, false);
  assert.match(guessMessages('a harbour')[1].content, /a harbour/);
});

test('look: the AI answer is read as short notes, or reported unreadable', () => {
  assert.equal(readNotes('no idea'), null);
  assert.deepEqual(readNotes('[]'), []);
  assert.equal(readNotes(JSON.stringify(Array.from({ length: 20 }, () => ({ what: 'w', try: 't' })))).length, MAX_NOTES);
  assert.match(lookPrompt(), /JSON/);
});

test('director: the place decides the lens when none is said, a said lens wins', () => {
  assert.equal(filmWorldId(createWorld('w')), null);
  for (const f of Object.values(FILM_WORLDS)) for (const row of f.rows) assert.ok(row.what && row.why && row.change, row.what);
  const w = applyOperations(buildTemplate('seaside_town'), [{ op: 'add_cast', id: 'person-1', kind: 'person', name: 'Mei', position: [0, 0, 8] }]);
  const place = filmWorld(w);
  assert.ok(place, 'the seaside town is one of the four');
  const run = (s) => compileIntents(w, parseIntents(s, w));
  const plain = run('give me a wide');
  assert.equal(plain.ok, true);
  assert.ok(plain.message.includes(`Used ${place.lens.wide} mm`), plain.message);
  assert.ok(!run('give me a wide with a 50mm lens').message.includes('Used '));
});

test('an answer that changes nothing adds no Undo step', () => {
  const store = createStore(buildTemplate('seaside_town'));
  const ops = [{ op: 'set_sky', hour: 17 }];
  store.apply(ops);   // the first time is a real change
  assert.equal(changesNothing(store.getWorld(), ops), true);
  const tracked = trackStore(store);
  aiInput.begin();
  tracked.apply(ops);
  assert.equal(store.historySize().undo, 1);
});

test('stop: nothing is applied or waited for after Stop', async () => {
  const store = createStore(buildTemplate('seaside_town')), tracked = trackStore(store);
  aiInput.begin();
  // the stand-in request drops when its signal does, as fetch does
  const api = (path, { signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('aborted'))));
  const complete = createBridgeComplete({ api }, { stop: () => aiInput.signal() });
  const waiting = complete([{ role: 'user', content: 'x' }]);
  aiInput.stop();
  await assert.rejects(waiting, /Stopped/);
  assert.throws(() => tracked.apply([{ op: 'remove_item', layer: 'build', id: 'none' }]), new RegExp(STOPPED));
  aiInput.begin();
  const r = step({ ...initialState(), phase: 'building' }, { type: 'stop', cancel: true });
  assert.ok(r.effects.some((e) => e.do === 'cancel'));
});

test('talk says the Kept note', () => {
  const message = 'Nothing was changed by that request at all, sorry. Kept the lighthouse and the pier, because your brief says to keep them.';
  const r = step({ ...initialState(), phase: 'building' }, { type: 'built', result: { kind: 'left', message } });
  assert.equal(r.effects.find((e) => e.do === 'speak').text, message);
});

test('connectors: characters you cannot see are written out', () => {
  assert.equal(visible('a\u202eb\u200bc\nd'), 'a\\u202eb\\u200bc\nd');
});
