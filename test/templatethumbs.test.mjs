// The Templates catalogue pictures (made by scripts/make-template-thumbs.mjs): the list and the folder agree, and every file is a small real WebP.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { THUMB_IDS } from '../src/templatethumbs.mjs';
import { imageSize } from '../src/bibleref.mjs';

const dir = new URL('../site/editor/template-thumbs/', import.meta.url);
const files = existsSync(dir) ? readdirSync(dir).sort() : [];

test('every listed id has a picture and every picture is listed', () => {
  assert.equal(new Set(THUMB_IDS).size, THUMB_IDS.length);
  assert.deepEqual(files, THUMB_IDS.map((id) => `${id}.webp`).sort());
});
test('every picture is a real 480 x 300 WebP under 40 KB', () => {
  for (const f of files) {
    const b = readFileSync(new URL(f, dir));
    assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12), 'RIFFWEBP', f);
    assert.equal(b.readUInt32LE(4) + 8, b.length, `${f}: whole file`);
    assert.deepEqual(imageSize(new Uint8Array(b)), { width: 480, height: 300 }, f);
    assert.ok(b.length < 40 * 1024, `${f}: ${b.length} bytes`);
  }
});
