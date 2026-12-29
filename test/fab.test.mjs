import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { createWorld, validateWorld } from '../src/world.mjs';
import { checkFabOrigin, looksLikeFab, tidyName, searchAddress, FAB_SENTENCE } from '../src/fab-refs.mjs';
import { WAYS, mayLeave, leavingNote, stampFab, readFabStamp, fabModels } from '../src/leaving.mjs';
import { openModelZip, listZip, besidePath, MAX_ZIP_ENTRIES } from '../src/modelzip.mjs';
import { capFor, targetSize, imageRoles, replaceImages, imageBytes, renormalise, hasAlpha, shrunkText, WIDTHS } from '../src/modelshrink.mjs';
import { parseGlb, readModel, checkModelItems, applyPlaceModel, checkPlaceModel, MAX_MODEL_BYTES } from '../src/glbimport.mjs';
import { worldToFragment, fragmentToWorld } from '../src/share.mjs';
import { checkWorld } from '../src/worldcheck.mjs';
import { assetQuery, assetQueryNote } from '../src/wordsinput.mjs';
import { pickTool } from '../src/toolpick.mjs';
import { zipStore } from '../src/zip.mjs';
import { texturedGlb, PNG } from './helpers/textured-glb.mjs';

const enc = new TextEncoder();
const HASH = 'a'.repeat(64), OWN = 'b'.repeat(64);
const item = (id, hash, name, origin) => ({ op: 'place_model', id, model: { hash, name, size: 10, bounds: [1, 1, 1] }, position: [0, 0, 0], ...(origin ? { origin } : {}) });
const placed = (name, ops) => { const w = createWorld(name); ops.forEach((o, i) => { assert.equal(checkPlaceModel(o), true); applyPlaceModel(w, o, i); }); return w; };
const world = () => placed('W', [item('model-1', HASH, 'Old Crate', { from: 'fab', name: 'Old Crate' }), item('model-2', OWN, 'mine')]);

test('the fab origin is checked strictly, like the others, and stays with the item', () => {
  assert.equal(checkFabOrigin({ from: 'fab', name: 'Old Crate' }), null);
  for (const bad of [null, [], { from: 'fab' }, { from: 'fab', name: '' }, { from: 'fab', name: 'a\nb' }, { from: 'fab', name: 'x'.repeat(121) }, { from: 'fab', name: 'x', id: '1' }, { from: 'Fab', name: 'x' }, { from: 'fab', name: ' x ' }, { from: 'fab', name: 5 }]) assert.ok(checkFabOrigin(bad), JSON.stringify(bad));
  const w = world();
  assert.deepEqual(validateWorld(w), []);
  w.layers.build.items[0].origin.extra = 1;
  assert.match(checkModelItems(w.layers)[0], /unknown field "extra"/);
});

test('the shown name loses size endings and underscores', () => {
  assert.equal(tidyName('Industrial_Miscellaneous_Military_Crate_Wood_Old_03_high.glb'), 'Industrial Miscellaneous Military Crate Wood Old 03');
  assert.equal(tidyName('mossy-rock_gltf_mid.zip'), 'Mossy Rock');
  assert.equal(tidyName('a/b/Rock_raw (1).glb'), 'Rock');
  assert.equal(tidyName('Highland_Stone_low.glb'), 'Highland Stone');
  assert.equal(tidyName('_high.glb'), 'Fab model');
  assert.equal(tidyName(''), 'Fab model');
});

test('the search link is exactly the address a person can use', () => {
  assert.equal(searchAddress('old chair'), 'https://www.fab.com/search?q=old%20chair&seller=Quixel%20Megascans&is_free=1&listing_types=3d-model');
  assert.equal(searchAddress(' a&b=1#x '), 'https://www.fab.com/search?q=a%26b%3D1%23x&seller=Quixel%20Megascans&is_free=1&listing_types=3d-model');
});

