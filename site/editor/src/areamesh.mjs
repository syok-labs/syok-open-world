// How the water, green areas and pavements of a loaded map are drawn. Only OUTLINES are saved (src/maparea.mjs), so a world stays small
// enough for a share link and for the browser's storage. The surface itself is built here, from the outline and the ground of the world as
// it is now, each time it is drawn or exported (src/editor/scene.mjs keeps what it has built).
// Pure: no network, no DOM. Coordinates are scene metres (x east, z south).
import { groundHeight } from './walkgrid.mjs';
import { drawnDepth } from './water.mjs';

export const UNIT = 0.5;                 // metres: a saved outline is rounded to this
export const PAVEMENT_WIDTH = 1.8;
export const PAVEMENT_CLASSES = Object.freeze(['primary', 'secondary', 'tertiary', 'minor']);
const CUTTING_CLASSES = new Set(['motorway', 'trunk', ...PAVEMENT_CLASSES, 'service']);   // a pavement is not laid across these
export const AREA_LIFT = Object.freeze({ grass: 0.03, wood: 0.05, water: 0.07, pavement: 0.34 });   // metres above the ground; a pavement stands above the highest street it runs beside (src/mapbuild.mjs lifts a minor road 0.32)

// ---- outlines as text: whole half metres, each corner given as the step from the one before ("dx dz dx dz ...") ----
export function encodeRing(units) {
  const out = [];
  let px = 0, pz = 0;
  for (const [x, z] of units) { out.push(x - px, z - pz); px = x; pz = z; }
  return out.join(' ');
}
const TEXT = /^-?\d{1,6}( -?\d{1,6})*$/;
// -> [[x, z] in metres] or null when the text is not an outline of at least `min` corners
export function decodeRing(text, min = 3) {
  if (typeof text !== 'string' || text.length > 200000 || !TEXT.test(text)) return null;
  const n = text.split(' ').map(Number);
  if (n.length % 2 || n.length < min * 2) return null;
  const out = [];
  let x = 0, z = 0;
  for (let i = 0; i < n.length; i += 2) { x += n[i]; z += n[i + 1]; out.push([x * UNIT, z * UNIT]); }
  return out;
}

// ---- plane geometry ----
export const ringArea = (r) => { let s = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; };
// cuts a convex polygon (or, for a winding fill, any ring) by the half plane a*x + b*z <= c
export function cut(poly, a, b, c) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], dp = a * p[0] + b * p[1] - c, dq = a * q[0] + b * q[1] - c;
    if (dp <= 0) out.push(p);
    if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) { const t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  }
  return out;
}
export const clipRect = (poly, [x0, z0, x1, z1]) => cut(cut(cut(cut(poly, -1, 0, -x0), 1, 0, x1), 0, -1, -z0), 0, 1, z1);
export function distToSeg(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz, t = l ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0;
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}
// is (x, z) inside the rings (outer ones counter-clockwise, holes clockwise; overlapping outer ones count once)
export function insideRings(rings, x, z) {
  let w = 0;
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    if ((a[1] <= z) !== (b[1] <= z) && a[0] + ((z - a[1]) / (b[1] - a[1])) * (b[0] - a[0]) < x) w += b[1] > a[1] ? 1 : -1;
  }
  return w !== 0;
}
// A line with a width, as one ring (counter-clockwise), mitred at its corners (limited).
export function stripRing(line, half) {
  const n = line.length, left = [], right = [];
  const dir = line.slice(1).map((b, i) => { const l = Math.hypot(b[0] - line[i][0], b[1] - line[i][1]) || 1; return [(b[0] - line[i][0]) / l, (b[1] - line[i][1]) / l]; });
  for (let i = 0; i < n; i++) {
    const d0 = dir[Math.max(0, i - 1)], d1 = dir[Math.min(n - 2, i)];
    let mx = d0[1] + d1[1], mz = -d0[0] - d1[0];
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-9) { mx = d1[1]; mz = -d1[0]; } else { mx /= ml; mz /= ml; }
    const k = half / Math.max(mx * d1[1] - mz * d1[0], 0.5);
    left.push([line[i][0] + mx * k, line[i][1] + mz * k]); right.push([line[i][0] - mx * k, line[i][1] - mz * k]);
  }
  const ring = [...left, ...right.reverse()];
  return ringArea(ring) < 0 ? ring.reverse() : ring;
}

