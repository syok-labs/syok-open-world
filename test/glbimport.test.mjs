// Scene Builder package P5 (GLB import): the file check, the place_model operation, export with textures, level export, share links.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, saveWorld, loadWorld, validateWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { addCastOps, removeCastOps } from '../src/editor/shoot-panel.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { memoryAdapter } from '../src/storage.mjs';
import { readModel, parseGlb, writeGlb, countTriangles, modelClipId, checkPlaceModel, MAX_MODEL_BYTES, MAX_TRIANGLES } from '../src/glbimport.mjs';
import { mergeModels } from '../src/glbmerge.mjs';
import { sceneToGlb } from '../src/glb.mjs';
import { levelManifest } from '../src/levelexport.mjs';
import { worldToFragment, fragmentToWorld, noticeFor, MODEL_NOTICE, MAP_NOTICE } from '../src/share.mjs';
import { createLibrary, addItem, saveVersion, restoreVersion } from '../src/library.mjs';
import { inTab } from '../src/workspace.mjs';
import { isClipId } from '../src/clips.mjs';
import { texturedGlb, texturedGltf, PNG } from './helpers/textured-glb.mjs';

const HASH = 'ab'.repeat(32), OTHER = 'cd'.repeat(32);
const MODEL = { hash: HASH, name: 'crate.glb', size: 900, bounds: [1, 2, 0.5], base: [0, 0, 0] };
const place = (w, ops) => applyOperations(w, ops.map((o) => ({ op: 'place_model', ...o })), { internal: true });
const one = () => place(createWorld('w'), [{ id: 'model-1', model: MODEL, position: [2, 0, 3] }]);
const items = (w) => w.layers.build.items;

test('a GLB is checked: kept bytes and triangles; broken, wrong, too large, too detailed and outside-pointing files are refused with a reason', () => {
  const glb = texturedGlb();
  const r = readModel(glb, 'crate.glb');
  assert.equal(r.ok, true);
  assert.equal(r.triangles, 12);
  assert.equal(r.glb, glb, 'a plain GLB is kept byte for byte');
  const no = (bytes, name, re) => { const x = readModel(bytes, name); assert.equal(x.ok, false, name); assert.match(x.message, re); };
  no(glb, 'crate.fbx', /Pick a \.glb/);
  no(new Uint8Array(5), 'a.glb', /too short/);
  no(new TextEncoder().encode('this is not a model at all'), 'a.glb', /not a GLB/);
  no(glb.slice(0, glb.length - 40), 'a.glb', /damaged/);
  no(new Uint8Array(MAX_MODEL_BYTES + 1), 'big.glb', /too large/);
  const edit = (f) => { const { json, bin } = parseGlb(glb); const j = structuredClone(json); f(j); return writeGlb(j, bin); };
  no(edit((j) => { j.images[0] = { uri: 'skin.png' }; }), 'a.glb', /files outside itself/);
  no(edit((j) => { j.extensionsRequired = ['KHR_draco_mesh_compression']; }), 'a.glb', /compressed/);
  no(edit((j) => { j.images[0].mimeType = 'image/ktx2'; }), 'a.glb', /picture inside/);
  no(edit((j) => { j.bufferViews[0].byteLength = 1e9; }), 'a.glb', /missing/);
  no(edit((j) => { j.meshes = []; j.nodes = [{}]; }), 'a.glb', /nothing to show/);
  no(edit((j) => { j.accessors[j.meshes[0].primitives[0].indices].count = 3 * (MAX_TRIANGLES + 1); }), 'a.glb', /too detailed/);
});

test('a .gltf with everything packed inside becomes a self-contained GLB with the same picture, and the same file gives the same bytes', () => {
  const text = texturedGltf();
  const a = readModel(text, 'crate.gltf'), b = readModel(text, 'crate.gltf');
  assert.equal(a.ok, true, a.message);
  assert.deepEqual(a.glb, b.glb);
  const { json, bin } = parseGlb(a.glb);
  assert.ok(json.buffers.length === 1 && !json.buffers[0].uri && !json.images[0].uri);
  const view = json.bufferViews[json.images[0].bufferView];
  assert.deepEqual(bin.slice(view.byteOffset, view.byteOffset + view.byteLength), PNG);
  assert.equal(countTriangles(json), 12);
});

