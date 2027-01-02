/* What really changed between two worlds, in plain words. Pure and deterministic: no DOM, no three.js, no network.
   diffWorld(before, after) counts the things added, removed, moved (place, turn or facing) and changed (anything else), and lists the parts of the
   world file that differ. Parts this file does not know are compared as they are, so nothing is ever silently left out.
   changeLine(diff) is one sentence under 160 characters, or "Nothing changed." */
import { KINDS } from './kinds.mjs';

export const MAX_LINE = 160;
export const NOTHING = 'Nothing changed.';
const DEFAULT_SKY = Object.freeze({ hour: 12, weather: 'clear', amount: 1 });

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/* The same value written one way, whatever order its keys were set in. */
function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => same(a[k], b[k]));
}

const PLURALS = { person: 'people', sheep: 'sheep', fish: 'fish', deer: 'deer', goose: 'geese', mouse: 'mice', wolf: 'wolves', leaf: 'leaves', scenery: 'scenery' };
function plural(noun) {
  const at = noun.lastIndexOf(' ') + 1, head = noun.slice(0, at), w = noun.slice(at);
  if (Object.hasOwn(PLURALS, w)) return head + PLURALS[w];
  if (/(s|sh|ch|x|z)$/.test(w)) return `${noun}es`;
  if (/[^aeiou]y$/.test(w)) return `${noun.slice(0, -1)}ies`;
  return `${noun}s`;
}
const words = (s) => String(s).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
const short = (s) => { const t = words(s); return t.length > 30 ? `${t.slice(0, 29)}…` : t; };
const SPECIAL = { camera: 'camera', extrusion: 'map building', ribbon: 'map road', area: 'map water or green', dig_block: 'rock block', heightgrid: 'ground', action_row: 'written action',
  route_point: 'walking route', sound_dialogue: 'spoken line', sound_music: 'music cue', sound_ambience: 'background sound', lamp_post: 'lamp post', hill_marker: 'hill marker' };

/* { noun, proper, one }: what to call an item. proper = its own name; one = there is only one of its sort, so it takes "the". */
function nounOf(it, layer) {
  if (typeof it?.name === 'string' && it.name.trim() && it.kind !== 'camera') return { noun: it.name.trim().slice(0, 30), proper: true };
  if (it?.kind === 'heightgrid') return { noun: 'ground', one: true };
  if (it?.kind === 'model' && it.model?.name) return { noun: short(it.model.name) };
  if (it?.kind === 'effect') return { noun: typeof it.effect === 'string' ? `${short(it.effect)} effect` : 'effect' };
  if (/splat|captured/.test(it?.kind ?? '')) return { noun: 'captured place', one: true };
  if (typeof it?.kind === 'string' && it.kind) return { noun: SPECIAL[it.kind] ?? short(it.kind) };
  return { noun: `thing in the ${words(layer)} layer` };
}

const PLACE_FIELDS = ['position', 'rotationY', 'heading'];
/* An item with the values it has when nothing is written, so writing a default is not reported as a change. */
function effective(it) {
  const out = { ...it };
  const k = typeof out.kind === 'string' && Object.hasOwn(KINDS, out.kind) ? KINDS[out.kind] : null;
  if (k && out.layer !== 'cast') out.params = { ...Object.fromEntries(k.params.map((p) => [p.name, p.default])), ...(out.params ?? {}) };
  out.rotationY ??= 0;
  out.heading ??= 0;
  return out;
}

const isRoute = (id) => /^route~(.+)~(\d+|speed)$/.exec(String(id))?.[1] ?? null;

