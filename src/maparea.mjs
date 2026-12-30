// What lies between the buildings and roads of a loaded map: water, parks, woods, trees and pavements, made from the same vector tiles.
// Pure: no network, no DOM, no dependencies, no Math.random. Coordinates are scene metres (x east, z south). src/mapbuild.mjs calls it.
// Heights are not in the tiles, so two things here are our own choice, not map data: the ground under water is levelled (water lies flat),
// and where the trees stand inside a wood or a park (and how big they are) comes from a fixed seed.
import { groupRings } from './mvt.mjs';
import { groundHeight } from './walkgrid.mjs';
import { rand, inside, blockerIndex } from './groundcover.mjs';
import { drawnDepth } from './water.mjs';
import { AREA_KIND, areaOf, bridgeHoles, triangulate, checkArea, packArea, MAX_AREA_TRIANGLES, MAX_AREA_POINTS } from './mapitems.mjs';

export const SURROUNDING_LAYERS = ['water', 'waterway', 'landcover', 'landuse', 'park'];
export const LIFT = Object.freeze({ grass: 0.03, wood: 0.05, water: 0.07 });   // metres above the ground, so two covers never fight for one spot
export const WATERWAY_WIDTHS = Object.freeze({ river: 8, canal: 6 });          // metres (the tiles give no width); narrower waterways are not drawn
export const MAX_AREA_TOTAL = 80000;          // triangles of all water and green together
export const MAX_RING_CORNERS = 2000;         // corners of one water or green shape, holes included
export const MAX_TREES = 100;
export const TREE_SPACING = Object.freeze({ wood: 8, park: 15 });
export const PAVEMENT_WIDTH = 1.8;
export const PAVEMENT_CLASSES = Object.freeze(['primary', 'secondary', 'tertiary', 'minor']);
export const MAX_PAVEMENT_TRIANGLES = 48000;
const CUTTING_CLASSES = new Set(['motorway', 'trunk', ...PAVEMENT_CLASSES, 'service']);   // a pavement is not laid across these
const GREEN_LANDUSE = { park: 'park', garden: 'park', forest: 'wood', cemetery: 'grass', grass: 'grass', meadow: 'grass', recreation_ground: 'grass', village_green: 'grass', pitch: 'grass' };
const r2 = (n) => { const v = Math.round(n * 100) / 100; return v === 0 ? 0 : v; };

export const newSurroundings = () => ({ water: [], rivers: [], green: [], narrow: 0, dropped: 0 });

// Cuts a convex polygon by the half plane a*x + b*z <= c.
function cut(poly, a, b, c) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], dp = a * p[0] + b * p[1] - c, dq = a * q[0] + b * q[1] - c;
    if (dp <= 0) out.push(p);
    if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) { const t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  }
  return out;
}
const clipRect = (poly, [x0, z0, x1, z1]) => cut(cut(cut(cut(poly, -1, 0, -x0), 1, 0, x1), 0, -1, -z0), 0, 1, z1);
const distToRing = (x, z, ring) => {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) best = Math.min(best, distToSeg(x, z, ring[i], ring[(i + 1) % ring.length]));
  return best;
};
function distToSeg(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz, t = l ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0;
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}

// One polygon shape of the tile (exterior and holes, already in scene metres) as one ring and its triangles, or null.
function shapeOf(exterior, holes) {
  const thin = (r) => r.filter((p, i) => Math.hypot(p[0] - r[(i + r.length - 1) % r.length][0], p[1] - r[(i + r.length - 1) % r.length][1]) > 0.05);
  const outer = thin(exterior), inner = holes.map(thin).filter((h) => h.length >= 3 && Math.abs(areaOf(h)) > 1);
  if (outer.length < 3 || outer.length + inner.reduce((n, h) => n + h.length + 2, 0) > MAX_RING_CORNERS) return null;
  const joined = inner.length ? bridgeHoles(outer, inner) : outer;
  const ring = joined ?? outer;
  const tris = triangulate(ring);
  return tris ? { ring, tris: tris.map((t) => t.map((i) => ring[i])) } : null;
}

