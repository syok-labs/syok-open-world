// How a saved world names a model the person downloaded from Fab (fab.com, the free Quixel Megascans scans), and what Fab's terms mean for
// it here. Pure: no imports but the text cleaner. What the whole part does: docs/fab.md.
//   an imported-model item's origin = { from: 'fab', name }
// The page never asks Fab for anything: the person downloads the file themselves and opens it here. The origin stays with the item, also in a
// world somebody else receives, so that ./leaving.mjs can keep the file from being passed on.
import { cleanText } from './sketchfab-refs.mjs';

export const FAB = 'fab';
export const MAX_FAB_NAME = 120;
export const FAB_SENTENCE = 'Fab lets you share films and pictures freely, but not the 3D file itself.';
export const TEAM_LABEL = 'These people work on this project with me';
export const missingFabText = (name) => `${name} is a Fab model and its file is not in this browser, so a plain box stands in its place. Get it from Fab yourself and open the downloaded file again.`;

// null when valid, otherwise a plain message.
export function checkFabOrigin(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return 'model origin must be an object';
  const extra = Object.keys(o).find((k) => !['from', 'name'].includes(k));
  if (extra) return `model origin has unknown field "${extra}"`;
  if (o.from !== FAB) return `model origin.from must be "${FAB}"`;
  if (typeof o.name !== 'string' || !o.name || cleanText(o.name, MAX_FAB_NAME) !== o.name) return `model origin.name must be one line of at most ${MAX_FAB_NAME} characters`;
  return null;
}

// The person's words as a search of the free Quixel Megascans 3D models. It is only ever a link they press: nothing is asked by the page.
export const searchAddress = (words) => 'https:' + '//' + `www.fab.com/search?q=${encodeURIComponent(String(words ?? '').trim().slice(0, 80).toWellFormed())}&seller=Quixel%20Megascans&is_free=1&listing_types=3d-model`;

// Fab names its downloads in one way: words, the scan's own short code and the size, all in small letters, such as
// "industrial_miscellaneous_military_crate_wood_old_03_wlkice0_high.glb" or "..._wlkice0_gltf_mid.zip" (seen on fab.com, 29 Dec 2026).
// A file with such a name is taken as one from Fab wherever it is brought in, so that the sharing guard covers it too.
const DOWNLOAD = /^((?:[a-z0-9]+_){2,})[a-z0-9]{6,9}_(?:gltf_)?(?:raw|high|mid|low)(?:\s*\(\d+\))?\.(?:glb|zip)$/;
export const looksLikeFab = (file) => DOWNLOAD.test(String(file ?? '').split(/[\\/]/).pop());
export const LOOKS_FAB = `Its name is that of a Fab download, so it is marked as one. ${FAB_SENTENCE}`;

// "Industrial_Military_Crate_Old_03_high.glb" -> "Industrial Military Crate Old 03": Fab's scan code, size endings and file endings are left off.
export function tidyName(file) {
  const last = String(file ?? '').split(/[\\/]/).pop();
  const bare = (looksLikeFab(last) ? last.replace(DOWNLOAD, '$1') : last).replace(/\.(glb|gltf|zip|fbx|obj)$/i, '').replace(/\s*\(\d+\)$/, '')
    .replace(/(?:[ _.-]+(?:raw|high|mid|low|gltf|glb|fbx|obj))+$/i, '');
  const words = bare.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/(^| )(\p{Ll})/gu, (m, gap, c) => gap + c.toUpperCase());
  return cleanText(words, MAX_FAB_NAME) || 'Fab model';
}
