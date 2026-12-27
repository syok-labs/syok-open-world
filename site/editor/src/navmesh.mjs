// Walking routes: people and animals go around buildings, fences and water by themselves.
// Pure: no DOM, no network, no clock, no random. The Recast Navigation library is passed in as an argument (createNavmesh), so the
// page loads it only when it is first needed and tests use the real one in Node.
//
// What is solid comes from the game level export (./levelexport.mjs, the same boxes the export writes and at least everything the
// shot checks call solid), cut with the walker of ./colliderkinds.mjs AGENT: a box stops a walker when it is taller than a step
// and lower than a head. Doors are left open, stairs are never solid, and water is not walkable.
//
// A tree's box takes in its whole crown and a shop's takes in its awning. A point a person (or the director) chose UNDER such an
// overhang, but clear of what stands on the ground (`feet`, the director's own rule), is still a place one can walk to: the way goes
// round the box as usual and only the last short step goes in under it.
//
// A route is a list of [x, z] points. The points a person chose are always kept; only a straight leg between two of them that runs
// into something is replaced by a walkable one. A leg that is already clear is never touched.
import { levelManifest } from './levelexport.mjs';
import { AGENT } from './colliderkinds.mjs';
import { ALIASES, buildKind } from './kinds.mjs';
import { groundHeight, triangleSlope, triangleAt } from './walkgrid.mjs';
import { TERRAIN_KIND, validateTerrain } from './terrain.mjs';
import { isAnimalKind } from './kinds-animals.mjs';
import { rerouteAroundBoxes, segmentHitsBox, MAX_POINTS } from './routes.mjs';
import { driveLeg, roadSegments } from './drive.mjs';
import { applyOperations } from './ops.mjs';
import { routeOf, castList, clearRouteOps, ROUTE_POINT } from './editor/shoot-panel.mjs';

export const MARGIN = AGENT.radius;   // how far a walking route stays from solid things
export const TOUCH = 0.1;             // a straight leg this close to a solid thing is walked around
const SNAP = 0.8;                     // a chosen point this close to walkable ground is still reachable
const WATER_TONE = 6;                 // the water colour of the flat ground patch (./kinds-urban.mjs GROUND_TONES)
const OPEN_KINDS = new Set(['door']); // door openings stay open
const BUILDINGS = new Set(['house', 'shop', 'warehouse', 'tower', 'lighthouse', 'tower_block', 'extrusion']);
const MAX_SIDE = 400, MIN_HALF = 20, PAD = 8, SNAP_TO = 10;

const r3 = (v) => Math.round(v * 1000) / 1000 || 0;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const items = (world, layer) => (Array.isArray(world?.layers?.[layer]?.items) ? world.layers[layer].items : []);
export const walks = (kind) => kind === 'person' || isAnimalKind(kind);

// ---- 2D geometry on open polygons [[x,z]...] ----
function inPoly(p, poly) {
  let c = false;
  for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
    const [xi, zi] = poly[i], [xk, zk] = poly[k];
    if ((zi > p[1]) !== (zk > p[1]) && p[0] < ((xk - xi) * (p[1] - zi)) / (zk - zi) + xi) c = !c;
  }
  return c;
}
function pointToSeg(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz;
  const t = l > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l)) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
}
const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const cross = (a, b, c, d) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
function segNearPoly(a, b, poly, m) {
  if (inPoly(a, poly) || inPoly(b, poly)) return true;
  for (let i = 0; i < poly.length; i++) {
    const c = poly[i], d = poly[(i + 1) % poly.length];
    if (cross(a, b, c, d)) return true;
    if (m > 0 && (pointToSeg(a, c, d) < m || pointToSeg(b, c, d) < m || pointToSeg(c, a, b) < m || pointToSeg(d, a, b) < m)) return true;
  }
  return false;
}
const bbox = (poly) => ({ minX: Math.min(...poly.map((p) => p[0])), minZ: Math.min(...poly.map((p) => p[1])), maxX: Math.max(...poly.map((p) => p[0])), maxZ: Math.max(...poly.map((p) => p[1])) });
function rect(cx, cz, w, d, deg, grow = 0) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), hx = w / 2 + grow, hz = d / 2 + grow;
  return [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([x, z]) => [cx + x * c + z * s, cz - x * s + z * c]);
}

