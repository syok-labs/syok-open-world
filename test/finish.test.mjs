// The Look's seam: the pure rules, the registries, and that at level plain (and with no finish at all) a world is drawn into exactly the same
// three.js objects as before the Look, whatever is plugged in. Above plain, a part with no detailed shape goes through surfaces.mjs.
// Tests that need to say exactly what is plugged in take every registration away first (resetRich, resetSurfaces) and put them back after.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../site/vendor/three/three.module.js';
import { LOOK_STYLES, DEFAULT_STYLE, LEVELS, DEFAULT_WEAR, validateFinish, finishOf, levelFor, isSoftwareRenderer, envFor, checkSetFinish, parseFinish } from '../src/finish.mjs';
import { registerRich, resetRich, richFor, seedOf } from '../src/richdraw.mjs';
import { registerSurface, resetSurfaces, surfaceMaterial, partGeometry, partSurface } from '../src/surfaces.mjs';
import { createWorldDraw, CAST_COLOURS } from '../src/worlddraw.mjs';
import { createWorld, validateWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { buildScene } from '../src/editor/scene.mjs';
import { clampParams } from '../src/kinds.mjs';

const world = () => applyOperations(createWorld('Look'), [
  { op: 'add_item', layer: 'build', id: 'house-1', kind: 'house', position: [2, 0, -3], rotationY: 30, params: { width: 6 } },
  { op: 'add_item', layer: 'build', id: 'wall-1', kind: 'wall', position: [-6, 0, 0] },
  { op: 'add_item', layer: 'ground', id: 'pond-1', kind: 'pond', position: [8, 0, 4] },
  { op: 'terrain_create', size: 9, cell: 2, amplitude: 1, seed: 4 },
  { op: 'set_material', layer: 'build', id: 'wall-1', material: 'brick' },
], { internal: true });

test('styles, levels and the saved field', () => {
  assert.deepEqual(LOOK_STYLES, ['film', 'natural', 'plain']); assert.equal(DEFAULT_STYLE, 'film'); assert.deepEqual(LEVELS, ['plain', 'good', 'best']);
  assert.equal(validateFinish(undefined), null);
  assert.equal(validateFinish({ style: 'natural', wear: 0.8 }), null);
  for (const bad of [null, [], {}, { style: 'oil' }, { style: 'film', wear: 2 }, { style: 'film', wear: '1' }, { style: 'film', extra: 1 }]) assert.equal(typeof validateFinish(bad), 'string', JSON.stringify(bad));
  assert.deepEqual(finishOf(createWorld()), { style: 'film', wear: DEFAULT_WEAR });
  assert.deepEqual(finishOf({ finish: { style: 'plain', wear: 1 } }), { style: 'plain', wear: 1 });
  assert.deepEqual(validateWorld({ ...createWorld('x'), finish: { style: 'plain' } }), []);
  assert.equal(validateWorld({ ...createWorld('x'), finish: { style: 'oil' } }).length, 1);
});

test('set_finish is internal, one field or two, and the usual look is not stored', () => {
  const w = createWorld('x');
  assert.throws(() => applyOperations(w, [{ op: 'set_finish', style: 'plain' }]), /unknown operation/);
  const set = (from, o) => applyOperations(from, [{ op: 'set_finish', ...o }], { internal: true });
  const plain = set(w, { style: 'plain' });
  assert.deepEqual(plain.finish, { style: 'plain' });
  assert.deepEqual(loadWorld(saveWorld(plain)).finish, { style: 'plain' });
  assert.equal(set(plain, { style: 'film' }).finish, undefined);
  assert.deepEqual(set(w, { wear: 0.9 }).finish, { style: 'film', wear: 0.9 });
  assert.deepEqual(set(set(w, { wear: 0.9 }), { style: 'natural' }).finish, { style: 'natural', wear: 0.9 });
  for (const bad of [{ op: 'set_finish' }, { op: 'set_finish', style: 'x' }, { op: 'set_finish', wear: -1 }, { op: 'set_finish', style: 'film', level: 'best' }]) assert.equal(typeof checkSetFinish(bad), 'string');
});

test('levelFor and the software renderer names', () => {
  assert.equal(levelFor({}), 'good');
  assert.equal(levelFor({ fast: true }), 'best');
  assert.equal(levelFor({ slow: true, fast: true }), 'plain');
  assert.equal(levelFor({ software: true }), 'plain');
  assert.equal(levelFor({ software: true, quality: 'high' }), 'best');
  assert.equal(levelFor({ quality: 'low', fast: true }), 'good');
  assert.equal(levelFor({ quality: 'high', slow: true }), 'best');
  assert.equal(levelFor({ recording: true, slow: true }), 'best');
  assert.equal(levelFor({ recording: true, software: true }), 'plain');
  assert.equal(levelFor({ style: 'plain', quality: 'high', recording: true }), 'plain');
  for (const n of ['Google SwiftShader', 'llvmpipe (LLVM 15)', 'Software Rasterizer', 'Microsoft Basic Render Driver']) assert.ok(isSoftwareRenderer(n), n);
  assert.ok(!isSoftwareRenderer('ANGLE (Intel, Intel(R) UHD Graphics 620)'));
  assert.deepEqual(envFor({ wind: -0.5, direction: [1, 0, 0], sunColor: [1, 0.5, 0] }, 'best'), { wind: -0.5, sunDir: [1, 0, 0], sunColour: [1, 0.5, 0], level: 'best' });
});

test('sentences about the look, and sentences that are not', () => {
  for (const [s, style] of [['Make it look like a film.', 'film'], ['make everything look real', 'film'], ['natural look', 'natural'], ['Plain look, please', 'plain'], ['turn the film look off', 'plain'], ['turn off the film look', 'plain'], ['turn on the film look', 'film']]) assert.deepEqual(parseFinish(s), { style }, s);
  for (const s of ['add a film crew', 'make the house look real big', 'make a natural park', 'plain wooden house', 'record a film', 'turn off the rain']) assert.equal(parseFinish(s), null, s);
});

test('buildScene attaches the item to every shape of a parametric kind and to the height grid', () => {
  const scene = buildScene(world());
  const house = scene.meshes.filter((m) => m.id === 'house-1');
  assert.ok(house.length > 1 && house.every((m) => m.item === house[0].item));
  assert.deepEqual(house[0].item, { id: 'house-1', layer: 'build', kind: 'house', params: clampParams('house', { width: 6 }), position: [2, 0, -3], rotationY: 30, scale: 1 });
  assert.equal(scene.meshes.find((m) => m.id === 'wall-1').item.material, 'brick');
  const ground = scene.meshes.find((m) => m.type === 'terrain');
  assert.deepEqual(Object.keys(ground.item.params), ['size', 'cell', 'heights', 'materials', 'keep']);
});

// ---- what is drawn ----
const flat = (o) => ({
  type: o.type, geometry: [o.geometry.type, o.geometry.attributes.position.count], position: o.position.toArray(), rotation: o.rotation.toArray(), scale: o.scale.toArray(), userData: o.userData,
  material: (({ uuid, metadata, ...m }) => m)(o.material.toJSON()),
});
// the drawing of one plain part as it was before the Look
function before(scene) {
  return scene.meshes.filter((m) => m.type !== 'terrain').map((m) => {
    const geometry = { box: new THREE.BoxGeometry(1, 1, 1), cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 24), cone: new THREE.ConeGeometry(0.5, 1, 24), sphere: new THREE.SphereGeometry(0.5, 24, 16), plane: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2) }[m.type];
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: m.colour, side: m.type === 'plane' ? THREE.DoubleSide : THREE.FrontSide, ...(m.material ? { roughness: m.material.roughness, metalness: m.material.metalness } : {}) }));
    mesh.position.set(...m.position); mesh.rotation.set(...m.rotation.map((v) => v * Math.PI / 180));
    mesh.scale.set(m.size[0] || 1, m.type === 'plane' ? 1 : m.size[1], m.size[2] || 1);
    mesh.userData = { layer: m.layer, id: m.id };
    return flat(mesh);
  });
}
const drawn = (draw, scene, finish) => { const g = new THREE.Group(); draw.itemsInto(g, scene.meshes, { finish }); return g.children; };

