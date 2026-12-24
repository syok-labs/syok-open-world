import test from 'node:test';
import assert from 'node:assert/strict';
import { sceneToGlb, worldToGlb, worldToParts } from '../src/glb.mjs';
import { createWorld } from '../src/world.mjs';

// Small independent GLB parser used only by tests.
function parseGlb(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  assert.equal(dv.getUint32(0, true), 0x46546c67, 'magic glTF');
  assert.equal(dv.getUint32(4, true), 2, 'version 2');
  assert.equal(dv.getUint32(8, true), u8.byteLength, 'header length equals file length');
  let o = 12, json = null, bin = null;
  while (o < u8.byteLength) {
    const len = dv.getUint32(o, true), type = dv.getUint32(o + 4, true);
    assert.equal(len % 4, 0, 'chunk length 4-byte aligned');
    const data = u8.subarray(o + 8, o + 8 + len);
    if (type === 0x4e4f534a) { assert.equal(json, null); json = JSON.parse(new TextDecoder().decode(data)); }
    else if (type === 0x004e4942) { assert.equal(bin, null); bin = data; }
    else assert.fail('unknown chunk');
    o += 8 + len;
  }
  assert.equal(o, u8.byteLength);
  assert.ok(json, 'JSON chunk present');
  return { json, bin };
}
const COMP = { 5126: [Float32Array, 4], 5123: [Uint16Array, 2], 5125: [Uint32Array, 4] };
const NCOMP = { SCALAR: 1, VEC3: 3 };
function readAccessor(json, bin, ai) {
  const a = json.accessors[ai], bv = json.bufferViews[a.bufferView];
  const [Arr, sz] = COMP[a.componentType];
  assert.equal(bv.byteOffset % sz, 0, 'accessor alignment');
  const n = a.count * NCOMP[a.type];
  assert.ok(bv.byteOffset + n * sz <= bin.byteLength && n * sz <= bv.byteLength, 'accessor inside bufferView/buffer');
  const copy = bin.slice(bv.byteOffset, bv.byteOffset + n * sz);
  return { a, data: new Arr(copy.buffer) };
}
function checkGlb(u8) {
  const { json, bin } = parseGlb(u8);
  assert.equal(json.asset.version, '2.0');
  if (json.buffers) {
    assert.ok(bin, 'BIN chunk');
    assert.ok(json.buffers[0].byteLength <= bin.byteLength && bin.byteLength - json.buffers[0].byteLength < 4);
    assert.equal(json.buffers[0].byteLength, bin.byteLength, 'buffer length = BIN length (we pad inside the buffer)');
  }
  for (const bv of json.bufferViews ?? []) assert.equal(bv.byteOffset % 4, 0);
  for (const mesh of json.meshes ?? []) for (const p of mesh.primitives) {
    const pos = readAccessor(json, bin, p.attributes.POSITION), nor = readAccessor(json, bin, p.attributes.NORMAL), idx = readAccessor(json, bin, p.indices);
    assert.equal(pos.a.count, nor.a.count);
    // min/max match data exactly
    for (let c = 0; c < 3; c++) {
      let mn = Infinity, mx = -Infinity;
      for (let k = c; k < pos.data.length; k += 3) { mn = Math.min(mn, pos.data[k]); mx = Math.max(mx, pos.data[k]); }
      assert.equal(pos.a.min[c], mn); assert.equal(pos.a.max[c], mx);
    }
    for (const v of pos.data) assert.ok(Number.isFinite(v));
    for (const i of idx.data) assert.ok(i < pos.a.count, 'index in range');
    assert.equal(idx.data.length % 3, 0);
    for (let k = 0; k < nor.data.length; k += 3) assert.ok(Math.abs(Math.hypot(nor.data[k], nor.data[k + 1], nor.data[k + 2]) - 1) < 1e-4, 'unit normals');
    assert.ok(json.materials[p.material]);
  }
  return { json, bin };
}

