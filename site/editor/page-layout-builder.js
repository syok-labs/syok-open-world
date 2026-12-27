// Layout Builder page (#/layout-builder): a view from above of the SAME world Scene Builder edits. Every change goes through the editor app
// (frame.whenApp()), so it is one undo step and shows in Scene Builder too. The page rules (camera fit, search, snapping, blueprint lines)
// are in ./src/layoutbuilder.mjs; this file only draws with three.js and wires the buttons. The only network use is the words panel, which goes
// through the same page bridge as the prompt box in Scene Builder; nothing else here sends anything.
import { offTip } from './src/editor/shell.mjs';
import { keyAction, isTypingTarget } from './src/editor/keys.mjs';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { KINDS, HIDDEN_KINDS, kindDef } from './src/kinds.mjs';
import { terrainMesh, paintedMesh, MATERIAL_COLOURS } from './src/terrain.mjs';
import { createWorld, saveWorld, loadWorld } from './src/world.mjs';
import { openEnvelope, ENVELOPE_FORMAT } from './src/storage.mjs';
import { CAST_KINDS } from './src/cast.mjs';
import { isAnimalKind } from './src/kinds-animals.mjs';
import { createNl } from './src/nl.mjs';
import { createBridgeComplete } from './src/nl-bridge.mjs';
import { reportWords, trackStore } from './ai-changes.js';
import { createNlController } from './src/editor/ui-nl.mjs';
import { clarify, withChoice } from './src/clarify.mjs';
import { safeName } from './src/splatlayer.mjs';
import { rotationOf } from './src/splatlevel.mjs';
import * as L from './src/layoutbuilder.mjs';
import { buildScene } from './src/editor/scene.mjs';
import { diffWorld, changeLine } from './src/worlddiff.mjs';
import { createFaces } from './faces.js';
import { withModels } from './glbimport-panel.js';

const SELECTED = '#ff2d55';

