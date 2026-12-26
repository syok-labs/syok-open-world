// The program keeper (src/programkeep.mjs): materials that leave the scene are let go, except one for each shader program that would otherwise
// be left with no material and so be thrown away and built again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createProgramKeeper } from '../src/programkeep.mjs';

// a stand-in material: the programs it was drawn with, and whether it has been let go
const mat = (name, ...programs) => ({ name, programs, gone: 0, dispose() { this.gone++; } });
const keeperOf = (limit) => createProgramKeeper({ programsOf: (m) => m.programs, limit });
const names = (list) => list.map((m) => m.name);

test('an edit: the old materials go once the new ones hold the same programs, and no program is left alone', () => {
  const k = keeperOf();
  const old = [mat('wall-1', 'P-wall'), mat('roof-1', 'P-roof')], fresh = [mat('wall-2', 'P-wall'), mat('roof-2', 'P-roof')];
  k.retire(old);
  assert.equal(k.waiting(), 2);
  assert.equal(k.settle(new Set(fresh)), 2);
  assert.deepEqual(old.map((m) => m.gone), [1, 1]);
  assert.deepEqual([k.waiting(), k.kept()], [0, 0]);
  assert.deepEqual(fresh.map((m) => m.gone), [0, 0]);
});

test('dusk: the day programs have no material left, so one material is kept for each, and day comes back without building anything', () => {
  const k = keeperOf();
  const day = [mat('wall-day-a', 'P-wall-day'), mat('wall-day-b', 'P-wall-day'), mat('roof-day', 'P-roof-day')];
  const night = [mat('wall-night', 'P-wall-night'), mat('roof-night', 'P-roof-night')];
  k.retire(day);
  assert.equal(k.settle(new Set(night)), 1);                       // the second wall material shares its program with the first: it goes
  assert.deepEqual(names(day.filter((m) => !m.gone)), ['wall-day-a', 'roof-day']);
  assert.equal(k.kept(), 2);
  // night goes on: a new set of night materials, nothing changes for the kept day ones
  const night2 = [mat('wall-night-2', 'P-wall-night'), mat('roof-night-2', 'P-roof-night')];
  k.retire(night);
  assert.equal(k.settle(new Set(night2)), 2);
  assert.equal(k.kept(), 2);
  // day again: the new day materials hold the day programs, so the kept ones go and the night's are kept instead
  const day2 = [mat('wall-day-2', 'P-wall-day'), mat('roof-day-2', 'P-roof-day')];
  k.retire(night2);
  k.settle(new Set(day2));
  assert.deepEqual(day.map((m) => m.gone), [1, 1, 1]);
  assert.deepEqual(names(night2.filter((m) => !m.gone)), ['wall-night-2', 'roof-night-2']);
  assert.equal(k.kept(), 2);
});

test('a material never drawn holds no program and goes; a shared material the scene uses again is not let go', () => {
  const k = keeperOf();
  const never = mat('never-drawn'), shared = mat('shared', 'P-shared'), nothing = { name: 'no list', gone: 0, dispose() { this.gone++; }, programs: undefined };
  k.retire([never, shared, nothing, null]);
  k.settle(new Set([shared]));
  assert.deepEqual([never.gone, shared.gone, nothing.gone], [1, 0, 1]);
  assert.equal(k.kept(), 0);
  // kept once, then used by the scene again: it leaves the kept list without being let go
  const back = mat('back', 'P-back');
  k.retire([back]); k.settle(new Set());
  assert.equal(k.kept(), 1);
  k.settle(new Set([back]));
  assert.deepEqual([k.kept(), back.gone], [0, 0]);
});

test('a material with two programs (a tree and its shadow) is kept while either would be left alone', () => {
  const k = keeperOf();
  const tree = mat('tree-night', 'P-leaf', 'P-leaf-shadow-night'), treeNow = mat('tree-dusk', 'P-leaf', 'P-leaf-shadow-dusk');
  k.retire([tree]);
  k.settle(new Set([treeNow]));
  assert.equal(tree.gone, 0);                                       // its main program is shared, its shadow program is not
  assert.equal(k.kept(), 1);
});

test('the kept list is bounded: past the limit the oldest go first; dispose lets everything go', () => {
  const k = keeperOf(3);
  const all = [];
  for (let i = 0; i < 5; i++) { const m = mat(`m${i}`, `P${i}`); all.push(m); k.retire([m]); k.settle(new Set()); }
  assert.equal(k.kept(), 3);
  assert.deepEqual(all.map((m) => m.gone), [1, 1, 0, 0, 0]);
  const waiting = mat('waiting', 'P-w');
  k.retire([waiting]);
  k.dispose();
  assert.deepEqual([...all.map((m) => m.gone), waiting.gone], [1, 1, 1, 1, 1, 1]);
  assert.deepEqual([k.kept(), k.waiting()], [0, 0]);
});
