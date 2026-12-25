import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../src/timeline.mjs';
const A = 'clip-aaaaaaaa1', B = 'clip-bbbbbbbb1';
const video = (seconds, asset = A) => ({ kind: 'video', asset, name: 'Shot', seconds });
const spans = (f, t) => T.itemsOn(f, t).map((i) => [i.start, T.endOf(i)]);
const three = () => { let f = T.createFilm(); for (const s of [2, 3, 1]) f = T.addItem(f, 'main', video(s)).film; return f; };

test('clips added without a place follow each other; a place that is taken gives the nearest free one', () => {
  const f = three();
  assert.deepEqual(spans(f, 'main'), [[0, 48], [48, 120], [120, 144]]); assert.equal(T.filmLength(f), 144);
  const r = T.addItem(f, 'main', video(1), 60);
  assert.deepEqual(spans(r.film, 'main').at(-1), [144, 168]);
  assert.equal(T.validateFilm(r.film), null);
});
test('a layer takes only its own kind', () => {
  const f = T.createFilm();
  assert.throws(() => T.addItem(f, 'voice', video(1)), /Only sounds/); assert.throws(() => T.addItem(f, 'main', { kind: 'audio', asset: A, seconds: 1 }), /sound layer/);
  const r = T.addItem(f, 'titles', { kind: 'title' }); assert.throws(() => T.moveItem(r.film, r.id, 0, 'music'), /picture layer/);
});
test('move: to another layer, never below zero, never onto a neighbour', () => {
  const f = three();
  assert.deepEqual(spans(T.moveItem(f, 'item-2', -50, 'over'), 'over'), [[0, 72]]);
  const gap = T.moveItem(f, 'item-3', 400);
  assert.deepEqual(spans(gap, 'main').at(-1), [400, 424]);
  assert.deepEqual(spans(T.moveItem(gap, 'item-3', 100), 'main').at(-1), [120, 144]);
});
test('trim: stops at the file, at the neighbour and at one frame; the picture under the rest does not shift', () => {
  let f = three();
  f = T.trimItem(f, 'item-2', 'start', 60);
  assert.deepEqual(T.findItem(f, 'item-2').offset, 12); assert.deepEqual(spans(f, 'main')[1], [60, 120]);
  assert.equal(T.picturesAt(f, 80)[0].time, T.picturesAt(three(), 80)[0].time);
  assert.equal(T.findItem(T.trimItem(f, 'item-2', 'start', 0), 'item-2').start, 48);
  assert.equal(T.findItem(T.trimItem(f, 'item-2', 'end', 999), 'item-2').length, 60);
  assert.equal(T.findItem(T.trimItem(f, 'item-3', 'end', 999), 'item-3').length, 24);   // the file ends there
  assert.equal(T.findItem(T.trimItem(f, 'item-1', 'end', -5), 'item-1').length, 1);
  const t = T.addItem(f, 'titles', { kind: 'title' }, 10); assert.equal(T.findItem(T.trimItem(t.film, t.id, 'end', 500), t.id).length, 490);   // a title has no file to run out of
});
test('split: both parts play what the whole did; fades stay on the outer ends', () => {
  let f = T.setItem(three(), 'item-2', { fadeIn: 10, fadeOut: 8 });
  const before = [48, 70, 90, 119].map((n) => T.picturesAt(f, n)[0].time), r = T.splitItem(f, 'item-2', 80);
  assert.deepEqual([48, 70, 90, 119].map((n) => T.picturesAt(r.film, n)[0].time), before);
  assert.deepEqual([T.findItem(r.film, 'item-2'), T.findItem(r.film, r.id)].map((i) => [i.fadeIn, i.fadeOut]), [[10, 0], [0, 8]]);
  assert.throws(() => T.splitItem(f, 'item-2', 48), /red line/); assert.throws(() => T.splitItem(f, 'item-2', 120), /red line/);
});
test('delete leaves a gap or closes it, on that layer only; duplicate lands in a free place', () => {
  let f = T.addItem(three(), 'over', { kind: 'image', asset: B }, 100).film;
  assert.deepEqual(spans(T.deleteItem(f, 'item-1'), 'main')[0], [48, 120]);
  const closed = T.deleteItem(f, 'item-1', true);
  assert.deepEqual(spans(closed, 'main'), [[0, 72], [72, 96]]); assert.deepEqual(spans(closed, 'over'), [[100, 172]]);
  assert.deepEqual(spans(T.duplicateItem(f, 'item-1').film, 'main').at(-1), [144, 192]);
});
test('pictures: lowest layer first, hidden layers left out, fades', () => {
  let f = T.addItem(three(), 'titles', { kind: 'title', text: 'Hi' }, 0).film;
  assert.deepEqual(T.picturesAt(f, 0).map((p) => p.item.kind), ['video', 'title']);
  assert.deepEqual(T.picturesAt(T.setTrack(f, 'main', { hidden: true }), 0).map((p) => p.item.kind), ['title']);
  f = T.setItem(f, 'item-1', { fadeIn: 3, fadeOut: 1 }); const it = T.findItem(f, 'item-1');
  assert.deepEqual([0, 1, 2, 3, 46, 47, 48].map((n) => T.opacityAt(it, n)), [0.25, 0.5, 0.75, 1, 1, 0.5, 0]);
});
test('sounds: muted layers and silent items are left out; the loudness line can be entered in the middle', () => {
  let f = T.addItem(three(), 'music', { kind: 'audio', asset: B, seconds: 10 }, 24).film;
  f = T.setItem(f, 'item-4', { volume: 0.5, fadeIn: 24, fadeOut: 48 }); f = T.setItem(f, 'item-1', { volume: 0 });
  const plan = T.soundPlan(f); assert.deepEqual(plan.map((p) => p.id), ['item-2', 'item-3', 'item-4']);
  const m = plan[2]; assert.deepEqual([m.start, m.length], [1, 10]);
  assert.deepEqual(T.loudnessFrom(m), [[0, 0], [1, 0.5], [8, 0.5], [10, 0]]);
  assert.deepEqual(T.loudnessFrom(m, 9), [[9, 0.25], [10, 0]]); assert.deepEqual(T.loudnessFrom(m, 0.5)[0], [0.5, 0.25]);
  assert.deepEqual(T.loudnessFrom(plan[0]), [[0, 1], [3, 1]]);
  assert.equal(T.soundPlan(T.setTrack(f, 'main', { muted: true })).length, 1);
});
test('fades never pass each other or outlive a trim', () => {
  let f = T.setItem(three(), 'item-1', { fadeIn: 30 }); f = T.setItem(f, 'item-1', { fadeOut: 100 });
  assert.deepEqual([T.findItem(f, 'item-1').fadeIn, T.findItem(f, 'item-1').fadeOut], [30, 18]);
  const t = T.findItem(T.trimItem(f, 'item-1', 'end', 20), 'item-1'); assert.deepEqual([t.fadeIn, t.fadeOut], [20, 0]);
});
test('settings that do not fit are refused, and the film passed in never changes', () => {
  const f = three(), text = T.toJson(f);
  for (const p of [{ volume: 3 }, { scale: 0 }, { text: 'x' }, { start: 4 }, { volume: NaN }]) assert.throws(() => T.setItem(f, 'item-1', p), T.FilmError);
  T.splitItem(f, 'item-1', 5); T.setTrack(f, 'main', { muted: true }); assert.equal(T.toJson(f), text);
});
test('layers: add on top or at the bottom, remove only when empty and not the last of its kind', () => {
  let f = T.addTrack(T.createFilm(), 'picture').film; f = T.addTrack(f, 'sound').film;
  assert.equal(f.tracks[0].id, 'layer-1'); assert.equal(f.tracks.at(-1).id, 'layer-2');
  assert.equal(T.removeTrack(f, 'layer-1').tracks.length, 7);
  assert.throws(() => T.removeTrack(three(), 'main'), /not empty/);
  for (const id of ['voice', 'music']) f = T.removeTrack(f, id); f = T.removeTrack(f, 'layer-2');
  assert.throws(() => T.removeTrack(f, 'effects'), /at least one/);
});
test('save and open: same film back; damaged, overlapping or too long films are refused', () => {
  const f = three(); assert.deepEqual(T.fromJson(T.toJson(f)), f);
  assert.throws(() => T.fromJson('{'), /not readable/); assert.throws(() => T.fromJson('{}'), /not a film/);
  const bad = structuredClone(f); bad.items[1].start = 10; assert.throws(() => T.toJson(bad), /overlap/);
  const past = structuredClone(f); past.items[0].offset = 5; assert.throws(() => T.toJson(past), /past the end/);
  assert.throws(() => T.addItem(f, 'music', { kind: 'audio', asset: A, seconds: 60 * 16 }), /at most 15 minutes/);
  assert.throws(() => T.addItem(f, 'main', { kind: 'video', asset: 'https://x', seconds: 1 }), /kept file/);
});
test('boxes, words, time and undo', () => {
  const f = T.createFilm(), it = { x: 50, y: 50, scale: 100 };
  assert.deepEqual(T.fitBox(f, it, 1080, 1920), { x: 437.5, y: 0, width: 405, height: 720 });
  const quarter = T.fitBox(f, { x: 25, y: 25, scale: 50 }, 1920, 1080); for (const k of Object.keys(quarter)) quarter[k] = Math.round(quarter[k] * 1e6) / 1e6 || 0;
  assert.deepEqual(quarter, { x: 0, y: 0, width: 640, height: 360 });
  assert.deepEqual(T.wrapText('one two three\nfour', 7, (s) => s.length), ['one two', 'three', 'four']); assert.deepEqual(T.wrapText('incomprehensible', 3, (s) => s.length), ['incomprehensible']);
  assert.equal(T.timecode(24 * 61 + 5, 24), '01:01:05');
  let h = T.createHistory(f); const g = three(); h = T.commit(h, g); assert.equal(T.undo(h).now, f); assert.equal(T.redo(T.undo(h)).now, g); assert.equal(T.undo(T.undo(h)).now, f);
  assert.equal(T.sizeOf(T.setSize(f, 'tall-1080')), 'tall-1080'); assert.throws(() => T.setSize(f, 'x'), /listed/);
});

