// Project Bible: characters, locations and style notes kept in the world file (world.bible), plus a small screenplay-text reader.
// Pure module: no DOM, no network, no third-party code. The reader is ours and understands plain Fountain-style text only:
// scene headings (INT./EXT./EST./INT./EXT./I/E, or a leading "."), character cues in capitals, dialogue under them, and action.
// Everything that comes out is plain text with control characters removed and every list and string capped.
import { checkReferences, normalizeReferences } from './bibleref.mjs';
export const MAX_CHARACTERS = 50;
export const MAX_LOCATIONS = 50;
export const MAX_NAME = 60;
export const MAX_TEXT = 300;      // a description, look note or location note
export const MAX_STYLE = 2000;
export const MAX_LINK = 80;
export const MAX_INPUT = 200000;  // characters of screenplay text read; the rest is ignored
export const MAX_SCENES = 300;
export const MAX_SCENE_LINES = 200;
export const MAX_LINE = 500;
// The brief: one page at the top of the Bible saying what the person wants. Every field is optional.
export const MAX_BRIEF_WORDS = 1500;   // "In your words"
export const MAX_BRIEF_LINES = 12;     // lines in each of Keep, Avoid and Out of scope
export const MAX_BRIEF_LINE = 120;
export const MAX_BRIEF_FIRST = 300;    // "First ten seconds"
export const BRIEF_LISTS = Object.freeze(['keep', 'avoid', 'outOfScope']);
export const BRIEF_BY = Object.freeze({ you: 'you said', ai: 'guessed' });   // who wrote a line, and how the page says it

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2028\u2029\u2066-\u2069\ufeff]/g;
// Plain text only: control, line-break and direction-override characters are dropped, runs of spaces become one, ends are trimmed, length is capped.
export const clean = (s, max) => (typeof s === 'string' ? s.replace(/\t/g, ' ').replace(CONTROL, '').replace(/ {2,}/g, ' ').trim().slice(0, max) : '');
// Free text may keep line breaks (style notes): same cleaning but newlines stay.
const cleanMulti = (s, max) => (typeof s === 'string' ? s.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2028\u2029\u2066-\u2069\ufeff]/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '');

export const emptyBible = () => ({ characters: [], locations: [], style: '' });

// "In your words" is kept exactly as typed: only the characters that could break or disguise a page are dropped (tabs and line breaks stay, nothing is trimmed).
const UNSAFE_TYPED = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2028\u2029\u2066-\u2069\ufeff]/g;
const cleanWords = (s) => { const t = typeof s === 'string' ? s.replace(/\r\n?/g, '\n').replace(UNSAFE_TYPED, '').slice(0, MAX_BRIEF_WORDS) : ''; return t.trim() ? t : ''; };

// A clean brief, or null when nothing is in it. Empty and repeated lines are dropped; a line is "you said" unless it is marked as the AI's.
export function normalizeBrief(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const out = {};
  const words = cleanWords(input.words); if (words) out.words = words;
  for (const k of BRIEF_LISTS) {
    const seen = new Set(), rows = [];
    for (const row of Array.isArray(input[k]) ? input[k] : []) {
      if (rows.length >= MAX_BRIEF_LINES) break;
      const text = clean(typeof row === 'string' ? row : row?.text, MAX_BRIEF_LINE);
      if (!text || seen.has(text.toLowerCase())) continue;
      seen.add(text.toLowerCase());
      rows.push({ text, by: row?.by === 'ai' ? 'ai' : 'you' });
    }
    if (rows.length) out[k] = rows;
  }
  const first = clean(input.first, MAX_BRIEF_FIRST); if (first) out.first = first;
  return Object.keys(out).length ? out : null;
}

