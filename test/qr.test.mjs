// The QR writer (src/qr.mjs). The fixed marks below were made by this writer and checked once with OpenCV's reader (17 lengths, 1 to 213
// bytes, all read back exactly); they guard against a later change breaking the code silently.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { qrMatrix } from '../src/qr.mjs';

const mark = (m) => createHash('sha256').update(m.map((r) => r.map((v) => (v ? '1' : '0')).join('')).join('\n')).digest('hex').slice(0, 16);

test('size follows the length, and the three finder squares are in the corners', () => {
  for (const [length, size] of [[1, 21], [14, 21], [15, 25], [106, 41], [213, 57]]) assert.equal(qrMatrix('a'.repeat(length)).length, size, String(length));
  const m = qrMatrix('hello');
  for (const [r, c] of [[0, 0], [0, 14], [14, 0]]) {
    assert.ok(m[r][c] && m[r + 6][c + 6] && m[r + 3][c + 3]);
    assert.ok(!m[r + 1][c + 1]);
  }
  assert.throws(() => qrMatrix('a'.repeat(214)), /too long/);
});

test('the same text gives the same checked code', () => {
  assert.equal(mark(qrMatrix('https://syok-ai.com/syok-open-world/editor/phone.html#c=ABCDE12345')), MARKS[0]);
  assert.equal(mark(qrMatrix('x'.repeat(180))), MARKS[1]);
});
const MARKS = ['b5f9bfe2bc2737a8', '21e02ceea8d235cf'];
