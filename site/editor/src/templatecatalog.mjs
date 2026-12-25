// The Templates catalogue: every ready-made place, character, animal and film layout in one list, checked, searchable, with the tools each
// can be opened in. Pure: no DOM, no storage, no network. The page (site/editor/page-templates.js) only draws this and does the landing.
import { ENTRIES as urban } from './templates/urban.mjs';
import { ENTRIES as nature } from './templates/nature.mjs';
import { ENTRIES as indoor } from './templates/indoor.mjs';
import { ENTRIES as people } from './templates/people.mjs';
import { ENTRIES as animals } from './templates/animals.mjs';
import { ENTRIES as films } from './templates/films.mjs';
import { TEMPLATES, buildTemplate } from './templates.mjs';
import { createWorld, validateWorld, saveWorld, LAYERS } from './world.mjs';
import { CAST_KINDS, makeCastMember } from './cast.mjs';
import { kindDef } from './kinds.mjs';
import { validateFilm } from './timeline.mjs';
import { buildScene } from './editor/scene.mjs';
export { THUMB_IDS } from './templatethumbs.mjs';

export const VIEW_PREFILL_KEY = 'view-maker:prefill';
export const TYPES = Object.freeze([
  Object.freeze({ id: '', label: 'All' }), Object.freeze({ id: 'place', label: 'Places' }), Object.freeze({ id: 'character', label: 'Characters' }),
  Object.freeze({ id: 'animal', label: 'Animals' }), Object.freeze({ id: 'film', label: 'Film layouts' }),
]);
const PLACE_CATEGORIES = ['Streets', 'Buildings', 'City', 'Towns and villages', 'Industrial', 'Transport', 'Events', 'Beach', 'Seaside', 'Cliff', 'Caves', 'Mountain',
  'Forest', 'Desert', 'Island', 'Farm', 'Historical', 'Indoor', 'Office', 'Shops and cafes', 'Public rooms'];
export const CATEGORIES = Object.freeze({ place: Object.freeze(PLACE_CATEGORIES), character: Object.freeze(['Characters']), animal: Object.freeze(['Animals']), film: Object.freeze(['Film layouts']) });
export const CATEGORY_ORDER = Object.freeze(Object.values(CATEGORIES).flat());
export const MAX_PLACE_ITEMS = 160;
export const MAX_ABOUT = 120;

