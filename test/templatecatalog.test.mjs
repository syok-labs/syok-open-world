import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import * as C from '../src/templatecatalog.mjs';
import { TEMPLATE_NAMES, buildTemplate } from '../src/templates.mjs';
import { createWorld, loadWorld, validateWorld } from '../src/world.mjs';
import { createStore } from '../src/editor/store.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { memoryAdapter } from '../src/storage.mjs';
import { createFilm, addItem, toJson } from '../src/timeline.mjs';
import { makeCastMember } from '../src/cast.mjs';
import { FACE_DEFAULTS, makeFace } from '../src/face.mjs';
import { PREFILL_KEY } from '../src/layoutbuilder.mjs';

// fixtures for the types whose real content is written in other modules
const person = (id, x, extra = {}) => makeCastMember({ id, kind: 'person', position: [x, 0, 0], ...extra });
const titled = () => addItem(createFilm(), 'titles', { kind: 'title', text: 'Your opening words' }, 0).film;
const FIXTURES = [
  { id: 't_baker', name: 'Test baker', type: 'character', category: 'Characters', tags: ['baker'], about: 'A baker in an apron.', cast: () => [person('a', 0, { name: 'Baker', look: { build: 'heavy' } }), person('b', 1, { face: makeFace({ ...FACE_DEFAULTS, seed: 4 }) })] },
  { id: 't_critter', name: 'Test critter', type: 'animal', category: 'Animals', tags: ['critter'], about: 'A stand-in animal.', cast: () => [makeCastMember({ id: 'dog', kind: 'animal_dog', position: [0, 0, 0], heading: 90, name: 'Dog' })] },
  { id: 't_cut', name: 'Test film layout', type: 'film', category: 'Film layouts', tags: ['intro'], about: 'A title and an empty slot.', film: titled },
];
const all = () => C.buildCatalogue([C.BUILT_IN_ENTRIES, FIXTURES]);

test('the eighteen starting templates are place entries, and nothing in the catalogue is refused', () => {
  assert.deepEqual(C.BUILT_IN_ENTRIES.map((e) => e.id), TEMPLATE_NAMES);
  for (const e of C.BUILT_IN_ENTRIES) {
    assert.equal(e.name, buildTemplate(e.id).name);
    assert.equal(C.checkShape(e), null, e.id); assert.equal(C.checkContent(e), null, e.id);
  }
  const real = C.catalogue();
  assert.deepEqual(real.rejected, []);
  assert.ok(real.entries.length >= 18);
  assert.equal(new Set(real.entries.map((e) => e.id)).size, real.entries.length);
});

test('fixtures of every other type pass the same checks', () => {
  const c = all();
  assert.deepEqual(c.rejected, []);
  assert.equal(c.entries.length, 21);
});

test('hostile entries are left out with a reason, and nothing is thrown', () => {
  const good = FIXTURES[0];
  const place = C.BUILT_IN_ENTRIES[0];
  const bad = [
    null, 7, 'x', [],
    { ...good, id: 'Bad Id' }, { ...good, id: 'n1', name: '' }, { ...good, id: 'n2', name: 'one two three four five' }, { ...good, id: 'n3', type: 'thing' },
    { ...good, id: 'n4', category: 'Beach' }, { ...good, id: 'n5', tags: [] }, { ...good, id: 'n6', tags: ['<img>'] }, { ...good, id: 'n7', about: 'no full stop' },
    { ...good, id: 'n8', about: 'x'.repeat(130) + '.' }, { ...good, id: 'n9', world: () => createWorld('x') }, { ...good, id: 'n10', cast: 'no' },
    { ...good, id: 'n11', cast: () => [] }, { ...good, id: 'n12', cast: () => { throw new Error('boom'); } }, { ...good, id: 'n13', cast: () => [{ id: 'a', kind: 'dragon', position: [0, 0, 0] }] },
    { ...good, id: 'n14', cast: () => [{ id: 'a', kind: 'person', position: [0, 0, 0] }] }, { ...good, id: 'n15', opens: ['film-editor'] },
    { ...place, id: 'n16', world: () => ({}) }, { ...place, id: 'n17', world: () => { const w = createWorld('big'); w.layers.build.items = Array.from({ length: 161 }, (_, i) => ({ id: `r${i}`, kind: 'rock', position: [0, 0, 0] })); return w; } },
    { ...FIXTURES[2], id: 'n18', film: () => ({}) }, { ...FIXTURES[2], id: 'n19', film: () => addItem(createFilm(), 'main', { kind: 'image', asset: 'clip-abc123', name: 'x' }, 0).film },
    good, good, { get id() { throw new Error('trap'); } },
  ];
  const r = C.buildCatalogue([bad]);
  assert.deepEqual(r.entries.map((e) => e.id), ['t_baker']);
  assert.equal(r.rejected.length, bad.length - 1);
  assert.ok(r.rejected.every((x) => typeof x.reason === 'string' && x.reason));
});

