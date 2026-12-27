// "Draw the area on a map": what the small flat map shows, the numbers shown before loading, and the measured load time.
// Pure: no DOM, no network. site/editor/draw-area.js downloads the tiles (through mapload.js) and draws.
import { decodeTile, groupRings } from './mvt.mjs';
import { makeProjection } from './geo.mjs';
import { areaBounds, tileToLatLon } from './elevation.mjs';
import { planVectorTiles, planTerrain, MAX_TILEJSON_BYTES, MAX_TOTAL_BYTES } from './mapplan.mjs';
import { areaBox, ROAD_WIDTHS } from './mapbuild.mjs';
import { boxForShape, latLonShapeProblem, sizeProblem } from './polygon.mjs';

export const VIEW_METRES = 1200;              // the width of the small map: room for the largest shape (1000 m) with a margin
export const VIEW_MAX_AREA_KM2 = 2;           // above the loader's 1 km2 box, because the map only shows the tiles
export const MAP_CREDIT = '© OpenStreetMap contributors (ODbL) · Tiles: OpenFreeMap · © OpenMapTiles';

// The tiles the small map needs around a point: the same source and version as a load.
export const planMapTiles = (lat, lon, version) => planVectorTiles(areaBounds({ lat, lon, sideMetres: VIEW_METRES }), version, { maxAreaKm2: VIEW_MAX_AREA_KM2 });

// The projection of the small map: metres x east, z south of the point it was shown for.
export function mapView(lat, lon) {
  const proj = makeProjection(lat, lon);
  return {
    lat, lon,
    toMetres: (a, o) => { const p = proj.toScene(a, o); return [p.x, p.z]; },
    toLatLon: (x, z) => { const p = proj.toLatLon(x, -z); return [Math.round(p.lat * 1e7) / 1e7, Math.round(p.lon * 1e7) / 1e7]; },
  };
}

// tiles: [{ z, x, y, bytes }] -> { buildings: [ring], roads: [{ line, width }], names: [{ name, line }] } in the map's metres.
export function mapShapes(tiles, view) {
  const buildings = [], roads = [], names = [], far = VIEW_METRES;       // drop what cannot be on the map
  const near = (pts) => pts.some(([x, z]) => Math.abs(x) <= far && Math.abs(z) <= far);
  for (const tile of tiles) {
    const dec = decodeTile(tile.bytes, { layers: ['building', 'transportation', 'transportation_name'] });
    const metres = (extent, run) => run.map((p) => { const ll = tileToLatLon(tile.x + p[0] / extent, tile.y + p[1] / extent, tile.z); return view.toMetres(ll.lat, ll.lon); });
    const { building: B, transportation: T, transportation_name: N } = dec.layers;
    if (B) for (const f of B.features) {
      if (f.type !== 'polygon' || f.props.hide_3d === true) continue;
      for (const poly of groupRings(f.geometry).polygons) { const r = metres(B.extent, poly.exterior); if (near(r)) buildings.push(r); }
    }
    if (T) for (const f of T.features) {
      if (f.type !== 'line' || !Object.hasOwn(ROAD_WIDTHS, f.props.class) || f.props.brunnel === 'tunnel') continue;
      for (const l of f.geometry) { const line = metres(T.extent, l); if (near(line)) roads.push({ line, width: ROAD_WIDTHS[f.props.class] }); }
    }
    if (N) for (const f of N.features) {
      const name = typeof f.props.name_en === 'string' ? f.props.name_en : f.props.name;
      if (f.type !== 'line' || typeof name !== 'string' || !name.trim()) continue;
      for (const l of f.geometry) { const line = metres(N.extent, l); if (near(line)) names.push({ name: name.trim().slice(0, 60), line }); }
    }
  }
  return { buildings, roads, names };
}

// The numbers shown before loading. polygon: [[lat, lon], ...]. Returns { ok: false, why } or { ok: true, ... }.
export function previewShape(polygon, view) {
  const bad = latLonShapeProblem(polygon);
  if (bad) return { ok: false, why: bad };
  const size = sizeProblem(polygon.map(([a, o]) => view.toMetres(a, o)));
  if (size) return { ok: false, why: size };
  const b = boxForShape(polygon);
  let vector, terrain;
  try {
    const box = areaBox(b);
    vector = planVectorTiles(box, '20000101_000000_pt'); terrain = planTerrain(box);   // the version only changes the address, not the count
  } catch (e) { return { ok: false, why: e.message }; }
  const maxBytes = Math.min(MAX_TOTAL_BYTES, MAX_TILEJSON_BYTES + vector.requests.reduce((n, r) => n + r.maxBytes, 0) + terrain.requests.reduce((n, r) => n + r.maxBytes, 0));
  return { ok: true, ...b, vectorTiles: vector.requests.length, terrainTiles: terrain.requests.length, downloads: 1 + vector.requests.length + terrain.requests.length, maxBytes };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// The preview in plain words. time: what readLoadTime gave, or null.
export function previewText(p, time) {
  return [
    `Size: ${Math.round(p.width)} m by ${Math.round(p.height)} m. Area: ${Math.round(p.areaSquareMetres).toLocaleString('en-US')} square metres.`,
    `The ground is a square ${p.sideMetres} m wide.`,
    `Loading asks for ${plural(p.vectorTiles, 'map tile')}, ${plural(p.terrainTiles, 'ground height tile')} and 1 small version file, at most ${(p.maxBytes / (1024 * 1024)).toFixed(1)} MB.`,
    time ? `Rough time: about ${time.seconds} s, as your last load here took (${plural(time.downloads, 'download')}).` : 'Rough time: not measured yet in this browser.',
  ].join(' ');
}

/* ---------- the measured time of the last load in this browser ---------- */
export const LOAD_TIME_KEY = 'syok-open-world:map-load-time';
export function saveLoadTime(storage, milliseconds, downloads) {
  if (!(milliseconds >= 0) || !Number.isInteger(downloads) || downloads < 1) return;
  try { storage.setItem(LOAD_TIME_KEY, JSON.stringify({ seconds: Math.max(1, Math.round(milliseconds / 1000)), downloads })); } catch { /* no storage */ }
}
export function readLoadTime(storage) {
  try {
    const t = JSON.parse(storage.getItem(LOAD_TIME_KEY));
    return Number.isInteger(t?.seconds) && t.seconds > 0 && t.seconds < 3600 && Number.isInteger(t.downloads) && t.downloads > 0 ? { seconds: t.seconds, downloads: t.downloads } : null;
  } catch { return null; }
}
