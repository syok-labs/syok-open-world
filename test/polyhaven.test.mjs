// Free assets from Poly Haven: the service code and the saved names. No network: a stand-in answers with the trimmed recorded answers in
// test/fixtures/polyhaven/, and every file's bytes are made here (so their md5 is put into the recorded list in place of the real one).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as P from '../src/polyhaven.mjs';
import { readModel, parseGlb, countTriangles, validateModelItem, checkPlaceModel, MAX_TRIANGLES, MAX_MODEL_BYTES } from '../src/glbimport.mjs';
import { createWorld, validateWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { worldToFragment, fragmentToWorld } from '../src/share.mjs';
import { applyOperations } from '../src/ops.mjs';
import { buildScene } from '../src/editor/scene.mjs';
import { makeEnvelope, openEnvelope } from '../src/storage.mjs';

const fixture = (n) => readFileSync(new URL(`fixtures/polyhaven/${n}`, import.meta.url));
const json = (n) => JSON.parse(fixture(n));
const nodeMd5 = (b) => createHash('md5').update(b).digest('hex');
const bytes = (s) => new TextEncoder().encode(s);

test('md5 gives the known answers, also across block edges, and agrees with Node', () => {
  assert.equal(P.md5(new Uint8Array(0)), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(P.md5(bytes('abc')), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(P.md5(bytes('12345678901234567890123456789012345678901234567890123456789012345678901234567890')), '57edf4a22be3c955ac49da2e2107b67a');
  const big = Uint8Array.from({ length: 70001 }, (_, i) => (i * 131 + 7) & 255);
  for (const n of [1, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000, 70001]) assert.equal(P.md5(big.subarray(0, n)), nodeMd5(big.subarray(0, n)), `length ${n}`);
  assert.equal(P.md5(big.subarray(3, 300)), nodeMd5(big.subarray(3, 300)), 'a view that does not start at 0');
  assert.ok(P.checkMd5(bytes('abc'), '900150983CD24FB0D6963F7D28E17F72'));
  assert.ok(!P.checkMd5(bytes('abd'), '900150983cd24fb0d6963f7d28e17f72'));
  assert.ok(!P.checkMd5(bytes('abc'), undefined));
});

test('only https addresses on the three Poly Haven hosts are allowed', () => {
  for (const u of ['https://api.polyhaven.com/assets?t=hdris', 'https://dl.polyhaven.org/file/x.hdr', 'https://cdn.polyhaven.com/a.png']) assert.ok(P.allowedUrl(u), u);
  for (const u of ['http://api.polyhaven.com/x', 'https://polyhaven.com/x', 'https://api.polyhaven.com.evil.test/x', 'https://evil.test/?u=https://api.polyhaven.com',
    'https://api.polyhaven.com@evil.test/x', 'https://user@dl.polyhaven.org/x', 'https://dl.polyhaven.org:444/x', 'data:text/plain,x', '/files/x', '', null, 5]) assert.ok(!P.allowedUrl(u), String(u));
});

test('the addresses are built only from good names', () => {
  assert.equal(P.listUrl('sky'), 'https://api.polyhaven.com/assets?t=hdris');
  assert.equal(P.listUrl('textures'), 'https://api.polyhaven.com/assets?t=textures');
  assert.equal(P.filesUrl('ArmChair_01'), 'https://api.polyhaven.com/files/ArmChair_01');
  assert.equal(P.searchUrl(' wet & dry ', 'material', 9999), 'https://api.polyhaven.com/search?q=wet%20%26%20dry&type=textures&limit=100');
  assert.equal(P.thumbUrl('a-b_1'), 'https://cdn.polyhaven.com/asset_img/thumbs/a-b_1.png?width=256&height=256');
  for (const id of ['', '../x', 'a/b', 'a?b', 'a.b', 'x'.repeat(51), 5, undefined]) {
    assert.throws(() => P.filesUrl(id), /not a Poly Haven asset name/, String(id));
    assert.throws(() => P.thumbUrl(id), /not a Poly Haven asset name/, String(id));
  }
  assert.throws(() => P.listUrl('music'), /not a kind/);
});

test('the lists become our entries, sorted by name', () => {
  const things = P.shapeCatalogue('models', json('assets_models.json'));
  assert.deepEqual(things.map((e) => e.name), [...things.map((e) => e.name)].sort((a, b) => a.localeCompare(b, 'en')));
  const chair = things.find((e) => e.id === 'ArmChair_01');
  assert.equal(chair.kind, 'thing'); assert.equal(chair.group, 'Furniture'); assert.equal(chair.triangles, 5626);
  assert.equal(chair.sizeMm.length, 3); assert.ok(chair.tags.includes('chair')); assert.equal(chair.thumb, P.thumbUrl('ArmChair_01'));
  const sky = P.shapeCatalogue('sky', json('assets_hdris.json'))[0];
  assert.equal(sky.kind, 'sky'); assert.ok(sky.group); assert.ok(!('triangles' in sky) && !('sizeMm' in sky));
  assert.equal(P.shapeCatalogue('material', json('assets_textures.json'))[0].kind, 'material');
  assert.deepEqual(P.shapeCatalogue('sky', { 'bad id!': {}, ok: null }), []);
  assert.ok(P.fitsImport(chair));
  assert.ok(!P.fitsImport({ triangles: MAX_TRIANGLES + 1 }));
  assert.ok(!P.fitsImport({ totalBytes: MAX_MODEL_BYTES + 1 }));
});

test('the right files are picked, with the nearest size when the asked one is missing', () => {
  const studio = json('files_studio_small_09.json');
  const two = P.pickSkyFile(studio, '2k');
  assert.equal(two.size, '2k'); assert.match(two.url, /_2k\.hdr$/); assert.equal(two.totalBytes, studio.hdri['2k'].hdr.size);
  const only = (...sizes) => ({ hdri: Object.fromEntries(sizes.map((s) => [s, studio.hdri[s]])) });
  assert.equal(P.pickSkyFile(only('1k', '8k'), '4k').size, '1k', 'smaller before larger');
  assert.equal(P.pickSkyFile(only('4k', '8k'), '2k').size, '4k', 'then the nearest larger');
  const m = P.pickMaterialFiles(json('files_aerial_asphalt_01.json'), '1k');
  assert.match(m.colour.url, /_diff_1k\.jpg$/); assert.match(m.normal.url, /_nor_gl_1k\.jpg$/); assert.match(m.arm.url, /_arm_1k\.jpg$/);
  assert.equal(m.totalBytes, m.colour.size + m.normal.size + m.arm.size);
  const chair = P.pickThingFiles(json('files_ArmChair_01.json'), '1k');
  assert.equal(chair.gltf.md5, nodeMd5(fixture('ArmChair_01_1k.gltf')));
  assert.deepEqual(chair.parts.map((p) => p.path).sort(), ['ArmChair_01.bin', 'textures/Armchair_01_arm_1k.jpg', 'textures/Armchair_01_diff_1k.jpg', 'textures/Armchair_01_nor_gl_1k.jpg']);
  assert.equal(chair.totalBytes, chair.gltf.size + chair.parts.reduce((n, p) => n + p.size, 0));
  for (const bad of [P.pickSkyFile({}, '2k'), P.pickSkyFile(null, '2k'), P.pickMaterialFiles({}, '1k'), P.pickThingFiles({ gltf: {} }, '1k'),
    P.pickSkyFile({ hdri: { '2k': { hdr: { url: 'https://evil.test/a.hdr', md5: 'a'.repeat(32), size: 1 } } } }, '2k')]) {
    assert.equal(bad.ok, false); assert.match(bad.message, /Poly Haven/);
  }
});

// A 1x1 PNG, made here.
const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpUVQAAAABJRU5ErkJggg==', 'base64'));
const triangle = () => new Uint8Array(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
const tiny = () => ({
  asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
  materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }], textures: [{ source: 0 }],
  images: [{ uri: 'textures/a%20b.png' }],
  accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
  bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }], buffers: [{ uri: 'a.bin', byteLength: 36 }],
});
const aligned = (json) => json.bufferViews.every((v) => v.buffer === 0 && v.byteOffset % 4 === 0);

