// Operation schema: words become a list of operations; each one is checked
// before it touches a world. Unknown or malformed operations are refused.
import { copyPlain } from './plaincopy.mjs';
import { LAYERS, LABELS, validateWorld } from './world.mjs';
import { KINDS, kindDef, clampParams } from './kinds.mjs';
import { isAnimalKind } from './kinds-animals.mjs';
import { WEATHER } from './sky.mjs';
import { checkSkyPicture } from './polyhaven-refs.mjs';
import { makeCastMember } from './cast.mjs';
import { FACE_DEFAULTS, FACE_FIELDS, makeFace, validateFace } from './face.mjs';
import { LOOK_FIELDS, validateLook } from './look.mjs';
import { validateActs, validateMoves, MAX_MOVES } from './acts.mjs';
import { findMovement } from './movements.mjs';
import { checkKeptSheet } from './charsheet.mjs';
import { createCamera, addKeyframe, MAX_DURATION, MAX_FPS } from './shoot.mjs';
import { createTerrain, applyBrush, checkBrush, validateTerrain, TERRAIN_ID, TERRAIN_KIND } from './terrain.mjs';
import { validateSoundItem, MAX_CUES } from './soundplan.mjs';
import { checkBible, normalizeBible } from './bible.mjs';
import { checkPlace } from './place.mjs';
import { checkExtrusion, checkRibbon, checkArea, EXTRUSION_KIND, RIBBON_KIND, AREA_KIND } from './mapitems.mjs';
import { CREDIT_SOURCES, checkCreditCovers } from './mapplan.mjs';
import { checkRoom, roomItems, PREFIX_RE } from './interiors.mjs';
import { checkSetCaptured, SPLAT_KIND } from './splatlayer.mjs';
import { checkProxyTerrain } from './splatproxy.mjs';
import { checkLevelFields } from './splatlevel.mjs';
import { validateMaterial, MATERIAL_LAYERS, MATERIAL_NAMES } from './materials.mjs';
import { textureId } from './polyhaven-refs.mjs';
import { ACTION_ROW, checkSetActions, applySetActions } from './actions.mjs';
import { checkSetRig, applySetRig } from './camrig.mjs';
import { checkSetTake, applySetTake } from './phonepose.mjs';
import { usedModels, checkPlaceModel, applyPlaceModel } from './glbimport.mjs';
import { checkSetLoose, applySetLoose, checkSetMotion, applySetMotion } from './motion.mjs';
import { checkSetSway, applySetSway } from './sway.mjs';
import { checkAddEffect, checkSetEffect, checkRemoveEffect, applyAddEffect, applySetEffect, applyRemoveEffect } from './effects.mjs';
import { checkAddDig, checkSetDig, applyAddDig, applySetDig, isDigItem } from './dig.mjs';
import { checkSetFinish, applySetFinish } from './finish.mjs';
import { fitSites } from './sitefit.mjs';
import { checkCopy, applyCopy } from './duplicate.mjs';

// Each check returns true (ok), false (generic "bad fields") or a string (specific reason, fed back to the model).
// Parameter policy (same style as clampParams / terrain amplitude): a number outside a documented range is CLAMPED
// into it; a name that is not a parameter of the kind, or a value that is not a finite number, is REFUSED.
// rotationY is degrees about the vertical axis; any finite number is accepted and wrapped into [0, 360).
// set_sky: hour is clamped to 0..24, amount to 0..1, weather must be one of WEATHER.
const kindOf = kindDef;
export function checkParams(kind, params) {
  const k = kindOf(kind);
  if (!k) return `unknown kind "${kind}"`;
  if (!params || typeof params !== 'object' || Array.isArray(params)) return 'params must be an object';
  const names = k.params.map((s) => s.name);
  for (const [n, v] of Object.entries(params)) {
    if (!names.includes(n)) return `kind "${kind}" has no parameter "${n}" (allowed: ${names.join(', ')})`;
    if (typeof v !== 'number' || !Number.isFinite(v)) return `parameter "${n}" must be a finite number`;
  }
  return null;
}
const clampGiven = (kind, params) => { const c = clampParams(kind, params); return Object.fromEntries(Object.keys(params).map((n) => [n, c[n]])); };
const wrapDeg = (d) => ((d % 360) + 360) % 360;
const rotErr = (v) => (Number.isFinite(v) ? null : 'rotationY must be a finite number (degrees)');
const OPS = {
  add_item: (o, opts) => {
    if (!(LAYERS.includes(o.layer) && isStr(o.id) && isStr(o.kind) && LABELS.includes(o.label ?? 'hand_made'))) return false;
    if (o.position !== undefined && !(Array.isArray(o.position) && o.position.length === 3 && o.position.every(Number.isFinite))) return 'position must be [x,y,z] numbers';
    if ((opts.strictKinds || o.params !== undefined) && !kindOf(o.kind)) return `unknown kind "${o.kind}" (allowed: ${Object.keys(KINDS).join(', ')})`;
    if (o.params !== undefined) { const e = checkParams(o.kind, o.params); if (e) return e; }
    if (o.layer === 'cast' && isAnimalKind(o.kind)) return 'an animal in the cast is added with add_cast';
    if (o.rotationY !== undefined) return rotErr(o.rotationY) ?? true;
    return true;
  },
  remove_item: (o) => LAYERS.includes(o.layer) && isStr(o.id),
  set_label: (o) => LAYERS.includes(o.layer) && LABELS.includes(o.label),
  move_item: (o) => LAYERS.includes(o.layer) && isStr(o.id) && Array.isArray(o.position) && o.position.length === 3 && o.position.every(Number.isFinite),
  rotate_item: (o) => LAYERS.includes(o.layer) && isStr(o.id) && (rotErr(o.rotationY) ?? true),
  set_params: (o) => LAYERS.includes(o.layer) && isStr(o.id) && !!o.params && typeof o.params === 'object' && !Array.isArray(o.params) || 'set_params needs layer, id and a params object',
  set_sky: (o) => (o.hour === undefined || Number.isFinite(o.hour)) && (o.amount === undefined || Number.isFinite(o.amount)) && (o.weather === undefined || WEATHER.includes(o.weather)) && (o.wind === undefined || Number.isFinite(o.wind)) && (o.hour !== undefined || o.weather !== undefined || o.amount !== undefined || o.wind !== undefined || o.picture !== undefined) && (o.picture === undefined || o.picture === null || !checkSkyPicture(o.picture)) || (o.picture != null && checkSkyPicture(o.picture)) || `set_sky needs hour (number) and/or weather (${WEATHER.join('|')}) and/or amount (number)`,
  terrain_create: (o) => [o.size, o.cell, o.seed, o.amplitude].every((v) => v === undefined || Number.isFinite(v)),
  terrain_brush: (o) => !checkBrush(o),
};
// Sound cues (soundplan.mjs): set_sound is INTERNAL like load_map (not in OP_NAMES, so the words feature never offers it; the Sound panel applies it). It replaces ALL sound items of the events layer with the given list (one op = one Undo step).
const SOUND_FIELDS = ['id', 'kind', 'cast', 'text', 't', 'voice', 'mood', 'start', 'end', 'what'];
const checkSetSound = (o) => {
  if (!Array.isArray(o.items)) return 'set_sound needs items (a list of sound cues)';
  if (o.items.length > MAX_CUES) return `set_sound takes at most ${MAX_CUES} cues`;
  const seen = new Set();
  for (const it of o.items) {
    if (!it || typeof it !== 'object' || !isStr(it.id) || !it.id) return 'every sound cue needs an id';
    if (seen.has(it.id)) return `two sound cues share the id "${it.id}"`;
    seen.add(it.id);
    if (!['sound_dialogue', 'sound_music', 'sound_ambience'].includes(it.kind)) return `cue "${it.id}": kind must be sound_dialogue, sound_music or sound_ambience`;
    const u = Object.keys(it).find((k) => !SOUND_FIELDS.includes(k)); if (u) return `cue "${it.id}": unknown field "${u}"`;
    const e = validateSoundItem(it); if (e) return `cue "${it.id}": ${e}`;
  }
  return unknownMsg(o, ['items']) || true;
};
// furnish_room (src/interiors.mjs): INTERNAL like set_sound, so the words feature never offers it (it is not in OP_NAMES; the Interiors panel applies it).
// { op, prefix, origin:[x,y,z], room:{width,depth,height,style,doors,windows} }: adds walls, doors, windows and furniture to the build layer as items of existing kinds, ids prefix-1, prefix-2 ... One op = one Undo step.
const checkFurnishRoom = (o) => unknownMsg(o, ['prefix', 'origin', 'room'])
  || (typeof o.prefix === 'string' && PREFIX_RE.test(o.prefix) ? null : 'prefix must be lowercase letters, digits and dashes (start with a letter)')
  || (o.origin === undefined || (Array.isArray(o.origin) && o.origin.length === 3 && o.origin.every(Number.isFinite)) ? null : 'origin must be [x,y,z] numbers')
  || checkRoom(o.room) || true;
