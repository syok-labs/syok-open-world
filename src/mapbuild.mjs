// Map build: turns downloaded OpenFreeMap vector tiles and decoded elevation tiles into a world "load_map" operation.
// Pure: no network, no DOM, no dependencies. The page code (site/editor/mapload.js) fetches and decodes the images; this file
// does everything else, so it is tested on recorded tiles. See docs/phase3-map-loading.md for where the data comes from.
import { validateBbox, bboxCentre, bboxSizeMetres, makeProjection, extrudeFootprint, normaliseFootprint, MAX_PROJECTION_LAT } from './geo.mjs';
import { areaBounds, tileToLatLon, resampleToTerrain } from './elevation.mjs';
import { sampleHeight } from './terrain.mjs';
import { decodeTile, groupRings } from './mvt.mjs';
import { createStreetCollector } from './streetsearch.mjs';
import { latLonShapeProblem, pointInShape, cutLineToShape } from './polygon.mjs';
import { creditFor, checkCreditCovers, TERRAIN_PROVIDERS } from './mapplan.mjs';
import { EXTRUSION_KIND, RIBBON_KIND, MAX_RING_POINTS, MAX_PATH_POINTS, checkExtrusion, checkRibbon, bridgeHoles, roofBox, triangulate } from './mapitems.mjs';
import { newSurroundings, collectTile, outlines, waterRings, levelWater, makeAreas, makeTrees, SURROUNDING_LAYERS } from './maparea.mjs';
import { pavementRings } from './areamesh.mjs';
import { blockerIndex } from './groundcover.mjs';
import { SHOP_LAYERS, NO_HEIGHT, PARAPET, newShopData, collectShops, furnish, wallHeight, isStreetRoof, roofPieces, STREET_ROOF, LARGE_AREA, BIG_FLOOR } from './mapshops.mjs';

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
const MIN_HOLE_AREA = 6;                       // square metres; a smaller courtyard stays filled
// A pitched roof is OUR GUESS (the tiles say nothing about roof shapes): small, low, near-rectangular buildings get one, everything else is flat.
export const ROOF_RULE = Object.freeze({ maxHeight: 10, minArea: 25, maxArea: 400, minFill: 0.92, minEave: 2.6 });
// Colour names OpenStreetMap mappers use, for a tile `colour` that is not written as #rrggbb.
const COLOUR_NAMES = Object.freeze({ white: '#ffffff', black: '#202020', grey: '#808080', gray: '#808080', silver: '#c0c0c0', lightgrey: '#d3d3d3', lightgray: '#d3d3d3',
  darkgrey: '#606060', darkgray: '#606060', red: '#b03a2e', darkred: '#8b0000', maroon: '#800000', orange: '#d9822b', yellow: '#e8c94a', beige: '#e8dcc0', cream: '#f3ead0',
  ivory: '#f7f4e4', tan: '#d2b48c', brown: '#8b5a2b', green: '#4f8a4a', lightgreen: '#a8d5a0', darkgreen: '#2f5d34', olive: '#808000', teal: '#2a7f7f', blue: '#3f6fa8',
  lightblue: '#add8e6', navy: '#22355c', purple: '#6f4a8e', pink: '#e8a0b4' });
