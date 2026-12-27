// Map build: turns downloaded OpenFreeMap vector tiles and decoded elevation tiles into a world "load_map" operation.
// Pure: no network, no DOM, no dependencies. The page code (site/editor/mapload.js) fetches and decodes the images; this file
// does everything else, so it is tested on recorded tiles. See docs/phase3-map-loading.md for where the data comes from.
import { validateBbox, bboxCentre, bboxSizeMetres, makeProjection, extrudeFootprint, MAX_PROJECTION_LAT } from './geo.mjs';
import { areaBounds, tileToLatLon, resampleToTerrain } from './elevation.mjs';
import { sampleHeight } from './terrain.mjs';
import { decodeTile, groupRings } from './mvt.mjs';
import { createStreetCollector } from './streetsearch.mjs';
import { latLonShapeProblem, pointInShape, cutLineToShape } from './polygon.mjs';
import { creditFor, checkCreditCovers, TERRAIN_PROVIDERS } from './mapplan.mjs';
import { EXTRUSION_KIND, RIBBON_KIND, MAX_RING_POINTS, MAX_PATH_POINTS, checkExtrusion, checkRibbon } from './mapitems.mjs';

export const MIN_SIDE_METRES = 100;
export const MAX_SIDE_METRES = 1000;
export const TERRAIN_SIZE = 65;               // height samples per side
export const MAX_BUILDINGS = 3000;
export const MAX_ROADS = 3000;
export const MAX_MAP_ITEMS = MAX_BUILDINGS + MAX_ROADS;
export const DEFAULT_BUILDING_HEIGHT = 3;     // metres, when the tile gives no height (matches geo.mjs one level)
export const SINK = 1;                        // a building with no floating part starts this far under its lowest ground point
// Road class (OpenMapTiles "transportation" layer) -> ribbon width in metres. Classes not listed (rail, ferry, ...) are not drawn.
export const ROAD_WIDTHS = Object.freeze({ motorway: 14, trunk: 12, primary: 10, secondary: 8, tertiary: 7, minor: 6, service: 4, track: 3, path: 2 });
const ROAD_ORDER = Object.keys(ROAD_WIDTHS);  // wide roads first; narrower ones are lifted slightly higher so a crossing is not z-fighting
const PATH_COLOUR = '#8a8577';
export const ROAD_STEP_MIN = 2;               // metres: roads are cut into pieces no longer than the terrain cell (at least this)
const r2 = (n) => { const v = Math.round(n * 100) / 100; return v === 0 ? 0 : v; };

// The box for "centre lat/lon, side in metres". Throws a plain error when it is out of range.
export function areaBox({ lat, lon, sideMetres }) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('latitude and longitude must be numbers');
  if (Math.abs(lat) > MAX_PROJECTION_LAT) throw new Error(`latitude must be within ±${MAX_PROJECTION_LAT}`);
  if (lon < -180 || lon > 180) throw new Error('longitude must be between -180 and 180');
  if (!Number.isFinite(sideMetres) || sideMetres < MIN_SIDE_METRES || sideMetres > MAX_SIDE_METRES) throw new Error(`the box side must be ${MIN_SIDE_METRES} to ${MAX_SIDE_METRES} metres`);
  const b = areaBounds({ lat, lon, sideMetres });
  return validateBbox({ south: b.south, west: b.west, north: b.north, east: b.east });
}