// Gathers the water and green of one decoded tile. toScene(extent, [px, py]) -> [x, z]; tileRect: the tile's own square in scene metres,
// already cut to the box; runs(line) -> the parts of a line (scene points) inside that square.
export function collectTile(out, layers, { toScene, tileRect, runs }) {
  if (!(tileRect[2] > tileRect[0] && tileRect[3] > tileRect[1])) return;
  const touches = (ring) => clipRect([[Math.min(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1]))], [Math.max(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1]))],
    [Math.max(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[1]))], [Math.min(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[1]))]], tileRect).length > 2;
  const polygons = (name, pick) => {
    const L = layers[name];
    for (const f of L?.features ?? []) {
      if (f.type !== 'polygon' || f.props.brunnel === 'tunnel') continue;
      const cover = pick(f.props);
      if (!cover) continue;
      for (const poly of groupRings(f.geometry).polygons) {
        const exterior = poly.exterior.map((p) => toScene(L.extent, p));
        if (!touches(exterior)) continue;
        const shape = shapeOf(exterior, poly.holes.map((h) => h.map((p) => toScene(L.extent, p))));
        if (!shape) { out.dropped++; continue; }
        (cover === 'river' || cover === 'still' ? out.water : out.green).push({ ...shape, cover, rect: tileRect });
      }
    }
  };
  polygons('water', (p) => (p.class === 'river' ? 'river' : 'still'));
  polygons('landcover', (p) => (p.class === 'wood' ? 'wood' : p.class === 'grass' ? (p.subclass === 'park' || p.subclass === 'garden' ? 'park' : 'grass') : null));
  polygons('landuse', (p) => (Object.hasOwn(GREEN_LANDUSE, p.class) ? GREEN_LANDUSE[p.class] : null));
  polygons('park', () => 'park');
  const W = layers.waterway;
  for (const f of W?.features ?? []) {
    if (f.type !== 'line' || f.props.brunnel === 'tunnel') continue;
    for (const line of f.geometry) for (const run of runs(line.map((p) => toScene(W.extent, p)))) {
      if (Object.hasOwn(WATERWAY_WIDTHS, f.props.class)) out.rivers.push({ line: run, width: WATERWAY_WIDTHS[f.props.class], rect: tileRect });
      else out.narrow++;
    }
  }
}

// ---- laying a triangle on the ground ----
// The pieces of one [x, z] triangle, cut along the ground's own triangles (and every `step` metres), so each piece lies flat on the ground.
// Calls back with (polygon, cellI, cellJ) for every piece.
function pieces(tri, rect, grid, step, take) {
  const whole = clipRect(tri, rect);
  if (whole.length < 3) return;
  const { ox, oz, cell, n } = grid, sub = Math.max(1, Math.ceil(cell / step)), small = cell / sub;
  const xs = whole.map((p) => p[0]), zs = whole.map((p) => p[1]);
  const i0 = Math.max(0, Math.floor((Math.min(...xs) - ox) / small)), i1 = Math.min(n * sub, Math.ceil((Math.max(...xs) - ox) / small));
  const j0 = Math.max(0, Math.floor((Math.min(...zs) - oz) / small)), j1 = Math.min(n * sub, Math.ceil((Math.max(...zs) - oz) / small));
  for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
    const square = clipRect(whole, [ox + i * small, oz + j * small, ox + (i + 1) * small, oz + (j + 1) * small]);
    if (square.length < 3) continue;
    const ci = Math.floor(i / sub), cj = Math.floor(j / sub), along = ox + ci * cell + oz + cj * cell + cell;   // the ground's diagonal: x + z = along
    for (const side of [1, -1]) {
      const part = cut(square, side, side, side * along);
      if (part.length >= 3 && Math.abs(areaOf(part)) > 0.02) take(part, ci, cj);
    }
  }
}
const gridFor = (terrain, rect) => (terrain
  ? { ox: terrain.position[0], oz: terrain.position[2], cell: terrain.cell, n: terrain.size - 1 }
  : { ox: rect[0], oz: rect[1], cell: 10, n: Math.ceil(Math.max(rect[2] - rect[0], rect[3] - rect[1]) / 10) });
