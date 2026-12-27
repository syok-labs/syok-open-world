// Shoots for the threshold measurements (docs/threshold-measurements.md): every one is built the way the app builds it, from a template in src/templates.mjs,
// cast made with addCastOps / addWaypointOps / setSpeedOps and cameras made with the same ops as the Shoot panel and the starter shoot. Nothing here is a fixture file.
import { createStore } from '../../src/editor/store.mjs';
import { buildTemplate, TEMPLATE_NAMES } from '../../src/templates.mjs';
import * as P from '../../src/editor/shoot-panel.mjs';
import { starterShootOps } from '../../src/recorder-ui.mjs';
import { shotsFromWorld } from '../../src/film.mjs';
import { runShotChecks, solidsOf } from '../../src/shotchecks.mjs';
import { pointInBuilding } from '../../src/shotcheck.mjs';
import { sampleCamera } from '../../src/shoot.mjs';
import { shapedGround } from '../../src/walkgrid.mjs';

export { TEMPLATE_NAMES };
const kf = (t, position, target, focalLength = 35) => ({ t, position, target, focalLength });
const add = (s, id, keyframes, extra = {}) => s.apply([{ op: 'add_camera', id, name: id, keyframes, ...extra }]);

// A free spot on the ground: the point nearest to (0,0) on a 2 m grid that is outside every solid box (the app's own solids) by at least 1.5 m.
export function freeSpot(world, from = [0, 0]) {
  const solids = solidsOf(world);
  // updated: why: the spot is tested at the height of the ground there, so a house on the castle's hill counts
  const ground = shapedGround(world), up = (x, z) => (ground ? ground(x, z) : 0) + 0.9;
  const clear = (x, z) => ![[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]].some(([dx, dz]) => solids.some((b) => pointInBuilding([x + dx, up(x, z), z + dz], b)));
  let best = null;
  for (let x = -40; x <= 40; x += 2) for (let z = -40; z <= 40; z += 2) if (clear(x, z)) { const d = Math.hypot(x - from[0], z - from[1]); if (!best || d < best.d) best = { d, p: [x, z] }; }
  return best.p;
}

// Starts a store from a template with one person standing at the free spot nearest the origin.
export function standing(template) {
  const s = createStore(buildTemplate(template));
  const at = freeSpot(s.getWorld());
  const r = P.addCastOps(s.getWorld(), 'person', { at }); s.apply(r.ops);
  return { s, at, id: r.id };
}
// One camera, one cut that covers the whole clip. Returns the checks for that shot.
export function check(s, camId, seconds, opts = {}) {
  if (!opts.keepCuts) s.apply([{ op: 'set_cut_list', cuts: [{ camera: camId, start: 0, end: seconds }], duration: seconds, fps: 24 }]);
  const w = s.getWorld(), shot = shotsFromWorld(w).find((x) => x.cameraId === camId);
  const { keepCuts, ...rest } = opts;
  return runShotChecks({ world: w, shot, ...rest });
}
// Numbers behind the rules for a camera over [0, seconds], measured with the same sampling the rules use (0.1 s).
export function measure(s, camId, seconds) {
  const cam = s.getWorld().layers.shoot.items.find((i) => i.id === camId);
  let top = 0, lo = Infinity, hi = -Infinity, prev = null;
  const n = Math.max(1, Math.ceil(seconds / 0.1));
  for (let i = 0; i <= n; i++) {
    const t = (seconds * i) / n, st = sampleCamera(cam, t);
    if (prev) top = Math.max(top, Math.hypot(...st.position.map((v, k) => v - prev.st.position[k])) / (t - prev.t));
    lo = Math.min(lo, st.hfov); hi = Math.max(hi, st.hfov); prev = { t, st };
  }
  return { speed: top, hfovMin: lo, hfovMax: hi };
}
export function inFrameFraction(results) { const m = /in frame for (\d+)%/.exec(results.find((r) => r.rule === 'subject_in_frame').message); return m ? Number(m[1]) / 100 : null; }

