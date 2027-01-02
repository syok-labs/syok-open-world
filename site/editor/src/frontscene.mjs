// The fronts (src/fronts.mjs) of a world's map buildings, kept while nothing they are made from changes: the world is read again on every edit,
// and laying out a whole district takes a tenth of a second. A change to the ground alone lays out only the buildings that stand on the changed part.
//   worldFronts(world) -> { list: [Front], region, asia, index: { item id: place in the list } } or null (no map buildings, or switched off)
// The same object comes back while it is still right. Plain data: no DOM, no three.js.
import { checkMapItem, EXTRUSION_KIND, RIBBON_KIND } from './mapitems.mjs';
import { planFronts, feetOf, layFront, weathered } from './fronts.mjs';
import { TERRAIN_KIND, validateTerrain, sampleHeight } from './terrain.mjs';
import { materialFor } from './materials.mjs';
import { ringArea, PAVEMENT_WIDTH } from './areamesh.mjs';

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
  const list = plan.all.map((b, i) => (here.set && marks[i] === here.feet[i] ? here.set.list[i] : layFront(plan, b, feet[i])));
  here.feet = marks;
  here.set = { list, region: plan.region, asia: plan.asia, index: Object.fromEntries(list.map((f, i) => [f.id, i])) };
  return here.set;
}

// The ground between a shop front and its street is paved, not grass: outlines (world metres, counter-clockwise) that join the pavements along the
// streets (src/areamesh.mjs).
export function forecourts(fronts) {
  const rings = [], SIDE = 0.45;   // neighbours' pavings overlap a little, so that no grass shows between them
  for (const f of fronts?.list ?? []) for (const w of f.walls) if (w.court) w.edges.forEach((e, i) => {
    // up to the middle of the street's own pavement, or just under the edge of a path; never onto a road
    const short = w.paved ? PAVEMENT_WIDTH / 2 : -0.1, [p, q] = w.ahead[i], far = (v) => Math.max(0, (v ?? Math.min(p ?? w.free, q ?? w.free, w.free)) - short), [nx, nz] = e.n, l = far(p), r = far(q);
    if (l + r < 0.1) return;
    const tx = ((e.b[0] - e.a[0]) / e.len) * SIDE, tz = ((e.b[1] - e.a[1]) / e.len) * SIDE, a = [e.a[0] - tx, e.a[1] - tz], b = [e.b[0] + tx, e.b[1] + tz];
    const ring = [a, b, [b[0] + nx * r, b[1] + nz * r], [a[0] + nx * l, a[1] + nz * l]].filter((c, k, all) => k === 0 || Math.hypot(c[0] - all[k - 1][0], c[1] - all[k - 1][1]) > 0.01);
    if (ring.length > 2) rings.push(ringArea(ring) < 0 ? ring.reverse() : ring);
  });
  return rings;
}
