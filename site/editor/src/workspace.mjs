/* Workspace pages (Library, Activity, Settings, Developer): the pure rules. No DOM, no network, no storage of its own. */

import { isReady as sketchfabReady } from './sketchfab.mjs';
/* ---- ages and dates ---- */
const MIN = 60000, HOUR = 3600000, DAY = 86400000;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'} ago`;
/* "2 days ago" for a record's date. Records that carry no real date (the world's own ones are stamped 1970) show nothing. */
export function ageText(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t) || t <= 0) return '';
  const d = Math.max(0, now - t);
  if (d < MIN) return 'just now';
  if (d < HOUR) return plural(Math.floor(d / MIN), 'minute');
  if (d < DAY) return plural(Math.floor(d / HOUR), 'hour');
  if (d < 60 * DAY) return plural(Math.floor(d / DAY), 'day');
  if (d < 730 * DAY) return plural(Math.floor(d / (30 * DAY)), 'month');
  return plural(Math.floor(d / (365 * DAY)), 'year');
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n) => String(n).padStart(2, '0');
/* "24 Dec 2026, 16:40" in the person's own time zone. */
export function dateText(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/* ---- Library ---- */
export const LIBRARY_TABS = Object.freeze(['outputs', 'uploads']);
export const SORT_LABELS = Object.freeze({ newest: 'Newest first', oldest: 'Oldest first', stars: 'Starred', title: 'Name' });
/* Uploads are what the person added from outside (references); everything else was made here, including a picture sent over from Picture Maker (tagged
   'picture'), although the library stores it as a reference. */
export const libraryTab = (type) => (type === 'reference' ? 'uploads' : 'outputs');
export const isPicture = (r) => Array.isArray(r.tags) && r.tags.includes('picture');
/* An imported 3D model came from outside too, so it sits with the uploads. */
export const tabFor = (type) => (type === 'model' ? 'uploads' : libraryTab(type));
export const inTab = (rows, tab) => rows.filter((r) => (isPicture(r) ? 'outputs' : tabFor(r.type)) === tab);

/* ---- Settings ---- */
export const SETTINGS_GROUPS = Object.freeze([
  { label: 'Personal', items: [['profile', 'Profile'], ['security', 'Security']] },
  { label: 'Workspace', items: [['general', 'General'], ['worlds', 'Worlds'], ['logbook', 'Logbook'], ['billing', 'Billing']] },
  { label: 'Keys and usage', items: [['keys', 'Your keys'], ['advanced', 'Advanced settings'], ['usage', 'Usage']] },
]);
export const SETTINGS_SECTIONS = Object.freeze(SETTINGS_GROUPS.flatMap((g) => g.items.map(([id]) => id)));
export const sectionLabel = (id) => SETTINGS_GROUPS.flatMap((g) => g.items).find((i) => i[0] === id)?.[1] ?? '';

/* "#/settings/usage" gives "usage". A hash of another route gives null; an unknown or missing part gives the first one. */
export function subRoute(hash, route, known) {
  const m = /^#\/([a-z-]+)(?:\/([a-z-]+))?\/?$/.exec(String(hash));
  if (!m || m[1] !== route) return null;
  return known.includes(m[2]) ? m[2] : known[0];
}

/* The template new visits start from: the stored name when it is a real one, else the default. */
export const startTemplate = (stored, names, fallback) => (names.includes(stored) ? stored : fallback);

/* Activity rows that used (or could have used) the person's own provider: film sends and picture or mesh jobs. */
export const usageRows = (rows) => rows.filter((r) => /\bfilm\b|\bsend\b|\bpicture\b|\bmesh\b/i.test(r.task) && !/^(export\b|send to library)/i.test(r.task));   // neither of those sends anything out

/* ---- Developer ---- */
export const DEVELOPER_PAGES = Object.freeze(['quickstart', 'docs', 'api-keys', 'operations', 'playground']);
export const REPO_URL = 'https://github.com/syok-labs/syok-open-world';
export const AGENT_PROMPT = `Read docs/agent-api.md in the repository ${REPO_URL} and follow the instructions to make my first Syok Open World request.`;
/* The files in docs/ (a unit test keeps this list equal to the folder). */
export const DOCS = Object.freeze([
  ['agent-api.md', 'Outside-agent control: the methods, messages and limits'],
  ['tool-book.md', 'The tool book and the rules for adding a tool'],
  ['agent-memory.md', 'Notes the editor keeps for agents'],
  ['blockout-port-sizing.md', 'Sizing the blockout port'],
  ['browser-support.md', 'Which browsers are tested'],
  ['photo-picture.md', 'Photo picture: the path-traced picture of the view, what it leaves out and what is tested'],
  ['cities-data.md', 'Where the city list comes from'],
  ['director-stage-comparison.md', 'Director stage comparison'],
  ['entry-gate.md', 'The entry screen'],
  ['film-successor.md', 'The planned successor film route'],
  ['film-upscale.md', 'Upscaling film'],
  ['licence-notes.md', 'Licence notes'],
  ['ltx-send-design.md', 'Design of the optional LTX engine'],
  ['phase3-map-loading.md', 'Loading real map areas'],
  ['phase4-engines.md', 'Video engines'],
  ['phase5-sound.md', 'Sound'],
  ['phase6-captured-places.md', 'Captured places'],
  ['phase7-game-export.md', 'Export for game engines'],
  ['polyhaven.md', 'Free assets from Poly Haven'],
  ['file-sizes.md', 'How big a file can be'],
  ['fab.md', 'Free Megascans scans from Fab'],
  ['recorder.md', 'The recorder'],
  ['community.md', 'Things from the Syok Community'],
  // listed only once the Sketchfab tab exists (src/sketchfab.mjs has its client ID)
  ...(sketchfabReady() ? [['sketchfab.md', 'Free models from Sketchfab']] : []),
  ['threshold-measurements.md', 'Measured thresholds'],
  ['trial-2.md', 'Trial 2'],
]);
/* Rows of the Activity log that came through the agent interface. */
export const agentRows = (rows) => rows.filter((r) => r.route === 'developer' || /^agent\b/i.test(r.task));

/* Text typed in the playground to { ok, method, params } or { ok: false, error }. */
export function parseRequest(text) {
  let v;
  try { v = JSON.parse(text); } catch { return { ok: false, error: 'That is not valid JSON. Write it like {"method": "summary"}.' }; }
  if (!v || typeof v !== 'object' || Array.isArray(v) || typeof v.method !== 'string') return { ok: false, error: 'The request needs a "method", for example {"method": "summary"}.' };
  return { ok: true, method: v.method, params: v.params };
}
/* An answer as text for the screen: file bytes are shown as their size, not as thousands of numbers. */
export const replyText = (reply) => JSON.stringify(reply, (k, v) => (ArrayBuffer.isView(v) ? `(${v.byteLength} bytes)` : v), 2);
