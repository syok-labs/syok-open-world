// THE ONE PLACE that says whether an imported model's file may leave this browser. Every way out asks here before it puts a file in anything.
// Pure: no DOM, no network, no storage. The reason: Fab's terms (docs/fab.md) let films and pictures be shared, not the 3D file itself,
// except with people who work on the same project.
//   'download'  a file saved to the person's own computer (world file, GLB, Godot, the Library's Download)      -> goes in, with one sentence
//   'storage'   a copy kept in the person's own private Syok storage                                           -> goes in
//   'link'      a link somebody else opens                                                                     -> left out, unless ticked
//   'room'      friends building live                                                                          -> left out, unless ticked
// A way that is not named here is refused (it throws), so a new way out cannot forget to choose. test/fab.test.mjs fails when a new
// part of the page reads model files without being listed there.
import { modelItems, parseGlb, writeGlb } from './glbimport.mjs';
import { FAB, FAB_SENTENCE, checkFabOrigin } from './fab-refs.mjs';

export const WAYS = Object.freeze({ download: 'mine', storage: 'mine', link: 'others', room: 'others' });
const whose = (way) => { if (!Object.hasOwn(WAYS, way)) throw new Error(`unknown way out "${way}"`); return WAYS[way]; };

/** The world's Fab models: Map of file hash -> name. */
export function fabModels(world) {
  const out = new Map();
  for (const it of modelItems(world)) if (it.origin?.from === FAB && !out.has(it.model.hash)) out.set(it.model.hash, it.model.name);
  return out;
}

// The same mark written inside the model file, so a copy taken from the Library or a downloaded scene is still known when it is brought in again.
export function readFabStamp(bytes) {
  try { const o = parseGlb(bytes).json.asset?.extras?.syokFab; return o && !checkFabOrigin(o) ? { from: FAB, name: o.name } : null; } catch { return null; }
}
export function stampFab(glb, name) {
  const { json, bin } = parseGlb(glb);
  json.asset = { ...json.asset, extras: { ...json.asset?.extras, syokFab: { from: FAB, name } } };
  return writeGlb(json, bin);
}

/** May this one model file go this way? team = the person ticked that these people work on the project with them.
 * -> { send, fab, name }: fab by the world's item or by the mark inside the file. */
export function mayLeave(way, { world, hash, bytes, team = false }) {
  const others = whose(way) === 'others';
  const named = fabModels(world).get(hash), mark = bytes ? readFabStamp(bytes) : null;
  const fab = named !== undefined || !!mark;
  return { send: !(fab && others && team !== true), fab, name: named ?? mark?.name ?? null };
}

/** The one plain sentence (or two) for what happened to the Fab models on this way out, or ''. kept and left are names. */
export function leavingNote(way, { kept = [], left = [] } = {}) {
  const others = whose(way) === 'others';
  if (left.length) return ` Left out, so they see a plain box: ${[...new Set(left)].join(', ')}. ${FAB_SENTENCE}`;
  if (!kept.length || way === 'storage') return '';
  return others ? ` Fab models included, because you ticked that these people work on this project with you. ${FAB_SENTENCE}` : ` ${FAB_SENTENCE}`;
}
