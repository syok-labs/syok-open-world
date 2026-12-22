// Export package (Phase 2): camera-path file writer + validator, package manifest, per-model prompt profiles.
// Pure functions, no DOM, no network, no dependencies. Errors are plain messages.

// ---------- camera-path file ----------
export const CAMERA_PATH_SCHEMA_VERSION = 1;
export const CAMERA_PATH_UNITS = 'metres';
export const MAX_FPS = 120;
export const MAX_FRAMES = 36000;   // 5 minutes at 120 fps
export const MAX_CAMERAS = 16;
export const LENS_MIN = 1;         // focal length, mm (clamped)
export const LENS_MAX = 1000;
const NUM_DECIMALS = 6;

const isId = (s) => typeof s === 'string' && s.length > 0 && s.length <= 64;
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const isVec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(isNum);
const round = (n) => { const r = Math.round(n * 10 ** NUM_DECIMALS) / 10 ** NUM_DECIMALS; return r === 0 ? 0 : r; }; // no -0
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// cameras: [{ id, name?, focalLength? }]   frames: [{ frame, camera, position:[x,y,z], rotation:[pan,tilt,roll] degrees, focalLength? }]
// Output is deterministic: cameras and frames are sorted, numbers rounded to 6 decimals, keys in a fixed order.
export function buildCameraPath({ fps, cameras, frames } = {}) {
  if (!Number.isInteger(fps) || fps < 1 || fps > MAX_FPS) throw new Error(`fps must be an integer 1..${MAX_FPS}`);
  if (!Array.isArray(cameras) || cameras.length < 1 || cameras.length > MAX_CAMERAS) throw new Error(`cameras must be a list of 1..${MAX_CAMERAS}`);
  if (!Array.isArray(frames) || frames.length > MAX_FRAMES) throw new Error(`frames must be a list of at most ${MAX_FRAMES}`);
  const camIds = new Set();
  const cams = cameras.map((c) => {
    if (!c || !isId(c.id)) throw new Error('every camera needs an id of 1..64 characters');
    if (camIds.has(c.id)) throw new Error(`duplicate camera id "${c.id}"`);
    camIds.add(c.id);
    if (c.focalLength !== undefined && !isNum(c.focalLength)) throw new Error(`camera "${c.id}": focalLength must be a number`);
    const out = { id: c.id, name: typeof c.name === 'string' ? c.name : c.id };
    out.focalLength = round(clamp(c.focalLength ?? 35, LENS_MIN, LENS_MAX));
    return out;
  }).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const seen = new Set();
  const list = frames.map((f, i) => {
    if (!f || typeof f !== 'object') throw new Error(`frame #${i} is not an object`);
    if (!Number.isInteger(f.frame) || f.frame < 0) throw new Error(`frame #${i}: frame must be an integer >= 0`);
    if (!camIds.has(f.camera)) throw new Error(`frame #${i}: unknown camera "${f.camera}"`);
    if (!isVec3(f.position)) throw new Error(`frame #${i}: position must be [x,y,z] numbers`);
    if (!isVec3(f.rotation)) throw new Error(`frame #${i}: rotation must be [pan,tilt,roll] numbers`);
    if (f.focalLength !== undefined && !isNum(f.focalLength)) throw new Error(`frame #${i}: focalLength must be a number`);
    const key = `${f.camera}\u0000${f.frame}`;
    if (seen.has(key)) throw new Error(`duplicate state for camera "${f.camera}" at frame ${f.frame}`);
    seen.add(key);
    const cam = cams.find((c) => c.id === f.camera);
    return { camera: f.camera, frame: f.frame, position: f.position.map(round), rotation: f.rotation.map(round), focalLength: round(clamp(f.focalLength ?? cam.focalLength, LENS_MIN, LENS_MAX)) };
  }).sort((a, b) => a.frame - b.frame || (a.camera < b.camera ? -1 : a.camera > b.camera ? 1 : 0));
  return { schemaVersion: CAMERA_PATH_SCHEMA_VERSION, fps, units: CAMERA_PATH_UNITS, cameras: cams, frames: list };
}

export const serializeCameraPath = (path) => JSON.stringify(path, null, 2) + '\n';

