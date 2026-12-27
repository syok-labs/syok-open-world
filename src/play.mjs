// Play: walking the scene at eye height. The same solid world as falling and colliding (physics.mjs), walked with the library's character
// controller. Loose things are live here: the walker pushes them and can pick one up and put it down. People, animals, crowds and vehicles
// are solid and move along their routes. The library is passed in. Nothing here changes the world: kept() only says where things are.
import { createWorld, bodyMaker, addScenery, looseBody, turnFrom } from './physics.mjs';
import { AGENT } from './colliderkinds.mjs';
import { levelManifest } from './levelexport.mjs';
import { looseItems, turnVector } from './motion.mjs';
import { poseAt } from './editor/shoot-panel.mjs';
import { figureScale } from './look.mjs';
import { buildKind } from './kinds.mjs';

export const EYE = 1.6;
export const WALK_SPEED = 3, RUN_SPEED = 6;   // metres a second
const STEP = 1 / 60;
export const REACH = 1.8;                     // metres from the walker to the nearest side of a thing that can be picked up
export const LIFT = 1.6;                      // a thing wider or taller than this is too big to pick up (it can still be pushed)
const LIGHT = 60;                             // kilograms: the most a thing small enough to lift weighs in Play, so a walker can push it
const STRENGTH = 1200;                        // newtons the walker pushes with
const MAX_LIVE = 200;                         // more loose things than this stay where they are
const CARRY_TOP = 1.2;                        // metres above the feet: the top of what is carried (eyes are at EYE)
const MOVED = 0.15;                           // metres: a thing further than this from where it was placed has been moved

// ---- who is in the way: the cast as simple solid shapes ----
// plan = buildCastPlan(world), with .walk set on moving crowds by the page (walking.js). One entry for each body:
// { key, shape: 'capsule' | 'box', size: [radius, height] | [w, h, d], offset: [x, y, z] from the member's own spot }
export function castSolids(plan) {
  const out = [];
  for (const e of plan) {
    const k = e.scale ?? 1;
    const person = (key, s) => out.push({ key, shape: 'capsule', size: [0.25 * s, 1.7 * s], offset: [0, 0.85 * s, 0] });
    if (e.kind === 'crowd') e.people.forEach((p, i) => person(`${e.id}#${i}`, k));
    else if (e.kind === 'person') person(e.id, k * figureScale(e.look));
    else if (e.kind === 'vehicle') out.push({ key: e.id, shape: 'box', size: [1.8 * k, 1.7 * k, 4.2 * k], offset: [0, 0.85 * k, 0] });
    else {
      const parts = buildKind(e.kind) ?? [];
      if (!parts.length) continue;
      const lo = [0, 1, 2].map((i) => Math.min(...parts.map((p) => p.offset[i] - p.size[i] / 2)));
      const hi = [0, 1, 2].map((i) => Math.max(...parts.map((p) => p.offset[i] + p.size[i] / 2)));
      out.push({ key: e.id, shape: 'box', size: lo.map((v, i) => (hi[i] - v) * k), offset: lo.map((v, i) => ((v + hi[i]) / 2) * k) });
    }
  }
  return out;
}
// Where everyone is t seconds into Play: Map key -> { x, y, z, heading }, the same places the drawing puts them.
export function castPlaces(plan, t) {
  const out = new Map();
  for (const e of plan) {
    const p = poseAt(e, t);
    if (e.kind !== 'crowd') { out.set(e.id, { x: p.position[0], y: p.position[1], z: p.position[2], heading: p.heading }); continue; }
    const each = e.walk?.(t) ?? null;
    e.people.forEach((c, i) => {
      const own = each?.[i];
      const x = own ? own.x : p.position[0] + c.dx, z = own ? own.z : p.position[2] + c.dz;
      out.set(`${e.id}#${i}`, { x, y: e.ground ? e.ground(x, z) : p.position[1], z, heading: own ? own.heading : c.heading });
    });
  }
  return out;
}
const yawOf = (deg) => [0, Math.sin((deg * Math.PI) / 360), 0, Math.cos((deg * Math.PI) / 360)];
const middleOf = (solid, at) => {
  const a = (at.heading * Math.PI) / 180, [ox, oy, oz] = solid.offset;
  return [at.x + ox * Math.cos(a) + oz * Math.sin(a), at.y + oy, at.z - ox * Math.sin(a) + oz * Math.cos(a)];
};

