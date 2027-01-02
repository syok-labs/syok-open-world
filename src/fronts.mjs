// Fronts: what the walls of the map's buildings look like. The map gives an outline, a height, sometimes a use and where the shops are. This file
// cuts each wall into floors and bays (one window or shop wide), finds which walls face a street, and chooses what stands in every bay. Everything
// it chooses is OUR GUESS of a believable building, never the real one. Pure: no DOM, no clock, no random (the same place gives the same fronts).
//   frontsOf({ buildings, roads, groundAt, lat, lon }) -> { list: [Front], region, asia }          everything at once
//   planFronts({ buildings, roads, lat, lon }) -> plan;  feetOf(plan.all[i], groundAt) -> numbers;  layFront(plan, plan.all[i], feet) -> Front
//     the same in steps: the plan is the slow part and does not know the ground, so digging under one house lays out that house only (frontscene.mjs)
//     buildings: extrusion items (src/mapitems.mjs, with use, shops, guess, ridge); roads: [{ pts: [[x, z]], width, roadClass }];
//     groundAt(x, z): height of the ground in metres
//   Front = { id, at, style, variant, seed, arcade, base, top, ground, storey, floors, parapet, roofed, ridge?, win: { w, h, sill, reveal }, trim, roof, ring, walls: [Wall] }
//     at: the item's position; ring: its outline in world metres, counter-clockwise in x-z
//     base: the height (metres, as the item's y0 and y1) of the ground floor; top: of the walls' upper edge
//   Wall = { edges: [{ a, b, n, u0, len, ring, ga, gb }], len, street, main, low, bay, margin, bays: [Bay] }
//     A wall can run over several edges of the outline that hardly bend. `u` is measured along it in metres, from the left end as seen from outside.
//     ga, gb: how high the ground stands above `base` at the two ends of the edge; low: the highest of them. ring: which corner of the outline the
//     edge starts from (as the mesh walks it).
//   Bay = { kind, balcony, sign, shop, blind, colour, win, unit, seed }     kind: GROUND; blind: how many floors from the ground up a neighbour hides
import { areaOf } from './mapitems.mjs';
import { pointInShape } from './polygon.mjs';
import { hash32 } from './groundcover.mjs';
import { signFor } from './frontsigns.mjs';

export const STYLES = Object.freeze(['shophouse', 'flats', 'hotel', 'office', 'house', 'hall', 'public', 'terrace']);
// what stands at the foot of a bay
export const GROUND = Object.freeze({ window: 0, glass: 1, shutter: 2, stall: 3, door: 4, blank: 5, open: 6, lobby: 7 });
export const SHOP_KINDS = Object.freeze([GROUND.glass, GROUND.shutter, GROUND.stall]);
const r3 = (v) => Math.round(v * 1000) / 1000;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const pick = (list, h) => list[h % list.length];

