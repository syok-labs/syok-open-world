// Walking routes (src/navmesh.mjs) with the REAL vendored Recast library, which runs in Node too (it is WebAssembly).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../site/vendor/recast/recast-core.mjs';
import wasm from '../site/vendor/recast/recast-navigation.wasm-compat.js';
import { createNavmesh, walkWorld, walkArea, legBlockers, planRoute, routeNote, expandRouteOps, refineRouteOps, walkWarnings, meshKey } from '../src/navmesh.mjs';
import { createStore } from '../src/editor/store.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { routeOf, addWaypointOps, removeLastWaypointOps, addCastOps } from '../src/editor/shoot-panel.mjs';
import { segmentCrossesWall } from '../src/shotcheck.mjs';
import { levelManifest } from '../src/levelexport.mjs';
import { furnishRoomOp } from '../src/interiors.mjs';
import { compileIntents } from '../src/director.mjs';
import { buildTemplate } from '../src/templates.mjs';

await core.init(wasm);
const mesh = (ww, area) => createNavmesh(core, ww, area);

function world(...items) {
  const w = buildTemplate('seaside_town');
  for (const layer of Object.values(w.layers)) layer.items = [];
  const store = createStore(w);
  if (items.length) store.apply(items.map(([kind, x, z, rotationY = 0, params], i) => ({ op: 'add_item', layer: 'build', id: `${kind}-${i + 1}`, kind, position: [x, 0, z], rotationY, ...(params ? { params } : {}) })));
  return store.getWorld();
}
const plan = (w, pts) => planRoute(walkWorld(w), pts, { mesh });
// the existing shot check's own geometry is the judge (segmentCrossesWall), on the collision boxes the level export writes: no leg of
// the route crosses one at knee height. (The shot check's OWN box around a house is wider: it takes in the roof overhang overhead.)
const kindOf = (w, source) => { const [layer, id] = source.split('/'); return w.layers[layer].items.find((i) => i.id === id)?.kind; };
const boxRings = (w) => levelManifest(w).manifest.colliders.filter((c) => c.shape === 'box' && !['door', 'stairs'].includes(kindOf(w, c.source))).map((c) => {
  const a = (c.rotationY * Math.PI) / 180, co = Math.cos(a), s = Math.sin(a), hx = c.size[0] / 2, hz = c.size[2] / 2;
  return { y0: c.center[1] - c.size[1] / 2, y1: c.center[1] + c.size[1] / 2, ring: [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([x, z]) => [c.center[0] + x * co + z * s, c.center[2] - x * s + z * co]) };
});
const crosses = (w, points) => points.slice(1).some((p, i) => boxRings(w).some((s) => segmentCrossesWall([points[i][0], 0.6, points[i][1]], [p[0], 0.6, p[1]], s)));

test('a route behind a building goes around it, keeps the chosen points and crosses no solid box', () => {
  const w = world(['house', 0, 0]);
  assert.ok(crosses(w, [[0, -15], [0, 15]]), 'the straight line really goes through the house');
  const r = plan(w, [[0, -15], [0, 15]]);
  assert.deepEqual(r.points[0], [0, -15]); assert.deepEqual(r.points.at(-1), [0, 15]);
  assert.ok(r.points.length > 2); assert.ok(!crosses(w, r.points));
  assert.equal(routeNote(r), 'Route goes around 1 building (walking map).');
  const two = world(['house', 0, -6], ['house', 0, 8]);
  const b = plan(two, [[0, -20], [0, 22]]);
  assert.equal(routeNote(b), 'Route goes around 2 buildings (walking map).'); assert.ok(!crosses(two, b.points));
});

test('a spot under a tree crown or a shop awning can be walked to: round what is in the way, then in under it', () => {
  const w = world(['house', 0, 0], ['tree', 0, 13]);
  const r = plan(w, [[0, -15], [0, 12.1]]);
  assert.deepEqual(r.reasons, []); assert.deepEqual(r.points.at(-1), [0, 12.1]); assert.ok(r.points.length > 2);
  assert.ok(!crosses(world(['house', 0, 0]), r.points));
  assert.equal(walkWarnings(createStoreWith(w, r.points)).length, 0);
  const shop = plan(world(['shop', 0, 0]), [[0, -15], [0, 4.7]]);   // under the awning in front of the door
  assert.deepEqual(shop.reasons, []); assert.deepEqual(shop.points.at(-1), [0, 4.7]); assert.ok(shop.points.length > 2);
  assert.equal(routeNote(plan(w, [[0, -15], [0, 13]])), 'That spot is inside the tree, so there is no walking way there.', 'the trunk itself is still solid');
});