// set_material (materials.mjs) is INTERNAL too (not in OP_NAMES, so the words feature and its prompt are unchanged; the object panel applies it).
// { op, layer: ground|build, id, material: preset name | null (null removes it) }. One op = one Undo step.
const checkSetMaterial = (o) => {
  const u = unknownMsg(o, ['layer', 'material']); if (u) return u;
  if (!MATERIAL_LAYERS.includes(o.layer) || !isStr(o.id)) return `set_material needs layer (${MATERIAL_LAYERS.join(' or ')}) and id`;
  if (o.material === null) return null;
  if (typeof o.material !== 'string' || validateMaterial(o.material)) return `material must be one of ${MATERIAL_NAMES.join(', ')} (or null to remove it)`;
  return null;
};
// set_look (look.mjs): INTERNAL like set_material (the words prompt is at its size cap). The Shoot panel applies it. Works like set_face.
// { op, id: cast person, any of LOOK_FIELDS } changes just those fields; { op, id, clear: true } goes back to the look the id gives. One op = one Undo step.
const checkSetLook = (o) => {
  if (!isStr(o.id)) return 'set_look needs id (a cast person)';
  const u = unknownMsg(o, [...LOOK_FIELDS, 'clear']); if (u) return u;
  const { op, id, clear, ...fields } = o;
  if (clear !== undefined && clear !== true) return 'clear must be true';
  if (clear && Object.keys(fields).length) return 'clear removes the look; give no other look field with it';
  if (!clear && !Object.keys(fields).length) return `set_look needs at least one of ${LOOK_FIELDS.join(', ')}, or clear:true`;
  return clear ? null : validateLook(fields);
};
// act_person (acts.mjs): INTERNAL to the typed-words prompt (it is at its size cap), but open to outside agents (AGENT_OPS below).
// { op, id: cast person, acts: [{ do: movement id, plain name or "my:KEY", at: seconds, speed?: 0.25..4, on?, spot? }] } replaces their whole list; [] takes it away.
const actsOf = (list) => list.map((a) => {
  if (!a || typeof a !== 'object') return a;
  const found = typeof a.do === 'string' && !a.do.startsWith('my:') ? findMovement(a.do) : null;
  return { ...a, ...(found ? { do: found.id } : {}), ...(Number.isFinite(a.at) ? { at: Math.round(a.at * 100) / 100 } : {}) };
}).sort((a, b) => (a?.at ?? 0) - (b?.at ?? 0));
const checkActPerson = (o) => {
  if (!isStr(o.id)) return 'act_person needs id (a cast person) and acts';
  const u = unknownMsg(o, ['acts']); if (u) return u;
  if (!Array.isArray(o.acts)) return 'act_person needs acts: a list of { do, at, speed?, on?, spot? }; an empty list takes them away';
  return validateActs(actsOf(o.acts));
};
// set_person_model: INTERNAL to the typed-words prompt, open to outside agents. { op, id: cast person, model: hash | null, name?, size?, facing?, origin? }
// draws the person as that imported 3D model; null goes back to the simple figure. What is not given is taken from the world's other use of the model.
const PERSON_MODEL = ['name', 'size', 'facing', 'origin'];
const checkSetPersonModel = (o) => {
  if (!isStr(o.id)) return 'set_person_model needs id (a cast person) and model (a hash, or null)';
  const u = unknownMsg(o, ['model', ...PERSON_MODEL]); if (u) return u;
  if (o.model === null) return PERSON_MODEL.some((k) => o[k] !== undefined) ? 'model null goes back to the simple figure; give nothing else with it' : null;
  return typeof o.model === 'string' && /^[0-9a-f]{64}$/.test(o.model) ? null : 'model must be the 64 hex characters of an imported model, or null';
};
// add_move / remove_move (acts.mjs): the world's own movements, made from a description. INTERNAL like act_person, open to outside agents.
const MOVE_KEY = /^[a-z0-9]{8}$/;
const checkAddMove = (o) => {
  const u = unknownMsg(o, ['key', 'move']); if (u) return u;
  if (typeof o.key !== 'string' || !MOVE_KEY.test(o.key)) return 'add_move needs key: 8 small letters or digits';
  return validateMoves({ [o.key]: o.move });
};
const checkRemoveMove = (o) => unknownMsg(o, ['key']) || (typeof o.key === 'string' && MOVE_KEY.test(o.key) ? null : 'remove_move needs key: 8 small letters or digits');
// set_bible (bible.mjs): INTERNAL like set_sound. Replaces the whole Bible (characters, locations, style) of the world file; one op = one Undo step.
const checkSetBible = (o) => unknownMsg(o, ['bible']) || checkBible(o.bible) || true;
// set_captured (splatlayer.mjs): INTERNAL like set_bible. Puts the one captured splat item (file name, scale, credit; never the splat itself) in the ground layer, or removes it with item null. One op = one Undo step.
const checkSetCapturedFull = (o) => checkSetCaptured(o) || (o.item ? checkLevelFields(o.item) : null) || (o.terrain ? checkProxyTerrain(o.terrain) : null) || true;   // terrain: the collision proxy (src/splatproxy.mjs), a height grid labelled captured
// set_name: INTERNAL like set_material. { op, layer: ground|build, id, name: text | null } names a thing that stands on the ground, so the director and the
// labels in the view can call it by that name; null or blank text removes it. One op = one Undo step.
export const MAX_PLACE_NAME = 30;
const checkSetName = (o) => {
  const u = unknownMsg(o, ['layer', 'name']); if (u) return u;
  if (!MATERIAL_LAYERS.includes(o.layer) || !isStr(o.id)) return `set_name needs layer (${MATERIAL_LAYERS.join(' or ')}) and id`;
  if (o.name === null) return null;
  if (typeof o.name !== 'string' || /[\u0000-\u001f\u007f]/.test(o.name)) return 'name must be plain text (or null to remove it)';
  return o.name.trim().length > MAX_PLACE_NAME ? `name is longer than ${MAX_PLACE_NAME} characters` : null;
};
// Terrain and the captured splat are the ground itself, and a thing with no position is not a place: none of them take a name.
export const canBeNamed = (it) => Array.isArray(it?.position) && it.kind !== TERRAIN_KIND && it.kind !== SPLAT_KIND;
// set_texture: INTERNAL like set_material. A free material on a thing: { op, layer: ground|build, id, texture: 'ph:<id>' | null, part?: 'roof' }.
const checkSetTexture = (o) => {
  const u = unknownMsg(o, ['layer', 'texture', 'part']); if (u) return u;
  if (!MATERIAL_LAYERS.includes(o.layer) || !isStr(o.id)) return `set_texture needs layer (${MATERIAL_LAYERS.join(' or ')}) and id`;
  if (o.part !== undefined && o.part !== 'roof') return 'part must be "roof", or left out';
  return o.texture === null || textureId(o.texture) ? null : 'texture must look like ph:<asset name> (or null to remove it)';
};
// set_sheet: INTERNAL like set_look. A cast member's reference sheet (charsheet.mjs): { op, id, sheet } or { op, id, sheet: null } to take it away.
const checkSetSheet = (o) => {
  if (!isStr(o.id)) return 'set_sheet needs id (a cast member)';
  const u = unknownMsg(o, ['sheet']); if (u) return u;
  return o.sheet === null ? null : checkKeptSheet(o.sheet);
};
// set_ground_photo (groundphoto.mjs): INTERNAL like set_bible. Switches the Dutch aerial photo on the ground off or on; only the setting is saved.
const checkSetGroundPhoto = (o) => unknownMsg(o, ['on']) ?? (typeof o.on === 'boolean' ? null : 'on must be true or false');
// set_fronts: INTERNAL like set_ground_photo. Switches the windows, doors and shops drawn on the map's buildings off or on; only the setting is saved.
const checkSetFronts = (o) => unknownMsg(o, ['on']) ?? (typeof o.on === 'boolean' ? null : 'on must be true or false');
const INTERNAL_OPS = { set_ground_photo: checkSetGroundPhoto, set_fronts: checkSetFronts, set_sheet: checkSetSheet, set_texture: checkSetTexture, set_name: checkSetName, set_captured: checkSetCapturedFull, load_map: checkLoadMap, set_sound: checkSetSound, set_material: checkSetMaterial, set_look: checkSetLook, act_person: checkActPerson, add_move: checkAddMove, remove_move: checkRemoveMove,
  set_person_model: checkSetPersonModel,
  set_bible: checkSetBible, furnish_room: checkFurnishRoom,
  // Scene Builder packages: each check and apply function lives in the package's own module.
  set_actions: checkSetActions, set_rig: checkSetRig, place_model: checkPlaceModel, set_take: checkSetTake,
  // falling and colliding (src/motion.mjs)
  set_loose: checkSetLoose, set_motion: checkSetMotion,
  // effects (src/effects.mjs): internal, so the typed-words prompt never offers them
  add_effect: checkAddEffect, set_effect: checkSetEffect, remove_effect: checkRemoveEffect,
  // rock blocks (src/dig.mjs): internal too
  add_dig: checkAddDig, set_dig: checkSetDig,
  set_sway: checkSetSway,
  // the Look (src/finish.mjs): internal too
  set_finish: checkSetFinish,
  // Duplicate (src/duplicate.mjs): internal too
  copy_item: checkCopy };
