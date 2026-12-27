// Scene Builder package P3 (multicam): side by side camera views, keys 1 to 9, the cut track and the automatic cut. Pure: no DOM, no three.js, no network.
// The cut track ("which camera is showing at each moment") IS the shoot layer's cut list: it adds no world field, and every change is one
// set_cut_list operation (one apply = one Undo step). The recorder, the depth pass, the camera-path file and the edit export already read that list.
import { rigPose } from './camrig.mjs';
import { buildCastPlan, poseAt, cameraList, previewDuration } from './editor/shoot-panel.mjs';
import { estimateSpeechSeconds } from './soundplan.mjs';
import { actionRows } from './actions.mjs';
import { bodiesAt, hidersOf, hiddenBehind } from './shotcheck.mjs';

export const MAX_VIEWS = 9;
export const MIN_HOLD = 2;        // seconds: the automatic cut never holds a camera for less
export const MIN_ANGLE = 30;      // degrees: the automatic cut never cuts between two cameras closer together than this, seen from the subject
const EPS = 1e-6;

// The camera position in the list (0 based) that a key selects, or -1.
export function keyIndex(key) { return typeof key === 'string' && /^[1-9]$/.test(key) ? Number(key) - 1 : -1; }

const layerOf = (world) => world?.layers?.shoot;
export const viewCameras = (world) => cameraList(world).slice(0, MAX_VIEWS);
export const cutTrack = (world) => (Array.isArray(layerOf(world)?.cuts) ? layerOf(world).cuts : []);
export const fpsOf = (world) => layerOf(world)?.fps ?? 24;
export const durationOf = (world) => previewDuration(world);
// The cut that is showing at time t (the last one at and after the end), or null with no cut track.
export function cutIndexAt(cuts, t) {
  if (!cuts.length) return -1;
  const i = cuts.findIndex((c) => t < c.end - EPS);
  return i < 0 ? cuts.length - 1 : i;
}

// ---------- one shot per cut (Film, sound cues) ----------
// Rows [{ id, cameraId, name, start, end, slot?, dropKey? }]. With no cut track: one row per camera for the whole clip (as before).
// With a cut track: one row per cut, in time order, so a camera cut to twice never gives two overlapping ranges. For a camera that
// appears more than once: id shot-<camera>~2, ~3 ..., `slot` names that part when states are kept, and `dropKey` (<camera>#<cut index>)
// tells the edit export to leave out that one cut only.
export function shotSegments(world) {
  const layer = layerOf(world);
  if (!layer) return [];
  const cams = (layer.items ?? []).filter((i) => i && i.kind === 'camera');
  const total = Number.isFinite(layer.duration) ? layer.duration : 10;
  const byId = new Map(cams.map((c) => [c.id, c]));
  const cuts = cutTrack(world).map((c, index) => ({ ...c, index })).filter((c) => c && byId.has(c.camera) && Number.isFinite(c.start) && Number.isFinite(c.end) && c.end > c.start);
  if (!cuts.length) return cams.map((c) => ({ id: `shot-${c.id}`, cameraId: c.id, name: c.name ?? c.id, start: 0, end: total }));
  const count = new Map(), seen = new Map();
  for (const c of cuts) count.set(c.camera, (count.get(c.camera) ?? 0) + 1);
  return cuts.map((c) => {
    const part = (seen.get(c.camera) ?? 0) + 1; seen.set(c.camera, part);
    const many = count.get(c.camera) > 1, name = byId.get(c.camera).name ?? c.camera;
    return { id: `shot-${c.camera}${part > 1 ? `~${part}` : ''}`, cameraId: c.camera, name: many ? `${name} (part ${part})` : name, start: c.start, end: c.end, ...(part > 1 ? { slot: `${c.camera}~${part}` } : {}), ...(many ? { dropKey: `${c.camera}#${c.index}` } : {}) };
  });
}

