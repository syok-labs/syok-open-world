// Logic behind the Shoot panel (cast, routes, cameras, keyframes, cut list). Pure: no DOM, no three.js, no network.
// site/editor/shoot-panel.js draws it. Every change is returned as a list of operations for store.apply (one apply = one undo step).
//
// Where a route lives: cast.mjs and ops.mjs have no route field, so a route is stored in the world's `events` layer as plain items:
//   route~<castId>~<n>   kind "route_point", position [x, 0, z]  (waypoint n, in order, ground metres)
//   route~<castId>~speed kind "route_speed", position [metres per second, seconds to wait before setting off (0 in older worlds), 0]
// They are ordinary world items, so Save, Load, Undo and Redo handle them with no change to the world format.
// A route needs 2 or more waypoints to move the member (sampleRoute in routes.mjs); with fewer it only shows markers.
import { windOf } from '../weather.mjs';
import { generateCrowd, isCastKind, MAX_CROWD } from '../cast.mjs';
import { animalHeight } from '../kinds-animals.mjs';
import { castLooks, FIGURE_HEIGHT } from '../look.mjs';
import { travelAt, seatedAt } from '../acts.mjs';
import { seatsUsed } from '../seats.mjs';
import { faceScale, faceWithSkin } from '../face.mjs';
import { sampleRoute, checkRoute, MAX_POINTS, MAX_COORD, MAX_SPEED } from '../routes.mjs';
import { rigPose } from '../camrig.mjs';
import { validateCutList, createShoot, MAX_DURATION, MAX_FPS } from '../shoot.mjs';
import { shapedGround, standY } from '../walkgrid.mjs';
import { buildingsOf, pointInBuilding } from '../shotcheck.mjs';

export const ROUTE_POINT = 'route_point';
export const ROUTE_SPEED = 'route_speed';
export const DEFAULT_SPEED = 1.4; // a walking pace, metres per second
export const CAST_KINDS = ['person', 'vehicle', 'crowd'];
export { MAX_CROWD, MAX_SPEED, MAX_POINTS };

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r3 = (v) => Math.round(v * 1000) / 1000;
const shootLayer = (w) => w.layers.shoot;
const prefix = (id) => `route~${id}~`;

// True for world items the Shoot panel draws itself (so the editor's plain-box drawing skips them).
export const isPanelItem = (layer, item) =>
  (layer === 'cast' && isCastKind(item.kind)) || (layer === 'shoot' && item.kind === 'camera') || (layer === 'events' && (item.kind === ROUTE_POINT || item.kind === ROUTE_SPEED));

export const castList = (world) => world.layers.cast.items.filter((i) => isCastKind(i.kind));
export const cameraList = (world) => shootLayer(world).items.filter((i) => i.kind === 'camera');
export const previewDuration = (world) => shootLayer(world).duration ?? 10;

// ---- ids ----
function nextId(items, stem) {
  let n = 1;
  const used = new Set(items.map((i) => i.id));
  while (used.has(`${stem}-${n}`)) n++;
  return { id: `${stem}-${n}`, n };
}
const KIND_NAME = { person: 'Person', vehicle: 'Vehicle', crowd: 'Crowd' };

// ---- cast ----
const ELBOW = 0.6, APART = 1;   // metres kept from a wall, and from another person
// The first spot at or near `at` = [x, z] that is not in or against a building (and, for `taken` spots, not on top of anybody).
export function clearSpot(world, at, taken = []) {
  const buildings = buildingsOf(world);
  const free = (x, z) => !taken.some((p) => Math.hypot(p[0] - x, p[1] - z) < APART) &&
    ![[0, 0], [ELBOW, 0], [-ELBOW, 0], [0, ELBOW], [0, -ELBOW]].some(([dx, dz]) => buildings.some((b) => pointInBuilding([x + dx, b.y0 + 0.5, z + dz], b)));
  if (free(at[0], at[1])) return [at[0], at[1]];
  for (let r = 1; r <= 60; r++) for (let k = 0; k < 8 * r; k++) {
    const a = (k / (8 * r)) * 2 * Math.PI, x = r3(at[0] + r * Math.sin(a)), z = r3(at[1] + r * Math.cos(a));
    if (Math.abs(x) <= MAX_COORD && Math.abs(z) <= MAX_COORD && free(x, z)) return [x, z];
  }
  return [at[0], at[1]];
}
// at = [x, z] on the ground. Crowd size is a whole number 1..MAX_CROWD.
export function addCastOps(world, kind, { at = [0, 0], count = 10 } = {}) {
  if (!CAST_KINDS.includes(kind)) throw new Error(`kind must be one of ${CAST_KINDS.join(', ')}`);
  if (!Array.isArray(at) || at.length !== 2 || !at.every(isNum) || Math.abs(at[0]) > MAX_COORD || Math.abs(at[1]) > MAX_COORD) throw new Error('position must be two numbers on the ground');
  const { id, n } = nextId(world.layers.cast.items, kind);
  const spot = clearSpot(world, at);
  const op = { op: 'add_cast', id, kind, name: `${KIND_NAME[kind]} ${n}`, position: [r3(spot[0]), 0, r3(spot[1])], heading: 0, scale: 1 };
  if (kind === 'crowd') {
    if (!Number.isInteger(count) || count < 1 || count > MAX_CROWD) throw new Error(`Crowd size must be a whole number from 1 to ${MAX_CROWD}.`);
    op.count = count;
  }
  return { id, ops: [op] };
}