test('place_model adds one scene item with only an id and sizes, changes it, and is checked', () => {
  const w = one();
  assert.deepEqual(items(w), [{ id: 'model-1', kind: 'model', label: 'hand_made', position: [2, 0, 3], model: MODEL }]);
  assert.deepEqual(loadWorld(saveWorld(w)), w);
  const changed = place(w, [{ id: 'model-1', change: true, scale: 2, rotationY: -90 }]);
  assert.equal(items(changed)[0].scale, 2);
  assert.equal(items(changed)[0].rotationY, 270);
  assert.equal(items(w)[0].scale, undefined, 'the input world is not changed');
  assert.throws(() => place(w, [{ id: 'model-1', model: MODEL, position: [0, 0, 0] }]), /exists/);
  assert.throws(() => place(w, [{ id: 'nope', change: true, scale: 2 }]), /no imported model/);
  for (const bad of [{ id: 'm', model: MODEL }, { id: 'm', position: [0, 0, 0] }, { id: 'm', model: MODEL, position: [0, 2000, 0] }, { id: 'm', model: MODEL, position: [0, 0, 0], scale: 0 },
    { id: 'm', model: { ...MODEL, hash: 'x' }, position: [0, 0, 0] }, { id: 'm', model: MODEL, position: [0, 0, 0], bytes: 'AAAA' }, { id: 'm', change: true }]) {
    assert.equal(typeof checkPlaceModel({ op: 'place_model', ...bad }), 'string', JSON.stringify(bad));
  }
  assert.throws(() => applyOperations(w, [{ op: 'place_model', id: 'm', model: MODEL, position: [0, 0, 0] }]), /unknown operation/, 'the words feature cannot use it');
  // moved, turned and deleted like any other object
  const moved = applyOperations(w, [{ op: 'move_item', layer: 'build', id: 'model-1', position: [9, 0, 9] }, { op: 'rotate_item', layer: 'build', id: 'model-1', rotationY: 45 }]);
  assert.deepEqual([items(moved)[0].position, items(moved)[0].rotationY], [[9, 0, 9], 45]);
  assert.equal(items(applyOperations(w, [{ op: 'remove_item', layer: 'build', id: 'model-1' }])).length, 0);
});

test('a stand-in: one model per person, and a removed person frees it', () => {
  let w = applyOperations(createWorld('w'), addCastOps(createWorld('w'), 'person').ops);
  w = place(w, [{ id: 'model-1', model: MODEL, position: [0, 0, 0], stand: 'person-1' }, { id: 'model-2', model: MODEL, position: [1, 0, 0] }]);
  w = place(w, [{ id: 'model-2', change: true, stand: 'person-1' }]);
  assert.deepEqual(items(w).map((i) => i.stand), [undefined, 'person-1']);
  assert.throws(() => place(w, [{ id: 'model-1', change: true, stand: 'person-9' }]), /no cast person/);
  assert.equal(items(place(w, [{ id: 'model-2', change: true, stand: null }]))[1].stand, undefined);
  for (const ops of [removeCastOps(w, 'person-1'), [{ op: 'remove_item', layer: 'cast', id: 'person-1' }]]) {
    const after = applyOperations(w, ops);
    assert.equal(items(after)[1].stand, undefined);
    assert.deepEqual(validateWorld(after), []);
  }
});

test('the editor app places a model as one undo step', () => {
  const app = createEditorApp({ adapter: memoryAdapter() });
  const count = () => app.nlStore().getWorld().layers.build.items.length, before = count();
  assert.equal(app.placeModels([{ op: 'place_model', id: 'model-1', model: MODEL, position: [0, 0, 0] }]).ok, true);
  assert.equal(count(), before + 1);
  app.undo();
  assert.equal(count(), before);
  assert.equal(app.canUndo(), false);
  assert.equal(app.placeModels([{ op: 'remove_item' }]).ok, false);
});

