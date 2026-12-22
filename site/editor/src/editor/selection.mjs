// Selection state: at most one selected item, identified by layer + id.
export function createSelection() {
  let sel = null;
  const listeners = new Set();
  const emit = () => { for (const f of listeners) f(sel && { ...sel }); };
  return {
    get: () => sel && { ...sel },
    select(layer, id) {
      if (typeof layer !== 'string' || typeof id !== 'string' || !layer || !id) throw new Error('select needs layer and id');
      if (sel && sel.layer === layer && sel.id === id) return;
      sel = { layer, id }; emit();
    },
    clear() { if (sel) { sel = null; emit(); } },
    isSelected: (layer, id) => !!sel && sel.layer === layer && sel.id === id,
    // Drop the selection if the item no longer exists in the world (after an undo or remove).
    reconcile(world) {
      if (sel && !world.layers[sel.layer]?.items.some((i) => i.id === sel.id)) { sel = null; emit(); }
    },
    subscribe(f) { listeners.add(f); return () => listeners.delete(f); },
  };
}
