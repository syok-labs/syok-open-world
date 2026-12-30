// Scene Builder package P5 (GLB import): the person's own textured models in the main scene. Pure: no DOM, no three.js, no network, no storage.
// World file: build layer items { id, kind:'model', position, rotationY?, scale?, stand?, model: { hash, name, size, bounds?, base? } }.
//   clip = which of the model's own movements plays (0 = the first), in the view, the preview, the recording and the GLB export. Without it
//   the model stands still, so worlds saved before this look as they did.
//   hash = SHA-256 of the stored GLB (the model's id); bounds = [width, height, depth] in metres at scale 1; base = the bottom centre of the
//   model in its own coordinates (what is put at `position`); stand = id of a cast person this model stands in for.
//   An item may carry origin: { from: 'polyhaven', id, size } (polyhaven-refs.mjs) or { from: 'sketchfab', id, author, licence, name }
//   (sketchfab-refs.mjs), or { from: 'syok', id, author, licence: 'by', name } (community-refs.mjs): where the file came from, so it can be
//   downloaded again, and for Sketchfab and the Syok Community who must be credited.
//   Or { from: 'fab', name } (fab-refs.mjs): a file the person downloaded from Fab. It is never fetched, and ./leaving.mjs keeps it from
//   being passed on.
// The world holds only this description; the file's bytes stay in this browser (through the clip store). A world without models loads unchanged.
import { swayError } from './sway.mjs';
import { checkOrigin as checkPolyhavenOrigin } from './polyhaven-refs.mjs';
import { SKETCHFAB, checkSketchfabOrigin } from './sketchfab-refs.mjs';
import { FAB, checkFabOrigin } from './fab-refs.mjs';
import { SYOK, checkSyokOrigin } from './community-refs.mjs';

export const checkOrigin = (o) => (o?.from === SKETCHFAB ? checkSketchfabOrigin(o) : o?.from === SYOK ? checkSyokOrigin(o) : o?.from === FAB ? checkFabOrigin(o) : checkPolyhavenOrigin(o));

export const MODEL_KIND = 'model';
export const MAX_MODEL_BYTES = 50 * 1024 * 1024;
export const MAX_TRIANGLES = 1_000_000;
export const MIN_SCALE = 0.001, MAX_SCALE = 1000;
export const MAX_CLIP = 999;
const goodClip = (v) => Number.isInteger(v) && v >= 0 && v <= MAX_CLIP;
const MAX_NAME = 120, MAX_COORD = 1000;

// An item of kind "model" with no `model` field is an ordinary free-form item from an older world.
export const isModelItem = (item) => !!item && item.kind === MODEL_KIND && item.model !== undefined;
export const modelItems = (world) => (world?.layers?.build?.items ?? []).filter(isModelItem);
// A cast person drawn as an imported model (item.model = its hash, item.modelInfo = name, size, origin), in the shape of a model item.
export const personModelItems = (world) => (world?.layers?.cast?.items ?? []).filter((c) => c?.kind === 'person' && typeof c.model === 'string').map((c) => ({
  id: c.id, kind: MODEL_KIND, person: true, model: { hash: c.model, name: c.modelInfo?.name ?? `3D person of ${c.name ?? c.id}`, size: c.modelInfo?.size ?? 0 }, ...(c.modelInfo?.origin ? { origin: c.modelInfo.origin } : {}) }));
// EVERY imported model the world uses. Whatever carries, lists, credits or keeps model files asks this, so a person's model is never forgotten.
export const usedModels = (world) => [...modelItems(world), ...personModelItems(world)];
// The id the model's bytes are kept under in the clip store: it comes from the hash, so the same file is kept once and found again.
export const modelClipId = (hash) => `clip-${String(hash).slice(0, 32)}`;

const num3 = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const goodScale = (v) => Number.isFinite(v) && v >= MIN_SCALE && v <= MAX_SCALE;

// Returns null when valid, otherwise a plain error message.
export function validateModelItem(it) {
  const m = it.model;
  if (!m || typeof m !== 'object') return 'model must be an object';
  if (typeof m.hash !== 'string' || !/^[0-9a-f]{64}$/.test(m.hash)) return 'model hash must be 64 hex characters';
  if (typeof m.name !== 'string' || !m.name || m.name.length > MAX_NAME) return `model name must be text of at most ${MAX_NAME} characters`;
  if (!Number.isInteger(m.size) || m.size <= 0) return 'model size must be a number of bytes';
  if (m.bounds !== undefined && !(num3(m.bounds) && m.bounds.every((v) => v >= 0))) return 'model bounds must be three sizes in metres';
  if (m.base !== undefined && !num3(m.base)) return 'model base must be [x, y, z] numbers';
  if (it.scale !== undefined && !(Number.isFinite(it.scale) && it.scale > 0)) return 'model scale must be above 0';
  if (it.stand !== undefined && !(typeof it.stand === 'string' && it.stand)) return 'model stand must be the id of a cast person';
  if (it.clip !== undefined && !goodClip(it.clip)) return 'model clip must be the number of one of its movements';
  if (it.sway !== undefined && swayError(it.sway)) return swayError(it.sway);
  if (it.origin !== undefined && checkOrigin(it.origin)) return checkOrigin(it.origin);
  return null;
}

