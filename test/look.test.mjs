// Looks of cast people: every person differs, saved worlds open unchanged, the set_look operation, the figure, the scene and the GLB.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILDS, BOTTOMS, HEADS, CARRIES, LOOK_FIELDS, TOP_COLOURS, LIMBS, MIN_DIFFERENCE, FIGURE_HEIGHT, validateLook, lookFromId, lookDifference, castLooks, figureParts, limbPivots } from '../src/look.mjs';
import { validateCastMember } from '../src/cast.mjs';
import { applyOperations, checkOperation, OP_NAMES } from '../src/ops.mjs';
import { createWorld, saveWorld, loadWorld, validateWorld } from '../src/world.mjs';
import { buildScene, sceneToGlbParts } from '../src/editor/scene.mjs';
import { buildCastPlan } from '../src/editor/shoot-panel.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { memoryAdapter } from '../src/storage.mjs';

const INTERNAL = { internal: true };
const people = (ids) => ids.map((id, i) => ({ id, kind: 'person', label: 'hand_made', position: [i, 0, 0], heading: 0, scale: 1 }));
const worldOf = (ids) => { const w = createWorld('w'); w.layers.cast.items = people(ids); return w; };
const seq = (stem, n) => Array.from({ length: n }, (_, i) => `${stem}-${i + 1}`);
const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const apart = (a, b) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]));

