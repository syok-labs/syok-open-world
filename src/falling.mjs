// The sentence forms of "Falling and colliding", read and carried out with no model. The set is small on purpose:
//   drop it | drop the CRATE | drop a ball | drop 3 crates
//   make the boxes fall | let the crates topple
//   stack 4 crates | pile up crates and knock them over
//   knock the crates over | push the crate left | push it | topple the stack
//   let the ball roll down the hill | roll the ball right
// parseFall returns one intent or null (the sentence is somebody else's); compileFall turns it into checked operations. Pure.
import { kindDef, ALIASES } from './kinds.mjs';
import { TERRAIN_KIND, sampleHeight, validateTerrain } from './terrain.mjs';
import { canBeLoose, looseItems, FLAT_KINDS, LOOSE_LAYERS } from './motion.mjs';
import { partsOf } from './physics.mjs';

const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, some: 3 };
const COUNT = `(?:\\d{1,2}|${Object.keys(NUM).join('|')})`;
const CRATE = /^(?:(?:wooden )?(?:crates?|box(?:es)?)|stack|pile)$/;
const BALL = /^balls?$/;
const PRONOUN = /^(?:it|this|that|them|them all|everything)$/;
const DIRECTIONS = { left: [-1, 0], right: [1, 0], forward: [0, 1], forwards: [0, 1], back: [0, -1], backward: [0, -1], backwards: [0, -1] };
const DIR = '(left|right|forwards?|back(?:wards?)?)';
export const MAX_STACK = 20;
const DROP_HEIGHT = 3, PUSH_SPEED = 5, ROLL_SPEED = 4;

const bareWords = (s) => s.replace(/^(?:all )?(?:(?:the|a|an|that|this|those|these) )+/, '').trim();
const countOf = (w) => NUM[w] ?? Number(w);
const kindFor = (word) => {
  if (CRATE.test(word)) return 'crate';
  if (BALL.test(word)) return 'ball';
  for (const w of [word, word.replace(/s$/, '')]) { const k = w.replace(/ /g, '_'), name = ALIASES[k] ?? k; if (kindDef(name) && !FLAT_KINDS.includes(name)) return name; }
  return null;
};

// The things a phrase means: { things:[{layer,item}], word } or null when the phrase is not about a thing at all.
function things(world, phrase, find) {
  const word = bareWords(phrase);
  if (PRONOUN.test(word)) return { things: null, word };   // decided when the sentence is carried out (what is selected)
  const all = LOOSE_LAYERS.flatMap((layer) => (world.layers[layer]?.items ?? []).map((item) => ({ layer, item }))).filter((t) => canBeLoose(t.layer, t.item));
  const plural = /(?:s|es)$/.test(word) || word === 'stack' || word === 'pile';
  if (CRATE.test(word)) return { things: all.filter((t) => t.item.kind === 'crate' || t.item.kind === 'crate_stack'), word, plural };
  if (BALL.test(word)) return { things: all.filter((t) => t.item.kind === 'ball'), word, plural };
  const hits = find.places(world, word).map((p) => all.find((t) => t.item.id === p.id && t.layer === p.layer)).filter(Boolean);
  return hits.length ? { things: hits, word, plural } : null;
}

