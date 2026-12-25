import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/editor/store.mjs';
import { createWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { buildScene } from '../src/editor/scene.mjs';
import { starterShootOps, shootFromWorld, frameStates } from '../src/recorder-ui.mjs';
import * as P from '../src/editor/shoot-panel.mjs';

const fresh = () => createStore(createWorld('Test'));
const view = { position: [10, 5, 10], target: [0, 1, 0] };
const add = (store, kind, opts) => { const r = P.addCastOps(store.getWorld(), kind, opts); store.apply(r.ops); return r.id; };
const withRoute = (store, id, pts, speed) => { for (const p of pts) store.apply(P.addWaypointOps(store.getWorld(), id, p)); if (speed) store.apply(P.setSpeedOps(store.getWorld(), id, speed)); };

test('add person, vehicle and crowd: ids are unique, crowd size is 1..60 and refused outside it', () => {
  const s = fresh();
  assert.equal(add(s, 'person', { at: [3, 4] }), 'person-1');
  assert.equal(add(s, 'person'), 'person-2');
  assert.equal(add(s, 'vehicle'), 'vehicle-1');
  assert.equal(add(s, 'crowd', { count: 60 }), 'crowd-1');
  assert.equal(s.getWorld().layers.cast.items.length, 4);
  assert.deepEqual(s.getWorld().layers.cast.items[0].position, [3, 0, 4]);
  for (const bad of [0, 61, 2.5, NaN, '5', -1]) assert.throws(() => P.addCastOps(s.getWorld(), 'crowd', { count: bad }), /whole number from 1 to 60/);
  assert.throws(() => P.addCastOps(s.getWorld(), 'dragon'), /kind must be one of/);
  assert.throws(() => P.addCastOps(s.getWorld(), 'person', { at: [1e9, 0] }), /position/);
  assert.equal(P.castList(s.getWorld()).length, 4);
});

test('a route: first waypoint moves the member there, speed defaults to 1.4, the world saves and loads with it', () => {
  const s = fresh(); const id = add(s, 'person');
  s.apply(P.addWaypointOps(s.getWorld(), id, [5, 6]));
  assert.deepEqual(s.getWorld().layers.cast.items[0].position, [5, 0, 6]);
  s.apply(P.addWaypointOps(s.getWorld(), id, [15, 6]));
  assert.deepEqual(P.routeOf(s.getWorld(), id), { points: [[5, 6], [15, 6]], speed: 1.4 });
  s.apply(P.setSpeedOps(s.getWorld(), id, 2));
  assert.equal(P.routeOf(s.getWorld(), id).speed, 2);
  const back = loadWorld(saveWorld(s.getWorld()));
  assert.deepEqual(P.routeOf(back, id), { points: [[5, 6], [15, 6]], speed: 2 });
  assert.equal(P.routeOf(s.getWorld(), 'nobody'), null);
});

test('speed is validated: above 0 and at most 100', () => {
  const s = fresh(); const id = add(s, 'person');
  for (const bad of [0, -1, 100.5, NaN, Infinity, '2']) assert.throws(() => P.setSpeedOps(s.getWorld(), id, bad), /Speed must be above 0/);
  assert.doesNotThrow(() => P.setSpeedOps(s.getWorld(), id, 100));
});

test('waypoint ops: remove last, clear, limit, bad numbers', () => {
  const s = fresh(); const id = add(s, 'person');
  withRoute(s, id, [[0, 0], [1, 0], [2, 0]]);
  s.apply(P.removeLastWaypointOps(s.getWorld(), id));
  assert.deepEqual(P.routeOf(s.getWorld(), id).points, [[0, 0], [1, 0]]);
  s.apply(P.addWaypointOps(s.getWorld(), id, [9, 9])); // index follows the highest used, never collides
  assert.deepEqual(P.routeOf(s.getWorld(), id).points, [[0, 0], [1, 0], [9, 9]]);
  s.apply(P.clearRouteOps(s.getWorld(), id));
  assert.equal(P.routeOf(s.getWorld(), id), null);
  assert.throws(() => P.clearRouteOps(s.getWorld(), id), /no waypoints/);
  assert.throws(() => P.removeLastWaypointOps(s.getWorld(), id), /no waypoints/);
  assert.throws(() => P.addWaypointOps(s.getWorld(), id, [NaN, 0]), /waypoint/);
  assert.throws(() => P.addWaypointOps(s.getWorld(), id, [0, 1e7]), /waypoint/);
  assert.throws(() => P.addWaypointOps(s.getWorld(), 'ghost', [0, 0]), /no cast member/);
});

test('one apply is one undo step: add waypoint (with the first-waypoint move), delete with its route, add camera, keyframe, cut list', () => {
  const s = fresh(); const id = add(s, 'person');
  const n0 = s.historySize().undo;
  s.apply(P.addWaypointOps(s.getWorld(), id, [4, 4]));
  assert.equal(s.historySize().undo, n0 + 1);
  assert.equal(P.routeOf(s.getWorld(), id).points.length, 1);
  assert.deepEqual(s.getWorld().layers.cast.items[0].position, [4, 0, 4]);
  s.undo();
  assert.equal(P.routeOf(s.getWorld(), id), null);
  assert.deepEqual(s.getWorld().layers.cast.items[0].position, [0, 0, 0]);
  s.redo(); s.apply(P.addWaypointOps(s.getWorld(), id, [8, 4]));
  const before = s.historySize().undo;
  s.apply(P.removeCastOps(s.getWorld(), id));
  assert.equal(s.historySize().undo, before + 1);
  assert.equal(s.getWorld().layers.cast.items.length, 0);
  assert.equal(s.getWorld().layers.events.items.length, 0, 'route items go with the member');
  s.undo();
  assert.equal(P.routeOf(s.getWorld(), id).points.length, 2, 'undo brings member and route back together');
});

test('the world stays valid with panel items, and the editor scene does not draw route data as shapes', () => {
  const s = fresh(); const id = add(s, 'person'); withRoute(s, id, [[0, 0], [3, 0]]);
  assert.equal(s.getWorld().layers.events.items.length, 3);
  assert.equal(buildScene(s.getWorld()).meshes.filter((m) => m.layer === 'events').length, 0);
  assert.equal(buildScene(s.getWorld()).meshes.filter((m) => m.layer === 'cast' && m.key.endsWith('#0')).length, 1); // updated: a person is several parts; still one person
  assert.equal(P.isPanelItem('events', { kind: 'route_point' }), true);
  assert.equal(P.isPanelItem('ground', { kind: 'route_point' }), false);
  assert.equal(P.isPanelItem('cast', { kind: 'person' }), true);
  assert.equal(P.isPanelItem('cast', { kind: 'house' }), false);
});

test('walking: position follows sampleRoute at the speed, stops at the end, heading faces along the route; no route = stays', () => {
  const s = fresh(); const a = add(s, 'person'); const b = add(s, 'vehicle', { at: [50, 50] });
  withRoute(s, a, [[0, 0], [10, 0]], 2);
  const plan = P.buildCastPlan(s.getWorld());
  const pa = plan.find((e) => e.id === a), pb = plan.find((e) => e.id === b);
  assert.deepEqual(P.poseAt(pa, 0).position, [0, 0, 0]);
  assert.deepEqual(P.poseAt(pa, 2.5).position, [5, 0, 0]);
  assert.equal(P.poseAt(pa, 2.5).heading, 90);
  assert.deepEqual(P.poseAt(pa, 99).position, [10, 0, 0]);
  assert.deepEqual(P.poseAt(pb, 5).position, [50, 0, 50]);
  assert.throws(() => P.poseAt(pa, NaN), /number/);
});

test('a one-waypoint or zero-length route does not move the member and does not throw', () => {
  const s = fresh(); const a = add(s, 'person'); const b = add(s, 'person');
  withRoute(s, a, [[2, 2]]);
  withRoute(s, b, [[3, 3], [3, 3]]);
  const plan = P.buildCastPlan(s.getWorld());
  for (const e of plan) assert.equal(e.route, null);
  assert.deepEqual(P.poseAt(plan[0], 5).position, [2, 0, 2]);
});

test('crowd layout: same member gives the same people, count and spacing hold', () => {
  const s = fresh(); const id = add(s, 'crowd', { count: 60, at: [20, 20] });
  const m = s.getWorld().layers.cast.items[0];
  const a = P.crowdLayout(m), b = P.crowdLayout(m);
  assert.equal(a.length, 60); assert.deepEqual(a, b);
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) assert.ok(Math.hypot(a[i].dx - a[j].dx, a[i].dz - a[j].dz) >= 0.6 - 1e-9);
  for (const p of a) assert.ok(Math.abs(p.dx) <= 13 && Math.abs(p.dz) <= 13);
  const one = P.crowdLayout({ ...m, count: 1 }); assert.equal(one.length, 1);
  assert.notDeepEqual(P.crowdLayout({ ...m, id: 'other' }), a);
  assert.equal(P.buildCastPlan(s.getWorld())[0].people.length, 60);
});

