// Film timeline: the rules of the multi-layer Film Editor. Pure: no DOM, no storage, no network, no media. Every function returns a new film and never changes its input.
// All times are whole frames at the film's own frame rate, so a cut never drifts. A film has layers ("tracks"), listed from the top of the picture down to the
// lowest sound. Two items on one layer never overlap; to mix two pictures or two sounds, put them on two layers.
// A picture layer may be a GUIDE (`guide: true`): notes for the person making the film. It holds titles only, it shows on the page, and it is never part of the
// saved film: picturesAt leaves it out unless asked, and exportLength does not count it.
import { isClipId } from './clips.mjs';

export const FILM_FORMAT = 'syok-open-world-film';
export const FILM_VERSION = 1;
export const FILM_KEY = 'film-editor:film';          // where the browser keeps the film (text only; the media files are in the clip store)
export const FILM_BEFORE_KEY = 'film-editor:before-template';   // the film that a film layout from Templates replaced, so it can be brought back
export const FPS_CHOICES = Object.freeze([24, 25, 30]);
export const SIZES = Object.freeze([
  { id: 'wide-720', label: 'Wide 1280 by 720', width: 1280, height: 720 },
  { id: 'wide-1080', label: 'Wide 1920 by 1080', width: 1920, height: 1080 },
  { id: 'tall-1080', label: 'Tall 1080 by 1920', width: 1080, height: 1920 },
  { id: 'square-1080', label: 'Square 1080 by 1080', width: 1080, height: 1080 },
]);
export const MAX_TRACKS = 16, MAX_ITEMS = 500, MAX_MINUTES = 15, MAX_TEXT = 500, MAX_NAME = 120, MAX_VOLUME = 2;
export const MIN_SPEED = 0.25, MAX_SPEED = 4;        // a video or a sound may play slower or faster; its length on the layer follows
export const SPEEDS = Object.freeze([0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4]);
export const DISSOLVE_SECONDS = 1;                   // how long a cross-dissolve starts as
export const STILL_SECONDS = 3;                      // how long a picture or a title starts as
export const FONTS = Object.freeze(['Inter', 'Lora']);
const PICTURE_KINDS = ['video', 'image', 'title'];
export const trackKindFor = (itemKind) => (itemKind === 'audio' ? 'sound' : 'picture');

export class FilmError extends Error { constructor(message) { super(message); this.name = 'FilmError'; } }
const fail = (message) => { throw new FilmError(message); };
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const num = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const maxFrames = (film) => film.fps * 60 * MAX_MINUTES;
export const speedOf = (it) => it.speed ?? 1;
// Every frame an item shows has to start inside its file: offset + (length - 1) * speed < sourceLength. At speed 1 this is offset + length <= sourceLength.
const fitsFile = (it) => it.offset + (it.length - 1) * speedOf(it) < it.sourceLength - 1e-6;
const longestFor = (it, offset = it.offset) => Math.ceil((it.sourceLength - offset) / speedOf(it) - 1e-6);
export function createFilm({ width = 1280, height = 720, fps = 24 } = {}) {
  const t = (id, kind, name) => ({ id, kind, name, muted: false, hidden: false });
  return { format: FILM_FORMAT, version: FILM_VERSION, width, height, fps, items: [], tracks: [
    t('titles', 'picture', 'Titles'), t('over', 'picture', 'On top'), t('main', 'picture', 'Video'),
    t('voice', 'sound', 'Voice'), t('music', 'sound', 'Music'), t('effects', 'sound', 'Sound effects'),
  ] };
}