export function parseFall(sentence, world, find) {
  const s = String(sentence).toLowerCase().replace(/[.!?]+\s*$/, '').replace(/,/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(?:(?:please|now|then|and|can you|could you) )+/, '').replace(/ please$/, '');
  if (!s || s.length > 120) return null;
  const somebody = (phrase) => /^(?:him|her|he|she)$/.test(bareWords(phrase)) || find.people(world, bareWords(phrase)).length > 0;
  const about = (verb, phrase, extra = {}) => {
    if (somebody(phrase)) return null;
    const t = things(world, phrase, find);
    return t ? { do: 'fall', verb, target: bareWords(phrase), ...extra } : null;
  };
  let m;
  if ((m = new RegExp(`^(?:stack|pile)(?: up)?(?: (${COUNT}))?(?: of)?(?: the)? (?:wooden )?(crates?|boxes|box)(?: up)?( (?:and|then|and then) (?:knock|push|topple) (?:them|it|the stack|the pile)(?: all)?(?: (?:over|down))?)?$`).exec(s))) {
    return { do: 'fall', verb: 'stack', count: m[1] ? countOf(m[1]) : 3, knock: !!m[3] };
  }
  if ((m = /^drop (.+?)(?: from (?:a )?height)?(?: on(?:to)? the (?:ground|floor))?$/.exec(s))) {
    const added = new RegExp(`^(${COUNT}) (.+)$`).exec(m[1]);
    if (added && kindFor(added[2])) return { do: 'fall', verb: 'add', count: countOf(added[1]), kind: kindFor(added[2]) };
    return about('drop', m[1]);
  }
  if ((m = new RegExp(`^(?:let|make) (.+?) roll(?: (down ?hill|down the hill|down)| (?:to the )?${DIR})?$`).exec(s)
    ?? new RegExp(`^roll (.+?)(?: (down ?hill|down the hill|down)| (?:to the )?${DIR})?$`).exec(s))) {
    const intent = { do: 'fall', verb: 'roll', target: bareWords(m[1]), ...(m[2] ? { hill: true } : {}), ...(m[3] ? { dir: m[3] } : {}) };
    if (somebody(m[1])) return null;
    return BALL.test(intent.target) || things(world, m[1], find) ? intent : null;
  }
  if ((m = /^(?:let|make) (.+?) (?:all )?(?:fall|topple|tumble)(?: down| over)?$/.exec(s) ?? /^(.+?) (?:all )?(?:falls?|topples?|tumbles?)(?: down| over)?$/.exec(s))) return about('fall', m[1]);
  if ((m = new RegExp(`^(?:knock|tip|push|shove|topple) (?:over |down )?(.+?)(?: (?:over|down))?(?: (?:to the )?${DIR})?$`).exec(s))) return about('push', m[1], m[2] ? { dir: m[2] } : {});
  return null;
}

// ---- carrying out ----
const r2 = (v) => Math.round(v * 100) / 100 || 0;
const unit = (x, z, other = [0, -1]) => { const l = Math.hypot(x, z); return l > 1e-6 ? [x / l, z / l] : other; };

function scene(world) {
  const terrain = (world.layers.ground?.items ?? []).find((i) => i.kind === TERRAIN_KIND && !validateTerrain(i)) ?? null;
  const [tx = 0, ty = 0, tz = 0] = terrain?.position ?? [];
  const span = terrain ? (terrain.size - 1) * terrain.cell : 0;
  const ground = (x, z) => (terrain && x >= tx && x <= tx + span && z >= tz && z <= tz + span ? ty + sampleHeight(terrain, x - tx, z - tz) : 0);
  // height and half width of a thing made from parts
  const size = (item) => {
    let parts = [];
    try { parts = item.model ? [] : partsOf(item); } catch { parts = []; }
    if (!parts.length) return { top: 1, wide: 0.5 };
    return { top: Math.max(...parts.map((p) => p.offset[1] + p.size[1] / 2)), wide: Math.max(...parts.map((p) => Math.max(Math.abs(p.offset[0]) + p.size[0] / 2, Math.abs(p.offset[2]) + p.size[2] / 2))) };
  };
  const solid = LOOSE_LAYERS.flatMap((l) => world.layers[l]?.items ?? []).filter((i) => Array.isArray(i.position) && !FLAT_KINDS.includes(i.kind) && kindDef(i.kind));
  return { terrain, tx, ty, tz, span, ground, size, solid };
}

// The nearest spot to `from` with room for a thing `wide` metres to each side. `fallsTo` gives the direction a pile there would be
// pushed, and `reach` how far it needs clear that way, so that it does not land against a wall.
function freeSpot(sc, from, wide, fallsTo = null, reach = 0) {
  const taken = (x, z) => sc.solid.some((i) => Math.hypot(x - i.position[0], z - i.position[2]) < wide + sc.size(i).wide);
  const blocked = (x, z) => {
    if (taken(x, z)) return true;
    const dir = fallsTo?.(x, z);
    for (let d = 1; dir && d <= reach; d++) if (taken(x + dir[0] * d, z + dir[1] * d)) return true;
    return false;
  };
  for (let ring = 0; ring < 30; ring++) {
    for (let k = 0; k < (ring ? 8 : 1); k++) {
      const a = (k / 8) * Math.PI * 2, x = r2(from.x + Math.cos(a) * ring * 1.5), z = r2(from.z + Math.sin(a) * ring * 1.5);
      if (!blocked(x, z)) return { x, z };
    }
  }
  return { x: r2(from.x), z: r2(from.z) };
}