// ---- what is in the way ----
const kindWords = (it) => (it.kind === 'extrusion' ? 'building' : it.kind === 'model' ? 'model' : it.kind === 'dig_block' ? 'rock' : String(it.kind).replace(/^animal_/, '').replace(/_/g, ' '));
// The footprint of what stands on the ground: the kind's parts that begin below head height (as ./director.mjs footprint does).
function feetOf(it, position, rot) {
  let parts; try { parts = buildKind(it.kind, it.params); } catch { return null; }
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of parts ?? []) {
    const [sx, sy, sz] = p.size, [ox, oy, oz] = p.offset;
    if (p.shape === 'plane' || oy - sy / 2 >= AGENT.height) continue;
    x0 = Math.min(x0, ox - sx / 2); x1 = Math.max(x1, ox + sx / 2); z0 = Math.min(z0, oz - sz / 2); z1 = Math.max(z1, oz + sz / 2);
  }
  if (!(x1 > x0 && z1 > z0)) return null;
  const a = (rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  return rect(position[0] + mx * c + mz * s, position[2] - mx * s + mz * c, x1 - x0, z1 - z0, rot);
}
// true when p is inside the thing's box but clear of what it stands on
const sheltered = (p, s) => !!s.feet && inPoly(p, s.poly) && !inPoly(p, s.feet) && s.feet.every((c, i) => pointToSeg(p, c, s.feet[(i + 1) % s.feet.length]) > TOUCH);
// The outline that counts for a leg from a to b.
const outline = (s, a, b) => (sheltered(a, s) || sheltered(b, s) ? s.feet : s.poly);

// { solids: [{ id, kind, noun, name, poly, rect?, feet? }], water: [{ ..., surface }], terrain, origin }
export function walkWorld(world) {
  const terrain = items(world, 'ground').find((i) => i.kind === TERRAIN_KIND && !validateTerrain(i)) ?? null;
  const origin = terrain ? terrain.position ?? [0, 0, 0] : [0, 0, 0];
  const heightAt = (x, z) => (terrain ? origin[1] + groundHeight(terrain, x - origin[0], z - origin[2]) : 0);
  const byId = new Map();
  for (const layer of ['build', 'ground']) for (const it of items(world, layer)) if (it && typeof it.id === 'string') byId.set(`${layer}/${it.id}`, it);
  const solids = [], water = [];
  const what = (it, id) => ({ id, kind: ALIASES[it.kind] ?? it.kind, noun: kindWords(it), name: it.name || null });
  const lm = levelManifest(world);
  const colliders = lm.ok ? lm.manifest.colliders : [];
  const boxesPer = new Map();
  for (const c of colliders) boxesPer.set(c.source, (boxesPer.get(c.source) ?? 0) + 1);
  for (const c of colliders) {
    if (c.shape !== 'box') continue;
    const it = byId.get(c.source);
    if (!it) continue;
    const kind = ALIASES[it.kind] ?? it.kind;
    if (OPEN_KINDS.has(kind) || kind === 'stairs') continue;
    const g = heightAt(c.center[0], c.center[2]), top = c.center[1] + c.size[1] / 2, bottom = c.center[1] - c.size[1] / 2;
    if (!(top > g + AGENT.stepUp && bottom < g + AGENT.height)) continue;   // stepped over, or passed under
    if (it.kind === 'extrusion') {
      const poly = it.ring.map(([dx, dz]) => [r3(it.position[0] + dx), r3(it.position[2] + dz)]);
      solids.push({ ...what(it, it.id), poly });
    } else {
      // one box around the whole thing (a tree, a shop): remember what of it stands on the ground
      const feet = boxesPer.get(c.source) === 1 && it.kind !== 'model' ? feetOf(it, it.position, isNum(it.rotationY) ? it.rotationY : 0) : null;
      solids.push({ ...what(it, it.id), poly: rect(c.center[0], c.center[2], c.size[0], c.size[2], c.rotationY), rect: [c.center[0], c.center[2], c.size[0], c.size[2], c.rotationY], ...(feet ? { feet } : {}) });
    }
  }
  for (const it of byId.values()) {
    if (!Array.isArray(it.position)) continue;
    const [x, y, z] = it.position, rot = isNum(it.rotationY) ? it.rotationY : 0;
    let poly = null, surface = 0;
    try {
      if (it.kind === 'pond') {
        const r = Math.max(...buildKind('pond', it.params).map((p) => p.size[0])) / 2;
        poly = Array.from({ length: 16 }, (_, i) => [x + Math.cos((i / 16) * 2 * Math.PI) * r, z - Math.sin((i / 16) * 2 * Math.PI) * r]);
        surface = y + 0.12;
      } else if (it.kind === 'sea_water') {
        const [w, h, d] = buildKind('sea_water', it.params)[0].size;
        poly = rect(x, z, w, d, rot); surface = y + h;
      } else if (it.kind === 'city_ground') {
        const p = buildKind('city_ground', it.params)[0];
        if (Math.round(it.params?.tone ?? 1) === WATER_TONE) { poly = rect(x, z, p.size[0], p.size[2], rot); surface = y + p.offset[1]; }
      }
    } catch { poly = null; }
    if (poly) water.push({ id: it.id, kind: 'water', noun: 'water', name: it.name || null, poly: poly.map((p) => [r3(p[0]), r3(p[1])]), surface: r3(surface) });
  }
  return { solids, water, terrain, origin, heightAt };
}
const under = (ww, w, x, z) => ww.heightAt(x, z) < w.surface - 0.001;