test('any two people of a world are visibly different: many id styles, 12 and 60 people', () => {
  for (const ids of [seq('person', 12), seq('face', 12), seq('crowd', 60), seq('person', 60), ['ana', 'ben', 'cho', 'dev', 'eli', 'fay', 'gus', 'han', 'ivy', 'jon', 'kai', 'leo']]) {
    const looks = [...castLooks(people(ids)).values()];
    assert.equal(looks.length, ids.length);
    for (let i = 0; i < looks.length; i++) for (let j = 0; j < i; j++) {
      const a = looks[i], b = looks[j];
      assert.ok(lookDifference(a, b) >= MIN_DIFFERENCE, `${ids[i]} and ${ids[j]}: ${JSON.stringify(a)} ${JSON.stringify(b)}`);
      // the same rule counted here from scratch: a clearly different shirt, or at least four other differences
      const others = ['head', 'bottom', 'bottomColour', 'build', 'skin'].filter((k) => a[k] !== b[k]).length + (Math.abs(a.height - b.height) >= 0.1);
      assert.ok(apart(a.top, b.top) > 60 ? others >= 2 : others >= 4);
    }
    for (const l of looks) { assert.equal(validateLook(l), null); assert.deepEqual(Object.keys(l).sort(), [...LOOK_FIELDS].sort()); }
  }
  for (let i = 0; i < TOP_COLOURS.length; i++) for (let j = 0; j < i; j++) assert.ok(apart(TOP_COLOURS[i], TOP_COLOURS[j]) > 60, `${TOP_COLOURS[i]} ${TOP_COLOURS[j]}`);
});
test('looks are deterministic; adding people later or dressing one person never changes anybody else', () => {
  const ids = seq('person', 30), all = castLooks(people(ids)), few = castLooks(people(ids.slice(0, 9)));
  for (const [id, l] of few) assert.deepEqual(all.get(id), l);
  assert.deepEqual(castLooks(people(ids)), all);
  const dressed = people(ids); dressed[0].look = { ...all.get('person-2') }; // a uniform: person 1 dressed exactly like person 2
  const after = castLooks(dressed);
  assert.deepEqual(after.get('person-1'), all.get('person-2'));
  for (const id of ids.slice(1)) assert.deepEqual(after.get(id), all.get(id));
  assert.equal(lookFromId('a').carry, 'none'); // a carried item is never guessed
});
test('a world saved before looks opens unchanged: nothing is written into it by drawing or saving', () => {
  const w = worldOf(seq('person', 9)), text = saveWorld(w), loaded = loadWorld(text);
  buildScene(loaded); buildCastPlan(loaded);
  assert.equal(saveWorld(loaded), text); assert.ok(!text.includes('look'));
});
test('validation: every bad field has its own message, a file with a bad look is refused on load, only people have looks', () => {
  assert.equal(validateLook({}), null);
  assert.equal(validateLook({ height: 0.5, build: 'heavy', top: '#AABBCC', bottom: 'sarong', bottomColour: '#000000', head: 'cap', headColour: '#ffffff', skin: '#c68e6e', carry: 'guitar_case' }), null);
  for (const [bad, re] of [[null, /object/], [[], /object/], [{ shoes: 1 }, /unknown look field "shoes"/], [{ height: 0.4 }, /height/], [{ height: 2.6 }, /height/], [{ height: NaN }, /height/], [{ height: '1.7' }, /height/], [{ height: null }, /height/],
    [{ build: 'x' }, /build/], [{ bottom: 'x' }, /bottom/], [{ head: 'x' }, /head/], [{ carry: 'x' }, /carry/], [{ top: 'red' }, /top/], [{ top: '#fff' }, /top/], [{ bottomColour: 1 }, /bottomColour/], [{ headColour: '' }, /headColour/], [{ skin: '#12345g' }, /skin/]]) assert.match(validateLook(bad), re);
  const w = worldOf(['a']); w.layers.cast.items[0].look = { build: 'giant' };
  assert.match(validateWorld(w).join(), /build must be one of/); assert.throws(() => loadWorld(JSON.stringify(w)), /build must be one of/);
  assert.match(validateCastMember({ ...people(['v'])[0], kind: 'vehicle', look: {} }), /only for person/);
});
test('set_look: checked, merges, clear goes back to automatic, internal (the words feature never offers it)', () => {
  const ok = (o) => checkOperation({ op: 'set_look', ...o }, INTERNAL);
  assert.match(ok({}), /needs id/); assert.match(ok({ id: 'a' }), /at least one/); assert.match(ok({ id: 'a', shoes: 1 }), /unknown field "shoes"/);
  assert.match(ok({ id: 'a', build: 'x' }), /build/); assert.match(ok({ id: 'a', clear: 1 }), /clear must be true/); assert.match(ok({ id: 'a', clear: true, build: 'slim' }), /no other look field/);
  assert.equal(ok({ id: 'a', build: 'slim' }), null); assert.equal(ok({ id: 'a', clear: true }), null);
  assert.match(checkOperation({ op: 'set_look', id: 'a', build: 'slim' }), /unknown operation/); assert.ok(!OP_NAMES.includes('set_look'));
  const w = worldOf(['a']), one = applyOperations(w, [{ op: 'set_look', id: 'a', build: 'slim' }], INTERNAL), two = applyOperations(one, [{ op: 'set_look', id: 'a', top: '#123456' }], INTERNAL);
  assert.deepEqual(two.layers.cast.items[0].look, { build: 'slim', top: '#123456' }); assert.equal('look' in w.layers.cast.items[0], false);
  assert.deepEqual(applyOperations(two, [{ op: 'set_look', id: 'a', clear: true }], INTERNAL), w);
  assert.throws(() => applyOperations(w, [{ op: 'set_look', id: 'nobody', build: 'slim' }], INTERNAL), /no cast member/);
  const v = worldOf(['car']); v.layers.cast.items[0].kind = 'vehicle';
  assert.throws(() => applyOperations(v, [{ op: 'set_look', id: 'car', build: 'slim' }], INTERNAL), /only a person can have a look/);
});
test('app.setLook: one Undo step each, a bad value changes nothing', () => {
  const app = createEditorApp({ adapter: memoryAdapter() });
  app.nlStore().apply([{ op: 'add_cast', id: 'a', kind: 'person', position: [0, 0, 0] }]);
  const look = () => app.nlStore().getWorld().layers.cast.items[0].look;
  assert.equal(app.setLook('a', 'head', 'cap').ok, true); assert.deepEqual(look(), { head: 'cap' });
  assert.equal(app.setLook('a', 'height', 9).ok, false); assert.deepEqual(look(), { head: 'cap' });
  app.undo(); assert.equal(look(), undefined); app.redo(); assert.deepEqual(look(), { head: 'cap' });
  assert.equal(app.setLook('a', 'clear').ok, true); assert.equal(look(), undefined);
});
test('figure: head, torso, two arms, two legs for every choice; feet on the ground; top of the head at the set height', () => {
  const base = lookFromId('a');
  for (const build of BUILDS) for (const bottom of BOTTOMS) for (const head of HEADS) for (const carry of CARRIES) {
    const look = { ...base, build, bottom, head, carry }, parts = figureParts(look), names = new Set(parts.map((p) => p.part));
    assert.equal(names.size, parts.length, 'part names are unique');
    for (const n of ['torso', 'head', 'armL-sleeve', 'armR-sleeve', 'legL', 'legR']) assert.ok(names.has(n), n);
    for (const l of LIMBS) assert.ok(parts.some((p) => p.limb === l) && limbPivots(look)[l]);
    assert.equal(parts[0].part, 'torso');
    assert.ok(Math.abs(Math.min(...parts.map((p) => p.offset[1] - p.size[1] / 2))) < 1e-9, 'feet at 0');
    const h = parts.find((p) => p.part === 'head'); assert.ok(Math.abs(h.offset[1] + h.size[1] / 2 - FIGURE_HEIGHT) < 1e-9);
    assert.equal(parts.some((p) => /pack|case/.test(p.part)), carry !== 'none');
  }
  assert.ok(!figureParts(base, { realHead: true }).some((p) => ['head', 'hair', 'nose', 'cap', 'scarf'].includes(p.part)));
});
test('scene and GLB: the figure is exported at the set height, on the ground, turned with the person, in its colours', async () => {
  let w = worldOf(['a']); w.layers.cast.items[0] = { ...w.layers.cast.items[0], position: [5, 2, 7], heading: 90 };
  w = applyOperations(w, [{ op: 'set_look', id: 'a', height: 1.87, top: '#123456', head: 'bald', bottom: 'trousers' }], INTERNAL);
  const ms = buildScene(w).meshes, low = Math.min(...ms.map((m) => m.position[1] - m.size[1] / 2));
  assert.ok(Math.abs(low - 2) < 1e-5); assert.ok(Math.abs(Math.max(...ms.map((m) => m.position[1] + m.size[1] / 2)) - 3.87) < 1e-5);
  assert.equal(ms[0].colour, '#123456'); assert.equal(sceneToGlbParts(buildScene(w)).length, ms.length);
  const nose = ms.reduce((a, b) => (b.position[0] > a.position[0] && b.position[1] > 3.5 ? b : a)); assert.ok(nose.position[0] > 5.1 && Math.abs(nose.position[2] - 7) < 1e-5, 'faces +x at heading 90');
  const app = createEditorApp({ adapter: memoryAdapter() }); app.nlStore().apply(seq('p', 12).map((id, i) => ({ op: 'add_cast', id, kind: 'person', position: [i, 0, 0] })));
  const r = app.exportGlb(); assert.equal(r.ok, true, r.message);
  const { default: validator } = await import('gltf-validator'), rep = await validator.validateBytes(r.bytes);
  assert.equal(rep.issues.numErrors, 0); assert.equal(rep.issues.numWarnings, 0);
});
test('a person with a face: hands match the head, height scales body and head together, and without a set height the size is what it was', () => {
  let w = worldOf(['a']); w = applyOperations(w, [{ op: 'set_face', id: 'a', seed: 3, skin: '#aa8866' }]);
  const plan = () => buildCastPlan(w)[0], head = () => buildScene(w).meshes[1];
  assert.equal(plan().look.skin, '#aa8866'); assert.equal(plan().look.height, FIGURE_HEIGHT); assert.deepEqual(head().scale, [1, 1, 1]);
  w = applyOperations(w, [{ op: 'set_look', id: 'a', height: FIGURE_HEIGHT * 1.1 }], INTERNAL);
  assert.ok(Math.abs(head().scale[0] - 1.1) < 1e-9); assert.ok(Math.abs(plan().look.height - 1.87) < 1e-9);
});
