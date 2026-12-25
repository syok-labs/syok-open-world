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

export const SHEET_GAP = 360; // less free width than this between the side columns and the start card takes the whole canvas instead

// The free width between the columns on the two sides of the canvas.
export function freeAcross({ canvas, floats }) {
  const of = (side) => floats.filter((f) => sideOf(canvas, f) === side);
  return Math.min(canvas.right - GAP, ...of('right').map((f) => f.left - GAP)) - Math.max(canvas.left + GAP, ...of('left').map((f) => f.right + GAP));
}

// The centred pill at the top of a canvas. pill is its natural (centred) rect; compact is its width with short labels, or null.
// null when the pill as it is touches nothing. Otherwise { left, top, compact }: in the middle of the free gap of its own row,
// with full labels if they fit, else short ones, else the same on the next row down, below whatever was in the way.
export function placePill({ canvas, pill, compact = null, floats }) {
  const mid = (canvas.left + canvas.right) / 2, wide = pill.right - pill.left, high = pill.bottom - pill.top;
  const row = (top) => floats.filter((f) => f.top < top + high && f.bottom > top);
  const touches = row(pill.top).some((f) => f.left < pill.right + GAP && f.right > pill.left - GAP);
  if (!touches && wide <= canvas.right - canvas.left) return null;
  const widths = [{ width: wide, compact: false }, ...(compact === null ? [] : [{ width: compact, compact: true }])];
  for (let top = pill.top; ;) {
    const here = row(top);
    const lo = Math.max(canvas.left + GAP, ...here.filter((f) => f.left + f.right < 2 * mid).map((f) => f.right + GAP));
    const hi = Math.min(canvas.right - GAP, ...here.filter((f) => f.left + f.right >= 2 * mid).map((f) => f.left - GAP));
    const fit = widths.find((w) => w.width <= hi - lo);
    if (fit) return { left: lo + (hi - lo - fit.width) / 2, top, compact: fit.compact };
    if (!here.length) { const last = widths[widths.length - 1]; return { left: mid - Math.min(last.width, canvas.right - canvas.left - 2 * GAP) / 2, top, compact: last.compact }; }
    top = Math.min(...here.map((f) => f.bottom)) + GAP;
  }
}
