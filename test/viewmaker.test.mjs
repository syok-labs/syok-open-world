import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CAMERAS, MAX_KEPT_FILES, PITCH_LIMIT, addCamera, removeCamera, viewName, viewFileName, flipCameras, fileKey, readKept, writeKept, gateLines, gateSummary, moveAxes, directionOf, anglesOf, look } from '../src/viewmaker.mjs';
import { buildSplatJob } from '../src/splatjob.mjs';

const cam = (list, p = [0, 1, 5]) => addCamera(list, { position: p, target: [0, 0, 0] });

test('cameras: numbered from 1, the lowest free number is reused, at most eight', () => {
  let list = [];
  for (let i = 0; i < MAX_CAMERAS; i++) { const r = cam(list); assert.equal(r.ok, true); list = r.list; }
  assert.deepEqual(list.map((c) => c.number), [1, 2, 3, 4, 5, 6, 7, 8]);
  const full = cam(list);
  assert.equal(full.ok, false); assert.match(full.message, /already 8 cameras/); assert.equal(full.list, list);
  list = removeCamera(list, 3);
  const again = cam(list);
  assert.equal(again.camera.number, 3); assert.deepEqual(again.list.map((c) => c.number), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(viewName(again.camera), 'View 3');
});
test('cameras: a bad position, or one looking at itself, is refused', () => {
  assert.equal(addCamera([], { position: [0, 0], target: [0, 0, 0] }).ok, false);
  assert.equal(addCamera([], { position: [0, NaN, 0], target: [0, 0, 1] }).ok, false);
  assert.equal(addCamera([], { position: [1, 1, 1], target: [1, 1, 1] }).ok, false);
  assert.equal(addCamera([]).ok, false);
});
test('view file names are plain and safe, and keep letters of any language', () => {
  assert.equal(viewFileName('My Kitchen (2).ply', { number: 3 }), 'my-kitchen-2-view-3.png');
  assert.equal(viewFileName('../../.spz', { number: 1 }), 'splat-view-1.png');
  assert.equal(viewFileName('厨房.splat', { number: 1 }), '厨房-view-1.png');
});
test('turning upright takes the cameras along, and twice is where they started', () => {
  const list = [{ number: 1, position: [1, 2, 3], target: [0, 0, 0] }];
  assert.deepEqual(flipCameras(list)[0].position, [1, -2, -3]);
  assert.deepEqual(flipCameras(flipCameras(list)), list);
});
test('kept cameras: per file, bad text and bad entries are dropped, the store is capped', () => {
  const key = fileKey('a.ply', 100), cameras = cam([]).list;
  const text = writeKept(null, key, { cameras, flipped: true });
  assert.deepEqual(readKept(text, key), { cameras, flipped: true });
  assert.deepEqual(readKept(text, fileKey('a.ply', 101)), { cameras: [], flipped: false });
  assert.deepEqual(readKept('nonsense', key), { cameras: [], flipped: false });
  assert.deepEqual(readKept(JSON.stringify([{ key, cameras: [{ number: 99, position: [0, 0, 0], target: [1, 1, 1] }, null, cameras[0], cameras[0]] }]), key).cameras, cameras);
  let t = text;
  for (let i = 0; i < MAX_KEPT_FILES + 5; i++) t = writeKept(t, `f${i}`, { cameras, flipped: false });
  assert.equal(JSON.parse(t).length, MAX_KEPT_FILES);
  assert.equal(JSON.parse(writeKept(t, `f${MAX_KEPT_FILES + 4}`, { cameras: [], flipped: false })).length, MAX_KEPT_FILES - 1);
});
test('photo check lines and summary: refused and passed', () => {
  const small = { name: 'a.png', bytes: 500, width: 64, height: 64, blur: 500 };
  const bad = buildSplatJob({ photos: [small, small, small] });
  const lines = gateLines(bad);
  assert.ok(lines.length >= 2 && lines.every((l) => l.level === 'stop'));
  assert.match(gateSummary(bad, 3), /^Checked 3 photos on this device\. Nothing was sent\. Not ready: \d+ problems to fix\.$/);
  const big = { name: 'b.jpg', bytes: 500000, width: 1920, height: 1080, blur: 500 };
  const good = buildSplatJob({ photos: Array.from({ length: 40 }, () => big) });
  assert.equal(gateSummary(good, 40), 'Checked 40 photos on this device. Nothing was sent. The checks passed.');
  assert.ok(gateLines(good).every((l) => l.level === 'note'));
  assert.deepEqual(gateLines(null), []); assert.equal(gateSummary(null, 0), '');
});
test('fly controls: key axes, direction and angles agree, pitch is limited', () => {
  assert.deepEqual(moveAxes(new Set(['w', 'd', 'e'])), [1, 1, 1]);
  assert.deepEqual(moveAxes(new Set(['w', 's', 'a', 'q'])), [-1, -1, 0]);
  assert.deepEqual(directionOf(0, 0).map((v) => Math.round(v) + 0), [0, 0, -1]);
  for (const [yaw, pitch] of [[0.3, -0.4], [2.5, 1.1], [-1.7, 0]]) {
    const a = anglesOf(directionOf(yaw, pitch));
    assert.ok(Math.abs(a.yaw - yaw) < 1e-9 && Math.abs(a.pitch - pitch) < 1e-9);
  }
  assert.equal(look({ yaw: 0, pitch: 0 }, 0, 100000).pitch, PITCH_LIMIT);
  assert.equal(look({ yaw: 0, pitch: 0 }, 0, -100000).pitch, -PITCH_LIMIT);
});
