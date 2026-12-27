// Interiors: lay out one rectangular room (walls, doors, windows, furniture) from fixed rules.
// Pure and deterministic: no AI call, no network, no randomness. Same input, same output.
// Units are metres. The room is centred on its origin: x from -width/2 to width/2, z from -depth/2 to depth/2.
// Walls are named by where they stand: north is z = -depth/2, south is z = +depth/2, west is x = -width/2, east is x = +width/2.
// A door or window `offset` is the distance in metres along its wall from the wall's first corner
// (north and south: from the west end; west and east: from the north end) to the CENTRE of the opening.
// Every placed piece is an existing kind from kinds.mjs (wall, door, window_frame, plus the furniture kinds), as plain items.
import { kindDef } from './kinds.mjs';

export const STYLES = ['living', 'bedroom', 'kitchen', 'office'];
export const WALLS = ['north', 'east', 'south', 'west'];
export const LIMITS = { size: [2.5, 20], height: [2, 6], doors: 4, windows: 6, doorWidth: [0.7, 2], windowWidth: [0.4, 3] };
export const DEFAULT_DOOR_WIDTH = 1;
export const DEFAULT_WINDOW_WIDTH = 1.2;
const WALL_THICK = 0.2;       // the wall kind's minimum thickness
const INSET = 0.12;           // furniture stays this far inside the wall line (half the wall plus a small gap)
const GAP = 0.05;             // minimum gap between two pieces of furniture
const DOOR_SIDE = 0.2;        // keep-out beside a door opening
const DOOR_DEPTH = 1.1;       // keep-out depth in front of a door, from the wall line
const WINDOW_SILL = 0.9;
const PANE_OUT = WALL_THICK / 2 + 0.01;   // a window pane stands just proud of the wall, so the wall does not hide its glass
const TALL = WINDOW_SILL;   /* a piece taller than the sill may not stand in front of a window */
const STEP = 0.25;
const r3 = (v) => Math.round(v * 1000) / 1000;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const wallLen = (room, wall) => (wall === 'north' || wall === 'south' ? room.width : room.depth);

// ---- input check: returns an error text, or null when the room is usable ----
export function checkRoom(room) {
  if (!room || typeof room !== 'object' || Array.isArray(room)) return 'room must be an object';
  const known = ['width', 'depth', 'height', 'style', 'doors', 'windows'];
  const bad = Object.keys(room).find((k) => !known.includes(k));
  if (bad) return `room has no field "${bad}" (allowed: ${known.join(', ')})`;
  for (const [k, [lo, hi]] of [['width', LIMITS.size], ['depth', LIMITS.size], ['height', LIMITS.height]]) {
    if (!isNum(room[k])) return `room ${k} must be a finite number`;
    if (room[k] < lo || room[k] > hi) return `room ${k} must be between ${lo} and ${hi} metres`;
  }
  if (!STYLES.includes(room.style)) return `room style must be one of ${STYLES.join(', ')}`;
  const doors = room.doors ?? [], windows = room.windows ?? [];
  if (!Array.isArray(doors) || !Array.isArray(windows)) return 'doors and windows must be lists';
  if (doors.length > LIMITS.doors) return `at most ${LIMITS.doors} doors`;
  if (windows.length > LIMITS.windows) return `at most ${LIMITS.windows} windows`;
  const spans = { north: [], east: [], south: [], west: [] };
  for (const [list, what, [wlo, whi], def] of [[doors, 'door', LIMITS.doorWidth, DEFAULT_DOOR_WIDTH], [windows, 'window', LIMITS.windowWidth, DEFAULT_WINDOW_WIDTH]]) {
    for (const [i, o] of list.entries()) {
      if (!o || typeof o !== 'object' || Array.isArray(o)) return `${what} ${i} must be an object`;
      const extra = Object.keys(o).find((k) => !['wall', 'offset', 'width'].includes(k));
      if (extra) return `${what} ${i} has no field "${extra}" (allowed: wall, offset, width)`;
      if (!WALLS.includes(o.wall)) return `${what} ${i}: wall must be one of ${WALLS.join(', ')}`;
      if (!isNum(o.offset)) return `${what} ${i}: offset must be a finite number`;
      const w = o.width ?? def;
      if (!isNum(w) || w < wlo || w > whi) return `${what} ${i}: width must be between ${wlo} and ${whi} metres`;
      const len = wallLen(room, o.wall), a = o.offset - w / 2, b = o.offset + w / 2;
      if (a < INSET || b > len - INSET) return `${what} ${i}: does not fit on the ${o.wall} wall (${len} m long)`;
      for (const [s, e, other] of spans[o.wall]) if (a < e + 0.05 && b > s - 0.05) return `${what} ${i} touches ${other} on the ${o.wall} wall`;
      spans[o.wall].push([a, b, `${what} ${i}`]);
    }
  }
  return null;
}

