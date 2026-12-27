// Find a place by name: pure rules for the one place search service. No network and no DOM: the request is a plan of src/mapplan.mjs and the
// caller passes in getBytes (site/editor/mapload.js), the clock and the storage.
// The service (Photon by komoot) welcomes project use while requests stay reasonable and throttles or bans extensive use, so:
// one request per press, never while typing, at least 1 second apart, answers kept in this browser, and no automatic retry.
import { planPlaceSearch } from './mapplan.mjs';

export const MIN_QUERY = 2;
export const MAX_QUERY = 120;
export const MAX_PLACES = 6;
export const MIN_GAP_MS = 1000;
export const MAX_KEPT = 100;
export const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
export const STORE_KEY = 'syok-open-world:places:v1';
const MAX_TEXT = 120;
export const FALLBACK = 'You can still use "Jump to a city" below (it needs no search service), or type the latitude and longitude in the Area box above.';

// Plain text only: no control characters, no half characters, no marks that reorder the text around them; one space between words.
const plain = (v, max = MAX_TEXT) => (typeof v !== 'string' ? '' : [...v.slice(0, 4 * max).replace(/[\p{Cc}\p{Cs}\u202A-\u202E\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim());
export const cleanQuery = (text) => plain(typeof text === 'string' ? text.normalize('NFC') : '', MAX_TEXT);
const unreadable = () => Object.assign(new Error('the answer could not be read'), { code: 'unreadable' });
const goodPoint = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
// One place from untrusted values, or null.
function place({ name, kind, city, country, lat, lon }) {
  const p = { name: plain(name), kind: plain(kind, 40), city: plain(city), country: plain(country), lat, lon };
  return p.name && goodPoint(lat, lon) ? Object.freeze(p) : null;
}

// Photon's answer is GeoJSON: features[].geometry.coordinates is [lon, lat]. Anything out of shape is refused or left out.
export function readPhoton(bytes) {
  let j;
  try { j = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw unreadable(); }
  const list = j && typeof j === 'object' ? j.features : null;
  if (!Array.isArray(list) || list.length > 50) throw unreadable();
  const out = [];
  for (const f of list) {
    const c = f?.geometry?.type === 'Point' ? f.geometry.coordinates : null, o = f?.properties;
    if (!Array.isArray(c) || !o || typeof o !== 'object') continue;
    const street = [plain(o.street), plain(o.housenumber, 20)].filter(Boolean).join(' ');
    const kind = [o.osm_value, o.type, o.osm_key].map((v) => plain(v, 40)).find((v) => v && v !== 'yes') ?? '';
    const p = place({ name: plain(o.name) || street || plain(o.city), kind: kind.replace(/_/g, ' '), city: o.city || o.town || o.village, country: o.country, lat: c[1], lon: c[0] });
    if (p) out.push(p);
  }
  if (list.length && !out.length) throw unreadable();
  return out.slice(0, MAX_PLACES);
}

// The service in one small object, so that another can be added beside it.
export const PHOTON = Object.freeze({ id: 'photon', name: 'Photon', credit: 'Place search: Photon by komoot, © OpenStreetMap contributors (ODbL)', plan: planPlaceSearch, read: readPhoton });

export const placeLabel = (p) => [...new Set([p.name, p.city, p.country].filter(Boolean))].join(', ');

// The sentence shown when a search fails. It never says to try again at once.
export function failureText(err) {
  if (err?.code === 'connections_off') return `${err.message} ${FALLBACK}`;
  if (err?.status === 429) return `The place search service is getting too many requests and refused this one. Please wait some minutes. ${FALLBACK}`;
  if (err?.code === 'unreadable') return `The place search service sent an answer that could not be read. ${FALLBACK}`;
  return `The place search did not work: the service could not be reached or did not answer properly. ${FALLBACK}`;
}

// What is stored is read as untrusted text: anything odd is dropped.
function readStore(storage) {
  let j = null;
  try { j = JSON.parse(storage?.getItem(STORE_KEY) ?? 'null'); } catch { /* blocked or broken: start empty */ }
  const last = j?.v === 1 && Number.isFinite(j.last) ? j.last : null, items = [];
  for (const it of j?.v === 1 && Array.isArray(j.items) ? j.items.slice(-MAX_KEPT) : []) {
    if (!it || typeof it.k !== 'string' || !Number.isFinite(it.at) || !Array.isArray(it.places) || it.places.length > MAX_PLACES) continue;
    const places = it.places.map((p) => (p && typeof p === 'object' ? place(p) : null));
    if (places.every(Boolean)) items.push({ k: it.k, at: it.at, places });
  }
  return { last, items };
}

// search(text) resolves to { places, kept }, or to null when a search is already on its way (that press is ignored). It rejects with an
// Error whose text for the person is failureText(error).
export function createPlaceSearch({ getBytes, storage = null, service = PHOTON, now = Date.now, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let busy = false, memory = null;          // memory also serves a browser whose storage is blocked or full
  const state = () => {
    const s = readStore(storage);
    if (!memory) return s;
    const keys = new Set(memory.items.map((i) => i.k));
    return { last: Math.max(memory.last ?? -Infinity, s.last ?? -Infinity), items: [...s.items.filter((i) => !keys.has(i.k)), ...memory.items].slice(-MAX_KEPT) };
  };
  const save = (s) => {
    memory = s;
    try { storage?.setItem(STORE_KEY, JSON.stringify({ v: 1, last: Number.isFinite(s.last) ? s.last : null, items: s.items })); } catch { /* full or blocked: kept in memory only */ }
  };
  const fresh = (item) => now() - item.at >= 0 && now() - item.at < KEEP_MS;
  return {
    get busy() { return busy; },
    async search(text) {
      const words = cleanQuery(text);
      if ([...words].length < MIN_QUERY) throw Object.assign(new Error('too short'), { code: 'short' });
      if (busy) return null;
      const key = `${service.id}:${words.toLowerCase()}`;
      const hit = state().items.find((i) => i.k === key && fresh(i));
      if (hit) return { places: hit.places, kept: true };
      busy = true;
      try {
        const { last } = state();
        if (Number.isFinite(last)) { const gap = Math.min(MIN_GAP_MS, last + MIN_GAP_MS - now()); if (gap > 0) await wait(gap); }
        save({ ...state(), last: now() });
        const { bytes } = await getBytes(service.plan(words), { requests: 0, add() {} });
        const places = service.read(bytes), s = state();
        save({ last: s.last, items: [...s.items.filter((i) => i.k !== key && fresh(i)), { k: key, at: now(), places }].slice(-MAX_KEPT) });
        return { places, kept: false };
      } finally { busy = false; }
    },
  };
}