const heightOn = (terrain) => (terrain ? (x, z) => terrain.position[1] + groundHeight(terrain, x - terrain.position[0], z - terrain.position[2]) : () => 0);
const waterStep = (water) => Math.max(8, Math.sqrt(water.reduce((n, w) => n + Math.abs(areaOf(w.ring)), 0)) / 70);

// A river line as quads (two triangles each) with the ground height they are levelled to: downhill only, never up.
function riverParts(river, ground) {
  const pts = [river.line[0]];
  for (let i = 1; i < river.line.length; i++) {
    const a = river.line[i - 1], b = river.line[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(d / 6));
    if (d < 0.05) continue;
    for (let s = 1; s <= k; s++) pts.push([a[0] + ((b[0] - a[0]) * s) / k, a[1] + ((b[1] - a[1]) * s) / k]);
  }
  if (pts.length < 2) return [];
  if (ground(...pts[0]) < ground(...pts[pts.length - 1])) pts.reverse();
  let low = Infinity;
  const level = pts.map((p) => (low = Math.min(low, ground(...p))));
  const half = river.width / 2;
  const sides = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l;
    return [[p[0] + nx * half, p[1] + nz * half], [p[0] - nx * half, p[1] - nz * half]];
  });
  return pts.slice(1).map((_, i) => {
    const [a, b] = sides[i], [d, c] = sides[i + 1], quad = [a, b, c, d];
    return { tris: [[a, b, c], [a, c, d]], ring: quad, level: level[i + 1], rect: river.rect, cover: 'river', line: [pts[i], pts[i + 1]], half };
  });
}

// Levels the ground under the water. Returns the new height grid (the given one is left as it is) and the river pieces to draw.
// A lake, pond or pool gets one level (the lowest ground it touches); a river follows the lowest ground along it.
export function levelWater(sur, terrain) {
  const ground = heightOn(terrain);
  // a river line that runs inside a water shape is already drawn by it
  const inWater = (p) => sur.water.some((w) => inside({ poly: w.ring }, p[0], p[1]));
  const rivers = sur.rivers.flatMap((r) => riverParts(r, ground)).filter((q) => !inWater([(q.line[0][0] + q.line[1][0]) / 2, (q.line[0][1] + q.line[1][1]) / 2]));
  if (!terrain) return { terrain, rivers };
  const { size, position: [, oy] } = terrain, heights = terrain.heights.slice(), target = new Map(), step = waterStep(sur.water);
  const touched = (w) => {
    const corners = new Set();
    for (const tri of w.tris) pieces(tri, w.rect, gridFor(terrain, w.rect), step, (_, i, j) => { for (const k of [j * size + i, j * size + i + 1, (j + 1) * size + i, (j + 1) * size + i + 1]) corners.add(k); });
    return [...corners];
  };
  const lower = (corners, level) => { for (const k of corners) target.set(k, Math.min(target.get(k) ?? Infinity, level)); };
  const lowest = (corners) => corners.reduce((n, k) => Math.min(n, target.get(k) ?? terrain.heights[k] + oy), Infinity);
  for (const q of rivers) lower(touched(q), q.level);
  const lakes = sur.water.map((w) => ({ w, corners: touched(w) }));
  for (const l of lakes) if (l.w.cover === 'river') for (const k of l.corners) {   // a wide river: each point to the lowest ground near it
    const i = k % size, j = (k - i) / size;
    let low = Infinity;
    for (let b = Math.max(0, j - 2); b <= Math.min(size - 1, j + 2); b++) for (let a = Math.max(0, i - 2); a <= Math.min(size - 1, i + 2); a++) low = Math.min(low, terrain.heights[b * size + a] + oy);
    lower([k], low);
  }
  // still water is flat; two shapes of one lake (a tile seam) share corners, so go round until they agree
  for (let round = 0; round < 3; round++) for (const l of lakes) if (l.w.cover === 'still' && l.corners.length) lower(l.corners, lowest(l.corners));
  let changed = 0;
  for (const [k, level] of target) { const h = Math.round((level - oy) * 1000) / 1000; if (h < heights[k]) { heights[k] = h; changed++; } }
  return { terrain: changed ? { ...terrain, heights } : terrain, rivers };
}