/* ---------- small geometry helpers ---------- */
// Sutherland-Hodgman against the square 0..ext. Returns the clipped ring (may be empty). Concave shapes that the square splits in
// two come back joined by an edge along the square's side; the footprint check then refuses them (counted, not drawn).
export function clipRingToSquare(ring, ext) {
  let out = ring;
  const edges = [[0, 0, true], [0, ext, false], [1, 0, true], [1, ext, false]]; // axis, limit, keep >= limit
  for (const [axis, lim, keepGe] of edges) {
    const input = out; out = [];
    if (!input.length) break;
    const inside = (p) => (keepGe ? p[axis] >= lim : p[axis] <= lim);
    for (let i = 0; i < input.length; i++) {
      const a = input[i], b = input[(i + 1) % input.length], ia = inside(a), ib = inside(b);
      if (ia) out.push(a);
      if (ia !== ib) { const t = (lim - a[axis]) / (b[axis] - a[axis]); out.push(axis === 0 ? [lim, a[1] + (b[1] - a[1]) * t] : [a[0] + (b[0] - a[0]) * t, lim]); }
    }
  }
  return out;
}
// Parts of a polyline that lie inside the rectangle [x0,x1] x [y0,y1] (Liang-Barsky per segment). Returns a list of runs (each >= 2 points).
export function clipLineToRect(line, x0, y0, x1, y1) {
  const runs = []; let cur = null;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1], dx = b[0] - a[0], dy = b[1] - a[1];
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]]) {
      if (p === 0) { if (q < 0) { ok = false; break; } continue; }
      const t = q / p;
      if (p < 0) { if (t > t1) { ok = false; break; } if (t > t0) t0 = t; } else { if (t < t0) { ok = false; break; } if (t < t1) t1 = t; }
    }
    if (!ok) { cur = null; continue; }
    const pa = [a[0] + dx * t0, a[1] + dy * t0], pb = [a[0] + dx * t1, a[1] + dy * t1];
    if (cur && t0 === 0) cur.push(pb); else { cur = [pa, pb]; runs.push(cur); }
    if (t1 < 1) cur = null;
  }
  return runs.filter((r) => r.length >= 2);
}
// Points no more than `step` apart along a polyline (keeps every original point).
function densify(path, step) {
  const out = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(d / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}
const dropRepeats = (pts, eps = 0.05) => pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) >= eps);
const reasonKey = (m) => String(m).replace(/-?\d+(\.\d+)?/g, '#');

/* ---------- terrain ---------- */
// tiles: [{ z, x, y, size, heights }] (decodeTerrarium output plus the index). Returns { item, report } where item is a ground-layer
// "terrain" height grid labelled map_data, placed so that its middle is the scene origin. Heights are metres above the lowest sample.
export function buildTerrain(tiles, { lat, lon, sideMetres, size = TERRAIN_SIZE }) {
  const box = areaBox({ lat, lon, sideMetres });
  const { terrain, report } = resampleToTerrain(tiles, { lat, lon, sideMetres, size, mode: 'relative' });
  const w = bboxSizeMetres(box).width, cell = w / (size - 1);        // scene metres: the same box as the buildings and roads
  const item = { ...terrain, cell, label: 'map_data', position: [r2(-w / 2), 0, r2(-w / 2)] };
  return { item, report: { ...report, extentMetres: w, baselineMetres: report.baseline } };
}