// ---- laying an outline on the ground ----
// The part of the ground covered by `add` and not by `minus` (and, when `within` is given, inside it), cut along the ground's own triangles
// so every piece lies flat on it. A scan line through each ground cell, so holes, islands, overlaps and tile seams need no special care.
// grid: { ox, oz, cell, n } (n = cells a side, or null for no edge); take(polygon, cellI, cellJ) gets every convex piece.
export function drape({ add, minus = [], within = null }, grid, take) {
  const { ox, oz, cell, n } = grid, rows = new Map(), span = new Map();
  [add, minus, within ?? []].forEach((rings, set) => {
    for (const r of rings) for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length], lo = Math.min(a[1], b[1]), hi = Math.max(a[1], b[1]);
      const e = { a, b, set, lo, hi };
      for (let j = Math.floor((lo - oz) / cell); j <= Math.floor((hi - oz) / cell); j++) {
        if (n !== null && (j < 0 || j >= n)) continue;
        if (!rows.has(j)) rows.set(j, []);
        rows.get(j).push(e);
        if (set === 0) { const s = span.get(j) ?? [Infinity, -Infinity]; span.set(j, [Math.min(s[0], a[0], b[0]), Math.max(s[1], a[0], b[0])]); }
      }
    }
  });
  const atZ = (e, z) => e.a[0] + ((z - e.a[1]) / (e.b[1] - e.a[1])) * (e.b[0] - e.a[0]);
  for (const [j, [minX, maxX]] of [...span].sort((p, q) => p[0] - q[0])) {
    const z0 = oz + j * cell, z1 = z0 + cell, edges = rows.get(j);
    let i0 = Math.floor((minX - ox) / cell), i1 = Math.floor((maxX - ox) / cell);
    if (n !== null) { i0 = Math.max(0, i0); i1 = Math.min(n - 1, i1); }
    // the stretch of x each edge takes up inside this row
    const reach = edges.map((e) => {
      if (e.hi === e.lo) return [Math.min(e.a[0], e.b[0]), Math.max(e.a[0], e.b[0])];
      const p = atZ(e, Math.max(z0, e.lo)), q = atZ(e, Math.min(z1, e.hi));
      return [Math.min(p, q), Math.max(p, q)];
    });
    // the inside stretches of the line z = m, each as [left edge, right edge]
    const stretches = (m) => {
      const hits = [];
      for (const e of edges) if ((e.a[1] <= m) !== (e.b[1] <= m)) hits.push([atZ(e, m), e]);
      hits.sort((p, q) => p[0] - q[0]);
      const w = [0, 0, 0], out = [];
      let from = null;
      for (const [, e] of hits) {
        w[e.set] += e.b[1] > e.a[1] ? 1 : -1;
        const inside = w[0] !== 0 && w[1] === 0 && (!within || w[2] !== 0);
        if (inside && !from) from = e; else if (!inside && from) { out.push([from, e]); from = null; }
      }
      return out;
    };
    let whole = null;   // the stretches of the row's middle line, for the cells no edge passes through
    for (let i = i0; i <= i1; i++) {
      const x0 = ox + i * cell, x1 = x0 + cell, along = ox + i * cell + oz + j * cell + cell;   // the ground's diagonal: x + z = along
      const give = (poly) => {
        for (const side of [1, -1]) {
          const part = cut(poly, side, side, side * along);
          if (part.length >= 3 && Math.abs(ringArea(part)) > 0.02) take(part, i, j);
        }
      };
      const near = edges.filter((_, k) => reach[k][1] > x0 + 1e-9 && reach[k][0] < x1 - 1e-9);
      if (!near.length) {
        const m = (z0 + z1) / 2, x = (x0 + x1) / 2;
        whole ??= stretches(m);
        if (whole.some(([l, r]) => atZ(l, m) < x && atZ(r, m) > x)) give([[x0, z0], [x1, z0], [x1, z1], [x0, z1]]);
        continue;
      }
      // heights (z) where the picture changes inside this cell: corners, places an outline leaves the cell or crosses another
      const zs = new Set([z0, z1]), mark = (z) => { if (z > z0 + 1e-6 && z < z1 - 1e-6) zs.add(z); };
      for (let p = 0; p < near.length; p++) {
        const e = near[p];
        mark(e.lo); mark(e.hi);
        const dx = e.b[0] - e.a[0], dz = e.b[1] - e.a[1];
        if (dx) for (const x of [x0, x1]) { const t = (x - e.a[0]) / dx; if (t > 0 && t < 1) mark(e.a[1] + dz * t); }
        for (let q = p + 1; q < near.length; q++) {
          const f = near[q], fx = f.b[0] - f.a[0], fz = f.b[1] - f.a[1], den = dx * fz - dz * fx;
          if (Math.abs(den) < 1e-12) continue;
          const t = ((f.a[0] - e.a[0]) * fz - (f.a[1] - e.a[1]) * fx) / den, u = ((f.a[0] - e.a[0]) * dz - (f.a[1] - e.a[1]) * dx) / den;
          if (t > 0 && t < 1 && u > 0 && u < 1) mark(e.a[1] + dz * t);
        }
      }
      const cuts = [...zs].sort((p, q) => p - q);
      for (let k = 0; k + 1 < cuts.length; k++) {
        const a = cuts[k], b = cuts[k + 1];
        if (b - a < 1e-6) continue;
        for (const [l, r] of stretches((a + b) / 2)) {
          const quad = [[atZ(l, a), a], [atZ(r, a), a], [atZ(r, b), b], [atZ(l, b), b]];
          const part = cut(cut(quad, -1, 0, -x0), 1, 0, x1);
          if (part.length >= 3) give(part);
        }
      }
    }
  }
}
export const gridFor = (terrain) => (terrain
  ? { ox: terrain.position[0], oz: terrain.position[2], cell: terrain.cell, n: terrain.size - 1 }
  : { ox: 0, oz: 0, cell: 10, n: null });
