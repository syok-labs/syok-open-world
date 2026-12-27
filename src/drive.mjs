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
// Adds [i, place on i, k, place on k] to `out`. (Written without short-lived objects: a big map compares a great many pairs.)
const along = (px, pz, a, b) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz;
  return l > 0 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l)) : 0;
};
const off = (px, pz, a, b, t) => { const x = px - (a[0] + (b[0] - a[0]) * t), z = pz - (a[1] + (b[1] - a[1]) * t); return x * x + z * z; };
function joins(s, o, i, k, out) {
  const ax = s.b[0] - s.a[0], az = s.b[1] - s.a[1], bx = o.b[0] - o.a[0], bz = o.b[1] - o.a[1], den = ax * bz - az * bx;
  if (Math.abs(den) > 1e-9) {
    const u = ((o.a[0] - s.a[0]) * bz - (o.a[1] - s.a[1]) * bx) / den, v = ((o.a[0] - s.a[0]) * az - (o.a[1] - s.a[1]) * ax) / den;
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1) out.push([i, u, k, v]);
  }
  const rs = (s.half + JOIN) ** 2, ro = (o.half + JOIN) ** 2;
  let t = along(o.a[0], o.a[1], s.a, s.b); if (off(o.a[0], o.a[1], s.a, s.b, t) <= rs) out.push([i, t, k, 0]);
  t = along(o.b[0], o.b[1], s.a, s.b); if (off(o.b[0], o.b[1], s.a, s.b, t) <= rs) out.push([i, t, k, 1]);
  t = along(s.a[0], s.a[1], o.a, o.b); if (off(s.a[0], s.a[1], o.a, o.b, t) <= ro) out.push([i, 0, k, t]);
  t = along(s.b[0], s.b[1], o.a, o.b); if (off(s.b[0], s.b[1], o.a, o.b, t) <= ro) out.push([i, 1, k, t]);
}
// ---- the road graph: built once per set of roads and kept, so only the first leg pays for it ----
const CELL = 24;   // metres: only roads whose outlines share a square are compared
function pairsInReach(segments) {
  const grid = new Map(), found = segments.map(() => new Set());
  segments.forEach((s, i) => {
    const m = s.half + JOIN;
    const x0 = Math.floor((Math.min(s.a[0], s.b[0]) - m) / CELL), x1 = Math.floor((Math.max(s.a[0], s.b[0]) + m) / CELL);
    for (let x = x0; x <= x1; x++) {
      // only the squares the line itself passes near, column by column: a long slanting road does not fill its whole rectangle
      const dx = s.b[0] - s.a[0], at = (px) => (Math.abs(dx) < 1e-9 ? null : Math.max(0, Math.min(1, (px - s.a[0]) / dx)));
      const t0 = at(x * CELL - m), t1 = at((x + 1) * CELL + m);
      const za = t0 === null ? s.a[1] : s.a[1] + (s.b[1] - s.a[1]) * t0, zb = t1 === null ? s.b[1] : s.a[1] + (s.b[1] - s.a[1]) * t1;
      for (let z = Math.floor((Math.min(za, zb) - m) / CELL); z <= Math.floor((Math.max(za, zb) + m) / CELL); z++) {
        const key = (x + 32768) * 65536 + (z + 32768);
        let list = grid.get(key);
        if (!list) grid.set(key, (list = []));
        for (const k of list) found[k].add(i);
        list.push(i);
      }
    }
  });
  return found.map((set) => [...set].sort((a, b) => a - b));   // the order all-against-all would meet them in
}
const at = (s, t) => [s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t];
const cellKey = (cx, cz) => (Math.imul(cx, 46349) + cz) | 0;   // squares that share a number only cost a distance test
function near(graph, p, reach) {
  const cx = Math.floor(p[0] / JOIN), cz = Math.floor(p[1] / JOIN), span = Math.ceil(reach / JOIN);
  for (let x = cx - span; x <= cx + span; x++) for (let z = cz - span; z <= cz + span; z++) {
    const list = graph.cells.get(cellKey(x, z));
    if (list) for (const n of list) if (dist(graph.nodes[n], p) < reach) return n;
  }
  return -1;
}
function allJoins(segments) {
  const links = [];
  pairsInReach(segments).forEach((others, i) => { for (const k of others) joins(segments[i], segments[k], i, k, links); });
  return links;
}
// The road points and what links to what. `ends`: [[segment, place]] the two ends of a trip, when they are built in from the start.
function buildGraph(segments, links, ends = []) {
  const cuts = segments.map(() => [0, 1]);
  for (const [i, t, k, u] of links) { cuts[i].push(t); cuts[k].push(u); }
  for (const [i, t] of ends) cuts[i].push(t);
  const graph = { nodes: [], edges: [], cells: new Map(), chains: [] };
  const node = (p) => {
    const found = near(graph, p, JOIN);
    if (found >= 0) return found;
    const n = graph.nodes.push(p) - 1, key = cellKey(Math.floor(p[0] / JOIN), Math.floor(p[1] / JOIN));
    const list = graph.cells.get(key);
    if (list) list.push(n); else graph.cells.set(key, [n]);
    graph.edges.push([]);
    return n;
  };
  const link = (m, n) => { if (m !== n) { graph.edges[m].push(n); graph.edges[n].push(m); } };
  segments.forEach((s, i) => {
    cuts[i].sort((a, b) => a - b);
    const ts = [], ids = [];
    for (const t of cuts[i]) if (t !== ts[ts.length - 1]) { ts.push(t); ids.push(node(at(s, t))); }
    for (let k = 1; k < ids.length; k++) link(ids[k - 1], ids[k]);
    graph.chains.push({ ts, ids });
  });
  for (const [i, t, k, u] of links) link(node(at(segments[i], t)), node(at(segments[k], u)));
  return graph;
}
let kept = null;
const same = (a, b) => a.length === b.length && a.every((s, i) => { const o = b[i]; return s.half === o.half && s.a[0] === o.a[0] && s.a[1] === o.a[1] && s.b[0] === o.b[0] && s.b[1] === o.b[1]; });
export function roadGraph(segments) {
  if (!kept || !same(kept.segments, segments)) { const links = allJoins(segments); kept = { segments: [...segments], links, graph: buildGraph(segments, links) }; }
  return kept;
}

