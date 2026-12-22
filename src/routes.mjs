// Routes: a route is a polyline of waypoints [x, z] in metres on the ground plane (x east, z south, y is up and not used here).
// Heading is in degrees: 0 = facing +z, 90 = facing +x, range [0, 360). heading = atan2(dx, dz).
// Pure functions, no DOM, no dependencies. Stated bounds:
//   - a route has 2..MAX_POINTS waypoints, every coordinate finite and |value| <= MAX_COORD metres
//   - speed is 0 < speed <= MAX_SPEED metres per second
//   - a bounds box is { minX, minZ, maxX, maxZ } with min < max on both axes
//   - rerouting accepts at most MAX_BOXES boxes; boxes are axis-aligned { minX, minZ, maxX, maxZ }
export const MAX_POINTS = 500;
export const MAX_COORD = 100000;
export const MAX_SPEED = 100;
export const MAX_BOXES = 200;
const EPS = 1e-9;
const CRACK = 0.001; // metres

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export function checkRoute(points) {
  if (!Array.isArray(points)) return 'route must be an array of [x, z] points';
  if (points.length < 2 || points.length > MAX_POINTS) return `route needs 2..${MAX_POINTS} points`;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!Array.isArray(p) || p.length !== 2 || !p.every(isNum)) return `point ${i} must be [x, z] numbers`;
    if (Math.abs(p[0]) > MAX_COORD || Math.abs(p[1]) > MAX_COORD) return `point ${i} is outside +-${MAX_COORD} metres`;
  }
  return null;
}
function need(points) { const e = checkRoute(points); if (e) throw new Error(e); }

export function checkBounds(b) {
  if (!b || typeof b !== 'object') return 'bounds is not an object';
  if (![b.minX, b.minZ, b.maxX, b.maxZ].every(isNum)) return 'bounds needs numeric minX, minZ, maxX, maxZ';
  if (!(b.minX < b.maxX) || !(b.minZ < b.maxZ)) return 'bounds must have min < max on both axes';
  return null;
}
function needBounds(b) { const e = checkBounds(b); if (e) throw new Error(e); }

export function routeLength(points) {
  need(points);
  let len = 0;
  for (let i = 1; i < points.length; i++) len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return len;
}

export const headingOf = (dx, dz) => ((Math.atan2(dx, dz) * 180) / Math.PI + 360) % 360;

// Position and heading after walking for t seconds at constant speed. t < 0 is treated as 0.
// loop=false: stops at the last point (done: true, heading of the last moving segment).
// loop=true: the route is closed by a segment from the last point back to the first and repeats forever.
// Zero-length segments are skipped. A route of zero total length throws.
export function sampleRoute(points, speed, t, { loop = false } = {}) {
  need(points);
  if (!isNum(speed) || speed <= 0 || speed > MAX_SPEED) throw new Error(`speed must be a number above 0 and at most ${MAX_SPEED} m/s`);
  if (!isNum(t)) throw new Error('t must be a finite number of seconds');
  const pts = loop ? [...points, points[0]] : points;
  const segs = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0], dz = pts[i][1] - pts[i - 1][1], len = Math.hypot(dx, dz);
    if (len > 0) { segs.push({ a: pts[i - 1], dx, dz, len, start: total }); total += len; }
  }
  if (segs.length === 0) throw new Error('route has zero length');
  let d = Math.max(0, t) * speed;
  let done = false;
  if (loop) d %= total;
  else if (d >= total) { d = total; done = true; }
  let s = segs[segs.length - 1];
  for (const seg of segs) if (d < seg.start + seg.len) { s = seg; break; }
  const f = Math.min(1, Math.max(0, (d - s.start) / s.len));
  return { position: [s.a[0] + s.dx * f, s.a[1] + s.dz * f], heading: headingOf(s.dx, s.dz), distance: d, done };
}

export function insideBounds(p, b) { needBounds(b); return p[0] >= b.minX && p[0] <= b.maxX && p[1] >= b.minZ && p[1] <= b.maxZ; }

// Keep every waypoint inside the walkable box by clamping to it. The box is convex, so the segments between
// clamped points stay inside too. Returns a new array; the input is not changed.
export function clampRoute(points, bounds) {
  need(points); needBounds(bounds);
  return points.map(([x, z]) => [Math.min(bounds.maxX, Math.max(bounds.minX, x)), Math.min(bounds.maxZ, Math.max(bounds.minZ, z))]);
}