const PACKAGE_APPLY = { set_actions: applySetActions, set_rig: applySetRig, place_model: applyPlaceModel, set_take: applySetTake, set_loose: applySetLoose, set_motion: applySetMotion, add_effect: applyAddEffect, set_effect: applySetEffect, remove_effect: applyRemoveEffect, add_dig: applyAddDig, set_dig: applySetDig, set_sway: applySetSway, set_finish: applySetFinish, copy_item: applyCopy };
// A removed cast member takes their spoken lines and action rows with them, however they were removed (one undo step). Otherwise a new
// member that gets the same id would inherit the old one's words.
const dropCastText = (w, id) => { const ev = w.layers.events; ev.items = ev.items.filter((x) => !((x.kind === 'sound_dialogue' || x.kind === ACTION_ROW) && x.cast === id));
  for (const x of w.layers.build.items) if (x.stand === id) delete x.stand; };   // an imported stand-in model goes back to its own place
// Cast and shoot operations (cast.mjs, shoot.mjs). Fields are whitelisted; values are validated by those modules when applied.
const CAST_FIELDS = ['kind', 'label', 'position', 'heading', 'scale', 'name', 'role', 'count'];
const CAMERA_FIELDS = ['name', 'focalLength', 'sensorWidth', 'aspect', 'aperture', 'near', 'far', 'interpolation'];
const unknownMsg = (o, allowed) => { const u = Object.keys(o).filter((k) => k !== 'op' && k !== 'id' && !allowed.includes(k)); return u.length ? `unknown field "${u[0]}" (allowed: ${allowed.join(', ')})` : null; };
const castFor = (w, id, i) => { const it = w.layers.cast.items.find((x) => x.id === id); if (!it) throw new Error(`operation ${i}: no cast member "${id}"`); return it; };
const cameraFor = (w, id, i) => { const it = w.layers.shoot.items.find((x) => x.id === id && x.kind === 'camera'); if (!it) throw new Error(`operation ${i}: no camera "${id}"`); return it; };
// A camera item is the shoot.mjs camera plus kind "camera", a label, and a position (first keyframe, for the 3D view).
const cameraItem = (cam, label) => ({ ...cam, kind: 'camera', label, position: cam.keyframes.length ? [...cam.keyframes[0].position] : [0, 0, 0] });
const tryMake = (i, fn) => { try { return fn(); } catch (e) { throw new Error(`operation ${i}: ${e.message}`); } };
OPS.add_cast = (o) => (isStr(o.id) && isStr(o.kind) ? unknownMsg(o, CAST_FIELDS) || true : 'add_cast needs id and kind (person, vehicle or crowd)');
OPS.remove_cast = (o) => isStr(o.id) || 'remove_cast needs id';
OPS.set_cast = (o) => (isStr(o.id) ? unknownMsg(o, CAST_FIELDS.filter((f) => f !== 'kind')) || (Object.keys(o).length > 2 ? true : 'set_cast needs at least one field to change') : 'set_cast needs id');
OPS.set_face = (o) => {
  if (!isStr(o.id)) return 'set_face needs id (a cast person)';
  const u = unknownMsg(o, [...FACE_FIELDS, 'clear']); if (u) return u;
  if (o.clear !== undefined && o.clear !== true) return 'clear must be true';
  if (o.clear && Object.keys(o).length > 3) return 'clear removes the face; give no other face field with it';
  const { op, id, clear, ...fields } = o;
  if (!clear && !Object.keys(fields).length) return `set_face needs at least one of ${FACE_FIELDS.join(', ')}, or clear:true`;
  return (clear ? null : validateFace(fields)) || true;
};
OPS.add_camera = (o) => (isStr(o.id) ? unknownMsg(o, [...CAMERA_FIELDS, 'keyframes']) || (o.keyframes === undefined || Array.isArray(o.keyframes) ? true : 'keyframes must be an array') : 'add_camera needs id');
OPS.set_camera = (o) => (isStr(o.id) ? unknownMsg(o, CAMERA_FIELDS) || (Object.keys(o).length > 2 ? true : 'set_camera needs at least one lens field to change') : 'set_camera needs id');
OPS.add_keyframe = (o) => (isStr(o.camera) && Number.isFinite(o.t) && Array.isArray(o.position) && Array.isArray(o.target) ? unknownMsg({ ...o, id: 0 }, ['camera', 't', 'position', 'target', 'focalLength']) || true : 'add_keyframe needs camera, t (seconds), position [x,y,z] and target [x,y,z]');
OPS.set_cut_list = (o) => (Array.isArray(o.cuts) && o.cuts.length > 0 && o.cuts.every((c) => c && typeof c === 'object' && isStr(c.camera) && Number.isFinite(c.start) && Number.isFinite(c.end))
  && (o.duration === undefined || Number.isFinite(o.duration)) && (o.fps === undefined || Number.isInteger(o.fps)))
  ? (unknownMsg({ ...o, id: 0 }, ['cuts', 'duration', 'fps']) || true)
  : `set_cut_list needs cuts [{camera,start,end}] (seconds, no gaps, covering 0..duration), optional duration (0..${MAX_DURATION}) and fps (1..${MAX_FPS})`;
