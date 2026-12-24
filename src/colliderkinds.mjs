// Several collision boxes per object kind (Phase 7). Pure, no dependencies, never changes its input.
// Replaces "one box around everything" for the kinds where that is wrong: an arch (doorway), stairs (steps), a bridge (open under the deck),
// a pier, a gazebo, a bus stop, a swing set, and a house (walls box plus a roof peak of two boxes).
// Every box is in the OBJECT's own frame (origin on the ground, y up): { min:[x,y,z], max:[x,y,z], approximate?: true }.
// The caller turns them into world boxes with the object's position and rotationY.
import { buildKind, ALIASES } from './kinds.mjs';

// The walker the navmesh and the holes assume. Stated, and written into the manifest as walkable[].agent.
export const AGENT = Object.freeze({ height: 1.8, radius: 0.3, stepUp: 0.5, maxSlopeDegrees: 45 });
export const MULTI_KINDS = Object.freeze(['arch', 'stairs', 'bridge', 'pier', 'gazebo', 'bus_stop', 'swing_set', 'house']);
// Cap per object, so one odd object cannot fill the collider list: the largest honest count is a 30-step stair.
export const MAX_BOXES_PER_OBJECT = 32;

const partBox = (p) => ({ min: [0, 1, 2].map((k) => p.offset[k] - p.size[k] / 2), max: [0, 1, 2].map((k) => p.offset[k] + p.size[k] / 2) });
// A part as boxes. A box is itself. A cylinder or sphere becomes its bounding box. A cone becomes two stacked boxes, each about the cone radius at the middle of its slice.
// Anything that is not a box is marked approximate.
function boxesOfPart(p) {
  if (p.shape === 'box') return [partBox(p)];
  if (p.shape !== 'cone') return [{ ...partBox(p), approximate: true }];
  const R = p.size[0] / 2, y0 = p.offset[1] - p.size[1] / 2, h = p.size[1] / 2;
  return [0.75, 0.25].map((f, n) => { const a = (R * f) / Math.SQRT2; return { min: [p.offset[0] - a, y0 + n * h, p.offset[2] - a], max: [p.offset[0] + a, y0 + (n + 1) * h, p.offset[2] + a], approximate: true }; });
}
const solid = (p) => p.size[0] > 0 && p.size[1] > 0 && p.size[2] > 0;
const scaled = (b, s, y0, y1) => {   // footprint of b scaled about its centre by s, between heights y0 and y1
  const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, hx = ((b.max[0] - b.min[0]) / 2) * s, hz = ((b.max[2] - b.min[2]) / 2) * s;
  return { min: [cx - hx, y0, cz - hz], max: [cx + hx, y1, cz + hz], approximate: true };
};
// Roof peak of a house: the cone sits on the walls and is wider than them, so two boxes inside the wall footprint. Measured in docs/phase7-game-export.md.
export const ROOF = Object.freeze({ lowerScale: 1, upperScale: 0.4 });

// Returns the list of boxes, or null when the kind is not one of MULTI_KINDS (the caller then uses one box around the solid parts).
export function localBoxes(kind, params) {
  const k = ALIASES[kind] ?? kind;
  if (!MULTI_KINDS.includes(k)) return null;
  let parts; try { parts = buildKind(k, params); } catch { return null; }
  let boxes;
  if (k === 'house') {
    const walls = partBox(parts[0]), roof = parts[1], top = walls.max[1], rh = roof.size[1];
    boxes = [walls, scaled(walls, ROOF.lowerScale, top, top + rh * 0.5), scaled(walls, ROOF.upperScale, top + rh * 0.5, top + rh)];
  } else if (k === 'swing_set') {
    boxes = parts.filter((p) => solid(p) && p.size[0] > 0.05).flatMap(boxesOfPart);   // the two thin chains are left out; frame, legs and seats stay
  } else {
    boxes = parts.filter(solid).flatMap(boxesOfPart);
  }
  boxes = boxes.filter((b) => [0, 1, 2].every((i) => b.max[i] - b.min[i] > 1e-9 && Number.isFinite(b.min[i]) && Number.isFinite(b.max[i])));
  if (!boxes.length) return null;
  return boxes.slice(0, MAX_BOXES_PER_OBJECT);
}

// Does this box stop a walker on the ground? Yes when the walker cannot step onto it (top above stepUp) and cannot pass under it (bottom below head height).
// Stairs are never a hole: the walker climbs them one step at a time (see src/levelwalk.mjs).
export function blocksWalker(box, kind) {
  if ((ALIASES[kind] ?? kind) === 'stairs') return false;
  return box.max[1] > AGENT.stepUp && box.min[1] < AGENT.height;
}
