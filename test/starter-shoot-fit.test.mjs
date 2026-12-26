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
    const f = FIXED[1].keyframes[i].position, above = (p) => p[1] - groundAt(w, p[0], p[2]);
    assert.ok(Math.abs((k.position[1] - f[1]) - (groundAt(w, k.position[0], k.position[2]) - groundAt(w, f[0], f[2]))) < 0.002, `key ${i}: ${above} above the ground`);
  });
});

test('when there is no clear place the camera is left where it was, so the check still says so', () => {
  const w = createWorld('Full');
  w.layers.build.items.push({ id: 'block-1', kind: 'extrusion', label: 'generated', position: [0, 0, 0], ring: [[-200, -200], [200, -200], [200, 200], [-200, 200]], y0: 0, y1: 30 });
  assert.deepEqual(cameraOps(w).map((o) => o.keyframes), FIXED.map((c) => c.keyframes));
  assert.ok(blocksOf(withStarter(w)).includes('cam-mid:camera_inside_solid'));
});

// Every built-in template. No camera may be blocked for WHERE it is. What is left is "nobody is ever in frame": the starter cameras look at
// the middle of the world, and in these templates the people or animals stand elsewhere. This exact list shows any change.
const NOBODY = {
  'cam-close': ['high_street', 'roundabout', 'glass_tower_plaza', 'terraced_houses', 'apartment_courtyard', 'canal_street', 'hill_town', 'fishing_village_lane',
    'factory_yard', 'container_port', 'scrapyard', 'railway_platform', 'ferry_landing', 'night_market', 'sports_field', 'wedding_lawn', 'protest_square',
    'living_room', 'dining_room', 'home_garage', 'open_plan_office', 'meeting_room', 'call_centre', 'small_cafe', 'small_restaurant', 'convenience_shop',
    'clothes_shop', 'classroom', 'library_room', 'hospital_ward', 'clinic_waiting_room', 'indoor_gym', 'warehouse_aisle',
    'animal_dog', 'animal_cat', 'animal_sheep', 'animal_pig', 'animal_chicken', 'animal_duck', 'animal_bird', 'animal_monkey', 'animal_fish', 'animal_shark',
    'animal_dolphin', 'animal_crocodile', 'animal_snake', 'animal_rabbit', 'animal_flock_of_sheep', 'animal_seagulls'],
  'cam-mid cam-close': ['downtown_towers', 'city_car_park', 'power_substation', 'bus_depot', 'cinema_hall'],
  'cam-mid': ['tank_farm'],
};
test('on every built-in template no starter camera is blocked for where it stands', () => {
  const expected = Object.fromEntries(Object.entries(NOBODY).flatMap(([cams, ids]) => ids.map((id) => [id, cams.split(' ').map((c) => `${c}:subject_in_frame`)])));
  const found = {};
  const entries = catalogue().entries.filter((e) => e.type !== 'film');   // a film layout has no 3D world
  assert.ok(entries.length >= 100);
  for (const e of entries) {
    const blocks = blocksOf(withStarter(worldFor(e)));
    if (blocks.length) found[e.id] = blocks;
  }
  assert.deepEqual(found, expected);
});
