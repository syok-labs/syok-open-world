// Duplicate: a copy of one thing (a thing on the ground, a cast member or crowd, a camera or an effect) with its own id and name, set beside the
// original on clear ground. Pure: no DOM, no three.js. planCopy() makes one internal `copy_item` operation, so a copy is one Undo step.
import { buildKind, kindDef } from './kinds.mjs';
import { sampleHeight, TERRAIN_ID, TERRAIN_KIND, validateTerrain } from './terrain.mjs';
import { LAYERS } from './world.mjs';
import { itemName } from './editor/viewtools.mjs';

export const COPY_OP = 'copy_item';
const MAX_PLACE = 30, MAX_LONG = 60;   // name lengths: a thing on the ground (ops.mjs), a cast member or camera (cast.mjs)
const GAP = 0.5, RINGS = 8;
const r2 = (v) => Math.round(v * 100) / 100 || 0;
const isVec = (p) => Array.isArray(p) && p.length === 3 && p.every((v) => Number.isFinite(v) && Math.abs(v) <= 100000);
const turn = (x, z, deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; };

// The ground itself (hills, a captured place) and the lines of a plan (walking routes, spoken lines, written actions) are not copied.
export function copyable(layer, it) {
  if (!it || !Array.isArray(it.position) || it.kind === 'terrain' || it.kind === TERRAIN_KIND || it.kind === 'splat' || it.kind === 'area') return false;
  return layer !== 'events' || it.kind === 'effect';
}
// the same words the Outline and the Inspector show
const label = (it) => (!it.name && it.model?.name ? String(it.model.name).replace(/\.[a-z0-9]+$/i, '') : itemName(it));

// ---------- the operation ----------
export function checkCopy(o) {
  const unknown = Object.keys(o).find((k) => !['op', 'layer', 'id', 'newId', 'position', 'name'].includes(k));
  if (unknown) return `unknown field "${unknown}"`;
  if (!LAYERS.includes(o.layer) || typeof o.id !== 'string' || !o.id) return 'copy_item needs layer and id';
  if (typeof o.newId !== 'string' || !o.newId || o.newId.length > 80) return 'copy_item needs newId';
  if (!isVec(o.position)) return 'position must be [x,y,z] numbers';
  if (o.name !== undefined && (typeof o.name !== 'string' || !o.name.trim() || o.name.length > MAX_LONG || /[\u0000-\u001f\u007f]/.test(o.name))) return 'name must be plain text';
  return true;
}
export function applyCopy(world, o, i) {
  const items = world.layers[o.layer].items, it = items.find((x) => x.id === o.id);
  if (!it) throw new Error(`operation ${i}: no item "${o.id}"`);
  if (!copyable(o.layer, it)) throw new Error(`operation ${i}: "${o.id}" cannot be copied`);
  if (LAYERS.some((l) => world.layers[l].items.some((x) => x.id === o.newId))) throw new Error(`operation ${i}: id "${o.newId}" exists`);
  const next = structuredClone(it);
  next.id = o.newId;
  next.position = [...o.position];
  if (o.name !== undefined) next.name = o.name.trim();
  delete next.stand;   // a model standing in for a person stays theirs; the copy is scenery
  // the seat stays with the original: a copy sent to the same spot of the same bench would sit inside them
  if (next.acts) next.acts = next.acts.map(({ on, spot, ...act }) => act);
  if (Array.isArray(next.keyframes)) {   // a camera: every point of its move goes the same way, and its position stays its first point
    const d = next.position.map((v, k) => v - it.position[k]);
    const shift = (p) => (Array.isArray(p) ? p.map((v, k) => r2(v + d[k])) : p);
    next.keyframes = next.keyframes.map((k) => ({ ...k, position: shift(k.position), target: shift(k.target) }));
    next.position = [...next.keyframes[0]?.position ?? next.position];
  }
  items.push(next);
}

// ---------- where it goes ----------
const CAST_RADIUS = { vehicle: 2.4, crowd: 3, person: 0.4 };
const castRadius = (m) => (CAST_RADIUS[m.kind] ?? 0.6) * (m.scale ?? 1);