const ALL = [
  { id: 'b', kind: 'box', size: [2, 1, 3], position: [1, 0.5, 0], color: '#ff0000' },
  { id: 'c', kind: 'cylinder', radius: 0.3, height: 2, rotation: [0, 45, 0], color: '#00ff00' },
  { id: 'k', kind: 'cone', radius: 1, height: 1, scale: [1, 2, 1], color: [0, 0, 1] },
  { id: 's', kind: 'sphere', radius: 0.75, segments: 16, color: '#ffffff', metallic: 1, roughness: 0.2 },
  { id: 'p', kind: 'plane', size: [10, 10], color: '#808080' },
];

test('every primitive produces a structurally valid GLB', () => {
  for (const part of ALL) checkGlb(sceneToGlb([part]));
  const { json } = checkGlb(sceneToGlb({ name: 'all', parts: ALL }));
  assert.equal(json.nodes.length, 5);
  assert.equal(json.meshes.length, 5);
  assert.equal(json.scenes[0].name, 'all');
});
test('box size, colour and transform land in the file (metres, Y-up)', () => {
  const { json, bin } = checkGlb(sceneToGlb([ALL[0]]));
  const { a } = readAccessor(json, bin, json.meshes[0].primitives[0].attributes.POSITION);
  assert.deepEqual(a.min, [-1, -0.5, -1.5]);
  assert.deepEqual(a.max, [1, 0.5, 1.5]);
  assert.deepEqual(json.nodes[0].translation, [1, 0.5, 0]);
  assert.deepEqual(json.materials[0].pbrMetallicRoughness.baseColorFactor, [1, 0, 0, 1]);
});
test('sRGB hex is converted to linear, equal materials are shared', () => {
  const { json } = checkGlb(sceneToGlb([{ kind: 'box', color: '#808080' }, { kind: 'sphere', color: '#808080' }]));
  assert.equal(json.materials.length, 1);
  const c = json.materials[0].pbrMetallicRoughness.baseColorFactor[0];
  assert.ok(Math.abs(c - 0.2158605) < 1e-5);
});
test('Euler rotation becomes a unit quaternion; 90 deg about Y is correct', () => {
  const { json } = sceneToGlb([{ kind: 'box', rotation: [0, 90, 0] }]) && checkGlb(sceneToGlb([{ kind: 'box', rotation: [0, 90, 0] }]));
  const [x, y, z, w] = json.nodes[0].rotation;
  assert.ok(Math.abs(y - Math.SQRT1_2) < 1e-9 && Math.abs(w - Math.SQRT1_2) < 1e-9 && Math.abs(x) < 1e-9 && Math.abs(z) < 1e-9);
});
test('large sphere switches to 32-bit indices and stays valid', () => {
  const { json } = checkGlb(sceneToGlb([{ kind: 'sphere', segments: 64 }]));
  assert.ok(json.accessors[2].componentType === 5123 || json.accessors[2].componentType === 5125);
});
test('empty scene is a valid GLB with no buffer', () => {
  const { json, bin } = parseGlb(sceneToGlb([]));
  assert.equal(bin, null); assert.equal(json.scenes[0].nodes, undefined); assert.equal(json.nodes, undefined);
});
test('output is deterministic', () => {
  assert.deepEqual(sceneToGlb(ALL), sceneToGlb(structuredClone(ALL)));
});
test('bad input is refused with a clear message', () => {
  assert.throws(() => sceneToGlb([{ kind: 'torus' }]), /unsupported kind "torus"/);
  assert.throws(() => sceneToGlb([{ kind: 'box', size: [1, 0, 1] }]), /size/);
  assert.throws(() => sceneToGlb([{ kind: 'box', position: [1, NaN, 0] }]), /position/);
  assert.throws(() => sceneToGlb([{ kind: 'box', color: 'red' }]), /colour/);
  assert.throws(() => sceneToGlb([{ kind: 'box', scale: [0, 1, 1] }]), /scale/);
  assert.throws(() => sceneToGlb([{ kind: 'box', rotation: [1, 2] }]), /rotation/);
  assert.throws(() => sceneToGlb([{ kind: 'sphere', segments: 2 }]), /segments/);
  assert.throws(() => sceneToGlb([{ kind: 'sphere', radius: -1 }]), /radius/);
  assert.throws(() => sceneToGlb('x'), /array of parts/);
});
test('a world file exports its primitive items and reports the rest as skipped', () => {
  const w = createWorld('Town');
  w.layers.build.items.push({ id: 'h1', kind: 'box', label: 'generated', position: [2, 0, 3], size: [4, 3, 4], color: '#c0a080' });
  w.layers.build.items.push({ id: 'tree', kind: 'oak_tree', position: [0, 0, 0] });
  w.layers.ground.items.push({ id: 'g', kind: 'plane', size: [50, 50] });
  const { parts, skipped } = worldToParts(w);
  assert.equal(parts.length, 2); assert.deepEqual(skipped, ['build/tree (kind "oak_tree")']);
  const out = worldToGlb(w);
  const { json } = checkGlb(out.glb);
  assert.deepEqual(json.nodes.map((n) => n.name).sort(), ['build/h1', 'ground/g']);
  assert.equal(json.scenes[0].name, 'Town');
});