// The things a straight leg a -> b runs into (closer than `touch` metres), in the order met. Water counts where it lies over the ground,
// and ground steeper than the walker can climb counts as "steep ground".
export function legBlockers(ww, a, b, touch = TOUCH) {
  const out = [];
  for (const s of ww.solids) if (segNearPoly(a, b, outline(s, a, b), touch)) out.push(s);
  const n = Math.max(1, Math.ceil(dist(a, b) / 0.25));
  const at = (i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n];
  for (const w of ww.water) {
    for (let i = 0; i <= n; i++) { const p = at(i); if (inPoly(p, w.poly) && under(ww, w, p[0], p[1])) { out.push(w); break; } }
  }
  if (ww.terrain) {
    const t = ww.terrain, e = (t.size - 1) * t.cell;
    for (let i = 0; i <= n; i++) {
      const p = at(i), lx = p[0] - ww.origin[0], lz = p[1] - ww.origin[2];
      if (lx < 0 || lz < 0 || lx > e || lz > e) continue;
      const c = triangleAt(t, lx, lz);
      if (triangleSlope(t, c.i, c.j, c.tri) > AGENT.maxSlopeDegrees) { out.push({ id: 'steep', kind: 'steep', noun: 'steep slope', name: null, poly: [] }); break; }
    }
  }
  return out.map((s) => ({ s, d: s.poly.length ? Math.min(...s.poly.map((p, i) => pointToSeg(a, p, s.poly[(i + 1) % s.poly.length]))) : 0 })).sort((x, y) => x.d - y.d).map((x) => x.s);
}

// The part of the world the mesh covers: the height grid if there is one, everything solid, and the points asked about.
export function walkArea(ww, points = []) {
  const e = ww.terrain ? (ww.terrain.size - 1) * ww.terrain.cell : 0;
  const grid = ww.terrain ? { minX: ww.origin[0], minZ: ww.origin[2], maxX: ww.origin[0] + e, maxZ: ww.origin[2] + e } : null;
  if (grid && [...points, ...ww.solids.flatMap((s) => s.poly)].every(([x, z]) => x >= grid.minX && x <= grid.maxX && z >= grid.minZ && z <= grid.maxZ)) return grid;
  const all = [...points, ...ww.solids.flatMap((s) => s.poly)];
  const span = (k) => {
    let lo = Math.min(-MIN_HALF, ...all.map((p) => p[k] - PAD)), hi = Math.max(MIN_HALF, ...all.map((p) => p[k] + PAD));
    if (hi - lo > MAX_SIDE && points.length) { lo = Math.min(...points.map((p) => p[k])) - 60; hi = Math.max(...points.map((p) => p[k])) + 60; }
    return [Math.floor(lo / SNAP_TO) * SNAP_TO, Math.ceil(hi / SNAP_TO) * SNAP_TO];
  };
  const [minX, maxX] = span(0), [minZ, maxZ] = span(1);
  return grid ? { minX: Math.min(minX, grid.minX), minZ: Math.min(minZ, grid.minZ), maxX: Math.max(maxX, grid.maxX), maxZ: Math.max(maxZ, grid.maxZ) } : { minX, minZ, maxX, maxZ };
}
// The text that changes exactly when the mesh would: ground, solid things, water and the area covered.
export function meshKey(ww, area) {
  return JSON.stringify([area, ww.solids.map((s) => s.poly.map((p) => p.map(r3))), ww.water.map((w) => [w.surface, w.poly]), ww.terrain ? [ww.origin, ww.terrain.size, ww.terrain.cell, ww.terrain.heights] : 0]);
}

