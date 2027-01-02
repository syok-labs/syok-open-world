// What the map says goes on a building, and our guesses where it says nothing: the shops on it, what it is used for, how tall it is and
// which way its roof runs. Pure: no network, no DOM, no Math.random. Scene metres (x east, z south). src/mapbuild.mjs calls it.
// Names of shops are read by nobody here and saved nowhere: only where the place is and what sort it is.
import { pointInShape } from './polygon.mjs';
import { roofBox } from './mapitems.mjs';
import { cut, ringArea } from './areamesh.mjs';

export const SHOP_LAYERS = ['poi', 'landuse'];
export const SHOP_REACH = 6;                  // metres: a place outside every building goes to the nearest wall this close
export const SHOP_SAME = 1.5;                 // metres: two places closer than this on one building are one
export const MAX_SHOPS = 60;                  // on one building
export const ROW_GAP = 0.4;                   // metres: buildings closer than this touch
export const NO_HEIGHT = 5;                   // OpenMapTiles writes this height when the map has neither a height nor a number of floors
export const GROUND_FLOOR = 3.6, UPPER_FLOOR = 3.1, PARAPET = 0.7, BIG_FLOOR = 4.5;
export const SHED_AREA = 30, SMALL_AREA = 200, LARGE_AREA = 1200, NARROW_WIDTH = 8;

// ---- a roof over a street ----
// A long thin outline without a height that a street runs through from end to end is the roof of a covered street (a market, a station way), not a
// house that stands on the street. It is drawn as a thin roof on posts, so that one can walk under it and see the shops behind.
export const STREET_ROOF = Object.freeze({ maxWidth: 26, minLength: 18, longer: 3, share: 0.6, y0: 6.4, thick: 0.35, piece: 16 });
// entry: as for furnish; ways: [[[x, z], ...]], the middle lines of the roads
export function isStreetRoof(entry, ways) {
  if (!entry.noHeight || entry.floating) return false;
  const r = roofBox(entry.ring), R = STREET_ROOF;
  if (!r || 2 * r.hw > R.maxWidth || 2 * r.hl < R.minLength || r.hl < R.longer * r.hw) return false;
  const [x0, z0, x1, z1] = boxOf(entry.ring);
  let inside = 0;
  for (const pts of ways) for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    if (Math.max(a[0], b[0]) < x0 || Math.min(a[0], b[0]) > x1 || Math.max(a[1], b[1]) < z0 || Math.min(a[1], b[1]) > z1) continue;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(len / 2));
    for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; if (pointInShape(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, entry.ring)) inside += len / n; }
  }
  return inside >= R.share * 2 * r.hl;
}

// The outline cut across into pieces of about STREET_ROOF.piece metres, in order, so that the roof can step down with a sloping street.
export function roofPieces(ring) {
  const r = roofBox(ring), n = Math.max(1, Math.round((2 * r.hl) / STREET_ROOF.piece)), [ux, uz] = r.u, mid = r.c[0] * ux + r.c[1] * uz, out = [];
  for (let i = 0; i < n; i++) {
    const from = mid - r.hl + (2 * r.hl * i) / n, to = mid - r.hl + (2 * r.hl * (i + 1)) / n;
    const piece = cut(cut(ring, -ux, -uz, i ? -from : Infinity), ux, uz, i < n - 1 ? to : Infinity);
    if (piece.length >= 3 && Math.abs(ringArea(piece)) > 1) out.push(piece);
  }
  return out;
}

