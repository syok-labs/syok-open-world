import test from 'node:test';
import { deflateSync } from 'node:zlib';
import { unzlibSync } from '../site/vendor/three/addons/libs/fflate.module.js';
import assert from 'node:assert/strict';
import { sortModelFiles, checkStl, checkFbx, resolveSide, unitScale, MAX_FBX_UNPACKED, MAX_KEYS, MAX_KEY_WORK, LIMITS_TEXT } from '../src/modelfiles.mjs';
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

// A binary FBX made of records: [name, properties, children]; 'null' is the empty record that closes a list.
function fbxRecords(records, { version = 7400, tail = 200 } = {}) {
  const wide = version >= 7500, w = wide ? 8 : 4;
  const word = (n) => { const b = Buffer.alloc(w); if (wide) b.writeBigUInt64LE(BigInt(n)); else b.writeUInt32LE(n); return b; };
  const head = Buffer.concat([Buffer.from('Kaydara FBX Binary  \u0000\u001a\u0000', 'latin1'), Buffer.from(Uint32Array.of(version).buffer)]);
  const rec = (at, r) => {
    if (r === 'null') return Buffer.alloc(3 * w + 1);
    const [name, props, children = []] = r, body = Buffer.concat(props), start = at + 3 * w + 1 + name.length + body.length, kids = [];
    let end = start;
    for (const c of children) { kids.push(rec(end, c)); end += kids.at(-1).length; }
    return Buffer.concat([word(end), word(props.length), word(body.length), Buffer.from([name.length]), Buffer.from(name), body, ...kids]);
  };
  const out = [head]; let at = head.length;
  for (const r of records) { out.push(rec(at, r)); at += out.at(-1).length; }
  return new Uint8Array(Buffer.concat([...out, Buffer.alloc(tail)]));
}
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const int = (n) => Buffer.concat([Buffer.from('I'), u32(n)]);
const str = (s) => Buffer.concat([Buffer.from('S'), u32(s.length), Buffer.from(s)]);
const list = (length) => Buffer.concat([Buffer.from('d'), u32(length), u32(1), u32(4), Buffer.alloc(4)]);

test('FBX: a list after an empty record is checked too, because the reader reads on', () => {
  const big = ['Vertices', [list(MAX_FBX_UNPACKED / 8 + 1)]];
  for (const version of [7400, 7500]) {
    assert.match(checkFbx(fbxRecords(['null', big], { version })).message, /far more than a model/);
    assert.match(checkFbx(fbxRecords([['A', [int(1)]], 'null', 'null', big], { version })).message, /far more than a model/);
    assert.equal(checkFbx(fbxRecords([['Objects', [], [['Vertices', [list(10)]], 'null']], 'null'], { version })).ok, true);
  }
});

const textCurve = (order) => new TextEncoder().encode(`; FBX 7.4.0 project file\nFBXHeaderExtension:  {\n\tFBXVersion: 7400\n}\nObjects:  {\n\tGeometry: 1, "Geometry::c", "NurbsCurve" {\n\t\tOrder: ${order}\n\t\tForm: "Open"\n\t}\n}\n`);

test('FBX: a curve with a huge order is refused, and an ordinary one is left for the reader to skip', () => {
  for (const order of ['100000', '1000000000', '"100000"', '17']) assert.match(checkFbx(textCurve(order)).message, /far more complex/, order);
  const text = checkFbx(textCurve(4));
  assert.equal(text.ok, true); assert.equal(text.curves, 1);
  const read = new TextDecoder().decode(text.bytes);
  assert.ok(!/\tOrder:/.test(read) && /\tOrdex: 4/.test(read), 'the reader finds no order, so no curve is worked out');
  const geometry = (prop) => [['Objects', [], [['Geometry', [], [['Order', [prop]], 'null']], 'null']], 'null'];
  for (const prop of [int(100000), str('100000'), list(1)]) assert.match(checkFbx(fbxRecords(geometry(prop))).message, /far more complex/);
  const binary = checkFbx(fbxRecords(geometry(int(3))));
  assert.equal(binary.ok, true); assert.equal(binary.curves, 1);
  assert.ok(!Buffer.from(binary.bytes).includes('Order') && Buffer.from(binary.bytes).includes('Ordex'));
  assert.equal(checkFbx(fbx()).bytes, undefined, 'a file with no curves is read as it is');
});

