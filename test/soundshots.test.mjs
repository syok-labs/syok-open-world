import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, saveWorld, loadWorld, validateWorld } from '../src/world.mjs';
import { applyOperations, OP_NAMES, OP_SHAPES, checkOperation } from '../src/ops.mjs';
import { COMPACT_SHAPES } from '../src/words.mjs';
import { shotsOf, cuesInShot, newCue, checkShotCues, shotReport, setShotCuesOps } from '../src/soundshots.mjs';
import { makeCueSheet } from '../src/soundplan.mjs';
import { buildScene } from '../src/editor/scene.mjs';

function base() {
  let w = createWorld('Sound test');
  w = applyOperations(w, [
    { op: 'add_cast', id: 'p1', kind: 'person', name: 'Ana', position: [0, 0, 0] },
    { op: 'add_cast', id: 'v1', kind: 'vehicle', position: [3, 0, 0] },
    { op: 'add_camera', id: 'c1', name: 'Wide', keyframes: [{ t: 0, position: [0, 5, 10], target: [0, 0, 0] }] },
    { op: 'add_camera', id: 'c2', name: 'Close', keyframes: [{ t: 0, position: [0, 2, 4], target: [0, 1, 0] }] },
    { op: 'set_cut_list', duration: 10, cuts: [{ camera: 'c1', start: 0, end: 6 }, { camera: 'c2', start: 6, end: 10 }] },
  ]);
  return w;
}

test('shotsOf: one shot per camera with start, end and length from the cut list', () => {
  const s = shotsOf(base());
  assert.deepEqual(s.map((x) => [x.id, x.start, x.end, x.length]), [['shot-c1', 0, 6, 6], ['shot-c2', 6, 10, 4]]);
  assert.deepEqual(shotsOf({}), []);
});

test('save one shot: ONE set_sound op, world stays valid, cues come back in local time and the sound plan reads them', () => {
  const w = base(), [a, b] = shotsOf(w);
  const cuesB = [{ id: 'snd-1', type: 'dialogue', t: 1, cast: 'p1', text: 'We are late.' }, { id: 'snd-2', type: 'music', start: 0, end: 4, mood: 'tense' }, { id: 'snd-3', type: 'ambience', start: 0, end: 4, what: 'rain' }];
  const r = setShotCuesOps(w, b.id, cuesB);
  assert.equal(r.ok, true); assert.equal(r.ops.length, 1); assert.equal(r.ops[0].op, 'set_sound');
  const w2 = applyOperations(w, r.ops, { internal: true });
  assert.deepEqual(validateWorld(w2), []);
  assert.deepEqual(cuesInShot(w2, b), [cuesB[1], cuesB[2], cuesB[0]]); // sorted by start time
  assert.deepEqual(cuesInShot(w2, a), []);
  const dlg = w2.layers.events.items.find((i) => i.id === 'snd-1'); assert.equal(dlg.t, 7); // world time = shot start + local time
  const sheet = makeCueSheet(w2, { defaults: false });
  assert.equal(sheet.ok, true); assert.equal(sheet.totals.lines, 1); assert.equal(sheet.cues.find((c) => c.type === 'music').start, 6);
  // saving shot A keeps shot B's cues
  const r2 = setShotCuesOps(w2, a.id, [{ id: 'snd-4', type: 'ambience', start: 0, end: 6, what: 'wind' }]);
  const w3 = applyOperations(w2, r2.ops, { internal: true });
  assert.equal(cuesInShot(w3, b).length, 3); assert.equal(cuesInShot(w3, a).length, 1);
  // empty list clears only this shot
  assert.equal(cuesInShot(applyOperations(w3, setShotCuesOps(w3, b.id, []).ops, { internal: true }), b).length, 0);
});

test('saved shoots round-trip through save and load; an old file with no sound items loads unchanged', () => {
  const w = base(), b = shotsOf(w)[1];
  const w2 = applyOperations(w, setShotCuesOps(w, b.id, [{ id: 'snd-1', type: 'music', start: 0, end: 4, mood: 'epic' }]).ops, { internal: true });
  const back = loadWorld(saveWorld(w2));
  assert.deepEqual(back.layers.events.items, w2.layers.events.items);
  const old = JSON.parse(saveWorld(w)); assert.deepEqual(validateWorld(old), []); assert.deepEqual(old.layers.events.items, []);
});