const isStr = (s) => typeof s === 'string' && s.length > 0;

// load_map: the one operation of the map loader (src/mapbuild.mjs makes it from downloaded tiles). It is NOT in OP_NAMES, so the words
// feature never offers it, and checkOperation refuses it unless the caller passes { internal: true } (the editor app does; words do not).
// Shape: { op, sources: [source names of src/mapplan.mjs], credit, terrain?: height grid item, buildings: [extrusion items], roads: [ribbon items],
// areas?: [area items: water, green, pavements], trees?: [tree items with label map_data], clearOthers?: bool }
// One apply is one undo step. It replaces every earlier map_data item in the ground and build layers, saves `credit` on the layers that
// hold map data (checkMapCredits then passes), sets world.place from `place` (without one, the old record goes), and with clearOthers also empties those two layers first.
export const MAX_LOAD_BUILDINGS = 3000;
export const MAX_LOAD_ROADS = 3000;
export const MAX_LOAD_AREAS = 60;
export const MAX_LOAD_TREES = 200;
const MAP_LAYERS = ['ground', 'build'];
const LOAD_FIELDS = ['sources', 'credit', 'terrain', 'buildings', 'roads', 'areas', 'trees', 'clearOthers', 'place', 'aerialPhoto', 'fronts'];
const idOk = (id, prefix) => typeof id === 'string' && new RegExp(`^${prefix}-\\d{1,6}$`).test(id);
function checkLoadMap(o) {
  const u = unknownMsg(o, LOAD_FIELDS); if (u) return u;
  if (!Array.isArray(o.sources) || o.sources.length === 0 || !o.sources.every((s) => typeof s === 'string' && Object.hasOwn(CREDIT_SOURCES, s))) return `sources must list names from: ${Object.keys(CREDIT_SOURCES).join(', ')}`;
  if (o.sources.length !== new Set(o.sources).size) return 'sources lists a name twice';
  if (typeof o.credit !== 'string') return 'credit must be text';
  const ce = checkCreditCovers(o.credit, o.sources); if (ce.length) return ce[0];
  if (o.credit.length > 2000) return 'credit is longer than 2000 characters';
  if (o.clearOthers !== undefined && typeof o.clearOthers !== 'boolean') return 'clearOthers must be true or false';
  if (o.aerialPhoto !== undefined && o.aerialPhoto !== false) return 'aerialPhoto may only be false';
  if (o.fronts !== undefined && o.fronts !== false) return 'fronts may only be false';
  const pe = o.place === undefined ? null : checkPlace(o.place); if (pe) return pe;
  const B = o.buildings ?? [], R = o.roads ?? [];
  if (!Array.isArray(B) || !Array.isArray(R)) return 'buildings and roads must be lists';
  if (B.length > MAX_LOAD_BUILDINGS || R.length > MAX_LOAD_ROADS) return `at most ${MAX_LOAD_BUILDINGS} buildings and ${MAX_LOAD_ROADS} road pieces`;
  const A = o.areas ?? [], T = o.trees ?? [];
  if (!Array.isArray(A) || !Array.isArray(T)) return 'areas and trees must be lists';
  if (A.length > MAX_LOAD_AREAS || T.length > MAX_LOAD_TREES) return `at most ${MAX_LOAD_AREAS} areas and ${MAX_LOAD_TREES} trees`;
  if (!o.terrain && !B.length && !R.length && !A.length) return 'load_map has nothing to load';
  if (o.terrain) {
    const t = o.terrain;
    if (t.id !== TERRAIN_ID || t.label !== 'map_data') return `terrain must have id "${TERRAIN_ID}" and label "map_data"`;
    const te = validateTerrain(t); if (te) return `terrain: ${te}`;
    if (!(Array.isArray(t.position) && t.position.length === 3 && t.position.every(Number.isFinite))) return 'terrain position must be [x, y, z] numbers';
  }
  const ids = new Set();
  const checkTree = (t) => (t.kind !== 'tree' ? 'kind must be "tree"' : !(Array.isArray(t.position) && t.position.length === 3 && t.position.every(Number.isFinite)) ? 'position must be [x, y, z] numbers'
    : !(t.params && typeof t.params === 'object' && Object.values(t.params).every(Number.isFinite)) ? 'params must be numbers' : null);
  for (const [list, kind, prefix, check] of [[B, EXTRUSION_KIND, 'map-b', checkExtrusion], [R, RIBBON_KIND, 'map-r', checkRibbon], [A, AREA_KIND, 'map-a', checkArea], [T, 'tree', 'map-t', checkTree]]) {
    for (const it of list) {
      if (!it || typeof it !== 'object') return `a ${kind} is not an object`;
      if (!idOk(it.id, prefix)) return `${kind} id must look like ${prefix}-0`;
      if (ids.has(it.id)) return `id "${it.id}" is used twice`;
      ids.add(it.id);
      if (it.label !== 'map_data') return `${kind} "${it.id}" must have label "map_data"`;
      const e = check(it); if (e) return `${kind} "${it.id}": ${e}`;
    }
  }
  return null;
}


