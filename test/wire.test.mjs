// Wiring tests: shoot + cast layers in validateWorld, map credits, the seven cast/camera ops, undo, GLB credits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, validateWorld, saveWorld, loadWorld } from '../src/world.mjs';
import { applyOperations, checkOperation, OP_NAMES, OP_SHAPES } from '../src/ops.mjs';
import { createStore } from '../src/editor/store.mjs';
import { createCamera } from '../src/shoot.mjs';
import { worldToGlb } from '../src/glb.mjs';
import { osmCreditLine } from '../src/geo.mjs';
import { COMPACT_SHAPES, buildPrompt } from '../src/words.mjs';
import { buildTemplate } from '../src/templates.mjs';
import { readFileSync } from 'node:fs';

const CAM = { op: 'add_camera', id: 'cam-a', focalLength: 50, aperture: 'f/1.8' };
const KF = (t, p = [0, 2, 10]) => ({ op: 'add_keyframe', camera: 'cam-a', t, position: p, target: [0, 1, 0] });
const shotWorld = () => applyOperations(createWorld('s'), [CAM, KF(0), KF(6, [5, 2, 6]), { op: 'set_cut_list', cuts: [{ camera: 'cam-a', start: 0, end: 6 }] }]);

test('worlds without cast/shoot parts, and every bundled template, still validate', () => {
  assert.deepEqual(validateWorld(createWorld('plain')), []);
  for (const n of ['village', 'castle_ground']) { try { assert.deepEqual(validateWorld(buildTemplate(n)), [], n); } catch (e) { if (!/unknown template/i.test(e.message)) throw e; } }
});

test('validateWorld: cast members are checked with validateCastMember; legacy kinds are left alone', () => {
  const w = createWorld('c');
  w.layers.cast.items.push({ id: 'old', kind: 'hero', label: 'hand_made', position: [0, 0, 0] });
  assert.deepEqual(validateWorld(w), []);
  w.layers.cast.items.push({ id: 'p', kind: 'person', label: 'hand_made', position: [1, 0, 1], heading: 400, scale: 1 });
  assert.ok(validateWorld(w).some((e) => e.includes('cast item "p"') && e.includes('heading')));
  w.layers.cast.items[1] = { id: 'p', kind: 'person', label: 'hand_made', position: [1, 0, 1], heading: 90, scale: 1 };
  assert.deepEqual(validateWorld(w), []);
  w.layers.cast.items[1] = { id: 'c', kind: 'crowd', label: 'hand_made', position: [1, 0, 1], heading: 0, scale: 1, count: 61 };
  assert.ok(validateWorld(w).some((e) => e.includes('crowd count')));
});

test('validateWorld: shoot layer cameras, cut list, duration and fps are checked', () => {
  const w = shotWorld();
  assert.deepEqual(validateWorld(w), []);
  const bad = (f) => { const x = structuredClone(w); f(x.layers.shoot); return validateWorld(x); };
  assert.ok(bad((s) => { s.items[0].focalLength = 1; }).some((e) => e.includes('focalLength')));
  assert.ok(bad((s) => { s.items[0].hfov += 1; }).some((e) => e.includes('hfov')));
  assert.ok(bad((s) => { s.cuts[0].camera = 'nope'; }).some((e) => e.includes('unknown camera')));
  assert.ok(bad((s) => { s.duration = 8; }).some((e) => e.includes('before the clip ends')));
  assert.ok(bad((s) => { s.fps = 0; }).some((e) => e.includes('fps')));
  assert.ok(bad((s) => { s.duration = -1; }).some((e) => e.includes('duration')));
  assert.ok(bad((s) => { s.cuts = 'x'; }).some((e) => e.includes('cuts must be an array')));
  assert.ok(bad((s) => { s.items[0].keyframes = []; }).some((e) => e.includes('no keyframes')));
  assert.equal(saveWorld(loadWorld(saveWorld(w))), saveWorld(w));
});

test('validateWorld: a map_data layer or item without a credit line fails; with one it passes', () => {
  const w = createWorld('m');
  w.layers.build.label = 'map_data';
  assert.ok(validateWorld(w).some((e) => e.includes('"build"') && e.includes('credit')));
  assert.throws(() => saveWorld(w), /credit/);
  w.layers.build.credit = osmCreditLine();
  assert.deepEqual(validateWorld(w), []);
  const w2 = createWorld('m2'); w2.layers.cast.items.push({ id: 'x', kind: 'rock', label: 'map_data', position: [0, 0, 0] });
  assert.ok(validateWorld(w2).some((e) => e.includes('"cast"') && e.includes('credit')));
  const w3 = createWorld('m3'); w3.layers.shoot.label = 'map_data'; w3.layers.shoot.credit = '   ';
  assert.ok(validateWorld(w3).some((e) => e.includes('credit')));
  const once = createWorld('m4'); once.layers.build.label = 'map_data';
  assert.equal(validateWorld(once).filter((e) => e.includes('credit')).length, 1, 'no duplicate messages');
});