export function tileColour(v) {
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(t)) return t;
  if (/^#[0-9a-f]{3}$/.test(t)) return '#' + [...t.slice(1)].map((c) => c + c).join('');
  return Object.hasOwn(COLOUR_NAMES, t) ? COLOUR_NAMES[t] : null;
}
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
// The rise of the pitched roof we would guess on this outline, or 0 when it gets none (how low it must be is the caller's to check).
function roofPitch(ring, area) {
  const box = roofBox(ring);
  return box && area >= ROOF_RULE.minArea && area < ROOF_RULE.maxArea && box.fill >= ROOF_RULE.minFill ? Math.min(2.2, Math.max(0.8, box.hw * 0.65)) : 0;
}
// Distance from a point to the edge of an open ring.
function nearest(x, z, ring) {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz, t = l ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0;
    best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
  }
  return best;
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
// Returns { buildings, roads, streets, report }. detail: true (the page asks for it) opens courtyards, takes the tile's building colours
// and guesses pitched roofs on small houses, puts the map's shops and uses on the buildings and guesses the height of those the map has none
// for (src/mapshops.mjs); without it the buildings are plain flat-topped blocks, as before. With surroundings: true also { areas, trees, terrain (levelled under water, or the one given) };
// the pavements are among the areas.
export function buildFeatures(vectorTiles, { lat, lon, sideMetres, terrainItem = null, polygon = null, surroundings = false, detail = false }) {
  const box = areaBox({ lat, lon, sideMetres });
  const c = bboxCentre(box), proj = makeProjection(c.lat, c.lon), size = bboxSizeMetres(box);
  const hw = size.width / 2, hh = size.height / 2;
  // the drawn shape, when there is one: buildings are kept by their middle, roads and street names are cut at its edge
  const badShape = polygon ? latLonShapeProblem(polygon) : '';
  if (badShape) throw new Error(badShape);
  const shape = polygon ? polygon.map(([a, o]) => { const p = proj.toScene(a, o); return [p.x, p.z]; }) : null;
  const inShape = (line) => (shape ? cutLineToShape(line, shape) : [line]);
  if (!Array.isArray(vectorTiles) || vectorTiles.length === 0) throw new Error('no vector tiles to build from');
  const sceneOf = (tile) => (extent, p) => { const ll = tileToLatLon(tile.x + p[0] / extent, tile.y + p[1] / extent, tile.z); return proj.toScene(ll.lat, ll.lon); };
  // water and green first: the ground under water is levelled before anything is stood on it
  let terrain = terrainItem, around = null;
  if (surroundings) {
    around = newSurroundings();
    for (const tile of vectorTiles) {
      const dec = decodeTile(tile.bytes, { layers: SURROUNDING_LAYERS }), at = sceneOf(tile);
      const toScene = (extent, p) => { const q = at(extent, p); return [q.x, q.z]; };
      const nw = toScene(1, [0, 0]), se = toScene(1, [1, 1]);
      const tileRect = [Math.max(nw[0], -hw), Math.max(nw[1], -hh), Math.min(se[0], hw), Math.min(se[1], hh)];
      collectTile(around, dec.layers, { toScene, tileRect, runs: (line) => clipLineToRect(line, ...tileRect).flatMap(inShape) });
    }
    around = outlines(around, { shape });
    terrain = levelWater(around, terrainItem);
  }
  const groundAt = terrain ? (x, z) => sampleHeight(terrain, x - terrain.position[0], z - terrain.position[2]) : () => 0;
  const step = Math.max(ROAD_STEP_MIN, terrain ? terrain.cell : 10);
  const buildings = [], roads = [], skipped = new Map(), streets = createStreetCollector();
  const skip = (why, n = 1) => skipped.set(why, (skipped.get(why) ?? 0) + n);
  let holesIgnored = 0, courtyards = 0, roofs = 0, coloured = 0, truncated = false;
  const seen = new Set();
  const houses = [], shopData = newShopData();        // detail only: what src/mapshops.mjs works from, once every tile is read
  for (const tile of vectorTiles) {
    const dec = decodeTile(tile.bytes, { layers: ['building', 'transportation', 'transportation_name', ...(detail ? SHOP_LAYERS : [])] });
    const toScene = sceneOf(tile);
    if (detail) collectShops(shopData, dec.layers, { toScene: (extent, p) => { const q = toScene(extent, p); return [q.x, q.z]; }, polygonsOf: (g) => groupRings(g).polygons,
      keep: (x, z) => Math.abs(x) <= hw && Math.abs(z) <= hh && (!shape || pointInShape(x, z, shape)) });
    const B = dec.layers.building;
    if (B) for (const f of B.features) {
      if (f.type !== 'polygon') continue;
      if (f.props.hide_3d === true) { skip('hidden from 3D by the map data', Math.max(1, groupRings(f.geometry).polygons.length)); continue; }
      const { polygons } = groupRings(f.geometry);
      for (const poly of polygons) {
        if (!detail) holesIgnored += poly.holes.length;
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
        // courtyards: each hole that lies wholly inside is joined into the ring; one that cannot be is left filled, and counted
        let ring = sc, opened = 0;
        const open = [];
        for (const hole of detail ? poly.holes : []) {
          const part = clipRingToSquare(hole, B.extent).map((p) => toScene(B.extent, p));
          try {
            if (part.length < 3) continue;                     // the courtyard is in the neighbouring tile
            const h = [...part.map((p) => [p.x, -p.z]), [part[0].x, -part[0].z]];
            const n = normaliseFootprint(h);
            if (n.area < MIN_HOLE_AREA || !n.ring.every(([e, nn]) => pointInShape(e, -nn, sc) && nearest(e, -nn, sc) > 0.2)) { holesIgnored++; continue; }
            open.push(n.ring.map(([e, nn]) => [e, -nn]));
          } catch { holesIgnored++; }
        }
        if (open.length) {
          const joined = bridgeHoles(sc, open);
          if (joined && joined.length <= MAX_RING_POINTS && triangulate(joined)) { ring = joined; opened = open.length; } else holesIgnored += open.length;
        }
        const colour = detail ? tileColour(f.props.colour) : null;
        let y1 = ground + fp.top, rise = 0;
        const height = fp.top;
        const pitch = detail && !floating && !poly.holes.length ? roofPitch(sc, fp.area) : 0;
        if (pitch && height <= ROOF_RULE.maxHeight) {
          rise = pitch;
          y1 = ground + Math.max(ROOF_RULE.minEave, height - rise) + rise;
        }
        const item = {
          id: `map-b-${buildings.length}`, kind: EXTRUSION_KIND, label: 'map_data', position: [r2(cx), 0, r2(cz)],
          ring: ring.map(([x, z]) => [r2(x - cx), r2(z - cz)]),
          y0: r2(floating ? ground + fp.base : ground - SINK), y1: r2(y1),
        };
        if (floating) item.bottom = true;
        if (rise) item.roof = r2(rise);
        if (colour) item.colour = colour;
        const err = checkExtrusion(item);
        if (err) { skip(reasonKey(err)); continue; }
        const key = item.position.join(',') + '|' + item.y1 + '|' + item.ring.length;
        if (seen.has(key)) { skip('duplicate'); continue; }
        seen.add(key); buildings.push(item);
        courtyards += opened; if (colour) coloured++;
        if (detail) houses.push({ item, ring: sc, area: fp.area, floating, pitch, ground,
          noHeight: !floating && f.props.render_height === NO_HEIGHT && !(f.props.render_min_height > 0),
          // where it is in the whole world's tile pixels, so a guess does not change with the box that was loaded
          key: [0, 1].map((k) => Math.round((k ? tile.y : tile.x) * B.extent + clipped.reduce((n, p) => n + p[k], 0) / clipped.length)) });
        else if (rise) roofs++;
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
  // The roof of a covered street: pieces on posts that step down with the ground, at a height that is our guess. The first takes the building's place.
  let roofExtras = 0;
  const streetRoof = (h) => roofPieces(h.ring).forEach((ring, i) => {
    if (i && buildings.length >= MAX_BUILDINGS) { truncated = true; return; }
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]), cx = r2((Math.min(...xs) + Math.max(...xs)) / 2), cz = r2((Math.min(...zs) + Math.max(...zs)) / 2);
    const y0 = Math.max(groundAt(cx, cz), ...ring.map(([x, z]) => groundAt(x, z))) + STREET_ROOF.y0;
    const item = { id: i ? `map-b-${buildings.length}` : h.item.id, kind: EXTRUSION_KIND, label: 'map_data', position: [cx, 0, cz],
      ring: ring.map(([x, z]) => [r2(x - cx), r2(z - cz)]), y0: r2(y0), y1: r2(y0 + STREET_ROOF.thick), bottom: true, guess: true };
    const err = checkExtrusion(item);
    if (err) throw new Error(`internal: ${item.id}: ${err}`);
    if (i) { buildings.push(item); roofExtras++; } else buildings[buildings.indexOf(h.item)] = item;
  });
  let furnished = null;
  if (detail) {
    const ways = roads.map((r) => r.path.map((p) => [r.position[0] + p[0], r.position[2] + p[2]]));
    for (const h of houses) if (isStreetRoof(h, ways)) Object.assign(h, { floating: true, noHeight: false, streetRoof: true });
    furnished = furnish(houses, shopData);
    for (const h of houses) {
      const { item } = h, floors = furnished.floors.get(h);
      if (h.streetRoof) { streetRoof(h); continue; }
      if (floors) {            // our height: the floors the front needs, then a pitched roof on them or a low wall round a flat one
        const walls = floors === 2 && h.area > LARGE_AREA ? 2 * BIG_FLOOR : wallHeight(floors);
        delete item.roof;
        if (h.pitch && walls <= ROOF_RULE.maxHeight) item.roof = r2(h.pitch);
        item.y1 = r2(h.ground + walls + (item.roof ?? PARAPET));
      }
      if (item.roof) { roofs++; if (furnished.acrossFor(h)) item.ridge = 'across'; }
      const err = checkExtrusion(item);
      if (err) throw new Error(`internal: ${item.id}: ${err}`);
    }
  }
  let extra = null;
  if (around) {
    const world = (it, p) => [it.position[0] + p[0], it.position[2] + p[p.length - 1]];
    const pave = pavementRings(roads.map((r) => ({ pts: r.path.map((p) => world(r, p)), width: r.width, roadClass: r.roadClass })),
      { buildings: buildings.map((b) => b.ring.map((p) => world(b, p))), water: waterRings(around) }, blockerIndex);
    const made = makeAreas(around, { box: [-hw, -hh, hw, hh], shape, paved: pave.streets > 0 });
    const trees = makeTrees(around, { terrain, buildings, roads, shape });
    extra = { areas: made.items, trees: trees.items,
      report: { ...made.counts, trees: trees.items.length, pavedStreets: pave.streets, areasLeft: around.left, treesLeft: trees.left, narrowWaterways: around.narrow } };
  }
  const streetList = streets.list().map((s) => ({ ...s, y: r2(groundAt(s.x, s.z)), x: r2(s.x), z: r2(s.z) }));
  // a street's roof is one thing on the map, however many pieces it is drawn in
  const report = { tiles: vectorTiles.length, buildings: buildings.length - roofExtras, roads: roads.length, holesIgnored, ...(detail ? { courtyards, roofs, coloured, shops: furnished.shops, shopBuildings: furnished.shopBuildings, shopsDropped: furnished.shopsDropped, streetRoofs: houses.filter((h) => h.streetRoof).length, guessedHeights: furnished.floors.size } : {}), truncated, skipped: Object.fromEntries([...skipped].sort()) };
  if (!extra) return { buildings, roads, streets: streetList, report };
  return { buildings, roads, streets: streetList, areas: extra.areas, trees: extra.trees, terrain, report: { ...report, surroundings: extra.report } };
}

/* ---------- the whole import ---------- */
// input: { lat, lon, sideMetres, vectorTiles, terrainTiles (or null), terrainProvider ('mapterhorn' | 'aws', needed with terrainTiles), clearOthers }
// Returns { op, report }: op is a "load_map" operation for the editor store; report counts what went in and what was left out.
export function buildMap({ lat, lon, sideMetres, vectorTiles, terrainTiles = null, terrainProvider = 'mapterhorn', clearOthers = false, polygon = null, surroundings = false, detail = false }) {
  const sources = ['osm_ofm'];
  let terrain = null, terrainReport = null;
  if (terrainTiles) {
    const p = TERRAIN_PROVIDERS[terrainProvider];
    if (!p) throw new Error(`unknown terrain provider "${terrainProvider}"`);
    const t = buildTerrain(terrainTiles, { lat, lon, sideMetres });
    terrain = t.item; terrainReport = t.report; sources.push(p.creditSource);
  }
  const f = buildFeatures(vectorTiles, { lat, lon, sideMetres, terrainItem: terrain, polygon, surroundings, detail });
  if (f.terrain) terrain = f.terrain;
  if (!f.buildings.length && !f.roads.length && !f.areas?.length && !terrain) throw new Error('the map data holds no buildings, roads or terrain for this area');
  const credit = creditFor(sources);
  const bad = checkCreditCovers(credit, sources);
  if (bad.length) throw new Error('internal: ' + bad.join('; '));
  const op = { op: 'load_map', sources, credit, buildings: f.buildings, roads: f.roads, clearOthers: !!clearOthers };
  if (terrain) op.terrain = terrain;
  if (f.areas?.length) op.areas = f.areas;
  if (f.trees?.length) op.trees = f.trees;
  return { op, streets: f.streets, report: { ...f.report, terrain: terrainReport, credit, sources } };
}
