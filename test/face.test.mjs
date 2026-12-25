// Human heads for cast people: settings, ops, scene, mesh (real GNM data), GLB. The mesh tests load the real model from
// site/vendor/gnm (about 32 MB) once. Limits below were fixed before running; none was changed to make a test pass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadGnmHead, makeRng } from '../site/vendor/gnm/gnm.mjs';
import { addFacePersonOps, EXPRESSIONS, GENDERS, ETHNICITIES, FACE_DEFAULTS, FACE_FIELDS, GNM_CREDIT, validateFace, makeFace, faceKey, faceParams, buildHeadMesh, headPlacement, headBoxCentre, BODY_HEIGHT, NECK_Y } from '../src/face.mjs';
import { validateCastMember, makeCastMember } from '../src/cast.mjs';
import { checkOperation, applyOperations, OP_NAMES, OP_SHAPES } from '../src/ops.mjs';
import { COMPACT_SHAPES, buildPrompt } from '../src/words.mjs';
import { createWorld, validateWorld } from '../src/world.mjs';
import { buildScene, sceneToGlbParts, sceneHasHeads } from '../src/editor/scene.mjs';
import { buildCastPlan } from '../src/editor/shoot-panel.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { memoryAdapter } from '../src/storage.mjs';
import { sceneToGlb } from '../src/glb.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, '..', 'site', 'vendor', 'gnm', 'data');
const head = await loadGnmHead({
  json: async (n) => JSON.parse(await readFile(path.join(dataDir, n), 'utf8')),
  bytes: async (n) => { const b = await readFile(path.join(dataDir, n)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); },
});
const person = (extra = {}) => ({ op: 'add_cast', id: 'p1', kind: 'person', position: [3, 0, 4], heading: 90, scale: 1, ...extra });
const withFace = (face = { gender: 'male', seed: 7, expression: 'happy' }) => applyOperations(createWorld('w'), [person(), { op: 'set_face', id: 'p1', ...face }]);

// ---------- settings ----------
test('face labels match the data file exactly', () => {
  assert.deepEqual(EXPRESSIONS, head.manifest.samplerLabels.expression);
  assert.deepEqual(GENDERS, head.manifest.samplerLabels.gender);
  assert.deepEqual(ETHNICITIES, head.manifest.samplerLabels.ethnicity);
});
test('validateFace: good settings pass, every bad field gives its own message', () => {
  assert.equal(validateFace({}), null);
  assert.equal(validateFace({ gender: 'male', ethnicity: 'asian', seed: 4294967295, expression: 'wink_left', strength: 0.5, yaw: -60, pitch: 40, skin: '#AABBCC' }), null);
  const bad = (f, re) => assert.match(validateFace(f), re);
  bad(null, /object/); bad([], /object/); bad({ hat: 1 }, /unknown face field "hat"/);
  bad({ gender: 'x' }, /gender/); bad({ ethnicity: 'x' }, /ethnicity/);
  bad({ seed: -1 }, /seed/); bad({ seed: 1.5 }, /seed/); bad({ seed: 4294967296 }, /seed/); bad({ seed: '1' }, /seed/);
  bad({ expression: 'angry' }, /expression/); bad({ strength: 1.01 }, /strength/); bad({ strength: -0.1 }, /strength/); bad({ strength: NaN }, /strength/);
  bad({ yaw: 61 }, /yaw/); bad({ yaw: NaN }, /yaw/); bad({ pitch: -41 }, /pitch/); bad({ skin: 'red' }, /skin/); bad({ skin: '#fff' }, /skin/);
});
test('makeFace fills defaults, does not change its input, and refuses bad settings', () => {
  const input = { seed: 5 }; const f = makeFace(input);
  assert.deepEqual(input, { seed: 5 }); assert.deepEqual(f, { ...FACE_DEFAULTS, seed: 5 });
  assert.throws(() => makeFace({ yaw: 100 }), /yaw/);
  assert.equal(faceKey({ seed: 5 }), faceKey({ ...FACE_DEFAULTS, seed: 5 }));
  assert.notEqual(faceKey({ seed: 5 }), faceKey({ seed: 6 }));
});

