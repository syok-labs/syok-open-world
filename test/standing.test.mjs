// Everybody and everything stands ON what is under them: shaped ground, a mound, a level pad, a floor. Never in it, never over it.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/templatecatalog.mjs';
import { createStore } from '../src/editor/store.mjs';
import { createWorld } from '../src/world.mjs';
import { shapedGround } from '../src/walkgrid.mjs';
import { buildScene } from '../src/editor/scene.mjs';
import { addCastOps, addWaypointOps, buildCastPlan, poseAt } from '../src/editor/shoot-panel.mjs';
import { followed } from '../src/camrig.mjs';
import { levelManifest } from '../src/levelexport.mjs';
import { castPlaces } from '../src/play.mjs';
import { bodiesAt, buildingsOf, pointInBuilding } from '../src/shotcheck.mjs';
import { addFacePersonOps } from '../src/face.mjs';

const hill = { op: 'add_item', layer: 'build', id: 'mound', kind: 'hill_marker', position: [20, 0, 0], params: { radius: 10, height: 4 } };
const entry = (id) => C.catalogue().entries.find((e) => e.id === id);
function store(...ops) { const s = createStore(createWorld()); if (ops.length) s.apply(ops); return s; }
const lowest = (world, id) => Math.min(...buildScene(world).meshes.filter((m) => m.id === id).map((m) => m.position[1] - m.size[1] / 2));
const near = (a, b, note) => assert.ok(Math.abs(a - b) < 0.06, `${note}: ${a} instead of ${b}`);

test('a person, an animal and a crowd on a mound stand on it, everywhere they are shown, and are stored as before', () => {
  const s = store(hill);
  s.apply(addCastOps(s.getWorld(), 'person', { at: [20, 0] }).ops);
  s.apply([{ op: 'add_cast', id: 'horse-1', kind: 'animal_horse', position: [20, 0, 0] }]);
  s.apply(addCastOps(s.getWorld(), 'crowd', { at: [20, 0], count: 8 }).ops);
  const w = s.getWorld(), g = shapedGround(w);
  assert.equal(g(20, 0), 4);
  assert.equal(g(40, 0), 0);
  for (const m of w.layers.cast.items) assert.equal(m.position[1], 0, `${m.id} is stored as standing on the ground`);
  near(lowest(w, 'person-1'), 4, 'the person in the view and the GLB');
  near(lowest(w, 'horse-1'), 4, 'the horse');
  const plan = buildCastPlan(w);
  near(poseAt(plan[0], 0).position[1], 4, 'preview and recording');
  near(followed(w, 'person-1').position(0)[1], 4, 'the follow camera');
  near(followed(w, 'horse-1').position(0)[1], 4, 'the follow camera on a horse');
  for (const spawn of levelManifest(w).manifest.spawns) near(spawn.position[1], 4, `export ${spawn.id}`);
  const crowd = plan.find((e) => e.kind === 'crowd'), places = castPlaces(plan, 0);
  bodiesAt(crowd, 0).forEach(([x, y, z], i) => { near(y, g(x, z), `shot checks, crowd ${i}`); near(places.get(`${crowd.id}#${i}`).y, g(x, z), `Play, crowd ${i}`); });
});

test('a walker goes up and over a mound', () => {
  const s = store(hill, { op: 'add_cast', id: 'p', kind: 'person', position: [0, 0, 0] });
  s.apply(addWaypointOps(s.getWorld(), 'p', [0, 0]));
  s.apply(addWaypointOps(s.getWorld(), 'p', [40, 0]));
  const [e] = buildCastPlan(s.getWorld());
  near(poseAt(e, 20 / 1.4).position[1], 4, 'the top');
  near(poseAt(e, 60).position[1], 0, 'past it');
});

test('a prop put down or moved goes on top of what is there, as one step', () => {
  const s = store(hill);
  s.apply([{ op: 'add_item', layer: 'build', id: 'box', kind: 'crate', position: [20, 0, 0] }]);
  const at = () => s.getWorld().layers.build.items.find((i) => i.id === 'box').position;
  assert.deepEqual(at(), [20, 4, 0]);
  s.apply([{ op: 'move_item', layer: 'build', id: 'box', position: [40, 4, 0] }]);
  assert.deepEqual(at(), [40, 0, 0], 'and down again');
  s.apply([{ op: 'move_item', layer: 'build', id: 'box', position: [40, 2, 0] }]);
  assert.deepEqual(at(), [40, 2, 0], 'a height the person chose is kept');
  s.undo(); s.undo(); s.undo();
  assert.equal(s.getWorld().layers.build.items.some((i) => i.id === 'box'), false);
});

test('somebody with a stored height of their own keeps it, and a floor indoors is stood on', () => {
  const s = store(hill, { op: 'add_cast', id: 'up', kind: 'person', position: [20, 9, 0] },
    { op: 'add_item', layer: 'build', id: 'deck', kind: 'raised_ground', position: [-20, 0, 0] },
    { op: 'add_cast', id: 'on', kind: 'person', position: [-20, 0, 0] });
  near(lowest(s.getWorld(), 'up'), 9, 'chosen height');
  near(lowest(s.getWorld(), 'on'), 1, 'on the terrace');
});

test('no template has anybody buried in the ground or hanging over it', () => {
  const bad = [];
  let seen = 0;
  for (const e of C.catalogue().entries) {
    if (e.type === 'film') continue;
    const w = C.worldFor(e);
    if (!w.layers.cast.items.length) continue;
    const g = shapedGround(w) ?? (() => 0);
    for (const m of buildCastPlan(w)) {
      seen++;
      const [x, y, z] = m.base.position;
      // a height above 0 was chosen by the template: an upper floor, a deck, a saddle
      const stored = w.layers.cast.items.find((c) => c.id === m.id).position[1];
      if (!stored && Math.abs(y - g(x, z)) > 0.06) bad.push(`${e.id}: ${m.id} at ${y}, ground ${g(x, z)}`);
      if (stored && g(x, z) - y > 0.3) bad.push(`${e.id}: ${m.id} is ${(g(x, z) - y).toFixed(2)} under`);
      if (!stored && g(x, z) < -0.5) bad.push(`${e.id}: ${m.id} is in a hole or under water at ${g(x, z)}`);
    }
  }
  assert.ok(seen > 30, String(seen));
  assert.deepEqual(bad, []);
});

test('a new person on the farm or the castle does not land inside a house', () => {
  for (const id of ['farm', 'castle_ground']) {
    const world = C.worldFor(entry(id));
    for (const b of buildingsOf(world)) {
      const at = [b.ring.reduce((n, p) => n + p[0], 0) / b.ring.length, b.ring.reduce((n, p) => n + p[1], 0) / b.ring.length];
      for (const ops of [addCastOps(world, 'person', { at }).ops, addCastOps(world, 'person').ops]) {
        const [x, , z] = ops[0].position;
        for (const h of buildingsOf(world)) assert.equal(pointInBuilding([x, h.y0 + 0.5, z], h), false, `${id}: ${x}, ${z} is inside ${h.id}`);
      }
    }
  }
});