// ---- geometry helpers ----
// Frame of a wall: where the wall line is, which way is inside, rotation of a piece that backs onto it and faces into the room.
const FRAME = { north: { rot: 0, ax: 'x', fixed: -1, inward: [0, 1] }, south: { rot: 180, ax: 'x', fixed: 1, inward: [0, -1] },
  west: { rot: 90, ax: 'z', fixed: -1, inward: [1, 0] }, east: { rot: 270, ax: 'z', fixed: 1, inward: [-1, 0] } };
// Point on a wall: `along` metres from its first corner, `inside` metres into the room. Local room coordinates.
function onWall(room, wall, along, inside) {
  const f = FRAME[wall];
  if (f.ax === 'x') return [-room.width / 2 + along, f.fixed * room.depth / 2 + f.inward[1] * inside];
  return [f.fixed * room.width / 2 + f.inward[0] * inside, -room.depth / 2 + along];
}
const rectAt = (cx, cz, w, d) => ({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2 });
const hit = (a, b, m = 0) => a.x0 < b.x1 + m && a.x1 > b.x0 - m && a.z0 < b.z1 + m && a.z1 > b.z0 - m;
const grow = (r, m) => ({ x0: r.x0 - m, x1: r.x1 + m, z0: r.z0 - m, z1: r.z1 + m });
// Footprint (x extent, z extent) of a piece of furniture, from its params. Test: equals the real extent of the parts.
const FOOT = { bed: (p) => [p.width, p.length], sofa: (p) => [p.width, p.depth], table: (p) => [p.width, p.depth], chair: (p) => [p.size, p.size],
  desk: (p) => [p.width, p.depth], shelf: (p) => [p.width, p.depth], counter: (p) => [p.length, p.depth] };
export const FURNITURE_KINDS = Object.keys(FOOT);
const heightOf = (kind, p) => (kind === 'bed' ? p.height + 0.5 : kind === 'chair' ? p.height : p.height);

// Keep-out rectangles: in front of every door, and in front of every window (only tall pieces are stopped by those).
function zones(room) {
  const door = [], win = [];
  for (const d of room.doors ?? []) {
    const w = d.width ?? DEFAULT_DOOR_WIDTH, a = d.offset - w / 2 - DOOR_SIDE, b = d.offset + w / 2 + DOOR_SIDE;
    door.push(wallStrip(room, d.wall, a, b, DOOR_DEPTH));
  }
  for (const d of room.windows ?? []) {
    const w = d.width ?? DEFAULT_WINDOW_WIDTH;
    win.push(wallStrip(room, d.wall, d.offset - w / 2, d.offset + w / 2, 0.45));
  }
  return { door, win };
}
function wallStrip(room, wall, a, b, depth) {
  const [x0, z0] = onWall(room, wall, a, 0), [x1, z1] = onWall(room, wall, b, depth);
  return { x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1) };
}
// Walls to try, far side from the first door first, then round the room.
function wallOrder(room) {
  const d = (room.doors ?? [])[0];
  if (!d) return ['north', 'east', 'south', 'west'];
  const start = (WALLS.indexOf(d.wall) + 2) % 4;
  return [0, 1, 2, 3].map((i) => WALLS[(start + i) % 4]);
}