// ---------- cast item + op ----------
test('cast: only a person can have a face, and it is validated', () => {
  const base = { id: 'a', kind: 'person', position: [0, 0, 0], heading: 0, scale: 1 };
  assert.equal(validateCastMember({ ...base, face: { seed: 3 } }), null);
  assert.match(validateCastMember({ ...base, face: { yaw: 99 } }), /yaw/);
  assert.match(validateCastMember({ ...base, kind: 'vehicle', face: {} }), /only for person/);
  assert.match(validateCastMember({ ...base, kind: 'crowd', count: 2, face: {} }), /only for person/);
  assert.equal(validateWorld(withFace()).length, 0);
});
test('set_face: validation messages, merge, clear, only on an existing person, undoable by returning a new world', () => {
  assert.match(checkOperation({ op: 'set_face' }), /needs id/);
  assert.match(checkOperation({ op: 'set_face', id: 'p1' }), /at least one/);
  assert.match(checkOperation({ op: 'set_face', id: 'p1', hat: 1 }), /unknown field "hat"/);
  assert.match(checkOperation({ op: 'set_face', id: 'p1', gender: 'robot' }), /gender must be one of female, male/);
  assert.match(checkOperation({ op: 'set_face', id: 'p1', expression: 'x' }), /expression must be/);
  assert.match(checkOperation({ op: 'set_face', id: 'p1', clear: 1 }), /clear must be true/);
  assert.match(checkOperation({ op: 'set_face', id: 'p1', clear: true, seed: 1 }), /no other face field/);
  assert.equal(checkOperation({ op: 'set_face', id: 'p1', seed: 3 }), null);
  assert.equal(checkOperation({ op: 'set_face', id: 'p1', clear: true }), null);
  const w1 = withFace({ gender: 'male', seed: 7 });
  const w2 = applyOperations(w1, [{ op: 'set_face', id: 'p1', expression: 'happy', yaw: 20 }]);
  assert.deepEqual(w2.layers.cast.items[0].face, { ...FACE_DEFAULTS, gender: 'male', seed: 7, expression: 'happy', yaw: 20 }); // merged, not replaced
  assert.equal(w1.layers.cast.items[0].face.expression, 'neutral'); // input world unchanged
  const w3 = applyOperations(w2, [{ op: 'set_face', id: 'p1', clear: true }]);
  assert.equal('face' in w3.layers.cast.items[0], false);
  assert.throws(() => applyOperations(w3, [{ op: 'set_face', id: 'nobody', seed: 1 }]), /no cast member "nobody"/);
  const v = applyOperations(createWorld('w'), [person({ id: 'car', kind: 'vehicle' })]);
  assert.throws(() => applyOperations(v, [{ op: 'set_face', id: 'car', seed: 1 }]), /only a person can have a face/);
  assert.throws(() => applyOperations(w1, [{ op: 'set_face', id: 'p1', yaw: 500 }]), /yaw/);
  assert.throws(() => applyOperations(w1, [{ op: 'set_cast', id: 'p1', face: { seed: 1 } }]), /unknown field "face"/);
});
test('set_face is in every op table, and the model prompt stays inside the unchanged size limit', () => {
  assert.ok(OP_NAMES.includes('set_face') && OP_SHAPES.set_face.includes('"op":"set_face"') && COMPACT_SHAPES.set_face.includes('"op":"set_face"'));
  const sys = buildPrompt('x', createWorld('w'))[0].content;
  assert.ok(sys.includes('set_face'));
  assert.ok(sys.length < 4200, `system prompt ${sys.length} chars (cap 4200, same as test/latency.test.mjs)`);
});

test('addFacePersonOps (the page button): valid ops, fresh ids, spread positions, varied heads, applies cleanly many times', () => {
  let w = createWorld('w'); const seen = new Set(), looks = new Set();
  for (let i = 0; i < 13; i++) {
    const { id, ops } = addFacePersonOps(w);
    assert.ok(!seen.has(id)); seen.add(id);
    for (const o of ops) assert.equal(checkOperation(o), null);
    w = applyOperations(w, ops); looks.add(w.layers.cast.items.at(-1).face.gender + w.layers.cast.items.at(-1).face.ethnicity);
  }
  assert.equal(w.layers.cast.items.length, 13); assert.equal(validateWorld(w).length, 0);
  assert.equal(looks.size, 8, 'all 2 genders x 4 ethnicities appear within 8 clicks');
  assert.equal(new Set(w.layers.cast.items.map((m) => m.position.join())).size, 13, 'no two people on the same spot');
});

