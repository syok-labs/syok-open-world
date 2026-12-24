// Lighting page rules: the light list, undo history, the sky mapped to renderer values, splat colour, presets, and adding lights to a GLB.
// Pure functions, no DOM and no three.js. Metres, Y-up. Colours in state are '#rrggbb' (sRGB). Angles are degrees.
import { skyView, WEATHER } from './sky.mjs';

export const PRESET_KIND = 'syok-lighting-preset';
export const LIGHT_TYPES = ['sun', 'point', 'spot', 'area'];
export const MAX_LIGHTS = 32;
export const HISTORY_LIMIT = 100;
export const RANGES = {
  intensity: [0, 100000], position: [-10000, 10000], angle: [1, 89], size: [0.01, 1000],
  hour: [0, 24], amount: [0, 1], exposure: [-4, 4], temperature: [-1, 1], tint: [-1, 1],
};
const TYPE_NAMES = { sun: 'Sun', point: 'Point light', spot: 'Spot light', area: 'Area light' };
const HEX = /^#[0-9a-f]{6}$/i;

const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
const num = (v, range, fallback) => (Number.isFinite(v) ? clamp(v, range) : fallback);

export const defaultState = () => ({
  sky: { hour: 12, weather: 'clear', amount: 1, sunOn: true, shadows: true, color: null, exposure: 0 },
  lights: [],
  splat: { exposure: 0, temperature: 0, tint: 0 },
});

const cleanSky = (s, base) => ({
  hour: num(s?.hour, RANGES.hour, base.hour),
  weather: WEATHER.includes(s?.weather) ? s.weather : base.weather,
  amount: num(s?.amount, RANGES.amount, base.amount),
  sunOn: typeof s?.sunOn === 'boolean' ? s.sunOn : base.sunOn,
  shadows: typeof s?.shadows === 'boolean' ? s.shadows : base.shadows,
  color: s?.color === null ? null : HEX.test(s?.color) ? s.color.toLowerCase() : base.color,
  exposure: num(s?.exposure, RANGES.exposure, base.exposure),
});

const cleanLight = (l, base) => ({
  id: base.id,
  type: LIGHT_TYPES.includes(l?.type) ? l.type : base.type,
  name: typeof l?.name === 'string' && l.name.trim() ? l.name.trim().slice(0, 60) : base.name,
  color: HEX.test(l?.color) ? l.color.toLowerCase() : base.color,
  intensity: num(l?.intensity, RANGES.intensity, base.intensity),
  position: [0, 1, 2].map((k) => num(l?.position?.[k], RANGES.position, base.position[k])),
  angle: num(l?.angle, RANGES.angle, base.angle),
  size: num(l?.size, RANGES.size, base.size),
});

const cleanSplat = (s, base) => ({
  exposure: num(s?.exposure, RANGES.exposure, base.exposure),
  temperature: num(s?.temperature, RANGES.temperature, base.temperature),
  tint: num(s?.tint, RANGES.tint, base.tint),
});

// Where a new light goes and how strong it is, from the model's size: point and spot light fall off with distance squared.
export function lightDefaults(type, frame = { center: [0, 0, 0], radius: 1 }) {
  const r = Math.max(frame.radius || 1, 0.05), [x, y, z] = frame.center;
  const d2 = (0.5 ** 2 + 0.6 ** 2 + 0.6 ** 2) * r * r;
  const round = (v) => Math.round(v * 1000) / 1000;
  const intensity = { sun: 2, point: round(d2 * 2), spot: round(d2 * 4), area: 8 }[type];
  return { type, name: TYPE_NAMES[type], color: '#ffd9a8', intensity, position: [round(x + 0.5 * r), round(y + 0.6 * r), round(z + 0.6 * r)], angle: 30, size: round(r) };
}

export function addLight(state, type, frame) {
  if (!LIGHT_TYPES.includes(type)) return { ok: false, message: `Unknown light type "${type}".` };
  if (state.lights.length >= MAX_LIGHTS) return { ok: false, message: `There can be at most ${MAX_LIGHTS} lights.` };
  let n = 1; while (state.lights.some((l) => l.id === `light-${n}`)) n++;
  const base = lightDefaults(type, frame);
  let name = base.name, k = 2;
  while (state.lights.some((l) => l.name === name)) name = `${base.name} ${k++}`;
  const light = { id: `light-${n}`, ...base, name };
  return { ok: true, id: light.id, state: { ...state, lights: [...state.lights, light] } };
}

export const updateLight = (state, id, patch) => ({ ...state, lights: state.lights.map((l) => (l.id === id ? cleanLight({ ...l, ...patch }, l) : l)) });
export const removeLight = (state, id) => ({ ...state, lights: state.lights.filter((l) => l.id !== id) });
export const updateSky = (state, patch) => ({ ...state, sky: cleanSky({ ...state.sky, ...patch }, state.sky) });
export const updateSplat = (state, patch) => ({ ...state, splat: cleanSplat({ ...state.splat, ...patch }, state.splat) });

