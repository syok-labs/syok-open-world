import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/editor/store.mjs';
import { createWorld } from '../src/world.mjs';
import * as P from '../src/editor/shoot-panel.mjs';
import { checkShots, summarise, buildingsOf, segmentCrossesWall, pointInBuilding, project } from '../src/shotcheck.mjs';

const kf = (t, position, target, focalLength = 35) => ({ t, position, target, focalLength });
// one camera cut for the whole 10 s clip
function shootWith(keyframes, { focalLength = 35, extra = [], buildings = [] } = {}) {
  const w = createWorld('T'); w.layers.build.items.push(...buildings);
  const s = createStore(w);
  s.apply([{ op: 'add_camera', id: 'cam-a', name: 'Camera A', focalLength, keyframes }, { op: 'set_cut_list', cuts: [{ camera: 'cam-a', start: 0, end: 10 }], duration: 10, fps: 24 }, ...extra]);
  return s;
}
// a map-style building (extrusion item) with a square footprint
const tower = (id, x, z, hw = 5, y1 = 10) => ({ id, kind: 'extrusion', label: 'hand_made', position: [x, 0, z], ring: [[-hw, -hw], [hw, -hw], [hw, hw], [-hw, hw]], y0: 0, y1 });
const codes = (r) => r.map((x) => x.code).sort();
const person = (s, at = [0, 0]) => { const r = P.addCastOps(s.getWorld(), 'person', { at }); s.apply(r.ops); return r.id; };

test('a world with no shoot is one plain block, not a crash', () => {
  const r = checkShots(createWorld('T'));
  assert.equal(r.length, 1); assert.equal(r[0].level, 'block'); assert.match(r[0].message, /add a camera/);
  assert.equal(summarise(r), '1 to fix before paying, 0 warnings.');
});

test('a clean shot with the person well framed has no results', () => {
  const s = shootWith([kf(0, [0, 1.6, 8], [0, 1, 0]), kf(10, [0, 1.6, 8], [0, 1, 0])]);
  person(s);
  assert.deepEqual(checkShots(s.getWorld()), []);
  assert.equal(summarise([]), 'All clear: no problems found.');
});

test('camera inside a building: block, names the camera, the building and the time', () => {
  const s = shootWith([kf(0, [50, 1.6, 0], [0, 1, 0]), kf(10, [2, 1.6, 2], [0, 1, 0])], { buildings: [tower('bld-1', 0, 0)] });
  const r = checkShots(s.getWorld()).filter((x) => x.code === 'camera_inside_building');
  assert.equal(r.length, 1);
  assert.equal(r[0].level, 'block'); assert.deepEqual(r[0].ids, ['cam-a', 'bld-1']);
  assert.match(r[0].message, /Camera A is inside the building bld-1 at \d/);
});

test('camera path through a wall: block; over the roof or around it: nothing', () => {
  const tw = [tower('bld-1', 0, 0)];
  const through = checkShots(shootWith([kf(0, [-20, 2, 0], [0, 2, 0]), kf(10, [20, 2, 0], [0, 2, 0])], { buildings: tw }).getWorld());
  assert.deepEqual(codes(through), ['camera_inside_building']);   // a wide building: the camera is inside for a while
  // a thin wall is jumped in one frame: only the crossing test can see it
  const thin = checkShots(shootWith([kf(0, [-20, 2, 0], [0, 2, 0]), kf(10, [20, 2, 0], [0, 2, 0])], { buildings: [{ ...tower('wall-1', 0.05, 0), ring: [[-0.02, -5], [0.02, -5], [0.02, 5], [-0.02, 5]] }] }).getWorld());
  assert.deepEqual(codes(thin), ['camera_through_wall']);
  assert.equal(thin[0].level, 'block'); assert.deepEqual(thin[0].ids, ['cam-a', 'wall-1']); assert.match(thin[0].message, /flies through a wall of wall-1 around \d/);
  const over = checkShots(shootWith([kf(0, [-20, 30, 0], [0, 2, 0]), kf(10, [20, 30, 0], [0, 2, 0])], { buildings: tw }).getWorld());
  assert.deepEqual(over, []);
  const around = checkShots(shootWith([kf(0, [-20, 2, 9], [0, 2, 0]), kf(10, [20, 2, 9], [0, 2, 0])], { buildings: tw }).getWorld());
  assert.deepEqual(around, []);
});

