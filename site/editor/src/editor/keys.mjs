// Keyboard shortcuts as a pure function: a key event description in, an action (or null) out.
// ev: { key, ctrlKey, metaKey, shiftKey, altKey }. ctx: { typing, hasSelection, step }.
// `typing` is true when the focus is in a text box, list or slider, where the keys keep their normal job.
export const DEFAULT_STEP = 1;      // metres per arrow press
export const BIG_STEP = 5;          // with Shift held

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export function keyAction(ev, { typing = false, hasSelection = false, step = DEFAULT_STEP } = {}) {
  if (!ev || typeof ev.key !== 'string' || typing) return null;
  const mod = !!(ev.ctrlKey || ev.metaKey);
  const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
  if (mod && !ev.altKey) {
    if (k === 'z') return { type: ev.shiftKey ? 'redo' : 'undo' };
    if (k === 'y' && ev.ctrlKey && !ev.shiftKey) return { type: 'redo' };
    if (k === 'd' && !ev.shiftKey && hasSelection) return { type: 'duplicate' };   // only with something selected, so the browser keeps the key otherwise
    return null;
  }
  if (ev.altKey || mod) return null;
  if (!hasSelection) return null;
  if (k === 'Delete') return { type: 'delete' };
  const a = ARROWS[k];
  if (a) { const s = ev.shiftKey ? step * (BIG_STEP / DEFAULT_STEP) : step; return { type: 'move', dx: a[0] * s, dz: a[1] * s }; }
  return null;
}

// True for elements where typing, choosing or sliding must keep the keys.
export function isTypingTarget(el) {
  if (!el) return false;
  const tag = String(el.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') return true;
  return el.isContentEditable === true;
}