// Undo and redo of whole states. push() ignores a state equal to the present one, so a click that changed nothing adds no step.
export function createHistory(first) {
  let past = [], present = first, future = [];
  return {
    get state() { return present; },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    push(next) {
      if (JSON.stringify(next) === JSON.stringify(present)) return false;
      past = [...past, present].slice(-HISTORY_LIMIT); present = next; future = []; return true;
    },
    undo() { if (!past.length) return present; future = [present, ...future]; present = past[past.length - 1]; past = past.slice(0, -1); return present; },
    redo() { if (!future.length) return present; past = [...past, present]; present = future[0]; future = future.slice(1); return present; },
    reset(next) { past = []; future = []; present = next; },
  };
}

const hex = (c) => '#' + c.map((v) => Math.round(clamp(v, [0, 1]) * 255).toString(16).padStart(2, '0')).join('');

// The sky settings as the values the renderer and the GLB export use. Sun and ambient come from src/sky.mjs; the factors turn its 0..1 into light strengths.
export function skyLighting(sky) {
  const v = skyView({ hour: sky.hour, weather: sky.weather, amount: sky.amount });
  return {
    direction: v.direction, elevationDeg: v.elevationDeg,
    sunColor: hex(v.sunColor), sunIntensity: sky.sunOn ? Math.round(v.sunIntensity * 3 * 1000) / 1000 : 0,
    ambientColor: hex(v.ambient), ambientIntensity: 1.6,
    background: sky.color ?? v.backgroundHex, fogDensity: v.fogDensity,
  };
}

// The colour a splat is multiplied by. Splats keep their captured light: this only brightens, darkens and shifts colour.
export function splatTint({ exposure = 0, temperature = 0, tint = 0 } = {}) {
  const gain = 2 ** clamp(exposure, RANGES.exposure);
  const t = clamp(temperature, RANGES.temperature), g = clamp(tint, RANGES.tint);
  return [1 + 0.3 * t, 1 - 0.25 * g, 1 - 0.3 * t].map((v) => Math.round(v * gain * 10000) / 10000);
}

export const serializePreset = (state) => JSON.stringify({ kind: PRESET_KIND, version: 1, sky: state.sky, lights: state.lights, splat: state.splat }, null, 2) + '\n';

export function parsePreset(text) {
  let data;
  try { data = JSON.parse(text); } catch { return { ok: false, message: 'That file is not a lighting preset: it is not valid JSON.' }; }
  if (!data || data.kind !== PRESET_KIND || data.version !== 1 || !Array.isArray(data.lights)) return { ok: false, message: 'That file is not a lighting preset saved by this page.' };
  if (data.lights.length > MAX_LIGHTS) return { ok: false, message: `That preset has more than ${MAX_LIGHTS} lights.` };
  const base = defaultState();
  const lights = [];
  for (const l of data.lights) {
    if (!LIGHT_TYPES.includes(l?.type)) return { ok: false, message: 'That preset holds a light of an unknown type.' };
    lights.push(cleanLight(l, { id: `light-${lights.length + 1}`, ...lightDefaults(l.type) }));
  }
  return { ok: true, state: { sky: cleanSky(data.sky, base.sky), lights, splat: cleanSplat(data.splat, base.splat) } };
}

// ---- GLB: read the JSON, and add lights (KHR_lights_punctual) without touching anything else in the file ----
const EXT = 'KHR_lights_punctual';
const MAGIC = 0x46546c67, JSON_CHUNK = 0x4e4f534a;

export function readGlb(bytes) {
  const fail = (message) => ({ ok: false, message });
  if (!(bytes instanceof Uint8Array) || bytes.length < 20) return fail('That file is too short to be a GLB model.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== MAGIC) return fail('That file is not a GLB model (binary glTF).');
  if (view.getUint32(4, true) !== 2) return fail('Only glTF 2.0 GLB files can be read.');
  const length = view.getUint32(12, true);
  if (view.getUint32(16, true) !== JSON_CHUNK || 20 + length > bytes.length) return fail('That GLB file is damaged.');
  let json;
  try { json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length))); } catch { return fail('That GLB file is damaged: its description is not valid JSON.'); }
  const outside = [...(json.buffers ?? []), ...(json.images ?? [])].some((x) => typeof x.uri === 'string' && !x.uri.startsWith('data:'));
  if (outside) return fail('That GLB points at files outside itself. Export it again with everything packed inside.');
  const packed = [...(json.buffers ?? []), ...(json.images ?? [])].some((x) => typeof x.uri === 'string');
  if (packed) return fail('That GLB holds text-encoded data, which this page does not read. Export it again as a binary GLB.');
  const need = (json.extensionsRequired ?? []).filter((e) => ['KHR_draco_mesh_compression', 'KHR_texture_basisu', 'EXT_meshopt_compression'].includes(e));
  if (need.length) return fail(`That GLB is compressed (${need.join(', ')}). This page cannot unpack it: export it without compression.`);
  return { ok: true, json, rest: bytes.subarray(20 + length) };
}

function writeGlb(json, rest) {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const length = Math.ceil(text.length / 4) * 4;
  const out = new Uint8Array(20 + length + rest.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, MAGIC, true); view.setUint32(4, 2, true); view.setUint32(8, out.length, true);
  view.setUint32(12, length, true); view.setUint32(16, JSON_CHUNK, true);
  out.fill(0x20, 20, 20 + length); out.set(text, 20); out.set(rest, 20 + length);
  return out;
}