export const heightOn = (terrain) => (terrain ? (x, z) => terrain.position[1] + groundHeight(terrain, x - terrain.position[0], z - terrain.position[2]) : () => 0);

// ---- pavements ----
// Not saved: worked out from the roads. A strip on each side of a street; a stretch is left out where it would lie on another street (a
// junction mouth), on a building or on water. roads: [{ pts: [[x, z]], width, roadClass }]; buildings and water: [ring]; blocker: the index
// maker of src/groundcover.mjs. Returns { rings, streets }.
export function pavementRings(roads, { buildings = [], water = [] }, blocker) {
  const lines = roads.filter((r) => CUTTING_CLASSES.has(r.roadClass)), rings = [];
  const all = roads.flatMap((r) => r.pts);
  if (!all.length) return { rings, streets: 0 };
  const bounds = [Math.min(...all.map((p) => p[0])) - 20, Math.min(...all.map((p) => p[1])) - 20, Math.max(...all.map((p) => p[0])) + 20, Math.max(...all.map((p) => p[1])) + 20];
  const blocked = blocker([
    ...lines.flatMap((r) => r.pts.slice(1).map((b, i) => ({ line: [r.pts[i][0], r.pts[i][1], b[0], b[1], r.width / 2 - 0.1] }))),
    ...[...buildings, ...water].map((poly) => ({ poly })),
  ], bounds);
  let streets = 0;
  for (const road of roads) {
    if (!PAVEMENT_CLASSES.includes(road.roadClass)) continue;
    const pts = [road.pts[0]];
    for (let i = 1; i < road.pts.length; i++) {
      const a = road.pts[i - 1], b = road.pts[i], k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
      for (let s = 1; s <= k; s++) pts.push([a[0] + ((b[0] - a[0]) * s) / k, a[1] + ((b[1] - a[1]) * s) / k]);
    }
    let laid = false;
    for (const side of [-1, 1]) {
      const at = (w) => pts.map((p, i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [p[0] + (-(b[1] - a[1]) / l) * side * w, p[1] + ((b[0] - a[0]) / l) * side * w];
      });
      const inner = at(road.width / 2), outer = at(road.width / 2 + PAVEMENT_WIDTH);
      let from = null;
      const close = (to) => {
        if (from === null) return;
        const ring = [...thinLine(inner.slice(from, to + 1), 0.15), ...thinLine(outer.slice(from, to + 1), 0.15).reverse()];
        rings.push(ringArea(ring) < 0 ? ring.reverse() : ring);
        laid = true; from = null;
      };
      for (let i = 1; i < pts.length; i++) {
        const quad = [inner[i - 1], outer[i - 1], outer[i], inner[i]];
        const mid = [quad.reduce((n, p) => n + p[0], 0) / 4, quad.reduce((n, p) => n + p[1], 0) / 4];
        if ([...quad, mid].some(([x, z]) => blocked(x, z))) close(i - 1); else if (from === null) from = i - 1;
      }
      close(pts.length - 1);
    }
    if (laid) streets++;
  }
  return { rings, streets };
}
// Douglas-Peucker: drops the corners of a line that lie within `far` of the straight line between their neighbours
export function thinLine(line, far) {
  if (line.length < 3) return line.slice();
  let worst = 0, at = 0;
  for (let i = 1; i < line.length - 1; i++) { const d = distToSeg(line[i][0], line[i][1], line[0], line[line.length - 1]); if (d > worst) { worst = d; at = i; } }
  if (worst <= far) return [line[0], line[line.length - 1]];
  return [...thinLine(line.slice(0, at + 1), far), ...thinLine(line.slice(at), far).slice(1)];
}

