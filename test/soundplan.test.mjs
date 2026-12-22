import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.mjs';
import { makeCueSheet, validateSoundItem, estimateSpeechSeconds, summarise, MAX_LINE_CHARS, MAX_CUES, MAX_TOTAL_CHARS, MAX_MUSIC_SECONDS, MOODS } from '../src/soundplan.mjs';

const person = (id, name) => ({ id, kind: 'person', label: 'hand_made', position: [0, 0, 0], heading: 0, scale: 1, name });
const line = (id, cast, t, text) => ({ id, kind: 'sound_dialogue', cast, t, text });
function world({ cast = [], events = [], duration = 10, cuts } = {}) {
  const w = createWorld('T'); w.layers.cast.items.push(...cast); w.layers.events.items.push(...events); w.layers.shoot.duration = duration;
  if (cuts) w.layers.shoot.cuts = cuts; return w;
}

test('estimate: 5 words is 2 s, never under 0.5 s, empty is 0.5', () => {
  assert.equal(estimateSpeechSeconds('one two three four five'), 2);
  assert.equal(estimateSpeechSeconds('hi'), 0.5);
  assert.equal(estimateSpeechSeconds(''), 0.5);
});

test('a world with no sound items gets one default music bed and cast ambience', () => {
  const w = world({ cast: [person('p1'), { id: 'c1', kind: 'crowd', position: [0, 0, 0], heading: 0, scale: 1, count: 5 }, { id: 'v1', kind: 'vehicle', position: [0, 0, 0], heading: 0, scale: 1 }] });
  const s = makeCueSheet(w);
  assert.equal(s.ok, true);
  assert.deepEqual(s.cues.map((c) => c.id).sort(), ['auto-crowd', 'auto-music', 'auto-traffic']);
  assert.ok(s.cues.every((c) => c.auto && c.start === 0 && c.end === 10));
  assert.equal(s.totals.musicSeconds, 10);
});

test('defaults can be turned off, and any sound item stops them', () => {
  assert.equal(makeCueSheet(world(), { defaults: false }).cues.length, 0);
  const w = world({ cast: [person('p1', 'Ana')], events: [line('l1', 'p1', 1, 'Hello there')] });
  assert.deepEqual(makeCueSheet(w).cues.map((c) => c.id), ['l1']);
});

test('a spoken line gets speaker name, estimated end and the camera on screen', () => {
  const w = world({ cast: [person('p1', 'Ana')], events: [line('l1', 'p1', 6, 'one two three four five')], cuts: [{ camera: 'a', start: 0, end: 5 }, { camera: 'b', start: 5, end: 10 }] });
  const [c] = makeCueSheet(w).cues;
  assert.deepEqual([c.type, c.speakerName, c.start, c.end, c.estimated, c.camera, c.chars], ['dialogue', 'Ana', 6, 8, true, 'b', 23]);
});

test('speaker falls back to id; no cuts means camera null', () => {
  const [c] = makeCueSheet(world({ cast: [person('p1')], events: [line('l1', 'p1', 0, 'Hi')] })).cues;
  assert.equal(c.speakerName, 'p1'); assert.equal(c.camera, null);
});

test('a line by someone not in the cast, or by a vehicle, blocks', () => {
  const v = { id: 'v1', kind: 'vehicle', position: [0, 0, 0], heading: 0, scale: 1 };
  const a = makeCueSheet(world({ events: [line('l1', 'ghost', 1, 'Boo')] }));
  assert.equal(a.ok, false); assert.match(a.problems[0].message, /not in the cast/);
  const b = makeCueSheet(world({ cast: [v], events: [line('l1', 'v1', 1, 'Beep')] }));
  assert.equal(b.ok, false); assert.match(b.problems[0].message, /only a person can speak/);
});

test('line after the clip end blocks; line that runs past it warns', () => {
  assert.equal(makeCueSheet(world({ cast: [person('p1')], events: [line('l1', 'p1', 10, 'Late')] })).ok, false);
  const s = makeCueSheet(world({ cast: [person('p1')], events: [line('l1', 'p1', 9, 'one two three four five six seven')] }));
  assert.equal(s.ok, true); assert.match(s.problems[0].message, /run past the clip end/);
});

test('the same person cannot talk over themselves, two people can overlap', () => {
  const ev = [line('a', 'p1', 0, 'one two three four five six'), line('b', 'p1', 1, 'again')];
  const s = makeCueSheet(world({ cast: [person('p1', 'Ana'), person('p2')], events: ev }));
  assert.equal(s.problems.length, 1); assert.match(s.problems[0].message, /Ana.*still speaking/);
  const t = makeCueSheet(world({ cast: [person('p1'), person('p2')], events: [ev[0], line('b', 'p2', 1, 'again')] }));
  assert.equal(t.problems.length, 0);
});