const strip = ({ uuid, metadata, ...m }) => m;
const oldGround = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, wireframe: false });
// runs `fn` with nothing plugged in, then puts every registration back
const bare = (fn) => { const backRich = resetRich(), backSurfaces = resetSurfaces(); try { return fn(); } finally { backRich(); backSurfaces(); } };
const tri = (extra = {}) => ({ positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), indices: new Uint32Array([0, 1, 2]), surface: { colour: '#00ff00' }, ...extra });

// The promise that never ends: no finish, and level plain, are exactly the drawing of before the Look.
function plainIsOld() {
  const draw = createWorldDraw(THREE), scene = buildScene(world(), { layer: 'build', id: 'house-1' }), want = before(scene);
  const terrain = scene.meshes.find((m) => m.type === 'terrain');
  for (const finish of [undefined, { style: 'film', level: 'plain' }, { style: 'plain', level: 'plain', wear: 1 }]) {
    assert.deepEqual(drawn(draw, scene, finish).map(flat), want, JSON.stringify(finish));
    const obj = draw.terrainObject(terrain, { finish });
    assert.deepEqual(strip(obj.material.toJSON()), strip(oldGround().toJSON()));
    assert.deepEqual(obj.userData, { ground: true });
    assert.equal(draw.terrainExtras(terrain, { finish }), null);
  }
}
test('with no finish and at plain the objects are the same as before the Look, with whatever this build plugs in', plainIsOld);

test('with no finish and at plain the objects are the same as before the Look, also with a detailed shape for every kind and a surface for the ground', () => {
  let calls = 0;
  const kinds = [...new Set(buildScene(world()).meshes.map((m) => m.kind)), 'heightgrid'];
  const offs = [registerRich(kinds, { id: 'test-all', build: () => { calls++; return { meshes: [tri()] }; } }),
    registerSurface('ground', (T) => { calls++; return { material: new T.MeshBasicMaterial() }; })];
  try { plainIsOld(); } finally { for (const off of offs) off(); }
  assert.equal(calls, 0, 'nothing of the Look runs at plain');
});