// ---- the area items ----
// an item is gathered as lists of numbers and saved as text (packArea, src/mapitems.mjs)
function keep(items, item) {
  if (!item?.triangles.length) return;
  const saved = { ...item, ...packArea(item) };
  if (!checkArea(saved)) items.push(saved);
}
// shapes: [{ tris, rect, rings? }] of one cover. Returns { items, triangles, left } (left = shapes that did not fit under the cap).
function areaItems(cover, shapes, { terrain, shape, step, budget, startId, under = [] }) {
  const ground = heightOn(terrain), lift = LIFT[cover], items = [];
  let item = null, index = null, triangles = 0, left = 0, done = 0;
  const flush = () => { keep(items, item); item = null; };
  const open = () => { flush(); index = new Map(); item = { id: `map-a-${startId + items.length}`, kind: AREA_KIND, cover, label: 'map_data', position: [0, 0, 0], points: [], triangles: [], ...(cover === 'water' ? { edge: [], rings: [] } : {}) }; };
  for (const s of shapes) {
    const made = [];
    for (const tri of s.tris) pieces(tri, s.rect, gridFor(terrain, s.rect), step, (part) => {
      const cx = part.reduce((n, p) => n + p[0], 0) / part.length, cz = part.reduce((n, p) => n + p[1], 0) / part.length;
      // no lawn or wood floor under water: two surfaces a few centimetres apart flicker when seen from far off
      const wet = under.some((w) => inside({ poly: w }, cx, cz) && part.every((p) => inside({ poly: w }, p[0] + (cx - p[0]) * 0.02, p[1] + (cz - p[1]) * 0.02)));
      if (!wet && (!shape || inside({ poly: shape }, cx, cz))) made.push(part);
    });
    if (!made.length) continue;
    const need = made.reduce((n, p) => n + p.length - 2, 0);
    if (triangles + need > budget) { left++; continue; }
    if (!item) open();
    const reach = cover === 'water' ? Math.min(6, Math.sqrt(Math.abs(areaOf(s.ring))) * 0.25) : 0;
    const corner = (p) => {
      const x = r2(p[0]), z = r2(p[1]), key = `${x},${z}`;
      let k = index.get(key);
      if (k === undefined) {
        k = item.points.push([x, r2(ground(p[0], p[1]) + lift), z]) - 1; index.set(key, k);
        if (cover === 'water') { const d = distToRing(x, z, s.ring); item.edge.push([r2(d), r2(drawnDepth(d, reach, 1.2))]); }
      }
      return k;
    };
    for (const part of made) {
      // a large lake or wood goes on into a next item when this one is full
      if (item.triangles.length / 3 + part.length - 2 > MAX_AREA_TRIANGLES || item.points.length + part.length > MAX_AREA_POINTS) { open(); if (cover === 'water') item.rings = []; }
      const ids = part.map(corner);
      for (let i = 1; i + 1 < ids.length; i++) {
        let [a, b, c] = [ids[0], ids[i], ids[i + 1]];
        if (a === b || b === c || a === c) continue;
        const A = item.points[a], B = item.points[b], C = item.points[c], up = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
        if (!up) continue;
        item.triangles.push(a, ...(up > 0 ? [b, c] : [c, b])); triangles++;
      }
    }
    done++;
    if (cover === 'water') item.rings.push(s.ring.map(([x, z]) => [r2(x), r2(z)]));
  }
  flush();
  return { items, triangles, left, done };
}
export function makeAreas(sur, rivers, { terrain, shape = null }) {
  const items = [], counts = { water: 0, grass: 0, wood: 0 };
  let used = 0, left = 0;
  const water = [...sur.water, ...rivers];
  const groups = [['water', water, waterStep(sur.water)], ['wood', sur.green.filter((g) => g.cover === 'wood'), 1000], ['grass', sur.green.filter((g) => g.cover !== 'wood'), 1000]];
  for (const [cover, shapes, step] of groups) {
    const made = areaItems(cover, shapes, { terrain, shape, step, budget: MAX_AREA_TOTAL - used, startId: items.length, under: cover === 'water' ? [] : water.map((w) => w.ring) });
    items.push(...made.items); used += made.triangles; left += made.left;
    // a river counts once, however many pieces it was drawn in
    counts[cover] = cover === 'water' ? Math.min(made.done, sur.water.length + (rivers.length ? 1 : 0)) : made.done;
  }
  return { items, counts, triangles: used, left };
}

