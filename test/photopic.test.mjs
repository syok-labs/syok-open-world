// The pure parts of "Photo picture" (src/photopic.mjs): sizes, time left, limits, words, texture maths and the pose copy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../site/vendor/three/three.module.js';
import * as P from '../src/photopic.mjs';
import { collectCredits } from '../src/geo.mjs';
import { creditLine } from '../src/sketchfab-refs.mjs';

const near = (a, b, by = 1e-5) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

test('the picture takes the view\'s shape, in even numbers, and is never taller than 2160', () => {
  assert.deepEqual(P.pictureSize(16 / 9, 960), { width: 960, height: 540 });
  assert.deepEqual(P.pictureSize(2, 1921), { width: 1922, height: 960 });
  assert.deepEqual(P.pictureSize(0.5, 1920), { width: 1080, height: 2160 });
  assert.deepEqual(P.pictureSize(NaN, 960), { width: 960, height: 540 });
  assert.equal(P.autoWidth({ viewWidth: 2000, memory: 8 }), 1280);
  assert.equal(P.autoWidth({ viewWidth: 2000, memory: 4 }), 960);
  assert.equal(P.autoWidth({ viewWidth: 1100, memory: 8 }), 960);
  assert.equal(P.autoWidth(), 960);
});

test('time left is measured between two passes and is silent before that', () => {
  assert.equal(P.secondsLeft(null, null, 60), null);
  assert.equal(P.secondsLeft({ passes: 1, ms: 1000 }, { passes: 1, ms: 9000 }, 60), null);
  assert.equal(P.secondsLeft({ passes: 2, ms: 1000 }, { passes: 12, ms: 11000 }, 60), 48);
  assert.equal(P.secondsLeft({ passes: 2, ms: 1000 }, { passes: 70, ms: 11000 }, 60), 0);
  assert.equal(P.passLine(12.7, 100, 41), 'Pass 12 of 100, about 40 seconds left');
  assert.equal(P.passLine(3, 60, null), 'Pass 3 of 60');
  assert.equal(P.passLine(75, 60, 2), 'Pass 60 of 60, a few seconds left');
  assert.equal(P.timeWords(240), 'about 4 minutes left');
  assert.equal(P.timeWords(7200), 'over an hour left');
});

test('a view that is too big is refused with a sentence, and one that fits is not', () => {
  assert.equal(P.triangleLimit(), Math.floor(134_217_728 / 130));
  assert.equal(P.triangleLimit({ maxBinding: 2 ** 31 }), P.MAX_STORED);
  assert.equal(P.triangleLimit({ maxBinding: 2 ** 31, memory: 4 }), 600_000);
  const fits = P.triangleLimit();
  assert.equal(P.tooBig({ stored: fits, drawn: P.MAX_DRAWN }), null);
  assert.match(P.tooBig({ stored: fits + 1, drawn: 10 }), /^This world has 1,032,000 triangles of shapes, more than a photo picture can hold here \(about 1,032,000\)/);
  assert.match(P.tooBig({ stored: 10, drawn: P.MAX_DRAWN + 1 }), /^This world shows 6,000,000 triangles, more than a photo picture can work through here/);
  assert.ok(P.tooBig({ stored: 10, drawn: 3_000_001 }, { memory: 4 }));
});

test('the left-out line names each kind once, in plain words, and is empty when nothing is left out', () => {
  assert.equal(P.leftOutLine([]), '');
  assert.equal(P.leftOutLine(new Set(['splats', 'rain', 'effects', 'unknown'])), 'Not in the photo picture: falling rain, fire and smoke effects, captured scans.');
});

