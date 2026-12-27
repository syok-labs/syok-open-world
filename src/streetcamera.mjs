// "Walk the camera down a street": one camera, with keyframes along a street of the loaded area, added as a camera and a cut in one step.
// Pure: no DOM, no network. The street's pieces come from the map tiles already downloaded (streetsearch.mjs collects them); streetroute.mjs
// joins them; the camera is a plain camera of shoot.mjs, and it is tested with the same checks as every other shot (shotchecks.mjs).
import { joinPieces, lineLength } from './streetroute.mjs';
import { createCamera, validateCutList, MAX_DURATION } from './shoot.mjs';
import { placementClear, solidsOf, runShotChecks, LIMITS } from './shotchecks.mjs';
import { pointInBuilding } from './shotcheck.mjs';
import { applyOperations } from './ops.mjs';
import { groundAt } from './dig.mjs';
import { rigPose } from './camrig.mjs';
import { searchStreets, normalizeName } from './streetsearch.mjs';

export const EYE_HEIGHT = 1.6;                                        // metres above the ground
export const PACES = Object.freeze({ walk: 1.4, drive: 8 });          // metres a second: a calm walk, a slow car
export const LOOKS = Object.freeze(['ahead', 'left', 'right']);
export const DIRECTIONS = Object.freeze(['this', 'other']);
export const MIN_STREET = 5;                                          // metres
export const MIN_CLEAR = 15;                                          // metres: a shorter clear stretch of a longer street is not handed over
export const SHIFTS = Object.freeze([0, 1, -1, 2, -2, 3, -3]);        // metres to the side that are tried when the middle of the street is blocked
export const SHORT_CLIP_SECONDS = 15;                                 // the longest clip "Make it real" can send
export const LENGTHS = Object.freeze(['short', 'whole']);             // 15 seconds, or the whole street
const SPACING = Object.freeze({ walk: 4, drive: 6 });                 // metres between keyframes
const AHEAD = 10, MAX_KEYS = 400, FOCAL = 24;
const r3 = (v) => Math.round(v * 1000) / 1000;
const m = (v) => `${Math.round(v)} m`;
const refuse = (message) => ({ ok: false, message });
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

// The point `d` metres along a line; before the start and past the end it carries straight on.
function along(pts, d) {
  let i = 1, left = d;
  for (; i < pts.length - 1; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (left <= l) break; left -= l; }
  const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [a[0] + ((b[0] - a[0]) * left) / l, a[1] + ((b[1] - a[1]) * left) / l];
}
const wayAt = (pts, d, total) => {
  const a = along(pts, Math.max(0, d - 3)), b = along(pts, Math.min(total, d + 3)), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
};
export function compassWord(from, to) {
  const deg = (Math.atan2(to[0] - from[0], from[1] - to[1]) * 180) / Math.PI;   // x is east, z is south
  return COMPASS[Math.round(((deg + 360) % 360) / 45) % 8];
}

// Keyframes along the whole line at even spacing, `shift` metres to the right of it; times count from 0 at the chosen speed.
function keysAlong(world, pts, { pace, look, shift }) {
  const total = lineLength(pts), n = Math.min(MAX_KEYS, Math.max(1, Math.ceil(total / SPACING[pace]))), at = (x, z) => groundAt(world, x, z);
  const keys = [];
  let walked = 0, last = null;
  for (let i = 0; i <= n; i++) {
    const d = (total * i) / n, p = along(pts, d), [dx, dz] = wayAt(pts, d, total), rx = -dz, rz = dx;
    const x = p[0] + rx * shift, z = p[1] + rz * shift, y = at(x, z) + EYE_HEIGHT;
    let target;
    if (look === 'ahead') {
      const a = along(pts, d + AHEAD), tx = a[0] + rx * shift, tz = a[1] + rz * shift;
      target = [tx, at(tx, tz) + EYE_HEIGHT, tz];
    } else {
      const s = look === 'right' ? AHEAD : -AHEAD;
      target = [x + rx * s, y, z + rz * s];
    }
    if (last) walked += Math.hypot(x - last[0], z - last[1]);
    last = [x, z];
    const t = r3(walked / PACES[pace]);
    if (keys.length && !(t > keys[keys.length - 1].t)) continue;
    keys.push({ t, position: [r3(x), r3(y), r3(z)], target: target.map(r3), focalLength: FOCAL, at: walked });
  }
  return keys;
}

