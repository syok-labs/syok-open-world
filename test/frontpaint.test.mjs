// The painting of the building fronts (src/frontpaint.mjs): where each front's rows are in the table, what is written there, and how the material's
// shader is changed. The shader lines it replaces must exist in the three.js that ships (so that an upgrade that removes one fails here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../site/vendor/three/three.module.js';
import { createRows, writeFronts, frontShared, paintFronts, TEXELS_WIDE, PER_BUILDING, PER_BAY } from '../src/frontpaint.mjs';
import { frontsOf, lightOf, STYLES } from '../src/fronts.mjs';
import { dressWithPictures } from '../src/assetsurfaces.mjs';
import { SHOP_TYPES } from '../src/mapitems.mjs';
import { KL, house, street, row } from './helpers/fronts-places.mjs';

const bays = (f) => f.walls.reduce((n, w) => n + w.bays.length, 0);
const size = (f) => PER_BUILDING + PER_BAY * bays(f);
const fake = (id, count) => ({ id, walls: [{ bays: Array(count).fill({}) }] });

test('a front keeps its place while its size does not grow, and new places never overlap', () => {
  const rows = createRows(), a = fake('a', 4), b = fake('b', 6);
  const first = new Map(rows.place([a, b]));
  assert.deepEqual([first.get('a'), first.get('b')], [{ at: 0, size: 15 }, { at: 15, size: 19 }]);
  const second = rows.place([fake('a', 2), b, fake('c', 3)]);
  assert.equal(second.get('a').at, 0, 'smaller: it stays'); assert.equal(second.get('b').at, 15); assert.equal(second.get('c').at, 34);
  const third = rows.place([fake('a', 9), b, fake('c', 3)]);
  assert.equal(third.get('b').at, 15); assert.equal(third.get('a').at, 34 + 13, 'bigger: it moves to the end');
  const spans = [...third.values()].sort((p, q) => p.at - q.at);
  for (let i = 1; i < spans.length; i++) assert.ok(spans[i - 1].at + spans[i - 1].size <= spans[i].at);
  assert.equal(rows.end, Math.max(...spans.map((s) => s.at + s.size)));
});

test('the table starts again when it is mostly holes', () => {
  const rows = createRows();
  rows.place([fake('big', 3000), fake('b', 2)]);
  assert.equal(rows.end, 7 + 6000 + 11);
  const next = rows.place([fake('b', 2)]);
  assert.deepEqual(next.get('b'), { at: 0, size: 11 });
  assert.equal(rows.end, 11);
});

test('the numbers are written where the painting reads them', () => {
  const buildings = row(); buildings[1].shops = [[-1.5, -6.9, 'm']];
  const { list } = frontsOf({ buildings: [...buildings, house('f', 20, 0, 40, 14, { use: 'home', y1: 24 }), house('lift', 50, 0, 60, 10, { y0: 5, y1: 14, bottom: true })], roads: [street(-6)], ...KL });
  const rows = createRows(), placed = rows.place(list), data = new Float32Array(rows.end * 4), at = writeFronts(data, list, placed, { asia: true });
  const texel = (i) => [...data.subarray(i * 4, i * 4 + 4)], near = (got, want, what) => want.forEach((v, i) => assert.ok(Math.abs(got[i] - v) < 1e-4, `${what} [${i}]: ${got[i]} for ${v}`));
  let balcony = 0, shops = 0;
  list.forEach((f, i) => {
    const { building, bays: first } = at.get(f.id);
    assert.equal(building, placed.get(f.id).at);
    near(texel(building), [f.ground, f.storey, f.floors, f.top - f.base], 'ground, storey');
    near(texel(building + 1), [STYLES.indexOf(f.style), f.win.w, f.win.h, f.win.sill], 'style and window');
    near(texel(building + 2), [f.win.reveal, f.parapet, (f.seed % 9973) / 9973, (f.lifted ? 1 : 0) + 2], 'flags');
    near(texel(building + 3), [...lightOf(f.trim), f.unit], 'trim');
    near(texel(building + 4), [...lightOf(f.roof), i], 'roof and place in the list');
    near(texel(building + 5), [...lightOf(f.colour), 0], 'colour');
    near(texel(building + 6), [...lightOf(f.wood), f.balconies === 'open' ? 1 : 0], 'wood');
    assert.equal(first.length, f.walls.length);
    let next = building + PER_BUILDING;
    f.walls.forEach((w, wi) => {
      assert.equal(first[wi], next);
      w.bays.forEach((b, k) => {
        const [code, sign, seed, blind] = texel(first[wi] + 2 * k);
        assert.equal(code % 8, b.kind); assert.equal(Math.floor(code / 8) % 2, b.balcony ? 1 : 0); assert.equal(Math.floor(code / 16), b.win);
        assert.equal(sign, b.sign); assert.equal(blind, b.blind); near([seed], [b.seed], 'seed');
        near(texel(first[wi] + 2 * k + 1), [...lightOf(b.colour), Math.max(0, SHOP_TYPES.indexOf(b.shop))], 'bay colour and shop');
        if (b.balcony) balcony++; if (b.shop) shops++;
      });
      next += PER_BAY * w.bays.length;
    });
    assert.equal(next, building + size(f));
  });
  assert.ok(balcony > 0 && shops > 0 && list.some((f) => f.lifted), 'the test has all kinds to look at');
});