// ---- what a refusal is, and what was not understood ----
// Every field each model-facing operation knows. An operation may carry more: those that did not refuse it before still do not, but
// opWarnings names them, so nothing is dropped without a word.
export const OP_FIELDS = Object.freeze({
  add_item: ['layer', 'id', 'kind', 'label', 'position', 'params', 'rotationY'], remove_item: ['layer', 'id'], set_label: ['layer', 'label'],
  move_item: ['layer', 'id', 'position'], rotate_item: ['layer', 'id', 'rotationY'], set_params: ['layer', 'id', 'params'],
  set_sky: ['hour', 'weather', 'amount', 'wind', 'picture'], terrain_create: ['size', 'cell', 'seed', 'amplitude'],
  terrain_brush: ['tool', 'x', 'z', 'radius', 'strength', 'material', 'height', 'core'],
  add_cast: ['id', ...CAST_FIELDS], remove_cast: ['id'], set_cast: ['id', ...CAST_FIELDS.filter((f) => f !== 'kind')], set_face: ['id', ...FACE_FIELDS, 'clear'],
  add_camera: ['id', ...CAMERA_FIELDS, 'keyframes'], set_camera: ['id', ...CAMERA_FIELDS], add_keyframe: ['camera', 't', 'position', 'target', 'focalLength'],
  set_cut_list: ['cuts', 'duration', 'fps'],
});
// the fields without which an operation cannot be read at all
const REQUIRED = { add_item: ['layer', 'id', 'kind'], remove_item: ['layer', 'id'], set_label: ['layer', 'label'], move_item: ['layer', 'id', 'position'],
  rotate_item: ['layer', 'id', 'rotationY'], set_params: ['layer', 'id', 'params'], terrain_brush: ['tool', 'x', 'z', 'radius'], add_cast: ['id', 'kind'],
  remove_cast: ['id'], set_cast: ['id'], set_face: ['id'], add_camera: ['id'], set_camera: ['id'], add_keyframe: ['camera', 't', 'position', 'target'], set_cut_list: ['cuts'] };
export const REFUSAL_TYPES = Object.freeze(['unknown_op', 'unknown_field', 'bad_value', 'missing_field', 'not_found', 'too_many']);

export function opWarnings(ops) {
  const out = [];
  (Array.isArray(ops) ? ops : []).forEach((o, index) => {
    if (!o || typeof o !== 'object' || !Object.hasOwn(OP_FIELDS, o.op)) return;
    for (const field of Object.keys(o)) {
      if (field === 'op' || OP_FIELDS[o.op].includes(field)) continue;
      out.push({ index, op: o.op, type: 'unknown_field', field: field.slice(0, 40), message: `operation ${index}: "${o.op}" has no field "${field.slice(0, 40)}", so it was left out` });
    }
  });
  return out;
}

// The short machine-readable type of a refusal, from its message and the operation it was about.
export function refusalType(message, o) {
  const m = String(message);
  if (/unknown operation/.test(m)) return 'unknown_op';
  if (/unknown field|has no parameter/.test(m)) return 'unknown_field';
  if (/: no (item|cast member|cast person|camera|terrain)\b/.test(m)) return 'not_found';
  if (/at most \d+ (cues|buildings|effects|blocks|strokes|items)|takes at most|too many/.test(m)) return 'too_many';
  if (o && typeof o === 'object') {
    if ((REQUIRED[o.op] ?? []).some((f) => o[f] === undefined)) return 'missing_field';
    if (o.op === 'set_sky' && OP_FIELDS.set_sky.every((f) => o[f] === undefined)) return 'missing_field';
  }
  return 'bad_value';
}

// The names that would have been accepted, for a retry. '' when the message already lists them.
export function validNames(type, o) {
  if (type === 'unknown_op') return OP_NAMES.join(', ');
  if ((type === 'unknown_field' || type === 'missing_field') && o && Object.hasOwn(OP_FIELDS, o.op)) return OP_FIELDS[o.op].join(', ');
  return '';
}

// null when the operation passes, else { type, message }.
export function refusalOf(o, opts = {}) {
  const message = checkOperation(o, opts);
  return message === null ? null : { type: refusalType(message, o), message };
}

// opts.strictKinds: add_item must use a kind from kinds.mjs (or an alias). The model-facing loop (words.mjs) sets it;
// the editor keeps legacy free-form kinds working. add_item with params always requires a known kind.
export function checkOperation(o, opts = {}) {
  if (!o || typeof o !== 'object') return 'operation is not an object';
  if (Object.hasOwn(INTERNAL_OPS, o.op)) {
    if (!opts.internal) return `unknown operation "${o.op}"`;
    const r = INTERNAL_OPS[o.op](o);
    return typeof r === 'string' ? `bad fields for "${o.op}": ${r}` : null;
  }
  if (!Object.hasOwn(OPS, o.op)) return `unknown operation "${o.op}"`;
  const r = OPS[o.op](o, opts);
  if (typeof r === 'string') return `bad fields for "${o.op}": ${r}`;
  return r ? null : `bad fields for "${o.op}"`;
}

// However a cast member was removed, their route points go with them (same Undo step). Done after all operations, so a list that also removes
// the points itself (the Shoot panel's Delete) still works.
const dropOrphanRoutes = (w, gone) => {
  const here = new Set(w.layers.cast.items.map((m) => m.id));
  w.layers.events.items = w.layers.events.items.filter((x) => { const m = /^route~(.+)~(\d+|speed)$/.exec(x.id); return !(m && gone.has(m[1]) && !here.has(m[1])); });
};

// A camera that followed a removed member stops following (same Undo step), so a new member that gets the same id is not followed by surprise.
const dropOrphanFollows = (w, gone) => {
  const here = new Set(w.layers.cast.items.map((m) => m.id));
  for (const c of w.layers.shoot.items) {
    const id = c.rig?.follow;
    if (!id || !gone.has(id) || here.has(id)) continue;
    delete c.rig.follow;
    if (!Object.keys(c.rig).length) delete c.rig;
  }
};

