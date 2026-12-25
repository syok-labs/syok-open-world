// "Later list" fixes: camera follow after a removal, Auto cut and written actions, imported models in exports and shot checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { autoCutPlan } from '../src/multicam.mjs';
import { checkShots } from '../src/shotcheck.mjs';
import { runShotChecks, solidsOf } from '../src/shotchecks.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { createAgentApi } from '../src/agentapi.mjs';
import { memoryAdapter } from '../src/storage.mjs';
import { parseGlb } from '../src/glbimport.mjs';
import { shotsOf, cuesInShot, setShotCuesOps, mergeCues } from '../src/soundshots.mjs';
import { addLineOp, changeLineOp, removeLineOp } from '../src/actions.mjs';

const apply = (w, ops) => applyOperations(w, ops, { internal: true });
const cam = (id, position, target = [0, 1.2, 0], focalLength = 35, rig) => ({ op: 'add_camera', id, name: id.toUpperCase(), focalLength, keyframes: [{ t: 0, position, target, focalLength }] });

// ---- item 4 ----
const followed = () => apply(createWorld('f'), [{ op: 'add_cast', id: 'ana', kind: 'person', name: 'Ana', position: [0, 0, 0] }, cam('c1', [0, 2, 8]), cam('c2', [3, 2, 8]),
  { op: 'set_rig', id: 'c1', rig: { follow: 'ana' } }, { op: 'set_rig', id: 'c2', rig: { follow: 'ana', mode: 'handheld' } }]);
const rigs = (w) => w.layers.shoot.items.map((c) => c.rig ?? null);

import { findPlaces, directorPrompt } from '../src/director.mjs';
import { parseIntents, compileIntents } from '../src/director.mjs';
import { poseAt, buildCastPlan, routeOf, setSpeedOps } from '../src/editor/shoot-panel.mjs';
import { followed as rigFollowed } from '../src/camrig.mjs';
import { levelManifest } from '../src/levelexport.mjs';
test('removing a followed person stops the cameras following, by every route, and one Undo brings both back', () => {
  for (const op of [{ op: 'remove_cast', id: 'ana' }, { op: 'remove_item', layer: 'cast', id: 'ana' }]) {
    const store = createStore(followed()), before = structuredClone(store.getWorld());
    store.apply([op], { internal: true });
    assert.deepEqual(rigs(store.getWorld()), [null, { mode: 'handheld' }], op.op);
    assert.deepEqual(validateWorld(store.getWorld()), []);
    store.undo();
    assert.deepEqual(store.getWorld(), before, `${op.op}: one Undo restores the person and the follow`);
    assert.equal(store.historySize().undo, 0);
  }
});

// ---- item 5 ----
// A wide camera sees everyone; Ben's own camera is at the side. Ben only has a written action: no line, no movement.
const acting = (rows) => apply(createWorld('a'), [{ op: 'add_cast', id: 'ana', kind: 'person', name: 'Ana', position: [-4, 0, 0] }, { op: 'add_cast', id: 'ben', kind: 'person', name: 'Ben', position: [4, 0, 0] },
  cam('wide', [0, 1.5, 14]), cam('ben-cam', [5.6, 1.4, 0.9], [4, 1.2, 0]), { op: 'set_actions', items: rows }]);

test('Auto cut counts a written action as something happening, and keeps the 2 second hold and the 30 degree rule', () => {
  assert.equal(autoCutPlan(acting([])).length, 1, 'nothing happens: one camera holds');
  const plan = autoCutPlan(acting([{ id: 'act-1', cast: 'ben', start: 4, end: 8, text: 'waves both arms' }]));
  assert.deepEqual(plan.map((c) => c.camera), ['wide', 'ben-cam']);
  assert.equal(plan[1].start, 4);
  assert.match(plan[1].why, /^Ben is busy$/);
  const early = autoCutPlan(acting([{ id: 'act-1', cast: 'ben', start: 0, end: 8, text: 'waves' }]));
  assert.ok(early[1].start >= 2, 'the first camera is held at least 2 s');
  // a second camera within 30 degrees of the first is not cut to
  const close = apply(createWorld('a2'), [{ op: 'add_cast', id: 'ben', kind: 'person', name: 'Ben', position: [0, 0, 0] }, cam('wide', [0, 1.5, 14]), cam('near', [1, 1.5, 6]),
    { op: 'set_actions', items: [{ id: 'act-1', cast: 'ben', start: 3, end: 8, text: 'waves' }] }]);
  assert.equal(autoCutPlan(close).length, 1);
});

