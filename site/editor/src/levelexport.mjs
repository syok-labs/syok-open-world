// Game level export (Phase 7, first step): a world -> a small JSON "level manifest" a game engine can read.
// Pure: no network, no DOM, no dependencies. Never throws, never changes the world it is given.
// Units: metres. Axes as in the world file and glTF: x east, y up, z south (right-handed). Angles in degrees.
//   heading: 0 = facing +z, 90 = facing +x (same as cast.mjs). rotationY of a box: degrees about +y, same as the editor.
//
// levelManifest(world) -> { ok: true, manifest, warnings: string[] } or { ok: false, errors: string[] }
// manifest = {
//   format: 'syok-level', version: 1, name, units: 'metres', up: 'y',
//   spawns:    [{ id, kind: 'person'|'vehicle'|'crowd', name?, position:[x,y,z], heading, scale, count?, route?: { points:[[x,z]...], speed } }],
//   cameras:   [{ id, name, position:[x,y,z], target:[x,y,z], focalLength, hfov, vfov, aspect, near, far,       // first keyframe, or a default view
//                 interpolation?, keyframes?: [{ t, position, target, focalLength }] }],                          // the whole move, when there is one
//   spawns also carry look: { height, build, top, bottom, bottomColour, head, headColour, skin, carry } for a person; a collider of a thing
//   that fell or was pushed is the box around it where it comes to rest (approximate, fallen: true)
//   colliders: [{ id, source: 'layer/itemId', shape: 'box', center:[x,y,z], size:[w,h,d], rotationY, approximate? }
//              | { id, source, shape: 'heightfield', origin:[x,y,z], size:[n,n], cell, minHeight, maxHeight, label?: 'captured', approximate?: true }],  // terrain: heights stay in the GLB mesh; label captured = a coarse proxy from a splat's points (src/splatproxy.mjs)
//   walkable:  [{ id, y, polygon:[[x,z]...] (counter-clockwise seen from above, open), holes:[[[x,z]...]...], flat: boolean,
//                 agent: { height, radius, stepUp, maxSlopeDegrees },                 // the walker the holes and the slope limit assume (src/colliderkinds.mjs AGENT)
//                 slope?: { maxDegrees, origin:[x,z], cell, cells:[n,n], rows:[string], triangles:{...} } }],   // only with a height grid; see src/walkgrid.mjs
//   events:    [{ id, kind, position?, params? }],
//   credits:   string[], counts: {...}, truncated: string[]
// }
// "walkable" is navmesh-READY input (one outline and the footprints to cut out of it), not a finished navmesh: the engine or
// recast-navigation-js turns it into one. With a height grid, walkable[].slope says per ground triangle whether its slope is at most 45 degrees and no hole touches it.
// Version stays 1: every addition (agent, slope, several boxes per object, ids like col-build/h1#0) is a new field or a finer list, so a version-1 reader that ignores unknown fields still works.
// Several boxes per object: arch, stairs, bridge, pier, gazebo, bus_stop, swing_set and house (src/colliderkinds.mjs). A box with approximate: true is a rough stand-in (house roof peak, loaded buildings).
// Stated caps: see CAPS. When a cap is hit the list is cut at the cap, `truncated` names it and a warning says so.
import { isDigItem, validateDigItem, digBoxes, toWorld } from './dig.mjs';
import { isEffectItem, validateEffectItem } from './effects.mjs';
import { buildKind } from './kinds.mjs';
import { TERRAIN_KIND, validateTerrain, heightRange } from './terrain.mjs';
import { isCastKind } from './cast.mjs';
import { collectCredits } from './geo.mjs';
import { localBoxes, blocksWalker, AGENT } from './colliderkinds.mjs';
import { slopeData } from './walkgrid.mjs';
import { isModelItem, validateModelItem } from './glbimport.mjs';
import { isActionRow, validateActionRow } from './actions.mjs';
import { restPoses } from './exportrest.mjs';
import { castLooks } from './look.mjs';
import { shapedGround, standY } from './walkgrid.mjs';

