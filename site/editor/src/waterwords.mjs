// Sentences about a water stream and lily pads, read with no model: "add a stream", "add a stream behind the house", "add lily pads",
// "put lily pads on the pond", "remove the stream". Pure: no DOM, no network, no clock, no random.
// parseWater(sentence) -> an intent for director.mjs, or null. compileWater(world, intent, context) -> ordinary checked operations, one Undo.
import { clampParams } from './kinds.mjs';

const PREP = '(by|near|next to|beside|behind|in front of|around|at|on|in|along)';
const STREAM = '(?:(?:little|small|long|narrow|wide)\\s+)?(?:water\\s+)?(?:stream|brook|creek|river)';
const PADS = '(?:(?:some|a few)\\s+)?(?:(?:water\\s+)?lil(?:y|ies)(?:[- ]?pads?)?|water[- ]lil(?:y|ies))';
const START = '(?:(?:add|put|place|make|create|dig|give me|i want|i need)\\s+)?';
const ADD = new RegExp(`^${START}(?:(?:a|an|the)\\s+)?(${STREAM}|${PADS})(?:\\s+of water)?(?:\\s+${PREP}\\s+(.+))?$`);
const REMOVE = new RegExp(`^(?:remove|delete|take away|get rid of|clear away)\\s+(?:(?:the|these|my|those|all|every)\\s+)*(${STREAM}|${PADS})s?$`);
const whatIs = (word) => (/lil/.test(word) ? 'lily_pads' : 'stream');
const NAME = { stream: 'a stream', lily_pads: 'lily pads' };

