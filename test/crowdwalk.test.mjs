// Crowds on the move (src/crowdwalk.mjs) with the REAL vendored Recast library.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../site/vendor/recast/recast-core.mjs';
import wasm from '../site/vendor/recast/recast-navigation.wasm-compat.js';
import { createNavmesh, walkWorld } from '../src/navmesh.mjs';
import { createCrowdWalk, crowdArea, crowdPaths, crowdKey, STEP } from '../src/crowdwalk.mjs';
import { buildCastPlan } from '../src/editor/shoot-panel.mjs';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';

await core.init(wasm);
const point = (i, x, z) => ({ op: 'add_item', layer: 'events', id: `route~crowd-1~${i}`, kind: 'route_point', position: [x, 0, z] });
const world = (count, start = 0, speed = 1.4, points = [[0, -20], [0, 20]]) => applyOperations(createWorld('Square'), [
  { op: 'add_item', layer: 'build', id: 'house-1', kind: 'house', position: [0, 0, 0] },
  { op: 'add_cast', id: 'crowd-1', kind: 'crowd', count, position: [0, 0, -20] },
  ...points.map(([x, z], i) => point(i, x, z)), { op: 'add_item', layer: 'events', id: 'route~crowd-1~speed', kind: 'route_speed', position: [speed, start, 0] },
]);
function walkOf(w) {
  const e = buildCastPlan(w)[0], ww = walkWorld(w);
  const built = createNavmesh(core, ww, crowdArea(ww, e));
  return { e, walk: createCrowdWalk(core, built, ww, e) };
}
const apart = (frame) => Math.min(...frame.flatMap((a, i) => frame.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.z - b.z))));

test('everyone walks for themself: round the house, apart from each other, and arrives in their own place', () => {
  for (const count of [12, 60]) {
    const { e, walk } = walkOf(world(count));
    assert.equal(walk.at(0).length, count);
    for (let t = 0; t <= 50; t += 0.5) {
      const f = walk.at(t);
      assert.ok(f.every((p) => !(Math.abs(p.x) < 4 && Math.abs(p.z) < 3)), `someone is inside the house at ${t} s`);
      if (t > 0) assert.ok(apart(f) > 0.55, `two people overlap at ${t} s: ${apart(f)}`);
    }
    const end = walk.at(60), goals = crowdPaths(e).map((p) => p.at(-1));
    assert.ok(end.every((p, i) => Math.hypot(p.x - goals[i][0], p.z - goals[i][1]) < 1.5 && p.speed < 0.2));
  }
});

test('the same world walks the same way, whatever order the times are asked in', () => {
  const a = walkOf(world(20)).walk, b = walkOf(world(20)).walk;
  const late = JSON.stringify(a.at(40)), early = JSON.stringify(a.at(7.3));
  assert.equal(JSON.stringify(b.at(7.3)), early); assert.equal(JSON.stringify(b.at(2)), JSON.stringify(a.at(2))); assert.equal(JSON.stringify(b.at(40)), late);
});

test('before the start time the crowd stands where it stood before this, and waits', () => {
  const { e, walk } = walkOf(world(8, 5));
  const first = walk.at(0);
  first.forEach((p, i) => assert.ok(Math.hypot(p.x - (e.route.points[0][0] + e.people[i].dx), p.z - (e.route.points[0][1] + e.people[i].dz)) < 0.2));
  assert.deepEqual(walk.at(5), first);
  assert.notDeepEqual(walk.at(5 + 30 * STEP), first);
});

test('the key changes with the route, the speed and the count; no mesh means no walk', () => {
  const a = buildCastPlan(world(8))[0], b = buildCastPlan(world(9))[0], c = buildCastPlan(world(8, 2))[0];
  assert.notEqual(crowdKey(a), crowdKey(b)); assert.notEqual(crowdKey(a), crowdKey(c)); assert.equal(crowdKey(a), crowdKey(buildCastPlan(world(8))[0]));
  assert.equal(createCrowdWalk(core, { ok: false }, walkWorld(world(8)), a), null);
});

test('a second run from scratch gives exactly the same numbers, for the biggest crowd and between steps', () => {
  const run = () => {
    const { walk } = walkOf(world(60, 1.5));
    const out = [];
    for (let i = 0; i <= 24 * 40; i++) out.push(walk.at(i / 24)); // every frame of a 40 second clip
    walk.destroy();
    return out;
  };
  const first = run();
  walkOf(world(7, 0, 3)).walk.at(20); // another walk in between must not change anything
  assert.deepStrictEqual(run(), first);
});

test('a very slow crowd walks, and a very fast one arrives', () => {
  const slow = walkOf(world(12, 0, 0.1)).walk;
  assert.ok(slow.at(60).every((p, i) => p.z - slow.at(0)[i].z > 2), 'at 0.1 m/s everyone has moved on after a minute');
  const { e, walk } = walkOf(world(12, 0, 100)), goals = crowdPaths(e).map((p) => p.at(-1));
  assert.ok(walk.at(10).every((p, i) => Math.hypot(p.x - goals[i][0], p.z - goals[i][1]) < 1.5));
});

test('a route point inside a house holds nobody back', () => {
  const { e, walk } = walkOf(world(12, 0, 1.4, [[0, -20], [0, 0], [0, 20]])), goals = crowdPaths(e).map((p) => p.at(-1));
  assert.ok(walk.at(60).every((p, i) => Math.hypot(p.x - goals[i][0], p.z - goals[i][1]) < 1.5));
});

test('when somebody has nowhere to stand there is no walk, so the crowd stays one block', () => {
  const w = world(8), e = buildCastPlan(w)[0], ww = walkWorld(w);
  const built = createNavmesh(core, ww, crowdArea(ww, e));
  const nowhere = { ...built, query: { findClosestPoint: () => ({ success: false }) } };
  assert.equal(createCrowdWalk(core, nowhere, ww, e), null);
});
