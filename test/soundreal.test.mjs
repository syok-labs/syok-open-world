// Real sounds: the pure parts and the files the page ships.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { ALL_SOUNDS, GROUPS, GROUND_WORDS, groupOf, lasts, recordingsOf, recordingFor, recipeFor } from '../src/soundreal.mjs';
import { SOUNDS, SURFACES, soundRecipe } from '../src/soundmake.mjs';
import { ambienceFromScene } from '../src/scenesound.mjs';
import { createWorld } from '../src/world.mjs';
import { TEMPLATES } from '../src/templates.mjs';

const dir = new URL('../site/editor/sounds/', import.meta.url);
const text = readFileSync(new URL('sounds.json', dir), 'utf8');
const manifest = JSON.parse(text);
const NEW = ['cafe', 'street', 'city', 'brook', 'river', 'night', 'forest', 'jungle', 'workshop', 'thunder', 'car_pass', 'car_door', 'car_horn', 'car_start', 'motorcycle', 'bicycle_bell', 'train', 'siren', 'jet', 'dog', 'cat', 'bird', 'crow', 'cow', 'rooster', 'doorbell', 'knock', 'creak', 'glass', 'glass_break', 'plates', 'cutlery', 'coffee_machine', 'pour', 'phone', 'applause', 'cheer', 'window'];

test('every made kind and every new kind has a plain name, a group and at least one recording', () => {
  for (const kind of [...Object.keys(SOUNDS), ...NEW]) {
    assert.ok(ALL_SOUNDS[kind], kind); assert.ok(GROUPS.includes(groupOf(kind)), kind);
    assert.ok(recordingsOf(kind).length > 0, kind);
    for (const seed of [0, 1, 2, 7]) assert.ok(recordingsOf(kind).includes(recordingFor(kind, { seed })), `${kind} ${seed}`);
  }
  for (const s of SURFACES) { assert.ok(GROUND_WORDS[s], s); assert.ok(recordingsOf('footsteps').includes(recordingFor('footsteps', { surface: s }))); }
  assert.equal(new Set(SURFACES.map((s) => recordingFor('footsteps', { surface: s }))).size, SURFACES.length);
  assert.throws(() => recordingFor('footsteps', { surface: 'lava' }), /ground/);
  assert.throws(() => recordingFor('unicorn'), /no sound/);
});
test('the variation number and the setting pick the recording, the same way every time', () => {
  assert.equal(recordingFor('waves', { seed: 1 }), recordingFor('waves', { seed: 1 }));
  assert.equal(new Set([1, 2, 3].map((seed) => recordingFor('waves', { seed }))).size, 3);
  assert.equal(recordingFor('rain', { place: 'window' }), 'rain-window');
  assert.equal(recordingFor('wind', { place: 'gale', seed: 5 }), 'wind-gale');
  assert.equal(recordingFor('fire', { place: 'large' }), 'fire-large');
});
test('each recording named is in the list, each listed one is used, and each file is there', () => {
  assert.equal(manifest.v, 1);
  const used = new Set(Object.keys(ALL_SOUNDS).flatMap(recordingsOf));
  assert.deepEqual([...used].sort(), Object.keys(manifest.sounds).sort());
  for (const [name, s] of Object.entries(manifest.sounds)) {
    assert.match(s.file, /^[a-z0-9-]+\.mp3$/, name); assert.ok(existsSync(new URL(s.file, dir)), name);
    assert.ok(Array.isArray(s.from) && s.from.length > 0, `${name} has no credit`);
    assert.ok(Array.isArray(s.loop) !== Array.isArray(s.takes), name);
    if (s.loop) assert.ok(s.loop.length === 2 && s.loop[0] >= 0 && s.loop[1] > s.loop[0], name);
    else assert.ok(s.takes.length > 0 && s.takes.every(([a, b]) => a >= 0 && b > 0), name);
  }
  // footsteps need takes, lasting sounds need a loop
  for (const kind of Object.keys(ALL_SOUNDS)) for (const n of recordingsOf(kind)) assert.equal(!!manifest.sounds[n].loop, lasts(kind), `${kind} ${n}`);
  assert.deepEqual(readdirSync(dir).sort(), [...Object.values(manifest.sounds).map((s) => s.file), 'sounds.json'].sort());
});
test('the files are MP3 and neither they nor the credits hold a web address', () => {
  assert.ok(!text.includes('//'), 'write credits without http:// (the page ships no outside addresses)');
  for (const s of Object.values(manifest.sounds)) {
    const b = readFileSync(new URL(s.file, dir));
    assert.ok(b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0), s.file);
    assert.ok(!/https?:\/\//.test(b.toString('latin1')), s.file);
  }
});
test('the plan keeps the length and peak of the made sound, and says when the computer has no stand-in', () => {
  for (const kind of Object.keys(SOUNDS)) {
    const r = recipeFor(kind, { seconds: 4, seed: 2 }), m = soundRecipe(kind, { seconds: 4, seed: 2 });
    assert.deepEqual([r.seconds, r.peak, r.standIn, r.natural], [m.seconds, m.peak, true, false], kind);
  }
  assert.equal(recipeFor('cafe', { seconds: 5 }).standIn, true);
  assert.equal(recipeFor('dog').standIn, false);
  assert.equal(recipeFor('dog').natural, true);
  assert.equal(recipeFor('door').natural, true);
  assert.equal(recipeFor('rain').natural, false);
});
test('the scene picks the better sounds by itself', () => {
  const of = (w) => ambienceFromScene(w).map((p) => (p.place ? `${p.sound}:${p.place}` : p.sound));
  const w = (...build) => { const x = createWorld('s'); x.layers.build.items.push(...build.map((kind, i) => ({ id: `${kind}-${i}`, kind, position: [i, 0, 0] }))); return x; };
  assert.deepEqual(of(w('road', 'car')), ['street']);
  assert.deepEqual(of(w('road')), ['city']);
  assert.deepEqual(of(w('stream')), ['brook']);
  assert.deepEqual(of(w('sea_water')), ['waves']);
  assert.deepEqual(of(w(...Array(8).fill('tree'))), ['forest']);
  const night = w(...Array(8).fill('tree')); night.sky = { hour: 23, weather: 'clear', amount: 1 };
  assert.deepEqual(of(night), ['night']);
  night.name = 'Jungle camp'; assert.deepEqual(of(night), ['jungle']);
  const rain = w('counter', 'ceiling'); rain.name = 'Small cafe'; rain.sky = { hour: 23, weather: 'rain', amount: 1 };
  assert.deepEqual(of(rain), ['rain:window', 'cafe']);
  assert.deepEqual(of(w('ceiling', 'desk')), ['room']);
  for (const [name, make] of Object.entries(TEMPLATES)) for (const p of ambienceFromScene(make())) assert.ok(ALL_SOUNDS[p.sound] && recipeFor(p.sound, { seconds: 3 }).standIn, `${name} ${p.sound}`);
});
