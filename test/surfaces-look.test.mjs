import test from 'node:test';
import assert from 'node:assert/strict';
import { PATTERNS, PATTERN_NAMES, PATTERN_SIZE, makePattern, patternBytes, hash2 } from '../src/surfacepatterns.mjs';
import { partShape, edgeRadius, MAX_TRIANGLES, SIDES } from '../src/surfaceshapes.mjs';
import { ruleFor, SURFACES, COLOUR_NAMES, GLOW_TABLE, wearAmounts, darkness, nearestLamps, LAMP_LIGHTS, DEFAULT_WEAR, patternAt } from '../src/surfacerules.mjs';
import { KINDS, HIDDEN_KINDS, buildKind } from '../src/kinds.mjs';
import { MATERIAL_PRESETS, MATERIAL_NAMES } from '../src/materials.mjs';
import * as THREE from '../site/vendor/three/three.module.js';
import { createWorldDraw } from '../src/worlddraw.mjs';
import { surfaceMaterial } from '../src/surfaces.mjs';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { buildScene, sceneToGlbParts } from '../src/editor/scene.mjs';
import { resetRich } from '../src/richdraw.mjs';

// This file tests the surfaces on the plain parts of a kind, so the detailed shapes of the other Look modules are taken away for it
// (richkinds is loaded first, so nothing registers afterwards). Each test file runs in its own process.
await import('../src/richkinds.mjs');
resetRich();

const ALL = { ...KINDS, ...HIDDEN_KINDS };

test('patterns: the same bytes every time, the right size, a brick-sized tile, and no seam at the edges', () => {
  for (const n of PATTERN_NAMES) {
    const a = makePattern(n, 64), b = makePattern(n, 64);
    assert.deepEqual(a.colour, b.colour, n); assert.deepEqual(a.data, b.data, n);
    assert.equal(a.colour.length, 64 * 64 * 4);
    assert.ok(a.mean.every((v) => v > 0.2 && v <= 1), n);
    assert.ok(a.tile.every((v) => v > 0.2 && v <= 2), n);
  }
  assert.equal(makePattern('nothing'), null);
  assert.deepEqual(PATTERNS.brick.tile, [0.96, 0.6]);   // 4 bricks of 240 mm, 8 courses of 75 mm
  // the value across the seam changes no more than inside the tile
  for (const n of PATTERN_NAMES) for (const v of [0.11, 0.43, 0.77]) {
    const a = PATTERNS[n].at(0.9999, v)[0], b = PATTERNS[n].at(0.0001, v)[0];
    const jumps = []; for (let i = 0; i < 200; i++) jumps.push(Math.abs(PATTERNS[n].at(i / 200 + 0.0025, v)[0] - PATTERNS[n].at(i / 200, v)[0]));
    assert.ok(Math.abs(a - b) <= Math.max(...jumps) + 0.05, n);
  }
  assert.ok(hash2(1, 2, 3) === hash2(1, 2, 3) && hash2(1, 2, 3) !== hash2(2, 1, 3));
  // memory: every pattern at once
  assert.ok(patternBytes(PATTERN_SIZE.good) * PATTERN_NAMES.length < 2.2 * 1024 * 1024);
  assert.ok(patternBytes(PATTERN_SIZE.best) * PATTERN_NAMES.length < 8.5 * 1024 * 1024);
});

const bounds = (g, size) => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < g.positions.length; i += 3) for (let a = 0; a < 3; a++) { const v = g.positions[i + a] * (size[a] || 1); lo[a] = Math.min(lo[a], v); hi[a] = Math.max(hi[a], v); }
  return [lo, hi];
};
// every triangle faces the way its normals point (so nothing is drawn inside out)
function facesOut(g, size, label) {
  const p = (i) => [0, 1, 2].map((a) => g.positions[i * 3 + a] * (size[a] || 1));
  const n = (i) => [0, 1, 2].map((a) => g.normals[i * 3 + a] / (size[a] || 1));
  for (let t = 0; t < g.indices.length; t += 3) {
    const [i, j, k] = [g.indices[t], g.indices[t + 1], g.indices[t + 2]], A = p(i), B = p(j), C = p(k);
    const u = B.map((v, a) => v - A[a]), w = C.map((v, a) => v - A[a]);
    const f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    if (Math.hypot(...f) < 1e-9) continue;
    const m = [0, 1, 2].map((a) => n(i)[a] + n(j)[a] + n(k)[a]);
    assert.ok(f[0] * m[0] + f[1] * m[1] + f[2] * m[2] > 0, `${label}: triangle ${t / 3} faces inward`);
  }
}

