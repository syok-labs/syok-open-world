// Shot checks before paying (Phase 5): hand-written rules run on ONE shot (one camera of the shoot) before the owner sends it to a paid engine.
// Pure: no DOM, no network, no dependencies. Units: metres, seconds, degrees. Messages are plain English for a beginner.
// Every rule returns { ok, rule, message, severity } where severity is 'block' (do not send until fixed, or the owner chooses "send anyway") or 'warn'.
// A passing rule has ok: true and still returns a short message, so the panel can show a tick for it.
// Geometry (boxes, wall crossing, projection) is reused from ./shotcheck.mjs, the existing "Check shots" module; the numbers below are STARTING
// VALUES from common camera practice: tighten them, never loosen them to make a shot pass. They were measured on shoots built from all 14 templates, with sensible and with deliberately
// bad shots (docs/threshold-measurements.md, pinned by test/threshold-measurements.test.mjs): every number was kept; only HOW the subject is tested for being in frame changed (see BODY_POINTS).
import { rigPose } from './camrig.mjs';
import { ENGINES, DEFAULT_ENGINE, engineInfo } from './film.mjs';
import { buildingsOf, pointInBuilding, segmentCrossesWall, bodySeen, bodiesAt, hidersOf, underGround, SUBJECT_HEIGHT } from './shotcheck.mjs';
import { rockAt, rockBetween } from './dig.mjs';
import { buildKind } from './kinds.mjs';
import { URBAN_SOLID } from './kinds-urban.mjs';
import { NATURE_SOLID_KINDS } from './kinds-nature.mjs';
import { TREE_KIND_NAMES } from './kinds-trees.mjs';
import { FURNITURE_KINDS } from './interiors.mjs';
import { INDOOR_SOLID_KINDS } from './kinds-indoor.mjs';
import { buildCastPlan, poseAt } from './editor/shoot-panel.mjs';

export const LIMITS = Object.freeze({
  minShotSeconds: 1,          // a shot under a second is rarely worth paying for
  minHfov: 15, maxHfov: 90,   // degrees, horizontal: outside this is a very long lens (flat, hides the scene) or a very wide one (bends the edges)
  maxCameraSpeed: 15,         // metres per second: about a fast car in a chase; faster smears in a video model
  flipDegrees: 120,           // heading change between two cuts that look at the same place
  samePlaceMetres: 10,        // two cuts "look at the same place" when their targets are this close
  minInFrameFraction: 0.5,    // the subject should be in frame for at least half the shot
});
// Compact solid kinds only. Kinds a camera can legitimately pass under or through (bridge, arch, crane, pier, door, stairs, roof) are left out on purpose, so a good shot is never blocked by their box.
// Decided per kind for the hidden kinds (src/kinds.mjs EXTRA_KIND_NAMES) and the interior furniture (src/interiors.mjs FURNITURE_KINDS):
//  solid: fountain (a basin and spout), picnic_table, traffic_light (thin, 0.4 m wide, but a pole is still solid and 6 m tall: a camera inside it is wrong),
//         pallet_rack, crate_stack, forklift, statue, and every furniture piece (bed, sofa, table, chair, desk, shelf, counter: all at least 0.74 m tall).
//  passable (left out on purpose): gazebo, bus_stop and swing_set are open frames with a roof or crossbar that a camera can legitimately sit under or look through,
//         exactly like bridge, arch and crane, so their box would block good shots.
//  more hidden kinds (src/kinds.mjs MORE_KIND_NAMES):
//  solid: stage (a raised deck 0.5 m or more with a back wall), speaker_stack (a closed box stack), food_stall (counter, back and side walls), shipping_pallet (a wrapped load at least 0.45 m tall) and
//         market_table (a table top with a cloth front): compact closed shapes, a camera sitting inside one is a real mistake.
//  passable (left out on purpose): truss, scaffolding, barrier_fence, tent_marquee and tram_stop are open frames, rails or roofed shelters a camera can legitimately sit under, between or look through,
//         exactly like bridge, arch, gazebo and bus_stop, so their box would block good shots.
//  urban template kinds (src/kinds-urban.mjs): URBAN_SOLID there is solid; its other kinds (flat ground, open frames, shelters) are passable by not being listed.
const EXTRA_SOLID = Object.freeze(['fountain', 'picnic_table', 'traffic_light', 'pallet_rack', 'crate_stack', 'forklift', 'statue', 'stage', 'speaker_stack', 'food_stall', 'shipping_pallet', 'market_table']);
export const PASSABLE_KINDS = Object.freeze(['gazebo', 'bus_stop', 'swing_set', 'truss', 'tent_marquee', 'barrier_fence', 'scaffolding', 'tram_stop']);
export const SOLID_KINDS = Object.freeze(['tree', 'rock', 'car', 'boat', 'tent', 'container', 'wall', 'column', 'bush', 'bench', 'lamp_post', ...EXTRA_SOLID, ...FURNITURE_KINDS, ...INDOOR_SOLID_KINDS, ...NATURE_SOLID_KINDS, ...TREE_KIND_NAMES, ...URBAN_SOLID]);
export const RULES = Object.freeze(['camera_inside_solid', 'path_through_geometry', 'subject_in_frame', 'shot_length', 'lens_range', 'cut_jump', 'camera_speed']);
const STEP = 0.1, MAX_SAMPLES = 600;
const r1 = (v) => Math.round(v * 10) / 10;
const res = (rule, ok, message, severity = 'warn') => ({ ok, rule, message, severity });

