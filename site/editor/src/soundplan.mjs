// Sound plan (Phase 5, planning core): turns a world's cast, shoot and events layers into a "sound cue sheet" = a list of cues
// (spoken lines, music beds, ambience) with times, plus plain-language problems. Pure: no DOM, no network, no dependencies.
// NOTHING here makes any sound or calls any speech or music engine. The sheet is what a later step would send to one.
// Events-layer items this reads (all optional; ids are the world file's usual string ids, times are seconds from clip start):
//   { id, kind: 'sound_dialogue', cast: <id of a person in the cast layer>, text: string 1..MAX_LINE_CHARS, t: seconds, voice?: string }
//   { id, kind: 'sound_music', mood: one of MOODS, start, end }
//   { id, kind: 'sound_ambience', what: one of AMBIENCES, start, end }
// With no sound items, makeCueSheet can add defaults from the cast: crowd -> crowd murmur, vehicle -> traffic, plus one music bed.
import { CAST_KINDS } from './cast.mjs';

export const MOODS = Object.freeze(['calm', 'tense', 'sad', 'happy', 'epic', 'mystery', 'action']);
export const AMBIENCES = Object.freeze(['crowd murmur', 'traffic', 'wind', 'rain', 'street', 'room tone']);
export const MAX_CUES = 200;
export const MAX_LINE_CHARS = 300;
export const MAX_TOTAL_CHARS = 20000;      // spoken characters in one sheet (a speech engine is usually priced per character)
export const MAX_MUSIC_SECONDS = 600;      // total music length in one sheet
export const MAX_DURATION = 600;           // same cap as a film clip (shoot.mjs)
export const WORDS_PER_SECOND = 2.5;       // about 150 words a minute; an estimate, not measured on any engine
export const DEFAULT_MOOD = 'calm';
const KINDS = Object.freeze({ dialogue: 'sound_dialogue', music: 'sound_music', ambience: 'sound_ambience' });
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const round = (x) => Math.round(x * 100) / 100;
const wordsOf = (s) => (s.trim().match(/\S+/g) || []).length;

// Estimated speaking time in seconds for a line (never below 0.5).
export function estimateSpeechSeconds(text) {
  return round(Math.max(0.5, wordsOf(String(text ?? '')) / WORDS_PER_SECOND));
}

// Returns null when the item is a valid sound item (or not a sound item at all), otherwise a plain message.
export function validateSoundItem(it) {
  if (!it || typeof it !== 'object') return 'not an object';
  if (it.kind === KINDS.dialogue) {
    if (typeof it.cast !== 'string' || !it.cast) return 'a spoken line needs the id of the person who says it (cast)';
    if (typeof it.text !== 'string' || !it.text.trim()) return 'a spoken line needs text';
    if (it.text.length > MAX_LINE_CHARS) return `a spoken line is at most ${MAX_LINE_CHARS} characters`;
    if (!isNum(it.t) || it.t < 0 || it.t > MAX_DURATION) return `t must be a number of seconds from 0 to ${MAX_DURATION}`;
    if (it.voice !== undefined && (typeof it.voice !== 'string' || it.voice.length > 60)) return 'voice must be text of at most 60 characters';
    return null;
  }
  if (it.kind === KINDS.music || it.kind === KINDS.ambience) {
    const list = it.kind === KINDS.music ? MOODS : AMBIENCES, field = it.kind === KINDS.music ? 'mood' : 'what';
    if (!list.includes(it[field])) return `${field} must be one of ${list.join(', ')}`;
    if (!isNum(it.start) || !isNum(it.end) || it.start < 0 || it.end > MAX_DURATION) return `start and end must be seconds from 0 to ${MAX_DURATION}`;
    if (!(it.end > it.start)) return 'end must be after start';
    return null;
  }
  return null;
}

function cameraAt(cuts, t) {
  for (const c of cuts) if (t >= c.start && t < c.end) return c.camera;
  return cuts.length && t === cuts[cuts.length - 1].end ? cuts[cuts.length - 1].camera : null;
}

