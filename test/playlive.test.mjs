// Play with things that live: pushing, carrying and putting down loose things, being stopped by the cast, and keeping what moved.
// The real vendored Jolt library.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createWalk, freeStart, castSolids, castPlaces } from '../src/play.mjs';
import { buildCastPlan, addWaypointOps } from '../src/editor/shoot-panel.mjs';

let J;
before(async () => { J = await (await import('../site/vendor/jolt/jolt-physics.wasm.js')).default(); });

const add = (id, kind, position, extra = {}) => ({ op: 'add_item', layer: 'build', id, kind, position, ...extra });
const loose = (id, kind, position) => [add(id, kind, position), { op: 'set_loose', layer: 'build', id, loose: true }];
const make = (ops) => applyOperations(createWorld('play'), ops, { internal: true });
const start = (world, from = { x: 0, z: 0 }) => {
  const plan = buildCastPlan(world);
  return { plan, walk: createWalk(J, world, from, { solids: castSolids(plan), places: castPlaces(plan, 0) }) };
};
const go = ({ plan, walk }, input, seconds, t0 = 0) => {
  for (let i = 1; i <= seconds * 60; i++) walk.advance(input, 1 / 60, castPlaces(plan, t0 + i / 60));
  return walk.feet();
};
const ahead = { forward: 1, yaw: 0 }, wait = { yaw: 0 };   // yaw 0 looks towards -z
const crate = (w) => w.things().find((t) => t.id === 'c1');

test('walking into a loose crate pushes it, and the world is not changed', () => {
  const world = make(loose('c1', 'crate', [0, 0, -2])), before = JSON.stringify(world), s = start(world);
  const p = go(s, ahead, 2);
  assert.ok(crate(s.walk).position[2] < -3, `the crate is at ${crate(s.walk).position}`);
  assert.ok(p[2] < -2, `the walker went on to ${p[2]}`);
  assert.equal(JSON.stringify(world), before);
  s.walk.dispose();
});

test('a crate that is not loose stays put and stops the walker', () => {
  const s = start(make([add('c1', 'crate', [0, 0, -2])]));
  assert.ok(go(s, ahead, 2)[2] > -1.6);
  assert.equal(s.walk.count(), 0);
  assert.equal(s.walk.reach(0), null);
  s.walk.dispose();
});

test('a loose thing in front is picked up, carried, and put down somewhere else', () => {
  const s = start(make(loose('c1', 'crate', [0, 0, -1.5])));
  assert.equal(s.walk.reach(Math.PI), null, 'not with your back to it');
  assert.equal(s.walk.reach(0).id, 'c1');
  assert.match(s.walk.pick(0).message, /Picked up the crate/);
  go(s, { forward: -1, yaw: 0 }, 2);
  const carried = crate(s.walk);
  assert.equal(carried.carried, true);
  assert.ok(carried.position[2] > 4 && carried.position[1] > 0.3, `carried along: ${carried.position}`);
  assert.equal(s.walk.holding().id, 'c1');
  assert.match(s.walk.put(0).message, /Put down the crate/);
  go(s, wait, 2);
  const down = crate(s.walk);
  assert.equal(s.walk.holding(), null);
  assert.ok(down.position[2] > 3 && Math.abs(down.position[1]) < 0.05, `set down at ${down.position}`);
  s.walk.dispose();
});

test('a thing cannot be put through a wall', () => {
  const s = start(make([...loose('c1', 'crate', [0, 0, -1.5]), add('h', 'house', [0, 0, -8])]));
  s.walk.pick(0);
  go(s, ahead, 3);   // up against the house
  const r = s.walk.put(0);
  assert.equal(r.ok, false);
  assert.match(r.message, /no room/);
  assert.equal(s.walk.holding().id, 'c1');
  assert.equal(s.walk.put(Math.PI).ok, true, 'behind there is room');
  s.walk.dispose();
});

test('a big loose thing is pushed but not picked up', () => {
  const s = start(make(loose('t', 'crate_stack', [0, 0, -2])));
  const seen = s.walk.reach(0);
  assert.equal(seen.big, true);
  assert.match(s.walk.pick(0).message, /too big to pick up/);
  s.walk.dispose();
});

test('standing people, vehicles, animals and crowds stop the walker', () => {
  for (const [kind, extra] of [['person', {}], ['vehicle', {}], ['animal_horse', {}], ['crowd', { count: 30 }]]) {
    const world = make([{ op: 'add_cast', id: 'm', kind, position: [0, 0, -6], ...extra }]);
    const s = start(world);
    if (kind === 'crowd') {   // walk at one of them
      const [, at] = [...castPlaces(s.plan, 0)].sort((a, b) => b[1].z - a[1].z)[0];
      s.walk.dispose();
      const one = start(world, { x: at.x, z: at.z + 3 }), p = go(one, ahead, 2);
      assert.ok(p[2] > at.z + 0.3 || Math.abs(p[0] - at.x) > 0.25, `the crowd: ${p} against ${at.x},${at.z}`);
      one.walk.dispose();
      continue;
    }
    const p = go(s, ahead, 4);
    assert.ok(p[2] > -6 || Math.abs(p[0]) > 0.3, `${kind}: got to ${p}`);
    s.walk.dispose();
  }
});

test('a person walking their route pushes the walker out of the way, and ends where the route ends', () => {
  let world = make([{ op: 'add_cast', id: 'm', kind: 'person', position: [0, 0, -5] }]);
  for (const point of [[0, -5], [0, 4]]) world = applyOperations(world, addWaypointOps(world, 'm', point), { internal: true });
  const s = start(world);
  const p = go(s, wait, 8);
  assert.ok(Math.hypot(p[0], p[2]) > 0.3, `the walker was moved, to ${p}`);
  assert.ok(Math.abs(castPlaces(s.plan, 30).get('m').z - 4) < 0.01);
  s.walk.dispose();
});

test('kept() gives where the moved things are now, as ordinary operations', () => {
  const world = make([...loose('c1', 'crate', [0, 0, -2]), ...loose('far', 'crate', [20, 0, 20])]), s = start(world);
  assert.deepEqual(s.walk.kept(), []);
  go(s, ahead, 2); go(s, wait, 3);
  const kept = s.walk.kept();
  assert.deepEqual(kept.map((k) => k.id), ['c1']);
  const ops = kept.flatMap((k) => [{ op: 'move_item', layer: k.layer, id: k.id, position: k.position }, { op: 'rotate_item', layer: k.layer, id: k.id, rotationY: k.rotationY }]);
  const after = applyOperations(world, ops);
  const item = after.layers.build.items.find((i) => i.id === 'c1');
  assert.ok(item.position[2] < -3 && Math.abs(item.position[1]) < 0.06, `${item.position}`);
  s.walk.dispose();
});

test('the start keeps clear of the cast, and a model standing in for a person is not a wall', () => {
  const p = freeStart(createWorld('x'), 0, 0, 0, [{ x: 0, z: 0, r: 0.3 }]);
  assert.ok(Math.hypot(p.x, p.z) > 0.6, `${p.x},${p.z}`);
});