export function parseWater(sentence) {
  if (typeof sentence !== 'string' || sentence.length > 140) return null;
  let s = sentence.toLowerCase().replace(/[’]/g, "'").replace(/[,.!?]+(?=\s|$)/g, '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:(?:please|can you|could you|would you|now) )+/, '').replace(/ please$/, '');
  if (/\b(?:and|then)\b/.test(s)) return null;   // two requests in one sentence go on to the words box
  let m;
  if ((m = REMOVE.exec(s))) return { do: 'water', act: 'remove', what: whatIs(m[1]) };
  if (!(m = ADD.exec(s))) return null;
  const [, word, prep, place] = m, out = { do: 'water', act: 'add', what: whatIs(word) };
  if (/\blong\b/.test(word)) out.length = 30;
  if (/\bwide\b|\briver\b/.test(word)) out.width = 4;
  if (place) { out.prep = prep; out.place = place.replace(/^(?:the|a|an|my|that|this) /, '').trim(); }
  return out;
}

const r2 = (v) => Math.round(v * 100) / 100 || 0;
const turnBy = ([x, z], deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; };

// context: find(word) -> things { at, rot, box, item, label } (director.mjs places), all = every thing, selected = id, centre = [x,z], groundY(x,z).
// Returns { ok: true, ops, message } or { ok: false, message }.
export function compileWater(world, it, { find, all = [], selected = null, centre = [0, 0], groundY = () => 0 }) {
  const no = (message) => ({ ok: false, message });
  const items = ['ground', 'build'].flatMap((layer) => world.layers[layer].items.map((item) => ({ layer, item })));
  if (it.act === 'remove') {
    const found = items.filter((x) => x.item.kind === it.what);
    if (!found.length) return no(`There ${it.what === 'stream' ? 'is no stream' : 'are no lily pads'} here to remove.`);
    return { ok: true, ops: found.map((x) => ({ op: 'remove_item', layer: x.layer, id: x.item.id })), message: `Removed ${NAME[it.what].replace(/^a /, 'the ')}.` };
  }
  const used = new Set(items.map((x) => x.item.id));
  const newId = (kind) => { let k = 0, id; do id = `${kind.replace('_', '-')}-${++k}`; while (used.has(id)); used.add(id); return id; };
  const near = (list) => [...list].sort((a, b) => Math.hypot(a.at[0] - centre[0], a.at[1] - centre[1]) - Math.hypot(b.at[0] - centre[0], b.at[1] - centre[1]) || (a.id < b.id ? -1 : 1))[0];
  let thing = null;
  if (it.place) thing = /^(?:it|this|that|here|there|selected (?:object|thing|one))$/.test(it.place) ? all.find((p) => p.id === selected) : near(find(it.place));
  const add = (kind, x, z, params, y, rotationY) => ({ op: 'add_item', layer: 'build', id: newId(kind), kind, position: [r2(x), r2(y ?? groundY(x, z)), r2(z)], ...(params ? { params } : {}), ...(rotationY ? { rotationY } : {}) });
  const lost = it.place && !thing ? `, because I could not find “${it.place}”` : '';

  if (it.what === 'lily_pads') {
    // lily pads belong on a pond: the one named, else the nearest one, else a new one
    const pond = thing?.item.kind === 'pond' ? thing.item : near(all.filter((p) => p.item.kind === 'pond'))?.item;
    const ops = [];
    let px = centre[0], pz = centre[1], py = null, R = 5;
    if (pond) { [px, py, pz] = pond.position ?? [0, 0, 0]; R = clampParams('pond', pond.params).radius; }
    else {
      // a new pond goes beside whatever is already there, not across it
      const reach = R * 1.1;
      const taken = (z) => all.some((p) => {
        const c = Math.abs(Math.cos((p.rot * Math.PI) / 180)), s = Math.abs(Math.sin((p.rot * Math.PI) / 180)), w = (p.box.x1 - p.box.x0) / 2, d = (p.box.z1 - p.box.z0) / 2;
        return Math.abs(p.at[0] - px) < reach + w * c + d * s && Math.abs(p.at[1] - z) < reach + w * s + d * c;
      });
      for (let k = 0; k < 60 && taken(pz); k++) pz += 1;
      ops.push(add('pond', px, pz, { radius: R }));
    }
    const n = items.filter((x) => x.item.kind === 'lily_pads').length, turn = n * 2.4 + 0.7;   // a second patch goes somewhere else on the water
    const radius = r2(Math.min(4, Math.max(0.3, R * 0.3)));
    const x = px + Math.cos(turn) * R * 0.45, z = pz + Math.sin(turn) * R * 0.45;
    ops.push(add('lily_pads', x, z, { radius }, py ?? ops[0].position[1]));
    return { ok: true, ops, message: pond ? 'Added lily pads on the pond.' : `Added a pond with lily pads in the middle of your view${lost}.` };
  }

  const length = it.length ?? 16, width = it.width ?? 2, params = { length, width };
  if (thing) {
    const { x0, x1, z0, z1 } = thing.box, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, clear = width / 2 + 1;
    const beside = !['behind', 'in front of'].includes(it.prep);
    const local = it.prep === 'behind' ? [mx, z0 - clear] : it.prep === 'in front of' ? [mx, z1 + clear] : [x1 + clear, mz];
    const o = turnBy(local, thing.rot), x = thing.at[0] + o[0], z = thing.at[1] + o[1];
    const rot = ((thing.rot + (beside ? 90 : 0)) % 360 + 360) % 360;
    const where = it.prep === 'behind' ? 'behind' : it.prep === 'in front of' ? 'in front of' : 'beside';
    return { ok: true, ops: [add('stream', x, z, params, null, r2(rot))], message: `Added a stream ${where} the ${thing.label}.` };
  }
  // in the middle of the view, moved south until it runs through nothing tall
  const hits = (z) => all.some((p) => p.box.h > 0.5 && Math.abs(p.at[0] - centre[0]) < length / 2 + (p.box.x1 - p.box.x0) / 2 && Math.abs(p.at[1] - z) < width / 2 + (p.box.z1 - p.box.z0) / 2);
  let z = centre[1];
  for (let k = 0; k < 60 && hits(z); k++) z += 1;
  return { ok: true, ops: [add('stream', centre[0], z, params)], message: `Added a stream in the middle of your view${lost}.` };
}