// The boxes on the ground an item stands on, in its own directions (before turning): [{x0,x1,z0,z1,h}] relative to its position.
function localBoxes(layer, it) {
  if (layer === 'cast') { const r = castRadius(it); return [{ x0: -r, x1: r, z0: -r, z1: r, h: 1.7 }]; }
  if (layer === 'shoot' || it.kind === 'effect') { const r = layer === 'shoot' ? 0.4 : 0.6 * (it.size ?? 1); return [{ x0: -r, x1: r, z0: -r, z1: r, h: 1 }]; }
  if (it.kind === 'ribbon' && Array.isArray(it.path)) {
    const half = (it.width ?? 4) / 2, out = [];
    for (let i = 1; i < it.path.length; i++) {
      const [ax, , az] = it.path[i - 1], [bx, , bz] = it.path[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (half * 2)));
      for (let k = 0; k < n; k++) {
        const x = [ax + ((bx - ax) * k) / n, ax + ((bx - ax) * (k + 1)) / n], z = [az + ((bz - az) * k) / n, az + ((bz - az) * (k + 1)) / n];
        out.push({ x0: Math.min(...x) - half, x1: Math.max(...x) + half, z0: Math.min(...z) - half, z1: Math.max(...z) + half, h: 0.1 });
      }
    }
    return out;
  }
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, h = 0;
  const take = (x, z) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); };
  if (Array.isArray(it.ring)) { for (const [x, z] of it.ring) take(x, z); h = it.y1 ?? 3; }
  else if (Array.isArray(it.size)) { take(-it.size[0] / 2, -it.size[2] / 2); take(it.size[0] / 2, it.size[2] / 2); h = it.size[1]; }   // a rock block
  else if (it.model?.bounds) { const k = it.scale ?? 1, [sx, sy, sz] = it.model.bounds; take((-sx * k) / 2, (-sz * k) / 2); take((sx * k) / 2, (sz * k) / 2); h = sy * k; }
  else {
    let parts = [];
    try { if (kindDef(it.kind)) parts = buildKind(it.kind, it.params); } catch { parts = []; }
    for (const p of parts) {
      const [sx, sy, sz] = p.size, [ox, oy, oz] = p.offset;
      h = Math.max(h, oy + sy / 2);
      if (oy - sy / 2 >= 1.8) continue;   // a roof or a tree crown overhead takes no ground
      take(ox - sx / 2, oz - sz / 2); take(ox + sx / 2, oz + sz / 2);
    }
  }
  if (!(x1 > x0) || !(z1 > z0)) { x0 = -0.5; x1 = 0.5; z0 = -0.5; z1 = 0.5; h ||= 1; }
  return [{ x0, x1, z0, z1, h }];
}
function worldBoxes(layer, it) {
  const deg = Number(it.rotationY ?? it.heading) || 0, [px, , pz] = it.position;
  return localBoxes(layer, it).map((b) => {
    const c = [turn(b.x0, b.z0, deg), turn(b.x1, b.z0, deg), turn(b.x1, b.z1, deg), turn(b.x0, b.z1, deg)];
    return { x0: px + Math.min(...c.map((p) => p[0])), x1: px + Math.max(...c.map((p) => p[0])), z0: pz + Math.min(...c.map((p) => p[1])), z1: pz + Math.max(...c.map((p) => p[1])), h: b.h };
  });
}
const hit = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;

