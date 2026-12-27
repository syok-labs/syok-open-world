import test from 'node:test';
import assert from 'node:assert/strict';
import { rigPose, keyPose, followed, validateRig, SHAKE_METRES } from '../src/camrig.mjs';
import { createCamera, createShoot, sampleCamera, stateAtFrame } from '../src/shoot.mjs';
import { createWorld, loadWorld, saveWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { addCastOps, addWaypointOps, setSpeedOps, buildCastPlan, poseAt, cameraViews } from '../src/editor/shoot-panel.mjs';
import { shootFromWorld, frameStates, cameraPathFile, depthRangeFor, lookAngles } from '../src/recorder-ui.mjs';
import { checkShots, project } from '../src/shotcheck.mjs';
import { runShotChecks } from '../src/shotchecks.mjs';

const kf = (t, position, target, focalLength = 35) => ({ t, position, target, focalLength });
const apply = (w, ops) => applyOperations(w, ops, { internal: true });
const still = [kf(0, [0, 2, 8], [0, 1, 0])];
// One person walking an L with a corner and a turn back, one camera.
function walking({ keyframes = still, points = [[-6, 0], [2, 0], [2, 6], [-3, 9]], speed = 1.4 } = {}) {
  let w = createWorld('w');
  w = apply(w, addCastOps(w, 'person').ops);
  for (const p of points) w = apply(w, addWaypointOps(w, 'person-1', p));
  w = apply(w, setSpeedOps(w, 'person-1', speed));
  w = apply(w, [{ op: 'add_camera', id: 'cam-1', keyframes }, { op: 'set_cut_list', cuts: [{ camera: 'cam-1', start: 0, end: 12 }], duration: 12 }]);
  return w;
}
const rigged = (w, rig) => apply(w, [{ op: 'set_rig', id: 'cam-1', rig }]);
const cam = (w) => w.layers.shoot.items[0];
const times = Array.from({ length: 288 }, (_, i) => i / 24);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const angle = (p, q) => {
  const d = (s) => { const v = s.target.map((x, i) => x - s.position[i]), n = Math.hypot(...v); return v.map((x) => x / n); };
  const a = d(p), b = d(q);
  return (Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180) / Math.PI;
};
const peakTurn = (w) => Math.max(...times.slice(1).map((t, i) => angle(rigPose(cam(w), w, times[i]), rigPose(cam(w), w, t)) * 24));

test('no rig, or an empty tripod rig, is exactly the keyframes', () => {
  const w = walking({ keyframes: [kf(0, [0, 2, 8], [0, 1, 0]), kf(5, [4, 3, 6], [1, 1, 0], 50)] });
  for (const t of [0, 1.3, 5, 9]) {
    assert.deepEqual(rigPose(cam(w), w, t), sampleCamera(cam(w), t));
    assert.deepEqual(rigPose({ ...cam(w), rig: { mode: 'tripod' } }, w, t), keyPose(cam(w), t));
  }
});

test('validateRig: the new fields are checked', () => {
  assert.equal(validateRig({ follow: 'person-1', size: 'closeup', side: 'left', mode: 'gimbal', shake: 1, shakeSpeed: 0, smoothing: 0.5, seed: 3 }), null);
  for (const bad of [{ size: 'huge' }, { side: 'up' }, { mode: 'drone' }, { shakeSpeed: 2 }, { seed: 1.5 }, { phone: true }]) assert.ok(validateRig(bad), JSON.stringify(bad));
});

test('the followed person is where the Shoot panel draws them', () => {
  const w = walking();
  const entry = buildCastPlan(w)[0], who = followed(w, 'person-1');
  for (const t of times) assert.deepEqual(who.position(t), poseAt(entry, t).position);
  assert.equal(who.height, entry.look.height * (entry.scale ?? 1));
  assert.equal(followed(w, 'nobody'), null);
});

test('follow keeps the person in the middle third for the whole route, at every shot size and side', () => {
  for (const size of ['wide', 'medium', 'closeup']) for (const side of ['front', 'behind', 'left', 'right']) {
    const w = rigged(walking(), { follow: 'person-1', size, side });
    const c = cam(w), who = followed(w, 'person-1'), aim = { wide: 0.6, medium: 0.72, closeup: 0.9 }[size];
    let prev = null;
    for (const t of times) {
      const p = rigPose(c, w, t), feet = who.position(t);
      const pr = project({ ...p, cam: c, sensorHeight: c.sensorWidth / c.aspect }, [feet[0], feet[1] + who.height * aim, feet[2]]);
      assert.ok(pr && Math.abs(pr.x) <= 1 / 3 && Math.abs(pr.y) <= 1 / 3, `${size} ${side} t=${t}: ${JSON.stringify(pr)}`);
      if (prev) assert.ok(dist(prev.position, p.position) < 0.35, `${size} ${side}: the camera jumps at ${t}: ${dist(prev.position, p.position)}`);
      prev = p;
    }
    // looks level at chest or head height, from the chosen side of a person who is walking along +x at the start
    const p = rigPose(c, w, 1), feet = who.position(1);
    assert.ok(p.target[1] > 0.5 * who.height && p.target[1] <= who.height);
    const rel = [p.position[0] - feet[0], p.position[2] - feet[2]];
    const want = { front: [1, 0], behind: [-1, 0], left: [0, -1], right: [0, 1] }[side];
    assert.ok((rel[0] * want[0] + rel[1] * want[1]) / Math.hypot(...rel) > 0.999, `${side}: ${rel}`);
  }
  const d = (size) => { const w = rigged(walking(), { follow: 'person-1', size }); return dist(rigPose(cam(w), w, 2).position, rigPose(cam(w), w, 2).target); };
  assert.ok(d('wide') > d('medium') && d('medium') > d('closeup'));
});

test('follow adds what later keyframes change on top of the follow position', () => {
  const plain = rigged(walking(), { follow: 'person-1' });
  const keyed = rigged(walking({ keyframes: [kf(0, [0, 2, 8], [0, 1, 0]), kf(4, [1, 3, 8], [0, 1, 0], 70)] }), { follow: 'person-1' });
  const a = rigPose(cam(plain), plain, 4), b = rigPose(cam(keyed), keyed, 4);
  b.position.forEach((v, i) => assert.ok(Math.abs(v - a.position[i] - [1, 1, 0][i]) < 1e-9));
  assert.deepEqual(b.target, a.target);
  assert.equal(b.focalLength, 70, 'a keyframed zoom still zooms');
});

test('a followed person who is removed is treated as not following', () => {
  let w = rigged(walking(), { follow: 'person-1' });
  w = apply(w, [{ op: 'remove_cast', id: 'person-1' }]);
  assert.deepEqual(rigPose(cam(w), w, 3), keyPose(cam(w), 3));
  assert.throws(() => rigged(w, { follow: 'person-1' }), /no person "person-1"/);
});

test('handheld: the same seed is the same every time, another seed differs, strength 0 is steady', () => {
  const rig = { mode: 'handheld', shake: 0.6, seed: 5 };
  const text = (r) => cameraPathFile(shootFromWorld(rigged(walking(), r))).text;
  assert.equal(text(rig), text(rig));
  assert.notEqual(text(rig), text({ ...rig, seed: 6 }));
  assert.notEqual(text(rig), text({ ...rig, shakeSpeed: 0.9 }));
  assert.equal(text({ mode: 'handheld', shake: 0 }), text(null));
  const w = rigged(walking(), rig);
  const moved = times.map((t) => dist(rigPose(cam(w), w, t).position, [0, 2, 8]));
  assert.ok(Math.max(...moved) > 0.005 && Math.max(...moved) <= Math.sqrt(3) * SHAKE_METRES);
  assert.ok(peakTurn(w) > 1);
});

test('gimbal turns less sharply than a tripod on a sharp keyframe turn, and more smoothing turns gentler', () => {
  const keys = [kf(0, [0, 2, 0], [0, 2, -5]), kf(4, [0, 2, 0], [0, 2, -5]), kf(4.4, [0, 2, 0], [5, 2, 0]), kf(8, [0, 2, 0], [5, 2, 0])];
  const w = walking({ keyframes: keys });
  const tripod = peakTurn(w), soft = peakTurn(rigged(w, { mode: 'gimbal', smoothing: 0.2 })), softer = peakTurn(rigged(w, { mode: 'gimbal', smoothing: 0.8 }));
  assert.ok(tripod > 200, `tripod ${tripod}`);
  assert.ok(soft < tripod * 0.75, `${soft} vs ${tripod}`);
  assert.ok(softer < soft * 0.6, `${softer} vs ${soft}`);
  const g = rigged(w, { mode: 'gimbal', smoothing: 0.4 });
  assert.ok(angle(rigPose(cam(g), g, 0), keyPose(cam(w), 0)) < 0.01, 'starts on the first keyframe');
  assert.ok(angle(rigPose(cam(g), g, 8), keyPose(cam(w), 8)) < 0.01, 'ends on the last keyframe');
});

test('recorder frames, camera path file, depth range, live view and stateAtFrame all use rigPose', () => {
  const w = rigged(walking(), { follow: 'person-1', size: 'wide', side: 'left', mode: 'handheld', seed: 9 });
  const shoot = shootFromWorld(w), c = cam(w);
  const { states } = frameStates(shoot), path = JSON.parse(cameraPathFile(shoot).text);
  for (const s of states) {
    const p = rigPose(c, w, s.t), f = path.frames[s.index];
    assert.deepEqual(s.position, p.position); assert.deepEqual(s.target, p.target); assert.equal(s.vfov, p.vfov);
    f.position.forEach((v, i) => assert.ok(Math.abs(v - p.position[i]) < 1e-4, `frame ${s.index}`));
    const rot = lookAngles(p.position, p.target);
    f.rotation.forEach((v, i) => assert.ok(Math.abs(v - rot[i]) < 1e-3, `frame ${s.index}`));
    assert.deepEqual(stateAtFrame(shoot, s.index).position, p.position);
  }
  assert.deepEqual(cameraViews(w, 3.5)[0].position, rigPose(c, w, 3.5).position);
  const bounds = { min: [-10, 0, -10], max: [10, 4, 10] };
  assert.notDeepEqual(depthRangeFor(shoot, bounds), depthRangeFor(shootFromWorld(rigged(w, null)), bounds));
  assert.equal(createShoot({ duration: 12, cameras: [createCamera(c)], cuts: shoot.cuts }).world, undefined);
});

test('shot checks run on the rigged pose: a follow that walks the camera into a building is caught', () => {
  let w = walking();
  // in front of the walker on the first leg the camera is ahead along +x, inside this house; the keyframed camera at z = 8 is not
  w = apply(w, [{ op: 'add_item', layer: 'build', id: 'house-1', kind: 'house', position: [6, 0, 0] }]);
  const follow = rigged(w, { follow: 'person-1', size: 'wide', side: 'front' });
  const inside = (world) => checkShots(world).filter((r) => /inside_building|through_wall/.test(r.code));
  assert.equal(inside(w).length, 0, JSON.stringify(inside(w)));
  assert.ok(inside(follow).length > 0);
  const shot = { cameraId: 'cam-1', start: 0, end: 5 };
  const solid = (world) => runShotChecks({ world, shot }).find((r) => r.rule === 'camera_inside_solid');
  assert.equal(solid(w).ok, true); assert.equal(solid(follow).ok, false, solid(follow).message);
});

test('set_rig: one Undo step, survives save and load, null removes it, bad rigs change nothing', () => {
  const store = createStore(walking());
  const before = saveWorld(store.getWorld());
  store.apply([{ op: 'set_rig', id: 'cam-1', rig: { follow: 'person-1' } }], { internal: true });
  const after = saveWorld(store.getWorld());
  assert.deepEqual(loadWorld(after).layers.shoot.items[0].rig, { follow: 'person-1' });
  store.undo(); assert.equal(saveWorld(store.getWorld()), before);
  store.redo(); store.apply([{ op: 'set_rig', id: 'cam-1', rig: null }], { internal: true });
  assert.equal(saveWorld(store.getWorld()), before);
  for (const bad of [{ id: 'cam-1', rig: { mode: 'x' } }, { id: 'cam-9', rig: null }, { id: 'cam-1' }, { id: 'cam-1', rig: null, extra: 1 }]) assert.throws(() => store.apply([{ op: 'set_rig', ...bad }], { internal: true }));
  assert.throws(() => store.apply([{ op: 'set_rig', id: 'cam-1', rig: null }]), /unknown operation/);
});

test('the shot words name who the rigged camera sees: following somebody brings them into the shot', async () => {
  const { visibleCast } = await import('../src/actions.mjs');
  const w = walking({ keyframes: [kf(0, [0, 2, 8], [0, 2, 30])] });   // the keyframed camera looks away from the walk
  const shot = { cameraId: 'cam-1', start: 0, end: 5 };
  assert.equal(visibleCast(w, shot).length, 0);
  assert.equal(visibleCast(rigged(w, { follow: 'person-1' }), shot).length, 1);
});

test('a camera can follow an animal or a vehicle, keeps outside it, and stays with it along its path', () => {
  for (const [kind, min] of [['animal_horse', 1.9], ['animal_dog', 1.1], ['vehicle', 2.8], ['animal_crocodile', 2.4]]) {
    let w = apply(createWorld('t'), [{ op: 'add_cast', id: 'it-1', kind, position: [0, 0, 0] },
      { op: 'add_item', layer: 'events', id: 'route~it-1~0', kind: 'route_point', position: [0, 0, 0] },
      { op: 'add_item', layer: 'events', id: 'route~it-1~1', kind: 'route_point', position: [0, 0, 20] },
      { op: 'add_item', layer: 'events', id: 'route~it-1~speed', kind: 'route_speed', position: [2, 0, 0] },
      { op: 'add_camera', id: 'c', focalLength: 35, keyframes: [kf(0, [0, 2, 8], [0, 1, 0])] }]);
    for (const size of ['wide', 'closeup']) {
      w = apply(w, [{ op: 'set_rig', id: 'c', rig: { follow: 'it-1', size, side: 'left' } }]);
      for (const t of [0, 3, 7]) {
        const p = rigPose(cam(w), w, t), who = followed(w, 'it-1');
        assert.ok(Math.abs(p.target[2] - who.position(t)[2]) < 0.01, `${kind}: it looks at where the ${kind} is at ${t} s`);
        assert.ok(Math.hypot(p.position[0] - p.target[0], p.position[2] - p.target[2]) >= min - 0.01, `${kind} ${size}: never inside it`);
      }
    }
  }
  assert.throws(() => apply(apply(createWorld('t'), [{ op: 'add_cast', id: 'crowd-1', kind: 'crowd', count: 5, position: [0, 0, 0] }, { op: 'add_camera', id: 'c', keyframes: [kf(0, [0, 2, 8], [0, 1, 0])] }]), [{ op: 'set_rig', id: 'c', rig: { follow: 'crowd-1' } }]), /no person/);
});
