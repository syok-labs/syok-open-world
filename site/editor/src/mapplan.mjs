// Map plan: pure planning and guard functions for Phase 3 (real neighbourhood). No network, no DOM, no dependencies.
// From a validated box (src/geo.mjs) this lists the terrain tiles (src/elevation.mjs) and the vector tiles to download, as
// request plans { hostKey, path, maxBytes }. A plan never holds a scheme, a host or a query string: the one future download
// wrapper joins HOSTS[hostKey] to the path and adds the scheme itself, so every address the page can reach is in HOSTS.
// It also holds the response guards (status, type, size) and the credit guard. See docs/phase3-map-loading.md.
import { validateBbox, osmCreditLine, DEFAULT_MAX_AREA_KM2, bboxCentre } from './geo.mjs';
import { tilesForBounds, zoomForCell, MAX_ZOOM } from './elevation.mjs';

// ---- the allowlist: bare host names, no scheme, no path. Adding a host is a reviewed change to this one table. ----
export const HOSTS = Object.freeze({
  terrain_mapterhorn: 'tiles.mapterhorn.com',            // CORS "*" on GET, verified 22 Dec 2026
  terrain_aws: 'elevation-tiles-prod.s3.amazonaws.com',  // CORS "*" on GET, verified 22 Dec 2026
  vector_ofm: 'tiles.openfreemap.org',                   // CORS "*", verified 22 Dec 2026
  aerial_pdok: 'service.pdok.nl',                        // Dutch aerial photo (src/groundphoto.mjs); CORS "*", verified 28 Dec 2026
  search_photon: 'photon.komoot.io',                     // place search by name (src/placesearch.mjs); CORS not verified from the build machine
});
// geonames.org is not here on purpose: its download answers without CORS headers, so a browser cannot read it. The file is hosted by the site.

export const METHOD = 'GET';                             // the only method; there is no field to change it
export const MAX_TERRAIN_TILE_BYTES = 512 * 1024;        // measured 36 to 100 KB per tile; five times headroom
export const MAX_VECTOR_TILE_BYTES = 3 * 1024 * 1024;    // measured 311 KB for a busy z14 tile of Kuala Lumpur, 1.1 MB for the middle of Paris (unpacked)
export const MAX_TILEJSON_BYTES = 64 * 1024;             // measured about 19 KB
export const MAX_TILES = 16;                             // hard cap on tiles per layer, whatever the caller asks
export const DEFAULT_MAX_TILES = 9;
export const MAX_TOTAL_BYTES = 32 * 1024 * 1024;         // hard cap on one whole import
export const FETCH_TIMEOUT_MS = 15000;                   // for the future wrapper to use with AbortController
export const VECTOR_ZOOM = 14;                           // OpenFreeMap tiles stop at z14; buildings start at z13
export const OFM_TILEJSON_PATH = '/planet';
const OFM_VERSION_RE = /^\d{8}_\d{6}_pt$/;               // the tile path carries a rotating version from the TileJSON

export const TERRAIN_PROVIDERS = Object.freeze({
  mapterhorn: Object.freeze({ id: 'mapterhorn', hostKey: 'terrain_mapterhorn', tileSize: 512, maxZoom: 12, hardMaxZoom: 15, ext: 'webp', prefix: '', creditSource: 'terrain_mapterhorn' }),
  aws: Object.freeze({ id: 'aws', hostKey: 'terrain_aws', tileSize: 256, maxZoom: 15, hardMaxZoom: 15, ext: 'png', prefix: '/terrarium', creditSource: 'terrain_aws' }),
});
// Mapterhorn has tiles only down to the zoom its local data supports (checked: Kuala Lumpur has z12, z13 answers 404).
// maxZoom 12 is the zoom that exists everywhere; a caller may ask for up to hardMaxZoom and must handle 404 with coarserPlan().

const isInt = Number.isInteger;
const PATH_RE = /^\/[A-Za-z0-9_\-./]*$/;
// The ONE address with a query string: the place search. Only this host, only this shape; the words are percent-encoded (dots included).
const PHOTON_PATH_RE = /^\/api\/\?q=(?:[A-Za-z0-9_-]|%[0-9A-F]{2}){1,400}&limit=6&lang=en$/;
// The aerial photo tiles: one layer, one tile grid. The colon of "EPSG:3857" is allowed for this host only.
const AERIAL_PATH_RE = /^\/hwh\/luchtfotorgb\/wmts\/v1_0\/Actueel_orthoHR\/EPSG:3857\/\d{1,2}\/\d{1,7}\/\d{1,7}\.jpeg$/;
export const MAX_SEARCH_BYTES = 128 * 1024;             // six places are a few KB