// ---------- editing the cut track ----------
// Every function returns { ok, ops, cuts, message }; ops is [set_cut_list] (one Undo step) or empty.
const no = (message) => ({ ok: false, ops: [], cuts: null, message });
function done(world, cuts, message) {
  const merged = [];
  for (const c of cuts) {
    if (!(c.end > c.start)) continue;
    const last = merged[merged.length - 1];
    if (last && last.camera === c.camera) last.end = c.end; else merged.push({ camera: c.camera, start: c.start, end: c.end });
  }
  const old = cutTrack(world);
  if (old.length === merged.length && old.every((c, i) => c.camera === merged[i].camera && c.start === merged[i].start && c.end === merged[i].end)) return { ok: true, ops: [], cuts: merged, message: 'Nothing changed.' };
  return { ok: true, ops: [{ op: 'set_cut_list', cuts: merged, duration: durationOf(world) }], cuts: merged, message };
}
const nameOf = (world, id) => cameraList(world).find((c) => c.id === id)?.name ?? id;
function usable(world, id) {
  const cam = cameraList(world).find((c) => c.id === id);
  if (!cam) return `There is no camera "${id}".`;
  return cam.keyframes.length ? null : `${cam.name ?? id} has no keyframe yet, so it cannot be cut to.`;
}
// Whole-frame time of t inside the clip (never the very end: a cut there would show nothing).
export function snapTime(world, t) {
  const fps = fpsOf(world), last = Math.max(0, Math.round(durationOf(world) * fps) - 1);
  return Math.min(last, Math.max(0, Math.round((Number.isFinite(t) ? t : 0) * fps))) / fps;
}
const at = (n) => `${Math.round(n * 100) / 100} s`;

// Show `cameraId` from time t until the next cut. With no cut track yet, the widest camera holds the time before t.
export function cutAt(world, cameraId, t) {
  const bad = usable(world, cameraId); if (bad) return no(bad);
  const time = snapTime(world, t), d = durationOf(world);
  const track = cutTrack(world);
  const base = track.length ? track.map((c) => ({ ...c })) : [{ camera: time > 0 ? widestCamera(world) : cameraId, start: 0, end: d }];
  const i = cutIndexAt(base, time), seg = base[i];
  if (seg.camera === cameraId && track.length) return { ok: true, ops: [], cuts: base, message: `${nameOf(world, cameraId)} is already showing at ${at(time)}.` };
  const parts = [{ camera: seg.camera, start: seg.start, end: time }, { camera: cameraId, start: Math.max(seg.start, time), end: seg.end }];
  return done(world, [...base.slice(0, i), ...parts, ...base.slice(i + 1)], `Cut to ${nameOf(world, cameraId)} at ${at(time)}.`);
}
export function setCutCamera(world, index, cameraId) {
  const track = cutTrack(world);
  if (!track[index]) return no('There is no such cut.');
  const bad = usable(world, cameraId); if (bad) return no(bad);
  return done(world, track.map((c, i) => (i === index ? { ...c, camera: cameraId } : c)), `That cut now shows ${nameOf(world, cameraId)}.`);
}
// Moves the moment cut `index` begins; the cut before it grows or shrinks to match. Each keeps at least one frame.
export function moveCutStart(world, index, t) {
  const track = cutTrack(world);
  if (!(index > 0) || !track[index]) return no('The first cut always starts at 0.');
  if (!Number.isFinite(t)) return no('Enter a time in seconds.');
  const fps = fpsOf(world);
  const lo = (Math.round(track[index - 1].start * fps) + 1) / fps, hi = (Math.round(track[index].end * fps) - 1) / fps;
  const time = Math.min(hi, Math.max(lo, Math.round(t * fps) / fps));
  return done(world, track.map((c, i) => (i === index - 1 ? { ...c, end: time } : i === index ? { ...c, start: time } : c)), `That cut now starts at ${at(time)}.`);
}
// Removes one cut; the one before it (or, for the first, the one after it) takes its time.
export function removeCut(world, index) {
  const track = cutTrack(world);
  if (!track[index]) return no('There is no such cut.');
  if (track.length === 1) return no('This is the only cut. Cut to another camera instead.');
  const cuts = track.map((c) => ({ ...c }));
  if (index > 0) cuts[index - 1].end = cuts[index].end; else cuts[1].start = cuts[0].start;
  cuts.splice(index, 1);
  return done(world, cuts, 'Cut removed.');
}