test('the guard: every way out, with and without the tick', () => {
  const w = world(), plain = texturedGlb(), marked = stampFab(plain, 'Old Crate');
  assert.deepEqual(Object.keys(WAYS), ['download', 'storage', 'link', 'room']);
  for (const way of ['download', 'storage']) for (const team of [false, true]) assert.equal(mayLeave(way, { world: w, hash: HASH, team }).send, true, way);
  for (const way of ['link', 'room']) {
    assert.deepEqual(mayLeave(way, { world: w, hash: HASH }), { send: false, fab: true, name: 'Old Crate' });
    assert.equal(mayLeave(way, { world: w, hash: HASH, team: true }).send, true);
    assert.equal(mayLeave(way, { world: w, hash: HASH, team: 'yes' }).send, false, 'only a real tick');
    assert.equal(mayLeave(way, { world: w, hash: OWN, bytes: plain }).send, true, 'an own model goes as before');
    // the mark inside the file holds even where the world lost the origin
    assert.deepEqual(mayLeave(way, { world: w, hash: OWN, bytes: marked }), { send: false, fab: true, name: 'Old Crate' });
  }
  for (const way of [undefined, 'email', 'toString']) assert.throws(() => mayLeave(way, { world: w, hash: OWN }), /unknown way out/);
  assert.deepEqual([...fabModels(w)], [[HASH, 'Old Crate']]);
  assert.equal(leavingNote('download', { kept: ['Old Crate'] }), ` ${FAB_SENTENCE}`);
  assert.equal(leavingNote('storage', { kept: ['Old Crate'] }), '');
  assert.equal(leavingNote('link', { left: ['Old Crate'] }), ` Left out, so they see a plain box: Old Crate. ${FAB_SENTENCE}`);
  assert.match(leavingNote('room', { kept: ['Old Crate'] }), /because you ticked/);
  assert.equal(leavingNote('download', {}), '');
});

test('the mark is written inside the file, which stays a good model', () => {
  const marked = stampFab(texturedGlb(), 'Old Crate');
  assert.deepEqual(readFabStamp(marked), { from: 'fab', name: 'Old Crate' });
  assert.equal(readModel(marked, 'a.glb').ok, true);
  assert.equal(readFabStamp(texturedGlb()), null);
  assert.equal(readFabStamp(enc.encode('not a model at all, only words')), null);
});

// A new part of the page that reads model files must be looked at: does it send them anywhere? Then it has to ask src/leaving.mjs.
test('the parts of the page that read model files are these, and each one that passes them on asks the guard', () => {
  const dir = new URL('../site/editor/', import.meta.url);
  const readers = readdirSync(dir).filter((f) => f.endsWith('.js') && /\b(getModelFile|listModels)\b/.test(readFileSync(new URL(f, dir), 'utf8'))).sort();
  assert.deepEqual(readers, ['bundle-actions.js', 'clipstore.js', 'glbimport-panel.js', 'library-panel.js', 'live-files.js', 'person-model.js' /* updated: the posable person only draws the kept model, it sends nothing */, 'person-pick.js' /* updated: chooses a kept model for a person; reads it, sends nothing */, 'worldcheck-panel.js']);
  for (const f of ['bundle-actions.js', 'glbimport-panel.js', 'library-panel.js', 'live-files.js']) assert.match(readFileSync(new URL(f, dir), 'utf8'), /from '\.\/src\/leaving\.mjs'/, f);
  // everybody who makes a world file says where it is going
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) for (const m of readFileSync(new URL(f, dir), 'utf8').matchAll(/(?<!function )\bbundleOf\(([^)]*)\)/g)) assert.match(m[1], /,/, `${f}: bundleOf(${m[1]})`);
});

test('a share link keeps the origin, names the Fab models and asks for their files; so does a world received from one', () => {
  const back = fragmentToWorld(worldToFragment(world()));
  assert.deepEqual(back.layers.build.items[0].origin, { from: 'fab', name: 'Old Crate' });
  assert.match(back.shareNotice, /Fab models in this world: Old Crate\. Fab lets you share/);
  const onlyFab = placed('F', [item('model-1', HASH, 'Old Crate', { from: 'fab', name: 'Old Crate' })]);
  assert.match(fragmentToWorld(worldToFragment(onlyFab)).shareNotice, /labelled box until they pick the same file/);
  assert.equal(mayLeave('room', { world: back, hash: HASH }).send, false, 'the receiving side does not pass it on either');
});

