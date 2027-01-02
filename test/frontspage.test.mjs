// Building fronts, the page's part: the saved switch (world.fronts), its operation and load_map, the typed sentences read with no model,
// what "About this place" calls a guess, and the tool picker. The drawing itself is not tested here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, validateWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { applyOperations, checkOperation, OP_NAMES } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { creditFor } from '../src/mapplan.mjs';
import { worldToFragment, fragmentToWorld } from '../src/share.mjs';
import { createVersions, saveVersion, serializeVersions, parseVersions } from '../src/versions.mjs';
import { diffWorld, changeLine } from '../src/worlddiff.mjs';
import { parseFronts } from '../src/frontswords.mjs';
import { parseIntents, compileIntents, wants } from '../src/director.mjs';
import { guessNote } from '../src/place.mjs';
import { pickTool } from '../src/toolpick.mjs';
import { toolById } from '../src/toolbook.mjs';

const building = (over = {}) => ({ id: 'map-b-0', kind: 'extrusion', label: 'map_data', position: [0, 0, 0], ring: [[-2, -2], [2, -2], [2, 2], [-2, 2]], y0: -1, y1: 3, ...over });
const loadOp = (over = {}) => ({ op: 'load_map', sources: ['osm_ofm'], credit: creditFor(['osm_ofm']), clearOthers: true, buildings: [building()], ...over });
const loaded = (over) => applyOperations(createWorld(), [loadOp(over)], { internal: true });
const off = (w) => applyOperations(w, [{ op: 'set_fronts', on: false }], { internal: true });

test('fronts are on unless the world says fronts: false, and only false is stored', () => {
  const w = loaded();
  assert.equal('fronts' in w, false);
  assert.equal(off(w).fronts, false);
  assert.equal('fronts' in applyOperations(off(w), [{ op: 'set_fronts', on: true }], { internal: true }), false);
  assert.deepEqual(validateWorld(off(w)), []);
  assert.ok(validateWorld({ ...w, fronts: true }).length, 'true is not stored');
  assert.equal(loaded({ fronts: false }).fronts, false);
  assert.equal('fronts' in applyOperations(off(w), [loadOp()], { internal: true }), false, 'a new load has its own choice');
});

test('set_fronts is internal and strict, and load_map takes only fronts: false', () => {
  assert.equal(checkOperation({ op: 'set_fronts', on: false }, { internal: true }), null);
  assert.ok(checkOperation({ op: 'set_fronts', on: 'no' }, { internal: true }));
  assert.ok(checkOperation({ op: 'set_fronts', on: true, x: 1 }, { internal: true }));
  assert.ok(checkOperation({ op: 'set_fronts', on: true }), 'not offered to the words box');
  assert.ok(!OP_NAMES.includes('set_fronts'));
  assert.match(checkOperation(loadOp({ fronts: true }), { internal: true }), /fronts may only be false/);
});

test('the switch is one Undo step and is kept by a saved file, a share link and a version', () => {
  const store = createStore(loaded());
  store.apply([{ op: 'set_fronts', on: false }], { internal: true });
  assert.equal(store.getWorld().fronts, false);
  store.undo(); assert.equal('fronts' in store.getWorld(), false);
  store.redo(); assert.equal(store.getWorld().fronts, false);
  const w = store.getWorld();
  assert.equal(loadWorld(saveWorld(w)).fronts, false);
  assert.equal(fragmentToWorld(worldToFragment(w), { remix: false }).fronts, false);
  const kept = saveVersion(createVersions(), w, 'plain').store;
  assert.equal(parseVersions(serializeVersions(kept)).store.versions[0].world.fronts, false);
  assert.equal(changeLine(diffWorld(loaded(), w)), 'Changed the building fronts.');
});

test('plain sentences switch the fronts with no model', () => {
  for (const s of ['add windows to the buildings', 'show windows and doors on the buildings', 'put shops on the buildings', 'Please add balconies to all the map buildings.', 'turn the shopfronts back on', 'show the shopfronts', 'give the buildings windows and doors']) assert.deepEqual(parseFronts(s), { on: true }, s);
  for (const s of ['hide the windows on the buildings', 'make the map buildings plain', 'remove the shopfronts', 'remove the windows and doors from the buildings', 'turn off the building fronts', 'make the buildings plain']) assert.deepEqual(parseFronts(s), { on: false }, s);
  for (const s of ['add a shop by the road', 'add a window', 'add windows', 'remove the buildings', 'add three shops', 'make it look plain', 'put a door on the house', 'add a building with windows', 'remove the door', 'make the building taller']) assert.equal(parseFronts(s), null, s);
});

test('the director does it as one operation, and answers plainly when there is no map building', () => {
  const w = loaded();
  assert.deepEqual(parseIntents('remove the shopfronts', w), [{ do: 'fronts', on: false }]);
  assert.equal(wants('remove the shopfronts', createWorld()), true);
  const r = compileIntents(w, parseIntents('hide the windows on the buildings', w));
  assert.equal(r.ok, true);
  assert.deepEqual(r.ops, [{ op: 'set_fronts', on: false }]);
  assert.match(r.message, /plain now/);
  const back = compileIntents(off(w), parseIntents('add windows to the buildings', w));
  assert.deepEqual(back.ops, [{ op: 'set_fronts', on: true }]);
  assert.match(back.message, /windows, doors and shops/);
  assert.match(compileIntents(w, parseIntents('put shops on the buildings', w)).message, /already show/);
  const none = compileIntents(createWorld(), parseIntents('add windows to the buildings', createWorld()));
  assert.equal(none.ok, false);
  assert.match(none.message, /no map buildings in the world yet/);
});

test('"About this place" says which parts of the buildings are our guess', () => {
  assert.equal(guessNote(createWorld()), '');
  assert.equal(guessNote(loaded()), 'Windows, doors and shop looks are our guess.');
  const tall = loaded(); tall.layers.build.items[0].guess = true;   // set by hand: the field is written by the loader
  assert.equal(guessNote(tall), 'Windows, doors, shop looks and some building heights are our guess.');
  assert.equal(guessNote({ ...tall, fronts: false }), 'Some building heights are our guess.');
  assert.equal(guessNote({ ...loaded(), fronts: false }), '');
});

test('the tool picker opens Building fronts for its asks and leaves its neighbours alone', () => {
  const t = toolById('building-fronts');
  assert.equal(t.name, 'Building fronts');
  assert.ok(t.asks.length >= 6 && t.asks.length <= 9);
  for (const a of t.asks) assert.equal(pickTool(a)?.tool.id, 'building-fronts', a);
  for (const [s, id] of [['load a real place', 'area'], ['turn off the aerial photo', 'aerial-photo'], ['furnish a room', 'interiors'], ['change the look', 'look']]) assert.equal(pickTool(s)?.tool.id, id, s);
  for (const s of ['add a shop by the road', 'add a window to the house', 'remove the buildings']) assert.equal(pickTool(s), null, s);
});
