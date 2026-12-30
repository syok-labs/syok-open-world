import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { readFileSync } from 'node:fs';
import * as S from '../src/share.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { starterShootOps } from '../src/recorder-ui.mjs';

const throwsCode = (fn, code, re) => assert.throws(fn, (e) => e instanceof S.ShareError && e.code === code && (!re || re.test(e.message)), code);
let seed = 12345; const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
const bytesOf = (n, f) => Uint8Array.from({ length: n }, (_, i) => f(i));
function bigWorld(items) {
  const w = createWorld('Big');
  for (let i = 0; i < items; i++) w.layers.build.items.push({ id: `house-${i}`, kind: 'house', label: 'hand_made', position: [Math.round(rnd() * 1e6) / 1e3, 0, Math.round(rnd() * 1e6) / 1e3], rotationY: Math.round(rnd() * 359) });
  return w;
}

test('base64url: round trip for every length, no padding, only URL-safe characters; bad text refused', () => {
  for (let n = 0; n < 40; n++) {
    const b = bytesOf(n, (i) => (i * 37 + n) & 255), t = S.toBase64Url(b);
    assert.match(t, /^[A-Za-z0-9_-]*$/); assert.deepEqual(S.fromBase64Url(t), b);
    assert.equal(t, Buffer.from(b).toString('base64url'));
  }
  throwsCode(() => S.fromBase64Url('ab+/'), 'bad_link'); throwsCode(() => S.fromBase64Url('abcde'), 'bad_link');
});

test('our deflate is real DEFLATE: node zlib reads it back, for empty, tiny, repeated, random and text data', () => {
  const text = new TextEncoder().encode(JSON.stringify(bigWorld(50)));
  for (const data of [new Uint8Array(0), Uint8Array.of(7), new TextEncoder().encode('abc'), new Uint8Array(5000).fill(65), bytesOf(3000, () => Math.floor(rnd() * 256)), text]) {
    const packed = S.deflate(data);
    assert.deepEqual(new Uint8Array(zlib.inflateRawSync(packed)), data);
    assert.deepEqual(S.inflate(packed), data);
  }
  assert.ok(S.deflate(new Uint8Array(5000).fill(65)).length < 60, 'repeats compress');
  assert.ok(S.deflate(text).length < text.length / 2, 'world text compresses to less than half');
});

test('our inflate reads what other tools write: zlib stored, fixed and dynamic blocks', () => {
  const data = new TextEncoder().encode(JSON.stringify(bigWorld(200)));
  for (const opts of [{ level: 0 }, { level: 1 }, { level: 9 }, { strategy: zlib.constants.Z_FIXED }, { level: 6, memLevel: 9 }]) assert.deepEqual(S.inflate(new Uint8Array(zlib.deflateRawSync(data, opts))), data, JSON.stringify(opts));
});

test('inflate refuses damaged, cut-short and oversized data with plain messages', () => {
  const good = S.deflate(new TextEncoder().encode('hello hello hello hello'));
  throwsCode(() => S.inflate(good.subarray(0, 3)), 'bad_link', /cut short/);
  throwsCode(() => S.inflate(Uint8Array.of(0x07)), 'bad_link');                         // block type 3
  throwsCode(() => S.inflate(Uint8Array.of(0x01, 0x05, 0x00, 0x00, 0x00)), 'bad_link'); // stored block with a wrong complement
  throwsCode(() => S.inflate(zlib.deflateRawSync(Buffer.alloc(100000, 1)), 1000), 'too_big', /more than/);
  // a distance that reaches before the start
  throwsCode(() => S.inflate(Uint8Array.of(0x03, 0x02, 0x00)), 'bad_link');
});