test('cues are sorted by start time then end then id', () => {
  const w = world({ cast: [person('p1')], events: [line('z', 'p1', 3, 'Hi'), { id: 'm', kind: 'sound_music', mood: 'epic', start: 0, end: 4 }, line('a', 'p1', 3, 'Hi')] });
  assert.deepEqual(makeCueSheet(w).cues.map((c) => c.id), ['m', 'a', 'z']);
});

test('music and ambience are trimmed to the clip, and validated', () => {
  const s = makeCueSheet(world({ events: [{ id: 'm', kind: 'sound_music', mood: 'tense', start: 2, end: 30 }] }));
  assert.equal(s.cues[0].end, 10); assert.equal(s.problems[0].level, 'warn');
  assert.equal(makeCueSheet(world({ events: [{ id: 'm', kind: 'sound_music', mood: 'angry', start: 0, end: 4 }] })).ok, false);
  assert.equal(makeCueSheet(world({ events: [{ id: 'm', kind: 'sound_music', mood: 'calm', start: 4, end: 4 }] })).ok, false);
  assert.equal(makeCueSheet(world({ events: [{ id: 'm', kind: 'sound_ambience', what: 'rain', start: 12, end: 14 }] })).ok, false);
});

test('validateSoundItem: limits and non-sound items', () => {
  assert.equal(validateSoundItem({ id: 'x', kind: 'camera' }), null);
  assert.match(validateSoundItem(line('l', 'p', 0, 'x'.repeat(MAX_LINE_CHARS + 1))), /at most 300/);
  assert.equal(validateSoundItem(line('l', 'p', 0, 'x'.repeat(MAX_LINE_CHARS))), null);
  assert.match(validateSoundItem(line('l', 'p', -1, 'x')), /seconds/);
  assert.match(validateSoundItem(line('l', 'p', NaN, 'x')), /seconds/);
  assert.match(validateSoundItem(line('l', 'p', 0, '   ')), /needs text/);
  assert.match(validateSoundItem(null), /not an object/);
  for (const m of MOODS) assert.equal(validateSoundItem({ id: 'm', kind: 'sound_music', mood: m, start: 0, end: 1 }), null);
});

test('duplicate ids and unknown sound kinds are reported', () => {
  const s = makeCueSheet(world({ cast: [person('p1')], events: [line('l1', 'p1', 0, 'a'), line('l1', 'p1', 2, 'b'), { id: 'q', kind: 'sound_fart' }] }));
  assert.equal(s.ok, false);
  assert.ok(s.problems.some((p) => /share the id/.test(p.message)));
  assert.ok(s.problems.some((p) => p.level === 'warn' && /unknown sound kind/.test(p.message)));
});

test('caps: too many cues, too many spoken characters, too much music all block', () => {
  const many = Array.from({ length: MAX_CUES + 1 }, (_, i) => ({ id: 'm' + i, kind: 'sound_ambience', what: 'wind', start: 0, end: 1 }));
  assert.match(makeCueSheet(world({ events: many })).problems.at(-1).message, /at most 200 cues/);
  const cast = [person('p1')], lines = Array.from({ length: 70 }, (_, i) => line('l' + i, 'p1', i * 0.1, 'x'.repeat(300)));
  const s = makeCueSheet(world({ cast, events: lines, duration: 600 }));
  assert.ok(70 * 300 > MAX_TOTAL_CHARS); assert.ok(s.problems.some((p) => /spoken characters/.test(p.message))); assert.equal(s.ok, false);
  const beds = Array.from({ length: 2 }, (_, i) => ({ id: 'b' + i, kind: 'sound_music', mood: 'calm', start: 0, end: 400 }));
  const m = makeCueSheet(world({ events: beds, duration: 600 }));
  assert.ok(800 > MAX_MUSIC_SECONDS); assert.ok(m.problems.some((p) => /of music/.test(p.message)));
});

test('bad inputs never throw', () => {
  for (const w of [null, undefined, {}, { layers: 5 }, 'x']) assert.equal(makeCueSheet(w).ok, false);
  const w = world(); w.layers.shoot.duration = 0; assert.equal(makeCueSheet(w).ok, false);
  w.layers.shoot.duration = 601; assert.equal(makeCueSheet(w).ok, false);
});

test('the input world is not changed', () => {
  const w = world({ cast: [person('p1')], events: [line('l1', 'p1', 1, 'Hi')] }); const before = JSON.stringify(w);
  makeCueSheet(w); assert.equal(JSON.stringify(w), before);
});

test('summarise says plainly that nothing is sent', () => {
  const s = makeCueSheet(world({ cast: [person('p1')], events: [line('l1', 'p1', 1, 'Hi')] }), { defaults: false });
  assert.equal(summarise(s), '1 spoken line, 0 s of music, 0 ambience beds; 0 to fix, 0 warnings. Nothing is sent anywhere.');
});
