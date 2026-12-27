// Falling and colliding, worked out once and written down (see motion.mjs). The Jolt library is passed in (the page loads it on first use,
// the tests load the same vendored file), so this module stays pure. Fixed time step, one thread, a new physics world for every bake and
// bodies added in world order: the same world gives the same numbers every time.
import { buildKind } from './kinds.mjs';
import { levelManifest } from './levelexport.mjs';
import { digItems, digSurface, toWorld } from './dig.mjs';
import { TERRAIN_KIND, terrainMesh, sampleHeight, validateTerrain } from './terrain.mjs';
import { looseItems, motionKey, turnVector, MOTION_RATE, MOTION_VERSION, MAX_LOOSE, MAX_SECONDS } from './motion.mjs';

const STEP = 60;                 // physics steps a second
const DENSITY = 200;             // kilograms a cubic metre: about a packed wooden crate
const NEAR = 80;                 // solid things farther than this from every loose thing are not built
const rad = (d) => (d * Math.PI) / 180;
const r3 = (v) => Math.round(v * 1000) / 1000 || 0;
const r4 = (v) => Math.round(v * 10000) / 10000 || 0;

// q * conj(q0): how a thing has turned from the way it was placed (q0 is a turn about the vertical axis).
export const turnFrom = ([x, y, z, w], [, y0, , w0]) => [x * w0 + z * y0, y * w0 - w * y0, z * w0 - x * y0, w * w0 + y * y0];

export const partsOf = (item) => buildKind(item.kind, item.params).filter((p) => p.shape !== 'plane' && p.size.every((v) => v > 0.001));

// The convex shape of one part, as Jolt shape settings.
function partSettings(J, made, p) {
  const [w, h, d] = p.size.map((v) => Math.max(0.02, v)), [hx, hy, hz] = [w / 2, h / 2, d / 2];
  const round = Math.min(0.02, Math.min(hx, hy, hz) * 0.2);
  const even = (a, b) => Math.abs(a - b) <= Math.max(a, b) * 0.05;
  if (p.shape === 'box') return new J.BoxShapeSettings(made(new J.Vec3(hx, hy, hz)), round);
  if (p.shape === 'sphere' && even(w, h) && even(w, d)) return new J.SphereShapeSettings((hx + hy + hz) / 3);
  if (p.shape === 'cylinder' && even(w, d)) return new J.CylinderShapeSettings(hy, (hx + hz) / 2, round);
  const hull = new J.ConvexHullShapeSettings(), N = 12;
  const at = (x, y, z) => hull.mPoints.push_back(made(new J.Vec3(x, y, z)));
  const ring = (y, s) => { for (let i = 0; i < N; i++) at(Math.cos((i / N) * Math.PI * 2) * hx * s, y, Math.sin((i / N) * Math.PI * 2) * hz * s); };
  if (p.shape === 'cone') { ring(-hy, 1); at(0, hy, 0); } else if (p.shape === 'cylinder') { ring(-hy, 1); ring(hy, 1); }
  else { for (const a of [-60, -30, 0, 30, 60]) ring(Math.sin(rad(a)) * hy, Math.cos(rad(a))); at(0, hy, 0); at(0, -hy, 0); }
  return hull;
}

const volume = (p) => p.size[0] * p.size[1] * p.size[2] * (p.shape === 'box' ? 1 : p.shape === 'cone' ? 0.26 : p.shape === 'sphere' ? 0.52 : 0.79);

export function createWorld(J) {
  const settings = new J.JoltSettings();
  const pairs = new J.ObjectLayerPairFilterTable(2);      // layer 0: things that stay put, layer 1: loose things
  pairs.EnableCollision(0, 1); pairs.EnableCollision(1, 1);
  const broad = new J.BroadPhaseLayerInterfaceTable(2, 2);
  const layers = [new J.BroadPhaseLayer(0), new J.BroadPhaseLayer(1)];
  broad.MapObjectToBroadPhaseLayer(0, layers[0]); broad.MapObjectToBroadPhaseLayer(1, layers[1]);
  settings.mObjectLayerPairFilter = pairs;
  settings.mBroadPhaseLayerInterface = broad;
  settings.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(broad, 2, pairs, 2);
  const jolt = new J.JoltInterface(settings);
  J.destroy(settings);
  layers.forEach((l) => J.destroy(l));
  const system = jolt.GetPhysicsSystem();
  const tuning = system.GetPhysicsSettings();
  tuning.mPenetrationSlop = 0.002;                        // the usual 2 cm would show as things sunk into the floor
  system.SetPhysicsSettings(tuning);
  return { jolt, system, bodies: system.GetBodyInterface() };
}

