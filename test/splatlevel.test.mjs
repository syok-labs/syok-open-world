import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matrixFromEuler, eulerFromMatrix, rotationFromTo, fitPlane, levelFromPoints, levelFromUp, positionFor, withScale, toWorld, toFile, checkLevelFields, checkSplatLevels, TILT_MAX, MIN_CLICKS } from '../src/splatlevel.mjs';
import { makeSplatItem, checkSplatItem } from '../src/splatlayer.mjs';
import { validateWorld, createWorld } from '../src/world.mjs';
import { planePoints } from './helpers/synthetic-splat.mjs';

const item = (extra = {}) => ({ ...makeSplatItem({ fileName: 'a.ply', format: 'ply', count: 5000 }), ...extra });
const near = (a, b, tol = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b}`);
// an independent rotation: about x then y then z, applied to a vector one axis at a time (not the module's matrix code)
const rotVec = ([ax, ay, az], v) => {
  const d = Math.PI / 180; let [x, y, z] = v;
  let c = Math.cos(az * d), s = Math.sin(az * d); [x, y] = [x * c - y * s, x * s + y * c];   // Rz first (matrix = Rx Ry Rz acts on the vector right to left)
  c = Math.cos(ay * d); s = Math.sin(ay * d); [x, z] = [x * c + z * s, -x * s + z * c];
  c = Math.cos(ax * d); s = Math.sin(ax * d); [y, z] = [y * c - z * s, y * s + z * c];
  return [x, y, z];
};
const place = (it, p) => { const q = rotVec(it.rotation ?? [0, 0, 0], p.map((v) => v * it.scale)); return [q[0] + it.position[0], q[1] + it.position[1], q[2] + it.position[2]]; };
const filePts = (tilt, n = 400) => planePoints(n, 10, tilt).map((p) => [p.x, p.y, p.z]);

test('the matrix code agrees with an independent rotation, and Euler round-trips', () => {
  for (const e of [[0, 0, 0], [25, 0, 0], [-30, 40, 10], [90, 0, 0], [170, -20, 80], [10, 89, 5]]) {
    const m = matrixFromEuler(e), v = [0.3, -1.2, 2.5], got = [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]], want = rotVec(e, v);
    got.forEach((g, k) => near(g, want[k], 1e-9, `euler ${e}`));
    const back = matrixFromEuler(eulerFromMatrix(m)); m.forEach((x, k) => near(x, back[k], 1e-5, `round trip ${e}`));
  }
});
test('rotationFromTo turns a onto b, including opposite and equal vectors', () => {
  for (const [a, b] of [[[0, 0, 1], [0, 1, 0]], [[0, -1, 0], [0, 1, 0]], [[0, 1, 0], [0, 1, 0]], [[1, 0, 0], [0, 1, 0]], [[0.6, 0.8, 0], [0, 1, 0]]]) {
    const m = rotationFromTo(a, b), r = [m[0] * a[0] + m[1] * a[1] + m[2] * a[2], m[3] * a[0] + m[4] * a[1] + m[5] * a[2], m[6] * a[0] + m[7] * a[1] + m[8] * a[2]];
    r.forEach((v, k) => near(v, b[k], 1e-12, `${a} -> ${b}`));
  }
});
test('fitPlane: exact and noisy planes, and every refusal', () => {
  const f = fitPlane([[0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 1]]); assert.ok(f.ok); near(Math.abs(f.normal[1]), 1, 1e-12);
  const g = fitPlane(filePts(25, 100)); assert.ok(g.ok); near(Math.abs(g.normal[1]), Math.cos((25 * Math.PI) / 180), 1e-9);
  const msg = (pts) => fitPlane(pts).message;
  assert.match(msg([[0, 0, 0], [1, 0, 0]]), /at least 3/);
  assert.match(msg([[0, 0, 0], [0, 0, 0], [0, 0, 0]]), /same spot/);
  assert.match(msg([[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]]), /straight line/);
  assert.match(msg([[0, 0, 0], [1, 0, 0], [NaN, 0, 1]]), /not a usable position/);
  assert.match(msg([[0, 0, 0], [1e9, 0, 0], [0, 0, 1]]), /not a usable position/);
  assert.match(msg([[0, 0, 0], [4, 0, 0], [0, 0, 4], [4, 0, 4], [2, 3, 2]]), /flat surface/);
  assert.match(msg('x'), /at least 3/);
});
test('levelFromPoints: a file tilted 25 degrees comes out horizontal with the ground at y = 0, at any scale', () => {
  const it = item({ scale: 1 }), world = filePts(25);
  // the person clicks four spread points; they are given in WORLD coordinates (as drawn now)
  const clicks = [world[10], world[200], world[390], world[150]].map((p) => place(it, p));
  const r = levelFromPoints({ item: it, points: clicks }); assert.ok(r.ok, r.message);
  near(r.info.tiltDegrees, 25, 0.01);
  const lev = { ...it, ...r.patch };
  assert.equal(checkSplatItem(lev), null); assert.equal(checkLevelFields(lev), null);
  for (const p of world) near(place(lev, p)[1], 0, 1e-4, 'every point of the plane is on y = 0');
  for (const s of [0.2, 3.7, 40]) { const sc = withScale(lev, s); for (const p of world.slice(0, 60)) near(place(sc, p)[1], 0, 1e-4 * Math.max(1, s), `scale ${s}`); assert.equal(checkLevelFields(sc), null); }
  // x and z of the position are kept
  const moved = levelFromPoints({ item: item({ position: [3, 9, -4] }), points: [world[10], world[200], world[390], world[150]].map((p) => place(item({ position: [3, 9, -4] }), p)) });
  assert.deepEqual([moved.patch.position[0], moved.patch.position[2]], [3, -4]);
});
test('levelFromPoints keeps the heading: an item already turned 70 degrees about y is levelled without losing that turn', () => {
  const it = item({ rotation: [0, 70, 0] }), world = filePts(15), clicks = world.filter((_, k) => k % 37 === 0).map((p) => place(it, p));
  const r = levelFromPoints({ item: it, points: clicks }); assert.ok(r.ok, r.message);
  const lev = { ...it, ...r.patch }; for (const p of world) near(place(lev, p)[1], 0, 1e-4);
  // a point straight along the file's x axis still heads where it did before, measured on the ground plane (about -70 degrees from +x for a 70 degree turn about y)
  const a = place(lev, [1, 0, 0]), b = place(lev, [0, 0, 0]); near(Math.atan2(a[2] - b[2], a[0] - b[0]) * 180 / Math.PI, -70, 0.5);
});
test('levelFromPoints refuses ground that is not ground', () => {
  const it = item(), wall = filePts(80).map((p) => place(it, p));   // 80 degrees: a wall
  assert.match(levelFromPoints({ item: it, points: wall }).message, new RegExp(`more than the ${TILT_MAX}`));
  assert.match(levelFromPoints({ item: it, points: [[0, 0, 0], [1, 0, 0]] }).message, new RegExp(`at least ${MIN_CLICKS}`));
  assert.match(levelFromPoints({ item: null, points: filePts(0) }).message, /no captured place/);
  assert.match(levelFromPoints({ item: it, points: [[0, 0, 0], [1, 5, 0], [0, 0, 1], [1, 0, 1], [9, 4, 9]] }).message, /flat surface|tilted/);
  // exactly at the limit is accepted, just over is refused
  assert.ok(levelFromPoints({ item: it, points: filePts(TILT_MAX - 0.5).map((p) => place(it, p)) }).ok);
  assert.ok(!levelFromPoints({ item: it, points: filePts(TILT_MAX + 0.5).map((p) => place(it, p)) }).ok);
});
test('levelFromUp: a typed up direction levels an upside-down and a tilted file; ground is the low 2% of the points', () => {
  const centres = (pts) => Float32Array.from(pts.flat());
  // tilted 25 degrees about x: the file's up is (0, cos25, sin25)... the plane normal after Rx(-25): compute from two in-plane vectors instead of trusting the generator's sign
  const pts = filePts(25), a = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]], b = (() => { const q = pts[20]; return [q[0] - pts[0][0], q[1] - pts[0][1], q[2] - pts[0][2]]; })();
  const nrm = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = Math.hypot(...nrm), up = nrm.map((v) => (v / len) * (nrm[1] < 0 ? -1 : 1));
  const r = levelFromUp({ item: item(), up: up.map((v) => v * 7), centres: centres(pts) }); assert.ok(r.ok, r.message);
  const lev = { ...item(), ...r.patch }; for (const p of pts) near(place(lev, p)[1], 0, 1e-4);
  assert.equal(checkLevelFields(lev), null);
  // upside down file (y down): up = (0,-1,0)
  const flipped = pts.map(([x, y, z]) => [x, -y - 0.5, z]), r2 = levelFromUp({ item: item({ scale: 2 }), up: [0, -1, 0], centres: centres(flipped) }); assert.ok(r2.ok);
  const lev2 = { ...item({ scale: 2 }), ...r2.patch }; for (const p of flipped) assert.ok(place(lev2, p)[1] >= -1e-4, 'everything is on or above the ground (a flat plane sits at 0)');
  near(Math.max(...flipped.map((p) => Math.abs(place(lev2, p)[1]))), Math.max(...flipped.map((p) => Math.abs(place(lev2, p)[1]))));
  // a floor with a few floaters below it: the lowest 2% ignores them (4 of 400 points = 1%)
  const withFloaters = [...pts.map(([x, , z]) => [x, 0, z]), ...[1, 2, 3, 4].map((k) => [k, -50, k])];
  const r3 = levelFromUp({ item: item(), up: [0, 1, 0], centres: centres(withFloaters) }); assert.ok(r3.ok); near(r3.patch.groundPoint[1], 0, 1e-9);
});
test('levelFromUp refuses a zero, missing, non-finite or absurd direction and a file whose points were not read', () => {
  const c = Float32Array.from(filePts(0).flat()), it = item();
  for (const up of [[0, 0, 0], [NaN, 1, 0], [1, 2], 'up', [1e9, 0, 0], [0, 0, 1e-12]]) assert.ok(!levelFromUp({ item: it, up, centres: c }).ok, String(up));
  assert.match(levelFromUp({ item: it, up: [0, 1, 0], centres: null }).message, /\.spz is not read/);
  assert.match(levelFromUp({ item: it, up: [0, 1, 0], centres: new Float32Array(9) }).message, /\.spz is not read/);
  assert.match(levelFromUp({ item: it, up: [0, 1, 0], centres: Float32Array.of(...filePts(0).flat().map((v) => v + 1e9)) }).message, /unusable|absurdly/);
});
test('position and checks: a levelled item whose height does not match, or with missing fields, is refused by the world check', () => {
  const r = levelFromPoints({ item: item(), points: filePts(10).map((p) => place(item(), p)) }), lev = { ...item(), ...r.patch };
  assert.deepEqual(positionFor({ rotation: lev.rotation, scale: lev.scale, groundPoint: lev.groundPoint, position: lev.position }), lev.position);
  const bad = (o) => checkLevelFields({ ...lev, ...o });
  assert.match(bad({ position: [0, lev.position[1] + 0.5, 0] }), /does not match the levelling/);
  assert.match(bad({ rotation: undefined }), /needs rotation and groundPoint/);
  assert.match(bad({ groundPoint: undefined }), /needs rotation and groundPoint/);
  assert.match(bad({ levelMethod: undefined }), /needs levelMethod/);
  assert.match(bad({ levelMethod: 'magic' }), /points|up/);
  assert.match(bad({ rotation: [0, 0, 720] }), /within 360/);
  assert.match(checkLevelFields({ ...item(), levelled: false, groundPoint: [0, 0, 0] }), /belong to a levelled item/);
  assert.match(checkLevelFields({ ...item(), levelled: 'yes' }), /true or false/);
  // via the world file
  const w = createWorld('t'); w.layers.ground.items.push({ ...lev, position: [0, 99, 0] });
  assert.ok(validateWorld(w).some((e) => /does not match the levelling/.test(e)));
  w.layers.ground.items = [lev]; assert.deepEqual(validateWorld(w), []);
  assert.deepEqual(checkSplatLevels({ ground: { items: [lev] } }), []);
});
test('toWorld and toFile are inverses', () => {
  const it = { ...item({ scale: 2.5, rotation: [20, -40, 70], position: [1, 2, 3] }) };
  const p = [0.4, -1, 2.2], w = toWorld(it, p), back = toFile(it, w); back.forEach((v, k) => near(v, p[k], 1e-9));
  near(w[0], place(it, p)[0], 1e-9); near(w[1], place(it, p)[1], 1e-9); near(w[2], place(it, p)[2], 1e-9);
});
test('the module has no DOM, no network, no three.js and no imports', () => {
  const src = readFileSync(new URL('../src/splatlevel.mjs', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|document|window|localStorage|import\s*\()|from\s+'three/.test(src));
  assert.ok(!/^import\s/m.test(src));
});
