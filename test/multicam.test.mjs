// Scene Builder package P3 (multicam): keys, the cut track, the automatic cut rules, and one shot per cut for Film, sound and the edit files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { MAX_VIEWS, MIN_HOLD, MIN_ANGLE, keyIndex, viewCameras, cutTrack, cutAt, setCutCamera, moveCutStart, removeCut, autoCut, autoCutPlan, autoCutOps, shotSegments, widestCamera, angleBetween } from '../src/multicam.mjs';
import { shotsFromWorld, transition, setPrompt, serializeShots, applyKept } from '../src/film.mjs';
import { shotsOf, setShotCuesOps } from '../src/soundshots.mjs';
import { shootFromWorld } from '../src/recorder-ui.mjs';
import { buildEditFile, keptTakes } from '../src/editexport.mjs';

const cam = (id, position, target = [0, 1.2, 0], focalLength = 35) => ({ op: 'add_camera', id, name: id.toUpperCase(), focalLength, keyframes: [{ t: 0, position, target, focalLength }] });
// Three people in a row, a wide camera in front and a close camera on each end person from the side.
function stage() {
  return applyOperations(createWorld('mc'), [
    { op: 'add_cast', id: 'ana', kind: 'person', name: 'Ana', position: [-4, 0, 0] },
    { op: 'add_cast', id: 'ben', kind: 'person', name: 'Ben', position: [0, 0, 0] },
    { op: 'add_cast', id: 'cal', kind: 'person', name: 'Cal', position: [4, 0, 0] },
    cam('wide', [0, 1.5, 14]), cam('left', [-5.6, 1.4, 0.9], [-4, 1.2, 0]), cam('right', [5.6, 1.4, 0.9], [4, 1.2, 0]),
  ]);
}
const run = (w, r) => { assert.equal(r.ok, true, r.message); return r.ops.length ? applyOperations(w, r.ops) : w; };
const brief = (w) => cutTrack(w).map((c) => [c.camera, c.start, c.end]);
function lines(w, list) {
  const shot = shotsOf(w)[0];
  const r = setShotCuesOps(w, shot.id, list.map(([cast, t, text], i) => ({ id: `snd-${i + 1}`, type: 'dialogue', t, cast, text })));
  assert.equal(r.ok, true, JSON.stringify(r));
  return applyOperations(w, r.ops, { internal: true });
}
const WORDS = 'one two three four five six';

test('keys 1 to 9 pick a camera, anything else picks none', () => {
  assert.deepEqual(['1', '2', '9', '0', 'a', '10', '', undefined].map(keyIndex), [0, 1, 8, -1, -1, -1, -1, -1]);
  assert.equal(MAX_VIEWS, 9);
  const many = applyOperations(createWorld('n'), Array.from({ length: 11 }, (_, i) => cam(`c${i}`, [i, 2, 8])));
  assert.equal(viewCameras(many).length, 9);
});

test('cutting: the first cut keeps the widest camera before it, later cuts run to the next cut, each is one checked operation', () => {
  let w = stage();
  assert.equal(widestCamera(w), 'wide');
  const r = cutAt(w, 'left', 2);
  assert.deepEqual(r.ops.map((o) => o.op), ['set_cut_list']);
  w = run(w, r);
  assert.deepEqual(brief(w), [['wide', 0, 2], ['left', 2, 10]]);
  w = run(w, cutAt(w, 'right', 5));
  w = run(w, cutAt(w, 'wide', 7.51));   // snaps to the frame grid
  assert.deepEqual(brief(w), [['wide', 0, 2], ['left', 2, 5], ['right', 5, 7.5], ['wide', 7.5, 10]]);
  w = run(w, cutAt(w, 'left', 6));      // only up to the next cut
  assert.deepEqual(brief(w), [['wide', 0, 2], ['left', 2, 5], ['right', 5, 6], ['left', 6, 7.5], ['wide', 7.5, 10]]);
  assert.deepEqual(validateWorld(w), []);
  assert.equal(cutAt(w, 'left', 6.5).ops.length, 0, 'already showing');
  assert.equal(cutAt(w, 'nobody', 1).ok, false);
  assert.equal(cutAt(w, 'left', 99).cuts.at(-1).end, 10);
  const first = cutAt(stage(), 'right', 0);
  assert.deepEqual(first.cuts, [{ camera: 'right', start: 0, end: 10 }]);
});

