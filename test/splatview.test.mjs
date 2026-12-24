import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHistory, fitCamera, frameRect, pictureName, meshName, sizeText, BACKGROUNDS } from '../src/splatview.mjs';

test('history: undo and redo walk the views, a new change drops the redo side, the same state is not stored twice', () => {
  const h = makeHistory({ bg: 'white' });
  assert.equal(h.canUndo, false);
  assert.equal(h.undo(), null);
  assert.equal(h.push({ bg: 'white' }), false);
  h.push({ bg: 'grey' }); h.push({ bg: 'black' });
  assert.deepEqual(h.undo(), { bg: 'grey' });
  assert.equal(h.canRedo, true);
  assert.deepEqual(h.redo(), { bg: 'black' });
  h.undo(); h.push({ bg: 'sky' });
  assert.equal(h.canRedo, false);
  assert.deepEqual(h.undo(), { bg: 'grey' });
  h.reset({ bg: 'white' });
  assert.equal(h.canUndo, false);
  const small = makeHistory(0, 3);
  [1, 2, 3, 4].forEach((n) => small.push(n));
  assert.deepEqual([small.undo(), small.undo(), small.undo()], [3, 2, null]);
});
test('fitCamera looks at the middle of the box from far enough to hold its sphere', () => {
  const f = fitCamera({ min: [0, 0, 0], max: [2, 4, 4] }, 50, 1.5);
  assert.deepEqual(f.target, [1, 2, 2]);
  assert.equal(f.radius, 3);
  const d = Math.hypot(...f.position.map((v, k) => v - f.target[k]));
  assert.ok(d >= 3 / Math.sin((25 * Math.PI) / 180));
  assert.ok(fitCamera({ min: [0, 0, 0], max: [2, 4, 4] }, 50, 0.4).distance > f.distance, 'a narrow window stands further back');
});
test('picture frame and file names', () => {
  assert.deepEqual(frameRect(800, 600, null), { x: 0, y: 0, width: 800, height: 600 });
  assert.deepEqual(frameRect(800, 600, 1), { x: 100, y: 0, width: 600, height: 600 });
  const w = frameRect(800, 600, 16 / 9);
  assert.equal(w.width, 800); assert.equal(w.height, 450); assert.equal(w.y, 75);
  assert.equal(pictureName('my room.spz'), 'my-room-view.png');
  assert.equal(meshName('.ply'), 'splat-mesh.glb');
  assert.equal(sizeText(500), '500 B'); assert.equal(sizeText(2048), '2.0 KB'); assert.equal(sizeText(3 * 1048576), '3.0 MB');
  assert.deepEqual(Object.keys(BACKGROUNDS), ['white', 'grey', 'black', 'sky']);
});
