import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../src/layoutbuilder.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { memoryAdapter } from '../src/storage.mjs';
import { buildTemplate } from '../src/templates.mjs';
import { createWorld, saveWorld, loadWorld } from '../src/world.mjs';

test('blueprint settings: defaults match the approved picture, bad values are replaced or clamped', () => {
  assert.deepEqual(L.normaliseBlueprint(null), { gridOpacity: 20, contourLines: 20, lineOpacity: 100, hiddenLines: 35, extendLines: true, outlineOnly: true, extendDistance: 2, extendByLength: 53, colours: true });
  const n = L.normaliseBlueprint({ gridOpacity: 900, lineOpacity: -4, hiddenLines: 'x', extendLines: false, extendDistance: 3.4, colours: 0 });
  assert.equal(n.gridOpacity, 100); assert.equal(n.lineOpacity, 0); assert.equal(n.hiddenLines, 35); assert.equal(n.extendLines, false); assert.equal(n.extendDistance, 3); assert.equal(n.colours, true);
  assert.equal(L.blueprintColours(true).line, '#ffffff'); assert.notEqual(L.blueprintColours(false).line, '#ffffff');
});

test('preferences survive bad text and never start in splat mode', () => {
  assert.equal(L.parsePrefs('not json').mode, 'geometry');
  assert.equal(L.parsePrefs('{"mode":"splat"}').mode, 'geometry');
  const p = L.parsePrefs(JSON.stringify({ mode: 'blueprint', snapSize: 5, grid: false, snap: false }));
  assert.deepEqual([p.mode, p.snapSize, p.grid, p.snap], ['blueprint', 5, false, false]);
  assert.equal(L.parsePrefs('{"snapSize":3}').snapSize, 1);
});

test('plan camera: fit centres the bounds, screen and world convert both ways, zoom keeps the point under the pointer', () => {
  const v = L.fitPlan({ minX: -20, maxX: 40, minZ: -10, maxZ: 20 }, 1000, 500);
  assert.equal(v.cx, 10); assert.equal(v.cz, 5);
  assert.ok(Math.abs(v.ppm - Math.min(760 / 60, 380 / 30)) < 1e-9);
  const [sx, sy] = L.worldToScreen(v, 1000, 500, 0, 0);
  const [x, z] = L.screenToWorld(v, 1000, 500, sx, sy);
  assert.ok(Math.abs(x) < 1e-9 && Math.abs(z) < 1e-9);
  const before = L.screenToWorld(v, 1000, 500, 100, 80), z2 = L.zoomAt(v, 1000, 500, 100, 80, 2);
  const after = L.screenToWorld(z2, 1000, 500, 100, 80);
  assert.ok(Math.abs(before[0] - after[0]) < 1e-9 && Math.abs(before[1] - after[1]) < 1e-9);
  assert.equal(L.panView({ cx: 0, cz: 0, ppm: 10 }, 50, -20).cx, -5);
  assert.deepEqual(L.fitPlan(null, 100, 100), { cx: 0, cz: 0, ppm: 8 });
  assert.ok(L.gridStep(2, 1) * 2 >= 32);
  assert.equal(L.gridStep(100, 1), 1);
});

test('snap, ids and add operations', () => {
  assert.deepEqual(L.snapPoint(3.4, -2.6, 1), [3, -3]);
  assert.deepEqual(L.snapPoint(3.4, -2.6, 0), [3.4, -2.6]);
  assert.deepEqual(L.snapPoint(1e9, 0, 5), [1000, 0]);
  const w = createWorld('t');
  w.layers.build.items.push({ id: 'wall-1', kind: 'wall', position: [0, 0, 0] });
  const op = L.addItemOp(w, 'wall', 2.2, 7.9, 1);
  assert.deepEqual(op, { op: 'add_item', layer: 'build', id: 'wall-2', kind: 'wall', position: [2, 0, 8] });
  assert.throws(() => L.addItemOp(w, 'spaceship', 0, 0), /unknown kind/);
});

test('list and search: route points and cues are left out, names and kinds are found', () => {
  const w = createWorld('t');
  w.layers.build.items.push({ id: 'h1', kind: 'house', position: [1, 0, 2] }, { id: 'lp', kind: 'lamp_post', name: 'By the door', position: [3, 0, 4] });
  w.layers.events.items.push({ id: 's', kind: 'sound_music' });
  w.layers.ground.items.push({ id: 'terrain', kind: 'heightgrid' });
  const items = L.listLayoutItems(w);
  assert.deepEqual(items.map((i) => i.id), ['h1', 'lp']);
  assert.deepEqual(L.searchItems(items, 'lamp post').map((i) => i.id), ['lp']);
  assert.deepEqual(L.searchItems(items, 'door').map((i) => i.id), ['lp']);
  assert.deepEqual(L.searchItems(items, 'HOUSE').map((i) => i.id), ['h1']);
  assert.equal(L.searchItems(items, 'zzz').length, 0);
  assert.equal(L.searchItems(items, '').length, 2);
});

