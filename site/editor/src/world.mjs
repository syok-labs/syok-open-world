import { checkSky } from './sky.mjs';
import { validateCastMember, isCastKind } from './cast.mjs';
import { validateCamera, createShoot, MAX_DURATION, MAX_FPS } from './shoot.mjs';
import { checkMapCredits } from './geo.mjs';
import { validateSoundItem } from './soundplan.mjs';
import { checkMapItem } from './mapitems.mjs';
import { validateMaterial, MATERIAL_LAYERS } from './materials.mjs';
import { checkBible } from './bible.mjs';
import { checkSplatItems } from './splatlayer.mjs';
import { checkSplatLevels } from './splatlevel.mjs';
import { checkActionItems } from './actions.mjs';
import { checkModelItems } from './glbimport.mjs';
import { checkMotion } from './motion.mjs';
import { checkEffectItems } from './effects.mjs';
import { checkDigItems } from './dig.mjs';
import { validateFinish } from './finish.mjs';
import { validateMoves, validateActs } from './acts.mjs';
import { textureId } from './polyhaven-refs.mjs';
import { checkPlace } from './place.mjs';
// cast.mjs, shoot.mjs and geo.mjs import from this file too; they only use LAYERS/LABELS inside functions, so the cycle is safe.
// World file format: one open JSON file, five layers, every layer labelled.
// Optional Scene Builder fields, all absent by default so older files load unchanged: cast member `role` (cast.mjs), events items
// `action_row` (actions.mjs), events items `effect` (effects.mjs), camera `rig` (camrig.mjs, checked with the camera), build items `model` (glbimport.mjs),
// build items `dig_block` (dig.mjs), `place` on the world itself (the real place it was loaded from, place.mjs), `finish` on the world itself (finish.mjs), `aerialPhoto: false` on the world itself (groundphoto.mjs), `fronts: false` on the world itself (no windows, doors or shops on the map's buildings), ground and build items `texture` and `roofTexture` ('ph:<id>', polyhaven-refs.mjs).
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
      if (it.material !== undefined) { const me = MATERIAL_LAYERS.includes(l) ? validateMaterial(it.material) : `materials are only for the ${MATERIAL_LAYERS.join(' and ')} layers`; if (me) errors.push(`item "${it.id}": ${me}`); }
      // a surface picture from the free assets (`texture`: the walls or the whole surface, `roofTexture`: its roof): the same layers as materials
      for (const f of ['texture', 'roofTexture']) if (it[f] !== undefined && !(MATERIAL_LAYERS.includes(l) && textureId(it[f]))) errors.push(`item "${it.id}": ${MATERIAL_LAYERS.includes(l) ? `${f} must look like ph:<asset name>` : `textures are only for the ${MATERIAL_LAYERS.join(' and ')} layers`}`);
    }
  }
  errors.push(...checkCastLayer(w.layers.cast), ...checkShootLayer(w.layers.shoot), ...checkMapLayers(w.layers), ...checkSoundItems(w.layers.events), ...checkSplatItems(w.layers), ...checkSplatLevels(w.layers), ...checkActionItems(w.layers.events), ...checkModelItems(w.layers), ...checkEffectItems(w.layers.events), ...checkDigItems(w.layers));
  errors.push(...checkMapCredits(w).filter((e) => !errors.includes(e)));
  if (w.sky !== undefined) { const se = checkSky(w.sky); if (se) errors.push(se); }
  if (w.bible !== undefined) { const be = checkBible(w.bible); if (be) errors.push(be); }   // optional: files without a Bible load unchanged
  // optional: the world's own movements, and every "my:" act must find its movement there
  if (w.moves !== undefined) { const me = validateMoves(w.moves); if (me) errors.push(me); }
  for (const it of Array.isArray(w.layers.cast?.items) ? w.layers.cast.items : []) {
    if (it?.kind !== 'person' || !Array.isArray(it.acts) || validateActs(it.acts)) continue;   // a bad list is already reported
    const ae = validateActs(it.acts, w.moves ?? {}); if (ae) errors.push(`cast item "${it.id}": ${ae}`);
  }
  if (w.finish !== undefined) { const fe = validateFinish(w.finish); if (fe) errors.push(fe); }   // optional: files without a Look load unchanged
  if (w.place !== undefined) { const pe = checkPlace(w.place); if (pe) errors.push(pe); }   // optional: files without a place record load unchanged
  if (w.aerialPhoto !== undefined && w.aerialPhoto !== false) errors.push('aerialPhoto may only be false (the Dutch aerial photo switched off)');
  if (w.fronts !== undefined && w.fronts !== false) errors.push('fronts may only be false (windows, doors and shops on buildings switched off)');
  checkMotion(w, errors);   // optional: loose things and their baked motion
  for (const k of Object.keys(w.layers)) if (!LAYERS.includes(k)) errors.push(`unknown layer "${k}"`);
  return errors;
}

// Events layer: items of kind sound_dialogue / sound_music / sound_ambience must be well formed (soundplan.mjs). Other kinds are left alone.
function checkSoundItems(layer) {
  const out = [];
  if (!layer || !Array.isArray(layer.items)) return out;
  for (const it of layer.items) { const e = it && typeof it.kind === 'string' && it.kind.startsWith('sound_') ? validateSoundItem(it) : null; if (e) out.push(`events item "${it.id}": ${e}`); }
  return out;
}

// Map items (kind extrusion or ribbon, src/mapitems.mjs) must be well formed wherever they are. Other kinds are left alone.
function checkMapLayers(layers) {
  const out = [];
  for (const l of LAYERS) for (const it of layers[l]?.items ?? []) { const e = it && checkMapItem(it); if (e) out.push(`${l} item "${it.id}": ${e}`); }
  return out;
}

// Cast layer: items whose kind is person, vehicle, crowd or an animal must be valid cast members (cast.mjs). Other kinds (the build kinds
// used by older worlds and templates) are left alone, so existing world files stay valid.
function checkCastLayer(layer) {
  const out = [];
  if (!layer || !Array.isArray(layer.items)) return out;
  for (const it of layer.items) if (it && isCastKind(it.kind)) { const e = validateCastMember(it); if (e) out.push(`cast item "${it.id}": ${e}`); }
  return out;
}

// Shoot layer: items of kind "camera" are cameras (shoot.mjs); the layer may carry duration (s), fps and a cut list `cuts`.
// With no cuts and no duration/fps the layer is just a set of cameras. With cuts, the whole clip is checked with createShoot.
function checkShootLayer(layer) {
  const out = [];
  if (!layer || !Array.isArray(layer.items)) return out;
  const cams = layer.items.filter((it) => it && it.kind === 'camera');
  for (const c of cams) { const e = validateCamera(c); if (e) out.push(`shoot: ${e}`); }
  if (layer.duration !== undefined && !(Number.isFinite(layer.duration) && layer.duration > 0 && layer.duration <= MAX_DURATION)) out.push(`shoot: duration must be greater than 0 and at most ${MAX_DURATION} seconds`);
  if (layer.fps !== undefined && !(Number.isInteger(layer.fps) && layer.fps >= 1 && layer.fps <= MAX_FPS)) out.push(`shoot: fps must be an integer 1..${MAX_FPS}`);
  if (layer.cuts !== undefined && !Array.isArray(layer.cuts)) out.push('shoot: cuts must be an array');
  if (out.length || !Array.isArray(layer.cuts) || layer.cuts.length === 0) return out;
  try { createShoot({ duration: layer.duration ?? 10, fps: layer.fps ?? 24, cameras: cams, cuts: layer.cuts }); } catch (e) { out.push(`shoot: ${e.message}`); }
  return out;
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
