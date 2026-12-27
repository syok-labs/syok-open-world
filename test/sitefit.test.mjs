// A building on a slope, a rock block that is moved, window panes, ceilings, materials on buildings and the borders of painted ground.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { memoryAdapter } from '../src/storage.mjs';
import { buildScene, sceneToGlbParts } from '../src/editor/scene.mjs';
import { fitSites, groundMoved, footprint, LEVELLED } from '../src/sitefit.mjs';
import { paintedMesh, terrainMesh } from '../src/terrain.mjs';
import { groundHeight } from '../src/walkgrid.mjs';
import { addDigOp } from '../src/dig.mjs';

const run = (w, ops) => applyOperations(w, ops, { internal: true });
// ground that rises 0.5 m for every metre east, from x = 0
function slope() {
  const w = run(createWorld('t'), [{ op: 'terrain_create', size: 41, cell: 2 }]);
  const t = w.layers.ground.items.find((i) => i.kind === 'heightgrid');
  const ox = t.position?.[0] ?? 0;
  for (let j = 0; j < t.size; j++) for (let i = 0; i < t.size; i++) t.heights[j * t.size + i] = Math.max(0, (ox + i * t.cell) * 0.5);
  t.shaped = true;
  return w;
}
const terrainOf = (w) => w.layers.ground.items.find((i) => i.kind === 'heightgrid');
const heightAt = (w, x, z) => { const t = terrainOf(w), [ox, oy, oz] = t.position ?? [0, 0, 0]; return oy + groundHeight(t, x - ox, z - oz); };
const item = (w, id) => w.layers.build.items.find((i) => i.id === id);
const house = (x, z, y = 0, id = 'h') => ({ op: 'add_item', layer: 'build', id, kind: 'house', position: [x, y, z] });
const cornersLevel = (w, id) => {
  const it = item(w, id), f = footprint(it);
  for (const x of [f.x0, 0, f.x1]) for (const z of [f.z0, 0, f.z1]) assert.ok(Math.abs(heightAt(w, it.position[0] + x, it.position[2] + z) - it.position[1]) < 0.02, `${id} at ${x},${z}: ${heightAt(w, it.position[0] + x, it.position[2] + z)} and ${it.position[1]}`);
};

test('a building put on a slope gets a level pad and stands on it; what stood there goes with the ground', () => {
  const w = run(slope(), [{ op: 'add_item', layer: 'build', id: 'l', kind: 'lamp_post', position: [15, heightAt(slope(), 15, 0), 0] }]);
  const out = run(w, [house(12, 0, heightAt(w, 12, 0))]);
  cornersLevel(out, 'h');
  assert.ok(Math.abs(item(out, 'l').position[1] - heightAt(out, 15, 0)) < 0.05, 'the lamp post is still on the ground');
  assert.equal(groundMoved(w, out), true);
  assert.equal(heightAt(out, 30, 30), heightAt(w, 30, 30), 'the land further off is as it was');
  assert.deepEqual(run(w, [house(12, 0, heightAt(w, 12, 0))]), out, 'the same numbers every time');
});

test('a house lifted into the air, one on flat ground and a plain world are left alone', () => {
  const w = slope();
  const up = run(w, [house(12, 0, 40)]);
  assert.equal(item(up, 'h').position[1], 40);
  assert.equal(groundMoved(w, up), false);
  const flat = run(createWorld('t'), [house(5, 5)]);
  assert.deepEqual(item(flat, 'h').position, [5, 0, 5]);
});

test('moving a building onto a slope is one Undo, and the line says the ground was levelled', () => {
  const app = createEditorApp({ adapter: memoryAdapter() });
  const w = run(slope(), [house(-20, 0)]);
  assert.equal(app.openWorld(w).ok, true);
  app.select('build', 'h');
  const before = app.nlStore().getWorld();
  const r = app.moveSelectedTo([12, 0, 0]);
  assert.ok(r.message.includes(LEVELLED), r.message);
  cornersLevel(app.nlStore().getWorld(), 'h');
  app.undo();
  assert.deepEqual(app.nlStore().getWorld(), before);
});