test('cameras: add from the view, keyframe at a time, duplicate time and bad times refused, focal length carries on', () => {
  const s = fresh();
  const { id, ops } = P.addCameraOps(s.getWorld(), view); s.apply(ops);
  assert.equal(id, 'cam-1');
  let cam = P.cameraList(s.getWorld())[0];
  assert.equal(cam.keyframes.length, 1); assert.deepEqual(cam.keyframes[0].position, [10, 5, 10]);
  s.apply(P.keyframeOps(s.getWorld(), id, 4.2, { position: [0, 3, 12], target: [0, 1, 0] }));
  cam = P.cameraList(s.getWorld())[0];
  assert.deepEqual(cam.keyframes.map((k) => k.t), [0, 4.2]);
  assert.throws(() => P.keyframeOps(s.getWorld(), id, 4.2, view), /already has a keyframe at 4.2 s/);
  for (const t of [-1, 601, NaN]) assert.throws(() => P.keyframeOps(s.getWorld(), id, t, view), /Time must be/);
  assert.throws(() => P.keyframeOps(s.getWorld(), 'nope', 1, view), /no camera/);
  assert.throws(() => P.keyframeOps(s.getWorld(), id, 1, { position: [1, 1, 1], target: [1, 1, 1] }), /same point/);
  assert.throws(() => P.keyframeOps(s.getWorld(), id, 1, { position: [NaN, 1, 1], target: [0, 0, 0] }), /usable/);
  assert.equal(P.addCameraOps(s.getWorld(), view).id, 'cam-2');
  const mid = P.cameraViews(s.getWorld(), 2.1)[0];
  assert.ok(mid.position[2] > 10 && mid.position[2] < 12);
});

