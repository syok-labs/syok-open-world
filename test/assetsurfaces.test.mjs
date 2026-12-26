// Free materials on surfaces: which parts take them, what they are put on, the operation, and that one set of pictures is shared and let go.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations, checkOperation, OP_NAMES } from '../src/ops.mjs';
import { buildScene } from '../src/editor/scene.mjs';
import { createWorldDraw } from '../src/worlddraw.mjs';
import * as A from '../src/assetsurfaces.mjs';
import { opsForThing, opsForChoice, isRoofing } from '../src/assettargets.mjs';
import * as THREE from '../site/vendor/three/three.module.js';

const house = () => applyOperations(createWorld('m'), [
  { op: 'add_item', layer: 'build', id: 'h', kind: 'house', position: [0, 0, 0] },
  { op: 'add_item', layer: 'ground', id: 'r', kind: 'road', position: [0, 0, 12] },
  { op: 'add_item', layer: 'ground', id: 'p', kind: 'city_ground', position: [0, 0, -12] },
  { op: 'add_item', layer: 'build', id: 'b', kind: 'bench', position: [6, 0, 0] },
]);
const brick = { id: 'brick_wall', name: 'Brick Wall', group: 'Brick', tags: [] }, slate = { id: 'slate', name: 'Slate', group: 'Roofing', tags: [] };
const apply = (w, ops) => applyOperations(w, ops, { internal: true });
const item = (w, layer, id) => w.layers[layer].items.find((i) => i.id === id);
const GOOD = { level: 'good', style: 'film', wear: 0.5 };
const draw = (d, w, finish = GOOD) => { const g = new THREE.Group(); d.itemsInto(g, buildScene(w).meshes, { finish }); return g.children; };
const pictured = (list) => list.filter((o) => o.material.userData?.pictures);
const settle = () => new Promise((r) => setTimeout(r, 0));

test('set_texture is internal, checked, keeps walls and roof apart, and a plain material replaces it', () => {
  assert.equal(OP_NAMES.includes('set_texture'), false);
  assert.match(checkOperation({ op: 'set_texture', layer: 'build', id: 'h', texture: 'ph:a' }), /unknown operation/);
  for (const bad of [{ layer: 'cast', texture: 'ph:a' }, { layer: 'build', texture: 'brick' }, { layer: 'build', texture: 'ph:a', part: 'floor' }, { layer: 'build', texture: 'ph:a', x: 1 }]) {
    assert.ok(checkOperation({ op: 'set_texture', id: 'h', ...bad }, { internal: true }), JSON.stringify(bad));
  }
  let w = apply(house(), [{ op: 'set_texture', layer: 'build', id: 'h', texture: 'ph:a' }, { op: 'set_texture', layer: 'build', id: 'h', texture: 'ph:b', part: 'roof' }]);
  assert.deepEqual([item(w, 'build', 'h').texture, item(w, 'build', 'h').roofTexture, validateWorld(w)], ['ph:a', 'ph:b', []]);
  w = apply(w, [{ op: 'set_texture', layer: 'build', id: 'h', texture: null }]);
  assert.deepEqual([item(w, 'build', 'h').texture, item(w, 'build', 'h').roofTexture], [undefined, 'ph:b']);
  w = apply(w, [{ op: 'set_material', layer: 'build', id: 'h', material: 'brick' }]);
  assert.equal(item(w, 'build', 'h').roofTexture, undefined);
  const bad = house(); item(bad, 'build', 'h').roofTexture = 'slate';
  assert.match(validateWorld(bad).join(), /roofTexture must look like/);
});

test('the choices: ground (made flat when there is none), roads, walls and roofs, each one list of operations', () => {
  const w = house();
  const ground = opsForChoice(w, 'ground', brick), after = apply(w, ground.ops);
  assert.deepEqual(ground.ops.map((o) => o.op), ['terrain_create', 'move_item', 'set_texture', 'set_texture']);
  assert.equal(item(after, 'ground', 'terrain').texture, 'ph:brick_wall');
  assert.equal(item(after, 'ground', 'p').texture, 'ph:brick_wall');
  assert.equal(item(after, 'ground', 'r').texture, undefined);
  assert.deepEqual(opsForChoice(after, 'ground', brick).ops.map((o) => o.op), ['set_texture', 'set_texture']);
  assert.deepEqual(opsForChoice(w, 'roads', brick).ops.map((o) => o.id), ['r']);
  assert.deepEqual(opsForChoice(w, 'walls', brick).ops.map((o) => o.id), ['h']);
  assert.deepEqual(opsForChoice(w, 'roofs', slate).ops.map((o) => [o.id, o.part]), [['h', 'roof']]);
  assert.equal(opsForChoice(createWorld('e'), 'roads', brick).message, 'There is no road in this world yet.');
  assert.equal(isRoofing(slate), true); assert.equal(isRoofing(brick), false);
  assert.equal(opsForThing(w, { layer: 'build', id: 'h' }, slate).ops[0].part, 'roof');
  assert.equal(opsForThing(w, { layer: 'build', id: 'h' }, brick).ops[0].part, undefined);
  assert.equal(opsForThing(w, { layer: 'build', id: 'b' }, slate).ops[0].part, undefined);
  assert.equal(opsForThing(w, { layer: 'cast', id: 'x' }, brick).ok, false);
});