export function diffWorld(before, after) {
  const tally = { added: new Map(), removed: new Map(), moved: new Map(), changed: new Map() };
  const parts = [];       // plain names of the other parts of the world that differ, each once
  const part = (name) => { if (!parts.includes(name)) parts.push(name); };
  const count = (verb, { noun, proper = false, one = false }, n = 1) => {
    const key = `${proper ? 'n' : 'k'}:${noun}`, had = tally[verb].get(key);
    if (had) had.count += n; else tally[verb].set(key, { noun, proper, one, count: n });
  };
  const a = before ?? {}, b = after ?? {};
  const routes = new Set();

  const layerNames = [...new Set([...Object.keys(a.layers ?? {}), ...Object.keys(b.layers ?? {})])];
  for (const name of layerNames) {
    const x = a.layers?.[name] ?? {}, y = b.layers?.[name] ?? {};
    const index = (layer) => new Map((Array.isArray(layer.items) ? layer.items : []).map((it, i) => [it?.id ?? `#${i}`, it]));
    const was = index(x), now = index(y);
    for (const id of new Set([...was.keys(), ...now.keys()])) {
      const p = was.get(id), q = now.get(id);
      if (p !== undefined && q !== undefined && same(p, q)) continue;
      const walker = name === 'events' ? isRoute(id) : null;
      if (walker !== null) { routes.add(walker); continue; }
      if (p === undefined) { count('added', nounOf(q, name)); continue; }
      if (q === undefined) { count('removed', nounOf(p, name)); continue; }
      if (p.kind === 'camera' && q.kind === 'camera') {
        const { keyframes: k0 = [], position: _p0, ...lens0 } = p, { keyframes: k1 = [], position: _p1, ...lens1 } = q;
        const times = (list) => new Map(list.map((k) => [k?.t, k]));
        const t0 = times(k0), t1 = times(k1);
        for (const [t, k] of t1) { if (!t0.has(t)) count('added', { noun: 'camera point' }); else if (!same(t0.get(t), k)) count('moved', { noun: 'camera point' }); }
        for (const t of t0.keys()) if (!t1.has(t)) count('removed', { noun: 'camera point' });
        if (!same(lens0, lens1)) count('changed', nounOf(q, name));
        else if (same(k0, k1)) count('changed', nounOf(q, name));
        continue;
      }
      const e = effective({ ...p, layer: name }), f = effective({ ...q, layer: name });
      const moved = PLACE_FIELDS.some((k) => !same(e[k], f[k]));
      const rest = (it) => Object.fromEntries(Object.entries(it).filter(([k]) => !PLACE_FIELDS.includes(k)));
      if (moved) count('moved', nounOf(q, name));
      if (!same(rest(e), rest(f))) count('changed', nounOf(q.kind === undefined ? p : q, name));
    }
    for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
      if (key === 'items' || same(x[key], y[key])) continue;
      if (name === 'shoot' && key === 'cuts') part('the camera cuts');
      else if (name === 'shoot' && key === 'duration') part('the shot length');
      else if (name === 'shoot' && key === 'fps') part('the frame rate');
      else if (key === 'label') part(`the label of the ${words(name)} layer`);
      else if (key === 'credit') part('the map credit');
      else part(`the ${words(key)} of the ${words(name)} layer`);
    }
  }
  if (routes.size) count('changed', { noun: 'walking route' }, routes.size);

  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (key === 'layers') continue;
    if (key === 'sky') {
      const p = { ...DEFAULT_SKY, ...(a.sky ?? {}) }, q = { ...DEFAULT_SKY, ...(b.sky ?? {}) };
      p.wind ??= 0; q.wind ??= 0;
      const names = { hour: 'the time of day', weather: 'the weather', amount: 'the weather strength', wind: 'the wind', picture: 'the sky photo' };
      for (const k of new Set([...Object.keys(p), ...Object.keys(q)])) if (!same(p[k], q[k])) part(names[k] ?? `the sky ${words(k)}`);
      continue;
    }
    if (same(a[key], b[key])) continue;
    const names = { place: 'the place record', bible: 'the story bible', finish: 'the look', fronts: 'the building fronts', motion: 'the falling motion', name: 'the world name', format: 'the file format', version: 'the file version' };
    part(names[key] ?? `the ${words(key)}`);
  }

  const list = (m) => [...m.values()].sort((p, q) => q.count - p.count || (p.noun < q.noun ? -1 : p.noun > q.noun ? 1 : 0));
  const out = { added: list(tally.added), removed: list(tally.removed), moved: list(tally.moved), changed: list(tally.changed), parts: parts.sort() };
  out.same = !(out.added.length || out.removed.length || out.moved.length || out.changed.length || out.parts.length);
  return out;
}

const phrase = (e) => {
  if (e.proper) return e.count === 1 ? e.noun : `${e.count} called ${e.noun}`;
  if (e.one && e.count === 1) return `the ${e.noun}`;
  return `${e.count} ${e.count === 1 ? e.noun : plural(e.noun)}`;
};
const join = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
const sentence = (clauses) => { const t = join(clauses); return `${t[0].toUpperCase()}${t.slice(1)}.`; };

/* One sentence. When the full list is too long, the kinds are folded into "N things", and the last resort is a cut. */
export function changeLine(diff) {
  if (!diff || diff.same) return NOTHING;
  const verbs = ['added', 'removed', 'moved', 'changed'];
  const build = (keep) => {
    const clauses = [];
    for (const verb of verbs) {
      const entries = diff[verb];
      let named = entries.slice(0, keep).map(phrase);
      const left = entries.slice(keep).reduce((n, e) => n + e.count, 0);
      if (left) named = [...named, `${left} ${named.length ? 'other ' : ''}${left === 1 ? 'thing' : 'things'}`];
      if (verb === 'changed') named = [...named, ...(keep ? diff.parts : diff.parts.slice(0, 2)), ...(!keep && diff.parts.length > 2 ? [`${diff.parts.length - 2} more settings`] : [])];
      if (named.length) clauses.push(`${verb} ${join(named)}`);
    }
    return sentence(clauses);
  };
  for (const keep of [6, 3, 2, 1, 0]) { const t = build(keep); if (t.length < MAX_LINE) return t; }
  return `${build(0).slice(0, MAX_LINE - 3)}…`;
}