// ---- the eighteen starting templates of the editor, as place entries. Each sentence says what the template really contains. ----
const BUILT_IN = [
  ['seaside_town', 'Seaside', ['sea', 'lighthouse', 'pier', 'boat'], 'Houses and shops along a road, with a lighthouse, a pier, two boats and a pond.'],
  ['village', 'Towns and villages', ['houses', 'pond', 'country'], 'Five houses and a shop beside a road, with a small pond, trees, a fence and a lamp post.'],
  ['city_block', 'City', ['road', 'shop', 'warehouse'], 'Two wide roads with shops and warehouses between them, lamp posts, two cars and a bench.'],
  ['farm', 'Farm', ['barn', 'field', 'country'], 'A house, a large shed, two long fences, a few trees, a rock, a pond and a low hill.'],
  ['forest_camp', 'Forest', ['tent', 'camping', 'trees'], 'Three tents, a flag and a bench in a clearing ringed by trees, beside a low hill.'],
  ['harbour_dock', 'Industrial', ['dock', 'crane', 'boat', 'container'], 'A long pier with two cranes, four containers, a warehouse and two boats on the water.'],
  ['airfield_strip', 'Transport', ['runway', 'airport', 'tower'], 'A long wide strip with a large shed, a round tower, lamp posts, a car and a container.'],
  ['market_street', 'Shops and cafes', ['street', 'shop', 'market'], 'A straight road lined with seven shops, with lamp posts, benches, an arch and a flag.'],
  ['castle_ground', 'Historical', ['castle', 'tower', 'wall', 'hill'], 'Four towers, two walls and a main house on a hill, with an arched gate, steps and a flag.'],
  ['street_scene', 'Streets', ['road', 'crossing', 'bus stop'], 'Two crossing roads with shops, houses, a bus stop, traffic lights, lamp posts and two cars.'],
  ['village_square', 'Towns and villages', ['square', 'fountain', 'statue'], 'A square with a fountain and a statue, ringed by houses and shops, with benches and an arch.'],
  ['warehouse_yard', 'Industrial', ['forklift', 'crate', 'storage'], 'A large warehouse with pallet racks, two forklifts, crates, containers, a fence and a road.'],
  ['city_park', 'City', ['park', 'pond', 'picnic'], 'A park with a pond and bridge, a fountain, a gazebo, picnic tables, swings and trees.'],
  ['concert_stage', 'Events', ['stage', 'music', 'show'], 'A stage with speakers, metal frames, barriers, two big tents and food stalls.'],
  ['outdoor_market', 'Shops and cafes', ['market', 'stall', 'tent'], 'Rows of market tables, tents and food stalls around a small fountain, next to a road.'],
  ['construction_site', 'Industrial', ['scaffolding', 'crane', 'building work'], 'Scaffolding, a tall crane, containers, pallets, forklifts and barriers on a building plot.'],
  ['festival_grounds', 'Events', ['festival', 'stage', 'fair'], 'A stage, tents, food stalls, picnic tables, a gazebo, a fountain and a pond near a road.'],
  ['empty_field', 'Farm', ['empty', 'open', 'grass'], 'Open ground with one tree, one rock, one bush and a low hill far off.'],
];
export const BUILT_IN_ENTRIES = Object.freeze(BUILT_IN.map(([id, category, tags, about]) => Object.freeze({
  id, name: TEMPLATES[id]().name, type: 'place', category, tags: Object.freeze(tags), about, world: () => buildTemplate(id),
})));
export const SOURCES = Object.freeze([BUILT_IN_ENTRIES, urban, nature, indoor, people, animals, films]);

// ---- checks: one plain reason, or null when the entry is good ----
const builderFor = { place: 'world', character: 'cast', animal: 'cast', film: 'film' };
const isPoint = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
const countItems = (w) => LAYERS.reduce((n, l) => n + w.layers[l].items.length, 0);

export function checkShape(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return 'not an object';
  if (typeof e.id !== 'string' || !/^[a-z0-9_]{1,60}$/.test(e.id)) return 'id must be lowercase letters, digits and underscores';
  if (typeof e.name !== 'string' || !e.name.trim() || e.name.length > 40 || e.name.trim().split(/\s+/).length > 4) return 'name must be 1 to 4 words';
  if (!Object.hasOwn(builderFor, e.type)) return 'unknown type';
  if (!CATEGORIES[e.type].includes(e.category)) return `category is not allowed for a ${e.type}`;
  if (!Array.isArray(e.tags) || e.tags.length < 1 || e.tags.length > 6 || !e.tags.every((t) => typeof t === 'string' && /^[a-z0-9][a-z0-9 -]{0,29}$/.test(t))) return 'tags must be 1 to 6 lowercase words';
  if (typeof e.about !== 'string' || e.about.length > MAX_ABOUT || !/\S.*\.$/.test(e.about)) return `about must be one sentence of at most ${MAX_ABOUT} characters ending in a full stop`;
  for (const k of ['world', 'cast', 'film']) if ((e[k] !== undefined) !== (builderFor[e.type] === k)) return `a ${e.type} needs exactly the ${builderFor[e.type]} builder`;
  if (typeof e[builderFor[e.type]] !== 'function') return `${builderFor[e.type]} must be a function`;
  if (e.opens !== undefined && (!Array.isArray(e.opens) || !e.opens.length || !e.opens.every((r) => TOOL_ROUTES[e.type].includes(r)))) return 'opens must be a list of tools this type can open in';
  return null;
}