export function checkModelItems(layers) {
  const out = [];
  for (const [name, layer] of Object.entries(layers ?? {})) for (const it of layer?.items ?? []) { const e = isModelItem(it) ? validateModelItem(it) : null; if (e) out.push(`${name} item "${it.id}": ${e}`); }
  return out;
}

// The box around a model as it stands in the world: { id, name, center, size:[w,h,d], rotationY, ring:[[x,z]x4], y0, y1 }.
// null when it has no measured size. A stand-in (it takes a person's place and moves with them) is that person, not scenery: null too.
export function modelBox(world, it) {
  if (!isModelItem(it) || validateModelItem(it) || !it.model.bounds || !num3(it.position)) return null;
  if (it.stand && (world?.layers?.cast?.items ?? []).some((c) => c.id === it.stand)) return null;
  const k = it.scale ?? 1, size = it.model.bounds.map((v) => v * k), rotationY = Number.isFinite(it.rotationY) ? it.rotationY : 0;
  if (!size.every((v) => v > 0)) return null;
  const [x, y, z] = it.position, a = (rotationY * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => { const dx = (sx * size[0]) / 2, dz = (sz * size[2]) / 2; return [x + dx * c + dz * s, z - dx * s + dz * c]; });
  return { id: it.id, name: it.model.name, center: [x, y + size[1] / 2, z], size, rotationY, ring, y0: y, y1: y + size[1] };
}
export const modelBoxes = (world) => modelItems(world).map((it) => modelBox(world, it)).filter(Boolean);

// Internal operation place_model (registered in ops.mjs): one operation is one Undo step.
//   New model:    { op, id, model, position, rotationY?, scale?, stand?, origin?, clip? }
//   Change one:   { op, id, change: true, any of model, position, rotationY, scale, stand (null = stands in for nobody), origin (null removes it),
//                   clip (null = stands still) }
//   A different file without an origin of its own drops the old origin.
// Moving, turning and deleting also work through move_item, rotate_item and remove_item, like any other object.
const FIELDS = ['model', 'position', 'rotationY', 'scale', 'stand', 'origin', 'clip'];
export function checkPlaceModel(o) {
  if (typeof o.id !== 'string' || !o.id) return 'place_model needs id';
  const extra = Object.keys(o).find((k) => !['op', 'id', 'change', ...FIELDS].includes(k));
  if (extra) return `unknown field "${extra}"`;
  if (o.change !== undefined && o.change !== true) return 'change must be true';
  if (!o.change && (o.model === undefined || o.position === undefined)) return 'place_model needs model and position';
  if (o.change && !FIELDS.some((k) => o[k] !== undefined)) return 'place_model needs something to change';
  if (o.position !== undefined && !(num3(o.position) && o.position.every((v) => Math.abs(v) <= MAX_COORD))) return `position must be [x,y,z] numbers within ${MAX_COORD} metres`;
  if (o.rotationY !== undefined && !Number.isFinite(o.rotationY)) return 'rotationY must be a finite number (degrees)';
  if (o.scale !== undefined && !goodScale(o.scale)) return `scale must be from ${MIN_SCALE} to ${MAX_SCALE}`;
  if (o.stand !== undefined && !(o.stand === null && o.change) && !(typeof o.stand === 'string' && o.stand)) return 'stand must be the id of a cast person';
  if (o.clip !== undefined && !(o.clip === null && o.change) && !goodClip(o.clip)) return 'clip must be the number of one of the model\'s movements';
  if (o.model !== undefined) { const e = validateModelItem({ model: o.model }); if (e) return e; }
  if (o.origin !== undefined && !(o.origin === null && o.change)) { const e = checkOrigin(o.origin); if (e) return e; }
  return true;
}
export function applyPlaceModel(w, o, i) {
  const items = w.layers.build.items;
  let it = items.find((x) => x.id === o.id);
  if (o.change) {
    if (!isModelItem(it)) throw new Error(`operation ${i}: no imported model "${o.id}"`);
  } else {
    if (it) throw new Error(`operation ${i}: id "${o.id}" exists`);
    it = { id: o.id, kind: MODEL_KIND, label: 'hand_made' };
    items.push(it);
  }
  if (o.stand && !w.layers.cast.items.some((c) => c.id === o.stand && c.kind === 'person')) throw new Error(`operation ${i}: no cast person "${o.stand}"`);
  if (o.stand) for (const other of items) if (other !== it && other.stand === o.stand) delete other.stand; // one stand-in per person
  if (o.model !== undefined) {
    if (it.model && it.model.hash !== o.model.hash) { delete it.origin; delete it.clip; }
    it.model = structuredClone(o.model);
  }
  if (o.origin === null) delete it.origin; else if (o.origin !== undefined) it.origin = structuredClone(o.origin);
  if (o.position !== undefined) it.position = [...o.position];
  if (o.rotationY !== undefined) it.rotationY = ((o.rotationY % 360) + 360) % 360;
  if (o.scale !== undefined) it.scale = o.scale;
  if (o.stand === null) delete it.stand; else if (o.stand !== undefined) it.stand = o.stand;
  if (o.clip === null) delete it.clip; else if (o.clip !== undefined) it.clip = o.clip;
}

