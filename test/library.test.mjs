import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../src/library.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { memoryAdapter } from '../src/storage.mjs';

const T = (n) => new Date(Date.UTC(2026, 11, 22, 10, n));
const fill = () => {
  let lib = L.createLibrary();
  for (const [i, x] of [{ type: 'take', title: 'Harbour dawn take 1', stars: 2, tags: ['harbour'] }, { type: 'take', title: 'Harbour dawn take 2', stars: 5 }, { type: 'whitebox', title: 'Wide whitebox', note: 'Street layout' },
    { type: 'reference', title: 'Lighthouse photo', source: 'my-photo.jpg', stars: 3 }, { type: 'sound', title: 'Waves', stars: 1 }].entries()) lib = L.addItem(lib, x, T(i)).library;
  return lib;
};
const throwsCode = (fn, code, re) => assert.throws(fn, (e) => e instanceof L.LibraryError && e.code === code && (!re || re.test(e.message)), `${code}`);

test('an empty library is valid; add gives ids like take-1, take-2 and never changes the input', () => {
  const empty = L.createLibrary();
  assert.deepEqual(L.validateLibrary(empty), []);
  const a = L.addItem(empty, { type: 'take', title: ' First ' }, T(0));
  assert.equal(a.id, 'take-1'); assert.equal(empty.items.length, 0);
  assert.equal(a.library.items[0].title, 'First'); assert.equal(a.library.items[0].stars, 0); assert.equal(a.library.items[0].createdAt, T(0).toISOString());
  assert.equal(L.addItem(a.library, { type: 'take', title: 'Second' }, T(1)).id, 'take-2');
  assert.equal(L.addItem(a.library, { type: 'sound', title: 'Waves' }, T(1)).id, 'sound-1');
});

test('records are refused with a plain message: bad type, title, stars, tags, note, source, id, duplicate, payload on a non-version', () => {
  const lib = L.createLibrary(), add = (x) => L.addItem(lib, { type: 'take', title: 'ok', ...x });
  throwsCode(() => add({ type: 'photo' }), 'bad_item', /type must be one of take, whitebox, reference, sound, version/);
  throwsCode(() => add({ title: '   ' }), 'bad_item', /title must be 1 to 120/);
  throwsCode(() => add({ title: 'x'.repeat(121) }), 'bad_item', /title/);
  throwsCode(() => add({ stars: 6 }), 'bad_item', /stars must be a whole number from 0 to 5/);
  throwsCode(() => add({ stars: 2.5 }), 'bad_item', /stars/);
  throwsCode(() => add({ tags: Array(21).fill('a') }), 'bad_item', /tags/);
  throwsCode(() => add({ tags: ['ok', ''] }), 'bad_item', /tags/);
  throwsCode(() => add({ note: 'n'.repeat(2001) }), 'bad_item', /note/);
  throwsCode(() => add({ source: 's'.repeat(501) }), 'bad_item', /source/);
  throwsCode(() => add({ id: 'bad id' }), 'bad_item', /id must be/);
  throwsCode(() => add({ id: '../x' }), 'bad_item', /id must be/);
  throwsCode(() => add({ payload: 'x' }), 'bad_item', /only a saved version carries a payload/);
  throwsCode(() => add({ createdAt: 'yesterday' }), 'bad_item', /createdAt/);
  throwsCode(() => L.addItem(lib, { type: 'version', title: 'v' }), 'bad_item', /must hold its world/);
  const one = L.addItem(lib, { type: 'take', title: 'a', id: 'my-take' }).library;
  throwsCode(() => L.addItem(one, { type: 'take', title: 'b', id: 'my-take' }), 'duplicate', /already a record/);
});

test('the library is full at 2000 records', () => {
  const lib = { ...L.createLibrary(), items: Array.from({ length: L.MAX_ITEMS }, (_, i) => ({ id: `t${i}`, type: 'take', title: 't', stars: 0, createdAt: T(0).toISOString() })) };
  assert.deepEqual(L.validateLibrary(lib), []);
  throwsCode(() => L.addItem(lib, { type: 'take', title: 'one more' }), 'full', /library is full/);
  assert.match(L.validateLibrary({ ...lib, items: [...lib.items, lib.items[0]] }).join(), /at most 2000/);
});