// ---- guide layers ----
const guided = () => {
  let f = T.createFilm();
  f = { ...f, tracks: [{ id: 'notes', kind: 'picture', name: 'Shot notes', muted: false, hidden: false, guide: true }, ...f.tracks] };
  f = T.addItem(f, 'notes', { kind: 'title', text: 'Shot 1' }, 0).film;           // 0 to 72
  f = T.addItem(f, 'notes', { kind: 'title', text: 'Shot 2' }, 72).film;          // 72 to 144
  return T.addItem(f, 'titles', { kind: 'title', text: 'Real words' }, 24).film;  // 24 to 96
};
test('a guide layer is left out of the saved picture and length, and shown only when asked', () => {
  const f = guided();
  assert.equal(T.validateFilm(f), null);
  assert.equal(T.filmLength(f), 144); assert.equal(T.exportLength(f), 96);
  assert.deepEqual(T.picturesAt(f, 30).map((p) => p.item.text), ['Real words']);
  assert.deepEqual(T.picturesAt(f, 30, { guides: true }).map((p) => [p.item.text, p.guide ?? false]), [['Real words', false], ['Shot 1', true]]);
  assert.deepEqual(T.picturesAt(T.setTrack(f, 'notes', { hidden: true }), 30, { guides: true }).map((p) => p.item.text), ['Real words']);
  assert.equal(T.exportLength(T.deleteItem(f, 'item-3')), 0, 'notes alone make no film');
});
test('the guide flag survives saving, loading and undo, and a film without it is read as before', () => {
  const f = guided(), back = T.fromJson(T.toJson(f));
  assert.deepEqual(back, f); assert.equal(back.tracks[0].guide, true);
  const h = T.commit(T.createHistory(f), T.deleteItem(f, 'item-1'));
  assert.equal(T.undo(h).now.tracks[0].guide, true); assert.equal(T.redo(T.undo(h)).now.tracks[0].guide, true);
  const old = three();
  assert.ok(old.tracks.every((t) => !('guide' in t)));
  assert.equal(T.exportLength(old), T.filmLength(old));
  assert.deepEqual(T.picturesAt(old, 80), T.picturesAt(old, 80, { guides: true }));
});
test('a guide layer takes notes only, is always a picture layer, and never is the only picture layer', () => {
  const f = guided(), words = /A guide layer holds notes only/;
  assert.throws(() => T.addItem(f, 'notes', { kind: 'image', asset: 'clip-1a2b3c4d', name: 'p' }, 200), words);
  assert.throws(() => T.addItem(f, 'notes', { kind: 'video', asset: 'clip-1a2b3c4d', name: 'v', seconds: 1 }, 200), words);
  const withClip = T.addItem(f, 'main', { kind: 'video', asset: 'clip-1a2b3c4d', name: 'v', seconds: 1 }, 0);
  assert.throws(() => T.moveItem(withClip.film, withClip.id, 200, 'notes'), words);
  const flag = (id, guide) => T.validateFilm({ ...f, tracks: f.tracks.map((t) => (t.id === id ? { ...t, guide } : t)) });
  assert.equal(flag('voice', true), 'a layer is not valid'); assert.equal(flag('over', 'yes'), 'a layer is not valid');
  const bare = { ...T.createFilm(), items: [] };
  assert.match(T.validateFilm({ ...bare, tracks: bare.tracks.map((t) => (t.kind === 'picture' ? { ...t, guide: true } : t)) }), /not a guide/);
  const two = { ...bare, tracks: bare.tracks.filter((t) => !['over', 'main'].includes(t.id)).concat({ id: 'layer-1', kind: 'picture', name: 'g', muted: false, hidden: false, guide: true }) };
  assert.throws(() => T.removeTrack(two, 'titles'), /at least one picture layer/);
  assert.equal(T.removeTrack(two, 'layer-1').tracks.some((t) => t.id === 'layer-1'), false);
});