// The triangle soup: the ground only (flat, or the height grid; past the grid's edge the ground carries on at the edge's height).
// Solid things and water are cut out of it cell by cell afterwards.
export function groundSoup(ww, area) {
  const positions = [], indices = [];
  if (ww.terrain) {
    const t = ww.terrain, [ox, , oz] = ww.origin;
    const lines = (o, lo, hi) => {
      const grid = Array.from({ length: t.size }, (_, i) => o + i * t.cell);
      return [...(lo < o ? [lo] : []), ...grid, ...(hi > grid[grid.length - 1] ? [hi] : [])];
    };
    const xs = lines(ox, area.minX, area.maxX), zs = lines(oz, area.minZ, area.maxZ), s = xs.length;
    for (const z of zs) for (const x of xs) positions.push(x, ww.heightAt(x, z), z);
    for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < s - 1; i++) {
      const a = j * s + i, b = a + s, c = a + 1, d = b + 1;
      indices.push(a, b, c, c, b, d);
    }
  } else {
    positions.push(area.minX, 0, area.minZ, area.minX, 0, area.maxZ, area.maxX, 0, area.minZ, area.maxX, 0, area.maxZ);
    indices.push(0, 1, 2, 2, 1, 3);
  }
  return { positions, indices };
}
export function meshSettings(area) {
  const cs = Math.min(0.6, Math.max(0.12, Math.max(area.maxX - area.minX, area.maxZ - area.minZ) / 1100)), ch = 0.1;
  return { cs, ch, walkableSlopeAngle: AGENT.maxSlopeDegrees, walkableHeight: Math.ceil(AGENT.height / ch), walkableClimb: Math.floor(AGENT.stepUp / ch),
    walkableRadius: 0, borderSize: 0, tileSize: 0, maxEdgeLen: Math.round(12 / cs), maxSimplificationError: 1, minRegionArea: 16, mergeRegionArea: 400, maxVertsPerPoly: 6, detailSampleDist: 6 * cs, detailSampleMaxError: ch };
}
// The polygons marked as not walkable: each solid thing grown by the walker's radius, water only below its surface.
function marks(ww) {
  const out = [];
  const grown = (s, m, lo, hi) => {
    if (s.rect && m > 0) return void out.push({ poly: rect(...s.rect, m), lo, hi });
    out.push({ poly: s.poly, lo, hi });
    if (m > 0) for (let i = 0; i < s.poly.length; i++) {
      const a = s.poly[i], b = s.poly[(i + 1) % s.poly.length], l = dist(a, b);
      if (!(l > 0)) continue;
      const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [-u[1] * m, u[0] * m], p = [a[0] - u[0] * m, a[1] - u[1] * m], q = [b[0] + u[0] * m, b[1] + u[1] * m];
      out.push({ poly: [[p[0] + n[0], p[1] + n[1]], [q[0] + n[0], q[1] + n[1]], [q[0] - n[0], q[1] - n[1]], [p[0] - n[0], p[1] - n[1]]], lo, hi });
    }
  };
  for (const s of ww.solids) grown(s, MARGIN, -10000, 10000);
  for (const w of ww.water) grown(w, 0, -10000, w.surface);
  return out;
}

