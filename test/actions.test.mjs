// People rows (package P1): the set_actions operation, the lines it shares with the Sound panel, the words about people in a shot, and a
// removed person taking their route points with them however they were removed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, saveWorld, loadWorld, validateWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { addCastOps, removeCastOps, addWaypointOps } from '../src/editor/shoot-panel.mjs';
import { createStore } from '../src/editor/store.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { shotsFromWorld, buildJobPackage, setPrompt } from '../src/film.mjs';
import { MAX_PROMPT } from '../src/filmsend.mjs';
import { actionRows, spokenLines, addActionOp, changeActionOp, removeActionOp, movedTimes, addLineOp, changeLineOp, removeLineOp, castPromptFor, castPieces, fitCastPrompt, visibleCast, colourName, lookWords, CAST_PROMPT_LIMIT, MAX_ACTIONS } from '../src/actions.mjs';

const run = (w, ...ops) => applyOperations(w, ops, { internal: true });
// Two people side by side in front of a camera, a third far behind it.
function scene() {
  let w = createWorld('p');
  for (const at of [[-1, 0], [1, 0], [0, 40]]) w = applyOperations(w, addCastOps(w, 'person', { at }).ops);
  w = run(w, { op: 'set_cast', id: 'person-1', name: 'Along', role: 'fisherman' }, { op: 'set_cast', id: 'person-2', name: 'Mei', role: 'lead' }, { op: 'set_cast', id: 'person-3', name: 'Behind' },
    { op: 'set_look', id: 'person-1', top: '#d62828', bottom: 'trousers', bottomColour: '#22304f', head: 'short_hair', headColour: '#17120f', carry: 'none' },
    { op: 'add_camera', id: 'cam-1', name: 'Front', keyframes: [{ t: 0, position: [0, 1.6, 10], target: [0, 1, 0], focalLength: 35 }] },
    { op: 'set_cut_list', cuts: [{ camera: 'cam-1', start: 0, end: 5 }], duration: 5 });
  return w;
}
const shotOf = (w) => shotsFromWorld(w)[0];

test('set_actions adds, changes and removes rows; the input world is not changed; save and load keep them', () => {
  const w0 = scene();
  const w1 = run(w0, addActionOp(w0, 'person-1', { start: 0, end: 3, text: '  Dawdles down to the beach ' }));
  assert.equal(actionRows(w0).length, 0);
  assert.deepEqual(actionRows(w1).map((a) => [a.id, a.cast, a.start, a.end, a.text]), [['act-1', 'person-1', 0, 3, 'Dawdles down to the beach']]);
  const w2 = run(w1, addActionOp(w1, 'person-2', { start: 1, end: 2, text: 'Waves' }));
  const w3 = run(w2, changeActionOp(w2, 'act-1', { start: 4, end: 6 }));
  assert.deepEqual(actionRows(w3).map((a) => a.id), ['act-2', 'act-1']);
  const w4 = run(w3, removeActionOp(w3, 'act-2'));
  assert.deepEqual(actionRows(w4).map((a) => a.id), ['act-1']);
  assert.deepEqual(validateWorld(w4), []);
  assert.equal(saveWorld(loadWorld(saveWorld(w4))), saveWorld(w4));
});

test('set_actions is one Undo step', () => {
  const store = createStore(scene());
  store.apply([addActionOp(store.getWorld(), 'person-1', { start: 0, end: 3, text: 'Waves' })], { internal: true });
  store.apply([changeActionOp(store.getWorld(), 'act-1', { text: 'Runs' })], { internal: true });
  store.undo();
  assert.equal(actionRows(store.getWorld())[0].text, 'Waves');
  store.undo();
  assert.equal(actionRows(store.getWorld()).length, 0);
});

test('set_actions refuses bad lists, and is not an operation the words feature can use', () => {
  const w = scene(), row = { id: 'act-1', cast: 'person-1', start: 0, end: 2, text: 'Waves' };
  assert.throws(() => applyOperations(w, [{ op: 'set_actions', items: [row] }]), /unknown operation/);
  for (const [items, why] of [
    [[{ ...row, end: 0 }], /end after start/], [[{ ...row, start: -1 }], /from 0/], [[{ ...row, end: 601 }], /to 600/], [[{ ...row, text: ' ' }], /text/], [[{ ...row, text: 'x'.repeat(201) }], /200/],
    [[row, row], /share the id/], [[{ ...row, extra: 1 }], /unknown field/], [[{ ...row, cast: 'nobody' }], /no cast member/], [Array.from({ length: MAX_ACTIONS + 1 }, (_, i) => ({ ...row, id: `a${i}` })), /at most/],
  ]) assert.throws(() => run(w, { op: 'set_actions', items }), why);
  assert.throws(() => run(w, { op: 'set_actions', items: [], other: 1 }), /unknown field/);
});