test('bad cues are refused with a plain reason and nothing is built', () => {
  const w = base(), [a] = shotsOf(w);
  const bad = (cue, re) => { const r = setShotCuesOps(w, a.id, [cue]); assert.equal(r.ok, false); assert.deepEqual(r.ops, []); assert.match(r.errors.join(' '), re); };
  bad({ id: 'x', type: 'dialogue', t: 1, cast: 'v1', text: 'hi' }, /not a person/);
  bad({ id: 'x', type: 'dialogue', t: 1, cast: 'p1', text: '   ' }, /needs text/);
  bad({ id: 'x', type: 'dialogue', t: 1, cast: 'p1', text: 'a'.repeat(301) }, /at most 300/);
  bad({ id: 'x', type: 'dialogue', t: 6, cast: 'p1', text: 'late' }, /shot is 6 s long/);
  bad({ id: 'x', type: 'music', start: 0, end: 7, mood: 'calm' }, /outside the 6 s shot/);
  bad({ id: 'x', type: 'music', start: 2, end: 2, mood: 'calm' }, /end must be after start/);
  bad({ id: 'x', type: 'music', start: 0, end: 3, mood: 'loud' }, /mood must be one of/);
  bad({ id: 'x', type: 'ambience', start: 0, end: 3, what: 'birds' }, /what must be one of/);
  bad({ id: 'x', type: 'noise' }, /type must be one of/);
  assert.equal(setShotCuesOps(w, a.id, [{ id: 'x', type: 'music', start: 0, end: 1, mood: 'calm' }, { id: 'x', type: 'music', start: 1, end: 2, mood: 'calm' }]).ok, false);
  assert.equal(setShotCuesOps(w, 'shot-nope', []).ok, false);
});

test('an id used in another shot is refused; speech past the shot end is a warning, not an error', () => {
  const w = base(), [a, b] = shotsOf(w);
  const w2 = applyOperations(w, setShotCuesOps(w, a.id, [{ id: 'snd-1', type: 'music', start: 0, end: 3, mood: 'calm' }]).ops, { internal: true });
  assert.equal(setShotCuesOps(w2, b.id, [{ id: 'snd-1', type: 'music', start: 0, end: 3, mood: 'calm' }]).ok, false);
  const long = setShotCuesOps(w, b.id, [{ id: 'l1', type: 'dialogue', t: 3, cast: 'p1', text: 'one two three four five six seven eight' }]);
  assert.equal(long.ok, true); assert.match(long.warnings.join(' '), /run past the end/);
});

test('report adds up the spoken time (estimate) and bed lengths for the shot', () => {
  const w = base(), b = shotsOf(w)[1];
  const r = shotReport(b, [{ id: 'a', type: 'dialogue', t: 0, cast: 'p1', text: 'one two three four five' }, { id: 'b', type: 'music', start: 0, end: 4, mood: 'calm' }, { id: 'c', type: 'ambience', start: 1, end: 3, what: 'wind' }]);
  assert.deepEqual(r, { length: 4, lines: 1, spokenSeconds: 2, musicSeconds: 4, ambienceSeconds: 2, cues: 3 });
});

test('newCue: a line needs a person in the cast; ids never clash; beds fill the shot', () => {
  const w = base(), a = shotsOf(w)[0];
  assert.equal(newCue(w, a, 'music').end, 6);
  assert.equal(newCue(w, a, 'dialogue').cast, 'p1');
  assert.notEqual(newCue(w, a, 'music', [{ id: 'snd-1' }]).id, 'snd-1');
  const empty = createWorld('E'); assert.throws(() => newCue(empty, { length: 5 }, 'dialogue'), /person in the cast/);
  assert.throws(() => newCue(w, a, 'other'), /type must be/);
});

