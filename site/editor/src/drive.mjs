// Where a vehicle drives: along the roads when both ends of a leg are at or near one, otherwise in its own straight line, going round what
// is in the way. The points a person chose are always kept; only what lies between two of them is added. Pure: no DOM, no network, no clock.
// Roads are the flat 'road' things (templates, words) and the 'ribbon' lines of a loaded map.
import { rerouteAroundBoxes, segmentHitsBox } from './routes.mjs';

export const NEAR = 8;          // a chosen point this far from a road's edge still counts as at that road
export const HALF_CAR = 1.1;    // half a vehicle's width and a little more: how far its middle stays from solid things
const JOIN = 0.6;               // road points closer than this are the same place
const LONGEST = 2.5, SPARE = 30; // the road way is taken when it is at most this many times the straight line, plus this

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const r3 = (v) => Math.round(v * 1000) / 1000 || 0;
const nearestOn = (p, a, b) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz;
  const t = l > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l)) : 0;
  return { at: [a[0] + dx * t, a[1] + dz * t], t };
};

// The middle lines of every road: [{ a, b, half }].
export function roadSegments(world) {
  const out = [];
  for (const layer of Object.keys(world?.layers ?? {})) for (const it of world.layers[layer]?.items ?? []) {
    if (!it || !Array.isArray(it.position)) continue;
    const [x, , z] = it.position;
    if (it.kind === 'road') {
      const half = (Number(it.params?.width) || 5) / 2, long = ((Number(it.params?.length) || 30) * (Number(it.scale) || 1)) / 2;
      const a = ((Number(it.rotationY) || 0) * Math.PI) / 180, dx = Math.cos(a) * long, dz = -Math.sin(a) * long;   // a road lies along x
      out.push({ a: [x - dx, z - dz], b: [x + dx, z + dz], half });
    } else if (it.kind === 'ribbon' && Array.isArray(it.path)) {
      const half = (Number(it.width) || 5) / 2;
      for (let i = 1; i < it.path.length; i++) out.push({ a: [x + it.path[i - 1][0], z + it.path[i - 1][2]], b: [x + it.path[i][0], z + it.path[i][2]], half });
    }
  }
  return out.filter((s) => dist(s.a, s.b) > 0.1).slice(0, 4000);
}

// Where two road lines cross, or where one ends on the side of another: the places a car can turn from one to the other.
function joins(s, o) {
  const d1 = [s.b[0] - s.a[0], s.b[1] - s.a[1]], d2 = [o.b[0] - o.a[0], o.b[1] - o.a[1]], den = d1[0] * d2[1] - d1[1] * d2[0];
  const out = [];
  if (Math.abs(den) > 1e-9) {
    const u = ((o.a[0] - s.a[0]) * d2[1] - (o.a[1] - s.a[1]) * d2[0]) / den, v = ((o.a[0] - s.a[0]) * d1[1] - (o.a[1] - s.a[1]) * d1[0]) / den;
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1) out.push({ s: u, o: v });
  }
  for (const [end, v] of [[o.a, 0], [o.b, 1]]) { const n = nearestOn(end, s.a, s.b); if (dist(end, n.at) <= s.half + JOIN) out.push({ s: n.t, o: v }); }
  for (const [end, u] of [[s.a, 0], [s.b, 1]]) { const n = nearestOn(end, o.a, o.b); if (dist(end, n.at) <= o.half + JOIN) out.push({ s: u, o: n.t }); }
  return out;
}
// The roads as points and links, with the two ends of the trip put on the nearest road, and the shortest way between them (Dijkstra).
// -> [[x,z]...] from the road point beside `from` to the road point beside `to`, or null.
export function roadWay(segments, from, to) {
  const onto = (p) => {
    let best = null;
    for (let i = 0; i < segments.length; i++) { const s = segments[i], n = nearestOn(p, s.a, s.b), d = dist(p, n.at); if (d <= s.half + NEAR && (!best || d < best.d)) best = { i, t: n.t, d }; }
    return best;
  };
  const start = onto(from), goal = onto(to);
  if (!start || !goal) return null;
  const cuts = segments.map(() => [0, 1]), links = [];
  for (let i = 0; i < segments.length; i++) for (let k = i + 1; k < segments.length; k++) {
    for (const j of joins(segments[i], segments[k])) { cuts[i].push(j.s); cuts[k].push(j.o); links.push([i, j.s, k, j.o]); }
  }
  cuts[start.i].push(start.t); cuts[goal.i].push(goal.t);
  const nodes = [], cells = new Map(), edges = [];
  const node = (p) => {
    const cx = Math.floor(p[0] / JOIN), cz = Math.floor(p[1] / JOIN);
    for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) for (const n of cells.get(`${x},${z}`) ?? []) if (dist(nodes[n], p) < JOIN) return n;
    const n = nodes.push(p) - 1, key = `${cx},${cz}`;
    cells.set(key, [...(cells.get(key) ?? []), n]); edges.push([]);
    return n;
  };
  const link = (m, n) => { if (m === n) return; const d = dist(nodes[m], nodes[n]); edges[m].push([n, d]); edges[n].push([m, d]); };
  const at = (i, t) => { const s = segments[i]; return [s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t]; };
  segments.forEach((s, i) => {
    const ids = [...new Set(cuts[i])].sort((a, b) => a - b).map((t) => node(at(i, t)));
    for (let k = 1; k < ids.length; k++) link(ids[k - 1], ids[k]);
  });
  for (const [i, t, k, u] of links) link(node(at(i, t)), node(at(k, u)));
  const first = node(at(start.i, start.t)), last = node(at(goal.i, goal.t));
  const best = new Array(nodes.length).fill(Infinity), back = new Array(nodes.length).fill(-1), heap = [[0, first]];
  best[first] = 0;
  while (heap.length) {
    heap.sort((a, b) => b[0] - a[0]);
    const [d, n] = heap.pop();
    if (n === last) break;
    if (d > best[n]) continue;
    for (const [m, w] of edges[n]) if (d + w < best[m]) { best[m] = d + w; back[m] = n; heap.push([d + w, m]); }
  }
  if (!Number.isFinite(best[last])) return null;
  const path = [];
  for (let n = last; n !== -1; n = back[n]) path.unshift(nodes[n]);
  return path;
}