test('stars, update and remove: only title, stars, note, source, tags can change; unknown ids are refused', () => {
  const lib = fill();
  const s = L.setStars(lib, 'take-1', 4);
  assert.equal(s.items.find((i) => i.id === 'take-1').stars, 4); assert.equal(lib.items.find((i) => i.id === 'take-1').stars, 2);
  throwsCode(() => L.setStars(lib, 'take-1', 9), 'bad_item', /stars/);
  throwsCode(() => L.setStars(lib, 'nope', 1), 'not_found', /No record "nope"/);
  throwsCode(() => L.updateItem(lib, 'take-1', { type: 'sound' }), 'bad_patch', /"type" cannot be changed/);
  throwsCode(() => L.updateItem(lib, 'take-1', { id: 'x' }), 'bad_patch', /"id"/);
  assert.equal(L.updateItem(lib, 'take-1', { title: 'Renamed', note: 'n' }).items[0].title, 'Renamed');
  assert.equal(L.removeItem(lib, 'sound-1').items.length, 4);
  throwsCode(() => L.removeItem(lib, 'sound-9'), 'not_found');
});

test('list: filter by type, minimum stars and text; sort newest, oldest, stars, title; bad filters refused', () => {
  const lib = fill();
  assert.deepEqual(L.listItems(lib).map((i) => i.id), ['sound-1', 'reference-1', 'whitebox-1', 'take-2', 'take-1']);
  assert.deepEqual(L.listItems(lib, { sort: 'oldest' }).map((i) => i.id), ['take-1', 'take-2', 'whitebox-1', 'reference-1', 'sound-1']);
  assert.deepEqual(L.listItems(lib, { type: 'take', sort: 'stars' }).map((i) => i.id), ['take-2', 'take-1']);
  assert.deepEqual(L.listItems(lib, { minStars: 3, sort: 'title' }).map((i) => i.id), ['take-2', 'reference-1']);
  assert.deepEqual(L.listItems(lib, { query: ' STREET ' }).map((i) => i.id), ['whitebox-1']);
  assert.deepEqual(L.listItems(lib, { query: 'my-photo' }).map((i) => i.id), ['reference-1']);
  assert.deepEqual(L.listItems(lib, { query: 'harbour', type: 'take' }).map((i) => i.id), ['take-2', 'take-1']);
  assert.deepEqual(L.listItems(lib, { query: 'zzz' }), []);
  throwsCode(() => L.listItems(lib, { type: 'movie' }), 'bad_filter'); throwsCode(() => L.listItems(lib, { sort: 'random' }), 'bad_filter'); throwsCode(() => L.listItems(lib, { minStars: 7 }), 'bad_filter');
});

test('saved versions: a snapshot of the world comes back identical; a changed world does not change the snapshot', () => {
  let w = applyOperations(createWorld('Harbour'), [{ op: 'add_item', layer: 'build', id: 'house-1', kind: 'house', position: [1, 0, 2] }]);
  const r = L.saveVersion(L.createLibrary(), w, 'Before the storm', T(0));
  assert.equal(r.id, 'version-1');
  w = applyOperations(w, [{ op: 'add_item', layer: 'build', id: 'house-2', kind: 'house', position: [5, 0, 2] }]);
  const back = L.restoreVersion(r.library, 'version-1');
  assert.deepEqual(back.layers.build.items.map((i) => i.id), ['house-1']);
  assert.deepEqual(validateWorld(back), []);
  throwsCode(() => L.restoreVersion(L.addItem(r.library, { type: 'take', title: 't' }).library, 'take-1'), 'not_version');
  throwsCode(() => L.restoreVersion(r.library, 'version-9'), 'not_found');
  throwsCode(() => L.saveVersion(L.createLibrary(), { nope: 1 }, 'bad'), 'bad_world', /cannot be saved as a version/);
  const huge = { ...L.createLibrary(), items: [{ id: 'v', type: 'version', title: 'v', stars: 0, createdAt: T(0).toISOString(), payload: '{'.repeat(L.MAX_PAYLOAD + 1) }] };
  assert.match(L.validateLibrary(huge)[0], /too big/);
  const broken = { ...L.createLibrary(), items: [{ id: 'v', type: 'version', title: 'v', stars: 0, createdAt: T(0).toISOString(), payload: '{"not":"a world"}' }] };
  throwsCode(() => L.restoreVersion(broken, 'v'), 'bad_world', /cannot be opened/);
});

