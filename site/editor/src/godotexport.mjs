// Opt-in "Godot" export (Phase 7, next step 4). Pure: no network, no DOM, no dependencies. Never throws.
//
// godotLevel({ parts, manifest, name }) -> { ok: true, parts, extras, warnings, counts } | { ok: false, errors }
//   parts:    the glTF parts sceneToGlb takes (ids look like "build/house-1#0"), as the default GLB export builds them.
//   manifest: the level manifest of levelexport.mjs (levelManifest(world).manifest).
// What it changes, and only here (the default GLB export is untouched):
//   1. Every part that belongs to a solid collider of the manifest (a box, or the height grid) gets the name suffix "-col".
//      The Godot docs page on node name suffixes (node_type_customization) says a mesh node with "-col" gets a child static
//      collision node with the same geometry (a triangle mesh shape); "-colonly" would remove the visible mesh, so it is not used.
//   2. One extra mesh per walkable area, named "<walkable id>-navmesh": a flat triangle mesh of the walkable outline with the
//      footprints cut out. The same page says a mesh node with "-navmesh" becomes a navigation mesh and the mesh object is removed.
//   3. extras: { syokLevel: manifest } for sceneToGlb's scene.extras, so the level manifest rides inside the file.
// Names stay unique (a clash gets "_2", "_3" before the suffix) and stable (same input, same names). Nothing is renamed twice.
// The navmesh is built by a vertical-slab sweep (see triangulateArea), so overlapping footprints are fine. Its area is sanity-checked.
// When that fails, or the shapes are over the stated caps, the navmesh is left out with a warning and the collision names are still written.
export const COL = '-col';
export const NAVMESH = '-navmesh';
export const MAX_RING_POINTS = 4000;
export const MAX_TRIANGLES = 60000;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
// < 0: a, b, c turn counter-clockwise as seen from above, the direction the manifest calls counter-clockwise (x east, z south).
const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const area2 = (poly) => poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + (p[0] * q[1] - q[0] * p[1]); }, 0);