/* ---------- buildings and roads ---------- */
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
// vectorTiles: [{ z, x, y, bytes }]. terrainItem: the item from buildTerrain, or null for flat ground.
// Returns { buildings, roads, report }.
export function buildFeatures(vectorTiles, { lat, lon, sideMetres, terrainItem = null, polygon = null }) {
  const box = areaBox({ lat, lon, sideMetres });
  const c = bboxCentre(box), proj = makeProjection(c.lat, c.lon), size = bboxSizeMetres(box);
  const hw = size.width / 2, hh = size.height / 2;
  // the drawn shape, when there is one: buildings are kept by their middle, roads and street names are cut at its edge
  const badShape = polygon ? latLonShapeProblem(polygon) : '';
  if (badShape) throw new Error(badShape);
  const shape = polygon ? polygon.map(([a, o]) => { const p = proj.toScene(a, o); return [p.x, p.z]; }) : null;
  const inShape = (line) => (shape ? cutLineToShape(line, shape) : [line]);
  const groundAt = terrainItem ? (x, z) => sampleHeight(terrainItem, x - terrainItem.position[0], z - terrainItem.position[2]) : () => 0;
  const step = Math.max(ROAD_STEP_MIN, terrainItem ? terrainItem.cell : 10);
  const buildings = [], roads = [], skipped = new Map(), streets = createStreetCollector();
  const skip = (why, n = 1) => skipped.set(why, (skipped.get(why) ?? 0) + n);
  let holesIgnored = 0, truncated = false;
  const seen = new Set();
  if (!Array.isArray(vectorTiles) || vectorTiles.length === 0) throw new Error('no vector tiles to build from');
  for (const tile of vectorTiles) {
    const dec = decodeTile(tile.bytes, { layers: ['building', 'transportation', 'transportation_name'] });
    const toScene = (extent, p) => { const ll = tileToLatLon(tile.x + p[0] / extent, tile.y + p[1] / extent, tile.z); return proj.toScene(ll.lat, ll.lon); };
    const B = dec.layers.building;
    if (B) for (const f of B.features) {
      if (f.type !== 'polygon') continue;
      if (f.props.hide_3d === true) { skip('hidden from 3D by the map data', Math.max(1, groupRings(f.geometry).polygons.length)); continue; }
      const { polygons } = groupRings(f.geometry);
      for (const poly of polygons) {
        holesIgnored += poly.holes.length;
        if (buildings.length >= MAX_BUILDINGS) { truncated = true; break; }
        const clipped = clipRingToSquare(poly.exterior, B.extent);
        if (clipped.length < 3) { skip('outside this tile'); continue; }
        const pts = clipped.map((p) => toScene(B.extent, p));
        const xs = pts.map((p) => p.x), zs = pts.map((p) => p.z);
        const mx = (Math.min(...xs) + Math.max(...xs)) / 2, mz = (Math.min(...zs) + Math.max(...zs)) / 2;
        if (Math.abs(mx) > hw || Math.abs(mz) > hh) { skip('outside the box'); continue; }
        if (pts.length > MAX_RING_POINTS) { skip('too many corners'); continue; }
        let fp;
        try {
          const ring = pts.map((p) => [p.x, -p.z]); ring.push(ring[0].slice());   // east, north, closed
          fp = extrudeFootprint(ring, { height: num(f.props.render_height) ?? DEFAULT_BUILDING_HEIGHT, min_height: num(f.props.render_min_height) ?? 0 });
        } catch (e) { skip(reasonKey(e.message)); continue; }
        const sc = fp.ring.map(([e, n]) => [e, -n]);                         // back to scene x, z
        const cx = fp.centroid[0], cz = -fp.centroid[1];
        const ground = Math.min(...sc.map((p) => groundAt(p[0], p[1])), groundAt(cx, cz));
        if (shape && !pointInShape(cx, cz, shape)) { skip('outside the drawn shape'); continue; }
        const floating = fp.base > 0;
        const item = {
          id: `map-b-${buildings.length}`, kind: EXTRUSION_KIND, label: 'map_data', position: [r2(cx), 0, r2(cz)],
          ring: sc.map(([x, z]) => [r2(x - cx), r2(z - cz)]),
          y0: r2(floating ? ground + fp.base : ground - SINK), y1: r2(ground + fp.top),
        };
        if (floating) item.bottom = true;
        const err = checkExtrusion(item);
        if (err) { skip(reasonKey(err)); continue; }
        const key = item.position.join(',') + '|' + item.y1 + '|' + item.ring.length;
        if (seen.has(key)) { skip('duplicate'); continue; }
        seen.add(key); buildings.push(item);
      }
    }
    const T = dec.layers.transportation;
    if (T) for (const f of T.features) {
      if (f.type !== 'line') continue;
      const cls = f.props.class;
      if (typeof cls !== 'string' || !Object.hasOwn(ROAD_WIDTHS, cls)) { skip(`road class "${typeof cls === 'string' ? cls : '?'}" is not drawn`, f.geometry.length); continue; }
      if (f.props.brunnel === 'tunnel') { skip('tunnel', f.geometry.length); continue; }
      const lift = 0.12 + 0.04 * ROAD_ORDER.indexOf(cls) + (f.props.brunnel === 'bridge' ? 0.2 : 0);
      for (const line of f.geometry) {
        for (const run of clipLineToRect(line, 0, 0, T.extent, T.extent)) {          // each tile keeps only its own part (tiles overlap by a margin)
          const sc = run.map((p) => { const s = toScene(T.extent, p); return [s.x, s.z]; });
          for (const piece of clipLineToRect(sc, -hw, -hh, hw, hh).flatMap(inShape)) {
            const dense = dropRepeats(densify(piece, step));
            if (dense.length < 2) continue;
            for (let s = 0; s < dense.length - 1; s += MAX_PATH_POINTS - 1) {
              const part = dense.slice(s, s + MAX_PATH_POINTS);
              if (part.length < 2) continue;
              if (roads.length >= MAX_ROADS) { truncated = true; break; }
              const [ox, oz] = part[0];
              const item = {
                id: `map-r-${roads.length}`, kind: RIBBON_KIND, label: 'map_data', position: [r2(ox), 0, r2(oz)],
                path: part.map(([x, z]) => [r2(x - r2(ox)), r2(groundAt(x, z) + lift), r2(z - r2(oz))]),
                width: ROAD_WIDTHS[cls], roadClass: cls,
              };
              if (cls === 'path' || cls === 'track') item.colour = PATH_COLOUR;
              const err = checkRibbon(item);
              if (err) { skip(reasonKey(err)); continue; }
              roads.push(item);
            }
          }
        }
      }
    }
    // Street names for "Find a street": the named road pieces inside the box, each cut to its own tile and to the box, as the roads are.
    const N = dec.layers.transportation_name;
    if (N) for (const f of N.features) {
      if (f.type !== 'line' || typeof f.props.name !== 'string') continue;
      const names = [f.props.name, f.props.name_en, f.props['name:latin']].filter((n) => typeof n === 'string');
      for (const line of f.geometry) for (const run of clipLineToRect(line, 0, 0, N.extent, N.extent)) {
        const sc = run.map((p) => { const s = toScene(N.extent, p); return [s.x, s.z]; });
        for (const piece of clipLineToRect(sc, -hw, -hh, hw, hh).flatMap(inShape)) streets.add(names, f.props.class, piece, { keep: f.props.brunnel !== 'tunnel' });
      }
    }
  }
  const streetList = streets.list().map((s) => ({ ...s, y: r2(groundAt(s.x, s.z)), x: r2(s.x), z: r2(s.z) }));
  return { buildings, roads, streets: streetList, report: { tiles: vectorTiles.length, buildings: buildings.length, roads: roads.length, holesIgnored, truncated, skipped: Object.fromEntries([...skipped].sort()) } };
}

