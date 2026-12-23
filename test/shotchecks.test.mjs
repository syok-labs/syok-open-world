import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/editor/store.mjs';
import { createWorld } from '../src/world.mjs';
import * as P from '../src/editor/shoot-panel.mjs';
import { shotsFromWorld } from '../src/film.mjs';
import { runShotChecks, blockers, summariseChecks, solidsOf, RULES, LIMITS } from '../src/shotchecks.mjs';

const kf = (t, position, target, focalLength = 35) => ({ t, position, target, focalLength });
const tower = (id, x, z, hw = 5, y1 = 10) => ({ id, kind: 'extrusion', label: 'hand_made', position: [x, 0, z], ring: [[-hw, -hw], [hw, -hw], [hw, hw], [-hw, hw]], y0: 0, y1 });
// one camera 'cam-a' cut for the whole clip (duration seconds)
function world({ keyframes, focalLength = 35, duration = 4, build = [], extra = [], cams = null } = {}) {
  const w = createWorld('T'); w.layers.build.items.push(...build);
  const s = createStore(w);
  s.apply(cams ?? [{ op: 'add_camera', id: 'cam-a', name: 'Camera A', focalLength, keyframes }, { op: 'set_cut_list', cuts: [{ camera: 'cam-a', start: 0, end: duration }], duration, fps: 24 }]);
  if (extra.length) s.apply(extra);
  return s;
}
const person = (s, at = [0, 0]) => { const r = P.addCastOps(s.getWorld(), 'person', { at }); s.apply(r.ops); return r.id; };
const run = (s, o = {}) => { const w = s.getWorld(); const shot = shotsFromWorld(w).find((x) => x.cameraId === (o.cameraId ?? 'cam-a')); return runShotChecks({ world: w, shot, engine: o.engine, limits: o.limits }); };
const by = (r, rule) => r.find((x) => x.rule === rule);
const good = () => { const s = world({ keyframes: [kf(0, [0, 1.6, 8], [0, 1, 0]), kf(4, [0, 1.6, 8], [0, 1, 0])] }); person(s); return s; };

test('a good shot passes every rule, in order, with the result shape', () => {
  const r = run(good());
  assert.deepEqual(r.map((x) => x.rule), [...RULES]);
  for (const x of r) { assert.equal(x.ok, true, x.rule + ': ' + x.message); assert.ok(['block', 'warn'].includes(x.severity)); assert.equal(typeof x.message, 'string'); }
  assert.deepEqual(blockers(r), []);
  assert.equal(summariseChecks(r), 'All checks passed.');
});

test('(a) camera inside a solid: block, for a building and for a compact object such as a rock', () => {
  const inB = run(world({ keyframes: [kf(0, [1, 1.6, 1], [0, 1, 10]), kf(4, [1, 1.6, 1], [0, 1, 10])], build: [tower('bld-1', 0, 0)] }));
  assert.equal(by(inB, 'camera_inside_solid').ok, false); assert.equal(by(inB, 'camera_inside_solid').severity, 'block');
  assert.match(by(inB, 'camera_inside_solid').message, /Camera A is inside "bld-1" at 0 s/);
  const rock = { id: 'rock-1', kind: 'rock', label: 'hand_made', position: [0, 0, 0], params: {} };
  const inR = run(world({ keyframes: [kf(0, [0, 0.7, 0], [0, 1, 10]), kf(4, [0, 0.7, 0], [0, 1, 10])], build: [rock] }));
  assert.equal(by(inR, 'camera_inside_solid').ok, false);
  const out = run(world({ keyframes: [kf(0, [0, 3, 6], [0, 1, 0]), kf(4, [0, 3, 6], [0, 1, 0])], build: [tower('bld-1', 30, 0)] }));
  assert.equal(by(out, 'camera_inside_solid').ok, true);
});
test('(a) a camera passing under a bridge is not blocked (bridge is not in the solid list)', () => {
  const bridge = { id: 'bridge-1', kind: 'bridge', label: 'hand_made', position: [0, 0, 0], params: {} };
  assert.ok(!solidsOf(world({ keyframes: [kf(0, [0, 1, 5], [0, 1, 0])], build: [bridge] }).getWorld()).some((b) => b.id === 'bridge-1'));
});

test('(b) path through a wall: block; over or around: pass', () => {
  const wall = { ...tower('wall-1', 0.05, 0), ring: [[-0.02, -5], [0.02, -5], [0.02, 5], [-0.02, 5]] };
  const through = run(world({ keyframes: [kf(0, [-20, 2, 0], [0, 2, 0]), kf(4, [20, 2, 0], [0, 2, 0])], build: [wall] }));
  const x = by(through, 'path_through_geometry');
  assert.equal(x.ok, false); assert.equal(x.severity, 'block'); assert.match(x.message, /flies through a wall of "wall-1"/);
  const over = run(world({ keyframes: [kf(0, [-20, 30, 0], [0, 2, 0]), kf(4, [20, 30, 0], [0, 2, 0])], build: [wall] }));
  assert.equal(by(over, 'path_through_geometry').ok, true);
  const around = run(world({ keyframes: [kf(0, [-20, 2, 9], [0, 2, 0]), kf(4, [20, 2, 9], [0, 2, 0])], build: [wall] }));
  assert.equal(by(around, 'path_through_geometry').ok, true);
});

