// Editor store: holds a world, applies operation batches, keeps undo/redo history.
// Each applied batch is exactly one undo step. Pure: no DOM, no three.js.
import { applyOperations } from '../ops.mjs';
import { validateWorld } from '../world.mjs';
import { copyPlain } from '../plaincopy.mjs';

export function createStore(initialWorld, { limit = 200 } = {}) {
  const errors = validateWorld(initialWorld);
  if (errors.length) throw new Error('invalid world: ' + errors.join('; '));
  let world = structuredClone(initialWorld);
  let past = [];
  let future = [];
  const listeners = new Set();
  let grouping = false, groupPushed = false; // inside a group (a brush stroke, a slider drag) only the first apply makes an undo step
  const emit = () => { for (const f of listeners) f(); };

  return {
    getWorld: () => copyPlain(world),
    // Applies a batch through ops.mjs. A refused batch changes nothing (no history entry).
    apply(ops, opts = {}) {
      if (!Array.isArray(ops) || ops.length === 0) throw new Error('ops must be a non-empty array');
      const next = applyOperations(world, ops, opts); // throws on any bad op
      if (!(grouping && groupPushed)) { past.push(world); if (past.length > limit) past.shift(); }
      if (grouping) groupPushed = true;
      world = next;
      future = [];
      emit();
      return copyPlain(world);
    },
    // Adds operations to the step just applied, with no undo step of its own (a walking route refined once the walking map has loaded).
    amend(ops, opts = {}) {
      world = applyOperations(world, ops, opts);
      future = [];
      emit();
      return copyPlain(world);
    },
    // Swaps in a whole other world as ONE undo step (used by "Restore" in the Library). Checked first; a bad world changes nothing.
    replace(next) {
      const errs = validateWorld(next);
      if (errs.length) throw new Error('invalid world: ' + errs.join('; '));
      past.push(world); if (past.length > limit) past.shift();
      grouping = false; groupPushed = false;
      world = structuredClone(next);
      future = [];
      emit();
      return copyPlain(world);
    },
    // beginGroup/endGroup: every apply between them joins one undo step (the step exists once the first apply succeeds).
    beginGroup() { grouping = true; groupPushed = false; },
    endGroup() { grouping = false; groupPushed = false; },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    undo() {
      if (!past.length) return false;
      grouping = false; groupPushed = false;
      future.push(world);
      world = past.pop();
      emit();
      return true;
    },
    redo() {
      if (!future.length) return false;
      grouping = false; groupPushed = false;
      past.push(world);
      world = future.pop();
      emit();
      return true;
    },
    historySize: () => ({ undo: past.length, redo: future.length }),
    // Read only, for replay: the world after each step still on the undo list, oldest first, the one on screen last. Changes nothing.
    history() {
      const steps = [...past, world];
      return { length: steps.length, at: (i) => copyPlain(steps[i]) };
    },
    subscribe(f) { listeners.add(f); return () => listeners.delete(f); },
  };
}