// For every step between two keyframes: can the camera go there? (The same test the Starter shoot uses, on the solid things near that step.)
function clearSteps(world, keys, solids) {
  const cam = createCamera({ id: 'street-test', focalLength: FOCAL, keyframes: keys });
  return keys.slice(1).map((b, i) => {
    const a = keys[i], x0 = Math.min(a.position[0], b.position[0]) - 1, x1 = Math.max(a.position[0], b.position[0]) + 1;
    const z0 = Math.min(a.position[2], b.position[2]) - 1, z1 = Math.max(a.position[2], b.position[2]) + 1;
    const near = solids.filter((s) => s.x1 >= x0 && s.x0 <= x1 && s.z1 >= z0 && s.z0 <= z1).map((s) => s.solid);
    return placementClear(world, cam, a.t, b.t, { solids: near, fps: 24 });
  });
}
function longestStretch(keys, clear) {
  let best = { from: 0, to: 0, length: 0 }, from = 0;
  clear.forEach((ok, i) => {
    if (!ok) { from = i + 1; return; }
    const length = keys[i + 1].at - keys[from].at;
    if (length > best.length) best = { from, to: i + 1, length };
  });
  return best;
}
const boxed = (solid) => { const xs = solid.ring.map((p) => p[0]), zs = solid.ring.map((p) => p[1]); return { solid, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }; };

// street: { name, pieces }. Returns { ok: false, message } (and nothing to change), or
// { ok: true, ops, cameraId, start, end, metres, parts, shift, message }: apply ops with store.apply for ONE Undo step.
// A walk of at most `seconds`: the keyframes up to there, and one more exactly at that moment.
function firstSeconds(keys, seconds) {
  const end = keys[0].t + seconds, i = keys.findIndex((k) => k.t > end + 1e-9);
  if (i < 1) return keys;
  const a = keys[i - 1], b = keys[i], u = (end - a.t) / (b.t - a.t), mix = (p, q) => p.map((v, n) => r3(v + (q[n] - v) * u));
  const last = { t: r3(end), position: mix(a.position, b.position), target: mix(a.target, b.target), focalLength: FOCAL, at: a.at + (b.at - a.at) * u };
  return last.t > a.t ? [...keys.slice(0, i), last] : keys.slice(0, i);
}

