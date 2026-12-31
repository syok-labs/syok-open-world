// Front door (first-view entry screen): the one data file behind it. Pure logic and plain data, no DOM, no storage calls of its own
// (the page passes stored text in and out), no network. The page (site/editor/front-door.js) draws everything from here, and index.html holds
// none of this text, so the facts panel cannot drift from this file. test/frontdoor.test.mjs checks every `evidence` path exists, the privacy
// list against the map host table, and the page against hype words.
// Rule for every sentence below: a fact that was checked, said plainly. A limit goes next to the thing it limits. No promise about the future.
import { HOSTS } from './mapplan.mjs';
import { TEMPLATE_NAMES } from './templates.mjs';
import { isReady as sketchfabReady, HOSTS as SKETCHFAB_HOSTS } from './sketchfab.mjs';

export const DOOR_KEY = 'door'; // stored by the page as "syok-open-world:door" through the same localStorage adapter as the project and the tour
export const DOOR_VERSION = 1;

export const PRODUCT = Object.freeze({
  name: 'Syok Open World',
  // One sentence, what it is. Every verb in it is on the "works today" list below.
  line: 'An open-source 3D world editor that runs in your browser: build a scene from a template, shoot it with virtual cameras, and export it as a .glb file.',
});

// Links. The repository address is the one address this page may name; the file links are that address plus a path, so the strict
// "no web address in a shipped file" test still sees one address only. test/frontdoor.test.mjs checks every path exists in the repository.
export const REPO = 'https://github.com/syok-labs/syok-open-world';
export const LICENCE_NAME = 'Apache-2.0';
export const LINKS = Object.freeze([
  Object.freeze({ id: 'source', label: 'Source code on GitHub', href: REPO, file: null }),
  Object.freeze({ id: 'licence', label: 'Licence: Apache-2.0 (file LICENSE)', href: REPO + '/blob/main/LICENSE', file: 'LICENSE' }),
  Object.freeze({ id: 'notice', label: 'Credits and third-party licences (file NOTICE)', href: REPO + '/blob/main/NOTICE', file: 'NOTICE' }),
  Object.freeze({ id: 'plan', label: 'Plan list with the evidence for each item', href: REPO + '/blob/main/PLAN.md', file: 'PLAN.md' }),
]);

// The start card of the Scene Builder.
export const START = Object.freeze({
  title: 'Scene Builder',
  line: 'Build a world from a template, a real place or a sentence, then shoot it and film it.',
  from: 'Start from',
  chip: 'Free to build. Film uses your key',
  walk: Object.freeze({ title: 'Take the quick tour', text: 'The page, one part at a time' }),
  hints: Object.freeze([['Orbit', 'Drag'], ['Zoom', 'Scroll'], ['Select', 'Click'], ['Move selected', 'Arrow keys']].map((h) => Object.freeze(h))),
});

// The three ways in. `goes` names the existing control the way leads to; the page focuses it and does nothing else of its own.
export const WAYS = Object.freeze([
  Object.freeze({ id: 'template', icon: 'scene', title: 'Template or city', text: `${TEMPLATE_NAMES.length} templates, or a real area`, action: 'Pick a template', goes: 'template', second: Object.freeze({ action: 'Jump to a city', goes: 'city-input' }) }),
  Object.freeze({ id: 'saved', icon: 'folder', title: 'Open a world', text: 'Your saved world, or a share link', action: 'Load my saved world', goes: 'load' }),
  Object.freeze({ id: 'sentence', icon: 'text', title: 'Describe it', text: 'Type a change. Needs a signed-in Syok account.', action: 'Go to the words box', goes: 'nl-input' }),
]);

