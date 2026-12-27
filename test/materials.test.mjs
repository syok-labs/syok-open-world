import test from 'node:test';
import assert from 'node:assert/strict';
import { MATERIAL_PRESETS, MATERIAL_NAMES, validateMaterial, materialFor } from '../src/materials.mjs';
import { createWorld, validateWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { applyOperations, checkOperation, OP_NAMES } from '../src/ops.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { memoryAdapter } from '../src/storage.mjs';
import { buildScene } from '../src/editor/scene.mjs';
import { buildTemplate } from '../src/templates.mjs';
import { buildPrompt } from '../src/words.mjs';

const house = (w = createWorld()) => applyOperations(w, [{ op: 'add_item', layer: 'build', id: 'h1', kind: 'house', position: [0, 0, 0] }]);
const setMat = (w, material, layer = 'build', id = 'h1') => applyOperations(w, [{ op: 'set_material', layer, id, material }], { internal: true });

test('presets: eight named, each a valid colour with roughness and metalness in 0..1', () => {
  assert.deepEqual(MATERIAL_NAMES, ['brick', 'concrete', 'wood', 'glass', 'metal', 'grass', 'asphalt', 'plaster']);
  for (const [n, p] of Object.entries(MATERIAL_PRESETS)) {
    assert.match(p.colour, /^#[0-9a-f]{6}$/, n);
    assert.ok(p.roughness >= 0 && p.roughness <= 1 && p.metalness >= 0 && p.metalness <= 1, n);
    assert.equal(validateMaterial(n), null);
    assert.deepEqual(materialFor(n), { name: n, ...p });
  }
  assert.equal(validateMaterial(undefined), null);
  for (const bad of ['gold', '', 'toString', '__proto__', 5, null, {}, ['brick']]) assert.match(validateMaterial(bad) ?? '', /material must be one of/, String(bad));
  assert.equal(materialFor('toString'), null);
});

test('set_material is internal, validated, and the world checks it; a bad value or layer is refused', () => {
  assert.match(checkOperation({ op: 'set_material', layer: 'build', id: 'h1', material: 'brick' }), /unknown operation/); // words cannot use it
  assert.equal(OP_NAMES.includes('set_material'), false);
  const w = setMat(house(), 'brick');
  assert.equal(w.layers.build.items[0].material, 'brick');
  assert.equal(validateWorld(w).length, 0);
  assert.throws(() => setMat(house(), 'gold'), /material must be one of/);
  assert.throws(() => setMat(house(), 'brick', 'cast'), /layer/);
  assert.throws(() => setMat(house(), 'brick', 'build', 'nope'), /no item/);
  assert.throws(() => applyOperations(house(), [{ op: 'set_material', layer: 'build', id: 'h1', material: 'brick', extra: 1 }], { internal: true }), /unknown field/);
  const bad = structuredClone(w); bad.layers.build.items[0].material = 'gold';
  assert.ok(validateWorld(bad).some((e) => /material must be one of/.test(e)));
  const onCast = structuredClone(house()); onCast.layers.cast.items.push({ id: 'c', kind: 'person', position: [0, 0, 0], heading: 0, scale: 1, material: 'brick' });
  assert.ok(validateWorld(onCast).some((e) => /only for the ground and build layers/.test(e)));
});

test('null removes the material; the world saves and loads unchanged; an old file without the field loads as it was', () => {
  const w = setMat(house(), 'wood');
  assert.deepEqual(loadWorld(saveWorld(w)), w);
  const cleared = setMat(w, null);
  assert.equal('material' in cleared.layers.build.items[0], false);
  assert.deepEqual(cleared, house());
  const old = buildTemplate('seaside_town');
  assert.equal(JSON.stringify(old).includes('"material"'), false);
  assert.deepEqual(loadWorld(saveWorld(old)), old);
});

test('the scene paints the walls with the preset and carries roughness and metalness; no material = the kind\'s own colours', () => {
  const plain = buildScene(house()), w = setMat(house(), 'metal'), s = buildScene(w);
  assert.ok(plain.meshes.length > 1 && plain.meshes.every((m) => m.material === undefined));
  assert.ok(new Set(plain.meshes.map((m) => m.colour)).size > 1);
  assert.equal(s.meshes.length, plain.meshes.length);
  // updated: why: on a building a material takes the walls only; the roof, door and windows keep their own look (as the film look does)
  const walls = plain.meshes[0].colour, painted = s.meshes.filter((m) => m.material);
  assert.ok(painted.length >= 1 && painted.length < s.meshes.length);
  s.meshes.forEach((m, i) => {
    if (plain.meshes[i].colour === walls) { assert.equal(m.colour, MATERIAL_PRESETS.metal.colour); assert.deepEqual(m.material, { name: 'metal', roughness: 0.35, metalness: 1 }); }
    else { assert.equal(m.colour, plain.meshes[i].colour); assert.equal(m.material, undefined); }
  });
  assert.equal(buildScene(w, { layer: 'build', id: 'h1' }).meshes[0].colour, '#ff2d55', 'the selection highlight still wins');
});

test('one undo step: the picker op through the app, and undo takes it back', () => {
  const app = createEditorApp({ adapter: memoryAdapter(), template: 'seaside_town' });
  assert.equal(app.setMaterialSelected('brick').ok, false);
  const item = buildTemplate('seaside_town').layers.build.items.find((i) => i.kind === 'house');
  app.select('build', item.id);
  assert.equal(app.selectedItem().material, null);
  assert.equal(app.setMaterialSelected('brick').ok, true);
  assert.equal(app.selectedItem().material, 'brick');
  assert.equal(app.setMaterialSelected('nope').ok, false);
  app.undo();
  assert.equal(app.selectedItem().material, null);
  assert.equal(app.canUndo(), false, 'the failed call left no undo step behind, and one undo undid the one good change');
  app.redo(); assert.equal(app.selectedItem().material, 'brick');
});

test('GLB: the material values are written as PBR factors and the official validator still accepts the file', async () => {
  const validator = await import('gltf-validator');
  const app = createEditorApp({ adapter: memoryAdapter(), template: 'seaside_town' });
  const item = buildTemplate('seaside_town').layers.build.items.find((i) => i.kind === 'house');
  app.select('build', item.id); app.setMaterialSelected('metal'); app.clearSelection();
  const r = app.exportGlb(); assert.ok(r.ok, r.message);
  const dv = new DataView(r.bytes.buffer, r.bytes.byteOffset), jl = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(r.bytes.subarray(20, 20 + jl)));
  const lin = (c) => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  const want = [0x8a, 0x96, 0xa3].map(lin);
  const metal = json.materials.filter((m) => m.pbrMetallicRoughness.metallicFactor === 1 && m.pbrMetallicRoughness.roughnessFactor === 0.35);
  assert.equal(metal.length, 1, 'one shared material with the preset roughness and metalness');
  metal[0].pbrMetallicRoughness.baseColorFactor.slice(0, 3).forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-6));
  const v = await validator.validateBytes(r.bytes);
  assert.equal(v.issues.numErrors, 0, JSON.stringify(v.issues.messages));
  assert.equal(v.issues.numWarnings, 0, JSON.stringify(v.issues.messages));
  for (const name of MATERIAL_NAMES) { // every preset exports and validates
    app.select('build', item.id); app.setMaterialSelected(name); app.clearSelection();
    const e = app.exportGlb(), ve = await validator.validateBytes(e.bytes);
    assert.equal(ve.issues.numErrors, 0, name);
  }
});

test('the words prompt does not mention the new operation or the presets', () => {
  const p = JSON.stringify(buildPrompt('add a house', createWorld()));
  assert.equal(p.includes('set_material'), false);
  assert.equal(/brick|concrete|plaster|asphalt/.test(p), false);
});