export const FORMAT = 'syok-level';
export const VERSION = 1;
export const CAPS = Object.freeze({ spawns: 500, cameras: 100, colliders: 2000, walkable: 50, holes: 500, events: 1000, polygonPoints: 200 });
const FLAT_KINDS = new Set(['road', 'pond', 'hill_marker', 'sea_water', 'rail_track', 'railway_track']);   // never solid blocks (a pond is a hole, a road is walking surface); a bridge is deck, rails and end piers (src/colliderkinds.mjs)
const POND_SIDES = 16;
const DEFAULT_PAD = 5;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r4 = (n) => { const v = Math.round(n * 1e4) / 1e4; return v === 0 ? 0 : v; };
const vec3 = (p) => Array.isArray(p) && p.length === 3 && p.every(isNum);
const items = (world, layer) => (Array.isArray(world?.layers?.[layer]?.items) ? world.layers[layer].items : []);
const baseOf = (it) => (vec3(it?.position) ? it.position : [0, 0, 0]);

function rotXZ(x, z, deg) {   // same as the editor: x' = x cos + z sin, z' = -x sin + z cos
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [x * c + z * s, -x * s + z * c];
}
const rectPoly = (cx, cz, w, d, deg) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => { const [x, z] = rotXZ(sx * w / 2, sz * d / 2, deg); return [r4(cx + x), r4(cz + z)]; });
// Counter-clockwise as seen from above (+y toward the viewer, x east, z south): that is a NEGATIVE shoelace sum in (x, z).
const area2 = (poly) => poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + (p[0] * q[1] - q[0] * p[1]); }, 0);
const ccw = (poly) => (area2(poly) > 0 ? [...poly].reverse() : poly);
const cw = (poly) => (area2(poly) < 0 ? [...poly].reverse() : poly);

// One box (centre, size, rotationY) from the solid parts of a parametric kind; null when the kind is unknown or has no solid part.
function kindBox(it) {
  let parts;
  try { parts = buildKind(it.kind, it.params); } catch { return null; }
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    if (!(p.size[0] > 0 && p.size[1] > 0 && p.size[2] > 0)) continue;   // planes have no thickness
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p.offset[k] - p.size[k] / 2); max[k] = Math.max(max[k], p.offset[k] + p.size[k] / 2); }
  }
  if (!min.every(Number.isFinite)) return null;
  const rotY = isNum(it.rotationY) ? it.rotationY : 0, b = baseOf(it);
  const [cx, cz] = rotXZ((min[0] + max[0]) / 2, (min[2] + max[2]) / 2, rotY);
  return { center: [r4(b[0] + cx), r4(b[1] + (min[1] + max[1]) / 2), r4(b[2] + cz)], size: [r4(max[0] - min[0]), r4(max[1] - min[1]), r4(max[2] - min[2])], rotationY: r4(rotY) };
}

// The several boxes of a multi-box kind (src/colliderkinds.mjs) as world boxes, each with whether it blocks a walker on the ground; null for other kinds.
function kindBoxes(it) {
  const local = localBoxes(it.kind, it.params); if (!local) return null;
  const rotY = isNum(it.rotationY) ? it.rotationY : 0, b = baseOf(it);
  return local.map((l) => {
    const [cx, cz] = rotXZ((l.min[0] + l.max[0]) / 2, (l.min[2] + l.max[2]) / 2, rotY);
    const box = { center: [r4(b[0] + cx), r4(b[1] + (l.min[1] + l.max[1]) / 2), r4(b[2] + cz)], size: [r4(l.max[0] - l.min[0]), r4(l.max[1] - l.min[1]), r4(l.max[2] - l.min[2])], rotationY: r4(rotY), blocks: blocksWalker(l, it.kind), local: l };
    if (l.approximate) box.approximate = true;
    return box;
  });
}
// A box whose footprint lies inside another blocking box of the same object needs no hole of its own (pier posts under the deck).
const insideLocal = (a, b) => a !== b && a.min[0] >= b.min[0] - 1e-9 && a.max[0] <= b.max[0] + 1e-9 && a.min[2] >= b.min[2] - 1e-9 && a.max[2] <= b.max[2] + 1e-9;

// Box from a loaded building (kind 'extrusion'): the box around its footprint, flagged approximate; footprint ring in world metres.
function extrusionBox(it) {
  if (!Array.isArray(it.ring) || it.ring.length < 3 || !it.ring.every((p) => Array.isArray(p) && p.length === 2 && p.every(isNum)) || !isNum(it.y0) || !isNum(it.y1) || !(it.y1 > it.y0)) return null;
  const b = baseOf(it), ring = it.ring.map(([dx, dz]) => [r4(b[0] + dx), r4(b[2] + dz)]);
  const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  return { center: [r4((x0 + x1) / 2), r4((it.y0 + it.y1) / 2), r4((z0 + z1) / 2)], size: [r4(x1 - x0), r4(it.y1 - it.y0), r4(z1 - z0)], rotationY: 0, ring };
}

