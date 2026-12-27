import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { ply, splat, ksplat } from './helpers/synthetic-splat.mjs';
import { inspectSplat, parsePlyHeader, parseSplatSize, parseSpzHeader, scaleFromDistance, distance, makeSplatItem, checkSplatItem, setCapturedOp, checkSplatItems, findSplatItem, describeItem, safeName, formatOf, MAX_POINTS, MAX_BYTES, HEADER_BYTES, SPLAT_ID, parseKsplatHeader, readFailure, DAMAGED_SCAN } from '../src/splatlayer.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { buildScene } from '../src/editor/scene.mjs';

const head = (b) => b.subarray(0, HEADER_BYTES);
const spz = (count, { magic = 0x5053474e, version = 2, extra = 400 } = {}) => {
  const raw = Buffer.alloc(16 + extra); raw.writeUInt32LE(magic, 0); raw.writeUInt32LE(version, 4); raw.writeUInt32LE(count, 8); raw[12] = 0; raw[13] = 12;
  return zlib.gzipSync(raw);
};

test('a synthetic .ply is read from its header only: point count, stride and header size are right', async () => {
  const p = ply(4000, 10);
  const r = await inspectSplat({ fileName: 'a.ply', head: head(p), size: p.length });
  assert.equal(r.ok, true); assert.equal(r.format, 'ply'); assert.equal(r.count, 3969); assert.equal(r.stride, 56);
  assert.equal(p.length, r.headerBytes + 3969 * 56);
  assert.match(r.message, /3,969 points/);
});
test('a .splat is read from its size alone (32 bytes per point); a wrong size is refused', async () => {
  const s = splat(4000, 10);
  const r = await inspectSplat({ fileName: 'a.SPLAT', head: head(s), size: s.length });
  assert.equal(r.ok, true); assert.equal(r.format, 'splat'); assert.equal(r.count, 3969);
  assert.equal(parseSplatSize(32 * 500 + 1).ok, false); assert.match(parseSplatSize(32 * 500 + 1).message, /multiple of 32/);
  assert.equal(parseSplatSize(0).ok, false);
});
test('.spz: only the first 16 bytes after unzipping are read; bad magic, bad version, wrong gzip marker are refused', async () => {
  const z = spz(5000);
  const r = await inspectSplat({ fileName: 'a.spz', head: z, size: z.length });
  assert.equal(r.ok, true); assert.equal(r.count, 5000); assert.equal(r.version, 2);
  assert.equal((await inspectSplat({ fileName: 'a.spz', head: spz(5000, { magic: 1 }), size: 400 })).ok, false);
  assert.match((await inspectSplat({ fileName: 'a.spz', head: spz(5000, { version: 9 }), size: 400 })).message, /version 9/);
  assert.match((await inspectSplat({ fileName: 'a.spz', head: Buffer.from('not gzip at all'), size: 15 })).message, /gzip/);
  assert.equal((await inspectSplat({ fileName: 'a.spz', head: z.subarray(0, 12), size: z.length })).ok, false, 'a cut header is refused, not guessed');
});
test('a gzip bomb in an .spz is never unzipped past 16 bytes (a 200 MB zero file is refused fast, by size or magic)', async () => {
  const bomb = zlib.gzipSync(Buffer.alloc(200 * 1024 * 1024), { level: 1 });
  const t0 = Date.now();
  const r = await inspectSplat({ fileName: 'b.spz', head: head(bomb), size: bomb.length });
  assert.equal(r.ok, false); assert.ok(Date.now() - t0 < 3000, 'did not unzip the whole thing');
});
test('limits: too many points, too few, too large, empty, wrong extension, all refused with a reason', async () => {
  assert.match((await inspectSplat({ fileName: 'a.spz', head: spz(MAX_POINTS + 1), size: 1000 })).message, /limit is 3,000,000/);
  assert.match((await inspectSplat({ fileName: 'a.spz', head: spz(10), size: 1000 })).message, /at least 100/);
  assert.match((await inspectSplat({ fileName: 'a.splat', head: Buffer.alloc(10), size: MAX_BYTES + 32 })).message, /limit is 500 MB/);
  assert.match((await inspectSplat({ fileName: 'a.ply', head: Buffer.alloc(0), size: 0 })).message, /empty/);
  assert.match((await inspectSplat({ fileName: 'a.obj', head: Buffer.alloc(8), size: 8 })).message, /Pick a \.ply/);
  assert.equal(formatOf('x.tar.ply'), 'ply'); assert.equal(formatOf('noext'), null);
});
test('.ply headers that are not Gaussian splats or are hostile are refused', () => {
  const mk = (hdr, body = 0) => { const b = Buffer.concat([Buffer.from(hdr), Buffer.alloc(body)]); return parsePlyHeader(b, b.length); };
  const props = ['x', 'y', 'z', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3', 'opacity'].map((p) => `property float ${p}`).join('\n');
  assert.equal(mk(`ply\nformat binary_little_endian 1.0\nelement vertex 200\n${props}\nend_header\n`, 200 * 44).ok, true);
  assert.match(mk(`ply\nformat ascii 1.0\nelement vertex 200\n${props}\nend_header\n`).message, /binary little-endian/);
  assert.match(mk(`ply\nformat binary_big_endian 1.0\nelement vertex 200\n${props}\nend_header\n`).message, /binary little-endian/);
  assert.match(mk(`ply\nformat binary_little_endian 1.0\nelement vertex 200\nproperty float x\nproperty float y\nproperty float z\nend_header\n`, 2400).message, /plain point cloud/);
  assert.match(mk(`ply\nformat binary_little_endian 1.0\nelement vertex 200\nproperty list uchar int vertex_index\n${props}\nend_header\n`).message, /list properties/);
  assert.match(mk(`ply\nformat binary_little_endian 1.0\nelement vertex 99999999999\n${props}\nend_header\n`).message, /limit is 3,000,000/);
  assert.match(mk(`ply\nformat binary_little_endian 1.0\nelement vertex 200\n${props}\nend_header\n`, 100).message, /cut off or damaged/, 'header promises more bytes than the file has');
  assert.match(mk(`ply\nformat binary_little_endian 1.0\nelement vertex 200\n${props}\n`).message, /no complete header/);
  assert.match(mk(`ply\nformat binary_little_endian 1.0\nelement face 200\n${props}\nend_header\n`).message, /vertex/);
  assert.match(mk('hello world').message, /not a \.ply/);
  assert.match(mk(`ply\nformat binary_little_endian 1.0\nelement vertex 200\nproperty weird x\nend_header\n`).message, /property type/);
  assert.match(mk(`ply\nformat binary_little_endian 1.0\nelement vertex -5\n${props}\nend_header\n`).message, /whole number/);
});
test('a header larger than the 64 KB window is not read past it', () => {
  const junk = 'comment ' + 'x'.repeat(70000) + '\n';
  const b = Buffer.from(`ply\nformat binary_little_endian 1.0\n${junk}element vertex 200\nend_header\n`);
  assert.equal(parsePlyHeader(b.subarray(0, HEADER_BYTES), b.length).ok, false);
});
test('real scale: scale = current x known / measured; absurd answers are refused, never clamped', () => {
  const r = scaleFromDistance({ measured: 2, known: 5, current: 1 });
  assert.equal(r.ok, true); assert.equal(r.scale, 2.5); assert.equal(r.factor, 2.5);
  assert.equal(scaleFromDistance({ measured: 2.5, known: 5, current: 2.5 }).scale, 5, 'measured as drawn now already includes the current scale');
  for (const bad of [{ measured: 2, known: 0 }, { measured: 2, known: -1 }, { measured: 2, known: 5000 }, { measured: 2, known: NaN }, { measured: 0, known: 5 }, { measured: 1e-9, known: 5 }, { measured: NaN, known: 5 }, { measured: 2, known: 0.01 }]) assert.equal(scaleFromDistance(bad).ok, false, JSON.stringify(bad));
  assert.match(scaleFromDistance({ measured: 1e-3, known: 900 }).message, /over 1000/);
  assert.match(scaleFromDistance({ measured: 1e5, known: 1 }).message, /under 0\.01/);
  assert.match(scaleFromDistance({ measured: 2, known: 5, current: 0 }).message, /current scale/);
  assert.equal(distance([0, 0, 0], [3, 4, 0]), 5); assert.ok(Number.isNaN(distance([0, 0], [1, 1, 1])));
});
test('the world item: label captured, credit required, no folders in the name, scale and count ranges, one item, ground layer only', () => {
  const ok = makeSplatItem({ fileName: 'C:\\users\\me\\kitchen.ply', format: 'ply', count: 5000 });
  assert.equal(ok.fileName, 'kitchen.ply'); assert.equal(ok.label, 'captured'); assert.equal(ok.scaleSet, false); assert.equal(ok.id, SPLAT_ID);
  assert.match(ok.credit.source, /own capture/);
  const bad = (patch) => checkSplatItem({ ...ok, ...patch });
  assert.equal(checkSplatItem(ok), null);
  assert.match(bad({ label: 'hand_made' }), /captured/); assert.match(bad({ kind: 'box' }), /kind/); assert.match(bad({ id: 'x' }), /id/);
  assert.match(bad({ fileName: '../a.ply' }), /plain file name/); assert.match(bad({ fileName: 'a.obj' }), /format/);
  assert.match(bad({ format: 'spz' }), /match the file name/);
  assert.match(bad({ count: 5 }), /count/); assert.match(bad({ count: MAX_POINTS + 1 }), /count/); assert.match(bad({ count: 1.5 }), /count/);
  assert.match(bad({ scale: 0 }), /scale/); assert.match(bad({ scale: 1001 }), /scale/); assert.match(bad({ scale: NaN }), /scale/);
  assert.match(bad({ position: [0, 0] }), /position/); assert.match(bad({ position: [0, NaN, 0] }), /position/);
  assert.match(bad({ credit: undefined }), /credit/); assert.match(bad({ credit: { source: '', licence: 'x' } }), /source/); assert.match(bad({ credit: { source: 'a', licence: 'b', extra: 1 } }), /only source and licence/);
  assert.match(bad({ url: 'https://example.com/a.ply' }), /unknown field "url"/);
  assert.match(bad({ knownMetres: 0 }), /knownMetres/); assert.match(bad({ hidden: 'yes' }), /hidden/);
  assert.throws(() => makeSplatItem({ fileName: 'a.ply', format: 'ply', count: 5000, scale: 0 }), /scale/);
  assert.equal(safeName('a/b\\c.ply'), 'c.ply'); assert.equal(safeName('x'.repeat(500)).length, 120);
});
test('set_captured: internal only, one undo step, replaces the one splat item, null removes it, the saved world stays valid and holds no splat data', () => {
  const w = createWorld('t'), item = makeSplatItem({ fileName: 'a.ply', format: 'ply', count: 5000, scale: 2, scaleSet: true, knownMetres: 5 });
  assert.throws(() => applyOperations(w, [setCapturedOp(item)]), /unknown operation/, 'the words feature can never use it');
  const w1 = applyOperations(w, [setCapturedOp(item)], { internal: true });
  assert.deepEqual(validateWorld(w1), []); assert.equal(findSplatItem(w1).scale, 2);
  const w2 = applyOperations(w1, [setCapturedOp({ ...item, scale: 3 })], { internal: true });
  assert.equal(w2.layers.ground.items.filter((x) => x.kind === 'splat').length, 1); assert.equal(findSplatItem(w2).scale, 3);
  assert.equal(findSplatItem(applyOperations(w2, [setCapturedOp(null)], { internal: true })), null);
  assert.throws(() => applyOperations(w, [{ op: 'set_captured', item: { ...item, scale: 0 } }], { internal: true }), /scale/);
  assert.throws(() => applyOperations(w, [{ op: 'set_captured', item, extra: 1 }], { internal: true }), /unknown field/);
  assert.ok(JSON.stringify(w1).length < 3000, 'the world file holds the label, name, count, scale and credit, not points');
  const store = createStore(createWorld('t'));
  store.apply([setCapturedOp(item)], { internal: true });
  assert.equal(store.historySize().undo, 1); store.undo(); assert.equal(findSplatItem(store.getWorld()), null); store.redo(); assert.equal(findSplatItem(store.getWorld()).fileName, 'a.ply');
});
test('a world with a splat anywhere but the ground layer, or two splats, or a damaged one, is refused; the editor scene draws no box for it', () => {
  const item = makeSplatItem({ fileName: 'a.ply', format: 'ply', count: 5000 });
  const w = createWorld('t'); w.layers.build.items.push({ ...item, id: 'b1' });
  assert.match(validateWorld(w).join(';'), /only be in the ground layer/);
  const w2 = createWorld('t'); w2.layers.ground.items.push(item, { ...item, id: 'captured-2' });
  assert.ok(checkSplatItems(w2.layers).some((e) => /only one/.test(e)));
  const w3 = createWorld('t'); w3.layers.ground.items.push({ ...item, scale: -1 });
  assert.match(validateWorld(w3).join(';'), /scale/);
  const w4 = createWorld('t'); w4.layers.ground.items.push(item);
  assert.deepEqual(validateWorld(w4), []);
  assert.equal(buildScene(w4).meshes.length, 0, 'drawn by the Captured panel, not as a shape');
});
test('describeItem is honest about an unchecked scale', () => {
  const it = makeSplatItem({ fileName: 'a.ply', format: 'ply', count: 5000 });
  assert.match(describeItem(it), /5,000 points, labelled captured, scale 1, not checked yet/);
  assert.match(describeItem({ ...it, scale: 2, scaleSet: true, knownMetres: 5 }), /scale 2 \(set from 5 m\)/);
  assert.equal(describeItem(null), 'No captured place yet.');
});
test('the module has no DOM, no network and no three.js', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/splatlayer.mjs', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|document|window|localStorage|import\s*\()|from\s+'three/.test(src));
  assert.ok(!/^import\s/m.test(src), 'no imports at all');
});