// ---- what sort of place a point is ----
const WEAR = new Set(['clothes', 'shoes', 'bag', 'bags', 'jewelry', 'jewellery', 'fabric', 'tailor', 'watches', 'boutique']);
const FOOD = new Set(['convenience', 'supermarket', 'greengrocer', 'butcher', 'frozen_food', 'deli', 'seafood']);
const CHEMIST = new Set(['chemist', 'optician', 'hearing_aids']);
const CARE = new Set(['hairdresser', 'beauty', 'laundry', 'massage']);
const BY_CLASS = { restaurant: 'f', fast_food: 'f', cafe: 'c', bakery: 'c', ice_cream: 'c', bar: 'b', beer: 'b', grocery: 'g', butcher: 'g', clothing_store: 'w',
  pharmacy: 'm', doctors: 'm', dentist: 'm', lodging: 'h', bank: 'o', hairdresser: 'r', laundry: 'r', alcohol_shop: 's', car: 's', bicycle: 's' };
// -> one letter of SHOP_TYPES, or null for a point that is no shop (gates, parking, stops, art, toilets, cash machines, bollards...)
export function shopType({ class: c, subclass: s } = {}) {
  if (c === 'shop') return s === 'vacant' ? null : WEAR.has(s) ? 'w' : FOOD.has(s) ? 'g' : CHEMIST.has(s) ? 'm' : CARE.has(s) ? 'r' : 's';
  if (c === 'grocery' && s === 'department_store') return 's';
  if (c === 'hospital') return 'm';                                   // clinic or hospital
  if (c === 'post') return s === 'post_office' ? 'o' : null;          // not a post box
  if (c === 'office') return s === 'taxi' ? null : 'o';               // "taxi" is a taxi rank in the street
  if (c === 'library') return s === 'books' ? 's' : null;             // a book shop; a real library is a public building
  if (c === 'art_gallery') return s === 'art' ? 's' : null;
  if (c === 'music') return 's';
  return Object.hasOwn(BY_CLASS, c) ? BY_CLASS[c] : null;
}
const PUBLIC_CLASSES = new Set(['school', 'college', 'museum', 'town_hall', 'police', 'fire_station']);
// -> 'worship' | 'public' | null: what a point says about the building it stands in
export function pointUse({ class: c, subclass: s } = {}) {
  if (c === 'place_of_worship') return 'worship';
  if (PUBLIC_CLASSES.has(c) || (c === 'hospital' && s === 'hospital') || (c === 'library' && s === 'library') || (c === 'railway' && s === 'station')) return 'public';
  return null;
}
// land use classes that say something about the buildings on them
const LAND = { industrial: 'factory', retail: 'shops', commercial: 'shops', residential: 'home', school: 'public', kindergarten: 'public', college: 'public', university: 'public', hospital: 'public', library: 'public' };

// ---- reading one tile ----
export const newShopData = () => ({ points: [], land: [] });
// Gathers the points and land use of one decoded tile. toScene(extent, [px, py]) -> [x, z]; polygonsOf: groupRings; keep(x, z): is it in the loaded area.
export function collectShops(out, layers, { toScene, polygonsOf, keep }) {
  const P = layers.poi;
  for (const f of P?.features ?? []) {
    if (f.type !== 'point') continue;
    const level = f.props.level;
    if (level !== undefined && Number(level) !== 0) continue;           // upstairs or in a basement: not a front on the street
    const type = shopType(f.props), use = pointUse(f.props);
    if (!type && !use) continue;
    for (const p of f.geometry) {
      if (!(p[0] >= 0 && p[0] < P.extent && p[1] >= 0 && p[1] < P.extent)) continue;   // tiles overlap: a point counts only in its own tile
      const [x, z] = toScene(P.extent, p);
      if (keep(x, z)) out.points.push({ x, z, type, use });
    }
  }
  const L = layers.landuse;
  for (const f of L?.features ?? []) {
    if (f.type !== 'polygon' || !Object.hasOwn(LAND, f.props.class)) continue;
    for (const poly of polygonsOf(f.geometry)) {
      const rings = [poly.exterior, ...poly.holes].map((r) => r.map((p) => toScene(L.extent, p)));
      out.land.push({ use: LAND[f.props.class], rings, box: boxOf(rings[0]) });
    }
  }
}