/* ---------- request plans ---------- */
// Returns an error string or null. Used on every plan before it is trusted.
export function checkRequest(r) {
  if (!r || typeof r !== 'object') return 'request is not an object';
  const keys = Object.keys(r).sort().join(',');
  if (keys !== 'hostKey,maxBytes,path') return 'request must hold exactly hostKey, path and maxBytes';
  if (!Object.hasOwn(HOSTS, r.hostKey)) return `host key "${r.hostKey}" is not on the allowlist`;
  if (r.hostKey === 'search_photon') { if (typeof r.path !== 'string' || !PHOTON_PATH_RE.test(r.path)) return 'a place search path must be /api/?q=WORDS&limit=6&lang=en'; }
  else if (r.hostKey === 'aerial_pdok') { if (typeof r.path !== 'string' || !AERIAL_PATH_RE.test(r.path)) return 'an aerial photo path must be one tile of the Actueel_orthoHR layer'; }
  else if (typeof r.path !== 'string' || !PATH_RE.test(r.path)) return 'path must start with / and use only letters, digits, _ - . /';
  if (r.path.includes('..') || r.path.includes('//')) return 'path must not contain .. or //';
  if (!isInt(r.maxBytes) || r.maxBytes < 1 || r.maxBytes > MAX_VECTOR_TILE_BYTES) return `maxBytes must be an integer 1..${MAX_VECTOR_TILE_BYTES}`;
  return null;
}
const request = (hostKey, path, maxBytes) => {
  const r = Object.freeze({ hostKey, path, maxBytes });
  const e = checkRequest(r); if (e) throw new Error('internal: ' + e);
  return r;
};
export const hostFor = (hostKey) => {
  if (!Object.hasOwn(HOSTS, hostKey)) throw new Error(`host key "${hostKey}" is not on the allowlist`);
  return HOSTS[hostKey];
};

function checkTileCap(maxTiles) {
  if (!isInt(maxTiles) || maxTiles < 1 || maxTiles > MAX_TILES) throw new Error(`maxTiles must be an integer 1..${MAX_TILES}`);
}

// One place search. The words are encoded so that nothing in them can add a parameter or change the path.
export const planPlaceSearch = (words) => request('search_photon',
  `/api/?q=${encodeURIComponent(words).replace(/[!'()*.~]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'))}&limit=6&lang=en`, MAX_SEARCH_BYTES);

/* ---------- terrain ---------- */
// Plan the terrain tiles for a box. opts: provider ('mapterhorn' default | 'aws'), cell (metres per height sample wanted,
// default 10), zoom (optional, overrides cell), maxTiles, maxAreaKm2 (passed to the box check).
// Returns { kind, provider, bbox, zoom, tileSize, tiles, requests, maxTotalBytes, sources }.
export function planTerrain(bbox, { provider = 'mapterhorn', cell = 10, zoom, maxTiles = DEFAULT_MAX_TILES, maxAreaKm2 = DEFAULT_MAX_AREA_KM2 } = {}) {
  const p = TERRAIN_PROVIDERS[provider];
  if (!p) throw new Error(`unknown terrain provider "${provider}"`);
  checkTileCap(maxTiles);
  const box = validateBbox(bbox, { maxAreaKm2 });
  let z;
  if (zoom !== undefined) {
    if (!isInt(zoom) || zoom < 0 || zoom > p.hardMaxZoom || zoom > MAX_ZOOM) throw new Error(`zoom must be an integer 0..${Math.min(p.hardMaxZoom, MAX_ZOOM)} for ${provider}`);
    z = zoom;
  } else {
    // zoomForCell assumes 256 pixel tiles; a 512 pixel tile is one zoom coarser for the same ground resolution
    const base = zoomForCell(cell, bboxCentre(box).lat) - (p.tileSize === 512 ? 1 : 0);
    z = Math.max(0, Math.min(p.maxZoom, base));
  }
  return buildTerrainPlan(box, p, z, maxTiles);
}
function buildTerrainPlan(box, p, z, maxTiles) {
  const tiles = tilesForBounds(box, z);
  if (tiles.length > maxTiles) throw new Error(`box needs ${tiles.length} terrain tiles at zoom ${z}, above the limit of ${maxTiles}`);
  const requests = tiles.map((t) => request(p.hostKey, `${p.prefix}/${t.z}/${t.x}/${t.y}.${p.ext}`, MAX_TERRAIN_TILE_BYTES));
  return Object.freeze({ kind: 'terrain', provider: p.id, bbox: box, zoom: z, tileSize: p.tileSize, tiles, requests, maxTotalBytes: requests.length * MAX_TERRAIN_TILE_BYTES, sources: [p.creditSource] });
}
// The same plan one zoom coarser, for when a tile answers 404 (Mapterhorn outside its local data). Throws below zoom 0.
export function coarserPlan(plan) {
  if (!plan || plan.kind !== 'terrain') throw new Error('plan is not a terrain plan');
  if (plan.zoom <= 0) throw new Error('already at zoom 0, there is no coarser plan');
  return buildTerrainPlan(plan.bbox, TERRAIN_PROVIDERS[plan.provider], plan.zoom - 1, MAX_TILES);
}