export function removeCastOps(world, id) {
  if (!castList(world).some((m) => m.id === id)) throw new Error(`no cast member "${id}"`);
  return [{ op: 'remove_cast', id }, ...routeItems(world, id).map((i) => ({ op: 'remove_item', layer: 'events', id: i.id }))];
}

// ---- routes ----
function routeItems(world, castId) {
  const p = prefix(castId);
  return world.layers.events.items.filter((i) => i.id.startsWith(p) && /^(\d+|speed)$/.test(i.id.slice(p.length)));
}
// { points: [[x,z],...], speed, start? (seconds, only when the member waits first) } or null when the member has no waypoint at all.
export function routeOf(world, castId) {
  const items = routeItems(world, castId);
  const pts = items.filter((i) => i.kind === ROUTE_POINT).sort((a, b) => Number(a.id.slice(prefix(castId).length)) - Number(b.id.slice(prefix(castId).length)));
  if (!pts.length) return null;
  const sp = items.find((i) => i.kind === ROUTE_SPEED);
  const start = startOf(sp);
  return { points: pts.map((i) => [i.position[0], i.position[2]]), speed: sp ? sp.position[0] : DEFAULT_SPEED, ...(start ? { start } : {}) };
}
const startOf = (speedItem) => (speedItem && isNum(speedItem.position[1]) && speedItem.position[1] > 0 ? speedItem.position[1] : 0);
export function checkSpeed(speed) {
  return isNum(speed) && speed > 0 && speed <= MAX_SPEED ? null : `Speed must be above 0 and at most ${MAX_SPEED} metres per second.`;
}
function memberOf(world, castId) {
  const m = castList(world).find((x) => x.id === castId);
  if (!m) throw new Error(`no cast member "${castId}"`);
  return m;
}
// Adds one waypoint (x, z). The first waypoint also moves the member there, so it starts on its route. Same apply = same undo step.
export function addWaypointOps(world, castId, [x, z]) {
  const m = memberOf(world, castId);
  if (![x, z].every(isNum) || Math.abs(x) > MAX_COORD || Math.abs(z) > MAX_COORD) throw new Error(`A waypoint must be two numbers within ${MAX_COORD} metres.`);
  const items = routeItems(world, castId), count = items.filter((i) => i.kind === ROUTE_POINT).length;
  if (count >= MAX_POINTS) throw new Error(`A route can have at most ${MAX_POINTS} waypoints.`);
  const idx = items.reduce((mx, i) => (i.kind === ROUTE_POINT ? Math.max(mx, Number(i.id.slice(prefix(castId).length))) : mx), -1) + 1;
  const ops = [{ op: 'add_item', layer: 'events', id: `${prefix(castId)}${idx}`, kind: ROUTE_POINT, position: [r3(x), 0, r3(z)] }];
  if (!items.some((i) => i.kind === ROUTE_SPEED)) ops.push({ op: 'add_item', layer: 'events', id: `${prefix(castId)}speed`, kind: ROUTE_SPEED, position: [DEFAULT_SPEED, 0, 0] });
  if (count === 0) ops.push({ op: 'set_cast', id: castId, position: [r3(x), m.position[1], r3(z)] });
  return ops;
}
export function removeLastWaypointOps(world, castId) {
  memberOf(world, castId);
  const pts = routeItems(world, castId).filter((i) => i.kind === ROUTE_POINT).sort((a, b) => Number(a.id.slice(prefix(castId).length)) - Number(b.id.slice(prefix(castId).length)));
  if (!pts.length) throw new Error('This route has no waypoints.');
  return [{ op: 'remove_item', layer: 'events', id: pts[pts.length - 1].id }];
}
export function clearRouteOps(world, castId) {
  memberOf(world, castId);
  const items = routeItems(world, castId);
  if (!items.length) throw new Error('This route has no waypoints.');
  return items.map((i) => ({ op: 'remove_item', layer: 'events', id: i.id }));
}
// start: seconds before the member sets off; left out, the path keeps the one it has.
export function setSpeedOps(world, castId, speed, start) {
  memberOf(world, castId);
  const e = checkSpeed(speed); if (e) throw new Error(e);
  const sp = routeItems(world, castId).find((i) => i.kind === ROUTE_SPEED);
  const at = start ?? startOf(sp);
  if (!isNum(at) || at < 0 || at > MAX_DURATION) throw new Error(`The start time must be from 0 to ${MAX_DURATION} seconds.`);
  return [sp ? { op: 'move_item', layer: 'events', id: sp.id, position: [speed, at, 0] } : { op: 'add_item', layer: 'events', id: `${prefix(castId)}speed`, kind: ROUTE_SPEED, position: [speed, at, 0] }];
}