test('packGlb makes one self-contained .glb that the importer reads', () => {
  const given = tiny(), parts = new Map([['a.bin', triangle()], ['textures/a b.png', PNG]]);
  const glb = P.packGlb(given, parts);
  assert.deepEqual(given, tiny(), 'the description handed in is not changed');
  assert.deepEqual(P.packGlb(tiny(), parts), glb, 'the same input gives the same bytes');
  const read = readModel(glb, 'tiny.glb');
  assert.ok(read.ok, read.message); assert.equal(read.triangles, 1); assert.equal(read.glb, glb, 'nothing left to rewrite');
  const { json: out, bin } = parseGlb(glb);
  assert.ok(aligned(out)); assert.equal(out.buffers.length, 1); assert.ok(!('uri' in out.buffers[0]));
  assert.ok(!('uri' in out.images[0])); assert.equal(out.images[0].mimeType, 'image/png');
  const v = out.bufferViews[out.images[0].bufferView];
  assert.deepEqual(bin.subarray(v.byteOffset, v.byteOffset + v.byteLength), PNG);
  assert.deepEqual(bin.subarray(0, 36), triangle());
  assert.throws(() => P.packGlb(tiny(), new Map([['a.bin', triangle()]])), /Part of that model is missing/);
  assert.throws(() => P.packGlb(tiny(), new Map([['a.bin', new Uint8Array(8)], ['textures/a b.png', PNG]])), /damaged/);
});