// ---------- what each camera sees ----------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(...a);
const unit = (a) => { const l = len(a) || 1; return a.map((v) => v / l); };
const rad = Math.PI / 180;

const HEAD = { person: 1.5, crowd: 1.5, vehicle: 0.9 }, TALL = { person: 1.7, crowd: 1.7, vehicle: 1.6 };
// Cast members in the picture: [{ id, point, size (share of the frame height), off (0 = centre of frame) }].
function inPicture(camera, state, plan, t) {
  const f = unit(sub(state.target, state.position));
  let r = cross(f, [0, 1, 0]); r = len(r) < 1e-4 ? [1, 0, 0] : unit(r);
  const u = cross(r, f);
  const tv = Math.tan((state.vfov * rad) / 2), th = Math.tan((state.hfov * rad) / 2);
  const out = [];
  for (const e of plan) {
    const p = poseAt(e, t).position, point = [p[0], p[1] + (HEAD[e.kind] ?? 0.85 * e.height) * e.scale, p[2]], d = sub(point, state.position), z = dot(d, f);
    if (z <= camera.near) continue;
    const x = dot(d, r) / z / th, y = dot(d, u) / z / tv;
    if (Math.abs(x) > 1 || Math.abs(y) > 1) continue;
    out.push({ id: e.id, point, size: Math.min(1, ((TALL[e.kind] ?? e.height) * e.scale) / (2 * z * tv)), off: Math.hypot(x, y) });
  }
  return out;
}
// Who speaks at time t: cast ids, from the spoken lines of the Sound panel (length estimated from the words).
function speakersAt(world, t) {
  return new Set((world?.layers?.events?.items ?? []).filter((i) => i && i.kind === 'sound_dialogue' && Number.isFinite(i.t) && t >= i.t - EPS && t < i.t + estimateSpeechSeconds(i.text)).map((i) => i.cast));
}
const movingAt = (plan, t) => new Set(plan.filter((e) => len(sub(poseAt(e, t + 0.25).position, poseAt(e, t).position)) > 0.02).map((e) => e.id));

// Who is in the middle of a written action at time t (the People rows).
const actingAt = (world, t) => new Set(world?.layers?.events ? actionRows(world).filter((a) => t >= a.start - EPS && t < a.end - EPS).map((a) => a.cast) : []);