// Returns null when valid, else a plain reason. Accepts an object or a JSON string.
export function validateCameraPath(input) {
  let p = input;
  if (typeof input === 'string') { try { p = JSON.parse(input); } catch { return 'not valid JSON'; } }
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'camera path is not an object';
  if (p.schemaVersion !== CAMERA_PATH_SCHEMA_VERSION) return `unsupported schemaVersion ${JSON.stringify(p.schemaVersion)} (expected ${CAMERA_PATH_SCHEMA_VERSION})`;
  if (!Number.isInteger(p.fps) || p.fps < 1 || p.fps > MAX_FPS) return `fps must be an integer 1..${MAX_FPS}`;
  if (p.units !== CAMERA_PATH_UNITS) return `units must be "${CAMERA_PATH_UNITS}"`;
  if (!Array.isArray(p.cameras) || p.cameras.length < 1 || p.cameras.length > MAX_CAMERAS) return `cameras must be a list of 1..${MAX_CAMERAS}`;
  const ids = new Set();
  for (const c of p.cameras) {
    if (!c || !isId(c.id)) return 'every camera needs an id of 1..64 characters';
    if (ids.has(c.id)) return `duplicate camera id "${c.id}"`;
    ids.add(c.id);
    if (!isNum(c.focalLength) || c.focalLength < LENS_MIN || c.focalLength > LENS_MAX) return `camera "${c.id}": focalLength must be ${LENS_MIN}..${LENS_MAX}`;
  }
  if (!Array.isArray(p.frames) || p.frames.length > MAX_FRAMES) return `frames must be a list of at most ${MAX_FRAMES}`;
  const seen = new Set();
  let prev = -1;
  for (let i = 0; i < p.frames.length; i++) {
    const f = p.frames[i];
    if (!f || typeof f !== 'object') return `frame #${i} is not an object`;
    if (!Number.isInteger(f.frame) || f.frame < 0) return `frame #${i}: frame must be an integer >= 0`;
    if (!ids.has(f.camera)) return `frame #${i}: unknown camera "${f.camera}"`;
    if (!isVec3(f.position)) return `frame #${i}: position must be [x,y,z] numbers`;
    if (!isVec3(f.rotation)) return `frame #${i}: rotation must be [pan,tilt,roll] numbers`;
    if (!isNum(f.focalLength) || f.focalLength < LENS_MIN || f.focalLength > LENS_MAX) return `frame #${i}: focalLength must be ${LENS_MIN}..${LENS_MAX}`;
    const key = `${f.camera}\u0000${f.frame}`;
    if (seen.has(key)) return `duplicate state for camera "${f.camera}" at frame ${f.frame}`;
    seen.add(key);
    if (f.frame < prev) return `frames are not in ascending order at #${i}`;
    prev = f.frame;
  }
  return null;
}

// ---------- package manifest ----------
export const MANIFEST_SCHEMA_VERSION = 1;
export const REQUIRED_ROLES = ['whitebox_clip', 'depth_pass', 'camera_path', 'credits'];
export const OPTIONAL_ROLES = ['still', 'prompt'];
export const ROLES = [...REQUIRED_ROLES, ...OPTIONAL_ROLES];
export const MAX_NAME = 100;
export const MAX_FILES = 200;
const NAME_RE = /^[A-Za-z0-9 ._-]+$/;

// Returns null when ok, else a plain reason. Letters, digits, space, . _ - only; so no / \ : or other separators.
export function checkFileName(name) {
  if (typeof name !== 'string' || name.length === 0) return 'file name must be a non-empty string';
  if (name.length > MAX_NAME) return `file name is longer than ${MAX_NAME} characters`;
  if (!NAME_RE.test(name)) return `file name "${name}" may only use letters, digits, space, . _ -`;
  if (name !== name.trim()) return `file name "${name}" must not start or end with a space`;
  if (/^\.+$/.test(name)) return `file name "${name}" is not allowed`;
  return null;
}

// files: [{ name, role }]. Duplicates are compared case-insensitively (safe on case-insensitive disks).
export function validateManifest(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return 'manifest is not an object';
  if (m.schemaVersion !== MANIFEST_SCHEMA_VERSION) return `unsupported schemaVersion ${JSON.stringify(m.schemaVersion)}`;
  if (!Array.isArray(m.files) || m.files.length > MAX_FILES) return `files must be a list of at most ${MAX_FILES}`;
  const names = new Set(), count = {};
  for (const f of m.files) {
    if (!f || typeof f !== 'object') return 'a file entry is not an object';
    const e = checkFileName(f.name);
    if (e) return e;
    if (!ROLES.includes(f.role)) return `file "${f.name}": unknown role "${f.role}" (allowed: ${ROLES.join(', ')})`;
    const k = f.name.toLowerCase();
    if (names.has(k)) return `duplicate file name "${f.name}"`;
    names.add(k);
    count[f.role] = (count[f.role] ?? 0) + 1;
  }
  for (const r of REQUIRED_ROLES) if (!count[r]) return `missing required file with role "${r}"`;
  for (const r of ['whitebox_clip', 'depth_pass', 'camera_path', 'credits', 'prompt']) if (count[r] > 1) return `role "${r}" may appear only once`;
  return null;
}