test('shapes: every part of every kind keeps exactly its own outer size, faces outward, and stays under the triangle cap', () => {
  let most = { good: 0, best: 0 }, seen = 0;
  for (const kind of Object.keys(ALL)) for (const part of buildKind(kind, {})) for (const level of ['good', 'best']) {
    const g = partShape(part.shape, part.size, level);
    if (!g) continue;
    seen++;
    const tris = g.indices.length / 3;
    most[level] = Math.max(most[level], tris);
    assert.ok(tris <= MAX_TRIANGLES[level], `${kind} ${part.shape} ${level}: ${tris}`);
    assert.ok([...g.positions, ...g.normals].every(Number.isFinite), kind);
    const [lo, hi] = bounds(g, part.size);
    for (let a = 0; a < 3; a++) {
      const half = part.shape === 'plane' && a === 1 ? 0 : part.size[a] / 2;
      assert.ok(Math.abs(hi[a] - half) < 1e-4 && Math.abs(lo[a] + half) < 1e-4, `${kind} ${part.shape} axis ${a}: ${lo[a]}..${hi[a]} for ${half}`);
    }
  }
  assert.ok(seen > 500 && most.good > 100 && most.best > most.good);
  for (const [type, size] of [['box', [3, 2, 0.5]], ['box', [0.5, 3, 0.01]], ['cylinder', [2, 1, 2]], ['cone', [3, 2, 3]], ['sphere', [2, 1, 3]], ['plane', [4, 0, 2]]]) {
    const g = partShape(type, size, 'good');
    facesOut(g, size, type);
    assert.deepEqual(g.positions, partShape(type, size, 'good').positions);
  }
});

test('shapes: plain keeps today\'s unit shapes, and tiny parts are left alone', () => {
  assert.equal(partShape('box', [1, 1, 1], 'plain'), null);
  assert.equal(partShape('box', [0.05, 0.05, 0.05], 'good'), null, 'tiny parts are left as they are');
  assert.equal(partShape('box', [NaN, 1, 1], 'good'), null);
  assert.ok(edgeRadius([10, 3, 1]) <= 0.035 && edgeRadius([1, 1, 0.05]) <= 0.0101);
  assert.ok(SIDES.best.around > SIDES.good.around && SIDES.good.edge < SIDES.best.edge);
});

test('patterns are laid out in metres, so a brick is the same size on a short and a long wall; grain follows the long side', () => {
  const front = [0, 0, 1];
  for (const length of [1, 10, 60]) assert.deepEqual(patternAt([length / 2, 2, 0.2], front, { size: [length, 3, 0.4] }), [length / 2, 2]);
  assert.deepEqual(patternAt([0.06, 2.5, 0.06], front, { size: [0.12, 3, 0.12], grain: true }), [2.5, 0.06]);
  assert.deepEqual(patternAt([1, 0.06, 0.2], front, { size: [3, 0.12, 0.4], grain: true }), [1, 0.06]);
  assert.deepEqual(patternAt([1, 3, 2], [0, 1, 0]), [1, 2]);
  const around = patternAt([3, 5, 0], [1, 0, 0], { size: [6, 10, 6], round: true });
  assert.ok(Math.abs(around[0] - (Math.PI / 2) * 3) < 1e-9 && around[1] === 5, 'around a tower of 3 m radius, in metres of its wall');
});

test('rules: every colour of every kind has a name, so nothing is drawn by chance', () => {
  const missing = new Set();
  for (const kind of Object.keys(ALL)) for (const params of [{}, Object.fromEntries(ALL[kind].params.map((p) => [p.name, p.max]))]) {
    const isAnimal = ruleFor({ kind, colour: '#000000' }).is === 'skin';
    for (const part of buildKind(kind, params)) if (!isAnimal && !COLOUR_NAMES[part.colour.toLowerCase()]) missing.add(`${kind} ${part.colour}`);
  }
  // goods on shelves, clothes and floors have many colours of their own; they are smooth paint or cloth
  const ok = /^(goods_shelf|clothes_rail|floor_slab|wall_board|curtain|hospital_bed) /;
  assert.deepEqual([...missing].filter((m) => !ok.test(m)), []);
});