test('(c) subject in frame: pass; never in frame = block; in frame for less than half = warn; no cast = pass', () => {
  const never = world({ keyframes: [kf(0, [0, 1.6, 8], [0, 1, 40]), kf(4, [0, 1.6, 8], [0, 1, 40])] }); person(never);
  const n = by(run(never), 'subject_in_frame'); assert.equal(n.ok, false); assert.equal(n.severity, 'block'); assert.match(n.message, /Nobody is ever in frame/);
  // pans from looking at the person to looking away: in frame for the first part only
  const part = world({ keyframes: [kf(0, [0, 1.6, 8], [0, 1, 0]), kf(1, [0, 1.6, 8], [0, 1, 0]), kf(1.2, [0, 1.6, 8], [60, 1, 8]), kf(4, [0, 1.6, 8], [60, 1, 8])], duration: 4 }); person(part);
  const p = by(run(part), 'subject_in_frame'); assert.equal(p.ok, false); assert.equal(p.severity, 'warn'); assert.match(p.message, /only \d+% of this shot/);
  const none = world({ keyframes: [kf(0, [0, 1.6, 8], [0, 1, 0]), kf(4, [0, 1.6, 8], [0, 1, 0])] });
  assert.equal(by(run(none), 'subject_in_frame').ok, true);
});

test('(d) shot length: over the engine limit = block; under the minimum = warn; the default engine has no limit', () => {
  const long = world({ keyframes: [kf(0, [0, 1.6, 8], [0, 1, 0]), kf(8, [0, 1.6, 8], [0, 1, 0])], duration: 8 }); person(long);
  const a = by(run(long, { engine: 'alibaba-wan21-vace-plus' }), 'shot_length');
  assert.equal(a.ok, false); assert.equal(a.severity, 'block'); assert.match(a.message, /5 s or less/);
  assert.equal(by(run(long), 'shot_length').ok, true);
  const short = world({ keyframes: [kf(0, [0, 1.6, 8], [0, 1, 0]), kf(0.5, [0, 1.6, 8], [0, 1, 0])], duration: 0.5 }); person(short);
  const b = by(run(short), 'shot_length'); assert.equal(b.ok, false); assert.equal(b.severity, 'warn'); assert.match(b.message, /only 0\.5 s/);
  assert.equal(by(run(world({ keyframes: [kf(0, [0, 1.6, 8], [0, 1, 0]), kf(5, [0, 1.6, 8], [0, 1, 0])], duration: 5 }), { engine: 'alibaba-wan21-vace-plus' }), 'shot_length').ok, true);   // exactly the limit passes
});

test('(e) lens: very wide and very long both warn; normal passes', () => {
  const k = (f) => [kf(0, [0, 1.6, 8], [0, 1, 0], f), kf(4, [0, 1.6, 8], [0, 1, 0], f)];
  assert.equal(by(run(world({ keyframes: k(8), focalLength: 8 })), 'lens_range').ok, false);
  assert.match(by(run(world({ keyframes: k(8), focalLength: 8 })), 'lens_range').message, /very wide/);
  const t = by(run(world({ keyframes: k(300), focalLength: 300 })), 'lens_range'); assert.equal(t.ok, false); assert.match(t.message, /very long/); assert.equal(t.severity, 'warn');
  assert.equal(by(run(world({ keyframes: k(35) })), 'lens_range').ok, true);
});

test('(f) cut jump: flipping to the opposite side of the same place warns; the same side passes', () => {
  const cams = (second) => [
    { op: 'add_camera', id: 'cam-a', name: 'Camera A', keyframes: [kf(0, [0, 1.6, 10], [0, 1, 0]), kf(2, [0, 1.6, 10], [0, 1, 0])] },
    { op: 'add_camera', id: 'cam-b', name: 'Camera B', keyframes: [kf(2, second, [0, 1, 0]), kf(4, second, [0, 1, 0])] },
    { op: 'set_cut_list', cuts: [{ camera: 'cam-a', start: 0, end: 2 }, { camera: 'cam-b', start: 2, end: 4 }], duration: 4, fps: 24 }];
  const flip = world({ cams: cams([0, 1.6, -10]) });
  const f = by(run(flip, { cameraId: 'cam-b' }), 'cut_jump'); assert.equal(f.ok, false); assert.equal(f.severity, 'warn'); assert.match(f.message, /around by about 180 degrees/);
  assert.equal(by(run(flip, { cameraId: 'cam-a' }), 'cut_jump').ok, false);      // checked from either side of the cut
  assert.equal(by(run(world({ cams: cams([6, 1.6, 8]) }), { cameraId: 'cam-b' }), 'cut_jump').ok, true);
  const far = world({ cams: cams([0, 1.6, -10]).map((o) => (o.id === 'cam-b' ? { ...o, keyframes: o.keyframes.map((k) => ({ ...k, target: [100, 1, 0] })) } : o)) });
  assert.equal(by(run(far, { cameraId: 'cam-b' }), 'cut_jump').ok, true);       // looks at a different place: not a flip
});

