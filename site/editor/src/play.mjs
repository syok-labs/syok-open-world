// Play: walking the scene at eye height. The same solid world as falling and colliding (physics.mjs), walked with the library's character
// controller. The library is passed in. Nothing here changes the world.
import { createWorld, bodyMaker, addScenery } from './physics.mjs';
import { AGENT } from './colliderkinds.mjs';
import { levelManifest } from './levelexport.mjs';

export const EYE = 1.6;
export const WALK_SPEED = 3, RUN_SPEED = 6;   // metres a second
const STEP = 1 / 60;

// A place to start walking: (x, z) if nothing solid is there, else the nearest free spot stepping back the way the walker came (yaw).
export function freeStart(world, x, z, yaw = 0) {
  const level = levelManifest(world);
  const boxes = level.ok ? level.manifest.colliders.filter((c) => c.shape === 'box') : [];
  const inside = (px, pz) => boxes.some((c) => {
    const a = ((c.rotationY ?? 0) * Math.PI) / 180, dx = px - c.center[0], dz = pz - c.center[2];
    const u = dx * Math.cos(a) - dz * Math.sin(a), v = dx * Math.sin(a) + dz * Math.cos(a);
    return Math.abs(u) < c.size[0] / 2 + AGENT.radius && Math.abs(v) < c.size[2] / 2 + AGENT.radius && c.center[1] - c.size[1] / 2 < AGENT.height;
  });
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

// from: { x, z, yaw } (yaw in radians; 0 looks towards -z). Returns { feet(), advance(input, seconds), dispose() } where input is
// { forward: -1..1, strafe: -1..1 (right is +), yaw, run }.
export function createWalk(J, world, from) {
  const temp = [], made = (o) => { temp.push(o); return o; };
  const { jolt, system, bodies } = createWorld(J);
  const groundAt = addScenery(J, made, bodyMaker(J, made, bodies), world, () => true, () => false);
  system.OptimizeBroadPhase();

  const radius = AGENT.radius, half = AGENT.height / 2 - radius;
  const settings = new J.CharacterVirtualSettings();
  // the capsule stands on the character's position, so that position is where the feet are
  const shape = new J.RotatedTranslatedShapeSettings(made(new J.Vec3(0, AGENT.height / 2, 0)), made(new J.Quat(0, 0, 0, 1)), new J.CapsuleShapeSettings(half, radius)).Create();
  settings.mShape = shape.Get();
  settings.mMaxSlopeAngle = (AGENT.maxSlopeDegrees * Math.PI) / 180;
  settings.mSupportingVolume = made(new J.Plane(made(new J.Vec3(0, 1, 0)), -radius));
  const walker = new J.CharacterVirtual(settings, made(new J.RVec3(from.x, groundAt(from.x, from.z) + 0.05, from.z)), made(new J.Quat(0, 0, 0, 1)), system);
  J.destroy(settings);

  const update = new J.ExtendedUpdateSettings();
  update.mStickToFloorStepDown = made(new J.Vec3(0, -0.4, 0));
  update.mWalkStairsStepUp = made(new J.Vec3(0, AGENT.stepUp, 0));
  const broad = new J.DefaultBroadPhaseLayerFilter(jolt.GetObjectVsBroadPhaseLayerFilter(), 1);
  const layer = new J.DefaultObjectLayerFilter(jolt.GetObjectLayerPairFilter(), 1);
  const body = new J.BodyFilter(), part = new J.ShapeFilter();
  const velocity = new J.Vec3(0, 0, 0);
  let falling = 0, left = 0;

  const feet = () => { const p = walker.GetPosition(); return [p.GetX(), p.GetY(), p.GetZ()]; };
  const step = ({ forward = 0, strafe = 0, yaw = 0, run = false }) => {
    const length = Math.hypot(forward, strafe), speed = (run ? RUN_SPEED : WALK_SPEED) / Math.max(1, length);
    const x = (-Math.sin(yaw) * forward + Math.cos(yaw) * strafe) * speed, z = (-Math.cos(yaw) * forward - Math.sin(yaw) * strafe) * speed;
    walker.UpdateGroundVelocity();
    falling = walker.GetGroundState() === J.EGroundState_OnGround ? 0 : falling - 9.81 * STEP;
    velocity.Set(x, falling, z);
    walker.SetLinearVelocity(velocity);
    walker.ExtendedUpdate(STEP, system.GetGravity(), update, broad, layer, body, part, jolt.GetTempAllocator());
  };

  return {
    feet,
    // Walks on for `seconds`, in fixed steps (at most a quarter of a second at once, so a paused tab does not jump).
    advance(input, seconds) {
      left = Math.min(0.25, left + Math.max(0, seconds));
      while (left >= STEP - 1e-9) { step(input); left -= STEP; }
      return feet();
    },
    dispose() {
      for (const o of [walker, update, broad, layer, body, part, velocity]) J.destroy(o);
      J.destroy(jolt);
      temp.forEach((o) => J.destroy(o));
    },
  };
}
