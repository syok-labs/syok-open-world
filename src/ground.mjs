// The Ground tool: everything that is not the brush itself (that is ./terrain.mjs applyBrush). Pure: no DOM, no network, no clock, no random.
//  - a ground is made by itself, around the world, when somebody shapes a world that has none
//  - plain sentences ("make a hill behind the house") are read here with no model and turned into ordinary terrain operations
//  - the height map files (16-bit grey PNG, and the same numbers as a plain .r16 file) for game tools
import { createTerrain, applyBrush, validateTerrain, sampleHeight, heightRange, TERRAIN_ID, TERRAIN_KIND } from './terrain.mjs';
import { buildKind } from './kinds.mjs';
import { crc32 } from './zip.mjs';
import { digItems, toWorld } from './dig.mjs';

export const GROUND_SIZE = 65;        // points per side of a ground made by itself (128 m across)
export const GROUND_MAX_SIZE = 129;   // the most points per side the tool makes by itself
export const GROUND_CELL = 2;         // metres between points
export const GROUND_MAX_CELL = 8;     // so the largest ground made by itself is 1024 m across
export const MAX_CHANGE = 20;         // metres one sentence can raise or dig

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r3 = (v) => Math.round(v * 1000) / 1000 || 0;
const turn = ([x, z], deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; };

export const groundOf = (world) => (world.layers.ground?.items ?? []).find((i) => i.id === TERRAIN_ID && i.kind === TERRAIN_KIND && !validateTerrain(i)) ?? null;
export const originOf = (t) => t.position ?? [0, 0, 0];

// The operations that make a flat ground centred on the middle of the world, big enough for what stands there and for `points` ([x, z]).
export function groundOps(world, points = []) {
  const all = [...points];
  for (const layer of ['ground', 'build', 'cast']) for (const it of world.layers[layer]?.items ?? []) if (Array.isArray(it.position)) all.push([it.position[0], it.position[2]]);
  const half = Math.max(0, ...all.map(([x, z]) => Math.max(Math.abs(x), Math.abs(z)))) + 12;
  const size = half <= ((GROUND_SIZE - 1) * GROUND_CELL) / 2 ? GROUND_SIZE : GROUND_MAX_SIZE;
  const cell = clamp(Math.ceil((2 * half) / (size - 1)), GROUND_CELL, GROUND_MAX_CELL);
  const at = -((size - 1) * cell) / 2;
  return {
    ops: [{ op: 'terrain_create', size, cell, amplitude: 0 }, { op: 'move_item', layer: 'ground', id: TERRAIN_ID, position: [at, 0, at] }],
    terrain: { ...createTerrain({ size, cell }), position: [at, 0, at] },
  };
}

// ---- words ----
const SIZE = { small: [0.5, 0.6], little: [0.5, 0.6], tiny: [0.4, 0.5], big: [1.6, 1.5], large: [1.6, 1.5], huge: [2.5, 2.2], tall: [1.7, 1], deep: [1.7, 1], low: [0.5, 1.2], gentle: [0.6, 1.4], shallow: [0.5, 1.1], wide: [1, 1.7] };
const SIZES = Object.keys(SIZE).join('|');
const PAINTS = { grass: 'grass', grassy: 'grass', lawn: 'grass', sand: 'sand', sandy: 'sand', rock: 'rock', rocks: 'rock', rocky: 'rock', stone: 'rock', stony: 'rock', snow: 'snow', snowy: 'snow', dirt: 'dirt', soil: 'dirt', mud: 'dirt', muddy: 'dirt', earth: 'dirt', path: 'path', gravel: 'path' };
const PAINT = Object.keys(PAINTS).join('|');
const GROUND = '(?:ground|land|terrain|earth)';
const PREP = 'behind|in front of|next to|to the side of|beside|near to|near|close to|by|underneath|under|beneath|below|around|on top of|on|at';
const PLACE = `(?: (?:(${PREP}) (?:the |a |an |my |this |that )?([a-z0-9' -]{1,40}?)|(here|there|in the middle|in the centre|in the center)))?`;
const METRES = '(\\d+(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten)\\s*(?:m|metres?|meters?)\\b';
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const MAKE = '(?:make|add|build|create|raise|put)(?: me)?';