// What works today and what does not yet. `evidence` lists repository files that back the sentence; the test fails if one is missing.
// "Works" means: run in a real headless browser or in the test suite, as recorded in PLAN.md. The limits are on the other list.
export const FACTS = Object.freeze({
  works: Object.freeze([
    Object.freeze({ id: 'edit', text: `Start from one of ${TEMPLATE_NAMES.length} templates, move or delete objects, undo and redo, save the project in this browser, and export a .glb file.`, evidence: ['src/templates.mjs', 'src/glb.mjs', 'src/storage.mjs'] }),
    Object.freeze({ id: 'words', text: 'Typed changes become checked operations you can undo. This needs a signed-in Syok account whose plan allows it.', evidence: ['src/nl.mjs', 'src/ops.mjs'] }),
    Object.freeze({ id: 'shoot', text: 'Add people, vehicles and cameras, set a cut list, and record a 10-second three-camera clip as an MP4 in your browser.', evidence: ['src/shoot.mjs', 'site/editor/recorder.js'] }),
    Object.freeze({ id: 'area', text: 'Load buildings, roads and terrain for a real place when you press Load this area. The map data is from OpenStreetMap and keeps its credit.', evidence: ['src/mapplan.mjs', 'site/editor/area-panel.js'] }),
    Object.freeze({ id: 'checks', text: 'Rules check a shot before it can go to a paid video engine, and a clip is checked on your device.', evidence: ['src/shotchecks.mjs', 'src/clipcheck.mjs'] }),
    Object.freeze({ id: 'heads', text: 'A cast person can have a human head (Google GNM Head, Apache-2.0). Its model is about 32 MB and downloads from this site only when you first add a head.', evidence: ['src/face.mjs', 'site/editor/faces.js'] }),
  ]),
  notYet: Object.freeze([
    Object.freeze({ id: 'captured', text: 'Captured places need your own splat file (.ply, .splat or .spz). None is included, and the world file keeps its name and size, not the splat.', evidence: ['src/splatlayer.mjs', 'site/editor/captured-panel.js'] }),
    Object.freeze({ id: 'film', text: 'Film needs your own keys. A paid video engine runs only on your own key, nothing is bundled, sending needs a signed-in Syok account, and every send needs its own estimate and tick.', evidence: ['src/filmsend.mjs', 'site/editor/film-panel.js'] }),
    Object.freeze({ id: 'game', text: 'Game export is data files: a level file and a .glb made for Godot. Godot import was verified on 4.3 only. No other version or engine was tried, and no game is built.', evidence: ['src/levelexport.mjs', 'src/godotexport.mjs', 'docs/phase7-game-export.md'] }),
    Object.freeze({ id: 'sound', text: 'Sound starts as text cues. Spoken lines can come from free routes of your own account (it asks first; not yet run or heard on a real one). The Film Editor makes background sounds, sound effects and a temp music track on your device. Most of those sounds are rebuilt from public-domain recordings. It cannot make finished music.', evidence: ['src/soundshots.mjs', 'site/editor/sound-panel.js', 'src/soundmake.mjs', 'src/soundreal.mjs'] }),
    Object.freeze({ id: 'untested', text: 'Not tested: a real weak laptop, Safari, Edge, touch screens, microphone input with real speech, and opening an exported .glb in Blender. Firefox was checked on 24 December 2026: 31 of the 35 test runs of that day passed, and the other 4 passed after fixes. Tests added since have not been run in Firefox.', evidence: ['docs/browser-support.md', 'PLAN.md'] }),
  ]),
});

