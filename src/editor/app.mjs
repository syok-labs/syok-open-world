// Editor model for the page: template picker, edit, undo/redo, save/load, GLB export. Pure: no DOM, no three.js.
// The browser layer (site/editor/editor.js) only draws this and forwards clicks.
import { restPoses, partsAtRest, cameraMoves } from '../exportrest.mjs';
import { createStore } from './store.mjs';
import { hookStore } from '../livelink.mjs';
import { createSelection } from './selection.mjs';
import { buildScene, sceneToGlbParts, sceneHasHeads } from './scene.mjs';
import { setLookOps } from './shoot-panel.mjs';
import { TEMPLATE_NAMES, buildTemplate } from '../templates.mjs';
import { saveToStorage, loadFromStorage, StorageError } from '../storage.mjs';
import { planCopy } from '../duplicate.mjs';
import { sceneToGlb } from '../glb.mjs';
import { lodParts } from '../lod.mjs';
import { modelsAsBoxes } from '../glbmerge.mjs';
import { levelFile, levelManifest } from '../levelexport.mjs';
import { godotLevel } from '../godotexport.mjs';
import { collectCredits } from '../geo.mjs';
import { photoShown, AERIAL_EXPORT_CREDIT } from '../groundphoto.mjs';
import { GNM_CREDIT } from '../face.mjs';
import { DEFAULT_SKY } from '../sky.mjs';
import { findSplatItem } from '../splatlayer.mjs';
import { groundMoved, LEVELLED } from '../sitefit.mjs';
import { TERRAIN_ID, TERRAIN_KIND, heightRange, validateTerrain } from '../terrain.mjs';

export const SAVE_NAME = 'syok-open-world-project';
export const DEFAULT_TEMPLATE = 'seaside_town';
const NUDGE_LIMIT = 1000;

export function templateChoices() {
  return TEMPLATE_NAMES.map((id) => ({ id, label: buildTemplate(id).name }));
}

const fileSlug = (name) => (String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'world');