// Sizes in metres. ground, storey: floor heights; bay: how wide one window's share of the wall is; unit: bays that belong to one owner.
const SIZES = Object.freeze({
  shophouse: { ground: 3.7, storey: 3.2, bay: 2.9, unit: 2, parapet: 0.8, win: { w: 1.9, h: 1.65, sill: 0.8, reveal: 0.16 } },
  flats: { ground: 3.5, storey: 3.0, bay: 3.3, unit: 1, parapet: 0.9, win: { w: 1.55, h: 1.5, sill: 0.9, reveal: 0.14 } },
  hotel: { ground: 4.3, storey: 3.2, bay: 3.6, unit: 1, parapet: 1.1, win: { w: 2.1, h: 1.75, sill: 0.65, reveal: 0.22 } },
  office: { ground: 4.8, storey: 3.8, bay: 3.2, unit: 1, parapet: 1.1, win: { w: 3.02, h: 2.7, sill: 0.35, reveal: 0.06 } },
  house: { ground: 3.1, storey: 3.0, bay: 3.5, unit: 1, parapet: 0.5, win: { w: 1.5, h: 1.3, sill: 0.95, reveal: 0.12 } },
  hall: { ground: 5.2, storey: 4.6, bay: 4.8, unit: 1, parapet: 0.9, win: { w: 3.4, h: 1.0, sill: 2.7, reveal: 0.12 } },
  public: { ground: 4.3, storey: 4.0, bay: 3.4, unit: 1, parapet: 0.9, win: { w: 1.45, h: 2.2, sill: 0.85, reveal: 0.25 } },
  terrace: { ground: 3.7, storey: 3.2, bay: 2.45, unit: 2, parapet: 0.6, win: { w: 1.05, h: 1.75, sill: 0.75, reveal: 0.14 } },
});
// Wall colours as painted walls look after some years: never pure, never bright.
const PAINTS = Object.freeze({
  shophouse: ['#e9e5da', '#e6d8b6', '#dcc592', '#c3d3c4', '#b3c8d0', '#d8b3a4', '#cb9a80', '#eeebe2', '#bccbab', '#d5ab97', '#d2d2c9', '#e3ccc1', '#d9c7a8', '#c9d2d3'],
  flats: ['#dedace', '#d3cfc4', '#ddd0b9', '#c9d0d3', '#e3ddd0', '#c6cbc2', '#d9c9b8'],
  hotel: ['#d8d2c4', '#c9beab', '#dcdad3', '#bcb3a4', '#cfc9bd'],
  office: ['#a9afb3', '#8b9398', '#bdb9ae', '#9ba09d', '#c5c6c3'],
  house: ['#e6dfd0', '#dccdb2', '#cfd7da', '#e9e5da', '#d9bfa9', '#d3d8c6'],
  hall: ['#c6c7c3', '#b5bbbd', '#d0cbbf', '#bfc4bd'],
  public: ['#e2dac9', '#d6c7ab', '#dcd9d0', '#cdbfa6'],
  terrace: ['#8f5744', '#7f4c3d', '#9c6850', '#b09177', '#cbbfae', '#a77a5f', '#86604e'],
});
const TRIMS = Object.freeze({ shophouse: ['#f3f1ea', '#dfe3de', '#8f5a3c', '#4d6b57', '#3f5e73', '#e9dfc8'], flats: ['#bdb8ab', '#a9b3b8', '#c7b18f', '#b7b4ab'], hotel: ['#8d8477', '#5d5a54', '#a89a83'],
  office: ['#5d6468', '#3f4549', '#8b8d88'], house: ['#f1efe8', '#7b4f37', '#55636a'], hall: ['#7f8689', '#5b6467', '#96918a'], public: ['#f0ece1', '#b9ab90'], terrace: ['#e8e2d6', '#d5cbb9', '#3c3a37'] });
const ROOFS = Object.freeze({ flat: ['#8f8d87', '#9b978d', '#7e7f7c', '#a39f95'], tiled: ['#9a5240', '#8a4a3a', '#a86249', '#7c4438', '#6d5a50'] });

// Which part of the world a place is in, for the words on the signs and the things people hang on their walls.
//   'my' Malaysia and Brunei, 'sg' Singapore, 'sea' the rest of South-East Asia, 'asia' the rest of South and East Asia, 'other'
export function regionOf(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return 'other';
  if (lat > 1.15 && lat < 1.48 && lon > 103.59 && lon < 104.1) return 'sg';
  if (lat > 0.85 && lat < 7.4 && ((lon > 99.6 && lon < 104.5 && !(lat > 6.3 && lon > 100.6 && lon < 101.9)) || (lon > 109.5 && lon < 119.3))) return 'my';
  if (lat > -11 && lat < 24 && lon > 92 && lon < 128) return 'sea';
  if (lat > 5 && lat < 46 && lon > 66 && lon < 146) return 'asia';
  return 'other';
}
const WARM = new Set(['my', 'sg', 'sea']);

// ---- where things are: squares of 16 metres, each with what touches it ----
const CELL = 16;
function makeIndex() {
  const cells = new Map(), key = (i, k) => i * 100003 + k;
  let round = 0;
  return {
    add(x0, z0, x1, z1, thing) {
      thing.seen = 0;
      for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let k = Math.floor(z0 / CELL); k <= Math.floor(z1 / CELL); k++) {
        const at = key(i, k), list = cells.get(at);
        if (list) list.push(thing); else cells.set(at, [thing]);
      }
    },
    at: (x, z) => cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? [],
    // each(thing) for everything whose squares lie within `far` metres, each thing once
    near(x, z, far, each) {
      round++;
      for (let i = Math.floor((x - far) / CELL); i <= Math.floor((x + far) / CELL); i++) for (let k = Math.floor((z - far) / CELL); k <= Math.floor((z + far) / CELL); k++) {
        const list = cells.get(key(i, k));
        if (list) for (const t of list) if (t.seen !== round) { t.seen = round; each(t); }
      }
    },
  };
}