// Is this item a cast member (added with add_cast, which keeps name, role, scale, look and face) rather than a plain thing in the cast layer?
function isMember(it) {
  if (CAST_KINDS.includes(it.kind)) return true;
  try { makeCastMember(structuredClone(it)); return true; } catch { return false; }
}
// A plain thing is added with add_item, which keeps only kind, label, position, params and rotationY: anything else would be lost, so it is refused.
const lostOnAdd = (it) => ['name', 'role', 'count', 'look', 'face'].find((k) => it[k] !== undefined) ?? (it.scale !== undefined && it.scale !== 1 ? 'scale' : it.heading !== undefined && it.heading !== 0 ? 'heading' : null);

export function checkCast(list) {
  if (!Array.isArray(list) || !list.length || list.length > MAX_PLACE_ITEMS) return 'cast must be a list of 1 or more items';
  for (const it of list) {
    if (!it || typeof it !== 'object' || typeof it.id !== 'string' || !it.id || typeof it.kind !== 'string') return 'a cast item needs an id and a kind';
    if (!isPoint(it.position)) return 'a cast item needs a position [x,y,z]';
    if (!CAST_KINDS.includes(it.kind) && !kindDef(it.kind)) return `unknown kind "${it.kind}"`;
    if (!isMember(it) && lostOnAdd(it)) return `a ${it.kind} in the cast cannot keep its ${lostOnAdd(it)}`;
  }
  return validateWorld(castWorldOf('check', list))[0] ?? null;
}

// Runs the entry's builder once and checks what it makes.
export function checkContent(e) {
  try {
    if (e.type === 'place') {
      const w = e.world(), errors = validateWorld(w);
      if (errors.length) return errors[0];
      if (countItems(w) > MAX_PLACE_ITEMS) return `a place holds at most ${MAX_PLACE_ITEMS} items`;
      for (const l of ['ground', 'build']) for (const it of w.layers[l].items) if (it.kind === undefined) return 'an item has no kind';
      return null;
    }
    if (e.type === 'film') {
      const f = e.film(), problem = validateFilm(f);
      if (problem) return problem;
      return f.items.some((i) => i.asset !== undefined) ? 'a film layout holds no media files' : null;
    }
    return checkCast(e.cast());
  } catch (err) { return `the builder failed: ${err.message}`; }
}

// Sources to { entries, rejected: [{ id, reason }] }. A bad or repeated entry is left out and named; nothing is thrown.
export function buildCatalogue(sources = SOURCES) {
  const entries = [], rejected = [], seen = new Set();
  for (const source of sources) {
    for (const e of Array.isArray(source) ? source : []) {
      let reason = null;
      try { reason = checkShape(e) ?? (seen.has(e.id) ? 'the id is already used' : checkContent(e)); } catch (err) { reason = `could not be read: ${err.message}`; }
      if (reason) {
        let id = '';
        try { if (typeof e?.id === 'string') id = e.id; } catch { /* even the id cannot be read */ }
        rejected.push({ id, reason }); continue;
      }
      seen.add(e.id); entries.push(e);
    }
  }
  return { entries, rejected };
}
let built = null;
export const catalogue = () => (built ??= buildCatalogue());

// ---- search and filter ----
const words = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
// The singular forms a typed word may stand for ("beaches" finds "beach", "cities" finds "city").
const forms = (w) => [w, w.endsWith('ies') ? w.slice(0, -3) + 'y' : '', w.endsWith('es') ? w.slice(0, -2) : '', w.endsWith('s') ? w.slice(0, -1) : ''].filter((f, i) => i === 0 || f.length > 2);
export function searchCatalogue(query, { category = '', type = '' } = {}, entries = catalogue().entries) {
  const q = words(query);
  return entries.filter((e) => {
    if ((type && e.type !== type) || (category && e.category !== category)) return false;
    const hay = words(`${e.name} ${e.tags.join(' ')} ${e.about} ${e.category}`);
    return q.every((w) => forms(w).some((f) => hay.some((h) => h.startsWith(f))));
  });
}
// The categories that have something in them, in the agreed order, with how many.
export function categoryCounts(entries) {
  return CATEGORY_ORDER.map((name) => ({ name, count: entries.filter((e) => e.category === name).length })).filter((c) => c.count);
}

