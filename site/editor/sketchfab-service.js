// The one Sketchfab service of the page (docs/sketchfab.md). The sign-in is kept through the page's own storage helper, in this browser only.
// The connection switch in Settings > Advanced stops it here: while it is OFF no request is made.
import { createSketchfab } from './src/sketchfab.mjs';
import { assetsBlocked } from './src/advsettings.mjs';

const KEY = 'sketchfab-sign-in';
const savedStorage = () => { try { return window.localStorage; } catch { return null; } };
export const sketchfabBlocked = () => assetsBlocked(savedStorage());
const refused = () => { const message = sketchfabBlocked(); return message ? { ok: false, message, code: 'connections_off' } : null; };

let app = null, service = null;
export const bindSketchfab = (the) => { app = the; };
export function sketchfabService() {
  if (service) return service;
  const real = createSketchfab({
    get: (url, init) => (sketchfabBlocked() ? Promise.reject(new Error('off')) : window.fetch(url, init)),
    keepGet: () => app.keepGet(KEY), keepPut: (text) => app.keepPut(KEY, text), keepRemove: () => app.keepRemove(KEY),
  });
  // asked again after the answer: the switch may have been turned off while it was on its way
  const gated = (method) => async (...args) => refused() ?? (await method(...args).then((answer) => refused() ?? answer));
  service = Object.freeze({ ...real, search: gated(real.search), model: gated(real.model) });
  return service;
}
