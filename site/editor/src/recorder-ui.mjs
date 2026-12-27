// Recorder helpers for the page (Phase 2): pure functions, no DOM, no network. The browser layer is site/editor/recorder.js.
// Turns a world's shoot layer into a shoot, builds the starter-shoot operations, and prepares the camera-path frames,
// the depth range and the file names. Errors are plain messages.
import { createShoot, threeCameraShoot, stateAtFrame } from './shoot.mjs';
import { aimCamera, fitCamera, starterSubject } from './shootfit.mjs';
import { solidsOf } from './shotchecks.mjs';
import { recorderSchedule, fitDepthRange, depthPassDescriptor } from './recorder-plan.mjs';
import { zipStore } from './zip.mjs';
import { buildCameraPath, serializeCameraPath, validateCameraPath } from './package.mjs';

export const CLIP_NAME = 'Whitebox clip.mp4';
export const DEPTH_NAME = 'Depth pass.mp4';
export const PATH_NAME = 'Camera path.json';
export const SEQUENCE_PREFIX = 'Whitebox frame';
export const CODEC_LADDER = ['avc', 'vp9', 'av1'];
export const MAX_RECORD_WIDTH = 1280;

// The shoot described by world.layers.shoot, or throws a plain message saying what is missing.
export function shootFromWorld(world) {
  const layer = world && world.layers && world.layers.shoot;
  if (!layer) throw new Error('This world has no shoot layer.');
  const cameras = (layer.items || []).filter((i) => i.kind === 'camera').map(({ kind, label, position, hfov, vfov, sensorHeight, ...cam }) => cam);
  if (!cameras.length) throw new Error('Add cameras first: press "Starter 3-camera shoot".');
  if (!Array.isArray(layer.cuts) || !layer.cuts.length) throw new Error('There is no cut list yet: press "Starter 3-camera shoot".');
  return createShoot({ duration: layer.duration ?? 10, fps: layer.fps ?? 24, cameras, cuts: layer.cuts, world });
}

// Operations for the Starter 3-camera shoot (threeCameraShoot). A camera whose id already exists is left as it is.
// A new camera is aimed at the world's people, animals or vehicles and set on its ground; one the shot checks would block where it stands is
// then moved to the nearest clear place (./shootfit.mjs).
// Returns { ops, added, kept }. Apply with store.apply(ops): one undo step.
export function starterShootOps(world, fps = 24) {
  const starter = threeCameraShoot({ fps });
  const have = new Set(((world && world.layers && world.layers.shoot && world.layers.shoot.items) || []).filter((i) => i.kind === 'camera').map((i) => i.id));
  const ops = [], added = [], kept = [];
  const solids = world ? solidsOf(world) : [], subject = world ? starterSubject(world) : null;
  for (const starterCam of starter.cameras) {
    if (have.has(starterCam.id)) { kept.push(starterCam.id); continue; }
    const at = starter.cuts.findIndex((x) => x.camera === starterCam.id), prev = at > 0 ? starter.cuts[at - 1] : null;
    const before = prev && ops.find((o) => o.id === prev.camera) ? { cam: ops.find((o) => o.id === prev.camera), end: prev.end } : null;
    const c = world ? fitCamera(world, aimCamera(world, starterCam, subject), starter.cuts[at], { solids, fps: starter.fps, mustSee: !!subject, before }) : starterCam;
    ops.push({ op: 'add_camera', id: c.id, name: c.name, focalLength: c.focalLength, sensorWidth: c.sensorWidth, aspect: c.aspect, aperture: c.aperture, near: c.near, far: c.far, interpolation: c.interpolation, keyframes: c.keyframes.map((k) => ({ ...k })) });
    added.push(c.id);
  }
  ops.push({ op: 'set_cut_list', cuts: starter.cuts.map((c) => ({ camera: c.camera, start: c.start, end: c.end })), duration: starter.duration, fps: starter.fps });
  return { ops, added, kept };
}

// Output size: the widest camera aspect used by the first cut, at most maxWidth wide, both sides even (video encoders need that).
export function frameSize(shoot, maxWidth = MAX_RECORD_WIDTH) {
  const first = shoot.cameras.find((c) => c.id === shoot.cuts[0].camera);
  const aspect = first.aspect;
  let w = maxWidth - (maxWidth % 2);
  let h = Math.round(w / aspect); h -= h % 2;
  return { width: w, height: Math.max(2, h) };
}

