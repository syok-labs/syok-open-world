// "Walk the camera down a street": joining the pieces of one name, building the camera, every refusal, and the typed sentence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { joinPieces, lineLength } from '../src/streetroute.mjs';
import { streetCamera, parseStreetSentence, findStreet, withStreetWalk, previewPose, PACES, EYE_HEIGHT, MIN_CLEAR, SHORT_CLIP_SECONDS } from '../src/streetcamera.mjs';
import { createStreetCollector, MAX_STREET_PIECES } from '../src/streetsearch.mjs';
import { buildFeatures, buildMap } from '../src/mapbuild.mjs';
import { makeProjection } from '../src/geo.mjs';
import { latLonToTileFloat } from '../src/elevation.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { blockers, runShotChecks } from '../src/shotchecks.mjs';
import { pickTool } from '../src/toolpick.mjs';
import { MAX_DURATION } from '../src/shoot.mjs';
import { encodeTile } from './helpers/mvt-encode.mjs';

const line = (...p) => p;
const lengths = (runs) => runs.map((r) => Math.round(r.length));

test('join: split pieces in any order and reversed become one run from west to east', () => {
  const runs = joinPieces([line([200, 0], [100, 0]), line([200.8, 0.5], [300, 0]), line([0, 0], [100, 0])]);
  assert.equal(runs.length, 1);
  assert.ok(Math.abs(runs[0].length - 300) < 2, `${runs[0].length}`);
  assert.deepEqual(runs[0].points[0], [0, 0]); assert.deepEqual(runs[0].points.at(-1), [300, 0]);
});
test('join: exact, reversed and partly overlapping copies from two tiles count once', () => {
  const a = line([0, 0], [100, 0]);
  assert.deepEqual(lengths(joinPieces([a, a, [...a].reverse(), line([20, 0.4], [60, 0.4])])), [100]);
  const over = joinPieces([line([0, 0], [100, 0]), line([80, 0], [150, 0])]);
  assert.equal(over.length, 1); assert.ok(Math.abs(over[0].length - 150) < 2, `${over[0].length}`);
});
test('join: two pieces that only cross are never joined, and a split crossing goes straight through', () => {
  assert.deepEqual(lengths(joinPieces([line([-50, 0], [50, 0]), line([0, -40], [0, 40])])), [100, 80]);
  const split = joinPieces([line([-50, 0], [0, 0]), line([0, -40], [0, 0]), line([0, 0], [50, 0]), line([0, 0], [0, 40])]);
  assert.deepEqual(lengths(split), [100, 80]);
});
test('join: a gap keeps the pieces apart, longest first; parallel carriageways are not walked there and back', () => {
  assert.deepEqual(lengths(joinPieces([line([0, 0], [40, 0]), line([50, 0], [150, 0])])), [100, 40]);
  assert.deepEqual(lengths(joinPieces([line([0, 0], [100, 0]), line([100, 0], [100.2, 2], [0, 12])])).length, 2);
});
test('join: a loop is walked once, and unusable pieces are ignored', () => {
  const runs = joinPieces([line([0, 0], [50, 0]), line([50, 0], [50, 50]), line([50, 50], [0, 50]), line([0, 50], [0, 0])]);
  assert.deepEqual(lengths(runs), [200]);
  assert.deepEqual(joinPieces([[[1, 1]], null, [[0, NaN], [0, 0]]]), []);
  assert.deepEqual(joinPieces(undefined), []);
});
test('the street collector keeps the pieces, bounded, and leaves tunnels out of them', () => {
  const c = createStreetCollector();
  for (let i = 0; i < MAX_STREET_PIECES + 5; i++) c.add(['Long'], 'minor', [[i, 0], [i + 1.004, 0]]);
  c.add(['Under'], 'minor', [[0, 0], [9, 0]], { keep: false });
  const [long, under] = c.list();
  assert.equal(long.pieces.length, MAX_STREET_PIECES); assert.deepEqual(long.pieces[0], [[0, 0], [1, 0]]);
  assert.deepEqual(under.pieces, []);
});