test('a house takes a material on its walls and another on its roof; windows, trim and a road\'s centre line keep their own look', async () => {
  A.setMaterialLoader(async () => ({ ok: false }));
  const d = createWorldDraw(THREE);
  const w = apply(house(), [{ op: 'set_texture', layer: 'build', id: 'h', texture: 'ph:a' }, { op: 'set_texture', layer: 'build', id: 'h', texture: 'ph:b', part: 'roof' }, { op: 'set_texture', layer: 'ground', id: 'r', texture: 'ph:a' }]);
  const list = draw(d, w), sets = (id) => pictured(list).filter((o) => o.userData.id === id);
  assert.ok(sets('h').length >= 2 && sets('h').length < list.filter((o) => o.userData.id === 'h').length, 'some of the house, not all of it');
  const kinds = new Set(sets('h').map((o) => o.material.userData.surface?.pattern));
  assert.ok(kinds.has('plaster') && kinds.has('rooftile'), [...kinds].join());
  assert.equal(sets('r').length, 1, 'the road, not its line');
  assert.match(sets('r')[0].material.customProgramCacheKey(), /^pictures\|syok-surface$/);
  assert.equal(pictured(draw(d, w, { level: 'plain' })).length, 0, 'the plain look keeps plain colours');
  await settle();
  assert.deepEqual(A.picturesHeld(), [], 'let go when nothing uses them');
});

test('one set of pictures for many surfaces; only values change when they arrive; a failure leaves the plain colour', async () => {
  let asked = 0, arrive;
  A.setMaterialLoader(() => { asked++; return new Promise((r) => { arrive = r; }); });
  const d = createWorldDraw(THREE);
  let w = apply(house(), [{ op: 'set_texture', layer: 'ground', id: 'r', texture: 'ph:a' }, { op: 'set_texture', layer: 'ground', id: 'p', texture: 'ph:a' }]);
  const first = pictured(draw(d, w));
  assert.equal(first.length, 2);
  assert.equal(first[0].material.userData.pictures.uPhColour, first[1].material.userData.pictures.uPhColour, 'the same uniform');
  assert.deepEqual(first.map((o) => o.material.userData.pictures.uPhReady.value), [0, 0]);
  draw(d, w);
  await settle();
  assert.equal(asked, 1);
  arrive({ ok: true, sizeMm: [3000, 1500], colour: { width: 1, height: 1 } });
  await A.picturesSettled();
  assert.deepEqual([first[0].material.userData.pictures.uPhReady.value, ...first[0].material.userData.pictures.uPhSize.value.toArray()], [1, 3, 1.5]);
  draw(d, apply(w, [{ op: 'set_texture', layer: 'ground', id: 'r', texture: null }, { op: 'set_texture', layer: 'ground', id: 'p', texture: null }]));
  await settle();
  assert.deepEqual(A.picturesHeld(), []);
  const heard = []; const off = A.onPictures((r) => heard.push(r.ok));
  A.setMaterialLoader(async () => { throw new Error('offline'); });
  const failed = pictured(draw(d, w));
  await A.picturesSettled();
  assert.deepEqual([heard, failed[0].material.userData.pictures.uPhReady.value], [[false], 0]);
  off(); draw(d, house()); await settle();
});

test('the ground: its grass gives way only once the pictures are drawn, and a loaded building splits into walls and roof', async () => {
  let arrive;
  A.setMaterialLoader(() => new Promise((r) => { arrive = r; }));
  const d = createWorldDraw(THREE);
  const w = apply(house(), opsForChoice(house(), 'ground', brick).ops), terrain = buildScene(w).meshes.find((m) => m.type === 'terrain');
  const grass = d.terrainExtras(terrain, { finish: GOOD }), ground = d.terrainObject(terrain, { finish: GOOD });
  assert.equal(ground.material.userData.pictures.uPhGround.value, 1);
  assert.equal(grass.visible, true);
  await settle();
  arrive({ ok: true, colour: { width: 1, height: 1 } });
  await A.picturesSettled();
  d.tick(grass, 0, {});
  assert.equal(grass.visible, false);
  const box = new THREE.BoxGeometry(2, 2, 2);
  assert.deepEqual(A.wallsAndRoof(THREE, box).groups.map((g) => g.count), [30, 6]);
  assert.equal(Math.round(A.areaOf(box)), 24);
  d.terrainExtras(undefined, { finish: GOOD }); await settle();
});