test('cut list rows: one per cut plus blank rows for cameras without a cut; shoot.mjs checks gaps, overlap, length and keyframes', () => {
  const s = fresh();
  s.apply(starterShootOps(s.getWorld()).ops);
  const w = s.getWorld();
  const rows = P.cutRows(w);
  assert.deepEqual(rows.map((r) => [r.camera, r.start, r.end]), [['cam-wide', 0, 4], ['cam-mid', 4, 7], ['cam-close', 7, 10]]);
  s.apply(P.addCameraOps(s.getWorld(), view).ops);
  assert.deepEqual(P.cutRows(s.getWorld()).at(-1), { camera: 'cam-1', start: null, end: null });
  const w2 = s.getWorld();
  const ok = [{ camera: 'cam-wide', start: '0', end: '5' }, { camera: 'cam-mid', start: '5', end: '7' }, { camera: 'cam-close', start: '7', end: '10' }, { camera: 'cam-1', start: '', end: '' }];
  s.apply(P.cutOps(w2, ok, 10));
  assert.deepEqual(s.getWorld().layers.shoot.cuts[0], { camera: 'cam-wide', start: 0, end: 5 });
  const bad = (rows, d, re) => assert.throws(() => P.cutOps(w2, rows, d), re);
  bad([{ camera: 'cam-wide', start: 0, end: 4 }, { camera: 'cam-mid', start: 5, end: 10 }], 10, /gap from 4 to 5/);
  bad([{ camera: 'cam-wide', start: 0, end: 6 }, { camera: 'cam-mid', start: 5, end: 10 }], 10, /overlaps/);
  bad([{ camera: 'cam-wide', start: 0, end: 8 }], 10, /before the clip ends/);
  bad([{ camera: 'cam-wide', start: 0, end: 12 }], 10, /past the clip end/);
  bad([{ camera: 'cam-wide', start: 3, end: 3 }], 10, /end must be after start/);
  bad([{ camera: 'cam-wide', start: 0, end: '' }], 10, /both a start and an end/);
  bad([{ camera: 'cam-wide', start: 'x', end: 4 }], 10, /both a start and an end/);
  bad([], 10, /at least one camera/);
  bad(ok, '', /clip length/);
  bad(ok, 0, /duration must be greater than 0/);
  bad([{ camera: 'cam-wide', start: 0, end: 5 }, { camera: 'ghost', start: 5, end: 10 }], 10, /unknown camera "ghost"/);
});