export function streetCamera(world, street, { direction = 'this', pace = 'walk', look = 'ahead', length = 'whole' } = {}) {
  if (!DIRECTIONS.includes(direction) || !Object.hasOwn(PACES, pace) || !LOOKS.includes(look) || !LENGTHS.includes(length)) return refuse('Choose a direction, a pace and a way to look. Nothing was changed.');
  const name = typeof street?.name === 'string' ? street.name : 'That street';
  const runs = joinPieces(street?.pieces);
  if (!runs.length) return refuse(`${name} has no line to follow in the loaded map (it may only be a tunnel). Nothing was changed.`);
  const run = runs[0];
  if (run.length < MIN_STREET) return refuse(`${name} is only ${m(run.length)} long here, too short to move a camera along. Nothing was changed.`);
  const points = direction === 'other' ? [...run.points].reverse() : run.points;

  const layer = world?.layers?.shoot;
  if (!layer) return refuse('This world has no place for cameras. Nothing was changed.');
  const cuts = layer.cuts ?? [], cameras = layer.items.filter((i) => i.kind === 'camera');
  const duration = layer.duration ?? (cuts.length ? cuts[cuts.length - 1].end : 0);
  if (cuts.length && validateCutList(cuts, cameras, duration)) return refuse('The cut list of this world does not add up, so a cut cannot be added. Fix it under Cut list first. Nothing was changed.');
  const start = cuts.length ? duration : 0, room = MAX_DURATION - start;
  if (room < LIMITS.minShotSeconds) return refuse(`The clip is already ${Math.round(start)} s long and the most it can be is ${MAX_DURATION} s. Make a cut shorter first. Nothing was changed.`);

  const solids = solidsOf(world).map(boxed);
  let chosen = null, blocked = null;
  for (const shift of SHIFTS) {
    const keys = keysAlong(world, points, { pace, look, shift }), clear = clearSteps(world, keys, solids);
    if (clear.every(Boolean)) { chosen = { shift, keys, whole: true }; break; }
    blocked ??= { keys, at: clear.indexOf(false) };
    const best = longestStretch(keys, clear);
    if (!chosen || best.length > chosen.length) chosen = { shift, keys: keys.slice(best.from, best.to + 1), length: best.length };
  }
  if (!chosen.whole && chosen.length < Math.min(MIN_CLEAR, run.length)) {
    const p = blocked.keys[blocked.at + 1].position, hit = solids.find((s) => pointInBuilding(p, s.solid));
    return refuse(`A camera cannot get along ${name}: ${hit ? `"${hit.solid.name}"` : 'something solid'} is in the way, also up to 3 m to either side. Move or remove it, or pick another street. Nothing was changed.`);
  }

  const wanted = length === 'short' ? firstSeconds(chosen.keys, SHORT_CLIP_SECONDS) : chosen.keys;
  const first = wanted[0], inTime = wanted.filter((k) => k.t - first.t <= room + 1e-9);
  if (inTime.length < 2 || inTime[inTime.length - 1].t - first.t < LIMITS.minShotSeconds) return refuse(`There is too little room left in the clip (${r3(room)} s) for a walk. Make a cut shorter first. Nothing was changed.`);
  const keyframes = inTime.map(({ t, position, target, focalLength }) => ({ t: r3(start + t - first.t), position, target, focalLength }));
  const end = keyframes[keyframes.length - 1].t, metres = inTime[inTime.length - 1].at - first.at;

  const ids = new Set(layer.items.map((i) => i.id));
  let n = 1; while (ids.has(`cam-street-${n}`)) n++;
  const cameraId = `cam-street-${n}`;
  const ops = [{ op: 'add_camera', id: cameraId, name: `Street: ${name}`, focalLength: FOCAL, interpolation: 'linear', keyframes },
    { op: 'set_cut_list', cuts: [...cuts.map((c) => ({ camera: c.camera, start: c.start, end: c.end })), { camera: cameraId, start, end }], duration: end, fps: layer.fps ?? 24 }];
  let after;
  try { after = applyOperations(world, ops); } catch (e) { return refuse(`The camera could not be added: ${e.message.replace(/^operation \d+: /, '')}. Nothing was changed.`); }
  const failed = runShotChecks({ world: after, shot: { cameraId, start, end, seconds: end - start } }).filter((c) => !c.ok);
  if (failed.some((c) => c.rule === 'camera_inside_solid' || c.rule === 'path_through_geometry')) return refuse(`A clear path along ${name} could not be made: ${failed[0].message} Nothing was changed.`);

  const way = compassWord(keyframes[0].position.filter((_, i) => i !== 1), keyframes[keyframes.length - 1].position.filter((_, i) => i !== 1));
  const notes = [`Made the camera "Street: ${name}": ${pace === 'walk' ? 'a walk' : 'a drive'} of ${m(metres)} towards the ${way}, ${Math.round(end - start)} s.`];
  if (runs.length > 1) notes.push(`${name} is in ${runs.length} separate parts here, so the longest one (${m(run.length)}) is used.`);
  if (!chosen.whole) notes.push(`Only ${m(chosen.length)} of its ${m(run.length)} can be passed without going through something, so the camera covers that stretch.`);
  if (wanted.length && wanted[wanted.length - 1].at < chosen.keys[chosen.keys.length - 1].at - 1e-6) notes.push(`It stops after ${SHORT_CLIP_SECONDS} s, ready for "Make it real"; choose "Whole street" to go all the way.`);
  if (inTime.length < wanted.length) notes.push(`The clip can hold ${MAX_DURATION} s in all, so only the first ${m(metres)} are used.`);
  if (chosen.shift) notes.push(`It keeps ${Math.abs(chosen.shift)} m to the ${chosen.shift > 0 ? 'right' : 'left'} of the middle to stay clear.`);
  for (const c of failed) notes.push(c.message);
  if (end - start > SHORT_CLIP_SECONDS + 1e-6) notes.push(`"Make it real" sends up to ${SHORT_CLIP_SECONDS} s at a time: press "Cut into 15 s shots" under Film shots before sending it.`);
  notes.push('Undo takes it back.');
  return { ok: true, ops, cameraId, start, end, metres, parts: runs.length, shift: chosen.shift, message: notes.join(' ') };
}