// Boxes a camera must not sit in: buildings (as the existing check sees them) plus the compact solid objects in SOLID_KINDS, as the box around its parts.
// Flat parts and anything under 0.3 m tall are not solid.
export function solidsOf(world) {
  const out = buildingsOf(world).map((b) => ({ ...b, name: b.model ? `your model ${b.model}` : b.id }));
  const have = new Set(out.map((b) => b.id));
  for (const layer of Object.keys(world?.layers ?? {})) for (const it of world.layers[layer]?.items ?? []) {
    if (!it || have.has(it.id) || typeof it.kind !== 'string' || !Array.isArray(it.position) || !SOLID_KINDS.includes(it.kind)) continue;
    let parts; try { parts = buildKind(it.kind, it.params); } catch { continue; }
    if (!parts) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of parts) {
      if (p.shape === 'plane') continue;
      const [sx, sy, sz] = p.size, [ox, oy, oz] = p.offset;
      x0 = Math.min(x0, ox - sx / 2); x1 = Math.max(x1, ox + sx / 2); z0 = Math.min(z0, oz - sz / 2); z1 = Math.max(z1, oz + sz / 2); y0 = Math.min(y0, oy - sy / 2); y1 = Math.max(y1, oy + sy / 2);
    }
    if (!(x1 > x0 && z1 > z0 && y1 - y0 >= 0.3)) continue;
    const a = ((Number(it.rotationY) || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    const ring = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => [it.position[0] + x * c + z * s, it.position[2] - x * s + z * c]);
    out.push({ id: it.id, name: it.id, ring, y0: it.position[1] + y0, y1: it.position[1] + y1 });
  }
  return out;
}

function cameraOf(world, id) { return (world?.layers?.shoot?.items ?? []).find((i) => i && i.kind === 'camera' && i.id === id) ?? null; }

function timesOf(start, end) {
  const n = Math.min(MAX_SAMPLES, Math.max(1, Math.ceil((end - start) / STEP)));
  const t = []; for (let i = 0; i <= n; i++) t.push(start + ((end - start) * i) / n);
  return t;
}

// The first sample [{ t, position }] that is inside rock or a solid: { b: { name }, t }, or null.
function firstInside(world, solids, S) {
  for (const s of S) {
    if (underGround(world, s.position)) return { b: { name: 'the ground' }, t: s.t, under: true };
    const rock = rockAt(world, ...s.position);   // rock blocks are checked exactly: in a cave is not in the rock (src/dig.mjs)
    const b = rock ? { name: rock.id } : solids.find((x) => pointInBuilding(s.position, x));
    if (b) return { b, t: s.t };
  }
  return null;
}
// The first straight step between samples that goes through rock or a wall: { b: { name }, t }, or null.
function firstCrossing(world, solids, S) {
  for (let i = 0; i + 1 < S.length; i++) {
    const rock = rockBetween(world, S[i].position, S[i + 1].position);
    const b = rock ? { name: rock.id } : solids.find((x) => segmentCrossesWall(S[i].position, S[i + 1].position, x));
    if (b) return { b, t: S[i].t };
  }
  return null;
}