test('(g) fast camera moves warn; a slow move passes; the limit is the stated one', () => {
  const fast = by(run(world({ keyframes: [kf(0, [-50, 1.6, 8], [0, 1, 0]), kf(4, [50, 1.6, 8], [0, 1, 0])] })), 'camera_speed');   // 25 m/s
  assert.equal(fast.ok, false); assert.equal(fast.severity, 'warn'); assert.match(fast.message, /up to 25 m\/s, faster than 15 m\/s/);
  assert.equal(by(run(world({ keyframes: [kf(0, [-20, 1.6, 8], [0, 1, 0]), kf(4, [20, 1.6, 8], [0, 1, 0])] })), 'camera_speed').ok, true);   // 10 m/s
  assert.equal(LIMITS.maxCameraSpeed, 15);
});

test('blockers and summary count only the failed results by severity; bad input is a block, not a crash', () => {
  const r = [{ ok: false, severity: 'block', rule: 'a', message: 'x' }, { ok: false, severity: 'warn', rule: 'b', message: 'y' }, { ok: true, severity: 'block', rule: 'c', message: 'z' }];
  assert.equal(blockers(r).length, 1); assert.equal(summariseChecks(r), '1 problem to fix before sending, 1 warning.');
  const bad = runShotChecks({ world: createWorld('T'), shot: { cameraId: 'nope', start: 0, end: 1 } });
  assert.equal(bad.length, 1); assert.equal(bad[0].ok, false); assert.equal(bad[0].severity, 'block');
  assert.equal(runShotChecks({})[0].severity, 'block');
});

// ---- later fixes 1: hidden kinds and furniture ----
import { SOLID_KINDS, PASSABLE_KINDS } from '../src/shotchecks.mjs';
import { EXTRA_KIND_NAMES, MORE_KIND_NAMES } from '../src/kinds.mjs';
import { FURNITURE_KINDS } from '../src/interiors.mjs';
test('every hidden kind and furniture kind is decided: solid or passable, never both, never neither', () => {
  for (const k of [...EXTRA_KIND_NAMES, ...MORE_KIND_NAMES, ...FURNITURE_KINDS]) assert.ok(SOLID_KINDS.includes(k) !== PASSABLE_KINDS.includes(k), k);
  assert.deepEqual([...PASSABLE_KINDS].sort(), ['barrier_fence', 'bus_stop', 'gazebo', 'scaffolding', 'swing_set', 'tent_marquee', 'tram_stop', 'truss']);
  assert.ok(SOLID_KINDS.includes('traffic_light') && SOLID_KINDS.includes('bed'));
});
test('(a) a camera inside a hidden kind or a piece of furniture is blocked; passable kinds are not solids', () => {
  for (const kind of SOLID_KINDS.filter((k) => EXTRA_KIND_NAMES.includes(k) || MORE_KIND_NAMES.includes(k) || FURNITURE_KINDS.includes(k))) {
    const item = { id: `${kind}-1`, kind, label: 'hand_made', position: [0, 0, 0], params: {} };
    const sol = solidsOf(world({ keyframes: [kf(0, [0, 1, 5], [0, 1, 0])], build: [item] }).getWorld()).find((b) => b.id === item.id);
    assert.ok(sol, `${kind} is a solid`);
    const [xs, zs] = [sol.ring.map((p) => p[0]), sol.ring.map((p) => p[1])];
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2, cy = (sol.y0 + sol.y1) / 2;
    const r = run(world({ keyframes: [kf(0, [cx, cy, cz], [0, 1, 40]), kf(4, [cx, cy, cz], [0, 1, 40])], build: [item] }));
    assert.equal(by(r, 'camera_inside_solid').ok, false, kind);
  }
  for (const kind of PASSABLE_KINDS) {
    const item = { id: `${kind}-1`, kind, label: 'hand_made', position: [0, 0, 0], params: {} };
    assert.ok(!solidsOf(world({ keyframes: [kf(0, [0, 1, 5], [0, 1, 0])], build: [item] }).getWorld()).some((b) => b.id === item.id), kind);
  }
});
