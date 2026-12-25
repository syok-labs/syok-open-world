import test from 'node:test';
import assert from 'node:assert/strict';
import { GAP, MIN_WIDTH, overlaps, sideOf, placeAcross, placeBelowTop } from '../src/keepclear.mjs';

const r = (left, top, right, bottom) => ({ left, top, right, bottom });
const canvas = r(260, 54, 1199, 896);                       // the Scene Builder canvas in a 1211x908 window
const rail = r(275, 69, 345, 658), menu = r(275, 121, 457, 303), toggles = r(1140, 455, 1184, 536), undo = r(359, 69, 440, 113), steps = r(548, 69, 911, 111);
const floats = [rail, menu, toggles, undo, steps];
const put = (card, at) => r(at.left, at.top ?? card.top, at.left + at.width, card.bottom);

test('a card that touches nothing is left exactly where it is', () => {
  assert.equal(placeAcross({ canvas, card: r(572, 200, 1100, 700), floats }), null);
  assert.equal(placeBelowTop({ canvas, card: r(410, 200, 1050, 700), floats }), null);
});
test('the top row and groups across the middle are not columns; the rest are left or right', () => {
  assert.equal(sideOf(canvas, undo), 'top'); assert.equal(sideOf(canvas, steps), 'top');
  assert.equal(sideOf(canvas, r(600, 400, 900, 440)), 'top');
  assert.equal(sideOf(canvas, menu), 'left'); assert.equal(sideOf(canvas, rail), 'left'); assert.equal(sideOf(canvas, toggles), 'right');
});
test('a card under the labelled menu moves into the free area between the columns, keeping its width when it fits', () => {
  const card = r(410, 222, 1050, 728), at = placeAcross({ canvas, card, floats });
  assert.deepEqual(at, { left: menu.right + GAP, width: 640, top: null });
  for (const f of floats) assert.equal(overlaps(put(card, at), f), false);
});
test('it shrinks rather than slide under a column, and stays between them', () => {
  const narrow = r(260, 54, 948, 688), right = r(889, 396, 933, 477), card = r(284, 118, 924, 624);
  const at = placeAcross({ canvas: narrow, card, floats: [menu, right] });
  assert.equal(at.left, menu.right + GAP); assert.equal(at.left + at.width, right.left - GAP); assert.equal(at.top, null);
});
test('with no room beside the column the card goes below it, never under it', () => {
  const tiny = r(260, 54, 660, 896), card = r(272, 200, 648, 600), wide = r(275, 121, 530, 303);
  const at = placeAcross({ canvas: tiny, card, floats: [wide] });
  assert.ok(tiny.right - GAP - (wide.right + GAP) < MIN_WIDTH);
  assert.equal(at.top, wide.bottom + GAP); assert.equal(overlaps(put(card, at), wide), false);
});
test('a top-row group over the card pushes it down', () => {
  assert.equal(placeBelowTop({ canvas, card: r(410, 68, 1050, 774), floats }), undo.bottom + GAP);
});
