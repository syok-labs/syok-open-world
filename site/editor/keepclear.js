/* One rule for everything centred on a canvas, the start cards and the step pills at the top: it stays clear of the floating tool columns,
   the top row and the corner buttons. While nothing touches it, nothing is set on it. Phones keep their own stacked layout. The arithmetic
   is ./src/keepclear.mjs; the short-label and wide-card looks are in site.css and the page style sheets. */
import { GAP, SHEET_GAP, freeAcross, placeAcross, placeBelowTop, placePill } from './src/keepclear.mjs';

const CARDS = '.front-door, .vm-card, .lt-card, .sv-card, .lb-empty';
// The groups that are always on the canvas. Pop-up menus and panels that a person opens lie over the card on purpose, so they are not listed.
const FLOATS = [
  '.fl', '.export-btn', '.share-btn', '.vm-float',
  '.lt-topleft .lt-row', '.lt-canvas:not(.lt-menu-open) .lt-menu', '.lt-lf', '.lt-rf', '.lt-export',
  '.lb-topleft .lb-fl', '.lb-topright .lb-fl', '.lb-pill', '.lb-viewmenu', '.lb-leftpair', '.lb-rightpair', '.lb-modecard',
  '.sv-left', '.sv-right', '.sv-pill',
].join(', ');

// The centred bars along the top of a canvas, in the order they are placed (a later one also keeps clear of an earlier one).
const PILLS = '.steps, .lb-pill, .sv-pill, .lt-badge, .lb-picbar';
const SHORTENS = '.steps, .lb-pill, .sv-pill';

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
const floatsOf = (route, not) => [...route.querySelectorAll(FLOATS)].filter((n) => !not(n) && shown(n)).map((n) => n.getBoundingClientRect());

function placeTop(route, phone) {
  const pills = [...route.querySelectorAll(PILLS)];
  for (const n of pills) { n.removeAttribute('data-compact'); n.removeAttribute('data-wrap'); for (const p of ['translate', 'max-width']) n.style.removeProperty(p); }
  route.removeAttribute('data-pill-row'); route.style.removeProperty('--under-pill');
  if (phone.matches) return;
  const canvas = route.getBoundingClientRect();
  pills.forEach((pill, i) => {
    if (!shown(pill)) return;
    if (pill.getBoundingClientRect().width > canvas.width - 2 * GAP && !pill.matches(SHORTENS)) { pill.setAttribute('data-wrap', 'true'); pill.style.maxWidth = `${canvas.width - 2 * GAP}px`; }
    const at = pill.getBoundingClientRect();
    let compact = null;
    if (pill.matches(SHORTENS)) { pill.setAttribute('data-compact', 'true'); compact = pill.getBoundingClientRect().width; pill.removeAttribute('data-compact'); }
    const earlier = pills.slice(0, i).filter(shown).map((n) => n.getBoundingClientRect());
    const floats = [...floatsOf(route, (n) => n === pill || n.matches(PILLS)), ...earlier];
    const to = placePill({ canvas, pill: at, compact, floats });
    if (!to) return;
    if (to.compact) pill.setAttribute('data-compact', 'true');
    const now = pill.getBoundingClientRect();
    pill.style.translate = `${to.left - now.left}px ${to.top - now.top}px`;
    if (pill.matches('.steps') && to.top > at.top) { // the panel that opens under the top row starts below the pill instead
      route.setAttribute('data-pill-row', '2');
      route.style.setProperty('--under-pill', `${to.top + now.height - canvas.top + 8}px`);
    }
  });
  for (const b of route.querySelectorAll('.steps button, .lb-pill .lb-step, .sv-pill button')) {
    const short = b.parentElement.hasAttribute('data-compact');
    if (short) b.title = b.textContent.replace(/\d/g, '').trim(); else b.removeAttribute('title');
  }
}

// A narrow desktop window: too little room between the side columns for the Scene Builder's start card, so it gets the whole canvas,
// as on a phone, and the floating tools other than the rail stand aside while it is open.
function sheetOrNot(route, phone) {
  const card = route.querySelector('.front-door');
  if (!card) return;
  route.removeAttribute('data-sheet');
  if (phone.matches || !shown(card)) return;
  const floats = floatsOf(route, (n) => card.contains(n) || n.matches(PILLS));
  if (freeAcross({ canvas: route.getBoundingClientRect(), floats }) < SHEET_GAP) route.setAttribute('data-sheet', 'true');
}

const moved = (r, left) => ({ left, right: left + r.width, top: r.top, bottom: r.bottom });

export function keepStartCardsClear(main) {
  const phone = window.matchMedia('(max-width: 700px)');
  const watched = new WeakSet();
  let waiting = false;
  const watch = (n) => { if (!watched.has(n)) { watched.add(n); sizes.observe(n); } };
  const run = () => {
    waiting = false;
    for (const route of main.querySelectorAll('.route')) {
      if (route.hidden) continue;
      sheetOrNot(route, phone);
      for (const pill of route.querySelectorAll(PILLS)) watch(pill);
      placeTop(route, phone);
      for (const card of route.querySelectorAll(CARDS)) { watch(card); place(card, route, phone); }
    }
  };
  const later = () => { if (!waiting) { waiting = true; requestAnimationFrame(run); } };
  const sizes = new ResizeObserver(later);
  sizes.observe(main);
  new MutationObserver(later).observe(main, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'class', 'data-rail', 'data-wide', 'data-outline', 'data-panel', 'data-inspector', 'aria-current', 'aria-pressed'] });
  phone.addEventListener('change', later);
  later();
}
