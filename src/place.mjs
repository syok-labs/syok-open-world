// The record of the real place a world was loaded from: world.place (optional; worlds without it are unchanged), and the small store that
// keeps the good tiles of an unfinished load so only the missing ones are asked for again. Pure: no network, no DOM, no imports.
// Saved as { name, lat, lon, sideMetres, polygon|null, loadedAt, sources:[{id,name,licence,credit,dataVersion|null}], missing:[sentences],
// counts:{buildings,roads} }. It comes from files and share links too, so every field is checked and bounded, and is shown only as text.
export const MAX_PLACE_NAME_CHARS = 120;
export const MAX_KEPT_BYTES = 32 * 1024 * 1024;
const MAX_SOURCES = 4, MAX_MISSING = 20, MAX_SENTENCE = 300, MAX_CREDIT = 1000, MAX_COUNT = 3000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SOURCE_INFO = Object.freeze({
  osm_ofm: Object.freeze({ name: 'OpenStreetMap, served by OpenFreeMap', licence: 'Open Database Licence (ODbL) 1.0' }),
  terrain_mapterhorn: Object.freeze({ name: 'Mapterhorn ground height', licence: 'Open elevation data, licences listed by Mapterhorn' }),
  terrain_aws: Object.freeze({ name: 'Terrain Tiles on AWS ground height', licence: 'Open elevation data, terms listed by Terrain Tiles' }),
});

// OpenFreeMap names each version of its map by date and time, e.g. 20261220_080001_pt. Gives "2026-12-20", or null when that is not a real date.
export function dataVersionDate(version) {
  const m = typeof version === 'string' && /^(\d{4})(\d{2})(\d{2})_\d{6}_pt$/.exec(version);
  if (!m) return null;
  const day = `${m[1]}-${m[2]}-${m[3]}`, d = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(day) ? day : null;
}
// "2026-12-20" (or a full ISO time) -> "20 December 2026".
export const dayInWords = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
export const cleanPlaceName = (name) => (typeof name === 'string' ? name.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, MAX_PLACE_NAME_CHARS).trim() : '');

// sources: [{ id, credit, dataVersion? }]. Returns a record that passes checkPlace.
export function makePlace({ name, lat, lon, sideMetres, polygon = null, loadedAt, sources, missing = [], counts }) {
  return {
    name: cleanPlaceName(name) || `${lat.toFixed(4)}, ${lon.toFixed(4)}`, lat, lon, sideMetres,
    polygon: polygon ? polygon.map((p) => [p[0], p[1]]) : null, loadedAt,
    sources: sources.map((s) => ({ id: s.id, name: SOURCE_INFO[s.id]?.name ?? s.id, licence: SOURCE_INFO[s.id]?.licence ?? 'See the credit line', credit: s.credit, dataVersion: s.dataVersion ?? null })),
    missing: missing.slice(0, MAX_MISSING).map((t) => t.slice(0, MAX_SENTENCE)), counts: { buildings: counts.buildings, roads: counts.roads },
  };
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const onlyKeys = (o, keys) => isObj(o) && Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));
const text = (v, max) => typeof v === 'string' && v.trim() !== '' && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const within = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
const between = (a, b, p) => Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1]);
function edgesMeet(a, b, c, d) {
  const s1 = side(a, b, c), s2 = side(a, b, d), s3 = side(c, d, a), s4 = side(c, d, b);
  if (s1 !== s2 && s3 !== s4) return true;
  return (!s1 && between(a, b, c)) || (!s2 && between(a, b, d)) || (!s3 && between(c, d, a)) || (!s4 && between(c, d, b));
}
function crosses(p) {
  const n = p.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) if (!(i === 0 && j === n - 1) && edgesMeet(p[i], p[i + 1], p[j], p[(j + 1) % n])) return true;
  return false;
}

// null when world.place is valid, else a plain message.
export function checkPlace(p) {
  if (!onlyKeys(p, ['name', 'lat', 'lon', 'sideMetres', 'polygon', 'loadedAt', 'sources', 'missing', 'counts'])) return 'place must hold exactly name, lat, lon, sideMetres, polygon, loadedAt, sources, missing and counts';
  if (!text(p.name, MAX_PLACE_NAME_CHARS)) return `place name must be plain text of 1 to ${MAX_PLACE_NAME_CHARS} characters`;
  if (!within(p.lat, -85.06, 85.06) || !within(p.lon, -180, 180)) return 'place latitude or longitude is out of range';
  if (!within(p.sideMetres, 100, 1000)) return 'place size must be 100 to 1000 metres';
  if (p.polygon !== null) {
    const g = p.polygon;
    if (!Array.isArray(g) || g.length < 3 || g.length > 60 || !g.every((c) => Array.isArray(c) && c.length === 2 && within(c[0], -90, 90) && within(c[1], -180, 180))) return 'place shape must be 3 to 60 corners of [latitude, longitude]';
    if (crosses(g)) return 'place shape has edges that cross';
  }
  if (typeof p.loadedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(p.loadedAt) || Number.isNaN(Date.parse(p.loadedAt))) return 'place load time must be a date and time';
  if (!Array.isArray(p.sources) || p.sources.length < 1 || p.sources.length > MAX_SOURCES) return `place must name 1 to ${MAX_SOURCES} data sources`;
  for (const s of p.sources) {
    if (!onlyKeys(s, ['id', 'name', 'licence', 'credit', 'dataVersion']) || typeof s.id !== 'string' || !/^[a-z_]{1,40}$/.test(s.id) || !text(s.name, 80) || !text(s.licence, 200) || !text(s.credit, MAX_CREDIT)) return 'place has a data source that is not well formed';
    if (s.dataVersion !== null && !dataVersionDate(s.dataVersion)) return 'place has a data version that is not well formed';
  }
  if (!Array.isArray(p.missing) || p.missing.length > MAX_MISSING || !p.missing.every((t) => text(t, MAX_SENTENCE))) return 'place missing parts must be a short list of sentences';
  if (!onlyKeys(p.counts, ['buildings', 'roads']) || !Object.values(p.counts).every((n) => Number.isInteger(n) && n >= 0 && n <= MAX_COUNT)) return 'place counts must be whole numbers';
  return null;
}
export const creditsText = (place) => place.sources.map((s) => s.credit).join('\n');
// What on the map's buildings is our guess and not from the map, as one sentence, or '' when there is nothing of the kind.
export function guessNote(world) {
  const built = (world?.layers?.build?.items ?? []).filter((x) => x.kind === 'extrusion');
  const fronts = built.length > 0 && world.fronts !== false, heights = built.some((x) => x.guess === true);
  if (fronts) return `Windows, doors${heights ? ', shop looks and some building heights' : ' and shop looks'} are our guess.`;
  return heights ? 'Some building heights are our guess.' : '';
}

// A store with a byte limit: put() says false, and keeps nothing, when the value would pass it.
export function makeKeep(maxBytes = MAX_KEPT_BYTES) {
  const held = new Map(); let total = 0;
  return {
    get: (key) => held.get(key)?.value,
    put(key, value, bytes) {
      const next = total - (held.get(key)?.bytes ?? 0) + bytes;
      if (next > maxBytes) return false;
      held.set(key, { value, bytes }); total = next; return true;
    },
    get bytes() { return total; },
  };
}