test('cast ops: add, set, remove', () => {
  let w = applyOperations(createWorld('c'), [{ op: 'add_cast', id: 'mara', kind: 'person', position: [5, 0, 3], heading: -90, name: 'Mara' }]);
  assert.deepEqual(w.layers.cast.items[0], { id: 'mara', kind: 'person', label: 'hand_made', position: [5, 0, 3], heading: 270, scale: 1, name: 'Mara' });
  w = applyOperations(w, [{ op: 'set_cast', id: 'mara', heading: 450, scale: 1.2 }]);
  assert.equal(w.layers.cast.items[0].heading, 90); assert.equal(w.layers.cast.items[0].scale, 1.2); assert.equal(w.layers.cast.items[0].name, 'Mara');
  w = applyOperations(w, [{ op: 'add_cast', id: 'crowd1', kind: 'crowd', position: [0, 0, 0], count: 12, label: 'generated' }]);
  assert.equal(w.layers.cast.items[1].count, 12); assert.equal(w.layers.cast.items[1].label, 'generated');
  w = applyOperations(w, [{ op: 'remove_cast', id: 'mara' }]);
  assert.deepEqual(w.layers.cast.items.map((i) => i.id), ['crowd1']);
});

test('cast ops: bad input is refused with a plain message and changes nothing', () => {
  const w = applyOperations(createWorld('c'), [{ op: 'add_cast', id: 'a', kind: 'person', position: [0, 0, 0] }]);
  const refused = (ops, re) => assert.throws(() => applyOperations(w, ops), re);
  refused([{ op: 'add_cast', id: 'a', kind: 'person', position: [0, 0, 0] }], /exists/);
  refused([{ op: 'add_cast', id: 'b', kind: 'dragon', position: [0, 0, 0] }], /kind must be/);
  refused([{ op: 'add_cast', id: 'b', kind: 'person' }], /position/);
  refused([{ op: 'add_cast', id: 'b', kind: 'person', position: [0, 0, 0], scale: 99 }], /scale/);
  refused([{ op: 'add_cast', id: 'b', kind: 'person', position: [0, 0, 0], count: 3 }], /count is only for crowd/);
  refused([{ op: 'add_cast', id: 'b', kind: 'crowd', position: [0, 0, 0], count: 0 }], /crowd count/);
  refused([{ op: 'add_cast', id: 'b', kind: 'person', position: [0, 0, 0], colour: 'red' }], /unknown field "colour"/);
  refused([{ op: 'add_cast', id: 'b', kind: 'person', position: [1e9, 0, 0] }], /out of range/);
  refused([{ op: 'set_cast', id: 'ghost', heading: 1 }], /no cast member "ghost"/);
  refused([{ op: 'set_cast', id: 'a' }], /at least one field/);
  refused([{ op: 'set_cast', id: 'a', kind: 'vehicle' }], /unknown field "kind"/);
  refused([{ op: 'set_cast', id: 'a', count: 4 }], /count is only for crowd/);
  refused([{ op: 'remove_cast', id: 'ghost' }], /no cast member/);
  refused([{ op: 'remove_cast' }], /remove_cast needs id/);
  assert.equal(w.layers.cast.items.length, 1);
});