test('above plain with nothing plugged in, every part is drawn through surfaces.mjs and stays where it was', () => bare(() => {
  const draw = createWorldDraw(THREE), scene = buildScene(world()), finish = { style: 'film', level: 'good' };
  const ctx = (m) => ({ level: 'good', style: 'film', wear: DEFAULT_WEAR, seed: seedOf(m.id) });
  const parts = scene.meshes.filter((m) => m.type !== 'terrain'), old = before(scene), got = drawn(draw, scene, finish);
  assert.equal(got.length, parts.length);
  got.forEach((o, i) => {
    const m = parts[i], shape = partGeometry(THREE, m, ctx(m));
    if (shape) assert.equal(o.geometry, shape, 'the shape partGeometry gave'); else assert.deepEqual(flat(o).geometry, old[i].geometry);
    const made = surfaceMaterial(THREE, partSurface(m, ctx(m)), { ...ctx(m), vertexColors: false, instanced: false, sway: false });
    assert.deepEqual(strip(o.material.toJSON()), strip(made.material.toJSON()), `${m.id} is made of what surfaces.mjs says`);
    assert.deepEqual([o.position.toArray(), o.rotation.toArray(), o.scale.toArray()], [old[i].position, old[i].rotation, old[i].scale]);
    assert.deepEqual([o.userData.layer, o.userData.id, o.userData.rich], [m.layer, m.id, undefined]);
  });
  // the ground: surface kind 'ground' with vertex colours; with no such surface registered it is the old material
  const terrain = scene.meshes.find((m) => m.type === 'terrain'), obj = draw.terrainObject(terrain, { finish });
  assert.deepEqual(strip(obj.material.toJSON()), strip(oldGround().toJSON()));
  assert.deepEqual(obj.userData, { ground: true });
  assert.equal(draw.terrainExtras(terrain, { finish }), null);
  let asked = null;
  const off = registerSurface('ground', (T, spec, c) => { asked = [spec, c]; return { material: new T.MeshBasicMaterial() }; });
  try {
    const mine = draw.terrainObject(terrain, { finish });
    assert.ok(mine.material.isMeshBasicMaterial && mine.material.polygonOffset, 'the registered ground surface, still pushed back behind flat roads');
    assert.deepEqual(asked, [{ colour: '#ffffff', roughness: 0.95, kind: 'ground' }, { level: 'good', style: 'film', wear: DEFAULT_WEAR, vertexColors: true, instanced: false, sway: false }]);
  } finally { off(); }
}));

test('resetRich and resetSurfaces take everything away and put everything back', () => {
  const offRich = registerRich('test-kind', { id: 'kept', build: () => null }), offSurface = registerSurface('test-kept', () => null);
  try {
    const backRich = resetRich(), backSurfaces = resetSurfaces();
    assert.equal(richFor('test-kind'), null);
    let ran = 0; const offInside = registerSurface('test-kept', () => { ran++; return null; });
    surfaceMaterial(THREE, { colour: '#ffffff', kind: 'test-kept' }, { level: 'good' }); assert.equal(ran, 1, 'only what was registered after the reset runs');
    offInside(); backRich(); backSurfaces();
    assert.equal(richFor('test-kind').id, 'kept');
    surfaceMaterial(THREE, { colour: '#ffffff', kind: 'test-kept' }, { level: 'good' }); assert.equal(ran, 1, 'what was registered inside the reset is gone again');
  } finally { offRich(); offSurface(); }
});

// ---- a registered detailed shape ----

test('a registered drawer replaces the parts above plain only, is placed, picked, ticked, kept between drawings and dropped when unused', () => bare(() => {
  let builds = 0, ctxSeen = null, ticks = [];
  const offSurface = registerSurface('test-leaf', (T, spec, ctx) => ({ material: new T.MeshBasicMaterial({ color: spec.colour }), tick: (time, env) => ticks.push([time, env.wind, ctx.sway]) }));
  const off = registerRich(['house'], { id: 'test', build(item, ctx) {
    builds++; ctxSeen = ctx;
    const copies = new Float32Array(32); new THREE.Matrix4().toArray(copies, 0); new THREE.Matrix4().makeTranslation(3, 0, 0).toArray(copies, 16);
    return { meshes: [tri({ colors: new Float32Array(9), sway: new Float32Array(3), surface: { colour: '#ffffff', kind: 'test-leaf' } }), tri({ instances: copies, finishOnly: true })] };
  } });
  try {
    assert.equal(richFor('house').id, 'test');
    const draw = createWorldDraw(THREE), finish = { style: 'natural', level: 'best', wear: 0.6 }, scene = buildScene(world());
    assert.deepEqual(drawn(draw, scene, { style: 'film', level: 'plain' }).map(flat), before(scene));
    assert.equal(builds, 0);
    const group = new THREE.Group(); draw.itemsInto(group, scene.meshes, { finish });
    const house = group.children.filter((o) => o.userData.id === 'house-1');
    assert.equal(house.length, 2);
    assert.deepEqual(ctxSeen, { level: 'best', style: 'natural', wear: 0.6, seed: seedOf('house-1') });
    const [leaf, many] = house;
    assert.deepEqual([leaf.userData.layer, leaf.userData.id, leaf.userData.rich], ['build', 'house-1', true]);
    assert.deepEqual(leaf.position.toArray(), [2, 0, -3]);
    assert.ok(Math.abs(leaf.rotation.y - Math.PI / 6) < 1e-12);
    assert.ok(leaf.geometry.attributes.color && leaf.geometry.attributes.sway && leaf.geometry.index);
    assert.ok(many.isInstancedMesh && many.count === 2 && many.userData.finishOnly);
    assert.ok(group.children.some((o) => o.userData.id === 'wall-1' && !o.userData.rich), 'other kinds are drawn as before');
    assert.equal(draw.tick(group, 2.5, envFor({ wind: 0.4 }, 'best')), 1);
    assert.deepEqual(ticks, [[2.5, 0.4, true]]);
    // the same item again: not built again, the same geometry
    const again = drawn(draw, buildScene(world()), finish).find((o) => o.userData.id === 'house-1');
    assert.equal(builds, 1); assert.equal(again.geometry, leaf.geometry);
    // selected: the same geometry in the selection colour
    const marked = drawn(draw, buildScene(world(), { layer: 'build', id: 'house-1' }), finish).find((o) => o.userData.id === 'house-1');
    assert.equal(marked.material.color.getHex(), CAST_COLOURS.selected); assert.equal(builds, 1);
    // no longer drawn: let go
    let gone = 0; leaf.geometry.addEventListener('dispose', () => gone++);
    drawn(draw, scene, { level: 'plain' });
    assert.equal(gone, 1);
  } finally { off(); offSurface(); }
  assert.equal(richFor('house'), null);
  assert.ok(surfaceMaterial(THREE, { colour: '#ffffff', kind: 'test-leaf' }, { level: 'best' }).material.isMeshStandardMaterial, 'taken back');
}));

