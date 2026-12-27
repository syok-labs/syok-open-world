import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, validateWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { motionKey, MOTION_VERSION, MOTION_RATE } from '../src/motion.mjs';
import { previewDuration } from '../src/editor/shoot-panel.mjs';
import { createCamera } from '../src/shoot.mjs';
import { restPoses, partsAtRest, cameraMoves, lookTurn } from '../src/exportrest.mjs';
import { turnVector } from '../src/motion.mjs';
import { levelManifest } from '../src/levelexport.mjs';
import { sceneToGlb } from '../src/glb.mjs';
import { parseGlb } from '../src/glbimport.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { memoryAdapter } from '../src/storage.mjs';
import { mergeModels } from '../src/glbmerge.mjs';

const kf = (t, position, target, focalLength = 35) => ({ t, position, target, focalLength });
const HALF = Math.SQRT1_2;
// A wall that fell onto its side (a quarter turn about x), a camera that moves, and a person.
function world() {
  const w = createWorld('Fall');
  w.layers.build.items.push({ id: 'w1', kind: 'wall', position: [2, 0, 3], loose: true });
  w.layers.cast.items.push({ id: 'p1', kind: 'person', position: [0, 0, 0] });
  w.layers.shoot.items.push({ kind: 'camera', ...createCamera({ id: 'cam-1', keyframes: [kf(0, [0, 2, 10], [0, 1, 0]), kf(4, [6, 2, 8], [0, 1, 0], 50)] }) });
  w.motion = { version: MOTION_VERSION, rate: MOTION_RATE, seconds: previewDuration(w), key: '', tracks: [{ layer: 'build', id: 'w1', pivot: [0, 1, 0], frames: [2, 1, 3, 0, 0, 0, 1, 2, 0.2, 4, HALF, 0, 0, HALF] }] };
  w.motion.key = motionKey(w, previewDuration(w));
  return w;
}
const near = (got, want, note) => assert.ok(got.every((v, i) => Math.abs(v - want[i]) < 1e-6), `${note ?? ''} ${got} is not ${want}`);

test('a fallen thing is exported where it comes to rest; with out-of-date motion it stays where it was placed', () => {
  const w = world(), rests = restPoses(w);
  near(rests.get('build/w1').move([2, 1, 3]), [2, 0.2, 4], 'its middle');
  near(rests.get('build/w1').move([2, 2, 3]), [2, 0.2, 5], 'its top now points along z');
  const [a, b] = partsAtRest([{ id: 'build/w1#0', position: [2, 1, 3], rotation: [0, 0, 0] }, { id: 'build/other#0', position: [1, 1, 1] }], rests);
  near(a.position, [2, 0.2, 4]); near(a.rotation, [HALF, 0, 0, HALF]); near(b.position, [1, 1, 1]);
  w.layers.build.items[0].position = [5, 0, 3];
  assert.equal(restPoses(w).size, 0);
});

test('the level file has every keyframe, the look of each person and the fallen box', () => {
  const w = world(), r = levelManifest(w);
  assert.equal(r.ok, true, r.errors?.join(' '));
  const cam = r.manifest.cameras[0];
  assert.deepEqual(cam.keyframes.map((k) => [k.t, k.position, k.focalLength]), [[0, [0, 2, 10], 35], [4, [6, 2, 8], 50]]);
  assert.deepEqual(cam.position, [0, 2, 10]);
  assert.match(r.manifest.spawns[0].look.top, /^#[0-9a-f]{6}$/i);
  const box = r.manifest.colliders.find((c) => c.source === 'build/w1');
  assert.equal(box.fallen, true); assert.ok(box.center[1] < 0.6 && box.center[2] > 3.5, `${box.center}`); assert.ok(box.size[2] > box.size[1], `it lies down: ${box.size}`);
  assert.ok(r.warnings.some((t) => /come(s)? to rest/.test(t)));
  delete w.motion;
  const standing = levelManifest(w).manifest.colliders.find((c) => c.source === 'build/w1');
  assert.equal(standing.fallen, undefined); assert.ok(standing.size[1] > standing.size[2]);
});

test('the GLB carries each camera and its move; a world with no camera writes the same bytes as before', () => {
  const w = world(), [cam] = cameraMoves(w);
  assert.equal(cam.samples.length, Math.ceil(previewDuration(w) * 15) + 1);
  near(cam.samples[0].position, [0, 2, 10]); near(cam.samples.at(-1).position, [6, 2, 8]);
  for (const s of [cam.samples[0], cam.samples.at(-1)]) {   // the camera looks down its own -z at the target
    const d = [0, 1, 0].map((v, k) => v - s.position[k]), n = Math.hypot(...d);
    near(turnVector(s.rotation, [0, 0, -1]), d.map((v) => v / n));
  }
  near(turnVector(lookTurn([0, 5, 0], [0, 0, 0]), [0, 0, -1]), [0, -1, 0]);
  const parts = [{ id: 'build/w1#0', kind: 'box' }];
  const { json, bin } = parseGlb(sceneToGlb({ name: 'n', parts, cameras: [cam] }));
  assert.equal(json.cameras[0].type, 'perspective');
  assert.equal(json.nodes.filter((n) => n.camera === 0).length, 1);
  assert.deepEqual(json.animations[0].channels.map((c) => c.target.path), ['translation', 'rotation']);
  assert.equal(json.accessors[json.animations[0].samplers[0].input].count, cam.samples.length);
  assert.ok(bin.length >= json.buffers[0].byteLength);
  assert.deepEqual(sceneToGlb({ name: 'n', parts, cameras: [] }), sceneToGlb({ name: 'n', parts }));
  assert.equal(parseGlb(sceneToGlb({ name: 'n', parts })).json.cameras, undefined);
  const only = parseGlb(sceneToGlb({ name: 'n', parts: [], cameras: [cam] })).json;
  assert.ok(only.buffers[0].byteLength > 0 && !only.meshes);
});

test('the editor’s own GLB export holds the cameras, and keeps them when models are merged in', async () => {
  const app = createEditorApp({ adapter: memoryAdapter(), template: 'market_street' });
  const r = app.exportGlb();
  assert.equal(r.ok, true, r.message);
  const count = app.nlStore().getWorld().layers.shoot.items.filter((c) => c.kind === 'camera').length;
  assert.equal(parseGlb(r.bytes).json.cameras?.length ?? 0, count);
  app.nlStore().apply([{ op: 'add_camera', id: 'cam-x', name: 'Moving', keyframes: [kf(0, [0, 2, 10], [0, 1, 0]), kf(3, [4, 2, 8], [0, 1, 0])] }]);
  const moved = app.exportGlb(), a = parseGlb(moved.bytes).json;
  assert.equal(a.cameras.length, count + 1); assert.ok(a.animations.some((x) => x.name === 'Camera moves'));
  assert.match(moved.message, /with their moves/);
  const merged = parseGlb(mergeModels(moved.bytes, [])).json;
  assert.equal(merged.cameras.length, count + 1); assert.ok(merged.animations.some((x) => x.name === 'Camera moves'));
});