test('set_sound is an internal op: not offered to the words feature, refused without internal, replaces only sound items, rejects bad fields', () => {
  assert.ok(!OP_NAMES.includes('set_sound') && !('set_sound' in OP_SHAPES) && !('set_sound' in COMPACT_SHAPES));
  const one = [{ id: 's1', kind: 'sound_music', mood: 'calm', start: 0, end: 3 }], I = { internal: true };
  assert.match(checkOperation({ op: 'set_sound', items: one }), /unknown operation/);
  assert.throws(() => applyOperations(createWorld('N'), [{ op: 'set_sound', items: one }]), /unknown operation/);
  let w = applyOperations(createWorld('R'), [{ op: 'add_item', layer: 'events', id: 'route~p1~1', kind: 'route_point', position: [1, 0, 1] }]);
  w = applyOperations(w, [{ op: 'set_sound', items: one }], I);
  assert.deepEqual(w.layers.events.items.map((i) => i.id), ['route~p1~1', 's1']);
  w = applyOperations(w, [{ op: 'set_sound', items: [] }], I);
  assert.deepEqual(w.layers.events.items.map((i) => i.id), ['route~p1~1']);
  const chk = (items) => checkOperation({ op: 'set_sound', items }, I);
  assert.match(chk([{ ...one[0], volume: 9 }]), /unknown field "volume"/);
  assert.match(chk([one[0], one[0]]), /share the id/);
  assert.match(chk([{ id: 's', kind: 'sound_music', mood: 'loud', start: 0, end: 1 }]), /mood must be one of/);
  assert.match(checkOperation({ op: 'set_sound' }, I), /needs items/);
  assert.throws(() => applyOperations(applyOperations(createWorld('D'), [{ op: 'add_item', layer: 'events', id: 's1', kind: 'other' }]), [{ op: 'set_sound', items: one }], I), /exists/);
});

test('validateWorld rejects a malformed sound item but leaves unknown sound_ kinds and other events alone', () => {
  const w = createWorld('V');
  w.layers.events.items.push({ id: 'x', kind: 'sound_music', mood: 'loud', start: 0, end: 1 });
  assert.match(validateWorld(w).join(' '), /events item "x"/);
  const ok = createWorld('V2'); ok.layers.events.items.push({ id: 'y', kind: 'sound_future', anything: 1 }, { id: 'z', kind: 'trigger', position: [0, 0, 0] });
  assert.deepEqual(validateWorld(ok), []);
});

test('sound items are not drawn as 3D shapes', () => {
  const w = applyOperations(createWorld('S'), [{ op: 'set_sound', items: [{ id: 's1', kind: 'sound_music', mood: 'calm', start: 0, end: 3 }] }], { internal: true });
  assert.equal(buildScene(w).meshes.length, 0);
});

test('soundExportOf: plain per-shot cues for the edit files, local times, spoken end is the speech estimate, empty world gives nothing', async () => {
  const { soundExportOf } = await import('../src/soundshots.mjs');
  const { estimateSpeechSeconds } = await import('../src/soundplan.mjs');
  assert.deepEqual(soundExportOf(base()), []); assert.deepEqual(soundExportOf({}), []);
  const w = base(), b = shotsOf(w)[1];
  const r = setShotCuesOps(w, b.id, [{ id: 'snd-1', type: 'dialogue', t: 1, cast: 'p1', text: 'We are late.' }, { id: 'snd-2', type: 'music', start: 0, end: 4, mood: 'tense' }, { id: 'snd-3', type: 'ambience', start: 0, end: 4, what: 'rain' }]);
  assert.ok(r.ok);
  const w2 = applyOperations(w, r.ops, { internal: true });
  assert.deepEqual(soundExportOf(w2).map((e) => [e.camera, e.start]), [['c2', 6]]);
  assert.deepEqual(soundExportOf(w2)[0].cues.filter((c) => c.kind !== 'spoken'), [{ kind: 'music', text: 'tense', start: 0, end: 4 }, { kind: 'ambience', text: 'rain', start: 0, end: 4 }]);
  assert.equal(soundExportOf(w2)[0].cues.length, 3);
  assert.deepEqual(soundExportOf(w2)[0].cues.find((c) => c.kind === 'spoken'), { kind: 'spoken', text: 'Ana: We are late.', start: 1, end: Math.round((1 + estimateSpeechSeconds('We are late.')) * 100) / 100 });
});
