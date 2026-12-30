// What lies between the buildings and roads of a loaded map: water, parks, woods, trees and pavements, made from the same vector tiles.
// Pure: no network, no DOM, no Math.random. Coordinates are scene metres (x east, z south). src/mapbuild.mjs calls it.
// What is kept of water and green is their outlines, joined where two tiles meet; src/areamesh.mjs draws them on the ground.
// Heights are not in the tiles, so two things here are our own choice, not map data: the ground under water is levelled (water lies flat),
// and where the trees stand inside a wood or a park (and how big they are) comes from a fixed seed.
import { groupRings } from './mvt.mjs';
import { rand, blockerIndex } from './groundcover.mjs';
import { AREA_KIND, checkArea } from './mapitems.mjs';
import { UNIT, PAVEMENT_WIDTH, PAVEMENT_CLASSES, encodeRing, ringArea, clipRect, distToSeg, insideRings, stripRing, thinLine, drape, gridFor, heightOn, pavementRings } from './areamesh.mjs';

export { PAVEMENT_WIDTH, PAVEMENT_CLASSES };
export const SURROUNDING_LAYERS = ['water', 'waterway', 'landcover', 'landuse', 'park'];
export const WATERWAY_WIDTHS = Object.freeze({ river: 8, canal: 6 });          // metres (the tiles give no width); narrower waterways are not drawn
export const MAX_OUTLINE_CHARS = 280000;      // all saved outlines of one load together; past it the smallest are left out
export const MIN_AREA = Object.freeze({ river: 10, still: 10, wood: 40, park: 40, grass: 40, hole: 20 });   // square metres; smaller pieces are dropped
export const MAX_TREES = 100;
export const TREE_SPACING = Object.freeze({ wood: 8, park: 15 });
const THIN = 0.7;                             // metres: a corner this close to the straight line past it is dropped
const GREEN_LANDUSE = { park: 'park', garden: 'park', forest: 'wood', cemetery: 'grass', grass: 'grass', meadow: 'grass', recreation_ground: 'grass', village_green: 'grass', pitch: 'grass' };
const KINDS = ['river', 'still', 'wood', 'park', 'grass'];
const r2 = (n) => { const v = Math.round(n * 100) / 100; return v === 0 ? 0 : v; };

export const newSurroundings = () => ({ pieces: Object.fromEntries(KINDS.map((k) => [k, []])), rivers: [], seamX: new Set(), seamZ: new Set(), narrow: 0 });

