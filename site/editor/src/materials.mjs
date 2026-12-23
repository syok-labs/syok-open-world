// Materials: a short list of named presets, each a flat colour plus PBR roughness and metalness (no textures, no downloads).
// An object of the ground or build layer may carry `material: "brick"` (one of MATERIAL_PRESETS). The editor draws every part of the
// object with that preset's colour, roughness and metalness, and the GLB export writes the same three values. Without the field the
// object keeps its own part colours (old files load unchanged).
// Pure, no DOM, no dependencies.
export const MATERIAL_PRESETS = {
  brick: { colour: '#9c4a3a', roughness: 0.9, metalness: 0 },
  concrete: { colour: '#9a9a96', roughness: 0.95, metalness: 0 },
  wood: { colour: '#8a5a33', roughness: 0.75, metalness: 0 },
  glass: { colour: '#9fd3e6', roughness: 0.05, metalness: 0 },
  metal: { colour: '#8a96a3', roughness: 0.35, metalness: 1 },
  grass: { colour: '#5f9e48', roughness: 1, metalness: 0 },
  asphalt: { colour: '#34363a', roughness: 0.92, metalness: 0 },
  plaster: { colour: '#e6dcc8', roughness: 0.85, metalness: 0 },
};
export const MATERIAL_NAMES = Object.keys(MATERIAL_PRESETS);
export const MATERIAL_LAYERS = ['ground', 'build'];

// Returns null when valid, otherwise a plain message. undefined (no material) is valid.
export function validateMaterial(name) {
  if (name === undefined) return null;
  if (typeof name !== 'string' || !Object.hasOwn(MATERIAL_PRESETS, name)) return `material must be one of ${MATERIAL_NAMES.join(', ')}`;
  return null;
}

// { name, colour, roughness, metalness } for a valid preset name, else null.
export function materialFor(name) {
  return typeof name === 'string' && Object.hasOwn(MATERIAL_PRESETS, name) ? { name, ...MATERIAL_PRESETS[name] } : null;
}