// ---- which tools "Use" offers; the first is the recommended one ----
const TOOL_ROUTES = {
  place: ['scene-builder', 'layout-builder', 'view-maker'],
  character: ['scene-builder', 'view-maker', 'layout-builder'],
  animal: ['scene-builder', 'view-maker', 'layout-builder'],
  film: ['film-editor'],
};
const TOOL_LABEL = { 'scene-builder': 'Scene Builder', 'layout-builder': 'Layout Builder', 'view-maker': 'View Maker', 'film-editor': 'Film Editor' };
const VIEW_WHY = 'Shows it on its own so you can take pictures; your world is not changed.';
const PLACE_WHY = {
  'scene-builder': 'Opens it as your world so you can walk around, change it and film it.',
  'layout-builder': 'Opens it as your world, seen from above, so you can move things around.',
  'view-maker': VIEW_WHY,
};
const CAST_WHY = {
  'scene-builder': 'Adds it to the world you have open, as one step you can undo.',
  'view-maker': VIEW_WHY,
  'layout-builder': 'Adds it to the world you have open, then shows the plan from above.',
};
const WHY = { place: PLACE_WHY, character: CAST_WHY, animal: CAST_WHY, film: { 'film-editor': 'Opens this layout as your film, ready for your own clips and words.' } };
export const FILM_ONLY = 'A film layout is a set of titles and empty slots, not a 3D thing, so the 3D tools do not apply.';
export function toolsFor(entry) {
  const all = TOOL_ROUTES[entry?.type] ?? [];
  const routes = entry?.opens ? all.filter((r) => entry.opens.includes(r)) : all;
  return routes.map((route, i) => ({ route, label: TOOL_LABEL[route], why: WHY[entry.type][route], recommended: i === 0 }));
}

// ---- landing: what to hand to the other tools ----
// A small world holding only these cast items (View Maker shows a character or an animal on its own).
function castWorldOf(name, items) {
  const w = createWorld(name);
  w.layers.cast.items = structuredClone(items);
  return w;
}
// The world a template opens as on its own: a place as built, a character or animal in an otherwise empty world.
export function worldFor(entry) {
  return entry.type === 'place' ? entry.world() : castWorldOf(entry.name, entry.cast());
}
export const viewPrefill = (entry) => JSON.stringify({ v: 1, name: entry.name, world: saveWorld(worldFor(entry)) });
export const itemCount = (world) => countItems(world);