// ---- walls: the edges of an outline, joined where they hardly bend ----
const BEND = Math.cos((12 * Math.PI) / 180), CURVE = Math.cos((28 * Math.PI) / 180);
export function wallsOf(ring) {   // ring: open, counter-clockwise in x-z as extrusionMesh walks it, in world metres
  const n = ring.length, key = (p, q) => `${p[0]},${p[1]} ${q[0]},${q[1]}`, seams = new Set(ring.map((p, i) => key(p, ring[(i + 1) % n])));
  const edges = [];
  for (let i = 0; i < n; i++) {
    const p = ring[i], q = ring[(i + 1) % n], dx = q[0] - p[0], dz = q[1] - p[1], len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    // as seen from outside the wall runs from q (left) to p (right)
    edges.push({ a: q, b: p, n: [dz / len, -dx / len], len, ring: i, seam: seams.has(key(q, p)) });
  }
  const joins = (e, f) => {   // f is the next edge of the outline: does the wall go on round the corner?
    if (e.seam || f.seam) return false;
    const c = e.n[0] * f.n[0] + e.n[1] * f.n[1];
    return c >= BEND || (c >= CURVE && Math.min(e.len, f.len) < 4);
  };
  const m = edges.length, runs = [];
  if (!m) return [];
  let from = 0;
  while (from < m && joins(edges[(from + m - 1) % m], edges[from])) from++;
  if (from === m) from = 0;   // round all the way: one wall that starts anywhere
  for (let k = 0; k < m; k++) {
    const e = edges[(from + k) % m], last = runs.at(-1);
    if (k && joins(edges[(from + k - 1) % m], e)) last.push(e); else runs.push([e]);
  }
  return runs.filter((run) => !run[0].seam).map((run) => {
    // the outline walks right to left, so the last edge of a run is its left end
    const list = run.slice().reverse();
    let u = 0;
    const out = list.map((e) => { const w = { a: e.a, b: e.b, n: e.n, u0: u, len: e.len, ring: e.ring }; u += e.len; return w; });
    return { edges: out, len: u };
  });
}
// The place on a wall `u` metres from its left end: { x, z, n }.
export function onWall(wall, u) {
  const e = wall.edges.find((w) => u <= w.u0 + w.len) ?? wall.edges.at(-1), t = clamp((u - e.u0) / e.len, 0, 1);
  return { x: e.a[0] + (e.b[0] - e.a[0]) * t, z: e.a[1] + (e.b[1] - e.a[1]) * t, n: e.n };
}

// ---- which walls face a street ----
// A back lane or a footpath counts as a street only when nothing better is near.
const ROAD_COST = Object.freeze({ service: [1.6, 7], path: [1.2, 4], track: [1.6, 10] });
const SEE = 32;   // metres from the wall to the middle of the road
function streetFor(wall, roads, covered, self) {
  const mid = onWall(wall, wall.len / 2), [nx, nz] = mid.n, found = [];
  roads.near(mid.x, mid.z, SEE, (s) => {
    const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], l2 = dx * dx + dz * dz, t = l2 ? clamp(((mid.x - s.a[0]) * dx + (mid.z - s.a[1]) * dz) / l2, 0, 1) : 0;
    const px = s.a[0] + dx * t - mid.x, pz = s.a[1] + dz * t - mid.z, d = Math.hypot(px, pz), out = px * nx + pz * nz;
    if (d > SEE + s.width / 2 || out < d * 0.55) return;
    const [k, more] = ROAD_COST[s.cls] ?? [1, 0];
    found.push({ cost: Math.max(0, d - s.width / 2) * k + more, dist: d, cls: s.cls, px, pz, free: d - s.width / 2 });
  });
  found.sort((a, b) => a.cost - b.cost);
  for (const r of found) {   // the nearest one that no other building hides
    let hidden = false;
    for (let at = 1.2; at < r.free && !hidden; at += 2.4) hidden = covered(mid.x + (r.px / r.dist) * at, mid.z + (r.pz / r.dist) * at, self) !== null;
    if (!hidden) return { cost: r.cost, dist: r.dist, cls: r.cls };
  }
  return null;
}

