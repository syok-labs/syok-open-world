// The ready movements in the page: fetches the movement data of this site (./movements/*.bin) the first time a world with people needs it,
// once, and hands it to ./src/movements.mjs. Same-origin files at a relative address; there is no other host. Until a file is here (or when it
// cannot be had, for example offline) people walk and stand the older way (./src/animate.mjs).
import { setMovementData } from './src/movements.mjs';
import { neededGroups } from './src/acts.mjs';

export const MOVEMENTS_FAILED = 'The ready movements could not be loaded, so people move the older, simpler way.';
const listeners = new Set(), groups = new Map(); // name -> the promise of its file

// fn(state, message): 'ready' when a file has arrived (draw again), 'failed' with one line to show.
export function onMovements(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const tell = (state, message = '') => { for (const f of listeners) f(state, message); };

function load(group) {
  if (!groups.has(group)) {
    groups.set(group, fetch(new URL(`./movements/${group}.bin`, import.meta.url))
      .then((r) => { if (!r.ok) throw new Error(`the file answered ${r.status}`); return r.arrayBuffer(); })
      .then((data) => { setMovementData(group, data); tell('ready'); })
      .catch(() => { groups.delete(group); tell('failed', MOVEMENTS_FAILED); }));   // asked again the next time the world is drawn
  }
  return groups.get(group);
}
// Loads what this world's people need. Never rejects; recording and pictures wait for it.
export function ensureMovements(world) { return Promise.all(neededGroups(world).map(load)).then(() => {}); }