// ---- reading a file: what is it, can this page draw it, how many triangles ----
const MAGIC = 0x46546c67, JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942;
const COMPRESSED = ['KHR_draco_mesh_compression', 'KHR_texture_basisu', 'EXT_meshopt_compression', 'KHR_meshopt_compression'];
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const mb = (n) => `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`;
export const tooBigText = (size, limit = MAX_MODEL_BYTES) => (size > limit ? `That model is too large (${mb(size)}; the limit is ${mb(limit)}).` : null);
export const detailText = (triangles) => `That model is too detailed (${triangles.toLocaleString('en-US')} triangles; the limit is ${MAX_TRIANGLES.toLocaleString('en-US')}). Make it simpler first, then import it. Choose the mid or low version if there is one.`;
export const compressedText = (json) => {
  const need = (json.extensionsRequired ?? []).filter((e) => COMPRESSED.includes(e));
  return need.length ? `That model is compressed (${need.join(', ')}). This page cannot unpack it: export it without compression.` : null;
};

// { json, bin } of a GLB; throws a plain message.
export function parseGlb(bytes) {
  if (bytes.length < 20) throw new Error('That file is too short to be a 3D model.');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0, true) !== MAGIC) throw new Error('That file is not a GLB or glTF 3D model.');
  if (v.getUint32(4, true) !== 2) throw new Error('Only glTF 2.0 models can be read.');
  const jsonLen = v.getUint32(12, true);
  if (v.getUint32(16, true) !== JSON_CHUNK || 20 + jsonLen > bytes.length || v.getUint32(8, true) > bytes.length) throw new Error('That model file is damaged (it is cut short).');
  let json;
  try { json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, 20 + jsonLen))); } catch { throw new Error('That model file is damaged: its description cannot be read.'); }
  let bin = new Uint8Array(0);
  const at = 20 + jsonLen;
  if (at + 8 <= bytes.length && v.getUint32(at + 4, true) === BIN_CHUNK) {
    const len = v.getUint32(at, true);
    if (at + 8 + len > bytes.length) throw new Error('That model file is damaged (it is cut short).');
    bin = bytes.subarray(at + 8, at + 8 + len);
  }
  return { json, bin };
}
const pad4 = (n) => (n + 3) & ~3;
export function writeGlb(json, bin) {
  const text = new TextEncoder().encode(JSON.stringify(json)), jl = pad4(text.length), bl = pad4(bin.length);
  const out = new Uint8Array(20 + jl + (bl ? 8 + bl : 0)), v = new DataView(out.buffer);
  v.setUint32(0, MAGIC, true); v.setUint32(4, 2, true); v.setUint32(8, out.length, true); v.setUint32(12, jl, true); v.setUint32(16, JSON_CHUNK, true);
  out.fill(0x20, 20, 20 + jl); out.set(text, 20);
  if (bl) { v.setUint32(20 + jl, bl, true); v.setUint32(24 + jl, BIN_CHUNK, true); out.set(bin, 28 + jl); }
  return out;
}

function dataBytes(uri) {
  const m = /^data:([^,;]*)(?:;[^,;=]+=[^,;]*)*(;base64)?,/.exec(uri);
  if (!m) throw new Error('This model points at files outside itself. Export it again with everything packed inside one .glb file.');
  const body = uri.slice(m[0].length);
  let s;
  try { s = m[2] ? atob(body) : decodeURIComponent(body); } catch { throw new Error('That model file is damaged: its packed data cannot be read.'); }
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 255;
  return { type: m[1], bytes: out };
}