// Solid boxes that stay put. A model standing in for a person walks with that person, so it is not one of them.
function fixedBoxes(world, without) {
  const still = { ...world, layers: { ...world.layers } };
  for (const l of ['ground', 'build']) still.layers[l] = { ...world.layers[l], items: world.layers[l].items.filter((i) => !without(i)) };
  const level = levelManifest(still);
  return level.ok ? level.manifest.colliders.filter((c) => c.shape === 'box') : [];
}
// Is (px, pz) within r of the footprint of box c?
const over = (c, px, pz, r) => {
  const a = ((c.rotationY ?? 0) * Math.PI) / 180, dx = px - c.center[0], dz = pz - c.center[2];
  const u = dx * Math.cos(a) - dz * Math.sin(a), v = dx * Math.sin(a) + dz * Math.cos(a);
  return Math.abs(u) < c.size[0] / 2 + r && Math.abs(v) < c.size[2] / 2 + r;
};

// A place to start walking: (x, z) if nothing solid is there, else the nearest free spot stepping back the way the walker came (yaw).
// `others` = [{ x, z, r }] adds circles to keep out of (the cast, where they stand at the start).
export function freeStart(world, x, z, yaw = 0, others = []) {
  const boxes = fixedBoxes(world, (i) => !!i.stand);
  const inside = (px, pz) => boxes.some((c) => over(c, px, pz, AGENT.radius) && c.center[1] - c.size[1] / 2 < AGENT.height)
    || others.some((o) => Math.hypot(px - o.x, pz - o.z) < o.r + AGENT.radius);
  for (let back = 0; back <= 60; back += 0.5) {
    const spot = (d) => ({ x: x + Math.sin(yaw) * d, z: z + Math.cos(yaw) * d });
    let p = spot(back);
    if (inside(p.x, p.z)) continue;
    // having stepped out of something, step a few metres further, so the first view is not just its wall
    for (let more = 0.5; back > 0 && more <= 5 && !inside(spot(back + more).x, spot(back + more).z); more += 0.5) p = spot(back + more);
    return p;
  }
  return { x, z };
}

