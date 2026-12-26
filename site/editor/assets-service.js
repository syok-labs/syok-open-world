// The one Poly Haven service of the page (docs/polyhaven.md). Made on first use; nothing is fetched before a person or the AI asks.
// The connection switch in Settings > Advanced stops it here, for every part of the page that uses it: no method reaches the service while
// it is OFF (kept lists are not used either, since a shelf would draw their pictures straight from Poly Haven), and no request is made.
import { createPolyhaven } from './src/polyhaven.mjs';
import { assetsBlocked } from './src/advsettings.mjs';
import { getAsset, putAsset } from './clipstore.js';

const savedStorage = () => { try { return window.localStorage; } catch { return null; } };
const blocked = () => assetsBlocked(savedStorage());
const refused = () => { const message = blocked(); return message ? { ok: false, message, code: 'connections_off' } : null; };
// Asked again after the answer: the switch may have been turned off while it was on its way.
const gated = (real) => Object.freeze(Object.fromEntries(Object.entries(real).map(([name, method]) => [name, async (...args) => {
  const before = refused();
  if (before) return before;
  const answer = await method(...args);
  return refused() ?? answer;
}])));

let service = null;
export function assetsService() {
  service ??= gated(createPolyhaven({ fetch: (url, init) => (blocked() ? Promise.reject(new Error(blocked())) : window.fetch(url, init)), keepGet: getAsset, keepPut: putAsset }));
  return service;
}