/* ---------- buildings and roads (OpenFreeMap vector tiles) ---------- */
// Step 1: one request for the TileJSON, which names the current tile version. Step 2: planVectorTiles with that version.
export const planTileJson = () => request('vector_ofm', OFM_TILEJSON_PATH, MAX_TILEJSON_BYTES);
// Reads the version out of a parsed TileJSON object (its tiles[0] looks like <base>/planet/<version>/{z}/{x}/{y}.pbf).
// The base is ignored on purpose: only the version token is taken, so the TileJSON cannot move the page to another host.
export function versionFromTileJson(tj) {
  const t = tj && Array.isArray(tj.tiles) && typeof tj.tiles[0] === 'string' ? tj.tiles[0] : '';
  const m = /\/planet\/(\d{8}_\d{6}_pt)\/\{z\}\/\{x\}\/\{y\}\.pbf$/.exec(t);
  if (!m) throw new Error('TileJSON has no tile address of the expected shape');
  return m[1];
}
export function planVectorTiles(bbox, version, { maxTiles = DEFAULT_MAX_TILES, maxAreaKm2 = DEFAULT_MAX_AREA_KM2 } = {}) {
  if (typeof version !== 'string' || !OFM_VERSION_RE.test(version)) throw new Error('version must look like 20261220_080001_pt');
  checkTileCap(maxTiles);
  const box = validateBbox(bbox, { maxAreaKm2 });
  const tiles = tilesForBounds(box, VECTOR_ZOOM);
  if (tiles.length > maxTiles) throw new Error(`box needs ${tiles.length} vector tiles, above the limit of ${maxTiles}`);
  const requests = tiles.map((t) => request('vector_ofm', `/planet/${version}/${t.z}/${t.x}/${t.y}.pbf`, MAX_VECTOR_TILE_BYTES));
  return Object.freeze({ kind: 'vector', bbox: box, zoom: VECTOR_ZOOM, version, tiles, requests, maxTotalBytes: requests.length * MAX_VECTOR_TILE_BYTES, sources: ['osm_ofm'] });
}

// Checks a whole plan: every request on the allowlist, tile count and total bytes within the hard caps. Returns errors (empty = fine).
export function checkPlan(plan) {
  const errors = [];
  if (!plan || !Array.isArray(plan.requests)) return ['plan has no requests'];
  if (plan.requests.length > MAX_TILES + 1) errors.push(`plan has ${plan.requests.length} requests, above ${MAX_TILES + 1}`);
  let total = 0;
  plan.requests.forEach((r, i) => { const e = checkRequest(r); if (e) errors.push(`request ${i}: ${e}`); else total += r.maxBytes; });
  if (total > MAX_TOTAL_BYTES) errors.push(`plan could download ${total} bytes, above ${MAX_TOTAL_BYTES}`);
  if (!Array.isArray(plan.sources) || plan.sources.length === 0) errors.push('plan names no data source, so no credit line can be checked');
  return errors;
}