test('pictures are laid on by position: metres over tile size, one direction per triangle', () => {
  // a triangle on the floor, one on a wall facing +x, one on a wall facing +z
  const p = [0, 0, 0, 0, 0, 2, 2, 0, 0, 1, 0, 0, 1, 0, -2, 1, 2, 0, 0, 0, 1, 2, 0, 1, 0, 2, 1];
  const uv = [...P.boxUv(p, { tile: [2, 4] })].map((v) => v + 0);
  assert.deepEqual(uv.slice(0, 6), [0, 0, 0, 0.5, 1, 0]);
  assert.deepEqual(uv.slice(6, 12), [0, 0, -1, 0, 0, 0.5]);
  assert.deepEqual(uv.slice(12, 18), [0, 0, 1, 0, 0, 0.5]);
  // stretched and shifted before dividing
  assert.deepEqual([...P.boxUv(p.slice(0, 9), { stretch: [2, 1, 3], offset: [1, 0, 1], tile: [1, 1] })], [1, 1, 1, 7, 5, 1]);
  // planks run along the longer side
  assert.deepEqual([...P.boxUv(p.slice(0, 9), { tile: [1, 1], size: [1, 1, 3], grain: true })], [0, 0, 2, 0, 0, 2]);
  // round things wrap: the corners of one triangle never jump the seam
  const round = P.boxUv([0.01, 0, -1, -0.01, 0, -1, 0.01, 1, -1], { tile: [1, 1], size: [2, 1, 2], round: true });
  assert.ok(Math.abs(round[0] - round[2]) < 0.1, `${round[0]} ${round[2]}`);
});

test('a height picture becomes surface directions: flat points straight out, a slope leans', () => {
  const flat = P.bumpToNormal(new Uint8Array(16 * 4), 4, 4, 1, [1, 1]);
  assert.deepEqual([...flat.slice(0, 4)], [128, 128, 255, 255]);
  const ramp = new Uint8Array(16 * 4);
  for (let i = 0; i < 16; i++) ramp[i * 4] = (i % 4) * 60;
  const out = P.bumpToNormal(ramp, 4, 4, 1, [1, 1]);
  assert.ok(out[4] < 128, 'rising to the right leans left');
  assert.equal(out[5], 128);
  assert.equal(P.rippleNormals(32).length, 32 * 32 * 4);
});

test('ground colours are the page\'s own paints, and rain and snow change them as on the page', () => {
  P.PAINT.forEach((paint, i) => assert.equal(P.paintOf(...paint.paint), i));
  const tones = P.groundTones(64);
  assert.ok(tones.every((t) => t >= 0 && t <= 1) && Math.max(...tones) - Math.min(...tones) > 0.5);
  assert.equal(P.groundColours(tones, 64, P.PAINT[0]).length, 64 * 64 * 4);
  const grey = P.groundGrey(tones, 64);
  assert.ok(grey.gain > 1 && grey.data[0] === grey.data[1]);
  assert.deepEqual(P.wetSnow([0.5, 0.4, 0.2]), [0.5, 0.4, 0.2]);
  near(P.wetSnow([1, 1, 1], 1, 0)[0], 0.55);
  near(P.wetSnow([0, 0, 0], 0, 1)[2], 0.93 * 0.75);
  const rule = readFileSync(new URL('../src/finish.mjs', import.meta.url), 'utf8');
  assert.ok(rule.includes('(1.0 - 0.45 * uWet)') && rule.includes('vec3(0.85, 0.88, 0.93), 0.75 * uSnow'), 'wetSnowShader changed: change wetSnow with it');
});

test('the water colours are the ones src/water-surface.mjs uses', () => {
  const source = readFileSync(new URL('../src/water-surface.mjs', import.meta.url), 'utf8');
  const looks = source.slice(source.indexOf('const LOOKS'), source.indexOf('const surfaceCode'));
  for (const [flavour, water] of Object.entries(P.WATER)) {
    const block = looks.slice(looks.indexOf(`${flavour}:`)).split('}')[0];
    const numbers = (name) => block.match(new RegExp(`${name}:[^\\n]*?\\(([\\d., ]+)\\)`))?.[1].split(',').map(Number);
    const colour = (name) => numbers(name)?.map((v) => v ** 2.2);
    if (colour('sand')) colour('sand').forEach((v, i) => near(water.sand[i], v, 1e-6));
    else assert.fail(`no sand colour read for ${flavour}`);
    if (flavour !== 'jet') { colour('deep').forEach((v, i) => near(water.deep[i], v, 1e-6)); assert.deepEqual(water.lost, numbers('lost')); }
  }
  P.waterColour('pond', 0).forEach((v, i) => near(v, P.WATER.pond.sand[i]));
  P.waterColour('sea', 100).forEach((v, i) => near(v, P.WATER.sea.deep[i]));
});

