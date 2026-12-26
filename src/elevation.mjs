// Elevation: Terrarium tile pixels -> metres -> a height grid in the format src/terrain.mjs uses.
// Pure functions, no network, no DOM. The caller fetches and decodes the PNGs; this file only does the maths.
// Terrarium encoding (AWS Terrain Tiles / Mapterhorn): metres = R*256 + G + B/256 - 32768.
import { createTerrain, validateTerrain, MIN_HEIGHT, MAX_HEIGHT, MIN_SIZE, MAX_SIZE } from './terrain.mjs';

export const ELEVATION_CREDIT = 'Elevation: Terrain Tiles on AWS (Mapzen, SRTM, NASADEM, GMTED and other sources) or Mapterhorn; check the source tile host for its exact credit line before release.';
export const TILE_SIZE = 256;
export const MAX_ZOOM = 15;
export const MAX_LAT = 85.0511287798066; // Web Mercator limit
export const EARTH_RADIUS = 6378137;     // metres, Web Mercator sphere
export const MIN_ELEVATION = -11000;     // below the deepest ocean trench: decoded values under this are nodata
export const MAX_ELEVATION = 9000;       // above Everest: decoded values over this are nodata
export const MAX_SIDE_METRES = 20000;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const isInt = Number.isInteger;

// ---- decoding ----
export function terrariumToMetres(r, g, b) { return r * 256 + g + b / 256 - 32768; }

// pixels: Uint8Array/Uint8ClampedArray/array, `channels` per pixel (3 = RGB, 4 = RGBA), row by row from the top left.
// Returns { size, heights: Float32Array } with NaN for nodata: alpha 0, or a value outside MIN_ELEVATION..MAX_ELEVATION
// (an all-zero RGB pixel decodes to -32768, which is how empty tiles look).
export function decodeTerrarium(pixels, { size = TILE_SIZE, channels = 4 } = {}) {
  if (!isInt(size) || size < 1 || size > 1024) throw new Error('size must be an integer 1..1024');
  if (channels !== 3 && channels !== 4) throw new Error('channels must be 3 or 4');
  if (!pixels || typeof pixels.length !== 'number') throw new Error('pixels must be an array of bytes');
  if (pixels.length !== size * size * channels) throw new Error(`pixels must hold ${size * size * channels} bytes, got ${pixels.length}`);
  const heights = new Float32Array(size * size);
  for (let k = 0; k < size * size; k++) {
    const o = k * channels;
    for (let c = 0; c < channels; c++) { const v = pixels[o + c]; if (!isInt(v) || v < 0 || v > 255) throw new Error(`pixel ${k} has a channel that is not a byte`); }
    if (channels === 4 && pixels[o + 3] === 0) { heights[k] = NaN; continue; }
    const m = terrariumToMetres(pixels[o], pixels[o + 1], pixels[o + 2]);
    heights[k] = m < MIN_ELEVATION || m > MAX_ELEVATION ? NaN : m;
  }
  return { size, heights };
}
// Inverse, for tests and tools: metres -> [r,g,b] (rounded to 1/256 m).
export function metresToTerrarium(m) {
  if (!Number.isFinite(m) || m < -32768 || m >= 32768) throw new Error('metres out of range');
  const v = Math.round((m + 32768) * 256);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

// ---- slippy-map tiles ----
const checkZoom = (z) => { if (!isInt(z) || z < 0 || z > MAX_ZOOM) throw new Error(`zoom must be an integer 0..${MAX_ZOOM}`); };
const checkLatLon = (lat, lon) => {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('lat and lon must be numbers');
  if (lat < -MAX_LAT || lat > MAX_LAT) throw new Error(`lat must be within ±${MAX_LAT.toFixed(4)}`);
  if (lon < -180 || lon > 180) throw new Error('lon must be within -180..180');
};
// Fractional tile coordinates (x east, y south) at zoom z. Whole part = tile index.
export function latLonToTileFloat(lat, lon, z) {
  checkZoom(z); checkLatLon(lat, lon);
  const n = 2 ** z, rad = (lat * Math.PI) / 180;
  const x = ((lon + 180) / 360) * n;
  const y = ((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n;
  return { x: clamp(x, 0, n), y: clamp(y, 0, n) };
}
export function latLonToTile(lat, lon, z) {
  const { x, y } = latLonToTileFloat(lat, lon, z), n = 2 ** z;
  return { z, x: Math.min(n - 1, Math.floor(x)), y: Math.min(n - 1, Math.floor(y)) };
}
// North-west corner of a tile (fractional x,y allowed).
export function tileToLatLon(x, y, z) {
  checkZoom(z);
  const n = 2 ** z;
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > n || y > n) throw new Error('tile x and y must be within 0..2^zoom');
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return { lat, lon: (x / n) * 360 - 180 };
}
export const tileKey = (z, x, y) => `${z}/${x}/${y}`;
export function checkBounds(b) {
  if (!b || typeof b !== 'object') return 'bounds must be an object { west, south, east, north }';
  const { west, south, east, north } = b;
  if (![west, south, east, north].every(Number.isFinite)) return 'west, south, east and north must be numbers';
  if (south < -MAX_LAT || north > MAX_LAT) return `latitudes must be within ±${MAX_LAT.toFixed(4)}`;
  if (west < -180 || east > 180) return 'longitudes must be within -180..180';
  if (!(west < east)) return 'west must be less than east (areas crossing the antimeridian are not supported)';
  if (!(south < north)) return 'south must be less than north';
  return null;
}
// Every tile that covers the bounds, for the caller to download. Sorted by y then x.
// An east or south edge that lies exactly on a tile line does not pull in the next tile.
export function tilesForBounds(bounds, z) {
  const e = checkBounds(bounds); if (e) throw new Error(e);
  checkZoom(z);
  const n = 2 ** z;
  const nw = latLonToTileFloat(bounds.north, bounds.west, z), se = latLonToTileFloat(bounds.south, bounds.east, z);
  const x0 = Math.min(n - 1, Math.floor(nw.x)), y0 = Math.min(n - 1, Math.floor(nw.y));
  const x1 = Math.max(x0, Math.min(n - 1, Math.ceil(se.x) - 1)), y1 = Math.max(y0, Math.min(n - 1, Math.ceil(se.y) - 1));
  const out = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ z, x, y });
  return out;
}