// Gathers the water and green of one decoded tile. toScene(extent, [px, py]) -> [x, z]; tileRect: the tile's own square in scene metres,
// already cut to the box; runs(line) -> the parts of a line (scene points) inside that square. Every ring is cut to the square and kept in
// whole units, outer rings counter-clockwise and holes clockwise.
export function collectTile(out, layers, { toScene, tileRect, runs }) {
  if (!(tileRect[2] > tileRect[0] && tileRect[3] > tileRect[1])) return;
  const u = (v) => Math.round(v / UNIT);
  for (const x of [tileRect[0], tileRect[2]]) out.seamX.add(u(x));
  for (const z of [tileRect[1], tileRect[3]]) out.seamZ.add(u(z));
  const polygons = (name, pick) => {
    const L = layers[name];
    for (const f of L?.features ?? []) {
      if (f.type !== 'polygon' || f.props.brunnel === 'tunnel') continue;
      const kind = pick(f.props);
      if (!kind) continue;
      for (const poly of groupRings(f.geometry).polygons) {
        [poly.exterior, ...poly.holes].forEach((ring, n) => {
          const clipped = clipRect(ring.map((p) => toScene(L.extent, p)), tileRect).map(([x, z]) => [u(x), u(z)]);
          const corners = clipped.filter((p, i) => { const q = clipped[(i + clipped.length - 1) % clipped.length]; return p[0] !== q[0] || p[1] !== q[1]; });
          if (corners.length < 3 || !ringArea(corners)) return;
          if ((ringArea(corners) > 0) !== (n === 0)) corners.reverse();
          out.pieces[kind].push(corners);
        });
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
      if (Object.hasOwn(WATERWAY_WIDTHS, f.props.class)) out.rivers.push({ line: run, width: WATERWAY_WIDTHS[f.props.class] });
      else out.narrow++;
    }
  }
}

// ---- joining the pieces of different tiles ----
// The rings' edges, less the ones two tiles share along a seam, put together again into rings. Along a seam line the edges are summed by
// direction, stretch by stretch, so what one piece gives and the other takes away cancels, and the whole still closes.
function joinRings(rings, seamX, seamZ) {
  const edges = [], lines = new Map();
  for (const r of rings) r.forEach((a, i) => {
    const b = r[(i + 1) % r.length];
    const axis = a[0] === b[0] && seamX.has(a[0]) ? 0 : a[1] === b[1] && seamZ.has(a[1]) ? 1 : -1;
    if (axis < 0) { edges.push([a, b]); return; }
    const key = `${axis}:${a[axis]}`;
    if (!lines.has(key)) lines.set(key, { axis, at: a[axis], list: [] });
    lines.get(key).list.push([a[1 - axis], b[1 - axis]]);
  });
  for (const { axis, at, list } of lines.values()) {
    const cuts = [...new Set(list.flat())].sort((p, q) => p - q), point = (v) => (axis === 0 ? [at, v] : [v, at]);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const lo = cuts[i], hi = cuts[i + 1];
      let net = 0;
      for (const [s, e] of list) if (Math.min(s, e) <= lo && Math.max(s, e) >= hi) net += e > s ? 1 : -1;
      for (let k = 0; k < Math.abs(net); k++) edges.push(net > 0 ? [point(lo), point(hi)] : [point(hi), point(lo)]);
    }
  }
  const from = new Map();
  edges.forEach((e, i) => { const k = e[0].join(); if (!from.has(k)) from.set(k, []); from.get(k).push(i); });
  const used = new Array(edges.length).fill(false), out = [];
  for (let start = 0; start < edges.length; start++) {
    if (used[start]) continue;
    const ring = [];
    for (let i = start; i !== undefined && !used[i]; i = from.get(edges[i][1].join())?.find((k) => !used[k])) { used[i] = true; ring.push(edges[i][0]); }
    if (ring.length >= 3) out.push(ring);
  }
  return out;
}
// thins a closed ring: it is split at its first corner and the one farthest from it
function thinRing(ring, far) {
  let at = 0, worst = 0;
  ring.forEach((p, i) => { const d = Math.hypot(p[0] - ring[0][0], p[1] - ring[0][1]); if (d > worst) { worst = d; at = i; } });
  const out = [...thinLine(ring.slice(0, at + 1), far).slice(0, -1), ...thinLine([...ring.slice(at), ring[0]], far).slice(0, -1)];
  return out.length >= 3 ? out : ring;
}
const boundsOf = (r) => [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))];
const near = (a, b, far) => a[0] <= b[2] + far && b[0] <= a[2] + far && a[1] <= b[3] + far && b[1] <= a[3] + far;
// do two rings (or lines, closed: false) overlap or come within `far` metres of each other
function touching(a, b, far) {
  if (!near(a.box, b.box, far)) return false;
  const reaches = (p, q) => p.pts.some(([x, z]) => (q.closed && insideRings([q.pts], x, z)) || q.pts.some((c, i) => (q.closed || i + 1 < q.pts.length) && distToSeg(x, z, c, q.pts[(i + 1) % q.pts.length]) <= far));
  return reaches(a, b) || reaches(b, a);
}
// how many separate lakes, parks or woods the shapes make (pieces that touch are one)
export function countApart(shapes, far = 1) {
  const group = shapes.map((_, i) => i), top = (i) => { while (group[i] !== i) i = group[i] = group[group[i]]; return i; };
  for (let i = 0; i < shapes.length; i++) for (let j = i + 1; j < shapes.length; j++) if (top(i) !== top(j) && touching(shapes[i], shapes[j], far)) group[top(j)] = top(i);
  return new Set(shapes.map((_, i) => top(i))).size;
}
const asShape = (pts, closed = true) => ({ pts, box: boundsOf(pts), closed });