// ---- geometry ----
const boxOf = (ring) => ring.reduce((b, [x, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [Infinity, Infinity, -Infinity, -Infinity]);
function wallDistance(x, z, ring) {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz, t = l ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0;
    best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
  }
  return best;
}
const touches = (a, b) => a.box[0] <= b.box[2] + ROW_GAP && b.box[0] <= a.box[2] + ROW_GAP && a.box[1] <= b.box[3] + ROW_GAP && b.box[1] <= a.box[3] + ROW_GAP
  && (a.ring.some(([x, z]) => wallDistance(x, z, b.ring) <= ROW_GAP) || b.ring.some(([x, z]) => wallDistance(x, z, a.ring) <= ROW_GAP));
// buildings by where they are, so that nothing is compared with everything
const CELL = 24;
function gridOf(list) {
  const cells = new Map(), keys = (box, pad, fn) => {
    for (let i = Math.floor((box[0] - pad) / CELL); i <= Math.floor((box[2] + pad) / CELL); i++) for (let j = Math.floor((box[1] - pad) / CELL); j <= Math.floor((box[3] + pad) / CELL); j++) fn(i * 100003 + j);
  };
  list.forEach((b, n) => keys(b.box, 0, (k) => { if (!cells.has(k)) cells.set(k, []); cells.get(k).push(n); }));
  return (box, pad) => { const found = new Set(); keys(box, pad, (k) => cells.get(k)?.forEach((n) => found.add(n))); return [...found].sort((a, b) => a - b); };
}
// a small steady number 0..99 from whole numbers (FNV-1a): the same place always gets the same answer
export function placeHash(...numbers) {
  let h = 2166136261;
  for (const n of numbers) for (let k = 0; k < 32; k += 8) h = Math.imul(h ^ ((n >> k) & 255), 16777619) >>> 0;
  return h % 100;
}

// How many floors a row of touching buildings (or one alone) gets. facts: { size, narrow (houses), shops, commercial, area (of the only one), key: [x, y] }
export function rowFloors({ size, narrow, shops, commercial, area, key }) {
  const h = placeHash(...key);
  if (shops || commercial || narrow >= 3) return h < 70 ? 2 : 3;        // two floors is what most old shop rows have
  if (size === 1 && area < SMALL_AREA) return h < 50 ? 1 : 2;
  return 2;
}
export const wallHeight = (floors) => GROUND_FLOOR + UPPER_FLOOR * (floors - 1);

// ---- putting it all on the buildings ----
// list: one entry a building: { item, ring: [[x, z]] (the outer wall, scene metres), area, floating, noHeight, key: [x, y] (whole numbers that
// do not depend on the loaded box) }. data: what collectShops gathered. Sets item.shops, item.use and item.guess, and returns
// { shops, shopBuildings, shopsDropped, floors: Map(entry -> floors of a building whose height is guessed), acrossFor(entry) }.
export function furnish(list, data) {
  for (const b of list) b.box = boxOf(b.ring);
  const near = gridOf(list);
  const inside = new Map(), placed = new Map();            // entry -> uses of the points inside it; entry -> its shops
  let shops = 0, shopsDropped = 0;
  for (const p of data.points) {
    const box = [p.x, p.z, p.x, p.z];
    let home = null, best = Infinity, within = false;
    for (const n of near(box, SHOP_REACH)) {
      const b = list[n];
      if (b.floating) continue;                           // a part that starts above the ground has no shop front
      if (pointInShape(p.x, p.z, b.ring)) { if (!within || b.area < best) { home = b; best = b.area; within = true; } continue; }
      if (within) continue;
      const d = wallDistance(p.x, p.z, b.ring);
      if (d <= SHOP_REACH && d < best) { home = b; best = d; }
    }
    if (p.use && within) { if (!inside.has(home)) inside.set(home, new Set()); inside.get(home).add(p.use); }
    if (!p.type) continue;
    if (!home) { shopsDropped++; continue; }
    const at = placed.get(home) ?? placed.set(home, []).get(home);
    if (at.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < SHOP_SAME)) continue;
    if (at.length >= MAX_SHOPS) { shopsDropped++; continue; }
    at.push({ ...p, within }); shops++;
  }
  const r1 = (n) => { const v = Math.round(n * 10) / 10; return v === 0 ? 0 : v; };
  const landAt = new Map();
  for (const b of list) {
    const [x, , z] = b.item.position;
    const land = new Set(data.land.filter((l) => x >= l.box[0] && x <= l.box[2] && z >= l.box[1] && z <= l.box[3]
      && pointInShape(x, z, l.rings[0]) && !l.rings.slice(1).some((h) => pointInShape(x, z, h))).map((l) => l.use));
    landAt.set(b, land);
    const own = placed.get(b) ?? [], says = inside.get(b);
    if (own.length) b.item.shops = own.map((q) => [r1(q.x - x), r1(q.z - z), q.type]);
    const use = says?.has('worship') ? 'worship'
      : b.area > 400 && own.some((q) => q.within && q.type === 'h') ? 'hotel'
      : says?.has('public') || land.has('public') ? 'public'
      : land.has('factory') ? 'factory'
      : land.has('shops') || (own.length >= 2 && b.area < 2000) ? 'shops'
      : land.has('home') ? 'home'
      : own.some((q) => q.within && q.type === 'o') ? 'office' : null;
    if (use) b.item.use = use;
  }
  // rows: buildings with no height that touch each other. Sheds and very large roofs stand alone, so they do not tie a street together.
  const inRow = (b) => b.noHeight && b.area >= SHED_AREA && b.area <= LARGE_AREA;
  const group = list.map((_, i) => i), top = (i) => { while (group[i] !== i) i = group[i] = group[group[i]]; return i; };
  list.forEach((b, i) => { if (inRow(b)) for (const j of near(b.box, ROW_GAP)) if (j > i && inRow(list[j]) && top(i) !== top(j) && touches(b, list[j])) group[top(j)] = top(i); });
  const rows = new Map();
  list.forEach((b, i) => { if (b.noHeight) { const k = top(i); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(b); } });
  const floors = new Map();
  for (const row of rows.values()) {
    const key = row.map((b) => b.key).reduce((a, k) => (k[0] < a[0] || (k[0] === a[0] && k[1] < a[1]) ? k : a));
    const narrow = row.filter((b) => { const r = roofBox(b.ring); return r && 2 * r.hw <= NARROW_WIDTH; }).length;
    const n = rowFloors({ size: row.length, narrow, area: row[0].area, key, shops: row.some((b) => b.item.shops), commercial: row.some((b) => landAt.get(b).has('shops')) });
    for (const b of row) { b.item.guess = true; floors.set(b, b.area < SHED_AREA ? 1 : b.area > LARGE_AREA ? 2 : n); }
  }
  // a house with a neighbour against a long side: its ridge runs across, so the roof slopes to the street and to the back
  const acrossFor = (b) => {
    const r = roofBox(b.ring);
    if (!r || r.hl < 1.25 * r.hw) return false;       // nearly square: no long side to speak of
    const [ux, uz] = r.u, others = near(b.box, 1).map((n) => list[n]).filter((o) => o !== b && !o.floating);
    return [-1, 1].some((side) => [-0.5, 0, 0.5].filter((s) => {
      const x = r.c[0] + ux * s * r.hl - uz * side * (r.hw + 0.3), z = r.c[1] + uz * s * r.hl + ux * side * (r.hw + 0.3);
      return others.some((o) => wallDistance(x, z, o.ring) <= ROW_GAP || pointInShape(x, z, o.ring));
    }).length >= 2);
  };
  return { shops, shopBuildings: placed.size, shopsDropped, floors, acrossFor };
}
