// "A character walks the level" over OUR data (Phase 7 proof shape), with no game engine. Pure, no dependencies, never throws on a bad route.
// The walker is a point with a radius and a height. It reads only the level manifest (src/levelexport.mjs): the collider boxes and walkable[0]
// (outline, agent numbers, slope mask) plus the height grid for its feet height. This is a simulation over the exported data, NOT a real engine run:
// it shows the data is consistent and usable, not that Godot or any other engine will treat it the same way.
//
// Rules, each with a stated number from manifest.walkable[0].agent (height 1.8, radius 0.3, stepUp 0.5, maxSlopeDegrees 45):
//   outside   the centre is outside the walkable outline
//   wall      the body (a cylinder of the radius, feet to feet + height) would overlap a collider box
//   step      the feet would rise or drop by more than stepUp in one move (stairs are climbed one step at a time; no jumping off a deck)
//   steep     the ground triangle under the centre is steeper than maxSlopeDegrees
//   hole      the ground triangle was cut out of the walkable data (a footprint, a pond)
// Standing on a box: when the body circle touches a box top no higher than feet + stepUp, the feet rise to that top (this is how stairs work).
// A box whose bottom is at or above feet + height is passed under (a bridge deck, an arch lintel).
import { groundHeight, triangleAt, triangleSlope, cellWalkable } from './walkgrid.mjs';

const EPS = 1e-6;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
function rot(x, z, deg) { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c + z * s, -x * s + z * c]; }
const inPoly = (p, poly) => { let c = false; for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) { const [xi, zi] = poly[i], [xk, zk] = poly[k]; if ((zi > p[1]) !== (zk > p[1]) && p[0] < ((xk - xi) * (p[1] - zi)) / (zk - zi) + xi) c = !c; } return c; };

// Distance in the footprint from (x, z) to a box (0 when inside).
export function footprintDistance(box, x, z) {
  const [lx, lz] = rot(x - box.center[0], z - box.center[2], -(box.rotationY || 0));
  return Math.hypot(Math.max(Math.abs(lx) - box.size[0] / 2, 0), Math.max(Math.abs(lz) - box.size[2] / 2, 0));
}

// terrain: the height grid item the manifest was made from (heights are not in the manifest), or null for flat ground at walkable[0].y.
export function createWalker(manifest, terrain = null) {
  const w = manifest?.walkable?.[0];
  if (!w || !w.agent) throw new Error('the manifest has no walkable area with an agent');
  const A = w.agent, slope = w.slope ?? null;
  const boxes = (manifest.colliders || []).filter((c) => c.shape === 'box');
  const groundY = (x, z) => (terrain && slope ? w.y + groundHeight(terrain, x - slope.origin[0], z - slope.origin[1]) : w.y);

  // Where the feet would be at (x, z) when standing at height y; the body-overlap check is separate.
  function feetAt(x, z, y) {
    let top = groundY(x, z), onBox = false;
    for (const b of boxes) {
      const t = b.center[1] + b.size[1] / 2, bot = b.center[1] - b.size[1] / 2;
      if (t <= y + A.stepUp + EPS && bot <= y + A.stepUp + EPS && footprintDistance(b, x, z) < A.radius - EPS && t > top) { top = t; onBox = true; }
    }
    return { y: top, onBox };
  }
  function hits(x, z, y) {
    for (const b of boxes) {
      const t = b.center[1] + b.size[1] / 2, bot = b.center[1] - b.size[1] / 2;
      if (y < t - EPS && y + A.height > bot + EPS && footprintDistance(b, x, z) < A.radius - EPS) return b;
    }
    return null;
  }
  // Try to move the feet from { x, y, z } to (x, z). { ok: true, pos } or { ok: false, reason, box? }.
  function tryMove(pos, x, z) {
    if (!isNum(x) || !isNum(z)) return { ok: false, reason: 'outside' };
    if (!inPoly([x, z], w.polygon)) return { ok: false, reason: 'outside' };
    const f = feetAt(x, z, pos.y);
    const b = hits(x, z, f.y); if (b) return { ok: false, reason: 'wall', box: b.id };
    if (Math.abs(f.y - pos.y) > A.stepUp + EPS) return { ok: false, reason: 'step' };
    if (slope && !f.onBox && !cellWalkable(slope, x, z)) {
      const t = triangleAt(terrain, x - slope.origin[0], z - slope.origin[1]);
      return { ok: false, reason: terrain && triangleSlope(terrain, t.i, t.j, t.tri) > A.maxSlopeDegrees + 1e-9 ? 'steep' : 'hole' };
    }
    return { ok: true, pos: { x, y: f.y, z } };
  }
  return { agent: A, tryMove, groundY, feetAt, hits };
}

// Walk from route[0] through the points in order, in moves of at most `step` metres (default 0.1, less than the radius so nothing is skipped over).
// Returns { reached, trace: [{x,y,z}...], blocked: null | { reason, waypoint, at:[x,z], box? } }. Stops at the first refused move.
export function walkRoute(walker, route, { step = 0.1 } = {}) {
  const trace = [];
  if (!Array.isArray(route) || route.length < 2 || !route.every((p) => Array.isArray(p) && p.length === 2 && p.every(isNum))) return { reached: false, trace, blocked: { reason: 'bad_route', waypoint: 0, at: [] } };
  const s = Math.min(Math.max(step, 0.01), walker.agent.radius / 2 + 1e-9);
  const y0 = walker.feetAt(route[0][0], route[0][1], walker.groundY(route[0][0], route[0][1])).y;
  let pos = { x: route[0][0], y: y0, z: route[0][1] };
  const bad = walker.hits(pos.x, pos.z, pos.y); if (bad) return { reached: false, trace, blocked: { reason: 'start_inside', waypoint: 0, at: [pos.x, pos.z], box: bad.id } };
  trace.push(pos);
  for (let k = 1; k < route.length; k++) {
    const [tx, tz] = route[k], len = Math.hypot(tx - pos.x, tz - pos.z), n = Math.max(1, Math.ceil(len / s));
    const sx = pos.x, sz = pos.z;
    for (let i = 1; i <= n; i++) {
      const r = walker.tryMove(pos, sx + ((tx - sx) * i) / n, sz + ((tz - sz) * i) / n);
      if (!r.ok) return { reached: false, trace, blocked: { reason: r.reason, waypoint: k, at: [pos.x, pos.z], ...(r.box ? { box: r.box } : {}) } };
      pos = r.pos; trace.push(pos);
    }
  }
  return { reached: true, trace, blocked: null };
}
