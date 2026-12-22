import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeTile, groupRings, ringSign, MAX_DECODED_COORDS } from '../src/mvt.mjs';
import { encodeTile, rect } from './helpers/mvt-encode.mjs';

const sample = encodeTile({ layers: [
  { name: 'building', features: [
    { id: 7, type: 'polygon', props: { render_height: 12, render_min_height: 0, colour: 'tan', hide_3d: false }, geometry: [rect(100, 100, 300, 250), rect(150, 150, 200, 200, true), rect(1000, 1000, 1100, 1060)] },
    { type: 'polygon', props: { render_height: 4.5 }, geometry: [rect(-64, -64, 20, 20)] },
  ] },
  { name: 'transportation', features: [{ type: 'line', props: { class: 'primary', brunnel: 'bridge' }, geometry: [[[0, 0], [100, 0], [100, 200]], [[500, 500], [600, 500]]] }] },
  { name: 'poi', features: [{ type: 'point', props: { name: 'Café é', rank: -3 }, geometry: [[10, 20], [30, 40]] }] },
] });

test('decodes layers, extents, ids, typed properties and geometry exactly', () => {
  const t = decodeTile(sample);
  assert.deepEqual(Object.keys(t.layers).sort(), ['building', 'poi', 'transportation']);
  const b = t.layers.building;
  assert.equal(b.extent, 4096);
  assert.equal(b.features.length, 2);
  assert.equal(b.features[0].id, 7);
  assert.equal(b.features[0].type, 'polygon');
  assert.deepEqual(b.features[0].props, { render_height: 12, render_min_height: 0, colour: 'tan', hide_3d: false });
  assert.equal(b.features[1].props.render_height, 4.5, 'a double is read back exactly');
  assert.equal(b.features[1].id, null);
  assert.deepEqual(b.features[0].geometry[0], rect(100, 100, 300, 250));
  assert.deepEqual(b.features[1].geometry[0][0], [-64, -64], 'negative coordinates (the tile buffer) survive');
  const tr = t.layers.transportation.features[0];
  assert.equal(tr.type, 'line'); assert.deepEqual(tr.geometry, [[[0, 0], [100, 0], [100, 200]], [[500, 500], [600, 500]]]);
  assert.deepEqual(tr.props, { class: 'primary', brunnel: 'bridge' });
  const poi = t.layers.poi.features[0];
  assert.equal(poi.type, 'point'); assert.deepEqual(poi.geometry, [[10, 20], [30, 40]]);
  assert.deepEqual(poi.props, { name: 'Café é', rank: -3 }, 'utf-8 text and negative integers');
});
test('layers option decodes only what was asked for', () => {
  const t = decodeTile(sample, { layers: ['building'] });
  assert.deepEqual(Object.keys(t.layers), ['building']);
});
test('rings: exterior is positive, a hole is negative, rings group into shapes with their holes', () => {
  assert.ok(ringSign(rect(0, 0, 10, 10)) > 0 && ringSign(rect(0, 0, 10, 10, true)) < 0);
  assert.equal(ringSign(rect(0, 0, 10, 10)), 200, 'twice the area');
  const g = groupRings(decodeTile(sample).layers.building.features[0].geometry);
  assert.equal(g.polygons.length, 2); assert.equal(g.polygons[0].holes.length, 1); assert.equal(g.polygons[1].holes.length, 0); assert.equal(g.orphanHoles, 0);
  const orphan = groupRings([rect(0, 0, 5, 5, true), rect(0, 0, 10, 10)]);
  assert.equal(orphan.orphanHoles, 1); assert.equal(orphan.polygons.length, 1);
  assert.equal(groupRings([[[0, 0], [5, 5], [10, 10]]]).polygons.length, 0, 'a zero-area ring is dropped');
});
test('damaged tiles are refused with a plain error, never read past their end', () => {
  assert.throws(() => decodeTile([1, 2, 3]), /Uint8Array/);
  for (let cut = 1; cut < sample.length; cut += 3) {
    try { decodeTile(sample.subarray(0, cut)); } catch (e) { assert.ok(e instanceof Error && !(e instanceof RangeError) && !(e instanceof TypeError), `cut at ${cut}: ${e.constructor.name} ${e.message}`); }
  }
  assert.throws(() => decodeTile(Uint8Array.from([0x1a, 0x7f, 0x0a])), /longer than the tile/);                 // layer longer than the data
  assert.throws(() => decodeTile(Uint8Array.from([0x1a, 0x02, 0x0a, 0x05])), /longer than the tile/);          // name longer than the layer
  assert.throws(() => decodeTile(Uint8Array.from([0x1a, 0x0b, ...new Array(11).fill(0xff)])), /too long|ends inside/);   // varint that never ends
  assert.throws(() => decodeTile(Uint8Array.from([0x1a, 0x02, 0x78, 0x01])), /no name|unsupported|number/);  // layer without a name
});
test('every single flipped byte of a tile either decodes or gives a plain Error (never a TypeError or RangeError)', () => {
  let refused = 0;
  for (let i = 0; i < sample.length; i++) for (const mask of [0xff, 0x80, 0x01]) {
    const bad = sample.slice(); bad[i] ^= mask;
    try { decodeTile(bad); } catch (e) { refused++; assert.ok(e instanceof Error && e.constructor === Error, `byte ${i} mask ${mask}: ${e.constructor.name}: ${e.message}`); }
  }
  assert.ok(refused > 50, 'many of the damaged tiles are refused');
});
test('bad geometry and tags are refused', () => {
  const mk = (cmds, tags = []) => {
    const body = [...[0x12, tags.length, ...tags], 0x18, 3, 0x22, cmds.length, ...cmds];
    const layer = [0x0a, 1, 0x61, 0x12, body.length, ...body, 0x28, 0x80, 0x20, 0x78, 2];
    return Uint8Array.from([0x1a, layer.length, ...layer]);
  };
  assert.throws(() => decodeTile(mk([2 | (1 << 3), 2, 2])), /LineTo before MoveTo/);
  assert.throws(() => decodeTile(mk([1 | (5 << 3), 2, 2])), /runs past its data/);
  assert.throws(() => decodeTile(mk([7 | (1 << 3)])), /ClosePath before MoveTo/);
  assert.throws(() => decodeTile(mk([4 | (1 << 3)])), /unknown geometry command/);
  assert.throws(() => decodeTile(mk([1 | (1 << 3), 2, 2, 7 | (2 << 3)])), /count of 1/);
  assert.throws(() => decodeTile(mk([1 | (1 << 3), 2, 2], [0])), /pairs/);
  assert.throws(() => decodeTile(mk([1 | (1 << 3), 2, 2], [0, 0])), /outside the key or value list/);
  assert.ok(decodeTile(mk([1 | (1 << 3), 2, 2, 2 | (1 << 3), 4, 0, 2 | (1 << 3), 0, 4, 7 | (1 << 3)])).layers.a.features[0].geometry[0].length === 3);
});
test('a tile with more coordinates than the cap is refused', () => {
  const n = MAX_DECODED_COORDS + 1;
  const varint = (v) => { const o = []; while (v >= 128) { o.push((v % 128) | 128); v = Math.floor(v / 128); } o.push(v); return o; };
  const geom = Uint8Array.from([...varint(1 | (n << 3)), ...new Array(n * 2).fill(0)]);
  const concat = (...parts) => { const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
  const feature = concat(Uint8Array.from([0x18, 1, 0x22, ...varint(geom.length)]), geom);
  const layerBody = concat(Uint8Array.from([0x0a, 1, 0x61, 0x12, ...varint(feature.length)]), feature, Uint8Array.from([0x28, 0x80, 0x20, 0x78, 2]));
  const tile = concat(Uint8Array.from([0x1a, ...varint(layerBody.length)]), layerBody);
  assert.throws(() => decodeTile(tile), /more than 2000000 coordinates/);
});
test('unsupported tile version is refused', () => {
  const layer = [0x0a, 1, 0x61, 0x28, 0x80, 0x20, 0x78, 9];
  assert.throws(() => decodeTile(Uint8Array.from([0x1a, layer.length, ...layer])), /unsupported tile version 9/);
});