// Privacy, as the code does it today. Each line was checked against the shipped files; `evidence` names them.
// The map hosts come from the one allowlist table (HOSTS), so this list cannot name a host the page does not use.
export const MAP_HOSTS = Object.freeze(Object.values(HOSTS));
export const PRIVACY = Object.freeze([
  Object.freeze({ id: 'load', text: 'Opening the page loads files from this site only: no analytics, no trackers, no third-party scripts, fonts or images.', evidence: ['site/index.html', 'test/site.test.mjs'] }),
  Object.freeze({ id: 'store', text: 'Your projects stay in this browser (local storage, key names starting with syok-open-world). Nothing is uploaded by Save, Load or Export, unless you tick My Syok storage. A share link carries the world after the # sign, which browsers do not send to any server.', evidence: ['src/storage.mjs', 'src/share.mjs', 'site/editor/storage-panel.js'] }),
  Object.freeze({ id: 'carried', text: 'A world’s models and scan go to your storage if you keep the world there, and to friends you invite.', evidence: ['site/editor/storage-panel.js', 'site/editor/live-panel.js'] }),
  Object.freeze({ id: 'kept', text: 'A link to a world kept in somebody’s storage downloads that one file from their own Worker, after you press Open it.', evidence: ['site/editor/storage-panel.js', 'site/editor/kept-download.js'] }),
  Object.freeze({ id: 'files', text: 'Files you pick (splat, reference notes, clips) are not uploaded, except when you press for it: Make a model from a picture, or in Film, Upload clip and Make it real. Those two can save a clip with your own engine account. After you tick the estimate, a second press sends what you chose.', evidence: ['site/editor/captured-panel.js', 'site/editor/film-panel.js', 'site/editor/film-depth.js'] }),
  Object.freeze({ id: 'map', text: `Load this area, Show the map, the Dutch aerial photo tick box or button, and Search by place name ask map hosts when pressed, with no cookies or referrer: ${MAP_HOSTS.join(', ')}. Nothing is requested before the press.`, evidence: ['src/mapplan.mjs', 'site/editor/mapload.js'] }),
  Object.freeze({ id: 'place', text: 'Find a place by name sends the words you typed to Photon by komoot (photon.komoot.io), only when you press Search or Enter. Up to 100 answers are kept in this browser for 30 days, so the same search is not sent again.', evidence: ['src/placesearch.mjs', 'site/editor/place-box.js'] }),
  Object.freeze({ id: 'assets', text: 'Free assets: Poly Haven (api.polyhaven.com, dl.polyhaven.org, cdn.polyhaven.com) is asked only when you open the shelf, ask for an asset or open a world using one. It gets your search words, the asset name and this page\'s address. No account or key.', evidence: ['src/polyhaven.mjs', 'site/editor/assets-service.js'] }),
  // only once the Sketchfab tab exists (src/sketchfab.mjs has its client ID)
  ...(sketchfabReady() ? [Object.freeze({ id: 'sketchfab', text: `Sketchfab (${SKETCHFAB_HOSTS.api}, and its file and picture hosts) is asked only when you search its tab, connect, pick a model or open a world using one. It gets your search words and, once you connect, your sign-in. The sign-in is kept in this browser and sent to ${SKETCHFAB_HOSTS.api} only.`, evidence: ['src/sketchfab.mjs', 'site/editor/sketchfab-service.js'] })] : []),
  Object.freeze({ id: 'community', text: 'Syok Community: Syok\'s server is asked when a sentence wants a shared thing, one the page does not draw, or a wooden or old one (it gets those words), when such a work is added, and when a world with one opens without its file. Signing in is not needed; if you are, that goes along and a use is counted. Settings turn it off.', evidence: ['src/community.mjs', 'site/editor/community-things.js', 'src/community-words.mjs'] }),
  Object.freeze({ id: 'video', text: 'A finished MiniMax H3 video is downloaded from the file host of fal.ai (fal.media) or of magichour.ai with a plain GET request that carries no cookies and no referrer, after you sent the job yourself.', evidence: ['src/filmsend-h3.mjs', 'site/editor/film-h3.js'] }),
  Object.freeze({ id: 'model', text: 'Make a model from a picture sends the picture you chose through Syok to your own Modal account, only after you tick the estimate and press. The finished model is downloaded from your own storage with a plain GET request that carries no cookies and no referrer.', evidence: ['src/picturemesh.mjs', 'site/editor/picturemesh-box.js'] }),
  Object.freeze({ id: 'stepin', text: 'Step in sends one picture of the view, with its gaps, through Syok to the picture engine you chose, only after you press Send, and tick the cost first when it can cost money. The free photo editor gets a small copy of the same picture and runs on Cloudflare. The finished picture comes back through Syok.', evidence: ['src/stepin.mjs', 'site/editor/step-in.js'] }),
  Object.freeze({ id: 'syok', text: 'Words, voice, clip upload, film sending and Make sound go to Syok\'s server only when you press the button for them, and only with a signed-in account. The sentence you type, or the spoken line you ask to be made, is sent there (and, if you choose the Fish free route, on to Fish Audio with your own key).', evidence: ['src/nl-bridge.mjs', 'src/soundgen.mjs', 'site/bridge.js'] }),
  Object.freeze({ id: 'renew', text: 'If this browser is signed in to Syok, the page also renews the sign-in with Syok\'s server in the background. A signed-out browser makes no such request. Settings > Advanced can turn the page\'s own calls to Syok off, but this renewal may continue.', evidence: ['site/bridge.js', 'site/editor/settings-panel.js'] }),
  Object.freeze({ id: 'local', text: 'Larger helpers (the head model, the splat viewer, PDF, Word and text-from-picture readers) are our own copies on this site, downloaded only when you first use them.', evidence: ['site/vendor', 'policy/vendor.json'] }),
]);

export const freshDoor = () => ({ v: DOOR_VERSION, dismissed: false });

// Reads stored text. Anything unreadable or odd becomes a fresh state (never throws).
export function parseDoor(text) {
  try {
    const o = JSON.parse(text);
    if (!o || typeof o !== 'object' || o.v !== DOOR_VERSION) return freshDoor();
    return { v: DOOR_VERSION, dismissed: o.dismissed === true };
  } catch { return freshDoor(); }
}
export const serializeDoor = (state) => JSON.stringify({ v: DOOR_VERSION, dismissed: !!state.dismissed });

// The door opens on a first visit only: not dismissed before, no saved project, and the visitor did not arrive through a share link.
// A returning visitor therefore goes straight to the editor, as before.
export const shouldShowDoor = (state, { hasSavedProject = false, arrivedWithShare = false } = {}) => !state.dismissed && !hasSavedProject && !arrivedWithShare;
export const dismissDoor = (state) => ({ ...state, dismissed: true });
export const reopenDoor = () => freshDoor();

// A pasted share link: returns the part from "#world=" on, or null. The page sets it as the address fragment, and the existing share code opens it.
export function shareFragmentOf(text, prefix = '#world=') {
  if (typeof text !== 'string') return null;
  const i = text.indexOf(prefix);
  const frag = i < 0 ? '' : text.slice(i).trim();
  return frag.length > prefix.length && !/\s/.test(frag) ? frag : null;
}