// ---- the layout ----
// Returns { items, skipped }. items: [{ role, layer:'build', kind, params?, position:[x,y,z], rotationY }] in local room coordinates (y = 0 is the floor).
// skipped: pieces the style wanted but that did not fit, each with a plain reason.
export function layoutRoom(room) {
  const err = checkRoom(room);
  if (err) throw new Error(err);
  const items = [];
  const hw = room.width / 2 - INSET, hd = room.depth / 2 - INSET;
  const { door: doorZ, win: winZ } = zones(room);
  const placed = [];          // { rect }
  const skipped = [];
  const inside = (r) => r.x0 >= -hw - 1e-9 && r.x1 <= hw + 1e-9 && r.z0 >= -hd - 1e-9 && r.z1 <= hd + 1e-9;
  const free = (r, kind, p, clear = 0) => inside(r) && !doorZ.some((z) => hit(r, z)) && !placed.some((q) => hit(grow(r, clear), q, GAP - 1e-6))
    && !(heightOf(kind, p) > TALL && winZ.some((z) => hit(r, z)));
  const commit = (role, kind, p, cx, cz, rot) => {
    const [fw, fd] = FOOT[kind](p), swap = rot === 90 || rot === 270;
    const r = rectAt(cx, cz, swap ? fd : fw, swap ? fw : fd);
    placed.push(r);
    items.push({ role, layer: 'build', kind, params: { ...p }, position: [r3(cx), 0, r3(cz)], rotationY: rot });
    return { rect: r, cx, cz, rot, fw, fd };
  };
  const make = (kind, over = {}) => { const k = kindDef(kind); const p = Object.fromEntries(k.params.map((s) => [s.name, s.default])); return { ...p, ...over }; };
  const sized = (kind, over) => { const p = make(kind, over); for (const s of kindDef(kind).params) p[s.name] = Math.min(s.max, Math.max(s.min, p[s.name])); return p; };

  // Put a piece with its back on a wall, first fitting spot: walls in order, positions from the middle outwards (or from a corner).
  const onAWall = (role, kind, p, { walls = wallOrder(room), from = 'middle' } = {}) => {
    const [fw, fd] = FOOT[kind](p);
    for (const wall of walls) {
      const len = wallLen(room, wall), lo = INSET + fw / 2, hi = len - INSET - fw / 2;
      if (hi < lo - 1e-9) continue;
      const slots = [];
      for (let a = lo; a <= hi + 1e-9; a += STEP) slots.push(r3(a));
      if (slots[slots.length - 1] < hi - 1e-9) slots.push(r3(hi));
      if (from === 'middle') slots.sort((x, y) => Math.abs(x - len / 2) - Math.abs(y - len / 2) || x - y);
      for (const a of slots) {
        const [cx, cz] = onWall(room, wall, a, INSET + fd / 2), f = FRAME[wall];
        const swap = f.rot === 90 || f.rot === 270;
        const r = rectAt(cx, cz, swap ? fd : fw, swap ? fw : fd);
        if (free(r, kind, p)) return commit(role, kind, p, cx, cz, f.rot);
      }
    }
    skipped.push({ role, kind, reason: 'no free spot that keeps doors and windows clear' });
    return null;
  };
  // Put a piece in front of another one, facing the same way (`face` 'same') or facing it ('toward').
  const before = (role, kind, p, anchor, { gap = GAP, face = 'same', shifts = [0] } = {}) => {
    if (!anchor) { skipped.push({ role, kind, reason: 'its neighbour was not placed' }); return null; }
    const [fw, fd] = FOOT[kind](p);
    const rot = face === 'same' ? anchor.rot : (anchor.rot + 180) % 360;
    const a = anchor.rot * Math.PI / 180, fx = Math.sin(a), fz = Math.cos(a), sx = Math.cos(a), sz = -Math.sin(a);
    const swap = rot === 90 || rot === 270;
    const need = (swap ? fw : fd);
    for (const g of Array.isArray(gap) ? gap : [gap]) for (const sh of shifts) {
      const off = anchor.fd / 2 + g + need / 2;
      const cx = anchor.cx + fx * off + sx * sh, cz = anchor.cz + fz * off + sz * sh;
      const r = rectAt(cx, cz, swap ? fd : fw, swap ? fw : fd);
      if (free(r, kind, p)) return commit(role, kind, p, cx, cz, rot);
    }
    skipped.push({ role, kind, reason: 'no free space in front of its neighbour' });
    return null;
  };
  // Put a piece in the open floor, nearest the middle first, with `clear` metres of walking space around it.
  const inTheOpen = (role, kind, p, clear = 0.6) => {
    const [fw, fd] = FOOT[kind](p), spots = [];
    for (let x = -hw + fw / 2; x <= hw - fw / 2 + 1e-9; x += STEP) for (let z = -hd + fd / 2; z <= hd - fd / 2 + 1e-9; z += STEP) spots.push([r3(x), r3(z)]);
    spots.sort((a, b) => (a[0] ** 2 + a[1] ** 2) - (b[0] ** 2 + b[1] ** 2) || a[0] - b[0] || a[1] - b[1]);
    for (const [x, z] of spots) { const r = rectAt(x, z, fw, fd); if (free(r, kind, p, clear)) return commit(role, kind, p, x, z, 0); }
    skipped.push({ role, kind, reason: 'not enough open floor' });
    return null;
  };
  // Chairs on the free sides of a table, each facing it.
  const chairsAround = (table, n, p) => {
    if (!table) { for (let i = 0; i < n; i++) skipped.push({ role: 'chair', kind: 'chair', reason: 'its table was not placed' }); return; }
    const s = p.size, sides = [[0, -1, 0], [0, 1, 180], [-1, 0, 270], [1, 0, 90]];
    const r = table.rect; let put = 0;
    for (const [dx, dz, rot] of sides) {
      if (put >= n) break;
      const cx = dx ? (dx < 0 ? r.x0 - GAP - s / 2 : r.x1 + GAP + s / 2) : (r.x0 + r.x1) / 2, cz = dz ? (dz < 0 ? r.z0 - GAP - s / 2 : r.z1 + GAP + s / 2) : (r.z0 + r.z1) / 2;
      const c = rectAt(cx, cz, s, s);
      if (free(c, 'chair', p)) { commit('chair', 'chair', p, cx, cz, rot); put++; }
    }
    for (; put < n; put++) skipped.push({ role: 'chair', kind: 'chair', reason: 'no free side of the table' });
  };

  const big = room.width >= 4.5 && room.depth >= 4.5;
  if (room.style === 'living') {
    const sofa = onAWall('sofa', 'sofa', sized('sofa', { width: Math.min(2.4, room.width - 1.5) }));
    before('coffee table', 'table', sized('table', { width: 1, depth: 0.6, height: 0.45 }), sofa, { gap: [0.45, 0.6, 0.35] });
    onAWall('bookshelf', 'shelf', sized('shelf'), { walls: wallOrder(room).slice().reverse() });
    if (big) onAWall('bookshelf', 'shelf', sized('shelf', { width: 0.8 }), { walls: wallOrder(room).slice().reverse() });
    onAWall('armchair', 'chair', sized('chair', { size: 0.6 }), { from: 'start' });
  } else if (room.style === 'bedroom') {
    const bed = onAWall('bed', 'bed', sized('bed'));
    onAWall('wardrobe', 'shelf', sized('shelf', { width: 1.2, depth: 0.55, height: 2.1 }), { from: 'start', walls: wallOrder(room).slice(1).concat(wallOrder(room)[0]) });
    if (bed) {
      const desk = onAWall('desk', 'desk', sized('desk', { width: 1.1 }), { from: 'start', walls: wallOrder(room).slice().reverse() });
      before('desk chair', 'chair', sized('chair'), desk, { face: 'toward', gap: [0.05, 0.3] });
    }
  } else if (room.style === 'kitchen') {
    const run = Math.min(3.6, room.width - 1.4);
    const c1 = onAWall('counter', 'counter', sized('counter', { length: run }), { from: 'start' });
    const c2 = onAWall('counter', 'counter', sized('counter', { length: Math.min(2.4, room.depth - 1.8) }), { from: 'start', walls: wallOrder(room).filter((w) => w === 'east' || w === 'west').concat(wallOrder(room).filter((w) => w === 'north' || w === 'south')) });
    onAWall('cupboard', 'shelf', sized('shelf', { width: 0.9, depth: 0.5, height: 2.1 }), { from: 'start', walls: wallOrder(room).slice().reverse() });
    if (big) { const t = inTheOpen('dining table', 'table', sized('table', { width: 1.2, depth: 0.8 })); chairsAround(t, 4, sized('chair')); }
    void c1; void c2;
  } else {
    const desk = onAWall('desk', 'desk', sized('desk', { width: Math.min(1.6, room.width - 1.4) }));
    before('desk chair', 'chair', sized('chair'), desk, { face: 'toward', gap: [0.05, 0.3] });
    onAWall('shelf', 'shelf', sized('shelf', { width: 1 }), { from: 'start', walls: wallOrder(room).slice().reverse() });
    onAWall('shelf', 'shelf', sized('shelf', { width: 1 }), { from: 'start', walls: wallOrder(room).slice().reverse() });
    if (big) onAWall('visitor sofa', 'sofa', sized('sofa', { width: 1.6 }), { walls: wallOrder(room).slice().reverse() });
  }
  return { items, skipped };
}