// Where to put a ball so that it rolls: the steepest side just off the top of a hill. null when the scene has no hill.
function hillSide(sc, world, near, radius) {
  const mound = (world.layers.ground?.items ?? []).filter((i) => i.kind === 'hill_marker')
    .sort((a, b) => Math.hypot(a.position[0] - near.x, a.position[2] - near.z) - Math.hypot(b.position[0] - near.x, b.position[2] - near.z))[0];
  if (mound) {
    const p = partsOf(mound)[0], [w, h] = p.size, off = w * 0.15, dir = unit(near.x - mound.position[0], near.z - mound.position[2], [0, 1]);
    const y = mound.position[1] + p.offset[1] + (h / 2) * Math.sqrt(1 - (off / (w / 2)) ** 2) + 0.05;
    return { x: r2(mound.position[0] + dir[0] * off), y: r2(y), z: r2(mound.position[2] + dir[1] * off), dir };
  }
  const t = sc.terrain;
  if (!t) return null;
  let top = 0;
  for (let i = 1; i < t.heights.length; i++) if (t.heights[i] > t.heights[top]) top = i;
  const px = sc.tx + (top % t.size) * t.cell, pz = sc.tz + Math.floor(top / t.size) * t.cell;
  let best = null;
  for (let k = 0; k < 8; k++) {
    const dir = [Math.cos((k / 8) * Math.PI * 2), Math.sin((k / 8) * Math.PI * 2)];
    const drop = sc.ground(px, pz) - sc.ground(px + dir[0] * 6, pz + dir[1] * 6);
    if (!best || drop > best.drop) best = { dir: dir.map(r2), drop };
  }
  if (best.drop < 0.8) return null;
  const x = r2(px + best.dir[0]), z = r2(pz + best.dir[1]);
  return { x, y: r2(sc.ground(x, z) + radius * 0.2 + 0.05), z, dir: best.dir };
}