const re = (s) => new RegExp(`^${s}$`);
const HILL = re(`${MAKE} (?:a|an|another) ((?:(?:${SIZES}) )*)(?:hill|mound|bump)${PLACE}`);
const DIP = re(`(?:dig|make|add|create|put)(?: me)? (?:a|an|another) ((?:(?:${SIZES}) )*)(?:(?:pond[- ]shaped|pond|round|bowl[- ]shaped) )?(?:dip|hole|hollow|pit|ditch|dent)(?: in the ${GROUND})?${PLACE}`);
const UP = re(`(?:raise|lift)(?: up)? (?:(all(?: of)?|the whole) )?(?:the )?${GROUND}(?: up)?${PLACE}`);
const DOWN = re(`(?:lower|sink)(?: down)? (?:(all(?: of)?|the whole) )?(?:the )?${GROUND}(?: down)?${PLACE}`);
const FLAT = re(`(?:flatten|level)(?: out)? (?:(all(?: of)?|the whole) )?(?:the )?${GROUND}(?: flat)?${PLACE}`);
const FLAT2 = re(`make (?:(all(?: of)?|the whole) )?(?:the )?${GROUND} (?:flat|level)${PLACE}`);
const SMOOTH = re(`smooth(?: out| down)? (?:(all(?: of)?|the whole) )?(?:the )?${GROUND}${PLACE}`);
const SMOOTH2 = re(`make (?:(all(?: of)?|the whole) )?(?:the )?${GROUND} (?:smooth|smoother)${PLACE}`);
const TURN = re(`(?:make|turn) (?:(all(?: of)?|the whole) )?(?:the )?${GROUND} (?:(?:in)?to )?(${PAINT})${PLACE}`);
const COVER = re(`(?:paint|cover|colour|color) (?:(all(?: of)?|the whole) )?(?:the )?${GROUND}${PLACE} (?:(?:with|in|as|like) )?(${PAINT})${PLACE}`);
const ONTO = re(`(?:paint|put|add|spread|sprinkle) (?:some )?(${PAINT}) (?:on|over|onto) (?:(all(?: of)?|the whole) )?(?:the )?${GROUND}${PLACE}`);
const PATH = re(`(?:paint|draw|make|lay|add|create|put)(?: me)? (?:a |an )?(?:(${PAINT}) )?path from (?:the |a |my )?([a-z0-9' -]{1,40}?) to (?:the |a |my )?([a-z0-9' -]{1,40})`);
const RESET = re(`(?:reset|clear) (?:all )?(?:of )?(?:the )?${GROUND}`);
const EXPORT = re('(?:download|save|export)(?: me)? (?:the |a |my )?(?:ground )?height ?map(?: (?:as )?(?:a )?(?:file|picture|png))?');