test('the Shoot panel plan carries the face of a person (and nothing extra for a plain person), and addFacePersonOps starts where the view looks', () => {
  const { id, ops } = addFacePersonOps(createWorld('w'), { at: [10, -20] });
  const w = applyOperations(createWorld('w'), [...ops, { op: 'add_cast', id: 'plain', kind: 'person', position: [0, 0, 0] }]);
  assert.deepEqual(w.layers.cast.items[0].position, [6, 0, -20]); // 10 - 4 for the first slot of the row
  const plan = buildCastPlan(w);
  assert.equal(plan.find((e) => e.id === id).face.seed, w.layers.cast.items[0].face.seed);
  assert.equal('face' in plan.find((e) => e.id === 'plain'), false);
  assert.throws(() => applyOperations(w, [{ op: 'set_face', id: 'plain', seed: -3 }]), /seed/);
});

// ---------- placement and scene ----------
test('headPlacement: neck base sits BODY_HEIGHT above the feet, scaled; heading turns it', () => {
  const p = headPlacement({ position: [3, 2, 4], heading: 90, scale: 2 });
  assert.deepEqual(p.position, [3, 2 + (BODY_HEIGHT - NECK_Y) * 2, 4]);
  assert.equal(p.rotationY, 90); assert.equal(p.scale, 2);
  const c = headBoxCentre({ position: [0, 0, 0], rotationY: 90, scale: 1 }); // +z offset of the face centre turns to +x
  assert.ok(c[0] > 0.02 && Math.abs(c[2]) < 1e-6);
});
// updated: a person is now a figure of simple parts (src/look.mjs), not a plain cylinder or box; the torso is still #0 and the real head still #1.
test('scene: a person with a face is a figure whose head is the real head mesh; without a face the figure has a simple head', () => {
  const s = buildScene(withFace());
  assert.deepEqual(s.meshes.slice(0, 2).map((m) => [m.key, m.type]), [['cast/p1#0', 'cylinder'], ['cast/p1#1', 'head']]);
  assert.equal(s.meshes.filter((m) => m.type === 'head').length, 1); assert.equal(new Set(s.meshes.map((m) => m.key)).size, s.meshes.length);
  const h = s.meshes[1];
  assert.equal(h.face.expression, 'happy'); assert.deepEqual(h.rotation, [0, 90, 0]); assert.ok(h.position[1] > 1.3 && h.position[1] < 1.5);
  assert.ok(sceneHasHeads(s));
  JSON.stringify(s); // JSON-safe
  const plain = buildScene(applyOperations(createWorld('w'), [person()]));
  assert.ok(plain.meshes.length > 10 && plain.meshes.every((m) => m.id === 'p1' && ['box', 'cylinder', 'cone', 'sphere'].includes(m.type))); assert.ok(!sceneHasHeads(plain));
  const sel = buildScene(withFace(), { layer: 'cast', id: 'p1' });
  assert.ok(sel.meshes.every((m) => m.colour === '#ff2d55'));
});
test('scene: a scale changes the body and the head together', () => {
  const w = applyOperations(withFace(), [{ op: 'set_cast', id: 'p1', scale: 2 }]);
  const one = buildScene(withFace()).meshes, two = buildScene(w).meshes, h = two[1];
  one.forEach((m, i) => { if (m.type !== 'head') m.size.forEach((v, a) => assert.ok(Math.abs(two[i].size[a] - 2 * v) < 1e-5)); assert.ok(Math.abs(two[i].position[1] - 2 * m.position[1]) < 1e-5); }); // updated: every part of the figure doubles
  assert.deepEqual(h.scale, [2, 2, 2]); assert.ok(Math.abs(h.position[1] - 2 * (BODY_HEIGHT - NECK_Y)) < 1e-5);
});

