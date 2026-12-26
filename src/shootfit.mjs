// Fits a starter camera to the world it is added to: when the shot checks would block where it stands (inside something solid, or flying
// through it), the whole move is shifted to the nearest clear place. The target, focal lengths, key times, shape of the move and height above
// the ground stay as they were. Pure and deterministic: a fixed search order, no randomness. A camera that is already clear is returned as it is.
import { placementClear } from './shotchecks.mjs';
import { pointInBuilding, segmentCrossesWall } from './shotcheck.mjs';
import { rigPose } from './camrig.mjs';
import { rockBetween, groundAt } from './dig.mjs';

const REACH = 60;          // metres further out than the camera started that are searched
const ANGLE_STEP = 15;     // degrees round the target
const ELBOW_ROOM = 0.5;    // metres a moved camera keeps from solid things, when a place with that much room exists
const r3 = (v) => Math.round(v * 1000) / 1000;

// Places for the first key, nearest to where it was first: the line from the target through the camera, and rings round the target.
function places([x, , z], [tx, , tz]) {
  const r0 = Math.hypot(x - tx, z - tz), a0 = Math.atan2(x - tx, z - tz), out = [];
  for (let dr = -Math.floor(r0 - 1); dr <= REACH; dr++) for (let k = -180 / ANGLE_STEP + 1; k <= 180 / ANGLE_STEP; k++) {
    const r = r0 + dr, a = a0 + (k * ANGLE_STEP * Math.PI) / 180;
    const dx = r3(tx + r * Math.sin(a) - x), dz = r3(tz + r * Math.cos(a) - z);
    if (dx || dz) out.push({ dx, dz, far: r3(Math.hypot(dx, dz)), k, dr });
  }
  return out.sort((p, q) => p.far - q.far || Math.abs(p.k) - Math.abs(q.k) || p.k - q.k || p.dr - q.dr);
}

// The camera with every key moved by (dx, dz), each as high above the ground as before.
const shifted = (world, cam, dx, dz) => ({ ...cam, keyframes: cam.keyframes.map((k) => {
  const [x, y, z] = k.position, nx = r3(x + dx), nz = r3(z + dz);
  return { ...k, position: [nx, r3(y + groundAt(world, nx, nz) - groundAt(world, x, z)), nz] };
}) });

// A clear place that is also a usable picture: a little room round the camera, and no wall or rock between it and what it looks at.
function open(world, cam, start, end, solids) {
  for (let i = 0; i <= 10; i++) {
    const { position: p, target } = rigPose(cam, world, start + ((end - start) * i) / 10);
    for (const [ox, oz] of [[ELBOW_ROOM, 0], [-ELBOW_ROOM, 0], [0, ELBOW_ROOM], [0, -ELBOW_ROOM]]) if (solids.some((b) => pointInBuilding([p[0] + ox, p[1], p[2] + oz], b))) return false;
    // what the camera looks at may itself be a solid thing (a house in the middle): that one does not hide it
    if (solids.some((b) => !pointInBuilding(target, b) && segmentCrossesWall(p, target, b))) return false;
    if (rockBetween(world, p, target)) return false;
  }
  return true;
}

// Only the solids that could matter to this move: those whose ground outline reaches the rectangle round its keys and what it looks at. The
// starter cameras have no camera feel, so they never leave that rectangle, and leaving the others out changes no answer; it keeps a big city quick.
function nearby(boxed, cam) {
  const pts = cam.keyframes.flatMap((k) => [k.position, k.target]), xs = pts.map((p) => p[0]), zs = pts.map((p) => p[2]);
  const x0 = Math.min(...xs) - ELBOW_ROOM, x1 = Math.max(...xs) + ELBOW_ROOM, z0 = Math.min(...zs) - ELBOW_ROOM, z1 = Math.max(...zs) + ELBOW_ROOM;
  return boxed.filter((b) => b.x1 >= x0 && b.x0 <= x1 && b.z1 >= z0 && b.z0 <= z1).map((b) => b.solid);
}
const boxOf = (solid) => { const xs = solid.ring.map((p) => p[0]), zs = solid.ring.map((p) => p[1]); return { solid, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }; };

// cut: { start, end }, when the camera is on screen. Returns the camera to add; the one given when it is clear, or when nothing clear was found
// (the shot check then still tells the person).
export function fitCamera(world, cam, cut, { solids, fps }) {
  const boxed = solids.map(boxOf);
  const clear = (c) => placementClear(world, c, cut.start, cut.end, { solids: nearby(boxed, c), fps });
  if (clear(cam)) return cam;
  const list = places(cam.keyframes[0].position, cam.keyframes[0].target);
  let plain = null;
  for (const { dx, dz } of list) {
    const moved = shifted(world, cam, dx, dz);
    if (open(world, moved, cut.start, cut.end, nearby(boxed, moved))) { if (clear(moved)) return moved; }
    else if (!plain && clear(moved)) plain = moved;
  }
  return plain ?? cam;
}