// add(shapeSettings, position, turn, moving): one body. moving is null for a thing that stays put, else { mass, round }.
export function bodyMaker(J, made, bodies) {
  return (settings, position, turn, moving) => {
    const shape = settings.Create();
    if (shape.HasError()) throw new Error(shape.GetError().c_str());
    const body = new J.BodyCreationSettings(shape.Get(), made(new J.RVec3(...position)), made(new J.Quat(...turn)),
      moving ? J.EMotionType_Dynamic : J.EMotionType_Static, moving ? 1 : 0);
    body.mFriction = 0.6;
    body.mRestitution = 0.1;
    if (moving) {
      body.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia;
      body.mMassPropertiesOverride.mMass = moving.mass;
      body.mMotionQuality = J.EMotionQuality_LinearCast;
      body.mLinearDamping = moving.round ? 0.25 : 0.05;   // a ball would otherwise roll on for ever
      body.mAngularDamping = moving.round ? 0.4 : 0.2;
    }
    const created = bodies.CreateBody(body);
    bodies.AddBody(created.GetID(), moving ? J.EActivation_Activate : J.EActivation_DontActivate);
    J.destroy(body);
    J.destroy(settings);
    return created;
  };
}

// The ground and the solid things: the same collision boxes the level export and the shot checks use. `near(x, z, reach)` says what to
// build, `without(item)` which things to leave out. Returns groundAt(x, z).
export function addScenery(J, made, add, world, near, without) {
  const terrain = (world.layers.ground?.items ?? []).find((i) => i.kind === TERRAIN_KIND && !validateTerrain(i)) ?? null;
  const [tx, ty, tz] = terrain?.position ?? [0, 0, 0];
  const span = terrain ? (terrain.size - 1) * terrain.cell : 0;
  const onTerrain = (x, z) => terrain && x >= tx && x <= tx + span && z >= tz && z <= tz + span;
  const groundAt = (x, z) => (onTerrain(x, z) ? ty + sampleHeight(terrain, x - tx, z - tz) : 0);

  const slab = (cx, cz, hx, hz) => add(new J.BoxShapeSettings(made(new J.Vec3(hx, 0.5, hz)), 0.02), [cx, -0.5, cz], [0, 0, 0, 1], null);

  // the ground: flat at height 0, and inside the terrain rectangle the terrain itself
  const FAR = 1000;
  if (!terrain) slab(0, 0, FAR, FAR);
  else {
    slab(tx - FAR / 2, tz, FAR / 2, FAR); slab(tx + span + FAR / 2, tz, FAR / 2, FAR);
    slab(tx + span / 2, tz - FAR / 2, span / 2, FAR / 2); slab(tx + span / 2, tz + span + FAR / 2, span / 2, FAR / 2);
    const mesh = terrainMesh(terrain), list = new J.TriangleList();
    const point = (i) => made(new J.Vec3(mesh.positions[i * 3] + tx, mesh.positions[i * 3 + 1] + ty, mesh.positions[i * 3 + 2] + tz));
    for (let i = 0; i < mesh.indices.length; i += 3) list.push_back(made(new J.Triangle(point(mesh.indices[i]), point(mesh.indices[i + 1]), point(mesh.indices[i + 2]))));
    add(new J.MeshShapeSettings(list), [0, 0, 0], [0, 0, 0, 1], null);
    J.destroy(list);
  }

  // solid things: the same collision boxes the level export and the shot checks use, without what was asked to be left out
  const still = { ...world, layers: { ...world.layers } };
  for (const l of ['ground', 'build']) still.layers[l] = { ...world.layers[l], items: world.layers[l].items.filter((i) => !without(i)) };
  const level = levelManifest(still);
  const rocks = digItems(still);
  for (const c of level.ok ? level.manifest.colliders : []) {
    if (rocks.some((r) => c.source === `build/${r.id}`)) continue;   // a rock block is its real surface, below, not the boxes
    if (c.shape !== 'box' || !near(c.center[0], c.center[2], Math.hypot(c.size[0], c.size[2]) / 2)) continue;
    const half = c.size.map((v) => Math.max(0.02, v / 2)), a = rad(c.rotationY ?? 0) / 2;
    add(new J.BoxShapeSettings(made(new J.Vec3(...half)), Math.min(0.02, Math.min(...half) * 0.2)), c.center, [0, Math.sin(a), 0, Math.cos(a)], null);
  }
  // rock blocks: the carved surface itself, so a thing or a walker can go into a cave or end up on top of the rock
  for (const rock of rocks) {
    if (!near(rock.position[0], rock.position[2], Math.hypot(rock.size[0], rock.size[2]) / 2)) continue;
    const mesh = digSurface(rock);
    if (!mesh.indices.length) continue;
    const list = new J.TriangleList();
    const point = (i) => made(new J.Vec3(...toWorld(rock, mesh.positions[i * 3], mesh.positions[i * 3 + 1], mesh.positions[i * 3 + 2])));
    for (let i = 0; i < mesh.indices.length; i += 3) list.push_back(made(new J.Triangle(point(mesh.indices[i]), point(mesh.indices[i + 1]), point(mesh.indices[i + 2]))));
    add(new J.MeshShapeSettings(list), [0, 0, 0], [0, 0, 0, 1], null);
    J.destroy(list);
  }
  // a hill marker is not a wall for a walker, but a ball has to roll down it: its mound is solid here
  for (const item of world.layers.ground?.items ?? []) {
    if (item.kind !== 'hill_marker') continue;
    const [x = 0, y = 0, z = 0] = item.position ?? [];
    for (const p of partsOf(item)) if (near(x, z, p.size[0] / 2)) add(partSettings(J, made, p), [x + p.offset[0], y + p.offset[1], z + p.offset[2]], [0, 0, 0, 1], null);
  }
  return groundAt;
}