test('a drawer for the height grid adds extras on top of the ground', () => bare(() => {
  const off = registerRich('heightgrid', { id: 'grass', build: () => ({ meshes: [tri()] }) });
  try {
    const draw = createWorldDraw(THREE), terrain = buildScene(world()).meshes.find((m) => m.type === 'terrain');
    assert.equal(draw.terrainExtras(terrain, { finish: { level: 'plain' } }), null);
    const extras = draw.terrainExtras(terrain, { finish: { level: 'good' } });
    assert.equal(extras.children.length, 1);
    assert.deepEqual(extras.children[0].userData, { layer: 'ground', id: 'terrain', ground: true, rich: true });
  } finally { off(); }
}));

test('seedOf is the same every time', () => {
  assert.equal(seedOf('tree-1'), seedOf('tree-1')); assert.notEqual(seedOf('tree-1'), seedOf('tree-2')); assert.equal(seedOf(''), 2166136261);
});

// ---- the film pipeline's own numbers and sentences ----
import { exposureFor, shadowRadiusFor, moonFor, pixelRatioFor, createPace, createFrameWatch, RETRY_AFTER, PROBE_EVERY, PROBE_FOR, parseFinish as readLook, SKIP_FRAMES, IDLE_HELD_MS, castsShadow, surroundShape, nightShare } from '../src/finish.mjs';
import { parseIntents, compileIntents } from '../src/director.mjs';
import { pickTool } from '../src/toolpick.mjs';
import { createWorld as newWorld } from '../src/world.mjs';
import { applyOperations as applyAll } from '../src/ops.mjs';

test('exposure rises toward night, shadows stay a sensible size, the moon is up and cool', () => {
  assert.ok(exposureFor(70) < exposureFor(10) && exposureFor(10) < exposureFor(-20));
  assert.ok(Math.abs(exposureFor(NaN) - 1) < 1e-9);
  assert.equal(shadowRadiusFor(1), 12); assert.equal(shadowRadiusFor(500), 60); assert.equal(shadowRadiusFor(40), 30);
  const m = moonFor({ direction: [0, -0.9, 0.4], lightMultiplier: 0.5 });
  assert.ok(m.direction[1] > 0.4 && m.colour[2] > m.colour[0] && m.intensity === 0.39);   // 0.78 at full light (was 0.6: raised with the darker grass so the night still reads)
  assert.ok(Math.abs(Math.hypot(...m.direction) - 1) < 1e-9);
});

test('good is held to 1.25 pixels per page pixel, best to 2, plain keeps what the view had', () => {
  assert.equal(pixelRatioFor('good', 2), 1.25); assert.equal(pixelRatioFor('best', 3), 2); assert.equal(pixelRatioFor('plain', 1.5), 1.5); assert.equal(pixelRatioFor('good', 1), 1);
});

test('Auto steps down after slow seconds, up after a long quick run, and never up again once down', () => {
  // a level is given up only after a check: one frame is left undrawn, and on a slow computer the next one still comes within one screen refresh
  const run = (pace, ms, level, n) => { for (let i = 0; i < n; i++) { let r = pace.sample(ms, level); if (r === 'check') r = pace.idle(16.7); if (r) return [r, i + 1]; } return null; };
  const slow = createPace();
  assert.deepEqual(run(slow, 100, 'best', 200), ['good', SKIP_FRAMES + 15]);          // best is a trial: a second and a half of 100 ms frames
  assert.deepEqual(run(slow, 400, 'good', 200), ['plain', SKIP_FRAMES + 10]);         // never on fewer than ten frames
  assert.equal(run(slow, 400, 'plain', 200), null);
  const quick = createPace();
  assert.deepEqual(run(quick, 16, 'good', 300), ['best', SKIP_FRAMES + 90]);
  assert.equal(run(quick, 100, 'best', 100)[0], 'good');
  assert.equal(run(quick, 16, 'good', 600), null);
  assert.equal(run(createPace(), 5000, 'good', 100), null);                            // a sleeping tab is not a slow computer
});

