import test from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, KIND_NAMES, BOUND, SHAPES, buildKind, clampParams, ALIASES, kindDef } from '../src/kinds.mjs';
import { TEMPLATE_NAMES, buildTemplate, templateText } from '../src/templates.mjs';
import { loadWorld, validateWorld } from '../src/world.mjs';

const finite = (a) => a.every(Number.isFinite);
function checkParts(name, parts, label) {
  assert.ok(Array.isArray(parts) && parts.length > 0, `${name} ${label}: no parts`);
  for (const p of parts) {
    assert.ok(SHAPES.includes(p.shape), `${name} ${label}: shape ${p.shape}`);
    assert.ok(p.size.length === 3 && finite(p.size) && p.size.every((v) => v >= 0), `${name} ${label}: bad size ${p.size}`);
    assert.ok(p.offset.length === 3 && finite(p.offset), `${name} ${label}: bad offset`);
    assert.match(p.colour, /^#[0-9a-f]{6}$/i);
    const e = 1e-9;
    assert.ok(Math.abs(p.offset[0]) + p.size[0] / 2 <= BOUND.x + e, `${name} ${label}: x out of bound`);
    assert.ok(Math.abs(p.offset[2]) + p.size[2] / 2 <= BOUND.z + e, `${name} ${label}: z out of bound`);
    assert.ok(p.offset[1] - p.size[1] / 2 >= BOUND.yMin - e, `${name} ${label}: below ground`);
    assert.ok(p.offset[1] + p.size[1] / 2 <= BOUND.yMax + e, `${name} ${label}: above max height`);
  }
}

test('at least 30 kinds, including the names already used in the repo', () => {
  assert.ok(KIND_NAMES.length >= 30, `only ${KIND_NAMES.length}`);
  assert.ok(KIND_NAMES.includes('tree'));
  assert.equal(ALIASES.building, 'house');
  for (const k of Object.values(KINDS)) for (const s of k.params) assert.ok(s.min <= s.default && s.default <= s.max, `${k.name}.${s.name} range`);
});
for (const name of KIND_NAMES) {
  test(`kind ${name}: defaults, min, max and junk params are finite and in bounds`, () => {
    const k = KINDS[name];
    checkParts(name, buildKind(name), 'defaults');
    checkParts(name, buildKind(name, Object.fromEntries(k.params.map((s) => [s.name, s.min]))), 'min');
    checkParts(name, buildKind(name, Object.fromEntries(k.params.map((s) => [s.name, s.max]))), 'max');
    checkParts(name, buildKind(name, Object.fromEntries(k.params.map((s) => [s.name, 1e9]))), 'huge');
    checkParts(name, buildKind(name, Object.fromEntries(k.params.map((s) => [s.name, -1e9]))), 'negative');
    checkParts(name, buildKind(name, Object.fromEntries(k.params.map((s) => [s.name, NaN]))), 'NaN');
    checkParts(name, buildKind(name, Object.fromEntries(k.params.map((s) => [s.name, 'abc']))), 'string');
    checkParts(name, buildKind(name, null), 'null');
  });
  test(`kind ${name} is pure (same params, same parts)`, () => {
    assert.deepEqual(buildKind(name), buildKind(name));
  });
}
test('params clamp to documented ranges; unknown kind throws', () => {
  assert.equal(clampParams('tree', { height: 1e6 }).height, KINDS.tree.params[0].max);
  assert.equal(clampParams('tree', { height: -5 }).height, KINDS.tree.params[0].min);
  assert.throws(() => buildKind('nonexistent'));
  assert.ok(buildKind('building').length > 0);
});
test('exactly 18 templates, each validates, round-trips, has unique ids and only known kinds', () => {
  assert.equal(TEMPLATE_NAMES.length, 18);
  for (const n of TEMPLATE_NAMES) {
    const w = buildTemplate(n);
    assert.deepEqual(validateWorld(w), []);
    assert.deepEqual(loadWorld(templateText(n)), w);
    const ids = ['ground', 'build', 'cast'].flatMap((l) => w.layers[l].items.map((i) => i.id));
    assert.equal(new Set(ids).size, ids.length, `${n}: ids not unique across layers`);
    assert.ok(ids.length >= 3, `${n}: too few items`);
    for (const l of Object.values(w.layers)) for (const it of l.items) {
      if (it.kind === 'heightgrid') continue;   // updated: why: the castle's hill is real ground, which validateWorld above checks
      assert.ok(kindDef(it.kind), `${n}: unknown kind ${it.kind}`);
      assert.ok(finite(it.position));
      checkParts(`${n}/${it.id}`, buildKind(it.kind, it.params), 'template item');
    }
  }
});
