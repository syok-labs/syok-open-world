import test from 'node:test';
import assert from 'node:assert/strict';
import { createEditorApp, templateChoices, SAVE_NAME, DEFAULT_TEMPLATE } from '../src/editor/app.mjs';
import { memoryAdapter, localStorageAdapter } from '../src/storage.mjs';
import { TEMPLATE_NAMES } from '../src/templates.mjs';

const fakeLocalStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m }; };
const mk = (t) => createEditorApp({ adapter: memoryAdapter(), template: t });

test('template picker lists all eighteen templates with readable names', () => {
  const c = templateChoices();
  assert.equal(c.length, 18);
  assert.deepEqual(c.map((x) => x.id), TEMPLATE_NAMES);
  assert.ok(c.every((x) => x.label && x.label !== x.id));
  assert.ok(TEMPLATE_NAMES.includes(DEFAULT_TEMPLATE));
});

test('every template starts, draws shapes and exports a GLB that the official validator accepts', async () => {
  const validator = await import('gltf-validator');
  for (const name of TEMPLATE_NAMES) {
    const app = mk(); assert.equal(app.newFromTemplate(name).ok, true);
    assert.ok(app.getScene().meshes.length > 0, name);
    const r = app.exportGlb();
    assert.ok(r.ok, name + ': ' + r.message);
    assert.match(r.filename, /^[a-z0-9-]+\.glb$/);
    assert.equal(new DataView(r.bytes.buffer, r.bytes.byteOffset).getUint32(0, true), 0x46546c67, 'glTF magic');
    const v = await validator.validateBytes(r.bytes);
    assert.equal(v.issues.numErrors, 0, name + JSON.stringify(v.issues.messages));
    assert.equal(v.issues.numWarnings, 0, name + JSON.stringify(v.issues.messages));
    assert.equal(v.info.drawCallCount, app.getScene().meshes.length, name + ': one draw call per mesh');
  }
});

test('exported GLB is deterministic and changes after an edit', () => {
  const app = mk('village');
  const a = app.exportGlb().bytes, b = app.exportGlb().bytes;
  assert.deepEqual(a, b);
  app.select('build', 'house-1'); app.nudgeSelected(3, 0);
  assert.notDeepEqual(app.exportGlb().bytes, a);
});

test('select, move, delete are each one undo step; undo and redo restore exactly', () => {
  const app = mk('village'), seen = [];
  app.subscribe((e) => seen.push(e));
  const before = JSON.stringify(app.getScene());
  assert.equal(app.canUndo(), false);
  assert.equal(app.nudgeSelected(1, 0).ok, false);               // nothing selected
  app.select('build', 'house-1');
  const p0 = app.selectedItem().position;
  assert.equal(app.nudgeSelected(2, -1).ok, true);
  assert.deepEqual(app.selectedItem().position, [p0[0] + 2, p0[1], p0[2] - 1]);
  const moved = JSON.stringify(app.getScene());
  assert.equal(app.removeSelected().ok, true);
  assert.equal(app.selectedItem(), null);                         // selection reconciled after delete
  assert.ok(!app.getScene().meshes.some((m) => m.id === 'house-1'));
  assert.ok(app.undo()); assert.equal(JSON.stringify(app.getScene().meshes.map((m) => m.key)), JSON.stringify(JSON.parse(moved).meshes.map((m) => m.key)));
  assert.ok(app.undo());
  assert.equal(app.canUndo(), false);
  app.select('build', 'house-1'); app.clearSelection();
  assert.equal(JSON.stringify(app.getScene()), before);
  assert.ok(app.redo()); assert.ok(app.redo()); assert.equal(app.canRedo(), false);
  assert.ok(seen.length > 4);
});

test('bad moves are refused and leave the world and history alone', () => {
  const app = mk('farm'); app.select('build', 'house-1');
  const before = JSON.stringify(app.getScene());
  assert.equal(app.nudgeSelected(NaN, 0).ok, false);
  assert.equal(app.nudgeSelected(5000, 0).ok, false);
  assert.equal(app.canUndo(), false);
  assert.equal(JSON.stringify(app.getScene()), before);
});

test('starting a template replaces the world, clears history and selection, and asks the view to reframe', () => {
  const app = mk('village'), events = [];
  app.select('build', 'house-1'); app.nudgeSelected(1, 1);
  app.subscribe((e) => events.push(e));
  assert.equal(app.newFromTemplate('castle_ground').ok, true);
  assert.equal(app.template(), 'castle_ground');
  assert.equal(app.worldName(), 'Castle ground');
  assert.equal(app.canUndo(), false); assert.equal(app.selectedItem(), null);
  assert.ok(events.some((e) => e.reframe));
  assert.throws(() => app.newFromTemplate('nope'), /unknown template/);
  assert.equal(app.worldName(), 'Castle ground');
});

test('save then load through a localStorage-shaped store under the fixed name', async () => {
  const ls = fakeLocalStorage(), adapter = localStorageAdapter(ls);
  const app = createEditorApp({ adapter, template: 'market_street' });
  app.select('build', 'shop-1'); app.nudgeSelected(4, 4); app.clearSelection();
  const saved = JSON.stringify(app.getScene());
  assert.equal((await app.save()).ok, true);
  assert.ok(ls._m.has('syok-open-world:' + SAVE_NAME));
  assert.equal(SAVE_NAME, 'syok-open-world-project');
  const other = createEditorApp({ adapter, template: 'empty_field' });
  const r = await other.load();
  assert.equal(r.ok, true, r.message);
  assert.equal(JSON.stringify(other.getScene()), saved);
  assert.equal(other.canUndo(), false);
});

test('load says so when nothing is saved or the save is damaged; a damaged main copy falls back to the backup', async () => {
  const ls = fakeLocalStorage(), adapter = localStorageAdapter(ls), app = createEditorApp({ adapter });
  const none = await app.load(); assert.equal(none.ok, false); assert.match(none.message, /Nothing saved/);
  await app.save();
  app.select('build', 'house-1'); app.nudgeSelected(1, 0);
  await app.save();                                              // second save keeps the first as .bak
  ls.setItem('syok-open-world:' + SAVE_NAME, '{"broken');
  const r = await app.load();
  assert.equal(r.ok, true); assert.match(r.message, /backup/);
  ls.removeItem('syok-open-world:' + SAVE_NAME + '.bak');
  ls.setItem('syok-open-world:' + SAVE_NAME, '{"broken');
  const bad = await app.load(); assert.equal(bad.ok, false); assert.ok(bad.message.length > 0);
});

test('a failing store reports the problem instead of throwing', async () => {
  const app = createEditorApp({ adapter: { get: () => null, put: () => { throw new Error('quota'); } } });
  const r = await app.save(); assert.equal(r.ok, false); assert.match(r.message, /quota|previous copy/);
});