/* ---------- response guards ---------- */
const TYPES = { webp: ['image/webp'], png: ['image/png'], jpeg: ['image/jpeg'], pbf: ['application/vnd.mapbox-vector-tile', 'application/x-protobuf', 'application/octet-stream'], json: ['application/json'] };
export function expectedTypes(req) {
  const e = checkRequest(req); if (e) throw new Error(e);
  const m = /\.(webp|png|pbf|jpeg)$/.exec(req.path);
  return TYPES[m ? m[1] : 'json'];
}
// meta: { status, contentType, contentLength (number or null/undefined when the header is missing), receivedBytes }.
// Returns an error string or null. Call it with the headers first (receivedBytes omitted), then again with the real byte count.
export function checkResponse(req, meta) {
  const e = checkRequest(req); if (e) return e;
  if (!meta || typeof meta !== 'object') return 'response details are missing';
  if (meta.status !== 200) return meta.status === 404 ? 'tile not found (404)' : `unexpected status ${meta.status}`;
  const ct = typeof meta.contentType === 'string' ? meta.contentType.split(';')[0].trim().toLowerCase() : '';
  if (!expectedTypes(req).includes(ct)) return `unexpected content type "${ct}"`;
  if (meta.contentLength !== undefined && meta.contentLength !== null) {
    if (!isInt(meta.contentLength) || meta.contentLength < 0) return 'content length is not a whole number';
    if (meta.contentLength > req.maxBytes) return `response is ${meta.contentLength} bytes, above the ${req.maxBytes} byte limit`;
  }
  if (meta.receivedBytes !== undefined) {
    if (!isInt(meta.receivedBytes) || meta.receivedBytes < 0) return 'received byte count is not a whole number';
    if (meta.receivedBytes === 0) return 'response is empty';
    if (meta.receivedBytes > req.maxBytes) return `received ${meta.receivedBytes} bytes, above the ${req.maxBytes} byte limit`;
    if (meta.contentLength != null && meta.receivedBytes > meta.contentLength) return 'received more bytes than the content length said';
  }
  return null;
}
// For a streamed body: add(n) per chunk, throws the moment the limit is passed so the wrapper can abort the read.
export function makeByteLimiter(maxBytes) {
  if (!isInt(maxBytes) || maxBytes < 1 || maxBytes > MAX_VECTOR_TILE_BYTES) throw new Error(`maxBytes must be an integer 1..${MAX_VECTOR_TILE_BYTES}`);
  let n = 0;
  return { add(len) { if (!isInt(len) || len < 0) throw new Error('chunk length must be a whole number'); n += len; if (n > maxBytes) throw new Error(`response passed the ${maxBytes} byte limit`); return n; }, get total() { return n; } };
}

/* ---------- credits ---------- */
// Same wording as GEONAMES_CREDIT in src/cities.mjs, but with no web address in it and no import of that file: this module ships to the
// page, and the page test allows no address in a shipped source file. test/mapplan.test.mjs checks the two lines agree on the facts.
const GEONAMES_LINE = 'City data: GeoNames (geonames.org), licensed CC BY 4.0 (creativecommons.org/licenses/by/4.0).';
// Each source: the text saved in the layer's `credit`, and the tokens that must appear in it. Wording sources are in docs/phase3-map-loading.md.
export const CREDIT_SOURCES = Object.freeze({
  osm_ofm: Object.freeze({ text: `${osmCreditLine()} Tiles: OpenFreeMap (openfreemap.org), © OpenMapTiles.`, tokens: ['OpenStreetMap contributors', 'ODbL', 'OpenFreeMap', 'OpenMapTiles'] }),
  terrain_mapterhorn: Object.freeze({ text: 'Terrain: © Mapterhorn (mapterhorn.com/attribution), built from the open elevation sources listed there.', tokens: ['Mapterhorn', 'mapterhorn.com/attribution'] }),
  terrain_aws: Object.freeze({ text: 'Terrain: Terrain Tiles on AWS (registry.opendata.aws/terrain-tiles). SRTM, 3DEP and GMTED2010 data courtesy of the U.S. Geological Survey; ETOPO1 from NOAA. Sources: github.com/tilezen/joerd/blob/master/docs/attribution.md', tokens: ['Terrain Tiles on AWS', 'U.S. Geological Survey', 'joerd'] }),
  geonames: Object.freeze({ text: GEONAMES_LINE, tokens: ['GeoNames', 'CC BY 4.0'] }),
});
export function creditLinesFor(sources) {
  if (!Array.isArray(sources) || sources.length === 0) throw new Error('sources must be a non-empty list');
  return [...new Set(sources)].map((s) => { if (!Object.hasOwn(CREDIT_SOURCES, s)) throw new Error(`unknown data source "${s}"`); return CREDIT_SOURCES[s].text; });
}
// The credit text to save on a layer: every source's line, once, joined by a space.
export const creditFor = (sources) => creditLinesFor(sources).join(' ');
// Errors (empty = fine) when `credit` is missing or leaves out a token any listed source requires.
export function checkCreditCovers(credit, sources) {
  const errors = [];
  if (typeof credit !== 'string' || credit.trim() === '') return ['credit line is empty'];
  for (const s of new Set(sources ?? [])) {
    if (!Object.hasOwn(CREDIT_SOURCES, s)) { errors.push(`unknown data source "${s}"`); continue; }
    for (const t of CREDIT_SOURCES[s].tokens) if (!credit.includes(t)) errors.push(`credit line for ${s} is missing "${t}"`);
  }
  return errors;
}
// A fetched result may only be saved into the world with its credit: returns errors for a plan and the credit text about to be saved.
export const checkPlanCredit = (plan, credit) => [...checkPlan(plan), ...checkCreditCovers(credit, plan?.sources)];