test('records kept in the events layer are listed too; the library wins on the same id; bad ones are skipped', () => {
  const w = createWorld('W');
  w.layers.events.items.push(
    { id: 'lib~clip-1', kind: 'library_whitebox', label: 'hand_made', position: [0, 0, 0], title: 'Harbour whitebox', stars: 4 },
    { id: 'lib~snd-1', kind: 'library_sound', label: 'hand_made', position: [0, 0, 0] },
    { id: 'route~x~0', kind: 'route_point', label: 'hand_made', position: [0, 0, 0] },
    { id: 'lib~v', kind: 'library_version', label: 'hand_made', position: [0, 0, 0] },
    { id: 'lib~odd', kind: 'library_take', label: 'hand_made', position: [0, 0, 0], stars: 99, title: '' },
    { id: 'take-1', kind: 'library_take', label: 'hand_made', position: [0, 0, 0], title: 'From world' });
  assert.deepEqual(validateWorld(w), []);
  assert.deepEqual(L.worldItems(w).map((i) => [i.id, i.type, i.title, i.stars]), [['lib~clip-1', 'whitebox', 'Harbour whitebox', 4], ['lib~snd-1', 'sound', 'lib~snd-1', 0], ['lib~odd', 'take', 'lib~odd', 0], ['take-1', 'take', 'From world', 0]]);
  const all = L.combinedItems(fill(), w);
  assert.equal(all.length, 5 + 3);
  assert.equal(all.find((i) => i.id === 'take-1').title, 'Harbour dawn take 1'); assert.equal(all.find((i) => i.id === 'take-1').from, 'library');
  assert.equal(all.find((i) => i.id === 'lib~clip-1').from, 'world');
  assert.deepEqual(L.combinedItems(fill(), w, { minStars: 4 }).map((i) => i.id), ['take-2', 'lib~clip-1']);
  assert.deepEqual(L.combinedItems(L.createLibrary(), createWorld('empty')), []);
});

test('text form and adapter: round trip, nothing stored = empty library, damaged text is refused, too big is refused, bad adapter', async () => {
  const lib = fill(), ad = memoryAdapter();
  assert.equal((await L.loadLibrary(ad)).items.length, 0);
  const r = await L.saveLibrary(ad, lib);
  assert.ok(r.chars > 100);
  assert.deepEqual(await L.loadLibrary(ad), lib);
  assert.deepEqual(L.fromJson(L.toJson(lib)), lib);
  await ad.put(L.DEFAULT_KEY, '{oops');
  await assert.rejects(L.loadLibrary(ad), (e) => e.code === 'bad_json' && /not readable/.test(e.message));
  await ad.put(L.DEFAULT_KEY, JSON.stringify({ ...lib, version: 9 }));
  await assert.rejects(L.loadLibrary(ad), (e) => e.code === 'invalid' && /not valid: version must be 1/.test(e.message));
  const calls = []; const spy = { get: (k) => (calls.push(['get', k]), null), put: (k, v) => calls.push(['put', k, v.length]) };
  await L.saveLibrary(spy, lib, 'other-key'); await L.loadLibrary(spy, 'other-key');
  assert.deepEqual(calls.map((c) => c.slice(0, 2)), [['put', 'other-key'], ['get', 'other-key']]);
  await assert.rejects(L.saveLibrary({}, lib), (e) => e.code === 'bad_adapter');
  // many 1 MB versions together go over the browser limit and are refused before anything is written
  let big = L.createLibrary();
  for (let i = 0; i < 5; i++) big = { ...big, items: [...big.items, { id: `version-${i}`, type: 'version', title: 'v', stars: 0, createdAt: T(0).toISOString(), payload: 'p'.repeat(900_000) }] };
  const wrote = []; await assert.rejects(L.saveLibrary({ get() {}, put: (k, v) => wrote.push(k) }, big), (e) => e.code === 'too_big' && /Delete some saved versions/.test(e.message));
  assert.deepEqual(wrote, []);
});

test('the module touches no storage, network or DOM', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/library.mjs', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  for (const bad of ['localStorage', 'sessionStorage', 'indexedDB', 'fetch(', 'XMLHttpRequest', 'document.', 'window.', 'WebSocket', 'http://', 'https://']) assert.ok(!src.includes(bad), bad);
});