test('a cut to a camera with no keyframes is refused with shoot.mjs words', () => {
  const s = fresh();
  s.apply([{ op: 'add_camera', id: 'cam-empty' }]);
  assert.throws(() => P.cutOps(s.getWorld(), [{ camera: 'cam-empty', start: 0, end: 10 }], 10), /no keyframes/);
});

test('deleting a camera in the cut list hands its time to the cut before it (or after, for the first); the last camera is refused', () => {
  const s = fresh(); s.apply(starterShootOps(s.getWorld()).ops);
  s.apply(P.removeCameraOps(s.getWorld(), 'cam-mid'));
  assert.deepEqual(s.getWorld().layers.shoot.cuts, [{ camera: 'cam-wide', start: 0, end: 7 }, { camera: 'cam-close', start: 7, end: 10 }]);
  s.apply(P.removeCameraOps(s.getWorld(), 'cam-wide'));
  assert.deepEqual(s.getWorld().layers.shoot.cuts, [{ camera: 'cam-close', start: 0, end: 10 }]);
  assert.throws(() => P.removeCameraOps(s.getWorld(), 'cam-close'), /only camera in the cut list/);
  assert.throws(() => P.removeCameraOps(s.getWorld(), 'ghost'), /no camera/);
  s.undo(); s.undo();
  assert.equal(P.cameraList(s.getWorld()).length, 3, 'one undo per delete');
  const t = fresh(); t.apply(P.addCameraOps(t.getWorld(), view).ops);
  t.apply(P.removeCameraOps(t.getWorld(), 'cam-1'));
  assert.equal(P.cameraList(t.getWorld()).length, 0);
});

test('recorder: cast positions for every one of 240 frames come from the routes, and match the preview', () => {
  const s = fresh();
  s.apply(starterShootOps(s.getWorld()).ops);
  const id = add(s, 'person'); withRoute(s, id, [[0, 0], [12, 0]], 1.2);
  const world = s.getWorld();
  const { states } = frameStates(shootFromWorld(world));
  const frames = P.castFrames(P.buildCastPlan(world), states);
  assert.equal(frames.length, 240);
  assert.deepEqual(frames[0].poses[id], [0, 0, 0]);
  assert.ok(Math.abs(frames[24].poses[id][0] - 1.2) < 1e-9, 'one second in: 1.2 m');
  assert.ok(Math.abs(frames[120].poses[id][0] - 6) < 1e-9, 'five seconds in: 6 m');
  assert.ok(Math.abs(frames[239].poses[id][0] - (239 / 24) * 1.2) < 1e-9, 'last frame: 11.95 m, still short of the 12 m end');
  for (let i = 1; i < 240; i++) assert.ok(frames[i].poses[id][0] > frames[i - 1].poses[id][0], 'moves every frame');
});