export function checkBoxes(boxes) {
  if (!Array.isArray(boxes) || boxes.length > MAX_BOXES) return `boxes must be an array of at most ${MAX_BOXES}`;
  for (let i = 0; i < boxes.length; i++) { const e = checkBounds(boxes[i]); if (e) return `box ${i}: ${e}`; }
  return null;
}

// True when the segment a->b passes through the OPEN interior of the box. Touching an edge or corner is not blocked.
export function segmentHitsBox(a, b, box) {
  let tmin = 0, tmax = 1;
  const axes = [[a[0], b[0] - a[0], box.minX, box.maxX], [a[1], b[1] - a[1], box.minZ, box.maxZ]];
  let lo = -Infinity, hi = Infinity;
  for (const [p, d, mn, mx] of axes) {
    if (Math.abs(d) < 1e-12) { if (p <= mn + EPS || p >= mx - EPS) return false; continue; }
    let t0 = (mn - p) / d, t1 = (mx - p) / d;
    if (t0 > t1) [t0, t1] = [t1, t0];
    lo = Math.max(lo, t0); hi = Math.min(hi, t1);
  }
  lo = Math.max(lo, tmin); hi = Math.min(hi, tmax);
  return hi - lo > EPS;
}

const inflate = (b, m) => ({ minX: b.minX - m, minZ: b.minZ - m, maxX: b.maxX + m, maxZ: b.maxZ + m });
const strictlyInside = (p, b) => p[0] > b.minX + EPS && p[0] < b.maxX - EPS && p[1] > b.minZ + EPS && p[1] < b.maxZ - EPS;

// Shortest path from a to b that does not enter any inflated box: Dijkstra over a to b and the inflated box corners.
function detour(a, b, boxes) {
  const nodes = [a, b];
  for (const bx of boxes) for (const c of [[bx.minX, bx.minZ], [bx.maxX, bx.minZ], [bx.maxX, bx.maxZ], [bx.minX, bx.maxZ]]) {
    if (!boxes.some((o) => strictlyInside(c, o))) nodes.push(c);
  }
  const clear = (p, q) => !boxes.some((bx) => segmentHitsBox(p, q, bx));
  const n = nodes.length, dist = new Array(n).fill(Infinity), prev = new Array(n).fill(-1), done = new Array(n).fill(false);
  dist[0] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0 || u === 1) break;
    done[u] = true;
    for (let v = 0; v < n; v++) {
      if (done[v]) continue;
      const w = Math.hypot(nodes[u][0] - nodes[v][0], nodes[u][1] - nodes[v][1]);
      if (dist[u] + w < dist[v] - 1e-12 && clear(nodes[u], nodes[v])) { dist[v] = dist[u] + w; prev[v] = u; }
    }
  }
  if (!(dist[1] < Infinity)) return null;
  const path = [];
  for (let v = 1; v !== -1; v = prev[v]) path.unshift(nodes[v]);
  return path;
}

// Reroute a route around axis-aligned building boxes. Each box is grown by `margin` metres (default 0.5) on every side,
// (plus 1 mm, so two buildings that touch leave no walkable seam), and the route is walked along the shortest path that never enters a grown box (touching its edge is allowed).
// Waypoints that are already clear are kept. Throws if a waypoint lies inside a grown box (move it first) or if no path exists
// (e.g. the destination is walled in by touching boxes). Returns a new array.
export function rerouteAroundBoxes(points, boxes, { margin = 0.5 } = {}) {
  need(points);
  const be = checkBoxes(boxes); if (be) throw new Error(be);
  if (!isNum(margin) || margin < 0 || margin > 100) throw new Error('margin must be 0..100 metres');
  const grown = boxes.map((b) => inflate(b, margin + CRACK)); // +1 mm so buildings that touch count as one block (no walking through the seam)
  points.forEach((p, i) => { if (grown.some((b) => strictlyInside(p, b))) throw new Error(`point ${i} is inside a building or its margin`); });
  const out = [points[0].slice()];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (!grown.some((bx) => segmentHitsBox(a, b, bx))) { out.push(b.slice()); continue; }
    const path = detour(a, b, grown);
    if (!path) throw new Error(`no walkable path between point ${i - 1} and point ${i}`);
    for (let k = 1; k < path.length; k++) out.push(path[k].slice());
  }
  return out;
}