// Builds the navigation mesh with the library (`lib` = the Recast core module after init). Returns { ok, navMesh, query, destroy } or { ok: false, error }.
// The steps are those of Recast's own single-mesh sample (also in recast-navigation-js generators, MIT).
export function createNavmesh(lib, ww, area) {
  const { positions, indices } = groundSoup(ww, area), cfg = meshSettings(area);
  const free = [];
  const keep = (v, f) => { free.push(() => f(v)); return v; };
  const own = (v) => keep(v, (x) => x.destroy());
  const fail = (error) => ({ ok: false, error });
  try {
    const ctx = own(new lib.RecastBuildContext()), rc = lib.createRcConfig(cfg);
    let lo = 0, hi = 0;
    for (let i = 1; i < positions.length; i += 3) { lo = Math.min(lo, positions[i]); hi = Math.max(hi, positions[i]); }
    const bmin = [area.minX, lo - 1, area.minZ], bmax = [area.maxX, hi + AGENT.height + 1, area.maxZ];
    const size = lib.calcGridSize(bmin, bmax, rc.cs);
    rc.width = size.width; rc.height = size.height;
    const hf = keep(lib.allocHeightfield(), lib.freeHeightfield);
    if (!lib.createHeightfield(ctx, hf, rc.width, rc.height, bmin, bmax, rc.cs, rc.ch)) return fail('the ground is too big');
    const verts = own(new lib.VerticesArray()), tris = own(new lib.TrianglesArray()), areas = own(new lib.TriangleAreasArray());
    verts.copy(positions); tris.copy(indices); areas.resize(indices.length / 3);
    lib.markWalkableTriangles(ctx, rc.walkableSlopeAngle, verts, positions.length / 3, tris, indices.length / 3, areas);
    if (!lib.rasterizeTriangles(ctx, verts, positions.length / 3, tris, areas, indices.length / 3, hf, rc.walkableClimb)) return fail('the ground could not be read');
    const chf = keep(lib.allocCompactHeightfield(), lib.freeCompactHeightfield);
    if (!lib.buildCompactHeightfield(ctx, rc.walkableHeight, rc.walkableClimb, hf, chf)) return fail('not enough memory');
    const poly = own(new lib.FloatArray());
    for (const m of marks(ww)) {
      poly.copy(m.poly.flatMap(([x, z]) => [x, 0, z]));
      lib.markConvexPolyArea(ctx, poly, m.poly.length, m.lo, m.hi, 0, chf);   // 0 = not walkable; works for any simple outline
    }
    if (!lib.buildDistanceField(ctx, chf) || !lib.buildRegions(ctx, chf, 0, rc.minRegionArea, rc.mergeRegionArea)) return fail('no walkable ground');
    const contours = keep(lib.allocContourSet(), lib.freeContourSet);
    if (!lib.buildContours(ctx, chf, rc.maxSimplificationError, rc.maxEdgeLen, contours, lib.Recast.RC_CONTOUR_TESS_WALL_EDGES)) return fail('no walkable ground');
    const mesh = keep(lib.allocPolyMesh(), lib.freePolyMesh);
    if (!lib.buildPolyMesh(ctx, contours, rc.maxVertsPerPoly, mesh)) return fail('no walkable ground');
    const detail = keep(lib.allocPolyMeshDetail(), lib.freePolyMeshDetail);
    if (!lib.buildPolyMeshDetail(ctx, mesh, chf, rc.detailSampleDist, rc.detailSampleMaxError, detail)) return fail('no walkable ground');
    for (let i = 0; i < mesh.npolys(); i++) { if (mesh.areas(i) === lib.Recast.RC_WALKABLE_AREA) mesh.setAreas(i, 0); mesh.setFlags(i, 1); }
    const params = own(new lib.NavMeshCreateParams());
    params.setPolyMeshCreateParams(mesh); params.setPolyMeshDetailCreateParams(detail);
    params.setWalkableHeight(rc.walkableHeight * rc.ch); params.setWalkableRadius(MARGIN); params.setWalkableClimb(rc.walkableClimb * rc.ch);
    params.setCellSize(rc.cs); params.setCellHeight(rc.ch); params.setBuildBvTree(true);
    const data = lib.createNavMeshData(params);
    if (!data.success) return fail('no walkable ground');
    const navMesh = new lib.NavMesh();
    if (!navMesh.initSolo(data.navMeshData)) return fail('no walkable ground');
    const query = new lib.NavMeshQuery(navMesh, { maxNodes: 8192 });
    return { ok: true, navMesh, query, area, destroy: () => { query.destroy(); navMesh.destroy(); } };
  } catch (e) {
    return fail(e?.message ?? 'unknown problem');
  } finally {
    for (const f of free.reverse()) f();
  }
}