// ---------- the real model ----------
const pieces = buildHeadMesh(head, { gender: 'female', ethnicity: 'asian', seed: 11, expression: 'happy' }, makeRng);
const byName = (ps, n) => ps.find((p) => p.name === n);
test('mesh: four flat-coloured pieces, indices in range, normals unit length, sizes of a human head', () => {
  assert.deepEqual(pieces.map((p) => p.name), ['skin', 'eyes', 'teeth', 'tongue']);
  for (const p of pieces) {
    assert.ok(p.positions.length > 0 && p.positions.length === p.normals.length && p.indices.length % 3 === 0 && p.indices.length > 0, p.name);
    const n = p.positions.length / 3; for (const i of p.indices) assert.ok(i < n);
    assert.ok(p.positions.every(Number.isFinite) && p.normals.every(Number.isFinite));
    for (let v = 0; v < n; v += 97) assert.ok(Math.abs(Math.hypot(p.normals[v * 3], p.normals[v * 3 + 1], p.normals[v * 3 + 2]) - 1) < 1e-4, p.name);
  }
  assert.equal(byName(pieces, 'skin').indices.length / 3, 24820); assert.equal(byName(pieces, 'eyes').indices.length / 3, 3024);
  const sk = byName(pieces, 'skin').positions; let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < sk.length; i++) { lo[i % 3] = Math.min(lo[i % 3], sk[i]); hi[i % 3] = Math.max(hi[i % 3], sk[i]); }
  const [w, hgt, d] = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
  assert.ok(w > 0.12 && w < 0.35 && hgt > 0.2 && hgt < 0.5 && d > 0.15 && d < 0.4, `head box ${w.toFixed(3)} x ${hgt.toFixed(3)} x ${d.toFixed(3)} m`);
  assert.ok(lo[1] > 0 && lo[1] < 0.12 && Math.abs(lo[1] - NECK_Y) < 0.04, 'neck base near NECK_Y: ' + lo[1]);
});
test('mesh: normals point outward where the direction is known (nose tip faces +z, top of the head faces +y, ears face sideways)', () => {
  // A mean-direction test over the whole skin is not valid (ears, nostrils and the neck are concave), so check named vertices of the model.
  const v = head.evaluate(faceParams(head, {}, makeRng)), n = head.computeNormals(v);
  const at = (i) => [n[i * 3], n[i * 3 + 1], n[i * 3 + 2]];
  assert.ok(at(12296)[2] > 0.5, 'nose tip ' + at(12296));       // max-z vertex of the neutral head
  assert.ok(at(12398)[1] > 0.7, 'top of head ' + at(12398));    // max-y vertex
  assert.ok(at(5267)[0] > 0.3, 'right side of the head ' + at(5267)); // max-x vertex
});
test('mesh: same settings give the same bytes, another seed or label gives another head', () => {
  const again = buildHeadMesh(head, { gender: 'female', ethnicity: 'asian', seed: 11, expression: 'happy' }, makeRng);
  assert.deepEqual(byName(again, 'skin').positions, byName(pieces, 'skin').positions);
  const dist = (a, b) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };
  const other = (f) => dist(byName(buildHeadMesh(head, f, makeRng), 'skin').positions, byName(pieces, 'skin').positions);
  assert.ok(other({ gender: 'female', ethnicity: 'asian', seed: 12, expression: 'happy' }) > 1e-3, 'seed');
  assert.ok(other({ gender: 'male', ethnicity: 'asian', seed: 11, expression: 'happy' }) > 1e-3, 'gender');
  assert.ok(other({ gender: 'female', ethnicity: 'black', seed: 11, expression: 'happy' }) > 1e-3, 'ethnicity');
  assert.ok(other({ gender: 'female', ethnicity: 'asian', seed: 11, expression: 'surprise' }) > 1e-3, 'expression');
});
test('expression strength: 0 equals neutral, and 0.5 lies between neutral and 1', () => {
  const skin = (f) => byName(buildHeadMesh(head, { seed: 3, ...f }, makeRng), 'skin').positions;
  const neutral = skin({ expression: 'neutral' }), zero = skin({ expression: 'happy', strength: 0 }), half = skin({ expression: 'happy', strength: 0.5 }), full = skin({ expression: 'happy', strength: 1 });
  assert.deepEqual(zero, neutral);
  let dh = 0, df = 0; for (let i = 0; i < neutral.length; i++) { dh = Math.max(dh, Math.abs(half[i] - neutral[i])); df = Math.max(df, Math.abs(full[i] - neutral[i])); }
  assert.ok(df > 1e-3 && dh > 0.3 * df && dh < 0.7 * df, `half ${dh} full ${df}`);
});
test('yaw turns the nose toward +x, pitch up raises it (checked on the nose-tip vertex)', () => {
  const nose = (f) => { const v = head.evaluate(faceParams(head, f, makeRng)); return [v[12296 * 3], v[12296 * 3 + 1], v[12296 * 3 + 2]]; };
  const n0 = nose({}), ny = nose({ yaw: 30 }), np = nose({ pitch: 20 }), nm = nose({ yaw: -30 });
  assert.ok(ny[0] - n0[0] > 0.03 && nm[0] - n0[0] < -0.03, 'yaw sign');
  const nd = nose({ pitch: -20 });
  assert.ok(np[1] - n0[1] > 0.02 && n0[1] - nd[1] > 0.02, 'pitch up lifts the nose tip, pitch down lowers it'); // measured: +4.2 cm and -4.9 cm at 20 degrees
  assert.ok(Math.abs(np[2] - n0[2]) > 0.005 && Math.abs(np[0] - n0[0]) < 1e-3, 'pitch moves y/z only');
});
test('skin colour is flat and settable; other pieces keep their own colours', () => {
  const p = buildHeadMesh(head, { skin: '#112233' }, makeRng);
  assert.equal(byName(p, 'skin').colour, '#112233'); assert.equal(byName(p, 'eyes').colour, '#ece8e0');
  assert.equal(byName(pieces, 'skin').colour, '#c68e6e');
});