test('camera ops: add, set (lens re-derived), add_keyframe, set_cut_list', () => {
  let w = applyOperations(createWorld('s'), [CAM]);
  const c = w.layers.shoot.items[0];
  assert.equal(c.kind, 'camera'); assert.equal(c.label, 'hand_made'); assert.deepEqual(c.position, [0, 0, 0]);
  assert.deepEqual({ ...c, kind: undefined, label: undefined, position: undefined }, { ...createCamera({ id: 'cam-a', focalLength: 50, aperture: 'f/1.8' }), kind: undefined, label: undefined, position: undefined });
  w = applyOperations(w, [{ op: 'set_camera', id: 'cam-a', focalLength: 85, interpolation: 'ease' }]);
  const c2 = w.layers.shoot.items[0];
  assert.equal(c2.focalLength, 85); assert.equal(c2.interpolation, 'ease'); assert.equal(c2.aperture, 'f/1.8');
  assert.ok(Math.abs(c2.hfov - createCamera({ id: 'x', focalLength: 85 }).hfov) < 1e-9, 'fov follows the lens');
  assert.equal(applyOperations(w, [{ op: 'set_camera', id: 'cam-a', focalLength: 9999 }]).layers.shoot.items[0].focalLength, 400, 'clamped like createCamera');
  w = applyOperations(w, [KF(4, [1, 2, 3]), KF(0, [9, 9, 9])]);
  assert.deepEqual(w.layers.shoot.items[0].keyframes.map((k) => k.t), [0, 4]);
  assert.deepEqual(w.layers.shoot.items[0].position, [9, 9, 9], 'item position follows the first keyframe');
  w = applyOperations(w, [{ op: 'set_cut_list', cuts: [{ camera: 'cam-a', start: 0, end: 4 }] }]);
  assert.deepEqual([w.layers.shoot.cuts, w.layers.shoot.duration], [[{ camera: 'cam-a', start: 0, end: 4 }], 4]);
  w = applyOperations(w, [{ op: 'set_cut_list', duration: 8, fps: 30, cuts: [{ camera: 'cam-a', start: 0, end: 8 }] }]);
  assert.deepEqual([w.layers.shoot.duration, w.layers.shoot.fps], [8, 30]);
  assert.deepEqual(validateWorld(w), []);
});

test('camera ops: bad input is refused and changes nothing', () => {
  const w = shotWorld();
  const refused = (ops, re) => assert.throws(() => applyOperations(w, ops), re);
  refused([CAM], /exists/);
  refused([{ op: 'add_camera', id: 'z', aperture: '2.8' }], /aperture must look like/);
  refused([{ op: 'add_camera', id: 'z', interpolation: 'cubic' }], /interpolation must be/);
  refused([{ op: 'add_camera', id: 'z', zoom: 3 }], /unknown field "zoom"/);
  refused([{ op: 'add_camera', id: 'z', keyframes: 'x' }], /keyframes must be an array/);
  refused([{ op: 'add_camera', id: 'z', keyframes: [{ t: -1, position: [0, 0, 0], target: [0, 0, 0] }] }], /t must be/);
  refused([{ op: 'set_camera', id: 'nope', focalLength: 30 }], /no camera "nope"/);
  refused([{ op: 'set_camera', id: 'cam-a' }], /at least one lens field/);
  refused([{ op: 'set_camera', id: 'cam-a', aperture: 'wide' }], /aperture/);
  refused([KF(0)], /two keyframes at t=0/);
  refused([{ op: 'add_keyframe', camera: 'cam-a', t: 700, position: [0, 0, 0], target: [0, 0, 0] }], /t must be 0\.\.600/);
  refused([{ op: 'add_keyframe', camera: 'ghost', t: 1, position: [0, 0, 0], target: [0, 0, 0] }], /no camera "ghost"/);
  refused([{ op: 'add_keyframe', camera: 'cam-a', t: 1, position: [0, 0], target: [0, 0, 0] }], /position must be \[x,y,z\]/);
  refused([{ op: 'add_keyframe', camera: 'cam-a', t: 1, target: [0, 0, 0] }], /add_keyframe needs/);
  refused([{ op: 'set_cut_list', cuts: [{ camera: 'cam-a', start: 0, end: 5 }] }], /result invalid.*before the clip ends/s);
  refused([{ op: 'set_cut_list', cuts: [{ camera: 'cam-a', start: 1, end: 6 }] }], /gap from 0 to 1/);
  refused([{ op: 'set_cut_list', cuts: [{ camera: 'ghost', start: 0, end: 6 }] }], /unknown camera "ghost"/);
  refused([{ op: 'set_cut_list', cuts: [] }], /set_cut_list needs cuts/);
  refused([{ op: 'set_cut_list', cuts: [{ camera: 'cam-a', start: 0, end: 6 }], fps: 1.5 }], /set_cut_list needs cuts/);
  refused([{ op: 'set_cut_list', cuts: [{ camera: 'cam-a', start: 0, end: 6 }], speed: 2 }], /unknown field "speed"/);
  refused([{ op: 'remove_item', layer: 'shoot', id: 'cam-a' }], /result invalid.*unknown camera/s); // a cut still points at it
  assert.equal(w.layers.shoot.items.length, 1);
});

test('a camera that is cut to must have keyframes (refused at the end of the batch)', () => {
  assert.throws(() => applyOperations(createWorld('s'), [CAM, { op: 'set_cut_list', duration: 5, cuts: [{ camera: 'cam-a', start: 0, end: 5 }] }]), /no keyframes/);
});

