// The brief in use: what it says to the built-in AI, and the rule that the AI may not remove or rename what is listed under Keep.
// The brief itself is kept in the world file with the Story bible (./bible.mjs). Pure: no DOM, no network.
// The rule is only for changes the AI makes (typed or spoken sentences, the director, building from a picture). What the person does by hand is never checked.
import { applyOperations } from './ops.mjs';
import { shapesIn, isDigItem } from './dig.mjs';
import { kindDef, buildKind } from './kinds.mjs';
import { materialFor } from './materials.mjs';

export const BRIEF_PROMPT_MAX = 400;

export const briefOf = (world) => world?.bible?.brief ?? null;
export const keepLines = (world) => (briefOf(world)?.keep ?? []).map((l) => l.text);

// Keep and Avoid as a few short lines for a model, never longer than `max`; a line that does not fit is left out. '' when there is nothing to say.
export function briefPromptText(world, max = BRIEF_PROMPT_MAX) {
  const b = briefOf(world);
  let out = '';
  for (const [head, rows] of [['Brief, keep (never remove or rename): ', b?.keep], ['Brief, avoid: ', b?.avoid]]) {
    let line = '';
    for (const { text } of rows ?? []) {
      const next = line ? `${line}; ${text}` : head + text;
      if (out.length + next.length + 1 <= max) line = next;
    }
    if (line) out += `\n${line}`;
  }
  return out;
}

// ---- which things does a Keep line name? ----
const norm = (s) => String(s ?? '').toLowerCase().replace(/['’]s\b/g, '').replace(/[_~-]+/g, ' ').replace(/[^\p{L}\p{M}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// `words` stand as whole words in `text` (a plural "s" or "es" counts). notNumbered: not when a number follows ("boat 2" names one boat, not every boat).
const has = (text, words, notNumbered = false) => !!words && new RegExp(`(?:^| )${escape(words)}(?:e?s)?(?=$| )${notNumbered ? '(?! \\d)' : ''}`, 'u').test(text);
const bare = (line) => norm(line).replace(/^(?:(?:please|keep|the|a|an|my|our|this|that) )+/, '');
const GENERIC = /^(?:g|b|c|m|e|p|item|obj|person|vehicle|crowd|cam|camera|pic|model|extrusion|ribbon|area|heightgrid|splat)$/;

// Every thing that has a name or an id a person could write: things on the ground, people, vehicles, crowds, cameras and effects.
export function namedThings(world) {
  const out = [];
  for (const [layer, l] of Object.entries(world?.layers ?? {})) for (const it of l.items ?? []) {
    if (typeof it?.id !== 'string' || typeof it.kind !== 'string' || /^(?:route_point|sound_|action)/.test(it.kind) || it.kind === 'heightgrid') continue;
    const id = norm(it.id), stem = id.replace(/(?: \d+)+$/, '');
    const own = [it.name, it.role, it.model?.name && String(it.model.name).replace(/\.[a-z0-9]+$/i, '')].filter(Boolean).map(norm);
    const stems = [stem !== id && !GENERIC.test(stem) && stem.length >= 3 ? stem : null, !it.name && !GENERIC.test(norm(it.kind)) ? norm(it.kind) : null,
      ...(isDigItem(it) && Array.isArray(it.strokes) ? shapesIn(it) : [])].filter(Boolean).map(norm);
    out.push({ layer, id: it.id, item: it, full: [id, ...own].filter(Boolean), stems: [...new Set(stems)] });
  }
  return out;
}

// True when this Keep line names this thing: its name or id as whole words in the line, or the whole line as words of its name.
const byName = (line, thing) => { const text = norm(line), only = bare(line); return thing.full.some((n) => has(text, n) || (only.length >= 3 && has(n, only))); };
export function lineNames(line, thing) {
  return byName(line, thing) || thing.stems.some((n) => has(norm(line), n, true));
}

// ---- a thing described rather than named: "the tall white tower" ----
const COLOURS = { white: 'white', black: 'black', grey: 'grey', gray: 'grey', silver: 'grey', red: 'red', orange: 'orange', brown: 'brown', yellow: 'yellow', green: 'green', blue: 'blue', purple: 'purple', pink: 'pink', cream: 'cream', beige: 'cream', sandy: 'cream', tan: 'cream' };
const SIZES = { tall: 'tall', high: 'tall', short: 'short', low: 'short', big: 'big', large: 'big', huge: 'big', small: 'small', little: 'small', tiny: 'small' };
// words that also mean other kinds: a lighthouse is a tower to the person looking at it
const ALSO = { tower: ['lighthouse'], house: ['cottage', 'cabin'], home: ['house'], car: ['taxi'], ship: ['boat'], post: ['lamp post'] };

export function colourName(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex));
  if (!m) return '';
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const sat = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  if (l >= 0.85) return 'white';
  if (l <= 0.2) return 'black';
  if (sat < 0.2) return 'grey';
  const h = (60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4)) % 360;
  if (h >= 15 && h < 65 && l >= 0.65) return 'cream';
  if (h < 15 || h >= 345) return 'red';
  if (h < 45) return l < 0.5 ? 'brown' : 'orange';
  if (h < 70) return 'yellow';
  if (h < 170) return 'green';
  if (h < 260) return 'blue';
  return h < 300 ? 'purple' : 'pink';
}