/* ---------- the whole import ---------- */
// input: { lat, lon, sideMetres, vectorTiles, terrainTiles (or null), terrainProvider ('mapterhorn' | 'aws', needed with terrainTiles), clearOthers }
// Returns { op, report }: op is a "load_map" operation for the editor store; report counts what went in and what was left out.
export function buildMap({ lat, lon, sideMetres, vectorTiles, terrainTiles = null, terrainProvider = 'mapterhorn', clearOthers = false, polygon = null }) {
  const sources = ['osm_ofm'];
  let terrain = null, terrainReport = null;
  if (terrainTiles) {
    const p = TERRAIN_PROVIDERS[terrainProvider];
    if (!p) throw new Error(`unknown terrain provider "${terrainProvider}"`);
    const t = buildTerrain(terrainTiles, { lat, lon, sideMetres });
    terrain = t.item; terrainReport = t.report; sources.push(p.creditSource);
  }
  const f = buildFeatures(vectorTiles, { lat, lon, sideMetres, terrainItem: terrain, polygon });
  if (!f.buildings.length && !f.roads.length && !terrain) throw new Error('the map data holds no buildings, roads or terrain for this area');
  const credit = creditFor(sources);
  const bad = checkCreditCovers(credit, sources);
  if (bad.length) throw new Error('internal: ' + bad.join('; '));
  const op = { op: 'load_map', sources, credit, buildings: f.buildings, roads: f.roads, clearOthers: !!clearOthers };
  if (terrain) op.terrain = terrain;
  return { op, streets: f.streets, report: { ...f.report, terrain: terrainReport, credit, sources } };
}