test('editing the cut track: change the camera, move a cut, remove a cut; neighbours that show the same camera merge', () => {
  let w = stage();
  w = run(w, cutAt(w, 'left', 2)); w = run(w, cutAt(w, 'right', 5));
  w = run(w, moveCutStart(w, 1, 3));
  assert.deepEqual(brief(w), [['wide', 0, 3], ['left', 3, 5], ['right', 5, 10]]);
  assert.equal(moveCutStart(w, 1, 9).cuts[1].start, 5 - 1 / 24, 'a cut keeps at least one frame');
  assert.equal(moveCutStart(w, 0, 1).ok, false);
  assert.deepEqual(setCutCamera(w, 1, 'wide').cuts, [{ camera: 'wide', start: 0, end: 5 }, { camera: 'right', start: 5, end: 10 }]);
  assert.deepEqual(removeCut(w, 0).cuts, [{ camera: 'left', start: 0, end: 5 }, { camera: 'right', start: 5, end: 10 }]);
  assert.deepEqual(removeCut(w, 2).cuts, [{ camera: 'wide', start: 0, end: 3 }, { camera: 'left', start: 3, end: 10 }]);
  assert.equal(removeCut(run(stage(), cutAt(stage(), 'left', 0)), 0).ok, false);
});

test('auto cut: starts wide, follows who speaks, holds 2 seconds, and says why', () => {
  const w = lines(stage(), [['ana', 2.5, WORDS], ['cal', 3, `${WORDS} seven eight nine ten`]]);
  const plan = autoCutPlan(w);
  assert.equal(plan[0].camera, 'wide'); assert.equal(plan[0].why, 'starts wide');
  assert.deepEqual(plan.slice(1, 3).map((c) => c.camera), ['left', 'right']);
  assert.equal(plan[1].start, 2.5); assert.equal(plan[1].why, 'Ana is speaking');
  assert.ok(plan[2].start >= 4.5, 'Cal speaks at 3 s but the left camera is held 2 s');
  for (const c of plan) assert.ok(c.end - c.start >= MIN_HOLD - 1e-9, JSON.stringify(c));
  assert.equal(plan.at(-1).end, 10);
  const r = autoCutOps(w);
  const after = run(w, r);
  assert.deepEqual(validateWorld(after), []);
  assert.deepEqual(cutTrack(after), autoCut(w));
});

test('auto cut: a moving subject is followed, and with nothing happening the wide camera holds', () => {
  assert.deepEqual(autoCut(stage()), [{ camera: 'wide', start: 0, end: 10 }]);
  const w = applyOperations(stage(), [
    { op: 'add_item', layer: 'events', id: 'route~cal~0', kind: 'route_point', position: [4, 0, 0] },
    { op: 'add_item', layer: 'events', id: 'route~cal~1', kind: 'route_point', position: [4, 0, 0.5] },
    { op: 'add_item', layer: 'events', id: 'route~cal~speed', kind: 'route_speed', position: [0.1, 0, 0] },
  ]);
  const plan = autoCutPlan(w);
  assert.deepEqual(plan.map((c) => c.camera), ['wide', 'right']);
  assert.equal(plan[1].start, 2); assert.equal(plan[1].why, 'Cal is moving');
  assert.deepEqual(autoCut(createWorld('empty')), []);
  assert.equal(autoCutOps(createWorld('empty')).ok, false);
});

test('auto cut never cuts between two cameras less than 30 degrees apart', () => {
  // a close camera on the same line as the wide one: 0 degrees apart, so it is not cut to even while Ben speaks
  let w = applyOperations(createWorld('mc'), [{ op: 'add_cast', id: 'ben', kind: 'person', name: 'Ben', position: [0, 0, 0] }, cam('wide', [0, 1.5, 14]), cam('near', [0, 1.5, 3])]);
  w = lines(w, [['ben', 3, WORDS]]);
  assert.deepEqual(autoCut(w).map((c) => c.camera), ['wide']);
  assert.ok(angleBetween([0, 1.5, 0], [0, 1.5, 14], [0, 1.5, 3]) < MIN_ANGLE);
  assert.ok(angleBetween([0, 0, 0], [0, 0, 5], [5, 0, 0]) > 89);
});

