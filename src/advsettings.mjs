// Advanced settings (pure logic, no DOM, no network): the owner's own technical choices for this page.
// What it holds: (1) a switch that turns off the page's connection to Syok (router and the owner's Worker), (2) a list of the owner's own endpoints
// (AI provider, cloud GPU such as Modal, RunPod or Beam, API, MCP server) as a name, a kind and an address. NO KEY, TOKEN OR PASSWORD is ever held here:
// addresses with a login, a query part or a fragment are refused, and keys belong in the owner's own Syok Worker.
// (3) ltxOn: the optional LTX video engine, OFF by default. It is written to the saved settings only when it is on (so an old saved text stays exactly as it was).
// Turning it on lists the engine in Film; it still needs an endpoint saved under the name "LTX" (see ./ltx.mjs). Nothing here calls that endpoint.
// (4) successorOn: the TEST ENTRY for Alibaba's wan3.0-video (see ./successor.mjs), also OFF by default and written only when on. It never has been run.
// (5) splatOn: the optional "photos to splat" section of the Captured panel, OFF by default, written only when on, same rule as ltxOn. It needs an endpoint saved under the name "SPLAT" (see ./splatjob.mjs). Nothing here calls it.
// Nothing changes until Apply, and Apply refuses unless the owner has ticked the risk box (applyConfig). Stored on this device only.
import { ltxStatus, LTX_ENDPOINT_NAME } from './ltx.mjs';
import { splatStatus, SPLAT_ENDPOINT_NAME } from './splatjob.mjs';
export const STORE_KEY = 'syok_open_world_advanced';
export const KINDS = Object.freeze({ ai: 'AI provider', gpu: 'Cloud GPU', api: 'API', mcp: 'MCP server' });
export const GPU_PRESETS = Object.freeze(['Modal', 'RunPod', 'Beam']);   // names only, listed in this order (Modal first)
export const MAX_ENDPOINTS = 12, MAX_NAME = 40, MAX_URL = 200;
export const CONSENT_TEXT = 'I understand the risks and the credit and token use, and I am willing to bear the consequences of these changes.';
export const defaults = () => ({ connectionsOff: false, endpoints: [] });

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
// Only a LITERAL IPv4 address in a private range counts as "your own network" (a name like 10.evil.com never does).
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
export const privateLan = (h) => {
  const m = IPV4.exec(h); if (!m) return false;
  const o = m.slice(1).map(Number); if (o.some((n, i) => n > 255 || String(n) !== m[i + 1])) return false;
  return o[0] === 10 || (o[0] === 192 && o[1] === 168) || (o[0] === 172 && o[1] >= 16 && o[1] <= 31);
};
// Characters a name must never hold: control, bidi (U+202A-202E, U+2066-2069) and line/paragraph separators (U+2028, U+2029).
const BAD_NAME = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\u2028\u2029]/;
// Words that say what the OFF switch really does (checked against site/bridge.js: the page's own calls go through api and apiRaw; the bridge's
// background sign-in renewal talks to the Syok router by itself and is not touched by this switch).
export const OFF_NOTE = "the page's own calls to Syok are blocked, but the background sign-in renewal to the Syok router may still continue";
// Map tile and area downloads (site/editor/mapload.js) are covered by the same switch. Shown when the owner presses "Load this area" while it is OFF.
export const MAP_OFF_MESSAGE = 'Map downloads are turned off because the connection switch in Settings > Advanced is off. Turn the connection back on there and press Apply to load map tiles';
// The free assets from Poly Haven (site/editor/assets-service.js) are covered by it too: nothing is asked of Poly Haven while it is OFF.
// So is the Syok Community (site/editor/community-things.js).
export const ASSETS_OFF_MESSAGE = 'Free assets are turned off because the connection switch in Settings > Advanced is off. Turn the connection back on there and press Apply to use them.';
export const COMMUNITY_OFF_MESSAGE = 'The Syok Community is turned off because the connection switch in Settings > Advanced is off. Turn the connection back on there and press Apply to use it.';
export const UNREADABLE_MESSAGE = 'Saved settings could not be read; connection kept off until you apply new settings';

