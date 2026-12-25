import test from 'node:test';
import assert from 'node:assert/strict';
import { ENTRIES } from '../src/templates/people.mjs';
import { validateCastMember } from '../src/cast.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { buildScene } from '../src/editor/scene.mjs';
import { castList } from '../src/editor/shoot-panel.mjs';

test('at least sixteen characters, each with the exact catalogue shape', () => {
  assert.ok(ENTRIES.length >= 16);
  assert.ok(Object.isFrozen(ENTRIES));
  assert.equal(new Set(ENTRIES.map((e) => e.id)).size, ENTRIES.length);
  for (const e of ENTRIES) {
    assert.deepEqual(Object.keys(e), ['id', 'name', 'type', 'category', 'tags', 'about', 'cast'], e.id);
    assert.match(e.id, /^person_[a-z0-9_]+$/);
    assert.equal(e.type, 'character'); assert.equal(e.category, 'Characters');
    const words = e.name.split(' ').length; assert.ok(words >= 2 && words <= 4, `${e.id}: ${e.name}`);
    assert.ok(e.tags.length >= 1 && e.tags.length <= 6 && e.tags.every((t) => t === t.toLowerCase()), e.id);
    assert.ok(e.about.length <= 120 && e.about.endsWith('.'), e.id);
  }
});

test('every character builds the same twice, is a valid person, and joins a world', () => {
  for (const e of ENTRIES) {
    const a = e.cast(), b = e.cast();
    assert.deepEqual(a, b, e.id); assert.notEqual(a[0], b[0]); assert.notEqual(a[0].look, b[0].look);
    for (const m of a) { assert.equal(m.kind, 'person'); assert.equal(validateCastMember(m), null, `${e.id}/${m.id}`); assert.ok(m.role && m.name && m.look, e.id); }
    const w = createWorld('t'); w.layers.cast.items = a;
    assert.deepEqual(validateWorld(w), [], e.id);
    assert.equal(castList(w).length, a.length);
    assert.ok(buildScene(w).meshes.length >= 10 * a.length, e.id);
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) assert.ok(Math.hypot(a[i].position[0] - a[j].position[0], a[i].position[2] - a[j].position[2]) >= 0.5, `${e.id}: two people in one spot`);
  }
});

test('the groups have the number of people their names say', () => {
  const count = (id) => ENTRIES.find((e) => e.id === id).cast().length;
  assert.equal(count('person_family_of_four'), 4);
  assert.equal(count('person_football_team'), 5);
  assert.equal(count('person_wedding_couple'), 2);
});