test('rules: what parts are made of, glass that can be seen through, and the material picker', () => {
  const r = (kind, colour, extra = {}) => ruleFor({ kind, colour, ...extra });
  assert.equal(r('bench', '#8a5a33').texture, 'wood');
  assert.equal(r('wall', '#8d9096').texture, 'stone');
  assert.equal(r('house', '#d9c9a8').texture, 'plaster');
  assert.equal(r('house', '#8b3a2f', { type: 'cone' }).texture, 'rooftile');
  assert.ok(r('bridge', '#6c7a89').metalness > 0.5);
  assert.equal(r('bus_stop', '#9fd3e6').glass, 'see');
  assert.equal(r('tram_stop', '#9fd3e6').glass, 'see');
  for (const k of ['house', 'shop', 'car', 'bus_vehicle', 'window_frame']) assert.equal(r(k, '#9fd3e6').glass, 'pane', k + ' has a closed body behind the glass');
  for (const m of MATERIAL_NAMES) {
    const got = r('house', '#8a5a33', { material: m });
    assert.equal(got.is, m, m);
    assert.equal(got.texture, SURFACES[m].texture, m);
    assert.equal(got.glow, null);
  }
  assert.equal(r('house', '#9fd3e6', { material: { name: 'glass' } }).glass, 'see');
  assert.equal(r('animal_dog', '#a8713f').texture, null);
  assert.equal(MATERIAL_PRESETS.brick.colour, '#9c4a3a');
});

test('rules: the table of what glows', () => {
  const g = (kind, colour, type = 'box') => ruleFor({ kind, colour, type }).glow;
  assert.equal(g('lamp_post', '#e8c547', 'sphere').when, 'dark');
  assert.equal(g('traffic_light', '#c0392b', 'sphere').when, 'always');
  assert.equal(g('screen', '#9fd3e6').when, 'always');
  assert.equal(g('house', '#9fd3e6').role, 'window');
  assert.equal(g('tower_block', '#5d7f93').when, 'dark');
  assert.equal(g('sign', '#f2f2f2').role, 'sign');
  for (const [kind, colour] of [['house', '#d9c9a8'], ['car', '#9fd3e6'], ['forklift', '#e8c547'], ['tent', '#e8c547'], ['bench', '#8a5a33']]) assert.equal(g(kind, colour), null, kind);
  // every row of the table is reached by a part of that kind
  for (const row of GLOW_TABLE) {
    const parts = buildKind(row.kind, {}).concat(row.kind === 'tower_block' ? buildKind(row.kind, { tone: 2 }) : []);
    const hit = parts.some((p) => ruleFor({ kind: row.kind, colour: p.colour, type: p.shape }).glow?.role === row.role);
    assert.ok(hit, `no part reaches glow row ${row.kind} ${row.is}`);
  }
});

test('rules: signs of age grow with wear, start at none, and never touch what glows or lives', () => {
  const stone = ruleFor({ kind: 'wall', colour: '#8d9096' });
  assert.deepEqual(wearAmounts(stone, 0), { dirt: 0, streak: 0, fade: 0, moss: 0, rust: 0 });
  const a = wearAmounts(stone, DEFAULT_WEAR), b = wearAmounts(stone, 1);
  assert.ok(a.moss > 0 && a.moss < b.moss && a.dirt < b.dirt);
  assert.equal(b.rust, 0);
  assert.ok(wearAmounts(ruleFor({ kind: 'bridge', colour: '#6c7a89' }), 1).rust > 0.5);
  assert.deepEqual(wearAmounts(stone, undefined), a);
  assert.deepEqual(wearAmounts(stone, 7), b);
  assert.ok(Object.values(wearAmounts(ruleFor({ kind: 'animal_dog', colour: '#a8713f' }), 1)).every((v) => v === 0));
  assert.ok(Object.values(wearAmounts(ruleFor({ kind: 'lamp_post', colour: '#e8c547', type: 'sphere' }), 1)).every((v) => v === 0));
});

test('rules: lamps come on in the dark, and only the nearest few light the ground', () => {
  assert.equal(darkness([0, 0.9, 0]), 0);
  assert.equal(darkness([0, -0.5, 0]), 1);
  assert.ok(darkness([1, 0.02, 0]) > 0 && darkness([1, 0.02, 0]) < 1);
  const lamps = Array.from({ length: 20 }, (_, i) => [i * 3, 4, 0]);
  assert.equal(nearestLamps(lamps, [30, 2, 0], LAMP_LIGHTS.good).length, 3);
  assert.deepEqual(nearestLamps(lamps, [30, 2, 0], 3).map((p) => p[0]), [30, 27, 33]);
});

