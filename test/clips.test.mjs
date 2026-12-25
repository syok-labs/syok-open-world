import test from 'node:test';
import assert from 'node:assert/strict';
import { mediaType, kindOf, checkClipFile, clipMeta, clipId, isClipId, titleFrom, fileNameFor, lengthText, sizeText, libraryTypeFor, storeErrorText, MAX_CLIP_BYTES } from '../src/clips.mjs';
import { createLibrary, addItem, updateItem, toJson, fromJson } from '../src/library.mjs';
import { createWorld } from '../src/world.mjs';
import { saveVersion } from '../src/library.mjs';

const ID = clipId('1B2c3d4e-0000-4000-8000-123456789abc');
test('media types: what the browser says, its other spellings, and the name only when the browser says nothing', () => {
  assert.equal(mediaType({ type: 'video/mp4', name: 'x' }), 'video/mp4');
  assert.equal(mediaType({ type: 'audio/x-wav' }), 'audio/wav');
  assert.equal(mediaType({ type: 'video/webm;codecs=vp9' }), 'video/webm');
  assert.equal(mediaType({ type: '', name: 'Take 1.MOV' }), 'video/quicktime');
  assert.equal(mediaType({ type: 'text/html', name: 'trick.mp4' }), '');
  assert.equal(mediaType({ name: 'notes.txt' }), '');
  assert.equal(kindOf('audio/mpeg'), 'audio'); assert.equal(kindOf('text/plain'), '');
});
test('files: wrong kind, empty and too big are refused with a reason', () => {
  assert.equal(checkClipFile({ type: 'image/png', size: 10 }), null);
  assert.match(checkClipFile({ type: 'application/pdf', name: 'a.pdf', size: 10 }), /cannot be kept/);
  assert.match(checkClipFile({ type: 'image/png', size: 0 }), /empty/);
  assert.match(checkClipFile({ type: 'video/mp4', size: MAX_CLIP_BYTES + 1 }), /too big/);
});
test('clip records keep only facts that are known and fit the kind', () => {
  assert.ok(isClipId(ID)); assert.ok(!isClipId('clip-../x')); assert.ok(!isClipId(7));
  const base = { id: ID, name: 'a.mp4', type: 'video/mp4', size: 5, createdAt: '2026-12-25T00:00:00.000Z' };
  assert.deepEqual(clipMeta({ ...base, duration: 2.5, width: 1280, height: 720 }), { id: ID, kind: 'video', type: 'video/mp4', name: 'a.mp4', size: 5, createdAt: base.createdAt, duration: 2.5, width: 1280, height: 720 });
  assert.equal('duration' in clipMeta({ ...base, duration: Infinity }), false);
  assert.equal('width' in clipMeta({ ...base, type: 'audio/mpeg', width: 5, height: 5 }), false);
  assert.throws(() => clipMeta({ ...base, id: 'x' }), /id like/);
});
test('names and words', () => {
  assert.equal(titleFrom('My  shot 01.mp4'), 'My shot 01'); assert.equal(titleFrom('.mp4'), 'Untitled');
  assert.equal(fileNameFor('a/b: c?', 'video/mp4'), 'a b c.mp4'); assert.equal(fileNameFor('', 'audio/mpeg'), 'Clip.mp3');
  assert.equal(lengthText(4.96), '5.0 s'); assert.equal(lengthText(59.97), '1:00'); assert.equal(lengthText(75), '1:15'); assert.equal(lengthText(NaN), '');
  assert.equal(sizeText(2_500_000), '2.5 MB'); assert.equal(libraryTypeFor('audio'), 'sound'); assert.equal(libraryTypeFor('video'), 'reference');
  assert.match(storeErrorText({ name: 'QuotaExceededError' }), /no room left/); assert.match(storeErrorText(new Error('denied')), /denied/);
});
test('a library record points at its file: kept through save and load, checked, not changeable, never on a saved version', () => {
  const { library, id } = addItem(createLibrary(), { type: 'whitebox', title: 'Shot', clip: ID });
  assert.equal(fromJson(toJson(library)).items[0].clip, ID);
  assert.equal(updateItem(library, id, { stars: 3 }).items[0].clip, ID);
  assert.throws(() => updateItem(library, id, { clip: ID }), /cannot be changed/);
  assert.throws(() => addItem(library, { type: 'take', title: 'x', clip: 'https://example.com/a.mp4' }), /clip must be/);
  const v = saveVersion(library, createWorld('W'), 'v1').library.items[1];
  assert.throws(() => addItem(library, { ...v, id: 'v2', clip: ID }), /clip must be/);
});