// What camera `camera` offers at time t. Its subject is the person it follows, else whoever is nearest the middle of its picture.
// score: 4 subject speaks, 3 a speaker is in the picture, 2 subject moves or does a written action, 1 someone else in the picture does, 0 nothing happens.
export function lookAt(world, plan, camera, t) {
  const state = rigPose(camera, world, t), seen = inPicture(camera, state, plan, t);
  const subject = seen.find((s) => s.id === camera.rig?.follow) ?? [...seen].sort((a, b) => a.off - b.off || b.size - a.size)[0] ?? null;
  const talk = speakersAt(world, t), move = movingAt(plan, t), act = actingAt(world, t), busy = (id) => move.has(id) || act.has(id);
  const speaker = seen.find((s) => talk.has(s.id)), mover = seen.find((s) => busy(s.id));
  const doing = (id) => (move.has(id) ? 'moving' : 'busy');
  let score = 0, who = subject, why = 'nothing is happening';
  if (subject && talk.has(subject.id)) { score = 4; why = 'speaking'; }
  else if (speaker) { score = 3; who = speaker; why = 'speaking'; }
  else if (subject && busy(subject.id)) { score = 2; why = doing(subject.id); }
  else if (mover) { score = 1; who = mover; why = doing(mover.id); }
  return { camera: camera.id, state, seen, subject, score, size: who?.size ?? 0, who: who?.id ?? null, why };
}
// The angle in degrees between two camera positions, seen from a point.
export function angleBetween(point, a, b) {
  const va = sub(a, point), vb = sub(b, point), l = len(va) * len(vb);
  return l > 0 ? Math.acos(Math.min(1, Math.max(-1, dot(va, vb) / l))) / rad : 0;
}
// How many people, animals and vehicles the camera really shows at time 0: a crowd is counted person by person, and whoever is behind a
// building or rock is not counted.
function shownCount(state, camera, plan, hiders) {
  let n = 0;
  for (const e of plan) for (const at of bodiesAt(e, 0)) {
    const one = { ...e, kind: e.kind === 'crowd' ? 'person' : e.kind, scale: e.scale ?? 1, route: null, position: at };
    for (const seen of inPicture(camera, state, [one], 0)) if (!hiddenBehind(hiders, state.position, seen.point)) n++;
  }
  return n;
}
// The camera that shows the most at time 0: most people in the picture, then the widest stretch of ground at its target.
export function widestCamera(world, plan = buildCastPlan(world)) {
  const hiders = hidersOf(world);
  const rows = viewCameras(world).filter((c) => c.keyframes.length).map((c) => {
    const s = rigPose(c, world, 0);
    return { id: c.id, people: shownCount(s, c, plan, hiders), width: 2 * len(sub(s.target, s.position)) * Math.tan((s.hfov * rad) / 2) };
  });
  return rows.sort((a, b) => b.people - a.people || b.width - a.width)[0]?.id ?? null;
}

// ---------- the automatic cut ----------
// Rules, in order: start on the widest camera; every quarter second look at each camera; cut to the one whose subject is speaking
// (or else moving, or doing a written action) when that is better than what is showing now; hold every camera at least MIN_HOLD seconds (the last one too);
// never cut between two cameras less than MIN_ANGLE degrees apart as seen from the new subject. Ties go to the bigger subject.
// Returns [{ camera, start, end, why }]; empty when no camera has a keyframe.
export function autoCutPlan(world) {
  const plan = buildCastPlan(world), cams = viewCameras(world).filter((c) => c.keyframes.length);
  if (!cams.length) return [];
  const fps = fpsOf(world), d = durationOf(world), frames = Math.round(d * fps), step = Math.max(1, Math.round(fps / 4)), hold = Math.ceil(MIN_HOLD * fps - EPS);
  const first = widestCamera(world, plan);
  const out = [{ camera: first, start: 0, end: d, why: 'starts wide' }];
  let current = cams.find((c) => c.id === first), since = 0;
  for (let f = step; f + hold <= frames; f += step) {
    if (f - since < hold) continue;
    const t = f / fps, now = lookAt(world, plan, current, t);
    const best = cams.filter((c) => c !== current).map((c) => lookAt(world, plan, c, t))
      .filter((v) => v.score > now.score && angleBetween(v.subject?.point ?? v.state.target, now.state.position, v.state.position) >= MIN_ANGLE)
      .sort((a, b) => b.score - a.score || b.size - a.size)[0];
    if (!best) continue;
    out[out.length - 1].end = t;
    const who = plan.find((e) => e.id === best.who);
    out.push({ camera: best.camera, start: t, end: d, why: `${who?.name ?? 'someone'} is ${best.why}` });
    current = cams.find((c) => c.id === best.camera); since = f;
  }
  return out;
}
// Proposed cut list [{ camera, start, end }] for the world; empty means nothing to cut.
export function autoCut(world) { return autoCutPlan(world).map(({ camera, start, end }) => ({ camera, start, end })); }
export function autoCutOps(world) {
  const plan = autoCutPlan(world);
  if (!plan.length) return { ...no('Add a camera first: there is nothing to cut between.'), plan };
  return { ...done(world, plan, `Auto cut: ${plan.length} cut${plan.length === 1 ? '' : 's'}.${plan.length === 1 ? ' Nobody speaks or moves in a way another camera shows better, so one camera holds.' : ''} Undo brings the old cut track back.`), plan };
}