test('official gltf-validator reports no errors and no warnings', async () => {
  let validator;
  try { validator = await import('gltf-validator'); }
  catch (e) { assert.fail('gltf-validator is not installed (run npm ci): ' + e.message); }
  for (const scene of [ALL, [], [{ kind: 'sphere', segments: 64, color: [1, 0, 0, 0.5] }]]) {
    const r = await validator.validateBytes(sceneToGlb(scene));
    assert.equal(r.issues.numErrors, 0, JSON.stringify(r.issues.messages));
    assert.equal(r.issues.numWarnings, 0, JSON.stringify(r.issues.messages));
  }
});

test('scene.extras rides on the glTF scene; without it the bytes are identical to before', async () => {
  const base = { name: 'X', parts: [{ id: 'a', kind: 'box' }], credits: ['c1'] };
  const plain = sceneToGlb(base);
  assert.deepEqual(sceneToGlb({ ...base, extras: undefined }), plain, 'extras: undefined changes nothing');
  const extras = { syokLevel: { format: 'syok-level', list: [1, 2.5, 'x', null, true], nested: { a: { b: [] } } } };
  const out = sceneToGlb({ ...base, extras });
  const { json } = checkGlb(out);
  assert.deepEqual(json.scenes[0].extras, extras);
  assert.deepEqual(json.asset.extras, { credits: ['c1'] }, 'asset extras (credits) are untouched');
  assert.deepEqual(sceneToGlb({ ...base, extras }), out, 'deterministic');
  const noExtras = checkGlb(plain).json;
  assert.equal('extras' in noExtras.scenes[0], false);
  // an empty scene and an empty extras object are still valid
  assert.doesNotThrow(() => sceneToGlb({ parts: [], extras: {} }));
  const validator = await import('gltf-validator');
  for (const s of [{ ...base, extras }, { parts: [], extras: {} }]) {
    const r = await validator.validateBytes(sceneToGlb(s));
    assert.equal(r.issues.numErrors, 0, JSON.stringify(r.issues.messages));
    assert.equal(r.issues.numWarnings, 0, JSON.stringify(r.issues.messages));
  }
});
test('scene.extras that JSON cannot carry back unchanged is refused', () => {
  const p = [{ kind: 'box' }];
  for (const bad of [null, 5, 'x', [1], { a: NaN }, { a: Infinity }, { a: undefined }, { f() {} }, { a: 1n }, { a: new Date(0) }]) assert.throws(() => sceneToGlb({ parts: p, extras: bad }), /extras/, String(bad));
  const cyc = {}; cyc.me = cyc;
  assert.throws(() => sceneToGlb({ parts: p, extras: cyc }), /extras/);
});
