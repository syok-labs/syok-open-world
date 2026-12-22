import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCameraPath, serializeCameraPath, validateCameraPath, CAMERA_PATH_SCHEMA_VERSION,
  buildManifest, validateManifest, checkFileName, REQUIRED_ROLES,
  PROFILES, PROFILE_IDS, unverifiedFields, buildPrompt,
} from '../src/package.mjs';

const cams = [{ id: 'camB', focalLength: 50 }, { id: 'camA', name: 'Wide', focalLength: 24 }];
const fr = (frame, camera, x = 0) => ({ frame, camera, position: [x, 1.6, 10], rotation: [0, 0, 0] });
const good = () => buildCameraPath({ fps: 30, cameras: cams, frames: [fr(1, 'camB'), fr(0, 'camB'), fr(0, 'camA', 1.23456789)] });

test('camera path: schema fields, sorted, rounded', () => {
  const p = good();
  assert.equal(p.schemaVersion, CAMERA_PATH_SCHEMA_VERSION);
  assert.equal(p.fps, 30);
  assert.equal(p.units, 'metres');
  assert.deepEqual(p.cameras.map((c) => c.id), ['camA', 'camB']);
  assert.deepEqual(p.frames.map((f) => `${f.frame}:${f.camera}`), ['0:camA', '0:camB', '1:camB']);
  assert.equal(p.frames[0].position[0], 1.234568);
  assert.equal(p.frames[1].focalLength, 50); // defaults to camera lens
  assert.equal(validateCameraPath(p), null);
});
test('camera path: deterministic regardless of input order', () => {
  const a = serializeCameraPath(buildCameraPath({ fps: 24, cameras: cams, frames: [fr(2, 'camA'), fr(0, 'camB')] }));
  const b = serializeCameraPath(buildCameraPath({ fps: 24, cameras: [...cams].reverse(), frames: [fr(0, 'camB'), fr(2, 'camA')] }));
  assert.equal(a, b);
  assert.equal(validateCameraPath(a), null); // JSON string accepted
});
test('camera path: lens clamped, -0 removed', () => {
  const p = buildCameraPath({ fps: 30, cameras: [{ id: 'c', focalLength: 99999 }], frames: [{ frame: 0, camera: 'c', position: [-0, 0, 0], rotation: [0, 0, 0], focalLength: 0 }] });
  assert.equal(p.cameras[0].focalLength, 1000);
  assert.equal(p.frames[0].focalLength, 1);
  assert.ok(Object.is(p.frames[0].position[0], 0));
});
test('camera path writer refuses bad input', () => {
  const ok = { fps: 30, cameras: cams, frames: [] };
  for (const fps of [0, 1.5, 121, '30', NaN]) assert.throws(() => buildCameraPath({ ...ok, fps }), /fps/);
  assert.throws(() => buildCameraPath({ ...ok, cameras: [] }), /cameras/);
  assert.throws(() => buildCameraPath({ ...ok, cameras: [{ id: 'a' }, { id: 'a' }] }), /duplicate camera/);
  assert.throws(() => buildCameraPath({ ...ok, frames: [fr(0, 'nope')] }), /unknown camera/);
  assert.throws(() => buildCameraPath({ ...ok, frames: [fr(-1, 'camA')] }), /frame must be/);
  assert.throws(() => buildCameraPath({ ...ok, frames: [fr(0.5, 'camA')] }), /frame must be/);
  assert.throws(() => buildCameraPath({ ...ok, frames: [{ ...fr(0, 'camA'), position: [0, NaN, 0] }] }), /position/);
  assert.throws(() => buildCameraPath({ ...ok, frames: [{ ...fr(0, 'camA'), rotation: [0, 0] }] }), /rotation/);
  assert.throws(() => buildCameraPath({ ...ok, frames: [fr(0, 'camA'), fr(0, 'camA')] }), /duplicate state/);
  assert.throws(() => buildCameraPath(), /fps/);
});
test('camera path validator catches each defect', () => {
  const clone = () => structuredClone(good());
  const bad = (mut, re) => { const p = clone(); mut(p); assert.match(validateCameraPath(p), re); };
  bad((p) => { p.schemaVersion = 2; }, /schemaVersion/);
  bad((p) => { p.fps = 0; }, /fps/);
  bad((p) => { p.units = 'feet'; }, /units/);
  bad((p) => { p.cameras = []; }, /cameras/);
  bad((p) => { p.cameras[1].id = 'camA'; }, /duplicate camera/);
  bad((p) => { p.cameras[0].focalLength = 0; }, /focalLength/);
  bad((p) => { p.frames[0].camera = 'zzz'; }, /unknown camera/);
  bad((p) => { p.frames[0].position = [1, 2]; }, /position/);
  bad((p) => { p.frames[0].focalLength = 'x'; }, /focalLength/);
  bad((p) => { p.frames[1].frame = 0; p.frames[1].camera = p.frames[0].camera; }, /duplicate state/);
  bad((p) => { p.frames.reverse(); }, /ascending/);
  assert.equal(validateCameraPath('{nope'), 'not valid JSON');
  assert.match(validateCameraPath(null), /not an object/);
  assert.match(validateCameraPath([]), /not an object/);
});

