// Geo: pure maths for Phase 3 (real neighbourhood). No network, no DOM, no dependencies.
// Coordinates: lat/lon in degrees (WGS84). Local metres are "east, north" from the box centre;
// scene coordinates are x = east, z = -north (z grows southwards, y is up).
import { modelCredits } from './model-credits.mjs';
import { LAYERS } from './world.mjs';

export const EARTH_RADIUS = 6371008.8;           // metres, IUGG mean radius
export const DEFAULT_MAX_AREA_KM2 = 1;           // default cap: 1 km x 1 km
export const HARD_MAX_AREA_KM2 = 25;             // no caller may raise the cap above this
export const MAX_PROJECTION_LAT = 85;            // equirectangular is refused beyond this latitude
export const METRES_PER_LEVEL = 3;
export const MAX_HEIGHT_M = 1000;                // taller than any building on Earth: treated as garbage
export const MAX_LEVELS = 250;
export const FEET_TO_M = 0.3048;
const RAD = Math.PI / 180;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/* ---------- bounding box ---------- */
// A box is { south, west, north, east }. Boxes crossing the antimeridian are not supported (west must be < east).
export function checkBbox(b, { maxAreaKm2 = DEFAULT_MAX_AREA_KM2 } = {}) {
  if (!b || typeof b !== 'object') return 'box is not an object';
  for (const k of ['south', 'west', 'north', 'east']) if (!isNum(b[k])) return `${k} must be a finite number`;
  if (b.south < -90 || b.south > 90 || b.north < -90 || b.north > 90) return 'latitude must be between -90 and 90';
  if (b.west < -180 || b.west > 180 || b.east < -180 || b.east > 180) return 'longitude must be between -180 and 180';
  if (b.south >= b.north) return 'south must be less than north';
  if (b.west >= b.east) return 'west must be less than east (boxes across the 180 degree line are not supported)';
  if (!(maxAreaKm2 > 0) || maxAreaKm2 > HARD_MAX_AREA_KM2) return `maxAreaKm2 must be above 0 and at most ${HARD_MAX_AREA_KM2}`;
  if (Math.max(Math.abs(b.south), Math.abs(b.north)) > MAX_PROJECTION_LAT) return `box is beyond latitude ${MAX_PROJECTION_LAT}, where the flat projection is not accurate`;
  const a = bboxAreaKm2(b);
  if (a > maxAreaKm2) return `box is ${a.toFixed(3)} km2, above the ${maxAreaKm2} km2 limit`;
  return null;
}
export function validateBbox(b, opts) {
  const e = checkBbox(b, opts);
  if (e) throw new Error(e);
  return { south: b.south, west: b.west, north: b.north, east: b.east };
}
export const bboxCentre = (b) => ({ lat: (b.south + b.north) / 2, lon: (b.west + b.east) / 2 });
// Spherical-band area of the box, square kilometres (exact for a lat/lon rectangle on a sphere).
export function bboxAreaKm2(b) {
  const dl = (b.east - b.west) * RAD;
  const a = EARTH_RADIUS * EARTH_RADIUS * dl * Math.abs(Math.sin(b.north * RAD) - Math.sin(b.south * RAD));
  return a / 1e6;
}
export function bboxSizeMetres(b) {
  const c = bboxCentre(b);
  return { width: (b.east - b.west) * RAD * EARTH_RADIUS * Math.cos(c.lat * RAD), height: (b.north - b.south) * RAD * EARTH_RADIUS };
}