const street = (...pieces) => ({ name: 'Test Road', pieces });
const house = (id, x0, z0, x1, z1) => ({ id, kind: 'extrusion', label: 'hand_made', position: [(x0 + x1) / 2, 0, (z0 + z1) / 2], ring: [[(x0 - x1) / 2, (z0 - z1) / 2], [(x1 - x0) / 2, (z0 - z1) / 2], [(x1 - x0) / 2, (z1 - z0) / 2], [(x0 - x1) / 2, (z1 - z0) / 2]], y0: 0, y1: 8 });
const worldWith = (...houses) => { const w = createWorld(); w.layers.build.items.push(...houses); assert.deepEqual(validateWorld(w), []); return w; };
const cameraOf = (r) => r.ops[0];

test('camera: even keyframes along the street, eye height, looking ahead, at walking pace, one camera and one cut', () => {
  const r = streetCamera(createWorld(), street(line([0, 0], [100, 0])));
  assert.ok(r.ok, r.message);
  const k = cameraOf(r).keyframes;
  assert.ok(k.every((x) => x.position[1] === EYE_HEIGHT && x.target[0] > x.position[0] && Math.abs(x.target[2]) < 1e-9));
  const gaps = k.slice(1).map((x, i) => x.position[0] - k[i].position[0]);
  assert.ok(Math.max(...gaps) - Math.min(...gaps) < 0.01);
  assert.ok(Math.abs(r.end - 100 / PACES.walk) < 0.01);
  assert.deepEqual(r.ops[1], { op: 'set_cut_list', cuts: [{ camera: 'cam-street-1', start: 0, end: r.end }], duration: r.end, fps: 24 });
  assert.match(r.message, /a walk of 100 m towards the east, 71 s/);
  assert.match(r.message, new RegExp(`up to ${SHORT_CLIP_SECONDS} s`));
});
test('camera: the other way, a drive, and the two sides', () => {
  const s = street(line([0, 0], [100, 0]));
  const back = streetCamera(createWorld(), s, { direction: 'other', pace: 'drive' });
  assert.equal(cameraOf(back).keyframes[0].position[0], 100); assert.ok(Math.abs(back.end - 100 / PACES.drive) < 0.01);
  assert.ok(!/Make it real/.test(back.message));
  const right = cameraOf(streetCamera(createWorld(), s, { look: 'right' })).keyframes[3], left = cameraOf(streetCamera(createWorld(), s, { look: 'left' })).keyframes[3];
  assert.ok(right.target[2] > 5 && left.target[2] < -5, 'walking east, the right hand side is south (+z)');
  assert.equal(right.target[0], right.position[0]);
});
test('camera: it stands on the loaded ground', () => {
  const w = applyOperations(createWorld(), [{ op: 'terrain_create', size: 33, cell: 4, amplitude: 0 }]);
  const t = w.layers.ground.items.find((i) => i.kind === 'heightgrid');
  t.position = [-64, 7, -64];
  const r = streetCamera(w, street(line([-20, 0], [20, 0])));
  assert.ok(r.ok && cameraOf(r).keyframes.every((k) => Math.abs(k.position[1] - 7 - EYE_HEIGHT) < 1e-6), r.message);
});
test('camera: the cut goes after the cuts already there, in one Undo step, and passes the geometry checks', () => {
  const first = streetCamera(createWorld(), street(line([0, 0], [30, 0])), { pace: 'drive' });
  const store = createStore(applyOperations(createWorld(), first.ops));
  const before = store.getWorld();
  const r = streetCamera(before, street(line([0, 0], [100, 0])));
  store.apply(r.ops);
  assert.equal(r.cameraId, 'cam-street-2'); assert.equal(r.start, first.end);
  assert.equal(store.getWorld().layers.shoot.cuts.length, 2);
  assert.deepEqual(blockers(runShotChecks({ world: store.getWorld(), shot: { cameraId: r.cameraId, start: r.start, end: r.end } })), []);
  assert.deepEqual(previewPose(store.getWorld(), r.cameraId, r.start).position, [0, EYE_HEIGHT, 0]);
  store.undo(); assert.deepEqual(store.getWorld(), before);
  assert.equal(previewPose(store.getWorld(), r.cameraId, r.start), null);
});
test('camera: separate parts use the longest and say so', () => {
  const r = streetCamera(createWorld(), street(line([0, 0], [20, 0]), line([40, 0], [140, 0])));
  assert.match(r.message, /in 2 separate parts here, so the longest one \(100 m\)/);
  assert.equal(cameraOf(r).keyframes[0].position[0], 40);
});
test('camera: a house on the middle of the road moves it to the side; a wall across shortens it', () => {
  const side = streetCamera(worldWith(house('kiosk', 40, -0.5, 50, 0.5)), street(line([0, 0], [100, 0])));
  assert.ok(side.ok && side.shift !== 0, side.message); assert.match(side.message, /to stay clear/);
  const cut = streetCamera(worldWith(house('wall', 70, -8, 75, 8)), street(line([0, 0], [100, 0])));
  assert.ok(cut.ok, cut.message); assert.match(cut.message, /Only \d+ m of its 100 m/);
  assert.ok(cameraOf(cut).keyframes.every((k) => k.position[0] < 70));
});
test('camera: every refusal says why and gives nothing to apply', () => {
  const s = street(line([0, 0], [100, 0]));
  const full = () => { const w = applyOperations(createWorld(), streetCamera(createWorld(), s).ops); w.layers.shoot.duration = MAX_DURATION; w.layers.shoot.cuts[0].end = MAX_DURATION; return w; };
  const broken = () => { const w = applyOperations(createWorld(), streetCamera(createWorld(), s).ops); w.layers.shoot.duration += 5; return w; };
  const cases = [
    [createWorld(), s, { direction: 'up' }, /Choose a direction/],
    [createWorld(), s, { pace: 'fly' }, /Choose a direction/],
    [createWorld(), s, { look: 'behind' }, /Choose a direction/],
    [createWorld(), street(), {}, /no line to follow/],
    [createWorld(), street(line([0, 0], [3, 0])), {}, /only 3 m long/],
    [full(), s, {}, /already 600 s long/],
    [broken(), s, {}, /does not add up/],
    [worldWith(house('block', -20, -10, 130, 10)), s, {}, /"block" is in the way/],
    [worldWith(house('a', 8, -8, 12, 8), house('b', 20, -8, 24, 8), house('c', 32, -8, 36, 8), house('d', 44, -8, 48, 8), house('e', 56, -8, 60, 8), house('f', 68, -8, 72, 8), house('g', 80, -8, 84, 8), house('h', 92, -8, 96, 8)), s, {}, /is in the way/],
  ];
  for (const [w, st, choices, why] of cases) {
    const copy = structuredClone(w), r = streetCamera(w, st, choices);
    assert.equal(r.ok, false, String(why)); assert.match(r.message, why); assert.match(r.message, /Nothing was changed\.$/);
    assert.equal(r.ops, undefined); assert.deepEqual(w, copy);
  }
  assert.ok(MIN_CLEAR > 0);
});
test('camera: a clip with little room takes only the first part and says so', () => {
  const w = applyOperations(createWorld(), streetCamera(createWorld(), street(line([0, 0], [30, 0]))).ops);
  w.layers.shoot.duration = 590; w.layers.shoot.cuts[0].end = 590;
  const r = streetCamera(w, street(line([0, 0], [100, 0])));
  assert.ok(r.ok, r.message); assert.ok(r.end <= MAX_DURATION && r.metres <= 14.1); assert.match(r.message, /only the first \d+ m are used/);
});