test('a camera that is not cut to is not checked', () => {
  const s = shootWith([kf(0, [0, 1.6, 8], [0, 1, 0]), kf(10, [0, 1.6, 8], [0, 1, 0])], { buildings: [tower('bld-1', 0, 0)] });
  s.apply([{ op: 'add_camera', id: 'cam-b', name: 'Camera B', keyframes: [kf(0, [0, 2, 0], [10, 2, 0])] }]);
  assert.deepEqual(checkShots(s.getWorld()), []);
});

test('house kind is a building too (box around its parts, rotation honoured)', () => {
  const s = shootWith([kf(0, [0.5, 1.5, 0], [10, 1.5, 0]), kf(10, [0.5, 1.5, 0], [10, 1.5, 0])], { extra: [{ op: 'add_item', layer: 'build', id: 'house-1', kind: 'house', position: [0, 0, 0], params: { width: 8, depth: 6, height: 3 } }] });
  assert.ok(checkShots(s.getWorld()).some((x) => x.code === 'camera_inside_building' && x.ids[1] === 'house-1'));
  const b = buildingsOf(s.getWorld());
  assert.equal(b.length, 1); assert.equal(b[0].id, 'house-1');
});

test('subject too small: a person 100 m away on a 35 mm lens; a long lens fixes it', () => {
  const far = shootWith([kf(0, [0, 1.6, 100], [0, 1, 0]), kf(10, [0, 1.6, 100], [0, 1, 0])]); person(far);
  const r = checkShots(far.getWorld());
  assert.deepEqual(codes(r), ['subject_too_small']);
  assert.equal(r[0].level, 'warn'); assert.deepEqual(r[0].ids, ['person-1']);
  assert.match(r[0].message, /Person 1 is never more than 2\.\d% of the frame height/);
  const long = shootWith([kf(0, [0, 1.6, 100], [0, 1, 0], 135), kf(10, [0, 1.6, 100], [0, 1, 0], 135)], { focalLength: 135 }); person(long);
  assert.deepEqual(checkShots(long.getWorld()), []);
});

test('moving cast that walks out of every camera: warn with the time; one that stays in frame: nothing', () => {
  const s = shootWith([kf(0, [0, 1.6, 8], [0, 1, 0]), kf(10, [0, 1.6, 8], [0, 1, 0])]);
  const id = person(s, [0, 0]);
  s.apply(P.addWaypointOps(s.getWorld(), id, [0, 0])); s.apply(P.addWaypointOps(s.getWorld(), id, [150, 0]));
  s.apply(P.setSpeedOps(s.getWorld(), id, 30));
  const r = checkShots(s.getWorld()).filter((x) => x.code === 'action_not_covered');
  assert.equal(r.length, 1); assert.equal(r[0].level, 'warn'); assert.deepEqual(r[0].ids, [id]);
  assert.match(r[0].message, /off camera at \d/);
  const calm = shootWith([kf(0, [0, 1.6, 8], [0, 1, 0]), kf(10, [0, 1.6, 8], [0, 1, 0])]);
  const id2 = person(calm, [-1, 0]);
  calm.apply(P.addWaypointOps(calm.getWorld(), id2, [-1, 0])); calm.apply(P.addWaypointOps(calm.getWorld(), id2, [1, 0]));
  assert.deepEqual(checkShots(calm.getWorld()), []);
});

test('a moving member that no camera ever sees is called out', () => {
  const s = shootWith([kf(0, [0, 1.6, 8], [0, 1, 0]), kf(10, [0, 1.6, 8], [0, 1, 0])]);
  const id = person(s, [500, 500]);
  s.apply(P.addWaypointOps(s.getWorld(), id, [500, 500])); s.apply(P.addWaypointOps(s.getWorld(), id, [510, 500]));
  const r = checkShots(s.getWorld());
  assert.deepEqual(codes(r), ['action_not_covered']); assert.match(r[0].message, /no camera ever sees it/);
});

