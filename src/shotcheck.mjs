// Checks on a shot before money is spent (before a paid video is made from a whitebox clip).
// Pure: no DOM, no network, no dependencies. Units: metres, seconds, degrees. Plain English messages.
// Each result is { code, level: 'block' | 'warn', message, ids }.
//   block = the shot cannot work as set up (the camera is inside a building or goes through a wall): fix it before paying.
//   warn  = it may not give you what you want (the subject is tiny, or action happens off camera): your call.
// Cameras are only checked while they are the camera on screen (the cut list). Buildings are map "extrusion" items
// (any layer) and building-like parametric kinds (house, shop, warehouse, tower, lighthouse), taken as the box around their parts.
import { rockAt, rockBetween, groundAt, digItems } from './dig.mjs';
import { createShoot } from './shoot.mjs';
import { rigPose } from './camrig.mjs';
import { buildKind } from './kinds.mjs';
import { EXTRUSION_KIND, checkExtrusion } from './mapitems.mjs';
import { buildCastPlan, poseAt } from './editor/shoot-panel.mjs';
import { modelBoxes } from './glbimport.mjs';

export const BUILDING_KINDS = ['house', 'shop', 'warehouse', 'tower', 'lighthouse'];
export const MIN_SUBJECT_FRACTION = 0.05;   // a subject shorter than 5% of the frame height is "too small"
export const SUBJECT_HEIGHT = { person: 1.7, vehicle: 1.5, crowd: 1.7 };   // metres at scale 1
export const BODY_POINTS = [0.9, 0.5, 0.25];   // fractions of a subject's height tested for being in frame: head, middle, knees (shared with ./shotchecks.mjs)
const MAX_SAMPLES_PER_CUT = 2000;
const r1 = (v) => Math.round(v * 10) / 10;

// ---- buildings: { id, ring:[[x,z]...] (absolute, open), y0, y1 } ----
function rotate(x, z, deg) { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; }
export function buildingsOf(world) {
  const out = [];
  for (const layer of Object.keys(world?.layers ?? {})) for (const it of world.layers[layer]?.items ?? []) {
    if (!it) continue;
    if (it.kind === EXTRUSION_KIND) {
      if (checkExtrusion(it)) continue;
      out.push({ id: it.id, ring: it.ring.map(([dx, dz]) => [it.position[0] + dx, it.position[2] + dz]), y0: it.y0, y1: it.y1 });
    } else if (BUILDING_KINDS.includes(it.kind) && Array.isArray(it.position)) {
      let parts; try { parts = buildKind(it.kind, it.params); } catch { continue; }
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of parts) {
        if (p.shape === 'plane') continue;
        const [sx, sy, sz] = p.size, [ox, oy, oz] = p.offset;
        x0 = Math.min(x0, ox - sx / 2); x1 = Math.max(x1, ox + sx / 2); z0 = Math.min(z0, oz - sz / 2); z1 = Math.max(z1, oz + sz / 2);
        y0 = Math.min(y0, oy - sy / 2); y1 = Math.max(y1, oy + sy / 2);
      }
      if (!(x1 > x0 && z1 > z0 && y1 > y0)) continue;
      const rot = Number(it.rotationY) || 0;
      const ring = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => { const [rx, rz] = rotate(x, z, rot); return [it.position[0] + rx, it.position[2] + rz]; });
      out.push({ id: it.id, ring, y0: it.position[1] + y0, y1: it.position[1] + y1 });
    }
  }
  // imported models, as the box around them (src/glbimport.mjs); `model` is the file name, for the messages
  for (const m of modelBoxes(world)) out.push({ id: m.id, ring: m.ring, y0: m.y0, y1: m.y1, model: m.name, box: m });
  return out;
}