// One sentence -> a ground intent { do: 'ground', act, ... }, or null. No world is needed: it is the same answer every time.
export function parseGround(sentence) {
  if (typeof sentence !== 'string' || sentence.length > 140) return null;
  let s = sentence.toLowerCase().replace(/[’]/g, "'").replace(/[,.!?]+(?=\s|$)/g, '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:(?:please|can you|could you|would you) )+/, '').replace(/ please$/, '');
  if (/\b(?:and|then)\b/.test(s)) return null;   // two requests in one sentence go on to the words box
  const out = { do: 'ground' };
  const by = new RegExp(`(?: by| that is)? ${METRES}(?: (?:high|tall|deep|up|down))?`).exec(s);
  if (by) { out.metres = NUM[by[1]] ?? Number(by[1]); s = s.replace(by[0], '').trim(); }
  const where = (m, i) => { if (m[i]) { out.prep = m[i]; out.place = m[i + 1].trim(); } };
  const all = (v) => { if (v) out.all = true; };
  const sizes = (words) => { const list = words.trim().split(' ').filter(Boolean); if (list.length) out.sizes = list; };
  let m;
  if (EXPORT.test(s)) return { do: 'ground', act: 'export' };
  if ((m = HILL.exec(s))) { out.act = 'hill'; sizes(m[1]); where(m, 2); return out; }
  if ((m = DIP.exec(s))) { out.act = 'dip'; sizes(m[1]); where(m, 2); return out; }
  if ((m = UP.exec(s))) { out.act = 'raise'; all(m[1]); where(m, 2); return out; }
  if ((m = DOWN.exec(s))) { out.act = 'lower'; all(m[1]); where(m, 2); return out; }
  if (out.metres !== undefined) return null;   // a length only means something for up and down
  if ((m = FLAT.exec(s) ?? FLAT2.exec(s))) { out.act = 'flatten'; all(m[1]); where(m, 2); return out; }
  if ((m = SMOOTH.exec(s) ?? SMOOTH2.exec(s))) { out.act = 'smooth'; all(m[1]); where(m, 2); return out; }
  if ((m = TURN.exec(s))) { out.act = 'paint'; all(m[1]); out.material = PAINTS[m[2]]; where(m, 3); return out; }
  if ((m = COVER.exec(s))) { out.act = 'paint'; all(m[1]); out.material = PAINTS[m[5]]; where(m, m[2] ? 2 : 6); return out; }
  if ((m = ONTO.exec(s))) { out.act = 'paint'; all(m[2]); out.material = PAINTS[m[1]]; where(m, 3); return out; }
  if ((m = PATH.exec(s))) return { do: 'ground', act: 'path', material: PAINTS[m[1] ?? 'path'], from: m[2].trim(), to: m[3].trim() };
  if (RESET.test(s)) return { do: 'ground', act: 'reset', all: true };
  return null;
}

// How far a thing reaches from its own middle, flat slabs included (paving hides the ground under it).
function slabOver(world, [x, z]) {
  for (const layer of ['ground', 'build']) for (const it of world.layers[layer]?.items ?? []) {
    if (it.kind !== 'city_ground' && it.kind !== 'floor_slab') continue;
    let p; try { p = buildKind(it.kind, it.params)[0]; } catch { continue; }
    const [lx, lz] = turn([x - it.position[0], z - it.position[2]], -(it.rotationY ?? 0));
    if (Math.abs(lx) <= p.size[0] / 2 && Math.abs(lz) <= p.size[2] / 2) return true;
  }
  return false;
}

/**
 * The operations for one parsed sentence: { ok: true, ops, message } or { ok: false, message }. All of them together are one Undo step.
 * find(word) -> the things that word could mean, each { id, layer, item, at: [x,z], rot, box: {x0,x1,z0,z1}, label } (director.mjs places).
 * centre = [x, z], the middle of the view. selected = id of the selected thing, for "here" and "this".
 */
export function compileGround(world, it, { find, centre = [0, 0], selected = null, all: things = [] }) {
  const no = (message) => ({ ok: false, message });
  if (it.act === 'export') return no('Press “Download height map” in the Ground tool.');
  const have = groundOf(world);
  if (have?.label === 'captured') return no('This ground was made from a scan, so the Ground tool leaves it as it is.');

  const lost = [];
  const nearest = (list, from) => [...list].sort((a, b) => Math.hypot(a.at[0] - from[0], a.at[1] - from[1]) - Math.hypot(b.at[0] - from[0], b.at[1] - from[1]) || (a.id < b.id ? -1 : 1))[0];
  const thingFor = (word, from = centre) => {
    const pronoun = /^(?:it|this|that|here|there|selected (?:object|thing|one))$/.test(word);
    const t = pronoun ? things.find((p) => p.id === selected) : nearest(find(word), from);
    if (!t) lost.push(word);
    return t ?? null;
  };
  const thing = it.place ? thingFor(it.place) : null;
  const reach = thing ? Math.hypot(thing.box.x1 - thing.box.x0, thing.box.z1 - thing.box.z0) / 2 : 0;
  const mid = thing ? (() => { const o = turn([(thing.box.x0 + thing.box.x1) / 2, (thing.box.z0 + thing.box.z1) / 2], thing.rot); return [thing.at[0] + o[0], thing.at[1] + o[1]]; })() : null;
  const prep = it.prep ?? '';
  const under = !!thing && /^(?:under|underneath|beneath|below|on|on top of|at)$/.test(prep);
  // beside a thing: far enough out that a shape of this radius does not reach it
  const beside = (radius) => {
    const { x0, x1, z0, z1 } = thing.box;
    const dir = prep === 'behind' ? [0, -1] : prep === 'in front of' ? [0, 1] : [1, 0];
    const half = dir[0] ? (x1 - x0) / 2 : (z1 - z0) / 2;
    const o = turn([dir[0] * (half + radius + 0.5), dir[1] * (half + radius + 0.5)], thing.rot);
    return [mid[0] + o[0], mid[1] + o[1]];
  };

  const scale = (it.sizes ?? []).reduce((a, w) => [a[0] * SIZE[w][0], a[1] * SIZE[w][1]], [1, 1]);
  const amount = (usual) => r3(clamp(it.metres ?? usual * scale[0], 0.1, MAX_CHANGE));
  let dabs = [], spot = mid ?? centre, size = 0, path = null, heightM = 0;
  if (it.act === 'hill' || it.act === 'dip') {
    heightM = amount(it.act === 'hill' ? 3 : 2);
    const radius = r3(Math.min(60, Math.max((it.act === 'hill' ? 9 : 6) * scale[1], heightM * 2.2)));   // wide enough to walk up
    if (thing) spot = under ? mid : beside(radius);
    size = radius;
  } else if (it.act === 'raise' || it.act === 'lower') {
    heightM = amount(1);
    size = under ? reach + 0.5 + Math.max(3, heightM * 2.5) : Math.max(8, heightM * 2.5);
    if (thing && !under) spot = beside(size);
  } else if (it.act === 'flatten' || it.act === 'smooth') {
    size = thing ? reach + 6 : 10;
    if (thing && !under && !/^(?:near|near to|close to|by|around)$/.test(prep)) spot = beside(size);
  } else if (it.act === 'paint') {
    size = thing ? reach + (under ? 2 : 5) : 8;
    if (thing && (prep === 'behind' || prep === 'in front of')) { size = 6; spot = beside(size); }
  } else if (it.act === 'path') {
    const a = thingFor(it.from), b = a ? thingFor(it.to, a.at) : null;
    if (!a || !b) return no(`I could not find “${lost[0] ?? it.to}” in this world, so no path was painted.`);
    if (a.id === b.id) return no('A path needs two different places.');
    path = [a.at, b.at]; spot = a.at; size = 2.5;
  }

  const ops = [];
  let terrain = have;
  if (!terrain) {
    const made = groundOps(world, [spot, ...(path ?? [])]);
    ops.push(...made.ops); terrain = made.terrain;
  }
  const [ox, oy, oz] = originOf(terrain), extent = (terrain.size - 1) * terrain.cell;
  const off = ([x, z], r) => x < ox - r || z < oz - r || x > ox + extent + r || z > oz + extent + r;
  if (!it.all && (path ?? [spot]).some((p) => off(p, path ? 0 : size))) return no(`That spot is off the ground, which is ${extent} m across.`);
  const local = ([x, z]) => [r3(x - ox), r3(z - oz)];
  const brush = (tool, p, radius, extra = {}) => { const [x, z] = local(p); dabs.push({ tool, x, z, radius: r3(radius), ...extra }); };
  if (it.all) { spot = [ox + extent / 2, oz + extent / 2]; size = extent * 2; }
  // under a thing the level part has to take in every grid point around its footprint, so no corner of it is left hanging
  const core = under ? r3(reach + terrain.cell * 1.5) : 0;
  if (under && !it.all && ['raise', 'lower', 'flatten'].includes(it.act)) size = Math.max(size, core + terrain.cell * 2);
  const everywhere = it.all ? { core: r3(extent * 1.5) } : null;

  if (it.act === 'hill' || it.act === 'dip') {
    let left = heightM;
    while (left > 0) { const s = Math.min(10, left); brush(it.act === 'hill' ? 'raise' : 'lower', spot, size, { strength: r3(s) }); left = r3(left - s); }
  } else if (it.act === 'raise' || it.act === 'lower') {
    let left = heightM;
    while (left > 0) { const s = Math.min(10, left); brush(it.act === 'raise' ? 'raise' : 'lower', spot, size, { strength: r3(s), ...(everywhere ?? (under ? { core } : {})) }); left = r3(left - s); }
  } else if (it.act === 'flatten' || it.act === 'reset') {
    // under a thing the ground goes to the thing's own foot, so it neither sinks nor floats
    const height = it.all ? 0 : under ? (thing.item.position[1] ?? 0) - oy : sampleHeight(terrain, spot[0] - ox, spot[1] - oz);
    brush('flatten', spot, size, { strength: 1, height: r3(height), ...(everywhere ?? { core: under ? core : r3(thing ? reach + 0.5 : size / 2) }) });
    if (it.act === 'reset') brush('paint', spot, size, { material: 'grass', ...everywhere });
  } else if (it.act === 'smooth') {
    for (let k = 0; k < 4; k++) brush('smooth', spot, size, { strength: 1, ...(everywhere ?? { core: r3(size / 2) }) });
  } else if (it.act === 'paint') {
    brush('paint', spot, size, { material: it.material, ...(everywhere ?? { core: r3(size - 0.5) }) });
  } else if (path) {
    const [a, b] = path, length = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(length / terrain.cell));
    for (let k = 0; k <= n; k++) brush('paint', [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n], terrain.cell * 1.1, { material: it.material, core: r3(terrain.cell * 0.75) });
  }

  let after = terrain;
  for (const d of dabs) after = applyBrush(after, d);
  if (after.heights.every((h, k) => h === terrain.heights[k]) && after.materials.every((v, k) => v === terrain.materials[k])) {
    return no(it.act === 'paint' || it.act === 'path' ? `The ground there is already ${it.material === 'path' ? 'a path' : it.material}.` : it.act === 'smooth' ? 'The ground there is already smooth.' : it.act === 'flatten' || it.act === 'reset' ? 'The ground there is already flat.' : 'The ground could not go any further.');
  }
  ops.push(...dabs.map((d) => ({ op: 'terrain_brush', ...d })));

  const change = (p) => sampleHeight(after, p[0] - ox, p[1] - oz) - sampleHeight(terrain, p[0] - ox, p[1] - oz);
  const notes = [];
  // "raise the ground under the tower": the tower goes with its ground
  let moved = null;
  if (under && (it.act === 'raise' || it.act === 'lower') && thing.item.position) {
    const [x, y, z] = thing.item.position, dy = r3(change(mid));
    if (dy) { ops.push({ op: 'move_item', layer: thing.layer, id: thing.id, position: [x, r3(y + dy), z] }); moved = thing.id; }
  }
  const stuck = things.filter((p) => p.id !== moved && p.item.kind !== 'ribbon' && p.item.kind !== 'area' && p.item.kind !== 'dig_block' && Math.abs(change(p.at)) > 0.3).length;

  const where = it.all || it.act === 'path' ? '' : thing ? ` ${prep} the ${thing.label}`.replace(/ (?:near to|close to) /, ' near ') : ' in the middle of your view';
  const whole = it.all ? 'all the ground' : 'the ground';
  const surface = it.material === 'path' ? 'a path' : it.material;
  const said = it.act === 'hill' ? `Made a hill ${heightM} m high${where}`
    : it.act === 'dip' ? `Dug a dip ${heightM} m deep${where}`
      : it.act === 'raise' ? `Raised ${whole}${where} by ${heightM} m`
        : it.act === 'lower' ? `Lowered ${whole}${where} by ${heightM} m`
          : it.act === 'flatten' ? `Flattened ${whole}${where}`
            : it.act === 'reset' ? 'Made all the ground flat grass again'
              : it.act === 'smooth' ? `Smoothed ${whole}${where}`
                : it.act === 'path' ? `Painted a ${it.material === 'path' ? '' : `${it.material} `}path from the ${find(it.from).length ? it.from : 'start'} to the ${it.to}`
                  : `Painted ${surface} on ${whole}${where}`;
  notes.push(`${said} with the Ground tool.`);
  if (lost.length) notes.push(`I could not find “${lost[0]}”, so I used the middle of your view.`);
  if (moved) notes.push(`The ${thing.label} went ${it.act === 'raise' ? 'up' : 'down'} with it.`);
  if (stuck) notes.push(`${stuck === 1 ? '1 thing stands' : `${stuck} things stand`} on the changed ground and did not move.`);
  if (rockStayed(world, terrain, after, moved)) notes.push(ROCK_STAYED);
  if (!it.all && slabOver(world, spot)) notes.push('Paving covers that spot, so you may not see the change there.');
  return { ok: true, ops, message: notes.join(' ') };
}

