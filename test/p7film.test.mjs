// Package P7 "film": speed, cross-dissolve, the street camera's length, cutting long shots, the "made with AI" mark, the spending cap,
// the engine waiting limits and lengths, and remembering more than one paid video. Pure logic only; no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../src/timeline.mjs';

const video = (film, seconds = 4, track = 'main', start = null) => T.addItem(film, track, { kind: 'video', asset: 'clip-abcdefgh1234', name: 'v', seconds }, start);

test('speed changes the length, moves what touches it along, and goes back exactly', () => {
  const a = video(T.createFilm()), b = video(a.film), film = b.film;          // two 96 frame clips side by side
  const fast = T.setSpeed(film, a.id, 4), slow = T.setSpeed(film, a.id, 0.25);
  assert.equal(T.findItem(fast, a.id).length, 24);
  assert.equal(T.findItem(fast, b.id).start, 24);                             // still touching
  assert.equal(T.findItem(slow, a.id).length, 384);
  assert.equal(T.findItem(slow, b.id).start, 384);
  assert.equal(T.validateFilm(fast), null); assert.equal(T.validateFilm(slow), null);
  const back = T.setSpeed(slow, a.id, 1);
  assert.deepEqual(back, film);                                               // no trace left: an old reader opens it
  const odd = T.setSpeed(T.setSpeed(T.trimItem(video(T.createFilm()).film, 'item-1', 'end', 95), 'item-1', 4), 'item-1', 1);
  assert.equal(T.findItem(odd, 'item-1').length, 95);
  assert.throws(() => T.setSpeed(film, a.id, 8), /0.25 to 4/);
  assert.throws(() => T.setSpeed(T.addItem(film, 'titles', { kind: 'title' }).film, 'item-3', 2), /Only videos and sounds/);
});

test('a sped-up item reads the right part of its file, and its sound carries the speed', () => {
  const a = video(T.createFilm()), film = T.setSpeed(a.film, a.id, 2), it = T.findItem(film, a.id);
  assert.equal(T.picturesAt(film, 0)[0].time, 1 / 24);
  assert.equal(T.picturesAt(film, 47)[0].time, 95 / 24);
  assert.equal(T.soundPlan(film)[0].speed, 2);
  assert.ok(!('speed' in T.soundPlan(a.film)[0]));
  const cut = T.splitItem(film, it.id, 10);
  assert.equal(T.findItem(cut.film, cut.id).offset, 20);
  const trimmed = T.trimItem(film, it.id, 'start', 10);
  assert.equal(T.findItem(trimmed, it.id).offset, 20);
  assert.equal(T.findItem(T.trimItem(trimmed, it.id, 'start', 0), it.id).offset, 0);
  assert.equal(T.findItem(T.trimItem(film, it.id, 'end', 9999), it.id).length, 48);   // never past the end of the file
});

test('one press cross-dissolves two neighbours on one layer and takes it off again; the film keeps its length', () => {
  const a = video(T.createFilm()), b = video(a.film);
  const on = T.crossDissolve(b.film, a.id);                                   // pressed on either of the two
  assert.equal(on.on, true);
  assert.equal(T.findItem(on.film, b.id).dissolve, 24);
  assert.equal(T.filmLength(on.film), T.filmLength(b.film));
  const mid = T.picturesAt(on.film, 96 + 11);
  assert.deepEqual(mid.map((p) => p.item.id), [a.id, b.id]);
  assert.equal(mid[0].opacity, 1);
  assert.equal(mid[1].opacity, 12 / 25);
  assert.ok(mid[0].time <= 4, 'a clip with nothing left after its end holds its last frame');
  assert.equal(T.picturesAt(on.film, 96 + 24).length, 1);
  const [s1, s2] = T.soundPlan(on.film);
  assert.equal(s1.fadeOut, 1); assert.equal(s2.fadeIn, 1);
  const off = T.crossDissolve(on.film, b.id);
  assert.equal(off.on, false); assert.deepEqual(off.film, b.film);
  assert.throws(() => T.crossDissolve(a.film, a.id), /right next to another/);
  assert.equal(T.picturesAt(T.moveItem(on.film, b.id, 200), 200).length, 1, 'moved apart, nothing dissolves');
});
