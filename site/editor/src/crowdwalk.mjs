// Crowds on the move: each person of a moving crowd walks for themself, keeping out of the others' way and going round things.
// Pure: no DOM, no network, no clock, no random. The Recast Navigation library and a built walking mesh (./navmesh.mjs createNavmesh)
// are passed in. Nothing is stored in the world: the crowd stays one cast item with one route, and where everyone is at time t is
// computed from it with a fixed step, so the same world gives the same picture every time.
import { AGENT } from './colliderkinds.mjs';
import { walkArea } from './navmesh.mjs';

export const STEP = 1 / 30;        // seconds per simulation step
const REACH = 1.2;                 // a route point is passed when a person is this close to their own version of it
const FAR = 12;                    // how far from a person's own spot walkable ground is looked for (their spot may be inside a building)
const LOOK = 60;                   // every this many steps (2 s) each person is asked: have you got anywhere?
const STALLED = 0.15;              // walking less than this share of the speed since last asked counts as no
const WALKS = [1, 3];              // metres a second the avoiding is done at: other route speeds are the same walk played slower or faster
const MOVING = 0.15;               // slower than this (at those speeds) is standing
const MAX_FRAMES = 30 * 700;       // longer than the longest clip

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// Everyone's own version of the route points: the point, plus the place they have in the crowd.
export function crowdPaths(entry) {
  return entry.people.map((c) => entry.route.points.map(([x, z]) => [x + c.dx, z + c.dz]));
}
export const crowdArea = (ww, entry) => walkArea(ww, crowdPaths(entry).flat());
// The text that changes exactly when the walk would (the mesh has its own key).
export const crowdKey = (entry) => JSON.stringify([entry.route.points, entry.route.speed, entry.route.start ?? 0, entry.scale, entry.people]);

// -> { at(t), destroy() } where at(t) is an array with one { x, z, heading, speed, moving } per person, or null when the walk cannot be
// made (no walking map, or somebody's starting spot has no walkable ground near it): the crowd then moves as one block.
export function createCrowdWalk(lib, built, ww, entry) {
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
  const crowd = new lib.Crowd(built.navMesh, { maxAgents: entry.people.length, maxAgentRadius: radius });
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
  const snapshot = () => people.map((p) => ({ ...p.own }));
  const frames = [snapshot()];
  let over = false, begun = false;
  const finish = () => { if (!over) { over = true; crowd.destroy(); } };
  function step() {
    if (!begun) { begun = true; for (const p of people) if (p.agent) head(p); }
    crowd.update(STEP);
    const ask = frames.length % LOOK === 0;
    let arrived = ask;
    for (const p of people) {
      if (!p.agent) continue;
      const at = p.agent.position(), v = p.agent.velocity(), s = Math.hypot(v.x, v.z);
      p.own.x = at.x; p.own.z = at.z; p.own.speed = s; p.own.moving = s > MOVING;
      if (p.own.moving) p.own.heading = ((Math.atan2(v.x, v.z) * 180) / Math.PI + 360) % 360;
      const stalled = ask && Math.hypot(at.x - p.seen[0], at.z - p.seen[1]) < speed * LOOK * STEP * STALLED;
      if (ask) p.seen = [at.x, at.z];
      const last = p.next >= p.path.length - 1;
      // on to the next point when this one is reached, or when the others (or a wall) have kept them from it for a while
      if (!last && ((p.goal && Math.hypot(at.x - p.goal.x, at.z - p.goal.z) < REACH) || stalled)) head(p);
      if (!last || !stalled) arrived = false;
    }
    frames.push(snapshot());
    if (arrived) { for (const f of frames.at(-1)) { f.speed = 0; f.moving = false; } finish(); }
  }
  return {
    // Steps are only ever added at the end, so asking for times in any order gives the same answers.
    at(t) {
      const k = Math.min(MAX_FRAMES - 1, Math.max(0, ((t - start) * rate) / STEP)), i = Math.floor(k), f = k - i;
      while (!over && frames.length <= i + 1) step();
      const a = frames[Math.min(i, frames.length - 1)], b = frames[Math.min(i + 1, frames.length - 1)];
      return a.map((p, n) => ({ x: p.x + (b[n].x - p.x) * f, z: p.z + (b[n].z - p.z) * f, heading: p.heading, speed: p.speed * rate, moving: p.moving }));
    },
    destroy: finish,
  };
}