test('sentence: the camera words, with choices; everything else is left alone', () => {
  assert.deepEqual(parseStreetSentence('walk the camera down Jalan Pudu'), { street: 'Jalan Pudu', pace: 'walk', direction: 'this', look: 'ahead' });
  assert.deepEqual(parseStreetSentence('Please drive a camera along Jalan Pudu the other way, looking left.'), { street: 'Jalan Pudu', pace: 'drive', direction: 'other', look: 'left' });
  for (const s of ['walk around my scene', 'make her walk around the house', 'add a camera', 'walk the camera down a street', 'walk down Jalan Pudu', 'record a clip']) assert.equal(parseStreetSentence(s), null, s);
  assert.equal(pickTool('walk the camera down a street').tool.id, 'street-camera');
});
test('sentence: which street is meant', () => {
  const streets = [{ name: 'Jalan Pudu', length: 200 }, { name: 'Jalan Pudu Lama', length: 90 }, { name: 'Jalan Tun Razak', length: 400 }];
  assert.equal(findStreet(streets, 'jalan pudu').street.name, 'Jalan Pudu');
  assert.equal(findStreet(streets, 'the razak').street.name, 'Jalan Tun Razak');
  assert.deepEqual(findStreet(streets, 'jalan').choices, ['Jalan Tun Razak', 'Jalan Pudu', 'Jalan Pudu Lama']);
  assert.deepEqual(findStreet(streets, 'baker street'), {});
});
test('sentence: the wrapper takes it before the other word handlers and passes everything else on', async () => {
  const sent = [], walked = [];
  const ctl = withStreetWalk({ voiceSupported: false, state: () => ({ phase: 'idle', message: '' }), subscribe: () => () => {}, listen: () => {}, handles: () => false, submit: (s) => { sent.push(s); return Promise.resolve({ ok: true }); } },
    { walk: (p) => { walked.push(p.street); return { ok: true, message: 'made' }; } });
  const seen = []; ctl.subscribe((st) => seen.push(st));
  assert.equal(ctl.handles('walk the camera down Jalan Pudu'), true);
  await ctl.submit('walk the camera down Jalan Pudu'); await ctl.submit('add a house');
  assert.deepEqual(walked, ['Jalan Pudu']); assert.deepEqual(sent, ['add a house']);
  assert.equal(seen[0].phase, 'done'); assert.equal(seen[0].message, 'made');
});