// ---- item 6 ----
const MODEL = { hash: 'a'.repeat(64), name: 'shed.glb', size: 1000, bounds: [4, 3, 2], base: [0, 0, 0] };
const withModel = (camera, position = [0, 0, 0], extra = []) => apply(createWorld('m'), [{ op: 'add_cast', id: 'ana', kind: 'person', name: 'Ana', position: [0, 0, -4] },
  { op: 'place_model', id: 'model-1', model: MODEL, position, ...extra[0] }, cam('c1', camera, [0, 1, -4]), { op: 'set_cut_list', cuts: [{ camera: 'c1', start: 0, end: 3 }], duration: 3 }]);
const shot = { cameraId: 'c1', start: 0, end: 3 };
const rule = (w, name) => runShotChecks({ world: w, shot }).find((r) => r.rule === name);

test('shot checks see an imported model: the camera inside its box is blocked', () => {
  const w = withModel([0, 1.5, 0.5]);
  const hit = checkShots(w).find((r) => r.code === 'camera_inside_model');
  assert.ok(hit, JSON.stringify(checkShots(w)));
  assert.equal(hit.level, 'block'); assert.match(hit.message, /model shed\.glb/); assert.deepEqual(hit.ids, ['c1', 'model-1']);
  assert.equal(rule(w, 'camera_inside_solid').ok, false);
  assert.match(rule(w, 'camera_inside_solid').message, /shed\.glb/);
  assert.equal(solidsOf(w).length, 1);
  assert.ok(!checkShots(withModel([0, 1.5, 8], [20, 0, 0])).some((r) => r.ids.includes('model-1')), 'a model well away from the camera and the person is not mentioned');
});

test('shot checks see an imported model: a person behind it is reported as hidden', () => {
  const w = withModel([0, 1.5, 8]);
  const hidden = checkShots(w).find((r) => r.code === 'subject_hidden');
  assert.ok(hidden, JSON.stringify(checkShots(w)));
  assert.match(hidden.message, /Ana is hidden behind your model shed\.glb/); assert.equal(hidden.level, 'warn');
  assert.equal(rule(w, 'subject_in_frame').ok, false);
  assert.match(rule(w, 'subject_in_frame').message, /hidden behind your model shed\.glb/);
  const low = withModel([0, 8, 2]);   // looking down over the top: seen
  assert.ok(!checkShots(low).some((r) => r.code === 'subject_hidden'), JSON.stringify(checkShots(low)));
  assert.equal(rule(low, 'subject_in_frame').ok, true);
  const turned = withModel([0, 1.5, 8], [4.5, 0, 0], [{ rotationY: 90 }]);   // turned and moved out of the line of sight
  assert.ok(!checkShots(turned).some((r) => r.code === 'subject_hidden'));
});