const files = () => [
  { name: 'shoot clip.mp4', role: 'whitebox_clip' }, { name: 'shoot_depth.mp4', role: 'depth_pass' },
  { name: 'camera-path.json', role: 'camera_path' }, { name: 'CREDITS.txt', role: 'credits' },
];
test('manifest: valid package', () => {
  const m = buildManifest({ shoot: 'My Shoot', files: [...files().reverse(), { name: 'still 1.png', role: 'still' }] });
  assert.equal(validateManifest(m), null);
  assert.deepEqual(m.files.map((f) => f.role), ['whitebox_clip', 'depth_pass', 'camera_path', 'credits', 'still']);
  for (const r of REQUIRED_ROLES) assert.ok(m.files.some((f) => f.role === r));
});
test('manifest: file names are restricted', () => {
  for (const n of ['a.mp4', 'A b_c-d.1', 'x'.repeat(100)]) assert.equal(checkFileName(n), null, n);
  for (const n of ['a/b.mp4', 'a\\b', '../x', '..', '.', ' lead', 'trail ', '', 'é.mp4', 'a:b', 'a\0b', 'a\nb', 'a\tb', 'x'.repeat(101), 'a?b', 'a*b', null, 5]) assert.notEqual(checkFileName(n), null, JSON.stringify(n));
});
test('manifest: duplicates (including by case), roles, missing files', () => {
  const m = (files) => ({ schemaVersion: 1, files });
  assert.match(validateManifest(m([...files(), { name: 'CAMERA-PATH.json', role: 'still' }])), /duplicate file name/);
  assert.match(validateManifest(m(files().slice(0, 3))), /missing required .*credits/);
  assert.match(validateManifest(m([...files(), { name: 'z.json', role: 'camera_path' }])), /only once/);
  assert.match(validateManifest(m([...files(), { name: 'z.bin', role: 'weird' }])), /unknown role/);
  assert.match(validateManifest(m([...files(), { name: 'a/b', role: 'still' }])), /may only use/);
  assert.match(validateManifest({ schemaVersion: 9, files: [] }), /schemaVersion/);
  assert.match(validateManifest(null), /not an object/);
  assert.throws(() => buildManifest({ shoot: '', files: files() }), /shoot/);
  assert.throws(() => buildManifest({ shoot: 's', files: [...files(), { name: 'a/b', role: 'still' }] }), /may only use/);
  assert.throws(() => buildManifest({ shoot: 's' }), /files/);
});

test('profiles: Seedance 2.5 present, every limit unverified, nothing invented', () => {
  assert.ok(PROFILE_IDS.includes('seedance-2.5') && PROFILE_IDS.includes('seedance-2.0'));
  for (const p of Object.values(PROFILES)) {
    assert.ok(typeof p.id === 'string' && typeof p.name === 'string');
    const un = unverifiedFields(p);
    assert.deepEqual(un.sort(), ['acceptsCameraPathFile', 'acceptsReferenceImages', 'aspectRatios', 'cameraWording', 'maxDurationSeconds', 'maxPromptChars', 'resolutions'].sort());
    for (const k of un) assert.equal(p[k].value, null);
  }
});
test('buildPrompt builds from shot + profile and warns instead of guessing', () => {
  const shot = { subject: 'A courier on a bicycle', action: 'rides past a market', setting: 'Narrow street at dusk', camera: { move: 'slow push in', lensMm: 35 }, durationSeconds: 5, style: 'Handheld realism' };
  const r = buildPrompt(shot, 'seedance-2.5');
  assert.equal(r.prompt, 'A courier on a bicycle rides past a market. Narrow street at dusk. Camera: slow push in, 35mm lens. Duration: 5 seconds. Handheld realism.');
  assert.ok(r.warnings.some((w) => /duration is unverified/.test(w)));
  assert.ok(r.warnings.some((w) => /prompt length is unverified/.test(w)));
  assert.deepEqual(buildPrompt(shot, 'seedance-2.5'), r); // deterministic
});
test('buildPrompt enforces limits only when a profile states them', () => {
  const p = { id: 'x', maxPromptChars: { value: 20 }, maxDurationSeconds: { value: 4 } };
  const r = buildPrompt({ subject: 'A very long subject description here', durationSeconds: 9 }, p);
  assert.equal(r.prompt.length, 20);
  assert.ok(r.warnings.some((w) => /over the 4s limit/.test(w)));
  assert.ok(r.warnings.some((w) => /cut to 20/.test(w)));
});
test('buildPrompt refuses bad input', () => {
  assert.throws(() => buildPrompt({ subject: 'a' }, 'nope'), /unknown profile/);
  assert.throws(() => buildPrompt(null), /object/);
  assert.throws(() => buildPrompt({}), /subject/);
  assert.throws(() => buildPrompt({ subject: '   ' }), /subject/);
  assert.throws(() => buildPrompt({ subject: 'a', action: 5 }), /text/);
  assert.throws(() => buildPrompt({ subject: 'a', durationSeconds: 0 }), /durationSeconds/);
  assert.throws(() => buildPrompt({ subject: 'a', camera: { lensMm: 'x' } }), /lensMm/);
  assert.throws(() => buildPrompt({ subject: 'a', camera: { move: ' ' } }), /camera.move/);
});
