// Shoot: cameras with lens settings, per-camera keyframe timelines, a cut list, and time-to-state evaluation.
// Pure functions, no DOM, no network. Units: millimetres for lens values, metres for positions, seconds for time.
import { validateRig } from './camrig.mjs';

export const FOCAL_MIN = 8, FOCAL_MAX = 400;      // mm
export const SENSOR_MIN = 4, SENSOR_MAX = 70;     // mm (sensor width)
export const ASPECT_MIN = 0.5, ASPECT_MAX = 4;    // width / height
export const FSTOP_MIN = 0.7, FSTOP_MAX = 64;
export const NEAR_MIN = 0.001, FAR_MAX = 100000;  // metres
export const MAX_DURATION = 600;                  // seconds
export const MAX_FPS = 120;
export const INTERPOLATIONS = ['linear', 'ease'];
export const SENSOR_36 = 36; // full-frame width in mm

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, d) => (Number.isFinite(v) ? v : d);
const isVec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const deg = (r) => (r * 180) / Math.PI;

// FOV in degrees for a sensor dimension (mm) and focal length (mm).
export function fovDegrees(sensor, focalLength) {
  if (!(sensor > 0) || !(focalLength > 0)) throw new Error('sensor and focalLength must be positive numbers');
  return deg(2 * Math.atan(sensor / (2 * focalLength)));
}

// "f/2.8" style label for an f-number, and back. Labels are always clamped to FSTOP_MIN..FSTOP_MAX.
export function apertureLabel(f) {
  const v = clamp(num(f, 2.8), FSTOP_MIN, FSTOP_MAX);
  return `f/${Math.round(v * 10) / 10}`;
}
export function parseAperture(label) {
  const m = /^f\/(\d+(?:\.\d+)?)$/.exec(String(label));
  if (!m) throw new Error(`aperture must look like "f/2.8", got "${label}"`);
  const f = Number(m[1]);
  if (f < FSTOP_MIN || f > FSTOP_MAX) throw new Error(`aperture must be f/${FSTOP_MIN} to f/${FSTOP_MAX}`);
  return f;
}

// Lens values are clamped into range; the FOVs are derived and always recomputed, never trusted from input.
export function createCamera({ id, name, focalLength = 35, sensorWidth = SENSOR_36, aspect = 16 / 9, aperture = 'f/2.8', near = 0.1, far = 1000, interpolation = 'linear', keyframes = [], rig } = {}) {
  if (typeof id !== 'string' || !id) throw new Error('camera id must be a non-empty string');
  if (!INTERPOLATIONS.includes(interpolation)) throw new Error(`interpolation must be one of ${INTERPOLATIONS.join(', ')}`);
  const lens = lensOf({ focalLength, sensorWidth, aspect, aperture, near, far });
  const cam = { id, name: typeof name === 'string' && name ? name : id, ...lens, interpolation, keyframes: [] };
  cam.keyframes = normaliseKeyframes(keyframes);
  if (rig !== undefined) {   // optional camera feel (camrig.mjs); kept through every rebuild of the camera, such as set_camera
    const re = validateRig(rig); if (re) throw new Error(re);
    cam.rig = { ...rig };
  }
  return cam;
}

function lensOf(l) {
  const focalLength = clamp(num(l.focalLength, 35), FOCAL_MIN, FOCAL_MAX);
  const sensorWidth = clamp(num(l.sensorWidth, SENSOR_36), SENSOR_MIN, SENSOR_MAX);
  const aspect = clamp(num(l.aspect, 16 / 9), ASPECT_MIN, ASPECT_MAX);
  const aperture = apertureLabel(parseAperture(l.aperture ?? 'f/2.8'));
  const near = clamp(num(l.near, 0.1), NEAR_MIN, FAR_MAX / 2);
  const far = clamp(num(l.far, 1000), near * 2, FAR_MAX);
  const sensorHeight = sensorWidth / aspect;
  return { focalLength, sensorWidth, sensorHeight, aspect, aperture, near, far, hfov: fovDegrees(sensorWidth, focalLength), vfov: fovDegrees(sensorHeight, focalLength) };
}