test('search looks at name, tags, words and category, forgiving of case and plurals', () => {
  const e = all().entries;
  const ids = (q, f) => C.searchCatalogue(q, f, e).map((x) => x.id);
  assert.ok(ids('LIGHTHOUSE').includes('seaside_town'));
  assert.ok(ids('lighthouses').includes('seaside_town'));
  assert.deepEqual(ids('cities').filter((i) => i === 'city_park'), ['city_park']);
  assert.ok(ids('benches').length > 0);
  assert.deepEqual(ids('baker'), ['t_baker']);
  assert.deepEqual(ids('', { type: 'animal' }), ['t_critter']);
  assert.deepEqual(ids('', { type: 'film' }), ['t_cut']);
  assert.deepEqual(ids('', { category: 'Streets' }), ['street_scene']);
  assert.deepEqual(ids('harbour crane'), ['harbour_dock']);
  assert.deepEqual(ids('zzzz'), []);
  assert.equal(ids('').length, 21);
});

test('categories come in the agreed order with true counts', () => {
  const counts = C.categoryCounts(all().entries);
  assert.equal(counts.reduce((n, c) => n + c.count, 0), 21);
  assert.deepEqual(counts.map((c) => c.name), C.CATEGORY_ORDER.filter((n) => counts.some((c) => c.name === n)));
  assert.ok(counts.every((c) => c.count > 0));
});

test('tool lists: order, one recommended, a plain sentence each', () => {
  const [baker, critter, film] = FIXTURES, place = C.BUILT_IN_ENTRIES[0];
  const routes = (e) => C.toolsFor(e).map((t) => t.route);
  assert.deepEqual(routes(place), ['scene-builder', 'layout-builder', 'view-maker']);
  assert.deepEqual(routes(baker), ['scene-builder', 'view-maker', 'layout-builder']);
  assert.deepEqual(routes(critter), ['scene-builder', 'view-maker', 'layout-builder']);
  assert.deepEqual(routes(film), ['film-editor']);
  assert.deepEqual(routes({ ...place, opens: ['view-maker', 'scene-builder'] }), ['scene-builder', 'view-maker']);
  for (const e of [place, baker, critter, film]) {
    const t = C.toolsFor(e);
    assert.deepEqual(t.map((x) => x.recommended), t.map((_, i) => i === 0));
    for (const x of t) { assert.ok(x.label); assert.match(x.why, /^[A-Z].*\.$/); }
  }
});

test('adding a character or animal is one undo step, keeps every id new and does not stack on what is there', () => {
  const world = buildTemplate('village');
  world.layers.cast.items.push(person('person-1', 5));
  const store = createStore(world);
  const first = C.castOps(store.getWorld(), FIXTURES[0].cast(), { x: 5, z: 0 });
  store.apply(first.ops, { internal: true });
  let now = store.getWorld();
  assert.deepEqual(first.ids, ['person-2', 'person-3']);
  const added = now.layers.cast.items.filter((i) => first.ids.includes(i.id));
  assert.equal(added[0].name, 'Baker'); assert.equal(added[0].look.build, 'heavy'); assert.equal(added[1].face.seed, 4);
  for (const a of added) assert.ok(Math.hypot(a.position[0] - 5, a.position[2]) >= 1.4, 'it stepped aside from the person already there');
  assert.equal(validateWorld(now).length, 0);
  assert.deepEqual(store.historySize(), { undo: 1, redo: 0 });
  store.undo();
  assert.deepEqual(store.getWorld(), world);
  const animal = C.castOps(store.getWorld(), FIXTURES[1].cast(), { x: -3, z: 7 });
  store.apply(animal.ops, { internal: true });
  now = store.getWorld();
  const dog = now.layers.cast.items.find((i) => i.id === animal.ids[0]);
  assert.deepEqual([dog.kind, dog.position, dog.heading, dog.name], ['animal_dog', [-3, 0, 7], 90, 'Dog']);
  assert.equal(C.castOps(now, FIXTURES[1].cast(), { x: 1e9, z: NaN }).ops[0].position[0], 1000);
});

test('View Maker gets the world text under its own key, in the same pattern as Picture Maker', () => {
  assert.equal(C.VIEW_PREFILL_KEY, 'view-maker:prefill');
  assert.equal(PREFILL_KEY, 'picture-maker:prefill');
  for (const e of [C.BUILT_IN_ENTRIES[0], FIXTURES[0], FIXTURES[1]]) {
    const v = JSON.parse(C.viewPrefill(e));
    assert.equal(v.v, 1); assert.equal(v.name, e.name);
    const w = loadWorld(v.world);
    if (e.type !== 'place') assert.equal(C.itemCount(w), e.cast().length);
  }
});

