// Sound for this film (plan item 8): the pure parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { soundRecipe, scoreRecipe, noiseSamples, wavBytes, SOUNDS, SURFACES, LOOP_SECONDS } from '../src/soundmake.mjs';
import { sceneLines, setVoiceOp, voiceOf, walkers, ambienceFromScene, VOICES } from '../src/scenesound.mjs';
import { placeSounds } from '../src/soundfilm.mjs';
import { MUSIC_ADAPTERS, sendableMusicEngines } from '../src/musicengines.mjs';
import { createFilm, addItem, validateFilm, createHistory, commit, undo } from '../src/timeline.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';

test('the same seed gives the same recipe and noise; another seed gives another', () => {
  for (const kind of Object.keys(SOUNDS)) {
    assert.deepEqual(soundRecipe(kind, { seconds: 6, seed: 3 }), soundRecipe(kind, { seconds: 6, seed: 3 }), kind);
    assert.notDeepEqual(soundRecipe(kind, { seconds: 6, seed: 3 }), soundRecipe(kind, { seconds: 6, seed: 4 }), kind);
    const r = soundRecipe(kind, { seconds: 6, seed: 3 });
    assert.ok(r.beds.length + r.hits.length + r.tones.length > 0, kind);
    for (const h of [...r.hits, ...r.tones]) assert.ok(h.t >= 0 && h.t < 6 && h.dur > 0, `${kind} ${JSON.stringify(h)}`);
  }
  for (const c of ['white', 'pink', 'brown', 'drops']) {
    const a = noiseSamples(c, LOOP_SECONDS * 100, 9);
    assert.deepEqual(a, noiseSamples(c, LOOP_SECONDS * 100, 9)); assert.notDeepEqual(a, noiseSamples(c, LOOP_SECONDS * 100, 10));
    assert.ok(a.some((v) => v !== 0) && a.every(Number.isFinite), c);
  }
  assert.deepEqual(scoreRecipe({ seconds: 20, seed: 2 }), scoreRecipe({ seconds: 20, seed: 2 }));
});
test('footsteps: one footfall per given moment on each surface; bad settings are refused', () => {
  for (const surface of SURFACES) {
    const r = soundRecipe('footsteps', { seconds: 3, surface, times: [0.5, 1.2, 2.1] });
    const firsts = r.hits.map((h) => h.t);
    for (const t of [0.5, 1.2, 2.1]) assert.ok(firsts.includes(t), `${surface} ${t}`);
    assert.ok(firsts.every((t) => t >= 0.5 && t < 2.4));
  }
  assert.throws(() => soundRecipe('footsteps', { surface: 'lava' }), /ground/);
  assert.throws(() => soundRecipe('rain', { seconds: 601 }), /600/);
  assert.throws(() => soundRecipe('thunder'), /no made sound/);
  assert.throws(() => scoreRecipe({ seconds: 10, bpm: 400 }), /tempo/);
  assert.throws(() => scoreRecipe({ seconds: 10, mode: 'x' }), /major or minor/);
});
test('the score fits the length asked for, follows the tempo and the mood', () => {
  const a = scoreRecipe({ seconds: 13, bpm: 60, mode: 'major', seed: 1 }), b = scoreRecipe({ seconds: 13, bpm: 120, mode: 'major', seed: 1 }), c = scoreRecipe({ seconds: 13, bpm: 60, mode: 'minor', seed: 1 });
  for (const r of [a, b, c]) assert.ok(r.tones.every((n) => n.t + n.dur <= 13 + 1e-3));
  assert.ok(b.tones.length > a.tones.length); assert.notDeepEqual(a.tones, c.tones);
});
test('wavBytes writes a 16-bit mono WAV', () => {
  const w = wavBytes(Float32Array.from([0, 1, -1, 2]), 48000), v = new DataView(w.buffer);
  assert.equal(String.fromCharCode(...w.slice(0, 4)), 'RIFF'); assert.equal(w.length, 44 + 8); assert.equal(v.getUint32(24, true), 48000);
  assert.deepEqual([0, 1, 2, 3].map((i) => v.getInt16(44 + i * 2, true)), [0, 32767, -32767, 32767]);
});