/* ---------- projection ---------- */
// Equirectangular around (lat0, lon0): east = R*dLon*cos(lat0), north = R*dLat.
// Error bound (tested against great-circle distance): inside a box that passes checkBbox with the default
// 1 km2 cap and |lat0| <= 60, every point is within 0.5 m of its true distance from the centre. At the
// equator-to-tropics latitudes (KL, 3.139 N) the error is under 0.01 m. The error grows with
// tan(lat0) * (extent / R) as a fraction of distance, so it is refused beyond 85 degrees.
export function makeProjection(lat0, lon0) {
  if (!isNum(lat0) || !isNum(lon0)) throw new Error('lat and lon must be finite numbers');
  if (Math.abs(lat0) > MAX_PROJECTION_LAT) throw new Error(`latitude ${lat0} is beyond ${MAX_PROJECTION_LAT}, where the flat projection is not accurate`);
  if (lon0 < -180 || lon0 > 180) throw new Error('longitude must be between -180 and 180');
  const k = EARTH_RADIUS * Math.cos(lat0 * RAD) * RAD, m = EARTH_RADIUS * RAD;
  const check = (lat, lon) => { if (!isNum(lat) || !isNum(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error('point is not a valid lat/lon'); };
  return {
    lat0, lon0,
    toLocal(lat, lon) { check(lat, lon); return { east: (lon - lon0) * k, north: (lat - lat0) * m }; },
    toScene(lat, lon) { const p = this.toLocal(lat, lon); return { x: p.east, z: -p.north }; },
    toLatLon(east, north) { if (!isNum(east) || !isNum(north)) throw new Error('east and north must be finite numbers'); return { lat: lat0 + north / m, lon: lon0 + east / k }; },
  };
}
export const projectionForBbox = (b, opts) => { const c = bboxCentre(validateBbox(b, opts)); return makeProjection(c.lat, c.lon); };
export function haversine(lat1, lon1, lat2, lon2) { // great-circle metres, used as the reference in tests
  const dp = (lat2 - lat1) * RAD, dl = (lon2 - lon1) * RAD;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/* ---------- OSM height tags ---------- */
// Accepts "12", "12 m", "12.5m", "40 ft", "40'", "40' 6\"". Rejects empty, negative, comma decimals, words, units we do not know.
export function parseLength(text) {
  if (typeof text === 'number') { if (!isNum(text) || text < 0) throw new Error(`bad length "${text}"`); return text; }
  if (typeof text !== 'string') throw new Error('length must be text');
  const s = text.trim().toLowerCase();
  let v, m;
  if ((m = /^(\d+(?:\.\d+)?)\s*(m|meter|meters|metre|metres)?$/.exec(s))) v = Number(m[1]);
  else if ((m = /^(\d+(?:\.\d+)?)\s*(ft|feet|foot|')$/.exec(s))) v = Number(m[1]) * FEET_TO_M;
  else if ((m = /^(\d+)'\s*(\d+(?:\.\d+)?)"$/.exec(s))) v = (Number(m[1]) * 12 + Number(m[2])) * 0.0254;
  else throw new Error(`cannot read length "${text}"`);
  if (!isNum(v)) throw new Error(`cannot read length "${text}"`);
  return v;
}
const parseLevels = (t, name) => {
  const s = String(t).trim();
  if (!/^\d+(?:\.\d+)?$/.test(s)) throw new Error(`cannot read ${name} "${t}"`);
  const n = Number(s);
  if (n > MAX_LEVELS) throw new Error(`${name} "${t}" is above ${MAX_LEVELS}`);
  return n;
};
// Returns { height, minHeight, source } in metres. height tag wins, then building:levels * metresPerLevel, else one level.
// Throws on a present-but-garbage tag, a height of 0 or above 1000 m, or min_height >= height.
export function parseBuildingHeight(tags = {}, { metresPerLevel = METRES_PER_LEVEL } = {}) {
  if (!tags || typeof tags !== 'object') throw new Error('tags must be an object');
  if (!(metresPerLevel > 0) || metresPerLevel > 20 || !isNum(metresPerLevel)) throw new Error('metresPerLevel must be above 0 and at most 20');
  const has = (k) => tags[k] !== undefined && tags[k] !== null && String(tags[k]).trim() !== '';
  let height, source;
  if (has('height')) { height = parseLength(tags.height); source = 'height'; }
  else if (has('building:levels')) { height = parseLevels(tags['building:levels'], 'building:levels') * metresPerLevel; source = 'building:levels'; }
  else { height = metresPerLevel; source = 'default'; }
  if (!(height > 0)) throw new Error('building height must be above 0');
  if (height > MAX_HEIGHT_M) throw new Error(`building height ${height} m is above ${MAX_HEIGHT_M} m`);
  let minHeight = 0;
  if (has('min_height')) minHeight = parseLength(tags.min_height);
  else if (has('building:min_level')) minHeight = parseLevels(tags['building:min_level'], 'building:min_level') * metresPerLevel;
  if (minHeight >= height) throw new Error(`min_height ${minHeight} m must be below height ${height} m`);
  return { height: Math.round(height * 1e6) / 1e6, minHeight: Math.round(minHeight * 1e6) / 1e6, source };
}

/* ---------- footprints ---------- */
export const MIN_FOOTPRINT_AREA = 0.01;          // square metres; below this a footprint counts as zero area
export const MAX_FOOTPRINT_POINTS = 5000;
const EPS = 1e-9;
const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const onSeg = (a, b, p) => Math.min(a[0], b[0]) - EPS <= p[0] && p[0] <= Math.max(a[0], b[0]) + EPS && Math.min(a[1], b[1]) - EPS <= p[1] && p[1] <= Math.max(a[1], b[1]) + EPS;
function segmentsTouch(a, b, c, d) {
  const d1 = cross(a, b, c), d2 = cross(a, b, d), d3 = cross(c, d, a), d4 = cross(c, d, b);
  if (((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))) return true;
  return (Math.abs(d1) <= EPS && onSeg(a, b, c)) || (Math.abs(d2) <= EPS && onSeg(a, b, d)) || (Math.abs(d3) <= EPS && onSeg(c, d, a)) || (Math.abs(d4) <= EPS && onSeg(c, d, b));
}
export function signedArea(open) { // shoelace on an open ring of [east, north]; positive = counter-clockwise (north up)
  let s = 0;
  for (let i = 0; i < open.length; i++) { const p = open[i], q = open[(i + 1) % open.length]; s += p[0] * q[1] - q[0] * p[1]; }
  return s / 2;
}
// ring: closed list of [east, north] metres (first point equals last, as OSM closed ways are). Holes are not supported.
// Returns { ring (open, counter-clockwise), area, perimeter, orientation ('ccw'|'cw' as given), centroid }.
export function normaliseFootprint(ring) {
  if (!Array.isArray(ring)) throw new Error('footprint must be a list of points');
  if (ring.length > MAX_FOOTPRINT_POINTS) throw new Error(`footprint has more than ${MAX_FOOTPRINT_POINTS} points`);
  for (const p of ring) if (!Array.isArray(p) || p.length !== 2 || !isNum(p[0]) || !isNum(p[1])) throw new Error('every footprint point must be [east, north] with finite numbers');
  if (ring.length < 4) throw new Error('footprint needs at least 3 corners plus the closing point');
  const f = ring[0], l = ring[ring.length - 1];
  if (f[0] !== l[0] || f[1] !== l[1]) throw new Error('footprint ring is not closed (first and last point differ)');
  const open = [];
  for (const p of ring.slice(0, -1)) { const q = open[open.length - 1]; if (!q || q[0] !== p[0] || q[1] !== p[1]) open.push([p[0], p[1]]); }
  if (open.length > 1 && open[0][0] === open[open.length - 1][0] && open[0][1] === open[open.length - 1][1]) open.pop();
  if (open.length < 3) throw new Error('footprint has fewer than 3 distinct corners');
  const n = open.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = open[i], b = open[(i + 1) % n], c = open[j], d = open[(j + 1) % n];
    if ((j === i + 1) || (i === 0 && j === n - 1)) { // neighbours may only share their one end point: reject a collinear fold-back
      const shared = j === i + 1 ? b : a, o1 = j === i + 1 ? a : b, o2 = j === i + 1 ? d : c;
      if (Math.abs(cross(o1, shared, o2)) <= EPS && ((o1[0] - shared[0]) * (o2[0] - shared[0]) + (o1[1] - shared[1]) * (o2[1] - shared[1])) > 0) throw new Error('footprint folds back on itself');
      continue;
    }
    if (segmentsTouch(a, b, c, d)) throw new Error('footprint crosses or touches itself');
  }
  const sa = signedArea(open), area = Math.abs(sa);
  if (area < MIN_FOOTPRINT_AREA) throw new Error('footprint has zero area');
  const out = sa > 0 ? open : open.slice().reverse();
  let perimeter = 0, cx = 0, cy = 0;
  for (let i = 0; i < n; i++) { const p = out[i], q = out[(i + 1) % n]; perimeter += Math.hypot(q[0] - p[0], q[1] - p[1]); const w = p[0] * q[1] - q[0] * p[1]; cx += (p[0] + q[0]) * w; cy += (p[1] + q[1]) * w; }
  const k = 1 / (6 * area);
  return { ring: out, area, perimeter, orientation: sa > 0 ? 'ccw' : 'cw', centroid: [cx * k, cy * k] };
}
// Footprint + OSM tags -> extrusion description (a prism from minHeight to height). Volume = area * (height - minHeight).
export function extrudeFootprint(ring, tags = {}, opts) {
  const f = normaliseFootprint(ring), h = parseBuildingHeight(tags, opts);
  return { ring: f.ring, area: f.area, perimeter: f.perimeter, orientation: f.orientation, centroid: f.centroid, base: h.minHeight, top: h.height, heightSource: h.source, volume: f.area * (h.height - h.minHeight) };
}

/* ---------- credit lines ---------- */
export const OSM_ATTRIBUTION = 'OpenStreetMap contributors';
export const OSM_LICENCE = 'ODbL 1.0';
export const OSM_COPYRIGHT_URL = 'www.openstreetmap.org/copyright';
// Standard credit line for OpenStreetMap-derived data.
export const osmCreditLine = () => `© ${OSM_ATTRIBUTION}. Data under the Open Database Licence (${OSM_LICENCE}): ${OSM_COPYRIGHT_URL}`;
export const isOsmCreditLine = (s) => typeof s === 'string' && s.includes(OSM_ATTRIBUTION) && s.includes('ODbL');
// A layer labelled map_data, or holding any item labelled map_data, must carry a non-empty `credit` string on the layer.
// Returns a list of error strings (empty = fine). Does not replace validateWorld; call it as well.
export function checkMapCredits(world) {
  const errors = [];
  if (!world || typeof world !== 'object' || !world.layers || typeof world.layers !== 'object') return ['world has no layers'];
  for (const name of Object.keys(world.layers)) {
    const layer = world.layers[name];
    if (!layer || typeof layer !== 'object') continue;
    const items = Array.isArray(layer.items) ? layer.items : [];
    const uses = layer.label === 'map_data' || items.some((it) => it && it.label === 'map_data');
    if (!uses) continue;
    if (!LAYERS.includes(name)) { errors.push(`unknown layer "${name}"`); continue; }
    if (typeof layer.credit !== 'string' || layer.credit.trim() === '') errors.push(`layer "${name}" holds map_data but has no credit line`);
  }
  return errors;
}
// Every distinct credit line in the world, in layer order, then one for each model that asks for a credit (for the credits screen and export extras).
export function collectCredits(world) {
  const seen = new Set();
  for (const l of Object.values(world?.layers ?? {})) if (l && typeof l.credit === 'string' && l.credit.trim()) seen.add(l.credit.trim());
  for (const line of modelCredits(world)) seen.add(line);
  return [...seen];
}