function applyAll(world, ops, opts, at) {
  const w = copyPlain(world);
  const castBefore = world.layers.cast.items.map((m) => m.id);
  for (const [i, o] of ops.entries()) {
    at.op = o;
    const err = checkOperation(o, opts);
    if (err) throw new Error(`operation ${i}: ${err}`);
    if (Object.hasOwn(PACKAGE_APPLY, o.op)) { PACKAGE_APPLY[o.op](w, o, i); continue; }
    if (o.op === 'set_sky') {
      const prev = w.sky ?? { hour: 12, weather: 'clear', amount: 1 };
      w.sky = { hour: o.hour === undefined ? prev.hour : Math.min(24, Math.max(0, o.hour)), weather: o.weather ?? prev.weather,
        amount: o.amount === undefined ? prev.amount : Math.min(1, Math.max(0, o.amount)) };
      const wind = o.wind === undefined ? prev.wind : Math.min(1, Math.max(-1, o.wind));
      if (wind !== undefined) w.sky.wind = wind;   // only stored once somebody sets it, so older worlds stay as they were
      const picture = o.picture === undefined ? prev.picture : o.picture;   // a change of hour or weather keeps the sky photo; null takes it away
      if (picture) w.sky.picture = { ...picture };
      continue;
    }
    if (o.op === 'set_ground_photo') { if (o.on) delete w.aerialPhoto; else w.aerialPhoto = false; continue; }
    if (o.op === 'set_fronts') { if (o.on) delete w.fronts; else w.fronts = false; continue; }
    if (o.op === 'load_map') {
      for (const name of MAP_LAYERS) {
        const layer = w.layers[name];
        layer.items = o.clearOthers ? [] : layer.items.filter((x) => (x.label ?? layer.label) !== 'map_data' && !(name === 'ground' && o.terrain && x.id === TERRAIN_ID));
      }
      if (o.terrain) w.layers.ground.items.push(structuredClone(o.terrain));
      w.layers.ground.items.push(...structuredClone(o.roads ?? []));
      w.layers.build.items.push(...structuredClone(o.buildings ?? []));
      w.layers.ground.items.push(...structuredClone(o.areas ?? []));
      w.layers.build.items.push(...structuredClone(o.trees ?? []));
      if (o.place) w.place = structuredClone(o.place); else delete w.place;
      if (o.aerialPhoto === false) w.aerialPhoto = false; else delete w.aerialPhoto;
      if (o.fronts === false) w.fronts = false; else delete w.fronts;
      for (const name of MAP_LAYERS) {
        const layer = w.layers[name];
        if (layer.items.some((x) => (x.label ?? layer.label) === 'map_data')) layer.credit = o.credit; else delete layer.credit;
      }
      continue;
    }
    if (o.op === 'terrain_create' || o.op === 'terrain_brush') {
      const items = w.layers.ground.items;
      const at = items.findIndex((x) => x.id === TERRAIN_ID);
      if (o.op === 'terrain_create') {
        let t; try { t = createTerrain(o); } catch (e) { throw new Error(`operation ${i}: ${e.message}`); }
        if (at >= 0) items[at] = t; else items.push(t);
      } else {
        if (at < 0 || items[at].kind !== TERRAIN_KIND) throw new Error(`operation ${i}: no terrain, use terrain_create first`);
        try { items[at] = applyBrush(items[at], o); } catch (e) { throw new Error(`operation ${i}: ${e.message}`); }
      }
      continue;
    }
    if (o.op === 'add_cast' || o.op === 'remove_cast' || o.op === 'set_cast') {
      const items = w.layers.cast.items;
      if (o.op === 'add_cast') {
        if (items.some((x) => x.id === o.id)) throw new Error(`operation ${i}: id "${o.id}" exists`);
        const { op, ...member } = o;
        items.push(tryMake(i, () => makeCastMember(member)));
      } else if (o.op === 'remove_cast') {
        castFor(w, o.id, i);
        w.layers.cast.items = items.filter((x) => x.id !== o.id);
        dropCastText(w, o.id);
      } else {
        const at = items.indexOf(castFor(w, o.id, i));
        const { op, id, ...fields } = o;
        items[at] = tryMake(i, () => makeCastMember({ ...items[at], ...fields }));
      }
      continue;
    }
    if (o.op === 'set_sheet') {
      const items = w.layers.cast.items;
      const at = items.indexOf(castFor(w, o.id, i));
      const { sheet: _old, ...rest } = items[at];
      items[at] = o.sheet === null ? rest : tryMake(i, () => makeCastMember({ ...rest, sheet: structuredClone(o.sheet) }));
      continue;
    }
    if (o.op === 'set_face') {
      const items = w.layers.cast.items;
      const at = items.indexOf(castFor(w, o.id, i));
      const { op, id, clear, ...fields } = o;
      if (items[at].kind !== 'person') throw new Error(`operation ${i}: "${o.id}" is a ${items[at].kind}; only a person can have a face`);
      const { face: _old, ...rest } = items[at];
      items[at] = clear ? rest : tryMake(i, () => makeCastMember({ ...rest, face: makeFace({ ...(items[at].face ?? FACE_DEFAULTS), ...fields }) }));
      continue;
    }
    if (o.op === 'act_person') {
      const items = w.layers.cast.items;
      const at = items.indexOf(castFor(w, o.id, i));
      if (items[at].kind !== 'person') throw new Error(`operation ${i}: "${o.id}" is a ${items[at].kind}; only a person can act`);
      const acts = actsOf(o.acts), bad = validateActs(acts, w.moves ?? {});
      if (bad) throw new Error(`operation ${i}: ${bad}`);
      const { acts: _old, ...rest } = items[at];
      items[at] = acts.length ? tryMake(i, () => makeCastMember({ ...rest, acts })) : rest;
      continue;
    }
    if (o.op === 'add_move') {
      const moves = w.moves ?? {};
      if (Object.hasOwn(moves, o.key)) throw new Error(`operation ${i}: this world already has a movement "my:${o.key}"`);
      if (Object.keys(moves).length >= MAX_MOVES) throw new Error(`operation ${i}: a world can keep at most ${MAX_MOVES} movements of its own; remove one first`);
      w.moves = { ...moves, [o.key]: structuredClone(o.move) };
      continue;
    }
    if (o.op === 'remove_move') {   // and every use of it, so nobody is left pointing at nothing
      if (!Object.hasOwn(w.moves ?? {}, o.key)) throw new Error(`operation ${i}: this world has no movement "my:${o.key}"`);
      delete w.moves[o.key];
      if (!Object.keys(w.moves).length) delete w.moves;
      w.layers.cast.items = w.layers.cast.items.map((m) => {
        if (!m.acts?.some((a) => a.do === `my:${o.key}`)) return m;
        const { acts, ...rest } = m, left = acts.filter((a) => a.do !== `my:${o.key}`);
        return left.length ? { ...rest, acts: left } : rest;
      });
      continue;
    }
    if (o.op === 'set_person_model') {
      const items = w.layers.cast.items;
      const at = items.indexOf(castFor(w, o.id, i));
      if (items[at].kind !== 'person') throw new Error(`operation ${i}: "${o.id}" is a ${items[at].kind}; only a person can be drawn as your own 3D person`);
      const { model: was, modelInfo, ...rest } = items[at];
      if (o.model === null) { items[at] = rest; continue; }
      // what is already known about this file: from this person, else from any other use of it (so a Fab or Sketchfab mark is not lost)
      const other = usedModels(w).find((m) => m.model.hash === o.model && m.origin) ?? usedModels(w).find((m) => m.model.hash === o.model);
      const info = { ...(other ? { name: other.model.name, ...(other.model.size ? { size: other.model.size } : {}), ...(other.origin ? { origin: other.origin } : {}) } : {}), ...(was === o.model ? modelInfo : {}) };
      for (const k of PERSON_MODEL) if (o[k] !== undefined) info[k] = structuredClone(o[k]);
      if (Object.keys(info).length) info.name ??= 'My 3D person';
      items[at] = tryMake(i, () => makeCastMember({ ...rest, model: o.model, ...(Object.keys(info).length ? { modelInfo: info } : {}) }));
      continue;
    }
    if (o.op === 'set_look') {
      const items = w.layers.cast.items;
      const at = items.indexOf(castFor(w, o.id, i));
      const { op, id, clear, ...fields } = o;
      if (items[at].kind !== 'person') throw new Error(`operation ${i}: "${o.id}" is a ${items[at].kind}; only a person can have a look`);
      const { look, ...rest } = items[at];
      items[at] = clear ? rest : tryMake(i, () => makeCastMember({ ...rest, look: { ...look, ...fields } }));
      continue;
    }
    if (o.op === 'add_camera' || o.op === 'set_camera' || o.op === 'add_keyframe') {
      const items = w.layers.shoot.items;
      if (o.op === 'add_camera') {
        if (items.some((x) => x.id === o.id)) throw new Error(`operation ${i}: id "${o.id}" exists`);
        const { op, ...cam } = o;
        items.push(cameraItem(tryMake(i, () => createCamera(cam)), 'hand_made'));
      } else if (o.op === 'set_camera') {
        const at = items.indexOf(cameraFor(w, o.id, i));
        const { op, id, ...lens } = o;
        const { kind, label, position, hfov, vfov, sensorHeight, ...cur } = items[at];
        items[at] = cameraItem(tryMake(i, () => createCamera({ ...cur, ...lens })), label);
      } else {
        const at = items.indexOf(cameraFor(w, o.camera, i));
        const { op, camera, ...key } = o;
        const { kind, label, position, ...cam } = items[at];
        items[at] = cameraItem(tryMake(i, () => addKeyframe(cam, key)), label);
      }
      continue;
    }
    if (o.op === 'set_material') {
      const it = w.layers[o.layer].items.find((x) => x.id === o.id);
      if (!it) throw new Error(`operation ${i}: no item "${o.id}"`);
      if (!kindOf(it.kind) && !isDigItem(it)) throw new Error(`operation ${i}: "${o.id}" (kind "${it.kind}") cannot take a material; only objects made from the object kinds can`);
      if (o.material === null) delete it.material; else it.material = o.material;
      delete it.texture; delete it.roofTexture;   // a plain material chosen now replaces a free one
      continue;
    }
    if (o.op === 'set_texture') {
      const it = w.layers[o.layer].items.find((x) => x.id === o.id);
      if (!it) throw new Error(`operation ${i}: no item "${o.id}"`);
      const field = o.part === 'roof' ? 'roofTexture' : 'texture';
      if (o.texture === null) delete it[field]; else it[field] = o.texture;
      continue;
    }
    if (o.op === 'set_name') {
      const it = w.layers[o.layer].items.find((x) => x.id === o.id);
      if (!it) throw new Error(`operation ${i}: no item "${o.id}"`);
      if (!canBeNamed(it)) throw new Error(`operation ${i}: "${o.id}" cannot be named; only a thing standing on the ground can`);
      const name = (o.name ?? '').trim();
      if (name) it.name = name; else delete it.name;
      continue;
    }
    if (o.op === 'set_captured') {
      w.layers.ground.items = w.layers.ground.items.filter((x) => x.kind !== SPLAT_KIND);
      if (o.item) w.layers.ground.items.push(structuredClone(o.item));
      // the collision proxy: replaced or removed only when the op says so, and always removed with the captured layer; a height grid that is not a captured proxy is never touched
      if (o.terrain !== undefined || !o.item) {
        const other = w.layers.ground.items.find((x) => x.id === TERRAIN_ID && (x.label ?? w.layers.ground.label) !== 'captured');
        if (o.terrain && other) throw new Error(`operation ${i}: the world already has its own ground height grid (${other.label ?? 'not captured'}); remove it before making a collision proxy`);
        w.layers.ground.items = w.layers.ground.items.filter((x) => !(x.id === TERRAIN_ID && x.label === 'captured'));
        if (o.terrain) w.layers.ground.items.push(structuredClone(o.terrain));
      }
      continue;
    }
    if (o.op === 'set_bible') { w.bible = normalizeBible(o.bible); continue; }
    if (o.op === 'set_sound') {
      const ev = w.layers.events, keep = ev.items.filter((x) => !(typeof x.kind === 'string' && x.kind.startsWith('sound_')));
      for (const it of o.items) if (keep.some((x) => x.id === it.id)) throw new Error(`operation ${i}: id "${it.id}" exists`);
      ev.items = [...keep, ...o.items.map((it) => ({ ...it, label: 'hand_made', position: [0, 0, 0] }))];
      continue;
    }
    if (o.op === 'furnish_room') {
      const items = w.layers.build.items, { items: made } = roomItems(o.room, o.prefix, o.origin ?? [0, 0, 0]);
      for (const m of made) {
        if (items.some((x) => x.id === m.id)) throw new Error(`operation ${i}: id "${m.id}" exists`);
        const { role, ...item } = m; items.push(item);
      }
      continue;
    }
    if (o.op === 'set_cut_list') {
      const s = w.layers.shoot;
      s.cuts = o.cuts.map((c) => ({ camera: c.camera, start: c.start, end: c.end }));
      if (o.duration !== undefined) s.duration = o.duration;
      if (o.fps !== undefined) s.fps = o.fps;
      if (s.duration === undefined) s.duration = o.cuts[o.cuts.length - 1].end;
      continue;
    }
    const layer = w.layers[o.layer];
    if (o.op === 'add_item') {
      if (layer.items.some((x) => x.id === o.id)) throw new Error(`operation ${i}: id "${o.id}" exists`);
      const item = { id: o.id, kind: o.kind, label: o.label ?? 'hand_made', position: o.position ?? [0, 0, 0] };
      if (o.params !== undefined) item.params = clampGiven(o.kind, o.params);
      if (o.rotationY !== undefined) item.rotationY = wrapDeg(o.rotationY);
      layer.items.push(item);
    } else if (o.op === 'remove_item') {
      const n = layer.items.length;
      layer.items = layer.items.filter((x) => x.id !== o.id);
      if (layer.items.length === n) throw new Error(`operation ${i}: no item "${o.id}"`);
      if (o.layer === 'cast') dropCastText(w, o.id);
    } else if (o.op === 'set_label') layer.label = o.label;
    else if (o.op === 'move_item') {
      const it = layer.items.find((x) => x.id === o.id);
      if (!it) throw new Error(`operation ${i}: no item "${o.id}"`);
      it.position = o.position;
    } else if (o.op === 'rotate_item') {
      const it = layer.items.find((x) => x.id === o.id);
      if (!it) throw new Error(`operation ${i}: no item "${o.id}"`);
      it.rotationY = wrapDeg(o.rotationY);
    } else if (o.op === 'set_params') {
      const it = layer.items.find((x) => x.id === o.id);
      if (!it) throw new Error(`operation ${i}: no item "${o.id}"`);
      const e = checkParams(it.kind, o.params);
      if (e) throw new Error(`operation ${i}: ${e}`);
      it.params = { ...(it.params ?? {}), ...clampGiven(it.kind, o.params) };
    }
  }
  at.op = null;
  dropOrphanRoutes(w, new Set(castBefore));
  dropOrphanFollows(w, new Set(castBefore));
  fitSites(world, w, ops);   // a building put on a slope gets a level pad, a moved rock block settles (sitefit.mjs), in this same step
  const errors = validateWorld(w);
  if (errors.length) throw new Error('result invalid: ' + errors.join('; '));
  return w;
}

