// The ready-made parts of the building fronts (./fronts/, read by src/frontkit.mjs): fetched once, from this page's own files, the first time a world
// with map buildings is drawn with the Look. Until they are here, and if they never come, the fronts are drawn with their painted windows alone.
import { decodeKit } from './src/frontkit.mjs';

let kit = null, asked = null;
const waiting = new Set();
const get = async (name) => {
  const r = await fetch(new URL(`./fronts/${name}`, import.meta.url));
  if (!r.ok) throw new Error(`front parts: ${name} answered ${r.status}`);
  return r;
};
// The parts for this drawing, or null when it has no fronts, is drawn plainly, or the parts are still on their way: `redraw` is then called once when
// they arrive (hand in the same function every time).
export function frontKitFor({ fronts, level, redraw }) {
  if (!fronts || !level || level === 'plain') return null;
  if (kit) return kit;
  waiting.add(redraw);
  asked ??= Promise.all([get('parts.json').then((r) => r.json()), get('parts.bin').then((r) => r.arrayBuffer())]).then(([list, data]) => {
    kit = decodeKit(list, data);
    for (const fn of waiting) fn();
    waiting.clear();
  }).catch(() => { waiting.clear(); });   // the painted windows stay; a reload asks again
  return null;
}
