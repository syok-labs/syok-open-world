// The Look check: things about the WORLD that make it look fake, which the film look cannot fix by itself. It only lists them; a press fixes.
// Every fix is a list of ordinary world operations, so one press is one Undo step. Pure: no DOM, no clock, no random (choices are seeded from ids).
//   checkLook(world, { level, style }) -> [{ id, what, why, fix: { label, done, ops } | null, weight }]   heaviest first, at most MAX_FINDINGS
//   planFixes(world, ids, { level }) -> { ops, done: [{ id, done }] }   ids null = everything that has a fix
// Operations must be applied with { internal: true } (set_finish is one).
import { applyOperations } from './ops.mjs';
import { finishOf, DEFAULT_WEAR } from './finish.mjs';
import { sunPosition, DEFAULT_SKY } from './sky.mjs';
import { sampleHeight, TERRAIN_ID, TERRAIN_KIND, validateTerrain } from './terrain.mjs';
import { groundOps } from './ground.mjs';
import { buildKind, kindDef, clampParams } from './kinds.mjs';
import { INDOOR_KIND_NAMES } from './kinds-indoor.mjs';
import { phaseOf } from './sway.mjs';
import { places } from './director.mjs';
import { routeOf, castList } from './editor/shoot-panel.mjs';

// ---- the thresholds, all in one place ----
export const MAX_FINDINGS = 8;
export const FLOAT_LIMIT = 0.3;        // metres a thing may sit above or below the ground under it
export const CLONE_COUNT = 3;          // this many identical plants or rocks look copied
export const SIZE_VARY = 0.15;         // sizes change by up to this share
export const NEAR = 12;                // metres from a building within which a plant, bench, lamp or fence counts
export const NIGHT_ELEVATION = -4;     // degrees: the sun this far under the horizon is night (before about 5.7 h and after about 18.3 h)
export const NOON = [11, 13];          // hours of flat light, in clear weather
export const LATE_HOUR = 17;
export const BREEZE = 0.25;            // wind, -1..1
export const HILL_HEIGHT = 0.8;        // metres up and down of the gently rolling ground
export const MAX_FLATTEN = 300;        // level patches the new ground may need; past this the fix is not offered
export const WEIGHTS = Object.freeze({ plain: 100, floating: 90, ground: 80, bare: 70, copies: 60, dark: 55, noon: 40, new: 30, still: 20, quality: 10 });
// fixes are applied in this order, each one seeing what the ones before it did
export const FIX_ORDER = Object.freeze(['plain', 'new', 'floating', 'ground', 'copies', 'bare', 'dark', 'noon', 'still']);

const TREES = ['tree', 'blossom_tree', 'autumn_tree', 'bare_tree', 'palm_tree', 'bamboo_clump'];
const PLANTS = [...TREES, 'bush', 'cactus', 'plant_pot'];
const NATURAL = [...PLANTS, 'rock', 'stalagmite'];       // only these are turned and resized: buildings, walls and benches line up on purpose
const DRESSING = [...PLANTS, 'bench', 'lamp_post', 'fence', 'picnic_table'];
const BUILDINGS = ['house', 'shop', 'warehouse', 'tower_block', 'tower', 'lighthouse'];
const WATER = ['pond', 'sea_water', 'fountain', 'stream', 'lily_pads'];
const ROADS = ['road', 'ribbon', 'railway_track', 'rail_track'];
// things that are meant to be above or below the ground beside them
const AIRY = new Set([...WATER, ...ROADS, 'roof', 'window_frame', 'bridge', 'pier', 'boat', 'aeroplane', 'sign', 'flag', 'screen', 'wall_board', 'curtain',
  'floor_slab', 'city_ground', 'zebra_crossing', 'dig_block', 'model', 'extrusion', 'area', 'splat', TERRAIN_KIND]);
const FLAT = new Set([...ROADS, ...WATER, 'city_ground', 'floor_slab', 'zebra_crossing']);   // looked at by their whole area, or walked on
const ROOM = [...INDOOR_KIND_NAMES, 'bed', 'sofa', 'desk', 'shelf', 'counter'];   // things that say the ground here is a room's floor
const SIZE_PARAMS = ['height', 'crownRadius', 'radius'];
const NAMES = { tree: 'trees', bush: 'bushes', rock: 'rocks' };

