// The fronts (src/fronts.mjs) of a world's map buildings, kept while nothing they are made from changes: the world is read again on every edit,
// and laying out a whole district takes a tenth of a second. A change to the ground alone lays out only the buildings that stand on the changed part.
//   worldFronts(world) -> { list: [Front], region, asia, index: { item id: place in the list } } or null (no map buildings, or switched off)
// The same object comes back while it is still right. Plain data: no DOM, no three.js.
import { checkMapItem, EXTRUSION_KIND, RIBBON_KIND } from './mapitems.mjs';
import { planFronts, feetOf, layFront, weathered, tooLong, LIMITS } from './fronts.mjs';
import { TERRAIN_KIND, validateTerrain, sampleHeight } from './terrain.mjs';
import { materialFor } from './materials.mjs';
import { ringArea, cut, PAVEMENT_WIDTH } from './areamesh.mjs';

export const frontsOn = (world) => world?.fronts !== false;
const MAX_KEPT = 3;   // Scene Builder and View Maker can each have a world open
let kept = [];        // [{ key, plan, feet: [text], set }], the last used first

export function worldFronts(world) {
  if (!frontsOn(world)) return null;
  const buildings = world.layers.build.items.filter((i) => i.kind === EXTRUSION_KIND && !checkMapItem(i));
  if (!buildings.length) return null;
  const roads = world.layers.ground.items.filter((i) => i.kind === RIBBON_KIND && i.label === 'map_data' && !checkMapItem(i));
  const { lat = null, lon = null } = world.place ?? {};
  const given = buildings.map(({ id, position, ring, y0, y1, roof, bottom, colour, use, shops, ridge, material }) => ({ id, position, ring, y0, y1, roof, bottom, colour: materialFor(material)?.colour ?? (colour ? weathered(colour) : undefined), use, shops, ridge }));
  const ways = roads.map((r) => ({ pts: r.path.map((p) => [r.position[0] + p[0], r.position[2] + p[2]]), width: r.width, roadClass: r.roadClass }));
  const paving = world.layers.ground.items.some((i) => i.kind === 'area' && i.cover === 'pavement' && !checkMapItem(i)), key = JSON.stringify([given, ways, lat, lon, paving]);
  const terrain = world.layers.ground.items.find((i) => i.kind === TERRAIN_KIND && !validateTerrain(i)) ?? null;
  const [tx, ty, tz] = terrain?.position ?? [0, 0, 0], groundAt = terrain ? (x, z) => ty + sampleHeight(terrain, x - tx, z - tz) : () => 0;
  let here = kept.find((k) => k.key === key);
  if (here) kept = [here, ...kept.filter((k) => k !== here)];
  else {
    here = { key, plan: planFronts({ buildings: given, roads: ways, lat, lon, paving }), feet: [], set: null };
    kept = [here, ...kept].slice(0, MAX_KEPT);
  }
  const { plan } = here, feet = plan.all.map((b) => feetOf(b, groundAt)), marks = feet.map(String);
  if (here.set && marks.every((m, i) => m === here.feet[i])) return here.set;
  plan.meter.left = LIMITS.steps;
  const list = plan.all.map((b, i) => (here.set && marks[i] === here.feet[i] ? here.set.list[i] : layFront(plan, b, feet[i])));
  here.feet = marks;
  here.set = { list, region: plan.region, asia: plan.asia, index: Object.fromEntries(list.map((f, i) => [f.id, i])) };
  return here.set;
}