// Where a camera may stand (used to fit the Starter 3-camera shoot to a world): true when nothing above, nor in "Check shots" (./shotcheck.mjs),
// would stop this camera for where it is between start and end. It is looked at both as finely as this module looks and frame by frame as
// "Check shots" does. Its solids include the buildings, models and rock that "Check shots" tests. `solids` is solidsOf(world), worked out once by the caller.
export function placementClear(world, cam, start, end, { solids, fps }) {
  const frames = []; for (let t = start; t < end - 1e-9; t += 1 / fps) frames.push(t);
  frames.push(end);
  return [timesOf(start, end), frames].every((times) => {
    const S = times.map((t) => ({ t, ...rigPose(cam, world, t) }));
    return !firstInside(world, solids, S) && !firstCrossing(world, solids, S);
  });
}

// shot: { cameraId, start, end, seconds, engine } (what shotsFromWorld gives). Returns one result per rule, in RULES order.
// Never throws on a bad shot: it returns a single block that says what is wrong.
export function runShotChecks({ world, shot, engine, limits = {}, maxClipSeconds, engineName } = {}) {
  const L = { ...LIMITS, ...limits };
  const cam = shot && cameraOf(world, shot.cameraId);
  if (!cam) return [res('camera_inside_solid', false, 'This shot has no camera in the world any more, so it cannot be checked. Pick another shot.', 'block')];
  if (!Number.isFinite(shot.start) || !Number.isFinite(shot.end) || !(shot.end > shot.start)) return [res('shot_length', false, 'This shot has no usable start and end time, so it cannot be checked.', 'block')];
  const eng = engineInfo(engine ?? shot.engine ?? DEFAULT_ENGINE) ?? ENGINES[DEFAULT_ENGINE];
  let S;
  try {
    S = timesOf(shot.start, shot.end).map((t) => ({ t, cam, sensorHeight: cam.sensorWidth / cam.aspect, ...rigPose(cam, world, t) }));
  } catch (e) { return [res('camera_inside_solid', false, `This camera cannot be read (${e.message}). Give it at least one keyframe.`, 'block')]; }
  const name = cam.name ?? cam.id;
  const out = [];

  // (a) camera inside a solid object
  const solids = solidsOf(world);
  const hit = firstInside(world, solids, S);
  out.push(hit?.under ? res('camera_inside_solid', false, `${name} is under the ground at ${r1(hit.t)} s, so the picture would show nothing but the underside of the world. Raise the camera.`, 'block')
    : hit ? res('camera_inside_solid', false, `${name} is inside "${hit.b.name}" at ${r1(hit.t)} s, so the picture would show the inside of a solid wall. Move the camera outside it.`, 'block')
    : res('camera_inside_solid', true, 'The camera is not inside any solid object.'));

  // (b) the camera path goes through geometry (samples are joined by straight lines and tested against the walls)
  const cross = firstCrossing(world, solids, S);
  out.push(cross ? res('path_through_geometry', false, `${name} flies through a wall of "${cross.b.name}" around ${r1(cross.t)} s. Add a keyframe to steer it round, or lift it over the top.`, 'block')
    : res('path_through_geometry', true, 'The camera path does not go through any wall.'));

  // (c) the subject (people, vehicles, crowds) stays in frame for most of the shot
  const plan = buildCastPlan(world);
  if (!plan.length) out.push(res('subject_in_frame', true, 'There are no people or vehicles in the world, so there is nothing to keep in frame.'));
  else {
    let best = null, cover = null;
    const hiders = hidersOf(world);
    for (const m of plan) {
      const h = (m.height ?? SUBJECT_HEIGHT[m.kind] ?? 1.7) * (m.scale ?? 1);
      let n = 0;
      // MEASURED (docs/threshold-measurements.md): testing only the middle of the body called the starter shoot's own close-up (85 mm at 3.4 m, aimed at the head) "nobody in frame" and blocked it,
      // on every template. A subject is in frame when its head, middle or knees (0.9, 0.5 and 0.25 of its height) is.
      // A point behind a building, an imported model or rock does not count (shotcheck.mjs bodySeen). A crowd is in frame when one of its people is.
      let hidden = 0, wall = null;
      for (const s of S) {
        let shown = false, by = null;
        for (const at of bodiesAt(m, s.t)) { const r = bodySeen(s, at, h, hiders); if (r.pr) { shown = true; break; } by ??= r.hiddenBy; }
        if (shown) n++; else if (by) { hidden++; wall = by; }
      }
      // the person who would be in frame for long enough if nothing were in the way
      if (wall && (n + hidden) / S.length >= L.minInFrameFraction && (!cover || n + hidden > cover.would)) cover = { m, wall, would: n + hidden };
      const frac = n / S.length;
      if (!best || frac > best.frac) best = { frac, m };
    }
    const pct = Math.round(best.frac * 100);
    if (cover && best.frac < L.minInFrameFraction) out.push(res('subject_in_frame', false, `${cover.m.name} is hidden behind ${cover.wall.label} for most of this shot. Move the camera or the ${['person', 'crowd', 'vehicle'].includes(cover.m.kind) ? cover.m.kind : 'animal'}.`, best.frac === 0 ? 'block' : 'warn'));
    else if (best.frac === 0) out.push(res('subject_in_frame', false, `Nobody is ever in frame in this shot (best: ${best.m.name}). Aim the camera at the action, or this shot will show an empty scene.`, 'block'));
    else if (best.frac < L.minInFrameFraction) out.push(res('subject_in_frame', false, `The best-framed subject (${best.m.name}) is in frame for only ${pct}% of this shot. Aim the camera at them for longer.`, 'warn'));
    else out.push(res('subject_in_frame', true, `${best.m.name} is in frame for ${pct}% of the shot.`));
  }

  // (d) shot length against the engine's limits
  const secs = shot.end - shot.start, max = maxClipSeconds === undefined ? eng.maxClipSeconds.value : maxClipSeconds, engLabel = engineName ?? eng.name;   // maxClipSeconds / engineName: the page's send route can take longer clips than the engine's draft limit
  if (max !== null && secs > max + 1e-9) out.push(res('shot_length', false, `This shot is ${r1(secs)} s but ${engLabel} takes clips of ${max} s or less. Cut the shot shorter.`, 'block'));
  else if (secs < L.minShotSeconds) out.push(res('shot_length', false, `This shot is only ${r1(secs)} s. Under ${L.minShotSeconds} s is rarely worth paying for: make it longer or merge it into the next shot.`, 'warn'));
  else out.push(res('shot_length', true, `${r1(secs)} s is a fine length${max !== null ? ` (the engine takes up to ${max} s)` : ''}.`));

  // (e) lens / field of view in a sensible range
  let lo = Infinity, hi = -Infinity;
  for (const s of S) { lo = Math.min(lo, s.hfov); hi = Math.max(hi, s.hfov); }
  if (hi > L.maxHfov) out.push(res('lens_range', false, `The lens is very wide (up to ${Math.round(hi)} degrees across). Edges will look stretched. Use a longer lens (bigger mm number).`, 'warn'));
  else if (lo < L.minHfov) out.push(res('lens_range', false, `The lens is very long (as narrow as ${Math.round(lo)} degrees across). The scene will look flat and tiny details get lost. Use a shorter lens (smaller mm number).`, 'warn'));
  else out.push(res('lens_range', true, `The lens (${Math.round(lo)} to ${Math.round(hi)} degrees across) is in a sensible range.`));

  // (f) cut-to-cut jump: the camera before or after this shot looks at the same place from the opposite side
  const cuts = world?.layers?.shoot?.cuts ?? [];
  const flip = jumpBetween(world, cuts, cam, L);
  out.push(flip ? res('cut_jump', false, `The cut ${flip.where} turns the view around by about ${Math.round(flip.deg)} degrees while looking at the same place, which feels like a jump to the other side of the action. Move one camera to the same side as the other.`, 'warn')
    : res('cut_jump', true, 'No jarring cut to the opposite side of the action.'));

  // (g) very fast camera moves
  let top = 0;
  for (let i = 0; i + 1 < S.length; i++) { const d = Math.hypot(...S[i + 1].position.map((v, k) => v - S[i].position[k])), dt = S[i + 1].t - S[i].t; if (dt > 0) top = Math.max(top, d / dt); }
  out.push(top > L.maxCameraSpeed ? res('camera_speed', false, `The camera moves at up to ${Math.round(top)} m/s, faster than ${L.maxCameraSpeed} m/s. A video model will smear it. Slow it down or give it more time.`, 'warn')
    : res('camera_speed', true, `The camera moves at most ${r1(top)} m/s.`));
  return out;
}

