// Where a tool page's centred start card goes so that it never lies under the floating tools around it. Pure geometry: every rect is
// { left, top, right, bottom } in one shared coordinate system. The DOM side is site/editor/keepclear.js.

export const GAP = 12;        // clear space left between the card and a floating group
export const TOP_BAND = 64;   // groups that end this close to the canvas top are the top row (undo, steps, export), not a side column
export const MIN_WIDTH = 200; // narrower than this there is no room beside the column, so the card goes below it

export const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

// The top row and anything centred on the canvas middle is passed under; everything else is a column on one side.
export function sideOf(canvas, f) {
  const mid = (canvas.left + canvas.right) / 2, at = (f.left + f.right) / 2;
  if (f.bottom <= canvas.top + TOP_BAND || Math.abs(at - mid) < GAP * 2) return 'top';
  return at < mid ? 'left' : 'right';
}

// Sideways. null when the card as it is touches no floating group, so it stays exactly centred. Otherwise { left, width, top }:
// as near the canvas middle as the free area between the columns allows, narrowed to fit it. top is null unless the card must go below.
export function placeAcross({ canvas, card, floats }) {
  if (!floats.some((f) => overlaps(card, f))) return null;
  const of = (side) => floats.filter((f) => sideOf(canvas, f) === side);
  const lo = Math.max(canvas.left + GAP, ...of('left').map((f) => f.right + GAP));
  const hi = Math.min(canvas.right - GAP, ...of('right').map((f) => f.left - GAP));
  const wide = card.right - card.left;
  if (hi - lo >= Math.min(MIN_WIDTH, wide)) {
    const width = Math.min(wide, hi - lo);
    const left = Math.min(Math.max((canvas.left + canvas.right - width) / 2, lo), hi - width);
    return { left, width, top: null };
  }
  const width = Math.min(wide, canvas.right - canvas.left - 2 * GAP);
  const top = Math.max(canvas.top + GAP, ...[...of('left'), ...of('right')].map((f) => f.bottom + GAP));
  return { left: (canvas.left + canvas.right - width) / 2, width, top };
}

// Downwards, asked after the card has its final width: the new top edge if a top-row group would lie over it, else null.
export function placeBelowTop({ canvas, card, floats }) {
  const over = floats.filter((f) => sideOf(canvas, f) === 'top' && overlaps(card, f));
  return over.length ? Math.max(...over.map((f) => f.bottom)) + GAP : null;
}