// Sensible shots, each a function (store, subject position [x,z]) -> { cam, seconds }. They aim at the person's chest height (1.4 m) from ground level 1.6 m
// the way a person using the 3D view would. 'face' aims at the head (1.65 m), as a close-up of a face does.
const away = (at, d, h, ang = 0) => [at[0] + Math.sin(ang) * d, h, at[1] + Math.cos(ang) * d];
const SHOTS = {
  static_medium: (s, at) => { add(s, 'c', [kf(0, away(at, 8, 1.6), [at[0], 1.2, at[1]]), kf(4, away(at, 8, 1.6), [at[0], 1.2, at[1]])]); return { cam: 'c', seconds: 4 }; },
  static_wide: (s, at) => { add(s, 'c', [kf(0, away(at, 20, 4), [at[0], 1, at[1]], 24), kf(5, away(at, 20, 4), [at[0], 1, at[1]], 24)]); return { cam: 'c', seconds: 5 }; },
  close_up_chest: (s, at) => { add(s, 'c', [kf(0, away(at, 3, 1.4), [at[0], 1.4, at[1]], 85), kf(3, away(at, 3, 1.4), [at[0], 1.4, at[1]], 85)]); return { cam: 'c', seconds: 3 }; },
  close_up_face: (s, at) => { add(s, 'c', [kf(0, away(at, 3, 1.65), [at[0], 1.65, at[1]], 85), kf(3, away(at, 3, 1.65), [at[0], 1.65, at[1]], 85)]); return { cam: 'c', seconds: 3 }; },
  dolly_in: (s, at) => { add(s, 'c', [kf(0, away(at, 12, 1.6), [at[0], 1.3, at[1]]), kf(4, away(at, 5, 1.6), [at[0], 1.3, at[1]])], { interpolation: 'ease' }); return { cam: 'c', seconds: 4 }; },
  orbit_90: (s, at) => { const k = []; for (let i = 0; i <= 6; i++) k.push(kf(i, away(at, 10, 1.7, (i / 6) * Math.PI / 2), [at[0], 1.2, at[1]])); add(s, 'c', k); return { cam: 'c', seconds: 6 }; },
  crane_up: (s, at) => { add(s, 'c', [kf(0, away(at, 14, 2), [at[0], 1, at[1]]), kf(5, away(at, 14, 14), [at[0], 1, at[1]])], { interpolation: 'ease' }); return { cam: 'c', seconds: 5 }; },
  zoom_in_only: (s, at) => { add(s, 'c', [kf(0, away(at, 10, 1.6), [at[0], 1.3, at[1]], 24), kf(4, away(at, 10, 1.6), [at[0], 1.3, at[1]], 100)]); return { cam: 'c', seconds: 4 }; },
};
// updated: why: people stand ON shaped ground now (the castle's hill), so these cameras measure their heights from the ground the subject stands on
const onGround = (shot) => (s, at) => {
  const up = shapedGround(s.getWorld())?.(at[0], at[1]) ?? 0, lift = (p) => [p[0], p[1] + up, p[2]];
  return shot({ ...s, apply: (ops) => s.apply(ops.map((o) => (o.keyframes ? { ...o, keyframes: o.keyframes.map((k) => ({ ...k, position: lift(k.position), target: lift(k.target) })) } : o))) }, at);
};
export const SENSIBLE = Object.fromEntries(Object.entries(SHOTS).map(([k, shot]) => [k, onGround(shot)]));
// A person who walks (2 waypoints, the app's 1.4 m/s) and a camera that follows at a fixed offset (tracking shot), or stays put (static watching a walk).
export function walkShot(s, id, { speed = 1.4, seconds = 6, follow = true, dir = [1, 0] } = {}) {
  const w = s.getWorld(), m = w.layers.cast.items.find((i) => i.id === id), [x, , z] = m.position;
  const len = speed * seconds;
  s.apply(P.addWaypointOps(s.getWorld(), id, [x, z])); s.apply(P.addWaypointOps(s.getWorld(), id, [x + dir[0] * len, z + dir[1] * len])); s.apply(P.setSpeedOps(s.getWorld(), id, speed));
  const side = [-dir[1] * 6, dir[0] * 6];
  // updated: why: a walker follows shaped ground (the castle's hill), so the camera's heights are measured from the ground too
  const ground = shapedGround(s.getWorld()), lift = (px, pz) => (ground ? ground(px, pz) : 0);
  const kf = (t, p, q) => ({ t, position: [p[0], p[1] + lift(x, z), p[2]], target: [q[0], q[1] + lift(q[0], q[2]), q[2]], focalLength: 35 });
  if (follow) add(s, 'c', [kf(0, [x + side[0], 1.6, z + side[1]], [x, 1.2, z]), kf(seconds, [x + dir[0] * len + side[0], 1.6, z + dir[1] * len + side[1]], [x + dir[0] * len, 1.2, z + dir[1] * len])]);
  else add(s, 'c', [kf(0, [x + side[0] * 1.5 - dir[0] * 0, 1.6, z + side[1] * 1.5], [x + dir[0] * len / 2, 1.2, z + dir[1] * len / 2]), kf(seconds, [x + side[0] * 1.5, 1.6, z + side[1] * 1.5], [x + dir[0] * len / 2, 1.2, z + dir[1] * len / 2])]);
  return { cam: 'c', seconds };
}
// The starter 3-camera shoot (src/recorder-ui.mjs) on a template world with a person at the origin if free.
export function starter(template) {
  const s = createStore(buildTemplate(template));
  const at = [0, 0];
  const r = P.addCastOps(s.getWorld(), 'person', { at }); s.apply(r.ops);
  s.apply(starterShootOps(s.getWorld()).ops);
  const w = s.getWorld();
  return { s, shots: shotsFromWorld(w).map((sh) => ({ cam: sh.cameraId, results: runShotChecks({ world: w, shot: sh }) })) };
}
export { add, kf };