test('shots: one per camera with no cut track (as before); one per cut with one, so a camera cut to twice never overlaps', () => {
  let w = stage();
  assert.deepEqual(shotSegments(w).map((s) => [s.id, s.start, s.end]), [['shot-wide', 0, 10], ['shot-left', 0, 10], ['shot-right', 0, 10]]);
  w = run(w, cutAt(w, 'left', 2)); w = run(w, cutAt(w, 'wide', 5));
  const shots = shotsFromWorld(w);
  assert.deepEqual(shots.map((s) => [s.id, s.cameraName, s.start, s.end]), [['shot-wide', 'WIDE (part 1)', 0, 2], ['shot-left', 'LEFT', 2, 5], ['shot-wide~2', 'WIDE (part 2)', 5, 10]]);
  assert.deepEqual(shotsOf(w).map((s) => [s.id, s.start, s.end]), shots.map((s) => [s.id, s.start, s.end]));
  // each part keeps its own state, on the next call and after a reload
  shots[2] = transition(setPrompt(shots[2], 'second wide'), 'make_draft');
  const again = shotsFromWorld(w, shots);
  assert.deepEqual(again.map((s) => s.takes.length), [0, 0, 1]);
  const back = applyKept(serializeShots(w, again), w, shotsFromWorld(w));
  assert.deepEqual(back.shots.map((s) => [s.prompt, s.takes.length]), [['', 0], ['', 0], ['second wide', 1]]);
});

test('edit files: one clip per cut, and a dropped part leaves out only that cut', () => {
  let w = stage();
  w = run(w, cutAt(w, 'left', 2)); w = run(w, cutAt(w, 'wide', 5));
  const shoot = shootFromWorld(w);
  const clips = (text) => text.split('\n').filter((l) => /^\d{3} /.test(l)).map((l) => l.split(/\s+/).slice(4, 6).join(' '));
  assert.deepEqual(clips(buildEditFile(shoot, 'edl').text), ['00:00:00:00 00:00:02:00', '00:00:02:00 00:00:05:00', '00:00:05:00 00:00:10:00']);
  const dropped = shotsFromWorld(w)[2].dropKey;
  assert.deepEqual(keptTakes(shoot, [dropped]).map((t) => t.kept), [true, true, false]);
  assert.equal(clips(buildEditFile(shoot, 'edl', { droppedCameras: [dropped] }).text).length, 2);
});

test('a rigged camera is judged by where it really is: following a person moves its picture', () => {
  // the camera's keyframes look at empty ground; its rig follows Ana
  let w = applyOperations(stage(), [cam('follow', [30, 2, 30], [60, 2, 60])]);
  w = lines(w, [['ana', 3, WORDS]]);
  assert.ok(!autoCut(w).some((c) => c.camera === 'follow'));
  w = applyOperations(w, [{ op: 'set_rig', id: 'follow', rig: { follow: 'ana', side: 'left' } }], { internal: true });
  const plan = autoCutPlan(applyOperations(w, [{ op: 'remove_item', layer: 'shoot', id: 'left' }]));
  assert.deepEqual(plan.map((c) => c.camera).slice(0, 2), ['wide', 'follow']);
  assert.equal(plan[1].why, 'Ana is speaking');
});

test('the widest camera is chosen by who it really shows: a crowd counts person by person and a hidden person does not count', async () => {
  const P = await import('../src/editor/shoot-panel.mjs');
  const { createStore } = await import('../src/editor/store.mjs');
  const { createWorld } = await import('../src/world.mjs');
  const make = (extra) => {
    const w = createWorld('W'); w.layers.build.items.push(...extra);
    const s = createStore(w);
    const cam = (id, position, target, focalLength) => ({ op: 'add_camera', id, name: id, focalLength, keyframes: [{ t: 0, position, target, focalLength }] });
    s.apply([cam('near', [0, 1.6, 10], [0, 1.2, 0], 35), cam('other', [20, 1.6, 10], [20, 1.2, 0], 35)]);
    return s;
  };
  const add = (s, kind, at, count) => s.apply(P.addCastOps(s.getWorld(), kind, { at, count }).ops);
  // two people in front of "near", a crowd of ten in front of "other": the crowd wins (as one entry it lost)
  const a = make([]); add(a, 'person', [-1, 0]); add(a, 'person', [1, 0]); add(a, 'crowd', [20, 0], 10);
  assert.equal(widestCamera(a.getWorld()), 'other');
  // two people in front of "near" behind a wall, one in front of "other": the one that is seen wins
  const b = make([{ id: 'wall-1', kind: 'wall', label: 'hand_made', position: [0, 0, 5], params: { length: 12, height: 4, thickness: 0.3 } }]);
  add(b, 'person', [-1, 0]); add(b, 'person', [1, 0]); add(b, 'person', [20, 0]);
  assert.equal(widestCamera(b.getWorld()), 'other');
});