const theThing = (s) => (s ? (s.name ? `“${s.name}”` : `the ${s.noun}`) : 'something');
function reasonFor(ww, a, b) {
  for (const [p, end] of [[b, 'That spot'], [a, 'The start']]) {
    const inside = ww.solids.find((s) => inPoly(p, s.poly) && !sheltered(p, s)) ?? ww.water.find((w) => inPoly(p, w.poly) && under(ww, w, p[0], p[1]));
    if (inside) return `${end} is ${inside.kind === 'water' ? 'in' : 'inside'} ${theThing(inside)}, so there is no walking way there.`;
  }
  const blockers = legBlockers(ww, a, b);
  return `There is no walking way: ${theThing(blockers[blockers.length - 1])} is in the way.`;
}
// Where to step out from under an overhang: just past the nearest side of the box.
function stepOut(ww, p) {
  let at = p;
  for (const s of ww.solids) {
    if (!sheltered(at, s)) continue;
    let best = null;
    for (let i = 0; i < s.poly.length; i++) {
      const a = s.poly[i], b = s.poly[(i + 1) % s.poly.length], dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz;
      const t = l > 0 ? Math.max(0, Math.min(1, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dz) / l)) : 0;
      const q = [a[0] + dx * t, a[1] + dz * t], d = dist(at, q);
      if (!best || d < best.d) best = { q, d };
    }
    if (best && best.d > 1e-6) at = [r3(best.q[0] + ((best.q[0] - at[0]) / best.d) * (MARGIN + 0.15)), r3(best.q[1] + ((best.q[1] - at[1]) / best.d) * (MARGIN + 0.15))];
  }
  return at;
}
// A walkable way from `from` to `to` ([x, z]) on a built mesh: { ok: true, points } (from and to included) or { ok: false, reason }.
export function findRoute(mesh, ww, from, to) {
  const no = () => ({ ok: false, reason: reasonFor(ww, from, to) });
  const snap = (p) => {
    const r = mesh.query.findClosestPoint({ x: p[0], y: ww.heightAt(p[0], p[1]), z: p[1] }, { halfExtents: { x: SNAP, y: 4, z: SNAP } });
    return r.success && r.polyRef && Math.hypot(r.point.x - p[0], r.point.z - p[1]) <= SNAP ? r.point : null;
  };
  const inside = (p) => ww.solids.some((s) => inPoly(p, s.poly) && !sheltered(p, s));
  if (inside(from) || inside(to)) return no();
  const start = stepOut(ww, from), end = stepOut(ww, to);
  const a = snap(start), b = snap(end);
  if (!a || !b) return no();
  const r = mesh.query.computePath(a, b, { halfExtents: { x: 0.2, y: 2, z: 0.2 }, maxPathPolys: 2048, maxStraightPathPoints: 512 });
  if (!r.success || !r.path.length) return no();
  const last = r.path[r.path.length - 1];
  if (Math.hypot(last.x - b.x, last.z - b.z) > 0.3) return no();   // the search stopped short: there is no way through
  const points = [[r3(from[0]), r3(from[1])]];
  const add = (p) => { if (dist(p, points[points.length - 1]) > 0.15 && dist(p, to) > 0.15) points.push(p); };
  for (const q of r.path) add([r3(q.x), r3(q.z)]);
  add(end);
  points.push([r3(to[0]), r3(to[1])]);
  return { ok: true, points };
}