const linear = (color) => [1, 3, 5].map((i) => { const x = parseInt(color.slice(i, i + 2), 16) / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });

// Rotation that turns the light's forward direction (-Z) to `dir`.
export function aimQuaternion(dir) {
  const len = Math.hypot(...dir);
  if (!len) return [0, 0, 0, 1];
  const [x, y, z] = dir.map((v) => v / len);
  if (z > 0.999999) return [0, 1, 0, 0];
  const q = [y, -x, 0, 1 - z]; // cross((0,0,-1), d) and 1 + dot
  const n = Math.hypot(...q);
  return q.map((v) => v / n);
}

// The lights to write to a file: the sky sun (if on) and every added light except area lights, which glTF cannot hold.
export function exportLights(state, center = [0, 0, 0]) {
  const sky = skyLighting(state.sky), out = [];
  if (sky.sunIntensity > 0) out.push({ type: 'sun', name: 'Sky sun', color: sky.sunColor, intensity: sky.sunIntensity, position: center, direction: sky.direction.map((v) => -v), fromSky: true });
  for (const l of state.lights) if (l.type !== 'area') out.push({ ...l, direction: l.position.map((v, k) => center[k] - v) });
  return { lights: out, skipped: state.lights.filter((l) => l.type === 'area').map((l) => l.name) };
}

const isOurs = (node) => node?.extras?.syokLighting !== undefined;

// Returns the GLB with our lights in it. Lights this page wrote before are replaced; the file's own lights, meshes, materials and textures stay.
export function addLightsToGlb(bytes, lights) {
  const read = readGlb(bytes);
  if (!read.ok) return read;
  const { json, rest } = read;
  const nodes = json.nodes ?? [];
  const defs = [...(json.extensions?.[EXT]?.lights ?? [])];
  // Nodes this page added earlier are always appended at the end with no children, so they can be cut off without renumbering anything else.
  let keep = nodes.length; while (keep > 0 && isOurs(nodes[keep - 1])) keep--;
  const cut = nodes.slice(keep);
  const dead = new Set(cut.map((n) => n.extensions?.[EXT]?.light));
  nodes.length = keep;
  while (defs.length && dead.has(defs.length - 1)) defs.pop();
  for (const scene of json.scenes ?? []) scene.nodes = (scene.nodes ?? []).filter((i) => i < keep);
  if (!json.scenes?.length) { json.scenes = [{ nodes: [] }]; json.scene = 0; }
  const scene = json.scenes[json.scene ?? 0];
  for (const l of lights) {
    const def = { name: l.name, type: l.type === 'sun' ? 'directional' : l.type, color: linear(l.color), intensity: l.intensity };
    if (def.type === 'spot') def.spot = { innerConeAngle: (l.angle * 0.8 * Math.PI) / 180, outerConeAngle: (l.angle * Math.PI) / 180 };
    const node = { name: l.name, translation: [...l.position], extensions: { [EXT]: { light: defs.length } }, extras: { syokLighting: { type: l.type, color: l.color, angle: l.angle ?? 30, size: l.size ?? 1, fromSky: !!l.fromSky } } };
    if (def.type !== 'point') node.rotation = aimQuaternion(l.direction);
    defs.push(def); scene.nodes.push(nodes.length); nodes.push(node);
  }
  json.nodes = nodes;
  if (!scene.nodes.length) delete scene.nodes;
  json.extensions = { ...json.extensions };
  if (defs.length) {
    json.extensions[EXT] = { lights: defs };
    json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), EXT])];
  } else {
    delete json.extensions[EXT];
    json.extensionsUsed = (json.extensionsUsed ?? []).filter((e) => e !== EXT);
    if (!json.extensionsUsed.length) delete json.extensionsUsed;
  }
  if (!Object.keys(json.extensions).length) delete json.extensions;
  if (!json.nodes.length) delete json.nodes;
  return { ok: true, bytes: writeGlb(json, rest), count: lights.length };
}

// Takes our own lights back out of a file that this page wrote, so opening it again gives editable lights and not two copies.
export function takeLightsFromGlb(bytes) {
  const read = readGlb(bytes);
  if (!read.ok) return read;
  const found = [];
  for (const n of read.json.nodes ?? []) {
    if (!isOurs(n)) continue;
    const e = n.extras.syokLighting, def = read.json.extensions?.[EXT]?.lights?.[n.extensions?.[EXT]?.light];
    if (e?.fromSky || !def || !LIGHT_TYPES.includes(e?.type)) continue;
    const base = { id: `light-${found.length + 1}`, ...lightDefaults(e.type) };
    found.push(cleanLight({ type: e.type, name: n.name, color: e.color, intensity: def.intensity, position: n.translation, angle: e.angle, size: e.size }, base));
    if (found.length === MAX_LIGHTS) break;
  }
  const clean = addLightsToGlb(bytes, []);
  return { ok: true, lights: found, bytes: clean.bytes };
}
