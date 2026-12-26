// View Maker page: the pure rules. No DOM, no three.js, no network, no storage.
// A "camera" is { number, position: [x, y, z], target: [x, y, z] } in the splat's (or world's) space. Each one gives one PNG view.
import { loadWorld } from './world.mjs';
import { SPLAT_KIND } from './splatlayer.mjs';
import { isModelItem } from './glbimport.mjs';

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

// ---------- opening a world (from the Templates page, from Scene Builder or from a file) ----------
// The Templates page leaves { v: 1, name, world: <text as saveWorld gives it> } under this name; View Maker reads it once and removes it.
export const PREFILL_KEY = 'view-maker:prefill';
export const MAX_WORLD_CHARS = 20_000_000;
export const MAX_PREFILL_NAME = 120;
export const NOT_A_WORLD = 'That is not a world made by Syok Open World, so nothing was opened.';
export const BAD_PREFILL = 'What was sent here is not a world this page can read, so nothing was opened.';

// World text (the format saveWorld writes) -> { ok, world } or { ok: false, message }. Never throws.
export function readWorldText(text) {
  if (typeof text !== 'string' || !text || text.length > MAX_WORLD_CHARS) return { ok: false, message: NOT_A_WORLD };
  try { return { ok: true, world: loadWorld(text) }; } catch { return { ok: false, message: NOT_A_WORLD }; }
}
// A safe file name (no folder marks, no dots at the ends) from a world's name, for the world file Scene Builder downloads.
export function worldFileName(name) {
  const base = String(name ?? '').normalize('NFKD').replace(/[^A-Za-z0-9 _-]+/g, ' ').trim().replace(/\s+/g, '-').slice(0, 60).replace(/^-+|-+$/g, '');
  return base || 'world';
}
// Strict: exactly v, name and world, each of the right type, and a world that passes validation.
export function parsePrefill(text) {
  const bad = { ok: false, message: BAD_PREFILL };
  if (typeof text !== 'string' || text.length > 2 * MAX_WORLD_CHARS) return bad;
  let o;
  try { o = JSON.parse(text); } catch { return bad; }
  if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).sort().join() !== 'name,v,world') return bad;
  if (o.v !== 1 || typeof o.name !== 'string' || !o.name.trim() || o.name.length > MAX_PREFILL_NAME) return bad;
  const r = readWorldText(o.world);
  return r.ok ? { ok: true, name: o.name.trim(), world: r.world, text: o.world } : bad;
}
// A number that changes when the world changes, so cameras are remembered for the world they were set on (FNV-1a).
export function textHash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h;
}
// What this page does not draw, as one plain sentence ('' when it draws everything).
export function notDrawn(world) {
  const items = Object.values(world.layers).flatMap((l) => l.items);
  const models = items.filter(isModelItem).length, splats = world.layers.ground.items.filter((i) => i.kind === SPLAT_KIND).length;
  const out = [];
  if (models) out.push(`${models} imported model${models === 1 ? '' : 's'}`);
  if (splats) out.push('the captured splat');
  if (world.sky?.weather === 'rain' || world.sky?.weather === 'snow') out.push(`falling ${world.sky.weather}`);
  return out.length ? `Not drawn here: ${out.join(', ')}.` : '';
}