test('moving keeps the length and stays inside the clip', () => {
  assert.deepEqual(movedTimes({ start: 1, end: 3 }, 2.5), { start: 2.5, end: 4.5 });
  assert.deepEqual(movedTimes({ start: 1, end: 3 }, -5), { start: 0, end: 2 });
  assert.deepEqual(movedTimes({ start: 1, end: 3 }, 99, 10), { start: 8, end: 10 });
});

test('spoken lines are the Sound panel items: added, changed and removed through set_sound, the other cues kept', () => {
  let w = scene();
  w = run(w, { op: 'set_sound', items: [{ id: 'snd-1', kind: 'sound_music', mood: 'calm', start: 0, end: 4 }] });
  w = run(w, addLineOp(w, 'person-1', { t: 1, text: ' Morning. ' }));
  assert.deepEqual(spokenLines(w).map((l) => [l.id, l.cast, l.t, l.text]), [['snd-2', 'person-1', 1, 'Morning.']]);
  w = run(w, changeLineOp(w, 'snd-2', { text: 'Evening.', t: 2 }));
  assert.equal(spokenLines(w)[0].text, 'Evening.');
  w = run(w, removeLineOp(w, 'snd-2'));
  assert.deepEqual(w.layers.events.items.map((i) => i.id), ['snd-1']);
});

test('colour and look words', () => {
  assert.equal(colourName('#d62828'), 'red');
  assert.equal(colourName('#22304f'), 'navy');
  assert.equal(colourName('nonsense'), '');
  assert.equal(lookWords({ top: '#d62828', bottom: 'trousers', bottomColour: '#22304f', head: 'sun_hat', headColour: '#c8a165', carry: 'backpack' }), 'red top, navy trousers, a tan sun hat, a backpack');
  assert.equal(lookWords({ top: '#f2f2f2', bottom: 'skirt', bottomColour: '#1c1c1c', head: 'bun', headColour: '#17120f', carry: 'none' }, { realHead: true }), 'white top, black skirt');
});

test('the shot words: the typed sentence first, then name, role and look of who is in view, then actions and lines active in the shot', () => {
  let w = scene();
  w = run(w, addActionOp(w, 'person-1', { start: 0, end: 3, text: 'Dawdles down to the beach, looking back over his shoulder' }));
  w = run(w, addActionOp(w, 'person-2', { start: 5, end: 8, text: 'Starts after the shot' }));
  w = run(w, addActionOp(w, 'person-3', { start: 0, end: 3, text: 'Out of the picture' }));
  w = run(w, addLineOp(w, 'person-2', { t: 1, text: 'Along, wait!' }));
  w = run(w, addLineOp(w, 'person-2', { t: 7, text: 'Too late' }));
  const shot = { ...shotOf(w), prompt: 'Golden evening, hand held' };
  assert.deepEqual(visibleCast(w, shot).map((v) => v.member.id), ['person-1', 'person-2']);
  const { text, left } = castPromptFor(w, shot);
  assert.equal(left, 0);
  assert.ok(text.startsWith('Golden evening, hand held. Along (fisherman; red top, navy trousers, short black hair). Mei (lead; '), text);
  assert.ok(text.endsWith('). Along: Dawdles down to the beach, looking back over his shoulder. Mei says "Along, wait!".'), text);
  assert.doesNotMatch(text, /Behind|Out of the picture|Starts after|Too late/);
});

test('a route that walks into the picture counts, one that stays out does not', () => {
  let w = scene();
  w = run(w, ...addWaypointOps(w, 'person-3', [0, 40]));
  w = run(w, ...addWaypointOps(w, 'person-3', [0, 1]));
  w = run(w, ...[{ op: 'move_item', layer: 'events', id: 'route~person-3~speed', position: [20, 0, 0] }]);
  assert.ok(visibleCast(w, shotOf(w)).some((v) => v.member.id === 'person-3'));
});