test('the recorded ArmChair description packs with stand-in bytes of the right length', () => {
  const gltf = JSON.parse(fixture('ArmChair_01_1k.gltf'));
  const parts = new Map([['ArmChair_01.bin', new Uint8Array(gltf.buffers[0].byteLength)], ...gltf.images.map((i, n) => [i.uri, PNG.slice(0, PNG.length - n)])]);
  const read = readModel(P.packGlb(gltf, parts), 'ArmChair_01.glb');
  assert.ok(read.ok, read.message); assert.equal(read.triangles, 5626);
  const out = parseGlb(read.glb).json;
  assert.ok(aligned(out)); assert.ok(out.images.every((i) => i.mimeType === 'image/jpeg' && !i.uri && out.bufferViews[i.bufferView]));
  assert.equal(countTriangles(out), 5626);
});

// ---- the service, stood in for ----
// The recorded file lists with every file's md5 and size set to those of the stand-in bytes made for it.
function service() {
  const asked = [], store = new Map(), pages = new Map(), state = { time: 1_000_000, down: false };
  const standIn = (f, content) => { f.md5 = nodeMd5(content); f.size = content.length; pages.set(f.url, content); };
  const sky = json('files_studio_small_09.json');
  for (const [size, v] of Object.entries(sky.hdri)) standIn(v.hdr, bytes(`sky ${size}`));
  const mat = json('files_aerial_asphalt_01.json');
  for (const size of ['1k', '2k']) for (const name of ['Diffuse', 'nor_gl', 'arm']) standIn(mat[name][size].jpg, bytes(`map ${name}${size === '1k' ? ' small' : ''}`));
  const chair = json('files_ArmChair_01.json'), text = fixture('ArmChair_01_1k.gltf').toString(), gltf = JSON.parse(text);
  for (const size of ['1k', '2k']) {   // the 2K file differs from the recorded 1K one in the names of its pictures only
    const top = chair.gltf[size].gltf;
    standIn(top, new Uint8Array(Buffer.from(text.replaceAll('_1k.', `_${size}.`))));
    for (const [path, f] of Object.entries(top.include)) standIn(f, path.endsWith('.bin') ? new Uint8Array(gltf.buffers[0].byteLength) : new Uint8Array([0xff, 0xd8, path.length]));
  }
  const api = (p, v) => pages.set(`https://api.polyhaven.com${p}`, bytes(JSON.stringify(v)));
  api('/files/studio_small_09', sky); api('/files/aerial_asphalt_01', mat); api('/files/ArmChair_01', chair);
  for (const t of ['hdris', 'textures', 'models']) api(`/assets?t=${t}`, json(`assets_${t}.json`));
  api('/search?q=beach&type=textures&limit=50', { results: [{ slug: 'aerial_beach_02', score: 1 }, { slug: 'gone', score: 1 }, { slug: 'aerial_beach_01', score: 2 }] });
  const get = async (url, init) => {
    asked.push(url);
    assert.equal(init.method, 'GET'); assert.equal(init.credentials, 'omit'); assert.ok(!('referrerPolicy' in init), 'the Referer names this app, as the terms ask');
    if (state.down) throw new TypeError('offline');
    const body = pages.get(url);
    return { ok: !!body, status: body ? 200 : 404, url, arrayBuffer: async () => body.slice().buffer };
  };
  const make = (over = {}) => P.createPolyhaven({ fetch: get, keepGet: async (k) => store.get(k), keepPut: async (k, v) => { store.set(k, v); }, now: () => state.time, ...over });
  return { asked, store, pages, state, make, api, sky, mat, chair };
}