export function validateCamera(c) {
  if (!c || typeof c !== 'object') return 'camera is not an object';
  if (typeof c.id !== 'string' || !c.id) return 'camera id must be a non-empty string';
  if (!INTERPOLATIONS.includes(c.interpolation)) return `camera ${c.id}: bad interpolation`;
  if (!Number.isFinite(c.focalLength) || c.focalLength < FOCAL_MIN || c.focalLength > FOCAL_MAX) return `camera ${c.id}: focalLength must be ${FOCAL_MIN}..${FOCAL_MAX} mm`;
  if (!Number.isFinite(c.sensorWidth) || c.sensorWidth < SENSOR_MIN || c.sensorWidth > SENSOR_MAX) return `camera ${c.id}: sensorWidth must be ${SENSOR_MIN}..${SENSOR_MAX} mm`;
  if (!Number.isFinite(c.aspect) || c.aspect < ASPECT_MIN || c.aspect > ASPECT_MAX) return `camera ${c.id}: bad aspect`;
  try { parseAperture(c.aperture); } catch (e) { return `camera ${c.id}: ${e.message}`; }
  if (!Number.isFinite(c.near) || c.near < NEAR_MIN) return `camera ${c.id}: near too small`;
  if (!Number.isFinite(c.far) || c.far <= c.near || c.far > FAR_MAX) return `camera ${c.id}: far must be greater than near and at most ${FAR_MAX}`;
  const ref = lensOf(c);
  if (Math.abs(ref.hfov - c.hfov) > 1e-9 || Math.abs(ref.vfov - c.vfov) > 1e-9) return `camera ${c.id}: hfov/vfov do not match the lens`;
  if (c.rig !== undefined) { const re = validateRig(c.rig); if (re) return `camera ${c.id}: ${re}`; }
  if (!Array.isArray(c.keyframes)) return `camera ${c.id}: keyframes must be an array`;
  for (let i = 0; i < c.keyframes.length; i++) {
    const k = c.keyframes[i];
    if (!k || !Number.isFinite(k.t) || k.t < 0 || k.t > MAX_DURATION) return `camera ${c.id}: keyframe ${i} has a bad time`;
    if (i > 0 && !(k.t > c.keyframes[i - 1].t)) return `camera ${c.id}: keyframe times must strictly increase`;
    if (!isVec3(k.position) || !isVec3(k.target)) return `camera ${c.id}: keyframe ${i} position and target must be [x,y,z]`;
    if (!Number.isFinite(k.focalLength) || k.focalLength < FOCAL_MIN || k.focalLength > FOCAL_MAX) return `camera ${c.id}: keyframe ${i} focalLength out of range`;
  }
  return null;
}

// Keyframes: { t, position:[x,y,z], target:[x,y,z], focalLength? }. Sorted by time; a repeated time is an error; focal length is clamped.
export function normaliseKeyframes(list) {
  if (!Array.isArray(list)) throw new Error('keyframes must be an array');
  const out = list.map((k, i) => {
    if (!k || !Number.isFinite(k.t) || k.t < 0 || k.t > MAX_DURATION) throw new Error(`keyframe ${i}: t must be 0..${MAX_DURATION} seconds`);
    if (!isVec3(k.position)) throw new Error(`keyframe ${i}: position must be [x,y,z] numbers`);
    if (!isVec3(k.target)) throw new Error(`keyframe ${i}: target must be [x,y,z] numbers`);
    return { t: k.t, position: [...k.position], target: [...k.target], focalLength: clamp(num(k.focalLength, 35), FOCAL_MIN, FOCAL_MAX) };
  }).sort((a, b) => a.t - b.t);
  for (let i = 1; i < out.length; i++) if (out[i].t === out[i - 1].t) throw new Error(`two keyframes at t=${out[i].t}`);
  return out;
}

// Returns a new camera with the keyframe added (replacing nothing: duplicate times throw). Input is never changed.
export function addKeyframe(camera, key) {
  return { ...camera, keyframes: normaliseKeyframes([...camera.keyframes, key]) };
}

export const smoothstep = (u) => { const x = clamp(u, 0, 1); return x * x * (3 - 2 * x); };
const lerp = (a, b, u) => a + (b - a) * u;
const lerp3 = (a, b, u) => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];

// Interpolated state at time t. Holds the first keyframe before it and the last keyframe after it.
export function sampleCamera(camera, t, mode = camera.interpolation) {
  if (!INTERPOLATIONS.includes(mode)) throw new Error(`interpolation must be one of ${INTERPOLATIONS.join(', ')}`);
  const ks = camera.keyframes;
  if (!ks.length) throw new Error(`camera ${camera.id} has no keyframes`);
  if (!Number.isFinite(t)) throw new Error('t must be a number');
  let state;
  if (t <= ks[0].t) state = ks[0];
  else if (t >= ks[ks.length - 1].t) state = ks[ks.length - 1];
  else {
    let i = 0;
    while (ks[i + 1].t < t) i++;
    const a = ks[i], b = ks[i + 1];
    const raw = (t - a.t) / (b.t - a.t);
    const u = mode === 'ease' ? smoothstep(raw) : raw;
    state = { position: lerp3(a.position, b.position, u), target: lerp3(a.target, b.target, u), focalLength: lerp(a.focalLength, b.focalLength, u) };
  }
  const lens = lensOf({ ...camera, focalLength: state.focalLength });
  return { position: [...state.position], target: [...state.target], focalLength: lens.focalLength, hfov: lens.hfov, vfov: lens.vfov };
}