// ---- a whole route ----
function boxDetour(ww, a, b) {   // what the page did before the walking map: shortest way round the upright boxes around things
  const span = bbox([a, b]);
  const boxes = [...ww.solids, ...ww.water.filter((w) => w.surface > 0)].map((s) => bbox(outline(s, a, b)))
    .filter((x) => x.maxX - x.minX < 40 && x.maxZ - x.minZ < 40 && x.maxX > span.minX - 30 && x.minX < span.maxX + 30 && x.maxZ > span.minZ - 30 && x.minZ < span.maxZ + 30).slice(0, 200);
  try { return rerouteAroundBoxes([a, b], boxes, { margin: MARGIN }); } catch { return [a, b]; }
}
// points: the person's points. legs: which legs to look at (indexes of the second point; default all). mesh: (ww, area) => built mesh, or null
// when the library is not there yet. Returns { points, added: [[x,z]...], around: [things], reasons: [text], needsMap }.
export function planRoute(ww, points, { mesh = null, legs = null } = {}) {
  const out = points.length ? [points[0]] : [], added = [], around = new Map(), reasons = [];
  let needsMap = false, built;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const blockers = !legs || legs.has(i) ? legBlockers(ww, a, b) : [];
    let leg = [a, b];
    if (blockers.length) {
      if (mesh) {
        built ??= mesh(ww, walkArea(ww, points));
        const r = built?.ok ? findRoute(built, ww, a, b) : { ok: false, reason: 'The walking map could not be made for this world.' };
        if (r.ok) leg = r.points; else reasons.push(r.reason);
      } else { needsMap = true; leg = boxDetour(ww, a, b); }
      if (leg.length > 2) for (const s of blockers) around.set(s.id, s);
    }
    for (let k = 1; k < leg.length; k++) { out.push(leg[k]); if (k < leg.length - 1) added.push(leg[k]); }
  }
  if (out.length > MAX_POINTS) return { points, added: [], around: [], reasons: ['The walking way has too many turns, so your own line is kept.'], needsMap };
  return { points: out, added, around: [...around.values()], reasons: [...new Set(reasons)], needsMap };
}
// The same for a vehicle (./drive.mjs): on the roads where there are roads, round what stands in the way elsewhere. No walking map is needed.
export function planDrive(world, ww, points, { legs = null } = {}) {
  const solids = [...ww.solids, ...ww.water], segments = roadSegments(world);
  const out = points.length ? [points[0]] : [], added = [], around = new Map(), reasons = [];
  let road = false;
  for (let i = 1; i < points.length; i++) {
    const r = !legs || legs.has(i) ? driveLeg(world, points[i - 1], points[i], solids, segments) : { points: [points[i - 1], points[i]], around: [] };
    road ||= !!r.road;
    if (r.blocked) reasons.push('Something is in the way of the vehicle and there is no way round it.');
    else for (const s of r.around) around.set(s.id, s);
    for (let k = 1; k < r.points.length; k++) { out.push(r.points[k]); if (k < r.points.length - 1) added.push(r.points[k]); }
  }
  if (out.length > MAX_POINTS) return { points, added: [], road: false, around: [], reasons: ['The way has too many turns, so your own line is kept.'] };
  return { points: out, added, road, around: [...around.values()], reasons: [...new Set(reasons)] };
}
export const ROAD_NOTE = 'The vehicle drives along the road.';
// The one status line: "Route goes around 2 buildings (walking map)."
export function routeNote({ around, reasons, needsMap, drive = false }) {
  const parts = [];
  if (around.length) {
    const nouns = new Set(around.map((s) => (BUILDINGS.has(s.kind) ? 'building' : s.noun)));
    const one = nouns.size === 1 ? [...nouns][0] : 'thing';
    const what = one === 'water' ? 'the water' : `${around.length} ${around.length === 1 ? one : one.endsWith('sh') || one.endsWith('s') ? `${one}es` : `${one}s`}`;
    parts.push(drive ? `The vehicle drives around ${what}.` : `Route goes around ${what} (${needsMap ? 'simple detour' : 'walking map'}).`);
  }
  parts.push(...reasons);
  return parts.join(' ');
}