test('every new op is one undo step, redo restores it, and a refused batch adds none', () => {
  const store = createStore(createWorld('u'));
  const steps = [
    [{ op: 'add_cast', id: 'p', kind: 'person', position: [1, 0, 1] }],
    [{ op: 'set_cast', id: 'p', heading: 45 }],
    [CAM, KF(0), KF(6, [5, 2, 6]), { op: 'set_cut_list', cuts: [{ camera: 'cam-a', start: 0, end: 6 }] }], // four ops, one step
    [{ op: 'set_camera', id: 'cam-a', focalLength: 24 }],
    [{ op: 'remove_cast', id: 'p' }],
  ];
  const snaps = [store.getWorld()];
  for (const s of steps) { store.apply(s); snaps.push(store.getWorld()); }
  assert.equal(store.historySize().undo, steps.length);
  assert.throws(() => store.apply([{ op: 'add_cast', id: 'q', kind: 'person', position: [0, 0, 0] }, { op: 'add_cast', id: 'q', kind: 'person', position: [0, 0, 0] }]));
  assert.equal(store.historySize().undo, steps.length);
  assert.deepEqual(store.getWorld(), snaps[steps.length]);
  for (let i = steps.length - 1; i >= 0; i--) { store.undo(); assert.deepEqual(store.getWorld(), snaps[i], `undo to step ${i}`); }
  for (let i = 1; i <= steps.length; i++) { store.redo(); assert.deepEqual(store.getWorld(), snaps[i], `redo to step ${i}`); }
});

test('op tables: new ops have shapes, compact shapes and checkOperation rules', () => {
  for (const n of ['add_cast', 'remove_cast', 'set_cast', 'add_camera', 'set_camera', 'add_keyframe', 'set_cut_list']) {
    assert.ok(OP_NAMES.includes(n)); assert.ok(OP_SHAPES[n].includes(`"op":"${n}"`)); assert.ok(COMPACT_SHAPES[n].includes(`"op":"${n}"`));
  }
  assert.match(checkOperation({ op: 'add_cast' }), /add_cast needs id and kind/);
  assert.equal(checkOperation({ op: 'add_cast', id: 'a', kind: 'person' }), null);
  assert.ok(buildPrompt('x', createWorld('w'))[0].content.includes('add_keyframe'));
});

// ---- GLB credits ----
function glbJson(u8) { const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); return JSON.parse(new TextDecoder().decode(u8.subarray(20, 20 + dv.getUint32(12, true)))); }

test('GLB: credits from any layer go into asset.extras and asset.copyright; none means no extras', async () => {
  const w = createWorld('g');
  w.layers.build.items.push({ id: 'b', kind: 'box', label: 'map_data', position: [0, 1, 0] });
  w.layers.build.label = 'map_data'; w.layers.build.credit = osmCreditLine();
  w.layers.ground.label = 'captured'; w.layers.ground.credit = 'Scan by A. Person, CC BY 4.0';
  w.layers.shoot.credit = osmCreditLine(); // duplicate line is listed once
  const { glb } = worldToGlb(w);
  const j = glbJson(glb);
  assert.deepEqual(j.asset.extras, { credits: ['Scan by A. Person, CC BY 4.0', osmCreditLine()] });
  assert.equal(j.asset.copyright, `Scan by A. Person, CC BY 4.0 | ${osmCreditLine()}`);
  const none = createWorld('n'); none.layers.build.items.push({ id: 'b', kind: 'box', position: [0, 1, 0] });
  const j2 = glbJson(worldToGlb(none).glb);
  assert.equal(j2.asset.extras, undefined); assert.equal(j2.asset.copyright, undefined);
  const validator = await import('gltf-validator');
  for (const world of [w, none, (() => { const e = createWorld('e'); e.layers.cast.credit = 'Only a credit'; return e; })()]) {
    const r = await validator.validateBytes(worldToGlb(world).glb);
    assert.equal(r.issues.numErrors, 0, JSON.stringify(r.issues.messages));
    assert.equal(r.issues.numWarnings, 0, JSON.stringify(r.issues.messages));
  }
});

test('sentences fixture: six new shoot sentences, ids 43+, old ids untouched', () => {
  const s = JSON.parse(readFileSync(new URL('./fixtures/sentences.json', import.meta.url), 'utf8'));
  assert.equal(new Set(s.map((x) => x.id)).size, s.length);
  const sh = s.filter((x) => x.kind === 'shoot');
  assert.equal(sh.length, 6); assert.ok(sh.every((x) => x.id >= 43 && x.expect === 'any' && x.sentence.length > 20));
  assert.deepEqual(s.filter((x) => x.id <= 42).map((x) => x.id), Array.from({ length: 42 }, (_, i) => i + 1));
});
