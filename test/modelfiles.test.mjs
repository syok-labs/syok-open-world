import test from 'node:test';
import assert from 'node:assert/strict';
import { sortModelFiles, checkStl, checkFbx, resolveSide, unitScale, MAX_FBX_UNPACKED, LIMITS_TEXT } from '../src/modelfiles.mjs';
import { MAX_MODEL_BYTES, MAX_TRIANGLES } from '../src/glbimport.mjs';
import { stl, fbx, movingGlb } from './helpers/model-files.mjs';
import { validateModelItem, checkPlaceModel, applyPlaceModel, parseGlb, readModel } from '../src/glbimport.mjs';
import { mergeModels } from '../src/glbmerge.mjs';
import { sceneToGlb } from '../src/glb.mjs';

const f = (name, size = 10) => ({ name, size });

test('picked files: one model, the files that go with it, a size limit on all of them', () => {
  const r = sortModelFiles([f('checks.png'), f('Crate.OBJ'), f('crate.mtl'), f('readme.txt')]);
  assert.equal(r.ok, true); assert.equal(r.main.name, 'Crate.OBJ'); assert.equal(r.convert, true);
  assert.deepEqual(r.sides.map((x) => x.name), ['checks.png', 'crate.mtl']); assert.deepEqual(r.left, ['readme.txt']);
  assert.equal(sortModelFiles([f('a.glb')]).convert, false);
  assert.match(sortModelFiles([f('notes.txt')]).message, /Pick a \.glb/);
  assert.match(sortModelFiles([f('a.obj'), f('b.stl')]).message, /one model at a time/);
  assert.match(sortModelFiles([f('a.obj', MAX_MODEL_BYTES), f('t.png', 1)]).message, /too large together/);
  assert.match(sortModelFiles(Array.from({ length: 101 }, (_, i) => f(`${i}.png`))).message, /too many files/);
  assert.match(LIMITS_TEXT, /50 MB.*1,000,000 triangles/);
});

test('STL: a number of triangles that does not fit the file is refused before any reader runs', () => {
  assert.deepEqual(checkStl(stl()), { ok: true, binary: true, triangles: 12 });
  const lie = stl(); new DataView(lie.buffer).setUint32(80, 0xffffffff, true);
  assert.match(checkStl(lie).message, /damaged/);
  const huge = new Uint8Array(84 + (MAX_TRIANGLES + 1) * 50); new DataView(huge.buffer).setUint32(80, MAX_TRIANGLES + 1, true);
  assert.match(checkStl(huge).message, /too detailed/);
  assert.equal(checkStl(new TextEncoder().encode('solid x\nfacet normal 0 0 1\nendsolid x\n')).binary, false);
  assert.match(checkStl(new TextEncoder().encode('hello world, not a model')).message, /damaged/);
});

// a one-record binary FBX whose list says it holds `length` doubles
function binaryFbx(length, encoding = 1) {
  const head = Buffer.from('Kaydara FBX Binary  \u0000\u001a\u0000', 'latin1'), version = Buffer.alloc(4); version.writeUInt32LE(7400);
  const prop = Buffer.alloc(13 + 4); prop.write('d'); prop.writeUInt32LE(length, 1); prop.writeUInt32LE(encoding, 5); prop.writeUInt32LE(4, 9);
  const name = Buffer.from('Vertices'), rec = Buffer.alloc(13);
  rec.writeUInt32LE(head.length + 4 + 13 + name.length + prop.length, 0); rec.writeUInt32LE(1, 4); rec.writeUInt32LE(prop.length, 8); rec[12] = name.length;
  return new Uint8Array(Buffer.concat([head, version, rec, name, prop, Buffer.alloc(13)]));
}

test('FBX: the unpacked size its lists claim is added up first; text files and junk are told apart', () => {
  assert.deepEqual(checkFbx(binaryFbx(100)), { ok: true, binary: true, unpacked: 800 });
  assert.match(checkFbx(binaryFbx(MAX_FBX_UNPACKED / 8 + 1)).message, /far more than a model/);
  assert.match(checkFbx(binaryFbx(100).subarray(0, 40)).message, /damaged|cut/);
  assert.equal(checkFbx(fbx()).binary, false);
  assert.match(checkFbx(new TextEncoder().encode('just words')).message, /not an FBX/);
});

test('a model can only open what was picked with it, never an address', () => {
  const sides = new Map([['wood.png', 'blob:wood']]);
  assert.equal(resolveSide('C:\\art\\Wood.png', sides), 'blob:wood');
  assert.equal(resolveSide('https://example.com/a/wood.png', sides), 'blob:wood', 'by name only: the picked file, never the address');
  assert.equal(resolveSide('https://example.com/track.png', sides), null);
  assert.equal(resolveSide('//example.com/track.png', sides), null);
  assert.equal(resolveSide('data:image/png;base64,AAAA', sides), 'data:image/png;base64,AAAA');
});

test('units: FBX says its own, very large STL and OBJ numbers are millimetres and centimetres', () => {
  assert.equal(unitScale('fbx', 150, 1).scale, 0.01);
  assert.equal(unitScale('fbx', 1.5, 100).scale, 1);
  assert.deepEqual(unitScale('stl', 2000), { scale: 0.001, note: 'Its numbers were read as millimetres.' });
  assert.equal(unitScale('stl', 2).scale, 1);
  assert.equal(unitScale('obj', 180).scale, 0.01);
  assert.equal(unitScale('obj', 3).scale, 1);
});

const model = { hash: 'a'.repeat(64), name: 'm.glb', size: 10 };
test('a movement choice is saved with the model, checked, and dropped when the file changes; old worlds have none', () => {
  assert.equal(validateModelItem({ model }), null);
  assert.equal(validateModelItem({ model, clip: 2 }), null);
  for (const bad of [-1, 1.5, 1000, 'walk']) assert.match(validateModelItem({ model, clip: bad }), /movement/);
  const w = { layers: { build: { items: [] }, cast: { items: [] } } };
  applyPlaceModel(w, { id: 'model-1', model, position: [0, 0, 0], clip: 0 }, 0);
  assert.equal(w.layers.build.items[0].clip, 0);
  assert.equal(checkPlaceModel({ id: 'model-1', change: true, clip: null }), true);
  assert.match(checkPlaceModel({ id: 'model-1', model, position: [0, 0, 0], clip: null }), /movement/);
  applyPlaceModel(w, { id: 'model-1', change: true, clip: null }, 0);
  assert.equal('clip' in w.layers.build.items[0], false);
  applyPlaceModel(w, { id: 'model-1', change: true, clip: 1 }, 0);
  applyPlaceModel(w, { id: 'model-1', change: true, model: { ...model, hash: 'b'.repeat(64) } }, 0);
  assert.equal('clip' in w.layers.build.items[0], false);
});

test('GLB export keeps the chosen movement of each copy, and none for a copy that stands still', () => {
  const glb = readModel(movingGlb(), 'm.glb').glb;
  const base = sceneToGlb({ parts: [{ id: 'a', kind: 'box', size: [1, 1, 1] }] });
  const place = (name, clip) => ({ key: 'k', glb, name, position: [0, 0, 0], clip });
  const { json } = parseGlb(mergeModels(base, [place('build/one', 1), place('build/two', null), place('build/three', 0)]));
  assert.deepEqual(json.animations.map((a) => a.name), ['build/one: Lift', 'build/three: Slide']);
  assert.notEqual(json.animations[0].channels[0].target.node, json.animations[1].channels[0].target.node);
});