test('a moved rock block settles onto the ground where it lands, with no pad', () => {
  const w = slope();
  const placed = run(w, [addDigOp(w, -20, 0)]);
  const id = item(placed, placed.layers.build.items.at(-1).id).id;
  const moved = run(placed, [{ op: 'move_item', layer: 'build', id, position: [20, item(placed, id).position[1], 0] }]);
  const rock = item(moved, id), f = footprint(rock);
  assert.ok(Math.abs(rock.position[1] - heightAt(moved, 20 + f.x0, 0)) < 0.05, `${rock.position[1]} is on its lowest side`);
  assert.equal(groundMoved(placed, moved), false);
});

test('fitSites changes only the copy it is given', () => {
  const before = slope(), after = structuredClone(before);
  after.layers.build.items.push({ id: 'h', kind: 'house', label: 'hand_made', position: [12, 6, 0] });
  const kept = JSON.stringify(before);
  fitSites(before, after, [{ op: 'add_item', layer: 'build', id: 'h' }]);
  assert.equal(JSON.stringify(before), kept);
  assert.notEqual(JSON.stringify(terrainOf(after).heights), JSON.stringify(terrainOf(before).heights));
});

test('a material on a rock block is in the scene, with its shine', () => {
  const w = createWorld('t');
  const placed = run(w, [addDigOp(w, 0, 0)]), id = placed.layers.build.items[0].id;
  const brick = run(placed, [{ op: 'set_material', layer: 'build', id, material: 'brick' }]);
  const [a] = buildScene(placed).meshes, [b] = buildScene(brick).meshes;
  assert.notEqual(a.colour, b.colour);
  assert.equal(b.material.name, 'brick');
});

test('a furnished room: each window has a pane proud of both wall faces, and a ceiling seen only from below', () => {
  const w = run(createWorld('t'), [{ op: 'furnish_room', prefix: 'r', room: { width: 6, depth: 5, height: 2.8, style: 'living', doors: [{ wall: 'south', offset: 3 }], windows: [{ wall: 'north', offset: 3 }] } }]);
  const panes = w.layers.build.items.filter((i) => i.kind === 'window_frame').map((i) => i.position[2]).sort((a, b) => a - b);
  assert.equal(panes.length, 2);
  assert.ok(panes[0] < -2.6 && panes[1] > -2.4, String(panes));
  const scene = buildScene(w);
  assert.ok(scene.meshes.some((m) => m.ceiling === true && m.type === 'plane'));
  const part = sceneToGlbParts(scene).find((p) => p.kind === 'trimesh' && p.normals[1] === -1);
  assert.ok(part, 'the exported ceiling faces down');
});

test('painted ground: a path border is drawn in half metre steps and no height changes', () => {
  const w = run(createWorld('t'), [{ op: 'terrain_create', size: 9, cell: 2 }]);
  const t = terrainOf(w);
  for (let j = 0; j < 9; j++) t.materials[j * 9 + Math.min(8, j)] = 5;
  const smooth = paintedMesh(t), plain = terrainMesh(t);
  assert.ok(smooth.positions.length > plain.positions.length * 3);
  assert.deepEqual(smooth.positions.slice(0, plain.positions.length), plain.positions);
  assert.ok(smooth.positions.every((v, i) => i % 3 !== 1 || v === 0));
  assert.equal(smooth.paint.length, smooth.positions.length / 3);
  t.materials.fill(0);
  assert.equal(paintedMesh(t).positions.length, plain.positions.length, 'one paint: nothing is added');
});

test('a ceiling never throws a shadow, in either look: the room under it stays lit', async () => {
  const fs = await import('node:fs');
  for (const f of ['../src/worlddraw.mjs', '../site/editor/finish-scene.js']) assert.match(fs.readFileSync(new URL(f, import.meta.url), 'utf8'), /castShadow = !(m|o\.userData)\.ceiling && castsShadow/, f);
});
