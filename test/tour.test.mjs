import test from 'node:test';
import assert from 'node:assert/strict';
import { TOUR_STEPS, TOUR_KEY, freshTour, parseTour, serializeTour, shouldOfferTour, dismissTour, finishTour, startRun, stepOf, nextRun, prevRun, runView, tourKey, placeBox } from '../src/tour.mjs';

test('the step list is frozen, has unique ids, and every step has a target, a title and a short text', () => {
  assert.ok(Object.isFrozen(TOUR_STEPS) && TOUR_STEPS.every(Object.isFrozen));
  assert.equal(new Set(TOUR_STEPS.map((s) => s.id)).size, TOUR_STEPS.length);
  for (const s of TOUR_STEPS) { assert.ok(s.target && s.title && s.text, s.id); assert.ok(s.text.length <= 220, `${s.id}: keep the text short`); assert.ok(!/\bAI\b/.test(s.title + s.text)); }
  assert.equal(TOUR_STEPS.at(-1).id, 'help');
  assert.equal(TOUR_KEY, 'tour');
});
test('stored state: round trip, and anything odd becomes a fresh state without throwing', () => {
  const s = finishTour(dismissTour(freshTour()));
  assert.deepEqual(parseTour(serializeTour(s)), { v: 1, dismissed: true, finished: true });
  for (const bad of [null, undefined, '', 'nope', '{', '[]', '{"v":2,"dismissed":true}', '{"v":1,"dismissed":"yes","finished":1}', 42]) assert.deepEqual(parseTour(bad), freshTour(), String(bad));
  assert.deepEqual(parseTour('{"v":1,"dismissed":true,"extra":{"a":1}}'), { v: 1, dismissed: true, finished: false });
});
test('the tour is offered on a first visit only', () => {
  assert.equal(shouldOfferTour(freshTour(), false), true);
  assert.equal(shouldOfferTour(freshTour(), true), false);
  assert.equal(shouldOfferTour(dismissTour(freshTour()), false), false);
  assert.equal(shouldOfferTour(finishTour(freshTour()), false), false);
});
test('a run keeps only the steps that can be shown, in step order, and walks forward and back within bounds', () => {
  assert.deepEqual(startRun(['help', 'undo', 'nope']).ids, ['undo', 'help']);
  assert.deepEqual(startRun(undefined), { index: 0, ids: [] });
  let r = startRun(['undo', 'save', 'help']);
  assert.equal(stepOf(r).id, 'undo'); assert.equal(runView(r).label, 'Step 1 of 3'); assert.equal(runView(r).isFirst, true);
  assert.equal(prevRun(r).index, 0, 'Back on the first step stays put');
  r = nextRun(r); r = nextRun(r);
  assert.equal(runView(r).isLast, true); assert.equal(runView(r).nextLabel, 'Finish'); assert.equal(runView(r).nextLabel === 'Next', false);
  assert.equal(nextRun(r).done, true, 'Next on the last step finishes');
  assert.equal(prevRun(r).index, 1);
  assert.equal(runView(startRun(['undo', 'save'])).nextLabel, 'Next');
});
test('keys: Escape skips, arrows move, others do nothing', () => {
  assert.deepEqual(['Escape', 'ArrowRight', 'ArrowLeft', 'Enter', 'a', 'Tab'].map(tourKey), ['skip', 'next', 'back', null, null, null]);
});
test('placeBox: below when there is room, else above, else over; always fully inside the window', () => {
  const view = { width: 800, height: 600 }, box = { width: 300, height: 120 };
  assert.deepEqual(placeBox({ top: 100, left: 100, width: 200, height: 40 }, box, view), { top: 152, left: 50, placement: 'below' });
  assert.equal(placeBox({ top: 500, left: 100, width: 200, height: 40 }, box, view).placement, 'above');
  const tall = placeBox({ top: 0, left: 0, width: 800, height: 600 }, box, view);
  assert.equal(tall.placement, 'over');
  for (const t of [{ top: -50, left: -50, width: 10, height: 10 }, { top: 590, left: 790, width: 50, height: 50 }, tall.placement && { top: 0, left: 0, width: 800, height: 600 }]) {
    const p = placeBox(t, box, view);
    assert.ok(p.left >= 8 && p.left + box.width <= view.width - 8 && p.top >= 8 && p.top + box.height <= view.height - 8, JSON.stringify(p));
  }
  const small = placeBox({ top: 0, left: 0, width: 10, height: 10 }, { width: 300, height: 120 }, { width: 200, height: 100 });
  assert.ok(small.left >= 8 && small.top >= 8, 'a window smaller than the box still gives a sane position');
});
