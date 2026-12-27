// Package P7 "film": speed, cross-dissolve, the street camera's length, cutting long shots, the "made with AI" mark, the spending cap,
// the engine waiting limits and lengths, and remembering more than one paid video. Pure logic only; no network.
import { readJobs, jobsText, putJob, dropJob, sendRefusal } from '../src/filmjob.mjs';
import { wanSeconds, buildWanRequest, MODAL_ID } from '../src/filmsend-modal.mjs';
import { adapterById } from '../src/engines.mjs';
import { readCap, capText, parseCap, addSpend, takeBack, blockedBy, capNote, monthOf } from '../src/spendcap.mjs';
import { markAiBytes, readAiMark, formatOf, xmpFor, MADE, MIXED } from '../src/aimark.mjs';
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

import { streetCamera, parseStreetSentence } from '../src/streetcamera.mjs';
import { cutLongShot, carryShots } from '../src/longshot.mjs';
import { shotsFromWorld, setPrompt } from '../src/film.mjs';
import { pickEngine } from '../src/engines.mjs';
import { createWorld } from '../src/world.mjs';
import { createStore } from '../src/editor/store.mjs';

const road = { name: 'Long Road', pieces: [[[0, 0], [100, 0]]] };

test('a street camera stops at exactly 15 s unless the whole street is wanted', () => {
  const short = streetCamera(createWorld(), road, { length: 'short' }), whole = streetCamera(createWorld(), road, { length: 'whole' });
  assert.ok(short.ok && whole.ok, short.message);
  assert.equal(short.end - short.start, 15);
  assert.ok(Math.abs(short.metres - 15 * 1.4) < 0.05, String(short.metres));
  assert.match(short.message, /stops after 15 s/);
  assert.ok(whole.end - whole.start > 70); assert.match(whole.message, /Cut into 15 s shots/);
  assert.equal(parseStreetSentence('walk the camera down Long Road the whole street').length, 'whole');
  assert.ok(!('length' in parseStreetSentence('walk the camera down Long Road')));
});

test('a long shot is cut into equal parts of 15 s or less in one step, keeping words and a hand-picked engine', () => {
  const store = createStore(createWorld());
  store.apply(streetCamera(store.getWorld(), road).ops);
  const world = store.getWorld(), before = shotsFromWorld(world, [], 'wan-modal').map((s) => pickEngine(setPrompt(s, 'a rainy evening'), 'modal-ltx-frames'));
  const r = cutLongShot(world, before[0]);
  assert.ok(r.ok, r.message); assert.equal(r.parts, Math.ceil((before[0].end) / 15));
  store.apply(r.ops);
  const after = store.getWorld(), shots = carryShots(after, before, shotsFromWorld(after, before, 'wan-modal').map((s) => ({ ...s, auto: true }))).shots;
  assert.equal(shots.length, r.parts);
  for (const s of shots) { assert.ok(s.seconds <= 15); assert.equal(s.prompt, 'a rainy evening'); assert.equal(s.engine, 'modal-ltx-frames'); }
  assert.equal(shots.at(-1).end, before[0].end);
  assert.equal(cutLongShot(after, shots[0]).ok, false);
  store.undo(); assert.deepEqual(store.getWorld(), world);
});