// True when the straight line a->b passes through an imported model's box (src/glbimport.mjs modelBox).
export function segmentHitsBox(a, b, box) {
  const r = (box.rotationY * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const local = (p) => { const x = p[0] - box.center[0], z = p[2] - box.center[2]; return [x * c - z * s, p[1] - box.center[1], x * s + z * c]; };
  const p = local(a), q = local(b);
  let lo = 0, hi = 1;
  for (let k = 0; k < 3; k++) {
    const h = box.size[k] / 2, d = q[k] - p[k];
    if (Math.abs(d) < EPS) { if (Math.abs(p[k]) >= h) return false; continue; }
    const t0 = (-h - p[k]) / d, t1 = (h - p[k]) / d;
    lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1));
    if (!(hi > lo)) return false;
  }
  return true;
}
// ---- what can hide somebody: buildings, imported models and rock ----
// Other big things that hide whatever stands behind them, by kind -> what a message calls them.
const HIDING = { ...Object.fromEntries(BUILDING_KINDS.map((k) => [k, 'building'])), tower_block: 'building', wall: 'wall', container: 'container' };
// The box around a whole house is right for "is the camera inside it", but too big for "is somebody behind it": a roof overhangs its walls,
// and a turned building's box is wider than the building. So a house is hidden-checked part by part, each part a little smaller than drawn:
// round and pointed parts as the box well inside them. That way somebody standing just beside a wall or under the eaves is not called hidden.
const GRAZE = 0.05;
function partBoxes(it) {
  let parts; try { parts = buildKind(it.kind, it.params); } catch { return []; }
  const rot = Number(it.rotationY) || 0, out = [];
  for (const p of parts) {
    if (p.shape === 'plane') continue;
    let [w, h, d] = p.size, [x, y, z] = p.offset;
    if (p.shape === 'cone') { y -= h / 4; h /= 2; w *= 0.5; d *= 0.5; } else if (p.shape !== 'box') { w *= 0.7; d *= 0.7; }
    const size = [w - GRAZE * 2, h, d - GRAZE * 2];
    if (!size.every((v) => v > 0)) continue;
    const [rx, rz] = rotate(x, z, rot);
    out.push({ center: [it.position[0] + rx, it.position[1] + y, it.position[2] + rz], size, rotationY: rot });
  }
  return out;
}
const inBox = (p, box) => { const [x, z] = rotate(p[0] - box.center[0], p[2] - box.center[2], -box.rotationY); return Math.abs(x) < box.size[0] / 2 && Math.abs(z) < box.size[2] / 2 && Math.abs(p[1] - box.center[1]) < box.size[1] / 2; };
// -> { solids: [{ id, box } for a part or model, { id, wall } for a drawn building], rock: true when the world has rock blocks }
export function hidersOf(world) {
  const solids = [];
  for (const layer of Object.keys(world?.layers ?? {})) for (const it of world.layers[layer]?.items ?? []) {
    if (it && Object.hasOwn(HIDING, it.kind) && Array.isArray(it.position)) for (const box of partBoxes(it)) solids.push({ id: it.id, box, noun: HIDING[it.kind] });
  }
  for (const b of buildingsOf(world)) {
    if (b.box) solids.push({ id: b.id, box: b.box, model: b.model });
    else if ((world.layers ?? {}) && isExtrusion(world, b.id)) solids.push({ id: b.id, wall: b });
  }
  return { solids, rock: digItems(world).length > 0, world };
}
const isExtrusion = (world, id) => Object.keys(world.layers ?? {}).some((layer) => (world.layers[layer]?.items ?? []).some((it) => it?.id === id && it.kind === EXTRUSION_KIND));
// The ids of the buildings and models this point is inside.
export const containing = (hiders, p) => new Set(hiders.solids.filter((b) => (b.wall ? pointInBuilding(p, b.wall) : inBox(p, b.box))).map((b) => b.id));
// The first thing that stands between the camera and the point, or null: { id, name (a model's file name), label (plain words) }.
// Something the camera is inside is left to the "camera is inside" check.
export function hiddenBehind(hiders, from, to) {
  for (const b of hiders.solids) {
    if (b.wall) { if (pointInBuilding(from, b.wall) || !segmentCrossesWall(from, to, b.wall)) continue; }
    else if (inBox(from, b.box) || !segmentHitsBox(from, to, b.box)) continue;
    const model = b.model ?? b.box?.name ?? null;
    return { id: b.id, name: model ?? b.id, label: model ? `your model ${model}` : `the ${b.noun ?? 'building'} ${b.id}` };
  }
  const rock = hiders.rock ? rockBetween(hiders.world, from, to) : null;
  return rock ? { id: rock.id, name: rock.id, label: `the rock of ${rock.id}` } : null;
}
// Like bodyInFrame, but a point behind a building, a model or rock does not count. { pr: the first head/middle/knees point that is really seen
// (or null), hiddenBy: what covers every point in frame (or null) }. `hiders` is hidersOf(world), or a plain list of imported model boxes.
export function bodySeen(s, base, h, hiders) {
  const set = Array.isArray(hiders) ? { solids: hiders.map((box) => ({ id: box.id, box })), rock: false } : hiders;
  let hiddenBy = null;
  for (const f of BODY_POINTS) {
    const at = [base[0], base[1] + h * f, base[2]], pr = project(s, at);
    if (!inFrame(pr)) continue;
    const wall = hiddenBehind(set, s.position, at);
    if (!wall) return { pr, hiddenBy: null };
    hiddenBy = wall;
  }
  return { pr: null, hiddenBy };
}
// Where each body of a cast member is at time t: one spot, or everybody of a crowd (m.walk, when the page has worked out their own walk).
export function bodiesAt(m, t) {
  const at = poseAt(m, t).position;
  if (m.kind !== 'crowd' || !m.people?.length) return [at];
  const each = m.walk?.(t);
  return m.people.map((c, i) => {
    const x = each ? each[i].x : at[0] + c.dx, z = each ? each[i].z : at[2] + c.dz;
    return [x, m.ground ? m.ground(x, z) : at[1], z];
  });
}
// Is this point under the ground? A captured place has its own floor, so it is not judged.
export function underGround(world, p) {
  if ((world?.layers?.ground?.items ?? []).some((i) => i.label === 'captured' || i.kind === 'splat')) return false;
  return p[1] < groundAt(world, p[0], p[2]) - 0.02;
}
export const MIN_HIDDEN_SECONDS = 0.5;   // behind a model for less than this is just passing by

