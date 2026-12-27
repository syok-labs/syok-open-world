// Guided tour of the editor (spotlight walk-through): pure logic. No DOM, no storage calls of its own (the page passes text in and out), no third-party code.
// It is separate from the first-run checklist in ./editor/guide.mjs: that one ticks off real actions; this one points at each part of the page and explains it.
// We wrote our own because the usual tour libraries are either AGPL (Shepherd.js, Intro.js) or would be extra shipped code to keep pinned (driver.js, MIT).
export const TOUR_KEY = 'tour'; // stored by the page as "syok-open-world:tour" through the localStorage adapter
export const TOUR_VERSION = 1;

// target is the id of the element on the page to point at. A step whose element is missing or hidden is skipped by the page.
export const TOUR_STEPS = Object.freeze([
  Object.freeze({ id: 'template', target: 'world-template', title: 'Start from a template', text: 'Pick one of the templates here and press Start from template. The Seaside town is already loaded, so you can skip this and look around.' }),
  Object.freeze({ id: 'view', target: 'viewport', title: 'The 3D view', text: 'Drag to look around, scroll to zoom, and click an object to select it. The arrow keys move the selected object; Delete removes it.' }),
  Object.freeze({ id: 'undo', target: 'undo', title: 'Undo and Redo', text: 'Every change is one Undo step. Ctrl+Z or Cmd+Z takes it back, Ctrl+Shift+Z or Ctrl+Y puts it back.' }),
  Object.freeze({ id: 'words', target: 'nl-form', title: 'Say what to change', text: 'Type or speak a change, such as add a lighthouse on the left. This needs a signed-in Syok account; everything else works without one.' }),
  Object.freeze({ id: 'shoot', target: 'shoot-panel', title: 'Shoot: people, vehicles, cameras', text: 'Add people, vehicles and cameras, set keyframes and a cut list, then check the shots before you record.' }),
  Object.freeze({ id: 'bible', target: 'bible-panel', title: 'Bible: notes for the whole project', text: 'Keep characters, locations and style notes here, read names from screenplay text, and attach small text or image files as reference notes. Nothing is uploaded.' }),
  Object.freeze({ id: 'save', target: 'save', title: 'Save your project', text: 'Save world keeps the project in this browser. Open saved world brings it back after a reload. Nothing leaves your computer.' }),
  Object.freeze({ id: 'export', target: 'export', title: 'Export a .glb file', text: 'Export, then 3D model (GLB), gives you a standard 3D file for Blender and game engines. Level file is a small file for game engines.' }),
  Object.freeze({ id: 'help', target: 'tour-help', title: 'Help is always here', text: 'This Help button opens the tour again at any time. Press Escape or Skip tour to close it.' }),
]);

export const freshTour = () => ({ v: TOUR_VERSION, dismissed: false, finished: false });

// Reads stored text. Anything unreadable or odd becomes a fresh state (never throws).
export function parseTour(text) {
  try {
    const o = JSON.parse(text);
    if (!o || typeof o !== 'object' || o.v !== TOUR_VERSION) return freshTour();
    return { v: TOUR_VERSION, dismissed: o.dismissed === true, finished: o.finished === true };
  } catch { return freshTour(); }
}
export const serializeTour = (state) => JSON.stringify({ v: TOUR_VERSION, dismissed: !!state.dismissed, finished: !!state.finished });

// The tour is offered on a first visit only: no saved project, and the visitor has not skipped or finished it.
export const shouldOfferTour = (state, hasSavedProject) => !state.dismissed && !state.finished && !hasSavedProject;
export const dismissTour = (state) => ({ ...state, dismissed: true });
export const finishTour = (state) => ({ ...state, finished: true });

// A running tour is just { index, ids }: ids are the step ids that can really be shown right now (the page filters out missing targets).
export function startRun(availableIds) {
  const ids = TOUR_STEPS.map((s) => s.id).filter((id) => Array.isArray(availableIds) && availableIds.includes(id));
  return { index: 0, ids };
}
export const stepOf = (run) => TOUR_STEPS.find((s) => s.id === run.ids[run.index]) ?? null;
export const nextRun = (run) => (run.index + 1 >= run.ids.length ? { ...run, done: true } : { ...run, index: run.index + 1 });
export const prevRun = (run) => ({ ...run, index: Math.max(0, run.index - 1) });
export function runView(run) {
  const step = stepOf(run), total = run.ids.length;
  return { step, total, number: run.index + 1, isFirst: run.index === 0, isLast: run.index === total - 1, label: `Step ${run.index + 1} of ${total}`, nextLabel: run.index === total - 1 ? 'Finish' : 'Next' };
}

// Keyboard on the tour box: Escape skips, the right and left arrow keys go forward and back. Enter and Space press the focused button as usual.
export function tourKey(key) {
  if (key === 'Escape') return 'skip';
  if (key === 'ArrowRight') return 'next';
  if (key === 'ArrowLeft') return 'back';
  return null;
}

// Where to put the explanation box (CSS pixels). target is {top,left,width,height} in the visible window; box is {width,height}; view is {width,height}.
// It goes below the target when there is room, else above, else it sits at the bottom of the window; it is always kept fully inside the window.
export function placeBox(target, box, view, gap = 12, margin = 8) {
  const clampX = (x) => Math.min(Math.max(margin, x), Math.max(margin, view.width - box.width - margin));
  const clampY = (y) => Math.min(Math.max(margin, y), Math.max(margin, view.height - box.height - margin));
  const left = clampX(target.left + target.width / 2 - box.width / 2);
  const below = target.top + target.height + gap;
  if (below >= margin && below + box.height + margin <= view.height) return { top: below, left, placement: 'below' };
  const above = target.top - gap - box.height;
  if (above >= margin && above + box.height + margin <= view.height) return { top: above, left, placement: 'above' };
  return { top: clampY(view.height - box.height - margin), left, placement: 'over' };
}