test('recorded Kuala Lumpur tiles with names added: cut, repeated and reversed pieces become one street with a clear camera', () => {
  const read = (f) => new Uint8Array(readFileSync(new URL('./fixtures/map/' + f, import.meta.url)));
  const proj = makeProjection(3.139, 101.6869);
  const px = (east, north) => { const ll = proj.toLatLon(east, north), f = latLonToTileFloat(ll.lat, ll.lon, 14); return [Math.round((f.x - 12819) * 4096), Math.round((f.y - 8048) * 4096)]; };
  // one straight line at 200 m north, in three pieces, the middle one given twice and the last one backwards
  const names = encodeTile({ layers: [{ name: 'transportation_name', features: [[-150, -50], [-50, 50], [150, 50], [-50, 50]].map(([a, b]) => ({ type: 'line', props: { name: 'Jalan Uji', class: 'minor' }, geometry: [[px(a, 200), px(b, 200)]] })) }] });
  const KL = { lat: 3.139, lon: 101.6869, sideMetres: 500 };
  const tiles = [{ z: 14, x: 12819, y: 8048, bytes: new Uint8Array([...read('v14-12819-8048.mvt'), ...names]) }, { z: 14, x: 12819, y: 8049, bytes: read('v14-12819-8049.mvt') }];
  const f = buildFeatures(tiles, KL), s = f.streets.find((x) => x.name === 'Jalan Uji'), runs = joinPieces(s.pieces);
  assert.equal(runs.length, 1); assert.ok(Math.abs(runs[0].length - 300) < 3, `${runs[0].length}`);
  const world = applyOperations(createWorld(), [buildMap({ ...KL, vectorTiles: tiles }).op], { internal: true });
  const r = streetCamera(world, s);   // the recorded buildings stand in it here and there: the camera is moved or shortened, never left inside one
  assert.ok(r.ok, r.message);
  assert.deepEqual(blockers(runShotChecks({ world: applyOperations(world, r.ops), shot: { cameraId: r.cameraId, start: r.start, end: r.end } })), []);
});