const EPS = 1e-9;
function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
export const pointInBuilding = (p, b) => p[1] > b.y0 + EPS && p[1] < b.y1 - EPS && pointInRing(p[0], p[2], b.ring);

// True when the 3D segment a->b passes through a wall of the building (crosses its outline between the floor and the roof).
export function segmentCrossesWall(a, b, bld) {
  // clip the segment to the building's height band
  let lo = 0, hi = 1;
  const dy = b[1] - a[1];
  if (Math.abs(dy) < EPS) { if (!(a[1] > bld.y0 && a[1] < bld.y1)) return false; }
  else {
    let t0 = (bld.y0 - a[1]) / dy, t1 = (bld.y1 - a[1]) / dy;
    if (t0 > t1) [t0, t1] = [t1, t0];
    lo = Math.max(lo, t0); hi = Math.min(hi, t1);
    if (!(hi > lo)) return false;
  }
  const p = [a[0] + (b[0] - a[0]) * lo, a[2] + (b[2] - a[2]) * lo], q = [a[0] + (b[0] - a[0]) * hi, a[2] + (b[2] - a[2]) * hi];
  const cross = (o, u, v) => (u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0]);
  const n = bld.ring.length;
  for (let i = 0; i < n; i++) {
    const c = bld.ring[i], d = bld.ring[(i + 1) % n];
    const d1 = cross(c, d, p), d2 = cross(c, d, q), d3 = cross(p, q, c), d4 = cross(p, q, d);
    if (((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))) return true;
  }
  return false;
}