// polygon: outline (counter-clockwise), holes: footprints (clockwise). Footprints may overlap each other.
// Returns { ok, positions, indices, triangles, area } or { ok: false, reason }.
// Method (a vertical-slab sweep, so overlaps need no special case): cut the plane into vertical slabs at every corner and every place two
// edges cross. Inside one slab no edges cross, so they can be sorted bottom to top (by z). Going up through the sorted edges a running
// winding number says what lies between two neighbours: 1 means walkable (inside the outline and in no footprint), anything else not.
// A walkable gap between the same two edges that carries on through the next slab is kept as one piece. Each piece is a trapezoid, cut
// into two triangles. Where a piece's vertical side has the corners of its neighbours on it, the side is split there (no T-junctions).
export function triangulateArea(polygon, holes, y = 0) {
  try {
    const okPoly = (p) => Array.isArray(p) && p.length >= 3 && p.every((q) => Array.isArray(q) && q.length === 2 && q.every(isNum));
    if (!okPoly(polygon) || !Array.isArray(holes) || !holes.every(okPoly) || !isNum(y)) return { ok: false, reason: 'the outline or a footprint is not a list of points' };
    if (polygon.length + holes.reduce((s, h) => s + h.length, 0) > MAX_RING_POINTS) return { ok: false, reason: `more than ${MAX_RING_POINTS} points in the outline and footprints` };
    if (area2(polygon) >= 0) return { ok: false, reason: 'the outline is not counter-clockwise' };
    if (holes.some((h) => area2(h) <= 0)) return { ok: false, reason: 'a footprint is not clockwise' };
    const outlineArea = Math.abs(area2(polygon)) / 2, holesArea = holes.reduce((s, h) => s + Math.abs(area2(h)) / 2, 0);

    const edges = [];   // non-vertical edges: x0 < x1, z at x0 and x1, sign = +1 when the edge ran toward smaller x
    for (const ring of [polygon, ...holes]) ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length];
      if (p[0] === q[0]) return;
      const fwd = p[0] < q[0], [a, b] = fwd ? [p, q] : [q, p];
      edges.push({ x0: a[0], z0: a[1], x1: b[0], z1: b[1], sign: fwd ? -1 : 1 });
    });
    const zAt = (e, x) => (x === e.x0 ? e.z0 : x === e.x1 ? e.z1 : e.z0 + ((e.z1 - e.z0) * (x - e.x0)) / (e.x1 - e.x0));

    const xs = new Set();
    for (const e of edges) { xs.add(e.x0); xs.add(e.x1); }
    const byX = edges.map((e, i) => i).sort((i, j) => edges[i].x0 - edges[j].x0);
    for (let a = 0; a < byX.length; a++) {
      const e = edges[byX[a]];
      for (let b = a + 1; b < byX.length; b++) {
        const f = edges[byX[b]];
        if (f.x0 >= e.x1) break;
        const lo = Math.max(e.x0, f.x0), hi = Math.min(e.x1, f.x1);
        const d0 = zAt(e, lo) - zAt(f, lo), d1 = zAt(e, hi) - zAt(f, hi);
        if (d0 * d1 < 0) xs.add(lo + (hi - lo) * (d0 / (d0 - d1)));   // the two edges swap order inside [lo, hi]: they cross here
      }
    }
    const grid = [...xs].sort((a, b) => a - b).filter((x, i, arr) => i === 0 || x - arr[i - 1] > 1e-9);
    if (grid.length < 2) return { ok: false, reason: 'the outline has no width' };

    const tris = [];
    let open = new Map();   // "lowEdge|highEdge" -> x where this walkable gap started
    const close = (key, xEnd) => {
      const [lo, hi] = key.split('|').map(Number), xStart = open.get(key);
      const A = [xStart, zAt(edges[lo], xStart)], D = [xStart, zAt(edges[hi], xStart)], B = [xEnd, zAt(edges[lo], xEnd)], C = [xEnd, zAt(edges[hi], xEnd)];
      for (const t of [[A, C, B], [A, D, C]]) if (cross(...t) < -1e-10) tris.push(t);
    };
    let nextEdge = 0;
    const active = [];
    const sorted = byX;
    for (let k = 0; k + 1 < grid.length; k++) {
      const xa = grid[k], xb = grid[k + 1], xm = (xa + xb) / 2;
      while (nextEdge < sorted.length && edges[sorted[nextEdge]].x0 <= xa + 1e-9) active.push(sorted[nextEdge++]);
      for (let i = active.length - 1; i >= 0; i--) if (edges[active[i]].x1 <= xa + 1e-9) active.splice(i, 1);
      const here = active.map((i) => ({ i, z: zAt(edges[i], xm) })).sort((a, b) => a.z - b.z);
      const next = new Map();
      let w = 0;
      for (let j = 0; j + 1 < here.length; j++) {
        w += edges[here[j].i].sign;
        if (w !== 1 || here[j + 1].z - here[j].z < 1e-9) continue;
        const key = `${here[j].i}|${here[j + 1].i}`;
        if (open.has(key)) { next.set(key, open.get(key)); open.delete(key); } else next.set(key, xa);
      }
      for (const key of open.keys()) close(key, xa);
      open = next;
      if (tris.length > MAX_TRIANGLES) return { ok: false, reason: `more than ${MAX_TRIANGLES} triangles` };
    }
    for (const key of [...open.keys()]) close(key, grid[grid.length - 1]);
    if (!tris.length) return { ok: false, reason: 'there is no walkable ground left after the footprints are cut out' };

    // Snap to 1e-6 m so equal corners are bit-equal, then close the T-junctions: a piece's vertical side that has other corners on it is
    // split at them, so neighbouring triangles share whole edges (an engine joins walkable pieces only along shared edges).
    const snap = (v) => Math.round(v * 1e6) / 1e6;
    const pts = tris.map((t) => t.map((p) => [snap(p[0]), snap(p[1])])).filter((t) => Math.abs(cross(...t)) > 1e-9);
    const column = new Map();   // x -> the z of every corner at that x
    for (const t of pts) for (const p of t) { if (!column.has(p[0])) column.set(p[0], new Set()); column.get(p[0]).add(p[1]); }
    const sorted2 = new Map([...column].map(([x, zs]) => [x, [...zs].sort((a, b) => a - b)]));
    const conforming = [];
    for (const t of pts) {
      const k = [0, 1, 2].find((i) => t[i][0] === t[(i + 1) % 3][0]);
      if (k === undefined) { conforming.push(t); continue; }
      const a = t[(k + 2) % 3], b = t[k], c = t[(k + 1) % 3];
      const lo = Math.min(b[1], c[1]), hi = Math.max(b[1], c[1]);
      const between = sorted2.get(b[0]).filter((z) => z > lo && z < hi);
      if (b[1] > c[1]) between.reverse();
      const chain = [b, ...between.map((z) => [b[0], z]), c];
      for (let i = 0; i + 1 < chain.length; i++) conforming.push([a, chain[i], chain[i + 1]]);
    }
    const total = conforming.reduce((s, [a, b, c]) => s + Math.abs(cross(a, b, c)) / 2, 0);
    const tol = 1e-4 * Math.max(1, outlineArea);
    if (total > outlineArea + tol || total + tol < outlineArea - holesArea) return { ok: false, reason: 'the triangle areas are not possible for this outline and these footprints' };

    const index = new Map(), positions = [], indices = [];
    for (const t of conforming) for (const p of t) {
      const key = `${p[0]},${p[1]}`;
      if (!index.has(key)) { index.set(key, positions.length / 3); positions.push(p[0], y, p[1]); }
      indices.push(index.get(key));
    }
    return { ok: true, positions, indices, triangles: conforming.length, area: total };
  } catch (e) {
    return { ok: false, reason: e?.message ?? 'unknown problem' };
  }
}