test('export: imported models go into the GLB with their own material and picture, shared between copies', () => {
  const src = readModel(texturedGlb(), 'crate.glb').glb;
  const base = sceneToGlb({ name: 'set', parts: [{ id: 'build/h#0', kind: 'box', size: [1, 1, 1] }, { id: 'cast/person-1#0', kind: 'box', size: [1, 1, 1] }] });
  const out = mergeModels(base, [
    { key: HASH, glb: src, name: 'build/model-1', position: [5, 0, 1], rotationY: 90, scale: 2, base: [0, 0.5, 0] },
    { key: HASH, glb: src, name: 'build/model-2', position: [-5, 0, 0] },
  ], ['cast/person-1#']);
  const r = readModel(out, 'out.glb');
  assert.equal(r.ok, true, r.message);
  const { json, bin } = parseGlb(out);
  assert.equal(json.images.length, 1);
  assert.equal(json.textures.length, 1);
  assert.equal(json.meshes.length, 3, 'two own shapes plus one mesh for both copies');
  const view = json.bufferViews[json.images[0].bufferView];
  assert.deepEqual(bin.slice(view.byteOffset, view.byteOffset + view.byteLength), PNG, 'the picture itself is in the export');
  const mesh = json.meshes[2].primitives[0], material = json.materials[mesh.material];
  assert.equal(material.pbrMetallicRoughness.baseColorTexture.index, 0);
  assert.equal(json.accessors[mesh.indices].count, 36);
  const roots = json.scenes[0].nodes.map((i) => json.nodes[i].name);
  assert.deepEqual(roots, ['build/h#0', 'build/model-1', 'build/model-2'], 'the replaced figure is left out');
  const top = json.nodes[json.scenes[0].nodes[1]];
  assert.deepEqual([top.translation, top.scale], [[5, 0, 1], [2, 2, 2]]);
  assert.deepEqual(json.nodes[top.children[0]].translation, [0, -0.5, 0]);
  assert.equal(r.triangles, 12 + 2 * 12, 'one box of the set and both copies');
  // a rigged model keeps its own bones in each copy
  const rigged = readModel(texturedGlb({ rigScale: 2 }), 'r.glb').glb;
  const two = parseGlb(mergeModels(base, ['a', 'b'].map((n) => ({ key: OTHER, glb: rigged, name: `build/${n}`, position: [0, 0, 0] })))).json;
  assert.equal(two.skins.length, 2);
  assert.notEqual(two.skins[0].joints[0], two.skins[1].joints[0]);
  assert.equal(two.nodes[two.skins[1].joints[0]].name, 'bone');
});

test('level export gives an imported model a box; a stand-in is the person, not an obstacle; action rows and camera rigs are kept', () => {
  let w = applyOperations(createWorld('w'), addCastOps(createWorld('w'), 'person').ops);
  w = place(w, [{ id: 'model-1', model: MODEL, position: [4, 0, 4], scale: 2 }, { id: 'model-2', model: MODEL, position: [0, 0, 0], stand: 'person-1' }]);
  w.layers.events.items.push({ id: 'act-1', kind: 'action_row', label: 'hand_made', position: [0, 0, 0], cast: 'person-1', start: 0, end: 2, text: 'Waves' });
  w = applyOperations(w, [{ op: 'add_camera', id: 'cam-1' }]);
  w.layers.shoot.items[0].rig = { follow: 'person-1', shake: 0.2 };
  const m = levelManifest(w).manifest;
  assert.deepEqual(m.colliders, [{ id: 'col-build/model-1', source: 'build/model-1', shape: 'box', center: [4, 2, 4], size: [2, 4, 1], rotationY: 0, approximate: true }]);
  assert.equal(m.walkable[0].holes.length, 1);
  assert.deepEqual(m.events, [{ id: 'act-1', kind: 'action_row', position: [0, 0, 0], cast: 'person-1', start: 0, end: 2, text: 'Waves' }]);
  assert.deepEqual(m.cameras[0].rig, { follow: 'person-1', shake: 0.2 });
});

test('share links and saved versions carry the id and the sizes, never the file, and say so', () => {
  const w = one();
  assert.equal(noticeFor(createWorld('w')), null);
  assert.equal(noticeFor(w), MODEL_NOTICE);
  const back = fragmentToWorld(worldToFragment(w), { remix: false });
  assert.deepEqual(items(back), items(w));
  assert.ok(MODEL_NOTICE.includes('NOT the model files') && MODEL_NOTICE !== MAP_NOTICE);
  const v = saveVersion(createLibrary(), w, 'v1');
  assert.deepEqual(items(restoreVersion(v.library, v.id)), items(w));
});

test('the Library keeps a model as its own kind, under Uploads, with an id made from the file', () => {
  const id = modelClipId(HASH);
  assert.ok(isClipId(id) && id !== modelClipId(OTHER));
  const { library } = addItem(createLibrary(), { type: 'model', title: 'crate', clip: id });
  assert.equal(library.items[0].type, 'model');
  assert.equal(inTab(library.items, 'uploads').length, 1);
});