test('look sentences are read with no model, change only world.finish, and one Undo step is one op', () => {
  let w = newWorld('t');
  const say = (s) => { const r = compileIntents(w, parseIntents(s, w), {}); assert.equal(r.ok, true, `${s}: ${r.message}`); assert.equal(r.ops.length, 1, s); assert.match(r.message, /^Look: /); w = applyAll(w, r.ops, { internal: true }); };
  const layers = JSON.stringify(w.layers);
  say('natural look'); assert.deepEqual(w.finish, { style: 'natural' });
  say('please make everything look older'); assert.deepEqual(w.finish, { style: 'natural', wear: 0.6 });
  say('make it look newer'); assert.deepEqual(w.finish, { style: 'natural' });
  say('make it look brand new'); assert.deepEqual(w.finish, { style: 'natural', wear: 0 });
  say('turn off the film look'); assert.equal(w.finish.style, 'plain');
  say('make it look like a film'); assert.deepEqual(w.finish, { style: 'film', wear: 0 });
  assert.equal(JSON.stringify(w.layers), layers);
  for (const s of ['add a house', 'make the man look older', 'make it look old fashioned', 'make it night']) assert.equal(readLook(s), null, s);
  assert.equal(pickTool('change the look').tool.id, 'look');
});

test('glass throws no shadow, at any level; solid parts and tree wood do; moving leaves take their shadow with them', () => {
  assert.equal(castsShadow(new THREE.MeshStandardMaterial()), true);
  assert.equal(castsShadow(new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.24 })), false);
  assert.equal(castsShadow(new THREE.MeshPhysicalMaterial({ transmission: 0.96 })), false);
  const draw = createWorldDraw(THREE);
  const world = applyAll(newWorld('t'), [
    { op: 'add_item', layer: 'build', id: 'g-1', kind: 'wall', position: [0, 0, 0] }, { op: 'set_material', layer: 'build', id: 'g-1', material: 'glass' },
    { op: 'add_item', layer: 'build', id: 'w-1', kind: 'pond', position: [9, 0, 0] }, { op: 'add_item', layer: 'build', id: 't-1', kind: 'tree', position: [-9, 0, 0] },
  ], { internal: true });
  for (const level of ['good', 'best']) {
    const group = new THREE.Group();
    draw.itemsInto(group, buildScene(world).meshes, { finish: { style: 'film', level } });
    const of = (id) => group.children.filter((o) => o.userData.id === id);
    const glass = of('g-1').filter((o) => o.material.transparent || o.material.transmission > 0);   // the panes; a wall's solid footing does cast
    assert.ok(glass.length && glass.every((o) => !o.castShadow && o.receiveShadow), level);
    assert.ok(of('g-1').every((o) => o.castShadow === castsShadow(o.material)), level);
    assert.ok(of('w-1').some((o) => !o.castShadow), level);                              // the water sheet (the stone rim does cast)
    const tree = of('t-1');
    assert.ok(tree.length && tree.every((o) => o.castShadow === !o.userData.finishOnly), level);
    assert.ok(tree.every((o) => o.customDepthMaterial?.isMeshDepthMaterial), level);
    const leaf = tree.find((o) => o.isInstancedMesh), shader = { uniforms: {}, vertexShader: THREE.ShaderLib.depth.vertexShader };
    leaf.customDepthMaterial.onBeforeCompile(shader);
    assert.equal(shader.uniforms.uTreeTime, leaf.material.userData.treeUniforms.uTreeTime, 'the same numbers move both');
    assert.match(shader.vertexShader, /treeWorld\.x \+= treeLift/);
  }
});

// Frame times measured on an Intel UHD 620 (they snap to the screen's refresh: 16.7, 33.3, 50.0, 66.7 ms).
test('Auto with the measured frame times: best is a trial it gives up for good, good only when really slow', () => {
  // feeds a repeating list of frame times at the level the pace has settled on, and returns the levels it moved through
  const drive = (start, times, frames = 2000) => {
    const pace = createPace(), moves = [];
    let level = start;
    for (let i = 0; i < frames; i++) {
      let next = pace.sample(typeof times === 'function' ? times(level, i) : times, level);
      if (next === 'check') next = pace.idle(16.7);   // the undrawn frame comes in one refresh: the drawing was slow
      if (next) moves.push(level = next);
    }
    return moves;
  };
  assert.deepEqual(drive('best', 33.3), []);                                                  // village at best: stays
  assert.deepEqual(drive('good', 33.2), []);                                                  // village, desktop size, at good: stays
  const grass = (level) => (level === 'best' ? 50.0 : 16.7);
  assert.deepEqual(drive('good', grass), ['best', 'good']);                                   // grass: tried once, given up, never again
  // the same with the odd quick frame among the slow ones, as measured (about 20 frames a second)
  assert.deepEqual(drive('best', (level, i) => (level === 'best' && i % 14 ? 50.0 : 16.7)), ['good']);
  assert.deepEqual(drive('best', (level, i) => (i % 10 ? 16.8 : 33.7)), []);                  // the seaside town: mostly quick, stays
  const slow = createPace();
  let at = null, spent = 0;
  for (let i = 0; i < 200 && !at; i++) { at = slow.sample(66.7, 'good'); if (at === 'check') at = slow.idle(16.7); if (i >= SKIP_FRAMES) spent += 66.7; }
  assert.equal(at, 'plain');
  assert.ok(spent >= 3000 && spent < 3100, `${spent} ms`);
  assert.deepEqual(drive('good', 50.0), []);                                                  // 20 frames a second is still not given up at good
});

