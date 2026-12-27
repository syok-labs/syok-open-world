// Lighting page. 3D models (GLB) get real three.js lighting: a sun from the time of day and weather (src/sky.mjs), added sun, point, spot and area lights, and shadows.
// Splats keep their captured light: only their colour (brightness, warmth, tint) and the sky behind them change.
// Files are read in this page and never sent anywhere. The splat renderer is our own pinned copy, loaded only when a splat is picked.
import { offTip } from './src/editor/shell.mjs';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import * as L from './src/lighting.mjs';
import { WEATHER } from './src/sky.mjs';
import { inspectSplat, HEADER_BYTES } from './src/splatlayer.mjs';

const SPARK = '../vendor/spark/spark.module.min.js';
const MAX_MODEL = 200 * 1024 * 1024;
const KEEP = 'lighting:last';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids.filter((k) => k !== null)); return n; };
const c = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const ICONS = {
  sun: c(12, 12, 4) + 'M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3', redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3',
  viewport: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', nav: c(12, 12, 9) + 'M15 9l-2 4-4 2 2-4z',
  gizmo: 'M12 13V4M12 13l8 4M12 13l-8 4M10 6l2-2 2 2', split: 'M3 5h18v14H3zM12 3v18',
  eyeoff: 'M3 3l18 18M10 6a9 9 0 0112 6 9 9 0 01-2 3M6 8c-2 1-4 4-4 4s4 7 10 7c1 0 3 0 4-1',
  sideL: 'M3 5h18v14H3zM9 5v14', sideR: 'M3 5h18v14H3zM15 5v14', tree: 'M6 8v10h9M6 12h9' + c(6, 6, 2) + c(17, 12, 2) + c(17, 18, 2),
  sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9' + c(15, 7, 2) + c(9, 17, 2), down: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  help: c(12, 12, 9) + 'M9.5 9.5a2.5 2.5 0 114 2c-1 .7-1.5 1.2-1.5 2.5M12 17v.5', play: 'M8 5l11 7-11 7z',
  lens: c(12, 12, 9) + c(12, 12, 3.5), box: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
};
function icon(name, size = 18) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="lt-ic" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path d="${ICONS[name]}"></path></svg>`;
  return t.content.firstChild;
}

export function mountPage({ root, frame }) {
  const history = L.createHistory(L.defaultState());
  const kept = frame.keep?.get(KEEP);
  if (kept) { const r = L.parsePreset(kept); if (r.ok) history.reset(r.state); }
  let live = history.state;                 // what is drawn: the committed state, or a slider's value while it is being dragged
  let kind = null;                          // null, 'model' or 'splat'
  let fileName = '', modelName = '', modelBytes = null, object = null, splat = null, spark = null, SplatMesh = null;
  let frameBox = { center: [0, 0, 0], radius: 1 };
  let selected = null;                      // 'model', 'sky' or a light id
  const view = { grid: true, background: 'sky', nav: 'fly', gizmo: true, original: false, hideIcons: false, flip: false };
  const open = { left: false, right: false, menu: null };
  let renderer = null, scene, camera, orbit, gizmo, proxy, hemi, sunLight, grid, envTexture, envKey = '';
  let lightGroup, iconGroup, dirty = true, running = false, loadToken = 0;

  // ---- page skeleton ----
  const canvasBox = el('div', { className: 'lt-view', hidden: true });
  canvasBox.setAttribute('aria-label', '3D view');
  const badge = el('span', { className: 'lt-badge', textContent: 'Original', hidden: true });
  const status = el('p', { id: 'lt-status', className: 'lt-status', role: 'status' });
  let quiet = 0;
  const say = (message, ok = true) => {
    status.textContent = message; status.dataset.ok = String(ok); frame.say(message);
    clearTimeout(quiet);
    if (ok) quiet = setTimeout(() => { status.textContent = ''; }, 8000);   // good news goes away by itself; a refusal stays
  };
  const log = (task, ok, detail) => frame.log({ task, status: ok ? 'Succeeded' : 'Failed', detail });

  const button = (id, label, iconName, tip, props = {}) => {
    const b = el('button', { id, tip, type: 'button', className: 'lt-fb', title: label, ...props }, icon(iconName));
    b.setAttribute('aria-label', label);
    return b;
  };
  const undoBtn = button('lt-undo', 'Undo', 'undo', 'Takes back your last change.'), redoBtn = button('lt-redo', 'Redo', 'redo', 'Puts back the change you undid.');
  const item = (id, label, iconName, tip) => el('button', { id, tip, type: 'button', className: 'lt-mi' }, icon(iconName), el('span', { textContent: label }));
  const miViewport = item('lt-mi-viewport', 'Viewport settings', 'viewport', 'Choose the background and the floor grid.'), miNav = item('lt-mi-nav', 'Navigation', 'nav', 'Choose how you move around the view.'),
    miGizmo = item('lt-mi-gizmo', 'Gizmo', 'gizmo', 'Shows or hides the drag arrows on lights.'), miOriginal = item('lt-mi-original', 'Show original', 'split', 'Compares with plain neutral light.'), miIcons = item('lt-mi-icons', 'Hide light icons', 'eyeoff', 'Hides the little lamp markers in the view.');
  const tip = el('div', { id: 'lt-tip', className: 'lt-tip', role: 'tooltip', textContent: 'Hide light icons and gizmo' });
  miIcons.setAttribute('aria-describedby', 'lt-tip');
  const gridBox = el('input', { tip: 'Shows or hides the floor grid.', id: 'lt-grid', type: 'checkbox', checked: true });
  const bgPick = el('select', { tip: 'Choose what is drawn behind the model.', id: 'lt-bg' }, ...[['sky', 'Sky'], ['white', 'White'], ['grey', 'Grey'], ['black', 'Black']].map(([value, textContent]) => el('option', { value, textContent })));
  const subViewport = el('div', { id: 'lt-sub-viewport', className: 'lt-sub', hidden: true }, el('label', {}, gridBox, ' Grid'), el('label', {}, 'Background ', bgPick));
  const navRadio = (value, text, tip) => el('label', {}, el('input', { tip, type: 'radio', name: 'lt-nav', value, id: `lt-nav-${value}`, checked: value === view.nav }), ` ${text}`);
  const subNav = el('div', { id: 'lt-sub-nav', className: 'lt-sub', hidden: true }, navRadio('fly', 'Fly (W A S D Q E)', 'Moves through the scene with the keyboard.'), navRadio('orbit', 'Orbit (drag, scroll to zoom)', 'Turns around the model when you drag.'));
  const menu = el('div', { className: 'lt-fl lt-menu' }, miViewport, subViewport, miNav, subNav, miGizmo, miOriginal, miIcons);
  const menuToggle = button('lt-menu-toggle', 'View options', 'viewport', 'Opens choices for how the view looks.');
  menuToggle.classList.add('lt-narrow');
  const topLeft = el('div', { className: 'lt-topleft' }, el('div', { className: 'lt-fl lt-row' }, undoBtn, redoBtn, menuToggle), menu, tip);

  const leftToggle = button('lt-left-toggle', 'Show or hide the scene panel', 'sideL', 'Opens or closes the panel on the left.'), leftList = button('lt-left-list', 'Scene list: lights and model', 'tree', 'Lists your model and every lamp.');
  const rightToggle = button('lt-right-toggle', 'Show or hide the settings panel', 'sideR', 'Opens or closes the panel on the right.'), rightSet = button('lt-right-settings', 'Light and sky settings', 'sliders', 'Changes the lamps and the sky.');
  const leftFloat = el('div', { className: 'lt-fl lt-col lt-lf' }, leftToggle, leftList);
  const rightFloat = el('div', { className: 'lt-fl lt-col lt-rf' }, rightToggle, rightSet);

  // ---- export menu ----
  const exportBtn = el('button', { tip: 'Saves your result as a file.', id: 'lt-export', type: 'button', className: 'lt-btn lt-export' }, icon('down', 16), 'Export');
  const exItem = (id, label, tip) => el('button', { id, tip, type: 'button', className: 'lt-mi' }, label);
  const exPng = exItem('lt-ex-png', 'Download picture (PNG)', 'Saves what you see as a picture.'), exGlb = exItem('lt-ex-glb', 'Download lit model (GLB)', 'Saves the model together with its lamps.'),
    exSave = exItem('lt-ex-preset', 'Save lighting preset (JSON)', 'Keeps these light settings to use again.'), exLoad = exItem('lt-ex-load', 'Load preset', 'Brings back light settings you saved.');
  const exWhy = el('p', { id: 'lt-ex-why', className: 'lt-why' });
  const exMenu = el('div', { id: 'lt-export-menu', className: 'lt-fl lt-exmenu', hidden: true }, exPng, exGlb, exSave, exLoad, exWhy);

  // ---- start card ----
  const fileInput = (id, accept, label, tip) => { const n = el('input', { id, tip, type: 'file', accept, className: 'lt-file', tabIndex: -1 }); n.setAttribute('aria-label', label); return n; };
  const splatFile = fileInput('lt-file-splat', '.ply,.spz,.splat', 'Splat file (SPZ, PLY or SPLAT)', 'Choose a 3D scan file.'),
    modelFile = fileInput('lt-file-model', '.glb', '3D model file (GLB)', 'Choose a 3D model file.'), presetFile = fileInput('lt-file-preset', '.json,application/json', 'Lighting preset file (JSON)', 'Choose a saved light settings file.');
  const opt = (id, iconName, name, sub, tip) => el('button', { id, tip, type: 'button', className: 'lt-opt' }, el('span', { className: 'lt-th' }, icon(iconName, 44)), el('b', { textContent: name }), el('small', { textContent: sub }));
  const optSplat = opt('lt-pick-splat', 'lens', 'Splat', 'SPZ or PLY', 'Start from a scanned real place.'), optModel = opt('lt-pick-model', 'box', '3D model', 'GLB with materials', 'Start from a 3D model file.');
  const helpBtn = button('lt-help', 'What can I start from?', 'help', 'Explains which files work here.');
  const tutBtn = el('button', { tip: 'Shows the four lighting steps.', id: 'lt-tutorial', type: 'button', className: 'lt-tut' }, el('span', { className: 'lt-pv' }, icon('play', 20)), el('span', {}, el('b', { textContent: 'How it works' }), el('small', { textContent: 'Lighting in four steps' })));
  const keys = (...k) => k.map((t) => el('i', { className: 'lt-k', textContent: t }));
  const card = el('div', { className: 'lt-card' },
    el('h2', {}, icon('sun', 26), 'Lighting', el('span', { className: 'lt-tag', textContent: 'Preview' })),
    el('p', { className: 'lt-lead', textContent: 'Relight a 3D model with sun and lamps, or view a splat and adjust its colour.' }),
    el('p', { className: 'lt-note', textContent: 'Splats keep their captured light; only 3D models are relit here.' }),
    el('div', { className: 'lt-sf' }, el('b', { textContent: 'Start from' }), helpBtn),
    el('div', { className: 'lt-opts' }, optSplat, optModel),
    tutBtn,
    el('div', { className: 'lt-hints' }, el('span', {}, 'Move ', ...keys('W', 'A', 'S', 'D', 'Q', 'E')), el('span', {}, 'Look around ', ...keys('Right click'), ' or ', ...keys('Two-finger drag'))));
  const dialog = el('dialog', { id: 'lt-how', className: 'lt-dialog' },
    el('h3', { textContent: 'How it works' }),
    el('ol', {},
      el('li', { textContent: 'Pick a 3D model (a .glb file) or a splat (.spz, .ply or .splat). The file is read in this browser and is not sent anywhere.' }),
      el('li', { textContent: 'For a model, set the time of day and weather on the right, then add point, spot, area or sun lights from the scene panel on the left.' }),
      el('li', { textContent: 'For a splat, the light it was captured with stays. You can change its brightness, warmth and tint, and the sky behind it.' }),
      el('li', { textContent: 'Press Export for a picture, the model with its lights inside, or a preset you can load again.' })),
    el('form', { method: 'dialog' }, el('button', { className: 'lt-btn', tip: 'Closes this help box.', textContent: 'Close' })));

  // ---- left panel: scene list ----
  const list = el('ul', { id: 'lt-list', className: 'lt-list' });
  const addBtns = L.LIGHT_TYPES.map((t) => el('button', { id: `lt-add-${t}`, type: 'button', className: 'lt-chip', tip: `Adds a new ${t} light to the scene.`, textContent: `+ ${{ sun: 'Sun', point: 'Point', spot: 'Spot', area: 'Area' }[t]}` }));
  const nameInput = el('input', { tip: 'Type a new name for this light.', id: 'lt-name', type: 'text', maxLength: 60 });
  const delBtn = el('button', { tip: 'Removes the selected light.', id: 'lt-delete', type: 'button', className: 'lt-chip' });
  const selBox = el('div', { id: 'lt-selbox', className: 'lt-selbox', hidden: true }, el('label', {}, 'Name ', nameInput), delBtn);
  const addNote = el('p', { className: 'lt-why' });
  const leftPanel = el('div', { id: 'lt-left', className: 'lt-panel lt-pl', hidden: true }, el('b', { textContent: 'Scene' }), list, selBox, el('div', { className: 'lt-adds' }, ...addBtns), addNote);

  // ---- right panel: settings ----
  const field = (label, control) => el('label', { className: 'lt-field' }, el('span', { textContent: label }), control);
  const slider = (id, label, [min, max], step, fmt, tip) => {
    const input = el('input', { tip, id, type: 'range', min, max, step });
    input.setAttribute('aria-label', label);
    const out = el('output', { id: `${id}-out` });
    const row = el('label', { className: 'lt-slider' }, el('span', { textContent: label }), out, input);
    return { input, row, show(v) { if (document.activeElement !== input || Number(input.value) !== v) input.value = String(v); out.textContent = fmt(v); } };
  };
  const clock = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
  const signed = (v) => (v > 0 ? '+' : '') + Number(v).toFixed(2);
  const lType = el('select', { tip: 'Choose what kind of light this is.', id: 'lt-type' }, ...L.LIGHT_TYPES.map((t) => el('option', { value: t, textContent: { sun: 'Sun', point: 'Point', spot: 'Spot', area: 'Area' }[t] })));
  const lColor = el('input', { tip: 'Pick the colour of this light.', id: 'lt-color', type: 'color' });
  const lInt = el('input', { tip: 'Set how bright this light is.', id: 'lt-intensity', type: 'number', min: 0, max: L.RANGES.intensity[1], step: 'any' });
  const lPos = ['x', 'y', 'z'].map((a) => { const n = el('input', { tip: `Set where the light sits along ${a}.`, id: `lt-pos-${a}`, type: 'number', step: 'any' }); n.setAttribute('aria-label', `Position ${a}`); return n; });
  const lAngle = slider('lt-angle', 'Cone angle', L.RANGES.angle, 1, (v) => `${v} deg`, 'Slide to widen or narrow the beam.');
  const lSize = el('input', { tip: 'Set how big the light panel is.', id: 'lt-size', type: 'number', min: L.RANGES.size[0], max: L.RANGES.size[1], step: 'any' });
  const sizeField = field('Size (m)', lSize);
  const lightNote = el('p', { className: 'lt-why' });
  const lightBox = el('section', { id: 'lt-light', hidden: true }, el('h4', { textContent: 'Light' }), field('Type', lType), field('Colour', lColor), field('Intensity', lInt),
    el('div', { className: 'lt-field' }, el('span', { textContent: 'Position' }), el('div', { className: 'lt-xyz' }, ...lPos)), lAngle.row, sizeField, lightNote);
  const sHour = slider('lt-hour', 'Time of day', L.RANGES.hour, 0.25, clock, 'Slide to change the hour of the day.');
  const sWeather = el('select', { tip: 'Choose rain, snow, fog or clear sky.', id: 'lt-weather' }, ...WEATHER.map((w) => el('option', { value: w, textContent: w })));
  const sAmount = slider('lt-amount', 'Weather strength', L.RANGES.amount, 0.05, (v) => `${Math.round(v * 100)}%`, 'Slide for lighter or heavier weather.');
  const sColor = el('input', { tip: 'Pick your own sky colour.', id: 'lt-sky-color', type: 'color' });
  const sColorAuto = el('button', { tip: 'Goes back to the automatic sky colour.', id: 'lt-sky-auto', type: 'button', className: 'lt-chip', textContent: 'Use the time of day colour' });
  const sExposure = slider('lt-exposure', 'Exposure', L.RANGES.exposure, 0.1, signed, 'Slide to make the whole view brighter or darker.');
  const sunOn = el('input', { id: 'lt-sun-on', type: 'checkbox', tip: 'Lets the sun in the sky light the model.' }), shadows = el('input', { id: 'lt-shadows', type: 'checkbox', tip: 'Shows or hides shadows.' });
  const skyInfo = el('p', { id: 'lt-sky-info', className: 'lt-why' });
  const modelOnly = el('div', {}, sExposure.row, el('label', { className: 'lt-check' }, sunOn, ' Sun from the sky'), el('label', { className: 'lt-check' }, shadows, ' Shadows'));
  const skyBox = el('section', { id: 'lt-sky' }, el('h4', { textContent: 'Sky' }), sHour.row, field('Weather', sWeather), sAmount.row, field('Sky colour', sColor), sColorAuto, modelOnly, skyInfo);
  const pExposure = slider('lt-splat-exposure', 'Brightness', L.RANGES.exposure, 0.1, signed, 'Slide to make the scan brighter or darker.');
  const pTemp = slider('lt-splat-temperature', 'Warmth', L.RANGES.temperature, 0.05, signed, 'Slide toward blue or toward orange.');
  const pTint = slider('lt-splat-tint', 'Tint (green to magenta)', L.RANGES.tint, 0.05, signed, 'Slide toward green or toward pink.');
  const flip = el('input', { id: 'lt-flip', type: 'checkbox', tip: 'Flips a scan that appears upside down.' });
  const splatBox = el('section', { id: 'lt-splat', hidden: true }, el('h4', { textContent: 'Splat colour' }),
    el('p', { className: 'lt-why', textContent: 'Splats keep their captured light; only 3D models are relit here.' }),
    pExposure.row, pTemp.row, pTint.row, el('label', { className: 'lt-check' }, flip, ' Turn upside down (some files are)'));
  const rightPanel = el('div', { id: 'lt-right', className: 'lt-panel lt-pr', hidden: true }, el('b', { textContent: 'Settings' }), splatBox, lightBox, skyBox);

  const wrap = el('div', { className: 'lt-canvas' }, canvasBox, card, badge, topLeft, leftFloat, rightFloat, leftPanel, rightPanel, exportBtn, exMenu, status, dialog, splatFile, modelFile, presetFile);
  root.append(wrap);

  // ---- 3D ----
  function ensureRenderer() {
    if (renderer) return true;
    try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch (e) { say(`This browser cannot draw 3D (no WebGL): ${e.message}`, false); return false; }
    RectAreaLightUniformsLib.init();
    renderer.shadowMap.enabled = true;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    canvasBox.append(renderer.domElement);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(50, 1, 0.01, 5000);
    camera.rotation.order = 'YXZ';
    hemi = new THREE.HemisphereLight(0xffffff, 0x555555, 1);
    sunLight = new THREE.DirectionalLight(0xffffff, 1);
    sunLight.shadow.mapSize.set(1024, 1024);
    lightGroup = new THREE.Group(); iconGroup = new THREE.Group();
    proxy = new THREE.Object3D();
    scene.add(hemi, sunLight, sunLight.target, lightGroup, iconGroup, proxy);
    orbit = new OrbitControls(camera, renderer.domElement);
    orbit.enabled = false;
    orbit.addEventListener('change', () => { dirty = true; });
    gizmo = new TransformControls(camera, renderer.domElement);
    gizmo.size = 0.8;
    scene.add(gizmo.getHelper());
    gizmo.addEventListener('change', () => { dirty = true; });
    gizmo.addEventListener('dragging-changed', (e) => {
      orbit.enabled = view.nav === 'orbit' && !e.value;
      if (!e.value) commit(live);
    });
    gizmo.addEventListener('objectChange', () => { if (isLight(selected)) preview(L.updateLight(live, selected, { position: proxy.position.toArray().map((v) => Math.round(v * 1000) / 1000) })); });
    wireCanvas(renderer.domElement);
    new ResizeObserver(resize).observe(canvasBox);
    return true;
  }
  function resize() {
    if (!renderer) return;
    const w = canvasBox.clientWidth, h = canvasBox.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    dirty = true;
  }
  function loop(before) {
    let last = before;
    const step = (now) => {
      if (!kind) { running = false; return; }
      const dt = Math.min((now - last) / 1000, 0.1); last = now;
      if (!root.hidden && !document.hidden) {
        move(dt);
        if (dirty || kind === 'splat') { dirty = false; draw(); }
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  const startLoop = () => { if (!running) { running = true; loop(performance.now()); } };
  function draw() {
    renderer.render(scene, camera);
    const d = canvasBox.dataset;
    d.frames = String(Number(d.frames || 0) + 1);
    d.camera = camera.position.toArray().map((v) => v.toFixed(3)).join(',');
    d.look = `${camera.rotation.y.toFixed(3)},${camera.rotation.x.toFixed(3)}`;
    // where the move arrows are on screen, as fractions of the view (empty when there are none)
    const at = gizmo.object ? proxy.position.clone().project(camera) : null;
    d.gizmoAt = at ? `${((at.x + 1) / 2).toFixed(4)},${((1 - at.y) / 2).toFixed(4)}` : '';
  }

  const isLight = (id) => live.lights.some((l) => l.id === id);

  // The environment gives metal and glossy surfaces something to reflect: sky colour above, a darker ground below.
  function setEnvironment(top, bottom) {
    if (envKey === top + bottom) return;
    envKey = top + bottom;
    const w = 16, h = 8, data = new Uint8Array(w * h * 4);
    const a = new THREE.Color(top), b = new THREE.Color(bottom);
    for (let y = 0; y < h; y++) {
      const col = b.clone().lerp(a, y / (h - 1)).convertLinearToSRGB();
      for (let x = 0; x < w; x++) data.set([col.r * 255, col.g * 255, col.b * 255, 255], (y * w + x) * 4);
    }
    envTexture?.dispose();
    envTexture = new THREE.DataTexture(data, w, h);
    envTexture.mapping = THREE.EquirectangularReflectionMapping;
    envTexture.colorSpace = THREE.SRGBColorSpace;
    envTexture.needsUpdate = true;
    scene.environment = envTexture;
  }

  function disposeGroup(group) {
    for (const o of [...group.children]) {
      group.remove(o);
      o.traverse((n) => { n.geometry?.dispose(); n.material?.dispose(); n.shadow?.dispose(); });
    }
  }

  // Puts the state into the 3D scene.
  function apply() {
    if (!renderer || !kind) return;
    const sky = L.skyLighting(live.sky), original = view.original, r = frameBox.radius, center = new THREE.Vector3(...frameBox.center);
    const bg = original ? '#e9e9e9' : { sky: sky.background, white: '#ffffff', grey: '#8a8a8a', black: '#000000' }[view.background];
    scene.background = new THREE.Color(bg);
    scene.fog = !original && kind === 'model' && live.sky.weather !== 'clear' ? new THREE.FogExp2(new THREE.Color(sky.background), sky.fogDensity) : null;
    if (grid) grid.visible = view.grid;
    disposeGroup(lightGroup); disposeGroup(iconGroup);
    if (kind === 'splat') {
      renderer.toneMapping = THREE.NoToneMapping;
      scene.environment = null; hemi.visible = false; sunLight.visible = false;
      if (splat) {
        splat.recolor.setRGB(...(original ? [1, 1, 1] : L.splatTint(live.splat)));
        splat.rotation.x = view.flip ? Math.PI : 0;
      }
    } else {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      object?.traverse((n) => { if (n.isLight) n.visible = !original; });   // lights the file brought itself
      renderer.toneMappingExposure = original ? 1 : 2 ** live.sky.exposure;
      renderer.shadowMap.enabled = !original && live.sky.shadows;
      hemi.visible = true;
      hemi.color.set(original ? '#ffffff' : sky.ambientColor);
      hemi.groundColor.set(original ? '#777777' : '#4a4438');
      hemi.intensity = original ? 1.6 : sky.ambientIntensity;
      setEnvironment(original ? '#dddddd' : sky.ambientColor, original ? '#777777' : '#2a2620');
      scene.environmentIntensity = 0.5;
      sunLight.visible = original || sky.sunIntensity > 0;
      sunLight.color.set(original ? '#ffffff' : sky.sunColor);
      sunLight.intensity = original ? 1.2 : sky.sunIntensity;
      sunLight.castShadow = !original && live.sky.shadows;
      const dir = new THREE.Vector3(...(original ? [0.4, 0.8, 0.6] : sky.direction)).normalize();
      sunLight.position.copy(center).addScaledVector(dir, r * 3);
      sunLight.target.position.copy(center);
      fitShadow(sunLight, r);
      for (const l of original ? [] : live.lights) addSceneLight(l, center, r);
    }
    const showIcons = !view.hideIcons && !original;
    iconGroup.visible = showIcons;
    const sel = live.lights.find((l) => l.id === selected);
    if (sel && showIcons && view.gizmo && kind === 'model') {
      if (!gizmo.dragging) { proxy.position.set(...sel.position); gizmo.attach(proxy); }
    } else gizmo.detach();
    const d = canvasBox.dataset;
    d.sun = String(sunLight.visible ? Math.round(sunLight.intensity * 1000) / 1000 : 0);
    d.sunDir = sunLight.position.clone().sub(center).normalize().toArray().map((v) => v.toFixed(3)).join(',');
    d.lights = String(lightGroup.children.filter((o) => o.isLight).length);
    d.icons = String(showIcons ? iconGroup.children.length : 0);
    d.gizmo = String(!!gizmo.object);
    d.original = String(original);
    d.background = '#' + scene.background.getHexString();
    d.grid = String(!!grid?.visible);
    d.tint = splat ? splat.recolor.toArray().map((v) => v.toFixed(3)).join(',') : '';
    dirty = true;
  }
  function fitShadow(light, r) {
    const s = light.shadow;
    if (light.isDirectionalLight) { const e = r * 1.6; Object.assign(s.camera, { left: -e, right: e, top: e, bottom: -e }); }
    s.camera.near = r * 0.02; s.camera.far = r * 8; s.camera.updateProjectionMatrix();
    s.bias = -0.0004; s.normalBias = r * 0.004;
  }
  function addSceneLight(l, center, r) {
    let light;
    const at = new THREE.Vector3(...l.position);
    if (l.type === 'sun') light = new THREE.DirectionalLight(l.color, l.intensity);
    else if (l.type === 'point') light = new THREE.PointLight(l.color, l.intensity, 0, 2);
    else if (l.type === 'spot') light = new THREE.SpotLight(l.color, l.intensity, 0, (l.angle * Math.PI) / 180, 0.2, 2);
    else light = new THREE.RectAreaLight(l.color, l.intensity, l.size, l.size);
    light.position.copy(at); light.name = l.name; light.userData.id = l.id;
    if (l.type === 'area') light.lookAt(center);
    else {
      light.castShadow = live.sky.shadows;
      light.shadow.mapSize.set(512, 512);
      fitShadow(light, Math.max(r, at.distanceTo(center) / 3));
      if (light.target) { light.target.position.copy(center); lightGroup.add(light.target); }
    }
    lightGroup.add(light);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(r * (l.id === selected ? 0.038 : 0.028), 16, 10),
      new THREE.MeshBasicMaterial({ color: l.color, depthTest: false, toneMapped: false, fog: false }));
    dot.position.copy(at); dot.renderOrder = 10; dot.userData.id = l.id;
    if (l.type !== 'point') {
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), center.clone().sub(at).multiplyScalar(0.3)]),
        new THREE.LineBasicMaterial({ color: 0xd97757, depthTest: false, toneMapped: false, fog: false }));
      line.renderOrder = 9; line.raycast = () => {}; dot.add(line);
    }
    iconGroup.add(dot);
  }

  // ---- camera: fly (as hinted on the card) or orbit ----
  const held = new Set();
  const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'];
  function move(dt) {
    if (view.nav !== 'fly' || !held.size) return;
    const speed = frameBox.radius * 1.2 * dt * (held.has('shift') ? 3 : 1);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const step = new THREE.Vector3();
    if (held.has('KeyW')) step.add(forward);
    if (held.has('KeyS')) step.sub(forward);
    if (held.has('KeyD')) step.add(right);
    if (held.has('KeyA')) step.sub(right);
    if (held.has('KeyE')) step.y += 1;
    if (held.has('KeyQ')) step.y -= 1;
    if (!step.lengthSq()) return;
    camera.position.addScaledVector(step.normalize(), speed);
    dirty = true;
  }
  function look(dx, dy) {
    camera.rotation.y -= dx * 0.004;
    camera.rotation.x = Math.max(-1.55, Math.min(1.55, camera.rotation.x - dy * 0.004));
    dirty = true;
  }
  const advance = (amount) => { camera.position.addScaledVector(new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), amount * frameBox.radius); dirty = true; };
  function wireCanvas(canvas) {
    canvas.tabIndex = 0;
    canvas.dataset.tip = 'The 3D view. Drag to look around.';
    canvas.style.touchAction = 'none';
    const pointers = new Map();
    let down = null;
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      canvas.focus({ preventScroll: true });
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      down = pointers.size === 1 && e.button === 0 ? [e.clientX, e.clientY] : null;
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* a synthetic pointer */ }
    });
    canvas.addEventListener('pointermove', (e) => {
      const last = pointers.get(e.pointerId);
      if (!last) return;
      const before = [...pointers.values()].map((p) => [...p]);
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (view.nav !== 'fly' || gizmo.dragging) return;
      const dx = e.clientX - last[0], dy = e.clientY - last[1];
      if (e.pointerType === 'touch' && pointers.size === 2) {
        const after = [...pointers.values()], gap = (p) => Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]);
        look(dx / 2, dy / 2); advance((gap(after) - gap(before)) * 0.004);
      } else if (e.pointerType === 'mouse' && (e.buttons & 2)) look(dx, dy);
    });
    const up = (e) => {
      pointers.delete(e.pointerId);
      if (e.type === 'pointerup' && down && !gizmo.dragging && !view.hideIcons && !view.original && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 4) {
        const r = canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
        const hit = ray.intersectObjects(iconGroup.children, false)[0];
        if (hit) { selected = hit.object.userData.id; open.left = true; open.right = true; sync(); }
      }
      down = null;
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', (e) => {
      if (view.nav !== 'fly') return;
      e.preventDefault();
      // A mouse wheel moves forward and back; a two-finger drag on a trackpad looks around; a pinch (ctrl) moves.
      const notch = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 100);
      if (e.ctrlKey) advance(-e.deltaY * 0.01);
      else if (notch) advance(-Math.sign(e.deltaY) * 0.15);
      else look(e.deltaX, e.deltaY);
    }, { passive: false });
  }
  const typing = (t) => t instanceof HTMLElement && !!t.closest('input, select, textarea, [contenteditable="true"]');
  window.addEventListener('keydown', (e) => {
    if (root.hidden || !kind || typing(e.target) || dialog.open) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'KeyZ' || e.code === 'KeyY')) { e.preventDefault(); e.stopPropagation(); step(e.code === 'KeyY' || e.shiftKey ? 'redo' : 'undo'); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Shift') held.add('shift');
    if (MOVE_KEYS.includes(e.code) && view.nav === 'fly') { e.preventDefault(); e.stopPropagation(); held.add(e.code); }
  }, { capture: true });
  window.addEventListener('keyup', (e) => { held.delete(e.code); if (e.key === 'Shift') held.delete('shift'); });
  window.addEventListener('blur', () => held.clear());
  window.addEventListener('hashchange', () => { held.clear(); dirty = true; });

  function setNav(nav) {
    view.nav = nav;
    held.clear();
    if (!orbit) return;
    orbit.enabled = nav === 'orbit';
    if (nav === 'orbit') {
      const dist = Math.max(camera.position.distanceTo(new THREE.Vector3(...frameBox.center)), frameBox.radius * 0.5);
      orbit.target.copy(camera.position).addScaledVector(new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), dist);
      orbit.update();
    }
    dirty = true;
  }
  function frameCamera() {
    const [x, y, z] = frameBox.center, r = frameBox.radius;
    camera.near = r / 100; camera.far = r * 100; camera.updateProjectionMatrix();
    camera.position.set(x + r * 1.1, y + r * 0.9, z + r * 1.6);
    camera.lookAt(x, y, z);
    orbit.target.set(x, y, z);
    if (view.nav === 'orbit') orbit.update();
    dirty = true;
  }

  // ---- state changes ----
  function preview(next) { live = next; apply(); syncPanels(); }
  function commit(next) {
    history.push(next);
    live = history.state;
    if (selected && !['model', 'sky'].includes(selected) && !isLight(selected)) selected = null;
    frame.keep?.put(KEEP, L.serializePreset(live));
    sync();
  }
  function step(which) {
    history[which]();
    live = history.state;
    if (selected && !['model', 'sky'].includes(selected) && !isLight(selected)) selected = null;
    frame.keep?.put(KEEP, L.serializePreset(live));
    sync();
  }

  // ---- panels ----
  function syncList() {
    const rows = [];
    if (kind) rows.push(['model', kind === 'model' ? modelName : modelName, kind === 'model' ? 'Model' : 'Splat']);
    if (kind === 'model') {
      rows.push(['sky', 'Sky sun', live.sky.sunOn ? 'Sky' : 'Off']);
      for (const l of live.lights) rows.push([l.id, l.name, { sun: 'Sun', point: 'Point', spot: 'Spot', area: 'Area' }[l.type]]);
    }
    list.replaceChildren(...rows.map(([id, name, tag]) => {
      const b = el('button', { type: 'button', className: 'lt-ol', tip: `Selects ${name} and shows its settings.` }, el('span', { textContent: name }), el('small', { textContent: tag }));
      b.dataset.id = id; b.setAttribute('aria-pressed', String(id === selected));
      b.addEventListener('click', () => { selected = id; if (id !== 'model') open.right = true; sync(); });
      return el('li', {}, b);
    }));
    if (!kind) list.replaceChildren(el('li', { className: 'lt-why', textContent: 'Nothing loaded yet. Pick a 3D model or a splat first.' }));
    const light = live.lights.find((l) => l.id === selected);
    selBox.hidden = !(light || (selected === 'model' && kind));
    if (!selBox.hidden) {
      const name = light ? light.name : modelName;
      if (document.activeElement !== nameInput) nameInput.value = name;
      delBtn.textContent = light ? 'Delete light' : kind === 'splat' ? 'Remove splat' : 'Remove model';
    }
    addBtns.forEach((b) => offTip(b, kind !== 'model', 'Load a 3D model first.'));
    addNote.textContent = kind === 'splat' ? 'Splats keep their captured light, so lights cannot be added to them.' : kind ? '' : 'Lights can be added once a 3D model is loaded.';
  }
  function syncPanels() {
    const s = live.sky, light = live.lights.find((l) => l.id === selected);
    lightBox.hidden = !(light && kind === 'model');
    if (light) {
      const set = (n, v) => { if (document.activeElement !== n) n.value = String(v); };
      set(lType, light.type); set(lColor, light.color); set(lInt, light.intensity);
      lPos.forEach((n, k) => set(n, light.position[k]));
      lAngle.show(light.angle); set(lSize, light.size);
      lAngle.row.hidden = light.type !== 'spot'; sizeField.hidden = light.type !== 'area';
      lightNote.textContent = light.type === 'point' ? 'Shines in every direction from its position.' : `Aims at the middle of the model from its position.${light.type === 'area' ? ' Area lights cast no shadows and cannot be saved into a GLB file.' : ''}`;
    }
    skyBox.hidden = false;
    splatBox.hidden = kind !== 'splat';
    modelOnly.hidden = kind === 'splat';
    const sky = L.skyLighting(s);
    sHour.show(s.hour); if (document.activeElement !== sWeather) sWeather.value = s.weather;
    sAmount.show(s.amount); sExposure.show(s.exposure);
    if (document.activeElement !== sColor) sColor.value = sky.background;
    sColorAuto.hidden = s.color === null;
    sunOn.checked = s.sunOn; shadows.checked = s.shadows;
    skyInfo.textContent = kind === 'splat' ? 'For a splat the sky is only the background.' : `Sun ${Math.round(sky.elevationDeg)} degrees ${sky.elevationDeg > 0 ? 'above' : 'below'} the horizon.`;
    pExposure.show(live.splat.exposure); pTemp.show(live.splat.temperature); pTint.show(live.splat.tint);
    flip.checked = view.flip;
  }
  function sync() {
    apply();
    syncList(); syncPanels();
    card.hidden = !!kind;
    canvasBox.hidden = !kind;
    wrap.dataset.kind = kind ?? '';
    offTip(undoBtn, !history.canUndo, 'Nothing to take back yet; change a light first.'); offTip(redoBtn, !history.canRedo, 'Nothing to put back yet; use Undo first.');
    leftPanel.hidden = !open.left; rightPanel.hidden = !open.right;
    leftToggle.setAttribute('aria-pressed', String(open.left)); rightToggle.setAttribute('aria-pressed', String(open.right));
    const why = kind ? '' : 'Load a model or a splat first.';
    miGizmo.disabled = kind !== 'model'; miOriginal.disabled = !kind; miIcons.disabled = kind === 'splat';
    miGizmo.title = why || (kind === 'splat' ? 'There are no lights to move on a splat.' : 'Show or hide the move arrows on the selected light');
    miOriginal.title = why || 'Compare with plain neutral light';
    miGizmo.dataset.tip = why || (kind === 'splat' ? 'There are no lights to move on a splat.' : 'Shows or hides the move arrows on the light.');
    miOriginal.dataset.tip = why || 'Compare with plain neutral light.';
    miGizmo.setAttribute('aria-pressed', String(view.gizmo && kind === 'model'));
    miOriginal.setAttribute('aria-pressed', String(view.original));
    miIcons.setAttribute('aria-pressed', String(view.hideIcons));
    badge.hidden = !(view.original && kind);
    offTip(exPng, !kind, 'Load a model or a splat first.'); offTip(exGlb, kind !== 'model', 'Load a 3D model first.');
    exWhy.textContent = !kind ? 'Load a model or a splat to export a picture.' : kind === 'splat' ? 'No lit model for a splat: it keeps its captured light.'
      : live.lights.some((l) => l.type === 'area') ? 'Area lights are left out of the GLB: the format has none.' : '';
    frame.setCrumb({ session: kind ? modelName : 'Untitled session', saved: 'Saved in this browser' });
  }

  // ---- loading files ----
  function unload() {
    if (object) { scene.remove(object); object.traverse((n) => { n.geometry?.dispose(); for (const m of [n.material].flat()) m?.dispose?.(); }); object = null; }
    if (splat) { scene.remove(splat); splat.dispose?.(); splat = null; }
    if (grid) { scene.remove(grid); grid.geometry.dispose(); grid.material.dispose(); grid = null; }
    modelBytes = null; kind = null; selected = null; view.original = false; view.flip = false;
  }
  function setFrame(box) {
    const center = box.getCenter(new THREE.Vector3()), radius = box.getSize(new THREE.Vector3()).length() / 2;
    frameBox = { center: center.toArray(), radius: Number.isFinite(radius) && radius > 0 ? Math.max(radius, 0.05) : 1 };
    const size = Math.ceil(frameBox.radius * 4);
    grid = new THREE.GridHelper(size, Math.min(size, 40) || 4, 0x9a988f, 0xc9c7bc);
    grid.position.set(center.x, Math.min(box.min.y, center.y) - frameBox.radius * 0.001, center.z);
    scene.add(grid);
  }
  function loaded(nextKind, name) {
    kind = nextKind; fileName = name; modelName = name; selected = null;
    open.right = true; open.left = true;
    if (window.innerWidth < 900) { open.right = false; open.left = false; }
    sync();
    resize(); frameCamera(); setNav(view.nav); apply();
    startLoop();
  }
  async function loadModel(file) {
    const token = ++loadToken;
    const fail = (message) => { say(message, false); log('Load 3D model', false, `${file.name}: ${message}`); };
    if (!/\.glb$/i.test(file.name)) return fail('Pick a .glb file. OBJ and FBX cannot be read here.');
    if (file.size > MAX_MODEL) return fail('That model is larger than 200 MB.');
    say(`Reading ${file.name}.`);
    try {
      const taken = L.takeLightsFromGlb(new Uint8Array(await file.arrayBuffer()));
      if (!taken.ok) return fail(taken.message);
      const loader = new GLTFLoader();
      // Pictures inside the file are decoded as images: the default decoder would need a network permission this page does not give.
      loader.register((parser) => { parser.textureLoader = new THREE.TextureLoader(parser.options.manager); return { name: 'syok_textures' }; });
      const gltf = await loader.parseAsync(taken.bytes.slice().buffer, '');
      if (token !== loadToken || !ensureRenderer()) return;
      const box = new THREE.Box3().setFromObject(gltf.scene);
      if (box.isEmpty()) return fail('That model has nothing to show.');
      unload();
      object = gltf.scene; modelBytes = taken.bytes;
      object.traverse((n) => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
      scene.add(object);
      setFrame(box);
      if (taken.lights.length) { history.push({ ...history.state, lights: taken.lights }); live = history.state; }
      loaded('model', file.name);
      say(`Loaded ${file.name}.${taken.lights.length ? ` Its ${taken.lights.length} saved lights came with it.` : ''}`);
    } catch (e) { fail(`Could not load that model: ${e?.message ?? e}`); }
  }
  async function loadSplat(file) {
    const token = ++loadToken;
    const fail = (message) => { say(message, false); log('Load splat', false, `${file.name}: ${message}`); };
    try {
      const head = new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer());
      const info = await inspectSplat({ fileName: file.name, head, size: file.size });
      if (!info.ok) return fail(info.message);
      say(`Loading ${info.message}`);
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!ensureRenderer()) return;
      const mod = await import(SPARK);
      SplatMesh = mod.SplatMesh;
      if (!spark) { spark = new mod.SparkRenderer({ renderer }); scene.add(spark); }
      const next = new SplatMesh({ fileBytes: bytes, fileName: info.fileName });
      await next.initialized;
      if (token !== loadToken) return next.dispose?.();
      unload();
      splat = next; scene.add(splat);
      const box = splat.getBoundingBox(true);
      setFrame(box);
      loaded('splat', file.name);
      wrap.dataset.points = String(info.count);
      say(`Loaded ${file.name}. Splats keep their captured light; only 3D models are relit here.`);
    } catch (e) { fail(`Could not load that splat: ${e?.message ?? e}`); }
  }
  const picked = (input, run) => input.addEventListener('change', async () => { const f = input.files?.[0]; if (f) await run(f); input.value = ''; });
  picked(modelFile, loadModel);
  picked(splatFile, loadSplat);
  picked(presetFile, async (f) => {
    const r = f.size > 1e6 ? { ok: false, message: 'That file is too large to be a lighting preset.' } : L.parsePreset(await f.text());
    if (!r.ok) { say(r.message, false); return log('Load lighting preset', false, `${f.name}: ${r.message}`); }
    commit(r.state);
    say(`Preset loaded: ${r.state.lights.length} lights.`);
    log('Load lighting preset', true, f.name);
  });
  wrap.addEventListener('dragover', (e) => e.preventDefault());
  wrap.addEventListener('drop', (e) => {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0]; if (!f) return;
    if (/\.glb$/i.test(f.name)) loadModel(f); else if (/\.(ply|spz|splat)$/i.test(f.name)) loadSplat(f); else say('Drop a .glb, .spz, .ply or .splat file.', false);
  });

  // ---- export ----
  const stem = () => (fileName.replace(/\.[^.]+$/, '') || 'lighting').replace(/[^\w.-]+/g, '-').slice(0, 60);
  function download(blob, name) {
    const a = el('a', { tip: 'Saves the file.', href: URL.createObjectURL(blob), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  const closeExport = () => { exMenu.hidden = true; exportBtn.setAttribute('aria-expanded', 'false'); };
  exPng.addEventListener('click', () => {
    closeExport();
    const shown = [iconGroup.visible, gizmo.getHelper().visible, grid?.visible];
    iconGroup.visible = false; gizmo.getHelper().visible = false; if (grid) grid.visible = false;
    renderer.render(scene, camera);
    renderer.domElement.toBlob((blob) => {
      if (!blob) { say('Could not make the picture.', false); return log('Download picture', false, fileName); }
      const name = `${stem()}-lit.png`;
      download(blob, name); say(`Saved ${name}.`); log('Download picture', true, name);
    }, 'image/png');
    iconGroup.visible = shown[0]; gizmo.getHelper().visible = shown[1]; if (grid) grid.visible = shown[2];
    dirty = true;
  });
  exGlb.addEventListener('click', () => {
    closeExport();
    const { lights, skipped } = L.exportLights(live, frameBox.center);
    const out = L.addLightsToGlb(modelBytes, lights);
    if (!out.ok) { say(out.message, false); return log('Download lit model', false, out.message); }
    const name = `${stem()}-lit.glb`;
    download(new Blob([out.bytes], { type: 'model/gltf-binary' }), name);
    const text = `Saved ${name} with ${out.count} lights.${skipped.length ? ` Left out (area lights): ${skipped.join(', ')}.` : ''}`;
    say(text); log('Download lit model', true, text);
  });
  exSave.addEventListener('click', () => {
    closeExport();
    const name = `${stem()}-lighting.json`;
    download(new Blob([L.serializePreset(live)], { type: 'application/json' }), name);
    say(`Saved ${name}.`); log('Save lighting preset', true, name);
  });
  exLoad.addEventListener('click', () => { closeExport(); presetFile.click(); });
  exportBtn.addEventListener('click', () => { exMenu.hidden = !exMenu.hidden; exportBtn.setAttribute('aria-expanded', String(!exMenu.hidden)); });
  exportBtn.setAttribute('aria-expanded', 'false');
  document.addEventListener('pointerdown', (e) => { if (!exMenu.hidden && !exMenu.contains(e.target) && !exportBtn.contains(e.target)) closeExport(); });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeExport(); wrap.classList.remove('lt-menu-open'); menuToggle.setAttribute('aria-expanded', 'false'); } });

  // ---- wiring ----
  optSplat.addEventListener('click', () => splatFile.click());
  optModel.addEventListener('click', () => modelFile.click());
  helpBtn.addEventListener('click', () => dialog.showModal());
  tutBtn.addEventListener('click', () => dialog.showModal());
  undoBtn.addEventListener('click', () => step('undo'));
  redoBtn.addEventListener('click', () => step('redo'));
  const showSub = (which) => {
    open.menu = open.menu === which ? null : which;
    subViewport.hidden = open.menu !== 'viewport'; subNav.hidden = open.menu !== 'nav';
    miViewport.setAttribute('aria-expanded', String(!subViewport.hidden)); miNav.setAttribute('aria-expanded', String(!subNav.hidden));
  };
  miViewport.addEventListener('click', () => showSub('viewport'));
  miNav.addEventListener('click', () => showSub('nav'));
  miViewport.setAttribute('aria-expanded', 'false'); miNav.setAttribute('aria-expanded', 'false');
  menuToggle.addEventListener('click', () => menuToggle.setAttribute('aria-expanded', String(wrap.classList.toggle('lt-menu-open'))));
  menuToggle.setAttribute('aria-expanded', 'false');
  gridBox.addEventListener('change', () => { view.grid = gridBox.checked; wrap.classList.toggle('lt-nogrid', !view.grid); apply(); });
  bgPick.addEventListener('change', () => { view.background = bgPick.value; apply(); });
  subNav.addEventListener('change', (e) => setNav(e.target.value));
  miGizmo.addEventListener('click', () => { view.gizmo = !view.gizmo; sync(); });
  miOriginal.addEventListener('click', () => { view.original = !view.original; sync(); });
  miIcons.addEventListener('click', () => { view.hideIcons = !view.hideIcons; sync(); });
  leftToggle.addEventListener('click', () => { open.left = !open.left; if (open.left && window.innerWidth < 900) open.right = false; sync(); });
  leftList.addEventListener('click', () => { open.left = true; if (window.innerWidth < 900) open.right = false; sync(); (list.querySelector('[aria-pressed="true"]') ?? list.querySelector('button'))?.focus(); });
  rightToggle.addEventListener('click', () => { open.right = !open.right; if (open.right && window.innerWidth < 900) open.left = false; sync(); });
  rightSet.addEventListener('click', () => { open.right = true; if (window.innerWidth < 900) open.left = false; sync(); (lightBox.hidden ? sHour.input : lType).focus(); });
  addBtns.forEach((b, k) => b.addEventListener('click', () => {
    const r = L.addLight(live, L.LIGHT_TYPES[k], frameBox);
    if (!r.ok) return say(r.message, false);
    selected = r.id; open.right = window.innerWidth >= 900 || open.right;
    commit(r.state);
  }));
  nameInput.addEventListener('change', () => {
    if (selected === 'model') { modelName = nameInput.value.trim() || fileName; return sync(); }
    commit(L.updateLight(live, selected, { name: nameInput.value }));
  });
  delBtn.addEventListener('click', () => {
    if (selected === 'model') { loadToken++; unload(); open.left = false; open.right = false; sync(); return say('Removed. Pick another file to go on.'); }
    commit(L.removeLight(live, selected));
  });
  const lightPatch = (node, patch) => node.addEventListener('change', () => { if (isLight(selected)) commit(L.updateLight(live, selected, patch())); });
  lightPatch(lType, () => ({ type: lType.value, intensity: L.lightDefaults(lType.value, frameBox).intensity }));
  lightPatch(lColor, () => ({ color: lColor.value }));
  lightPatch(lInt, () => ({ intensity: lInt.value === '' ? NaN : Number(lInt.value) }));
  lPos.forEach((n) => lightPatch(n, () => ({ position: lPos.map((m) => (m.value === '' ? NaN : Number(m.value))) })));
  lightPatch(lSize, () => ({ size: lSize.value === '' ? NaN : Number(lSize.value) }));
  // Sliders draw while they move and add one undo step when let go.
  const drag = (control, make) => {
    control.addEventListener('input', () => preview(make()));
    control.addEventListener('change', () => commit(make()));
  };
  drag(lAngle.input, () => L.updateLight(live, selected, { angle: Number(lAngle.input.value) }));
  drag(sHour.input, () => L.updateSky(live, { hour: Number(sHour.input.value) }));
  drag(sAmount.input, () => L.updateSky(live, { amount: Number(sAmount.input.value) }));
  drag(sExposure.input, () => L.updateSky(live, { exposure: Number(sExposure.input.value) }));
  drag(sColor, () => L.updateSky(live, { color: sColor.value }));
  drag(pExposure.input, () => L.updateSplat(live, { exposure: Number(pExposure.input.value) }));
  drag(pTemp.input, () => L.updateSplat(live, { temperature: Number(pTemp.input.value) }));
  drag(pTint.input, () => L.updateSplat(live, { tint: Number(pTint.input.value) }));
  sWeather.addEventListener('change', () => commit(L.updateSky(live, { weather: sWeather.value })));
  sColorAuto.addEventListener('click', () => commit(L.updateSky(live, { color: null })));
  sunOn.addEventListener('change', () => commit(L.updateSky(live, { sunOn: sunOn.checked })));
  shadows.addEventListener('change', () => commit(L.updateSky(live, { shadows: shadows.checked })));
  flip.addEventListener('change', () => { view.flip = flip.checked; apply(); });

  sync();
}
