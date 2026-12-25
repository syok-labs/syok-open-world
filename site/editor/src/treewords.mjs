// Sentences about blossom, autumn and bare trees, read with no model: "add a cherry blossom tree by the pond", "three autumn trees behind
// the house", "turn the trees into blossom trees", "remove the bare trees". Pure: no DOM, no network, no clock, no random.
// parseTrees(sentence) -> an intent for director.mjs, or null. compileTrees(world, intent, context) -> ordinary checked operations,
// all of them one Undo step. An ordinary "add a tree" is not read here: it goes to the words box as before.
import { kindDef, clampParams } from './kinds.mjs';

export const MAX_ADDED = 12;
// the trees "turn the trees into ..." changes; palms are left as they are
const BROADLEAF = Object.freeze(['tree', 'blossom_tree', 'autumn_tree', 'bare_tree']);
const PLURAL = { tree: 'trees', blossom_tree: 'blossom trees', autumn_tree: 'autumn trees', bare_tree: 'bare trees' };
const ONE = { tree: 'an ordinary tree', blossom_tree: 'a blossom tree', autumn_tree: 'an autumn tree', bare_tree: 'a bare tree' };
const NUM = { a: 1, an: 1, one: 1, another: 1, some: 3, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const COUNT = `(a few|a row of|a couple of|${Object.keys(NUM).join('|')}|\\d{1,2})`;
const COLOUR = '(pink|white|red|orange|yellow)';
const KIND = '(cherry[- ]blossoms?|blossom(?:ing)?|cherry|sakura|flowering|autumn|fall|bare|winter|leafless|ordinary|normal|plain|green|usual)';
const kindFor = (w) => (/blossom|cherry|sakura|flowering/.test(w) ? 'blossom_tree' : /^(autumn|fall)$/.test(w) ? 'autumn_tree' : /^(bare|winter|leafless)$/.test(w) ? 'bare_tree' : 'tree');
const colourFor = (kind, c) => (kind === 'blossom_tree' ? { pink: 0, white: 1 }[c] : kind === 'autumn_tree' ? { red: 0, orange: 1, yellow: 2 }[c] : undefined);
// "cherry blossom" may stand without the word tree; "cherry", "autumn" and the rest may not
const TREE = '(?:(?<=blossoms?)|[- ]?trees?)';
const PREP = '(by|near|next to|beside|behind|in front of|around|at|on|along)';

const ADD = new RegExp(`^(?:(?:add|plant|put|place|make|create|give me|i want|i need)\\s+)?(?:(?:in )?${COUNT}\\s+)?(?:more\\s+)?(?:${COLOUR}\\s+)?${KIND}${TREE}(?:\\s+${PREP}\\s+(.+))?$`);
const WHICH = `(?:(?:all (?:of )?)?(?:the|these|my|those)\\s+|all\\s+|every\\s+|each\\s+)`;
const TURN = new RegExp(`^(?:turn|change|make)\\s+(?:(${WHICH})?(?:${COLOUR}\\s+)?(?:${KIND}\\s+)?(trees?)|(it|this|that|them|this tree|that tree|the selected tree))\\s+(?:(?:in)?to\\s+|in\\s+)?(?:(?:a|an)\\s+)?(?:${COLOUR}(?:\\s+|$))?(?:${KIND}(?:\\s*trees?)?)?(?:\\s+(?:again|ones?))?$`);
const REMOVE = new RegExp(`^(?:remove|delete|take away|get rid of|clear away)\\s+(${WHICH})?(?:${COLOUR}\\s+)?${KIND}[- ]?(trees?)$`);

export function parseTrees(sentence) {
  if (typeof sentence !== 'string' || sentence.length > 140) return null;
  let s = sentence.toLowerCase().replace(/[’]/g, "'").replace(/[,.!?]+(?=\s|$)/g, '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:(?:please|can you|could you|would you|now) )+/, '').replace(/ please$/, '');
  if (/\b(?:and|then)\b/.test(s)) return null;   // two requests in one sentence go on to the words box
  let m;
  if ((m = REMOVE.exec(s))) {
    const [, which, colour, word, noun] = m, kind = kindFor(word);
    if (kind === 'tree') return null;   // "remove the green trees" is left to the words box
    return { do: 'trees', act: 'remove', from: kind, ...(colourFor(kind, colour) !== undefined ? { fromColour: colourFor(kind, colour) } : {}), ...(noun === 'tree' ? { one: true } : {}) };
  }
  if ((m = TURN.exec(s))) {
    const [, which, c1, k1, noun, pronoun, c2, k2] = m;
    const from = k1 ? kindFor(k1) : null;
    // "make the trees green" would be a paint request, not another kind of tree
    if (k2 === 'green') return null;
    if (pronoun && !/\b(?:trees?|blossoms?)\b/.test(s)) return null;   // "make it autumn" says nothing about a tree
    const to = k2 ? kindFor(k2) : from;   // "make the blossom trees white" changes only the colour
    if (!to) return null;
    const wanted = colourFor(to, c2);
    if (!k2 && wanted === undefined) return null;
    const fromColour = from ? colourFor(from, c1) : undefined;
    return { do: 'trees', act: 'turn', to, ...(wanted !== undefined ? { colour: wanted } : {}), ...(from ? { from } : {}), ...(fromColour !== undefined ? { fromColour } : {}),
      ...(pronoun && pronoun !== 'them' ? { selected: true } : {}), ...(noun === 'tree' && !/every|each/.test(which ?? '') ? { one: true } : {}) };
  }
  if ((m = ADD.exec(s))) {
    const [all, count, colour, word, prep, place] = m;
    const kind = kindFor(word);
    if (kind === 'tree') return null;
    const many = count === undefined ? (/(?:trees|blossoms)(?:\s|$)/.test(all.split(/\s(?:by|near|behind|around|at|on|along|next to|beside|in front of)\s/)[0]) ? 3 : 1)
      : count === 'a few' ? 3 : count === 'a couple of' ? 2 : count === 'a row of' ? 5 : NUM[count] ?? Number(count);
    if (!(many >= 1)) return null;
    const out = { do: 'trees', act: 'add', kind, count: Math.min(MAX_ADDED, many) };
    if (colourFor(kind, colour) !== undefined) out.colour = colourFor(kind, colour);
    if (place) { out.prep = prep; out.place = place.replace(/^(?:the|a|an|my|that|this) /, '').trim(); }
    if (count === 'a row of') out.row = true;
    return out;
  }
  return null;
}

const turnBy = ([x, z], deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; };
const r2 = (v) => Math.round(v * 100) / 100 || 0;
const idsOf = (w) => new Set(Object.values(w.layers).flatMap((l) => l.items.map((i) => i.id)));
// what a new item cannot carry over, so such a tree is left as it is
const CARRIED = ['id', 'kind', 'label', 'position', 'params', 'rotationY', 'material', 'name'];

// context: find(word) -> things { at, rot, box, item, label } (director.mjs places), all = every thing, selected = id, centre = [x,z],
// groundY(x, z). Returns { ok: true, ops, internal, message } or { ok: false, message }.
export function compileTrees(world, it, { find, all = [], selected = null, centre = [0, 0], groundY = () => 0 }) {
  const no = (message) => ({ ok: false, message });
  const items = ['ground', 'build'].flatMap((layer) => world.layers[layer].items.map((item) => ({ layer, item })));
  const sameColour = (item, c) => c === undefined || Math.round(clampParams(item.kind, item.params).colour ?? -1) === c;

  if (it.act === 'add') {
    const def = kindDef(it.kind), params = it.colour === undefined ? {} : { colour: it.colour };
    const usual = clampParams(it.kind, params), R = usual.crownRadius, n = it.count, gap = R * 2.1;
    let thing = null;
    if (it.place) {
      const pronoun = /^(?:it|this|that|here|there|selected (?:object|thing|one))$/.test(it.place);
      thing = pronoun ? all.find((p) => p.id === selected) : [...find(it.place)].sort((a, b) => Math.hypot(a.at[0] - centre[0], a.at[1] - centre[1]) - Math.hypot(b.at[0] - centre[0], b.at[1] - centre[1]) || (a.id < b.id ? -1 : 1))[0];
    }
    const spots = [];
    let where;
    if (thing) {
      const { x0, x1, z0, z1 } = thing.box, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, clear = R * 0.8 + 0.5;
      const world2 = (local) => { const o = turnBy(local, thing.rot); return [thing.at[0] + o[0], thing.at[1] + o[1]]; };
      if (it.prep === 'around') {
        const ring = Math.hypot(x1 - x0, z1 - z0) / 2 + clear;
        const rr = Math.max(ring, (n * gap) / (2 * Math.PI));
        for (let i = 0; i < n; i++) { const a = (i / n) * 2 * Math.PI + 0.6; spots.push(world2([mx + Math.cos(a) * rr, mz + Math.sin(a) * rr])); }
      } else {
        const back = it.prep === 'behind', front = it.prep === 'in front of';
        for (let i = 0; i < n; i++) {
          const across = (i - (n - 1) / 2) * gap;
          spots.push(world2(back ? [mx + across, z0 - clear] : front ? [mx + across, z1 + clear] : [x1 + clear + Math.floor(i / 3) * gap, mz + ((i % 3) - 1 + (n === 1 ? 1 : n === 2 ? 0.5 : 0)) * gap]));
        }
      }
      where = `${it.prep === 'behind' ? 'behind' : it.prep === 'in front of' ? 'in front of' : it.prep === 'around' ? 'around' : 'beside'} the ${thing.label}`;
    } else {
      // a row, or a loose group, in the middle of the view, stepping past what already stands there
      const free = ([x, z]) => !all.some((p) => p.box.h > 0.5 && Math.hypot(p.at[0] - x, p.at[1] - z) < Math.max(p.box.x1 - p.box.x0, p.box.z1 - p.box.z0) / 2 + R * 0.7);
      for (let k = 0; spots.length < n && k < 400; k++) {
        const a = k * 2.399963, d = gap * 0.75 * Math.sqrt(k);
        const at = it.row ? [centre[0] + (spots.length - (n - 1) / 2) * gap, centre[1]] : [centre[0] + Math.cos(a) * d, centre[1] + Math.sin(a) * d];
        if (it.row || (free(at) && spots.every((q) => Math.hypot(q[0] - at[0], q[1] - at[1]) >= gap * 0.9))) spots.push(at);
      }
      while (spots.length < n) spots.push([centre[0] + spots.length * gap, centre[1]]);
      where = it.place ? `in the middle of your view, because I could not find “${it.place}”` : 'in the middle of your view';
    }
    const used = idsOf(world), ops = [];
    let k = 0;
    spots.forEach(([x, z], i) => {
      let id;
      do id = `${it.kind.replace('_', '-')}-${++k}`; while (used.has(id));
      used.add(id);
      // a little difference in size between trees added together, the same every time
      const size = n > 1 ? 1 - ((i * 7) % 5) * 0.04 : 1;
      const p = { ...params, ...(n > 1 ? { height: r2(usual.height * size), crownRadius: r2(R * size) } : {}) };
      ops.push({ op: 'add_item', layer: 'build', id, kind: def.name, position: [r2(x), r2(groundY(x, z)), r2(z)], ...(Object.keys(p).length ? { params: p } : {}) });
    });
    return { ok: true, ops, internal: false, message: `Added ${n === 1 ? ONE[it.kind] : `${n} ${PLURAL[it.kind]}`} ${where}.` };
  }

  const fits = (item) => (it.from ? item.kind === it.from && sameColour(item, it.fromColour) : BROADLEAF.includes(item.kind));
  let found = items.filter((x) => fits(x.item));
  const what = it.from ? PLURAL[it.from] : 'trees';
  if (it.selected || it.one) {
    const pick = found.filter((x) => x.item.id === selected);
    if (pick.length) found = pick;
    else if (found.length > 1) return no(`Click the one tree you mean first, or say “the ${what}” to change them all.`);
  }
  if (!found.length) return no(`There are no ${what} here to change. Try “add a ${it.from ? what.replace(/s$/, '') : 'blossom tree'}”.`);

  if (it.act === 'remove') {
    return { ok: true, ops: found.map((x) => ({ op: 'remove_item', layer: x.layer, id: x.item.id })), internal: false,
      message: `Removed ${found.length === 1 ? `one ${what.replace(/s$/, '')}` : `${found.length} ${what}`}.` };
  }

  const ops = [], after = [];
  let changed = 0, left = 0;
  for (const { layer, item } of found) {
    if (item.kind === it.to) {
      if (it.colour === undefined || sameColour(item, it.colour)) continue;
      ops.push({ op: 'set_params', layer, id: item.id, params: { colour: it.colour } });
      changed++;
      continue;
    }
    if (Object.keys(item).some((key) => !CARRIED.includes(key))) { left++; continue; }
    const old = clampParams(item.kind, item.params);
    if (item.kind === 'tree' && old.conifer >= 0.5 && !it.from && !it.selected && it.to !== 'tree') { left++; continue; }   // a fir does not blossom
    const given = item.params ?? {};
    const params = Object.fromEntries(['height', 'crownRadius'].filter((n) => given[n] !== undefined || item.kind === 'blossom_tree').map((n) => [n, old[n]]));
    if (it.colour !== undefined) params.colour = it.colour;
    ops.push({ op: 'remove_item', layer, id: item.id });
    ops.push({ op: 'add_item', layer, id: item.id, kind: it.to, label: item.label ?? world.layers[layer].label, position: item.position ?? [0, 0, 0],
      ...(Object.keys(params).length ? { params } : {}), ...(item.rotationY !== undefined ? { rotationY: item.rotationY } : {}) });
    if (item.name !== undefined) after.push({ op: 'set_name', layer, id: item.id, name: item.name });
    if (item.material !== undefined && it.to === 'tree') after.push({ op: 'set_material', layer, id: item.id, material: item.material });
    changed++;
  }
  if (!changed) return no(left ? 'Those trees stay as they are: fir trees and trees set to move keep their kind.' : `The ${what} already look like that.`);
  const now = PLURAL[it.to];
  return { ok: true, ops: [...ops, ...after], internal: after.length > 0,
    message: `${changed === 1 ? `Turned one tree into ${ONE[it.to]}` : `Turned ${changed} trees into ${now}`}${left ? `; ${left} stayed as ${left === 1 ? 'it was' : 'they were'} (fir trees keep their shape)` : ''}.` };
}