// ---- where the cast is at time t (used by the Preview and by the recorder, so both agree) ----
const hash = (s) => { let h = 2166136261 >>> 0; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; };
// People of a crowd, as offsets from the member's position. Same member = same people (seeded by its id).
export function crowdLayout(member) {
  const half = Math.max(3, Math.sqrt(member.count) * 1.6), [px, , pz] = member.position;
  const people = generateCrowd({ count: member.count, area: { rect: { minX: px - half, maxX: px + half, minZ: pz - half, maxZ: pz + half } }, seed: hash(member.id), idPrefix: member.id, scale: member.scale });
  return people.map((p) => ({ dx: p.position[0] - px, dz: p.position[2] - pz, heading: p.heading }));
}
// The full look of a person (what the figure is drawn from), and the face when there is one. The two share one skin colour.
export function personLook(m, look) {
  if (!m.face) return { look };
  const face = faceWithSkin(m);
  return { face, look: { ...look, skin: face.skin, height: FIGURE_HEIGHT * faceScale(m) } };
}
// Panel fields -> one operation. `value` null for `clear`: back to the look the id gives.
export const setLookOps = (id, field, value) => [field === 'clear' ? { op: 'set_look', id, clear: true } : { op: 'set_look', id, [field]: value }];
// One entry per cast member with everything needed to place it at any time. Build once per world change.
const seated = (world, m) => { const seats = m.kind === 'person' ? seatsUsed(world, m.acts) : null; return seats ? { seats } : {}; };
export function buildCastPlan(world) {
  const looks = castLooks(castList(world));
  const ground = shapedGround(world);
  return castList(world).map((m) => {
    const r = routeOf(world, m.id);
    const route = r && !checkRoute(r.points) && !checkSpeed(r.speed) && r.points.some((p, i) => i && (p[0] !== r.points[i - 1][0] || p[1] !== r.points[i - 1][1])) ? r : null;
    const on = ground && !m.position[1] ? ground : null, [bx, , bz] = m.position;   // standing on what is under them, not in it
    return { id: m.id, kind: m.kind, name: m.name ?? m.id, ...(on ? { ground: on } : {}), scale: m.scale, base: { position: [bx, standY(ground, m.position), bz], heading: m.heading }, route, people: m.kind === 'crowd' ? crowdLayout(m) : null, ...(m.kind === 'person' ? personLook(m, looks.get(m.id)) : {}), ...(m.model ? { model: m.model, ...(m.modelInfo?.facing !== undefined ? { facing: m.modelInfo.facing } : {}) } : {}), ...(m.acts?.length ? { acts: m.acts, moves: world.moves ?? {}, ...seated(world, m) } : {}), ...(animalHeight(m.kind) ? { height: animalHeight(m.kind) } : {}), ...(m.sway !== undefined ? { sway: m.sway } : {}), ...(windOf(world.sky) ? { wind: windOf(world.sky) } : {}) };
  });
}
// { position: [x,y,z], heading } of one plan entry at t seconds. A member with a route waits for its start time, walks it at its speed and stops at the end.
// A movement of the world's own that was made with a path carries the person on from there (acts.mjs travelAt).
export function poseAt(entry, t) {
  if (!isNum(t)) throw new Error('t must be a number');
  const [dx, dz] = entry.acts ? travelAt(entry, t) : [0, 0];
  const s = entry.route ? sampleRoute(entry.route.points, entry.route.speed, t - (entry.route.start ?? 0)) : null;   // before the start time: at the first point
  const x = (s ? s.position[0] : entry.base.position[0]) + dx, z = (s ? s.position[1] : entry.base.position[2]) + dz;
  // over shaped ground a walker goes up and down with it
  const y = (s || dx || dz) && entry.ground ? entry.ground(x, z) : entry.base.position[1];
  return seatedAt(entry, t, { position: [x, y, z], heading: s ? s.heading : entry.base.heading });   // sitting on something: acts.mjs
}
// For the recorder: cast positions for every frame state (each has t). poses[id] = [x,y,z].
export function castFrames(plan, states) {
  return states.map((f) => ({ t: f.t, poses: Object.fromEntries(plan.map((e) => [e.id, poseAt(e, f.t).position])) }));
}