// ---------- the "made with AI" mark ----------
const bytesOf = (...parts) => Uint8Array.from(parts.flatMap((p) => typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p));
const n32 = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const PNG = bytesOf([0x89], 'PNG\r\n', [26, 10], n32(13), 'IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0], n32(0x907753de), n32(0), 'IEND', n32(0xae426082));
const JPEG = bytesOf([0xff, 0xd8, 0xff, 0xe0, 0, 16], 'JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
const MP4 = bytesOf(n32(16), 'ftypisom', n32(0), n32(12), 'mdat', [1, 2, 3, 4]);
const WEBP = bytesOf('RIFF', [22, 0, 0, 0], 'WEBPVP8L', [9, 0, 0, 0], [0x2f, 1, 0x40, 0, 0, 0, 0, 0, 0, 0]);

test('every exported kind of file takes the IPTC mark, once, and keeps its own bytes', () => {
  for (const [name, file] of [['png', PNG], ['jpeg', JPEG], ['mp4', MP4], ['webp', WEBP]]) {
    assert.equal(formatOf(file), name);
    assert.equal(readAiMark(file), '');
    const marked = markAiBytes(file);
    assert.equal(readAiMark(marked), MADE, name);
    assert.ok(marked.length > file.length);
    assert.equal(markAiBytes(marked, MIXED), marked, `${name} is not marked twice`);
    assert.equal(readAiMark(markAiBytes(file, MIXED)), MIXED);
  }
  assert.deepEqual([...markAiBytes(MP4).subarray(0, MP4.length)], [...MP4], 'nothing inside an MP4 moves');
  assert.deepEqual([...markAiBytes(PNG).subarray(0, 33)], [...PNG.subarray(0, 33)]);
  assert.deepEqual([...markAiBytes(PNG).subarray(-12)], [...PNG.subarray(-12)]);
  assert.match(xmpFor(), /http:\/\/cv\.iptc\.org\/newscodes\/digitalsourcetype\/trainedAlgorithmicMedia/);
});

test('a file that cannot carry the mark is left alone', () => {
  assert.equal(markAiBytes(bytesOf('just some words, nothing else')), null);
  assert.equal(markAiBytes(bytesOf(n32(16), 'ftypisom', n32(0), n32(999), 'mdat', [1, 2])), null, 'a cut-off video');
});

// ---------- the monthly spending limit ----------
test('the limit adds estimates up for the month, stops a send over it, and starts again next month', () => {
  let s = readCap('', '2026-12');
  assert.equal(blockedBy(s, 100), '', 'no limit set: nothing is stopped');
  assert.equal(capNote(s, 1), '');
  s = { ...s, cap: parseCap('US$ 4') };
  s = addSpend(s, 3);
  assert.equal(blockedBy(s, 1), '', 'exactly the limit may go');
  assert.match(blockedBy(s, 1.2), /^Not sent: this could cost up to US\$1\.20, and US\$3\.00 of your US\$4\.00 monthly limit/);
  assert.match(capNote(s, 1.2), /^This will not be sent/);
  assert.equal(blockedBy(s, null), '', 'no known price: allowed while the limit is not used up');
  assert.match(blockedBy(addSpend(s, 1), null), /used up/);
  assert.equal(takeBack(addSpend(s, 0.5), 0.5).spent, 3);
  const next = readCap(capText(s), '2027-01');
  assert.equal(next.spent, 0);
  assert.equal(next.cap, 4);
  assert.equal(monthOf(new Date(2027, 0, 31)), '2027-01');
});

test('a damaged saved limit stops sends, and a wrong amount is refused in plain words', () => {
  for (const bad of ['{', '{"v":1,"cap":-1,"month":"2026-12","spent":0}', '{"v":1,"cap":5,"month":"2026-12","spent":"x"}']) assert.match(blockedBy(readCap(bad, '2026-12'), 0.01), /could not be read/);
  assert.equal(parseCap(''), null);
  assert.equal(parseCap('1,000.555'), 1000.56);
  for (const bad of ['ten', '-3', '1e9']) assert.throws(() => parseCap(bad), /Type an amount/);
});

// ---------- LTX waiting time and the Wan length choice ----------
test('Wan can make 3 s: chosen, or by itself for a short shot; nothing chosen stays 5 s', () => {
  assert.deepEqual(['auto', 'auto', '3', '5', undefined].map((c, i) => wanSeconds(c, [2.5, 4, 5, 2, 2][i])), [3, 5, 3, 5, 5]);
  const shot = { id: 'shot-1', engine: 'wan-modal', status: 'draft', takes: [{}], seconds: 2 };
  const req = buildWanRequest({ engine: 'wan-modal', shot, prompt: 'The street wakes up.', startPicture: 'data:image/jpeg;base64,AAAA', length: 'auto' });
  assert.equal(req.duration, 3);
});

test('LTX is asked about for longer than a cold start takes', () => {
  assert.ok(adapterById(MODAL_ID).pollOptions.timeoutMs >= 30 * 60000);
});

// ---------- more than one remembered paid job ----------
test('several paid videos are remembered; only the same shot, or a full list, refuses a new send', () => {
  const j = (n, extra = {}) => ({ engine: 'wan-modal', job: `job-000${n}`, shotId: `shot-${n}`, take: 1, title: `Camera ${n}`, prompt: 'p', resolution: '480p', aspect: '16:9', duration: 5, startedAt: n, ...extra });
  let list = readJobs(jobsText([j(1)]), ['wan-modal']);
  assert.equal(list.length, 1, 'one job is stored as before');
  assert.equal(readJobs(JSON.stringify(j(1)), ['wan-modal']).length, 1);
  list = putJob(list, j(2));
  assert.equal(readJobs(jobsText(list), ['wan-modal']).length, 2);
  assert.equal(sendRefusal(list, 'shot-3'), '');
  assert.match(sendRefusal(list, 'shot-2'), /"Camera 2" is still waiting/);
  assert.equal(putJob(list, j(2, { job: 'job-new1' }), { job: 'job-0002' })[1].job, 'job-new1');
  assert.deepEqual(dropJob(list, { job: 'job-0001' }).map((x) => x.job), ['job-0002']);
  assert.match(sendRefusal([1, 2, 3, 4, 5].map((n) => j(n)), 'shot-9'), /5 videos are still waiting/);
  assert.deepEqual(readJobs('{', ['wan-modal']), []);
});