test('move and turn operations go through the editor as one undo step each, for objects and cast', async () => {
  const app = createEditorApp({ adapter: memoryAdapter() });
  app.nlStore().apply([{ op: 'add_item', layer: 'build', id: 'b-1', kind: 'house', position: [0, 0, 0] }, { op: 'add_cast', id: 'p-1', kind: 'person', position: [1, 0, 1] }]);
  const items = L.listLayoutItems(app.nlStore().getWorld());
  const house = items.find((i) => i.id === 'b-1'), person = items.find((i) => i.id === 'p-1');
  app.nlStore().apply([L.moveOp(house, 5, 0, 6), L.moveOp(person, 2, 0, 3)]);
  app.nlStore().apply([L.turnOp(house, -90), L.turnOp(person, 450)]);
  const w = app.nlStore().getWorld();
  assert.deepEqual(w.layers.build.items.find((i) => i.id === 'b-1').position, [5, 0, 6]);
  assert.deepEqual(w.layers.cast.items.find((i) => i.id === 'p-1').position, [2, 0, 3]);
  assert.equal(w.layers.build.items.find((i) => i.id === 'b-1').rotationY, 270);
  assert.equal(w.layers.cast.items.find((i) => i.id === 'p-1').heading, 90);
  assert.equal(L.isMovable({ layer: 'shoot', kind: 'camera' }), false);
});

test('description for Picture Maker counts what is there and stays short', () => {
  const w = buildTemplate('seaside_town');
  const text = L.describeLayout(w, { minX: -30, maxX: 30, minZ: -20, maxZ: 20 });
  assert.match(text, /seen from above, about 60 by 40 metres/);
  assert.match(text, /\d+ x house/);
  assert.ok(text.length <= 480);
  assert.match(L.describeLayout(createWorld('Empty')), /nothing built yet/);
});

test('recent scenes: newest first, no doubles, capped by count and size; bad text is empty', () => {
  let list = [];
  for (let i = 0; i < 8; i++) list = L.pushRecent(list, { name: `s${i}`, at: i, text: saveWorld(createWorld(`s${i}`)) });
  assert.deepEqual(list.map((r) => r.name), ['s7', 's6', 's5', 's4', 's3']);
  assert.equal(L.pushRecent(list, { ...list[2], at: 99 }).length, 5);
  assert.equal(L.pushRecent([], { name: 'big', at: 1, text: 'x'.repeat(L.MAX_RECENT_CHARS + 1) }).length, 0);
  assert.deepEqual(L.parseRecent('{'), []);
  assert.equal(loadWorld(L.parseRecent(JSON.stringify(list))[0].text).name, 's7');
  assert.equal(L.ago(0, 30_000), 'just now');
  assert.equal(L.ago(0, 18 * 60_000), '18 minutes ago');
  assert.equal(L.ago(0, 3_600_000), '1 hour ago');
});

test('outline flags: the sides of a box footprint are outline, a line across it and upright edges are not', () => {
  const square = [0, 0, 0, 2, 0, 0, 2, 0, 0, 2, 0, 2, 2, 0, 2, 0, 0, 2, 0, 0, 2, 0, 0, 0];
  const flags = L.outlineFlags([...square, 0, 0, 0, 2, 0, 2, 0, 0, 0, 0, 3, 0]);
  assert.deepEqual(flags, [true, true, true, true, false, false]);
});

test('extending lines: off leaves them, on lengthens both ends by screen distance plus a share of length, outline only skips the rest', () => {
  const seg = [0, 0, 0, 10, 0, 0, 0, 0, 1, 10, 0, 1];
  const set = { extendLines: true, outlineOnly: true, extendDistance: 2, extendByLength: 50 };
  assert.deepEqual(L.extendSegments(seg, 4, { ...set, extendLines: false }), seg);
  const out = L.extendSegments(seg, 4, set, [true, false]);
  assert.deepEqual(out.slice(0, 6), [-1, 0, 0, 11, 0, 0]);
  assert.deepEqual(out.slice(6), seg.slice(6));
  assert.deepEqual(L.extendSegments(seg, 4, { ...set, outlineOnly: false }, [true, false]).slice(6), [-1, 0, 1, 11, 0, 1]);
});

test('contour lines of a height grid lie on their level; flat ground has none', () => {
  const grid = { size: 3, cell: 1, heights: [0, 0, 0, 1, 1, 1, 2, 2, 2] };
  const seg = L.contourSegments(grid, 0.5);
  assert.ok(seg.length >= 6 * 4);
  for (let i = 0; i < seg.length; i += 3) assert.ok(Math.abs(seg[i + 1] - (seg[i + 2] + 1)) < 1e-9, 'height follows z on this slope');
  assert.equal(L.contourSegments({ size: 3, cell: 1, heights: new Array(9).fill(0) }, 1).length, 0);
  assert.equal(L.contourInterval(0, 0), 0);
  assert.equal(L.contourInterval(0, 16), 2);
});
