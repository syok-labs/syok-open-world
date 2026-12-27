// The road way worked out the plain way (every road against every other, a sorted list as the queue): what src/drive.mjs must give, only faster.
const NEAR = 8, JOIN = 0.6;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const r3 = (v) => Math.round(v * 1000) / 1000 || 0;
const nearestOn = (p, a, b) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz;
  const t = l > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l)) : 0;
  return { at: [a[0] + dx * t, a[1] + dz * t], t };
};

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
export function slowRoadWay(segments, from, to) {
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