test('drawings and film slots come from the template itself', () => {
  const plan = C.drawing(buildTemplate('farm'), 'plan'), front = C.drawing(C.worldFor(FIXTURES[0]), 'front');
  assert.ok(plan.shapes.length > 10 && plan.bounds.maxX > plan.bounds.minX);
  assert.ok(front.shapes.length > 4 && front.bounds.maxZ > front.bounds.minZ);
  assert.deepEqual(C.drawing(createWorld('none')), { shapes: [], bounds: null });
  assert.deepEqual(C.filmSlots(titled()), ['Your opening words']);
  assert.ok(toJson(titled()));
});

test('the picture list matches the pictures that are really there', () => {
  const dir = new URL('../site/editor/template-thumbs/', import.meta.url);
  const there = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.webp')).map((n) => n.slice(0, -5)).sort() : [];
  assert.deepEqual([...C.THUMB_IDS], there, 'run: node scripts/make-template-thumbs.mjs && npm run build:site');
});

test('the page makes no storage or network calls of its own', () => {
  const text = readFileSync(new URL('../site/editor/page-templates.js', import.meta.url), 'utf8');
  assert.ok(!/localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|WebSocket/.test(text));
});

test('a cast entry arrives in the world with its name, role, look, face, scale and every group member unchanged, as one undo step', () => {
  const look = { height: 1.2, build: 'slim', top: '#ffffff', bottom: 'trousers', bottomColour: '#22304f', head: 'short_hair', headColour: '#17120f', skin: '#dba577', carry: 'backpack' };
  const items = [
    person('a', 0, { name: 'Schoolchild', role: 'schoolchild', look, scale: 0.8, heading: 90 }),
    person('b', 1, { name: 'Teacher', role: 'teacher', face: makeFace({ ...FACE_DEFAULTS, seed: 9 }) }),
    makeCastMember({ id: 'c', kind: 'crowd', position: [3, 0, 0], count: 7, name: 'Class', role: 'pupils' }),
  ];
  const store = createStore(createWorld('t'));
  const { ops, ids } = C.castOps(store.getWorld(), items);
  store.apply(ops, { internal: true });
  const added = store.getWorld().layers.cast.items;
  assert.deepEqual(added.map((m) => m.id), ids);
  const rest = ({ id, position, ...m }) => m;
  assert.deepEqual(added.map(rest), items.map(rest));
  store.undo();
  assert.equal(store.getWorld().layers.cast.items.length, 0);
});

test('a cast list holds cast members only: a plain thing, or a member the cast checks refuse, keeps the entry out', () => {
  assert.equal(C.checkCast([makeCastMember({ id: 'dog', kind: 'animal_dog', position: [0, 0, 0] })]), null);
  assert.match(C.checkCast([{ id: 'bush', kind: 'bush', position: [0, 0, 0] }]), /does not pass the cast checks/);
  assert.match(C.checkCast([{ id: 'a', kind: 'person', position: [0, 0, 0], heading: 0, scale: 99 }]), /scale/);
});

test('every real character and animal, used twice through the app, arrives twice with new ids and nothing changed', () => {
  const entries = C.catalogue().entries.filter((e) => e.type === 'character' || e.type === 'animal');
  assert.ok(entries.length >= 43);
  const rest = ({ id, position, ...m }) => m;
  for (const e of entries) {
    const app = createEditorApp({ adapter: memoryAdapter() });
    const start = app.nlStore().getWorld().layers.cast.items.length;
    const ids = [];
    for (let i = 0; i < 2; i++) {
      const made = C.castOps(app.nlStore().getWorld(), e.cast());
      assert.equal(app.addFromTemplate(made.ops).ok, true, e.id);
      ids.push(...made.ids);
    }
    const added = app.nlStore().getWorld().layers.cast.items.slice(start);
    assert.equal(new Set(added.map((m) => m.id)).size, 2 * e.cast().length, e.id);
    assert.deepEqual(added.map((m) => m.id), ids, e.id);
    assert.deepEqual(added.map(rest), [...e.cast(), ...e.cast()].map(rest), e.id);
    app.undo();
    assert.equal(app.nlStore().getWorld().layers.cast.items.length, start + e.cast().length, `${e.id}: one Use is one undo step`);
  }
});

test('the way in for templates takes nothing but new cast members and their own look and face', () => {
  const app = createEditorApp({ adapter: memoryAdapter() });
  app.addFromTemplate([{ op: 'add_cast', id: 'old', kind: 'person', position: [0, 0, 0] }]);
  const before = JSON.stringify(app.nlStore().getWorld());
  const add = { op: 'add_cast', id: 'new', kind: 'person', position: [2, 0, 0] };
  for (const ops of [null, [], [{ op: 'remove_cast', id: 'old' }], [add, { op: 'set_look', id: 'old', build: 'slim' }], [add, { op: 'set_bible', bible: {} }],
    [add, { op: 'add_item', layer: 'build', id: 'h', kind: 'house' }], [add, { op: 'set_look', id: 'new', build: 'huge' }], [{ ...add, kind: 'bush' }]]) {
    assert.equal(app.addFromTemplate(ops).ok, false, JSON.stringify(ops));
    assert.equal(JSON.stringify(app.nlStore().getWorld()), before);
  }
});