// ---- checks ----
export function checkItem(it) {
  if (!it || typeof it !== 'object') return 'an item must be an object';
  if (!/^item-\d{1,6}$/.test(it.id)) return 'an item needs an id like item-1';
  if (![...PICTURE_KINDS, 'audio'].includes(it.kind)) return `${it.id}: unknown kind`;
  if (typeof it.name !== 'string' || it.name.length > MAX_NAME) return `${it.id}: bad name`;
  if (!int(it.start, 0, 1e7) || !int(it.length, 1, 1e7) || !int(it.offset, 0, 1e7)) return `${it.id}: times must be whole frames`;
  if (!int(it.fadeIn, 0, it.length) || !int(it.fadeOut, 0, it.length) || it.fadeIn + it.fadeOut > it.length) return `${it.id}: the fades are longer than the item`;
  const timed = it.kind === 'video' || it.kind === 'audio';
  if (it.speed !== undefined && (!timed || !num(it.speed, MIN_SPEED, MAX_SPEED))) return `${it.id}: speed must be ${MIN_SPEED} to ${MAX_SPEED} times`;
  if (it.span !== undefined && (!timed || !num(it.span, 1, 1e8))) return `${it.id}: bad speed record`;
  if (it.dissolve !== undefined && (it.kind === 'audio' || !int(it.dissolve, 1, it.length))) return `${it.id}: the cross-dissolve is longer than the item`;
  if (timed && (!int(it.sourceLength, 1, 1e8) || !fitsFile(it))) return `${it.id}: it runs past the end of its file`;
  if (timed && !num(it.volume, 0, MAX_VOLUME)) return `${it.id}: volume must be 0 to ${MAX_VOLUME * 100} percent`;
  if (it.kind !== 'title' && !isClipId(it.asset)) return `${it.id}: it must point at a kept file`;
  if (it.kind !== 'audio' && (!num(it.x, -100, 200) || !num(it.y, -100, 200))) return `${it.id}: the position is out of range`;
  if ((it.kind === 'video' || it.kind === 'image') && !num(it.scale, 5, 500)) return `${it.id}: size must be 5 to 500 percent`;
  if (it.kind === 'title') {
    if (typeof it.text !== 'string' || it.text.length > MAX_TEXT) return `${it.id}: the words must be at most ${MAX_TEXT} characters`;
    if (!num(it.size, 2, 40)) return `${it.id}: letter size must be 2 to 40 percent of the picture height`;
    if (!/^#[0-9a-f]{6}$/i.test(it.color)) return `${it.id}: the colour must look like #ffffff`;
    if (!FONTS.includes(it.font) || typeof it.backing !== 'boolean') return `${it.id}: bad letter style`;
  }
  return null;
}
export function validateFilm(film) {
  if (!film || film.format !== FILM_FORMAT || film.version !== FILM_VERSION) return 'this is not a film this page can read';
  if (!int(film.width, 64, 4096) || !int(film.height, 64, 4096) || film.width % 2 || film.height % 2) return 'the picture size is not valid';
  if (!FPS_CHOICES.includes(film.fps)) return 'the frame rate is not valid';
  if (!Array.isArray(film.tracks) || !film.tracks.length || film.tracks.length > MAX_TRACKS) return `a film has 1 to ${MAX_TRACKS} layers`;
  const tracks = new Map();
  for (const t of film.tracks) {
    if (!t || !/^[a-z0-9-]{1,40}$/.test(t.id) || tracks.has(t.id) || !['picture', 'sound'].includes(t.kind) || typeof t.name !== 'string' || t.name.length > MAX_NAME || typeof t.muted !== 'boolean' || typeof t.hidden !== 'boolean'
      || (t.guide !== undefined && typeof t.guide !== 'boolean') || (t.guide && t.kind !== 'picture')) return 'a layer is not valid';
    tracks.set(t.id, t);
  }
  if (film.tracks.some((t) => t.guide) && !film.tracks.some((t) => t.kind === 'picture' && !t.guide)) return 'a film keeps at least one picture layer that is not a guide';
  if (!Array.isArray(film.items) || film.items.length > MAX_ITEMS) return `a film has at most ${MAX_ITEMS} items`;
  const seen = new Set();
  for (const it of film.items) {
    const e = checkItem(it); if (e) return e;
    if (seen.has(it.id)) return `${it.id} is used twice`; seen.add(it.id);
    if (tracks.get(it.track)?.kind !== trackKindFor(it.kind)) return `${it.id}: it is on the wrong kind of layer`;
    if (tracks.get(it.track).guide && it.kind !== 'title') return 'A guide layer holds notes only. Put clips and pictures on another layer.';
    if (it.start + it.length > maxFrames(film)) return `The film can be at most ${MAX_MINUTES} minutes long.`;
  }
  for (const id of tracks.keys()) {
    const row = itemsOn(film, id);
    for (let i = 1; i < row.length; i++) if (endOf(row[i - 1]) > row[i].start) return `${row[i - 1].id} and ${row[i].id} overlap`;
  }
  return null;
}
const checked = (film) => { const e = validateFilm(film); if (e) fail(e); return film; };
export const toJson = (film) => JSON.stringify(checked(film));
export function fromJson(text) { let v; try { v = JSON.parse(text); } catch { fail('The saved film is not readable.'); } return checked(v); }

// ---- reading ----
export const endOf = (it) => it.start + it.length;
export const itemsOn = (film, trackId) => film.items.filter((i) => i.track === trackId).sort((a, b) => a.start - b.start);
export const filmLength = (film) => film.items.reduce((n, i) => Math.max(n, endOf(i)), 0);
// How long the saved film is: guide notes do not count.
export const exportLength = (film) => { const guides = new Set(film.tracks.filter((t) => t.guide).map((t) => t.id)); return filmLength({ ...film, items: film.items.filter((i) => !guides.has(i.track)) }); };
export const findItem = (film, id) => film.items.find((i) => i.id === id) ?? null;
export const usesAsset = (film, asset) => film.items.some((i) => i.asset === asset);
export const framesOf = (film, seconds) => Math.max(1, Math.floor(seconds * film.fps + 1e-3));
export function timecode(frames, fps) {
  const s = Math.floor(frames / fps), two = (n) => String(n).padStart(2, '0');
  return `${two(Math.floor(s / 60))}:${two(s % 60)}:${two(frames % fps)}`;
}
// How much of the item shows on its k-th frame (0 to 1), from its fades. The first and last frames are never fully gone, so no frame is wasted.
export function opacityAt(it, frame) {
  const k = frame - it.start;
  if (k < 0 || k >= it.length) return 0;
  return Math.min(1, (k + 1) / (it.fadeIn + 1), (it.length - k) / (it.fadeOut + 1));
}
// The pictures of one film frame, lowest layer first. Guide notes come only when `guides` is true (the page's own preview); they are marked `guide: true`. `time` is the second to show from the item's own file (the middle of the frame, so rounding cannot pick a neighbour).
export function picturesAt(film, frame, { guides = false } = {}) {
  const out = [];
  for (const t of [...film.tracks].reverse()) {
    if (t.kind !== 'picture' || t.hidden || (t.guide && !guides)) continue;
    const item = film.items.find((i) => i.track === t.id && frame >= i.start && frame < endOf(i));
    if (!item) continue;
    const mark = t.guide ? { guide: true } : {}, before = beforeOf(film, item), n = item.dissolve && before ? item.dissolve : 0;
    const into = frame - item.start, after = afterOf(film, item);
    // a cross-dissolve: the item before stays in sight (its file runs on, or holds its last frame) while this one comes in over it
    if (into < n) out.push({ item: before, opacity: 1, time: secondAt(film, before, frame), tail: true, ...mark });
    // where two items dissolve into each other, neither also fades through black
    const fades = { ...item, fadeIn: n ? 0 : item.fadeIn, fadeOut: after?.dissolve ? 0 : item.fadeOut };
    out.push({ item, opacity: opacityAt(fades, frame) * (into < n ? (into + 1) / (n + 1) : 1), time: secondAt(film, item, frame), ...mark });
  }
  return out;
}
// The second of its own file an item shows on a film frame (the middle of the frame). Past its end (the tail of a cross-dissolve) the file runs on, then holds.
export function secondAt(film, it, frame) {
  const s = speedOf(it), at = it.offset + (frame - it.start) * s + 0.5 * s;
  return (it.sourceLength === undefined ? at : Math.min(at, it.sourceLength - 0.5)) / film.fps;
}
// The item that ends exactly where this one starts, or begins exactly where it ends, on the same layer.
export const beforeOf = (film, it) => film.items.find((i) => i.track === it.track && endOf(i) === it.start) ?? null;
export const afterOf = (film, it) => film.items.find((i) => i.track === it.track && i.start === endOf(it)) ?? null;
// How many frames past its own end an item is still shown, because the next one dissolves over it.
export const tailOf = (film, it) => afterOf(film, it)?.dissolve ?? 0;
// One press: the cross-dissolve where this item meets its neighbour on the same layer, on or off. `id` may be either of the two.
export function crossDissolve(film, id) {
  const it = must(film, id);
  if (it.kind === 'audio') fail('A cross-dissolve is for pictures and videos. Sounds use Fade in and Fade out.');
  const into = beforeOf(film, it) ? it : afterOf(film, it);
  if (!into) fail('Put it right next to another picture on the same layer first (drag it until the two touch), then press Cross-dissolve.');
  const { dissolve, ...rest } = into;
  if (dissolve) return { film: withItem(film, rest), id, on: false };
  const other = beforeOf(film, into), n = Math.max(1, Math.min(Math.round(DISSOLVE_SECONDS * film.fps), into.length, other.length));
  return { film: withItem(film, { ...rest, dissolve: n }), id, on: true };
}
// Plays a video or a sound slower or faster. The same part of the file is used, so the item gets longer or shorter; what would be covered moves along
// (and what was touching it keeps touching it).
export function setSpeed(film, id, speed) {
  const it = must(film, id);
  if (it.sourceLength === undefined) fail('Only videos and sounds have a speed.');
  if (!num(speed, MIN_SPEED, MAX_SPEED)) fail(`Speed must be ${MIN_SPEED} to ${MAX_SPEED} times.`);
  const span = it.span ?? it.length * speedOf(it), { speed: old, span: kept, ...rest } = it;
  let next = { ...rest, ...(speed === 1 ? {} : { speed }) };
  next.length = Math.max(1, Math.min(Math.round(span / speed), longestFor(next)));
  if (speed !== 1 && Math.abs(next.length * speed - span) > 1e-9) next.span = span;   // remembered, so going back to the old speed gives the old length
  next = fitFades(fitDissolve(next));
  const touching = afterOf(film, it), need = endOf(next) - (touching ? endOf(it) : itemsOn(film, it.track).find((i) => i.start >= endOf(it))?.start ?? Infinity);
  const by = touching ? endOf(next) - endOf(it) : Math.max(0, need);
  return checked({ ...film, items: film.items.map((i) => (i.id === id ? next : i.track === it.track && i.start >= endOf(it) ? { ...i, start: i.start + by } : i)) });
}
// Everything that makes a sound, in seconds. A video's own sound counts too, unless its layer is muted or its volume is 0.
export function soundPlan(film) {
  const loud = new Set(film.tracks.filter((t) => !t.muted).map((t) => t.id)), f = film.fps;
  return film.items.filter((i) => (i.kind === 'video' || i.kind === 'audio') && i.volume > 0 && loud.has(i.track))
    .map((i) => {
      // under a cross-dissolve the two sounds cross too: the new one comes in while the old one goes out
      const inOver = i.dissolve && beforeOf(film, i) ? i.dissolve : 0, outOver = tailOf(film, i);
      const fadeIn = Math.min(i.length, Math.max(i.fadeIn, inOver)), fadeOut = Math.min(i.length - fadeIn, Math.max(i.fadeOut, outOver));
      return { id: i.id, asset: i.asset, name: i.name, start: i.start / f, length: i.length / f, offset: i.offset / f, fadeIn: fadeIn / f, fadeOut: fadeOut / f, volume: i.volume, ...(speedOf(i) === 1 ? {} : { speed: speedOf(i) }) };
    });
}
// The loudness line of one planned sound from `from` seconds into it: [[seconds into it, loudness], ...]. Straight lines join the points.
export function loudnessFrom(s, from = 0) {
  const at = (t) => s.volume * Math.min(1, s.fadeIn ? t / s.fadeIn : 1, s.fadeOut ? (s.length - t) / s.fadeOut : 1);
  const t0 = clamp(from, 0, s.length);
  return [t0, ...new Set([s.fadeIn, s.length - s.fadeOut, s.length].filter((t) => t > t0 + 1e-9))].map((t) => [t, clamp(at(t), 0, s.volume)]);
}
// Where a picture of w by h lands: at 100 percent it just fits inside the film, centred on x, y (percent of the film).
export function fitBox(film, it, w, h) {
  const k = Math.min(film.width / w, film.height / h) * it.scale / 100, bw = w * k, bh = h * k;
  return { x: film.width * it.x / 100 - bw / 2, y: film.height * it.y / 100 - bh / 2, width: bw, height: bh };
}
// Words broken into lines no wider than `width`; measure(text) gives a width. A single word that is too long keeps its own line.
export function wrapText(text, width, measure) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && measure(next) > width) { lines.push(line); line = word; } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