test('the agent API export puts imported models in the .glb as boxes, and in the level file', async () => {
  const app = createEditorApp({ adapter: memoryAdapter(), template: 'seaside_town' }), api = createAgentApi({ app });
  const plain = api.call('export', { format: 'glb' });
  const names = (b) => parseGlb(b).json.nodes.map((n) => n.name);
  assert.equal(app.placeModels([{ op: 'place_model', id: 'model-1', model: MODEL, position: [2, 0, 3] }]).ok, true);
  const r = api.call('export', { format: 'glb' });
  assert.equal(r.ok, true, r.error);
  assert.ok(names(r.bytes).includes('build/model-1 (box)'), 'the model is in the file');
  assert.ok(!names(plain.bytes).includes('build/model-1 (box)'));
  assert.match(r.message, /1 imported model as a plain box/);
  assert.ok(JSON.parse(api.call('export', { format: 'level' }).text).colliders.some((c) => c.source === 'build/model-1'));
  assert.ok(!names(app.exportGlb().bytes).includes('build/model-1 (box)'), 'the page adds the real models itself, so it must not get boxes too');
});

// ---- item 7 ----
test('unsaved Sound cues take in a line edited in a person\'s card, so saving them cannot undo that edit', () => {
  let w = apply(createWorld('s'), [{ op: 'add_cast', id: 'ana', kind: 'person', name: 'Ana', position: [0, 0, 0] }, cam('c1', [0, 2, 8])]);
  w = apply(w, [addLineOp(w, 'ana', { t: 1, text: 'Old words' })]);
  const shot = shotsOf(w)[0], base = cuesInShot(w, shot), id = base[0].id;
  // in the Sound panel: move the line, add music (not saved)
  const draft = [{ ...base[0], t: 2 }, { id: 'snd-2', type: 'music', start: 0, end: 3, mood: 'calm' }];
  // meanwhile the person's card changes the words and adds a second line, which takes the id the draft used
  w = apply(w, [changeLineOp(w, id, { text: 'New words' })]);
  w = apply(w, [addLineOp(w, 'ana', { t: 5, text: 'Added in the card' })]);
  const r = mergeCues(w, base, draft, cuesInShot(w, shot));
  assert.equal(r.changed, true); assert.deepEqual(r.lost, []);
  assert.deepEqual(r.draft.map((c) => [c.type, c.text ?? c.mood, c.t ?? c.start]), [['dialogue', 'New words', 2], ['music', 'calm', 0], ['dialogue', 'Added in the card', 5]]);
  assert.equal(new Set(r.draft.map((c) => c.id)).size, 3, 'no two cues share an id');
  const saved = setShotCuesOps(w, shot.id, r.draft);
  assert.equal(saved.ok, true, JSON.stringify(saved.errors));
  assert.ok(saved.ops[0].items.some((i) => i.text === 'New words' && i.t === 2));
  // the same field changed in both places: the card (the later, saved edit) wins and it is reported
  const both = mergeCues(w, base, [{ ...base[0], text: 'Typed here' }], cuesInShot(w, shot));
  assert.equal(both.draft[0].text, 'New words'); assert.deepEqual(both.lost, [id]);
  // a line deleted in the card does not come back
  const gone = apply(w, [removeLineOp(w, id)]);
  assert.ok(!mergeCues(gone, cuesInShot(w, shot), cuesInShot(w, shot), cuesInShot(gone, shot)).draft.some((c) => c.id === id));
  assert.equal(mergeCues(w, base, draft, base).draft, draft, 'nothing changed: the draft is left alone');
});

test('set_name names a thing on the ground in one Undo step; the director finds it by that name and lists it', () => {
  const w = applyOperations(createWorld('n'), [{ op: 'add_item', layer: 'build', id: 'house-9', kind: 'house', position: [4, 0, -2] }, { op: 'terrain_create' }]);
  const store = createStore(w);
  store.apply([{ op: 'set_name', layer: 'build', id: 'house-9', name: '  Cave mouth ' }], { internal: true });
  const named = store.getWorld();
  assert.equal(named.layers.build.items[0].name, 'Cave mouth');
  assert.deepEqual(validateWorld(named), []);
  assert.deepEqual(findPlaces(named, 'the cave mouth').hits.map((p) => p.id), ['house-9']);
  assert.ok(directorPrompt(named).includes('house-9 "Cave mouth" 4,-2'));
  store.undo();
  assert.deepEqual(store.getWorld(), w);
  const op = (o) => () => applyOperations(named, [{ op: 'set_name', layer: 'build', id: 'house-9', name: 'x', ...o }], { internal: true });
  assert.equal('name' in op({ name: null })().layers.build.items[0], false);
  assert.equal('name' in op({ name: '  ' })().layers.build.items[0], false);
  assert.throws(op({ name: 'x'.repeat(31) }), /longer than 30/);
  assert.throws(op({ name: 7 }), /plain text/);
  assert.throws(op({ name: 'a\nb' }), /plain text/);
  assert.throws(op({ id: 'nobody' }), /no item/);
  assert.throws(op({ layer: 'ground', id: 'terrain' }), /cannot be named|no item/);
  assert.throws(() => applyOperations(w, [{ op: 'set_name', layer: 'build', id: 'house-9', name: 'x' }]), /unknown operation/);   // the words box is not offered it
});