test('geometry helpers: wall crossing, inside test and projection', () => {
  const b = { id: 'b', ring: [[-1, -1], [1, -1], [1, 1], [-1, 1]], y0: 0, y1: 5 };
  assert.equal(segmentCrossesWall([-5, 2, 0], [5, 2, 0], b), true);
  assert.equal(segmentCrossesWall([-5, 6, 0], [5, 6, 0], b), false);          // over the roof
  assert.equal(segmentCrossesWall([-5, 2, 3], [5, 2, 3], b), false);          // beside it
  assert.equal(segmentCrossesWall([-5, 2, 1], [5, 2, 1], b), false);          // grazing the wall line is not crossing
  assert.equal(segmentCrossesWall([-5, 9, 0], [0, 0.5, 0], b), true);         // dives in through the roof line band
  assert.equal(pointInBuilding([0, 1, 0], b), true); assert.equal(pointInBuilding([0, 6, 0], b), false); assert.equal(pointInBuilding([2, 1, 0], b), false);
  const s = { position: [0, 0, 0], target: [0, 0, -1], focalLength: 36, cam: { sensorWidth: 36 }, sensorHeight: 20.25 };
  assert.equal(project(s, [0, 0, 5]), null);                                    // behind
  const p = project(s, [1, 0, -2]); assert.ok(Math.abs(p.x - 0.5 * 36 / 18 * 0.5 * 2 / 2) < 10); assert.equal(p.depth, 2);
  assert.ok(Math.abs(p.x - 1) < 1e-9);                                          // 1 m right at 2 m with 36 mm on 36 mm sensor: at the edge
});

// MEASURED (docs/threshold-measurements.md, "Frozen and black: the method"): this older check sampled only the middle of the body, so a close-up on the head read as nobody in frame.
// It now tests the head, middle and knees (BODY_POINTS), the same as src/shotchecks.mjs.
test('a close-up on the head (85 mm, 3.4 m away) is not called off camera or unseen, for a moving or a still person', () => {
  const closeUp = () => shootWith([kf(0, [0, 1.6, 3.4], [0, 1.55, 0], 85), kf(10, [0, 1.6, 3.4], [0, 1.55, 0], 85)]);
  const walker = closeUp(), id = person(walker, [-0.3, 0]);
  walker.apply(P.addWaypointOps(walker.getWorld(), id, [-0.3, 0])); walker.apply(P.addWaypointOps(walker.getWorld(), id, [0.3, 0]));
  assert.deepEqual(checkShots(walker.getWorld()), []);
  const still = closeUp(); person(still, [0, 0]);
  assert.deepEqual(checkShots(still.getWorld()), []);
});
test('a close-up on the knees counts too, and a camera aimed away from the person still blocks as unseen', () => {
  const knees = shootWith([kf(0, [0, 0.5, 3.4], [0, 0.4, 0], 85), kf(10, [0, 0.5, 3.4], [0, 0.4, 0], 85)]);
  const k = person(knees, [-0.3, 0]);
  knees.apply(P.addWaypointOps(knees.getWorld(), k, [-0.3, 0])); knees.apply(P.addWaypointOps(knees.getWorld(), k, [0.3, 0]));
  assert.deepEqual(checkShots(knees.getWorld()), []);
  const away = shootWith([kf(0, [0, 1.6, 8], [0, 1.6, 50]), kf(10, [0, 1.6, 8], [0, 1.6, 50])]);
  const a = person(away, [0, 0]);
  away.apply(P.addWaypointOps(away.getWorld(), a, [0, 0])); away.apply(P.addWaypointOps(away.getWorld(), a, [1, 0]));
  const r = checkShots(away.getWorld());
  assert.deepEqual(codes(r), ['action_not_covered']); assert.match(r[0].message, /no camera ever sees it/);
});
test('a person whose head, middle and knees are all out of the picture (camera aimed at the sky) is not in frame', () => {
  const sky = shootWith([kf(0, [0, 1.6, 8], [0, 60, 20]), kf(10, [0, 1.6, 8], [0, 60, 20])]);
  const id = person(sky, [0, 0]);
  sky.apply(P.addWaypointOps(sky.getWorld(), id, [0, 0])); sky.apply(P.addWaypointOps(sky.getWorld(), id, [1, 0]));
  assert.deepEqual(codes(checkShots(sky.getWorld())), ['action_not_covered']);
});
test('both checks share one list of body points: head, middle, knees', async () => {
  const a = await import('../src/shotcheck.mjs');
  assert.deepEqual(a.BODY_POINTS, [0.9, 0.5, 0.25]);
});