// Own line icons, 24 x 24.
const circle = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const ICONS = {
  menu: 'M4 6h16M4 12h16M4 18h16', undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3', viewport: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  nav: circle(12, 12, 8) + 'M15 9l-2 4-4 2 2-4z', gizmo: 'M12 13V4M12 13l8 4M12 13l-8 4M10 6l2-2 2 2', fit: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4' + circle(12, 12, 3),
  layout: 'M14 4l6 6-9 9H5v-6zM12 6l6 6', camera: 'M3 8h4l2-3h6l2 3h4v11H3z' + circle(12, 13, 3.5), video: 'M4 5h16v14H4zM8 5v14M16 5v14M4 9h4M4 15h4M16 9h4M16 15h4',
  reset: 'M4 12a8 8 0 108-8H7M10 1L7 4l3 3', search: circle(11, 11, 6) + 'M16 16l5 5', expand: 'M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7',
  sideL: 'M3 5h18v14H3zM9 5v14', sideR: 'M3 5h18v14H3zM15 5v14', agent: 'M5 6h9M19 13v5H9l-4 3V6M17 3v6M14 6h6', layers: 'M12 4l9 5-9 5-9-5zM3 14l9 5 9-5',
  blueprint: 'M6 3h9l4 4v14H6zM9 9h6M9 13h6M9 17h4', mesh: 'M12 3l9 16H3zM12 3v16M7.5 11h9', lens: circle(12, 12, 8) + circle(12, 12, 3),
  plus: 'M12 5v14M5 12h14', pip: 'M9 9h11v11H9zM5 15V4h10', x: 'M6 6l12 12M18 6L6 18', chev: 'M9 6l6 6-6 6', home: 'M4 11l8-7 8 7v9H4zM10 20v-6h4v6',
  library: 'M5 4v16M9 4v16M13 5h6v14h-6z', up: 'M12 16V4M7 9l5-5 5 5M4 20h16', down: 'M12 4v12M7 11l5 5 5-5M4 20h16', gear: circle(12, 12, 3) + circle(12, 12, 8),
  send: 'M4 12h14M13 6l6 6-6 6', clock: circle(12, 12, 8) + 'M12 8v4l3 2', dots: circle(5, 12, 1) + circle(12, 12, 1) + circle(19, 12, 1),
};

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids.filter((k) => k !== null && k !== undefined)); return n; };
// The SVG namespace is taken from an element the parser makes, so no address is written in this file.
const SVG_NS = (() => { const t = document.createElement('template'); t.innerHTML = '<svg></svg>'; return t.content.firstChild.namespaceURI; })();
const svg = (tag, attrs = {}) => { const n = document.createElementNS(SVG_NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
function icon(name, size = 18) {
  const s = svg('svg', { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true', focusable: 'false', class: 'lb-ic' });
  s.append(svg('path', { d: ICONS[name] }));
  return s;
}
// A square icon button with a spoken name.
function iconButton(id, iconName, label, tip, extra = {}) {
  const b = el('button', { id, tip, type: 'button', className: 'lb-fb', title: label, ...extra }, icon(iconName));
  b.setAttribute('aria-label', label);
  return b;
}
const row = (id, iconName, label, tip, extra = {}) => el('button', { id, tip, type: 'button', className: 'lb-mi', ...extra }, icon(iconName, 17), el('span', { className: 'lb-mi-text', textContent: label }));
const float = (cls, ...kids) => el('div', { className: `lb-fl ${cls}` }, ...kids);
const toggle = (id, label, tip, checked, onChange) => {
  const input = el('input', { id, tip, type: 'checkbox', role: 'switch', className: 'lb-switch', checked });
  input.addEventListener('change', () => onChange(input.checked));
  return el('label', { className: 'lb-tgr' }, el('span', { textContent: label }), input);
};
function download(data, type, filename) {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = el('a', { tip: 'Saves the file to your computer.', href: url, download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function mountPage({ root, frame }) {
  const app = await frame.whenApp();
  const keepGet = async (name) => { try { return await frame.keep.get(name); } catch { return null; } };
  const keepPut = async (name, text) => { try { await frame.keep.put(name, text); } catch { /* storage blocked: the page still works, it just forgets */ } };
  let prefs = L.parsePrefs(await keepGet(L.PREFS_KEY));
  let recent = L.parseRecent(await keepGet(L.RECENT_KEY));
  const savePrefs = () => keepPut(L.PREFS_KEY, JSON.stringify(prefs));
  const coachSeen = (await keepGet(L.COACH_KEY)) === 'seen';
  const world = () => app.nlStore().getWorld();
  const log = (task, status, detail) => { try { frame.log({ task, status, detail }); } catch { /* the log is never in the way of the job */ } };

  // ================= DOM =================
  const canvasBox = el('div', { id: 'lb-canvas', className: 'lb-canvas' });
  root.append(canvasBox);
  const stage = el('div', { tip: 'The plan view. Click an object to select it.', id: 'lb-stage', className: 'lb-stage', role: 'img', tabIndex: 0 });
  stage.setAttribute('aria-label', 'Plan of the world seen from above. Drag to move around, scroll to zoom, click an object to select it, drag the selected object to move it.');
  const overlay = svg('svg', { id: 'lb-gizmo', class: 'lb-gizmo', 'aria-hidden': 'true' });
  const picFrame = el('div', { id: 'lb-picframe', className: 'lb-picframe', hidden: true });
  const status = el('p', { id: 'lb-status', className: 'lb-status', role: 'status', hidden: true }); status.setAttribute('aria-live', 'polite');
  let statusTimer = 0;
  const tell = (ok, message) => {
    status.textContent = message; status.dataset.ok = String(ok); status.hidden = !message;
    clearTimeout(statusTimer); statusTimer = setTimeout(() => { status.hidden = true; }, 6000);
  };

  // ---- top left ----
  const menuBtn = iconButton('lb-menu', 'menu', 'Scene menu', 'Opens saving, sending and other scene actions.');
  menuBtn.setAttribute('aria-haspopup', 'true'); menuBtn.setAttribute('aria-expanded', 'false');
  const undoBtn = iconButton('lb-undo', 'undo', 'Undo', 'Takes back your last change.');
  const topLeft = el('div', { className: 'lb-topleft' }, float('', menuBtn), float('', undoBtn));

  // ---- view menu (under the top-left buttons) ----
  const viewButtons = [row('lb-view-viewport', 'viewport', 'Viewport settings', 'Choose what the view shows, like the grid.'), row('lb-view-nav', 'nav', 'Navigation', 'Choose how you look and move around.'), row('lb-view-gizmo', 'gizmo', 'Gizmo and snapping', 'Choose drag handles and lining up to grid.')];
  for (const b of viewButtons) { b.title = b.textContent; b.setAttribute('aria-label', b.textContent); b.setAttribute('aria-expanded', 'false'); }
  const viewMenu = float('lb-viewmenu', ...viewButtons);
  viewMenu.id = 'lb-viewmenu'; viewMenu.dataset.wide = 'true';
  const gridToggle = toggle('lb-grid', 'Show grid', 'Shows or hides the squares on the ground.', prefs.grid, (v) => { prefs.grid = v; savePrefs(); invalidate(); });
  const snapSelect = el('select', { tip: 'Choose how big each grid step is.', id: 'lb-snapsize' }, ...L.SNAP_SIZES.map((s) => el('option', { value: String(s), textContent: `${s} m`, selected: s === prefs.snapSize })));
  snapSelect.addEventListener('change', () => { prefs.snapSize = Number(snapSelect.value); savePrefs(); invalidate(); });
  const panelViewport = float('lb-sub', el('h3', { textContent: 'Viewport settings' }), gridToggle, el('label', { className: 'lb-tgr' }, el('span', { textContent: 'Snap size' }), snapSelect));
  const navPlan = el('button', { tip: 'Looks straight down at the scene.', id: 'lb-nav-plan', type: 'button', textContent: 'Plan (from above)' }), navTilt = el('button', { tip: 'Looks at the scene from an angle.', id: 'lb-nav-tilt', type: 'button', textContent: 'Tilted 3D view' });
  const navNote = el('p', { className: 'lb-note' });
  const zoomIn = el('button', { tip: 'Brings the view closer.', id: 'lb-zoom-in', type: 'button', className: 'lb-btn quiet', textContent: 'Zoom in' }), zoomOut = el('button', { tip: 'Shows more of the scene at once.', id: 'lb-zoom-out', type: 'button', className: 'lb-btn quiet', textContent: 'Zoom out' });
  const panelNav = float('lb-sub', el('h3', { textContent: 'Navigation' }), el('div', { className: 'lb-seg' }, navPlan, navTilt), el('div', { className: 'lb-bar' }, zoomIn, zoomOut), navNote);
  const gizmoToggle = toggle('lb-gizmo-on', 'Move gizmo on the selected object', 'Shows drag handles on the object you pick.', prefs.gizmo, (v) => { prefs.gizmo = v; savePrefs(); invalidate(); });
  const snapToggle = toggle('lb-snap', 'Snap to grid', 'Makes moved objects line up with the squares.', prefs.snap, (v) => { prefs.snap = v; savePrefs(); });
  const panelGizmo = float('lb-sub', el('h3', { textContent: 'Gizmo and snapping' }), gizmoToggle, snapToggle, el('p', { className: 'lb-note', textContent: 'Drag the selected object or an arrow to move it. Each move is one Undo step. Arrow keys move by 1 m.' }));
  panelViewport.id = 'lb-panel-viewport'; panelNav.id = 'lb-panel-nav'; panelGizmo.id = 'lb-panel-gizmo';

  // ---- top centre ----
  const fitBtn = iconButton('lb-fit', 'fit', 'Fit the view to the selection, or to everything', 'Zooms so your selection or scene fits.');
  const step = (id, iconName, name, n, tip) => el('button', { id, tip, type: 'button', className: 'lb-step' }, icon(iconName, 16), el('span', { className: 'lb-step-name', textContent: name }), el('i', { textContent: String(n) }));
  const stepLayout = step('lb-step-layout', 'layout', 'Layout', 1, 'Arrange where everything stands.'), stepPicture = step('lb-step-picture', 'camera', 'Picture', 2, 'Take a picture of your layout.'), stepVideo = step('lb-step-video', 'video', 'Video', 3, 'Go on to make a video.');
  stepLayout.setAttribute('aria-label', 'Layout: edit the objects'); stepPicture.setAttribute('aria-label', 'Picture: frame a still'); stepVideo.setAttribute('aria-label', 'Video: open the Shoot step in Scene Builder');
  const resetBtn = iconButton('lb-reset', 'reset', 'Reset the view', 'Puts the view back to how it started.');
  const pill = float('lb-pill', fitBtn, stepLayout, stepPicture, stepVideo, resetBtn);
  const picPng = el('button', { tip: 'Saves this view as a picture file.', id: 'lb-pic-png', type: 'button', className: 'lb-btn quiet', textContent: 'Download PNG' });
  const picSend = el('button', { tip: 'Takes this view over to make a picture.', id: 'lb-pic-send', type: 'button', className: 'lb-btn', textContent: 'Send to Picture Maker' });
  const picBar = float('lb-picbar', el('span', { textContent: 'Frame your still, then:' }), picPng, picSend);
  picBar.hidden = true;

  // ---- top right ----
  const searchBtn = iconButton('lb-search', 'search', 'Find an object', 'Searches the scene by name or kind.');
  searchBtn.setAttribute('aria-expanded', 'false');
  const fullBtn = iconButton('lb-full', 'expand', 'Full screen', 'Fills the whole screen with this view.');
  if (!document.fullscreenEnabled) { fullBtn.disabled = true; fullBtn.title = 'This browser does not allow full screen here'; fullBtn.dataset.tip = 'This browser does not allow full screen here.'; }
  const topRight = el('div', { className: 'lb-topright' }, float('', searchBtn, fullBtn));
  const searchInput = el('input', { tip: 'Type the name of the object you want.', id: 'lb-search-input', type: 'search', placeholder: 'Find by name or kind', autocomplete: 'off' }); searchInput.setAttribute('aria-label', 'Find an object by name or kind');
  const searchList = el('ul', { id: 'lb-search-list', className: 'lb-list' });
  const searchPanel = float('lb-searchpanel', searchInput, searchList);

  // ---- left middle ----
  const outlineBtn = iconButton('lb-outline-btn', 'sideL', 'Outline of objects', 'Lists everything in your scene.');
  const chatBtn = iconButton('lb-agent-btn', 'agent', 'Built-in agent', 'Opens a box to type changes in words.');
  for (const b of [outlineBtn, chatBtn]) b.setAttribute('aria-expanded', 'false');
  const leftPair = float('lb-leftpair', outlineBtn, chatBtn);
  const coachOk = el('button', { tip: 'Hides this starting advice.', id: 'lb-coach-ok', type: 'button', className: 'lb-gotit', textContent: 'Got it' });
  const coachX = iconButton('lb-coach-x', 'x', 'Close this tip', 'Hides this starting advice.');
  const coach = float('lb-coach', el('span', { textContent: 'Talk to the built-in agent here.' }), coachOk, coachX);
  coach.id = 'lb-coach'; coach.hidden = coachSeen;
  const outlineList = el('div', { id: 'lb-outline-list' });
  const closer = (label, tip, fn) => { const b = iconButton('', 'x', label, tip); b.removeAttribute('id'); b.classList.add('lb-close'); b.addEventListener('click', fn); return b; };
  const outlinePanel = float('lb-side lb-outline', el('div', { className: 'lb-head' }, el('h3', { textContent: 'Outline' }), closer('Close outline', 'Hides the list of objects.', () => show(null, 'left'))), outlineList);
  outlinePanel.id = 'lb-outline';

  const chatLog = el('div', { id: 'lb-chat-log', className: 'lb-chat-log' });
  const chatStatus = el('p', { id: 'lb-chat-status', className: 'lb-note', role: 'status' }); chatStatus.setAttribute('aria-live', 'polite');
  const chatInput = el('input', { tip: 'Type what you want changed in your scene.', id: 'lb-chat-input', type: 'text', maxLength: 500, placeholder: 'For example: add a lighthouse on the left', autocomplete: 'off' }); chatInput.setAttribute('aria-label', 'Say what to change');
  const chatSend = el('button', { tip: 'Makes the change you typed.', id: 'lb-chat-send', type: 'submit', className: 'lb-btn', textContent: 'Send' });
  const chatQuestion = el('div', { id: 'lb-chat-question', className: 'lb-question', hidden: true });
  const chatForm = el('form', { id: 'lb-chat-form', className: 'lb-bar' }, chatInput, chatSend);
  const chatPanel = float('lb-side lb-chat', el('div', { className: 'lb-head' }, el('h3', { textContent: 'Built-in agent' }), closer('Close the agent panel', 'Hides the typing box.', () => show(null, 'left'))),
    el('p', { className: 'lb-note', textContent: 'Say what to change. It works like the prompt box in Scene Builder: it needs a signed-in Syok account, and Undo reverses it.' }),
    chatLog, chatQuestion, chatStatus, chatForm);
  chatPanel.id = 'lb-chat';

  // ---- right middle ----
  const inspectorBtn = iconButton('lb-inspector-btn', 'sideR', 'Inspector', 'Shows size and position of the selected object.');
  const layersBtn = iconButton('lb-layers-btn', 'layers', 'Layers', 'Choose which kinds of things are shown.');
  for (const b of [inspectorBtn, layersBtn]) b.setAttribute('aria-expanded', 'false');
  const rightPair = float('lb-rightpair', inspectorBtn, layersBtn);
  const inspectorBody = el('div', { id: 'lb-inspector-body' });
  const inspectorPanel = float('lb-side lb-inspector', el('div', { className: 'lb-head' }, el('h3', { textContent: 'Inspector' }), closer('Close inspector', 'Hides the details of the selected object.', () => show(null, 'right'))), inspectorBody);
  inspectorPanel.id = 'lb-inspector';
  const visible = { captured: true, terrain: true, items: true };
  const layerCaptured = toggle('lb-layer-captured', 'Captured place', 'Shows or hides the scanned real place.', true, (v) => { visible.captured = v; applyVisibility(); });
  const layerTerrain = toggle('lb-layer-terrain', 'Terrain', 'Shows or hides the ground.', true, (v) => { visible.terrain = v; rebuild(); });
  const layerItems = toggle('lb-layer-items', 'Objects', 'Shows or hides the placed things.', true, (v) => { visible.items = v; rebuild(); });
  const layerNote = el('p', { id: 'lb-layer-note', className: 'lb-note' });
  const layersPanel = float('lb-side lb-layers', el('div', { className: 'lb-head' }, el('h3', { textContent: 'Layers' }), closer('Close layers', 'Hides the layer list.', () => show(null, 'right'))),
    layerCaptured, layerTerrain, layerItems, layerNote);
  layersPanel.id = 'lb-layers';

  // ---- view mode (bottom left) ----
  const modeRow = (mode, iconName, label, tip) => { const b = row(`lb-mode-${mode}`, iconName, label, tip); b.dataset.mode = mode; b.title = label; b.setAttribute('aria-label', label); return b; };
  const modeButtons = [modeRow('blueprint', 'blueprint', 'Blueprint', 'Draws the scene as a flat line plan.'), modeRow('geometry', 'mesh', 'Geometry', 'Shows the solid shapes of everything.'), modeRow('splat', 'lens', 'Splat', 'Shows the scanned real place as photographed.')];
  const bpMore = el('button', { tip: 'Opens the look settings for the line plan.', id: 'lb-blueprint-more', type: 'button', className: 'lb-chevron', title: 'Blueprint settings' }, icon('chev', 15));
  bpMore.setAttribute('aria-label', 'Blueprint settings'); bpMore.setAttribute('aria-expanded', 'false');
  const modeCard = float('lb-modecard', el('h6', { textContent: 'View mode' }), el('div', { className: 'lb-moderow' }, modeButtons[0], bpMore), modeButtons[1], modeButtons[2]);
  modeCard.id = 'lb-modecard'; modeCard.dataset.open = 'false';

  // ---- blueprint panel ----
  const bpControls = new Map();
  const slider = (key, label, unit, tip) => {
    const [min, max] = L.BLUEPRINT_RANGES[key];
    const input = el('input', { tip, id: `lb-bp-${key}`, type: 'range', min, max, step: 1, value: prefs.blueprint[key] });
    input.setAttribute('aria-label', label);
    const out = el('output', { textContent: `${prefs.blueprint[key]}${unit}` });
    const box = el('div', { className: 'lb-sl' }, el('span', { textContent: label }), out, input);
    const paint = () => box.style.setProperty('--p', `${((Number(input.value) - min) / (max - min)) * 100}%`);
    input.addEventListener('input', () => { prefs.blueprint[key] = Number(input.value); out.textContent = `${input.value}${unit}`; paint(); savePrefs(); rebuild(); });
    paint(); bpControls.set(key, input);
    return box;
  };
  const bpToggle = (key, label, tip) => toggle(`lb-bp-${key}`, label, tip, prefs.blueprint[key], (v) => { prefs.blueprint[key] = v; savePrefs(); rebuild(); });
  const blueprintPanel = float('lb-blueprint', el('h3', { textContent: 'Blueprint' }), el('p', { className: 'lb-note', textContent: 'Look down on the scene as a plan drawn in lines.' }),
    slider('gridOpacity', 'Grid opacity', '%', 'Slide to make the grid lines stronger or fainter.'), slider('contourLines', 'Terrain contour lines', '%', 'Slide to show the lines of hills more.'), slider('lineOpacity', 'Line opacity', '%', 'Slide to make object outlines stronger or fainter.'), slider('hiddenLines', 'Hidden lines', '%', 'Slide to show edges hidden behind other things.'),
    bpToggle('extendLines', 'Extend lines', 'Draws the lines a little past corners.'), bpToggle('outlineOnly', 'Extend outline only', 'Lengthens only the outer edges.'), slider('extendDistance', 'Extend distance', 'px', 'Slide to set how far lines run past.'), slider('extendByLength', 'Extend by edge length', '%', 'Slide so longer edges run further past.'), bpToggle('colours', 'Blueprint colours', 'Draws the plan in blue paper colours.'));
  blueprintPanel.id = 'lb-blueprint';

  // ---- bottom centre and right ----
  const addBtn = el('button', { tip: 'Puts a new object into the scene.', id: 'lb-add', type: 'button', className: 'lb-add' }, icon('plus', 17), el('span', { textContent: 'Add' }));
  addBtn.setAttribute('aria-haspopup', 'true'); addBtn.setAttribute('aria-expanded', 'false');
  const addFilter = el('input', { tip: 'Type to shorten the list of kinds.', id: 'lb-add-filter', type: 'search', placeholder: 'Find a kind: house, wall, stairs', autocomplete: 'off' }); addFilter.setAttribute('aria-label', 'Find a kind of object to add');
  const addList = el('div', { id: 'lb-add-list', className: 'lb-addlist' });
  const addMenu = float('lb-addmenu', addFilter, addList);
  addMenu.id = 'lb-addmenu';
  const pipBtn = iconButton('lb-pip', 'pip', 'Show a small 3D preview', 'Opens a little window with the scene in 3D.');
  pipBtn.setAttribute('aria-pressed', String(prefs.pip));
  const pipBox = el('div', { id: 'lb-pipbox', className: 'lb-pipbox', hidden: true }, el('span', { textContent: '3D preview' }));
  const pipWrap = float('lb-pipwrap', pipBtn);
  const empty = el('p', { id: 'lb-empty', className: 'lb-empty', textContent: 'This scene is empty. Press Add, or open the scene menu to import a layout file.', hidden: true });

  // ---- scene menu ----
  const fileInput = el('input', { tip: 'Choose a layout file you saved before.', id: 'lb-import-file', type: 'file', accept: '.json,application/json', hidden: true }); fileInput.setAttribute('aria-label', 'Layout file to import');
  const mHome = row('lb-m-home', 'home', 'Layout Builder home', 'Goes back to the start of this page.'), mNew = row('lb-m-new', 'plus', 'New scene', 'Starts an empty layout.'), mBrowse = row('lb-m-browse', 'library', 'Browse all sessions', 'Shows the layouts you worked on before.'), mImport = row('lb-m-import', 'up', 'Import a layout file', 'Opens a layout saved on your computer.'), mSettings = row('lb-m-settings', 'gear', 'Settings', 'Opens the settings page.');
  const sceneName = el('b', { id: 'lb-scene-name' }), sceneAge = el('small', { id: 'lb-scene-age' });
  const withChevron = (b) => { b.append(el('span', { className: 'lb-r' }, icon('chev', 15))); b.setAttribute('aria-expanded', 'false'); return b; };
  const mSend = withChevron(row('lb-m-send', 'send', 'Send to', 'Lists the tools that can use this layout.'));
  const sendScene = row('lb-send-scene', 'video', 'Scene Builder', 'Opens this layout to build and film it.'), sendLight = row('lb-send-lighting', 'gear', 'Lighting', 'Opens this layout to set the lights.'), sendPicture = row('lb-send-picture', 'camera', 'Picture Maker', 'Makes a picture from this layout view.');
  const sendSub = el('div', { id: 'lb-sendsub', className: 'lb-subrows', hidden: true }, sendScene, sendLight, sendPicture);
  const mGlb = row('lb-m-glb', 'mesh', 'Download GLB', 'Saves the scene as a 3D model file.'), mExport = row('lb-m-export', 'down', 'Export layout file', 'Saves this layout to your computer.');
  const mReplay = row('lb-m-replay', 'clock', 'View replay', 'Plays back how this layout was built, step by step.');
  const mManage = withChevron(row('lb-m-manage', 'dots', 'Manage this scene', 'Opens rename, copy and delete.'));
  const mRename = row('lb-m-rename', 'layout', 'Rename', 'Gives this layout a new name.'), mDuplicate = row('lb-m-duplicate', 'pip', 'Duplicate as a new scene', 'Makes a second copy of this layout.'), mDelete = row('lb-m-delete', 'x', 'Delete this scene', 'Removes this layout after asking you first.');
  const manageSub = el('div', { id: 'lb-managesub', className: 'lb-subrows', hidden: true }, mRename, mDuplicate, mDelete);
  const recentList = el('div', { id: 'lb-recent' });
  const sceneMenu = float('lb-scenemenu', mHome, mNew, mBrowse, mImport, mSettings, el('h6', { textContent: 'Current scene' }),
    el('div', { className: 'lb-current' }, sceneName, sceneAge, mSend, sendSub, mGlb, mExport, mReplay, mManage, manageSub),
    el('h6', { textContent: 'Recent scenes' }), recentList);
  sceneMenu.id = 'lb-scenemenu';

  // ---- confirm / rename box ----
  const askText = el('p', { id: 'lb-ask-text' });
  const askInput = el('input', { tip: 'Type the new name for this layout.', id: 'lb-ask-input', type: 'text', maxLength: 60 }); askInput.setAttribute('aria-label', 'Scene name');
  const askYes = el('button', { tip: 'Goes ahead with this action.', id: 'lb-ask-yes', type: 'button', className: 'lb-btn' }), askNo = el('button', { tip: 'Closes this without changing anything.', id: 'lb-ask-no', type: 'button', className: 'lb-btn quiet', textContent: 'Cancel' });
  const askBox = el('div', { id: 'lb-ask', className: 'lb-ask', role: 'alertdialog', hidden: true }, el('div', { className: 'lb-askcard' }, askText, askInput, el('div', { className: 'lb-bar' }, askYes, askNo)));
  askBox.setAttribute('aria-labelledby', 'lb-ask-text');
  let askDone = null;
  function ask({ text, yes, value = null }) {
    askDone?.(null);
    askText.textContent = text; askYes.textContent = yes; askInput.hidden = value === null; askInput.value = value ?? '';
    askBox.hidden = false; (value === null ? askNo : askInput).focus();
    return new Promise((resolve) => { askDone = (r) => { askDone = null; askBox.hidden = true; resolve(r); }; });
  }
  askYes.addEventListener('click', () => askDone?.(askInput.hidden ? true : askInput.value));
  askNo.addEventListener('click', () => askDone?.(null));
  askInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); askDone?.(askInput.value); } });

  const noGl = el('p', { id: 'lb-nogl', className: 'lb-empty', textContent: 'This browser cannot draw 3D (WebGL is off or missing), so the plan is not shown. Add, export, import and the outline still work.', hidden: true });
  canvasBox.append(stage, overlay, picFrame, pipBox, empty, noGl, topLeft, viewMenu, panelViewport, panelNav, panelGizmo, pill, picBar, topRight, searchPanel,
    leftPair, coach, outlinePanel, chatPanel, rightPair, inspectorPanel, layersPanel, modeCard, blueprintPanel, addBtn, addMenu, pipWrap, sceneMenu, status, fileInput, askBox);

  // ================= popovers and side panels =================
  const pops = { // id -> [panel, opener, group]
    viewport: [panelViewport, viewButtons[0], 'view'], nav: [panelNav, viewButtons[1], 'view'], gizmo: [panelGizmo, viewButtons[2], 'view'],
    scene: [sceneMenu, menuBtn, 'menu'], search: [searchPanel, searchBtn, 'search'], add: [addMenu, addBtn, 'add'], blueprint: [blueprintPanel, bpMore, 'mode'],
    outline: [outlinePanel, outlineBtn, 'left'], chat: [chatPanel, chatBtn, 'left'], inspector: [inspectorPanel, inspectorBtn, 'right'], layers: [layersPanel, layersBtn, 'right'],
  };
  const open = new Set();
  for (const [p] of Object.values(pops)) p.hidden = true;
  const SIDE = new Set(['left', 'right']); // these stay open while you work on the plan
  function setOpen(name, on) {
    const [panel, opener] = pops[name];
    panel.hidden = !on; opener.setAttribute('aria-expanded', String(on));
    if (on) open.add(name); else open.delete(name);
  }
  // Opens `name` (closing whatever else is open in the same group or, for menus, any other menu). show(null, group) closes a group.
  function show(name, group = name && pops[name][2]) {
    const was = name && open.has(name);
    for (const n of [...open]) { const g = pops[n][2]; if (g === group || (!SIDE.has(group) && !SIDE.has(g))) setOpen(n, false); }
    modeCard.dataset.open = String(group === 'mode' && !!name);
    if (!name || was) return false;
    setOpen(name, true);
    if (group !== 'mode') modeCard.dataset.open = 'false';
    return true;
  }
  const closeMenus = () => { for (const n of [...open]) if (!SIDE.has(pops[n][2])) setOpen(n, false); modeCard.dataset.open = 'false'; };
  const narrowViewMenu = () => { viewMenu.dataset.wide = 'false'; };
  canvasBox.addEventListener('pointerdown', (e) => {
    if (!viewMenu.contains(e.target)) narrowViewMenu();
    const inside = [...open].some((n) => pops[n][0].contains(e.target) || pops[n][1].contains(e.target));
    if (!inside && !modeCard.contains(e.target)) closeMenus();
  }, true);
  canvasBox.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (askDone) { e.preventDefault(); askDone(null); return; }
    const n = [...open].pop();
    if (n) { e.preventDefault(); e.stopPropagation(); const opener = pops[n][1]; setOpen(n, false); modeCard.dataset.open = 'false'; opener.focus(); }
  });
  viewButtons[0].addEventListener('click', () => { show('viewport'); });
  viewButtons[1].addEventListener('click', () => { show('nav'); });
  viewButtons[2].addEventListener('click', () => { show('gizmo'); });
  menuBtn.addEventListener('click', () => { narrowViewMenu(); if (show('scene')) drawSceneMenu(); });
  searchBtn.addEventListener('click', () => { if (show('search')) { searchInput.value = ''; drawSearch(); searchInput.focus(); } });
  addBtn.addEventListener('click', () => { if (show('add')) { addFilter.value = ''; drawAddList(); addFilter.focus(); } });
  bpMore.addEventListener('click', () => { setMode('blueprint'); if (show('blueprint')) modeCard.dataset.open = String(!window.matchMedia('(max-width: 700px)').matches); }); // on a phone the settings take the card's place
  outlineBtn.addEventListener('click', () => { if (show('outline')) drawOutline(); });
  const openChat = () => { dismissCoach(); if (show('chat')) chatInput.focus(); };
  chatBtn.addEventListener('click', openChat);
  inspectorBtn.addEventListener('click', () => { if (show('inspector')) drawInspector(); });
  layersBtn.addEventListener('click', () => { if (show('layers')) drawLayers(); });
  function dismissCoach() { if (coach.hidden) return; coach.hidden = true; keepPut(L.COACH_KEY, 'seen'); }
  coachOk.addEventListener('click', dismissCoach);
  coachX.addEventListener('click', dismissCoach);
  // ================= three.js =================
  let renderer = null;
  try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch { renderer = null; }
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#ffffff');
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8a80, 2.1), sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(-40, 80, -25); scene.add(hemi, sun);
  const planCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 5000);
  planCam.up.set(0, 0, -1);
  const tiltCam = new THREE.PerspectiveCamera(45, 1, 0.1, 5000);
  const pipCam = new THREE.PerspectiveCamera(45, 1.6, 0.1, 5000);
  let controls = null;
  let view = { ...L.DEFAULT_VIEW };
  let tilted = false, pageStep = 'layout', needFit = true, dirty = true, queued = false;

  const itemGroup = new THREE.Group(), terrainGroup = new THREE.Group(), lineGroup = new THREE.Group(), gridGroup = new THREE.Group();
  scene.add(terrainGroup, itemGroup, lineGroup, gridGroup);
  const GEO = {
    box: new THREE.BoxGeometry(1, 1, 1), cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 24), cone: new THREE.ConeGeometry(0.5, 1, 24),
    sphere: new THREE.SphereGeometry(0.5, 24, 16), plane: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  };
  // Edges of each unit shape, once. A smooth sphere has no sharp edges, so it gets its three great circles.
  const unitEdges = new Map();
  function edgesOf(type) {
    if (unitEdges.has(type)) return unitEdges.get(type);
    let a;
    if (type === 'sphere') {
      a = [];
      for (let plane = 0; plane < 3; plane++) {
        const at = (i) => { const t = (i / 24) * Math.PI * 2, u = Math.cos(t) * 0.5, v = Math.sin(t) * 0.5; return plane === 0 ? [u, 0, v] : plane === 1 ? [u, v, 0] : [0, u, v]; };
        for (let i = 0; i < 24; i++) a.push(...at(i), ...at(i + 1));
      }
    } else { const e = new THREE.EdgesGeometry(GEO[type] ?? GEO.box, 20); a = Array.from(e.getAttribute('position').array); e.dispose(); }
    unitEdges.set(type, a);
    return a;
  }
  const trimeshGeos = new WeakMap(), trimeshEdges = new WeakMap(), ownGeos = [];
  function trimeshGeometry(t) {
    let g = trimeshGeos.get(t.positions);
    if (!g) {
      g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(t.positions, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(t.normals, 3));
      g.setIndex(t.indices); g.computeBoundingSphere();
      trimeshGeos.set(t.positions, g);
    }
    return g;
  }
  // Scene meshes to draw for one item. Cast and cameras are drawn here as simple markers (Scene Builder draws them as figures).
  function drawList(items, scene) {
    const meshes = scene.meshes, sel = replay ? null : app.selection.get(), own = new Map(items.map((i) => [`${i.layer}/${i.id}`, i]));
    const out = [], marked = new Set();
    for (const m of meshes) {
      if (m.type === 'terrain') continue;
      const key = `${m.layer}/${m.id}`, item = own.get(key);
      if (!item) continue;
      const isSel = !!sel && sel.layer === m.layer && sel.id === m.id;
      const cast = m.layer === 'cast' && CAST_KINDS.includes(m.kind), camera = m.layer === 'shoot' && m.kind === 'camera';
      if (!cast && !camera) { out.push({ ...m, itemKey: key }); continue; }
      if (marked.has(key)) continue;
      marked.add(key);
      const [x, y, z] = item.position, turn = item.heading ?? item.rotationY;
      const shape = camera ? { type: 'cone', size: [1.2, 1.2, 1.2], h: 0, colour: '#7b5cd6' }
        : m.kind === 'vehicle' ? { type: 'box', size: [1.8, 1.5, 4.2], h: 0.75, colour: '#c6613f' }
          : m.kind === 'crowd' ? { type: 'cylinder', size: [4, 0.3, 4], h: 0.15, colour: '#3a78b5' } : { type: 'cylinder', size: [0.7, 1.7, 0.7], h: 0.85, colour: '#3a78b5' };
      out.push({ key, itemKey: key, layer: m.layer, id: m.id, kind: m.kind, type: shape.type, size: shape.size, position: [x, y + shape.h, z], rotation: [0, turn, 0], colour: isSel ? SELECTED : shape.colour, selected: isSel });
    }
    return out;
  }
  const clear = (group) => { for (const o of [...group.children]) { o.traverse?.((c) => c.material?.dispose?.()); group.remove(o); } };
  const deg = Math.PI / 180;
  const ghostKinds = new Set(['ground']); // the flat base plane is not picked by a click: a click there is a click on empty ground
  function buildMesh(m, blueprint) {
    const depthOnly = () => new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
    let mesh;
    if (m.type === 'trimesh') {
      mesh = new THREE.Mesh(trimeshGeometry(m.trimesh), blueprint ? depthOnly() : new THREE.MeshStandardMaterial({ color: m.colour, roughness: 0.9, polygonOffset: m.kind === 'ribbon', polygonOffsetFactor: -1, polygonOffsetUnits: -1, flatShading: !!m.flat }));
      mesh.position.set(...m.position);
      if (m.rotation) mesh.rotation.set(m.rotation[0] * deg, m.rotation[1] * deg, m.rotation[2] * deg);
    } else {
      mesh = new THREE.Mesh(GEO[m.type] ?? GEO.box, blueprint ? depthOnly() : new THREE.MeshStandardMaterial({ color: m.colour, side: m.type === 'plane' ? THREE.DoubleSide : THREE.FrontSide }));
      mesh.position.set(...m.position);
      mesh.rotation.set(m.rotation[0] * deg, m.rotation[1] * deg, m.rotation[2] * deg);
      if (m.type === 'head') mesh.geometry = GEO.sphere;
      mesh.scale.set(m.size[0] || 1, m.type === 'plane' ? 1 : m.size[1], m.size[2] || 1);
    }
    mesh.updateMatrixWorld(true);
    mesh.userData = { itemKey: m.itemKey, layer: m.layer, id: m.id, kind: m.kind };
    return mesh;
  }
  const v3 = new THREE.Vector3();
  function worldEdges(mesh, m) {
    let local;
    if (m.type === 'trimesh') {
      local = trimeshEdges.get(m.trimesh.positions);
      if (!local) { const e = new THREE.EdgesGeometry(mesh.geometry, 20); local = Array.from(e.getAttribute('position').array); e.dispose(); trimeshEdges.set(m.trimesh.positions, local); }
    } else local = edgesOf(m.type === 'head' ? 'sphere' : m.type);
    const out = new Array(local.length);
    for (let i = 0; i < local.length; i += 3) { v3.set(local[i], local[i + 1], local[i + 2]).applyMatrix4(mesh.matrixWorld); out[i] = v3.x; out[i + 1] = v3.y; out[i + 2] = v3.z; }
    return out;
  }
  function addLines(segments, colour, opacity, hidden) {
    if (!segments.length || (opacity <= 0 && hidden <= 0)) return;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(segments, 3)); ownGeos.push(g);
    const make = (o, depthFunc, order) => {
      const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity: o, depthFunc, depthWrite: false }));
      l.renderOrder = order; lineGroup.add(l);
    };
    if (opacity > 0) make(opacity, THREE.LessEqualDepth, 3);
    if (hidden > 0) make(hidden, THREE.GreaterDepth, 2); // the parts of a line that something else covers
  }

  let bounds = null, drawn = { items: 0, lines: 0, extended: 0 };
  function rebuild() {
    dirty = true;
    if (!isShown()) return;
    dirty = false;
    const w = replay ? replay.steps.at(replay.at) : world(), shown = replay ? buildScene(w, null) : app.getScene(), items = L.listLayoutItems(w), bp = prefs.blueprint, blueprint = prefs.mode === 'blueprint', colours = L.blueprintColours(bp.colours);
    clear(itemGroup); clear(terrainGroup); clear(lineGroup);
    for (const g of ownGeos.splice(0)) g.dispose();
    canvasBox.dataset.mode = prefs.mode; canvasBox.dataset.colours = String(bp.colours);
    scene.background.set(blueprint ? colours.ground : '#ffffff');
    const box = new THREE.Box3(), meshes = drawList(items, shown), lines = [], flags = [], chosen = [];
    let lineCount = 0, extended = 0;
    for (const m of meshes) {
      const mesh = buildMesh(m, blueprint);
      if (m.kind !== 'ground') box.expandByObject(mesh);
      if (!visible.items) { mesh.material.dispose(); continue; }
      itemGroup.add(mesh);
      if (blueprint) {
        const seg = worldEdges(mesh, m), f = L.outlineFlags(seg);
        const target = m.selected ? chosen : lines;
        const out = L.extendSegments(seg, view.ppm, bp, f);
        for (let i = 0; i < out.length; i += 6) if (out[i] !== seg[i] || out[i + 2] !== seg[i + 2] || out[i + 1] !== seg[i + 1]) extended++;
        for (const n of out) target.push(n);
        if (!m.selected) for (const x of f) flags.push(x);
        lineCount += seg.length / 6;
      }
    }
    // terrain
    const terrain = shown.meshes.find((m) => m.type === 'terrain');
    let contours = 0;
    if (terrain && visible.terrain) {
      const data = { kind: 'heightgrid', ...terrain.terrain }, t = (terrain.label === 'captured' ? terrainMesh : paintedMesh)(data);   // paint borders drawn smoothly
      const g = new THREE.BufferGeometry(); ownGeos.push(g);
      g.setAttribute('position', new THREE.Float32BufferAttribute(t.positions, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(t.normals, 3));
      const palette = MATERIAL_COLOURS.map((c) => new THREE.Color(c)), paint = t.paint ?? data.materials, col = new Float32Array(paint.length * 3);
      // ground shaped by the Ground tool is also shaded by height (low darker, high lighter), so hills and dips show from above
      const low = data.heights.reduce((a, h) => Math.min(a, h), Infinity), span = data.heights.reduce((a, h) => Math.max(a, h), -Infinity) - low;
      const shade = app.terrain()?.shaped && span > 0.2 ? (k) => 0.7 + (0.55 * (t.positions[k * 3 + 1] - low)) / span : () => 1;
      paint.forEach((mi, k) => { const f = shade(k); col[k * 3] = palette[mi].r * f; col[k * 3 + 1] = palette[mi].g * f; col[k * 3 + 2] = palette[mi].b * f; });
      canvasBox.dataset.heightShade = String(!!app.terrain()?.shaped && span > 0.2);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setIndex(t.groups.flatMap((x) => x.indices));
      const mat = blueprint ? new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 })
        : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, wireframe: terrain.label === 'captured' });
      const tm = new THREE.Mesh(g, mat); tm.position.set(...terrain.position); tm.userData = { terrain: true }; terrainGroup.add(tm);
      if (blueprint) {
        const heights = data.heights, lo = Math.min(...heights), hi = Math.max(...heights), e = ((data.size - 1) * data.cell) / 2, [px, py, pz] = terrain.position;
        const raw = L.contourSegments(data, L.contourInterval(lo, hi));
        for (let i = 0; i < raw.length; i += 3) { raw[i] += px; raw[i + 1] += py + 0.02; raw[i + 2] += pz; }
        contours = raw.length / 6;
        addLines(raw, colours.line, bp.contourLines / 100, 0);
        const c = [[-e, -e], [e, -e], [e, e], [-e, e]], border = [];
        c.forEach(([x, z], i) => { const [x2, z2] = c[(i + 1) % 4]; border.push(x + px, py + 0.02, z + pz, x2 + px, py + 0.02, z2 + pz); });
        addLines(border, colours.line, bp.lineOpacity / 100 * 0.5, 0);
      }
      if (box.isEmpty()) box.expandByObject(tm);
    }
    if (blueprint) {
      addLines(lines, colours.line, bp.lineOpacity / 100, (bp.hiddenLines / 100) * (bp.lineOpacity / 100));
      addLines(chosen, colours.selected, 1, 0.6);
    }
    bounds = box.isEmpty() ? null : { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z, maxY: box.max.y };
    drawn = { items: items.length, lines: lineCount, extended };
    canvasBox.dataset.items = String(items.length); canvasBox.dataset.shapes = String(meshes.length); canvasBox.dataset.lines = String(lineCount);
    canvasBox.dataset.extended = String(extended); canvasBox.dataset.contours = String(contours);
    canvasBox.dataset.lineSets = JSON.stringify(lineGroup.children.map((l) => Math.round(l.material.opacity * 100)));
    empty.hidden = items.length > 0 || !!terrain;
    offTip(fitBtn, !bounds, 'Add something to the scene first.');
    if (needFit && bounds) { needFit = false; fit(); }
    invalidate();
  }

  // ---- grid: rebuilt with each frame for the part that is in view ----
  const gridGeo = new THREE.BufferGeometry(), gridMat = new THREE.LineBasicMaterial({ transparent: true, depthWrite: false });
  const gridLines = new THREE.LineSegments(gridGeo, gridMat); gridLines.frustumCulled = false; gridGroup.add(gridLines);
  function drawGrid(w, h) {
    gridLines.visible = prefs.grid;
    if (!prefs.grid) { canvasBox.dataset.grid = 'off'; return; }
    const blueprint = prefs.mode === 'blueprint';
    const ppm = tilted ? Math.max(0.5, h / (2 * tiltCam.position.distanceTo(controls.target) * Math.tan((tiltCam.fov * deg) / 2))) : view.ppm;
    const s = L.gridStep(ppm, prefs.snapSize), cx = tilted ? controls.target.x : view.cx, cz = tilted ? controls.target.z : view.cz;
    const rx = (tilted ? w * 2 : w / 2) / ppm + s, rz = (tilted ? h * 2 : h / 2) / ppm + s, p = [];
    for (let x = Math.ceil((cx - rx) / s) * s; x <= cx + rx; x += s) p.push(x, 0.015, cz - rz, x, 0.015, cz + rz);
    for (let z = Math.ceil((cz - rz) / s) * s; z <= cz + rz; z += s) p.push(cx - rx, 0.015, z, cx + rx, 0.015, z);
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    gridMat.color.set(blueprint ? L.blueprintColours(prefs.blueprint.colours).grid : '#d9d6ca');
    gridMat.opacity = blueprint ? prefs.blueprint.gridOpacity / 100 : 0.7;
    canvasBox.dataset.grid = `${s}@${Math.round(gridMat.opacity * 100)}`;
  }

  const size = () => [stage.clientWidth || 800, stage.clientHeight || 500];
  const camera = () => (tilted ? tiltCam : planCam);
  function updateCameras() {
    const [w, h] = size();
    planCam.left = -w / 2 / view.ppm; planCam.right = w / 2 / view.ppm; planCam.top = h / 2 / view.ppm; planCam.bottom = -h / 2 / view.ppm;
    planCam.position.set(view.cx, 1500, view.cz); planCam.lookAt(view.cx, 0, view.cz); planCam.updateProjectionMatrix(); planCam.updateMatrixWorld(true);
    tiltCam.aspect = w / h; tiltCam.updateProjectionMatrix(); tiltCam.updateMatrixWorld(true);
  }
  const PIP = { w: 240, h: 150, right: 14, bottom: 66 };
  function render() {
    queued = false;
    if (!renderer || !isShown()) return;
    const [w, h] = size();
    updateCameras();
    drawGrid(w, h);
    renderer.setScissorTest(false); renderer.setViewport(0, 0, w, h);
    renderer.render(scene, camera());
    const pip = prefs.pip && pageStep === 'layout' && w > 420;
    pipBox.hidden = !pip;
    if (pip) {
      const c = tilted ? controls.target : v3.set(view.cx, 0, view.cz), span = bounds ? Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ, 20) : 40;
      const d = Math.min(span, h / view.ppm);
      pipCam.position.set(c.x + d * 0.55, d * 0.55, c.z + d * 0.75); pipCam.lookAt(c.x, 0, c.z); pipCam.updateMatrixWorld(true);
      renderer.setScissorTest(true); renderer.setScissor(w - PIP.w - PIP.right, PIP.bottom, PIP.w, PIP.h); renderer.setViewport(w - PIP.w - PIP.right, PIP.bottom, PIP.w, PIP.h);
      renderer.render(scene, pipCam);
      renderer.setScissorTest(false);
    }
    canvasBox.dataset.view = tilted ? 'tilt' : `${view.cx.toFixed(2)},${view.cz.toFixed(2)},${view.ppm.toFixed(3)}`;
    drawGizmo();
  }
  function invalidate() {
    if (queued || !renderer) return;
    queued = true; requestAnimationFrame(render);
  }

  // ---- fitting and moving the view ----
  function fit(target = bounds) {
    const [w, h] = size();
    view = L.fitPlan(target, w, h, { margin: 0.14 });
    if (tilted) lookTilted(view.cx, view.cz, target);
    if (prefs.mode === 'blueprint') rebuild(); else invalidate(); // line overshoot is measured in screen pixels
  }
  function lookTilted(x, z, target) {
    if (!controls) return;
    const span = target ? Math.max(target.maxX - target.minX, target.maxZ - target.minZ, 12) : 40;
    controls.target.set(x, 0, z); tiltCam.position.set(x + span * 0.5, span * 0.75, z + span * 0.8); controls.update();
  }
  function setTilted(on) {
    if (tilted === on) return;
    tilted = on;
    if (controls) { controls.enabled = on; if (on) lookTilted(view.cx, view.cz, bounds); }
    navPlan.setAttribute('aria-pressed', String(!on)); navTilt.setAttribute('aria-pressed', String(on));
    navNote.textContent = on ? 'Drag to turn the view, right drag to move it, scroll to zoom.' : 'Drag to move, scroll or pinch to zoom. North is up.';
    canvasBox.dataset.tilted = String(on);
    invalidate();
  }
  let zoomTimer = 0;
  function zoom(factor, sx, sy) {
    const [w, h] = size();
    if (tilted) { const d = tiltCam.position.clone().sub(controls.target).multiplyScalar(1 / factor); tiltCam.position.copy(controls.target).add(d); controls.update(); invalidate(); return; }
    view = L.zoomAt(view, w, h, sx ?? w / 2, sy ?? h / 2, factor);
    if (prefs.mode === 'blueprint' && prefs.blueprint.extendLines && prefs.blueprint.extendDistance) { clearTimeout(zoomTimer); zoomTimer = setTimeout(rebuild, 160); }
    invalidate();
  }
  zoomIn.addEventListener('click', () => zoom(1.3));
  zoomOut.addEventListener('click', () => zoom(1 / 1.3));
  navPlan.addEventListener('click', () => setTilted(false));
  navTilt.addEventListener('click', () => setTilted(true));
  navPlan.setAttribute('aria-pressed', 'true'); navTilt.setAttribute('aria-pressed', 'false');
  navNote.textContent = 'Drag to move, scroll or pinch to zoom. North is up.';
  canvasBox.dataset.tilted = 'false';

  // ================= pointer: select, move, pan, zoom =================
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const local = (e) => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function setRay(sx, sy) { const [w, h] = size(); updateCameras(); ndc.set((sx / w) * 2 - 1, -(sy / h) * 2 + 1); ray.setFromCamera(ndc, camera()); }
  function hitItem(sx, sy) {
    setRay(sx, sy);
    const hit = ray.intersectObjects(itemGroup.children, false).find((x) => !ghostKinds.has(x.object.userData.kind));
    return hit ? hit.object.userData : null;
  }
  function onPlane(sx, sy, y) { setRay(sx, sy); const p = new THREE.Vector3(); return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), p) ? p : null; }
  const selectedEntry = () => { const s = app.selection.get(); return s ? L.listLayoutItems(world()).find((i) => i.layer === s.layer && i.id === s.id) ?? null : null; };
  const project = (x, y, z) => { const [w, h] = size(); v3.set(x, y, z).project(camera()); return [(v3.x + 1) * w / 2, (1 - v3.y) * h / 2]; };

  // The gizmo is drawn flat over the canvas: red arrow moves along x, blue along z, the square moves both.
  let drag = null;
  function drawGizmo() {
    overlay.replaceChildren();
    const item = pageStep === 'layout' && visible.items ? selectedEntry() : null;
    canvasBox.dataset.gizmo = 'none';
    if (!item || !prefs.gizmo || !L.isMovable(item)) return;
    const [x, y, z] = drag?.to ?? item.position;
    updateCameras();
    const [cx, cy] = project(x, y, z);
    const axis = (dx, dz, colour, name) => {
      const [px, py] = project(x + dx, y, z + dz), len = Math.hypot(px - cx, py - cy) || 1, ux = (px - cx) / len, uy = (py - cy) / len;
      const ex = cx + ux * 62, ey = cy + uy * 62;
      const g = svg('g', { class: 'lb-handle', 'data-axis': name, 'data-x': ex.toFixed(1), 'data-y': ey.toFixed(1) });
      g.append(svg('line', { x1: cx, y1: cy, x2: ex, y2: ey, stroke: colour, 'stroke-width': 3 }),
        svg('path', { d: `M${ex + ux * 10} ${ey + uy * 10}L${ex - uy * 6} ${ey + ux * 6}L${ex + uy * 6} ${ey - ux * 6}z`, fill: colour }),
        svg('circle', { cx: ex, cy: ey, r: 13, fill: 'transparent' }));
      overlay.append(g);
    };
    axis(1, 0, '#d9480f', 'x'); axis(0, 1, '#2f6fd0', 'z');
    const centre = svg('rect', { x: cx - 8, y: cy - 8, width: 16, height: 16, rx: 3, class: 'lb-handle', 'data-axis': 'xz', fill: '#ffffff', stroke: '#141413', 'stroke-width': 1.5 });
    overlay.append(centre);
    if (drag?.to) { const t = svg('text', { x: cx + 14, y: cy - 14, class: 'lb-gtext' }); t.textContent = `${x}, ${z}`; overlay.append(t); }
    canvasBox.dataset.gizmo = `${cx.toFixed(1)},${cy.toFixed(1)}`;
  }

  const pointers = new Map();
  let gesture = null;
  function startMove(e, item, axis) {
    const [sx, sy] = local(e), from = onPlane(sx, sy, item.position[1]);
    if (!from) return;
    drag = { item, axis, from, to: null };
    gesture = { kind: 'move', id: e.pointerId, x: sx, y: sy, moved: false };
  }
  stage.addEventListener('pointerdown', (e) => {
    if (e.button > 1) return;
    const [sx, sy] = local(e);
    pointers.set(e.pointerId, [sx, sy]);
    stage.focus({ preventScroll: true });
    if (pointers.size === 2) { drag = null; const [a, b] = [...pointers.values()]; gesture = { kind: 'pinch', d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 }; return; }
    const hit = pageStep === 'layout' ? hitItem(sx, sy) : null, item = selectedEntry();
    if (controls) controls.enabled = tilted;
    if (hit && item && hit.layer === item.layer && hit.id === item.id && prefs.gizmo && L.isMovable(item) && e.button === 0) { if (controls) controls.enabled = false; startMove(e, item, 'xz'); }
    else gesture = { kind: 'pan', id: e.pointerId, x: sx, y: sy, lx: sx, ly: sy, moved: false };
    try { stage.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
  }, true);
  overlay.addEventListener('pointerdown', (e) => {
    const handle = e.target.closest('.lb-handle'), item = selectedEntry();
    if (!handle || !item) return;
    e.preventDefault();
    pointers.set(e.pointerId, local(e));
    startMove(e, item, handle.dataset.axis);
  });
  const move = (e) => {
    if (!pointers.has(e.pointerId) || !gesture) return;
    const [sx, sy] = local(e);
    pointers.set(e.pointerId, [sx, sy]);
    if (gesture.kind === 'pinch') {
      if (pointers.size < 2 || tilted) return;
      const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
      zoom(d / gesture.d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); gesture.d = d; return;
    }
    if (!gesture.moved && Math.hypot(sx - gesture.x, sy - gesture.y) <= 4) return;
    gesture.moved = true;
    if (gesture.kind === 'pan') {
      if (!tilted) { view = L.panView(view, sx - gesture.lx, sy - gesture.ly); invalidate(); }
      gesture.lx = sx; gesture.ly = sy; return;
    }
    const now = onPlane(sx, sy, drag.item.position[1]);
    if (!now) return;
    let [x, y, z] = drag.item.position;
    if (drag.axis !== 'z') x += now.x - drag.from.x;
    if (drag.axis !== 'x') z += now.z - drag.from.z;
    const s = prefs.snap ? prefs.snapSize : 0;
    if (drag.axis !== 'z') x = L.snap(x, s);
    if (drag.axis !== 'x') z = L.snap(z, s);
    drag.to = [x, y, z];
    const dx = x - drag.item.position[0], dz = z - drag.item.position[2];
    for (const m of itemGroup.children) {
      if (m.userData.layer !== drag.item.layer || m.userData.id !== drag.item.id) continue;
      m.userData.home ??= m.position.clone();
      m.position.set(m.userData.home.x + dx, m.userData.home.y, m.userData.home.z + dz);
    }
    invalidate();
  };
  const end = (e) => {
    if (!pointers.delete(e.pointerId) || !gesture) return;
    const g = gesture;
    if (g.kind === 'pinch') { if (!pointers.size) gesture = null; return; }
    gesture = null;
    if (controls) controls.enabled = tilted;
    if (g.kind === 'move') {
      const d = drag; drag = null;
      if (d?.to && e.type === 'pointerup') apply([L.moveOp(d.item, ...d.to)], `Moved ${d.item.name} to ${d.to[0]}, ${d.to[2]}. Undo takes it back.`);
      else rebuild();
      return;
    }
    if (!g.moved && e.type === 'pointerup' && pageStep === 'layout') {
      const hit = hitItem(g.x, g.y);
      if (hit) app.select(hit.layer, hit.id); else app.clearSelection();
    }
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  stage.addEventListener('wheel', (e) => {
    if (tilted) return;
    e.preventDefault();
    const [sx, sy] = local(e);
    zoom(Math.exp(-Math.max(-200, Math.min(200, e.deltaY)) * 0.0015), sx, sy);
  }, { passive: false });

  // ================= changes to the world =================
  function apply(ops, message) {
    try { app.nlStore().apply(ops); } catch (e) { tell(false, `Could not do that: ${e.message}`); rebuild(); return false; }
    if (message) tell(true, message);
    return true;
  }
  undoBtn.addEventListener('click', () => { tell(true, app.undo() ? 'Undid the last change.' : 'Nothing to undo.'); });

  // ---- Add ----
  const HIDDEN = new Set(Object.keys(HIDDEN_KINDS));
  function drawAddList() {
    const q = addFilter.value.trim().toLowerCase().replace(/_/g, ' ');
    const names = [...Object.keys(KINDS), ...HIDDEN].filter((k) => !q || L.kindLabel(k).toLowerCase().includes(q));
    addList.replaceChildren(...[['Buildings and landscape', names.filter((k) => !HIDDEN.has(k))], ['Furniture, street and event props', names.filter((k) => HIDDEN.has(k) && !isAnimalKind(k))], ['Animals', names.filter((k) => isAnimalKind(k))]]
      .filter(([, list]) => list.length).flatMap(([title, list]) => [el('h6', { textContent: title }), el('div', { className: 'lb-kinds' }, ...list.map((k) => {
        const b = el('button', { type: 'button', textContent: L.kindLabel(k), title: kindDef(k).description, tip: `Adds ${/^[aeiou]/i.test(L.kindLabel(k)) ? 'an' : 'a'} ${L.kindLabel(k).toLowerCase()} to the scene.` });
        b.dataset.kind = k;
        b.addEventListener('click', () => add(k));
        return b;
      }))]));
    if (!names.length) addList.append(el('p', { className: 'lb-note', textContent: 'No kind matches that.' }));
  }
  function add(kind) {
    const c = tilted ? controls.target : { x: view.cx, z: view.cz };
    const op = L.addItemOp(world(), kind, c.x, c.z, prefs.snap ? prefs.snapSize : 0);
    setOpen('add', false);
    if (apply([op], `Added ${/^[aeiou]/i.test(L.kindLabel(kind)) ? 'an' : 'a'} ${L.kindLabel(kind).toLowerCase()} at the middle of the view. Undo takes it back.`)) { app.select(op.layer ?? 'cast', op.id); addBtn.focus(); }
  }
  addFilter.addEventListener('input', drawAddList);

  // ---- outline and search ----
  function itemButton(i) {
    const sel = app.selection.get();
    const b = el('button', { type: 'button', className: 'lb-ol', tip: `Selects ${i.name} in the scene.` }, el('span', { textContent: i.name }), el('small', { textContent: L.kindLabel(i.kind) }));
    b.dataset.layer = i.layer; b.dataset.id = i.id;
    b.setAttribute('aria-pressed', String(!!sel && sel.layer === i.layer && sel.id === i.id));
    b.addEventListener('click', () => { app.select(i.layer, i.id); centreOn(i); });
    return b;
  }
  function centreOn(i) {
    view = { ...view, cx: i.position[0], cz: i.position[2], ppm: Math.max(view.ppm, 10) };
    if (tilted) lookTilted(i.position[0], i.position[2], { minX: -6, maxX: 6, minZ: -6, maxZ: 6 });
    if (prefs.mode === 'blueprint') rebuild(); else invalidate();
  }
  const LAYER_NAMES = { ground: 'Ground', build: 'Built', cast: 'Cast', shoot: 'Cameras', events: 'Other' };
  function drawOutline() {
    const items = L.listLayoutItems(world());
    outlineList.replaceChildren(...(items.length ? L.ITEM_LAYERS.flatMap((l) => {
      const list = items.filter((i) => i.layer === l);
      return list.length ? [el('h6', { textContent: `${LAYER_NAMES[l]} (${list.length})` }), ...list.map(itemButton)] : [];
    }) : [el('p', { className: 'lb-note', textContent: 'No objects yet.' })]));
  }
  function drawSearch() {
    const hits = L.searchItems(L.listLayoutItems(world()), searchInput.value);
    searchList.replaceChildren(...(hits.length ? hits.map((i) => el('li', {}, itemButton(i))) : [el('li', { className: 'lb-note', textContent: 'Nothing has that name or kind.' })]));
  }
  searchInput.addEventListener('input', drawSearch);
  searchInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); searchList.querySelector('button')?.click(); } });

  // ---- inspector ----
  const numberField = (id, label, value, onChange, extra = {}) => {
    const input = el('input', { tip: `Set the value of ${label.toLowerCase()}.`, id, type: 'number', step: 'any', value: String(value), ...extra });
    input.addEventListener('change', () => { const v = Number(input.value); if (input.value.trim() !== '' && Number.isFinite(v)) onChange(v); else input.value = String(value); });
    return el('label', { className: 'lb-field' }, el('span', { textContent: label }), input);
  };
  function drawInspector() {
    const i = selectedEntry();
    if (!i) { inspectorBody.replaceChildren(el('p', { className: 'lb-note', textContent: 'Nothing selected. Click an object on the plan, or pick one in the outline.' })); return; }
    const movable = L.isMovable(i), dis = movable ? {} : { disabled: true };
    const [x, y, z] = i.position.map((v) => Math.round(v * 1000) / 1000);
    const at = (nx, ny, nz) => apply([L.moveOp(i, nx, ny, nz)], `Moved ${i.name}. Undo takes it back.`);
    const kids = [el('p', { id: 'lb-insp-name' }, el('b', { textContent: i.name }), el('small', { textContent: ` ${L.kindLabel(i.kind)}, ${LAYER_NAMES[i.layer].toLowerCase()} layer` })),
      el('h6', { textContent: 'Position (metres)' }),
      el('div', { className: 'lb-fields' }, numberField('lb-insp-x', 'X east', x, (v) => at(v, y, z), dis), numberField('lb-insp-y', 'Y up', y, (v) => at(x, v, z), dis), numberField('lb-insp-z', 'Z south', z, (v) => at(x, y, v), dis))];
    if (i.layer !== 'shoot') kids.push(numberField('lb-insp-turn', 'Turn (degrees)', Math.round(i.heading ?? i.rotationY), (v) => apply([L.turnOp(i, v)], `Turned ${i.name}. Undo takes it back.`)));
    const def = i.layer !== 'cast' && kindDef(i.kind);
    if (def) kids.push(el('h6', { textContent: 'Size' }), el('div', { className: 'lb-fields' }, ...def.params.map((p) => numberField(`lb-insp-p-${p.name}`, p.name.replace(/([A-Z])/g, ' $1').toLowerCase(), i.params?.[p.name] ?? p.default,
      (v) => apply([{ op: 'set_params', layer: i.layer, id: i.id, params: { [p.name]: v } }], `Changed ${i.name}. Undo takes it back.`), { min: p.min, max: p.max }))));
    if (!movable) kids.push(el('p', { className: 'lb-note', textContent: 'A camera follows its keyframes. Move it in Scene Builder, Shoot step.' }));
    const del = el('button', { tip: 'Removes the selected object.', id: 'lb-insp-delete', type: 'button', className: 'lb-btn quiet', textContent: 'Delete' });
    del.addEventListener('click', () => { const r = app.removeSelected(); tell(r.ok, r.message); });
    kids.push(del);
    inspectorBody.replaceChildren(...kids);
  }

  // ================= view modes =================
  let spark = null, SparkMesh = null, splatMesh = null, splatKey = '';
  const capturedFile = () => {
    const item = app.captured(), file = document.getElementById('captured-panel')?.splatFile;
    return item && file && safeName(file.name) === item.fileName ? file : null;
  };
  const splatReason = () => (!app.captured() ? 'This scene has no captured splat layer'
    : !capturedFile() ? 'The splat file is not saved in the world: pick it again in Scene Builder, Scan panel' : !renderer ? 'This browser cannot draw 3D' : '');
  function applyVisibility() { if (splatMesh) splatMesh.visible = prefs.mode === 'splat' && visible.captured && !!capturedFile() && !app.captured()?.hidden; invalidate(); }
  async function loadSplat() {
    const file = capturedFile(), item = app.captured();
    if (!file || !item) return;
    // Spark is the module the Scan panel already loaded when the file was picked; this page loads nothing itself.
    const mod = document.getElementById('captured-panel')?.sparkModule;
    if (!mod) throw new Error('pick the splat file again in Scene Builder, Scan panel');
    if (!spark) { SparkMesh = mod.SplatMesh; spark = new mod.SparkRenderer({ renderer }); scene.add(spark); }
    const key = `${file.name}/${file.size}/${file.lastModified}`;
    if (key !== splatKey) {
      const next = new SparkMesh({ fileBytes: new Uint8Array(await file.arrayBuffer()), fileName: item.fileName });
      await next.initialized;
      if (splatMesh) { scene.remove(splatMesh); splatMesh.dispose?.(); }
      splatMesh = next; splatKey = key; scene.add(splatMesh);
    }
    splatMesh.scale.setScalar(item.scale); splatMesh.rotation.set(...rotationOf(item).map((d) => d * deg)); splatMesh.position.set(...item.position); splatMesh.updateMatrixWorld(true);
    applyVisibility();
    canvasBox.dataset.splat = 'drawn';
    for (const t of [200, 600, 1500, 3000]) setTimeout(invalidate, t); // the splat sorts itself over the next frames
  }
  function drawModes() {
    const reason = splatReason();
    const b = modeButtons[2];
    b.disabled = !!reason; b.title = reason || 'Splat'; b.dataset.tip = reason ? `${reason}.` : 'Shows the scanned real place as photographed.'; b.setAttribute('aria-label', reason ? `Splat (not available: ${reason.toLowerCase()})` : 'Splat');
    b.querySelector('small')?.remove();
    if (reason) b.append(el('small', { textContent: app.captured() ? 'File not loaded' : 'No splat layer' }));
    for (const m of modeButtons) m.setAttribute('aria-pressed', String(m.dataset.mode === prefs.mode));
  }
  function setMode(mode) {
    if (mode === 'splat' && splatReason()) return;
    const was = prefs.mode;
    if (was === mode) return;
    prefs.mode = mode; savePrefs();
    if (mode === 'splat') setTilted(true); else if (was === 'splat') setTilted(false); // splats are drawn with a perspective camera
    drawModes(); rebuild(); applyVisibility();
    if (mode === 'splat') loadSplat().catch((e) => { tell(false, `Could not draw the splat: ${e?.message ?? e}`); setMode('geometry'); });
  }
  for (const b of modeButtons) b.addEventListener('click', () => {
    const wasOpen = modeCard.dataset.open === 'true';
    setMode(b.dataset.mode);
    if (!wasOpen) { closeMenus(); modeCard.dataset.open = 'true'; }
    else if (b.dataset.mode === 'blueprint') { if (!open.has('blueprint')) show('blueprint'); modeCard.dataset.open = 'true'; }
    else if (open.has('blueprint')) { setOpen('blueprint', false); }
  });
  function drawLayers() {
    const reason = splatReason();
    const input = layerCaptured.querySelector('input');
    offTip(input, !!reason, `${reason ? reason[0].toUpperCase() + reason.slice(1) : ''}.`);
    layerNote.textContent = reason ? `Captured place: ${reason}.` : 'The captured place is drawn in the Splat view mode.';
  }

  // ================= steps: layout, picture, video =================
  function setStep(next) {
    pageStep = next;
    canvasBox.dataset.step = next;
    stepLayout.setAttribute('aria-current', String(next === 'layout')); stepPicture.setAttribute('aria-current', String(next === 'picture'));
    stepLayout.classList.toggle('on', next === 'layout'); stepPicture.classList.toggle('on', next === 'picture');
    picFrame.hidden = next !== 'picture'; picBar.hidden = next !== 'picture';
    if (next === 'picture') { closeMenus(); show(null, 'left'); show(null, 'right'); narrowViewMenu(); dismissCoach(); app.clearSelection(); }
    invalidate();
  }
  stepLayout.addEventListener('click', () => setStep('layout'));
  stepPicture.addEventListener('click', () => setStep('picture'));
  stepVideo.addEventListener('click', () => {
    setStep('layout');
    frame.navigate('scene-builder');
    setTimeout(() => { const b = document.querySelector('#steps .step[data-step="shoot"]'); if (b && b.getAttribute('aria-expanded') !== 'true') b.click(); }, 60);
  });
  picPng.addEventListener('click', () => {
    if (!renderer) return tell(false, 'This browser cannot draw 3D, so there is no picture to save.');
    render();
    const box = picFrame.getBoundingClientRect(), r = renderer.domElement.getBoundingClientRect(), k = renderer.domElement.width / r.width;
    const out = el('canvas', { width: Math.round(box.width * k), height: Math.round(box.height * k) });
    out.getContext('2d').drawImage(renderer.domElement, (box.left - r.left) * k, (box.top - r.top) * k, out.width, out.height, 0, 0, out.width, out.height);
    const name = `${L.fileSlug(app.worldName())}-plan.png`;
    out.toBlob((blob) => {
      if (!blob) { log('Plan picture', 'Failed', 'The picture could not be made.'); return tell(false, 'The picture could not be made.'); }
      download(blob, 'image/png', name);
      log('Plan picture', 'Succeeded', `${name}, ${out.width} x ${out.height}`);
      tell(true, `Saved ${name} (${out.width} x ${out.height}).`);
    }, 'image/png');
  });
  async function sendToPicture() {
    const text = L.describeLayout(world(), bounds);
    await keepPut(L.PREFILL_KEY, text);
    log('Send to Picture Maker', 'Succeeded', text);
    setStep('layout');
    frame.navigate('picture-maker');
  }
  picSend.addEventListener('click', sendToPicture);
  fitBtn.addEventListener('click', () => {
    const s = app.selection.get();
    if (!s) return fit();
    const box = new THREE.Box3();
    for (const m of itemGroup.children) if (m.userData.layer === s.layer && m.userData.id === s.id) box.expandByObject(m);
    fit(box.isEmpty() ? bounds : { minX: box.min.x - 3, maxX: box.max.x + 3, minZ: box.min.z - 3, maxZ: box.max.z + 3 });
  });
  resetBtn.addEventListener('click', () => { closeMenus(); setStep('layout'); setTilted(false); if (prefs.mode === 'splat') setMode('geometry'); fit(); });
  fullBtn.addEventListener('click', () => {
    const done = document.fullscreenElement ? document.exitFullscreen() : canvasBox.requestFullscreen();
    Promise.resolve(done).catch(() => tell(false, 'The browser did not allow full screen.'));
  });
  pipBtn.addEventListener('click', () => { prefs.pip = !prefs.pip; savePrefs(); pipBtn.setAttribute('aria-pressed', String(prefs.pip)); if (!prefs.pip) pipBox.hidden = true; invalidate(); });

  // ================= scene menu =================
  // The top bar keeps the frame's own "Unsaved scene" until the scene's name changes while the page is open (rename, duplicate, import, new).
  let openedName = null, openedAt = Date.now(), firstName = null;
  function noteScene() {
    const name = app.worldName();
    if (firstName === null) firstName = name;
    if (name !== openedName) { openedName = name; openedAt = Date.now(); }
    frame.setCrumb({ session: name === firstName ? 'Unsaved scene' : name }, 'layout-builder');
  }
  function drawSceneMenu() {
    sceneName.textContent = app.worldName(); sceneAge.textContent = `Opened ${L.ago(openedAt)}`;
    sendSub.hidden = true; manageSub.hidden = true; mSend.setAttribute('aria-expanded', 'false'); mManage.setAttribute('aria-expanded', 'false');
    const nothing = !L.listLayoutItems(world()).length && !app.terrain();
    mGlb.disabled = nothing; mGlb.title = nothing ? 'This scene is empty' : ''; mGlb.dataset.tip = nothing ? 'This scene is empty.' : 'Saves the scene as a 3D model file.';
    sendPicture.disabled = nothing; sendPicture.title = nothing ? 'This scene is empty' : ''; sendPicture.dataset.tip = nothing ? 'This scene is empty.' : 'Makes a picture from this layout view.';
    const current = saveWorld(world());
    const list = recent.filter((r) => r.text !== current);
    recentList.replaceChildren(...(list.length ? list.map((r) => {
      const b = el('button', { type: 'button', className: 'lb-mi lb-recent', tip: `Opens the layout called ${r.name}.` }, el('span', { textContent: r.name }), el('small', { className: 'lb-r', textContent: L.ago(r.at) }));
      b.addEventListener('click', () => openRecent(r));
      return b;
    }) : [el('p', { className: 'lb-note', textContent: 'No recent scenes' })]));
  }
  // The scene being replaced is kept here (in this browser) so it can be opened again.
  async function remember() {
    const w = world();
    if (!L.listLayoutItems(w).length && !w.layers.ground.items.length) return;
    recent = L.pushRecent(recent, { name: w.name, at: Date.now(), text: saveWorld(w) });
    await keepPut(L.RECENT_KEY, JSON.stringify(recent));
  }
  function swap(next, message) {
    const r = app.restoreWorld(next);
    if (!r.ok) { tell(false, r.message); return false; }
    needFit = true; app.clearSelection(); noteScene(); rebuild();
    tell(true, message);
    return true;
  }
  async function openRecent(r) {
    let next;
    try { next = loadWorld(r.text); } catch (e) { return tell(false, `That copy cannot be opened: ${e.message}`); }
    show(null, 'menu');
    await remember();
    swap(next, `Opened "${r.name}". Undo goes back to the scene you had.`);
  }
  mHome.addEventListener('click', () => { show(null, 'menu'); resetBtn.click(); });
  mNew.addEventListener('click', async () => {
    show(null, 'menu');
    if (!(await ask({ text: 'Start a new, empty scene? The scene you have now is kept under Recent scenes, and Undo brings it back.', yes: 'New scene' }))) return;
    await remember();
    swap(createWorld('Unsaved scene'), 'New empty scene. Undo brings the last one back.');
  });
  mBrowse.addEventListener('click', () => { show(null, 'menu'); frame.navigate('settings'); });
  mSettings.addEventListener('click', () => { show(null, 'menu'); frame.navigate('settings'); });
  mImport.addEventListener('click', () => { fileInput.value = ''; fileInput.click(); });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    show(null, 'menu');
    let next;
    try {
      if (f.size > 20_000_000) throw new Error('the file is larger than 20 MB');
      const text = await f.text(), parsed = JSON.parse(text);
      next = parsed?.format === ENVELOPE_FORMAT ? openEnvelope(text) : loadWorld(text);
    } catch (e) {
      log('Import layout', 'Failed', `${f.name}: ${e.message}`);
      return tell(false, `Could not import ${f.name}: ${e.message}`);
    }
    await remember();
    if (swap(next, `Imported "${next.name}". Undo goes back to the scene you had.`)) log('Import layout', 'Succeeded', f.name);
  });
  mSend.addEventListener('click', () => { sendSub.hidden = !sendSub.hidden; mSend.setAttribute('aria-expanded', String(!sendSub.hidden)); });
  mManage.addEventListener('click', () => { manageSub.hidden = !manageSub.hidden; mManage.setAttribute('aria-expanded', String(!manageSub.hidden)); });
  sendScene.addEventListener('click', () => { show(null, 'menu'); frame.navigate('scene-builder'); });
  sendLight.addEventListener('click', () => { show(null, 'menu'); frame.navigate('lighting'); });
  sendPicture.addEventListener('click', () => { show(null, 'menu'); sendToPicture(); });
  mExport.addEventListener('click', () => {
    show(null, 'menu');
    try {
      const name = `${L.fileSlug(app.worldName())}.world.json`;
      download(saveWorld(world()), 'application/json', name);
      log('Export layout file', 'Succeeded', name); tell(true, `Saved ${name}.`);
    } catch (e) { log('Export layout file', 'Failed', e.message); tell(false, `Could not export: ${e.message}`); }
  });
  let faces = null;
  mGlb.addEventListener('click', async () => {
    show(null, 'menu');
    if (app.needsHeads()) { faces ??= createFaces(); tell(true, 'Loading the human head model (about 32 MB, once)...'); await faces.ensure(); }
    const r = await withModels(app, app.exportGlb({ headPieces: faces ? (f) => faces.pieces(f) : null })); // imported models go in with their textures (a box when a file is missing)
    if (r.ok) download(r.bytes, 'model/gltf-binary', r.filename);
    log('Export GLB', r.ok ? 'Succeeded' : 'Failed', r.ok ? r.filename : r.message);
    tell(r.ok, r.message);
  });
  mRename.addEventListener('click', async () => {
    show(null, 'menu');
    const name = await ask({ text: 'New name for this scene', yes: 'Rename', value: app.worldName() });
    if (typeof name !== 'string') return;
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!clean) return tell(false, 'A scene needs a name.');
    const w = world(); w.name = clean;
    const r = app.restoreWorld(w);
    noteScene(); tell(r.ok, r.ok ? `Renamed to "${clean}". Undo takes it back.` : r.message);
  });
  mDuplicate.addEventListener('click', async () => {
    show(null, 'menu');
    await remember();
    const w = world(); w.name = `${w.name} copy`.slice(0, 60);
    const r = app.restoreWorld(w);
    noteScene(); tell(r.ok, r.ok ? `You are now working on "${w.name}". The original is under Recent scenes.` : r.message);
  });
  mDelete.addEventListener('click', async () => {
    show(null, 'menu');
    if (!(await ask({ text: `Delete "${app.worldName()}" from this page? Undo brings it back until you reload. A copy you saved with Save is not touched.`, yes: 'Delete' }))) return;
    const current = saveWorld(world());
    recent = recent.filter((r) => r.text !== current);
    await keepPut(L.RECENT_KEY, JSON.stringify(recent));
    swap(createWorld('Unsaved scene'), 'Scene deleted. Undo brings it back.');
  });

  // ================= view replay =================
  // Plays back the undo list of this visit, step by step, in the plan view. The world itself is never touched: only what is drawn changes,
  // and a cover over the page keeps clicks and keys from editing while it runs.
  let replay = null, replayTimer = 0;
  const rpText = el('p', { id: 'lb-replay-step' });
  rpText.setAttribute('role', 'status'); rpText.setAttribute('aria-live', 'polite');
  const rpButton = (id, textContent, tip) => el('button', { id, type: 'button', className: 'lb-btn quiet', textContent, tip });
  const rpPrev = rpButton('lb-rp-prev', 'Step back', 'Shows the step before this one.'), rpPlay = rpButton('lb-rp-play', 'Pause', 'Plays or pauses the replay.');
  const rpNext = rpButton('lb-rp-next', 'Step on', 'Shows the step after this one.'), rpClose = rpButton('lb-rp-close', 'Close replay', 'Goes back to editing the scene as it is.');
  const rpSpeed = el('select', { id: 'lb-rp-speed', tip: 'Choose how fast the replay runs.' }, ...[['0.5', 'Slow'], ['1', 'Normal speed'], ['2', 'Fast'], ['4', 'Very fast']].map(([value, textContent]) => el('option', { value, textContent })));
  rpSpeed.setAttribute('aria-label', 'Replay speed'); rpSpeed.value = '1';
  const replayBox = el('div', { id: 'lb-replay', className: 'lb-replay', hidden: true }, el('div', { className: 'lb-replaycard' }, rpText, el('div', { className: 'lb-bar' }, rpPrev, rpPlay, rpNext, rpSpeed, rpClose)));
  root.append(replayBox);
  const lastStep = () => replay.steps.length - 1;
  function drawReplay() {
    const i = replay.at;
    rpText.textContent = i === 0 ? `Start: the scene before the first change. ${lastStep()} step${lastStep() === 1 ? '' : 's'} to come.` : `Step ${i} of ${lastStep()}: ${changeLine(diffWorld(replay.steps.at(i - 1), replay.steps.at(i)))}`;
    rpPlay.textContent = replay.playing ? 'Pause' : 'Play';
    rpPrev.disabled = i === 0; rpNext.disabled = i === lastStep();
    canvasBox.dataset.replay = String(i);
    rebuild();
  }
  function pauseReplay() { clearInterval(replayTimer); replayTimer = 0; if (replay) replay.playing = false; }
  function playReplay() {
    pauseReplay();
    if (replay.at === lastStep()) replay.at = 0;
    replay.playing = true;
    replayTimer = setInterval(() => { replay.at += 1; if (replay.at === lastStep()) pauseReplay(); drawReplay(); }, 1200 / Number(rpSpeed.value));
    drawReplay();
  }
  function stepReplay(d) { pauseReplay(); replay.at = Math.min(lastStep(), Math.max(0, replay.at + d)); drawReplay(); }
  function stopReplay() {
    if (!replay) return;
    pauseReplay(); replay = null; replayBox.hidden = true; delete canvasBox.dataset.replay; rebuild();
  }
  function startReplay() {
    const steps = app.history();
    show(null, 'menu');
    if (steps.length < 2) return tell(false, 'Nothing to replay yet. Change the scene first: replay covers the changes since this world was opened.');
    replay = { steps, at: 0, playing: false, now: saveWorld(world()) };
    replayBox.hidden = false;
    playReplay(); rpPlay.focus();
  }
  mReplay.addEventListener('click', startReplay);
  rpPlay.addEventListener('click', () => { if (replay.playing) { pauseReplay(); drawReplay(); } else playReplay(); });
  rpPrev.addEventListener('click', () => stepReplay(-1));
  rpNext.addEventListener('click', () => stepReplay(1));
  rpSpeed.addEventListener('change', () => { if (replay?.playing) playReplay(); });
  rpClose.addEventListener('click', () => { stopReplay(); menuBtn.focus(); });

  // ================= built-in agent: the same words-to-changes path as the Scene Builder prompt box =================
  const chatStore = trackStore(app.nlStore());
  const nlCtl = reportWords(createNlController({ nl: createNl({ store: chatStore, complete: createBridgeComplete(window.SyokOpenWorldBridge) }) }), { app, store: chatStore, tool: 'layout-builder' });
  const say = (who, text) => { const p = el('p', { className: `lb-msg ${who}`, textContent: text }); chatLog.append(p); chatLog.scrollTop = chatLog.scrollHeight; };
  nlCtl.subscribe((st) => {
    chatStatus.textContent = st.phase === 'working' ? st.message : '';
    chatInput.disabled = chatSend.disabled = st.phase === 'working';
  });
  async function submit(text) {
    chatQuestion.hidden = true; chatQuestion.replaceChildren();
    say('me', text);
    const r = await nlCtl.submit(text);
    if (r.ignored) return;
    const { message, change } = nlCtl.state();
    say(r.ok ? 'agent' : 'agent bad', message);
    if (change) say('agent change', change);
    log('Words change', r.ok ? 'Succeeded' : 'Failed', `${text.slice(0, 120)}: ${message}`);
    if (r.ok) chatInput.value = '';
    chatInput.focus();
  }
  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = chatInput.value.trim();
    const q = text ? clarify(text) : null;
    if (!q) return submit(text);
    const choice = (label, value) => { const b = el('button', { type: 'button', className: 'lb-btn quiet', textContent: label, tip: `Sends your request with this answer: ${label}.` }); b.addEventListener('click', () => { chatInput.value = value; submit(value); }); return b; };
    chatQuestion.replaceChildren(el('p', { textContent: q.question }), ...q.choices.map((c) => choice(c.label, withChoice(text, c))), choice('Skip, send as typed', text));
    chatQuestion.hidden = false;
  });

  const isShown = () => !root.hidden && root.getClientRects().length > 0;
  // ================= keys =================
  // The same keys as Scene Builder (whose own handler only listens while Scene Builder is on screen).
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || !isShown()) return;
    if (replay) { if (e.key === 'Escape') stopReplay(); return; }   // nothing is edited while a replay is on screen
    const act = keyAction(e, { typing: isTypingTarget(e.target), hasSelection: !!app.selectedItem() });
    if (!act) return;
    e.preventDefault();
    if (act.type === 'undo') tell(true, app.undo() ? 'Undid the last change.' : 'Nothing to undo.');
    else if (act.type === 'redo') tell(true, app.redo() ? 'Redid the change.' : 'Nothing to redo.');
    else { const r = act.type === 'delete' ? app.removeSelected() : act.type === 'duplicate' ? app.duplicateSelected() : app.nudgeSelected(act.dx, act.dz); tell(r.ok, r.message); }
  });

  // ================= keeping up with the world =================
  function refresh() {
    offTip(undoBtn, !app.canUndo(), 'Nothing to take back yet; change something first.');
    canvasBox.dataset.selected = app.selection.get() ? `${app.selection.get().layer}/${app.selection.get().id}` : '';
    if (open.has('outline')) drawOutline();
    if (open.has('search')) drawSearch();
    if (open.has('inspector')) drawInspector();
    if (open.has('layers')) drawLayers();
    drawModes();
    if (prefs.mode === 'splat' && splatReason()) setMode('geometry');
  }
  app.subscribe((ev = {}) => { if (replay && saveWorld(world()) !== replay.now) stopReplay(); if (ev.reframe) needFit = true; noteScene(); refresh(); rebuild(); });

  if (renderer) {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    stage.append(renderer.domElement);
    controls = new OrbitControls(tiltCam, stage);
    controls.enabled = false;
    controls.addEventListener('change', invalidate);
  } else noGl.hidden = false;
  function resize() {
    if (!isShown()) return;
    if (renderer) { const [w, h] = size(); renderer.setSize(w, h, false); }
    if (dirty || (needFit && bounds)) rebuild(); else invalidate();
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(stage);
  window.addEventListener('resize', resize);
  // Coming back to this page: draw what changed while it was hidden.
  new MutationObserver(() => { if (root.hidden) stopReplay(); else { noteScene(); refresh(); resize(); } }).observe(root, { attributes: true, attributeFilter: ['hidden'] });

  setStep('layout'); noteScene(); refresh(); resize();
  canvasBox.dataset.ready = 'true';
}