// ---- the kind of building ----
function styleOf(b, { asia }) {
  const high = b.top - b.base, tall = high > 15, h = b.seed >>> 3, small = b.area < 420;
  if (b.use === 'worship' || b.use === 'public') return b.area < 60 ? 'house' : 'public';
  if (b.use === 'factory') return 'hall';
  const trade = b.use === 'shops' || b.shops.length > 0;
  if (!tall) {
    if (b.area < 26) return 'house';
    if (b.area > 2400 && high < 15) return 'hall';
    if (trade || b.ridge === 'across' || b.touches >= 2) return asia ? 'shophouse' : 'terrace';
    if (b.use === 'office') return 'office';
    if (b.use === 'hotel') return 'hotel';
    if (small && high < 11) return 'house';
    return asia ? 'flats' : 'terrace';
  }
  if (b.use === 'hotel') return 'hotel';
  if (b.use === 'office') return 'office';
  if (b.use === 'home') return 'flats';
  if (high > 60) return h % 5 < 3 ? 'office' : 'flats';
  return h % 4 === 0 ? 'office' : 'flats';
}

// Floors that fill the height: the usual sizes, stretched a little so that they end at the wall's top.
function floorsFor(size, high) {
  const roomy = high - size.parapet;
  if (roomy < size.ground * 0.72) return { ground: Math.max(1.6, high - Math.min(size.parapet, high * 0.12)), storey: size.storey, floors: 0 };
  const floors = Math.max(0, Math.round((roomy - size.ground) / size.storey));
  const k = clamp(roomy / (size.ground + floors * size.storey), 0.8, 1.3);
  return { ground: size.ground * k, storey: size.storey * k, floors };
}

const MAX_SHOPS = 60, TRADES = ['s', 'g', 'f', 'w', 's', 'r', 'm', 'c'];
// Everything about the buildings that does not depend on the ground: their walls, what hides them, the street they face, the shops in them.
export function planFronts({ buildings = [], roads = [], lat = null, lon = null } = {}) {
  const region = regionOf(lat, lon), asia = region !== 'other';
  const homes = makeIndex(), streets = makeIndex();
  const all = buildings.map((it) => {
    const local = areaOf(it.ring) < 0 ? it.ring.slice().reverse() : it.ring, ring = local.map(([x, z]) => [x + it.position[0], z + it.position[2]]);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const lift = it.position[1] ?? 0;
    const b = { id: it.id, ring, box: [x0, z0, x1, z1], area: Math.abs(areaOf(ring)), seed: hash32(Math.round(it.position[0] * 4), Math.round(it.position[2] * 4), 11), at: [...it.position],
      lift, y0: it.y0, y1: it.y1, top: it.y1 - (it.roof ?? 0), roofed: !!it.roof, use: it.use ?? null, ridge: it.ridge ?? null, lifted: !!it.bottom, colour: it.colour ?? null,
      shops: (Array.isArray(it.shops) ? it.shops : []).slice(0, MAX_SHOPS).map(([x, z, t]) => ({ x: x + it.position[0], z: z + it.position[2], t })) };
    homes.add(x0, z0, x1, z1, b);
    return b;
  });
  for (const r of roads) for (let i = 1; i < r.pts.length; i++) {
    const a = r.pts[i - 1], b = r.pts[i];
    streets.add(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), { a, b, width: r.width ?? 6, cls: r.roadClass });
  }
  // the top of the highest other building that stands at this place, in this building's own heights, or null
  const covered = (x, z, self) => {
    let top = null;
    for (const o of homes.at(x, z)) {
      if (o === self || o.lifted || x < o.box[0] || x > o.box[2] || z < o.box[1] || z > o.box[3]) continue;
      const t = o.top + o.lift - self.lift;
      if ((top === null || t > top) && pointInShape(x, z, o.ring)) top = t;
    }
    return top;
  };
  for (const b of all) {
    b.walls = wallsOf(b.ring);
    b.touches = 0;
    let main = null;
    for (const w of b.walls) {
      const mid = onWall(w, w.len / 2);
      w.hidden = [0.4, 1.1].some((d) => { const t = covered(mid.x + mid.n[0] * d, mid.z + mid.n[1] * d, b); return t !== null && t > b.top - 1.5; });
      if (w.hidden && w.len > 3) b.touches++;
      w.road = w.len >= 1.8 && !w.hidden ? streetFor(w, streets, covered, b) : null;
      // the front: near a good road, and not a narrow return
      const worth = w.road ? w.road.cost + (w.len < 3 ? 14 : 0) : w.hidden ? 1e6 : 1000 - w.len;
      if (!main || worth < main.worth) main = { w, worth };
    }
    b.front = main?.w ?? null;
    b.shopsAt = new Map();   // wall -> [{ u, t }]
    for (const s of b.shops) {
      let best = null;
      for (const w of b.walls) {
        if (w.hidden || w.len < 2) continue;
        for (const e of w.edges) {
          const dx = e.b[0] - e.a[0], dz = e.b[1] - e.a[1], t = clamp(((s.x - e.a[0]) * dx + (s.z - e.a[1]) * dz) / (e.len * e.len), 0, 1);
          const d = Math.hypot(s.x - e.a[0] - dx * t, s.z - e.a[1] - dz * t) + (w.road ? 0 : 25);
          if (!best || d < best.d) best = { d, w, u: e.u0 + e.len * t };
        }
      }
      if (best) { const at = b.shopsAt.get(best.w) ?? []; at.push({ u: best.u, t: s.t }); b.shopsAt.set(best.w, at); }
    }
  }
  return { all, region, asia, warm: WARM.has(region), covered };
}