// Drops points that add nothing: within `by` metres of the straight line between the ones kept.
function simplify(points, by = 0.3) {
  if (points.length < 3) return points;
  const a = points[0], b = points.at(-1);
  let far = 0, at = 0;
  for (let i = 1; i < points.length - 1; i++) { const d = dist(points[i], nearestOn(points[i], a, b).at); if (d > far) { far = d; at = i; } }
  return far <= by ? [a, b] : [...simplify(points.slice(0, at + 1), by), ...simplify(points.slice(at), by).slice(1)];
}
const boxOf = (poly) => ({ minX: Math.min(...poly.map((p) => p[0])), maxX: Math.max(...poly.map((p) => p[0])), minZ: Math.min(...poly.map((p) => p[1])), maxZ: Math.max(...poly.map((p) => p[1])) });

// One leg a -> b. solids: [{ id, poly }] (what stands on the ground, and water). -> { points: [a, ..., b], road, around: [solids], blocked }
export function driveLeg(world, a, b, solids, segments = roadSegments(world)) {
  const boxes = solids.filter((s) => s.poly?.length > 2).map((s) => ({ s, box: boxOf(s.poly) }));
  const hits = (p, q, m) => boxes.filter(({ box }) => segmentHitsBox(p, q, { minX: box.minX - m, maxX: box.maxX + m, minZ: box.minZ - m, maxZ: box.maxZ + m }));
  const straight = dist(a, b);
  if (segments.length && straight > 3) {
    const way = roadWay(segments, a, b);
    if (way) {
      const points = simplify([a, ...way, b]).filter((p, i, all) => !i || i === all.length - 1 || (dist(p, a) > 1 && dist(p, b) > 1));
      let long = 0;
      for (let i = 1; i < points.length; i++) long += dist(points[i - 1], points[i]);
      // the steps on and off the road must not go through anything
      const off = [[a, way[0]], [way.at(-1), b]].some(([p, q]) => dist(p, q) > 1 && hits(p, q, 0).length);
      if (long <= straight * LONGEST + SPARE && !off) return { points: points.map((p, i) => (i && i < points.length - 1 ? p.map(r3) : p)), road: points.length > 2, around: [], blocked: false };
    }
  }
  const inTheWay = hits(a, b, HALF_CAR);
  if (!inTheWay.length) return { points: [a, b], road: false, around: [], blocked: false };
  const near = boxes.filter(({ box }) => box.maxX > Math.min(a[0], b[0]) - 40 && box.minX < Math.max(a[0], b[0]) + 40 && box.maxZ > Math.min(a[1], b[1]) - 40 && box.minZ < Math.max(a[1], b[1]) + 40).slice(0, 200);
  for (const margin of [HALF_CAR, 0.3]) {   // a tight gap is better than driving through a wall
    try {
      const points = rerouteAroundBoxes([a, b], near.map((n) => n.box), { margin });
      return { points: points.map((p, i) => (i && i < points.length - 1 ? p.map(r3) : p)), road: false, around: inTheWay.map((n) => n.s), blocked: false };
    } catch { /* try with less room */ }
  }
  return { points: [a, b], road: false, around: inTheWay.map((n) => n.s), blocked: true };
}