const r2 = (v) => Math.round(v * 100) / 100 || 0;
const turn = ([x, z], deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; };
const seeded = (text) => phaseOf(`look-check:${text}`);
const listed = (world) => ['ground', 'build'].flatMap((layer) => (world.layers[layer]?.items ?? []).map((item) => ({ layer, item })));
const standing = (world) => listed(world).filter(({ item }) => Array.isArray(item.position) && item.kind !== 'area');   // water and lawns are part of the ground
const terrainOf = (world) => (world.layers.ground?.items ?? []).find((i) => i.id === TERRAIN_ID && i.kind === TERRAIN_KIND && !validateTerrain(i)) ?? null;
const skyOf = (world) => world.sky ?? DEFAULT_SKY;

// Height of the ground at a world place: the height grid where there is one, else level 0.
function groundAt(terrain, x, z) {
  if (!terrain) return 0;
  const [ox, oy, oz] = terrain.position ?? [0, 0, 0], side = (terrain.size - 1) * terrain.cell;
  return x < ox || z < oz || x > ox + side || z > oz + side ? 0 : oy + sampleHeight(terrain, x - ox, z - oz);
}
// The whole box of a thing, in its own space (flat parts and roofs included).
function extent(item) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, top = 0;
  if (Array.isArray(item.ring)) for (const [x, z] of item.ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); top = item.y1 ?? 3; }
  else if (item.kind === 'dig_block' && Array.isArray(item.size)) return { x0: -item.size[0] / 2, x1: item.size[0] / 2, z0: -item.size[2] / 2, z1: item.size[2] / 2, top: item.size[1] };
  else if (kindDef(item.kind)) for (const p of buildKind(item.kind, item.params)) {
    const [w, h, d] = p.size, [ox, oy, oz] = p.offset;
    x0 = Math.min(x0, ox - w / 2); x1 = Math.max(x1, ox + w / 2); z0 = Math.min(z0, oz - d / 2); z1 = Math.max(z1, oz + d / 2); top = Math.max(top, oy + h / 2);
  }
  if (!(x1 >= x0)) { x0 = -0.5; x1 = 0.5; z0 = -0.5; z1 = 0.5; top = 1; }
  return { x0, x1, z0, z1, top };
}
// A box standing in the world: where its own [x, z] lands, and how far a world point is from it (0 = inside).
function rect(position, rotation, box) {
  const at = [position[0], position[2]], rot = Number(rotation) || 0;
  const toWorld = (local) => { const o = turn(local, rot); return [at[0] + o[0], at[1] + o[1]]; };
  const distance = ([x, z]) => { const [lx, lz] = turn([x - at[0], z - at[1]], -rot); return Math.hypot(Math.max(box.x0 - lx, 0, lx - box.x1), Math.max(box.z0 - lz, 0, lz - box.z1)); };
  return { box, toWorld, distance, mid: toWorld([(box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2]) };
}
const rectOf = (item) => rect(item.position, item.rotationY, extent(item));
const segment = ([px, pz], [ax, az], [bx, bz]) => {
  const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz, t = l ? Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / l)) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
};

// ---- floating or sunk ----
// Real scans and map data have ground of their own that we do not know well enough to move things onto.
const foreignGround = (world) => listed(world).some(({ layer, item }) => ['splat', 'ribbon', 'extrusion', 'area'].includes(item.kind) || ['map_data', 'captured'].includes(item.label ?? world.layers[layer].label));