function scene() {
  const w = createWorld('s');
  w.layers.shoot.duration = 8;
  w.layers.cast.items.push({ id: 'ana', kind: 'person', name: 'Ana', position: [0, 0, 0], heading: 0, scale: 1 }, { id: 'ben', kind: 'person', name: 'Ben', position: [2, 0, 0], heading: 0, scale: 1 });
  w.layers.events.items.push(
    { id: 'snd-2', kind: 'sound_dialogue', cast: 'ben', text: 'Now.', t: 3 }, { id: 'snd-1', kind: 'sound_dialogue', cast: 'ana', text: 'Wait here.', t: 1 },
    { id: 'snd-3', kind: 'sound_dialogue', cast: 'ana', text: 'Please.', t: 5 });
  return w;
}
test('spoken lines come in time order with one voice per person, kept in the world with one operation', () => {
  const w = scene();
  assert.deepEqual(sceneLines(w).map((l) => [l.id, l.who, l.voice.id]), [['snd-1', 'Ana', 'melo-en'], ['snd-2', 'Ben', 'melo-en'], ['snd-3', 'Ana', 'melo-en']]);
  const op = setVoiceOp(w, 'ana', 'melo-fr');
  assert.equal(op.op, 'set_sound'); assert.equal(op.items.length, 3);
  w.layers.events.items = op.items;
  assert.deepEqual(validateWorld(w), []);
  assert.deepEqual(sceneLines(w).map((l) => l.voice.id), ['melo-fr', 'melo-en', 'melo-fr']);
  assert.equal(voiceOf(w, 'ben').id, 'melo-en');
  assert.throws(() => setVoiceOp(w, 'ana', 'premium'), /listed voices/);
  assert.ok(VOICES.every((v) => v.route === 'melo' || v.route === 'fish'));
});
test('footsteps follow the walking route and the leg swing of the figure', () => {
  const w = scene();
  assert.deepEqual(walkers(w), []);
  w.layers.events.items.push({ id: 'route~ana~speed', kind: 'route_speed', position: [1.4, 0, 0] },
    { id: 'route~ana~0', kind: 'route_point', position: [0, 0, 0] }, { id: 'route~ana~1', kind: 'route_point', position: [5.6, 0, 0] });
  const [a] = walkers(w);
  assert.equal(a.walk, 4); assert.equal(a.times.length, 8);                  // 1.4 m/s is one cycle of two steps a second
  for (let i = 1; i < a.times.length; i++) assert.ok(Math.abs(a.times[i] - a.times[i - 1] - 0.5) <= 0.011);
});
test('ambience is proposed from weather, water, street, interior and crowd, and from written cues', () => {
  const of = (w) => ambienceFromScene(w).map((p) => p.sound);
  const w = scene();
  assert.deepEqual(of(w), ['wind']);
  w.sky = { hour: 12, weather: 'rain', amount: 1 };
  w.layers.build.items.push({ id: 'p', kind: 'pond', position: [0, 0, 0], params: { radius: 20 } }, { id: 'r', kind: 'road', position: [0, 0, 0] });
  assert.deepEqual(of(w), ['rain', 'waves', 'city']);
  w.layers.build.items = [{ id: 'room-1', kind: 'wall', role: 'wall north 0', position: [0, 0, 0] }];
  assert.deepEqual(of(w), ['rain', 'room']);
  assert.ok(ambienceFromScene(w)[0].volume < 0.5);
  w.layers.events.items.push({ id: 'amb', kind: 'sound_ambience', what: 'traffic', start: 2, end: 6 });
  assert.deepEqual(ambienceFromScene(w)[0], { key: 'cue-amb', sound: 'city', start: 2, end: 6, volume: 0.8, why: 'your sound cue "traffic"' });
});
test('sounds go on their layer at the exact time, overlaps get a further layer, making again replaces, one Undo step', () => {
  const clip = 'clip-0123456789abcdef';
  let film = createFilm();
  film = addItem(film, 'voice', { kind: 'audio', asset: clip, name: 'mine', seconds: 1 }, 0).film;   // the person's own clip stays
  const list = [{ made: 'voice:a', asset: clip, name: 'A', seconds: 2, at: 2 }, { made: 'voice:b', asset: clip, name: 'B', seconds: 2, at: 3, volume: 0.5, fadeIn: 1, fadeOut: 5 }];
  const r = placeSounds(film, 'voice', list);
  assert.equal(validateFilm(r.film), null);
  assert.deepEqual(r.placed.map((p) => [p.made, p.track, p.start]), [['voice:a', 'voice', 48], ['voice:b', 'voice-2', 72]]);
  const b = r.film.items.find((i) => i.made === 'voice:b');
  assert.deepEqual([b.volume, b.fadeIn, b.fadeOut], [0.5, 24, 24]);
  assert.equal(r.film.tracks.at(-1).name, 'Voice 2');
  const again = placeSounds(r.film, 'voice', list);
  assert.equal(again.film.items.length, 3); assert.equal(again.film.tracks.length, r.film.tracks.length);
  const h = undo(commit(createHistory(film), r.film));
  assert.equal(h.now, film);
  assert.throws(() => placeSounds(film, 'nope', list), /Unknown/);
  assert.throws(() => placeSounds(film, 'voice', Array.from({ length: 20 }, (_, i) => ({ made: `voice:${i}`, asset: clip, name: 'x', seconds: 2, at: 1 }))), /no room/);
});
test('no music engine can send anything, and each says what it would need', () => {
  assert.equal(sendableMusicEngines().length, 0);
  for (const a of MUSIC_ADAPTERS) {
    assert.equal(a.built, false); assert.equal(a.canSend({}).ok, false); assert.equal(a.estimate(), null); assert.throws(() => a.buildRequest({}));
    assert.match(a.disabledReason, /would need/); assert.ok(a.needs.key);
  }
});
