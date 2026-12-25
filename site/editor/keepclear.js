/* One rule for every centred start card: it stays clear of the floating tool columns, the top row and the corner buttons of its canvas.
   While nothing touches the card, nothing is set on it. Phones keep their own stacked layout. The arithmetic is ./src/keepclear.mjs. */
import { GAP, placeAcross, placeBelowTop } from './src/keepclear.mjs';

const CARDS = '.front-door, .vm-card, .lt-card, .sv-card, .lb-empty';
// The groups that are always on the canvas. Pop-up menus and panels that a person opens lie over the card on purpose, so they are not listed.
const FLOATS = [
  '.fl', '.export-btn', '.vm-float',
  '.lt-topleft .lt-row', '.lt-canvas:not(.lt-menu-open) .lt-menu', '.lt-lf', '.lt-rf', '.lt-export',
  '.lb-topleft .lb-fl', '.lb-topright .lb-fl', '.lb-pill', '.lb-viewmenu', '.lb-leftpair', '.lb-rightpair', '.lb-modecard',
  '.sv-left', '.sv-right', '.sv-pill',
].join(', ');

const shown = (n) => n.getClientRects().length > 0 && getComputedStyle(n).visibility !== 'hidden';

function place(card, route, phone) {
  const scroll = card.scrollTop;
  for (const p of ['max-width', 'max-height', 'overflow', 'translate']) card.style.removeProperty(p);
  if (phone.matches || !shown(card)) return;
  const canvas = route.getBoundingClientRect();
  const floats = [...route.querySelectorAll(FLOATS)].filter((n) => !card.contains(n) && shown(n)).map((n) => n.getBoundingClientRect());
  const across = placeAcross({ canvas, card: card.getBoundingClientRect(), floats });
  if (!across) return;
  card.style.maxWidth = `${across.width}px`;
  const top = across.top ?? placeBelowTop({ canvas, card: moved(card.getBoundingClientRect(), across.left), floats });
  if (top !== null) { card.style.maxHeight = `${Math.max(0, canvas.bottom - GAP - top)}px`; card.style.overflow = 'auto'; }
  const now = card.getBoundingClientRect();
  card.style.translate = `${across.left - now.left}px ${top === null ? 0 : top - now.top}px`;
  card.scrollTop = scroll;
}
const moved = (r, left) => ({ left, right: left + r.width, top: r.top, bottom: r.bottom });

export function keepStartCardsClear(main) {
  const phone = window.matchMedia('(max-width: 700px)');
  const watched = new WeakSet();
  let waiting = false;
  const run = () => {
    waiting = false;
    for (const card of main.querySelectorAll(CARDS)) {
      if (!watched.has(card)) { watched.add(card); sizes.observe(card); }
      const route = card.closest('.route');
      if (route && !route.hidden) place(card, route, phone);
    }
  };
  const later = () => { if (!waiting) { waiting = true; requestAnimationFrame(run); } };
  const sizes = new ResizeObserver(later);
  sizes.observe(main);
  new MutationObserver(later).observe(main, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'class', 'data-rail', 'data-wide'] });
  phone.addEventListener('change', later);
  later();
}