test('the limit: the sentence is never cut, pieces that do not fit are counted', () => {
  assert.equal(CAST_PROMPT_LIMIT, MAX_PROMPT);
  const long = 'word '.repeat(200).trim();
  assert.deepEqual(fitCastPrompt(long, ['Mei.'], 800), { text: long, left: 1 });
  assert.deepEqual(fitCastPrompt('A.', ['x'.repeat(20), 'Mei.'], 10), { text: 'A. Mei.', left: 1 });
  let w = scene();
  for (let i = 0; i < 8; i++) w = run(w, addActionOp(w, 'person-1', { start: 0, end: 3, text: `${i} ${'walks '.repeat(30)}` }));
  const shot = { ...shotOf(w), prompt: 'My sentence' };
  const r = castPromptFor(w, shot);
  assert.ok(r.text.length <= 800 && r.text.startsWith('My sentence. ') && r.left > 0, `${r.text.length} ${r.left}`);
});

test('the Film job package carries the words; an empty box still gets them; old worlds with no people read as before', () => {
  let w = scene();
  w = run(w, addActionOp(w, 'person-1', { start: 0, end: 3, text: 'Waves' }));
  const [shot] = shotsFromWorld(w);
  assert.match(buildJobPackage(shot).prompt, /Front.*Along \(fisherman; .*Along: Waves\.$/);
  assert.match(buildJobPackage(setPrompt(shot, 'Night, rain')).prompt, /^Night, rain\. Along \(fisherman; /);
  // worked out again on every call: removing the people removes the words from a shot that was kept
  const empty = run(w, ...['person-1', 'person-2', 'person-3'].map((id) => ({ op: 'remove_cast', id })));
  const [after] = shotsFromWorld(empty, [shot]);
  assert.equal(after.castText, undefined);
  assert.doesNotMatch(buildJobPackage(after).prompt, /Along/);
  assert.deepEqual(castPieces(createWorld('old'), shot), []);
});

test('however a person is removed, their route points, actions and lines go too, and nobody else loses anything', () => {
  let w = scene();
  for (const id of ['person-1', 'person-2']) { w = run(w, ...addWaypointOps(w, id, [1, 1])); w = run(w, ...addWaypointOps(w, id, [2, 2])); w = run(w, addActionOp(w, id, { start: 0, end: 1, text: 'Waves' })); }
  const left = (after) => after.layers.events.items.map((i) => i.id).sort();
  const want = ['act-2', 'route~person-2~0', 'route~person-2~1', 'route~person-2~speed'];
  for (const ops of [[{ op: 'remove_item', layer: 'cast', id: 'person-1' }], [{ op: 'remove_cast', id: 'person-1' }], removeCastOps(w, 'person-1')]) assert.deepEqual(left(run(w, ...ops)), want);
  // the editor's own Delete button (the general one, not the Shoot panel's)
  const app = createEditorApp({ adapter: { get: async () => null, put: async () => {}, remove: async () => {} } });
  app.newFromTemplate(app.template());
  app.nlStore().apply(addCastOps(app.nlStore().getWorld(), 'person').ops);
  const id = app.nlStore().getWorld().layers.cast.items.at(-1).id;
  app.nlStore().apply(addWaypointOps(app.nlStore().getWorld(), id, [3, 3]));
  app.select('cast', id);
  assert.equal(app.removeSelected().ok, true);
  assert.deepEqual(app.nlStore().getWorld().layers.events.items.filter((i) => i.id.startsWith(`route~${id}~`)), []);
  app.undo();
  assert.equal(app.nlStore().getWorld().layers.events.items.filter((i) => i.id.startsWith(`route~${id}~`)).length, 2, 'one Undo brings the person and the route back');
});

test("the editor's setActions applies the list as one Undo step (the panel's way in)", () => {
  const app = createEditorApp({ adapter: { get: async () => null, put: async () => {}, remove: async () => {} } });
  app.nlStore().apply(addCastOps(app.nlStore().getWorld(), 'person').ops);
  const id = app.nlStore().getWorld().layers.cast.items.at(-1).id;
  assert.equal(app.setActions(addActionOp(app.nlStore().getWorld(), id, { start: 0, end: 2, text: 'Waves' })).ok, true);
  assert.equal(actionRows(app.nlStore().getWorld()).length, 1);
  assert.equal(app.setActions({ op: 'remove_item' }).ok, false);
  app.undo();
  assert.equal(actionRows(app.nlStore().getWorld()).length, 0);
});
