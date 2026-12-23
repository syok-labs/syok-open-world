// Sound per shot (Phase 5): turns the sound items of a world's events layer into per-shot TEXT cues with times inside each shot, checks them,
// and builds the one `set_sound` operation that saves them. Pure: no DOM, no network, no dependencies beyond soundplan.mjs and cast.mjs.
// NOTHING here makes any sound. A cue is only a note ("this person says ...", "calm music", "rain") that a later step could send to an engine.
// Storage: the world's events layer, as the sound_* items soundplan.mjs already reads. Times in the world are seconds from the clip start;
// here a cue's times are LOCAL (seconds from the start of its shot), so a shot that moves in the cut list can be re-timed by the owner.
import { validateSoundItem, estimateSpeechSeconds, MOODS, AMBIENCES, MAX_LINE_CHARS, MAX_CUES } from './soundplan.mjs';
import { CAST_KINDS } from './cast.mjs';

export const TYPES = Object.freeze(['dialogue', 'music', 'ambience']);
const KIND = Object.freeze({ dialogue: 'sound_dialogue', music: 'sound_music', ambience: 'sound_ambience' });
const TYPE_OF = Object.freeze({ sound_dialogue: 'dialogue', sound_music: 'music', sound_ambience: 'ambience' });
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r2 = (x) => Math.round(x * 100) / 100;
const EPS = 1e-6;

// One shot per camera of the shoot, the same rule as the Film panel (first cut start to last cut end; no cuts = the whole clip).
export function shotsOf(world) {
  const layer = world?.layers?.shoot; if (!layer) return [];
  const total = isNum(layer.duration) ? layer.duration : 10, cuts = Array.isArray(layer.cuts) ? layer.cuts : [];
  return (layer.items ?? []).filter((i) => i && i.kind === 'camera').map((c) => {
    const mine = cuts.filter((k) => k && k.camera === c.id && isNum(k.start) && isNum(k.end));
    const start = mine.length ? Math.min(...mine.map((k) => k.start)) : 0, end = mine.length ? Math.max(...mine.map((k) => k.end)) : total;
    return { id: `shot-${c.id}`, cameraId: c.id, name: c.name ?? c.id, start: r2(start), end: r2(end), length: r2(end - start) };
  });
}

const soundItems = (world) => (world?.layers?.events?.items ?? []).filter((it) => it && typeof it.kind === 'string' && TYPE_OF[it.kind]);
const startOf = (it) => (it.kind === KIND.dialogue ? it.t : it.start);
const inShot = (it, shot) => isNum(startOf(it)) && startOf(it) >= shot.start - EPS && startOf(it) < shot.end - EPS;

// The cues of one shot in local time, sorted. Items the module cannot read are left out (they are kept untouched when saving).
export function cuesInShot(world, shot) {
  return soundItems(world).filter((it) => inShot(it, shot)).map((it) => {
    const type = TYPE_OF[it.kind];
    if (type === 'dialogue') return { id: it.id, type, t: r2(it.t - shot.start), cast: it.cast, text: it.text, ...(it.voice ? { voice: it.voice } : {}) };
    return { id: it.id, type, start: r2(it.start - shot.start), end: r2(it.end - shot.start), ...(type === 'music' ? { mood: it.mood } : { what: it.what }) };
  }).sort((a, b) => (a.t ?? a.start) - (b.t ?? b.start) || (a.id < b.id ? -1 : 1));
}

export const persons = (world) => (world?.layers?.cast?.items ?? []).filter((m) => m && m.kind === 'person' && CAST_KINDS.includes(m.kind));

function nextId(world, taken) {
  const used = new Set([...(world?.layers?.events?.items ?? []).map((i) => i.id), ...taken]);
  let n = 1; while (used.has(`snd-${n}`)) n++;
  return `snd-${n}`;
}

// A starting cue for the "add" button. Dialogue needs a person in the cast; a bed fills the whole shot.
export function newCue(world, shot, type, existing = []) {
  if (!TYPES.includes(type)) throw new Error(`type must be one of ${TYPES.join(', ')}`);
  const id = nextId(world, existing.map((c) => c.id));
  if (type === 'dialogue') {
    const who = persons(world)[0];
    if (!who) throw new Error('A spoken line needs a person in the cast. Add one in the Shoot panel first.');
    return { id, type, t: 0, cast: who.id, text: 'Hello.' };
  }
  return type === 'music' ? { id, type, start: 0, end: shot.length, mood: MOODS[0] } : { id, type, start: 0, end: shot.length, what: AMBIENCES[0] };
}