test('the same world gives exactly the same route every time, also on a fresh mesh', () => {
  const w = world(['house', 0, 0], ['fence', 6, 8, 30], ['tree', -7, -3], ['car', 3, -9, 45]);
  const runs = [0, 1, 2].map(() => plan(structuredClone(w), [[0, -18], [2, 17], [-14, 2]]).points);
  assert.deepEqual(runs[1], runs[0]); assert.deepEqual(runs[2], runs[0]);
});

test('a clear leg is never touched and needs no library', () => {
  const w = world(['house', 0, 0]);
  const r = planRoute(walkWorld(w), [[10, -10], [10, 10], [-10, 10]]);
  assert.deepEqual(r.points, [[10, -10], [10, 10], [-10, 10]]); assert.equal(r.needsMap, false); assert.equal(routeNote(r), '');
});

test('without the library the old box detour is used at once and the route says it still wants the map', () => {
  const w = world(['house', 0, 0]);
  const r = planRoute(walkWorld(w), [[0, -15], [0, 15]]);
  assert.equal(r.needsMap, true); assert.ok(r.points.length > 2); assert.ok(!crosses(w, r.points));
  assert.equal(routeNote(r), 'Route goes around 1 building (simple detour).');
});

test('in a furnished room the route goes through the door opening', () => {
  const s = createStore(world());
  s.apply([furnishRoomOp({ width: 6, depth: 5, height: 3, style: 'office', doors: [{ wall: 'south', offset: 3 }], windows: [] }, 'r')], { internal: true });
  const w = s.getWorld(), r = plan(w, [[7, 0], [0, 0.3]]);
  assert.deepEqual(r.reasons, []);
  assert.ok(!crosses(w, r.points));
  // the south wall is z = +2.5; the only place a leg may cross that line inside the room's width is the 1 m door at x = 0
  const through = r.points.slice(1).map((p, i) => [r.points[i], p]).filter(([a, b]) => (a[1] - 2.5) * (b[1] - 2.5) < 0).map(([a, b]) => a[0] + ((b[0] - a[0]) * (2.5 - a[1])) / (b[1] - a[1])).filter((x) => Math.abs(x) < 3);
  assert.equal(through.length, 1); assert.ok(Math.abs(through[0]) < 0.5, String(through));
});

test('water is not walkable: a pond is walked around', () => {
  const s = createStore(world());
  s.apply([{ op: 'add_item', layer: 'ground', id: 'pond-1', kind: 'pond', position: [0, 0, 0], params: { radius: 5 } }]);
  const r = plan(s.getWorld(), [[0, -12], [0, 12]]);
  assert.ok(r.points.length > 2); assert.ok(r.points.every((p) => Math.hypot(p[0], p[1]) > 5));
  assert.equal(routeNote(r), 'Route goes around the water (walking map).');
});

test('doors, rugs, rails and steps do not block; what blocks is at least what the level export cuts for tall things', () => {
  const w = world(['door', 0, 0], ['floor_slab', 3, 0], ['rail_track', 0, 5], ['stairs', -5, 0], ['arch', 8, 0]);
  const ww = walkWorld(w);
  assert.ok(ww.solids.every((s) => s.kind === 'arch'), JSON.stringify(ww.solids.map((s) => s.kind)));
  assert.equal(legBlockers(ww, [8, -5], [8, 5]).length, 0, 'walking under the arch');
  const boxes = levelManifest(world(['house', 0, 0], ['fence', 9, 9], ['bench', -9, 0])).manifest.colliders.map((c) => c.source);
  assert.deepEqual([...new Set(walkWorld(world(['house', 0, 0], ['fence', 9, 9], ['bench', -9, 0])).solids.map((s) => s.id))].sort(), [...new Set(boxes.map((b) => b.split('/')[1]))].sort());
});

