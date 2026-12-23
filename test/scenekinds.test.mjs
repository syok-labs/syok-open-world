import test from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, HIDDEN_KINDS, EXTRA_KIND_NAMES, kindDef, buildKind, clampParams, BOUND } from '../src/kinds.mjs';
import { FURNITURE_KINDS } from '../src/interiors.mjs';
import { TEMPLATE_NAMES, buildTemplate } from '../src/templates.mjs';
import { applyOperations, checkOperation } from '../src/ops.mjs';
import { buildPrompt, kindLines } from '../src/words.mjs';
import { createWorld } from '../src/world.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { memoryAdapter } from '../src/storage.mjs';

const NEW_TEMPLATES = ['street_scene', 'village_square', 'warehouse_yard', 'city_park'];
const sweeps = [['defaults', null], ['min', (s) => s.min], ['max', (s) => s.max], ['huge', () => 1e9], ['negative', () => -1e9], ['NaN', () => NaN], ['string', () => 'abc']];

test('ten new object kinds exist, are hidden (not in KINDS), and do not clash with furniture', () => {
  assert.equal(EXTRA_KIND_NAMES.length, 10);
  for (const n of EXTRA_KIND_NAMES) { assert.ok(HIDDEN_KINDS[n] && !KINDS[n], n); assert.ok(kindDef(n)); assert.ok(!FURNITURE_KINDS.includes(n), n); }
});
for (const name of EXTRA_KIND_NAMES) {
  test(`new kind ${name}: every sweep gives finite parts above the floor and inside the kinds bound; pure; params clamp`, () => {
    const k = kindDef(name);
    for (const [label, v] of sweeps) {
      const parts = buildKind(name, v ? Object.fromEntries(k.params.map((s) => [s.name, v(s)])) : undefined);
      assert.ok(parts.length > 0);
      for (const p of parts) {
        assert.ok(p.size.every((n) => Number.isFinite(n) && n >= 0) && p.offset.every(Number.isFinite) && /^#[0-9a-f]{6}$/i.test(p.colour), `${name} ${label}`);
        assert.ok(Math.abs(p.offset[0]) + p.size[0] / 2 <= BOUND.x && Math.abs(p.offset[2]) + p.size[2] / 2 <= BOUND.z && p.offset[1] - p.size[1] / 2 >= -1e-9 && p.offset[1] + p.size[1] / 2 <= BOUND.yMax, `${name} ${label} bound`);
      }
    }
    // every min/max mix of the params (the worst cases for a size that depends on two params)
    for (let m = 0; m < 1 << k.params.length; m++) {
      const parts = buildKind(name, Object.fromEntries(k.params.map((s, i) => [s.name, m & (1 << i) ? s.max : s.min])));
      for (const p of parts) assert.ok(p.size.every((n) => n >= 0) && p.offset[1] - p.size[1] / 2 >= -1e-9, `${name} mix ${m}`);
    }
    assert.deepEqual(buildKind(name), buildKind(name));
    assert.equal(clampParams(name, { [k.params[0].name]: 1e9 })[k.params[0].name], k.params[0].max);
  });
}
test('the words prompt is unchanged by the new kinds: none is listed, and it is as before for the same sentence', () => {
  const sys = buildPrompt('x', createWorld('w'))[0].content;
  for (const n of EXTRA_KIND_NAMES) assert.ok(!sys.includes(n), n);
  assert.equal(kindLines().length, Object.keys(KINDS).length);
  assert.match(sys, new RegExp(`exactly one of these ${Object.keys(KINDS).length} `));
});
test('add_item and set_params accept a new kind; an unknown kind is still refused with params', () => {
  const w = createWorld('w');
  const out = applyOperations(w, [{ op: 'add_item', layer: 'build', id: 'f-1', kind: 'fountain', position: [0, 0, 0], params: { radius: 3 } }], { strictKinds: true });
  assert.equal(out.layers.build.items[0].kind, 'fountain');
  assert.equal(applyOperations(out, [{ op: 'set_params', layer: 'build', id: 'f-1', params: { radius: 5 } }]).layers.build.items[0].params.radius, 5);
  assert.match(checkOperation({ op: 'add_item', layer: 'build', id: 'z-1', kind: 'nonexistent', params: {} }), /unknown kind/);
});
test('there are four new templates, each built from known kinds and using at least two of the new kinds', () => {
  for (const n of NEW_TEMPLATES) {
    assert.ok(TEMPLATE_NAMES.includes(n), n);
    const w = buildTemplate(n);
    const kinds = new Set(['ground', 'build', 'cast'].flatMap((l) => w.layers[l].items.map((i) => i.kind)));
    assert.ok([...kinds].filter((k) => EXTRA_KIND_NAMES.includes(k)).length >= 2, `${n}: new kinds used`);
    assert.ok(w.layers.build.items.length >= 15, `${n}: ${w.layers.build.items.length} items`);
  }
  assert.deepEqual(new Set(NEW_TEMPLATES.flatMap((n) => buildTemplate(n).layers.build.items.map((i) => i.kind)).filter((k) => EXTRA_KIND_NAMES.includes(k))).size >= 8, true);
});
test('each new template starts in the editor, draws, exports a GLB the official validator accepts with 0 errors and 0 warnings, and is deterministic', async () => {
  const validator = await import('gltf-validator');
  for (const n of NEW_TEMPLATES) {
    const app = createEditorApp({ adapter: memoryAdapter() });
    assert.equal(app.newFromTemplate(n).ok, true, n);
    assert.ok(app.getScene().meshes.length > 40, `${n}: ${app.getScene().meshes.length} meshes`);
    const r = app.exportGlb(); assert.ok(r.ok, n);
    const v = await validator.validateBytes(r.bytes);
    assert.equal(v.issues.numErrors, 0, n + JSON.stringify(v.issues.messages)); assert.equal(v.issues.numWarnings, 0, n + JSON.stringify(v.issues.messages));
    assert.equal(v.info.drawCallCount, app.getScene().meshes.length, n);
    const again = createEditorApp({ adapter: memoryAdapter() }); again.newFromTemplate(n);
    assert.deepEqual(Buffer.from(again.exportGlb().bytes), Buffer.from(r.bytes), n + ' deterministic');
  }
});
test('every one of the ten new kinds also exports alone as a valid GLB (0 errors, 0 warnings)', async () => {
  const validator = await import('gltf-validator');
  const app = createEditorApp({ adapter: memoryAdapter() }); app.newFromTemplate('empty_field');
  const ops = EXTRA_KIND_NAMES.map((k, i) => ({ op: 'add_item', layer: 'build', id: `${k}-x`, kind: k, position: [i * 12, 0, 20] }));
  assert.ok(app.nlStore().apply(ops).ok !== false);
  const r = app.exportGlb(); assert.ok(r.ok);
  const v = await validator.validateBytes(r.bytes);
  assert.equal(v.issues.numErrors, 0, JSON.stringify(v.issues.messages)); assert.equal(v.issues.numWarnings, 0, JSON.stringify(v.issues.messages));
  for (const k of EXTRA_KIND_NAMES) assert.ok(app.getScene().meshes.some((m) => m.id === `${k}-x` || String(m.id).startsWith(`${k}-x`)), k);
});

// ---- ten more hidden kinds and four more templates ----
import { MORE_KIND_NAMES } from '../src/kinds.mjs';
import { SOLID_KINDS, PASSABLE_KINDS } from '../src/shotchecks.mjs';
import { validateWorld } from '../src/world.mjs';
const MORE_TEMPLATES = ['concert_stage', 'outdoor_market', 'construction_site', 'festival_grounds'];

test('ten more hidden kinds exist, are in kindDef, not in KINDS, and do not clash with the other hidden kinds or furniture', () => {
  assert.equal(MORE_KIND_NAMES.length, 10); assert.equal(new Set(MORE_KIND_NAMES).size, 10);
  for (const n of MORE_KIND_NAMES) { assert.ok(HIDDEN_KINDS[n] && !KINDS[n], n); assert.ok(kindDef(n), n); assert.ok(!FURNITURE_KINDS.includes(n) && !EXTRA_KIND_NAMES.includes(n), n); }
});
for (const name of MORE_KIND_NAMES) {
  test(`more kind ${name}: every sweep and every min/max mix gives finite parts above the floor and inside the kinds bound; pure; params clamp`, () => {
    const k = kindDef(name);
    for (const [label, v] of sweeps) {
      const parts = buildKind(name, v ? Object.fromEntries(k.params.map((s) => [s.name, v(s)])) : undefined);
      assert.ok(parts.length > 0);
      for (const p of parts) {
        assert.ok(p.size.every((n) => Number.isFinite(n) && n >= 0) && p.offset.every(Number.isFinite) && /^#[0-9a-f]{6}$/i.test(p.colour), `${name} ${label}`);
        assert.ok(Math.abs(p.offset[0]) + p.size[0] / 2 <= BOUND.x && Math.abs(p.offset[2]) + p.size[2] / 2 <= BOUND.z && p.offset[1] - p.size[1] / 2 >= -1e-9 && p.offset[1] + p.size[1] / 2 <= BOUND.yMax, `${name} ${label} bound`);
      }
    }
    for (let m = 0; m < 1 << k.params.length; m++) {
      const parts = buildKind(name, Object.fromEntries(k.params.map((s, i) => [s.name, m & (1 << i) ? s.max : s.min])));
      for (const p of parts) assert.ok(p.size.every((n) => n >= 0) && p.offset[1] - p.size[1] / 2 >= -1e-9 && p.offset[1] + p.size[1] / 2 <= BOUND.yMax && Math.abs(p.offset[0]) + p.size[0] / 2 <= BOUND.x && Math.abs(p.offset[2]) + p.size[2] / 2 <= BOUND.z, `${name} mix ${m}`);
    }
    assert.deepEqual(buildKind(name), buildKind(name));
    assert.equal(clampParams(name, { [k.params[0].name]: 1e9 })[k.params[0].name], k.params[0].max);
  });
}
test('the words prompt does not list any of the ten more kinds', () => {
  const sys = buildPrompt('x', createWorld('w'))[0].content;
  for (const n of MORE_KIND_NAMES) assert.ok(!sys.includes(n), n);
  assert.match(sys, new RegExp(`exactly one of these ${Object.keys(KINDS).length} `));
});
test('every one of the ten more kinds is decided in shot checks: exactly one of solid or passable', () => {
  for (const k of MORE_KIND_NAMES) assert.ok(SOLID_KINDS.includes(k) !== PASSABLE_KINDS.includes(k), k);
});
test('add_item accepts each of the ten more kinds', () => {
  const ops = MORE_KIND_NAMES.map((k, i) => ({ op: 'add_item', layer: 'build', id: `${k}-1`, kind: k, position: [i * 5, 0, 0] }));
  const out = applyOperations(createWorld('w'), ops, { strictKinds: true });
  assert.deepEqual(out.layers.build.items.map((i) => i.kind), MORE_KIND_NAMES);
});
test('there are four more templates, each valid, built from known kinds and using at least four of the ten more kinds', () => {
  for (const n of MORE_TEMPLATES) {
    assert.ok(TEMPLATE_NAMES.includes(n), n);
    const w = buildTemplate(n);
    assert.deepEqual(validateWorld(w), [], n);
    const kinds = new Set(['ground', 'build', 'cast'].flatMap((l) => w.layers[l].items.map((i) => i.kind)));
    for (const k of kinds) assert.ok(kindDef(k), `${n}: ${k}`);
    assert.ok([...kinds].filter((k) => MORE_KIND_NAMES.includes(k)).length >= 4, `${n}: more kinds used`);
    assert.ok(w.layers.build.items.length >= 20, `${n}: ${w.layers.build.items.length} items`);
  }
  assert.equal(new Set(MORE_TEMPLATES.flatMap((n) => buildTemplate(n).layers.build.items.map((i) => i.kind)).filter((k) => MORE_KIND_NAMES.includes(k))).size, 10, 'all ten more kinds used by the templates');
});
test('each more template starts in the editor, draws, exports a GLB with 0 validator errors and 0 warnings, and is deterministic; each more kind also exports alone', async () => {
  const validator = await import('gltf-validator');
  for (const n of MORE_TEMPLATES) {
    const app = createEditorApp({ adapter: memoryAdapter() });
    assert.equal(app.newFromTemplate(n).ok, true, n);
    assert.ok(app.getScene().meshes.length > 60, `${n}: ${app.getScene().meshes.length} meshes`);
    const r = app.exportGlb(); assert.ok(r.ok, n);
    const v = await validator.validateBytes(r.bytes);
    assert.equal(v.issues.numErrors, 0, n + JSON.stringify(v.issues.messages)); assert.equal(v.issues.numWarnings, 0, n + JSON.stringify(v.issues.messages));
    assert.equal(v.info.drawCallCount, app.getScene().meshes.length, n);
    const again = createEditorApp({ adapter: memoryAdapter() }); again.newFromTemplate(n);
    assert.deepEqual(Buffer.from(again.exportGlb().bytes), Buffer.from(r.bytes), n + ' deterministic');
  }
  const app = createEditorApp({ adapter: memoryAdapter() }); app.newFromTemplate('empty_field');
  assert.ok(app.nlStore().apply(MORE_KIND_NAMES.map((k, i) => ({ op: 'add_item', layer: 'build', id: `${k}-x`, kind: k, position: [i * 12, 0, 20] }))).ok !== false);
  const r = app.exportGlb(); assert.ok(r.ok);
  const v = await validator.validateBytes(r.bytes);
  assert.equal(v.issues.numErrors, 0, JSON.stringify(v.issues.messages)); assert.equal(v.issues.numWarnings, 0, JSON.stringify(v.issues.messages));
  for (const k of MORE_KIND_NAMES) assert.ok(app.getScene().meshes.some((m) => String(m.id).startsWith(`${k}-x`)), k);
});