test('STL: text is only what the reader takes as text, so spaces before "solid" do not hide a binary count', () => {
  const sneaky = new Uint8Array(600).fill(0x20);
  sneaky.set(new TextEncoder().encode('      solid x\n')); new DataView(sneaky.buffer).setUint32(80, 0x01010101, true);
  assert.match(checkStl(sneaky).message, /damaged/);
  const marked = new TextEncoder().encode('\ufeffsolid x\nfacet normal 0 0 1\nendsolid x\n');
  assert.equal(checkStl(marked).ok, true, 'a byte order mark before "solid" is still text');
});

// a text FBX whose one animation curve turns the box from 0 to `values`
const spinning = (values, times) => {
  let text = new TextDecoder().decode(fbx()).replaceAll('Lcl Translation', 'Lcl Rotation').replaceAll('AnimCurveNode::T', 'AnimCurveNode::R').replace('a: 0,200', `a: ${values}`);
  if (times) text = text.replace(/a: 0,\d{6,}/, `a: ${times}`);
  return new TextEncoder().encode(text);
};
const keys = (type, values, encoding) => {
  const size = type === 'f' ? 4 : 8, raw = Buffer.alloc(values.length * size);
  values.forEach((v, i) => (type === 'f' ? raw.writeFloatLE(v, i * 4) : type === 'd' ? raw.writeDoubleLE(v, i * 8) : raw.writeBigInt64LE(BigInt(v), i * 8)));
  const body = encoding ? deflateSync(raw) : raw;
  return Buffer.concat([Buffer.from(type), u32(values.length), u32(encoding), u32(body.length), body]);
};
const inflate = (packed, size) => { const out = new Uint8Array(size); unzlibSync(packed, { out }); return out; };

test('FBX: an animation that would make the reader step millions of times is refused, a real spin is not', () => {
  for (const values of ['0,1000000000000', '0,1e999', '0,36001', '1000000,0']) assert.match(checkFbx(spinning(values)).message, /spins far more/, values);
  assert.match(checkFbx(spinning('0,\n,1000000000000')).message, /spins far more/, 'a list carried on to the next line');
  assert.equal(checkFbx(spinning('0,36000')).ok, true, '100 full turns between two keys is allowed');
  assert.equal(checkFbx(spinning('0,\n,200')).ok, true);
  assert.match(checkFbx(spinning('0,1\n000000000000')).message, /damaged/, 'two numbers glued together across lines');
  assert.match(checkFbx(spinning('0,200', '100,0')).message, /damaged/, 'times must run forwards');
  const many = Array.from({ length: 2002 }, (_, i) => (i % 2) * 36000).join(',');
  assert.match(checkFbx(spinning(many)).message, /spins far more/, 'all keys together have a limit too');
});

test('FBX: binary key lists, packed or not, are held to the same limit', () => {
  const file = (name, prop) => fbxRecords([['Objects', [], [['AnimationCurve', [int(1)], [[name, [prop]], 'null']], 'null']], 'null']);
  for (const encoding of [0, 1]) {
    for (const type of ['f', 'd', 'l']) assert.match(checkFbx(file('KeyValueFloat', keys(type, [0, 1e12], encoding)), { inflate }).message, /spins far more/, `${type} ${encoding}`);
    assert.equal(checkFbx(file('KeyValueFloat', keys('f', [0, 360], encoding)), { inflate }).ok, true);
    assert.match(checkFbx(file('KeyTime', keys('l', [5, 1], encoding)), { inflate }).message, /damaged/);
    assert.equal(checkFbx(file('Vertices', keys('d', [0, 1e12], encoding)), { inflate }).ok, true, 'other lists may hold anything');
  }
  assert.equal(checkFbx(file('KeyValueFloat', keys('f', [0, 360], 1))).ok, false, 'a packed list that cannot be looked at is not let through');
});

test('an FBX file whose animation lists would freeze the page is refused in plain words', () => {
  const text = new TextDecoder().decode(fbx());
  const values = (n) => (m, space) => `KeyValueFloat: *${n} {${space}a: ${'0,'.repeat(n - 1)}0`;
  const one = /KeyValueFloat: \*2 \{(\s*)a: [^\n]*/, every = new RegExp(one.source, 'g');
  const file = (pattern, n) => new TextEncoder().encode(text.replace(pattern, values(n)));
  // one long list: the two still curves of the test file add 4 each to the squares
  const longest = Math.floor(Math.sqrt(MAX_KEY_WORK - 8));
  assert.equal(checkFbx(file(one, longest)).ok, true);
  assert.match(checkFbx(file(one, longest + 1)).message, /too long to read without freezing.*Export a shorter clip/);
  // the same number of keys spread over three lists is far less work and opens
  assert.equal(checkFbx(file(every, 50000)).ok, true);
  assert.match(checkFbx(file(every, MAX_KEYS)).message, /too long/);
});
