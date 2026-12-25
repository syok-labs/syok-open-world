import test from 'node:test';
import assert from 'node:assert/strict';
import { ENTRIES } from '../src/templates/films.mjs';
import { validateFilm, toJson, fromJson, filmLength, exportLength, endOf, itemsOn, picturesAt, soundPlan, addItem } from '../src/timeline.mjs';

test('at least ten film layouts with the exact catalogue shape', () => {
  assert.ok(ENTRIES.length >= 10);
  assert.equal(new Set(ENTRIES.map((e) => e.id)).size, ENTRIES.length);
  for (const e of ENTRIES) {
    assert.deepEqual(Object.keys(e), ['id', 'name', 'type', 'category', 'tags', 'about', 'film'], e.id);
    assert.match(e.id, /^film_[a-z0-9_]+$/);
    assert.equal(e.type, 'film'); assert.equal(e.category, 'Film layouts');
    const words = e.name.split(' ').length; assert.ok(words >= 2 && words <= 4, `${e.id}: ${e.name}`);
    assert.ok(e.tags.length >= 1 && e.tags.length <= 6, e.id);
    assert.ok(e.about.length <= 120 && e.about.endsWith('.'), e.id);
  }
});

test('every layout passes the timeline checks, is the same twice, survives saving and holds no media', () => {
  for (const e of ENTRIES) {
    const f = e.film();
    assert.equal(validateFilm(f), null, e.id);
    assert.deepEqual(f, e.film(), e.id);
    assert.deepEqual(fromJson(toJson(f)), f, e.id);
    assert.ok(f.items.every((i) => i.kind === 'title' && !('asset' in i)), e.id);
    assert.deepEqual(soundPlan(f), [], e.id);
    assert.deepEqual(itemsOn(f, 'main'), [], `${e.id}: the Video layer is left free for clips`);
    for (const id of ['voice', 'music', 'effects']) assert.deepEqual(itemsOn(f, id), [], e.id);
  }
});

test('shot notes run end to end with no gap, and the sound notes never show in the picture', () => {
  for (const e of ENTRIES) {
    const f = e.film(), shots = itemsOn(f, 'layer-3');
    assert.ok(shots.length >= 3, e.id);
    let at = 0;
    for (const [i, s] of shots.entries()) { assert.equal(s.start, at, e.id); assert.match(s.text, new RegExp(`^Shot ${i + 1}: `)); at += s.length; }
    assert.equal(at, filmLength(f), `${e.id}: nothing runs past the last shot`);
    assert.deepEqual(f.tracks.filter((t) => t.guide).map((t) => [t.name, t.hidden]), [['Shot notes', false], ['Voice ideas', true], ['Music ideas', true]], e.id);
    assert.deepEqual(itemsOn(f, 'over'), [], `${e.id}: the On top layer is left free`);
    for (let frame = 0; frame < at; frame += 24) assert.ok(picturesAt(f, frame).every(({ item }) => !item.track.startsWith('layer-')), e.id);
    // even with every guide layer shown, the saved picture holds no note, and the saved length is that of the real title cards
    const shown = { ...f, tracks: f.tracks.map((t) => ({ ...t, hidden: false })) };
    for (let frame = 0; frame < at; frame += 24) assert.ok(picturesAt(shown, frame).every(({ item }) => item.track === 'titles'), e.id);
    assert.equal(exportLength(shown), Math.max(...itemsOn(f, 'titles').map(endOf)), e.id);
  }
});

test('the lengths are the ones in the names, and a clip can be added to the free Video layer', () => {
  const seconds = (id) => { const f = ENTRIES.find((e) => e.id === id).film(); return filmLength(f) / f.fps; };
  assert.equal(seconds('film_advert_15'), 15);
  assert.equal(seconds('film_trailer_30'), 30);
  assert.equal(seconds('film_short_story_60'), 60);
  assert.equal(seconds('film_explainer_60'), 60);
  const f = ENTRIES[0].film(), r = addItem(f, 'main', { kind: 'video', asset: 'clip-1a2b3c4d', name: 'clip', seconds: 4 }, 0);
  assert.equal(r.film.items.find((i) => i.id === r.id).start, 0);
});