test('Check my world names the Fab models with the sentence', () => {
  const rows = checkWorld(world()).rows, row = rows.find((r) => r.id === 'fab');
  assert.equal(row.why, `From Fab: Old Crate. ${FAB_SENTENCE}`);
  assert.ok(!rows.some((r) => r.id === 'free-assets'), 'it does not also say there are no free assets');
  assert.ok(!checkWorld(createWorld('x')).rows.some((r) => r.id === 'fab'));
});

test('typed words open the Fab tab with the words filled in', () => {
  for (const [s, words] of [['bring a chair from fab', 'chair'], ['find a megascans rock', 'rock'], ['Please get an old wooden crate from Quixel Megascans.', 'old wooden crate'],
    ['search fab for mossy rock', 'mossy rock'], ['open fab', ''], ['find some megascans', ''], ['add a rock from the fab tab', 'rock'], ['show me megascans', '']]) {
    assert.deepEqual(assetQuery(s), { kind: 'fab', words }, s);
  }
  for (const s of ['make it look fab', 'that is fab', 'add a fabric tent', 'add a fab house']) assert.notEqual(assetQuery(s)?.kind, 'fab', s);
  assert.deepEqual(assetQuery('find a wooden table'), { kind: 'thing', words: 'wooden table' });
  assert.match(assetQueryNote({ kind: 'fab', words: 'rock' }), /“rock”.*press Search Fab/);
  assert.equal(pickTool('open the fab tab')?.tool.id, 'fab');
});

// ---------- zips ----------
const blob = (entries) => new Blob([zipStore(entries.map(([name, data]) => ({ name, data: typeof data === 'string' ? enc.encode(data) : data })))]);
const CAP = 10 * 1024 * 1024;
const open = (entries, cap = CAP) => openModelZip(blob(entries), { cap });
const gltfParts = () => {
  const { json, bin } = parseGlb(texturedGlb());
  const view = json.bufferViews[json.images[0].bufferView];
  const png = bin.slice(view.byteOffset, view.byteOffset + view.byteLength);
  json.images = [{ uri: 'textures/colour%20map.png' }];
  json.buffers = [{ uri: 'crate.bin', byteLength: bin.length }];
  return { json, bin: new Uint8Array(bin), png };
};
// one deflated or stored entry, written by hand so the flags and sizes can lie
function rawZip({ name = 'a.glb', data, method = 0, flags = 0, size = data.length, count = 1 }) {
  const n = enc.encode(name), local = new Uint8Array(30 + n.length + data.length), lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true); lv.setUint16(26, n.length, true); local.set(n, 30); local.set(data, 30 + n.length);
  const cd = new Uint8Array(46 + n.length), cv = new DataView(cd.buffer);
  cv.setUint32(0, 0x02014b50, true); cv.setUint16(8, flags, true); cv.setUint16(10, method, true); cv.setUint32(20, data.length, true); cv.setUint32(24, size, true); cv.setUint16(28, n.length, true); cd.set(n, 46);
  const end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, count, true); ev.setUint16(10, count, true); ev.setUint32(12, cd.length, true); ev.setUint32(16, local.length, true);
  return new Blob([local, cd, end]);
}

test('a zip holding one .glb, in nested folders, with junk beside it', async () => {
  const glb = texturedGlb();
  const r = await open([['__MACOSX/a/._x.glb', 'junk'], ['deep/er/Crate_high.glb', glb], ['deep/.DS_Store', 'x'], ['readme.txt', 'hello']]);
  assert.deepEqual(r.files.map((f) => f.name), ['Crate_high.glb']);
  assert.deepEqual(new Uint8Array(await r.files[0].arrayBuffer()), glb);
});

test('a packed (deflated) entry is unpacked, and one that lies about its size is stopped', async () => {
  const glb = texturedGlb(), data = new Uint8Array(deflateRawSync(glb));
  const r = await openModelZip(rawZip({ data, method: 8, size: glb.length }), { cap: CAP });
  assert.deepEqual(new Uint8Array(await r.files[0].arrayBuffer()), glb);
  const bomb = new Uint8Array(deflateRawSync(new Uint8Array(5 * 1024 * 1024)));
  await assert.rejects(openModelZip(rawZip({ data: bomb, method: 8, size: 100 }), { cap: CAP }), /damaged/);
  await assert.rejects(openModelZip(rawZip({ data: bomb, method: 8, size: 5 * 1024 * 1024 }), { cap: 1024 * 1024 }), /too large for this device/);
});

