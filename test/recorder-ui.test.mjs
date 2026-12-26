import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { shootFromWorld, starterShootOps, frameStates, frameSize, cameraPathFile, depthRangeFor, lookAngles, codecMessage, frameFileName, zipStore, CODEC_LADDER, CLIP_NAME, DEPTH_NAME, PATH_NAME } from '../src/recorder-ui.mjs';
import { crc32 } from '../src/zip.mjs';
import { applyOperations } from '../src/ops.mjs';
import { buildTemplate } from '../src/templates.mjs';
import { createWorld } from '../src/world.mjs';
import { validateCameraPath } from '../src/package.mjs';
import { threeCameraShoot, stateAtFrame } from '../src/shoot.mjs';
import { DEPTH_ENCODING } from '../src/recorder-plan.mjs';

const world = () => buildTemplate('seaside_town');
const withStarter = () => applyOperations(world(), starterShootOps(world()).ops);

test('a template world has no shoot yet and says what to press', () => {
  assert.throws(() => shootFromWorld(world()), /Starter 3-camera shoot/);
  assert.throws(() => shootFromWorld(null), /no shoot layer/);
});
test('starter shoot ops go through the real operations and give exactly threeCameraShoot (10 s, 24 fps, 3 cuts)', () => {
  const { ops, added, kept } = starterShootOps(world());
  assert.deepEqual(added, ['cam-wide', 'cam-mid', 'cam-close']);
  assert.deepEqual(kept, []);
  assert.deepEqual(ops.map((o) => o.op), ['add_camera', 'add_camera', 'add_camera', 'set_cut_list']);
  const shoot = shootFromWorld(applyOperations(world(), ops));
  const ref = threeCameraShoot();
  assert.equal(shoot.duration, 10); assert.equal(shoot.fps, 24); assert.equal(shoot.frames, 240);
  assert.deepEqual(shoot.cuts, ref.cuts);
  assert.deepEqual(shoot.cameras.map((c) => c.id), ref.cameras.map((c) => c.id));
  // updated: cam-mid now stands clear of shop-2 in the Seaside town (the starter fits the world), so only the other two cameras match frame for frame here
  for (let f = 0; f < 240; f += 17) if (stateAtFrame(ref, f).camera !== 'cam-mid') assert.deepEqual(stateAtFrame(shoot, f), stateAtFrame(ref, f));
  const bare = shootFromWorld(applyOperations(createWorld('Empty'), starterShootOps(createWorld('Empty')).ops));   // updated: the exact match, all three cameras, is on an empty world
  for (let f = 0; f < 240; f += 17) assert.deepEqual(stateAtFrame(bare, f), stateAtFrame(ref, f));
});
test('applying the starter shoot twice keeps the existing cameras and resets only the cut list', () => {
  const once = withStarter();
  const again = starterShootOps(once);
  assert.deepEqual(again.added, []);
  assert.deepEqual(again.kept, ['cam-wide', 'cam-mid', 'cam-close']);
  assert.deepEqual(again.ops.map((o) => o.op), ['set_cut_list']);
  const twice = applyOperations(once, again.ops);
  assert.deepEqual(shootFromWorld(twice), shootFromWorld(once));
});
test('frame states: 240 frames, frame 0 and each cut are key frames, camera matches the cut list', () => {
  const shoot = shootFromWorld(withStarter());
  const { plan, states } = frameStates(shoot);
  assert.equal(states.length, 240); assert.equal(plan.fps, 24);
  assert.deepEqual(states.filter((s) => s.keyFrame).map((s) => s.index), [0, 96, 168]);
  assert.equal(states[0].camera, 'cam-wide'); assert.equal(states[96].camera, 'cam-mid'); assert.equal(states[239].camera, 'cam-close');
  assert.equal(states[239].t, 239 / 24);
});
test('camera-path file: valid, 240 frames, same positions as the recorder draws, deterministic', () => {
  const shoot = shootFromWorld(withStarter());
  const a = cameraPathFile(shoot), b = cameraPathFile(shoot);
  assert.equal(a.text, b.text);
  assert.equal(validateCameraPath(a.text), null);
  assert.equal(a.path.frames.length, 240); assert.equal(a.path.fps, 24);
  assert.deepEqual(a.path.cameras.map((c) => c.id), ['cam-close', 'cam-mid', 'cam-wide']);
  const s = stateAtFrame(shoot, 100);
  const f = a.path.frames.find((x) => x.frame === 100);
  assert.equal(f.camera, 'cam-mid');
  s.position.forEach((v, i) => assert.ok(Math.abs(f.position[i] - v) < 1e-6));
});
test('look angles: pan 0 looks down -Z, +90 looks down +X, tilt is up positive', () => {
  assert.deepEqual(lookAngles([0, 0, 0], [0, 0, -5]).map((v) => Math.round(v * 1e6) / 1e6), [0, 0, 0]);
  assert.equal(Math.round(lookAngles([0, 0, 0], [5, 0, 0])[0]), 90);
  assert.equal(Math.round(lookAngles([0, 0, 0], [0, 5, -5])[1]), 45);
  assert.throws(() => lookAngles([1, 1, 1], [1, 1, 1]), /same point/);
});
test('frame size: even numbers, 16:9 gives 1280x720, narrow aspect still even', () => {
  assert.deepEqual(frameSize(shootFromWorld(withStarter())), { width: 1280, height: 720 });
  const odd = threeCameraShoot(); odd.cameras[0] = { ...odd.cameras[0], aspect: 1.37 };
  const s = frameSize(odd);
  assert.ok(s.width % 2 === 0 && s.height % 2 === 0);
});
test('depth range: fitted to the world, near < far, inside the cameras, near is white and 8-bit', () => {
  const shoot = shootFromWorld(withStarter());
  const d = depthRangeFor(shoot, { min: [-30, 0, -30], max: [30, 12, 30] });
  assert.equal(d.encoding, DEPTH_ENCODING); assert.equal(d.bits, 8); assert.equal(d.nearByte, 255);
  assert.ok(d.near >= 0.1 && d.far > d.near && d.far <= 1000);
  assert.ok(d.stepMetres < 1, 'a fitted range is much finer than the 3.9 m default: ' + d.stepMetres);
  assert.throws(() => depthRangeFor(shoot, {}), /./);
});
test('messages and names', () => {
  assert.deepEqual(CODEC_LADDER, ['avc', 'vp9', 'av1']);
  assert.match(codecMessage('avc'), /H\.264/);
  assert.match(codecMessage('vp9'), /VP9 in an MP4/);
  assert.match(codecMessage(null), /PNG frames and the camera path/);
  assert.deepEqual([CLIP_NAME, DEPTH_NAME, PATH_NAME], ['Whitebox clip.mp4', 'Depth pass.mp4', 'Camera path.json']);
  assert.equal(frameFileName(7, 240), 'Whitebox frame 007.png');
});
test('crc32 matches the known value for "123456789"', () => assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926));
test('zipStore: real unzip accepts it, lists the names and extracts identical bytes; bad input is refused', () => {
  const dir = mkdtempSync(join(tmpdir(), 'zip-'));
  const files = [{ name: 'a b.png', data: Uint8Array.from([137, 80, 78, 71, 0, 255, 1]) }, { name: 'Camera path.json', data: new TextEncoder().encode('{"x":1}\n') }, { name: 'empty.bin', data: new Uint8Array(0) }];
  const z = zipStore(files);
  assert.deepEqual([...z.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  const f = join(dir, 'out.zip'); writeFileSync(f, z);
  const have = spawnSync('unzip', ['-v']);
  if (have.error) { console.log('unzip not installed: skipped real unzip check'); }
  else {
    execFileSync('unzip', ['-tq', f]);
    const listing = execFileSync('unzip', ['-Z1', f]).toString().trim().split('\n');
    assert.deepEqual(listing, files.map((x) => x.name));
    assert.deepEqual([...execFileSync('unzip', ['-p', f, 'a b.png'])], [...files[0].data]);
    assert.equal(execFileSync('unzip', ['-p', f, 'Camera path.json']).toString(), '{"x":1}\n');
  }
  assert.throws(() => zipStore([]), /1\.\.65535/);
  assert.throws(() => zipStore([{ name: '../x', data: new Uint8Array(1) }]), /bad file name/);
  assert.throws(() => zipStore([{ name: 'a', data: new Uint8Array(1) }, { name: 'a', data: new Uint8Array(1) }]), /duplicate/);
  assert.throws(() => zipStore([{ name: 'a', data: [1] }]), /Uint8Array/);
});