// Build the sheet. Returns { ok, duration, cues, problems, totals }. `problems` entries are { level: 'block'|'warn', message }.
// A 'block' means the sheet must not be sent anywhere until fixed. Never throws on a bad world; it reports instead.
export function makeCueSheet(world, { defaults = true } = {}) {
  const problems = [];
  const block = (message) => problems.push({ level: 'block', message });
  const warn = (message) => problems.push({ level: 'warn', message });
  const layers = world && world.layers;
  if (!layers || typeof layers !== 'object') { block('This is not a world file.'); return finish([], 0, problems); }
  const shoot = layers.shoot || {};
  const duration = isNum(shoot.duration) ? shoot.duration : 10;
  if (duration <= 0 || duration > MAX_DURATION) { block(`The clip length must be more than 0 and at most ${MAX_DURATION} seconds.`); return finish([], duration, problems); }
  const cuts = Array.isArray(shoot.cuts) ? shoot.cuts.filter((c) => c && isNum(c.start) && isNum(c.end)) : [];
  const cast = new Map();
  for (const it of (layers.cast && layers.cast.items) || []) if (it && CAST_KINDS.includes(it.kind)) cast.set(it.id, it);
  const items = ((layers.events && layers.events.items) || []).filter((it) => it && typeof it.kind === 'string' && it.kind.startsWith('sound_'));
  const cues = [];
  const seen = new Set();
  for (const it of items) {
    if (!Object.values(KINDS).includes(it.kind)) { warn(`Item "${it.id}" has an unknown sound kind "${it.kind}" and is skipped.`); continue; }
    const e = validateSoundItem(it);
    if (e) { block(`Sound item "${it.id}": ${e}.`); continue; }
    if (seen.has(it.id)) { block(`Two sound items share the id "${it.id}".`); continue; }
    seen.add(it.id);
    if (it.kind === KINDS.dialogue) {
      const who = cast.get(it.cast);
      if (!who) { block(`Line "${it.id}" is said by "${it.cast}", who is not in the cast.`); continue; }
      if (who.kind !== 'person') { block(`Line "${it.id}" is said by "${it.cast}", which is a ${who.kind}; only a person can speak.`); continue; }
      const text = it.text.trim(), len = estimateSpeechSeconds(text), end = round(it.t + len);
      if (it.t >= duration) { block(`Line "${it.id}" starts at ${it.t} s, after the clip ends at ${duration} s.`); continue; }
      if (end > duration) warn(`Line "${it.id}" is about ${len} s long and would run past the clip end (${duration} s).`);
      cues.push({ id: it.id, type: 'dialogue', start: round(it.t), end, estimated: true, speaker: it.cast, speakerName: who.name || who.id, text, chars: text.length, ...(it.voice ? { voice: it.voice } : {}), camera: cameraAt(cuts, it.t) });
    } else {
      const music = it.kind === KINDS.music;
      if (it.start >= duration) { block(`"${it.id}" starts at ${it.start} s, after the clip ends at ${duration} s.`); continue; }
      const end = Math.min(it.end, duration);
      if (it.end > duration) warn(`"${it.id}" is trimmed to the clip end (${duration} s).`);
      cues.push(music ? { id: it.id, type: 'music', start: round(it.start), end: round(end), mood: it.mood } : { id: it.id, type: 'ambience', start: round(it.start), end: round(end), what: it.what });
    }
  }
  if (defaults && !items.length) addDefaults(cues, cast, duration);
  cues.sort((a, b) => a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // the same person cannot say two lines at once
  const lastEnd = new Map();
  for (const c of cues) if (c.type === 'dialogue') {
    const prev = lastEnd.get(c.speaker);
    if (prev !== undefined && c.start < prev) warn(`"${c.speakerName}" would start line "${c.id}" at ${c.start} s while still speaking the one before (until ${prev} s).`);
    lastEnd.set(c.speaker, Math.max(prev ?? 0, c.end));
  }
  return finish(cues, duration, problems);
}

function addDefaults(cues, cast, duration) {
  const kinds = new Set([...cast.values()].map((m) => m.kind));
  if (kinds.has('crowd')) cues.push({ id: 'auto-crowd', type: 'ambience', start: 0, end: duration, what: 'crowd murmur', auto: true });
  if (kinds.has('vehicle')) cues.push({ id: 'auto-traffic', type: 'ambience', start: 0, end: duration, what: 'traffic', auto: true });
  cues.push({ id: 'auto-music', type: 'music', start: 0, end: duration, mood: DEFAULT_MOOD, auto: true });
}

function finish(cues, duration, problems) {
  if (cues.length > MAX_CUES) problems.push({ level: 'block', message: `A sheet has at most ${MAX_CUES} cues; this one has ${cues.length}.` });
  const spokenChars = cues.reduce((n, c) => n + (c.type === 'dialogue' ? c.chars : 0), 0);
  const musicSeconds = round(cues.reduce((n, c) => n + (c.type === 'music' ? c.end - c.start : 0), 0));
  if (spokenChars > MAX_TOTAL_CHARS) problems.push({ level: 'block', message: `A sheet has at most ${MAX_TOTAL_CHARS} spoken characters; this one has ${spokenChars}.` });
  if (musicSeconds > MAX_MUSIC_SECONDS) problems.push({ level: 'block', message: `A sheet has at most ${MAX_MUSIC_SECONDS} seconds of music; this one has ${musicSeconds}.` });
  const totals = { cues: cues.length, lines: cues.filter((c) => c.type === 'dialogue').length, spokenChars, musicSeconds, ambienceBeds: cues.filter((c) => c.type === 'ambience').length };
  return { ok: !problems.some((p) => p.level === 'block'), duration, cues, problems, totals };
}

// One plain sentence for the panel.
export function summarise(sheet) {
  const t = sheet.totals, blocks = sheet.problems.filter((p) => p.level === 'block').length, warns = sheet.problems.length - blocks;
  return `${t.lines} spoken line${t.lines === 1 ? '' : 's'}, ${t.musicSeconds} s of music, ${t.ambienceBeds} ambience bed${t.ambienceBeds === 1 ? '' : 's'}; ${blocks} to fix, ${warns} warning${warns === 1 ? '' : 's'}. Nothing is sent anywhere.`;
}