function capList(list, cap, name, truncated, warnings) {
  if (list.length <= cap) return list;
  truncated.push(name); warnings.push(`${name}: ${list.length} found, only the first ${cap} are written.`);
  return list.slice(0, cap);
}
function simplifyRing(ring, cap) {   // keep at most cap points, evenly spaced, so a huge outline cannot make a huge file
  if (ring.length <= cap) return ring;
  return Array.from({ length: cap }, (_, i) => ring[Math.floor((i * ring.length) / cap)]);
}

function routeOfCast(world, castId) {
  const p = `route~${castId}~`, evs = items(world, 'events').filter((i) => typeof i?.id === 'string' && i.id.startsWith(p) && /^(\d+|speed)$/.test(i.id.slice(p.length)));
  const pts = evs.filter((i) => i.kind === 'route_point' && vec3(i.position)).sort((a, b) => Number(a.id.slice(p.length)) - Number(b.id.slice(p.length)));
  if (!pts.length) return null;
  const sp = evs.find((i) => i.kind === 'route_speed');
  return { points: pts.map((i) => [r4(i.position[0]), r4(i.position[2])]), speed: sp && vec3(sp.position) ? r4(sp.position[0]) : 1.4,
    ...(sp && vec3(sp.position) && sp.position[1] > 0 ? { start: r4(sp.position[1]) } : {}) };   // seconds the cast waits before setting off
}