// ---- local area ----
// A square of `sideMetres` centred on lat/lon, in local equirectangular metres.
export function areaBounds({ lat, lon, sideMetres }) {
  checkLatLon(lat, lon);
  if (!Number.isFinite(sideMetres) || sideMetres <= 0 || sideMetres > MAX_SIDE_METRES) throw new Error(`sideMetres must be a number 1..${MAX_SIDE_METRES}`);
  const half = sideMetres / 2, mPerDegLat = (Math.PI / 180) * EARTH_RADIUS;
  const dLat = half / mPerDegLat, dLon = half / (mPerDegLat * Math.cos((lat * Math.PI) / 180));
  const b = { west: lon - dLon, south: lat - dLat, east: lon + dLon, north: lat + dLat };
  const e = checkBounds(b); if (e) throw new Error('area is outside the map: ' + e);
  return b;
}
// Lowest zoom whose ground resolution at this latitude is at most `cell` metres per pixel, capped at MAX_ZOOM.
export function zoomForCell(cell, lat) {
  if (!(cell > 0) || !Number.isFinite(cell)) throw new Error('cell must be a positive number');
  checkLatLon(lat, 0);
  const res0 = (2 * Math.PI * EARTH_RADIUS * Math.cos((lat * Math.PI) / 180)) / TILE_SIZE; // metres per pixel at zoom 0
  return clamp(Math.ceil(Math.log2(res0 / cell)), 0, MAX_ZOOM);
}