// The first spot beside the original (right, left, front, back, then corners, further out each time) where the copy touches nothing.
// A floor, a road or the sea that the original already stands on is not an obstacle.
function besideSpot(world, layer, it) {
  const deg = Number(it.rotationY ?? it.heading) || 0;
  const local = localBoxes(layer, it);
  const w = Math.max(...local.map((b) => b.x1)) - Math.min(...local.map((b) => b.x0)), d = Math.max(...local.map((b) => b.z1)) - Math.min(...local.map((b) => b.z0));
  if (it.kind === 'ribbon') {   // a road goes parallel to itself, one road and a metre to the side
    const a = it.path[0], b = it.path.at(-1), len = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, side = (it.width ?? 4) + 1;
    return { delta: [((b[2] - a[2]) / len) * side || side, (-(b[0] - a[0]) / len) * side], clear: true };
  }
  if (layer === 'shoot') return { delta: turn(1.5, 0, 0), clear: true };
  const [px, , pz] = it.position;
  const obstacles = [];
  for (const l of ['build', 'ground', 'cast', 'events']) for (const o of world.layers[l].items) {
    if (!copyable(l, o) || o.kind === 'hill_marker') continue;
    for (const b of worldBoxes(l, o)) if (o === it || !(px > b.x0 && px < b.x1 && pz > b.z0 && pz < b.z1)) obstacles.push(b);
  }
  const own = worldBoxes(layer, it);
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  for (let k = 1; k <= RINGS; k++) for (const [sx, sz] of DIRS) {
    const delta = turn(sx * k * (w + GAP), sz * k * (d + GAP), deg);
    const moved = own.map((b) => ({ x0: b.x0 + delta[0], x1: b.x1 + delta[0], z0: b.z0 + delta[1], z1: b.z1 + delta[1] }));
    if (!moved.some((m) => obstacles.some((o) => hit(m, o)))) return { delta, clear: true };
  }
  return { delta: turn(w + GAP, 0, deg), clear: false };
}
function groundAt(world, x, z) {
  const t = world.layers.ground.items.find((g) => g.id === TERRAIN_ID && g.kind === TERRAIN_KIND && !validateTerrain(g));
  if (!t) return 0;
  const [ox, oy, oz] = t.position ?? [0, 0, 0];
  return oy + sampleHeight(t, x - ox, z - oz);
}

// ---------- names ----------
function freeId(world, id) {
  const used = new Set(LAYERS.flatMap((l) => world.layers[l].items.map((x) => x.id)));
  const stem = (id.replace(/[-_ ]?\d+$/, '') || id).slice(0, 70);
  let n = 2;
  while (used.has(`${stem}-${n}`)) n++;
  return `${stem}-${n}`;
}
function freeName(world, layer, name) {
  const max = layer === 'cast' || layer === 'shoot' ? MAX_LONG : MAX_PLACE;
  const used = new Set((layer === 'cast' || layer === 'shoot' ? [layer] : ['build', 'ground']).flatMap((l) => world.layers[l].items.map((x) => String(x.name ?? '').toLowerCase())));
  const base = name.replace(/\s+\d+$/, '') || name;
  for (let n = 2; ; n++) {
    const next = `${base.slice(0, max - String(n).length - 1).trim()} ${n}`;
    if (!used.has(next.toLowerCase())) return next;
  }
}

// { op, id, name, message } for a copy of one item, or { error }.
export function planCopy(world, layer, id) {
  const it = world?.layers?.[layer]?.items?.find((x) => x.id === id);
  if (!it) return { error: 'Click an object first.' };
  if (!copyable(layer, it)) return { error: `${label(it)} cannot be copied. Things on the ground, cast members, cameras and effects can.` };
  const { delta, clear } = besideSpot(world, layer, it);
  const x = r2(it.position[0] + delta[0]), z = r2(it.position[2] + delta[1]);
  const y = layer === 'shoot' ? it.position[1] : r2(it.position[1] + groundAt(world, x, z) - groundAt(world, it.position[0], it.position[2]));
  const newId = freeId(world, id), name = typeof it.name === 'string' && it.name.trim() ? freeName(world, layer, it.name.trim()) : undefined;
  const route = layer === 'cast' && world.layers.events.items.some((e) => e.id.startsWith(`route~${id}~`) || e.cast === id);
  const message = [`Made a copy of ${label(it)}: ${name ?? itemName({ id: newId })}, ${clear ? 'beside it on clear ground' : 'beside it (there was no clear ground, so they may touch)'}.`,
    route ? 'Its walking path and spoken lines stay with the original.' : '', it.acts?.some((a) => a.on) ? 'The seat stays with the original.' : '', 'Undo takes it back.'].filter(Boolean).join(' ');
  return { op: { op: COPY_OP, layer, id, newId, position: [x, y, z], ...(name === undefined ? {} : { name }) }, layer, id: newId, name: name ?? itemName({ id: newId }), message };
}