// Seen on the owner's computer: with the browser pane not showing, the page got one frame a second and the look was switched off as "slow".
test('late frames alone never give a level up: a page the browser holds back keeps its look', () => {
  // feeds frames `ms` apart at the settled level; each check is answered with an undrawn frame that took `empty` ms. Returns the moves and the checks.
  const drive = (pace, level, ms, empty, frames) => {
    const moves = [];
    let checks = 0;
    for (let i = 0; i < frames; i++) {
      let next = pace.sample(ms, level);
      if (next === 'check') { checks++; next = pace.idle(empty); }
      if (next) moves.push(level = next);
    }
    return { moves, checks, level };
  };
  for (const level of ['best', 'good']) {
    const held = createPace(), r = drive(held, level, 1000, 1000, 600);                       // ten minutes at one frame a second
    assert.deepEqual(r.moves, [], level);
    assert.ok(r.checks >= 20, `${level}: asked ${r.checks} times`);                           // it kept asking, and was told each time
    assert.equal(held.level(), null);                                                         // nothing was settled
  }
  const back = createPace();
  drive(back, 'good', 1000, 1000, 100);
  assert.deepEqual(drive(back, 'good', 16.7, 16.7, 200).moves, ['best']);                     // showing again and quick: best is still tried
  assert.deepEqual(drive(createPace(), 'best', 1000, 16.7, 100).moves, ['good', 'plain']);    // really that slow: the undrawn frame is quick
  const edge = createPace();
  assert.equal(edge.idle(16.7), null);                                                        // nothing was asked
  const ask = (pace) => { for (let i = 0; i < 100; i++) if (pace.sample(100, 'best') === 'check') return true; return false; };
  assert.ok(ask(edge)); assert.equal(edge.idle(IDLE_HELD_MS + 0.1), null);                    // just over: held back
  assert.ok(ask(edge)); assert.equal(edge.idle(NaN), null);
  assert.ok(ask(edge)); assert.equal(edge.sample(100, 'best'), 'check');                      // an unanswered check is asked again, not taken as a yes
  assert.equal(edge.idle(IDLE_HELD_MS), 'good');                                              // at the limit: the drawing was slow
  assert.equal(edge.level(), 'good');
});