test('the shared table grows as needed, and the near list marks floors', () => {
  const shared = frontShared(THREE, { region: 'my' });
  const few = frontsOf({ buildings: row(), roads: [street(-6)], ...KL }).list;
  assert.equal(shared.fill(few, { asia: true }).size, 3);
  assert.equal(shared.uniforms.uFrontData.value.image.width, TEXELS_WIDE);
  const many = frontsOf({ buildings: Array.from({ length: 120 }, (_, i) => house(`m${i}`, i * 30, 0, i * 30 + 24, 20, { use: 'home', y1: 30 })), roads: [street(-6, 8, 'minor', -10, 3700)], ...KL }).list;
  const at = shared.fill(many, { asia: true }), { image } = shared.uniforms.uFrontData.value;
  const last = Math.max(...many.map((f) => at.get(f.id).building + size(f)));
  assert.ok(last > TEXELS_WIDE && image.width * image.height >= last && image.data.length >= last * 4);
  shared.setNear([[1, 3], [5, 400]]);
  const near = shared.uniforms.uFrontNear.value.image.data;
  assert.deepEqual([near[0], near[1], near[5]], [0, 4, 255]);
  shared.setNear([]);
  assert.equal(near[1], 0);
  shared.sky(0.5, { sunDir: [1, 0, 0], sunColour: [0.5, 0.5, 0.5] });
  assert.equal(shared.uniforms.uFrontNight.value, 0.5); assert.deepEqual(shared.uniforms.uFrontSun.value.toArray(), [1, 0, 0]);
  shared.dispose();
});

const compile = (material) => {
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader, null);
  return shader;
};

test('every shader line the fronts and their parts replace is in the installed three.js', () => {
  for (const file of ['frontpaint.mjs', 'frontrig.mjs']) {
    const lines = [...readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').matchAll(/\.replace\('(#include <\w+>)'/g)].map((m) => m[1]);
    assert.ok(lines.length >= 2, file);
    for (const line of lines) assert.ok(THREE.ShaderLib.standard.vertexShader.includes(line) || THREE.ShaderLib.standard.fragmentShader.includes(line), `${file}: ${line}`);
  }
});

test('paintFronts adds to the material after what was there, under its own program name', () => {
  const shared = frontShared(THREE, {});
  const order = [], material = new THREE.MeshStandardMaterial();
  material.onBeforeCompile = (shader) => { order.push('earlier'); shader.uniforms.uEarlier = { value: 1 }; shader.fragmentShader = `// earlier\n${shader.fragmentShader}`; };
  material.customProgramCacheKey = () => 'mine';
  assert.equal(paintFronts(THREE, material, shared), material);
  assert.equal(material.customProgramCacheKey(), 'fronts|mine');
  assert.equal(material.userData.fronts, shared);
  assert.deepEqual(Object.keys(material.userData), [], 'not listed, so nothing copies it');
  const s = compile(material);
  assert.deepEqual(order, ['earlier']); assert.ok(s.fragmentShader.includes('// earlier'));
  assert.ok(s.uniforms.uEarlier && s.uniforms.uFrontData && s.uniforms.uFrontNear && s.uniforms.uFrontSigns);
  assert.ok(s.vertexShader.includes('attribute vec4 frontRef;') && s.vertexShader.includes('vFrontRef = frontRef;'));
  for (const text of ['uniform highp sampler2D uFrontData;', 'float part = floor(vFrontRef.w + 0.5)', 'roughnessFactor = fRough', 'frontFace.z < 0.999', 'totalEmissiveRadiance += frontGlow;']) assert.ok(s.fragmentShader.includes(text), text);
  assert.ok(!s.fragmentShader.includes('FRONT_BASE') && !s.fragmentShader.startsWith('#define FRONT_PLAIN'));

  const plain = paintFronts(THREE, new THREE.MeshStandardMaterial(), shared, { plain: true });
  assert.equal(plain.customProgramCacheKey(), 'fronts-plain|std');
  assert.ok(compile(plain).fragmentShader.startsWith('#define FRONT_PLAIN\n'));
  const own = paintFronts(THREE, new THREE.MeshStandardMaterial(), shared, { own: true });
  assert.equal(own.customProgramCacheKey(), 'fronts-own|std');
  assert.ok(compile(own).fragmentShader.includes('paint = vec3(1.0);'));

  const set = { uniforms: { uPhReady: { value: 0 } } };
  const dressed = dressWithPictures(THREE, new THREE.MeshStandardMaterial(), set), before = dressed.customProgramCacheKey();
  paintFronts(THREE, dressed, shared, { own: true });
  assert.equal(dressed.customProgramCacheKey(), `fronts-own|${before}`);
  const d = compile(dressed);
  assert.ok(d.fragmentShader.includes('textureGrad(uPhColour') && d.fragmentShader.includes('totalEmissiveRadiance += frontGlow;'));
  assert.ok(d.fragmentShader.indexOf('textureGrad(uPhColour') < d.fragmentShader.indexOf('float part = floor(vFrontRef.w + 0.5)'), 'the pictures first, the front painted over them');
  shared.dispose();
});