// The joined outlines of everything gathered, the smallest left out when there is too much to keep.
// -> { polygons: [{ kind, rings (metres: outer, then holes), texts, area }], lines: [{ pts, width, text }], left, narrow }
export function outlines(sur, { shape = null } = {}) {
  const polygons = [], lines = [];
  for (const kind of KINDS) {
    const all = joinRings(sur.pieces[kind], sur.seamX, sur.seamZ).map((r) => thinRing(r, THIN / UNIT).map(([x, z]) => [x * UNIT, z * UNIT])).map((pts) => ({ pts, area: ringArea(pts) }));
    const outers = all.filter((r) => r.area >= MIN_AREA[kind]).sort((a, b) => a.area - b.area).map((r) => ({ kind, area: r.area, rings: [r.pts], box: boundsOf(r.pts) }));
    for (const hole of all.filter((r) => -r.area >= MIN_AREA.hole)) {
      const [x, z] = hole.pts[0];
      const home = outers.find((o) => o.box[0] <= x && x <= o.box[2] && o.box[1] <= z && z <= o.box[3] && hole.pts.some(([px, pz]) => insideRings([o.rings[0]], px, pz)));
      if (home) home.rings.push(hole.pts);   // the smallest outer ring round it
    }
    for (const o of outers) {
      if (shape && !o.rings[0].some(([x, z]) => insideRings([shape], x, z)) && !shape.some(([x, z]) => insideRings([o.rings[0]], x, z))) continue;
      polygons.push({ ...o, texts: o.rings.map((r) => encodeRing(r.map(([x, z]) => [Math.round(x / UNIT), Math.round(z / UNIT)]))) });
    }
  }
  // river lines: the runs of neighbouring tiles that meet end to end become one
  const runs = sur.rivers.map((r) => ({ width: r.width, pts: r.line.slice() }));
  const meets = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.5;
  for (let i = 0; i < runs.length; i++) for (let j = 0; j < runs.length; j++) {
    const a = runs[i], b = runs[j];
    if (i !== j && a && b && a.width === b.width && meets(a.pts[a.pts.length - 1], b.pts[0])) { a.pts.push(...b.pts.slice(1)); runs[j] = null; j = -1; }
  }
  for (const r of runs) {
    if (!r) continue;
    const units = thinLine(r.pts, THIN).map(([x, z]) => [Math.round(x / UNIT), Math.round(z / UNIT)]).filter((p, i, l) => !i || p[0] !== l[i - 1][0] || p[1] !== l[i - 1][1]);
    if (units.length < 2) continue;
    const pts = units.map(([x, z]) => [x * UNIT, z * UNIT]);
    lines.push({ width: r.width, pts, text: encodeRing(units), area: r.width * pts.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0) });
  }
  // the cap: the largest are kept
  let chars = 0, left = 0;
  const kept = new Set();
  for (const s of [...polygons, ...lines].sort((a, b) => b.area - a.area)) {
    const size = (s.texts ?? [s.text]).reduce((n, t) => n + t.length + 12, 0);
    if (chars + size > MAX_OUTLINE_CHARS) left++; else { chars += size; kept.add(s); }
  }
  return { polygons: polygons.filter((p) => kept.has(p)), lines: lines.filter((l) => kept.has(l)), left, narrow: sur.narrow };
}
const WATER = new Set(['river', 'still']);
export const waterRings = (o) => [...o.polygons.filter((p) => WATER.has(p.kind)).flatMap((p) => p.rings), ...o.lines.map((l) => stripRing(l.pts, l.width / 2))];

// A river line cut into short pieces with the ground height each is levelled to: downhill only, never up.
function riverParts(river, ground) {
  const pts = [river.pts[0]];
  for (let i = 1; i < river.pts.length; i++) {
    const a = river.pts[i - 1], b = river.pts[i], k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 6));
    for (let n = 1; n <= k; n++) pts.push([a[0] + ((b[0] - a[0]) * n) / k, a[1] + ((b[1] - a[1]) * n) / k]);
  }
  if (ground(...pts[0]) < ground(...pts[pts.length - 1])) pts.reverse();
  let low = Infinity;
  const level = pts.map((p) => (low = Math.min(low, ground(...p))));
  return pts.slice(1).map((p, i) => ({ ring: stripRing([pts[i], p], river.width / 2), level: level[i + 1] }));
}

// Levels the ground under the water. Returns the new height grid; the given one is left as it is.
// A lake, pond or pool gets one level (the lowest ground it touches); a river follows the lowest ground along it.
export function levelWater(o, terrain) {
  if (!terrain) return terrain;
  const ground = heightOn(terrain), { size, position: [, oy] } = terrain, heights = terrain.heights.slice(), target = new Map();
  const touched = (rings) => {
    const corners = new Set();
    drape({ add: rings }, gridFor(terrain), (_, i, j) => { for (const k of [j * size + i, j * size + i + 1, (j + 1) * size + i, (j + 1) * size + i + 1]) corners.add(k); });
    return [...corners];
  };
  const lower = (corners, level) => { for (const k of corners) target.set(k, Math.min(target.get(k) ?? Infinity, level)); };
  const lowest = (corners) => corners.reduce((n, k) => Math.min(n, target.get(k) ?? terrain.heights[k] + oy), Infinity);
  for (const l of o.lines) for (const q of riverParts(l, ground)) lower(touched([q.ring]), q.level);
  for (const w of o.polygons.filter((p) => p.kind === 'river')) for (const k of touched(w.rings)) {   // a wide river: each point to the lowest ground near it
    const i = k % size, j = (k - i) / size;
    let low = Infinity;
    for (let b = Math.max(0, j - 2); b <= Math.min(size - 1, j + 2); b++) for (let a = Math.max(0, i - 2); a <= Math.min(size - 1, i + 2); a++) low = Math.min(low, terrain.heights[b * size + a] + oy);
    lower([k], low);
  }
  // still water is flat; two lakes that share a ground point agree after going round
  const lakes = o.polygons.filter((p) => p.kind === 'still').map((p) => touched(p.rings));
  for (let round = 0; round < 3; round++) for (const corners of lakes) if (corners.length) lower(corners, lowest(corners));
  let changed = 0;
  for (const [k, level] of target) { const h = Math.round((level - oy) * 1000) / 1000; if (h < heights[k]) { heights[k] = h; changed++; } }
  return changed ? { ...terrain, heights } : terrain;
}