export function createEditorApp({ adapter, template = DEFAULT_TEMPLATE } = {}) {
  let link = null;   // live link (src/livelink.mjs): set while building with friends
  let walking = null;   // walking routes (site/editor/walking.js): turns a changed route into a walkable one, in the same undo step
  const open = (world) => {
    const hooked = hookStore(createStore(world), () => link);
    return { ...hooked, apply(ops, opts) {
      const more = walking?.expand(hooked.getWorld, ops, opts);
      const next = hooked.apply(more?.ops.length ? [...ops, ...more.ops] : ops, opts);
      more?.done();
      return more?.ops.length ? hooked.getWorld() : next;
    } };
  };
  let store = open(buildTemplate(template));
  const startText = JSON.stringify(store.getWorld());   // the world this page began with, to tell whether there is anything to lose
  let newText = startText;   // the newest world made here (the starting one, or one from a template), for System status
  let currentTemplate = template;
  const selection = createSelection();
  const listeners = new Set();
  let unsub = null;
  // `reframe` tells the view to point the camera at a freshly loaded world (not after every edit).
  const emit = (reframe = false) => { for (const f of listeners) f({ reframe }); };
  const attach = () => { unsub?.(); unsub = store.subscribe(() => { selection.reconcile(store.getWorld()); emit(false); }); };
  attach();
  selection.subscribe(() => emit(false));

  const replaceWorld = (world) => { store = open(world); attach(); selection.clear(); link?.replaced(); emit(true); };
  const fail = (e) => ({ ok: false, message: e instanceof StorageError ? e.message : `Could not do that: ${e.message}` });

  return {
    selection,
    // A store-shaped view of the CURRENT world (it follows template/load swaps), for createNl. One apply = one undo step.
    nlStore: () => ({ getWorld: () => store.getWorld(), apply: (ops, opts) => store.apply(ops, opts) }),
    // For operations the editor itself makes (loose things, baked motion). One apply = one undo step.
    applyInternal(ops) { try { store.apply(ops, { internal: true }); return { ok: true }; } catch (e) { return fail(e); } },
    template: () => currentTemplate,
    isStartingWorld: () => JSON.stringify(store.getWorld()) === startText,
    isUnchangedNewWorld: () => JSON.stringify(store.getWorld()) === newText,
    worldName: () => store.getWorld().name,
    setWalking(w) { walking = w; },
    takeRouteNote: () => walking?.takeNote() ?? '',
    amendRoutes(ops) { if (link) store.apply(ops); else store.base.amend(ops); },
    getScene: () => buildScene(store.getWorld(), selection.get()),
    newFromTemplate(id) {
      replaceWorld(buildTemplate(id)); currentTemplate = id; newText = JSON.stringify(store.getWorld());
      return { ok: true, message: `Started from the "${store.getWorld().name}" template.` };
    },
    // Opens a world that did not come from a save (for example a share link). It is checked first; a bad one changes nothing.
    openWorld(world) {
      try { replaceWorld(world); return { ok: true, message: `Opened "${store.getWorld().name}".` }; }
      catch (e) { return fail(e); }
    },
    // Replaces the current world with another one as one undo step (the Undo button brings the old world back).
    restoreWorld(world, { reframe = false } = {}) {
      try { store.replace(world); if (reframe) emit(true); return { ok: true, message: `Restored "${store.getWorld().name}". Press Undo to go back.` }; }
      catch (e) { return fail(e); }
    },
    // ---- a character or animal from Templates (src/templatecatalog.mjs castOps makes the operations). ONE undo step; nothing is replaced. ----
    // Narrow on purpose (internal operations are allowed here): only new cast members, checked by the cast validators, and the look and face of those members.
    addFromTemplate(ops) {
      const added = new Set(Array.isArray(ops) ? ops.filter((o) => o?.op === 'add_cast').map((o) => o.id) : []);
      if (!added.size || !ops.every((o) => ['add_cast', 'set_look', 'set_face'].includes(o?.op) && added.has(o.id))) return { ok: false, message: 'Only new characters and animals can be added this way.' };
      try { store.apply(ops, { internal: true }); } catch (e) { return fail(e); }
      return { ok: true, message: 'Added. Undo takes it back.' };
    },
    lasting: () => adapter?.lasting !== false,   // false when this browser blocks storage and notes last only until the page closes
    // Small notes the panels keep on this device through the same storage as Save (the Film panel's shot states). Never throws; text only.
    async keepGet(name) { try { const v = await adapter?.get(name); return typeof v === 'string' ? v : null; } catch { return null; } },
    async keepPut(name, text) { try { await adapter.put(name, String(text)); return true; } catch { return false; } },
    async keepRemove(name) { try { await adapter?.remove?.(name); return true; } catch { return false; } },
    canUndo: () => store.canUndo(),
    canRedo: () => store.canRedo(),
    history: () => store.history(),   // for View replay (Layout Builder): reads the undo list, changes nothing
    undo: () => store.undo(),
    redo: () => store.redo(),
    select: (layer, id) => selection.select(layer, id),
    clearSelection: () => selection.clear(),
    selectedItem() {
      const s = selection.get(); if (!s) return null;
      const it = store.getWorld().layers[s.layer].items.find((i) => i.id === s.id);
      return it ? { layer: s.layer, id: s.id, kind: it.kind, position: [...(it.position ?? [0, 0, 0])], material: it.material ?? null } : null;
    },
    // Moves the selected item by (dx, dz) metres on the ground plane. One call is one undo step.
    nudgeSelected(dx, dz) {
      const it = this.selectedItem();
      if (!it) return { ok: false, message: 'Click an object first.' };
      if (![dx, dz].every(Number.isFinite)) return { ok: false, message: 'Bad move.' };
      const p = [it.position[0] + dx, it.position[1], it.position[2] + dz];
      if (p.some((v) => Math.abs(v) > NUDGE_LIMIT)) return { ok: false, message: 'That is outside the world.' };
      const before = store.getWorld();
      try { store.apply([{ op: 'move_item', layer: it.layer, id: it.id, position: p }]); } catch (e) { return fail(e); }
      return { ok: true, message: [`Moved ${it.id}.`, groundMoved(before, store.getWorld()) && LEVELLED, this.takeRouteNote()].filter(Boolean).join(' ') };
    },
    // Puts the selected item at a typed position [x, y, z] in metres. One call is one undo step; the same place is no step.
    moveSelectedTo(position) {
      const it = this.selectedItem();
      if (!it) return { ok: false, message: 'Click an object first.' };
      if (!Array.isArray(position) || position.length !== 3 || !position.every(Number.isFinite)) return { ok: false, message: 'Bad position.' };
      if (position.some((v) => Math.abs(v) > NUDGE_LIMIT)) return { ok: false, message: 'That is outside the world.' };
      if (position.every((v, i) => v === it.position[i])) return { ok: true, message: `${it.id} is already there.` };
      const before = store.getWorld();
      try { store.apply([{ op: 'move_item', layer: it.layer, id: it.id, position: [...position] }]); } catch (e) { return fail(e); }
      return { ok: true, message: [`Moved ${it.id}.`, groundMoved(before, store.getWorld()) && LEVELLED, this.takeRouteNote()].filter(Boolean).join(' ') };
    },
    // Sets (or with null removes) the material preset of the selected ground or build object. One undo step.
    setMaterialSelected(name) {
      const it = this.selectedItem();
      if (!it) return { ok: false, message: 'Click an object first.' };
      try { store.apply([{ op: 'set_material', layer: it.layer, id: it.id, material: name }], { internal: true }); } catch (e) { return fail(e); }
      return { ok: true, message: name === null ? `Removed the material of ${it.id}.` : `${it.id} is now ${name}. Undo takes it back.` };
    },
    // Names the selected thing (op set_name), or takes its name off with blank text. One undo step.
    setNameSelected(name) {
      const it = this.selectedItem();
      if (!it) return { ok: false, message: 'Click an object first.' };
      const text = String(name ?? '').trim();
      try { store.apply([{ op: 'set_name', layer: it.layer, id: it.id, name: text || null }], { internal: true }); } catch (e) { return fail(e); }
      return { ok: true, message: text ? `Named it "${text}". Undo takes it back.` : 'Removed the name. Undo brings it back.' };
    },
    // Sets one field of the look of a cast person (src/look.mjs), or with field 'clear' goes back to the look the id gives. One undo step.
    setLook(id, field, value) {
      try { store.apply(setLookOps(id, field, value), { internal: true }); } catch (e) { return fail(e); }
      return { ok: true, message: field === 'clear' ? `${id} is back to the automatic look. Undo takes it back.` : `Changed the look of ${id}. Undo takes it back.` };
    },
    // A copy of the selected thing beside it, selected afterwards. One call is one undo step.
    duplicateSelected() {
      const s = selection.get();
      if (!s) return { ok: false, message: 'Click an object first.' };
      const plan = planCopy(store.getWorld(), s.layer, s.id);
      if (plan.error) return { ok: false, message: plan.error };
      try { store.apply([plan.op], { internal: true }); } catch (e) { return fail(e); }
      selection.select(plan.layer, plan.id);
      return { ok: true, message: plan.message };
    },
    // a cast member's reference sheet (charsheet.mjs), or null to take it away
    setSheet(id, sheet) {
      try { store.apply([{ op: 'set_sheet', id, sheet }], { internal: true }); } catch (e) { return fail(e); }
      return { ok: true, message: 'Reference sheet saved. Undo takes it back.' };
    },
    removeSelected() {
      const it = this.selectedItem();
      if (!it) return { ok: false, message: 'Click an object first.' };
      try { store.apply([{ op: 'remove_item', layer: it.layer, id: it.id }]); } catch (e) { return fail(e); }
      return { ok: true, message: `Removed ${it.id}. Undo brings it back.` };
    },
    // ---- terrain and sky (the panels in site/editor/panels.js drive these) ----
    // The current height grid, or null. Returned as a copy.
    terrain() {
      const t = store.getWorld().layers.ground.items.find((i) => i.id === TERRAIN_ID && i.kind === TERRAIN_KIND);
      return t && !validateTerrain(t) ? t : null;
    },
    terrainInfo() { const t = this.terrain(); return t ? { size: t.size, cell: t.cell, extent: (t.size - 1) * t.cell, ...heightRange(t) } : null; },
    // Flat ground of `size` x `size` vertices, `cell` metres apart. Replaces any terrain. One undo step.
    createTerrain({ size = 33, cell = 2 } = {}) {
      try { store.apply([{ op: 'terrain_create', size, cell, amplitude: 0 }]); } catch (e) { return fail(e); }
      return { ok: true, message: `Made flat terrain, ${(size - 1) * cell} metres across. Pick a brush tool and drag on the ground.` };
    },
    // A brush dab (a terrain_brush operation without the "op" key). Use between beginGroup and endGroup for one undo step per stroke.
    brush(dab) {
      try { store.apply([{ op: 'terrain_brush', ...dab }]); } catch (e) { return fail(e); }
      return { ok: true, message: 'Brushed.' };
    },
    sky: () => ({ ...DEFAULT_SKY, ...(store.getWorld().sky ?? {}) }),
    setSky(fields) {
      try { store.apply([{ op: 'set_sky', ...fields }]); } catch (e) { return fail(e); }
      return { ok: true, message: 'Sky changed.' };
    },
    // ---- real neighbourhood (src/mapbuild.mjs makes the operation from downloaded tiles; site/editor/mapload.js does the download) ----
    // Applies a load_map operation as ONE undo step. The credit travels with it: layers keep it and the GLB export writes it.
    loadMap(op) {
      if (!op || op.op !== 'load_map') return { ok: false, message: 'Could not do that: this is not a map load.' };
      try { store.apply([op], { internal: true }); } catch (e) { return fail(e); }
      const n = op.place?.counts.buildings ?? op.buildings?.length ?? 0, r = (op.roads?.length ?? 0);   // place counts what the map holds: a long street roof is one building, drawn in pieces
      emit(true);
      return { ok: true, message: `Loaded ${n} buildings and ${r} road pieces${op.terrain ? ' with terrain' : ' on flat ground'}. Undo takes it back.` };
    },
    // ---- imported models (src/glbimport.mjs; site/editor/glbimport-panel.js). Several copies changed together are ONE undo step. ----
    placeModels(ops) {
      if (!Array.isArray(ops) || !ops.length || ops.some((o) => o?.op !== 'place_model')) return { ok: false, message: 'Could not do that: this is not a model change.' };
      try { store.apply(ops, { internal: true }); } catch (e) { return { ok: false, message: e.message.replace(/^operation \d+: /, '') }; }
      return { ok: true, message: 'Saved. Undo takes it back.' };
    },
    // ---- sound cues (src/soundshots.mjs builds the operation; site/editor/sound-panel.js edits). ONE undo step. Text cues only: no audio is made. ----
    setSound(op) {
      if (!op || op.op !== 'set_sound') return { ok: false, message: 'Could not do that: this is not a sound change.' };
      try { store.apply([op], { internal: true }); } catch (e) { return fail(e); }
      emit(true);
      return { ok: true, message: `Saved ${op.items.length} sound cue${op.items.length === 1 ? '' : 's'}. Undo takes it back.` };
    },
    // ---- written actions of the cast (src/actions.mjs builds the operation; site/editor/actions-panel.js edits). ONE undo step. ----
    setActions(op) {
      if (!op || op.op !== 'set_actions') return { ok: false, message: 'Could not do that: this is not an action change.' };
      try { store.apply([op], { internal: true }); } catch (e) { return fail(e); }
      return { ok: true, message: 'Actions saved. Undo takes it back.' };
    },
    // ---- the cut track of the Multicam view (src/multicam.mjs builds the operation; site/editor/multicam-panel.js). ONE undo step. ----
    setCuts(op) {
      if (!op || op.op !== 'set_cut_list') return { ok: false, message: 'Could not do that: this is not a cut list.' };
      try { store.apply([op]); } catch (e) { return fail(e); }
      return { ok: true, message: 'Cut track saved. Undo takes it back.' };
    },
    // ---- interiors (src/interiors.mjs builds the operation; site/editor/interiors-panel.js asks for it). ONE undo step. ----
    furnishRoom(op) {
      if (!op || op.op !== 'furnish_room') return { ok: false, message: 'Could not do that: this is not a room.' };
      const before = store.getWorld().layers.build.items.length;
      try { store.apply([op], { internal: true }); } catch (e) { return fail(e); }
      emit(true);
      return { ok: true, message: `Added a ${op.room.style} room: ${store.getWorld().layers.build.items.length - before} items. Undo takes it back.` };
    },
    // ---- captured ground layer (src/splatlayer.mjs; site/editor/captured-panel.js draws it with Spark). ONE undo step. The splat file itself is never stored. ----
    captured: () => findSplatItem(store.getWorld()),
    // the collision proxy (a height grid labelled captured, src/splatproxy.mjs), or null
    capturedProxy() { const t = store.getWorld().layers.ground.items.find((i) => i.id === TERRAIN_ID && i.kind === TERRAIN_KIND && i.label === 'captured'); return t ?? null; },
    setCaptured(op) {
      if (!op || op.op !== 'set_captured') return { ok: false, message: 'Could not do that: this is not a captured-layer change.' };
      try { store.apply([op], { internal: true }); } catch (e) { return fail(e); }
      return { ok: true, message: op.item ? 'Captured layer saved in the world (the file itself is not). Undo takes it back.' : 'Removed the captured layer (and its collision proxy, if it had one). Undo brings it back.' };
    },
    // ---- project Bible (src/bible.mjs; site/editor/bible-panel.js edits). ONE undo step. ----
    bible: () => store.getWorld().bible ?? { characters: [], locations: [], style: '' },
    setBible(op) {
      if (!op || op.op !== 'set_bible') return { ok: false, message: 'Could not do that: this is not a Bible change.' };
      try { store.apply([op], { internal: true }); } catch (e) { return fail(e); }
      emit(true);
      return { ok: true, message: `Saved the Bible: ${op.bible.characters.length} character${op.bible.characters.length === 1 ? '' : 's'}, ${op.bible.locations.length} location${op.bible.locations.length === 1 ? '' : 's'}${op.bible.brief ? ', and your brief' : ''}. Undo takes it back.` };
    },
    // ---- camera feel (src/camrig.mjs; site/editor/camrig-panel.js). ONE undo step. rig null = back to a plain tripod. ----
    setRig(id, rig) {
      try { store.apply([{ op: 'set_rig', id, rig }], { internal: true }); } catch (e) { return fail(e); }
      return { ok: true, message: rig ? 'Camera feel saved. Undo takes it back.' : 'Camera is back to a plain tripod. Undo takes it back.' };
    },
    // ---- live link (src/livelink.mjs; site/editor/live-panel.js). liveBase is the plain store under it; refresh redraws the buttons. ----
    liveBase: () => store.base,
    setLiveLink(l) { link = l; emit(false); },
    refresh: () => emit(false),
    // ---- a take from a phone used as the camera (src/phonepose.mjs builds the operations). ONE undo step. ----
    applyTake(ops) {
      try { store.apply(ops, { internal: true }); } catch (e) { return fail(e); }
      emit(true);
      return { ok: true, message: 'Take saved. Undo takes it back.' };
    },
    // The credit lines saved in the world (map data licences), for the status line.
    credits: () => collectCredits(store.getWorld()),
    beginGroup: () => store.beginGroup(),
    endGroup: () => store.endGroup(),
    async save() {
      try { const r = await saveToStorage(adapter, SAVE_NAME, store.getWorld()); return { ok: true, message: `Saved in this browser (${r.bytes} characters).` }; }
      catch (e) { return fail(e); }
    },
    async load() {
      try {
        const r = await loadFromStorage(adapter, SAVE_NAME, { recover: true });
        replaceWorld(r.world);
        return { ok: true, message: r.recoveredFromBackup ? 'The main save was damaged, so the backup copy was loaded.' : 'Loaded your saved project.' };
      } catch (e) { return e?.code === 'not_found' ? { ok: false, message: 'Nothing saved in this browser yet.' } : fail(e); }
    },
    // True when the scene has cast people with a face: the page must load the head model (about 32 MB) before drawing or exporting them.
    needsHeads: () => sceneHasHeads(buildScene(store.getWorld(), null)),
    // Returns the .glb bytes for what is on screen. Throws nothing the page cannot show: errors come back as { ok: false }.
    // headPieces(face) -> pieces from face.mjs buildHeadMesh, or null while the head model is not loaded (those heads export as plain boxes).
    // Credits: every layer credit in the world, plus the Google GNM line when at least one real head is in the file.
    // modelBoxes: put each imported model in as a plain box of its size (for callers that cannot wait for the model files, see the agent API;
    // the page's own Export adds the real models with their textures instead, so it leaves this off).
    exportGlb({ headPieces = null, godot = false, lod = null, modelBoxes = false } = {}) {
      try {
        const scene = this.getScene();
        let heads = 0;
        const wrapped = headPieces ? (face) => { const p = headPieces(face); if (p) heads++; return p; } : null;
        // fallen things are written where they come to rest, and every camera goes in with its move
        const world = store.getWorld(), rests = restPoses(world), cameras = cameraMoves(world);
        const parts = partsAtRest(sceneToGlbParts(scene, wrapped), rests);
        const credits = [...collectCredits(store.getWorld()), ...(photoShown(world) ? [AERIAL_EXPORT_CREDIT] : []), ...(heads ? [GNM_CREDIT] : [])];
        let bytes, extra = '', filename = `${fileSlug(scene.name)}.glb`;
        if (godot) {
          // Opt-in Godot names (src/godotexport.mjs): -col on solid shapes, a -navmesh mesh, the level manifest in the scene extras. The default export below is unchanged.
          const lm = levelManifest(store.getWorld());
          if (!lm.ok) return { ok: false, message: lm.errors.join(' ') };
          const g = godotLevel({ parts, manifest: lm.manifest, name: scene.name });
          if (!g.ok) return { ok: false, message: g.errors.join(' ') };
          bytes = sceneToGlb({ name: scene.name, parts: g.parts, credits, extras: g.extras, cameras });
          filename = `${fileSlug(scene.name)}.godot.glb`;
          extra = ` Godot names: ${g.counts.collisionMeshes} shape${g.counts.collisionMeshes === 1 ? '' : 's'} with -col, ${g.counts.navmeshes} -navmesh.${g.warnings.length ? ' ' + g.warnings.join(' ') : ''}`;
        } else if (lod) {
          // lod: the simplifier. Heavy shapes get two lighter copies for far away, named as game engines expect (src/lod.mjs).
          const r = lodParts(parts, lod);
          bytes = sceneToGlb({ name: scene.name, parts: r.parts, credits, cameras });
          filename = `${fileSlug(scene.name)}.far-copies.glb`;
          extra = r.copied ? ` ${r.copied} shape${r.copied === 1 ? '' : 's'} got lighter far copies (_LOD1, _LOD2): ${r.before.toLocaleString('en-US')} triangles near, ${r.lightest.toLocaleString('en-US')} at the farthest. A plain 3D viewer shows the copies on top of each other; a game engine shows one at a time.` : ' No shape here is heavy enough to need a lighter copy.';
        } else bytes = sceneToGlb({ name: scene.name, parts, credits, cameras });
        if (cameras.length) extra += ` ${cameras.length} camera${cameras.length === 1 ? '' : 's'}${cameras.some((c) => c.samples.length > 1) ? ' with their moves' : ''}.`;
        if (rests.size) extra += ` ${rests.size} thing${rests.size === 1 ? '' : 's'} where ${rests.size === 1 ? 'it comes' : 'they come'} to rest.`;
        const boxed = scene.meshes.filter((m) => m.type === 'head').length - heads;
        let models = '';
        if (modelBoxes) { const r = modelsAsBoxes(store.getWorld(), bytes); bytes = r.bytes; if (r.count) models = ` ${r.count} imported model${r.count === 1 ? '' : 's'} as ${r.count === 1 ? 'a plain box' : 'plain boxes'}.`; }
        return { ok: true, bytes, filename, message: `Exported ${scene.meshes.length} shapes (${bytes.length} bytes).${extra}${heads ? ` ${heads} with a human head.` : ''}${boxed > 0 ? ` ${boxed} head${boxed === 1 ? '' : 's'} left as plain boxes because the head model was not loaded.` : ''}${models}` };
      } catch (e) { return fail(e); }
    },
    // Game level manifest (src/levelexport.mjs): spawns, cameras, colliders, walkable area, events, as one .level.json text. Never throws.
    exportLevel() {
      const r = levelFile(store.getWorld());
      if (!r.ok) return { ok: false, message: r.errors.join(' ') };
      const c = r.counts;
      return { ok: true, text: r.text, filename: r.filename, counts: c, message: `Exported level: ${c.spawns} spawn${c.spawns === 1 ? '' : 's'}, ${c.cameras} camera${c.cameras === 1 ? '' : 's'}, ${c.colliders} collider${c.colliders === 1 ? '' : 's'}, ${c.holes} footprint${c.holes === 1 ? '' : 's'} to cut from the walkable area.${r.warnings.length ? ' Note: ' + r.warnings.join(' ') : ''}` };
    },
    subscribe(f) { listeners.add(f); return () => listeners.delete(f); },
  };
}