test('the land around a grid meets its edge and runs far out below it; the moon fills in as the sun goes down', () => {
  const points = [];
  for (let k = 0; k < 3; k++) for (let i = 0; i < 3; i++) points.push(i * 2, i + k, k * 2);   // a 4 m grid with a sloping rim
  const s = surroundShape(Float32Array.from(points), -0.05);
  assert.equal(s.edge.length, 8);
  assert.equal(new Set(s.edge).size, 8);
  s.edge.forEach((p, j) => assert.deepEqual([...s.positions.slice(j * 3, j * 3 + 3)], points.slice(p * 3, p * 3 + 3)));
  const rest = [...s.positions.slice(8 * 3)];
  assert.ok(rest.every((v, i) => i % 3 !== 1 || Math.abs(v + 0.05) < 1e-6), 'the skirt and the far land lie at the level');
  assert.ok(Math.max(...rest.filter((v, i) => i % 3 === 0)) > 800);
  for (let t = 0; t < s.indices.length; t += 3) {     // every triangle faces up, so it is drawn and lit
    const [a, b, c] = [0, 1, 2].map((n) => s.positions.slice(s.indices[t + n] * 3, s.indices[t + n] * 3 + 3));
    assert.ok((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0, `triangle ${t / 3}`);
  }
  assert.equal(surroundShape(new Float32Array(15), 0), null);
  assert.equal(nightShare(40), 0); assert.equal(nightShare(-20), 1); assert.ok(nightShare(0) > 0 && nightShare(0) < 1);
});

// The view's frame loop, played out: every `refresh` ms the browser offers a frame; a frame that was drawn makes the next one come `cost` ms later
// (never sooner than the refresh), and `edits` says on which frames the scene's objects are put together again (that frame then costs `editCost`).
// With `held`, the browser offers a frame only every `held` ms whatever was drawn. Returns the levels moved through and how many frames were left undrawn.
function playLoop({ start, cost, frames, refresh = 16.7, held = 0, edits = () => false, editCost = 130, ok = () => true }) {
  const pace = createPace(), moves = [];
  let level = start, built = 0, now = 0, undrawn = 0;
  const watch = createFrameWatch({ sample: (ms) => pace.sample(ms, level), idle: (ms) => pace.idle(ms) });
  watch.drawn(now, built, level === 'plain');
  let last = typeof cost === 'function' ? cost(level) : cost;
  for (let i = 0; i < frames; i++) {
    now += held || Math.max(refresh, last);
    const edited = edits(i);
    if (edited) built++;
    const r = watch.begin(now, built, ok(i));
    if (r.level) { moves.push(level = r.level); built++; }                  // a new level draws the scene again
    if (r.hold) { undrawn++; last = 0; continue; }
    watch.drawn(now, built, level === 'plain');
    last = edited ? editCost : typeof cost === 'function' ? cost(level) : cost;
  }
  return { moves, undrawn, level };
}

test('the frame loop: a slow computer steps down, a held-back page and editing work do not', () => {
  // really slow at best (50 ms a frame), quick at good: one undrawn frame, then good, and it stays
  const slow = playLoop({ start: 'best', cost: (l) => (l === 'best' ? 50 : 16.7), frames: 2000 });
  assert.deepEqual(slow.moves, ['good']); assert.equal(slow.undrawn, 1);
  // slow at every level: best, good, plain, one undrawn frame for each step down
  const verySlow = playLoop({ start: 'best', cost: 120, frames: 2000 });
  assert.deepEqual(verySlow.moves, ['good', 'plain']); assert.equal(verySlow.undrawn, 2);
  // the browser offers one frame a second (pane not showing): nothing moves in twenty minutes, at either level
  for (const start of ['best', 'good']) {
    const r = playLoop({ start, cost: 16.7, held: 1000, frames: 1200 });
    assert.deepEqual(r.moves, [], start); assert.ok(r.undrawn >= 20, `${start}: ${r.undrawn} checks`);
  }
  // a slider dragged for a minute: the objects are put together again on every frame (130 ms each). Nothing is judged, nothing moves.
  const drag = playLoop({ start: 'good', cost: 16.7, edits: () => true, frames: 460 });
  assert.deepEqual(drag.moves, []); assert.equal(drag.undrawn, 0);
  // the same on a computer that is quick enough for best when left alone: editing on every other frame keeps best from being tried, and takes nothing away
  const mixed = playLoop({ start: 'good', cost: 16.7, edits: (i) => i % 2 === 0, frames: 2000 });
  assert.deepEqual(mixed.moves, []);
  // while recording or hidden nothing is judged
  assert.deepEqual(playLoop({ start: 'best', cost: 120, frames: 2000, ok: () => false }).moves, []);
  // a quick computer left alone still gets best
  assert.deepEqual(playLoop({ start: 'good', cost: 16.7, frames: 400 }).moves, ['best']);
  // an edit in the middle of really slow drawing only delays the step down
  const both = playLoop({ start: 'best', cost: 120, edits: (i) => i % 7 === 0, frames: 3000 });
  assert.deepEqual(both.moves, ['good', 'plain']);
});

test('the frame watch times only a drawn frame that carried no new objects, and never the plain picture', () => {
  const asked = [];
  const watch = createFrameWatch({ sample: (ms) => { asked.push(['sample', ms]); return null; }, idle: (ms) => { asked.push(['idle', ms]); return 'good'; } });
  assert.deepEqual(watch.begin(0, 0), { level: null, hold: false });           // nothing drawn yet
  watch.drawn(0, 0); assert.deepEqual(watch.begin(20, 0), { level: null, hold: false }); assert.deepEqual(asked, []);   // the first frame carried the new scene
  watch.drawn(20, 0); watch.begin(50, 0); assert.deepEqual(asked, [['sample', 30]]);
  watch.begin(70, 0); assert.equal(asked.length, 1);                            // the frame before was not drawn: nothing to time
  watch.drawn(70, 0); watch.begin(90, 1); assert.equal(asked.length, 1);        // objects were put together again after the timed frame
  watch.drawn(90, 1); watch.begin(110, 1); assert.equal(asked.length, 1);       // and the frame that first drew them is not timed
  watch.drawn(110, 1, true); watch.begin(130, 1); assert.equal(asked.length, 1); // the plain picture is never timed
  const check = createFrameWatch({ sample: () => 'check', idle: (ms) => { asked.push(['idle', ms]); return 'good'; } });
  check.drawn(0, 0); check.begin(10, 0); check.drawn(10, 0);
  assert.deepEqual(check.begin(110, 0), { level: null, hold: true });           // asked to check: this frame is left undrawn
  assert.deepEqual(check.begin(127, 0), { level: 'good', hold: false });        // 17 ms later the answer is passed on
  assert.deepEqual(asked.at(-1), ['idle', 17]);
});

// Seen on the owner's computer: a hidden browser pane shows a page's drawn frames late (200 ms, a second) but lets undrawn frames through
// quickly, which is exactly what slow drawing looks like. So the look can be switched off wrongly, and must be able to come back.
test('a look switched off gets another try: after 30 seconds of quick plain frames, once more after 2 minutes, then never', () => {
  const off = (pace, now) => {   // slow frames at good until the check, answered as slow drawing
    for (let i = 0; i < 200; i++) if (pace.sample(100, 'good', now) === 'check') return pace.idle(16.7, now);
    return null;
  };
  const quick = (pace, from, frames = 90, ms = 16.7) => { let r = null, now = from; for (let i = 0; i < frames && !r; i++) { now += ms; r = pace.sample(ms, 'plain', now); } return [r, now]; };
  const pace = createPace();
  assert.equal(off(pace, 1000), 'plain');
  assert.equal(pace.level(), 'plain');
  assert.deepEqual(quick(pace, 2000)[0], null);                                        // too soon: 30 seconds have not passed
  assert.equal(quick(pace, 1000 + RETRY_AFTER[0] - 1600, 90)[0], null);                // 90 quick frames that end just before the 30 seconds
  assert.equal(quick(pace, 1000 + RETRY_AFTER[0], 89)[0], null);                       // 89 are not enough
  const slowPlain = quick(pace, 40000, 300, 200);                                      // still held back: plain frames are late too
  assert.equal(slowPlain[0], null);
  let [r, now] = quick(pace, slowPlain[1], 90);
  assert.equal(r, 'good'); assert.equal(pace.level(), 'good');
  for (let i = 0; i < 400; i++) assert.equal(pace.sample(16.7, 'good', now += 16.7), null);   // it holds, and best is not tried again after a step down
  // slow again at good: off a second time; the next try waits 2 minutes
  assert.equal(off(pace, now), 'plain');
  assert.equal(quick(pace, now + RETRY_AFTER[0] + 5000)[0], null);
  [r, now] = quick(pace, now + RETRY_AFTER[1]);
  assert.equal(r, 'good');
  assert.equal(off(pace, now), 'plain');
  assert.equal(quick(pace, now + 10 * RETRY_AFTER[1], 500)[0], null);                  // twice is all
  // a clock that was never given (an older caller) simply never retries
  const blind = createPace();
  for (let i = 0; i < 200; i++) if (blind.sample(100, 'good') === 'check') blind.idle(16.7);
  assert.equal(blind.level(), 'plain');
  for (let i = 0; i < 500; i++) assert.equal(blind.sample(16.7, 'plain'), null);
  // plain that the pace did not choose (the user's own choice, a quality setting) is never timed into a try
  const chosen = createPace();
  for (let i = 0; i < 500; i++) assert.equal(chosen.sample(16.7, 'plain', 1e6 + i * 16.7), null);
});

test('while a try is due the view is asked for a short burst of frames every ten seconds, and not otherwise', () => {
  const pace = createPace();
  assert.equal(pace.wantsFrames(5000), false);                                         // nothing was switched off
  for (let i = 0; i < 200; i++) if (pace.sample(100, 'good', 1000) === 'check') pace.idle(16.7, 1000);
  assert.equal(pace.wantsFrames(1000 + RETRY_AFTER[0] - 1), false);                    // not yet due
  assert.equal(pace.wantsFrames(1000 + RETRY_AFTER[0]), true);
  assert.equal(pace.wantsFrames(1000 + RETRY_AFTER[0] + PROBE_FOR - 1), true);
  assert.equal(pace.wantsFrames(1000 + RETRY_AFTER[0] + PROBE_FOR), false);            // the burst is over
  assert.equal(pace.wantsFrames(1000 + RETRY_AFTER[0] + PROBE_EVERY), true);           // the next one, ten seconds later
  let now = 1000 + RETRY_AFTER[0];
  for (let i = 0; i < 90; i++) pace.sample(16.7, 'plain', now += 16.7);
  assert.equal(pace.level(), 'good');
  assert.equal(pace.wantsFrames(now + PROBE_EVERY), false);                            // the look is back on
});

// The whole loop with a clock: `late` makes every drawn frame come that many ms late while the page is held back (until `shownAt`), as a
// hidden pane does; undrawn frames come at the screen's refresh. Plain frames are drawn only when the pace asks for a burst, as in the view.
function playDay({ cost, late = 0, shownAt = Infinity, until }) {
  const pace = createPace(), moves = [];
  let level = 'good', built = 0, now = 0, lastDrew = false;
  const watch = createFrameWatch({ sample: (ms, t) => pace.sample(ms, level, t), idle: (ms, t) => pace.idle(ms, t) });
  while (now < until) {
    const held = now < shownAt;
    now += lastDrew ? Math.max(16.7, (level === 'plain' ? 2 : cost) + (held ? late : 0)) : 16.7;
    const r = watch.begin(now, built);
    if (r.level) { moves.push([Math.round(now / 1000), level = r.level]); built++; }
    lastDrew = !r.hold && (level !== 'plain' || pace.wantsFrames(now));
    if (lastDrew) watch.drawn(now, built, level === 'plain' && pace.level() !== 'plain');
  }
  return moves;
}

test('the whole loop: a wrongly switched-off look comes back by itself; a really slow computer is tried twice more and then left alone', () => {
  // a hidden pane: drawn frames 200 ms late, the drawing itself quick. The look is switched off (nothing can tell this from slow drawing),
  // stays off while the pane is hidden, and is back within a quarter of a minute of the pane showing again at 90 s.
  const hidden = playDay({ cost: 16.7, late: 200, shownAt: 90000, until: 200000 });
  assert.deepEqual(hidden.map((m) => m[1]), ['plain', 'good']);
  assert.ok(hidden[1][0] >= 90 && hidden[1][0] <= 105, `back on at ${hidden[1][0]} s`);
  // the same pane never shown again: the look stays off, and no try is wasted
  assert.deepEqual(playDay({ cost: 16.7, late: 200, until: 400000 }).map((m) => m[1]), ['plain']);
  // a computer that really cannot draw the look (100 ms a frame at good, plain is quick): off, tried at about 30 s, off, tried 2 minutes later, off for good
  const weak = playDay({ cost: 100, until: 900000 });
  assert.deepEqual(weak.map((m) => m[1]), ['plain', 'good', 'plain', 'good', 'plain']);
  assert.ok(weak[1][0] >= 30 && weak[1][0] <= 50 && weak[3][0] - weak[2][0] >= 120, JSON.stringify(weak));
  // a computer that keeps up is never touched (best is not in this play: it starts at good and frames of 30 ms are not a long quick run)
  assert.deepEqual(playDay({ cost: 30, until: 300000 }), []);
});