const heading = (a, b) => (Math.atan2(b[0] - a[0], b[2] - a[2]) * 180) / Math.PI;   // degrees, direction camera looks on the ground
// How steeply a camera looks up or down, 0 (level) to 90 (straight up or down), from its position and target.
const pitch = (a, b) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); return d > 0 ? (Math.asin(Math.min(1, Math.abs(b[1] - a[1]) / d)) * 180) / Math.PI : 0; };
// DECISION (measured, docs/threshold-measurements.md): a camera that looks almost straight down (or up) has no real heading, because the ground direction it "faces" is set by a few
// centimetres of sideways offset: exactly above its target the heading reads 0, so a top-down shot next to a ground camera warned "turns the view around" on one side and not on the
// others, and 0.5 m off centre it moved to a different side. Past this angle a camera's heading is not compared. It is NOT a LIMITS entry on purpose: LIMITS is pinned by a test and
// this is a separate rule about when the heading means anything. 75 degrees: below it a 0.5 m sideways shift of a camera 8 m above its target turns the heading by at most 12 degrees (74),
// above it the same shift turns it 14 (76), 20 (80), 36 (85) and 74 (89) degrees, and 180 exactly overhead. Tighten it (lower number) if real top-down cuts still warn; never raise it to hide a warning.
export const TOP_DOWN_DEGREES = 75;
function jumpBetween(world, cuts, cam, L) {
  const stateAt = (cut, t) => { const c = cameraOf(world, cut.camera); if (!c || !c.keyframes?.length) return null; try { const s = rigPose(c, world, t); return { ...s, heading: heading(s.position, s.target), steep: pitch(s.position, s.target) > TOP_DOWN_DEGREES }; } catch { return null; } };
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i], b = cuts[i + 1];
    if (a.camera === cam.id && b.camera === cam.id) continue;
    if (a.camera !== cam.id && b.camera !== cam.id) continue;
    const sa = stateAt(a, a.end), sb = stateAt(b, b.start);
    if (!sa || !sb) continue;
    if (sa.steep || sb.steep) continue;   // a camera looking (almost) straight up or down has no heading to compare, see TOP_DOWN_DEGREES
    if (Math.hypot(sa.target[0] - sb.target[0], sa.target[2] - sb.target[2]) > L.samePlaceMetres) continue;
    let d = Math.abs(sa.heading - sb.heading) % 360; if (d > 180) d = 360 - d;
    if (d >= L.flipDegrees) return { deg: d, where: `at ${r1(b.start)} s` };
  }
  return null;
}

// What the panel needs: the failed results that stop a send, and a one-line summary.
export const blockers = (results) => results.filter((r) => !r.ok && r.severity === 'block');
export function summariseChecks(results) {
  const b = blockers(results).length, w = results.filter((r) => !r.ok && r.severity !== 'block').length;
  if (!b && !w) return 'All checks passed.';
  return `${b} problem${b === 1 ? '' : 's'} to fix before sending, ${w} warning${w === 1 ? '' : 's'}.`;
}