// The operations that ADD a character or animal to an open world near (x, z): one list, so one Undo step. New ids never repeat one in the world.
const MAX_AT = 1000, CLEAR = 1.5, STEP = 3;
export function castOps(world, items, centre = { x: 0, z: 0 }) {
  const used = new Set(LAYERS.flatMap((l) => world.layers[l].items.map((i) => i.id)));
  const nextId = (kind) => { const base = kind.replace(/_/g, '-'); let n = 1; while (used.has(`${base}-${n}`)) n++; used.add(`${base}-${n}`); return `${base}-${n}`; };
  const clamp = (v) => Math.max(-MAX_AT, Math.min(MAX_AT, Math.round(v * 100) / 100));
  const cx = Number.isFinite(centre?.x) ? centre.x : 0, cz = Number.isFinite(centre?.z) ? centre.z : 0;
  // step aside (east, then further south) until nothing of the cast already stands where the new ones would
  const there = world.layers.cast.items.filter((i) => isPoint(i.position));
  const taken = (dx, dz) => items.some((n) => there.some((o) => Math.hypot(o.position[0] - clamp(cx + dx + n.position[0]), o.position[2] - clamp(cz + dz + n.position[2])) < CLEAR));
  let dx = 0, dz = 0;
  for (let i = 0; i < 100 && taken(dx, dz); i++) { dx = ((i + 1) % 10) * STEP; dz = Math.floor((i + 1) / 10) * STEP; }
  const ops = [], ids = [];
  const given = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, structuredClone(o[k])]));
  for (const it of items) {
    const id = nextId(it.kind), position = [clamp(cx + dx + it.position[0]), it.position[1], clamp(cz + dz + it.position[2])];
    ids.push(id);
    // Whatever the cast checker takes (people, vehicles, crowds and any later kind it learns) goes in with add_cast and keeps every field.
    if (isMember(it)) {
      ops.push({ op: 'add_cast', id, kind: it.kind, position, ...given(it, ['heading', 'scale', 'name', 'role', 'count', 'label']) });
      if (it.look && Object.keys(it.look).length) ops.push({ op: 'set_look', id, ...structuredClone(it.look) });
      if (it.face) ops.push({ op: 'set_face', id, ...structuredClone(it.face) });
    } else {
      ops.push({ op: 'add_item', layer: 'cast', id, kind: it.kind, position, ...given(it, ['params', 'rotationY', 'label']) });
    }
  }
  return { ops, ids };
}

// ---- drawings for cards with no picture, from the template's own data ----
// Seen from above for a place ('plan'), from the front for a character or animal ('front'). Shapes are in metres, in drawing order.
export function drawing(world, view = 'plan') {
  const front = view === 'front';
  const shapes = buildScene(world).meshes.map((m) => {
    const turn = (m.rotation?.[1] ?? 0) * Math.PI / 180, c = Math.abs(Math.cos(turn)), s = Math.abs(Math.sin(turn));
    // a cylinder or cone lying on its side (a barrel roof, a pipe) is long along x or z, not round
    let [sx, sy, sz] = m.size, lying = false;
    const quarter = (deg) => Math.abs(Math.abs(((deg ?? 0) % 180 + 180) % 180) - 90) < 1;
    if (m.type === 'cylinder' || m.type === 'cone') {
      if (quarter(m.rotation?.[2])) { [sx, sy] = [sy, sx]; lying = true; } else if (quarter(m.rotation?.[0])) { [sz, sy] = [sy, sz]; lying = true; }
    }
    return {
      x: m.position[0], y: front ? -m.position[1] : m.position[2], w: front ? sx * c + sz * s : sx, h: front ? sy : sz,
      turn: front ? 0 : -turn, round: m.type === 'sphere' || (!front && !lying && (m.type === 'cylinder' || m.type === 'cone')), point: front && !lying && m.type === 'cone',
      thin: !front && !lying && m.type === 'cone',   // a roof or a hill: drawn see-through, so what stands under it still shows
      colour: m.colour, order: front ? m.position[2] : m.position[1] + sy / 2,
    };
  }).sort((a, b) => a.order - b.order);
  const bounds = shapes.reduce((b, p) => {
    const r = p.turn ? Math.hypot(p.w, p.h) / 2 : 0, hw = r || p.w / 2, hh = r || p.h / 2;
    return { minX: Math.min(b.minX, p.x - hw), maxX: Math.max(b.maxX, p.x + hw), minZ: Math.min(b.minZ, p.y - hh), maxZ: Math.max(b.maxZ, p.y + hh) };
  }, { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity });
  return { shapes, bounds: shapes.length ? bounds : null };
}
// The slots of a film layout, in time order: the words of each title, at most `max`.
export function filmSlots(film, max = 5) {
  return [...film.items].sort((a, b) => a.start - b.start || a.id.localeCompare(b.id)).slice(0, max).map((i) => String(i.text ?? i.name).replace(/\s+/g, ' ').trim() || 'Empty slot');
}