test('a zip with a .gltf, its .bin and pictures becomes one .glb', async () => {
  const { json, bin, png } = gltfParts();
  const r = await open([['m/crate.gltf', JSON.stringify(json)], ['m/crate.bin', bin], ['m/textures/colour map.png', png]]);
  assert.deepEqual(r.files.map((f) => f.name), ['crate.glb']);
  assert.deepEqual(r.notes, []);
  const read = readModel(new Uint8Array(await r.files[0].arrayBuffer()), 'crate.glb');
  assert.equal(read.ok, true, read.message);
  assert.deepEqual(imageBytes(parseGlb(read.glb).json, parseGlb(read.glb).bin, 0), png);
});

test('a picture the page cannot read is left out with a sentence, and nothing points at it any more', async () => {
  const { json, bin, png } = gltfParts();
  json.images = [{ uri: 'n.exr' }, { uri: 'textures/colour%20map.png' }, { uri: 'gone.png' }];
  json.textures = [{ source: 0 }, { source: 1 }, { source: 2 }];
  json.materials = [{ pbrMetallicRoughness: { baseColorTexture: { index: 1 }, metallicRoughnessTexture: { index: 0 } }, normalTexture: { index: 0 }, occlusionTexture: { index: 2 } }];
  const r = await open([['crate.gltf', JSON.stringify(json)], ['crate.bin', bin], ['textures/colour map.png', png], ['n.exr', 'x']]);
  assert.match(r.notes[0], /1 picture of a kind this page cannot read \(such as EXR or TIFF\) was left out\./);
  assert.match(r.notes[1], /not in the zip: gone\.png/);
  const out = parseGlb(new Uint8Array(await r.files[0].arrayBuffer())).json;
  assert.equal(out.images.length, 1); assert.deepEqual(out.textures, [{ source: 0 }]);
  assert.deepEqual(out.materials[0], { pbrMetallicRoughness: { baseColorTexture: { index: 0 } } });
});

test('an OBJ or FBX travels with its pictures; unreadable ones are named', async () => {
  const r = await open([['x/a.obj', 'v 0 0 0'], ['x/a.mtl', 'newmtl a'], ['x/t.png', PNG], ['other/t.png', 'not this one'], ['x/n.tif', 'x']]);
  assert.deepEqual(r.files.map((f) => f.name), ['a.obj', 'a.mtl', 't.png']);
  assert.equal(r.files[2].size, PNG.length, 'the picture in the model\'s own folder wins');
  assert.match(r.notes[0], /1 picture of a kind/);
});

test('zips that are refused: two models, none, locked, ZIP64, paths out, too many entries, damaged', async () => {
  await assert.rejects(open([['a.glb', 'x'], ['b/b.fbx', 'y']]), /holds 2 models \(a\.glb, b\.fbx\)/);
  await assert.rejects(open([['a.txt', 'x']]), /holds no model/);
  await assert.rejects(open([['inner.zip', 'x']]), /another zip inside/);
  await assert.rejects(listZip(rawZip({ data: enc.encode('x'), flags: 1 })), /locked with a password/);
  await assert.rejects(listZip(rawZip({ data: enc.encode('x'), method: 99 })), /locked with a password/);
  await assert.rejects(listZip(rawZip({ data: enc.encode('x'), size: 0xffffffff })), /ZIP64/);
  await assert.rejects(listZip(rawZip({ data: enc.encode('x'), count: 0xffff })), /ZIP64/);
  await assert.rejects(listZip(rawZip({ data: enc.encode('x'), count: MAX_ZIP_ENTRIES + 1 })), /too many files/);
  for (const name of ['../a.glb', 'a/../../b.glb', '/a.glb', 'C:/a.glb', 'a\\..\\..\\b.glb']) await assert.rejects(listZip(rawZip({ name, data: enc.encode('x') })), /outside itself/, name);
  await assert.rejects(listZip(new Blob(['this is not a zip file at all, only words'])), /damaged/);
  await assert.rejects(openModelZip(rawZip({ data: enc.encode('x'), method: 12 }), { cap: CAP }), /cannot open/);
  const { json } = gltfParts();
  await assert.rejects(open([['crate.gltf', JSON.stringify(json)]]), /\.bin file\) is missing/);
  json.buffers[0].uri = '../../etc/passwd';
  await assert.rejects(open([['crate.gltf', JSON.stringify(json)]]), /missing from the zip/);
});