// Applies every operation or none. A refusal throws with its plain message and a short `type` (refusalType).
export function applyOperations(world, ops, opts = {}) {
  const at = { op: null };
  try { return applyAll(world, ops, opts, at); } catch (e) { e.type = refusalType(e.message, at.op); e.op = at.op; throw e; }
}

// Operations an outside agent may use besides OP_NAMES (agentapi.mjs). They are not in the typed-words prompt.
export const AGENT_OPS = Object.freeze({
  act_person: '{"op":"act_person","id":existing cast person id,"acts":[{"do":movement id or plain name ("walk","sit-down","sit","stand-up","talk","dance","pick-up",...) or "my:KEY","at":seconds,"speed"?:0.25..4,"on"?:id of the bench, chair, sofa, stool or bed to sit on (sit-down, sit, sit-talk only),"spot"?:which place on it, 0 first}]} (replaces their list; [] takes it away. "on" moves them to the seat in 1.1 s: from far off, give them a walk there first)',
  set_person_model: '{"op":"set_person_model","id":existing cast person id,"model":hash of a 3D model already imported into this browser, or null for the simple figure,"facing"?:0|90|180|270 (the side its face is turned to, only if asked)}',
  add_move: '{"op":"add_move","key":8 small letters or digits,"move":{"name","text","fps":15,"frames":2..450,"loop":false,"data":base64 movement clip}} (keeps a movement of the world\'s own; use it with act_person as "my:KEY")',
  remove_move: '{"op":"remove_move","key":key of the movement} (removes it and every use of it)',
});
// Names of the allowed operations, derived from the table above.
export const OP_NAMES = Object.keys(OPS);
// Field shapes shown to a model; kept beside OPS so they change together.
export const OP_SHAPES = {
  add_item: '{"op":"add_item","layer":LAYER,"id":"unique string","kind":KIND,"label":LABEL (optional),"position":[x,y,z] (optional, metres, y up),"params":{"name":number} (optional, only names listed for that KIND, values clamped to the range),"rotationY":degrees (optional)}',
  remove_item: '{"op":"remove_item","layer":LAYER,"id":"existing id"}',
  set_label: '{"op":"set_label","layer":LAYER,"label":LABEL}',
  move_item: '{"op":"move_item","layer":LAYER,"id":"existing id","position":[x,y,z]}',
  rotate_item: '{"op":"rotate_item","layer":LAYER,"id":"existing id","rotationY":degrees about the vertical axis}',
  set_params: '{"op":"set_params","layer":LAYER,"id":"existing id","params":{"name":number}} (only parameter names listed for the item kind; changes just those)',
  add_cast: '{"op":"add_cast","id":str,"kind":"person"|"vehicle"|"crowd","position":[x,y,z],"heading"?:deg,"scale"?:0.1..10,"name"?:str,"count"?:1..60 (crowd only),"label"?:LABEL}',
  remove_cast: '{"op":"remove_cast","id":existing cast id}',
  set_face: '{"op":"set_face","id":existing cast person id,"gender"?:"female"|"male","ethnicity"?:"middle_eastern"|"asian"|"white"|"black","seed"?:whole number (same seed = same face),"expression"?:"neutral"|"happy"|"surprise"|"smile_wide"|"squint"|"snarl"|"wink_left"|"wink_right"|... (20 labels, see face.mjs),"strength"?:0..1,"yaw"?:-60..60 deg,"pitch"?:-40..40 deg,"skin"?:"#rrggbb","clear"?:true (removes the face)}',
  set_cast: '{"op":"set_cast","id":existing cast id,"position"?:[x,y,z],"heading"?:deg,"scale"?:n,"name"?:str,"count"?:n,"label"?:LABEL}',
  add_camera: '{"op":"add_camera","id":str,"name"?:str,"focalLength"?:8..400 mm,"aperture"?:"f/2.8","aspect"?:n,"interpolation"?:"linear"|"ease","keyframes"?:[{t,position,target,focalLength}]}',
  set_camera: '{"op":"set_camera","id":existing camera id,"focalLength"?:mm,"aperture"?:"f/2.8","aspect"?:n,"near"?:m,"far"?:m,"interpolation"?:"linear"|"ease","name"?:str}',
  add_keyframe: '{"op":"add_keyframe","camera":existing camera id,"t":seconds,"position":[x,y,z],"target":[x,y,z],"focalLength"?:mm}',
  set_cut_list: '{"op":"set_cut_list","cuts":[{"camera":id,"start":s,"end":s}] (no gaps, from 0 to duration),"duration"?:seconds,"fps"?:n}',
  set_sky: '{"op":"set_sky","hour":0..24 (optional),"weather":"clear"|"overcast"|"rain"|"snow"|"fog" (optional),"amount":0..1 (optional, weather strength),"picture"?:{"from":"polyhaven","id":str,"size":"2k"|"4k","turn"?:-180..180,"ground"?:true}|null (a sky photo; null takes it away)}',
  terrain_create: '{"op":"terrain_create","size":33 (optional, 2..513 vertices per side),"cell":1 (optional metres),"seed":0 (optional),"amplitude":0 (optional, 0..100 metres of hills)}',
  terrain_brush: '{"op":"terrain_brush","tool":"raise"|"lower"|"smooth"|"flatten"|"paint","x":number,"z":number,"radius":number>0,"strength":number (optional),"material":"grass"|"dirt"|"sand"|"rock"|"snow"|"path" (paint only),"height":number (flatten target, optional),"core":number (optional, full strength inside this many metres)}',
};
