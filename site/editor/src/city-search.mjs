// City search core: a GeoNames cities parser and a name search. Pure functions, no network, no DOM, no URLs in this file
// (the browser page ships a copy of it, and the page's test forbids web addresses in shipped files).
// Data: GeoNames "cities*.txt" (cities500 / cities1000 / cities5000 / cities15000), tab separated UTF-8, no header.
// The caller loads and hosts the file; this module never does. Licence: CC BY 4.0, so the credit (GEONAMES_CREDIT in cities.mjs) must be shown.
// Columns per the GeoNames readme (geoname table), in order:
export const COLUMNS = ['geonameid', 'name', 'asciiname', 'alternatenames', 'latitude', 'longitude', 'feature class', 'feature code', 'country code', 'cc2', 'admin1 code', 'admin2 code', 'admin3 code', 'admin4 code', 'population', 'elevation', 'dem', 'timezone', 'modification date'];
export const MAX_LIMIT = 50;
export const DEFAULT_LIMIT = 10;

// Lowercase, accents removed (NFD, combining marks dropped), a few letters with no decomposition mapped, punctuation to single spaces.
const EXTRA = { 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ø': 'o', 'đ': 'd', 'ð': 'd', 'þ': 'th', 'ł': 'l', 'ı': 'i' };
export function normalise(s) {
  return String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[ßæœøđðþłı]/g, (c) => EXTRA[c]).replace(/[\s\-_.,'’]+/g, ' ').trim();
}

// Returns { cities, errors }. A bad line is skipped and reported as { line, reason } (1-based); good lines are kept.
// City: { id, name, asciiName, lat, lon, country, admin1, population, timezone, featureCode, keys } where keys are the normalised searchable names.
export function parseGeonames(text) {
  if (typeof text !== 'string') throw new Error('text must be a string');
  const cities = [], errors = [], seen = new Set();
  text.split(/\r?\n/).forEach((raw, idx) => {
    if (raw.trim() === '') return;
    const line = idx + 1, f = raw.split('\t');
    if (f.length < 15) return errors.push({ line, reason: `expected at least 15 tab-separated columns, got ${f.length}` });
    const id = Number(f[0]), lat = Number(f[4]), lon = Number(f[5]), population = f[14] === '' ? 0 : Number(f[14]);
    if (!Number.isInteger(id) || id <= 0) return errors.push({ line, reason: 'geonameid is not a positive integer' });
    if (seen.has(id)) return errors.push({ line, reason: `duplicate geonameid ${id}` });
    if (f[1].trim() === '') return errors.push({ line, reason: 'name is empty' });
    if (f[4] === '' || !Number.isFinite(lat) || lat < -90 || lat > 90) return errors.push({ line, reason: 'latitude is not a number within -90..90' });
    if (f[5] === '' || !Number.isFinite(lon) || lon < -180 || lon > 180) return errors.push({ line, reason: 'longitude is not a number within -180..180' });
    if (!Number.isInteger(population) || population < 0) return errors.push({ line, reason: 'population is not a non-negative integer' });
    seen.add(id);
    const names = [f[1], f[2], ...(f[3] ? f[3].split(',') : [])];
    cities.push({
      id, name: f[1], asciiName: f[2], lat, lon, country: f[8], admin1: f[10], population, timezone: f[17] ?? '', featureCode: f[7],
      keys: [...new Set(names.map(normalise).filter(Boolean))],
    });
  });
  return { cities, errors };
}

// Case and accent insensitive prefix match on the name, ascii name and every alternate name,
// ranked by population (largest first), then by name, then by id, so the order is always the same. limit is clamped to 1..MAX_LIMIT.
// A query that is empty after normalising returns no results rather than the whole list.
export function searchCities(cities, query, { limit = DEFAULT_LIMIT } = {}) {
  if (!Array.isArray(cities)) throw new Error('cities must be an array');
  if (typeof query !== 'string') throw new Error('query must be a string');
  if (!Number.isFinite(limit)) throw new Error('limit must be a number');
  const q = normalise(query), n = Math.min(MAX_LIMIT, Math.max(1, Math.floor(limit)));
  if (q === '') return [];
  const hits = cities.filter((c) => c.keys.some((k) => k.startsWith(q)));
  hits.sort((a, b) => b.population - a.population || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || a.id - b.id);
  return hits.slice(0, n).map(({ keys, ...c }) => c);
}

// The compact file the page ships (site/data/cities15000.tsv, built by scripts/build-cities.mjs): 8 tab-separated columns, no header.
export const COMPACT_COLUMNS = ['geonameid', 'name', 'asciiname', 'alternatenames', 'latitude', 'longitude', 'country code', 'population'];
// Parses compact text by widening each row to the 19 GeoNames columns and reusing parseGeonames, so validation is identical.
// A row with the wrong number of columns is reported with its 1-based line number, like any other bad line.
export function parseCompactCities(text) {
  if (typeof text !== 'string') throw new Error('text must be a string');
  const errors = [], rows = [];
  text.split(/\r?\n/).forEach((raw, idx) => {
    if (raw.trim() === '') return;
    const f = raw.split('\t');
    if (f.length !== COMPACT_COLUMNS.length) return errors.push({ line: idx + 1, reason: `expected ${COMPACT_COLUMNS.length} tab-separated columns, got ${f.length}` });
    const wide = new Array(19).fill('');
    [wide[0], wide[1], wide[2], wide[3], wide[4], wide[5], wide[8], wide[14]] = f;
    rows.push({ line: idx + 1, text: wide.join('\t') });
  });
  const parsed = parseGeonames(rows.map((r) => r.text).join('\n'));
  // parseGeonames numbers lines of the joined text 1..n; map them back to lines of the input
  for (const e of parsed.errors) errors.push({ line: rows[e.line - 1].line, reason: e.reason });
  errors.sort((a, b) => a.line - b.line);
  return { cities: parsed.cities, errors };
}
