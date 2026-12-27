// Editor shell (pure data and rules, no DOM): the four steps, the tool rail, which existing panel sits in which group, and the open/close rules
// of the right-hand panel column. The browser layer (site/editor/shell.js) only moves the existing panels into place and draws this.

export const UNTITLED = 'Untitled world';

// The four steps of the top pill. `group` is the panel group each one opens.
export const STEPS = Object.freeze([
  Object.freeze({ id: 'build', number: 1, label: 'Build' }),
  Object.freeze({ id: 'edit', number: 2, label: 'Edit details' }),
  Object.freeze({ id: 'shoot', number: 3, label: 'Shoot' }),
  Object.freeze({ id: 'film', number: 4, label: 'Film' }),
]);

// Every existing panel or control block, by the group of the right-hand column that holds it. Ids are the page's own ids; none is renamed.
export const GROUPS = Object.freeze({
  build: Object.freeze(['guide', 'guide-again', 'picture-panel', 'assets-panel', 'panels', 'area-panel', 'place-box', 'drawarea-panel', 'place-panel', 'city-box', 'interiors-panel', 'captured-panel', 'bible-panel', 'glbimport-panel', 'effects-panel', 'dig-panel', 'worldcheck-panel']),
  edit: Object.freeze(['edit-tools', 'selection', 'delete', 'edit-export']),
  shoot: Object.freeze(['record-bar', 'starter-shoot', 'record', 'shoot-panel', 'actions-panel', 'director-panel', 'multicam-panel', 'camrig-panel']),
  film: Object.freeze(['film-panel', 'sound-panel']),
});

// Controls that live in popover menus (the world menu, Export, Share, Help) instead of the panel column. Undo and Redo float on the view;
// the Library, the Versions panel, the account note and Settings are on their own routes.
export const MENUS = Object.freeze({
  world: Object.freeze(['template', 'start-template', 'load', 'save']),
  export: Object.freeze(['export', 'export-level', 'export-godot', 'export-fcpxml']),
  share: Object.freeze(['share-panel']),
  help: Object.freeze(['door-again', 'tour-help']),
});

// Small own icons: path data for a 24 x 24 box, drawn as a line.
export const ICONS = Object.freeze({
  terrain: 'M3 19l6-10 4 6 3-4 5 8z',
  area: 'M12 21s-6-5.5-6-10a6 6 0 1112 0c0 4.5-6 10-6 10z M12 11m-2 0a2 2 0 104 0a2 2 0 10-4 0',
  interiors: 'M4 11l8-7 8 7v9H4z M10 20v-6h4v6',
  captured: 'M4 8V4h4 M16 4h4v4 M20 16v4h-4 M8 20H4v-4 M9 9h6v6H9z',
  bible: 'M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3z M5 17a3 3 0 013-3h11',
  shoot: 'M3 7h12v10H3z M15 11l6-3v8l-6-3',
  record: 'M12 12m-3.5 0a3.5 3.5 0 107 0a3.5 3.5 0 10-7 0 M12 12m-9 0a9 9 0 1018 0a9 9 0 10-18 0',
  film: 'M3 9h18v11H3z M3 9l3-5h4L7 9 M10 9l3-5h4l-3 5',
  sound: 'M4 9v6h4l5 4V5L8 9z M16 9a4 4 0 010 6',
  more: 'M5 12m-1.3 0a1.3 1.3 0 102.6 0a1.3 1.3 0 10-2.6 0 M12 12m-1.3 0a1.3 1.3 0 102.6 0a1.3 1.3 0 10-2.6 0 M19 12m-1.3 0a1.3 1.3 0 102.6 0a1.3 1.3 0 10-2.6 0',
});