// The colours a thing is seen as (its largest parts, or its material) and its height and bulk. null when this page cannot tell.
function seen(t) {
  if (t.layer === 'cast' || !kindDef(t.item.kind)) return null;
  const parts = buildKind(t.item.kind, t.item.params), s = t.item.scale ?? 1;
  const vol = (p) => (p.shape === 'cone' ? 0.33 : 1) * p.size[0] * Math.max(0.02, p.size[1]) * p.size[2];
  const big = Math.max(...parts.map(vol));
  const material = materialFor(t.item.material);
  const colours = new Set((material ? [material.colour] : parts.filter((p) => vol(p) >= big * 0.35).map((p) => p.colour)).map(colourName));
  const height = s * Math.max(...parts.map((p) => p.offset[1] + p.size[1] / 2));
  const wide = (axis) => Math.max(...parts.map((p) => p.offset[axis] + p.size[axis] / 2)) - Math.min(...parts.map((p) => p.offset[axis] - p.size[axis] / 2));
  return { colours, height, bulk: s * s * height * wide(0) * Math.max(0.1, wide(2)) };
}
const kindWords = (t) => norm(t.item.kind);
const isA = (t, noun) => kindWords(t) === noun || (ALSO[noun] ?? []).includes(kindWords(t)) || t.stems.includes(noun) || (t.item.name && norm(t.item.name).split(' ').includes(noun));

// The descriptions in a line: [{ words: ['tall','white'], noun: 'tower' }].
function described(line, things) {
  const list = norm(line).split(' '), out = [];
  const nouns = new Set([...things.flatMap((t) => [kindWords(t), ...t.stems]), ...Object.keys(ALSO)]);
  for (let i = 0; i < list.length; i++) {
    const noun = [`${list[i]} ${list[i + 1] ?? ''}`.trim(), list[i]].map((w) => [w, w.replace(/s$/, ''), w.replace(/es$/, '')].find((x) => nouns.has(x))).find(Boolean);
    if (!noun) continue;
    let from = i;
    while (from > 0 && (Object.hasOwn(COLOURS, list[from - 1]) || Object.hasOwn(SIZES, list[from - 1]))) from--;
    if (from < i) out.push({ words: list.slice(from, i), noun });
  }
  return out;
}