// The ground between a shop front and its street is paved, not grass: outlines (world metres, counter-clockwise) that join the pavements along the
// streets (src/areamesh.mjs). The pavement lies above the roads, so what would reach over a road, a lane or a path is cut away.
// The stretches of all roads, found by place: each(stretch) for those near a box.
function stretchesOf(roads, meter) {   // meter: { left: steps that may still be made }, as in fronts.mjs
  const CELL = 24, cells = new Map();
  let round = 0, squares = 0;
  for (const { pts, width } of roads) for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]), half = width / 2 - 0.1;   // the paving may just reach under the edge
    if (len < 1e-6 || half <= 0 || tooLong(a, b) || squares > LIMITS.streetSquares) continue;
    const box = [0, 1].map((k) => [Math.min(a[k], b[k]) - width, Math.max(a[k], b[k]) + width]), s = { a, b, len, half, box, seen: 0 };
    for (let x = Math.floor(box[0][0] / CELL); x <= Math.floor(box[0][1] / CELL); x++) for (let z = Math.floor(box[1][0] / CELL); z <= Math.floor(box[1][1] / CELL); z++) {
      const key = x * 100003 + z;
      squares++;
      if (cells.has(key)) cells.get(key).push(s); else cells.set(key, [s]);
    }
  }
  return (x0, z0, x1, z1) => {
    const out = [];
    round++;
    for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++) for (let z = Math.floor(z0 / CELL); z <= Math.floor(z1 / CELL); z++) for (const s of cells.get(x * 100003 + z) ?? []) {
      if (meter.left <= 0) return [];
      meter.left--;
      if (s.seen === round) continue;
      s.seen = round;
      if (s.box[0][0] <= x1 && s.box[0][1] >= x0 && s.box[1][0] <= z1 && s.box[1][1] >= z0) out.push(s);
    }
    return out;
  };
}
const MAX_PIECES = 400, CUTS = 2000000;   // the 1 km boxes measured for LIMITS (fronts.mjs) need at most 42 pieces for one paving and 87,000 steps
function offRoads(ring, near, meter) {
  let pieces = [ring];
  const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
  for (const { a, b, len, half } of near(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs))) {
    const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len, along = a[0] * ux + a[1] * uz, across = -a[0] * uz + a[1] * ux;
    // the road's strip as four half planes (n . p <= c), a little longer than the stretch so that bends leave no wedge
    const strip = [[-uz, ux, across + half], [uz, -ux, half - across], [ux, uz, along + len + half / 2], [-ux, -uz, half / 2 - along]];
    pieces = pieces.flatMap((piece) => {
      // all of it on one side of the strip: nothing to cut
      if (strip.some(([nx, nz, c]) => piece.every((p) => p[0] * nx + p[1] * nz >= c - 1e-9))) return [piece];
      const out = [];
      let rest = piece;
      for (const [nx, nz, c] of strip) {
        const outside = cut(rest, -nx, -nz, -c);
        if (outside.length > 2 && Math.abs(ringArea(outside)) > 0.05) out.push(outside);
        rest = cut(rest, nx, nz, c);
        if (rest.length < 3) break;
      }
      return out;
    });
    if ((meter.left -= pieces.length) < 0 || pieces.length > MAX_PIECES) return [];   // a knot of roads: no paving there
  }
  return pieces;
}
const courts = new WeakMap();   // kept with the fronts: the same fronts always come with the same roads
export function forecourts(fronts, roads = []) {
  if (!fronts) return [];
  let rings = courts.get(fronts);
  if (!rings) courts.set(fronts, rings = forecourtsOf(fronts, roads));
  return rings;
}
function forecourtsOf(fronts, roads) {
  const meter = { left: CUTS }, near = stretchesOf(roads, meter), rings = [], SIDE = 0.45;   // neighbours' pavings overlap a little, so that no grass shows between them
  for (const f of fronts.list) for (const w of f.walls) if (w.court) w.edges.forEach((e, i) => {
    // up to the middle of the street's own pavement, or just under the edge of a path; never onto a road
    const short = w.paved ? PAVEMENT_WIDTH / 2 : -0.1, [p, q] = w.ahead[i], far = (v) => Math.max(0, (v ?? Math.min(p ?? w.free, q ?? w.free, w.free)) - short), [nx, nz] = e.n, l = far(p), r = far(q);
    if (l + r < 0.1) return;
    const tx = ((e.b[0] - e.a[0]) / e.len) * SIDE, tz = ((e.b[1] - e.a[1]) / e.len) * SIDE, a = [e.a[0] - tx, e.a[1] - tz], b = [e.b[0] + tx, e.b[1] + tz];
    const ring = [a, b, [b[0] + nx * r, b[1] + nz * r], [a[0] + nx * l, a[1] + nz * l]].filter((c, k, all) => k === 0 || Math.hypot(c[0] - all[k - 1][0], c[1] - all[k - 1][1]) > 0.01);
    if (ring.length > 2 && meter.left > 0) for (const piece of offRoads(ring, near, meter)) rings.push(ringArea(piece) < 0 ? piece.reverse() : piece);
  });
  return rings;
}