// One endpoint -> { ok: true, value, warnings } or { ok: false, error } (plain words).
export function checkEndpoint(e) {
  if (!e || typeof e !== 'object') return { ok: false, error: 'Each endpoint needs a name, a kind and an address.' };
  const name = typeof e.name === 'string' ? e.name.trim() : '';
  if (!name || name.length > MAX_NAME || BAD_NAME.test(name)) return { ok: false, error: `The name must be 1 to ${MAX_NAME} characters on one line.` };
  if (!Object.prototype.hasOwnProperty.call(KINDS, e.kind)) return { ok: false, error: `"${name}": choose a kind (${Object.values(KINDS).join(', ')}).` };
  const raw = typeof e.url === 'string' ? e.url.trim() : '';
  if (!raw || raw.length > MAX_URL) return { ok: false, error: `"${name}": the address must be 1 to ${MAX_URL} characters.` };
  let u;
  try { u = new URL(raw); } catch { return { ok: false, error: `"${name}": that is not a web address. Start it with https and add the port after a colon if you need one (for example :8080).` }; }
  const host = u.hostname.startsWith('[') ? u.hostname : u.hostname.toLowerCase();
  const local = LOOPBACK.has(host) || privateLan(host);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return { ok: false, error: `"${name}": use https. Plain http is only allowed for this device or your own network.` };
  if (u.username || u.password) return { ok: false, error: `"${name}": the address must not contain a user name or password. Keys never go here.` };
  if (u.search || u.hash || /[?#]/.test(raw)) return { ok: false, error: `"${name}": the address must not have a ? or # part (secrets often hide there). Keys never go here.` };
  if (/\\/.test(raw) || /%(3f|23|40|5c)/i.test(raw)) return { ok: false, error: `"${name}": the address must not contain a backslash or an encoded ? # @ (secrets often hide there). Keys never go here.` };
  let decoded; try { decoded = decodeURIComponent(u.pathname); } catch { decoded = u.pathname; }
  if (decoded.split('/').some((seg) => /^sk-/i.test(seg) || /(key|token)=/i.test(seg))) return { ok: false, error: `"${name}": the address path looks like it holds a key or token. Keys never go here.` };
  const warnings = [];
  if (local) warnings.push(`"${name}" points at this device or your own network, so only you can reach it.`);
  if (u.protocol === 'http:') warnings.push(`"${name}" uses plain http: nothing sent to it is encrypted.`);
  const path = u.pathname.replace(/\/+$/, '');
  return { ok: true, value: { name, kind: e.kind, url: u.origin + path }, warnings };
}

// Whole config -> { config, warnings }. Throws a plain error on the first problem.
export function normaliseConfig(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('The settings are missing.');
  if (typeof raw.connectionsOff !== 'boolean') throw new Error('"Turn off connections" must be on or off.');
  if (!Array.isArray(raw.endpoints)) throw new Error('The endpoint list is missing.');
  if (raw.ltxOn !== undefined && typeof raw.ltxOn !== 'boolean') throw new Error('"Turn on LTX" must be on or off.');
  if (raw.successorOn !== undefined && typeof raw.successorOn !== 'boolean') throw new Error('"Turn on the successor test entry" must be on or off.');
  if (raw.splatOn !== undefined && typeof raw.splatOn !== 'boolean') throw new Error('"Turn on photos to splat" must be on or off.');
  if (raw.endpoints.length > MAX_ENDPOINTS) throw new Error(`At most ${MAX_ENDPOINTS} endpoints.`);
  const seen = new Set(), endpoints = [], warnings = [];
  for (const e of raw.endpoints) {
    const r = checkEndpoint(e);
    if (!r.ok) throw new Error(r.error);
    const k = r.value.name.toLowerCase();
    if (seen.has(k)) throw new Error(`Two endpoints are called "${r.value.name}". Names must differ.`);
    seen.add(k); endpoints.push(r.value); warnings.push(...r.warnings);
  }
  const config = { connectionsOff: raw.connectionsOff, endpoints, ...(raw.ltxOn === true ? { ltxOn: true } : {}), ...(raw.successorOn === true ? { successorOn: true } : {}), ...(raw.splatOn === true ? { splatOn: true } : {}) };
  if (raw.ltxOn === true && ltxStatus(config) === 'no_endpoint') warnings.push(`LTX is on but there is no Cloud GPU endpoint named "${LTX_ENDPOINT_NAME}" yet, so it stays unusable in Film until you add one.`);
  if (raw.splatOn === true && splatStatus(config) === 'no_endpoint') warnings.push(`Photos to splat is on but there is no Cloud GPU endpoint named "${SPLAT_ENDPOINT_NAME}" yet, so its section in the Captured panel stays hidden until you add one.`);
  return { config, warnings };
}

// The gate: Apply works only when acknowledged is exactly true. Returns the cleaned config to save.
export function applyConfig(raw, { acknowledged } = {}) {
  if (acknowledged !== true) throw new Error('Tick the box to confirm you understand the risks and will bear the consequences before pressing Apply.');
  return normaliseConfig(raw);
}

// Plain sentences for "what Apply will change" (shown next to the tick box).
export function describeChanges(before, after) {
  const out = [];
  if (before.connectionsOff !== after.connectionsOff) out.push(after.connectionsOff ? 'Turn OFF the connection to Syok (words, voice and film sending stop working, map downloads are blocked, the Syok Community is not asked and free assets are blocked until you turn it on again): ' + OFF_NOTE + '.' : 'Turn the connection to Syok back ON.');
  if ((before.ltxOn === true) !== (after.ltxOn === true)) out.push(after.ltxOn === true ? 'Turn ON the optional LTX video engine: it is then listed under Film > Engine (it still needs your own endpoint named "LTX"; nothing is sent from this page).' : 'Turn OFF the optional LTX video engine: it disappears from the Film engine list.');
  if ((before.successorOn === true) !== (after.successorOn === true)) out.push(after.successorOn === true ? 'Turn ON the test entry for the planned VACE successor (Alibaba wan3.0-video, never run): it is then listed under Film > Engine, and Make it real sends to it only after you review the estimate and tick the confirm box; it has never been run.' : 'Turn OFF the successor test entry: it disappears from the Film engine list.');
  if ((before.splatOn === true) !== (after.splatOn === true)) out.push(after.splatOn === true ? 'Turn ON the optional "photos to splat" section of the Captured panel: it checks photos on this device and shows the job it would send (it still needs your own endpoint named "SPLAT"; nothing is sent from this page and nothing is spent).' : 'Turn OFF the optional "photos to splat" section of the Captured panel: it disappears.');
  const b = new Map(before.endpoints.map((e) => [e.name.toLowerCase(), e])), a = new Map(after.endpoints.map((e) => [e.name.toLowerCase(), e]));
  for (const [k, e] of a) {
    if (!b.has(k)) out.push(`Add ${KINDS[e.kind]} "${e.name}" at ${e.url}.`);
    else if (b.get(k).url !== e.url || b.get(k).kind !== e.kind) out.push(`Change "${e.name}" to ${KINDS[e.kind]} at ${e.url}.`);
  }
  for (const [k, e] of b) if (!a.has(k)) out.push(`Remove "${e.name}".`);
  return out;
}

export function loadConfig(storage) {
  try { const t = storage.getItem(STORE_KEY); return t ? normaliseConfig(JSON.parse(t)).config : defaults(); } catch { return defaults(); }
}
// Like loadConfig, but a stored text that exists and cannot be read is reported and the connection is kept OFF (never silently back on).
export function loadConfigState(storage) {
  let t = null;
  try { t = storage.getItem(STORE_KEY); } catch { return { config: defaults(), unreadable: false }; }
  if (!t) return { config: defaults(), unreadable: false };
  try { return { config: normaliseConfig(JSON.parse(t)).config, unreadable: false }; } catch { return { config: { connectionsOff: true, endpoints: [] }, unreadable: true }; }
}
export function saveConfig(storage, config) {
  const { config: c } = normaliseConfig(config);
  try { storage.setItem(STORE_KEY, JSON.stringify(c)); return true; } catch { return false; }
}

// The switch as the running page sees it. The settings panel sets it on load and on every Apply (so a change that the browser could not save still holds
// for this visit); until then the saved config decides, and a saved text that cannot be read counts as OFF (never silently back on).
let runtimeOff = null;
export const setConnectionsOffRuntime = (v) => { runtimeOff = v === null || v === undefined ? null : v === true; };
// Is the switch OFF right now? storage may be null (no saved config readable -> not off).
function switchedOff(storage) {
  if (runtimeOff !== null) return runtimeOff;
  const st = loadConfigState(storage);
  return st.unreadable || st.config.connectionsOff;
}
// Each -> its message when that kind of download must be blocked, otherwise null.
export const mapDownloadBlocked = (storage) => (switchedOff(storage) ? MAP_OFF_MESSAGE : null);
export const assetsBlocked = (storage) => (switchedOff(storage) ? ASSETS_OFF_MESSAGE : null);
export const communityBlocked = (storage) => (switchedOff(storage) ? COMMUNITY_OFF_MESSAGE : null);
