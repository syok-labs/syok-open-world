// Fits a starter camera to the world it is added to. First it is aimed: where there are people, animals or vehicles, the whole camera is set
// round one of them instead of round the middle of the world (aimCamera); and it stands as high above the ground at its own spot as it would
// above flat ground. Then it is fitted (fitCamera): when the shot checks would block where it stands (inside something solid, or flying
// through it), the whole move is shifted to the nearest clear place. The target, focal lengths, key times, shape of the move and height above
// the ground stay as they were. Pure and deterministic: a fixed search order, no randomness. A camera that is already clear is returned as it is.
import { placementClear } from './shotchecks.mjs';
import { pointInBuilding, hidersOf, hiddenBehind, containing, SUBJECT_HEIGHT } from './shotcheck.mjs';
import { buildCastPlan, poseAt } from './editor/shoot-panel.mjs';
import { rigPose } from './camrig.mjs';
import { groundAt } from './dig.mjs';

const REACH = 60;          // metres further out than the camera started that are searched
const ANGLE_STEP = 15;     // degrees round the target
const ELBOW_ROOM = 0.5;    // metres a moved camera keeps from solid things, when a place with that much room exists
const r3 = (v) => Math.round(v * 1000) / 1000;

const ADULT = SUBJECT_HEIGHT.person;   // the starter cameras aim at heights made for a standing grown-up

// Who the starter shoot looks at, or null. The cast is the one the "in frame" rule of the shot checks looks at (buildCastPlan), and that rule is
// met by any ONE of them, so one is enough: the one nearest the middle of the world when the shoot starts (the first in the cast on a tie).
export function starterSubject(world) {
  let best = null, near = Infinity;
  for (const m of buildCastPlan(world)) {
    const [x, , z] = poseAt(m, 0).position, d = Math.hypot(x, z);
    if (d < near) { best = m; near = d; }
  }
  return best;
}

// The camera set round the subject: every key keeps its place beside what it looks at, measured from where the subject is at that key's time,
// so a walker is followed through the camera's own cut. Something shorter than a grown-up is aimed at proportionally lower, or a close-up
// would pass over a cat. With no subject the camera still looks at the middle of the world. Either way each key is as high above the ground
// where it stands as the fixed starter is above flat ground.
export function aimCamera(world, cam, subject) {
  const low = subject ? Math.min(1, ((subject.height ?? SUBJECT_HEIGHT[subject.kind] ?? ADULT) * (subject.scale ?? 1)) / ADULT) : 1;
  return { ...cam, keyframes: cam.keyframes.map((k) => {
    const [x, y, z] = k.position, [tx, ty, tz] = k.target, [sx, sy, sz] = subject ? poseAt(subject, k.t).position : [0, 0, 0];
    const nx = subject ? r3(x + sx) : x, nz = subject ? r3(z + sz) : z, ground = groundAt(world, nx, nz);
    return { ...k, position: [nx, ground ? r3(y + ground) : y, nz], target: subject ? [r3(tx + sx), r3(sy + ty * low), r3(tz + sz)] : [...k.target] };
  }) };
}

// The fixed starter cameras all stand in front of what they look at (towards +z), within 45 degrees of straight ahead. While every moved camera
// stays within FRONT degrees of that, no two of them are 120 degrees apart, so no cut turns the view around.
const FRONT = 55;
const inFront = (cam) => cam.keyframes.every(({ position: p, target: t }) => Math.abs(Math.atan2(p[0] - t[0], p[2] - t[2])) <= (FRONT * Math.PI) / 180);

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

// No wall, model or rock between the camera and what it looks at, at eleven moments of its cut: the same test as the shot checks
// (shotcheck.mjs hiddenBehind), so the starter shoot is not put where the checks would call its subject hidden.
function sees(world, cam, start, end, hiders) {
  for (let i = 0; i <= 10; i++) {
    const { position: p, target } = rigPose(cam, world, start + ((end - start) * i) / 10);
    // what the camera looks at may itself be a solid thing (a house in the middle): that one does not hide it
    const own = containing(hiders, target);
    if (hiddenBehind(own.size ? { ...hiders, solids: hiders.solids.filter((b) => !own.has(b.id)) } : hiders, p, target)) return false;
  }
  return true;
}

// A clear place that is also a usable picture: that view, and a little room round the camera.
function open(world, cam, start, end, solids, hiders) {
  for (let i = 0; i <= 10; i++) {
    const { position: p } = rigPose(cam, world, start + ((end - start) * i) / 10);
    for (const [ox, oz] of [[ELBOW_ROOM, 0], [-ELBOW_ROOM, 0], [0, ELBOW_ROOM], [0, -ELBOW_ROOM]]) if (solids.some((b) => pointInBuilding([p[0] + ox, p[1], p[2] + oz], b))) return false;
  }
  return sees(world, cam, start, end, hiders);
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
// (the shot check then still tells the person). With mustSee (the camera is aimed at somebody) a clear camera that has a wall in its way is moved
// too, when there is a clear place that sees them; otherwise it stays. Among the places that see, one on the front side comes first.
// `before` is the camera of the cut in front of this one ({ cam, end }). A place from which the cut would turn the view right round what both
// look at (the "cut jump" warning of the shot checks) is passed over while there is another.
const TURN_LIMIT = 110;   // degrees, a little inside the shot checks' flipDegrees
function turnsRound(world, before, cam, start) {
  if (!before) return false;
  const a = rigPose(before.cam, world, before.end), b = rigPose(cam, world, start);
  if (Math.hypot(a.target[0] - b.target[0], a.target[2] - b.target[2]) > 10) return false;
  const heading = (s) => (Math.atan2(s.position[0] - s.target[0], s.position[2] - s.target[2]) * 180) / Math.PI;
  const d = Math.abs(heading(a) - heading(b)) % 360;
  return Math.min(d, 360 - d) >= TURN_LIMIT;
}

export function fitCamera(world, cam, cut, { solids, fps, mustSee = false, before = null }) {
  const boxed = solids.map(boxOf), hiders = hidersOf(world);
  const clear = (c) => placementClear(world, c, cut.start, cut.end, { solids: nearby(boxed, c), fps });
  const turns = (c) => turnsRound(world, before, c, cut.start);
  const asItIs = clear(cam), seenAsItIs = asItIs && (!mustSee || sees(world, cam, cut.start, cut.end, hiders));
  if (seenAsItIs && !turns(cam)) return cam;
  const list = places(cam.keyframes[0].position, cam.keyframes[0].target);
  let plain = null, behind = null;
  for (const { dx, dz } of list) {
    const moved = shifted(world, cam, dx, dz);
    if (turns(moved)) continue;
    if (open(world, moved, cut.start, cut.end, nearby(boxed, moved), hiders)) { if (clear(moved)) { if (!mustSee || inFront(moved)) return moved; behind ??= moved; } }
    else if (!asItIs && !plain && clear(moved)) plain = moved;
  }
  if (behind) return behind;
  if (seenAsItIs) return cam;   // every other clear view turns round just as far: a jarring cut is better than a subject nobody sees
  return plain ?? (before ? fitCamera(world, cam, cut, { solids, fps, mustSee }) : cam);
}