// One loose thing as a body whose origin is the item's origin: baking a shot and walking in Play (play.mjs) build the same one.
// `weigh(mass, size)` may give another mass. Returns what both need to know about it.
export function looseBody(J, made, add, item, groundAt, weigh = (mass) => mass) {
  const parts = partsOf(item), compound = new J.StaticCompoundShapeSettings();
  const none = made(new J.Quat(0, 0, 0, 1));
  for (const p of parts) compound.AddShape(made(new J.Vec3(...p.offset)), none, partSettings(J, made, p), 0);
  const low = Math.min(...parts.map((p) => p.offset[1] - p.size[1] / 2)), high = Math.max(...parts.map((p) => p.offset[1] + p.size[1] / 2));
  const wide = 2 * Math.max(...parts.map((p) => Math.max(Math.abs(p.offset[0]) + p.size[0] / 2, Math.abs(p.offset[2]) + p.size[2] / 2)));
  const [x = 0, y = 0, z = 0] = item.position ?? [];
  const a = rad(item.rotationY ?? 0) / 2, turn = [0, Math.sin(a), 0, Math.cos(a)];
  const from = [x, Math.max(y, groundAt(x, z) - low), z];             // a thing placed inside the ground starts on it
  const size = [wide, high - low];
  const mass = weigh(Math.min(5000, Math.max(1, DENSITY * parts.reduce((s, p) => s + volume(p), 0))), size);
  const round = parts.every((p) => p.shape === 'sphere');
  return { turn, from, pivot: [0, r3((low + high) / 2), 0], low, height: high - low, wide, round, body: add(compound, from, turn, { mass, round }) };
}