test('.ksplat is read from its header where the page asks for it, and damaged or oversized ones are refused plainly', async () => {
  const bytes = ksplat(400), head = bytes.subarray(0, HEADER_BYTES);
  const r = await inspectSplat({ fileName: 'a.ksplat', head, size: bytes.length, ksplat: true });
  assert.equal(r.ok, true, r.message); assert.equal(r.format, 'ksplat'); assert.equal(r.count, 400);
  assert.equal((await inspectSplat({ fileName: 'a.ksplat', head, size: bytes.length })).ok, false);   // the other pickers do not take it
  const bad = (edit, re) => { const b = bytes.slice(); edit(new DataView(b.buffer)); const x = parseKsplatHeader(b, b.length); assert.equal(x.ok, false); assert.match(x.message, re); };
  bad((d) => d.setUint8(1, 0), /not an \.ksplat/);
  bad((d) => d.setUint32(4, 100000, true), /cut off/);
  bad((d) => d.setUint32(16, MAX_POINTS + 1, true), /point/i);
  bad((d) => d.setUint32(4100, 4_000_000_000, true), /far more/);
  assert.equal(parseKsplatHeader(bytes.subarray(0, 100), 100).ok, false);
  assert.equal(makeSplatItem(r).format, 'ksplat');   // and the world file takes it
});