function floating(world) {
  if (foreignGround(world)) return [];
  const terrain = terrainOf(world), all = standing(world).filter(({ item }) => item.kind !== TERRAIN_KIND).map((e) => ({ ...e, rect: rectOf(e.item) }));
  const over = (q, p) => q !== p && q.rect.distance(p.rect.mid) <= Math.max(0.1, Math.min(p.rect.box.x1 - p.rect.box.x0, p.rect.box.z1 - p.rect.box.z0) / 2);
  const carries = (q, p) => { const [y, qy] = [p.item.position[1], q.item.position[1]]; return over(q, p) && qy < y - 0.05 && y <= qy + q.rect.box.top + FLOAT_LIMIT; };
  const bad = [];
  for (const p of all) {
    const { item } = p;
    if (AIRY.has(item.kind) || !kindDef(item.kind) || item.loose) continue;
    const { x0, x1, z0, z1 } = p.rect.box, y = item.position[1];
    const under = [p.rect.mid, ...[[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(p.rect.toWorld)].map(([x, z]) => groundAt(terrain, x, z));
    const up = y - Math.max(...under) > FLOAT_LIMIT, down = Math.min(...under) - y > FLOAT_LIMIT;
    if (up && all.some((q) => carries(q, p))) continue;
    if (down && all.some((q) => q.item.kind === 'dig_block' && over(q, p) && q.item.position[1] <= y + FLOAT_LIMIT)) continue;
    if (up || down) bad.push({ ...p, to: r2(groundAt(terrain, ...p.rect.mid)) });
  }
  // what rests on a floating thing goes down (or up) with it
  const moves = new Map(bad.map((p) => [p, p.to - p.item.position[1]]));
  for (const [q, dy] of moves) for (const p of all) if (!moves.has(p) && !p.item.loose && carries(q, p)) moves.set(p, dy);
  return [...moves].map(([p, dy]) => ({ layer: p.layer, id: p.item.id, position: [p.item.position[0], r2(p.item.position[1] + dy), p.item.position[2]] }));
}

// ---- flat empty ground ----
function rollingGround(world) {
  if (terrainOf(world) || (world.layers.ground?.items ?? []).length || foreignGround(world)) return null;
  if (standing(world).some(({ item }) => ROOM.includes(item.kind) || item.kind === 'city_ground' || item.kind === 'raised_ground' || WATER.includes(item.kind))) return null;
  const made = groundOps(world), [create, move] = made.ops, cell = create.cell, origin = move.position[0], side = (create.size - 1) * cell;
  // a level patch under everything that stands here, so nothing floats or sinks
  const spots = [
    ...places(world).map((p) => { const { x0, x1, z0, z1 } = extent(p.item); return { at: rect(p.item.position, p.item.rotationY, { x0, x1, z0, z1 }).mid, reach: Math.hypot(x1 - x0, z1 - z0) / 2 }; }),
    ...castList(world).map((m) => ({ at: [m.position[0], m.position[2]], reach: 1 })),
    ...castList(world).flatMap((m) => (routeOf(world, m.id)?.points ?? []).map((at) => ({ at, reach: 0.5 }))),
  ].map(({ at, reach }) => ({ at, core: r2(reach + cell * 1.5) })).sort((a, b) => b.core - a.core);
  if (spots.some(({ at, core }) => at.some((v) => v - core < origin || v + core > origin + side))) return { fix: null };
  const kept = [];
  for (const s of spots) if (!kept.some((k) => Math.hypot(k.at[0] - s.at[0], k.at[1] - s.at[1]) + s.core <= k.core)) kept.push(s);
  if (kept.length > MAX_FLATTEN) return { fix: null };
  const flat = kept.map(({ at, core }) => ({ op: 'terrain_brush', tool: 'flatten', x: r2(at[0] - origin), z: r2(at[1] - origin), core, radius: r2(core + cell * 3), strength: 1, height: 0 }));
  return { fix: [{ ...create, seed: Math.floor(seeded(world.name) * 1e6), amplitude: HILL_HEIGHT }, move, ...flat] };
}

// ---- copies ----
function copies(world) {
  const groups = new Map();
  for (const e of standing(world)) {
    const { item } = e;
    if (!NATURAL.includes(item.kind) || !kindDef(item.kind) || item.loose) continue;
    const key = `${item.kind} ${JSON.stringify(clampParams(item.kind, item.params))} ${Math.round(item.rotationY ?? 0)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  return [...groups.values()].filter((g) => g.length >= CLONE_COUNT).flat();
}
function varied(kind, params, id) {
  const now = clampParams(kind, params), out = {};
  for (const name of SIZE_PARAMS) {
    if (now[name] === undefined) continue;
    out[name] = r2(now[name] * (1 + (seeded(`${id}:size`) - 0.5) * 2 * SIZE_VARY));
  }
  const fitted = clampParams(kind, { ...now, ...out });
  return Object.fromEntries(Object.keys(out).map((n) => [n, fitted[n]]));
}
const turned = (id) => Math.round(seeded(`${id}:turn`) * 3599) / 10;
function varyOps(list) {
  return list.flatMap(({ layer, item }) => {
    const params = varied(item.kind, item.params, item.id);
    return [{ op: 'rotate_item', layer, id: item.id, rotationY: turned(item.id) }, ...(Object.keys(params).length ? [{ op: 'set_params', layer, id: item.id, params }] : [])];
  });
}

// ---- free ground for new things: not inside anything, not on a road or water, not in anybody's way ----
function clearSpots(world) {
  const solid = places(world).filter((p) => !FLAT.has(p.item.kind)).map((p) => rect(p.item.position, p.item.rotationY, p.box));
  const flats = standing(world).filter(({ item }) => ROADS.includes(item.kind) && !item.path || WATER.includes(item.kind)
    || (item.kind === 'city_ground' && [5, 6].includes(Math.round(clampParams(item.kind, item.params).tone)))).map(({ item }) => rectOf(item));
  const ribbons = standing(world).filter(({ item }) => item.kind === 'ribbon' && Array.isArray(item.path))
    .map(({ item }) => ({ width: item.width ?? 4, points: item.path.map(([x, , z]) => [item.position[0] + x, item.position[2] + z]) }));
  const cast = castList(world).map((m) => [m.position[0], m.position[2]]);
  const routes = castList(world).map((m) => routeOf(world, m.id)?.points).filter(Boolean);
  const cameras = (world.layers.shoot?.items ?? []).flatMap((c) => (c.keyframes ?? []).map((k) => [k.position[0], k.position[2]]));
  const taken = [];
  const free = (at, r) => solid.every((s) => s.distance(at) >= r) && flats.every((s) => s.distance(at) >= r)
    && ribbons.every((road) => road.points.every((p, i) => i === 0 || segment(at, road.points[i - 1], p) >= road.width / 2 + r))
    && cast.every((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) >= r + 0.8)
    && routes.every((points) => points.every((p, i) => i === 0 || segment(at, points[i - 1], p) >= r + 0.5))
    && cameras.every((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) >= r + 1)
    && taken.every((t) => Math.hypot(t.at[0] - at[0], t.at[1] - at[1]) >= r + t.r);
  const take = (at, r) => { if (!free(at, r)) return null; taken.push({ at, r }); return at; };
  // around a building, starting at the angle `from` (0 = its front), nearest first
  const around = (home, r, from) => {
    const { x0, x1, z0, z1 } = home.box, c = [(x0 + x1) / 2, (z0 + z1) / 2];
    for (const gap of [1.2, 3, 5, 7]) for (let k = 0; k < 16; k++) {
      const a = ((from + k * 22.5) * Math.PI) / 180, d = [Math.sin(a), Math.cos(a)];
      const out = Math.min(Math.abs(d[0]) > 1e-9 ? (x1 - x0) / 2 / Math.abs(d[0]) : Infinity, Math.abs(d[1]) > 1e-9 ? (z1 - z0) / 2 / Math.abs(d[1]) : Infinity) + gap + r;
      const spot = take(home.toWorld([c[0] + d[0] * out, c[1] + d[1] * out]), r);
      if (spot) return spot;
    }
    return null;
  };
  return { take, around };
}
const buildings = (world) => standing(world).filter(({ item }) => BUILDINGS.includes(item.kind)).map((e) => ({ ...e, rect: rectOf(e.item) }));
const largest = (list) => {
  const size = ({ rect: { box } }) => (box.x1 - box.x0) * (box.z1 - box.z0) * box.top;
  return [...list].sort((a, b) => size(b) - size(a) || (a.item.id < b.item.id ? -1 : 1))[0];
};
function adder(world) {
  const used = new Set(Object.values(world.layers).flatMap((l) => l.items.map((i) => i.id))), terrain = terrainOf(world);
  return (kind, [x, z], { params, rotationY } = {}) => {
    let n = 1;
    while (used.has(`look-${kind.replace('_', '-')}-${n}`)) n++;
    const id = `look-${kind.replace('_', '-')}-${n}`;
    used.add(id);
    return { op: 'add_item', layer: 'build', id, kind, position: [r2(x), r2(groundAt(terrain, x, z)), r2(z)], ...(params ? { params: params(id) } : {}), rotationY: rotationY ? rotationY(id) : turned(id) };
  };
}

function bare(world) {
  const list = buildings(world);
  if (!list.length || standing(world).some(({ item }) => DRESSING.includes(item.kind) && list.some((b) => b.rect.distance([item.position[0], item.position[2]]) <= NEAR))) return null;
  const home = largest(list), spots = clearSpots(world), add = adder(world), ops = [];
  const id = home.item.id, centre = home.rect.mid;
  const bench = spots.around(home.rect, 0.9, 0);
  if (bench) ops.push(add('bench', bench, { rotationY: () => r2((Math.atan2(bench[0] - centre[0], bench[1] - centre[1]) * 180) / Math.PI) }));   // its back to the wall
  const tree = spots.around(home.rect, 1.8, 90 + seeded(id) * 180);
  if (tree) ops.push(add('tree', tree, { params: (n) => varied('tree', { height: 4.5, crownRadius: 1.6 }, n) }));
  for (let k = 0; k < 3; k++) {
    const at = spots.around(home.rect, 0.8, 30 + k * 120 + seeded(`${id}:${k}`) * 60);
    if (at) ops.push(add('bush', at, { params: (n) => varied('bush', { radius: 0.6 }, n) }));
  }
  return { fix: ops.length >= 2 ? ops : null };
}

function dark(world) {
  if (sunPosition(skyOf(world).hour).elevationDeg >= NIGHT_ELEVATION || standing(world).some(({ item }) => item.kind === 'lamp_post')) return null;
  const spots = clearSpots(world), found = [], home = largest(buildings(world));
  if (home) {
    const { x0, x1, z1 } = home.rect.box;
    for (const x of [x0 - 0.4, x1 + 0.4]) {
      const at = spots.take(home.rect.toWorld([x, z1 + 1.2]), 0.4) ?? spots.around(home.rect, 0.4, 0);
      if (at) found.push(at);
    }
  } else {
    const road = standing(world).find(({ item }) => item.kind === 'road');
    const ribbon = standing(world).find(({ item }) => item.kind === 'ribbon' && item.path?.length > 1);
    let line = null;
    if (road) { const { length, width } = clampParams('road', road.item.params), r = rectOf(road.item); line = [0.25, 0.75].map((t) => r.toWorld([(t - 0.5) * length, width / 2 + 0.7])); }
    else if (ribbon) {
      const { position, path, width = 4 } = ribbon.item;
      const [ax, , az] = path[0], [bx, , bz] = path[1], l = Math.hypot(bx - ax, bz - az) || 1, side = width / 2 + 0.7;
      line = [0.25, 0.75].map((t) => [position[0] + ax + (bx - ax) * t - ((bz - az) / l) * side, position[2] + az + (bz - az) * t + ((bx - ax) / l) * side]);
    }
    for (const p of line ?? []) if (spots.take(p, 0.3)) found.push(p);
  }
  const add = adder(world);
  return { fix: found.length ? found.map((at) => add('lamp_post', at, { rotationY: () => 0 })) : null };
}

const hasGreen = (world) => listed(world).some(({ item }) => (PLANTS.includes(item.kind) && item.kind !== 'plant_pot') || WATER.includes(item.kind))
  || (() => { const t = terrainOf(world); return !!t && t.label !== 'captured' && t.label !== 'map_data' && t.materials.includes(0); })();

// ---- the checks. Each takes the world and what the page knows, and returns a finding without its id and weight, or null. ----
const finding = (what, why, label, done, ops) => ({ what, why, fix: ops ? { label, done, ops } : null });
export const CHECKS = Object.freeze({
  plain: (world, { style }) => (style !== 'plain' ? null : finding('This world is drawn flat, without shadows or real trees.', 'The plain look was chosen for it.',
    'Turn the film look on.', 'turned the film look on', [{ op: 'set_finish', style: 'film', ...(finishOf(world).wear === 0 ? { wear: DEFAULT_WEAR } : {}) }])),
  new: (world, { style }) => (style === 'plain' || finishOf(world).wear !== 0 ? null : finding('Everything looks brand new.', 'Real things have marks and a little wear.',
    'Add a little age to surfaces.', 'gave surfaces a little age', [{ op: 'set_finish', wear: DEFAULT_WEAR }])),
  floating: (world) => {
    const moves = floating(world);
    return !moves.length ? null : finding(moves.length === 1 ? 'One thing is floating or sunk into the ground.' : `${moves.length} things are floating or sunk into the ground.`,
      `Check: ${moves.slice(0, 3).map((m) => m.id).join(', ')}${moves.length > 3 ? ' and more' : ''}.`, 'Set them down on the ground.', 'set things down on the ground',
      moves.map((m) => ({ op: 'move_item', ...m })));
  },
  ground: (world) => {
    const g = rollingGround(world);
    return !g ? null : g.fix ? finding('The ground is flat and empty.', 'Real ground rises and falls a little.', 'Make gently rolling ground.', 'made the ground gently rolling', g.fix)
      : finding('The ground is flat and empty.', 'This world is too big or too full to change safely. Shape it with the Ground tool.', '', '', null);
  },
  bare: (world) => {
    const b = bare(world);
    return !b ? null : finding('The buildings stand alone, with no plants or benches around them.', b.fix ? 'Real streets have things growing and places to sit.' : 'There is no free room near them. Move something, then check again.',
      'Add a tree, bushes and a bench.', 'added plants and a bench', b.fix);
  },
  copies: (world) => {
    const list = copies(world);
    if (!list.length) return null;
    const kinds = new Set(list.map((e) => e.item.kind)), name = kinds.size === 1 ? NAMES[list[0].item.kind] ?? 'plants' : 'plants and rocks';
    return finding(`${list.length} ${name} are exact copies of each other.`, 'In nature no two are quite alike.', 'Turn and resize each one a little.', 'made copied plants and rocks differ', varyOps(list));
  },
  dark: (world) => {
    const d = dark(world);
    return !d ? null : finding('It is night and there is no street lamp.', d.fix ? 'Lamps show where things are after dark.' : 'Add a building or a road first, then check again.',
      'Add street lamps.', 'added street lamps', d.fix);
  },
  noon: (world) => {
    const { hour, weather } = skyOf(world);
    return weather !== 'clear' || hour < NOON[0] || hour > NOON[1] ? null : finding('The light is flat, like the middle of the day.', 'A lower sun gives longer shadows and warmer colours.',
      'Change the time to late afternoon.', 'changed the time to late afternoon', [{ op: 'set_sky', hour: LATE_HOUR }]);
  },
  still: (world) => ((skyOf(world).wind ?? 0) !== 0 || !hasGreen(world) ? null : finding('The air is completely still.', 'Leaves, grass and water usually move a little.',
    'Add a light breeze.', 'added a light breeze', [{ op: 'set_sky', wind: BREEZE }])),
  quality: (world, { style, level }) => (style === 'plain' || level !== 'plain' ? null : finding('The film look is off on this device, so shadows and real trees do not show.',
    'To force them on, set Picture quality to High in Settings.', '', '', null)),
});

export function checkLook(world, { level = null, style = finishOf(world).style } = {}) {
  return Object.entries(CHECKS).flatMap(([id, check]) => { const found = check(world, { level, style }); return found ? [{ id, ...found, weight: WEIGHTS[id] }] : []; })
    .sort((a, b) => b.weight - a.weight).slice(0, MAX_FINDINGS);
}

// The operations for the findings in `ids` (null: every one that can be fixed, until nothing is left to fix).
export function planFixes(world, ids = null) {
  let w = world;
  const ops = [], done = [];
  for (let round = 0; round < (ids ? 1 : 3); round++) {
    const before = done.length;
    for (const id of FIX_ORDER) {
      if (ids && !ids.includes(id)) continue;
      const found = CHECKS[id](w, { style: finishOf(w).style, level: null });
      if (!found?.fix || done.some((d) => d.id === id)) continue;
      w = applyOperations(w, found.fix.ops, { internal: true });
      ops.push(...found.fix.ops);
      done.push({ id, done: found.fix.done });
    }
    if (done.length === before) break;
  }
  return { ops, done };
}
export const fixedSentence = (done) => `Fixed with the Look check: ${done.map((d) => d.done).join(', ')}.`;
