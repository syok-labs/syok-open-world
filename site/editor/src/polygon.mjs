// The drawn shape of "Draw the area on a map": pure geometry, no DOM, no network. A shape is a list of corners, not closed.
// In metres the corners are [x, z] (x east, z south, as in the scene); in the world they are [lat, lon].
import { normaliseFootprint, makeProjection, EARTH_RADIUS, MAX_PROJECTION_LAT } from './geo.mjs';
import { EARTH_RADIUS as MERCATOR_RADIUS } from './elevation.mjs';

export const MIN_CORNERS = 3;
export const MAX_CORNERS = 60;
export const MIN_SHAPE_METRES = 100;          // the same limits as the square box of src/mapbuild.mjs
export const MAX_SHAPE_METRES = 1000;
export const MIN_CORNER_GAP = 0.5;            // metres: closer than this is the same corner

// Returns '' when the corners [x, z] make a usable shape, else one plain sentence saying what is wrong.
export function shapeProblem(pts) {
  if (!Array.isArray(pts) || pts.some((p) => !Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite))) return 'The corners of the shape are not numbers.';
  if (pts.length < MIN_CORNERS) return `A shape needs at least ${MIN_CORNERS} corners.`;
  if (pts.length > MAX_CORNERS) return `A shape can have at most ${MAX_CORNERS} corners.`;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    if (Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) < MIN_CORNER_GAP) return 'Two corners are in the same spot.';
  }
  try { normaliseFootprint([...pts, pts[0]].map((p) => [p[0], p[1]])); }
  catch (e) { return /area/.test(e.message) ? 'The shape has no room inside it.' : 'Two edges of the shape cross or touch.'; }
  return '';
}

export function shapeBounds(pts) {
  const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  return { x0, x1, z0, z1, width: x1 - x0, height: z1 - z0 };
}
export function shapeArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; s += p[0] * q[1] - q[0] * p[1]; }
  return Math.abs(s) / 2;
}
// '' or why a shape of this size cannot be loaded. Both sides of the frame around it count.
export function sizeProblem(pts) {
  const b = shapeBounds(pts), text = `${Math.round(b.width)} m by ${Math.round(b.height)} m`;
  if (b.width < MIN_SHAPE_METRES - 0.5 || b.height < MIN_SHAPE_METRES - 0.5) return `The shape is ${text}. Make it at least ${MIN_SHAPE_METRES} m each way.`;
  if (b.width > MAX_SHAPE_METRES + 0.5 || b.height > MAX_SHAPE_METRES + 0.5) return `The shape is ${text}. Make it at most ${MAX_SHAPE_METRES} m each way.`;
  return '';
}

// True inside the shape or on its edge.
export function pointInShape(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[j], dx = bx - ax, dz = bz - az;
    const len = dx * dx + dz * dz, t = len ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / len)) : 0;
    if (Math.hypot(x - ax - dx * t, z - az - dz * t) < 1e-6) return true;
    if ((az > z) !== (bz > z) && x < ax + (dx * (z - az)) / dz) inside = !inside;
  }
  return inside;
}

// The parts of a polyline that lie inside the shape (which may be concave). Returns a list of runs, each of 2 points or more.
export function cutLineToShape(line, pts) {
  const runs = []; let cur = null;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], cuts = [0, 1];
    for (let k = 0; k < pts.length; k++) {
      const c = pts[k], d = pts[(k + 1) % pts.length], ex = d[0] - c[0], ez = d[1] - c[1], den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-12) continue;                              // parallel: the neighbouring edges give the cuts
      const t = ((c[0] - a[0]) * ez - (c[1] - a[1]) * ex) / den, u = ((c[0] - a[0]) * dz - (c[1] - a[1]) * dx) / den;
      if (t > 0 && t < 1 && u >= -1e-9 && u <= 1 + 1e-9) cuts.push(t);
    }
    cuts.sort((p, q) => p - q);
    const at = (t) => (t === 0 ? a : t === 1 ? b : [a[0] + dx * t, a[1] + dz * t]);
    for (let k = 0; k + 1 < cuts.length; k++) {
      const t0 = cuts[k], t1 = cuts[k + 1];
      if (t1 - t0 < 1e-9) continue;
      const m = (t0 + t1) / 2;
      if (!pointInShape(a[0] + dx * m, a[1] + dz * m, pts)) { cur = null; continue; }
      if (cur) cur.push(at(t1)); else { cur = [at(t0), at(t1)]; runs.push(cur); }
    }
  }
  return runs;
}

// Checks a saved or drawn [[lat, lon], ...] shape on its own (its corners, not its size). '' or a plain sentence.
export function latLonShapeProblem(polygon) {
  if (!Array.isArray(polygon) || polygon.length > MAX_CORNERS || polygon.some((p) => !Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite) || Math.abs(p[0]) > MAX_PROJECTION_LAT || Math.abs(p[1]) > 180)) return `The shape must be ${MIN_CORNERS} to ${MAX_CORNERS} corners of latitude and longitude.`;
  if (polygon.length < MIN_CORNERS) return `A shape needs at least ${MIN_CORNERS} corners.`;
  const proj = makeProjection(polygon[0][0], polygon[0][1]);
  return shapeProblem(polygon.map(([lat, lon]) => { const p = proj.toScene(lat, lon); return [p.x, p.z]; }));
}

// The square box that holds a shape: { lat, lon, sideMetres } for the Area fields. The side allows for the two Earth radii the
// map code uses (a box of side s is s * EARTH_RADIUS / MERCATOR_RADIUS metres wide in the scene) plus a metre.
export function boxForShape(polygon) {
  const lats = polygon.map((p) => p[0]), lons = polygon.map((p) => p[1]);
  const lat = Math.round(((Math.min(...lats) + Math.max(...lats)) / 2) * 1e6) / 1e6, lon = Math.round(((Math.min(...lons) + Math.max(...lons)) / 2) * 1e6) / 1e6;
  const proj = makeProjection(lat, lon);
  const pts = polygon.map(([a, o]) => { const p = proj.toScene(a, o); return [p.x, p.z]; });
  const b = shapeBounds(pts);
  const sideMetres = Math.min(MAX_SHAPE_METRES, Math.max(MIN_SHAPE_METRES, Math.ceil((Math.max(b.width, b.height) * MERCATOR_RADIUS) / EARTH_RADIUS) + 1));
  return { lat, lon, sideMetres, width: b.width, height: b.height, areaSquareMetres: shapeArea(pts) };
}
