// Procedural cast animation: pose angles from time and the cast route. Nothing is stored, nothing is downloaded, no skeleton asset.
// animatePose(entry, t) takes a cast plan entry (src/editor/shoot-panel.mjs buildCastPlan: { id, route: { points, speed } | null }) and a time
// in seconds and returns the same numbers for the same inputs, always (no clock, no random). Angles are radians, bob is metres.
//   moving: true while the entry walks its route (stops at the end of the route, then idles)
//   legL, legR, armL, armR: swing about the hip or shoulder (x axis; positive = forward); legs and arms swing in opposition
//   bob: vertical offset of the body; lean: forward lean; sway: side roll
// Walking: stride rate follows the route speed (one full cycle per STRIDE metres, clamped), swing grows with speed up to a limit.
// Idle: slow breathing bob and a small arm drift. Each entry has its own phase from its id, so a crowd does not move in lockstep.
import { sampleRoute } from './routes.mjs';

export const STRIDE = 1.4;            // metres of travel per full walk cycle (two steps)
export const MIN_RATE = 0.5, MAX_RATE = 3; // cycles per second
export const MAX_LEG = 0.6, MAX_ARM = 0.5; // radians at full walking speed
export const FULL_SPEED = 1.5;        // m/s at which the swing reaches its maximum

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r6 = (n) => { const v = Math.round(n * 1e6) / 1e6; return v === 0 ? 0 : v; };

// 0..1 from a string (FNV-1a), the same every time.
export function phaseOf(id) {
  let h = 2166136261;
  for (const ch of String(id)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h / 4294967296;
}

// Pose from explicit inputs: moving, speed (m/s), t (s), phase (0..1).
export function poseAngles({ moving, speed = 0, t, phase = 0 }) {
  if (!Number.isFinite(t)) throw new Error('t must be a number');
  if (!moving) {
    const a = TAU * (t * 0.25 + phase);
    return { moving: false, legL: 0, legR: 0, armL: r6(0.05 * Math.sin(a)), armR: r6(-0.05 * Math.sin(a)), bob: r6(0.01 * Math.sin(a)), lean: 0, sway: r6(0.01 * Math.sin(a * 0.5)) };
  }
  const v = clamp(Number.isFinite(speed) ? speed : 0, 0, 100);
  const rate = clamp(v / STRIDE, MIN_RATE, MAX_RATE);
  const k = clamp(v / FULL_SPEED, 0.2, 1);
  const a = TAU * (rate * t + phase), s = Math.sin(a);
  return { moving: true, legL: r6(MAX_LEG * k * s), legR: r6(-MAX_LEG * k * s), armL: r6(-MAX_ARM * k * s), armR: r6(MAX_ARM * k * s),
    bob: r6(0.04 * k * Math.abs(Math.cos(a))), lean: r6(0.08 * k), sway: r6(0.03 * k * Math.sin(a)) };
}

// Pose of a cast plan entry at time t: walks while it is on its route, idles otherwise (no route, or the route has ended).
export function animatePose(entry, t, phase = phaseOf(entry?.id ?? '')) {
  if (!Number.isFinite(t)) throw new Error('t must be a number');
  const route = entry?.route;
  if (!route) return poseAngles({ moving: false, t, phase });
  const since = t - (route.start ?? 0), s = sampleRoute(route.points, route.speed, since);
  return poseAngles({ moving: since >= 0 && !s.done, speed: route.speed, t, phase });   // waiting for the start time: standing
}
