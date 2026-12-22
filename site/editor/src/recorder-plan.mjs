// Recorder plan (Phase 2): the exact frame schedule a recorder renders for a shoot, and the depth-pass descriptor.
// Pure functions, no DOM, no network, no dependencies beyond src/shoot.mjs. Errors are plain messages.
// Units: seconds for time, metres for distance. Frame i is shown at t = i / fps and lasts 1 / fps.
import { validateCutList, MAX_FPS, MAX_DURATION } from './shoot.mjs';

export const MAX_RECORD_FRAMES = 36000; // 5 minutes at 120 fps, same cap as src/package.mjs
export const DEPTH_BITS = 8;
export const DEPTH_LEVELS = 255;         // 8-bit values 0..255
export const DEPTH_ENCODING = 'linear-8bit-near-white';
export const DEPTH_MIN_STEP_WARN = 0.5;  // metres per 8-bit step above which the descriptor warns

const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const clamp01 = (v) => Math.min(1, Math.max(0, v));

function checkShoot(shoot) {
  if (!shoot || typeof shoot !== 'object') throw new Error('shoot must be an object made by createShoot');
  if (!isNum(shoot.duration) || shoot.duration <= 0 || shoot.duration > MAX_DURATION) throw new Error(`shoot.duration must be greater than 0 and at most ${MAX_DURATION} seconds`);
  if (!Array.isArray(shoot.cameras) || !shoot.cameras.length) throw new Error('shoot.cameras must be a non-empty list');
  const e = validateCutList(shoot.cuts, shoot.cameras, shoot.duration);
  if (e) throw new Error(e);
}

// Returns { fps, duration, frames, cuts, schedule }.
//   schedule[i] = { index, t, duration, camera, cutIndex, cut, keyFrame }
//   cut      true on the first frame of every cut after the first (a hard edit point). Frame 0 is never a cut.
//   keyFrame true on frame 0 and on every cut frame: the recorder should ask the encoder for a key frame there.
//   cuts[k]  = { index, camera, firstFrame, frameCount } (frameCount can be 0 for a cut shorter than half a frame).
// Frame boundaries use Math.round(seconds * fps), the same rule as stateAtFrame in src/shoot.mjs, so at the
// shoot's own fps this schedule and stateAtFrame always agree. fps defaults to shoot.fps.
export function recorderSchedule(shoot, fps = shoot && shoot.fps) {
  checkShoot(shoot);
  if (!Number.isInteger(fps) || fps < 1 || fps > MAX_FPS) throw new Error(`fps must be an integer 1..${MAX_FPS}`);
  const frames = Math.round(shoot.duration * fps);
  if (frames < 1) throw new Error('clip has no frames at this fps');
  if (frames > MAX_RECORD_FRAMES) throw new Error(`clip would have ${frames} frames, the limit is ${MAX_RECORD_FRAMES}`);
  const cuts = shoot.cuts.map((c, index) => {
    const firstFrame = Math.round(c.start * fps);
    return { index, camera: c.camera, firstFrame, frameCount: Math.round(c.end * fps) - firstFrame };
  });
  const schedule = [];
  let prevCut = -1;
  for (let i = 0; i < frames; i++) {
    const k = cuts.findIndex((c) => i >= c.firstFrame && i < c.firstFrame + c.frameCount);
    if (k < 0) throw new Error(`frame ${i} is not covered by any cut`); // unreachable for a valid cut list
    const isCut = prevCut !== -1 && k !== prevCut;
    schedule.push({ index: i, t: i / fps, duration: 1 / fps, camera: cuts[k].camera, cutIndex: k, cut: isCut, keyFrame: i === 0 || isCut });
    prevCut = k;
  }
  return { fps, duration: shoot.duration, frames, cuts, schedule };
}

// ---------- depth pass ----------
// Convention: d = clamp((z - near) / (far - near), 0, 1) where z is the distance along the camera's viewing
// axis in metres (view-space depth, NOT the raw depth-buffer value). Stored byte = round(255 * (1 - d)):
// near = white (255), far = black (0), the usual look for video tools that take a depth map.
// Closer than near gives 255, farther than far gives 0.
export function encodeDepth8(z, near, far) {
  checkRange(near, far);
  if (!isNum(z)) throw new Error('z must be a number (metres)');
  return Math.round(DEPTH_LEVELS * (1 - clamp01((z - near) / (far - near))));
}
// Inverse, to the centre of the quantisation step. Error is at most half of stepMetres.
export function decodeDepth8(byte, near, far) {
  checkRange(near, far);
  if (!Number.isInteger(byte) || byte < 0 || byte > DEPTH_LEVELS) throw new Error('byte must be an integer 0..255');
  return near + (1 - byte / DEPTH_LEVELS) * (far - near);
}
// Raw depth-buffer value (0 at the near plane, 1 at the far plane, standard perspective projection)
// to view distance in metres: z = near * far / (far - b * (far - near)).
export function linearViewDepth(buffer, near, far) {
  checkRange(near, far);
  if (!isNum(buffer) || buffer < 0 || buffer > 1) throw new Error('buffer must be a number 0..1');
  return (near * far) / (far - buffer * (far - near));
}
function checkRange(near, far) {
  if (!isNum(near) || near <= 0) throw new Error('near must be a number greater than 0 (metres)');
  if (!isNum(far) || far <= near) throw new Error('far must be a number greater than near');
}

// Picks one range for the whole clip from measured distances (metres) so the depth does not flicker at cuts.
// margin is a fraction of the span added on each side (default 5%). near is never below minNear.
export function fitDepthRange(distances, { margin = 0.05, minNear = 0.01 } = {}) {
  if (!Array.isArray(distances) || !distances.length || !distances.every((d) => isNum(d) && d > 0)) throw new Error('distances must be a non-empty list of positive numbers (metres)');
  if (!isNum(margin) || margin < 0 || margin > 1) throw new Error('margin must be 0..1');
  const lo = Math.min(...distances), hi = Math.max(...distances);
  const pad = (hi - lo) * margin || hi * 0.01;
  const near = Math.max(minNear, lo - pad);
  return { near, far: Math.max(hi + pad, near * 1.001) };
}

// What the recorder needs to render and what the package manifest should record.
// range defaults to the widest near/far across the cameras the cut list uses; pass { near, far } (for example from
// fitDepthRange) to tighten it, since a 1000 m far plane gives 3.9 m per step.
export function depthPassDescriptor(shoot, range) {
  checkShoot(shoot);
  const used = shoot.cameras.filter((c) => shoot.cuts.some((k) => k.camera === c.id));
  let near, far;
  if (range === undefined) {
    near = Math.min(...used.map((c) => c.near));
    far = Math.max(...used.map((c) => c.far));
  } else {
    if (!range || typeof range !== 'object') throw new Error('range must be { near, far }');
    ({ near, far } = range);
  }
  checkRange(near, far);
  const stepMetres = (far - near) / DEPTH_LEVELS;
  return {
    encoding: DEPTH_ENCODING, bits: DEPTH_BITS, near, far, stepMetres,
    nearByte: 255, farByte: 0,
    formula: 'byte = round(255 * (1 - clamp((z - near) / (far - near), 0, 1))), z = distance along the viewing axis in metres',
    inverse: 'z = near + (1 - byte / 255) * (far - near)',
    rangeIsConstantForClip: true,
    cameras: used.map((c) => c.id),
    warning: stepMetres > DEPTH_MIN_STEP_WARN ? `each 8-bit step is ${Math.round(stepMetres * 100) / 100} m; narrow near/far (see fitDepthRange) for finer depth` : null
  };
}