test('a sky, a material and a thing arrive checked, are kept, and are not downloaded again', async () => {
  const s = service(), ph = s.make(), told = [];
  const sky = await ph.sky('studio_small_09', '2k', { onStart: (n) => told.push(n) });
  assert.ok(sky.ok, sky.message); assert.equal(sky.size, '2k'); assert.deepEqual(sky.bytes, bytes('sky 2k')); assert.deepEqual(told, [6]);
  assert.ok(s.store.has(`ph-${nodeMd5(bytes('sky 2k'))}`), 'kept under its md5');
  const m = await ph.material('aerial_asphalt_01');
  assert.ok(m.ok, m.message); assert.equal(m.size, '2k'); assert.deepEqual([m.colour, m.normal, m.arm], [bytes('map Diffuse'), bytes('map nor_gl'), bytes('map arm')]);
  const t = await ph.thing('ArmChair_01');
  assert.ok(t.ok, t.message); assert.equal(t.triangles, 5626); assert.equal(t.name, 'ArmChair 01', 'from the id until the list is kept');
  assert.deepEqual(t.origin, { from: 'polyhaven', id: 'ArmChair_01', size: '2k' });
  assert.ok(readModel(t.glb, 'a.glb').ok);
  await ph.catalogue('thing');
  assert.equal((await ph.thing('ArmChair_01')).name, 'Arm Chair 01');
  // the same again, also from a new page, asks nothing and works with the service gone
  const before = s.asked.length;
  s.state.down = true; s.state.time += 2 * P.LIST_AGE_MS;
  const again = s.make(), sizes = [];
  assert.deepEqual((await again.sky('studio_small_09', '2k', { onStart: (n) => sizes.push(n) })).bytes, bytes('sky 2k'));
  assert.deepEqual((await again.thing('ArmChair_01')).glb, t.glb, 'the same bytes, so the same model id');
  assert.ok((await again.material('aerial_asphalt_01')).ok);
  assert.deepEqual(sizes, [], 'nothing to download, so nothing to announce');
  assert.ok(s.asked.slice(before).every((u) => u.startsWith('https://api.polyhaven.com/files/')), 'only the old file lists were asked for again');
});

test('the list is kept for 12 hours, then asked for again', async () => {
  const s = service(), ph = s.make();
  const first = await ph.catalogue('sky');
  assert.ok(first.ok); assert.equal(first.entries.length, 4);
  s.state.time += P.LIST_AGE_MS - 1; await ph.catalogue('sky');
  assert.equal(s.asked.length, 1);
  s.state.time += 2; await ph.catalogue('sky');
  assert.equal(s.asked.length, 2);
  s.state.down = true; s.state.time += 2 * P.LIST_AGE_MS;
  assert.equal((await ph.catalogue('sky')).entries.length, 4, 'an old list is better than none');
});

test('search keeps the order the service gives and leaves out what the list does not hold', async () => {
  const s = service(), ph = s.make();
  const r = await ph.search('beach', 'material');
  assert.ok(r.ok, r.message); assert.deepEqual(r.entries.map((e) => e.id), ['aerial_beach_02', 'aerial_beach_01']);
  assert.equal((await ph.search('  ', 'material')).entries.length, 4);
});

test('failures come back as plain words, and damaged bytes are never kept or handed on', async () => {
  const s = service(), ph = s.make();
  s.pages.set(s.sky.hdri['1k'].hdr.url, bytes('something else'));
  const damaged = await ph.sky('studio_small_09', '1k');
  assert.equal(damaged.ok, false); assert.match(damaged.message, /arrived damaged/);
  assert.ok(![...s.store.keys()].some((k) => /^ph-[0-9a-f]{32}$/.test(k)));
  assert.match((await ph.thing('no_such_thing')).message, /no longer has that/);
  assert.match((await ph.material('../etc')).message, /not a Poly Haven asset name/);
  assert.match((await ph.catalogue('music')).message, /not a kind/);
  s.state.down = true;
  assert.match((await ph.catalogue('sky')).message, /could not be reached/);
  // an address off the list is never asked, whatever the service says
  const other = service();
  other.api('/files/evil', { gltf: { '1k': { gltf: { url: 'https://evil.test/a.gltf', md5: 'a'.repeat(32), size: 1 } } } });
  assert.equal((await other.make().thing('evil')).ok, false);
  assert.ok(other.asked.every(P.allowedUrl));
  // sent somewhere else
  const moved = P.createPolyhaven({ fetch: async () => ({ ok: true, status: 200, url: 'https://evil.test/x', arrayBuffer: async () => new ArrayBuffer(0) }) });
  assert.match((await moved.catalogue('sky')).message, /somewhere else/);
  const busy = P.createPolyhaven({ fetch: async (url) => ({ ok: false, status: 429, url }) });
  assert.match((await busy.search('x', 'sky')).message, /busy/);
});