// ---- pavements ----
// roads: the ribbon items just made. A strip on each side of a street, a little above the road; a piece is left out where it would lie on
// another street (a junction mouth), on a building or on water.
export function makePavements(roads, { terrain, buildings, water, half: [hw, hh], startId = 0 }) {
  const ground = heightOn(terrain), cutting = roads.filter((r) => CUTTING_CLASSES.has(r.roadClass));
  const lines = cutting.map((r) => ({ e: r.width / 2 - 0.1, pts: r.path.map((p) => [r.position[0] + p[0], r.position[2] + p[2]]) }));
  const blockers = [
    ...lines.flatMap((l) => l.pts.slice(1).map((b, i) => ({ line: [l.pts[i][0], l.pts[i][1], b[0], b[1], l.e] }))),
    ...buildings.map((b) => ({ poly: b.ring.map(([x, z]) => [b.position[0] + x, b.position[2] + z]) })),
    ...water.map((w) => ({ poly: w.ring })),
  ];
  const blocked = blockerIndex(blockers, [-hw - 20, -hh - 20, hw + 20, hh + 20]);
  const items = [];
  let item = null, index = null, triangles = 0, streets = 0, left = 0;
  const flush = () => { keep(items, item); item = null; };
  for (const road of roads) {
    if (!PAVEMENT_CLASSES.includes(road.roadClass)) continue;
    const pts = [], half = road.width / 2;
    for (let i = 1; i < road.path.length; i++) {
      const a = road.path[i - 1], b = road.path[i], d = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.max(1, Math.ceil(d / 2));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) pts.push([0, 1, 2].map((c) => (c === 1 ? 0 : road.position[c]) + a[c] + ((b[c] - a[c]) * k) / n));
    }
    if (triangles >= MAX_PAVEMENT_TRIANGLES) { left++; continue; }
    let laid = false;
    for (const side of [-1, 1]) {
      const edge = pts.map((p, i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
        const nx = (-(b[2] - a[2]) / l) * side, nz = ((b[0] - a[0]) / l) * side;
        return [half, half + PAVEMENT_WIDTH].map((w) => {
          const x = p[0] + nx * w, z = p[2] + nz * w;
          return [x, Math.max(p[1], ground(x, z) + p[1] - ground(p[0], p[2])) + 0.07, z];
        });
      });
      for (let i = 1; i < edge.length; i++) {
        const quad = [edge[i - 1][0], edge[i - 1][1], edge[i][1], edge[i][0]];
        const mid = [0, 2].map((c) => quad.reduce((n, p) => n + p[c], 0) / 4);
        if ([...quad.map((p) => [p[0], p[2]]), mid].some(([x, z]) => blocked(x, z) || Math.abs(x) > hw || Math.abs(z) > hh)) continue;
        if (!item || item.triangles.length / 3 + 2 > MAX_AREA_TRIANGLES || item.points.length + 4 > MAX_AREA_POINTS) {
          flush(); index = new Map();
          item = { id: `map-a-${startId + items.length}`, kind: AREA_KIND, cover: 'pavement', label: 'map_data', position: [0, 0, 0], points: [], triangles: [] };
        }
        const ids = quad.map((p) => {
          const at = p.map(r2), key = at.join();
          let k = index.get(key);
          if (k === undefined) { k = item.points.push(at) - 1; index.set(key, k); }
          return k;
        });
        for (let [a, b, c] of [[ids[0], ids[1], ids[2]], [ids[0], ids[2], ids[3]]]) {
          const A = item.points[a], B = item.points[b], C = item.points[c], up = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
          if (!up) continue;
          item.triangles.push(a, ...(up > 0 ? [b, c] : [c, b])); triangles++;
        }
        laid = true;
      }
    }
    if (laid) streets++;
  }
  flush();
  return { items, streets, triangles, left };
}