// A rock block (Dig) keeps its own height: it does not settle onto new ground. True when the ground changed under one that stayed.
export function rockStayed(world, before, after, moved = null) {
  if (!after) return false;
  const [ox, , oz] = originOf(after);
  return digItems(world).some((b) => b.id !== moved && [-0.5, -0.25, 0, 0.25, 0.5].some((u) => [-0.5, -0.25, 0, 0.25, 0.5].some((v) => {
    const [x, , z] = toWorld(b, u * b.size[0], 0, v * b.size[2]);
    return Math.abs(sampleHeight(after, x - ox, z - oz) - (before ? sampleHeight(before, x - ox, z - oz) : 0)) > 0.05;
  })));
}
export const ROCK_STAYED = 'The rock block stayed at its own height: it does not settle onto new ground.';

// ---- height map files ----
export function heightInfo(t) {
  const { min, max } = heightRange(t);
  return { points: t.size, metres: (t.size - 1) * t.cell, min: r3(min), max: r3(max) };
}
export const heightInfoText = (t) => {
  const i = heightInfo(t);
  return `Height map: ${i.points} x ${i.points} points over ${i.metres} m by ${i.metres} m. Black is ${i.min.toFixed(2)} m, white is ${i.max.toFixed(2)} m.`;
};
// Whole numbers 0..65535, row by row from the far (-z) edge, left (-x) to right: 0 is the lowest ground, 65535 the highest. Flat ground is all 0.
export function heightLevels(t) {
  const { min, max } = heightRange(t), span = max - min;
  return Uint16Array.from(t.heights, (h) => (span > 0 ? Math.round(((h - min) / span) * 65535) : 0));
}
// The same numbers as a plain 16-bit file (low byte first), the ".r16" kind.
export function heightRaw(t) {
  const levels = heightLevels(t), out = new Uint8Array(levels.length * 2), view = new DataView(out.buffer);
  levels.forEach((v, i) => view.setUint16(i * 2, v, true));
  return out;
}
const adler32 = (b) => { let a = 1, c = 0; for (let i = 0; i < b.length; i++) { a = (a + b[i]) % 65521; c = (c + a) % 65521; } return ((c << 16) | a) >>> 0; };
const join = (parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0); return b; };
const chunk = (type, data) => { const body = join([Uint8Array.from(type, (c) => c.charCodeAt(0)), data]); return join([u32(data.length), body, u32(crc32(body))]); };
// zlib wrapper around stored (uncompressed) blocks: nothing to get wrong, and a 129 x 129 map is only 33 KB
function zlibStored(data) {
  const parts = [Uint8Array.of(0x78, 0x01)];
  for (let at = 0; at < data.length; at += 65535) {
    const piece = data.subarray(at, at + 65535), n = piece.length;
    parts.push(Uint8Array.of(at + n >= data.length ? 1 : 0, n & 255, n >> 8, ~n & 255, (~n >> 8) & 255), piece);
  }
  return join([...parts, u32(adler32(data))]);
}
// A 16-bit greyscale PNG of the ground: one pixel per grid point.
export function heightPng(t) {
  const n = t.size, levels = heightLevels(t), rows = new Uint8Array(n * (1 + n * 2));
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const at = j * (1 + n * 2) + 1 + i * 2, v = levels[j * n + i];
    rows[at] = v >> 8; rows[at + 1] = v & 255;
  }
  const head = join([u32(n), u32(n), Uint8Array.of(16, 0, 0, 0, 0)]);
  return join([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', head), chunk('IDAT', zlibStored(rows)), chunk('IEND', new Uint8Array(0))]);
}
export const heightFileName = (world, t, ext) => {
  const i = heightInfo(t), slug = String(world.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'world';
  return `${slug}-height-${i.points}x${i.points}-${i.metres}m-from${i.min.toFixed(2)}-to${i.max.toFixed(2)}.${ext}`;
};