// ---- the mesh of one saved area ----
// area: { cover, rings, lines: [{ pts, half }], frame?, within? } (decoded); minus: rings of the water (nothing green grows under it).
// Returns { positions, normals, indices, uvs? } with positions in scene metres. Water carries uv = [metres from the shore, depth].
export function areaSurface(area, { terrain = null, minus = [] } = {}) {
  const ground = heightOn(terrain), lift = AREA_LIFT[area.cover], positions = [], indices = [], uvs = [], seen = new Map();
  const add = [...area.rings, ...area.lines.map((l) => stripRing(l.pts, l.half))];
  let shore = null;
  if (area.cover === 'water') {
    const f = area.frame, onFrame = (a, b) => !!f && [[0, f[0]], [0, f[2]], [1, f[1]], [1, f[3]]].some(([k, v]) => Math.abs(a[k] - v) < 0.6 && Math.abs(b[k] - v) < 0.6);
    const sides = area.rings.flatMap((r) => r.map((a, i) => [a, r[(i + 1) % r.length]])).filter(([a, b]) => !onFrame(a, b));
    shore = (x, z) => {
      let d = 0;
      if (insideRings(area.rings, x, z)) d = sides.reduce((best, [a, b]) => Math.min(best, distToSeg(x, z, a, b)), 20);
      for (const l of area.lines) for (let i = 1; i < l.pts.length; i++) d = Math.max(d, l.half - distToSeg(x, z, l.pts[i - 1], l.pts[i]));
      return d;
    };
  }
  const corner = ([px, pz]) => {
    const x = Math.round(px * 100) / 100, z = Math.round(pz * 100) / 100, key = `${x},${z}`;
    let k = seen.get(key);
    if (k === undefined) {
      k = positions.length / 3; seen.set(key, k);
      positions.push(x, Math.round((ground(px, pz) + lift) * 100) / 100, z);
      if (shore) { const d = shore(x, z); uvs.push(Math.round(d * 100) / 100, Math.round(drawnDepth(d, 5, 1.2) * 100) / 100); }
    }
    return k;
  };
  drape({ add, minus, within: area.within ? [area.within] : null }, gridFor(terrain), (part) => {
    const ids = part.map(corner);
    for (let i = 1; i + 1 < ids.length; i++) {
      const a = ids[0], b = ids[i], c = ids[i + 1];
      if (a === b || b === c || a === c) continue;
      const up = (positions[b * 3 + 2] - positions[a * 3 + 2]) * (positions[c * 3] - positions[a * 3]) - (positions[b * 3] - positions[a * 3]) * (positions[c * 3 + 2] - positions[a * 3 + 2]);
      if (up) indices.push(a, ...(up > 0 ? [b, c] : [c, b]));
    }
  });
  const normals = new Array(positions.length).fill(0);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  return { positions, normals, indices, ...(shore ? { uvs } : {}) };
}
