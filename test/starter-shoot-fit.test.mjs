// The Starter 3-camera shoot fits the world it is added to (src/shootfit.mjs): no starter camera stands where the shot checks block it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEditorApp } from '../src/editor/app.mjs';
import { memoryAdapter } from '../src/storage.mjs';
import { createWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { threeCameraShoot } from '../src/shoot.mjs';
import { starterShootOps } from '../src/recorder-ui.mjs';
import { checkShots } from '../src/shotcheck.mjs';
import { runShotChecks, blockers } from '../src/shotchecks.mjs';
import { shotsFromWorld } from '../src/film.mjs';
import { catalogue, worldFor } from '../src/templatecatalog.mjs';
import { groundAt } from '../src/dig.mjs';
import { createTerrain } from '../src/terrain.mjs';
import { rigPose } from '../src/camrig.mjs';
import { segmentCrossesWall } from '../src/shotcheck.mjs';
import { solidsOf } from '../src/shotchecks.mjs';
import { aimCamera, starterSubject } from '../src/shootfit.mjs';

// The world the page starts with, built by the page's own builder.
const startWorld = () => createEditorApp({ adapter: memoryAdapter() }).nlStore().getWorld();
const withStarter = (w) => applyOperations(w, starterShootOps(w).ops);
const cameraOps = (w) => starterShootOps(w).ops.filter((o) => o.op === 'add_camera');
const FIXED = threeCameraShoot().cameras;
// Every block-level result of both checks: "Check shots" (Shoot) and "Check this shot" (Film).
const blocksOf = (w) => [
  ...checkShots(w).filter((r) => r.level === 'block').map((r) => `${r.ids[0]}:${r.code}`),
  ...shotsFromWorld(w).flatMap((s) => blockers(runShotChecks({ world: w, shot: s })).map((r) => `${s.cameraId}:${r.rule}`)),
];
const house = (id, x, z) => ({ id, kind: 'house', label: 'hand_made', position: [x, 0, z] });

test('on the Seaside town the page starts with, no starter shot has a problem to fix', () => {
  const start = startWorld();
  assert.equal(start.name, 'Seaside town');
  const w = withStarter(start);
  assert.deepEqual(shotsFromWorld(w).map((s) => s.cameraId), ['cam-wide', 'cam-mid', 'cam-close']);
  assert.deepEqual(blocksOf(w), []);
  for (const s of shotsFromWorld(w)) assert.deepEqual(runShotChecks({ world: w, shot: s }).filter((r) => !r.ok), [], s.cameraId);
});

test('a moved camera keeps its target, height, lens, key times and the shape of its move; a clear one does not move', () => {
  const ops = cameraOps(startWorld());
  ops.forEach((o, i) => {
    const f = FIXED[i];
    assert.deepEqual(o.keyframes.map(({ position, ...k }) => k), f.keyframes.map(({ position, ...k }) => k), o.id);
    assert.deepEqual(o.keyframes.map((k) => k.position[1]), f.keyframes.map((k) => k.position[1]), o.id);
    const moveOf = (keys) => keys[1].position.map((v, a) => Math.round((v - keys[0].position[a]) * 1000) / 1000);
    assert.deepEqual(moveOf(o.keyframes), moveOf(f.keyframes), o.id);
  });
  assert.notDeepEqual(ops[1].keyframes, FIXED[1].keyframes);                 // cam-mid stood inside shop-2
  for (const i of [0, 2]) assert.deepEqual(ops[i].keyframes, FIXED[i].keyframes);
});

test('on an empty world the three cameras are exactly the fixed positions', () => {
  assert.deepEqual(cameraOps(createWorld('Empty')).map((o) => o.keyframes), FIXED.map((c) => c.keyframes));
});

test('the same world always gives the same shoot, and a camera already there is left alone', () => {
  assert.deepEqual(starterShootOps(startWorld()), starterShootOps(startWorld()));
  const inside = [{ t: 4, position: [-10, 2, 10], target: [0, 1.5, 0], focalLength: 35 }];   // inside a shop: the person's own camera
  const w = applyOperations(startWorld(), [{ op: 'add_camera', id: 'cam-mid', name: 'Mine', keyframes: inside }]);
  const { ops, added, kept } = starterShootOps(w);
  assert.deepEqual(added, ['cam-wide', 'cam-close']);
  assert.deepEqual(kept, ['cam-mid']);
  assert.equal(ops.some((o) => o.id === 'cam-mid'), false);
  assert.deepEqual(applyOperations(w, ops).layers.shoot.items.find((c) => c.id === 'cam-mid').keyframes, inside);
});

test('on shaped ground a moved camera stays as high above the ground', () => {
  const w = createWorld('Slope');
  const t = createTerrain({ size: 65, cell: 2 });
  t.heights = t.heights.map((_, i) => (i % t.size) * 0.4);   // rises to the east
  w.layers.ground.items.push({ ...t, position: [-64, 0, -64] });
  w.layers.build.items.push(house('house-1', 6, 8));         // where cam-mid starts
  const mid = cameraOps(w)[1];
  assert.notDeepEqual(mid.keyframes, FIXED[1].keyframes);
  mid.keyframes.forEach((k, i) => {
    const f = FIXED[1].keyframes[i].position, above = k.position[1] - groundAt(w, k.position[0], k.position[2]);
    // updated: the fixed height is now kept above the ground where the camera stands, not above the ground under the fixed position
    assert.ok(Math.abs(above - f[1]) < 0.002, `key ${i}: ${above} above the ground`);
  });
});

test('when there is no clear place the camera is left where it was, so the check still says so', () => {
  const w = createWorld('Full');
  w.layers.build.items.push({ id: 'block-1', kind: 'extrusion', label: 'generated', position: [0, 0, 0], ring: [[-200, -200], [200, -200], [200, 200], [-200, 200]], y0: 0, y1: 30 });
  assert.deepEqual(cameraOps(w).map((o) => o.keyframes), FIXED.map((c) => c.keyframes));
  assert.ok(blocksOf(withStarter(w)).includes('cam-mid:camera_inside_solid'));
});

const person = (id, x, z, more = {}) => ({ id, kind: 'person', label: 'hand_made', position: [x, 0, z], heading: 0, scale: 1, ...more });
const withCast = (...cast) => { const w = createWorld('Cast'); w.layers.cast.items.push(...cast); return w; };
const near = (got, want, what) => assert.ok(got.every((v, i) => Math.abs(v - want[i]) < 0.002), `${what}: ${got} is not ${want}`);
const plus = (p, [x, z]) => [p[0] + x, p[1], p[2] + z];

test('with a person away from the middle, all three cameras are set round them exactly as round the middle', () => {
  const w = withCast(person('person-1', 30, -12));
  cameraOps(w).forEach((o, i) => o.keyframes.forEach((k, j) => {
    near(k.position, plus(FIXED[i].keyframes[j].position, [30, -12]), `${o.id} position ${j}`);
    near(k.target, plus(FIXED[i].keyframes[j].target, [30, -12]), `${o.id} target ${j}`);
    assert.equal(k.focalLength, FIXED[i].keyframes[j].focalLength);
    assert.equal(k.t, FIXED[i].keyframes[j].t);
  }));
  assert.deepEqual(blocksOf(withStarter(w)), []);
});

test('the subject is the one nearest the middle, the first in the cast on a tie, and the same world gives the same shoot', () => {
  assert.equal(starterSubject(withCast(person('person-1', 20, 0), person('person-2', 0, -9))).id, 'person-2');
  const tied = withCast(person('person-1', 7, 0), person('person-2', -7, 0));
  assert.equal(starterSubject(tied).id, 'person-1');
  assert.deepEqual(starterShootOps(tied), starterShootOps(withCast(person('person-1', 7, 0), person('person-2', -7, 0))));
  assert.equal(starterSubject(createWorld('Empty')), null);
});

test('a walker is followed: each key is set round where they are at that time', () => {
  const w = withCast(person('person-1', 10, 10));
  w.layers.events.items.push({ id: 'route~person-1~0', kind: 'route_point', position: [10, 0, 10] }, { id: 'route~person-1~1', kind: 'route_point', position: [40, 0, 10] }, { id: 'route~person-1~speed', kind: 'route_speed', position: [2, 0, 0] });
  cameraOps(w).forEach((o, i) => o.keyframes.forEach((k, j) => {
    near(k.target, plus(FIXED[i].keyframes[j].target, [10 + 2 * k.t, 10]), `${o.id} target ${j}`);
    near(k.position, plus(FIXED[i].keyframes[j].position, [10 + 2 * k.t, 10]), `${o.id} position ${j}`);
  }));
  assert.deepEqual(blocksOf(withStarter(w)), []);
});

test('a small animal is aimed at lower down; the camera heights and lenses stay', () => {
  const w = withCast({ id: 'cat-1', kind: 'animal_cat', label: 'hand_made', position: [9, 0, 9], heading: 0, scale: 1 });
  const aimed = aimCamera(w, FIXED[2], starterSubject(w));
  assert.ok(aimed.keyframes[0].target[1] < 0.8, `${aimed.keyframes[0].target[1]}`);
  assert.deepEqual(aimed.keyframes.map((k) => k.position[1]), FIXED[2].keyframes.map((k) => k.position[1]));
  assert.deepEqual(blocksOf(withStarter(w)), []);
});

test('a camera with a wall between it and the person is moved to where it sees them', () => {
  const w = withCast(person('person-1', 0, 0));
  w.layers.build.items.push({ id: 'wall-1', kind: 'wall', label: 'hand_made', position: [0, 0, 1.8], params: { length: 40, height: 3, thickness: 0.2 } });
  const shot = withStarter(w), solids = solidsOf(shot);
  for (const c of shot.layers.shoot.items.filter((i) => i.kind === 'camera')) {
    const cut = shot.layers.shoot.cuts.find((x) => x.camera === c.id);
    for (const t of [cut.start, cut.end]) {
      const { position, target } = rigPose(c, shot, t);
      assert.ok(!solids.some((b) => segmentCrossesWall(position, target, b)), `${c.id} at ${t} s looks at the wall`);
    }
  }
});

test('on raised ground every starter camera stands as high above it as above flat ground', () => {
  const w = createWorld('Plateau');
  const t = createTerrain({ size: 65, cell: 2 });
  t.heights = t.heights.map((_, i) => 5 + (i % t.size) * 0.1);
  w.layers.ground.items.push({ ...t, position: [-64, 0, -64] });
  cameraOps(w).forEach((o, i) => o.keyframes.forEach((k, j) => {
    const f = FIXED[i].keyframes[j], ground = groundAt(w, k.position[0], k.position[2]);
    assert.ok(ground > 5, 'the ground here is raised');
    assert.ok(Math.abs(k.position[1] - ground - f.position[1]) < 0.002, `${o.id} key ${j}: ${k.position[1] - ground} above the ground`);
    assert.deepEqual([k.position[0], k.position[2], k.target], [f.position[0], f.position[2], f.target]);   // no cast: still the middle
  }));
});

test('a camera already there is left alone when the others are aimed at a person', () => {
  const mine = [{ t: 4, position: [1, 2, 3], target: [0, 1, 0], focalLength: 35 }];
  const w = applyOperations(withCast(person('person-1', 30, 0)), [{ op: 'add_camera', id: 'cam-mid', name: 'Mine', keyframes: mine }]);
  const { ops, kept } = starterShootOps(w);
  assert.deepEqual(kept, ['cam-mid']);
  assert.deepEqual(applyOperations(w, ops).layers.shoot.items.find((c) => c.id === 'cam-mid').keyframes, mine);
  near(ops[0].keyframes[0].target, [30, 1, 0], 'cam-wide target');
});

// Every built-in template: after the starter shoot neither check has a problem to fix.
// updated: the starter cameras are now aimed at the cast, so the 55 templates that had "nobody is ever in frame" no longer do.
test('on every built-in template the starter shoot has no problem to fix', () => {
  const found = {};
  const entries = catalogue().entries.filter((e) => e.type !== 'film');   // a film layout has no 3D world
  assert.ok(entries.length >= 100);
  for (const e of entries) {
    const blocks = blocksOf(withStarter(worldFor(e)));
    if (blocks.length) found[e.id] = blocks;
  }
  assert.deepEqual(found, {});
});

test('the starter shoot raises no warning of any check on any template, with a person standing in the open or with nobody', async () => {
  const H = await import('./helpers/shoots.mjs');
  const { shotsFromWorld } = await import('../src/film.mjs');
  const { runShotChecks } = await import('../src/shotchecks.mjs');
  const { checkShots } = await import('../src/shotcheck.mjs');
  const { starterShootOps } = await import('../src/recorder-ui.mjs');
  const { createStore } = await import('../src/editor/store.mjs');
  const { buildTemplate } = await import('../src/templates.mjs');
  for (const t of H.TEMPLATE_NAMES) for (const s of [H.standing(t).s, createStore(buildTemplate(t))]) {
    s.apply(starterShootOps(s.getWorld()).ops);
    const w = s.getWorld();
    assert.deepEqual([...checkShots(w).map((r) => r.message), ...shotsFromWorld(w).flatMap((shot) => runShotChecks({ world: w, shot }).filter((r) => !r.ok).map((r) => r.message))], [], t);
  }
});