// pan = degrees about +Y from -Z towards +X, tilt = degrees up from the horizon, roll = 0.
export function lookAngles(position, target) {
  const d = [target[0] - position[0], target[1] - position[1], target[2] - position[2]];
  const len = Math.hypot(...d);
  if (!(len > 0)) throw new Error('camera position and target are the same point');
  return [(Math.atan2(d[0], -d[2]) * 180) / Math.PI, (Math.asin(d[1] / len) * 180) / Math.PI, 0];
}

// One state per frame, taken from stateAtFrame so the camera path always matches what the recorder draws.
export function frameStates(shoot) {
  const plan = recorderSchedule(shoot);
  const states = plan.schedule.map((f) => {
    const s = stateAtFrame(shoot, f.index);
    if (s.camera !== f.camera) throw new Error(`frame ${f.index}: schedule and shoot disagree about the camera`);
    return { ...f, position: s.position, target: s.target, focalLength: s.focalLength, vfov: s.vfov, rotation: lookAngles(s.position, s.target) };
  });
  return { plan, states };
}

// ONE shot's frames: this camera alone from the shot's start to its end time, whatever the cut list says. So a send holds that shot only, not
// the whole shoot. Each frame keeps its shoot time `t` (the cast is posed by it); the writer counts video time from the first frame's `t`.
export function shotFrames(world, shot) {
  const layer = world && world.layers && world.layers.shoot;
  if (!layer) throw new Error('This world has no shoot layer.');
  const duration = layer.duration ?? 10;
  const shoot = shootFromWorld({ ...world, layers: { ...world.layers, shoot: { ...layer, cuts: [{ camera: shot.cameraId, start: 0, end: duration }] } } });
  const { states } = frameStates(shoot);
  const first = Math.max(0, Math.round(shot.start * shoot.fps)), last = Math.min(states.length, Math.round(shot.end * shoot.fps));
  const mine = states.slice(first, last).map((f, i) => ({ ...f, index: i, keyFrame: i === 0 }));
  if (!mine.length) throw new Error('This shot has no frames.');
  return { shoot, states: mine };
}

export function cameraPathFile(shoot) {
  const { states } = frameStates(shoot);
  const path = buildCameraPath({
    fps: shoot.fps,
    cameras: shoot.cameras.filter((c) => shoot.cuts.some((k) => k.camera === c.id)).map((c) => ({ id: c.id, name: c.name, focalLength: c.focalLength })),
    frames: states.map((s) => ({ frame: s.index, camera: s.camera, position: s.position, rotation: s.rotation, focalLength: s.focalLength }))
  });
  const err = validateCameraPath(path);
  if (err) throw new Error('camera path file is not valid: ' + err);
  return { path, text: serializeCameraPath(path) };
}

// One depth range for the whole clip, fitted to the distances from every frame's camera to the nearest and farthest
// corner of the world's bounding box (min/max as [x,y,z]). Never wider than the cameras' own near/far.
export function depthRangeFor(shoot, bounds) {
  const { states } = frameStates(shoot);
  const { min, max } = bounds;
  const d = [];
  for (const s of states) {
    const p = s.position;
    const nearest = Math.hypot(...[0, 1, 2].map((i) => Math.max(min[i] - p[i], 0, p[i] - max[i])));
    const farthest = Math.hypot(...[0, 1, 2].map((i) => Math.max(Math.abs(p[i] - min[i]), Math.abs(p[i] - max[i]))));
    d.push(Math.max(nearest, 0.05), Math.max(farthest, 0.1));
  }
  const used = shoot.cameras.filter((c) => shoot.cuts.some((k) => k.camera === c.id));
  const fit = fitDepthRange(d);
  const near = Math.max(fit.near, Math.min(...used.map((c) => c.near)));
  const far = Math.min(Math.max(fit.far, near * 1.001), Math.max(...used.map((c) => c.far)));
  return depthPassDescriptor(shoot, { near, far: Math.max(far, near * 1.001) });
}

// Words for the codec that was chosen (or the fallback), shown to the person.
export function codecMessage(codec) {
  if (codec === 'avc') return 'Wrote H.264 (avc) in an MP4.';
  if (codec === 'vp9' || codec === 'av1') return `This browser cannot write H.264, so the clip is ${codec.toUpperCase()} in an MP4. Chrome and Firefox play it; some other players may not.`;
  return 'This browser cannot write any video here (H.264, VP9 and AV1 all failed). Download the PNG frames and the camera path instead; any video tool can import them.';
}
export const frameFileName = (i, n) => `${SEQUENCE_PREFIX} ${String(i).padStart(String(Math.max(n - 1, 0)).length, '0')}.png`;
export { zipStore };