// Where the view is while the new camera is previewed: exactly what a recording of that camera would see.
export function previewPose(world, cameraId, t) {
  const cam = world?.layers?.shoot?.items?.find((i) => i.kind === 'camera' && i.id === cameraId);
  return cam ? rigPose(cam, world, t) : null;
}

// ---- the typed sentence ----
const SENTENCE = /^(?:please |can you |could you )?(?:(walk|drive|move|send|take|fly|run) (?:the |a )?camera|(?:make|add) (?:a )?camera (walk|drive|go)) (?:down|along|up|through) (.+)$/i;
const GENERIC = /^(?:a|the|this|that|my)? ?(?:street|road)$/i;
// "walk the camera down Jalan Pudu [the other way] [looking left]" -> { street, pace, direction, look }, or null (every other sentence).
export function parseStreetSentence(sentence) {
  if (typeof sentence !== 'string' || sentence.length > 200) return null;
  const hit = SENTENCE.exec(sentence.replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, ''));
  if (!hit) return null;
  let rest = hit[3], direction = 'this', look = 'ahead', pace = /drive/i.test(hit[1] ?? hit[2]) ? 'drive' : 'walk', whole = false;
  for (let before = ''; before !== rest;) {
    before = rest;
    rest = rest.replace(/,? (?:going |the )?other way(?: round)?$/i, () => { direction = 'other'; return ''; })
      .replace(/,? (?:and )?(?:looking|facing)(?: to the| on the)? (left|right|ahead|forward)(?: side)?$/i, (_, w) => { look = /left|right/i.test(w) ? w.toLowerCase() : 'ahead'; return ''; })
      .replace(/,? (?:for |along )?(?:the )?whole (?:street|road|way|length)(?: of it)?$/i, () => { whole = true; return ''; })
      .replace(/,? (?:at )?(?:a )?(walking|driving) (?:pace|speed)$/i, (_, w) => { pace = /driv/i.test(w) ? 'drive' : 'walk'; return ''; });
  }
  rest = rest.trim();
  return rest && !GENERIC.test(rest) ? { street: rest, pace, direction, look, ...(whole ? { length: 'whole' } : {}) } : null;
}
// The street a typed name means: an exact name, else the only one that contains it. Also allows a leading "the".
export function findStreet(streets, text) {
  for (const t of [text, String(text).replace(/^the /i, '')]) {
    const hits = searchStreets(streets, t);
    if (hits.length && (hits[0].rank === 0 || hits.length === 1 || normalizeName(hits[0].name) === normalizeName(t))) return { street: hits[0] };
    if (hits.length) return { choices: hits.slice(0, 3).map((h) => h.name) };
  }
  return {};
}

// The words controller with the street sentence in front of it. walk(parsed) does it and answers { ok, message }.
export function withStreetWalk(ctl, { walk }) {
  const listeners = new Set();
  let own = null;
  const parsed = (s) => parseStreetSentence(s);
  return {
    voiceSupported: ctl.voiceSupported,
    state: () => own ?? ctl.state(),
    subscribe(f) { listeners.add(f); const off = ctl.subscribe((st) => { own = null; f(st); }); return () => { listeners.delete(f); off(); }; },
    listen: () => ctl.listen(),
    handles: (s) => !!parsed(s) || !!ctl.handles?.(s),
    submit(s) {
      const p = ctl.state().phase === 'working' ? null : parsed(s);
      if (!p) return ctl.submit(s);
      const r = walk(p);
      own = { phase: r.ok ? 'done' : 'idle', message: r.message, applied: r.ok ? 1 : 0, opened: 'street-camera' };
      for (const f of listeners) f({ ...own });
      return Promise.resolve({ ok: r.ok, message: r.message });
    },
  };
}