test('lit windows: a small window is on or off as a whole, a long band gets the average', () => {
  assert.equal(P.windowShine([0, 0, 0], [3, 1, 0.1], 5), 0.7 * 0.825);
  const all = Array.from({ length: 200 }, (_, i) => P.windowShine([i, 1, 2], [1, 1, 0.1], 7));
  assert.ok(all.some((v) => v === 0) && all.some((v) => v >= 0.65) && all.every((v) => v === 0 || (v >= 0.65 && v <= 1)));
});

test('a posed skeleton and a morph target are copied as three.js itself places the corners', () => {
  const geometry = new THREE.BoxGeometry(1, 2, 1, 1, 4, 1), count = geometry.attributes.position.count;
  const skinIndex = [], skinWeight = [];
  for (let i = 0; i < count; i++) { const t = (geometry.attributes.position.getY(i) + 1) / 2; skinIndex.push(0, 1, 0, 0); skinWeight.push(1 - t, t, 0, 0); }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  const bulge = geometry.attributes.position.array.map((v, i) => (i % 3 === 0 ? v * 0.5 : 0));
  geometry.morphAttributes.position = [new THREE.Float32BufferAttribute(bulge, 3)];
  geometry.morphTargetsRelative = true;
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  const low = new THREE.Bone(), high = new THREE.Bone();
  low.position.y = -1; high.position.y = 2; low.add(high); mesh.add(low);
  mesh.position.set(3, 1, -2); mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([low, high]));
  high.rotation.z = 0.7; low.rotation.x = -0.2; mesh.morphTargetInfluences = [0.8]; mesh.updateMatrixWorld(true);
  const matrices = mesh.skeleton.bones.map((b, i) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, mesh.skeleton.boneInverses[i]).elements);
  const got = P.posed(geometry.attributes.position.array, {
    morphs: [bulge], influences: mesh.morphTargetInfluences, relative: true, skinIndex, skinWeight, matrices,
    bind: mesh.bindMatrix.elements, bindInverse: mesh.bindMatrixInverse.elements,
  });
  const v = new THREE.Vector3();
  let moved = 0;
  for (let i = 0; i < count; i++) {
    mesh.getVertexPosition(i, v);
    near(got[i * 3], v.x); near(got[i * 3 + 1], v.y); near(got[i * 3 + 2], v.z);
    moved = Math.max(moved, Math.abs(v.x - geometry.attributes.position.getX(i)));
  }
  assert.ok(moved > 0.3, 'the pose moved something');
  // a morph given as the whole new shape
  near(P.posed([1, 0, 0], { morphs: [[3, 0, 0]], influences: [0.5] })[0], 2);
});

test('mirrored copies swap two corners of each triangle', () => {
  assert.deepEqual(P.flipWinding([0, 1, 2, 3, 4, 5], 1), [0, 2, 1, 3, 5, 4]);
  assert.deepEqual(P.flipWinding([1, 1, 2, 2, 3, 3], 2), [1, 1, 3, 3, 2, 2]);
});

test('a Sketchfab model\'s credit is among the lines a photo picture draws, whole, over as many lines as it needs', () => {
  const origin = { from: 'sketchfab', id: '0123456789abcdef0123456789abcdef', author: 'A. Maker', licence: 'by', name: 'Old lantern' };
  const world = { layers: { build: { items: [{ id: 'model-1', kind: 'model', origin }] } } };
  assert.deepEqual(collectCredits(world), [creditLine(origin)]);
  const panel = readFileSync(new URL('../site/editor/photo-picture.js', import.meta.url), 'utf8');
  assert.match(panel, /credits = \[\.\.\.collectCredits\(world\(\)\)/);
  const lines = P.wrapLine(creditLine(origin), (t) => t.length <= 30);
  assert.ok(lines.length > 1 && lines.every((l) => l.length <= 30));
  assert.equal(lines.join('').replaceAll(' ', ''), creditLine(origin).replaceAll(' ', ''));
  assert.deepEqual(P.wrapLine('short', () => true), ['short']);
});