// ---- sampling: [{ t, cameraId, position, target, hfov, vfov, focalLength, sensorHeight }] for every frame of every cut ----
function samples(shoot) {
  const out = [];
  for (const cut of shoot.cuts) {
    const cam = shoot.cameras.find((c) => c.id === cut.camera);
    const step = Math.max(1 / shoot.fps, (cut.end - cut.start) / MAX_SAMPLES_PER_CUT);
    for (let t = cut.start; t < cut.end - 1e-9; t += step) out.push({ t, cut, cam, ...rigPose(cam, shoot.world, t), sensorHeight: cam.sensorWidth / cam.aspect });
    out.push({ t: cut.end, last: true, cut, cam, ...rigPose(cam, shoot.world, cut.end), sensorHeight: cam.sensorWidth / cam.aspect });
  }
  return out;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// Where a point appears for a camera sample: null if behind the camera, else { depth, x, y } with x, y in -1..1 inside the frame.
export function project(s, point) {
  const fwd = unit(sub(s.target, s.position));
  let right = cross3(fwd, [0, 1, 0]);
  if (Math.hypot(...right) < 1e-6) right = [1, 0, 0];
  right = unit(right);
  const up = cross3(right, fwd);
  const d = sub(point, s.position), depth = dot(d, fwd);
  if (!(depth > 0)) return null;
  const halfW = s.cam.sensorWidth / 2, halfH = s.sensorHeight / 2;
  return { depth, x: (dot(d, right) * s.focalLength) / depth / halfW, y: (dot(d, up) * s.focalLength) / depth / halfH };
}
const inFrame = (pr) => !!pr && Math.abs(pr.x) <= 1 && Math.abs(pr.y) <= 1;
// The first of the subject's head, middle and knees (BODY_POINTS) that is in frame for this camera sample: its projection, or null when none is. base = [x, y, z] of the feet, h = height in metres.
// MEASURED (docs/threshold-measurements.md): testing only the middle of the body called a close-up on the head "not in frame" at all.
export function bodyInFrame(s, base, h) {
  for (const f of BODY_POINTS) { const pr = project(s, [base[0], base[1] + h * f, base[2]]); if (inFrame(pr)) return pr; }
  return null;
}

const list = (ids) => ids.join(', ');
const secs = (a, b) => (b - a < 0.05 ? `${r1(a)} s` : `${r1(a)} s to ${r1(b)} s`);

// world -> array of results (empty = nothing to warn about). Never throws on a world with no shoot set up: it says so as a block.
// prepare(plan): the page's chance to give moving crowds their own walk (walking.js) before they are judged.
export function checkShots(world, { prepare } = {}) {
  const layer = world?.layers?.shoot;
  const cams = (layer?.items ?? []).filter((i) => i.kind === 'camera');
  if (!cams.length || !Array.isArray(layer?.cuts) || !layer.cuts.length) {
    return [{ code: 'no_shoot', level: 'block', message: 'There is nothing to check yet: add a camera and give it a cut (try "Starter 3-camera shoot").', ids: [] }];
  }
  let shoot;
  try {
    const cameras = cams.map(({ kind, label, position, hfov, vfov, sensorHeight, ...cam }) => cam);
    shoot = createShoot({ duration: layer.duration ?? 10, fps: layer.fps ?? 24, cameras, cuts: layer.cuts, world });
  } catch (e) { return [{ code: 'bad_shoot', level: 'block', message: `The shoot is not set up correctly: ${e.message}`, ids: [] }]; }
  const results = [], S = samples(shoot), buildings = buildingsOf(world), plan = buildCastPlan(world);
  prepare?.(plan);

  // a camera under the ground films nothing but the underside of the world
  const buried = new Set();
  for (const s of S) if (!buried.has(s.cam.id) && underGround(world, s.position)) {
    buried.add(s.cam.id);
    results.push({ code: 'camera_under_ground', level: 'block', ids: [s.cam.id], message: `${s.cam.name} is under the ground at ${r1(s.t)} s, so the shot would show nothing but the underside of the world. Raise the camera.` });
  }

  // 1 + 4: cameras inside buildings, and camera paths through walls (one result per camera and building)
  const seenInside = new Set(), seenWall = new Set();
  for (const b of buildings) {
    for (let i = 0; i < S.length; i++) {
      const s = S[i], key = `${s.cam.id}|${b.id}`;
      if (!seenInside.has(key) && pointInBuilding(s.position, b)) {
        seenInside.add(key);
        results.push(b.model
          ? { code: 'camera_inside_model', level: 'block', ids: [s.cam.id, b.id], message: `${s.cam.name} is inside the box around your model ${b.model} at ${r1(s.t)} s, so the shot would show the inside of it. Move the camera outside, or move the model.` }
          : { code: 'camera_inside_building', level: 'block', ids: [s.cam.id, b.id], message: `${s.cam.name} is inside the building ${b.id} at ${r1(s.t)} s, so the shot would show the inside of a wall. Move the camera outside, or move the building.` });
      }
      const n = S[i + 1];
      if (n && !s.last && n.cut === s.cut && !seenInside.has(key) && !seenWall.has(key) && segmentCrossesWall(s.position, n.position, b)) {
        seenWall.add(key);
        results.push(b.model
          ? { code: 'camera_through_model', level: 'block', ids: [s.cam.id, b.id], message: `${s.cam.name} flies through the box around your model ${b.model} around ${r1(s.t)} s. Add a keyframe to steer it round, or lift it over the top.` }
          : { code: 'camera_through_wall', level: 'block', ids: [s.cam.id, b.id], message: `${s.cam.name} flies through a wall of ${b.id} around ${r1(s.t)} s. Add a keyframe to steer it round the building, or lift it over the roof.` });
      }
    }
  }

  // rock blocks, checked against the rock itself: a camera in a cave or tunnel is fine
  const inRock = new Set(), throughRock = new Set();
  for (let i = 0; i < S.length; i++) {
    const s = S[i], n = S[i + 1];
    const at = rockAt(world, ...s.position);
    if (at && !inRock.has(`${s.cam.id}|${at.id}`)) {
      inRock.add(`${s.cam.id}|${at.id}`);
      results.push({ code: 'camera_inside_rock', level: 'block', ids: [s.cam.id, at.id], message: `${s.cam.name} is inside the rock of ${at.id} at ${r1(s.t)} s, so the shot would show the inside of it. Move the camera into the open or into a cave.` });
    }
    const hit = !at && n && !s.last && n.cut === s.cut ? rockBetween(world, s.position, n.position) : null;
    if (hit && !inRock.has(`${s.cam.id}|${hit.id}`) && !throughRock.has(`${s.cam.id}|${hit.id}`)) {
      throughRock.add(`${s.cam.id}|${hit.id}`);
      results.push({ code: 'camera_through_rock', level: 'block', ids: [s.cam.id, hit.id], message: `${s.cam.name} flies through the rock of ${hit.id} around ${r1(s.t)} s. Add a keyframe to steer it round, or through a tunnel.` });
    }
  }

  // 2 + 3: cast members, too small / not covered / hidden. A crowd is judged person by person.
  const hiders = hidersOf(world);
  for (const m of plan) {
    const h = (m.height ?? SUBJECT_HEIGHT[m.kind] ?? 1.7) * (m.scale ?? 1);
    const moving = !!m.route, crowd = m.kind === 'crowd';
    let seen = 0, best = 0, bestT = 0;
    const gaps = []; let gap = null;
    let hidden = 0, hiddenAt = 0, hiddenBy = null;
    const ever = new Set();
    let total = 1;
    for (const s of S) {
      if (s.last) continue;
      const bodies = bodiesAt(m, s.t);
      total = bodies.length;
      let inView = 0, covered = 0, wall = null;
      for (let i = 0; i < bodies.length; i++) {
        const { pr, hiddenBy: by } = bodySeen(s, bodies[i], h, hiders);
        if (by) { covered++; wall = by; }
        if (!pr) continue;
        inView++; ever.add(i);
        const frac = (h * s.focalLength) / (pr.depth * s.sensorHeight);
        if (frac > best) { best = frac; bestT = s.t; }
      }
      // hidden: the one person, or most of those of a crowd that the camera points at
      if (wall && covered > inView) { if (!hiddenBy) { hiddenBy = wall; hiddenAt = s.t; } hidden += Math.max(1 / shoot.fps, (s.cut.end - s.cut.start) / MAX_SAMPLES_PER_CUT); }
      const visible = inView > 0;
      if (visible) seen++;
      if (moving && !visible) { if (!gap) gap = [s.t, s.t]; else gap[1] = s.t; }
      else if (gap) { gaps.push(gap); gap = null; }
    }
    if (gap) gaps.push(gap);
    const them = crowd ? `most of ${m.name}` : m.name;
    const thing = crowd || m.kind === 'person' || m.kind === 'vehicle' ? m.kind : 'animal';
    if (hidden >= MIN_HIDDEN_SECONDS - 1e-9) results.push({ code: 'subject_hidden', level: 'warn', ids: [m.id, hiddenBy.id], message: `${them[0].toUpperCase()}${them.slice(1)} is hidden behind ${hiddenBy.label} for ${r1(hidden)} s (from ${r1(hiddenAt)} s), so the camera cannot see ${thing === 'person' || crowd ? 'them' : 'it'}. Move the camera or the ${thing}.` });
    if (seen && best < MIN_SUBJECT_FRACTION) {
      results.push({ code: 'subject_too_small', level: 'warn', ids: [m.id], message: `${m.name} is never more than ${Math.round(best * 1000) / 10}% of the frame height (at best at ${r1(bestT)} s), so a video model will not see it clearly. Move a camera closer or use a longer lens.` });
    }
    if (moving) {
      // a gap is only worth a message if it is at least a tenth of a second
      const real = gaps.filter(([a, b]) => b - a + 1 / shoot.fps >= 0.1);
      const missed = total - ever.size;
      if (!seen && !hiddenBy) results.push({ code: 'action_not_covered', level: 'warn', ids: [m.id], message: `${m.name} moves but no camera ever sees it. Aim a camera at its route.` });
      else if (real.length) results.push({ code: 'action_not_covered', level: 'warn', ids: [m.id], message: `${m.name} is moving but off camera at ${real.slice(0, 3).map(([a, b]) => secs(a, b + 1 / shoot.fps)).join(' and ')}${real.length > 3 ? ' and later' : ''}. Add a keyframe or a cut to a camera that sees it.` });
      else if (crowd && missed > total / 4) results.push({ code: 'action_not_covered', level: 'warn', ids: [m.id], message: `${missed} of the ${total} people in ${m.name} are never on camera. Widen a camera or move it back.` });
    }
  }
  return results;
}

// One line for a panel: "2 problems to fix, 1 warning" or "All clear".
export function summarise(results) {
  const b = results.filter((r) => r.level === 'block').length, w = results.length - b;
  if (!results.length) return 'All clear: no problems found.';
  return `${b} to fix before paying, ${w} warning${w === 1 ? '' : 's'}.`;
}
