// Clip keeper (browser layer): puts a file in the clip store and its record in the Library, together, for every part of the page that makes or takes in media.
// One at a time, so two files kept close together never overwrite each other's record. 'syok:library' tells an open Library to read itself again.
import { loadLibrary, saveLibrary, addItem, MAX_TITLE } from './src/library.mjs';
import { titleFrom, libraryTypeFor } from './src/clips.mjs';
import { putClip, putModel, removeClip } from './clipstore.js';

let queue = Promise.resolve();
// While a file is being stored, <html data-keeping="n"> says so: the file is still being read from a blob: address, so the page is not done
// with it (the browser tests wait for this before they leave the page).
let keeping = 0;
const count = (by) => { keeping += by; if (keeping) document.documentElement.dataset.keeping = String(keeping); else delete document.documentElement.dataset.keeping; };
function run(work) {
  count(1);
  const job = queue.then(work);
  queue = job.catch(() => {}).then(() => count(-1));
  return job;
}
// The same signal while a list of kept files is read again: its small pictures start loading at the end of that, which on a slow machine is well
// after the file itself was stored. Hands the same promise back.
export function busyWhile(job) { count(1); job.then(() => count(-1), () => count(-1)); return job; }
// what: { blob, name, type? (Library kind), title?, note?, tags? }. Resolves with { id, clip } (the record id and the clip record); throws an Error ready to show.
export function keepClip(adapter, what) {
  return run(async () => {
    const clip = await putClip(what.blob, what.name);
    try {
      const r = addItem(await loadLibrary(adapter), {
        type: what.type ?? libraryTypeFor(clip.kind), title: (what.title?.trim() || titleFrom(what.name)).slice(0, MAX_TITLE), clip: clip.id, source: clip.name,
        ...(what.note ? { note: what.note } : {}), ...(what.tags ? { tags: what.tags } : {}),
      });
      await saveLibrary(adapter, r.library);
      document.dispatchEvent(new CustomEvent('syok:library'));
      return { id: r.id, clip };
    } catch (e) { await removeClip(clip.id).catch(() => {}); throw e; }   // no record, so no hidden file taking up room
  });
}
// An imported 3D model: its bytes under `id` (from its hash) and one Library record of kind "model". The same file again is kept once.
export function keepModel(adapter, { blob, id, name }) {
  return run(async () => {
    const lib = await loadLibrary(adapter), known = lib.items.some((i) => i.clip === id);
    const clip = await putModel(blob, { id, name });
    if (!known) {
      try {
        await saveLibrary(adapter, addItem(lib, { type: 'model', title: titleFrom(name), clip: id, source: name.slice(0, 120) }).library);
      } catch (e) { await removeClip(id).catch(() => {}); throw e; }
    }
    document.dispatchEvent(new CustomEvent('syok:library'));
    return clip;
  });
}