// ---- resampling ----
// tiles: [{ z, x, y, size, heights }] (decodeTerrarium output plus the tile index). All tiles must share one zoom and size.
// Output: { terrain, report }. terrain is a terrain.mjs height grid (label 'map_data').
//   size x size vertices, sideMetres/(size-1) metres apart; vertex (i,j) is i cells east and j cells south of the north-west corner.
//   mode 'relative' (default): metres minus the lowest valid sample, so the lowest ground of the area is at height 0.
//   mode 'absolute': true metres above sea level. Either way heights are clamped to MIN_HEIGHT..MAX_HEIGHT and the number
//   of clamped vertices is reported as `clipped`. Missing tiles and nodata pixels become `fill` (default 0) and are counted in
//   `nodata`; nodata is never blended into valid neighbours. If no vertex has valid data this throws.
export function resampleToTerrain(tiles, { lat, lon, sideMetres, size = 65, mode = 'relative', fill } = {}) {
  if (!isInt(size) || size < MIN_SIZE || size > MAX_SIZE) throw new Error(`size must be an integer ${MIN_SIZE}..${MAX_SIZE}`);
  if (mode !== 'relative' && mode !== 'absolute') throw new Error('mode must be "relative" or "absolute"');
  if (fill !== undefined && !Number.isFinite(fill)) throw new Error('fill must be a number');
  if (!Array.isArray(tiles) || tiles.length === 0) throw new Error('tiles must be a non-empty array');
  const z = tiles[0]?.z, ts = tiles[0]?.size, byKey = new Map();
  for (const t of tiles) {
    if (!t || t.z !== z) throw new Error('all tiles must share one zoom');
    checkZoom(t.z);
    const n = 2 ** t.z;
    if (!isInt(t.x) || !isInt(t.y) || t.x < 0 || t.y < 0 || t.x >= n || t.y >= n) throw new Error(`tile ${tileKey(t.z, t.x, t.y)} is outside the world`);
    if (!isInt(t.size) || t.size < 1 || !t.heights || t.heights.length !== t.size * t.size) throw new Error(`tile ${tileKey(t.z, t.x, t.y)} has bad size or heights`);
    if (t.size !== ts) throw new Error('all tiles must share one size');
    byKey.set(tileKey(t.z, t.x, t.y), t);
  }
  const b = areaBounds({ lat, lon, sideMetres });
  const nw = latLonToTileFloat(b.north, b.west, z), se = latLonToTileFloat(b.south, b.east, z);
  const world = 2 ** z * ts;
  // value at global pixel (gx,gy): NaN when the tile is missing or the pixel is nodata
  const px = (gx, gy) => {
    const t = byKey.get(tileKey(z, Math.floor(gx / ts), Math.floor(gy / ts)));
    return t ? t.heights[(gy % ts) * ts + (gx % ts)] : NaN;
  };
  const raw = new Array(size * size);
  let nodata = 0, lo = Infinity;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    // pixel centres sit at +0.5, so shift by half a pixel before the bilinear lookup
    const fx = (nw.x + ((se.x - nw.x) * i) / (size - 1)) * ts - 0.5, fy = (nw.y + ((se.y - nw.y) * j) / (size - 1)) * ts - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    let sum = 0, wsum = 0;
    for (const [dx, dy, w] of [[0, 0, (1 - tx) * (1 - ty)], [1, 0, tx * (1 - ty)], [0, 1, (1 - tx) * ty], [1, 1, tx * ty]]) {
      if (w <= 0) continue;
      const v = px(clamp(x0 + dx, 0, world - 1), clamp(y0 + dy, 0, world - 1));
      if (Number.isNaN(v)) continue;
      sum += v * w; wsum += w;
    }
    const h = wsum > 0 ? Math.round((sum / wsum) * 1e6) / 1e6 : NaN; // nodata corners are skipped and the valid ones renormalised
    raw[j * size + i] = h;
    if (Number.isNaN(h)) nodata++; else if (h < lo) lo = h;
  }
  if (nodata === size * size) throw new Error('no valid elevation data in the given tiles for this area');
  const base = mode === 'relative' ? lo : 0;
  const fillValue = clamp(fill ?? 0, MIN_HEIGHT, MAX_HEIGHT);
  let clipped = 0, minAbs = Infinity, maxAbs = -Infinity;
  const heights = raw.map((h) => {
    if (Number.isNaN(h)) return fillValue;
    minAbs = Math.min(minAbs, h); maxAbs = Math.max(maxAbs, h);
    const v = h - base, c = clamp(v, MIN_HEIGHT, MAX_HEIGHT);
    if (c !== v) clipped++;
    return Math.round(c * 1000) / 1000;
  });
  const terrain = { ...createTerrain({ size, cell: sideMetres / (size - 1) }), label: 'map_data', heights };
  const err = validateTerrain(terrain); if (err) throw new Error('internal: ' + err);
  return { terrain, report: { zoom: z, bounds: b, mode, baseline: base, minMetres: minAbs, maxMetres: maxAbs, nodata, clipped, credit: ELEVATION_CREDIT } };
}