test('no way: the person\'s line is kept and the reason is plain words', () => {
  const w = world(['fence', 0, -4, 0, { length: 8.5 }], ['fence', 0, 4, 0, { length: 8.5 }], ['fence', -4, 0, 90, { length: 8.5 }], ['fence', 4, 0, 90, { length: 8.5 }]);
  const r = plan(w, [[0, 0], [0, 10]]);
  assert.deepEqual(r.points, [[0, 0], [0, 10]]);
  assert.equal(routeNote(r), 'There is no walking way: the fence is in the way.');
  const inside = plan(world(['house', 0, 0]), [[0, -15], [0, 0]]);
  assert.equal(routeNote(inside), 'That spot is inside the house, so there is no walking way there.');
  assert.match(walkWarnings(createStoreWith(w, [[0, 0], [0, 10]]))[0].message, /walks through the fence/);
});
function createStoreWith(w, points) {
  const s = createStore(w);
  s.apply(addCastOps(s.getWorld(), 'person').ops);
  for (const p of points) s.apply(addWaypointOps(s.getWorld(), 'person-1', p));
  return s.getWorld();
}

test('on hilly ground the route avoids a slope too steep to climb', () => {
  const s = createStore(world());
  s.apply([{ op: 'terrain_create', size: 33, cell: 2, amplitude: 0 }]);
  const w = s.getWorld(), t = w.layers.ground.items.find((i) => i.kind === 'heightgrid');   // grid corner at [0, 0], 64 m each way
  for (let j = 0; j < t.size; j++) for (let i = 0; i < t.size; i++) if (Math.hypot(i * t.cell - 32, j * t.cell - 32) <= 4) t.heights[j * t.size + i] = 8;
  const r = plan(w, [[32, 16], [32, 48]]);
  assert.deepEqual(r.reasons, []); assert.ok(r.points.length > 2);
  assert.equal(routeNote(r), 'Route goes around 1 steep slope (walking map).');
});

test('a route may start or end past the edge of the height grid', () => {
  const s = createStore(world(['house', 0, 0]));
  s.apply([{ op: 'terrain_create', size: 33, cell: 1, amplitude: 0 }]);
  const r = plan(s.getWorld(), [[0, -15], [0, 15]]);
  assert.deepEqual(r.reasons, []); assert.ok(r.points.length > 2); assert.ok(!crosses(s.getWorld(), r.points));
});

// ---- the automatic part ----
const walkingStub = (use) => {
  const corners = new Set();
  return { takeNote: () => '', expand(getWorld, ops) { const r = expandRouteOps(getWorld(), ops, { mesh: use, corners }); if (!r) return null; return { ops: r.ops, done() { for (const c of r.added) corners.add(c); } }; } };
};
function appWith(items, use = mesh) {
  const app = createEditorApp({ adapter: null });
  app.openWorld(world(...items));
  app.setWalking(walkingStub(use));
  return app;
}
const get = (app) => app.nlStore().getWorld();

test('drawing a route is walkable at once, one Undo takes the whole change back, and removing the point takes its turns too', () => {
  const app = appWith([['house', 0, 0]]);
  app.nlStore().apply(addCastOps(get(app), 'person', { at: [0, -15] }).ops);
  app.nlStore().apply(addWaypointOps(get(app), 'person-1', [0, -15]));
  const one = JSON.stringify(get(app));
  app.nlStore().apply(addWaypointOps(get(app), 'person-1', [0, 15]));
  const route = routeOf(get(app), 'person-1').points;
  assert.ok(route.length > 2); assert.ok(!crosses(get(app), route)); assert.deepEqual(route.at(-1), [0, 15]);
  app.undo();
  assert.equal(JSON.stringify(get(app)), one, 'one Undo');
  app.redo();
  assert.deepEqual(routeOf(get(app), 'person-1').points, route);
  app.nlStore().apply(removeLastWaypointOps(get(app), 'person-1'));
  assert.deepEqual(routeOf(get(app), 'person-1').points, [[0, -15]]);
});