// ---- later list: what hides a person, crowds person by person, under the ground ----
const front = [kf(0, [0, 1.6, 12], [0, 1.2, 0]), kf(10, [0, 1.6, 12], [0, 1.2, 0])];
const hidden = (r) => r.filter((x) => x.code === 'subject_hidden');

test('a building, a house and rock hide a person, and the message says what is in the way', () => {
  for (const [thing, words] of [[tower('b-1', 0, 6, 3), /behind the building b-1/], [{ id: 'house-1', kind: 'house', label: 'generated', position: [0, 0, 6] }, /behind the building house-1/],
    [{ id: 'dig-1', kind: 'dig_block', label: 'hand_made', position: [0, 0, 6], size: [12, 8, 6], strokes: [] }, /behind the rock of dig-1/]]) {
    const s = shootWith(front, { buildings: [thing] }); person(s);
    const r = hidden(checkShots(s.getWorld()));
    assert.equal(r.length, 1, thing.id);
    assert.match(r[0].message, words);
  }
  const clear = shootWith(front, { buildings: [tower('b-1', 20, 6, 3)] }); person(clear);
  assert.deepEqual(hidden(checkShots(clear.getWorld())), []);
});

test('somebody standing beside a house, under the edge of its roof, is not called hidden', () => {
  const s = shootWith([kf(0, [0, 1.6, 20], [0, 1.2, 0]), kf(10, [0, 1.6, 20], [0, 1.2, 0])], { buildings: [{ id: 'house-1', kind: 'house', label: 'generated', position: [4.3, 0, 8] }] });
  person(s);
  assert.deepEqual(hidden(checkShots(s.getWorld())), []);
});

test('a moving crowd is judged person by person: people the camera never sees are counted', () => {
  const s = shootWith([kf(0, [0, 1.6, 6], [0, 1, 0], 85), kf(10, [0, 1.6, 6], [0, 1, 0], 85)]);
  const r = P.addCastOps(s.getWorld(), 'crowd', { at: [0, 0], count: 30 }); s.apply(r.ops);
  s.apply(P.addWaypointOps(s.getWorld(), r.id, [0, 0])); s.apply(P.addWaypointOps(s.getWorld(), r.id, [0, -1]));
  const out = checkShots(s.getWorld()).filter((x) => x.code === 'action_not_covered');
  assert.equal(out.length, 1);
  assert.match(out[0].message, /^\d+ of the 30 people in .+ are never on camera/);
});

test('a camera under the ground is a problem', () => {
  const s = shootWith([kf(0, [0, -0.5, 12], [0, 1.2, 0]), kf(10, [0, -0.5, 12], [0, 1.2, 0])]); person(s);
  const r = checkShots(s.getWorld()).filter((x) => x.code === 'camera_under_ground');
  assert.equal(r.length, 1);
  assert.equal(r[0].level, 'block');
  assert.match(r[0].message, /under the ground/);
});

test('the per-shot rules say "under the ground" too, and nothing new is added to their list', async () => {
  const { runShotChecks, RULES } = await import('../src/shotchecks.mjs');
  const { shotsFromWorld } = await import('../src/film.mjs');
  const s = shootWith([kf(0, [0, -0.5, 12], [0, 1.2, 0]), kf(10, [0, -0.5, 12], [0, 1.2, 0])]); person(s);
  const r = runShotChecks({ world: s.getWorld(), shot: shotsFromWorld(s.getWorld())[0] });
  assert.match(r.find((x) => x.rule === 'camera_inside_solid').message, /under the ground/);
  assert.equal(RULES.length, 7);
});