// ---- trees ----
// Trees in woods (close together) and parks (far apart): a jittered grid with a fixed seed, never on a road, pavement, water or building,
// and at most MAX_TREES, thinned evenly. They are the ordinary tree kind, so they can be moved and removed like any other.
export function makeTrees(sur, { terrain, buildings, roads, rivers, shape = null }) {
  const ground = heightOn(terrain), spots = [], seen = [];
  const water = [...sur.water, ...rivers].map((w) => w.ring);
  const blockers = [
    ...roads.flatMap((r) => r.path.slice(1).map((b, i) => ({ line: [r.position[0] + r.path[i][0], r.position[2] + r.path[i][2], r.position[0] + b[0], r.position[2] + b[2],
      r.width / 2 + (PAVEMENT_CLASSES.includes(r.roadClass) ? PAVEMENT_WIDTH + 1.6 : 1.8)] }))),
    ...[...buildings.map((b) => ({ ring: b.ring.map(([x, z]) => [b.position[0] + x, b.position[2] + z]), room: 2.6 })), ...water.map((ring) => ({ ring, room: 2 }))]
      .flatMap(({ ring, room }) => [{ poly: ring }, ...ring.map((p, i) => ({ line: [p[0], p[1], ...ring[(i + 1) % ring.length], room] }))]),
  ];
  // woods first, so that where a wood lies inside a park it is as thick as a wood
  for (const kind of ['wood', 'park']) {
    const s = TREE_SPACING[kind], shapes = sur.green.filter((g) => g.cover === kind);
    for (const g of shapes) {
      const [x0, z0, x1, z1] = g.rect, blocked = blockerIndex(blockers, g.rect), ring = { poly: g.ring };
      for (let j = Math.floor(z0 / s); j <= Math.floor(z1 / s); j++) for (let i = Math.floor(x0 / s); i <= Math.floor(x1 / s); i++) {
        const salt = kind === 'wood' ? 11 : 23, x = (i + 0.15 + 0.7 * rand(i, j, salt)) * s, z = (j + 0.15 + 0.7 * rand(i, j, salt + 1)) * s;
        if (x < x0 || x >= x1 || z < z0 || z >= z1 || !inside(ring, x, z) || (shape && !inside({ poly: shape }, x, z)) || blocked(x, z)) continue;
        if (kind === 'park' && seen.some((w) => inside({ poly: w }, x, z))) continue;
        spots.push([x, z, i, j, salt]);
      }
    }
    seen.push(...shapes.map((g) => g.ring));
  }
  const unique = [...new Map(spots.map((p) => [`${p[2]},${p[3]},${p[4]}`, p])).values()];
  const keep = Math.min(unique.length, MAX_TREES);
  const items = Array.from({ length: keep }, (_, q) => {
    const [x, z, i, j, salt] = unique[Math.floor((q * unique.length) / keep)];
    const height = 5 + Math.floor(rand(i, j, salt + 2) * 4), crownRadius = 1.6 + 0.4 * Math.floor(rand(i, j, salt + 3) * 3);
    return { id: `map-t-${q}`, kind: 'tree', label: 'map_data', position: [r2(x), r2(ground(x, z) - 0.1), r2(z)], params: { height, crownRadius: r2(crownRadius), conifer: 0 } };
  });
  return { items, left: unique.length - keep };
}