// ---- the area items ----
// One item per cover: water, wood, grass (parks are drawn as grass) and, when the streets give any, a pavement item that saves no outline.
// Returns { items, counts: { water, grass, wood } } (counts are separate lakes, parks and woods, not pieces).
export function makeAreas(o, { box, shape = null, paved = false }) {
  const items = [], counts = { water: 0, grass: 0, wood: 0 };
  const add = (cover, more) => {
    const item = { id: `map-a-${items.length}`, kind: AREA_KIND, cover, label: 'map_data', position: [0, 0, 0], ...more };
    const error = checkArea(item);
    if (error) throw new Error(`the ${cover} of this area could not be kept: ${error}`);   // never dropped without a word
    items.push(item);
  };
  const within = shape ? { within: encodeRing(shape.map(([x, z]) => [Math.round(x / UNIT), Math.round(z / UNIT)])) } : {};
  for (const [cover, kinds] of [['water', ['river', 'still']], ['wood', ['wood']], ['grass', ['park', 'grass']]]) {
    const polys = o.polygons.filter((p) => kinds.includes(p.kind)), lines = cover === 'water' ? o.lines : [];
    if (!polys.length && !lines.length) continue;
    counts[cover] = countApart([...polys.map((p) => asShape(p.rings[0])), ...lines.map((l) => asShape(l.pts, false))], 1.5);
    add(cover, { ...(polys.length ? { shapes: polys.flatMap((p) => p.texts) } : {}), ...(lines.length ? { lines: lines.map((l) => l.text), widths: lines.map((l) => l.width) } : {}),
      ...(cover === 'water' ? { frame: box.map(r2) } : {}), ...within });
  }
  if (paved) add('pavement', {});
  return { items, counts };
}

// ---- trees ----
// Trees in woods (close together) and parks (far apart): a jittered grid with a fixed seed, never on a road, pavement, water or building,
// and at most MAX_TREES, thinned evenly. They are the ordinary tree kind, so they can be moved and removed like any other.
export function makeTrees(o, { terrain, buildings, roads, shape = null }) {
  const ground = heightOn(terrain), spots = [], seen = [];
  const water = waterRings(o);
  const blockers = [
    ...roads.flatMap((r) => r.path.slice(1).map((b, i) => ({ line: [r.position[0] + r.path[i][0], r.position[2] + r.path[i][2], r.position[0] + b[0], r.position[2] + b[2],
      r.width / 2 + (PAVEMENT_CLASSES.includes(r.roadClass) ? PAVEMENT_WIDTH + 1.6 : 1.8)] }))),
    ...[...buildings.map((b) => ({ ring: b.ring.map(([x, z]) => [b.position[0] + x, b.position[2] + z]), room: 2.6 })), ...water.map((ring) => ({ ring, room: 2 }))]
      .flatMap(({ ring, room }) => [{ poly: ring }, ...ring.map((p, i) => ({ line: [p[0], p[1], ...ring[(i + 1) % ring.length], room] }))]),
  ];
  // woods first, so that where a wood lies inside a park it is as thick as a wood
  for (const kind of ['wood', 'park']) {
    const s = TREE_SPACING[kind], shapes = o.polygons.filter((g) => g.kind === kind);
    for (const g of shapes) {
      const [x0, z0, x1, z1] = g.box, blocked = blockerIndex(blockers, g.box);
      for (let j = Math.floor(z0 / s); j <= Math.floor(z1 / s); j++) for (let i = Math.floor(x0 / s); i <= Math.floor(x1 / s); i++) {
        const salt = kind === 'wood' ? 11 : 23, x = (i + 0.15 + 0.7 * rand(i, j, salt)) * s, z = (j + 0.15 + 0.7 * rand(i, j, salt + 1)) * s;
        if (x < x0 || x >= x1 || z < z0 || z >= z1 || !insideRings(g.rings, x, z) || (shape && !insideRings([shape], x, z)) || blocked(x, z)) continue;
        if (kind === 'park' && seen.some((w) => insideRings(w, x, z))) continue;
        spots.push([x, z, i, j, salt]);
      }
    }
    seen.push(...shapes.map((g) => g.rings));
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