// { ops, message } or { error }. context: { selected, at:{x,z} (the middle of the view), viewFrom:[x,y,z] (where the person looks from) }
export function compileFall(world, it, context, find) {
  const sc = scene(world), ops = [];
  const ids = new Set(Object.values(world.layers).flatMap((l) => l.items.map((i) => i.id)));
  const newId = (kind) => { let n = 1; while (ids.has(`${kind}-${n}`)) n++; ids.add(`${kind}-${n}`); return `${kind}-${n}`; };
  const at = context.centre ?? { x: 0, z: 0 };
  const firstCamera = world.layers.shoot?.items.find((c) => c.keyframes?.length)?.keyframes[0].position;
  const awayFrom = (x, z) => { const v = firstCamera ?? context.viewFrom ?? [x, 0, z + 10]; return unit(x - v[0], z - v[2]); };
  const add = (kind, position, extra = {}) => { const id = newId(kind); ops.push({ op: 'add_item', layer: 'build', id, kind, position: position.map(r2), ...extra }); return id; };
  const loose = (layer, id, push = null) => ops.push({ op: 'set_loose', layer, id, loose: true, push: push && push.map(r2) });
  const many = (n, word) => `${n} ${word}${n === 1 ? '' : word.endsWith('x') ? 'es' : 's'}`;

  if (it.verb === 'stack') {
    if (!(it.count >= 1 && it.count <= MAX_STACK)) return { error: `A stack is 1 to ${MAX_STACK} crates.` };
    const size = 0.9;
    let base = 1;
    if (it.count > 4) while ((base * (base + 1)) / 2 < it.count) base++;       // more than four: a pyramid, not a thin column
    const rows = base === 1 ? it.count : base;
    const spot = freeSpot(sc, at, (base * size) / 2 + 0.3, it.knock ? awayFrom : null, rows * size + 1), away = awayFrom(spot.x, spot.z), side = [-away[1], away[0]];
    const rotationY = r2((Math.atan2(-side[1], side[0]) * 180) / Math.PI);
    let left = it.count, row = 0;
    while (left > 0) {
      const n = base === 1 ? 1 : Math.min(left, Math.max(1, base - row));
      for (let i = 0; i < n; i++) {
        const u = (i - (n - 1) / 2) * size * 1.02, x = spot.x + side[0] * u, z = spot.z + side[1] * u;
        const id = add('crate', [x, sc.ground(spot.x, spot.z) + row * size, z], { rotationY });
        // higher crates are pushed harder when the motion is worked out, so the stack topples
        loose('build', id, it.knock ? [away[0] * PUSH_SPEED, away[1] * PUSH_SPEED] : null);
      }
      left -= n; row++;
    }
    return { ops, message: `Stacked ${many(it.count, 'crate')}${it.knock ? ' and knocked them over' : ''} with Falling and colliding.` };
  }

  if (it.verb === 'add') {
    if (!(it.count >= 1 && it.count <= MAX_STACK)) return { error: `I can drop 1 to ${MAX_STACK} things at once.` };
    const spot = freeSpot(sc, at, 1);
    for (let i = 0; i < it.count; i++) {
      const x = spot.x + ((i % 3) - 1) * (it.count > 1 ? 0.4 : 0), z = spot.z + ((Math.floor(i / 3) % 3) - 1) * (it.count > 3 ? 0.4 : 0);
      loose('build', add(it.kind, [x, sc.ground(x, z) + DROP_HEIGHT + i * 1.2, z]));
    }
    return { ops, message: `Dropped ${many(it.count, it.kind.replace(/_/g, ' '))} with Falling and colliding.` };
  }

  // the rest act on things already there
  const found = things(world, it.target, find) ?? { things: [], word: it.target };
  let list = found.things;
  const selected = () => { for (const layer of LOOSE_LAYERS) { const item = world.layers[layer].items.find((i) => i.id === context.selected); if (item && canBeLoose(layer, item)) return { layer, item }; } return null; };
  if (list === null) {                                     // it, that, them
    const sel = selected(), already = looseItems(world);
    list = /^(?:them|them all|everything)$/.test(found.word) && already.length ? already : sel ? [sel] : already.length === 1 ? already : [];
    if (!list.length) return { error: 'Click the thing first, or say its name, like "drop the crate".' };
  } else if (!found.plural && list.length > 1) {
    const sel = selected();
    list = [list.find((t) => t.item.id === sel?.item.id) ?? list[0]];
  }
  const under = (t) => sc.solid.some((o) => o !== t.item && Math.hypot(o.position[0] - t.item.position[0], o.position[2] - t.item.position[2]) < sc.size(o).wide && Math.abs(o.position[1] + sc.size(o).top - t.item.position[1]) < 0.15);
  const floating = (t) => (t.item.position?.[1] ?? 0) > sc.ground(t.item.position?.[0] ?? 0, t.item.position?.[2] ?? 0) + 0.05 && !under(t);
  const name = found.word && !PRONOUN.test(found.word) ? `the ${found.word}` : list.length === 1 ? `the ${list[0].item.kind.replace(/_/g, ' ')}` : 'them';

  if (it.verb === 'roll') {
    if (!list.length) {
      if (!BALL.test(found.word)) return { error: `There is no ${found.word} to roll.` };
      const spot = freeSpot(sc, at, 1);
      list = [{ layer: 'build', item: { id: add('ball', [spot.x, sc.ground(spot.x, spot.z), spot.z]), kind: 'ball', position: [spot.x, sc.ground(spot.x, spot.z), spot.z] } }];
    }
    const t = list[0], here = { x: t.item.position[0], z: t.item.position[2] };
    const hill = it.dir ? null : hillSide(sc, world, here, sc.size(t.item).wide);
    let dir;
    if (hill) {
      ops.push({ op: 'move_item', layer: t.layer, id: t.item.id, position: [hill.x, hill.y, hill.z] });
      dir = hill.dir;
      loose(t.layer, t.item.id, [dir[0] * 1.5, dir[1] * 1.5]);
      return { ops, message: `Put ${name} on the hill and let it roll down with Falling and colliding.` };
    }
    dir = it.dir ? DIRECTIONS[it.dir] : awayFrom(here.x, here.z);
    for (const each of list) loose(each.layer, each.item.id, [dir[0] * ROLL_SPEED, dir[1] * ROLL_SPEED]);
    return { ops, message: it.hill ? `There is no hill here, so ${name} was pushed forward instead with Falling and colliding.` : `Rolled ${name} with Falling and colliding.` };
  }

  if (!list.length) return { error: `There is no ${found.word} here. Try "stack crates and knock them over".` };
  if (it.verb === 'drop') {
    for (const t of list) {
      const [x = 0, y = 0, z = 0] = t.item.position ?? [];
      if (!floating(t)) ops.push({ op: 'move_item', layer: t.layer, id: t.item.id, position: [x, r2(y + DROP_HEIGHT), z] });
      loose(t.layer, t.item.id);
    }
    return { ops, message: `Dropped ${name} with Falling and colliding.` };
  }
  if (it.verb === 'fall' && list.some(floating)) {
    for (const t of list) loose(t.layer, t.item.id);
    return { ops, message: `Made ${name} fall with Falling and colliding.` };
  }
  // a push: a stack of three made as one thing comes apart into its three crates first
  const each = [];
  for (const t of list) {
    if (t.item.kind !== 'crate_stack') { each.push(t); continue; }
    const size = partsOf(t.item)[0].size[0], a = ((t.item.rotationY ?? 0) * Math.PI) / 180, [x = 0, y = 0, z = 0] = t.item.position ?? [];
    ops.push({ op: 'remove_item', layer: t.layer, id: t.item.id });
    for (const [u, up] of [[-0.55, 0], [0.55, 0], [0, 1]]) {
      const position = [x + Math.cos(a) * u * size, y + up * size, z - Math.sin(a) * u * size];
      const id = newId('crate');
      ops.push({ op: 'add_item', layer: t.layer, id, kind: 'crate', params: { size }, position: position.map(r2), rotationY: t.item.rotationY ?? 0 });
      each.push({ layer: t.layer, item: { id, kind: 'crate', position } });
    }
  }
  const cx = each.reduce((s, t) => s + t.item.position[0], 0) / each.length, cz = each.reduce((s, t) => s + t.item.position[2], 0) / each.length;
  const dir = it.dir ? DIRECTIONS[it.dir] : awayFrom(cx, cz);
  for (const t of each) loose(t.layer, t.item.id, [dir[0] * PUSH_SPEED, dir[1] * PUSH_SPEED]);
  return { ops, message: `${it.verb === 'fall' ? 'Toppled' : 'Pushed'} ${name} with Falling and colliding.` };
}

// ---- the words box: what it adds in the air, or on top of something, with these words is loose without being asked ----
export const FALL_WORDS = /\b(?:drop(?:s|ped|ping)?|falls?|falling|stack(?:s|ed|ing)?|piles?|piled|piling|knock(?:s|ed|ing)?|roll(?:s|ed|ing)?|topples?|toppled|toppling|push(?:es|ed|ing)?)\b/i;

// set_loose operations for the things `after` has above the ground that `before` did not have there.
export function autoLoose(before, after) {
  const sc = scene(after), out = [];
  for (const layer of LOOSE_LAYERS) {
    const had = new Map(before.layers[layer].items.map((i) => [i.id, i]));
    for (const item of after.layers[layer].items) {
      if (item.loose === true || !canBeLoose(layer, item) || !Array.isArray(item.position)) continue;
      const [x, y, z] = item.position, old = had.get(item.id);
      if (old && JSON.stringify(old.position) === JSON.stringify(item.position)) continue;
      if (y > sc.ground(x, z) + 0.05) out.push({ op: 'set_loose', layer, id: item.id, loose: true });
    }
  }
  return out;
}