function checkBrief(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return 'brief must be an object';
  const extra = Object.keys(b).find((k) => !['words', 'first', ...BRIEF_LISTS].includes(k)); if (extra) return `brief has an unknown field "${extra}"`;
  if (b.words !== undefined && (typeof b.words !== 'string' || b.words.length > MAX_BRIEF_WORDS || b.words.search(UNSAFE_TYPED) >= 0)) return `brief words must be plain text of at most ${MAX_BRIEF_WORDS} characters`;
  if (b.first !== undefined && (typeof b.first !== 'string' || b.first.length > MAX_BRIEF_FIRST || b.first.search(CONTROL) >= 0)) return `brief first must be plain text of at most ${MAX_BRIEF_FIRST} characters`;
  for (const k of BRIEF_LISTS) {
    if (b[k] === undefined) continue;
    if (!Array.isArray(b[k]) || b[k].length > MAX_BRIEF_LINES) return `brief ${k} must be a list of at most ${MAX_BRIEF_LINES} lines`;
    for (const row of b[k]) {
      if (!row || typeof row !== 'object' || Object.keys(row).some((x) => x !== 'text' && x !== 'by') || !Object.hasOwn(BRIEF_BY, row.by)) return `a brief ${k} line needs text and by (you or ai)`;
      if (typeof row.text !== 'string' || !row.text.trim() || row.text.length > MAX_BRIEF_LINE || row.text.search(CONTROL) >= 0) return `a brief ${k} line must be plain text of at most ${MAX_BRIEF_LINE} characters`;
    }
  }
  return null;
}