// The ground at the foot of one building: in front of the middle of its front, then at both ends of every edge of its walls.
export function feetOf(b, groundAt) {
  const r2 = (v) => Math.round((v - b.lift) * 100) / 100, out = [];
  const at = b.front ? onWall(b.front, b.front.len / 2) : null;
  out.push(at ? r2(groundAt(at.x + at.n[0] * 0.5, at.z + at.n[1] * 0.5)) : r2(groundAt(b.at[0], b.at[2])));
  for (const w of b.walls) for (const e of w.edges) out.push(r2(groundAt(e.a[0] + e.n[0] * 0.3, e.a[1] + e.n[1] * 0.3)), r2(groundAt(e.b[0] + e.n[0] * 0.3, e.b[1] + e.n[1] * 0.3)));
  return out;
}

export function layFront(plan, b, feet) {
  const { region, asia, warm, covered } = plan, { walls, front } = b;
  const base = b.lifted ? b.y0 : Math.min(feet[0] + 0.12, b.top - 1);
  const style = styleOf({ ...b, base }, { asia }), size = SIZES[style], high = b.top - base;
  const { ground, storey, floors } = floorsFor(b.lifted ? { ...size, ground: size.storey } : size, high);
  const variant = (b.seed >>> 9) % 4, paint = (h) => b.colour ?? pick(PAINTS[style], h);
  const own = paint(b.seed >>> 5), trade = b.use === 'shops' || b.shops.length > 0;
  const arcade = style === 'shophouse' && warm && floors > 0 && trade;   // the covered walk along a shop row
  const voidDeck = region === 'sg' && style === 'flats' && floors >= 7;
  // one row of shops is often drawn as one long building: then each owner has painted their own share
  const owners = (style === 'shophouse' || style === 'terrace') && !b.colour;
  let foot = 1;
  const made = walls.map((w, wi) => {
    const edges = w.edges.map((e) => ({ ...e, ga: r3(feet[foot++] - base), gb: r3(feet[foot++] - base) }));
    const street = !!w.road, isMain = w === front, wseed = hash32(b.seed, wi, 5);
    const edge = Math.min(0.35, w.len * 0.08), room = w.len - 2 * edge;
    let count = Math.floor(room / size.bay + 0.45);
    if (size.unit === 2 && street && count > 1) count = Math.max(2, 2 * Math.round(room / size.bay / 2));
    if (w.len < 1.7) count = 0; else if (!count && w.len >= 2.1) count = 1;
    const bay = count ? Math.min(room / count, size.bay * 1.4) : 0, margin = (w.len - bay * count) / 2;
    const low = b.lifted ? -100 : Math.max(...edges.flatMap((e) => [e.ga, e.gb]));
    const period = 2 + (b.seed >>> 13) % 3, shift = (b.seed >>> 17) % period;
    const shops = b.shopsAt.get(w) ?? [], called = new Map(shops.map((s) => [clamp(Math.floor((s.u - margin) / (bay || 1)), 0, Math.max(0, count - 1)), s.t]));
    // a shop takes its owner's whole share of the wall
    const callOf = (i) => { const k = size.unit === 2 ? i - (i % 2) : i; return called.get(i) ?? called.get(k) ?? called.get(k + size.unit - 1) ?? null; };
    const doorAt = isMain && count ? Math.floor(count / 2) : -1;
    const bays = [];
    for (let i = 0; i < count; i++) {
      const unit = Math.floor(i / size.unit), h = hash32(wseed, i, 1), uh = hash32(wseed, unit, 2);
      const p = onWall({ edges, len: w.len }, margin + (i + 0.5) * bay);
      let hides = null;
      for (const d of [0.4, 1.1]) { const t = covered(p.x + p.n[0] * d, p.z + p.n[1] * d, b); if (t !== null && (hides === null || t > hides)) hides = t; }
      const blind = hides === null ? 0 : hides >= b.top - 0.6 ? 99 : clamp(Math.ceil((hides + 0.4 - base - ground) / storey) + 1, 0, 99);
      const call = street ? callOf(i) : null;
      let kind = GROUND.window;
      if (b.lifted) kind = GROUND.window;
      else if (blind) kind = GROUND.blank;
      else if (low > ground * 0.45) kind = GROUND.blank;   // this side stands in the slope
      else if (voidDeck && !call) kind = GROUND.open;
      else if (style === 'shophouse' || style === 'terrace') {
        if (!street || !trade) kind = i === doorAt ? GROUND.door : !street && h % 3 === 0 ? GROUND.blank : GROUND.window;
        else if (call) kind = call === 'f' && asia ? (uh % 3 ? GROUND.stall : GROUND.glass) : GROUND.glass;
        else kind = [GROUND.glass, GROUND.shutter, GROUND.shutter, GROUND.stall, GROUND.glass][uh % 5];
        if (!asia && kind === GROUND.stall) kind = GROUND.glass;
      } else if (style === 'flats') {
        kind = i === doorAt ? GROUND.door : call ? GROUND.glass : street && trade ? [GROUND.glass, GROUND.shutter, GROUND.glass, GROUND.stall][uh % 4] : GROUND.window;
      } else if (style === 'hotel' || style === 'office') kind = i === doorAt ? GROUND.door : street || isMain ? GROUND.lobby : GROUND.window;
      else if (style === 'hall') {
        if (b.use === 'factory') kind = i === doorAt ? GROUND.door : street && i % 3 === 1 ? GROUND.shutter : GROUND.blank;
        else kind = i === doorAt ? GROUND.door : street && trade ? GROUND.lobby : GROUND.blank;
      } else kind = i === doorAt ? GROUND.door : GROUND.window;
      const isShop = SHOP_KINDS.includes(kind) && style !== 'hall', t = call ?? (isShop ? pick(TRADES, uh >>> 4) : null);
      bays.push({
        kind, shop: isShop ? t : null, sign: isShop ? signFor(t, region, uh >>> 8) : -1, blind, unit, seed: (h >>> 8) % 4096 / 4096,
        balcony: style === 'flats' && !blind && count > 1 && bay > 2.75 && i % period === shift && high > 6,
        colour: owners ? paint(uh >>> 3) : own, win: owners ? (uh >>> 11) % 4 : variant,
      });
    }
    return { edges, len: w.len, street, main: isMain, hidden: w.hidden, low: r3(low), bay, margin, bays };
  });
  return {
    id: b.id, style, variant, seed: b.seed, arcade, base, top: b.top, y0: b.y0, y1: b.y1, ground, storey, floors,
    parapet: b.roofed ? 0 : Math.min(size.parapet, high * 0.14), roofed: b.roofed, lifted: b.lifted, area: b.area, win: size.win, unit: size.unit,
    colour: own, trim: pick(TRIMS[style], b.seed >>> 7), roof: pick(b.roofed ? ROOFS.tiled : ROOFS.flat, b.seed >>> 15), walls: made, ring: b.ring, at: b.at, ...(b.ridge ? { ridge: b.ridge } : {}),
  };
}

export function frontsOf({ groundAt = () => 0, ...what } = {}) {
  const plan = planFronts(what);
  return { list: plan.all.map((b) => layFront(plan, b, feetOf(b, groundAt))), region: plan.region, asia: plan.asia };
}

