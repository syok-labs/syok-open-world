// Crowds on the move: each person of a moving crowd walks for themself, keeping out of the others' way and going round things.
// Pure: no DOM, no network, no clock, no random. The Recast Navigation library and a built walking mesh (./navmesh.mjs createNavmesh)
// are passed in. Nothing is stored in the world: the crowd stays one cast item with one route, and where everyone is at time t is
// computed from it with a fixed step, so the same world gives the same picture every time.
import { AGENT } from './colliderkinds.mjs';
import { walkArea } from './navmesh.mjs';
import { poseAt } from './editor/shoot-panel.mjs';
import { buildKind } from './kinds.mjs';
import { isAnimalKind } from './kinds-animals.mjs';

export const STEP = 1 / 30;        // seconds per simulation step
const REACH = 1.2;                 // a route point is passed when a person is this close to their own version of it
const FAR = 12;                    // how far from a person's own spot walkable ground is looked for (their spot may be inside a building)
const LOOK = 60;                   // every this many steps (2 s) each person is asked: have you got anywhere?
const STALLED = 0.15;              // walking less than this share of the speed since last asked counts as no
const WALKS = [1, 3];              // metres a second the avoiding is done at: other route speeds are the same walk played slower or faster
const MOVING = 0.15;               // slower than this (at those speeds) is standing
const MAX_STEPS = 30 * 700;        // longer than the longest clip
const KEEP = 3;                    // every third step (a tenth of a second) is kept; in between, places are worked out from the two either side
const CHUNK = 128;                 // kept moments are stored this many to a block
const NEARBY = 6;                  // metres: somebody else still moving this close may yet make a person step aside

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// Everyone's own version of the route points: the point, plus the place they have in the crowd.
export function crowdPaths(entry) {
  return entry.people.map((c) => entry.route.points.map(([x, z]) => [x + c.dx, z + c.dz]));
}
export const crowdArea = (ww, entry) => walkArea(ww, crowdPaths(entry).flat());
// The text that changes exactly when the walk would (the mesh has its own key).
export const crowdKey = (entry) => JSON.stringify([entry.route.points, entry.route.speed, entry.route.start ?? 0, entry.scale, entry.people]);

// ---- everyone else: what a walking crowd keeps clear of ----
const CAR = { radius: 1.15, along: [-1.35, 0, 1.35] };   // the whitebox vehicle as three circles along its length
const BODY = 0.28;                                       // a person, at scale 1
function discsOf(e, t) {
  const p = poseAt(e, t), k = e.scale ?? 1;
  if (e.kind === 'crowd') {
    const each = e.walk?.(t);
    return e.people.map((c, i) => ({ x: each ? each[i].x : p.position[0] + c.dx, z: each ? each[i].z : p.position[2] + c.dz, r: BODY * k }));
  }
  const h = (p.heading * Math.PI) / 180, [x, , z] = p.position;
  if (e.kind === 'vehicle') return CAR.along.map((a) => ({ x: x + Math.sin(h) * a * k, z: z + Math.cos(h) * a * k, r: CAR.radius * k }));
  let r = BODY;
  if (isAnimalKind(e.kind)) r = Math.min(1.2, Math.max(0.15, Math.max(...buildKind(e.kind).map((q) => Math.abs(q.offset[2]))) * 0.7));
  return [{ x, z, r: r * k }];
}
// For a moving crowd of a cast plan: every person, animal and vehicle, every standing crowd, and the moving crowds listed before this one
// (they were worked out first, so it is this one that gives way). -> { key, at(t) -> [{ x, z, r }] }, or null when there is nobody else.
export function crowdObstacles(plan, entry) {
  const me = plan.indexOf(entry), list = plan.filter((e, i) => e !== entry && (e.kind !== 'crowd' || !e.route || i < me));
  if (!list.length) return null;
  // Is anybody's route still to be walked near one of these places { x, z } after time t?
  const coming = (t, places) => list.some((e) => {
    if (!e.route || t >= endOf(e)) return false;
    const spread = e.people ? Math.max(0, ...e.people.map((c) => Math.hypot(c.dx, c.dz))) : 0, line = e.route.points;
    return places.some((p) => line.some((a, i) => toSegment(p, a, line[i + 1] ?? a) < NEARBY + spread));
  });
  return { key: JSON.stringify(list.map((e) => [e.kind, e.base, e.route ?? 0, e.scale, e.people ? e.people.length : 0])), at: (t) => list.flatMap((e) => discsOf(e, t)), coming, end: Math.max(0, ...list.filter((e) => e.route).map(endOf)) };
}
const lengthOf = (points) => points.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);
const endOf = (e) => (e.route.start ?? 0) + lengthOf(e.route.points) / e.route.speed;   // when their route is walked
function toSegment(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz;
  const t = l > 0 ? Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / l)) : 0;
  return Math.hypot(p.x - a[0] - dx * t, p.z - a[1] - dz * t);
}