test('a keep store that fails does not stop the asset, and a too big thing is refused before it is downloaded', async () => {
  const s = service();
  const broken = s.make({ keepGet: async () => { throw new Error('no'); }, keepPut: async () => { throw new Error('full'); } });
  assert.ok((await broken.material('aerial_asphalt_01')).ok);
  const big = json('files_ArmChair_01.json');
  for (const size of ['1k', '2k']) big.gltf[size].gltf.include['ArmChair_01.bin'].size = MAX_MODEL_BYTES;
  s.api('/files/huge', big);
  const before = s.asked.length, r = await s.make().thing('huge');
  assert.match(r.message, /too large/); assert.equal(s.asked.length, before + 1);
  // too large only with its sharp pictures: the lighter ones are taken, and the item remembers which
  s.chair.gltf['2k'].gltf.include['ArmChair_01.bin'].size = MAX_MODEL_BYTES;
  s.api('/files/heavy', s.chair);
  const light = await s.make().thing('heavy');
  assert.ok(light.ok, light.message); assert.equal(light.origin.size, '1k');
});

test('2K pictures are the default; a small device, or a world with many sharp things, gets 1K', () => {
  const placed = (n, size = '2k') => Array.from({ length: n }, (_, i) => ({ origin: { from: 'polyhaven', id: `t${i}`, size } }));
  for (const gb of [undefined, 8, 16]) { assert.equal(P.thingSize(gb), '2k'); assert.equal(P.materialSize(gb), '2k'); }
  for (const gb of [0.5, 2, 4]) { assert.equal(P.thingSize(gb), '1k'); assert.equal(P.materialSize(gb), '1k'); }
  assert.equal(P.thingSize(16, placed(P.MANY_SHARP - 1)), '2k'); assert.equal(P.thingSize(16, placed(P.MANY_SHARP)), '1k');
  assert.equal(P.thingSize(16, placed(40, '1k')), '2k', 'light ones do not count');
  assert.equal(P.thingSize(16, [...Array(40)].flatMap(() => placed(1))), '2k', 'copies share their pictures'); assert.equal(P.thingSize(16, [{}, { model: {} }]), '2k', 'own models do not count');
});

test('a kept file list that no longer matches the files is asked for once more', async () => {
  const s = service(), ph = s.make();
  await ph.sky('studio_small_09', '1k');
  s.store.delete(`ph-${nodeMd5(bytes('sky 1k'))}`);
  const next = bytes('a newer sky'), f = s.sky.hdri['1k'].hdr;
  Object.assign(f, { md5: nodeMd5(next), size: next.length });
  s.pages.set(f.url, next); s.api('/files/studio_small_09', s.sky);
  const r = await ph.sky('studio_small_09', '1k');
  assert.ok(r.ok, r.message); assert.deepEqual(r.bytes, next);
});

// ---- what a saved world may carry ----
const HASH = 'a'.repeat(64);
const model = { hash: HASH, name: 'Arm Chair 01', size: 100 };
const origin = { from: 'polyhaven', id: 'ArmChair_01', size: '1k' };
const picture = { from: 'polyhaven', id: 'studio_small_09', size: '2k', turn: -90 };
function carrying() {
  const w = createWorld('assets');
  w.sky = { hour: 15, weather: 'clear', amount: 1, picture: { ...picture } };
  w.layers.build.items.push({ id: 'h', kind: 'house', position: [0, 0, 0], texture: 'ph:aerial_asphalt_01' },
    { id: 'm', kind: 'model', position: [2, 0, 0], model: { ...model }, origin: { ...origin } });
  return w;
}

test('a world may carry a sky photo, a surface texture and where a model came from', () => {
  const w = carrying();
  assert.deepEqual(validateWorld(w), []);
  assert.deepEqual(loadWorld(saveWorld(w)), w);
  assert.deepEqual(openEnvelope(makeEnvelope(w)), w);
  const shared = fragmentToWorld(worldToFragment(w), { remix: false });
  assert.deepEqual(shared.sky, w.sky); assert.deepEqual(shared.layers, w.layers);
  for (const size of ['1k', '2k', '4k']) assert.equal(P.checkSkyPicture({ from: 'polyhaven', id: 'a', size }), null);
  assert.equal(P.textureId(P.textureRef('a-1')), 'a-1');
});