test('a path written in a .gltf stays inside the zip', () => {
  assert.equal(besidePath('a/b', '../t/x%20y.png'), 'a/t/x y.png');
  assert.equal(besidePath('', './x.bin'), 'x.bin');
  for (const bad of ['../x', 'https://e.com/x', '/x', 'file:x']) assert.equal(besidePath('', bad), null, bad);
});

// ---------- making pictures smaller ----------
test('the numbers: how large a file is opened, and pictures are never made bigger', () => {
  const MB = 1048576;
  assert.deepEqual([undefined, 0.5, 2, 4, 8].map((m) => capFor(m) / MB), [200, 100, 100, 200, 300]);
  assert.ok([undefined, 0.25, 8].every((m) => capFor(m) > MAX_MODEL_BYTES));
  assert.deepEqual(WIDTHS, [2048, 1024]);
  assert.deepEqual(targetSize(4096, 4096, 2048), [2048, 2048]);
  assert.deepEqual(targetSize(1024, 8192, 2048), [256, 2048]);
  assert.equal(targetSize(1024, 1024, 2048), null);
  assert.equal(targetSize(2048, 100, 2048), null);
  assert.match(shrunkText(156 * MB, 30 * MB, 2048), /^It was 156 MB, over the 50 MB.*2048 pixels wide\); it is now 30 MB\.$/);
});

test('what each picture is for, replacing pictures, and straightening a normal map', () => {
  const json = { textures: [{ source: 0 }, { source: 1 }, { source: 2 }], images: [{}, {}, {}], materials: [{ normalTexture: { index: 1 }, pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 2 } } }] };
  assert.deepEqual(imageRoles(json), [{ colour: true, normal: false, data: false }, { colour: false, normal: true, data: false }, { colour: false, normal: false, data: true }]);
  const before = parseGlb(texturedGlb()), small = new Uint8Array([1, 2, 3, 4, 5]);
  const after = parseGlb(replaceImages(before.json, before.bin, new Map([[0, { bytes: small, mimeType: 'image/jpeg' }]])));
  assert.deepEqual(imageBytes(after.json, after.bin, 0), small);
  assert.equal(after.json.images[0].mimeType, 'image/jpeg');
  for (const [i, v] of before.json.bufferViews.slice(0, 4).entries()) assert.deepEqual(after.bin.slice(after.json.bufferViews[i].byteOffset, after.json.bufferViews[i].byteOffset + v.byteLength), before.bin.slice(v.byteOffset, v.byteOffset + v.byteLength));
  const px = renormalise(new Uint8ClampedArray([128, 128, 200, 255]));
  assert.deepEqual([...px], [128, 128, 255, 255]);
  assert.equal(hasAlpha(new Uint8ClampedArray([0, 0, 0, 255])), false);
  assert.equal(hasAlpha(new Uint8ClampedArray([0, 0, 0, 254])), true);
});

test('a file with the name Fab gives its downloads is known as one, and its scan code is not shown', () => {
  for (const n of ['industrial_miscellaneous_military_crate_wood_old_03_wlkice0_high.glb', 'industrial_miscellaneous_military_crate_wood_old_03_wlkice0_gltf_mid.zip', 'wooden_chair_old_uknkaffaw_raw (2).glb']) assert.equal(looksLikeFab(n), true, n);
  for (const n of ['chair.glb', 'my_chair_high.glb', 'Old_Wooden_Chair_Design_high.glb', 'old_wooden_chair_wlkice0.glb', 'old_wooden_chair_wlkice0_high.fbx', '', null]) assert.equal(looksLikeFab(n), false, String(n));
  assert.equal(tidyName('industrial_miscellaneous_military_crate_wood_old_03_wlkice0_high.glb'), 'Industrial Miscellaneous Military Crate Wood Old 03');
});
