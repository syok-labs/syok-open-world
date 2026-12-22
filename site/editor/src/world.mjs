import { checkSky } from './sky.mjs';
// World file format: one open JSON file, five layers, every layer labelled.
export const LAYERS = ['ground', 'build', 'cast', 'shoot', 'events'];
export const LABELS = ['captured', 'map_data', 'generated', 'hand_made'];
export const FORMAT = 'syok-open-world';
export const VERSION = 1;

export function createWorld(name = 'Untitled') {
  const layers = {};
  for (const l of LAYERS) layers[l] = { label: 'hand_made', items: [] };
  return { format: FORMAT, version: VERSION, name, layers };
}

export function validateWorld(w) {
  const errors = [];
  if (!w || typeof w !== 'object') return ['world is not an object'];
  if (w.format !== FORMAT) errors.push(`format must be "${FORMAT}"`);
  if (w.version !== VERSION) errors.push(`version must be ${VERSION}`);
  if (typeof w.name !== 'string' || !w.name) errors.push('name must be a non-empty string');
  if (!w.layers || typeof w.layers !== 'object') return [...errors, 'layers missing'];
  for (const l of LAYERS) {
    const layer = w.layers[l];
    if (!layer) { errors.push(`layer "${l}" missing`); continue; }
    if (!LABELS.includes(layer.label)) errors.push(`layer "${l}" label must be one of ${LABELS.join(', ')}`);
    if (!Array.isArray(layer.items)) { errors.push(`layer "${l}" items must be an array`); continue; }
    const seen = new Set();
    for (const it of layer.items) {
      if (!it || typeof it.id !== 'string' || !it.id) { errors.push(`layer "${l}" has an item without an id`); continue; }
      if (seen.has(it.id)) errors.push(`layer "${l}" has duplicate id "${it.id}"`);
      seen.add(it.id);
      if (!LABELS.includes(it.label ?? layer.label)) errors.push(`item "${it.id}" has an unknown label`);
    }
  }
  if (w.sky !== undefined) { const se = checkSky(w.sky); if (se) errors.push(se); }
  for (const k of Object.keys(w.layers)) if (!LAYERS.includes(k)) errors.push(`unknown layer "${k}"`);
  return errors;
}

export function saveWorld(w) {
  const errors = validateWorld(w);
  if (errors.length) throw new Error('invalid world: ' + errors.join('; '));
  return JSON.stringify(w, null, 2) + '\n';
}

export function loadWorld(text) {
  const w = JSON.parse(text);
  const errors = validateWorld(w);
  if (errors.length) throw new Error('invalid world: ' + errors.join('; '));
  return w;
}