// ---- the automatic part: what a change does to routes ----
export const touchesRoutes = (ops) => ops.some((o) => o && o.layer === 'events' && typeof o.id === 'string' && o.id.startsWith('route~'));
const legText = (a, b) => `${a[0]},${a[1]}>${b[0]},${b[1]}`;
export const cornerText = (castId, p) => `${castId}|${p[0]},${p[1]}`;
// The operations that put `points` in place of the member's route points (its speed stays).
function rewriteOps(world, castId, points) {
  const old = clearRouteOps(world, castId).filter((o) => world.layers.events.items.find((i) => i.id === o.id)?.kind === ROUTE_POINT);
  return [...old, ...points.map((p, i) => ({ op: 'add_item', layer: 'events', id: `route~${castId}~${i}`, kind: ROUTE_POINT, position: [r3(p[0]), 0, r3(p[1])] }))];
}
// Given the world and a batch that is about to be applied: the extra operations (for the same undo step) that make each NEW leg of a
// person's or animal's route walkable. corners: points added before by this function (cornerText), so that removing the last point also
// removes the turns that only led to it. Returns { ops, added, note, needsMap, chosen: [{ castId, points, legs }] } or null.
export function expandRouteOps(world, ops, { mesh = null, internal = false, corners = new Set() } = {}) {
  if (!touchesRoutes(ops)) return null;
  const after = applyOperations(world, ops, { internal });
  const extra = [], added = [], chosen = [], around = [], reasons = [], driven = [], drivenPast = [];
  let needsMap = false, ww = null;
  for (const m of castList(after)) {
    if (!walks(m.kind) && m.kind !== 'vehicle') continue;
    const now = routeOf(after, m.id);
    if (!now || now.points.length < 2) continue;
    const before = routeOf(world, m.id)?.points ?? [];
    const had = new Set(before.slice(1).map((p, i) => legText(before[i], p)));
    const legs = new Set(now.points.map((p, i) => (i && !had.has(legText(now.points[i - 1], p)) ? i : 0)).filter(Boolean));
    let points = now.points;
    // the last point was taken away: the turns that only led to it go too
    if (!legs.size) {
      if (points.length < before.length && points.every((p, i) => p[0] === before[i][0] && p[1] === before[i][1])) {
        let n = points.length;
        while (n > 1 && corners.has(cornerText(m.id, points[n - 1]))) n--;
        if (n < points.length) extra.push(...rewriteOps(after, m.id, points.slice(0, n)));
      }
      continue;
    }
    ww ??= walkWorld(after);
    const drive = m.kind === 'vehicle';
    const plan = drive ? planDrive(after, ww, points, { legs }) : planRoute(ww, points, { mesh, legs });
    needsMap ||= !!plan.needsMap;
    if (drive) { drivenPast.push(...plan.around); if (plan.road) driven.push(ROAD_NOTE); } else around.push(...plan.around);
    reasons.push(...plan.reasons);
    if (plan.needsMap) chosen.push({ castId: m.id, points, legs });
    if (plan.points.length === points.length) continue;
    added.push(...plan.added.map((p) => cornerText(m.id, p)));
    extra.push(...rewriteOps(after, m.id, plan.points));
  }
  const once = (list) => [...new Map(list.map((s) => [s.id, s])).values()];
  const note = [routeNote({ around: once(around), reasons: [...new Set(reasons)], needsMap }), routeNote({ around: once(drivenPast), reasons: [...new Set(driven)], drive: true })].filter(Boolean).join(' ');
  return extra.length || note || needsMap ? { ops: extra, added, note, needsMap, chosen } : null;
}
// The same, once the library is there, for routes that first got a simple detour: rewrite them from the person's own points.
export function refineRouteOps(world, chosen, mesh) {
  const ops = [], added = [], around = [], reasons = [], ww = walkWorld(world);
  for (const c of chosen) {
    const plan = planRoute(ww, c.points, { mesh, legs: c.legs });
    around.push(...plan.around); reasons.push(...plan.reasons);
    const now = routeOf(world, c.castId)?.points ?? [];
    if (JSON.stringify(now) === JSON.stringify(plan.points)) continue;
    added.push(...plan.added.map((p) => cornerText(c.castId, p)));
    ops.push(...rewriteOps(world, c.castId, plan.points));
  }
  return { ops, added, note: routeNote({ around: [...new Map(around.map((s) => [s.id, s])).values()], reasons: [...new Set(reasons)], needsMap: false }) };
}

// Plain warnings for Check shots: a person or animal whose route goes through something solid or into water.
export function walkWarnings(world) {
  const out = [];
  let ww = null;
  for (const m of castList(world)) {
    if (!walks(m.kind) && m.kind !== 'vehicle') continue;
    const r = routeOf(world, m.id);
    if (!r || r.points.length < 2) continue;
    ww ??= walkWorld(world);
    for (let i = 1; i < r.points.length; i++) {
      const [s] = legBlockers(ww, r.points[i - 1], r.points[i], 0);
      if (!s || s.id === 'steep') continue;
      const drive = m.kind === 'vehicle';
      out.push({ code: drive ? 'drives_through' : 'walks_through', level: 'warn', ids: [m.id, s.id], message: `${m.name ?? m.id} ${drive ? 'drives' : 'walks'} through ${theThing(s)}. Move a point of the route so there is a way around it.` });
      break;
    }
  }
  return out;
}
