// Human heads in the page: loads Google's GNM Head model (our own copy in site/vendor/gnm, about 32 MB) the first time a
// cast person with a face is drawn or exported, and never before. Nothing is fetched at page start. The same-origin files are
// read by site/vendor/gnm/gnm.mjs from the relative folder below; there is no other host. The mesh maths is in ./src/face.mjs.
import { buildHeadMesh, faceKey } from './src/face.mjs';

const GNM = '../vendor/gnm/gnm.mjs';
const DATA = new URL('../vendor/gnm/data/', import.meta.url).href;
const KEEP = 16; // finished heads kept in memory (each is about 1 MB)

// on(fn) registers fn(state) for every change: 'loading' -> 'ready' or 'failed'.
export function createFaces() {
  const listeners = new Set();
  let state = 'idle', error = '', head = null, makeRng = null, loading = null;
  const cache = new Map();
  const set = (s, e = '') => { state = s; error = e; for (const f of listeners) f(s); };
  return {
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    state: () => state,
    error: () => error,
    // Starts loading once; later calls return the same promise. Never throws: a failure is state 'failed' and heads stay plain boxes.
    ensure() {
      if (!loading) {
        set('loading');
        loading = import(GNM).then(async (mod) => { head = await mod.loadGnmHead(DATA); makeRng = mod.makeRng; set('ready'); })
          .catch((e) => set('failed', e.message));
      }
      return loading;
    },
    // Pieces for a face (see src/face.mjs buildHeadMesh), or null while the model is not loaded. Cached by settings.
    pieces(face) {
      if (!head) return null;
      const key = faceKey(face);
      let p = cache.get(key);
      if (p) { cache.delete(key); } else { p = buildHeadMesh(head, face, makeRng); }
      cache.set(key, p);
      while (cache.size > KEEP) cache.delete(cache.keys().next().value);
      return p;
    },
  };
}
