// View Maker page: the pure rules. No DOM, no three.js, no network, no storage.
// A "camera" is { number, position: [x, y, z], target: [x, y, z] } in the splat's world. Each one gives one PNG view of the splat.

export const MAX_CAMERAS = 8;
export const VIEW_WIDTH = 1920, VIEW_HEIGHT = 1080;      // size of a saved view
export const CAMERAS_KEY = 'view-maker:cameras';         // name in frame.keep
export const MAX_KEPT_FILES = 20;
export const PITCH_LIMIT = (89 * Math.PI) / 180;

const vec = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const goodCamera = (c) => !!c && Number.isInteger(c.number) && c.number >= 1 && c.number <= MAX_CAMERAS && vec(c.position) && vec(c.target);

// The lowest free number, so names stay "View 1" to "View 8" after removals.
export function addCamera(list, { position, target } = {}) {
  if (!vec(position) || !vec(target)) return { ok: false, message: 'That camera has no usable position.', list };
  if (list.length >= MAX_CAMERAS) return { ok: false, message: `There are already ${MAX_CAMERAS} cameras. Remove one first.`, list };
  if (Math.hypot(...position.map((v, i) => target[i] - v)) < 1e-6) return { ok: false, message: 'The camera and the spot it looks at are the same place.', list };
  let number = 1;
  while (list.some((c) => c.number === number)) number++;
  const camera = { number, position: [...position], target: [...target] };
  return { ok: true, camera, list: [...list, camera].sort((a, b) => a.number - b.number) };
}
export const removeCamera = (list, number) => list.filter((c) => c.number !== number);
export const viewName = (camera) => `View ${camera.number}`;

// "My Kitchen (2).ply" + View 3 -> "my-kitchen-2-view-3.png"
export function viewFileName(splatName, camera) {
  const stem = String(splatName ?? '').replace(/\.[A-Za-z0-9]+$/, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'splat';
  return `${stem}-view-${camera.number}.png`;
}

// Turning the splat upright (half a turn about x) takes the cameras with it, so each still shows the same thing.
export const flipPoint = ([x, y, z]) => [x, 0 - y, 0 - z];
export const flipCameras = (list) => list.map((c) => ({ ...c, position: flipPoint(c.position), target: flipPoint(c.target) }));

// ---------- what the browser remembers: cameras per splat file (never the splat itself) ----------
export const fileKey = (fileName, count) => `${fileName}|${count}`;
function parseStore(text) {
  try { const v = JSON.parse(text ?? '[]'); return Array.isArray(v) ? v.filter((e) => e && typeof e.key === 'string') : []; } catch { return []; }
}
export function readKept(text, key) {
  const e = parseStore(text).find((x) => x.key === key);
  const seen = new Set(), cameras = [];
  for (const c of Array.isArray(e?.cameras) ? e.cameras : []) {
    if (goodCamera(c) && !seen.has(c.number)) { seen.add(c.number); cameras.push({ number: c.number, position: [...c.position], target: [...c.target] }); }
  }
  return { cameras: cameras.sort((a, b) => a.number - b.number), flipped: e?.flipped === true };
}
export function writeKept(text, key, { cameras, flipped }) {
  const rest = parseStore(text).filter((x) => x.key !== key);
  const entry = cameras.length || flipped ? [{ key, cameras, flipped: !!flipped }] : [];
  return JSON.stringify([...entry, ...rest].slice(0, MAX_KEPT_FILES));
}

// ---------- the photo check, as lines for the page ----------
export function gateLines(job) {
  if (!job) return [];
  if (!job.ok) return job.refusals.map((r) => ({ level: 'stop', text: r.message }));
  return [...job.gate.problems.map((p) => ({ level: p.severity === 'stop' ? 'stop' : 'note', text: p.message })), ...job.gate.advice.map((text) => ({ level: 'note', text }))];
}
export function gateSummary(job, count) {
  if (!job) return '';
  const checked = `Checked ${count} photo${count === 1 ? '' : 's'} on this device. Nothing was sent.`;
  const stops = gateLines(job).filter((l) => l.level === 'stop').length;
  return job.ok ? `${checked} The checks passed.` : `${checked} Not ready: ${stops} problem${stops === 1 ? '' : 's'} to fix.`;
}

// ---------- fly controls ----------
// keys: a set of lower-case letters held down. -> [right, up, forward], each -1, 0 or 1.
export function moveAxes(keys) {
  const axis = (plus, minus) => (keys.has(plus) ? 1 : 0) - (keys.has(minus) ? 1 : 0);
  return [axis('d', 'a'), axis('e', 'q'), axis('w', 's')];
}
// yaw 0 looks along -z; positive yaw turns left; positive pitch looks up.
export const directionOf = (yaw, pitch) => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
export function anglesOf([x, y, z]) {
  const len = Math.hypot(x, y, z) || 1;
  return { yaw: Math.atan2(-x, -z), pitch: Math.asin(Math.max(-1, Math.min(1, y / len))) };
}
export const look = ({ yaw, pitch }, dx, dy, speed = 0.005) => ({ yaw: yaw + dx * speed, pitch: Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch + dy * speed)) });