// The collider an item id belongs to: the longest source that the part id starts with, followed by "#", "/" or the end.
function sourceOf(id, sources) {
  let best = null;
  for (const s of sources) if (id.startsWith(s) && (id.length === s.length || id[s.length] === '#' || id[s.length] === '/') && (!best || s.length > best.length)) best = s;
  return best;
}

export function godotLevel(input) {
  try {
    const { parts, manifest, name } = (input && typeof input === 'object' ? input : {});
    if (!Array.isArray(parts)) return { ok: false, errors: ['The Godot export needs the list of shapes.'] };
    if (!manifest || manifest.format !== 'syok-level' || !Array.isArray(manifest.colliders) || !Array.isArray(manifest.walkable)) return { ok: false, errors: ['The Godot export needs the level manifest.'] };
    const warnings = [];
    const sources = new Set(manifest.colliders.filter((c) => typeof c?.source === 'string').map((c) => c.source));
    const taken = new Set(parts.map((p) => (typeof p?.id === 'string' ? p.id : null)).filter(Boolean));
    const unique = (base, suffix) => {   // base + suffix, made unique among every name in the file
      let n = 1, candidate = base + suffix;
      while (taken.has(candidate)) { n++; candidate = `${base}_${n}${suffix}`; }
      taken.add(candidate);
      return candidate;
    };
    let colMeshes = 0;
    const out = parts.map((p) => {
      if (!p || typeof p.id !== 'string' || !sourceOf(p.id, sources)) return p;
      colMeshes++;
      return { ...p, id: unique(p.id, COL) };
    });
    if (!colMeshes) warnings.push('No solid object was found, so no shape got a collision name.');

    let navmeshes = 0, triangles = 0;
    for (const w of manifest.walkable) {
      const base = typeof w?.id === 'string' && w.id ? `walkable/${w.id}` : 'walkable/area';
      const r = triangulateArea(w?.polygon, w?.holes ?? [], isNum(w?.y) ? w.y : 0);
      if (!r.ok) { warnings.push(`The walkable area ${w?.id ?? ''} has no navigation mesh: ${r.reason}. The collision names are still written.`); continue; }
      const n = r.positions.length / 3;
      out.push({ id: unique(base, NAVMESH), kind: 'trimesh', positions: r.positions, normals: Array.from({ length: n * 3 }, (_, i) => (i % 3 === 1 ? 1 : 0)), indices: r.indices, color: '#3d8f5a', roughness: 0.9 });
      navmeshes++; triangles += r.triangles;
    }
    if (manifest.walkable.some((w) => w?.flat === false)) warnings.push('The ground has hills, but the navigation mesh is flat at the ground origin height. Build a real one from the ground in Godot if the hills matter.');
    return { ok: true, parts: out, extras: { syokLevel: manifest }, warnings, counts: { collisionMeshes: colMeshes, navmeshes, navmeshTriangles: triangles }, name };
  } catch (e) {
    return { ok: false, errors: [`The Godot export could not be built: ${e?.message ?? 'unknown problem'}`] };
  }
}
