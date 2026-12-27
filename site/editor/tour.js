// Guided tour overlay (browser layer): a spotlight on one part of the page at a time, with a short explanation, Back, Next and Skip tour.
// DOM only. The step list and rules are in ./src/tour.mjs. No network, no third-party code; whether the tour was skipped or finished is remembered
// through the same storage adapter as the first-run checklist (key "tour"). Keyboard: Tab cycles inside the box, Left and Right arrows move, Escape skips.
import { offTip } from './src/editor/shell.mjs';
import { SAVE_NAME } from './src/editor/app.mjs';
import { TOUR_KEY, TOUR_STEPS, parseTour, serializeTour, shouldOfferTour, dismissTour, finishTour, startRun, nextRun, prevRun, runView, tourKey, placeBox } from './src/tour.mjs';

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

export async function mountTour({ adapter, say }) {
  const help = document.getElementById('tour-help'), start = document.getElementById('tour-start'), live = document.getElementById('guide-live');
  if (!help) return;
  let state;
  try { state = parseTour(await adapter.get(TOUR_KEY)); } catch { state = parseTour(null); }
  let hasSave = false;
  try { hasSave = !!(await adapter.get(SAVE_NAME)); } catch { hasSave = false; }
  const persist = () => { try { adapter.put(TOUR_KEY, serializeTour(state)); } catch { /* storage blocked: the tour just will not be remembered */ } };
  const offer = () => { if (start) start.hidden = !shouldOfferTour(state, hasSave); };

  // The overlay is built once and kept hidden until the tour opens.
  const spot = el('div', { id: 'tour-spot', className: 'tour-spot', hidden: true });
  const title = el('h2', { id: 'tour-title' }), text = el('p', { id: 'tour-text' }), count = el('p', { id: 'tour-count', className: 'note' });
  const body = el('div', { id: 'tour-body' }, title, text, count); body.setAttribute('aria-live', 'polite');
  const back = el('button', { id: 'tour-back', type: 'button', textContent: 'Back' }), next = el('button', { id: 'tour-next', type: 'button' }), skip = el('button', { id: 'tour-skip', type: 'button', textContent: 'Skip tour' });
  back.dataset.tip = 'Shows the previous step of the tour.'; next.dataset.tip = 'Moves on to the following step of the tour.'; skip.dataset.tip = 'Closes the tour and goes back to the editor.';
  const box = el('div', { id: 'tour-box', className: 'tour-box', hidden: true, tabIndex: -1 }, body, el('div', { className: 'bar' }, back, next, skip));
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Guided tour'); box.setAttribute('aria-describedby', 'tour-text');
  document.body.append(spot, box);

  let run = null, opener = null;
  // A target that sits in a closed menu or a closed panel counts: the page is asked to open it (the "syok:reveal" event) before it is pointed at.
  // With the shared Syok header the Help button of the old top bar is not there: the last step points at the header's Tutorial button instead.
  const headerTutorial = () => document.getElementById('syhTut');
  const inPage = (step) => (step && step.target === 'tour-help' && headerTutorial() ? { ...step, target: 'syhTut', text: 'Tutorial, at the top of the page, starts this tour again at any time. Press Escape or Skip tour to close it.' } : step);
  const targetOf = (step) => { const n = step && document.getElementById(inPage(step).target); if (!n || n.hidden) return null; const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? n : null; };
  const reachable = (step) => { const n = step && document.getElementById(inPage(step).target); return !!n && !n.hidden && (!!targetOf(step) || !!n.closest('.shell-menu, .group')); };
  const reveal = (step) => { const n = step && document.getElementById(inPage(step).target); if (n) document.dispatchEvent(new CustomEvent('syok:reveal', { detail: n })); };
  const available = () => TOUR_STEPS.filter((s) => reachable(s)).map((s) => s.id);

  function place() {
    if (!run) return;
    const v = runView(run), n = targetOf(v.step);
    if (!n) return;
    const view = { width: document.documentElement.clientWidth, height: window.innerHeight };
    // a list in a sub-menu is marked together with its button, so the box never lies on the button the words say to press
    const r = (n.closest('[data-sub]') ?? n).getBoundingClientRect();
    const top = Math.max(0, r.top - 4), bottom = Math.min(view.height, r.bottom + 4), left = Math.max(0, r.left - 4), right = Math.min(view.width, r.right + 4);
    Object.assign(spot.style, { top: `${top}px`, left: `${left}px`, width: `${Math.max(0, right - left)}px`, height: `${Math.max(0, bottom - top)}px` });
    const p = placeBox({ top, left, width: right - left, height: bottom - top }, { width: box.offsetWidth, height: box.offsetHeight }, view);
    Object.assign(box.style, { top: `${p.top}px`, left: `${p.left}px` });
    box.dataset.placement = p.placement;
  }
  // A button beside Tutorial in the header can change its width (the provider number arrives late), which moves Tutorial: the spotlight follows it.
  let following = null;
  function followHeader() {
    const near = headerTutorial()?.parentElement;
    if (near && near !== following && 'ResizeObserver' in window) { following = near; const seen = new ResizeObserver(place); for (const b of near.children) seen.observe(b); }
  }
  function show() {
    const v = runView(run), step = inPage(v.step);
    reveal(v.step);
    const n = targetOf(v.step);
    if (n) n.scrollIntoView({ block: 'center', inline: 'nearest' });
    title.textContent = step.title; text.textContent = step.text; count.textContent = v.label;
    offTip(back, v.isFirst, 'This is the first step; press Next first.'); next.textContent = v.nextLabel;
    if (!box.contains(document.activeElement) || document.activeElement.disabled) next.focus();   // a disabled Back must not drop the keyboard out of the box
    box.dataset.step = v.step.id; box.dataset.number = String(v.number); box.dataset.total = String(v.total);
    place();
  }
  function close(how) {
    if (!run) return;
    run = null; spot.hidden = true; box.hidden = true; delete document.documentElement.dataset.tourOpen;
    document.dispatchEvent(new CustomEvent('syok:reveal-end'));
    state = how === 'finish' ? finishTour(state) : dismissTour(state); persist(); offer();
    const header = headerTutorial();
    live.textContent = `${how === 'finish' ? 'Tour finished' : 'Tour closed'}. Press ${header ? 'Tutorial' : 'Help'} to see it again.`;
    const back2 = opener && document.contains(opener) && !opener.hidden && (!header || opener.getClientRects().length) ? opener : header ?? help; opener = null; back2.focus();   // the first-run button hides itself once the tour is skipped, so Help gets the focus then
  }
  function open(e) {
    if (run) return;
    // the tour points at the Scene Builder, so it opens there; while it runs the start card steps aside (see site.css)
    document.dispatchEvent(new CustomEvent('syok:navigate', { detail: 'scene-builder' }));
    document.documentElement.dataset.tourOpen = 'true';
    const r = startRun(available());
    if (!r.ids.length) { delete document.documentElement.dataset.tourOpen; say({ ok: false, message: 'The tour has nothing to point at yet.' }); return; }
    run = r; opener = e && e.currentTarget instanceof HTMLElement ? e.currentTarget : help; spot.hidden = false; box.hidden = false;
    followHeader();
    show(); next.focus();   // opener is the button that was pressed, not whatever happened to have focus
  }
  const go = (r) => { if (r.done) close('finish'); else { run = r; show(); } };
  next.addEventListener('click', () => go(nextRun(run)));
  back.addEventListener('click', () => go(prevRun(run)));
  skip.addEventListener('click', () => close('skip'));
  help.addEventListener('click', open);
  const topTutorial = document.getElementById('top-tutorial');   // the top-bar Tutorial entry: the same tour as Help, never opened by itself
  if (topTutorial) topTutorial.addEventListener('click', open);
  if (start) start.addEventListener('click', open);
  // "Take the quick tour" on the start card (built later by front-door.js): the same tour, only when that button is pressed
  document.addEventListener('click', (e) => { if (e.target.closest?.('#door-walk')) open(); });

  document.addEventListener('keydown', (e) => {
    if (!run || e.defaultPrevented) return;
    const act = tourKey(e.key);
    if (act === 'skip') { e.preventDefault(); close('skip'); return; }
    if (!box.contains(e.target)) return;   // arrow keys belong to the editor (they move the selected object) unless focus is in the tour box
    if (act === 'next') { e.preventDefault(); go(nextRun(run)); }
    else if (act === 'back') { e.preventDefault(); go(prevRun(run)); }
    else if (e.key === 'Tab') {
      const items = [back, next, skip].filter((b) => !b.disabled), first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (e.target === first || e.target === box)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && e.target === last) { e.preventDefault(); first.focus(); }
    }
  });
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, true);
  offer();
  document.documentElement.dataset.tourReady = 'true';
}