// The left rail: three labelled groups of icon buttons. `target` is the id of the block the button brings into view inside its group.
export const RAIL = Object.freeze([
  Object.freeze({ id: 'build', label: 'Build', items: Object.freeze([
    Object.freeze({ id: 'terrain', icon: 'terrain', label: 'Ground', name: 'Ground and sky', group: 'build', target: 'panels' }),
    Object.freeze({ id: 'area', icon: 'area', label: 'Area', name: 'Real area and streets', group: 'build', target: 'area-panel' }),
    Object.freeze({ id: 'interiors', icon: 'interiors', label: 'Rooms', name: 'Rooms and interiors', group: 'build', target: 'interiors-panel' }),
    Object.freeze({ id: 'captured', icon: 'captured', label: 'Scan', name: 'Captured places', group: 'build', target: 'captured-panel' }),
    Object.freeze({ id: 'bible', icon: 'bible', label: 'Bible', name: 'Story bible', group: 'build', target: 'bible-panel' }),
  ]) }),
  Object.freeze({ id: 'shoot', label: 'Shoot', items: Object.freeze([
    Object.freeze({ id: 'cast', icon: 'shoot', label: 'Cast', name: 'Cast, cameras and routes', group: 'shoot', target: 'shoot-panel' }),
    Object.freeze({ id: 'rec', icon: 'record', label: 'Record', name: 'Record a clip', group: 'shoot', target: 'record-bar' }),
  ]) }),
  Object.freeze({ id: 'film', label: 'Film', items: Object.freeze([
    Object.freeze({ id: 'make', icon: 'film', label: 'Film', name: 'Film shots', group: 'film', target: 'film-panel' }),
    Object.freeze({ id: 'sound', icon: 'sound', label: 'Sound', name: 'Sound cues', group: 'film', target: 'sound-panel' }),
  ]) }),
]);

// The rail's "more" menu: everything else that has a place in the column.
export const MORE = Object.freeze([
  Object.freeze({ id: 'more-check', label: 'Check my world', group: 'build', target: 'worldcheck-panel' }),
  Object.freeze({ id: 'more-assets', label: 'Free assets', group: 'build', target: 'assets-panel' }),
  Object.freeze({ id: 'more-select', label: 'Selection and moving', group: 'edit', target: 'edit-tools' }),
  Object.freeze({ id: 'more-export', label: 'Edit export (EDL, OTIO, Final Cut)', group: 'edit', target: 'edit-export' }),
  Object.freeze({ id: 'more-city', label: 'Jump to a city', group: 'build', target: 'city-box' }),
  Object.freeze({ id: 'more-guide', label: 'Quick tour checklist', group: 'build', target: 'guide' }),
]);

export const groupIds = () => STEPS.map((s) => s.id);
export const stepOf = (group) => STEPS.find((s) => s.id === group) ?? null;

// The group that holds a block, by the block's id (null when it is not in the column).
export function groupOfTarget(id) {
  for (const g of groupIds()) if (GROUPS[g].includes(id)) return g;
  return null;
}

// Name under the brand mark: the template or project name, else "Untitled world".
export function worldTitle(name) {
  const s = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : '';
  return s ? s.slice(0, 60) : UNTITLED;
}

// True once the page is ready and the start card is not covering the view.
export const shellMode = ({ doorReady = false, doorOpen = false } = {}) => !!doorReady && !doorOpen;

// ---- right-hand panel column: one group at a time ----
export const closedPanel = () => ({ open: false, group: 'build', target: null });
const known = (g) => groupIds().includes(g);

export function openPanel(state, group, target = null) {
  if (!known(group)) return state;
  return { open: true, group, target: target ?? null };
}
export function closePanel(state) { return state.open ? { ...state, open: false } : state; }
// Pressing the same button again closes the column; any other button moves it there.
export function togglePanel(state, group, target = null) {
  if (state.open && state.group === group && state.target === (target ?? null)) return closePanel(state);
  return openPanel(state, group, target);
}
// Is this rail button the one that currently has the column open?
export const railExpanded = (state, item) => state.open && state.group === item.group && state.target === item.target;
export const stepExpanded = (state, step) => state.open && state.group === step.id;

// What Escape does: a menu first, then the column; nothing when the key belongs to something else (a tour, an open list).
export function escapeAction({ menuOpen = false, panelOpen = false, busy = false } = {}) {
  if (busy) return 'none';
  if (menuOpen) return 'menu';
  if (panelOpen) return 'panel';
  return 'none';
}

// A control that is switched off says what is needed to switch it on: it shows that sentence on hover, and its own again once it is on.
export function offTip(node, off, why) {
  node.dataset.onTip ??= node.dataset.tip ?? '';
  node.disabled = !!off;
  node.dataset.tip = off ? why : node.dataset.onTip;
}