// Puts text-packed (data:) buffers and pictures into one binary block, so what is kept is always a plain self-contained GLB.
export function selfContained(json, bin) {
  const buffers = json.buffers ?? [], images = json.images ?? [];
  if (![...buffers, ...images].some((x) => typeof x?.uri === 'string')) return null;
  const parts = [], bases = []; let offset = 0;
  const push = (b) => { const at = offset; parts.push(b); offset += b.length; const gap = pad4(offset) - offset; if (gap) { parts.push(new Uint8Array(gap)); offset += gap; } return at; };
  for (const [i, b] of buffers.entries()) {
    const data = typeof b.uri === 'string' ? dataBytes(b.uri).bytes : i === 0 ? bin : null;
    if (!data || data.length < b.byteLength) throw new Error('That model file is damaged: part of its data is missing.');
    bases.push(push(data.subarray(0, b.byteLength)));
  }
  const views = (json.bufferViews ?? []).map((v) => ({ ...v, buffer: 0, byteOffset: (v.byteOffset ?? 0) + (bases[v.buffer] ?? 0) }));
  const pictures = images.map((img) => {
    if (typeof img.uri !== 'string') return img;
    const { uri, ...rest } = img, d = dataBytes(uri);
    views.push({ buffer: 0, byteOffset: push(d.bytes), byteLength: d.bytes.length });
    return { ...rest, mimeType: rest.mimeType ?? d.type, bufferView: views.length - 1 };
  });
  const out = new Uint8Array(offset); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return { json: { ...json, buffers: [{ byteLength: offset }], bufferViews: views, ...(json.images ? { images: pictures } : {}) }, bin: out };
}

// Triangles drawn by the model's scene (a mesh used twice counts twice).
export function countTriangles(json) {
  const meshTris = (json.meshes ?? []).map((m) => (m.primitives ?? []).reduce((n, p) => {
    const count = json.accessors?.[p.indices ?? p.attributes?.POSITION]?.count ?? 0, mode = p.mode ?? 4;
    return n + (mode === 4 ? Math.floor(count / 3) : mode === 5 || mode === 6 ? Math.max(0, count - 2) : 0);
  }, 0));
  let total = 0, visited = 0;
  const walk = (i, depth) => {
    const node = json.nodes?.[i];
    if (!node || depth > 100 || ++visited > 100000) return;
    if (node.mesh !== undefined) total += meshTris[node.mesh] ?? 0;
    for (const c of node.children ?? []) walk(c, depth + 1);
  };
  for (const r of sceneRoots(json)) walk(r, 0);
  return total;
}
export function sceneRoots(json) {
  const scene = json.scenes?.[json.scene ?? 0];
  if (scene) return scene.nodes ?? [];
  const child = new Set((json.nodes ?? []).flatMap((n) => n.children ?? []));
  return (json.nodes ?? []).map((_, i) => i).filter((i) => !child.has(i));
}

// The check before anything is kept: { ok: true, glb, triangles } (glb = the bytes to keep) or { ok: false, message }.
export function readModel(bytes, name = 'model.glb') {
  const fail = (message) => ({ ok: false, message });
  try {
    if (!/\.(glb|gltf)$/i.test(name)) return fail('Pick a .glb file (or a .gltf file with everything packed inside). Other 3D formats cannot be read here.');
    const big = tooBigText(bytes.length); if (big) return fail(big);
    let json, bin, glb = bytes;
    if (/\.gltf$/i.test(name)) {
      try { json = JSON.parse(new TextDecoder().decode(bytes)); } catch { return fail('That .gltf file is damaged: it cannot be read.'); }
      bin = new Uint8Array(0); glb = null;
    } else ({ json, bin } = parseGlb(bytes));
    if (!json || typeof json !== 'object' || !String(json.asset?.version ?? '').startsWith('2')) return fail('Only glTF 2.0 models can be read.');
    const packed = selfContained(json, bin);
    if (packed) ({ json, bin } = packed);
    if (packed || !glb) glb = writeGlb(json, bin);
    const packedText = compressedText(json); if (packedText) return fail(packedText);
    if ((json.buffers ?? []).length > 1 || (json.buffers?.[0]?.byteLength ?? 0) > bin.length) return fail('That model file is damaged: part of its data is missing.');
    const length = json.buffers?.[0]?.byteLength ?? 0;
    for (const v of json.bufferViews ?? []) if (!((v.byteOffset ?? 0) + v.byteLength <= length)) return fail('That model file is damaged: part of its data is missing.');
    for (const img of json.images ?? []) {
      const view = json.bufferViews?.[img.bufferView];
      if (!view || !IMAGE_TYPES.includes(img.mimeType)) return fail('A picture inside that model cannot be read (only PNG, JPG and WebP pictures work).');
    }
    const big2 = tooBigText(glb.length); if (big2) return fail(big2);
    const triangles = countTriangles(json);
    if (!triangles) return fail('That model has nothing to show (no triangles).');
    if (triangles > MAX_TRIANGLES) return fail(detailText(triangles));
    return { ok: true, glb, triangles };
  } catch (e) { return fail(e instanceof RangeError || e instanceof TypeError ? 'That model file is damaged.' : e.message); }
}