export function levelManifest(world) {
  try {
    if (!world || typeof world !== 'object' || !world.layers || typeof world.layers !== 'object') return { ok: false, errors: ['This is not a world file (no layers).'] };
    const warnings = [], truncated = [], skippedList = [];
    const name = typeof world.name === 'string' && world.name ? world.name : 'Untitled';

    // ---- spawns (cast) ----
    let spawns = [], looks = new Map();
    try { looks = castLooks(items(world, 'cast')); } catch { /* damaged cast: written without looks */ }
    const ground = shapedGround(world);
    for (const m of items(world, 'cast')) {
      if (!m || !isCastKind(m.kind) || typeof m.id !== 'string' || !vec3(m.position)) { if (m?.id) skippedList.push(`cast/${m.id}`); continue; }
      const s = { id: m.id, kind: m.kind, position: [m.position[0], standY(ground, m.position), m.position[2]].map(r4), heading: isNum(m.heading) ? r4(((m.heading % 360) + 360) % 360) : 0, scale: isNum(m.scale) ? r4(m.scale) : 1 };
      if (typeof m.name === 'string' && m.name) s.name = m.name.slice(0, 60);
      if (m.kind === 'crowd' && Number.isInteger(m.count)) s.count = m.count;
      const route = routeOfCast(world, m.id); if (route) s.route = route;
      if (m.kind === 'person' && looks.has(m.id)) s.look = { ...looks.get(m.id) };   // build, height and clothes, as drawn in the editor
      spawns.push(s);
    }
    spawns = capList(spawns, CAPS.spawns, 'spawns', truncated, warnings);

    // ---- cameras ----
    let cameras = [];
    for (const c of items(world, 'shoot')) {
      if (!c || c.kind !== 'camera' || typeof c.id !== 'string') continue;
      const k = Array.isArray(c.keyframes) && c.keyframes.length ? c.keyframes[0] : null;
      const position = k && vec3(k.position) ? k.position : [0, 1.6, 10], target = k && vec3(k.target) ? k.target : [0, 1.6, 0];
      const fl = isNum(c.focalLength) ? c.focalLength : 35;
      const move = Array.isArray(c.keyframes) && c.keyframes.length > 1
        ? { interpolation: c.interpolation === 'ease' ? 'ease' : 'linear', keyframes: c.keyframes.filter((f) => f && isNum(f.t) && vec3(f.position) && vec3(f.target)).map((f) => ({ t: r4(f.t), position: f.position.map(r4), target: f.target.map(r4), focalLength: r4(isNum(f.focalLength) ? f.focalLength : fl) })) } : {};
      cameras.push({ id: c.id, name: typeof c.name === 'string' && c.name ? c.name : c.id, position: position.map(r4), target: target.map(r4), focalLength: r4(fl),
        hfov: isNum(c.hfov) ? r4(c.hfov) : null, vfov: isNum(c.vfov) ? r4(c.vfov) : null, aspect: isNum(c.aspect) ? r4(c.aspect) : null, near: isNum(c.near) ? c.near : 0.1, far: isNum(c.far) ? c.far : 1000,
        ...move,
        ...(c.rig && typeof c.rig === 'object' ? { rig: structuredClone(c.rig) } : {}) });   // follow and hand-held settings: position and target above are before them
    }
    cameras = capList(cameras, CAPS.cameras, 'cameras', truncated, warnings);

    // ---- colliders, obstacle footprints, ground ----
    let colliders = [];
    const obstacles = [];    // footprints (open polygons, world x/z) to cut out of the walkable area
    let terrain = null, terrainItem = null, hill = false;
    for (const it of items(world, 'ground')) {
      if (!it || typeof it.id !== 'string') continue;
      if (it.kind === TERRAIN_KIND) {
        if (validateTerrain(it)) { warnings.push(`ground/${it.id}: the height grid is damaged, so it is left out.`); continue; }
        if (!terrain) { terrain = it; terrainItem = it; } else warnings.push(`ground/${it.id}: only the first height grid is used.`);
      } else if (it.kind === 'pond') {
        let r = 5; try { r = Math.max(...buildKind('pond', it.params).map((p) => p.size[0])) / 2; } catch { /* default radius */ }
        const b = baseOf(it);
        obstacles.push({ source: `ground/${it.id}`, polygon: Array.from({ length: POND_SIDES }, (_, i) => { const a = (i / POND_SIDES) * 2 * Math.PI; return [r4(b[0] + Math.cos(a) * r), r4(b[2] - Math.sin(a) * r)]; }) });
      } else if (it.kind === 'sea_water') {   // open water is a hole in the walkable ground, like a pond
        const [w, , d] = buildKind('sea_water', it.params)[0].size, b = baseOf(it);
        obstacles.push({ source: `ground/${it.id}`, polygon: rectPoly(b[0], b[2], w, d, isNum(it.rotationY) ? it.rotationY : 0) });
      } else if (it.kind === 'hill_marker') hill = true;
    }
    if (items(world, 'ground').some((it) => it?.kind === 'area')) warnings.push('Water, parks and pavements from the map are left out of this file, and mapped water is not a hole in the walkable ground.');
    for (const layer of ['build', 'ground']) for (const it of items(world, layer)) {
      if (!it || typeof it.id !== 'string' || it.kind === TERRAIN_KIND) continue;
      if (layer === 'ground' && it.kind !== 'extrusion') continue;
      const source = `${layer}/${it.id}`;
      if (it.kind === 'extrusion') {
        const e = extrusionBox(it); if (!e) { skippedList.push(source); continue; }
        colliders.push({ id: `col-${source}`, source, shape: 'box', center: e.center, size: e.size, rotationY: 0, approximate: true });
        obstacles.push({ source, polygon: simplifyRing(e.ring, CAPS.polygonPoints) });
        continue;
      }
      if (it.kind === 'ribbon') continue;   // flat road from map data: walking surface, not an obstacle
      if (isModelItem(it)) {   // an imported model: one box around it. A stand-in for a person is that person's spawn, not an obstacle.
        if (it.stand && spawns.some((s) => s.id === it.stand)) continue;
        if (validateModelItem(it) || !it.model.bounds) { skippedList.push(source); continue; }
        const k = isNum(it.scale) ? it.scale : 1, size = it.model.bounds.map((v) => r4(v * k)), b0 = baseOf(it), rotY = r4(isNum(it.rotationY) ? it.rotationY : 0);
        const center = [r4(b0[0]), r4(b0[1] + size[1] / 2), r4(b0[2])];
        colliders.push({ id: `col-${source}`, source, shape: 'box', center, size, rotationY: rotY, approximate: true });
        obstacles.push({ source, polygon: rectPoly(center[0], center[2], size[0], size[2], rotY) });
        continue;
      }
      if (isDigItem(it)) {   // a rock block: a stand-in of boxes that leaves the caves and tunnels open (src/dig.mjs)
        if (validateDigItem(it)) { skippedList.push(source); continue; }
        const turned = r4(isNum(it.rotationY) ? it.rotationY : 0);
        digBoxes(it).forEach((b, n) => {
          const center = toWorld(it, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2).map(r4), size = [r4(b.x1 - b.x0), r4(b.y1 - b.y0), r4(b.z1 - b.z0)];
          colliders.push({ id: `col-${source}#${n}`, source, shape: 'box', center, size, rotationY: turned, approximate: true });
          if (b.y0 === 0) obstacles.push({ source, polygon: rectPoly(center[0], center[2], size[0], size[2], turned) });
        });
        continue;
      }
      if (FLAT_KINDS.has(it.kind)) continue;
      const multi = kindBoxes(it);
      if (multi) {
        const blockers = multi.filter((m) => m.blocks);
        multi.forEach((m, n) => {
          const c = { id: `col-${source}${multi.length > 1 ? `#${n}` : ''}`, source, shape: 'box', center: m.center, size: m.size, rotationY: m.rotationY };
          if (m.approximate) c.approximate = true;
          colliders.push(c);
          if (m.blocks && !blockers.some((o) => insideLocal(m.local, o.local))) obstacles.push({ source, polygon: rectPoly(m.center[0], m.center[2], m.size[0], m.size[2], m.rotationY) });
        });
        continue;
      }
      const b = kindBox(it); if (!b) { skippedList.push(source); continue; }
      colliders.push({ id: `col-${source}`, source, shape: 'box', center: b.center, size: b.size, rotationY: b.rotationY });
      obstacles.push({ source, polygon: rectPoly(b.center[0], b.center[2], b.size[0], b.size[2], b.rotationY) });
    }
    // ---- things that fall or are pushed: their boxes and footprints where they come to rest ----
    let rests = new Map();
    try { rests = restPoses(world); } catch { warnings.push('The fallen positions could not be read, so things are written where they were placed.'); }
    if (rests.size) {
      const stood = new Set(obstacles.map((o) => o.source)), floor = terrain ? baseOf(terrain)[1] : 0;
      for (let i = obstacles.length - 1; i >= 0; i--) if (rests.has(obstacles[i].source)) obstacles.splice(i, 1);
      for (const c of colliders) {
        const rest = rests.get(c.source); if (!rest) continue;
        const corners = [];
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
          const [x, z] = rotXZ(sx * c.size[0] / 2, sz * c.size[2] / 2, c.rotationY);
          corners.push(rest.move([c.center[0] + x, c.center[1] + sy * c.size[1] / 2, c.center[2] + z]));
        }
        const lo = [0, 1, 2].map((k) => Math.min(...corners.map((p) => p[k]))), hi = [0, 1, 2].map((k) => Math.max(...corners.map((p) => p[k])));
        Object.assign(c, { center: lo.map((v, k) => r4((v + hi[k]) / 2)), size: lo.map((v, k) => r4(hi[k] - v)), rotationY: 0, approximate: true, fallen: true });
        if (stood.has(c.source) && lo[1] < floor + AGENT.height) obstacles.push({ source: c.source, polygon: rectPoly(c.center[0], c.center[2], c.size[0], c.size[2], 0) });
      }
      warnings.push(`${rests.size} thing${rests.size === 1 ? ' that falls is' : 's that fall are'} written where ${rests.size === 1 ? 'it comes' : 'they come'} to rest, as a box around it.`);
    }

    const splat = items(world, 'ground').find((x) => x && x.kind === 'splat');
    if (terrain) {
      const o = baseOf(terrain), { min, max } = heightRange(terrain);
      const field = { id: `col-ground/${terrain.id}`, source: `ground/${terrain.id}`, shape: 'heightfield', origin: o.map(r4), size: [terrain.size, terrain.size], cell: r4(terrain.cell), minHeight: r4(min), maxHeight: r4(max) };
      if (terrain.label === 'captured') {   // a coarse proxy from a captured splat's points (src/splatproxy.mjs): say so in the file
        field.label = 'captured'; field.approximate = true;
        warnings.push(`ground/${terrain.id}: this ground is a coarse proxy made from the centre points of a captured splat (cell ${r4(terrain.cell)} m, one height per cell). It has no walls, ceilings or overhangs and was not measured against the real place.`);
      }
      colliders.unshift(field);
      if (max - min > 0.05) hill = true;
    }
    colliders = capList(colliders, CAPS.colliders, 'colliders', truncated, warnings);

    // ---- walkable area: one outline plus the footprints to cut out ----
    let outline, y = 0, source;
    if (terrain) {
      const e = (terrain.size - 1) * terrain.cell, o = baseOf(terrain);
      outline = [[o[0], o[2]], [o[0] + e, o[2]], [o[0] + e, o[2] + e], [o[0], o[2] + e]]; y = r4(o[1]); source = `ground/${terrain.id}`;
    } else {
      const pts = [...spawns.map((s) => [s.position[0], s.position[2]]), ...obstacles.flatMap((o) => o.polygon)];
      let x0 = -20, x1 = 20, z0 = -20, z1 = 20;
      if (pts.length) { x0 = Math.min(...pts.map((p) => p[0])) - DEFAULT_PAD; x1 = Math.max(...pts.map((p) => p[0])) + DEFAULT_PAD; z0 = Math.min(...pts.map((p) => p[1])) - DEFAULT_PAD; z1 = Math.max(...pts.map((p) => p[1])) + DEFAULT_PAD; }
      outline = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]; source = 'bounds';
      warnings.push('There is no height grid, so the walkable area is a flat box around everything, with a 5 m margin.');
    }
    const holes = capList(obstacles.map((o) => cw(o.polygon.map((p) => [r4(p[0]), r4(p[1])]))).filter((h) => h.length >= 3), CAPS.holes, 'holes', truncated, warnings);
    const walkable = [{ id: 'walk-1', source, y, polygon: ccw(outline.map((p) => [r4(p[0]), r4(p[1])])), holes, flat: !hill, agent: { ...AGENT } }];
    if (terrain) {
      const o = baseOf(terrain), slope = slopeData(terrain, [o[0], o[2]], holes);
      if (slope) walkable[0].slope = slope;
    }
    if (hill) warnings.push(walkable[0].slope ? `The ground has hills or a hill marker. Walkable triangles are in walkable[0].slope (at most ${walkable[0].slope.maxDegrees} degrees); heights stay in the GLB mesh.` : 'The ground has hills or a hill marker. The walkable area is written flat; a real navmesh must be built from the ground mesh in the GLB.');

    // ---- events (route points are already part of their spawn) ----
    let events = [];
    for (const ev of items(world, 'events')) {
      if (!ev || typeof ev.id !== 'string' || typeof ev.kind !== 'string') continue;
      if (ev.kind === 'route_point' || ev.kind === 'route_speed' || ev.kind.startsWith('library_')) continue;
      const e = { id: ev.id, kind: ev.kind };
      if (vec3(ev.position)) e.position = ev.position.map(r4);
      if (isActionRow(ev) && !validateActionRow(ev)) Object.assign(e, { cast: ev.cast, start: ev.start, end: ev.end, text: ev.text });   // what a person does, and when
      if (ev.params && typeof ev.params === 'object' && !Array.isArray(ev.params)) { const p = {}; for (const [k, v] of Object.entries(ev.params).slice(0, 20)) if (isNum(v) || typeof v === 'string' || typeof v === 'boolean') p[k] = typeof v === 'string' ? v.slice(0, 200) : v; e.params = p; }
      if (isEffectItem(ev) && !validateEffectItem(ev)) Object.assign(e, { effect: ev.effect, size: ev.size, start: ev.start, length: ev.length, loop: ev.loop });   // a game plays its own fire or blast here
      events.push(e);
    }
    events = capList(events, CAPS.events, 'events', truncated, warnings);

    if (skippedList.length) warnings.push(`Left out (not understood): ${skippedList.slice(0, 10).join(', ')}${skippedList.length > 10 ? ` and ${skippedList.length - 10} more` : ''}.`);
    if (splat && !(terrain && terrain.label === 'captured')) warnings.push('The world has a captured place (a splat), but it has no collision proxy, so nothing in the level can stand on it or hide behind it. Make one in the Captured panel.');
    if (splat) warnings.push('The captured splat file itself is not in this level file; only the proxy, if there is one, is.');
    if (!spawns.length) warnings.push('There is no cast, so the level has no spawn points.');
    let credits = []; try { credits = collectCredits(world).filter((c) => typeof c === 'string'); } catch { credits = []; }
    const manifest = { format: FORMAT, version: VERSION, name, units: 'metres', up: 'y', spawns, cameras, colliders, walkable, events, credits,
      counts: { spawns: spawns.length, cameras: cameras.length, colliders: colliders.length, walkable: walkable.length, holes: holes.length, events: events.length }, truncated };
    return { ok: true, manifest, warnings };
  } catch (e) {
    return { ok: false, errors: [`The level could not be built: ${e?.message ?? 'unknown problem'}`] };
  }
}

// Text of the manifest (stable key order, two-space indent) and a file name. Never throws.
export function levelFile(world) {
  const r = levelManifest(world);
  if (!r.ok) return r;
  const slug = (String(r.manifest.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'world');
  return { ok: true, text: JSON.stringify(r.manifest, null, 2) + '\n', filename: `${slug}.level.json`, warnings: r.warnings, counts: r.manifest.counts };
}