test('round trip: an empty world, a built world and a shoot come back equal (plus the remix mark)', () => {
  const store = createStore(createWorld('Harbour'));
  store.apply([{ op: 'add_item', layer: 'build', id: 'house-1', kind: 'house', position: [1, 0, 2], params: { width: 9 } }, { op: 'add_cast', id: 'person-1', kind: 'person', name: 'Ana', position: [0, 0, 0], heading: 0, scale: 1 }]);
  store.apply(starterShootOps(store.getWorld()).ops);
  for (const w of [createWorld('Empty'), store.getWorld()]) {
    const link = S.worldToFragment(w);
    assert.ok(link.startsWith('#world=1.') && /^#world=1\.[A-Za-z0-9_-]+$/.test(link));
    const back = S.fragmentToWorld(link, { remix: false });
    assert.deepEqual(back, w);
    const mixed = S.fragmentToWorld(link);
    assert.equal(mixed.name, w.name + ' (remix)'); assert.deepEqual(validateWorld(mixed), []);
    assert.equal(S.fragmentToWorld(S.worldToFragment(mixed)).name, mixed.name, 'remixing a remix keeps one mark');
  }
});

test('a full address works too, and shareLink drops any old fragment', () => {
  const w = createWorld('Addr');
  const url = S.shareLink('https://syok-labs.github.io/syok-open-world/?x=1#old', w);
  assert.ok(url.startsWith('https://syok-labs.github.io/syok-open-world/?x=1#world=1.'));
  assert.equal(S.fragmentToWorld(url, { remix: false }).name, 'Addr');
  assert.equal(S.hasShare('#world=1.abc'), true); assert.equal(S.hasShare('#other'), false); assert.equal(S.hasShare(undefined), false);
});

test('size cap: a world that packs over 100 KB is refused with a plain message; one just under is accepted', () => {
  const huge = bigWorld(5000);
  throwsCode(() => S.worldToFragment(huge), 'too_big', /too big for a link: it packs to \d+ KB and the limit is 100 KB.*Save it as a file/);
  let ok;                              // find the biggest random world that fits, to prove the edge is the cap and not an accident
  for (let n = 100; n <= 5000; n += 100) { try { S.worldToFragment(bigWorld(n)); ok = n; } catch (e) { assert.equal(e.code, 'too_big'); break; } }
  assert.ok(ok >= 500 && ok < 5000, `fit ${ok}`);
  const fit = S.worldToFragment(bigWorld(ok));
  assert.ok(fit.length - S.PREFIX.length <= S.MAX_FRAGMENT_CHARS);
  assert.equal(S.fragmentToWorld(fit, { remix: false }).layers.build.items.length, ok);
  const tooLong = S.PREFIX + '1.' + 'A'.repeat(S.MAX_FRAGMENT_CHARS);
  throwsCode(() => S.fragmentToWorld(tooLong), 'too_big', /longer than 100 KB/);
});

test('bad links: missing prefix, no number, newer format, bad characters, not a world, invalid world, bomb', () => {
  throwsCode(() => S.fragmentToWorld('#nothing'), 'bad_link', /no shared world/);
  throwsCode(() => S.fragmentToWorld(null), 'bad_link');
  throwsCode(() => S.fragmentToWorld('#world=abc'), 'bad_link', /format number/);
  throwsCode(() => S.fragmentToWorld('#world=2.abcd'), 'bad_version', /newer version/);
  throwsCode(() => S.fragmentToWorld('#world=1.ab+c'), 'bad_link', /characters/);
  const pack = (text) => `#world=1.${S.toBase64Url(S.deflate(new TextEncoder().encode(text)))}`;
  throwsCode(() => S.fragmentToWorld(pack('not json')), 'bad_link', /not readable/);
  throwsCode(() => S.fragmentToWorld(pack('{"format":"other"}')), 'bad_world', /not valid/);
  const w = createWorld('X'); w.layers.build.items.push({ id: 'a', kind: 'house', label: 'wrong', position: [0, 0, 0] });
  throwsCode(() => S.fragmentToWorld(pack(JSON.stringify(w))), 'bad_world', /not valid/);
  throwsCode(() => S.worldToFragment(w), 'bad_world', /cannot be shared because it is not valid/);
  const bomb = `#world=1.${S.toBase64Url(zlib.deflateRawSync(Buffer.alloc(9 * 1048576, 32)))}`;
  assert.ok(bomb.length < S.MAX_FRAGMENT_CHARS);
  throwsCode(() => S.fragmentToWorld(bomb), 'too_big', /unpacks to more than 8 MB/);
  throwsCode(() => S.fragmentToWorld('#world=1.' + S.toBase64Url(S.deflate(new TextEncoder().encode(JSON.stringify(createWorld('Y')))).subarray(0, 20))), 'bad_link');
});

test('the module is pure: no network, storage, DOM or Node-only imports', () => {
  const src = readFileSync(new URL('../src/share.mjs', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  for (const bad of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'localStorage', 'document.', 'window.', 'location', 'node:', 'require(', 'CompressionStream', 'http://', 'https://']) assert.ok(!src.includes(bad), bad);
  assert.deepEqual([...src.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]), ['./world.mjs', './model-credits.mjs' /* updated: the one place for credits, Sketchfab and Syok Community */, './glbimport.mjs' /* updated: the one list of used models, cast people too */, './fab-refs.mjs' /* updated: the sentence for Fab models in a link */]);
});

test('applyOperations still validates what comes back (a restored world can be edited)', () => {
  const w = S.fragmentToWorld(S.worldToFragment(createWorld('E')));
  const w2 = applyOperations(w, [{ op: 'add_item', layer: 'build', id: 'house-1', kind: 'house', position: [1, 0, 1] }]);
  assert.equal(w2.layers.build.items.length, 1);
});