// ---------- GLB ----------
function glbJson(u8) { const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); return JSON.parse(new TextDecoder().decode(u8.subarray(20, 20 + dv.getUint32(12, true)))); }
test('GLB: a head exports as four meshes with the Google credit; the official validator finds no errors', async () => {
  const app = createEditorApp({ adapter: memoryAdapter() });
  app.nlStore().apply([person(), { op: 'set_face', id: 'p1', seed: 7 }]);
  const cache = new Map();
  const r = app.exportGlb({ headPieces: (f) => { const k = faceKey(f); if (!cache.has(k)) cache.set(k, buildHeadMesh(head, f, makeRng)); return cache.get(k); } });
  assert.equal(r.ok, true, r.message);
  const j = glbJson(r.bytes);
  const names = j.meshes.map((m) => m.name);
  for (const n of ['skin', 'eyes', 'teeth', 'tongue']) assert.ok(names.includes(`cast/p1#1/${n}`), n);
  assert.ok(j.asset.extras.credits.includes(GNM_CREDIT)); assert.ok(j.asset.copyright.includes('Google GNM'));
  assert.match(r.message, /1 with a human head/);
  const validator = await import('gltf-validator');
  const rep = await validator.validateBytes(r.bytes);
  assert.equal(rep.issues.numErrors, 0, JSON.stringify(rep.issues.messages.slice(0, 3)));
  const node = j.nodes.find((n) => n.name === 'cast/p1#1/skin'); assert.ok(node.translation[1] > 1.3); assert.ok(Math.abs(node.rotation[1] - Math.sin(Math.PI / 4)) < 1e-6, 'heading 90 about y');
});
test('GLB: without the model loaded the head is a plain box and no GNM credit is claimed; no face means no credit', () => {
  const app = createEditorApp({ adapter: memoryAdapter() });
  app.nlStore().apply([person(), { op: 'set_face', id: 'p1', seed: 7 }]);
  assert.equal(app.needsHeads(), true);
  const r = app.exportGlb();
  assert.equal(r.ok, true); assert.match(r.message, /1 head left as plain boxes/);
  assert.equal(glbJson(r.bytes).asset.extras, undefined);
  const plain = createEditorApp({ adapter: memoryAdapter() });
  assert.equal(plain.needsHeads(), false);
  assert.equal(glbJson(plain.exportGlb().bytes).asset.extras, undefined);
});
test('GLB: a missing piece list for one face does not break the others', () => {
  const parts = sceneToGlbParts(buildScene(withFace()), () => null);
  assert.deepEqual(parts.slice(0, 2).map((p) => [p.id, p.kind]), [['cast/p1#0', 'cylinder'], ['cast/p1#1', 'box']]); // updated: the figure's other parts follow
  assert.doesNotThrow(() => sceneToGlb({ parts }));
});

// ---------- the shipped data ----------
test('shipped GNM data: every file is under the 25 MiB Cloudflare Pages limit, and the licence and our credit are present', async () => {
  let largest = 0, total = 0;
  for (const f of await readdir(dataDir)) { const s = (await stat(path.join(dataDir, f))).size; largest = Math.max(largest, s); total += s; }
  assert.ok(largest < 25 * 1024 * 1024, `largest ${largest}`);
  assert.ok(total > 30e6 && total < 34e6, `total ${total}`);
  assert.match(await readFile(path.join(dataDir, '..', 'LICENSE-GNM'), 'utf8'), /Apache License\s+Version 2\.0/);
  const notice = await readFile(path.join(here, '..', 'NOTICE'), 'utf8');
  assert.match(notice, /Google GNM Head 4\.0, Apache-2\.0, Copyright 2026 Google LLC/);
});
test('src/face.mjs, scene.mjs and ops.mjs import nothing from the model folder (the data loads only in the page, on demand)', async () => {
  for (const f of ['src/face.mjs', 'src/editor/scene.mjs', 'src/ops.mjs', 'src/cast.mjs', 'src/editor/app.mjs']) {
    const text = await readFile(path.join(here, '..', f), 'utf8');
    assert.ok(!/from\s+['"][^'"]*vendor\/gnm|import\s*\(/.test(text), f);
  }
});