export function buildManifest({ shoot, files } = {}) {
  if (typeof shoot !== 'string' || shoot.length === 0 || shoot.length > MAX_NAME) throw new Error(`shoot must be a name of 1..${MAX_NAME} characters`);
  if (!Array.isArray(files)) throw new Error('files must be a list');
  const m = { schemaVersion: MANIFEST_SCHEMA_VERSION, shoot, files: files.map((f) => ({ name: f?.name, role: f?.role })).sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) };
  const e = validateManifest(m);
  if (e) throw new Error(e);
  return m;
}

// ---------- per-model prompt profiles ----------
// Honesty rule: a field's value is only given if the repo or docs state it. Everything else is { value: null, unverified: true }.
// Nothing here is a claim about what a model really accepts. The repo (docs/*.md, PLAN.md) does not hold any model's limits,
// and Blockout's own built-in profile table is not copied into this repo, so every limit below is unknown.
const U = () => ({ value: null, unverified: true });
const profile = (id, name, source) => ({
  id, name, source,
  maxPromptChars: U(), maxDurationSeconds: U(), aspectRatios: U(), resolutions: U(),
  acceptsCameraPathFile: U(), acceptsReferenceImages: U(), cameraWording: U(),
});
export const PROFILES = {
  generic: profile('generic', 'Generic video model', 'Syok default; not tied to any model'),
  'seedance-2.0': profile('seedance-2.0', 'Seedance 2.0', 'Named in scope doc as the last built-in Blockout profile; limits not in repo'),
  'seedance-2.5': profile('seedance-2.5', 'Seedance 2.5', 'Scope doc: Blockout profiles stop at 2.0 and need a 2.5 entry; limits not in repo'),
};
export const PROFILE_IDS = Object.keys(PROFILES);

// Lists every field of a profile that is unverified, so a report or UI can say so plainly.
export function unverifiedFields(p) {
  return Object.entries(p).filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v) && v.unverified === true).map(([k]) => k);
}

// shot: { subject, action?, setting?, camera?: { move?, lensMm? }, durationSeconds?, style?, notes? }
// Returns { prompt, warnings }. Known limits are enforced only when verified; unknown ones produce a warning, never a guess.
export function buildPrompt(shot, profileOrId = 'generic') {
  const p = typeof profileOrId === 'string' ? PROFILES[profileOrId] : profileOrId;
  if (!p || typeof p !== 'object' || typeof p.id !== 'string') throw new Error(`unknown profile "${profileOrId}" (allowed: ${PROFILE_IDS.join(', ')})`);
  if (!shot || typeof shot !== 'object') throw new Error('shot must be an object');
  const text = (k) => { const v = shot[k]; if (v === undefined) return null; if (typeof v !== 'string') throw new Error(`${k} must be text`); const t = v.trim().replace(/\s+/g, ' '); return t || null; };
  const subject = text('subject');
  if (!subject) throw new Error('shot needs a subject');
  const cam = shot.camera ?? {};
  if (typeof cam !== 'object' || Array.isArray(cam)) throw new Error('camera must be an object');
  const warnings = [];
  const action = text('action'), setting = text('setting');
  const parts = [action ? `${subject} ${action}` : subject];
  if (setting) parts.push(setting);
  const camBits = [];
  if (cam.move !== undefined) { if (typeof cam.move !== 'string' || !cam.move.trim()) throw new Error('camera.move must be text'); camBits.push(cam.move.trim()); }
  if (cam.lensMm !== undefined) { if (!isNum(cam.lensMm)) throw new Error('camera.lensMm must be a number'); camBits.push(`${round(clamp(cam.lensMm, LENS_MIN, LENS_MAX))}mm lens`); }
  if (camBits.length) parts.push(`Camera: ${camBits.join(', ')}`);
  if (shot.durationSeconds !== undefined) {
    if (!isNum(shot.durationSeconds) || shot.durationSeconds <= 0) throw new Error('durationSeconds must be a positive number');
    parts.push(`Duration: ${round(shot.durationSeconds)} seconds`);
    const max = p.maxDurationSeconds;
    if (max?.unverified) warnings.push(`${p.id}: maximum duration is unverified, duration not checked`);
    else if (isNum(max?.value) && shot.durationSeconds > max.value) warnings.push(`${p.id}: duration ${shot.durationSeconds}s is over the ${max.value}s limit`);
  }
  for (const k of ['style', 'notes']) { const t = text(k); if (t) parts.push(t); }
  let prompt = parts.map((s) => (/[.!?:]$/.test(s) ? s : s + '.')).join(' ');
  const lim = p.maxPromptChars;
  if (lim?.unverified) warnings.push(`${p.id}: maximum prompt length is unverified, prompt not truncated`);
  else if (isNum(lim?.value) && prompt.length > lim.value) { prompt = prompt.slice(0, lim.value); warnings.push(`${p.id}: prompt cut to ${lim.value} characters`); }
  return { prompt, warnings };
}
