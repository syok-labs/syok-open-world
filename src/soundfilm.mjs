// Puts made sounds on the Film Editor's sound layers at their exact times, as ONE new film (so one Undo). Pure: no DOM, no storage, no network.
// Each item carries `made`, a short key of what it was made from, so making it again replaces it instead of piling up a second copy.
// Two sounds that overlap never move in time: the second goes on a further layer.
import { addItem, validateFilm, framesOf, endOf, itemsOn, FilmError, MAX_TRACKS } from './timeline.mjs';

export const LAYER_NAMES = Object.freeze({ voice: 'Voice', music: 'Music', effects: 'Sound effects' });

const isFree = (film, trackId, start, length) => itemsOn(film, trackId).every((i) => start + length <= i.start || start >= endOf(i));

// base: 'voice' | 'music' | 'effects'. sounds: [{ made, asset, name, seconds, at (film seconds), volume?, fadeIn?, fadeOut? (seconds) }].
// Returns { film, placed: [{ made, id, track, start (frames) }] }. Throws a FilmError (nothing changed) when it cannot all be placed.
export function placeSounds(film, base, sounds) {
  if (!Object.hasOwn(LAYER_NAMES, base)) throw new FilmError('Unknown sound layer.');
  const keys = new Set(sounds.map((s) => s.made));
  let next = { ...film, items: film.items.filter((i) => !keys.has(i.made)) };
  if (!next.tracks.some((t) => t.id === base)) next = { ...next, tracks: [...next.tracks, { id: base, kind: 'sound', name: LAYER_NAMES[base], muted: false, hidden: false }] };
  const placed = [];
  for (const s of [...sounds].sort((a, b) => a.at - b.at)) {
    const start = Math.max(0, Math.round(s.at * next.fps)), length = framesOf(next, s.seconds);
    const mine = () => next.tracks.filter((t) => t.id === base || t.id.startsWith(`${base}-`));
    let track = mine().find((t) => isFree(next, t.id, start, length));
    if (!track) {
      if (next.tracks.length >= MAX_TRACKS) throw new FilmError(`The film already has ${MAX_TRACKS} layers, so there is no room for "${s.name}".`);
      let n = 2; while (next.tracks.some((t) => t.id === `${base}-${n}`)) n++;
      track = { id: `${base}-${n}`, kind: 'sound', name: `${LAYER_NAMES[base]} ${n}`, muted: false, hidden: false };
      next = { ...next, tracks: [...next.tracks, track] };
    }
    const added = addItem(next, track.id, { kind: 'audio', asset: s.asset, name: s.name, seconds: s.seconds }, start);
    const fadeIn = Math.min(Math.round((s.fadeIn ?? 0) * next.fps), length), fadeOut = Math.min(Math.round((s.fadeOut ?? 0) * next.fps), length - fadeIn);
    next = { ...added.film, items: added.film.items.map((i) => (i.id === added.id ? { ...i, made: s.made, volume: s.volume ?? 1, fadeIn, fadeOut } : i)) };
    placed.push({ made: s.made, id: added.id, track: track.id, start: added.film.items.find((i) => i.id === added.id).start });
  }
  const problem = validateFilm(next); if (problem) throw new FilmError(problem);
  return { film: next, placed };
}