// ---- the drawing side ----
const house = () => applyOperations(createWorld(), [
  { op: 'add_item', layer: 'build', id: 'h', kind: 'house', position: [3, 0, 4] },
  { op: 'add_item', layer: 'build', id: 'b', kind: 'bus_stop', position: [-6, 0, 0] },
  { op: 'add_item', layer: 'build', id: 'l', kind: 'lamp_post', position: [0, 0, 8] },
  { op: 'add_item', layer: 'build', id: 't', kind: 'traffic_light', position: [8, 0, 0] },
]);
const draw = (world, level, selected) => {
  const g = new THREE.Group(), d = createWorldDraw(THREE);
  d.itemsInto(g, buildScene(world, selected).meshes, { finish: { style: 'film', level } });
  return { g, d };
};
const env = (y) => ({ sunDir: [0.5, y, 0], wind: 0, level: 'good' });
const meshesOf = (g, id) => g.children.filter((o) => o.isMesh && o.userData.id === id);

test('drawing: surfaces at good and best; plain is untouched; the saved world is not changed', () => {
  const world = house(), before = JSON.stringify(world), exported = sceneToGlbParts(buildScene(world));
  for (const level of ['good', 'best']) {
    const { g } = draw(world, level);
    const wall = meshesOf(g, 'h')[0], window = meshesOf(g, 'h')[3], back = meshesOf(g, 'b')[0];
    assert.equal(wall.material.userData.surface.pattern, 'plaster');
    assert.ok(wall.geometry.attributes.position.count > 24, 'soft edges');
    assert.ok(window.material.envMap && !window.material.transparent && window.material.metalness > 0.3, 'a house window is a shiny pane');
    if (level === 'good') assert.ok(back.material.transparent && back.material.opacity < 0.5 && !back.material.isMeshPhysicalMaterial);
    else assert.ok(back.material.isMeshPhysicalMaterial && back.material.transmission > 0.9);
  }
  const plain = draw(world, 'plain').g;
  assert.ok(plain.children.every((o) => o.isMesh && ['BoxGeometry', 'ConeGeometry', 'CylinderGeometry', 'SphereGeometry'].includes(o.geometry.type)), 'the unit shapes of before');
  assert.ok(plain.children.every((o) => !o.material.userData.surface && !o.material.envMap));
  assert.equal(JSON.stringify(world), before);
  assert.deepEqual(sceneToGlbParts(buildScene(world)), exported);
});

test('drawing: the same world is drawn the same way twice, shapes are shared, and the marks stay with a thing that is moved or turned', () => {
  const a = draw(house(), 'good').g, b = draw(house(), 'good').g;
  const numbers = (g) => g.children.filter((o) => o.material?.userData.surface).map((o) => { const u = o.material.userData.surface.uniforms; return [o.material.userData.surface.pattern, u.uOffset.value.toArray(), u.uSize.value.toArray(), u.uSeed.value, u.uMoss.value, u.uDirt.value, o.material.color.toArray()]; });
  assert.deepEqual(numbers(a), numbers(b));
  const moved = applyOperations(house(), [{ op: 'move_item', layer: 'build', id: 'h', position: [40, 0, -7] }]);
  const offsets = (g) => meshesOf(g, 'h').map((o) => o.material.userData.surface?.uniforms.uOffset.value.toArray().map((v) => Math.round(v * 1000) / 1000));
  assert.deepEqual(offsets(draw(moved, 'good').g), offsets(a));
  assert.equal(meshesOf(a, 'h')[0].geometry, meshesOf(b, 'h')[0].geometry, 'one shape for one size');
});

test('drawing: a selected thing keeps the flat selection colour; a picked material is used at once', () => {
  const sel = draw(house(), 'good', { layer: 'build', id: 'h' }).g;
  for (const o of meshesOf(sel, 'h')) { assert.equal(o.material.color.getHexString(), 'ff2d55'); assert.equal(o.material.userData.surface, undefined); }
  const brick = applyOperations(house(), [{ op: 'set_material', layer: 'build', id: 'h', material: 'brick' }], { internal: true });
  // updated: why: on a building a picked material takes the walls; the roof keeps its own look
  const patterns = meshesOf(draw(brick, 'good').g, 'h').map((o) => o.material.userData.surface?.pattern);
  assert.equal(patterns[0], 'brick');
  assert.ok(patterns.includes('rooftile'), String(patterns));
  const glass = applyOperations(house(), [{ op: 'set_material', layer: 'build', id: 'h', material: 'glass' }], { internal: true });
  const panes = meshesOf(draw(glass, 'good').g, 'h');
  assert.ok(panes[0].material.transparent && !panes.every((o) => o.material.transparent), 'glass walls, and a roof that is still a roof');
});