// updated: vehicles are now taken round things too (src/drive.mjs); before, their line was left as drawn, straight through the house
test('animals get walkable routes too, and a vehicle is taken round the house', () => {
  const app = appWith([['house', 0, 0]]);
  app.nlStore().apply([{ op: 'add_cast', id: 'dog-1', kind: 'animal_dog', position: [0, 0, -15], heading: 0, scale: 1 }, ...addCastOps(get(app), 'vehicle', { at: [0, -15] }).ops]);
  for (const id of ['dog-1', 'vehicle-1']) for (const p of [[0, -15], [0, 15]]) app.nlStore().apply(addWaypointOps(get(app), id, p));
  assert.ok(routeOf(get(app), 'dog-1').points.length > 2); assert.ok(!crosses(get(app), routeOf(get(app), 'dog-1').points));
  const car = routeOf(get(app), 'vehicle-1').points;
  assert.ok(car.length > 2 && !crosses(get(app), car)); assert.deepEqual([car[0], car.at(-1)], [[0, -15], [0, 15]]);
});

test('a saved world keeps plain points: loading and reading it needs no library and changes nothing', () => {
  const app = appWith([['house', 0, 0]]);
  app.nlStore().apply(addCastOps(get(app), 'person', { at: [0, -15] }).ops);
  for (const p of [[0, -15], [0, 15]]) app.nlStore().apply(addWaypointOps(get(app), 'person-1', p));
  const saved = JSON.parse(JSON.stringify(get(app)));
  const again = createEditorApp({ adapter: null }); again.setWalking(walkingStub(null)); again.openWorld(saved);
  assert.deepEqual(get(again), saved);
  assert.ok(saved.layers.events.items.filter((i) => i.kind === 'route_point').every((i) => Object.keys(i).sort().join() === 'id,kind,label,position' || Object.keys(i).sort().join() === 'id,kind,position'), JSON.stringify(saved.layers.events.items[0]));
});

test('a simple detour made before the library was there can be refined from the chosen points', () => {
  const s = createStore(world(['house', 0, 0]));
  s.apply(addCastOps(s.getWorld(), 'person', { at: [0, -15] }).ops);
  s.apply(addWaypointOps(s.getWorld(), 'person-1', [0, -15]));
  const ops = addWaypointOps(s.getWorld(), 'person-1', [0, 15]);
  const first = expandRouteOps(s.getWorld(), ops);
  assert.equal(first.needsMap, true);
  s.apply([...ops, ...first.ops]);
  const size = s.historySize().undo;
  const more = refineRouteOps(s.getWorld(), first.chosen, mesh);
  s.amend(more.ops);
  assert.equal(s.historySize().undo, size, 'no extra Undo step');
  assert.deepEqual(routeOf(s.getWorld(), 'person-1').points, planRoute(walkWorld(s.getWorld()), [[0, -15], [0, 15]], { mesh }).points);
  assert.equal(more.note, 'Route goes around 1 building (walking map).');
});

test('the director walks around buildings with the walking map and keeps its old way without it', () => {
  const s = createStore(world(['house', 0, 0]));
  s.apply(addCastOps(s.getWorld(), 'person', { at: [0, -15] }).ops);
  const walk = (w, [a, b]) => { const p = planRoute(walkWorld(w), [a, b], { mesh }); return { points: p.points, note: routeNote(p), needsMap: p.needsMap }; };
  const r = compileIntents(s.getWorld(), [{ do: 'move', who: 'person-1', to: [[0, 15]] }], { walk });
  assert.ok(r.ok, r.message); assert.match(r.message, /Route goes around 1 building \(walking map\)\./);
  s.apply(r.ops);
  assert.ok(!crosses(s.getWorld(), routeOf(s.getWorld(), 'person-1').points));
  assert.equal(expandRouteOps(s.getWorld(), r.ops.filter((o) => false), { mesh }), null);
});

test('the mesh key changes only when ground or solid things change', () => {
  const a = world(['house', 0, 0]), key = (w) => { const ww = walkWorld(w); return meshKey(ww, walkArea(ww)); };
  const s = createStore(a);
  s.apply(addCastOps(s.getWorld(), 'person').ops);
  assert.equal(key(s.getWorld()), key(a));
  s.apply([{ op: 'move_item', layer: 'build', id: 'house-1', position: [1, 0, 0] }]);
  assert.notEqual(key(s.getWorld()), key(a));
});