// ---- cameras ----
// view = { position:[x,y,z], target:[x,y,z] } of the 3D view. A new camera starts as one keyframe at t = 0 from that view.
export function addCameraOps(world, view) {
  checkView(view);
  const { id, n } = nextId(shootLayer(world).items, 'cam');
  return { id, ops: [{ op: 'add_camera', id, name: `Camera ${n}`, keyframes: [{ t: 0, position: view.position.map(r3), target: view.target.map(r3), focalLength: 35 }] }] };
}
function checkView(v) {
  const ok = (a) => Array.isArray(a) && a.length === 3 && a.every(isNum);
  if (!v || !ok(v.position) || !ok(v.target)) throw new Error('The 3D view has no usable position yet.');
  if (v.position.every((n, i) => n === v.target[i])) throw new Error('The view position and its target are the same point.');
}
// "Set keyframe from current view": a keyframe for camera `id` at time t (seconds) from the view. A second keyframe at the same time is refused.
export function keyframeOps(world, id, t, view) {
  const cam = cameraList(world).find((c) => c.id === id);
  if (!cam) throw new Error(`no camera "${id}"`);
  if (!isNum(t) || t < 0 || t > MAX_DURATION) throw new Error(`Time must be from 0 to ${MAX_DURATION} seconds.`);
  checkView(view);
  const time = r3(t);
  if (cam.keyframes.some((k) => k.t === time)) throw new Error(`${cam.name} already has a keyframe at ${time} s. Move the time slider first.`);
  const before = cam.keyframes.filter((k) => k.t < time).pop() ?? cam.keyframes[0];
  return [{ op: 'add_keyframe', camera: id, t: time, position: view.position.map(r3), target: view.target.map(r3), focalLength: before ? before.focalLength : cam.focalLength }];
}
// Camera position and view at time t (camera feel included), for the glyph and any other live view. Cameras with no keyframes are skipped.
export function cameraViews(world, t) {
  return cameraList(world).filter((c) => c.keyframes.length).map((c) => ({ id: c.id, name: c.name, ...rigPose(c, world, t), aspect: c.aspect }));
}
// Deleting a camera that is in the cut list gives its time to the cut before it (or after it, for the first cut).
export function removeCameraOps(world, id) {
  const cams = cameraList(world);
  if (!cams.some((c) => c.id === id)) throw new Error(`no camera "${id}"`);
  const cuts = shootLayer(world).cuts ?? [];
  if (!cuts.some((c) => c.camera === id)) return [{ op: 'remove_item', layer: 'shoot', id }];
  const out = []; let carry = null;
  for (const c of cuts) {
    if (c.camera !== id) { out.push({ camera: c.camera, start: carry ?? c.start, end: c.end }); carry = null; }
    else if (out.length) out[out.length - 1].end = c.end;
    else carry = c.start;
  }
  if (!out.length) throw new Error('This is the only camera in the cut list. Add another camera and give it a cut first.');
  return [{ op: 'set_cut_list', cuts: out }, { op: 'remove_item', layer: 'shoot', id }];
}

// ---- cut list ----
// One row per cut, plus a blank row for each camera that has no cut yet. start and end are seconds or null.
export function cutRows(world) {
  const layer = shootLayer(world), cuts = layer.cuts ?? [];
  const rows = cuts.map((c) => ({ camera: c.camera, start: c.start, end: c.end }));
  for (const c of cameraList(world)) if (!cuts.some((k) => k.camera === c.id)) rows.push({ camera: c.id, start: null, end: null });
  return rows;
}
// Rows (strings or numbers) -> set_cut_list. The checks are shoot.mjs's own (no gaps, no overlap, cover 0..duration, cameras have keyframes).
export function cutOps(world, rows, duration) {
  const layer = shootLayer(world), cameras = cameraList(world);
  const num = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
  const d = num(duration);
  if (d === null) throw new Error('Enter the clip length in seconds.');
  const cuts = rows.map((r) => ({ camera: r.camera, start: num(r.start), end: num(r.end) })).filter((r) => r.start !== null || r.end !== null);
  if (!cuts.length) throw new Error('Give at least one camera a start and an end time.');
  for (const c of cuts) if (c.start === null || c.end === null || Number.isNaN(c.start) || Number.isNaN(c.end)) throw new Error(`Camera ${c.camera}: enter both a start and an end time in seconds.`);
  cuts.sort((a, b) => a.start - b.start);
  const fps = layer.fps ?? 24;
  const e = validateCutList(cuts, cameras, d);
  if (e) throw new Error(e);
  try { createShoot({ duration: d, fps, cameras, cuts }); } catch (err) { throw new Error(err.message); }
  return [{ op: 'set_cut_list', cuts, duration: d }];
}
export { MAX_DURATION, MAX_FPS };