test('drawing: lamps and windows light after dark, screens and traffic lights always; a few real lights, only when dark', () => {
  const { g, d } = draw(house(), 'good'), lamp = meshesOf(g, 'l')[1], window = meshesOf(g, 'h')[3], signal = meshesOf(g, 't').slice(2);
  const rig = g.children.find((o) => o.userData.lampRig);
  assert.equal(rig.userData.lampRig, 1);
  assert.equal(d.tick(g, 0, env(0.8)), 0, 'nothing here moves by itself, so the view is not drawn over and over');
  assert.ok(lamp.material.emissiveIntensity < 0.2 && window.material.emissiveIntensity === 0);
  assert.ok(rig.children.every((l) => !l.visible));
  assert.equal(signal.filter((o) => o.material.emissiveIntensity > 1).length, 1, 'one traffic lamp is lit, by day too');
  d.tick(g, 0, env(-0.5));
  assert.ok(lamp.material.emissiveIntensity > 2 && window.material.emissiveIntensity > 0.9);
  assert.ok(rig.children.every((l) => l.visible && l.intensity > 0 && !l.castShadow));
  const many = applyOperations(createWorld(), Array.from({ length: 12 }, (_, i) => ({ op: 'add_item', layer: 'build', id: `p${i}`, kind: 'lamp_post', position: [i * 6, 0, 0] })));
  for (const [level, cap] of Object.entries(LAMP_LIGHTS)) {
    const r = draw(many, level).g.children.find((o) => o.userData.lampRig);
    assert.equal(r.children.length, cap);
    const camera = new THREE.PerspectiveCamera(); camera.position.set(66, 2, 3); camera.updateMatrixWorld();
    r.update(camera);
    assert.ok(r.children.every((l) => l.position.x >= 66 - 6 * cap), 'the lamps nearest the camera');
  }
  assert.equal(draw(many, 'plain').g.children.some((o) => o.userData.lampRig), false);
});

test('drawing: a detailed shape of another helper can name a pattern or ask for signs of age; otherwise its material is the basic one', () => {
  const basic = surfaceMaterial(THREE, { colour: '#336699' }, { level: 'good', wear: 1 }).material;
  assert.equal(basic.userData.surface, undefined);
  const named = surfaceMaterial(THREE, { colour: '#9c4a3a', texture: 'brick' }, { level: 'good', wear: 0.3 }).material;
  assert.equal(named.userData.surface.pattern, 'brick');
  assert.ok(named.userData.surface.uniforms.uDirt.value > 0);
  const aged = surfaceMaterial(THREE, { colour: '#336699', weather: 1 }, { level: 'best', wear: 1 }).material;
  assert.ok(aged.userData.surface.uniforms.uDirt.value === 1 && aged.userData.surface.pattern === null);
  assert.equal(surfaceMaterial(THREE, { colour: '#9c4a3a', texture: 'brick' }, { level: 'plain' }).material.userData.surface, undefined);
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  named.onBeforeCompile(shader);
  for (const piece of ['uOffset', 'vSurfPos = sp']) assert.ok(shader.vertexShader.includes(piece), piece);
  for (const piece of ['textureGrad(uColourMap', 'sData.g + sRough', 'metalnessFactor *= 1.0 - sMetalLoss', 'sData.r * uBump', 'uLit > 0.5']) assert.ok(shader.fragmentShader.includes(piece), 'three.js still has the place for: ' + piece);
});

test('the contract names: tiles is the roof-tile pattern, and a texture named glass or glow is the special surface of that kind', () => {
  const ctx = { level: 'good', style: 'film', wear: 0.3, seed: 1 };
  const pattern = (texture) => surfaceMaterial(THREE, { colour: '#aa5533', texture }, ctx).material.userData.surface?.pattern;
  assert.equal(pattern('tiles'), 'rooftile');
  assert.equal(pattern('tiles'), pattern('rooftile'));
  const glass = surfaceMaterial(THREE, { colour: '#9fd3e6', texture: 'glass' }, ctx).material;
  assert.ok(glass.transparent && glass.opacity < 1, 'see-through');
  const glow = surfaceMaterial(THREE, { colour: '#ffcc66', texture: 'glow', glow: 3, when: 'always' }, ctx).material;
  assert.equal(glow.emissiveIntensity, 3);
  // at plain nothing of this runs: the old material
  const plain = surfaceMaterial(THREE, { colour: '#9fd3e6', texture: 'glass' }, { level: 'plain' }).material;
  assert.ok(!plain.transparent && plain.userData.surface === undefined);
});
