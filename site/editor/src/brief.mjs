// The brief in use: what it says to the built-in AI, and the rule that the AI may not remove or rename what is listed under Keep.
// The brief itself is kept in the world file with the Story bible (./bible.mjs). Pure: no DOM, no network.
// The rule is only for changes the AI makes (typed or spoken sentences, the director, building from a picture). What the person does by hand is never checked.
import { applyOperations } from './ops.mjs';
import { shapesIn, isDigItem } from './dig.mjs';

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
const GENERIC = /^(?:g|b|c|m|e|p|item|obj|person|vehicle|crowd|cam|camera|pic|model|extrusion|ribbon|heightgrid|splat)$/;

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
export function lineNames(line, thing) {
  const text = norm(line), only = bare(line);
  return thing.full.some((n) => has(text, n) || (only.length >= 3 && has(n, only))) || thing.stems.some((n) => has(text, n, true));
}
export const isKept = (world, thing) => keepLines(world).some((line) => lineNames(line, thing));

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

// Takes out of an AI's list of operations whatever would remove or rename a kept thing. The rest stays, in order.
// Returns { ops, kept: [names], line }. With nothing to keep, `ops` is the very list that came in.
export function guardKeep(world, ops) {
  const lines = keepLines(world);
  const same = { ops, kept: [], line: '' };
  if (!lines.length || !Array.isArray(ops)) return same;
  const things = namedThings(world);
  const kept = new Map();                  // thing -> true
  const find = (id, layer) => things.find((t) => t.id === id && (layer === undefined || t.layer === layer));
  const protectedThing = (t) => !!t && lines.some((line) => lineNames(line, t));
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
  return { ops: usable, kept: names, line: keptLine(names) };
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