// from: { x, z, yaw } (yaw in radians; 0 looks towards -z). `cast` = { solids: castSolids(plan), places: castPlaces(plan, 0) }.
// Returns { feet(), advance(input, seconds, places), things(), reach(yaw), pick(yaw), put(yaw), holding(), kept(), dispose() } where input is
// { forward: -1..1, strafe: -1..1 (right is +), yaw, run }.
export function createWalk(J, world, from, cast = { solids: [], places: new Map() }) {
  const temp = [], made = (o) => { temp.push(o); return o; };
  const { jolt, system, bodies } = createWorld(J);
  const add = bodyMaker(J, made, bodies);
  const loose = looseItems(world).slice(0, MAX_LIVE);
  const live = new Set(loose.map((t) => t.item));
  const without = (i) => live.has(i) || !!i.stand;
  const groundAt = addScenery(J, made, add, world, () => true, without);
  const boxes = fixedBoxes(world, without);

  // loose things: live bodies, built as for a shot
  const things = loose.map(({ layer, item }) => ({ layer, item, carried: false, ...looseBody(J, made, add, item, groundAt, (mass, [w, h]) => (Math.max(w, h) <= LIFT ? Math.min(mass, LIGHT) : mass)) }));

  // the cast: bodies that only go where their routes take them, and are solid to the walker and to loose things
  const movers = new Map();
  for (const solid of cast.solids) {
    const at = cast.places.get(solid.key);
    if (!at) continue;
    const shape = solid.shape === 'capsule'
      ? new J.CapsuleShapeSettings(Math.max(0.01, solid.size[1] / 2 - solid.size[0]), solid.size[0])
      : new J.BoxShapeSettings(made(new J.Vec3(...solid.size.map((v) => Math.max(0.05, v / 2)))), 0.02);
    const built = shape.Create();
    if (built.HasError()) continue;
    const settings = new J.BodyCreationSettings(built.Get(), made(new J.RVec3(...middleOf(solid, at))), made(new J.Quat(...yawOf(at.heading))), J.EMotionType_Kinematic, 1);
    const body = bodies.CreateBody(settings);
    bodies.AddBody(body.GetID(), J.EActivation_Activate);
    J.destroy(settings); J.destroy(shape);
    movers.set(solid.key, { solid, body });
  }
  system.OptimizeBroadPhase();

  const radius = AGENT.radius, half = AGENT.height / 2 - radius;
  const settings = new J.CharacterVirtualSettings();
  // the capsule stands on the character's position, so that position is where the feet are
  const shape = new J.RotatedTranslatedShapeSettings(made(new J.Vec3(0, AGENT.height / 2, 0)), made(new J.Quat(0, 0, 0, 1)), new J.CapsuleShapeSettings(half, radius)).Create();
  settings.mShape = shape.Get();
  settings.mMaxSlopeAngle = (AGENT.maxSlopeDegrees * Math.PI) / 180;
  settings.mMaxStrength = STRENGTH;
  settings.mSupportingVolume = made(new J.Plane(made(new J.Vec3(0, 1, 0)), -radius));
  const walker = new J.CharacterVirtual(settings, made(new J.RVec3(from.x, groundAt(from.x, from.z) + 0.05, from.z)), made(new J.Quat(0, 0, 0, 1)), system);
  J.destroy(settings);

  const update = new J.ExtendedUpdateSettings();
  update.mStickToFloorStepDown = made(new J.Vec3(0, -0.4, 0));
  update.mWalkStairsStepUp = made(new J.Vec3(0, AGENT.stepUp, 0));
  const broad = new J.DefaultBroadPhaseLayerFilter(jolt.GetObjectVsBroadPhaseLayerFilter(), 1);
  const layer = new J.DefaultObjectLayerFilter(jolt.GetObjectLayerPairFilter(), 1);
  const body = new J.BodyFilter(), part = new J.ShapeFilter();
  const velocity = new J.Vec3(0, 0, 0), target = new J.RVec3(0, 0, 0), turned = new J.Quat(0, 0, 0, 1), still = new J.Vec3(0, 0, 0);
  let falling = 0, left = 0, held = null;

  const feet = () => { const p = walker.GetPosition(); return [p.GetX(), p.GetY(), p.GetZ()]; };
  const step = ({ forward = 0, strafe = 0, yaw = 0, run = false }) => {
    const length = Math.hypot(forward, strafe), speed = (run ? RUN_SPEED : WALK_SPEED) / Math.max(1, length);
    const x = (-Math.sin(yaw) * forward + Math.cos(yaw) * strafe) * speed, z = (-Math.cos(yaw) * forward - Math.sin(yaw) * strafe) * speed;
    walker.UpdateGroundVelocity();
    falling = walker.GetGroundState() === J.EGroundState_OnGround ? 0 : falling - 9.81 * STEP;
    velocity.Set(x, falling, z);
    walker.SetLinearVelocity(velocity);
    walker.ExtendedUpdate(STEP, system.GetGravity(), update, broad, layer, body, part, jolt.GetTempAllocator());
    jolt.Step(STEP, 1);
    for (const t of things) {       // a thing that slipped through the ground is put back on it
      if (t.carried) continue;
      const c = t.body.GetCenterOfMassPosition(), ground = groundAt(c.GetX(), c.GetZ());
      if (c.GetY() >= ground - 0.05) continue;
      const p = t.body.GetPosition(), id = t.body.GetID();
      target.Set(p.GetX(), p.GetY() + ground - c.GetY() + t.height / 2, p.GetZ());
      bodies.SetPosition(id, target, J.EActivation_Activate);
      bodies.SetLinearVelocity(id, still);
    }
  };

  // ---- loose things ----
  const placeOf = (t) => {
    if (t.carried) return { position: t.at, turn: t.turn4 };
    const p = t.body.GetPosition(), q = t.body.GetRotation();
    return { position: [p.GetX(), p.GetY(), p.GetZ()], turn: [q.GetX(), q.GetY(), q.GetZ(), q.GetW()] };
  };
  const middle = (t) => { const { position, turn } = placeOf(t), arm = turnVector(turn, t.pivot); return position.map((v, k) => v + arm[k]); };
  const ahead = (yaw) => [-Math.sin(yaw), -Math.cos(yaw)];
  // The nearest thing in front that the walker can reach: { thing, big } or null.
  const near = (yaw) => {
    const [x, y, z] = feet(), [fx, fz] = ahead(yaw);
    let best = null;
    for (const t of things) {
      if (t.carried) continue;
      const c = middle(t), dx = c[0] - x, dz = c[2] - z, d = Math.hypot(dx, dz), gap = d - t.wide / 2;
      if (gap > REACH || c[1] < y - 0.5 || c[1] > y + 2.2 || (gap > 0.6 && (dx * fx + dz * fz) / (d || 1) < 0.6)) continue;
      const big = Math.max(t.wide, t.height) > LIFT;
      // a thing that can be lifted is chosen before one that cannot
      if (!best || (best.big && !big) || (best.big === big && gap < best.gap)) best = { thing: t, big, gap };
    }
    return best;
  };
  const nameOf = (t) => (t.item.name ?? t.item.kind).replace(/_/g, ' ');
  // Where the carried thing is drawn: in front of the walker with its top below the eyes, so the way ahead stays in sight.
  const carry = (yaw) => {
    if (!held) return;
    const [x, y, z] = feet(), [fx, fz] = ahead(yaw), d = radius + held.wide / 2 + 0.6, spin = (yaw - held.yaw) / 2;
    const s = Math.sin(spin), c = Math.cos(spin), [, qy, , qw] = held.turn;
    held.turn4 = [0, qy * c + qw * s, 0, qw * c - qy * s];
    held.at = [x + fx * d, y + CARRY_TOP - held.height - held.low, z + fz * d];
  };
  const wake = () => { for (const t of things) if (!t.carried) bodies.ActivateBody(t.body.GetID()); };
  // A free spot in front to set the held thing down: [x, y, z] of its origin, or null.
  const spotFor = (yaw) => {
    const [x, y, z] = feet(), [fx, fz] = ahead(yaw), r = held.wide / 2, top = (c) => c.center[1] + c.size[1] / 2;
    for (const extra of [0.2, 0.5, 0]) {
      const d = radius + r + extra, px = x + fx * d, pz = z + fz * d;
      // not through a wall: nothing taller than a table between the walker and the spot
      let wall = false;
      for (let s = 0.2; s <= d + 1e-9 && !wall; s += 0.2) wall = boxes.some((c) => over(c, x + fx * s, z + fz * s, 0.02) && top(c) > y + 1.1 && c.center[1] - c.size[1] / 2 < y + AGENT.height);
      if (wall) continue;
      let rest = groundAt(px, pz);
      let blocked = false;
      for (const c of boxes) {
        if (!over(c, px, pz, r * 0.9) || c.center[1] - c.size[1] / 2 > y + 1.5) continue;
        if (top(c) > y + 1.1) blocked = true; else rest = Math.max(rest, top(c));
      }
      for (const t of things) {
        if (t.carried) continue;
        const c = middle(t);
        if (Math.hypot(c[0] - px, c[2] - pz) < r + t.wide / 2) rest = Math.max(rest, c[1] + t.height / 2);
      }
      for (const { solid, body: other } of movers.values()) {
        const p = other.GetPosition(), size = solid.shape === 'capsule' ? solid.size[0] : Math.min(solid.size[0], solid.size[2]) / 2;
        if (Math.hypot(p.GetX() - px, p.GetZ() - pz) < r + size) blocked = true;
      }
      if (!blocked && rest <= y + 1.1) return [px, rest - held.low + 0.02, pz];
    }
    return null;
  };

  return {
    feet,
    // Walks on for `seconds`, in fixed steps (at most a quarter of a second at once, so a paused tab does not jump). `places` is where the
    // cast is at the end of this time.
    advance(input, seconds, places) {
      left = Math.min(0.25, left + Math.max(0, seconds));
      let steps = 0;
      for (let t = left; t >= STEP - 1e-9; t -= STEP) steps++;
      if (steps && places) {
        for (const [key, { solid, body: other }] of movers) {
          const at = places.get(key);
          if (!at) continue;
          target.Set(...middleOf(solid, at)); turned.Set(...yawOf(at.heading));
          bodies.MoveKinematic(other.GetID(), target, turned, steps * STEP);
        }
      }
      while (left >= STEP - 1e-9) { step(input); left -= STEP; }
      carry(input.yaw ?? 0);
      return feet();
    },
    // every loose thing as it is now: { layer, id, position of its origin, turn from the way it was placed, carried }
    things: () => things.map((t) => { const p = placeOf(t); return { layer: t.layer, id: t.item.id, position: p.position, turn: turnFrom(p.turn, t.turn), carried: t.carried }; }),
    count: () => things.length,
    holding: () => (held ? { id: held.item.id, name: nameOf(held) } : null),
    // what pick(yaw) would take: { id, name, big } or null
    reach(yaw) { if (held) return null; const n = near(yaw); return n ? { id: n.thing.item.id, name: nameOf(n.thing), big: n.big } : null; },
    pick(yaw) {
      if (held) return { ok: false, message: `You are already holding the ${nameOf(held)}.` };
      const n = near(yaw);
      if (!n) return { ok: false, message: 'Walk up to a loose thing and face it, then pick it up.' };
      if (n.big) return { ok: false, message: `The ${nameOf(n.thing)} is too big to pick up. Walk into it to push it.` };
      held = n.thing; held.yaw = yaw; held.turn = [0, held.turn[1], 0, held.turn[3]]; held.carried = true;
      bodies.RemoveBody(held.body.GetID());
      wake(); carry(yaw);
      return { ok: true, message: `Picked up the ${nameOf(held)}.` };
    },
    put(yaw) {
      if (!held) return { ok: false, message: 'You are not holding anything.' };
      const spot = spotFor(yaw);
      if (!spot) return { ok: false, message: 'There is no room to put it down here. Turn or step back.' };
      carry(yaw);
      const t = held, id = t.body.GetID(), name = nameOf(t);
      held = null; t.carried = false;
      target.Set(...spot); turned.Set(...t.turn4);
      bodies.SetPositionAndRotation(id, target, turned, J.EActivation_Activate);
      bodies.AddBody(id, J.EActivation_Activate);
      bodies.SetLinearAndAngularVelocity(id, still, still);
      return { ok: true, message: `Put down the ${name}.` };
    },
    // The things that are not where they were placed, standing upright where they lie now: [{ layer, id, position, rotationY }].
    kept() {
      const out = [], r2 = (v) => Math.round(v * 100) / 100 || 0;
      for (const t of things) {
        if (t.carried) continue;
        const { turn } = placeOf(t), change = turnFrom(turn, t.turn), c = middle(t), was = turnVector(t.turn, t.pivot).map((v, k) => v + t.from[k]);
        if (Math.hypot(...c.map((v, k) => v - was[k])) < MOVED) continue;
        // how far it has turned about the upright axis, read from whichever of its level axes still lies most level
        const flat = [[1, 0, 0], [0, 0, 1]].map((axis) => ({ axis, now: turnVector(change, axis) })).sort((a, b) => Math.abs(a.now[1]) - Math.abs(b.now[1]))[0];
        const yawed = ((Math.atan2(flat.now[0], flat.now[2]) - Math.atan2(flat.axis[0], flat.axis[2])) * 180) / Math.PI;
        const low = t.body.GetWorldSpaceBounds().mMin.GetY();
        out.push({ layer: t.layer, id: t.item.id, position: [r2(c[0]), r2(Math.max(low, groundAt(c[0], c[2])) - t.low), r2(c[2])], rotationY: r2((((t.item.rotationY ?? 0) + yawed) % 360 + 360) % 360) });
      }
      return out;
    },
    dispose() {
      if (held) bodies.AddBody(held.body.GetID(), J.EActivation_DontActivate);   // so it is freed with the rest
      for (const o of [walker, update, broad, layer, body, part, velocity, target, turned, still]) J.destroy(o);
      J.destroy(jolt);
      temp.forEach((o) => J.destroy(o));
    },
  };
}
