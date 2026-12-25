import test from 'node:test';
import assert from 'node:assert/strict';
import { ENTRIES } from '../src/templates/animals.mjs';
import { ANIMAL_KINDS, ANIMAL_KIND_NAMES, animalHeight, isAnimalKind } from '../src/kinds-animals.mjs';
import { KINDS, HIDDEN_KINDS, BOUND, SHAPES, buildKind, kindDef } from '../src/kinds.mjs';
import { CAST_KINDS, validateCastMember, makeCastMember, isCastKind } from '../src/cast.mjs';
import { createWorld, validateWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { applyOperations, checkOperation } from '../src/ops.mjs';
import { buildScene, sceneToGlbParts } from '../src/editor/scene.mjs';
import { castList, isPanelItem, addWaypointOps, buildCastPlan, poseAt } from '../src/editor/shoot-panel.mjs';
import { addItemOp, moveOp, turnOp, kindLabel } from '../src/layoutbuilder.mjs';
import { levelManifest } from '../src/levelexport.mjs';
import { sceneToGlb } from '../src/glb.mjs';

const dog = () => ({ id: 'rex', kind: 'animal_dog', label: 'hand_made', name: 'Rex', position: [1, 0, 2], heading: 90, scale: 1 });
const withCast = (items) => { const w = createWorld('t'); w.layers.cast.items = items; return w; };

test('animal shapes are hidden kinds that stand on the ground inside the bounds', () => {
  assert.ok(ANIMAL_KIND_NAMES.length >= 20);
  for (const n of ANIMAL_KIND_NAMES) {
    assert.ok(HIDDEN_KINDS[n] === ANIMAL_KINDS[n] && !KINDS[n] && kindDef(n), n);
    for (const size of [0.5, 1, 2]) {
      const parts = buildKind(n, { size });
      assert.deepEqual(parts, buildKind(n, { size }));
      for (const p of parts) {
        assert.ok(SHAPES.includes(p.shape) && /^#[0-9a-f]{6}$/i.test(p.colour), n);
        assert.ok(p.size.every((v) => Number.isFinite(v) && v > 0), `${n} size`);
        assert.ok(p.offset[1] - p.size[1] / 2 >= BOUND.yMin - 1e-6 && p.offset[1] + p.size[1] / 2 <= BOUND.yMax, `${n} below the ground: ${JSON.stringify(p)}`);
        assert.ok(Math.abs(p.offset[0]) + p.size[0] / 2 <= BOUND.x && Math.abs(p.offset[2]) + p.size[2] / 2 <= BOUND.z, n);
      }
      assert.ok(Math.min(...parts.map((p) => p.offset[1] - p.size[1] / 2)) <= 0.2 * size, `${n} floats above the ground`);
    }
  }
});

test('real-world heights: each animal is within its range, next to a 1.7 m person', () => {
  const range = { dog: [0.6, 1], cat: [0.35, 0.6], horse: [2, 2.6], cow: [1.5, 2], sheep: [0.9, 1.3], pig: [0.8, 1.1], chicken: [0.4, 0.7], duck: [0.35, 0.65], bird: [0.2, 0.45], deer: [1.6, 2.4], bear: [1.3, 1.8], elephant: [3, 3.5], lion: [1.2, 1.7], monkey: [0.8, 1.2], fish: [0.2, 0.45], shark: [1.2, 1.7], dolphin: [0.8, 1.2], crocodile: [0.4, 0.75], snake: [0.3, 0.45], rabbit: [0.45, 0.65] };
  assert.equal(Object.keys(range).length, ANIMAL_KIND_NAMES.length);
  for (const [k, [lo, hi]] of Object.entries(range)) { const h = animalHeight(`animal_${k}`); assert.ok(h >= lo && h <= hi, `${k}: ${h}`); }
});

test('at least sixteen animal entries with the exact catalogue shape; every one builds a valid cast', () => {
  assert.ok(ENTRIES.length >= 16);
  assert.equal(new Set(ENTRIES.map((e) => e.id)).size, ENTRIES.length);
  for (const e of ENTRIES) {
    assert.deepEqual(Object.keys(e), ['id', 'name', 'type', 'category', 'tags', 'about', 'cast'], e.id);
    assert.match(e.id, /^animal_[a-z0-9_]+$/);
    assert.equal(e.type, 'animal'); assert.equal(e.category, 'Animals');
    const words = e.name.split(' ').length; assert.ok(words >= 2 && words <= 4, `${e.id}: ${e.name}`);
    assert.ok(e.tags.length >= 1 && e.tags.length <= 6, e.id);
    assert.ok(e.about.length <= 120 && e.about.endsWith('.'), e.id);
    const a = e.cast(); assert.deepEqual(a, e.cast(), e.id);
    for (const m of a) { assert.ok(isAnimalKind(m.kind), e.id); assert.equal(validateCastMember(m), null, `${e.id}/${m.id}`); }
    assert.deepEqual(validateWorld(withCast(a)), [], e.id);
  }
  for (const k of ANIMAL_KIND_NAMES) assert.ok(ENTRIES.some((e) => e.cast().some((m) => m.kind === k)), `${k} has an entry`);
});

test('the cast checks: an animal is checked like any cast member, and people, vehicles and crowds are as before', () => {
  assert.deepEqual(CAST_KINDS, ['person', 'vehicle', 'crowd']);
  assert.equal(validateCastMember(dog()), null);
  assert.match(validateCastMember({ ...dog(), heading: 400 }), /heading/);
  assert.match(validateCastMember({ ...dog(), scale: 99 }), /scale/);
  assert.match(validateCastMember({ ...dog(), count: 3 }), /count is only for crowd/);
  assert.match(validateCastMember({ ...dog(), look: { build: 'slim' } }), /look is only for person/);
  assert.match(validateCastMember({ ...dog(), face: {} }), /face is only for person/);
  assert.match(validateCastMember({ ...dog(), kind: 'animal_unicorn' }), /kind must be one of person, vehicle, crowd/);
  for (const k of ['house', 'tree', 'dragon']) assert.equal(isCastKind(k), false);
  assert.equal(validateCastMember(makeCastMember({ id: 'p', kind: 'person', position: [0, 0, 0] })), null);
  assert.equal(validateCastMember(makeCastMember({ id: 'v', kind: 'vehicle', position: [0, 0, 0] })), null);
  assert.equal(validateCastMember(makeCastMember({ id: 'c', kind: 'crowd', count: 4, position: [0, 0, 0] })), null);
  assert.match(validateWorld(withCast([{ ...dog(), heading: -1 }])).join(), /heading/);
});

test('add_cast, set_cast and remove_cast work on an animal; add_item cannot slip a bare one into the cast', () => {
  const { label, ...fields } = dog();
  let w = applyOperations(createWorld('t'), [{ op: 'add_cast', ...fields }]);
  w = applyOperations(w, [{ op: 'set_cast', id: 'rex', heading: 180 }]);
  assert.equal(w.layers.cast.items[0].heading, 180);
  assert.deepEqual(loadWorld(saveWorld(w)).layers.cast.items, w.layers.cast.items);
  assert.equal(applyOperations(w, [{ op: 'remove_cast', id: 'rex' }]).layers.cast.items.length, 0);
  assert.match(checkOperation({ op: 'add_item', layer: 'cast', id: 'x', kind: 'animal_dog', position: [0, 0, 0] }), /add_cast/);
  assert.equal(checkOperation({ op: 'add_item', layer: 'build', id: 'x', kind: 'animal_dog', position: [0, 0, 0] }), null);
});

test('an animal can be given a walking path like a person', () => {
  let w = withCast([dog()]);
  assert.equal(isPanelItem('cast', dog()), true);
  w = applyOperations(w, addWaypointOps(w, 'rex', [0, 0]));
  w = applyOperations(w, addWaypointOps(w, 'rex', [0, 10]));
  const plan = buildCastPlan(w);
  assert.equal(plan[0].height, animalHeight('animal_dog'));
  assert.ok(poseAt(plan[0], 3).position[2] > 3);
  assert.equal(castList(w).length, 1);
  assert.equal(applyOperations(w, [{ op: 'remove_cast', id: 'rex' }]).layers.events.items.length, 0, 'the path goes with the animal');
});

test('the scene turns an animal by its heading and sizes it by its scale; GLB and the level file carry it', async () => {
  const plain = buildScene(withCast([{ ...dog(), position: [0, 0, 0], heading: 0 }])).meshes;
  const turned = buildScene(withCast([{ ...dog(), position: [0, 0, 0], heading: 90, scale: 2 }])).meshes;
  assert.equal(plain.length, buildKind('animal_dog').length);
  plain.forEach((m, i) => {
    assert.ok(Math.abs(turned[i].position[0] - 2 * m.position[2]) < 1e-5 && Math.abs(turned[i].position[2] + 2 * m.position[0]) < 1e-5, 'turned a quarter and doubled');
    assert.ok(Math.abs(turned[i].size[1] - 2 * m.size[1]) < 1e-5);
    assert.equal(turned[i].rotation[1], 90);
  });
  const glb = await sceneToGlb(sceneToGlbParts(buildScene(withCast([dog()]))));
  assert.ok(glb.byteLength > 1000);
  const level = levelManifest(withCast([dog()]));
  assert.equal(level.ok, true);
  assert.deepEqual(level.manifest.spawns.map((s) => s.kind), ['animal_dog']);
});

test('Layout Builder adds an animal to the cast and moves and turns it as one', () => {
  const op = addItemOp(createWorld('t'), 'animal_elephant', 1, 2);
  assert.equal(op.op, 'add_cast'); assert.equal(op.name, 'Elephant'); assert.equal(kindLabel('animal_dog'), 'Dog');
  const w = applyOperations(createWorld('t'), [op]);
  assert.deepEqual(validateWorld(w), []);
  const item = { layer: 'cast', id: op.id, kind: 'animal_elephant' };
  assert.equal(moveOp(item, 1, 0, 1).op, 'set_cast');
  assert.equal(turnOp(item, 45).heading, 45);
});
