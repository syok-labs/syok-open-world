// Scene Builder package P5 (GLB import): the person's own textured models in the main scene. Pure: no DOM, no three.js, no network.
// World file: build layer items { id, kind:'model', position, rotationY?, scale?, model: { hash, name, size } }.
// The world holds only this description; the file's bytes stay in this browser (through the clip store). A world without models loads unchanged.
// Seam stub: the shape is agreed and checked; the place_model operation is not built yet and is refused.
export const MODEL_KIND = 'model';
const MAX_NAME = 120;

// An item of kind "model" with no `model` field is an ordinary free-form item from an older world.
export const isModelItem = (item) => !!item && item.kind === MODEL_KIND && item.model !== undefined;

// Returns null when valid, otherwise a plain error message.
export function validateModelItem(it) {
  const m = it.model;
  if (!m || typeof m !== 'object') return 'model must be an object';
  if (typeof m.hash !== 'string' || !/^[0-9a-f]{64}$/.test(m.hash)) return 'model hash must be 64 hex characters';
  if (typeof m.name !== 'string' || !m.name || m.name.length > MAX_NAME) return `model name must be text of at most ${MAX_NAME} characters`;
  if (!Number.isInteger(m.size) || m.size <= 0) return 'model size must be a number of bytes';
  if (it.scale !== undefined && !(Number.isFinite(it.scale) && it.scale > 0)) return 'model scale must be above 0';
  return null;
}

export function checkModelItems(layers) {
  const out = [];
  for (const [name, layer] of Object.entries(layers ?? {})) for (const it of layer?.items ?? []) { const e = isModelItem(it) ? validateModelItem(it) : null; if (e) out.push(`${name} item "${it.id}": ${e}`); }
  return out;
}

// Internal operation place_model (registered in ops.mjs). Return true when the op is well formed, or a reason string.
export function checkPlaceModel() { return 'not built yet'; }
export function applyPlaceModel() {}