// ---- changing ----
const nextId = (film) => `item-${film.items.reduce((n, i) => Math.max(n, Number(i.id.slice(5))), 0) + 1}`;
const withItem = (film, item) => checked({ ...film, items: film.items.map((i) => (i.id === item.id ? item : i)) });
const must = (film, id) => findItem(film, id) ?? fail('That item is not in the film any more.');
const mustTrack = (film, id) => film.tracks.find((t) => t.id === id) ?? fail('That layer is not in the film any more.');
const fitDissolve = (it) => { if (!it.dissolve || it.dissolve <= it.length) return it; return { ...it, dissolve: it.length }; };
const withoutDissolve = ({ dissolve, ...it }) => it;
const fitFades = (it) => { const fadeIn = Math.min(it.fadeIn, it.length); return { ...it, fadeIn, fadeOut: Math.min(it.fadeOut, it.length - fadeIn) }; };

// The free place nearest to `start` on a layer for something `length` frames long.
export function freePlace(film, trackId, start, length, ignoreId = null) {
  const row = itemsOn(film, trackId).filter((i) => i.id !== ignoreId);
  const free = (s) => s >= 0 && row.every((i) => s + length <= i.start || s >= endOf(i));
  const want = Math.max(0, Math.round(start));
  return [want, 0, ...row.flatMap((i) => [endOf(i), i.start - length])].filter(free).sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || a - b)[0];
}
// what: { kind, asset?, name?, seconds? (length of the file), text? }. `start` null = after the last item of that layer. Returns { film, id }.
export function addItem(film, trackId, what, start = null) {
  const track = mustTrack(film, trackId);
  if (track.kind !== trackKindFor(what.kind)) fail(track.kind === 'sound' ? 'Only sounds can go on a sound layer.' : 'Sounds go on a sound layer.');
  const timed = what.kind === 'video' || what.kind === 'audio';
  const length = timed ? framesOf(film, what.seconds) : Math.round(STILL_SECONDS * film.fps);
  const at = start === null ? itemsOn(film, trackId).reduce((n, i) => Math.max(n, endOf(i)), 0) : freePlace(film, trackId, start, length);
  const id = nextId(film);
  const item = {
    id, track: trackId, kind: what.kind, name: String(what.name ?? (what.kind === 'title' ? 'Title' : 'Clip')).slice(0, MAX_NAME), start: at, length, offset: 0, fadeIn: 0, fadeOut: 0,
    ...(what.kind === 'title' ? { text: what.text ?? 'Your title', size: 9, color: '#ffffff', font: 'Inter', backing: false } : { asset: what.asset }),
    ...(timed ? { sourceLength: length, volume: 1 } : {}),
    ...(what.kind !== 'audio' ? { x: 50, y: 50 } : {}), ...(what.kind === 'video' || what.kind === 'image' ? { scale: 100 } : {}),
  };
  return { film: checked({ ...film, items: [...film.items, item] }), id };
}
// Moves to the nearest free place, on its own layer or another of the same kind.
export function moveItem(film, id, start, trackId = null) {
  const it = must(film, id), track = trackId ?? it.track;
  if (mustTrack(film, track).kind !== trackKindFor(it.kind)) fail(it.kind === 'audio' ? 'Sounds go on a sound layer.' : 'Pictures and titles go on a picture layer.');
  return withItem(film, { ...it, track, start: freePlace(film, track, start, it.length, id) });
}
// Pulls one end ('start' or 'end') to `frame`, as far as the file and the neighbours allow. The rest of the item stays where it is in time.
export function trimItem(film, id, side, frame) {
  const it = must(film, id), row = itemsOn(film, it.track), n = row.findIndex((i) => i.id === id), timed = it.sourceLength !== undefined, f = Math.round(frame), s = speedOf(it);
  const { span, ...plain } = it;   // a trim chooses a new part of the file
  if (side === 'start') {
    const low = Math.max(n > 0 ? endOf(row[n - 1]) : 0, timed ? it.start - Math.floor(it.offset / s + 1e-6) : 0), start = clamp(f, low, endOf(it) - 1), by = start - it.start;
    return withItem(film, fitFades(fitDissolve({ ...plain, start, length: it.length - by, offset: timed ? Math.max(0, Math.floor(it.offset + by * s + 1e-6)) : 0 })));
  }
  const high = Math.min(row[n + 1]?.start ?? maxFrames(film), timed ? it.start + longestFor(it) : Infinity);
  return withItem(film, fitFades(fitDissolve({ ...plain, length: clamp(f, it.start + 1, high) - it.start })));
}
// Cuts an item in two at `frame`. Returns { film, id } with the id of the second part.
export function splitItem(film, id, frame) {
  const it = must(film, id), k = Math.round(frame) - it.start;
  if (k < 1 || k >= it.length) fail('Move the red line onto the item you want to split.');
  const newId = nextId(film), timed = it.sourceLength !== undefined, { span, ...plain } = it;
  const left = fitFades(fitDissolve({ ...plain, length: k, fadeOut: 0 })), right = fitFades(withoutDissolve({ ...plain, id: newId, start: it.start + k, length: it.length - k, offset: timed ? Math.floor(it.offset + k * speedOf(it) + 1e-6) : 0, fadeIn: 0 }));
  return { film: checked({ ...film, items: [...film.items.map((i) => (i.id === id ? left : i)), right] }), id: newId };
}
// closeGap: everything after it on the same layer moves left by its length.
export function deleteItem(film, id, closeGap = false) {
  const it = must(film, id);
  return checked({ ...film, items: film.items.filter((i) => i.id !== id).map((i) => (closeGap && i.track === it.track && i.start >= endOf(it) ? { ...i, start: i.start - it.length } : i)) });
}
export function duplicateItem(film, id) {
  const it = must(film, id), copy = { ...withoutDissolve(it), id: nextId(film), start: freePlace(film, it.track, endOf(it), it.length) };
  return { film: checked({ ...film, items: [...film.items, copy] }), id: copy.id };
}
const EDITABLE = ['name', 'volume', 'fadeIn', 'fadeOut', 'text', 'size', 'color', 'font', 'backing', 'x', 'y', 'scale'];
export function setItem(film, id, patch) {
  const it = must(film, id);
  for (const k of Object.keys(patch)) if (!EDITABLE.includes(k) || !(k in it)) fail(`"${k}" cannot be changed on this item.`);
  const next = { ...it, ...patch };
  if ('fadeIn' in patch) next.fadeIn = clamp(Math.round(next.fadeIn), 0, it.length - it.fadeOut);   // the fade being changed gives way to the other one
  if ('fadeOut' in patch) next.fadeOut = clamp(Math.round(next.fadeOut), 0, it.length - next.fadeIn);
  return withItem(film, next);
}
export function addTrack(film, kind) {
  const n = film.tracks.reduce((m, t) => Math.max(m, Number(/^layer-(\d+)$/.exec(t.id)?.[1] ?? 0)), 0) + 1;
  const track = { id: `layer-${n}`, kind, name: `${kind === 'sound' ? 'Sound' : 'Picture'} layer ${n}`, muted: false, hidden: false };
  return { film: checked({ ...film, tracks: kind === 'sound' ? [...film.tracks, track] : [track, ...film.tracks] }), id: track.id };
}
export function removeTrack(film, id) {
  const t = mustTrack(film, id);
  if (film.items.some((i) => i.track === id)) fail(`"${t.name}" is not empty. Move or delete what is on it first.`);
  if (!t.guide && film.tracks.filter((x) => x.kind === t.kind && !x.guide).length < 2) fail('A film keeps at least one picture layer and one sound layer.');
  return checked({ ...film, tracks: film.tracks.filter((x) => x.id !== id) });
}
export function setTrack(film, id, patch) {
  mustTrack(film, id);
  for (const k of Object.keys(patch)) if (!['muted', 'hidden'].includes(k)) fail(`"${k}" cannot be changed on a layer.`);
  return checked({ ...film, tracks: film.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
}
export const setSize = (film, sizeId) => { const s = SIZES.find((x) => x.id === sizeId) ?? fail('Choose one of the listed picture sizes.'); return checked({ ...film, width: s.width, height: s.height }); };
export const sizeOf = (film) => SIZES.find((s) => s.width === film.width && s.height === film.height)?.id ?? '';

// ---- undo ----
export const MAX_UNDO = 100;
export const createHistory = (film) => ({ past: [], now: film, future: [] });
export const commit = (h, film) => (film === h.now ? h : { past: [...h.past, h.now].slice(-MAX_UNDO), now: film, future: [] });
export const undo = (h) => (h.past.length ? { past: h.past.slice(0, -1), now: h.past.at(-1), future: [h.now, ...h.future] } : h);
export const redo = (h) => (h.future.length ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1) } : h);
