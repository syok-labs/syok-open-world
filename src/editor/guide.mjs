// First-run guided tour: pure step logic. No DOM, no storage calls of its own (the page passes text in and out).
// A step is done only when the editor reports that the real thing happened (a template started, an object selected, ...).
export const GUIDE_KEY = 'guide'; // stored by the page as "syok-open-world:guide" through the localStorage adapter
export const GUIDE_VERSION = 1;

export const GUIDE_STEPS = Object.freeze([
  Object.freeze({ id: 'template', label: 'Pick a template and press Start from template', event: 'template' }),
  Object.freeze({ id: 'select', label: 'Click an object in the 3D view to select it', event: 'select' }),
  Object.freeze({ id: 'move', label: 'Move it with the Move buttons or the arrow keys', event: 'move' }),
  Object.freeze({ id: 'undo', label: 'Press Undo (Ctrl+Z) to put it back', event: 'undo' }),
  Object.freeze({ id: 'export', label: 'Export a .glb or Save your project', event: 'export' }),
]);
const IDS = GUIDE_STEPS.map((s) => s.id);

export const freshGuide = () => ({ v: GUIDE_VERSION, done: [], dismissed: false });

// Reads stored text. Anything unreadable or odd becomes a fresh state (never throws).
export function parseGuide(text) {
  try {
    const o = JSON.parse(text);
    if (!o || typeof o !== 'object' || o.v !== GUIDE_VERSION || !Array.isArray(o.done)) return freshGuide();
    return { v: GUIDE_VERSION, done: IDS.filter((id) => o.done.includes(id)), dismissed: o.dismissed === true };
  } catch { return freshGuide(); }
}
export const serializeGuide = (state) => JSON.stringify({ v: GUIDE_VERSION, done: IDS.filter((id) => state.done.includes(id)), dismissed: !!state.dismissed });

// The tour opens on a first visit only: no saved project, and the visitor has not skipped or finished it.
export const shouldShowGuide = (state, hasSavedProject) => !state.dismissed && !hasSavedProject;

// Report that something real happened. Returns the next state; unknown events and repeats change nothing.
export function reportEvent(state, event) {
  const step = GUIDE_STEPS.find((s) => s.event === event);
  if (!step || state.done.includes(step.id)) return state;
  return { ...state, done: IDS.filter((id) => id === step.id || state.done.includes(id)) };
}
export const guideComplete = (state) => IDS.every((id) => state.done.includes(id));
export const dismissGuide = (state) => ({ ...state, dismissed: true });
export const restartGuide = () => freshGuide();

// What the panel shows: each step with its done flag, a count, and a plain sentence for the live region.
export function guideView(state) {
  const steps = GUIDE_STEPS.map((s) => ({ id: s.id, label: s.label, done: state.done.includes(s.id) }));
  const n = steps.filter((s) => s.done).length;
  return { steps, doneCount: n, total: steps.length, complete: n === steps.length, summary: n === steps.length ? 'Tour finished. You can keep editing.' : `${n} of ${steps.length} steps done.` };
}
export const stepDoneMessage = (event) => {
  const s = GUIDE_STEPS.find((x) => x.event === event);
  return s ? `Tour step done: ${s.label}.` : '';
};