// ---- walls, doors and windows as items of existing kinds (wall, door, window_frame) ----
// The ceiling is added with the whole room (roomItems), not here: it is not part of the walls.
export function shellItems(room) {
  const out = [], H = Math.min(12, Math.max(0.5, room.height));
  for (const wall of WALLS) {
    const len = wallLen(room, wall), f = FRAME[wall];
    const gaps = (room.doors ?? []).filter((d) => d.wall === wall).map((d) => [d.offset - (d.width ?? DEFAULT_DOOR_WIDTH) / 2, d.offset + (d.width ?? DEFAULT_DOOR_WIDTH) / 2]).sort((a, b) => a[0] - b[0]);
    const cuts = []; let at = 0;
    for (const [a, b] of gaps) { cuts.push([at, a]); at = b; }
    cuts.push([at, len]);
    let n = 0;
    for (const [a, b] of cuts) {
      if (b - a < 1) continue;                       // the wall kind is at least 1 m long: a shorter stub is left open
      const [x, z] = onWall(room, wall, (a + b) / 2, 0);
      out.push({ role: `wall ${wall} ${n++}`, kind: 'wall', params: { length: r3(b - a), height: r3(H), thickness: WALL_THICK }, position: [r3(x), 0, r3(z)], rotationY: f.ax === 'x' ? 0 : 90 });
    }
    for (const d of (room.doors ?? []).filter((q) => q.wall === wall)) {
      const [x, z] = onWall(room, wall, d.offset, 0);
      out.push({ role: `door ${wall}`, kind: 'door', params: { width: d.width ?? DEFAULT_DOOR_WIDTH, height: Math.min(2.1, H) }, position: [r3(x), 0, r3(z)], rotationY: f.rot });
    }
    for (const d of (room.windows ?? []).filter((q) => q.wall === wall)) {
      // The wall is solid, so a window is a pane on each of its two faces: one seen from inside the room, one from outside.
      const params = { width: d.width ?? DEFAULT_WINDOW_WIDTH, height: Math.min(1.2, Math.max(0.4, H - WINDOW_SILL - 0.3)) };
      for (const [side, inward, turn] of [['', PANE_OUT, 0], [' outside', -PANE_OUT, 180]]) {
        const [x, z] = onWall(room, wall, d.offset, inward);
        out.push({ role: `window ${wall}${side}`, kind: 'window_frame', params: { ...params }, position: [r3(x), WINDOW_SILL, r3(z)], rotationY: (f.rot + turn) % 360 });
      }
    }
  }
  return out.map((it) => ({ layer: 'build', ...it }));
}