// Works out the motion for a shot of `seconds`. Returns { ok: true, motion } or { ok: false, message }; on false nothing is baked.
export function bakeMotion(J, world, seconds) {
  const loose = looseItems(world);
  if (!loose.length) return { ok: false, message: 'Nothing is marked loose, so there is nothing to make fall.' };
  if (loose.length > MAX_LOOSE) return { ok: false, message: `Falling works for at most ${MAX_LOOSE} loose things and this scene has ${loose.length}, so nothing was worked out.` };
  if (!(seconds > 0 && seconds <= MAX_SECONDS)) return { ok: false, message: `Falling works for shots up to ${MAX_SECONDS} seconds and this shot is ${r3(seconds)}, so nothing was worked out.` };

  const temp = [], made = (o) => { temp.push(o); return o; };
  const { jolt, system, bodies } = createWorld(J);
  try {
    const add = bodyMaker(J, made, bodies);
    // only what is near a loose thing is built
    const near = (x, z, reach) => loose.some(({ item }) => Math.hypot(x - (item.position?.[0] ?? 0), z - (item.position?.[2] ?? 0)) - reach < NEAR);
    const groundAt = addScenery(J, made, add, world, near, (item) => item.loose === true);

    // loose things: one body each, its origin where the item's origin is
    const things = loose.map(({ layer, item }) => ({ layer, item, ...looseBody(J, made, add, item, groundAt), frames: [] }));

    // pushes: higher things in a pushed pile go faster, so the pile topples instead of sliding
    const pushed = things.filter((t) => t.item.push);
    for (const t of pushed) {
      const pile = pushed.filter((o) => Math.hypot(o.from[0] - t.from[0], o.from[2] - t.from[2]) < 2.5).map((o) => o.from[1]);
      const bottom = Math.min(...pile), top = Math.max(...pile);
      const k = top - bottom > 0.05 ? 0.6 + (0.8 * (t.from[1] - bottom)) / (top - bottom) : 1;
      const [vx, vz] = t.item.push.map((v) => v * k);
      bodies.SetLinearVelocity(t.body.GetID(), made(new J.Vec3(vx, 0, vz)));
      if (!t.round) { const spin = 0.8 / Math.max(0.4, t.height); bodies.SetAngularVelocity(t.body.GetID(), made(new J.Vec3(vz * spin, 0, -vx * spin))); }
    }
    system.OptimizeBroadPhase();

    const sample = (t) => {
      const p = t.body.GetPosition(), origin = [p.GetX(), p.GetY(), p.GetZ()];
      const q = t.body.GetRotation(), turn = turnFrom([q.GetX(), q.GetY(), q.GetZ(), q.GetW()], t.turn);
      const arm = turnVector(turn, t.pivot);               // the pivot is on the upright axis, so the placed turn does not move it
      t.frames.push([...origin.map((v, k) => r3(v + arm[k])), ...turn.map(r4)]);
    };
    things.forEach(sample);
    const steps = Math.round(seconds * STEP), every = STEP / MOTION_RATE;
    for (let i = 1; i <= steps; i++) {
      jolt.Step(1 / STEP, 1);
      for (const t of things) {                 // a thing that slipped through the ground is put back on it
        const c = t.body.GetCenterOfMassPosition(), ground = groundAt(c.GetX(), c.GetZ());
        if (c.GetY() >= ground - 0.05) continue;
        const p = t.body.GetPosition(), id = t.body.GetID();
        bodies.SetPosition(id, made(new J.RVec3(p.GetX(), p.GetY() + ground - c.GetY() + t.height / 2, p.GetZ())), J.EActivation_Activate);
        bodies.SetLinearVelocity(id, made(new J.Vec3(0, 0, 0)));
      }
      if (i % every === 0 || i === steps) things.forEach(sample);
    }

    const tracks = things.map((t) => {
      let n = t.frames.length;       // a thing that has come to rest needs no more frames: the last one is held
      while (n > 1 && t.frames[n - 1].every((v, k) => v === t.frames[n - 2][k])) n--;
      return { layer: t.layer, id: t.item.id, pivot: t.pivot, frames: t.frames.slice(0, n).flat() };
    });
    return { ok: true, motion: { version: MOTION_VERSION, rate: MOTION_RATE, seconds, key: motionKey(world, seconds), tracks } };
  } finally {
    J.destroy(jolt);
    temp.forEach((o) => J.destroy(o));
  }
}
