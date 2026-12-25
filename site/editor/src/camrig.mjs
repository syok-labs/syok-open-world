// Scene Builder package P4 (camera feel): follow a person, handheld, gimbal. Pure: no DOM, no three.js, no network.
// World file: an optional `rig` on a camera item: { follow?: cast id, mode?: one of RIG_MODES, shake?: 0..1, smoothing?: 0..1, seed?: integer }.
// A camera without `rig` behaves as before. This module must not import shoot.mjs or ops.mjs (both import it).
// Seam stub: the field is checked and kept; applyRig changes nothing and the set_rig operation is refused.
export const RIG_MODES = Object.freeze(['tripod', 'handheld', 'gimbal']);
const FIELDS = ['follow', 'mode', 'shake', 'smoothing', 'seed'];
const unit = (v) => typeof v === 'number' && v >= 0 && v <= 1;

// Returns null when valid, otherwise a plain error message.
export function validateRig(rig) {
  if (!rig || typeof rig !== 'object' || Array.isArray(rig)) return 'rig must be an object';
  const u = Object.keys(rig).find((k) => !FIELDS.includes(k)); if (u) return `rig has an unknown field "${u}"`;
  if (rig.follow !== undefined && (typeof rig.follow !== 'string' || !rig.follow)) return 'rig follow must be a cast id';
  if (rig.mode !== undefined && !RIG_MODES.includes(rig.mode)) return `rig mode must be one of ${RIG_MODES.join(', ')}`;
  if (rig.shake !== undefined && !unit(rig.shake)) return 'rig shake must be 0..1';
  if (rig.smoothing !== undefined && !unit(rig.smoothing)) return 'rig smoothing must be 0..1';
  if (rig.seed !== undefined && !Number.isInteger(rig.seed)) return 'rig seed must be a whole number';
  return null;
}

// The camera's state at time t with its rig applied. followAt(t) gives the followed person's [x, y, z], or null.
export function applyRig(camera, state) { return state; }

// Internal operation set_rig (registered in ops.mjs). Return true when the op is well formed, or a reason string.
export function checkSetRig() { return 'not built yet'; }
export function applySetRig() {}