// ---------- framing ----------
// A camera position and target from which the whole box is in the picture. azimuth is turned from +z (south) towards +x, elevation is above the ground.
// fov is the up-down angle in degrees. margin 1 touches the edges; more leaves room. Used by View Maker and the template thumbnails.
// With `points` (for example the corners of every object) the picture is fitted to and centred on those instead of the corners of one big box, so it is filled better.
export function frameBox({ min, max }, { fov = 60, aspect = 16 / 9, azimuth = 39, elevation = 27, margin = 1.08, points = null } = {}) {
  const rad = Math.PI / 180, a = azimuth * rad, e = elevation * rad;
  const dir = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];   // from the target to the camera
  const right = [Math.cos(a), 0, -Math.sin(a)];
  const up = [-Math.sin(a) * Math.sin(e), Math.cos(e), -Math.cos(a) * Math.sin(e)];
  const tanV = Math.tan((fov * rad) / 2), tanH = tanV * aspect, dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const all = points?.length ? points : Array.from({ length: 8 }, (_, n) => [0, 1, 2].map((i) => ((n >> i) & 1 ? max[i] : min[i])));
  let target = [0, 1, 2].map((i) => (min[i] + max[i]) / 2), distance = 0.5;
  const fit = () => {
    distance = 0.5;
    for (const p of all) {
      const rel = [0, 1, 2].map((i) => p[i] - target[i]), toward = dot(rel, dir);
      distance = Math.max(distance, toward + (Math.abs(dot(rel, right)) * margin) / tanH, toward + (Math.abs(dot(rel, up)) * margin) / tanV);
    }
  };
  fit();
  // move the aim so what is seen sits in the middle, then fit again
  for (let n = 0; points?.length && n < 6; n++) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of all) {
      const rel = [0, 1, 2].map((i) => p[i] - target[i]), depth = distance - dot(rel, dir), x = dot(rel, right) / depth, y = dot(rel, up) / depth;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const dx = ((x0 + x1) / 2) * distance, dy = ((y0 + y1) / 2) * distance;
    target = target.map((v, i) => v + right[i] * dx + up[i] * dy);
    fit();
  }
  return { position: target.map((v, i) => v + dir[i] * distance), target, distance };
}

// For a room: how much of each side of `box` is closed by something wall-like (thin and higher than a table), as { turn, closed 0..1 }.
// turn is the azimuth that looks in through that side.
export function closedSides(boxes, box, near = 0.8) {
  return [[0, 2, 'max', 0], [90, 0, 'max', 2], [180, 2, 'min', 0], [270, 0, 'min', 2]].map(([turn, axis, end, along]) => {
    let length = 0;
    for (const b of boxes) if (b.max[1] - b.min[1] > 1.5 && b.max[axis] - b.min[axis] < near && Math.abs(b[end][axis] - box[end][axis]) < near) length += b.max[along] - b.min[along];
    return { turn, closed: length / Math.max(0.1, box.max[along] - box.min[along]) };
  });
}
// Where to stand to see a whole world. `boxes` holds one { min, max } per thing (not the height grid).
// Frames what stands up (flat ground, roads and water may run out of the picture). A place walled on two sides or more is looked down into through its
// most open side; `cave` stands low, to look in at a mouth; `single` (a character or an animal) is framed at body height.
export function viewOf(boxes, { fov = 36, aspect = 16 / 9, single = false, cave = false } = {}) {
  const standing = boxes.filter((b) => b.max[1] > 0.3), used = standing.length ? standing : boxes;
  const box = used.length ? { min: [0, 1, 2].map((i) => Math.min(...used.map((b) => b.min[i]))), max: [0, 1, 2].map((i) => Math.max(...used.map((b) => b.max[i]))) } : { min: [-10, 0, -10], max: [10, 4, 10] };
  let azimuth = single ? 28 : cave ? 14 : 34, elevation = single ? 12 : cave ? 15 : 30;
  const sides = single || cave ? [] : closedSides(used, box);
  if (sides.filter((s) => s.closed > 0.5).length >= 2) {
    azimuth = sides.reduce((a, b) => (b.closed < a.closed - 0.01 ? b : a)).turn + 18;
    elevation = 52;
  }
  const points = [];   // the corners of each thing rather than of one big box, which would leave the picture mostly empty
  for (const b of used) for (let n = 0; n < 8; n++) points.push([0, 1, 2].map((i) => ((n >> i) & 1 ? b.max[i] : b.min[i])));
  return { ...frameBox(box, { fov, aspect, azimuth, elevation, margin: single ? 1.12 : 1.06, points }), box };
}