// Which things one Keep line means: Map(thing -> { how: 'name' | 'meant' | 'every', said }).
//   name: its name, id or kind is in the line.  meant: the only one(s) that fit the description.  every: nothing fitted the description, so all of that kind.
export function keepTargets(world, line, things = namedThings(world)) {
  const out = new Map(), text = norm(line);
  for (const t of things) if (byName(line, t)) out.set(t, { how: 'name' });
  const spoken = new Set();
  for (const d of described(line, things)) {
    const all = things.filter((t) => isA(t, d.noun));
    if (!all.length || all.some((t) => out.has(t) && t.item.name && has(text, norm(t.item.name)) && norm(t.item.name).includes(d.words.join(' ')))) continue;
    spoken.add(d.noun);
    const looks = new Map(all.map((t) => [t, seen(t)]));
    const known = [...looks.values()].filter(Boolean);
    const top = (key) => Math.max(...known.map((v) => v[key])), least = (key) => Math.min(...known.map((v) => v[key]));
    const fits = (t) => { const v = looks.get(t); return !!v && d.words.every((w) => {
      if (COLOURS[w]) return v.colours.has(COLOURS[w]);
      if (SIZES[w] === 'tall') return v.height >= top('height') * 0.8;
      if (SIZES[w] === 'short') return v.height <= least('height') * 1.25;
      if (SIZES[w] === 'big') return v.bulk >= top('bulk') * 0.6;
      return v.bulk <= least('bulk') * 1.6;
    }); };
    const hit = all.filter(fits), said = `${d.words.join(' ')} ${d.noun}`;
    for (const t of hit.length ? hit : all) if (!out.has(t)) out.set(t, { how: hit.length ? 'meant' : 'every', said });
  }
  for (const t of things) if (!out.has(t) && t.stems.some((n) => !spoken.has(n) && has(text, n, true))) out.set(t, { how: 'name' });
  return out;
}
export const isKept = (world, thing) => keepLines(world).some((line) => [...keepTargets(world, line).keys()].some((t) => t.layer === thing.layer && t.id === thing.id));

// What to call a thing in the one plain line.
const called = (t) => {
  if (t.item.name) return t.layer === 'cast' ? t.item.name : `the ${t.item.name.replace(/^the /i, '')}`;
  const n = t.stems[0] ?? t.full[0];
  return t.layer === 'cast' && !t.stems.length ? t.item.id : `the ${n}`;
};
export function keptLine(names) {
  const list = [...new Set(names)];
  if (!list.length) return '';
  const shown = list.slice(0, 3), more = list.length - shown.length;
  const words = more ? `${shown.join(', ')} and ${more} more` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown[0];
  return `Kept ${words}, because your brief says to keep ${list.length > 1 ? 'them' : 'it'}.`;
}

// Where a thing stands, in words.
const where = (p) => { const [x, , z] = p ?? [0, 0, 0]; return [z < -2 ? 'back' : z > 2 ? 'front' : '', x < -2 ? 'left' : x > 2 ? 'right' : ''].filter(Boolean).join(' ') || 'middle'; };
// For a line that described a thing instead of naming it: one sentence saying what it was taken to mean.
function tookToMean(things, meant) {
  const by = new Map();
  for (const t of things) { const why = meant.get(t); if (why?.said) by.set(why.said, { how: why.how, list: [...(by.get(why.said)?.list ?? []), t] }); }
  return [...by].slice(0, 2).map(([said, { how, list }]) => (how === 'every'
    ? `I could not tell which you meant by “${said}”, so every one is kept.`
    : `I took “${said}” to mean ${list.slice(0, 2).map((t) => `${called(t)} at the ${where(t.item.position)}`).join(' and ')}.`));
}