test('bad saved values are refused with a plain message', () => {
  const errors = (change) => { const w = carrying(); change(w); return validateWorld(w).join('; '); };
  for (const bad of [null, 'x', [], { ...picture, from: 'web' }, { ...picture, id: '../a' }, { ...picture, id: undefined }, { ...picture, size: '8k' },
    { ...picture, size: undefined }, { ...picture, turn: 181 }, { ...picture, turn: -181 }, { ...picture, turn: '0' }, { ...picture, turn: NaN }, { ...picture, url: 'https://x' }]) {
    assert.match(errors((w) => { w.sky.picture = bad; }), /sky\.picture/, JSON.stringify(bad));
  }
  for (const bad of ['ph:', 'ph:a/b', 'aerial', 'ph:' + 'x'.repeat(51), 5, null, 'PH:a']) assert.match(errors((w) => { w.layers.build.items[0].texture = bad; }), /texture must look like/, String(bad));
  assert.match(errors((w) => { w.layers.events.items.push({ id: 'e', kind: 'note', texture: 'ph:a' }); }), /textures are only for/);
  for (const bad of [null, { ...origin, from: 'x' }, { ...origin, id: 'a b' }, { ...origin, size: 'big' }, { ...origin, size: undefined }, { ...origin, url: 'x' }]) {
    assert.match(errors((w) => { w.layers.build.items[1].origin = bad; }), /model origin/, JSON.stringify(bad));
  }
});

// updated: a surface texture is drawn now (src/assetsurfaces.mjs); the sky photo and the model origin still draw nothing.
test('only the surface texture changes the scene: the sky photo and the model origin draw nothing', () => {
  const w = carrying(), plain = carrying();
  delete plain.sky.picture; delete plain.layers.build.items[0].texture; delete plain.layers.build.items[1].origin;
  const strip = (scene) => JSON.parse(JSON.stringify(scene, (k, v) => (k === 'texture' && typeof v === 'string' && v.startsWith('ph:') || k === 'origin' || k === 'pictures' ? undefined : v)));
  assert.deepEqual(strip(buildScene(w)), strip(buildScene(plain)));
  assert.match(JSON.stringify(buildScene(w)), /"pictures":\{[^}]*aerial_asphalt_01/);
  assert.ok(!JSON.stringify(buildScene(plain)).includes('"pictures"'));
});

test('changing the time or weather keeps the sky photo', () => {
  const w = applyOperations(carrying(), [{ op: 'set_sky', hour: 8, weather: 'rain' }]);
  assert.deepEqual(w.sky.picture, picture); assert.equal(w.sky.hour, 8);
  assert.ok(!('picture' in applyOperations(createWorld(), [{ op: 'set_sky', hour: 8 }]).sky));
});

test('place_model can record where a model came from, and drops it when another file takes its place', () => {
  const at = (w) => w.layers.build.items[0];
  const apply = (w, ops) => applyOperations(w, ops, { internal: true });
  let w = applyOperations(createWorld(), [{ op: 'place_model', id: 'm', model, position: [0, 0, 0], origin }], { internal: true });
  assert.deepEqual(at(w).origin, origin); assert.equal(validateModelItem(at(w)), null);
  w = apply(w, [{ op: 'place_model', id: 'm', change: true, model: { ...model, name: 'Chair' }, rotationY: 90 }]);
  assert.deepEqual(at(w).origin, origin, 'the same file keeps it');
  const other = { ...model, hash: 'b'.repeat(64) };
  assert.ok(!('origin' in at(apply(w, [{ op: 'place_model', id: 'm', change: true, model: other }]))));
  assert.deepEqual(at(apply(w, [{ op: 'place_model', id: 'm', change: true, model: other, origin: { ...origin, size: '2k' } }])).origin.size, '2k');
  assert.ok(!('origin' in at(apply(w, [{ op: 'place_model', id: 'm', change: true, origin: null }]))));
  assert.match(checkPlaceModel({ op: 'place_model', id: 'm', model, position: [0, 0, 0], origin: null }), /origin/);
  assert.match(checkPlaceModel({ op: 'place_model', id: 'm', change: true, origin: { ...origin, id: '' } }), /origin/);
});