test('a director path can set off at a time or after somebody arrives: pose, camera follow and level export wait; old paths start at 0', () => {
  const w = applyOperations(createWorld('t'), [
    { op: 'add_cast', id: 'person-1', kind: 'person', name: 'Along', position: [0, 0, 0] },
    { op: 'add_cast', id: 'person-2', kind: 'person', name: 'Mei', position: [0, 0, 5] },
  ]);
  const say = (world, sentence) => { const intents = parseIntents(sentence, world); assert.ok(intents, sentence); const r = compileIntents(world, intents); return { ...r, world: r.ok ? apply(world, r.ops) : world }; };
  const at = (world, id, t) => poseAt(buildCastPlan(world).find((e) => e.id === id), t).position.map((v) => Math.round(v * 100) / 100);
  for (const s of ['Along walks to the right 7 metres at 5 seconds', 'At 5 seconds, Along walks to the right 7 metres', 'Along walks 7 m to the right after 5 s']) {
    const r = say(w, s);
    assert.ok(r.ok, `${s}: ${r.message}`);
    assert.match(r.message, /setting off at 5 s/);
    assert.equal(routeOf(r.world, 'person-1').start, 5, s);
    assert.deepEqual([at(r.world, 'person-1', 0), at(r.world, 'person-1', 5), at(r.world, 'person-1', 7), at(r.world, 'person-1', 60)], [[0, 0, 0], [0, 0, 0], [2.8, 0, 0], [7, 0, 0]], s);
  }
  const r = say(w, 'Mei walks to the right 7 metres. After Mei arrives, Along walks to the right 3 metres');   // Mei: 7 m at 1.4 m/s = 5 s
  assert.ok(r.ok, r.message);
  assert.equal(routeOf(r.world, 'person-1').start, 5);
  assert.equal('start' in routeOf(r.world, 'person-2'), false);
  assert.equal(say(r.world, 'Along walks to the left 2 metres after Mei gets there').world.layers.events.items.find((i) => i.id === 'route~person-1~speed').position[1], 5);
  assert.equal(rigFollowed(r.world, 'person-1').position(4)[0], 0);
  assert.equal(levelManifest(r.world).manifest.spawns.find((s) => s.id === 'person-1').route.start, 5);
  assert.equal('start' in levelManifest(r.world).manifest.spawns.find((s) => s.id === 'person-2').route, false);
  assert.match(say(w, 'Along walks to the right 2 metres after Mei arrives').message, /Mei has no path yet/);
  assert.match(say(w, 'Along walks to the right 2 metres after Along arrives').message, /cannot wait for themselves/);
  assert.match(say(r.world, 'Mei walks to the right 2 metres then Mei walks to the left 1 metres at 9 seconds').message, /not in the middle|no path|setting off/);
  // a speed change keeps the start time; an older world (0 in that place) is unchanged
  assert.equal(routeOf(apply(r.world, setSpeedOps(r.world, 'person-1', 2)), 'person-1').start, 5);
  assert.throws(() => setSpeedOps(r.world, 'person-1', 2, -1), /start time/);
});
