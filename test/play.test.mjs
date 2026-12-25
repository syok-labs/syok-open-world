// Play: the walker, with the real vendored Jolt library.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.mjs';
import { createWalk, WALK_SPEED } from '../src/play.mjs';
import { createTerrain, sampleHeight } from '../src/terrain.mjs';

let J;
before(async () => { J = await (await import('../site/vendor/jolt/jolt-physics.wasm.js')).default(); });

const item = (id, kind, position, extra = {}) => ({ id, kind, label: 'hand_made', position, ...extra });
const scene = (build = [], ground = []) => { const w = createWorld('walk'); w.layers.build.items.push(...build); w.layers.ground.items.push(...ground); return w; };
const walk = (w, input, seconds, from = { x: 0, z: 0 }) => {
  const walker = createWalk(J, w, from);
  for (let i = 0; i < seconds * 60; i++) walker.advance(input, 1 / 60);
  const p = walker.feet();
  walker.dispose();
  return p;
};
const ahead = { forward: 1, yaw: 0 };   // towards -z

test('walks forward and sideways at walking speed on flat ground, and stays on it', () => {
  const p = walk(scene(), ahead, 2);
  assert.ok(Math.abs(p[2] + 2 * WALK_SPEED) < 0.3 && Math.abs(p[0]) < 0.05, `${p}`);
  assert.ok(Math.abs(p[1]) < 0.06, `feet at ${p[1]}`);
  assert.ok(walk(scene(), { strafe: 1, yaw: 0 }, 1)[0] > 2.5);
  const both = walk(scene(), { forward: 1, strafe: 1, yaw: 0 }, 1);
  assert.ok(Math.hypot(both[0], both[2]) < WALK_SPEED + 0.1, 'walking at an angle is no faster');
});

test('a house stops the walker', () => {
  const p = walk(scene([item('h', 'house', [0, 0, -8])]), ahead, 5);
  assert.ok(p[2] > -5.1 && p[2] < -4, `stopped at the wall, z ${p[2]}`);
});

test('walks up a slope and follows the ground', () => {
  const t = createTerrain({ size: 33, cell: 1 });
  for (let j = 0; j < 33; j++) for (let i = 0; i < 33; i++) t.heights[j * 33 + i] = i * 0.3;
  const p = walk(scene([], [t]), { strafe: 1, yaw: 0 }, 3, { x: 8, z: 16 });
  assert.ok(p[0] > 14 && Math.abs(p[1] - sampleHeight(t, p[0], p[2])) < 0.2, `${p}`);
});

test('walking changes nothing in the world, and the same keys give the same path', () => {
  const w = scene([item('c', 'crate', [0, 0, -3], { loose: true })]), text = JSON.stringify(w);
  assert.deepEqual(walk(w, ahead, 2), walk(w, ahead, 2));
  assert.equal(JSON.stringify(w), text);
});