test('.ksplat: every number a header claims must fit the file and the other numbers, before the reader sees it', () => {
  const bytes = ksplat(400);
  const check = (edit) => { const b = bytes.slice(); edit(new DataView(b.buffer)); return parseKsplatHeader(b, b.length); };
  assert.equal(check(() => {}).ok, true);
  const bad = {
    'section holds 4 billion points': (d) => d.setUint32(4096, 0xffffffff, true),
    'section holds more than it has room for': (d) => d.setUint32(4096, 401, true),
    'sections hold more than the total': (d) => d.setUint32(16, 399, true),
    'more sections used than there are': (d) => d.setUint32(8, 0xffffffff, true),
    '4 billion buckets': (d) => { d.setUint32(4096 + 12, 0xffffffff, true); d.setUint16(4096 + 20, 12, true); },
    'more full buckets than buckets': (d) => d.setUint32(4096 + 32, 5, true),
    'colour detail level that does not exist': (d) => d.setUint16(4096 + 40, 4, true),
    'colour detail the file is too short for': (d) => d.setUint16(4096 + 40, 3, true),
    'room for more points than the file holds': (d) => d.setUint32(4100, 5000, true),
  };
  for (const [name, edit] of Object.entries(bad)) assert.equal(check(edit).ok, false, name);
});

test('a reader that gives up part way is reported in plain words', () => {
  assert.equal(readFailure(new Error('unreachable')), DAMAGED_SCAN);
  assert.equal(readFailure(new Error('memory access out of bounds')), DAMAGED_SCAN);
  assert.equal(readFailure(new Error('The crop box leaves no points, so nothing was saved.')), 'The crop box leaves no points, so nothing was saved.');
  assert.ok(!/unreachable/.test(DAMAGED_SCAN));
});
