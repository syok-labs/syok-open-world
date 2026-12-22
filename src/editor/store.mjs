// Editor store: holds a world, applies operation batches, keeps undo/redo history.
// Each applied batch is exactly one undo step. Pure: no DOM, no three.js.
import { applyOperations } from '../ops.mjs';
import { validateWorld } from '../world.mjs';

export function createStore(initialWorld, { limit = 200 } = {}) {
  const errors = validateWorld(initialWorld);
  if (errors.length) throw new Error('invalid world: ' + errors.join('; '));
  let world = structuredClone(initialWorld);
  let past = [];
  let future = [];
  const listeners = new Set();
  const emit = () => { for (const f of listeners) f(); };

  return {
    getWorld: () => structuredClone(world),
    // Applies a batch through ops.mjs. A refused batch changes nothing (no history entry).
    apply(ops) {
      if (!Array.isArray(ops) || ops.length === 0) throw new Error('ops must be a non-empty array');
      const next = applyOperations(world, ops); // throws on any bad op
      past.push(world);
      if (past.length > limit) past.shift();
      world = next;
      future = [];
      emit();
      return structuredClone(world);
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    undo() {
      if (!past.length) return false;
      future.push(world);
      world = past.pop();
      emit();
      return true;
    },
    redo() {
      if (!future.length) return false;
      past.push(world);
      world = future.pop();
      emit();
      return true;
    },
    historySize: () => ({ undo: past.length, redo: future.length }),
    subscribe(f) { listeners.add(f); return () => listeners.delete(f); },
  };
}