// Takes out of an AI's list of operations whatever would remove or rename a kept thing. The rest stays, in order.
// Returns { ops, kept: [names], line }. With nothing to keep, `ops` is the very list that came in.
export function guardKeep(world, ops) {
  const lines = keepLines(world);
  const same = { ops, kept: [], line: '' };
  if (!lines.length || !Array.isArray(ops)) return same;
  const things = namedThings(world);
  const kept = new Map();                  // thing -> true
  const find = (id, layer) => things.find((t) => t.id === id && (layer === undefined || t.layer === layer));
  const meant = new Map();                 // thing -> how the first line that means it does so
  for (const line of lines) for (const [t, why] of keepTargets(world, line, things)) if (!meant.has(t)) meant.set(t, why);
  const protectedThing = (t) => !!t && meant.has(t);
  const gone = new Set();                  // ids whose removal was refused: the replacement that came with it is dropped too
  const renames = (o, t) => o.name !== undefined && String(o.name ?? '').trim() !== String(t.item.name ?? '');
  const out = [];
  for (const o of ops) {
    if (!o || typeof o !== 'object') { out.push(o); continue; }
    if (o.layer !== undefined && gone.has(`${o.layer}/${o.id}`)) continue;
    let t = null, next = o;
    if (o.op === 'remove_item') t = find(o.id, o.layer);
    else if (o.op === 'remove_cast') t = find(o.id, 'cast');
    else if (o.op === 'remove_effect') t = find(o.id, 'events');
    else if (o.op === 'set_name') { t = find(o.id, o.layer); if (t && !renames(o, t)) t = null; }
    else if (o.op === 'set_cast' || o.op === 'set_camera') {
      t = find(o.id, o.op === 'set_cast' ? 'cast' : 'shoot');
      if (t && !renames(o, t)) t = null;
      else if (protectedThing(t)) { const { name, ...rest } = o; next = Object.keys(rest).length > 2 ? rest : null; kept.set(t, true); if (next) out.push(next); continue; }
    } else if (o.op === 'set_dig') {       // filling a cave in a rock block takes the cave away
      t = find(o.id, 'build');
      if (t && Array.isArray(t.item.strokes)) {
        const after = shapesIn({ ...t.item, strokes: o.strokes ?? t.item.strokes });
        const lost = shapesIn(t.item).filter((s) => !after.includes(s));
        if (!lost.length || !(protectedThing(t) || lost.some((s) => lines.some((l) => has(norm(l), norm(s)))))) t = null;
        else { kept.set({ ...t, item: {}, stems: [norm(lost[0])] }, true); continue; }
      } else t = null;
    }
    if (t && protectedThing(t)) { kept.set(t, true); if (o.op === 'remove_item') gone.add(`${o.layer}/${o.id}`); continue; }
    out.push(o);
  }
  if (!kept.size) return same;
  // an operation that only made sense together with a refused one is left out rather than failing the rest
  const usable = [];
  let w = world;
  for (const o of out) {
    try { w = applyOperations(w, [o], { internal: true }); usable.push(o); } catch { /* depended on what was refused */ }
  }
  const names = [...kept.keys()].map(called);
  return { ops: usable, kept: names, line: [keptLine(names), ...tookToMean([...kept.keys()], meant)].join(' ') };
}

// ---- the offer to use a first sentence as the brief ----
// True when a typed sentence describes what the person wants made, rather than asking for one small change or for a tool.
export function describesWanted(sentence) {
  const s = String(sentence ?? '').trim().toLowerCase().replace(/[’]/g, "'").replace(/^(?:(?:please|hi|hello|so|ok|okay|can you|could you)[ ,]+)+/, '');
  const count = s.split(/\s+/).filter(Boolean).length;
  if (count < 4 || /\?$/.test(s) || /^(?:remove|delete|undo|redo|clear|move|rotate|turn|open|show|go|take|check|rename|call|save|load|export|share|help|what|why|how|where|who|when|is|are|do|does|give|fix|record)\b/.test(s)) return false;
  if (/^(?:i (?:want|need|would like|am making|am building)|i'd like|i'm (?:making|building)|imagine)\b/.test(s)) return true;
  if (/^(?:(?:make|build|create|set up)(?: me)? (?:a|an|some)|a|an)\b/.test(s)) return count >= 5;
  return count >= 9;
}