// The whole room: shell then furniture, with unique ids `${prefix}-<n>` and positions moved by `origin`. Used by the furnish_room operation.
export function roomItems(room, prefix, origin = [0, 0, 0]) {
  const { items, skipped } = layoutRoom(room);
  const height = Math.min(12, Math.max(0.5, room.height));
  const ceiling = { role: 'ceiling', kind: 'ceiling', params: { width: room.width, depth: room.depth }, position: [0, r3(height - 0.01), 0], rotationY: 0 };
  const all = [...shellItems(room), ...items, ceiling];
  return {
    skipped,
    items: all.map((it, i) => ({ id: `${prefix}-${i + 1}`, kind: it.kind, label: 'hand_made', position: [r3(it.position[0] + origin[0]), r3(it.position[1] + origin[1]), r3(it.position[2] + origin[2])],
      params: it.params, rotationY: it.rotationY, role: it.role })),
  };
}

export const PREFIX_RE = /^[a-z][a-z0-9-]{0,30}$/;
// The operation the panel sends. furnish_room is INTERNAL (it is not offered to the words feature, like load_map and set_sound).
export function furnishRoomOp(room, prefix, origin = [0, 0, 0]) {
  const e = checkRoom(room) ?? (PREFIX_RE.test(prefix) ? null : 'prefix must be lowercase letters, digits and dashes');
  if (e) throw new Error(e);
  return { op: 'furnish_room', prefix, origin: [...origin], room: structuredClone(room) };
}
// Sensible default openings for a room: one door in the middle of the south wall and one window in the middle of the north wall.
export function defaultOpenings(room) {
  return { doors: [{ wall: 'south', offset: r3(room.width / 2) }], windows: [{ wall: 'north', offset: r3(room.width / 2) }] };
}
// Openings for a room with the door on `doorWall` and the window on `windowWall` (any of the four walls; default door south, window north, as before).
// Fixed rule, no choice left to chance: each opening is centred on its wall; when both are on the SAME wall the door goes at 30% and the window at 70% of its length.
// Returns { doors, windows }. A wall that is not one of the four is refused with a plain error; whether the openings then fit is decided by checkRoom.
export function openingsFor(room, { doorWall = 'south', windowWall = 'north' } = {}) {
  if (!room || !isNum(room.width) || !isNum(room.depth)) throw new Error('room needs a width and a depth');
  if (!WALLS.includes(doorWall)) throw new Error(`the door wall must be one of ${WALLS.join(', ')}`);
  if (!WALLS.includes(windowWall)) throw new Error(`the window wall must be one of ${WALLS.join(', ')}`);
  const same = doorWall === windowWall, at = (wall, f) => r3(wallLen(room, wall) * f);
  return { doors: [{ wall: doorWall, offset: at(doorWall, same ? 0.3 : 0.5) }], windows: [{ wall: windowWall, offset: at(windowWall, same ? 0.7 : 0.5) }] };
}