// Cut list: [{ camera, start, end }] in seconds, covering 0..duration with no gaps and no overlaps.
export function validateCutList(cuts, cameras, duration) {
  if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_DURATION) return `duration must be greater than 0 and at most ${MAX_DURATION} seconds`;
  if (!Array.isArray(cuts) || !cuts.length) return 'cut list must have at least one cut';
  const ids = new Set((cameras || []).map((c) => c.id));
  let cursor = 0;
  for (let i = 0; i < cuts.length; i++) {
    const c = cuts[i];
    if (!c || !ids.has(c.camera)) return `cut ${i}: unknown camera "${c && c.camera}"`;
    if (!Number.isFinite(c.start) || !Number.isFinite(c.end)) return `cut ${i}: start and end must be numbers`;
    if (!(c.end > c.start)) return `cut ${i}: end must be after start`;
    if (c.start > cursor) return `cut ${i}: gap from ${cursor} to ${c.start}`;
    if (c.start < cursor) return `cut ${i}: overlaps the previous cut (starts ${c.start}, previous ended ${cursor})`;
    cursor = c.end;
  }
  if (cursor !== duration) return cursor < duration ? `cuts end at ${cursor}, before the clip ends at ${duration}` : `cuts run to ${cursor}, past the clip end at ${duration}`;
  return null;
}

export function createShoot({ duration = 10, fps = 24, cameras = [], cuts = [] } = {}) {
  if (!Number.isInteger(fps) || fps < 1 || fps > MAX_FPS) throw new Error(`fps must be an integer 1..${MAX_FPS}`);
  for (const c of cameras) { const e = validateCamera(c); if (e) throw new Error(e); }
  if (new Set(cameras.map((c) => c.id)).size !== cameras.length) throw new Error('camera ids must be unique');
  const e = validateCutList(cuts, cameras, duration);
  if (e) throw new Error(e);
  for (const c of cuts) if (!cameras.find((x) => x.id === c.camera).keyframes.length) throw new Error(`camera ${c.camera} is cut to but has no keyframes`);
  return { duration, fps, frames: Math.round(duration * fps), cameras: cameras.map((c) => ({ ...c })), cuts: cuts.map((c) => ({ ...c })) };
}

// Time snaps to the frame grid: frame = floor(t*fps), clamped to the clip. The state is evaluated at that frame's time.
export function stateAtFrame(shoot, frame) {
  if (!Number.isInteger(frame)) throw new Error('frame must be an integer');
  const f = clamp(frame, 0, shoot.frames - 1);
  const t = f / shoot.fps;
  const cut = shoot.cuts.find((c) => f >= Math.round(c.start * shoot.fps) && f < Math.round(c.end * shoot.fps));
  const camera = shoot.cameras.find((c) => c.id === cut.camera);
  return { frame: f, t, camera: camera.id, cut, ...sampleCamera(camera, t) };
}
export function stateAt(shoot, t) {
  if (!Number.isFinite(t)) throw new Error('t must be a number');
  return stateAtFrame(shoot, Math.floor(t * shoot.fps + 1e-9));
}

// A ready 3-camera, 10-second clip (4 s wide, 3 s medium, 3 s close) as a starting point.
export function threeCameraShoot({ fps = 24 } = {}) {
  const kf = (t, p, tg, fl) => ({ t, position: p, target: tg, focalLength: fl });
  const cameras = [
    createCamera({ id: 'cam-wide', focalLength: 24, keyframes: [kf(0, [-20, 8, 20], [0, 1, 0], 24), kf(4, [-10, 6, 15], [0, 1, 0], 24)] }),
    createCamera({ id: 'cam-mid', focalLength: 35, interpolation: 'ease', keyframes: [kf(4, [6, 2, 8], [0, 1.5, 0], 35), kf(7, [3, 2, 6], [0, 1.5, 0], 50)] }),
    createCamera({ id: 'cam-close', focalLength: 85, aperture: 'f/1.8', interpolation: 'ease', keyframes: [kf(7, [1.5, 1.6, 3], [0, 1.6, 0], 85), kf(10, [1, 1.6, 2.5], [0, 1.6, 0], 100)] })
  ];
  return createShoot({ duration: 10, fps, cameras, cuts: [{ camera: 'cam-wide', start: 0, end: 4 }, { camera: 'cam-mid', start: 4, end: 7 }, { camera: 'cam-close', start: 7, end: 10 }] });
}