const keyOf = (s) => s.toLowerCase();
const titleCase = (s) => s.toLowerCase().replace(/(^|[\s'’-])([a-z\u00c0-\u024f])/g, (m, a, b) => a + b.toUpperCase());

// ---- the reader ----
const HEADING = /^(?:\.(?=[^.\s])|(?:INT|EXT|EST|INT\.?\/EXT|EXT\.?\/INT|I\/E)(?:\.|\s))/i;
const TRANSITION = /(?:\bTO:|^FADE (?:IN|OUT)\.?|^CUT TO BLACK\.?)$/;
const hasLetter = /\p{L}/u;
const isUpper = (s) => hasLetter.test(s) && s === s.toUpperCase() && s !== s.toLowerCase();

function headingParts(line) {
  const text = clean(line.replace(/^\./, '').replace(/#[^#]*#\s*$/, ''), MAX_LINE);   // drop a scene number such as #12#
  const body = text.replace(/^(?:INT\.?\/EXT|EXT\.?\/INT|INT|EXT|EST|I\/E)\.?\s*/i, '');
  const parts = body.split(/\s+[-–—]\s+/);
  return { heading: text, location: clean(parts[0], MAX_NAME) };
}

export function parseScreenplay(input) {
  const out = { scenes: [], characters: [], locations: [], truncated: false };
  if (typeof input !== 'string' || !input.trim()) return out;
  let text = input;
  if (text.length > MAX_INPUT) { text = text.slice(0, MAX_INPUT); out.truncated = true; }
  const lines = text.split(/\r\n|\r|\n|\u2028|\u2029/).map((l) => l.replace(/\t/g, '    ').replace(CONTROL, ''));
  const charSeen = new Map(), locSeen = new Map();
  const addTo = (map, list, name, max) => { const k = keyOf(name); if (name && !map.has(k) && list.length < max) { map.set(k, true); list.push(name); } };
  let scene = null, dlg = null;
  const open = (heading) => {
    if (out.scenes.length >= MAX_SCENES) { out.truncated = true; scene = null; return false; }
    scene = { heading, action: [], dialogue: [] }; out.scenes.push(scene); dlg = null; return true;
  };
  const blank = (i) => i < 0 || i >= lines.length || lines[i].trim() === '';
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i], line = raw.trim();
    if (!line) { dlg = null; continue; }
    if (HEADING.test(line) && blank(i - 1)) {
      const h = headingParts(line);
      if (open(h.heading)) addTo(locSeen, out.locations, titleCase(h.location), MAX_LOCATIONS);
      continue;
    }
    if (!scene && !open('')) continue;
    if (dlg) {                                   // inside a dialogue block
      if (/^\(.*\)$/.test(line)) continue;       // a parenthetical such as (quietly) is not spoken text
      if (dlg.lines.length < MAX_SCENE_LINES) dlg.lines.push(clean(line, MAX_LINE));
      continue;
    }
    const forced = line.startsWith('@');
    const cue = (forced ? line.slice(1) : line).replace(/\s*\^$/, '');
    const name = clean(cue.replace(/\s*\([^)]*\)\s*$/, ''), MAX_NAME);
    const nextLine = i + 1 < lines.length ? lines[i + 1].trim() : '';
    const looksCue = blank(i - 1) && nextLine !== '' && name && (forced || (isUpper(name) && !TRANSITION.test(name) && name.length <= 40 && !/[.!?]$/.test(name) && !HEADING.test(name)));
    if (looksCue) {
      const display = forced ? name : titleCase(name);
      addTo(charSeen, out.characters, display, MAX_CHARACTERS);
      if (scene.dialogue.length < MAX_SCENE_LINES) { dlg = { character: display, lines: [] }; scene.dialogue.push(dlg); } else dlg = { character: display, lines: [] };
      continue;
    }
    if (scene.action.length < MAX_SCENE_LINES) scene.action.push(clean(line, MAX_LINE));
  }
  for (const s of out.scenes) s.dialogue = s.dialogue.filter((d) => d.lines.length > 0);
  out.scenes = out.scenes.filter((s) => s.heading || s.action.length || s.dialogue.length);
  return out;
}

// ---- the Bible ----
const CHAR_KEYS = ['id', 'name', 'description', 'look'], LOC_KEYS = ['id', 'name', 'note', 'link'];
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

// Returns an error text, or null when the Bible is well formed. Used by the world check and by the set_bible operation.
export function checkBible(b) {
  if (!isObj(b)) return 'bible must be an object';
  const extra = Object.keys(b).find((k) => !['characters', 'locations', 'style', 'references', 'brief'].includes(k)); if (extra) return `bible has an unknown field "${extra}"`;
  if (!Array.isArray(b.characters) || b.characters.length > MAX_CHARACTERS) return `bible characters must be a list of at most ${MAX_CHARACTERS}`;
  if (!Array.isArray(b.locations) || b.locations.length > MAX_LOCATIONS) return `bible locations must be a list of at most ${MAX_LOCATIONS}`;
  if (typeof b.style !== 'string' || b.style.length > MAX_STYLE) return `bible style must be text of at most ${MAX_STYLE} characters`;
  const ids = new Set();
  const lists = [[b.characters, CHAR_KEYS, 'character', { name: MAX_NAME, description: MAX_TEXT, look: MAX_TEXT }], [b.locations, LOC_KEYS, 'location', { name: MAX_NAME, note: MAX_TEXT, link: MAX_LINK }]];
  for (const [list, keys, what, caps] of lists) {
    const names = new Set();
    for (const it of list) {
      if (!isObj(it)) return `a ${what} is not an object`;
      const u = Object.keys(it).find((k) => !keys.includes(k)); if (u) return `${what} has an unknown field "${u}"`;
      if (typeof it.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(it.id)) return `${what} id must be 1 to 40 letters, digits, - or _`;
      if (ids.has(it.id)) return `bible id "${it.id}" is used twice`;
      ids.add(it.id);
      if (typeof it.name !== 'string' || !it.name.trim()) return `${what} "${it.id}" needs a name`;
      for (const [k, max] of Object.entries(caps)) {
        if (it[k] === undefined) continue;
        if (typeof it[k] !== 'string' || it[k].length > max) return `${what} "${it.id}": ${k} must be text of at most ${max} characters`;
        if (CONTROL.test(it[k])) return `${what} "${it.id}": ${k} has control characters`;
      }
      if (names.has(keyOf(it.name))) return `two ${what}s are named "${it.name}"`;
      names.add(keyOf(it.name));
    }
  }
  if (/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2028\u2029\u2066-\u2069\ufeff]/.test(b.style)) return 'bible style has control characters';
  if (b.references !== undefined) { const re = checkReferences(b.references, (id) => (ids.has(id) ? `bible id "${id}" is used twice` : null)); if (re) return re; }   // optional: a Bible without references is unchanged
  if (b.brief !== undefined) { const be = checkBrief(b.brief); if (be) return be; }   // optional: a Bible without a brief is unchanged
  return null;
}

// Cleans anything shaped like a Bible into a valid one: strips control characters, trims, drops empty or repeated names, applies the caps, gives ids.
export function normalizeBible(input) {
  const src = isObj(input) ? input : {};
  const used = new Set();
  const nextId = (want, prefix) => {
    let id = typeof want === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(want) && !used.has(want) ? want : null;
    for (let n = 1; !id; n++) if (!used.has(`${prefix}${n}`)) id = `${prefix}${n}`;
    used.add(id); return id;
  };
  const build = (list, prefix, max, fields) => {
    const seen = new Set(), out = [];
    for (const it of Array.isArray(list) ? list : []) {
      if (out.length >= max || !isObj(it)) continue;
      const name = clean(it.name, MAX_NAME); if (!name || seen.has(keyOf(name))) continue;
      seen.add(keyOf(name));
      const o = { id: nextId(it.id, prefix), name };
      for (const [k, cap] of Object.entries(fields)) { const v = clean(it[k], cap); if (v) o[k] = v; }
      out.push(o);
    }
    return out;
  };
  const out = { characters: build(src.characters, 'c', MAX_CHARACTERS, { description: MAX_TEXT, look: MAX_TEXT }),
    locations: build(src.locations, 'l', MAX_LOCATIONS, { note: MAX_TEXT, link: MAX_LINK }), style: cleanMulti(src.style, MAX_STYLE) };
  const refs = normalizeReferences(src.references, (want) => nextId(want, 'r'));   // only present when there is at least one
  if (refs.length) out.references = refs;
  const brief = normalizeBrief(src.brief);   // only present when something is in it
  if (brief) out.brief = brief;
  return out;
}

// Adds the names a screenplay read found to a Bible (never changes or removes anything already there; repeats of a name are skipped; the caps hold).
export function mergeImport(bible, parsed) {
  const b = normalizeBible(bible);
  const refs = b.references;
  const have = { c: new Set(b.characters.map((c) => keyOf(c.name))), l: new Set(b.locations.map((l) => keyOf(l.name))) };
  let addedCharacters = 0, addedLocations = 0, skipped = 0;
  const merged = normalizeBible({ characters: [...b.characters, ...(parsed?.characters ?? []).filter((n) => typeof n === 'string').map((name) => ({ name }))],
    locations: [...b.locations, ...(parsed?.locations ?? []).filter((n) => typeof n === 'string').map((name) => ({ name }))], style: b.style, references: refs, brief: b.brief });
  addedCharacters = merged.characters.filter((c) => !have.c.has(keyOf(c.name))).length;
  addedLocations = merged.locations.filter((l) => !have.l.has(keyOf(l.name))).length;
  skipped = ((parsed?.characters?.length ?? 0) - addedCharacters) + ((parsed?.locations?.length ?? 0) - addedLocations);
  return { bible: merged, addedCharacters, addedLocations, skipped };
}

export const bibleSize = (b) => (b ? b.characters.length + b.locations.length + (b.style ? 1 : 0) + (b.references?.length ?? 0) + (b.brief ? 1 : 0) : 0);
export const setBibleOp = (bible) => ({ op: 'set_bible', bible: normalizeBible(bible) });