// -> { at(t), destroy() } where at(t) is an array with one { x, z, heading, speed, moving } per person, or null when the walk cannot be
// made (no walking map, or somebody's starting spot has no walkable ground near it): the crowd then moves as one block.
export function createCrowdWalk(lib, built, ww, entry, others = null) {
  if (!built?.ok || !entry.route || !entry.people?.length) return null;
  const radius = Math.min(0.6, Math.max(0.15, AGENT.radius * (isNum(entry.scale) ? entry.scale : 1)));
  const start = entry.route.start ?? 0;
  const speed = Math.min(WALKS[1], Math.max(WALKS[0], entry.route.speed)), rate = entry.route.speed / speed; // simulated seconds per second
  const paths = crowdPaths(entry);
  const onMesh = ([x, z]) => {
    const r = built.query.findClosestPoint({ x, y: ww.heightAt(x, z), z }, { halfExtents: { x: FAR, y: 4, z: FAR } });
    return r.success && r.polyRef && Math.hypot(r.point.x - x, r.point.z - z) <= FAR ? r.point : null;
  };
  const spots = paths.map((path) => onMesh(path[0]));
  if (spots.some((s) => !s)) return null;
  const extra = others ? others.at(start).length : 0;
  const crowd = new lib.Crowd(built.navMesh, { maxAgents: entry.people.length + extra, maxAgentRadius: Math.max(radius, extra ? 1.2 : 0) });
  const people = paths.map((path, i) => {
    const from = spots[i], own = { x: from.x, z: from.z, heading: entry.people[i].heading, speed: 0, moving: false };
    const agent = crowd.addAgent(from, { radius, height: AGENT.height, maxAcceleration: speed * 4, maxSpeed: speed,
      collisionQueryRange: radius * 10, pathOptimizationRange: radius * 30, separationWeight: 1, updateFlags: 31, obstacleAvoidanceType: 3 });
    return { own, agent: agent.agentIndex < 0 ? null : agent, path, next: 0, goal: null, seen: [from.x, from.z] };
  });
  // Sets off for the next route point that has walkable ground near it. `goal` is that walkable spot (a point inside a building is not).
  const head = (p) => {
    while (p.next < p.path.length - 1) {
      p.goal = onMesh(p.path[++p.next]);
      if (p.goal) { p.agent.requestMoveTarget(p.goal); return; }
    }
  };
  // The others stand in the crowd's world as agents that are moved by hand, so people see them coming and step round them.
  const ghosts = Array.from({ length: extra }, () => crowd.addAgent(spots[0], { radius: 0.3, height: AGENT.height, maxAcceleration: 0, maxSpeed: 0, collisionQueryRange: 1, pathOptimizationRange: 1, separationWeight: 0, updateFlags: 0 }));
  const timeAt = (k) => start + (k * STEP) / rate;
  const place = (discs, before) => ghosts.forEach((g, i) => {
    const d = discs[i], was = before?.[i] ?? d;
    if (!d || g.agentIndex < 0) return;
    const v = [(d.x - was.x) / STEP, 0, (d.z - was.z) / STEP], a = g.raw;
    a.params.set_radius(Math.min(1.2, d.r));
    [d.x, ww.heightAt(d.x, d.z), d.z].forEach((n, j) => a.set_npos(j, n));
    v.forEach((n, j) => { a.set_vel(j, n); a.set_dvel(j, n); a.set_nvel(j, n); });
  });
  // Nobody ever stands inside another body: whoever is still too close is stepped back to the edge.
  const clearOf = (p, discs) => {
    let moved = false;
    for (const d of discs) {
      const dx = p.own.x - d.x, dz = p.own.z - d.z, gap = Math.hypot(dx, dz), need = d.r + radius * 0.9;
      if (gap >= need) continue;
      const side = ((p.index % 2) * 2 - 1) / (gap || 1);
      p.own.x = gap > 0.05 ? d.x + (dx / gap) * need : d.x + need * side * (gap || 1);
      p.own.z = gap > 0.05 ? d.z + (dz / gap) * need : d.z;
      moved = true;
    }
    return moved;
  };
  let discs = others ? others.at(start) : [];
  people.forEach((p, i) => { p.index = i; if (others) clearOf(p, discs); });
  // What is kept: for each kept moment, x, z, heading and speed of everybody, in blocks of typed arrays.
  const n = people.length, blocks = [];
  let count = 0;
  const keep = () => {
    if (count % CHUNK === 0) blocks.push(new Float32Array(CHUNK * n * 4));
    const block = blocks[blocks.length - 1];
    let j = (count % CHUNK) * n * 4;
    for (const p of people) { block[j++] = p.own.x; block[j++] = p.own.z; block[j++] = p.own.heading; block[j++] = p.own.speed; }
    count++;
  };
  keep();
  // However it goes (somebody shut in, or pushed about for ever) the walk is over by then: twice the time the route takes and a minute more,
  // and never before the others have finished their own routes.
  const cap = Math.min(MAX_STEPS, KEEP * Math.ceil(Math.max((lengthOf(entry.route.points) / speed) * 2 + 60, others ? (others.end - start) * rate + 30 : 0) / STEP / KEEP));
  let over = false, begun = false, steps = 0, still = null;
  const finish = () => { if (!over) { over = true; crowd.destroy(); } };
  // Once everybody has arrived: is anybody else near them still moving, or going to?
  const disturbed = (now) => {
    const mine = people.map((p) => p.own);
    const close = now.filter((d) => mine.some((p) => Math.hypot(p.x - d.x, p.z - d.z) < NEARBY + d.r));
    const before = still;
    still = close.map((d) => `${d.x.toFixed(2)},${d.z.toFixed(2)}`).join(';');
    return before !== still || others.coming(timeAt(steps), mine);
  };
  function step() {
    if (!begun) { begun = true; for (const p of people) if (p.agent) head(p); }
    steps++;
    let now = discs;
    if (others) { now = others.at(timeAt(steps)); place(now, discs); }
    crowd.update(STEP);
    const ask = steps % LOOK === 0;
    let arrived = ask;
    for (const p of people) {
      if (!p.agent) continue;
      const at = p.agent.position(), v = p.agent.velocity(), s = Math.hypot(v.x, v.z);
      p.own.x = at.x; p.own.z = at.z; p.own.speed = s; p.own.moving = s > MOVING;
      if (others && clearOf(p, now)) { p.agent.raw.set_npos(0, p.own.x); p.agent.raw.set_npos(2, p.own.z); }
      if (p.own.moving) p.own.heading = ((Math.atan2(v.x, v.z) * 180) / Math.PI + 360) % 360;
      const stalled = ask && Math.hypot(at.x - p.seen[0], at.z - p.seen[1]) < speed * LOOK * STEP * STALLED;
      if (ask) p.seen = [at.x, at.z];
      const last = p.next >= p.path.length - 1;
      // on to the next point when this one is reached, or when the others (or a wall) have kept them from it for a while
      if (!last && ((p.goal && Math.hypot(at.x - p.goal.x, at.z - p.goal.z) < REACH) || stalled)) head(p);
      if (!last || !stalled) arrived = false;
    }
    discs = now;
    if (ask) { if (!arrived) still = null; else if (others && disturbed(now)) arrived = false; }
    const done = arrived || steps >= cap;
    if (done) for (const p of people) { p.own.speed = 0; p.own.moving = false; }
    if (steps % KEEP === 0) keep();
    if (done) finish();
  }
  return {
    // Moments are only ever added at the end, so asking for times in any order gives the same answers.
    at(t) {
      const k = Math.min(MAX_STEPS, Math.max(0, ((t - start) * rate) / STEP)) / KEEP, i = Math.floor(k), f = k - i;
      while (!over && count <= i + 1) step();
      const one = Math.min(i, count - 1), two = Math.min(i + 1, count - 1);
      const A = blocks[Math.floor(one / CHUNK)], B = blocks[Math.floor(two / CHUNK)], a = (one % CHUNK) * n * 4, b = (two % CHUNK) * n * 4;
      return people.map((_, m) => {
        const j = a + m * 4, q = b + m * 4;
        return { x: A[j] + (B[q] - A[j]) * f, z: A[j + 1] + (B[q + 1] - A[j + 1]) * f, heading: A[j + 2], speed: A[j + 3] * rate, moving: A[j + 3] > MOVING };
      });
    },
    // what is held, for the tests
    size: () => ({ moments: count, bytes: blocks.length * CHUNK * n * 16, over }),
    destroy: finish,
  };
}
