import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { decodeKit, KIT_GROUPS } from '../src/frontkit.mjs';

const dir = new URL('../site/editor/fronts/', import.meta.url);
const json = JSON.parse(readFileSync(new URL('parts.json', dir), 'utf8'));
const bin = readFileSync(new URL('parts.bin', dir));
const buffer = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength);
const kit = decodeKit(json, buffer);

const each = (list, end) => list.split(' ').map((x) => end + x);
const TWO = [...each('std big old', 'ac-'), ...each('open closed solid', 'balcony-'), ...each('steel black rust flat', 'grille-'), ...each('rack pole sheets balcony', 'laundry-'),
  ...each('glass curtain shutter half stall', 'shop-'), ...each('market noodle pharmacy', 'goods-'), ...each('fruit stools board pots boxes', 'prop-'), 'street-scooter', 'entrance'];
const ONE = [...each('blue red green orange', 'awning-'), 'pipe', 'pipe-top', 'pipe-foot', 'pipe-clip', 'plant-sill', 'plant-balcony',
  ...each('stair solar tank-tall tank-flat planters dish clothesline chimney vent antenna exhaust', 'roof-'), ...each('bins bollard bench hydrant box planter', 'street-'), 'balcony-door', 'window-slide'];

test('every front part is there, once, and nothing else', () => {
  assert.deepEqual([...kit.keys()].sort(), [...TWO, ...ONE].sort());
  assert.deepEqual(readdirSync(dir).sort(), ['LICENSE', 'parts.bin', 'parts.json']);
  assert.match(readFileSync(new URL('LICENSE', dir), 'utf8'), /MIT License[\s\S]*mohamedachrefelouafi/);
});

test('the parts file stays small', () => {
  assert.ok(statSync(new URL('parts.bin', dir)).size <= 1_200_000);
});

test('every byte of the binary file is a corner or a triangle that the list names', () => {
  const used = new Uint8Array(bin.length);
  for (const part of Object.values(json.parts)) for (const size of Object.values(part.sizes)) for (const g of Object.values(size.groups)) {
    used.fill(1, g.v[0], g.v[0] + g.v[1] * 13);
    used.fill(1, g.i[0], g.i[0] + g.i[1] * 2);
  }
  for (let i = 0; i < bin.length; i++) assert.ok(used[i] || bin[i] === 0, 'byte ' + i + ' belongs to nothing');
});

test('each size of each part is inside its box, has unit normals, whole triangles and keeps its limit', () => {
  for (const [name, part] of kit) {
    if (TWO.includes(name)) assert.ok(part.sizes.light, name + ' has a far size');
    const [lo, hi] = part.box;
    for (const [size, groups] of Object.entries(part.sizes)) {
      let triangles = 0;
      for (const [group, g] of Object.entries(groups)) {
        const at = `${name} ${size} ${group}`, n = g.positions.length / 3;
        assert.ok(KIT_GROUPS.includes(group), at);
        assert.equal(g.normals.length, n * 3, at);
        assert.equal(g.colours.length, n * 4, at);
        assert.equal(g.indices.length % 3, 0, at);
        for (let i = 0; i < n * 3; i++) assert.ok(g.positions[i] >= lo[i % 3] - 0.001 && g.positions[i] <= hi[i % 3] + 0.001, at + ' outside its box');
        for (let i = 0; i < n * 3; i += 3) assert.ok(Math.abs(Math.hypot(g.normals[i], g.normals[i + 1], g.normals[i + 2]) - 1) < 1e-5, at + ' normal');
        for (const i of g.indices) assert.ok(i < n, at + ' index');
        triangles += g.indices.length / 3;
      }
      assert.equal(triangles, json.parts[name].sizes[size].triangles, name + ' ' + size);
      assert.ok(triangles > 0 && triangles <= (size === 'light' ? 300 : 1000), `${name} ${size}: ${triangles}`);
    }
  }
});

test('a damaged parts file is refused in plain words', () => {
  const bad = (change, words, data = buffer) => {
    const copy = structuredClone(json);
    change(copy);
    assert.throws(() => decodeKit(copy, data), words);
  };
  const first = (j) => j.parts[Object.keys(j.parts)[0]];
  const group = (j) => Object.values(first(j).sizes.full.groups)[0];
  bad((j) => { j.v = 2; }, /front parts: .*version/);
  bad((j) => { delete j.parts; }, /front parts: /);
  bad((j) => { delete first(j).box; }, /front parts: .*box/);
  bad((j) => { delete first(j).sizes.full; }, /front parts: .*full/);
  bad((j) => { group(j).v[0] = buffer.byteLength; }, /front parts: .*past the end/);
  bad((j) => { group(j).i[1] = 10 ** 7; }, /front parts: .*past the end/);
  bad((j) => { group(j).i[1] -= 1; }, /front parts: .*triangle/);
  bad((j) => { group(j).v[1] = 3; }, /front parts: /);
  bad((j) => { group(j).v[0] = -2; }, /front parts: /);
  bad(() => {}, /front parts: /, buffer.slice(0, 100));
  assert.throws(() => decodeKit(json, null), /front parts: /);
  assert.throws(() => decodeKit(null, buffer), /front parts: /);
});