// Splices one end of a trip into the kept graph for the time of one search (there is no road point near it). -> { node, undo() }
function splice(graph, p, i, t) {
  const chain = graph.chains[i];
  let k = 1;
  while (k < chain.ts.length - 1 && chain.ts[k] < t) k++;
  const before = chain.ids[k - 1], after = chain.ids[k], n = graph.nodes.push(p) - 1;
  const { edges } = graph, old = [edges[before], edges[after]];
  const swap = (list, was) => { const j = list.indexOf(was), out = [...list]; if (j >= 0) out[j] = n; else out.push(n); return out; };   // in the same place, so ties fall the same way
  edges[before] = swap(edges[before], after);
  if (after !== before) edges[after] = swap(edges[after], before);
  edges.push(after !== before ? [before, after] : [before]);
  chain.ids.splice(k, 0, n); chain.ts.splice(k, 0, t);
  return { node: n, undo() {
    chain.ids.splice(k, 1); chain.ts.splice(k, 1);
    graph.nodes.pop(); edges.pop();
    edges[before] = old[0]; edges[after] = old[1];
  } };
}

// A binary heap of [distance, order, node]: nearest first, and of two as near the one put in last.
const nearer = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] > b[1]);
function push(heap, item) {
  let i = heap.push(item) - 1;
  while (i > 0) { const up = (i - 1) >> 1; if (!nearer(item, heap[up])) break; heap[i] = heap[up]; i = up; }
  heap[i] = item;
}
function pop(heap) {
  const top = heap[0], item = heap.pop();
  if (heap.length) {
    let i = 0;
    for (;;) {
      let next = 2 * i + 1;
      if (next >= heap.length) break;
      if (next + 1 < heap.length && nearer(heap[next + 1], heap[next])) next++;
      if (!nearer(heap[next], item)) break;
      heap[i] = heap[next]; i = next;
    }
    heap[i] = item;
  }
  return top;
}

// The two ends of the trip are put on the nearest road, and the shortest way between them is found (Dijkstra).
// -> [[x,z]...] from the road point beside `from` to the road point beside `to`, or null.
export function roadWay(segments, from, to) {
  const onto = (p) => {
    let best = null;
    for (let i = 0; i < segments.length; i++) { const s = segments[i], n = nearestOn(p, s.a, s.b), d = dist(p, n.at); if (d <= s.half + NEAR && (!best || d < best.d)) best = { i, t: n.t, d }; }
    return best;
  };
  const start = onto(from), goal = onto(to);
  if (!start || !goal) return null;
  const { links, graph: base } = roadGraph(segments);
  const p = at(segments[start.i], start.t), q = at(segments[goal.i], goal.t);
  // An end with no road point near it changes nothing else, so it goes into the kept graph. One at or near a road point decides where that
  // point is, so the graph is put together again from the kept joins (the costly part is not repeated).
  const clear = near(base, p, JOIN * 2) < 0 && near(base, q, JOIN * 2) < 0 && dist(p, q) >= JOIN * 2;
  const graph = clear ? base : buildGraph(segments, links, [[start.i, start.t], [goal.i, goal.t]]);
  const one = clear ? splice(graph, p, start.i, start.t) : null, two = clear ? splice(graph, q, goal.i, goal.t) : null;
  try {
    const first = one ? one.node : near(graph, p, JOIN), last = two ? two.node : near(graph, q, JOIN), { nodes, edges } = graph;
    const best = new Float64Array(nodes.length).fill(Infinity), back = new Int32Array(nodes.length).fill(-1), heap = [[0, 0, first]];
    let order = 0;
    best[first] = 0;
    while (heap.length) {
      const [d, , n] = pop(heap);
      if (n === last) break;
      if (d > best[n]) continue;
      for (const m of edges[n]) { const w = d + dist(nodes[n], nodes[m]); if (w < best[m]) { best[m] = w; back[m] = n; push(heap, [w, ++order, m]); } }
    }
    if (!Number.isFinite(best[last])) return null;
    const path = [];
    for (let n = last; n !== -1; n = back[n]) path.unshift(nodes[n]);
    return path;
  } finally { two?.undo(); one?.undo(); }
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