// Plain-language findings for one shot's cues. errors stop a save; warnings do not.
export function checkShotCues(world, shot, cues) {
  const errors = [], warnings = [];
  const cast = new Map(persons(world).map((m) => [m.id, m]));
  const seen = new Set();
  if (!Array.isArray(cues)) return { errors: ['cues must be a list'], warnings };
  if (cues.length > MAX_CUES) errors.push(`A shot has at most ${MAX_CUES} cues.`);
  const lastEnd = new Map();
  for (const c of [...cues].sort((a, b) => (a.t ?? a.start ?? 0) - (b.t ?? b.start ?? 0))) {
    const tag = `Cue "${c?.id}"`;
    if (!c || typeof c !== 'object' || typeof c.id !== 'string' || !c.id) { errors.push('Every cue needs an id.'); continue; }
    if (seen.has(c.id)) { errors.push(`${tag}: the id is used twice.`); continue; }
    seen.add(c.id);
    if (!TYPES.includes(c.type)) { errors.push(`${tag}: type must be one of ${TYPES.join(', ')}.`); continue; }
    const world_item = toItem(shot, c);
    const e = validateSoundItem(world_item);
    if (e) { errors.push(`${tag}: ${e}.`); continue; }
    if (c.type === 'dialogue') {
      if (!cast.has(c.cast)) { errors.push(`${tag}: "${c.cast}" is not a person in the cast.`); continue; }
      if (c.t < 0 || c.t >= shot.length) { errors.push(`${tag}: starts at ${c.t} s but the shot is ${shot.length} s long.`); continue; }
      const len = estimateSpeechSeconds(c.text), end = r2(c.t + len);
      if (end > shot.length + EPS) warnings.push(`${tag}: about ${len} s of speech (an estimate) would run past the end of the ${shot.length} s shot.`);
      const prev = lastEnd.get(c.cast);
      if (prev !== undefined && c.t < prev - EPS) warnings.push(`${tag}: ${cast.get(c.cast).name || c.cast} would still be speaking the line before (until ${prev} s).`);
      lastEnd.set(c.cast, Math.max(prev ?? 0, end));
    } else if (c.start < 0 || c.end > shot.length + EPS) errors.push(`${tag}: runs from ${c.start} to ${c.end} s, outside the ${shot.length} s shot.`);
  }
  return { errors, warnings };
}

// Totals for the line under each shot.
export function shotReport(shot, cues) {
  const lines = cues.filter((c) => c.type === 'dialogue');
  const spoken = r2(lines.reduce((n, c) => n + estimateSpeechSeconds(c.text), 0));
  const bed = (t) => r2(cues.filter((c) => c.type === t).reduce((n, c) => n + Math.max(0, c.end - c.start), 0));
  return { length: shot.length, lines: lines.length, spokenSeconds: spoken, musicSeconds: bed('music'), ambienceSeconds: bed('ambience'), cues: cues.length };
}

const toItem = (shot, c) => {
  if (c.type === 'dialogue') return { id: c.id, kind: KIND.dialogue, cast: c.cast, text: typeof c.text === 'string' ? c.text.trim() : c.text, t: isNum(c.t) ? r2(shot.start + c.t) : c.t, ...(c.voice ? { voice: c.voice } : {}) };
  return { id: c.id, kind: KIND[c.type], [c.type === 'music' ? 'mood' : 'what']: c.type === 'music' ? c.mood : c.what, start: isNum(c.start) ? r2(shot.start + c.start) : c.start, end: isNum(c.end) ? r2(shot.start + c.end) : c.end };
};

// Save one shot's cues: returns { ok, errors, warnings, ops } where ops is [] or ONE set_sound op that keeps every sound item of the other shots
// (and any item outside every shot) and replaces this shot's. Never throws on bad input.
export function setShotCuesOps(world, shotId, cues) {
  const shot = shotsOf(world).find((s) => s.id === shotId);
  if (!shot) return { ok: false, errors: [`There is no shot "${shotId}".`], warnings: [], ops: [] };
  const { errors, warnings } = checkShotCues(world, shot, cues);
  if (errors.length) return { ok: false, errors, warnings, ops: [] };
  const mine = new Set(soundItems(world).filter((it) => inShot(it, shot)).map((it) => it.id));
  const keep = soundItems(world).filter((it) => !mine.has(it.id)).map(({ label, position, ...rest }) => rest);
  const clash = cues.find((c) => keep.some((k) => k.id === c.id));
  if (clash) return { ok: false, errors: [`The id "${clash.id}" is already used by a cue in another shot.`], warnings, ops: [] };
  const items = [...keep, ...cues.map((c) => toItem(shot, c))];
  if (items.length > MAX_CUES) return { ok: false, errors: [`A world has at most ${MAX_CUES} sound cues.`], warnings, ops: [] };
  return { ok: true, errors: [], warnings, ops: [{ op: 'set_sound', items }] };
}

// The cues of a world as the plain shape the edit files take (editexport.mjs opts.sound): per shot { camera, start, cues: [{ kind, text, start, end }] },
// times local to the shot. A spoken line's end is start + the speech estimate (an estimate, not measured). Shots with no cues are left out.
export function soundExportOf(world) {
  const out = [];
  for (const shot of shotsOf(world)) {
    const names = new Map(persons(world).map((m) => [m.id, m.name || m.id]));
    const cues = cuesInShot(world, shot).map((c) => c.type === 'dialogue'
      ? { kind: 'spoken', text: `${names.get(c.cast) ?? c.cast}: ${c.text}`, start: c.t, end: r2(c.t + estimateSpeechSeconds(c.text)) }
      : { kind: c.type, text: c.type === 'music' ? c.mood : c.what, start: c.start, end: c.end });
    if (cues.length) out.push({ camera: shot.cameraId, start: shot.start, cues });
  }
  return out;
}
