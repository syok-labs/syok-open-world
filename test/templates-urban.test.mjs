import test from 'node:test';
import assert from 'node:assert/strict';
import { ENTRIES } from '../src/templates/urban.mjs';
import { validateWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { validateCastMember } from '../src/cast.mjs';
import { KINDS, HIDDEN_KINDS, kindDef, buildKind, clampParams, BOUND, SHAPES } from '../src/kinds.mjs';
import { URBAN_KINDS, URBAN_KIND_NAMES, URBAN_SOLID, URBAN_PASSABLE, GROUND_TONES } from '../src/kinds-urban.mjs';
import { SOLID_KINDS } from '../src/shotchecks.mjs';
import { TEMPLATE_NAMES, buildTemplate } from '../src/templates.mjs';
import { buildScene, sceneToGlbParts } from '../src/editor/scene.mjs';
import { sceneToGlb } from '../src/glb.mjs';
import { levelManifest } from '../src/levelexport.mjs';
import { worldToFragment } from '../src/share.mjs';
import { applyOperations } from '../src/ops.mjs';
import { buildPrompt } from '../src/words.mjs';
import { createWorld } from '../src/world.mjs';

const CATEGORIES = ['Streets', 'Buildings', 'City', 'Towns and villages', 'Industrial', 'Transport', 'Events'];
const items = (w) => ['ground', 'build', 'cast'].flatMap((l) => w.layers[l].items);

test('at least 26 urban templates, at least 3 in each category, unique ids and names, none repeats an older template', () => {
  assert.ok(Object.isFrozen(ENTRIES));
  assert.ok(ENTRIES.length >= 26);
  assert.equal(new Set(ENTRIES.map((e) => e.id)).size, ENTRIES.length);
  assert.equal(new Set(ENTRIES.map((e) => e.name)).size, ENTRIES.length);
  for (const c of CATEGORIES) assert.ok(ENTRIES.filter((e) => e.category === c).length >= 3, c);
  const oldIds = new Set(TEMPLATE_NAMES), oldNames = new Set(TEMPLATE_NAMES.map((n) => buildTemplate(n).name.toLowerCase()));
  for (const e of ENTRIES) assert.ok(!oldIds.has(e.id) && !oldNames.has(e.name.toLowerCase()), e.id);
});

test('every entry has the exact catalogue shape', () => {
  for (const e of ENTRIES) {
    assert.deepEqual(Object.keys(e), ['id', 'name', 'type', 'category', 'tags', 'about', 'world'], e.id);
    assert.match(e.id, /^[a-z0-9_]+$/);
    const words = e.name.split(' ').length; assert.ok(words >= 1 && words <= 4, e.id);
    assert.equal(e.type, 'place');
    assert.ok(CATEGORIES.includes(e.category), e.id);
    assert.ok(e.tags.length >= 1 && e.tags.length <= 6 && e.tags.every((t) => /^[a-z]+$/.test(t)), e.id);
    assert.ok(e.about.length <= 120 && e.about.endsWith('.'), e.id);
    assert.equal(typeof e.world, 'function');
  }
});

for (const e of ENTRIES) {
  test(`template ${e.id}: valid world, same every time, within the limits, known kinds`, () => {
    const w = e.world();
    assert.deepEqual(validateWorld(w), []);
    assert.equal(JSON.stringify(w), JSON.stringify(e.world()));
    assert.deepEqual(loadWorld(saveWorld(w)), w);
    assert.ok(items(w).length <= 160, `${items(w).length} items`);
    for (const l of ['ground', 'build']) for (const it of w.layers[l].items) {
      assert.ok(kindDef(it.kind), it.kind);
      if (it.params) assert.deepEqual(it.params, Object.fromEntries(Object.keys(it.params).map((k) => [k, clampParams(it.kind, it.params)[k]])), `${e.id}/${it.id}: a size outside what the kind allows`);
      // the whole object stays near the centre and on or above the ground
      const a = ((it.rotationY ?? 0) * Math.PI) / 180;
      for (const p of buildKind(it.kind, it.params)) {
        const x = it.position[0] + p.offset[0] * Math.cos(a) + p.offset[2] * Math.sin(a), z = it.position[2] - p.offset[0] * Math.sin(a) + p.offset[2] * Math.cos(a);
        assert.ok(Math.abs(x) <= BOUND.x && Math.abs(z) <= BOUND.z, `${e.id}/${it.id} at ${x},${z}`);
        assert.ok(it.position[1] + p.offset[1] - p.size[1] / 2 >= -1e-9, `${e.id}/${it.id} below the ground`);
      }
    }
    assert.ok(w.layers.cast.items.length >= 1, 'a few people');
    for (const c of w.layers.cast.items) assert.equal(validateCastMember(c), null, c.id);
    assert.ok(w.sky);
  });
}

test('every template makes a share link, a scene, a GLB and a game level', () => {
  for (const e of ENTRIES) {
    const w = e.world();
    assert.ok(worldToFragment(w).startsWith('#world='), e.id);
    const scene = buildScene(w);
    assert.ok(scene.meshes.length > 50, e.id);
    assert.ok(sceneToGlb(sceneToGlbParts(scene)).length > 1000, e.id);
    assert.ok(levelManifest(w), e.id);
  }
});

test('the urban kinds are hidden, registered under their own definitions, and every one is used', () => {
  assert.ok(URBAN_KIND_NAMES.length > 0);
  const used = new Set(ENTRIES.flatMap((e) => items(e.world()).map((i) => i.kind)));
  for (const n of URBAN_KIND_NAMES) {
    assert.ok(HIDDEN_KINDS[n] && !KINDS[n], n);
    assert.equal(HIDDEN_KINDS[n].build, URBAN_KINDS[n].build, `${n}: another kind took the same name`);
    assert.ok(used.has(n), n);
  }
});

test('every urban kind: every min/max mix gives sound parts above the ground and inside the kinds bound, pure', () => {
  for (const name of URBAN_KIND_NAMES) {
    const k = kindDef(name);
    for (let m = 0; m <= 1 << k.params.length; m++) {
      const values = m === 1 << k.params.length ? undefined : Object.fromEntries(k.params.map((s, i) => [s.name, m & (1 << i) ? s.max : s.min]));
      const parts = buildKind(name, values);
      assert.ok(parts.length > 0, name);
      assert.deepEqual(parts, buildKind(name, values));
      for (const p of parts) {
        assert.ok(SHAPES.includes(p.shape) && /^#[0-9a-f]{6}$/i.test(p.colour) && p.size.every((n) => Number.isFinite(n) && n >= 0) && p.offset.every(Number.isFinite), `${name} ${m}`);
        assert.ok(Math.abs(p.offset[0]) + p.size[0] / 2 <= BOUND.x && Math.abs(p.offset[2]) + p.size[2] / 2 <= BOUND.z && p.offset[1] - p.size[1] / 2 >= -1e-9 && p.offset[1] + p.size[1] / 2 <= BOUND.yMax, `${name} ${m} bound`);
      }
    }
  }
  assert.equal(GROUND_TONES.length, kindDef('city_ground').params.find((p) => p.name === 'tone').max + 1);
});

test('urban kinds: solid or passable in shot checks, addable by operation, not in the words prompt', () => {
  assert.deepEqual([...URBAN_SOLID, ...URBAN_PASSABLE].sort(), [...URBAN_KIND_NAMES].sort());
  for (const n of URBAN_KIND_NAMES) assert.equal(SOLID_KINDS.includes(n), URBAN_SOLID.includes(n), n);
  const out = applyOperations(createWorld('w'), URBAN_KIND_NAMES.map((k, i) => ({ op: 'add_item', layer: 'build', id: `${k}-1`, kind: k, position: [i * 3, 0, 0] })), { strictKinds: true });
  assert.equal(out.layers.build.items.length, URBAN_KIND_NAMES.length);
  const sys = buildPrompt('x', createWorld('w'))[0].content;
  for (const n of URBAN_KIND_NAMES) assert.ok(!sys.includes(n), n);
});
