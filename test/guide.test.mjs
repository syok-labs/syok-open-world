import test from 'node:test';
import assert from 'node:assert/strict';
import { GUIDE_STEPS, freshGuide, parseGuide, serializeGuide, shouldShowGuide, reportEvent, guideComplete, dismissGuide, restartGuide, guideView, stepDoneMessage } from '../src/editor/guide.mjs';
import { keyAction, isTypingTarget } from '../src/editor/keys.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { memoryAdapter } from '../src/storage.mjs';

test('five steps in the agreed order, no AI wording', () => {
  assert.deepEqual(GUIDE_STEPS.map((s) => s.id), ['template', 'select', 'move', 'undo', 'export']);
  for (const s of GUIDE_STEPS) assert.ok(!/\bAI\b/.test(s.label));
});
test('events tick steps once, in any order; unknown events change nothing', () => {
  let s = freshGuide();
  const same = reportEvent(s, 'nonsense'); assert.equal(same, s);
  s = reportEvent(s, 'undo'); s = reportEvent(s, 'template');
  assert.deepEqual(s.done, ['template', 'undo']);
  assert.equal(reportEvent(s, 'undo'), s, 'repeat returns the same state');
  for (const e of ['select', 'move', 'export']) s = reportEvent(s, e);
  assert.ok(guideComplete(s));
  assert.equal(guideView(s).summary, 'Tour finished. You can keep editing.');
});
test('shows on a first visit only: no saved project and not dismissed', () => {
  assert.equal(shouldShowGuide(freshGuide(), false), true);
  assert.equal(shouldShowGuide(freshGuide(), true), false);
  assert.equal(shouldShowGuide(dismissGuide(freshGuide()), false), false);
  assert.equal(shouldShowGuide(restartGuide(), false), true);
});
test('state round-trips and bad stored text becomes a fresh state', () => {
  const s = dismissGuide(reportEvent(freshGuide(), 'move'));
  assert.deepEqual(parseGuide(serializeGuide(s)), s);
  for (const bad of [null, undefined, '', 'x', '[]', '{"v":2,"done":[],"dismissed":true}', '{"v":1,"done":"no"}']) assert.deepEqual(parseGuide(bad), freshGuide());
  assert.deepEqual(parseGuide('{"v":1,"done":["move","bogus","template"],"dismissed":"yes"}'), { v: 1, done: ['template', 'move'], dismissed: false });
});
test('view and messages are plain sentences', () => {
  const v = guideView(reportEvent(freshGuide(), 'select'));
  assert.equal(v.summary, '1 of 5 steps done.'); assert.equal(v.steps[1].done, true);
  assert.match(stepDoneMessage('select'), /^Tour step done: Click an object/);
  assert.equal(stepDoneMessage('x'), '');
});

const k = (key, o = {}) => ({ key, ...o });
const sel = { hasSelection: true };
test('undo and redo shortcuts (Ctrl and Cmd)', () => {
  assert.deepEqual(keyAction(k('z', { ctrlKey: true })), { type: 'undo' });
  assert.deepEqual(keyAction(k('z', { metaKey: true })), { type: 'undo' });
  assert.deepEqual(keyAction(k('Z', { ctrlKey: true, shiftKey: true })), { type: 'redo' });
  assert.deepEqual(keyAction(k('z', { metaKey: true, shiftKey: true })), { type: 'redo' });
  assert.deepEqual(keyAction(k('y', { ctrlKey: true })), { type: 'redo' });
  assert.equal(keyAction(k('y', { metaKey: true })), null);
  assert.equal(keyAction(k('z')), null);
  assert.equal(keyAction(k('z', { ctrlKey: true, altKey: true })), null);
});
test('Delete and arrows need a selection and move by the step', () => {
  assert.equal(keyAction(k('Delete')), null);
  assert.equal(keyAction(k('ArrowLeft')), null);
  assert.deepEqual(keyAction(k('Delete'), sel), { type: 'delete' });
  assert.deepEqual(keyAction(k('ArrowLeft'), sel), { type: 'move', dx: -1, dz: 0 });
  assert.deepEqual(keyAction(k('ArrowRight'), sel), { type: 'move', dx: 1, dz: 0 });
  assert.deepEqual(keyAction(k('ArrowUp'), sel), { type: 'move', dx: 0, dz: -1 });
  assert.deepEqual(keyAction(k('ArrowDown'), sel), { type: 'move', dx: 0, dz: 1 });
  assert.deepEqual(keyAction(k('ArrowDown'), { ...sel, step: 2 }), { type: 'move', dx: 0, dz: 2 });
  assert.deepEqual(keyAction(k('ArrowRight', { shiftKey: true }), sel), { type: 'move', dx: 5, dz: 0 });
  assert.equal(keyAction(k('ArrowRight', { ctrlKey: true }), sel), null);
  assert.equal(keyAction(k('a'), sel), null);
});
test('keys keep their normal job while typing', () => {
  assert.equal(keyAction(k('z', { ctrlKey: true }), { typing: true }), null);
  assert.equal(keyAction(k('Delete'), { typing: true, hasSelection: true }), null);
  for (const tagName of ['INPUT', 'SELECT', 'TEXTAREA']) assert.equal(isTypingTarget({ tagName }), true);
  assert.equal(isTypingTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isTypingTarget({ tagName: 'BUTTON' }), false);
  assert.equal(isTypingTarget(null), false);
  assert.equal(keyAction(null), null);
});
test('the starting page is the Seaside town, never empty, and the actions the keys call really work', () => {
  const app = createEditorApp({ adapter: memoryAdapter() });
  assert.equal(app.template(), 'seaside_town');
  assert.ok(app.getScene().meshes.length > 0);
  const first = app.getScene().meshes.find((m) => m.id);
  const layer = app.getScene().meshes[0].layer;
  app.select(layer, first.id);
  const it = app.selectedItem(); assert.ok(it);
  const act = keyAction(k('ArrowRight'), { hasSelection: true });
  assert.equal(app.nudgeSelected(act.dx, act.dz).ok, true);
  assert.equal(app.selectedItem().position[0], it.position[0] + 1);
  assert.equal(app.undo(), true);
  assert.equal(app.selectedItem().position[0], it.position[0]);
  assert.equal(app.redo(), true);
  assert.equal(app.removeSelected().ok, true);
  assert.equal(app.selectedItem(), null);
});
