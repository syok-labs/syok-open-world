// View Maker page. Three routes in, all honest about what works:
// (1) "Open a splat file": the file is read here, drawn with our vendored Spark copy, and up to 8 cameras can be placed to save PNG views. Nothing is uploaded.
// (2) "Photos", "One image", "Text": a 3D place made on the person's own Modal account, after their tick (./viewmaker-starts.js).
// (3) "Open a world": from the Templates page, from Scene Builder or from a saved world file. It is drawn by ./src/worlddraw.mjs, the code Scene Builder
//     draws with, and is only looked at: nothing here changes the world or the editor.
import * as THREE from 'three';
import { markAi } from './ai-mark.js';
import { inspectSplat, HEADER_BYTES } from './src/splatlayer.mjs';
import { createStarts } from './viewmaker-starts.js';
import { createStepIn, W as STEP_W, H as STEP_H } from './step-in.js';
import { pictureView, pictureLens } from './src/scanjob.mjs';
import { readSplatCentres, flipCentres } from './src/meshmaker.mjs';
import { findUpFor, firstPhotoView, levelCentres, standingView, turnView } from './src/scanview.mjs';
import { rotationFromTo } from './src/splatlevel.mjs';
import { MAX_CAMERAS, VIEW_WIDTH, VIEW_HEIGHT, CAMERAS_KEY, addCamera, removeCamera, viewName, viewFileName, flipCameras, flipPoint, fileKey, readKept, writeKept, gateLines, gateSummary, moveAxes, directionOf, anglesOf, look, PREFILL_KEY, NOT_A_WORLD, MAX_WORLD_CHARS, readWorldText, parsePrefill, textHash, notDrawn, viewOf } from './src/viewmaker.mjs';
import { buildScene } from './src/editor/scene.mjs';
import { buildCastPlan } from './src/editor/shoot-panel.mjs';
import { collectCredits } from './src/geo.mjs';
import { saveWorld } from './src/world.mjs';
import { createWorldDraw } from './src/worlddraw.mjs';
import { frontKitFor } from './front-kit.js';
import { heldPhoto, AERIAL_CREDIT } from './src/groundphoto.mjs';
import './assets-material.js';
import { onPictures } from './src/assetsurfaces.mjs';
import { createFaces } from './faces.js';
import { ensureMovements } from './movements.js';
import { createPersonStore } from './person-cast.js';
import { createFinish } from './finish.js';
import { finishOf, envFor } from './src/finish.mjs';
import { mountEffectsView } from './effects-view.js';
import { mountWeatherView } from './weather-view.js';
import { createWorld } from './src/world.mjs';

const SPARK = '../vendor/spark/spark.module.min.js';
const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const attr = (n, map) => { for (const [k, v] of Object.entries(map)) n.setAttribute(k, v); return n; };
const FOV = 60;   // degrees, for everything but a place made from one picture
const ICONS = {
  view: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  photos: 'M8 8h12v12H8zM16 8V4H4v12h4',
  image: 'M4 5h16v14H4zM8.500 8a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3zM4 17l5-5 4 4 3-3 4 4',
  text: 'M5 6h14M12 6v13M9 19h6',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.500v.5',
  expand: 'M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7',
};
// Parsed as HTML, so the browser gives the SVG its namespace itself. Only our own constant paths go in.
function icon(name, size = 18) {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 24" width="${Number(size)}" height="${Number(size)}" aria-hidden="true" class="vm-ic"><path d="${ICONS[name]}"/></svg>`;
  return t.content.firstChild;
}
const button = (id, label, tip, cls = 'vm-btn vm-quiet') => el('button', { id, tip, type: 'button', className: cls, textContent: label });

export function mountPage({ root, frame }) {
  let spark = null, renderer = null, scene = null, camera = null, markers = null, mesh = null, sparkMod = null;
  let splatStage = null, worldStage = null;   // { renderer, scene, ... }; renderer and scene above are the ones in use
  let stamp = 0, drawn = '';                  // a world is drawn again only when something changed
  let current = null;                  // { kind: 'splat'|'world', file, name, count, key, radius, centre }
  let cameras = [], flipped = false, placing = false, yaw = 0, pitch = 0, loadRun = 0, busy = false, raf = 0, last = 0;
  const keys = new Set();

  // ---------- page ----------
  const canvasBox = el('div', { className: 'vm-canvas', id: 'vm-canvas' });
  const view = el('div', { tip: 'The 3D view. Drag to look around.', className: 'vm-view', id: 'vm-view', hidden: true, tabIndex: 0 });
  view.setAttribute('aria-label', 'Splat view. Move with W A S D Q E, look with a right drag or a two-finger drag.');
  const full = attr(el('button', { tip: 'Fills the whole screen with the view.', id: 'vm-full', type: 'button', className: 'vm-float vm-full', title: 'Full screen' }, icon('expand')), { 'aria-label': 'Full screen' });
  const status = el('p', { id: 'vm-status', className: 'vm-status' })   // read out by frame.say;
  const fileInput = attr(el('input', { tip: 'Choose a 3D scan file.', id: 'vm-file', type: 'file', accept: '.ply,.splat,.spz', hidden: true }), { 'aria-label': 'Splat file (.ply, .splat or .spz)' });

  // start card
  const tile = (id, ic, title, small, note, tip) => el('button', { id, tip, type: 'button', className: 'vm-opt' }, el('span', { className: 'vm-th' }, icon(ic, 44)), el('b', { textContent: title }), el('small', { textContent: small }), el('small', { className: 'vm-why', textContent: note }));
  const photosTile = tile('vm-tile-photos', 'photos', 'Photos', 'Photos or a video of one place', 'Cost shown before sending', 'Start from several photos, or one video.');
  const imageTile = tile('vm-tile-image', 'image', 'One image', 'A 3D place from a single picture', 'Only what it shows is made', 'Start from one picture of a place.');
  const textTile = tile('vm-tile-text', 'text', 'Text', 'Type what the place looks like', 'A picture first, then the place', 'Start by describing a place in words.');
  const openFile = el('button', { tip: 'Choose a scan file of a real place.', id: 'vm-open', type: 'button', className: 'vm-btn vm-open' }, icon('file'), 'Open a splat file');
  const useScene = button('vm-world-scene', 'Use the world open in Scene Builder', 'Takes a copy of your Scene Builder world to photograph.');
  const openWorldBtn = button('vm-world-open', 'Open a world file', 'Picks a saved world file from your computer.');
  const worldInput = attr(el('input', { tip: 'Chooses the saved world file to open.', id: 'vm-world-file', type: 'file', accept: '.json,application/json', hidden: true }), { 'aria-label': 'World file (.json)' });
  const howBtn = el('button', { tip: 'Shows how this page works in four steps.', id: 'vm-how', type: 'button', className: 'vm-tut' }, el('span', { className: 'vm-pv' }, icon('info', 20)), el('span', {}, el('b', { textContent: 'How it works' }), el('small', { textContent: 'View Maker in four short steps' })));
  const docsBtn = el('button', { tip: 'Opens help for programmers who connect their own tools.', id: 'vm-docs', type: 'button', className: 'vm-docs' }, el('b', { textContent: 'API docs' }), el('small', { textContent: 'Get started' }), icon('expand', 16));
  const k = (t) => el('i', { className: 'vm-k', textContent: t });
  const start = el('div', { className: 'vm-card', id: 'vm-start' },
    el('h1', {}, icon('view', 22), 'View Maker'),
    el('p', { className: 'vm-sub', textContent: 'Open a splat of a place or a world, or make a place from photos, a picture or words, then set cameras to get new views.' }),
    el('div', { className: 'vm-sf' }, el('b', { textContent: 'Start from' }), el('span', { className: 'vm-chips' }, el('span', { className: 'vm-chip', textContent: 'Made on your own Modal account' }), el('span', { className: 'vm-chip', textContent: 'Cost shown first' }))),
    el('div', { className: 'vm-opts' }, photosTile, imageTile, textTile),
    el('div', { className: 'vm-filerow' }, openFile, el('small', { textContent: 'Have a .ply, .splat or .spz? It stays on this device.' })),
    el('div', { className: 'vm-filerow vm-worldrow' }, el('b', { textContent: 'Open a world' }), useScene, openWorldBtn),
    el('div', { className: 'vm-tuts' }, howBtn, docsBtn),
    el('div', { className: 'vm-hints' }, el('span', {}, 'Move ', ...['W', 'A', 'S', 'D', 'Q', 'E'].map(k)), el('span', {}, 'Look around ', k('Right click'), ' or ', k('Two-finger drag'))));

  // tools shown once a splat is open
  const nameOut = el('b', { id: 'vm-name' }), infoOut = el('small', { id: 'vm-info' });
  const setBtn = button('vm-set', 'Set cameras', 'Then click the view to place a camera.', 'vm-btn'); setBtn.setAttribute('aria-pressed', 'false');
  const addHere = button('vm-add', 'Add camera at this view', 'Saves where you are standing as a camera.');
  const flipBtn = button('vm-flip', 'Turn upright', 'Half a turn, for files that load upside down.'); flipBtn.title = 'Half a turn, for files that load upside down';
  const toScene = button('vm-scene', 'Open in Scene Builder', 'Puts this scan into your world.'); toScene.title = 'Puts this file in Scene Builder as the captured ground layer. Undo there takes it back.';
  const another = button('vm-another', 'Open another file', 'Picks a different scan file.');
  const closeBtn = button('vm-close', 'Close', 'Removes the scan from this page.');
  const tools = el('div', { className: 'vm-tools', id: 'vm-tools', hidden: true }, el('div', { className: 'vm-title' }, nameOut, infoOut), setBtn, addHere, flipBtn, toScene, another, closeBtn);
  const camList = attr(el('ul', { id: 'vm-cameras' }), { 'aria-label': 'Cameras' });
  const camCount = el('small', { id: 'vm-count' });
  const worldNote = el('small', { id: 'vm-world-note', hidden: true });
  const viewNote = el('small', { id: 'vm-view-note' });
  const allBtn = button('vm-all', 'Download all views', 'Saves a picture from every camera.');
  const stepBox = el('section', { id: 'vm-step', className: 'vm-step', hidden: true });   // filled by ./step-in.js, for a place made from one picture
  stepBox.setAttribute('aria-label', 'Step in');
  const camPanel = el('aside', { className: 'vm-panel', id: 'vm-panel', hidden: true }, stepBox, el('h2', { textContent: 'Cameras' }), camCount, camList, allBtn, viewNote, worldNote);

  const how = el('dialog', { id: 'vm-how-dialog', className: 'vm-dialog' });
  how.setAttribute('aria-labelledby', 'vm-how-title');
  const howClose = button('vm-how-close', 'Close', 'Closes this help box.');
  how.append(el('h2', { id: 'vm-how-title', textContent: 'How View Maker works' }), el('ol', {},
    el('li', { textContent: 'Open a splat file (.ply, .splat or .spz) of a place. It is read in this page and not uploaded.' }),
    el('li', { textContent: 'Fly with W A S D Q E. Look around with a right drag or a two-finger drag.' }),
    el('li', { textContent: `Press Set cameras, then click the view. A camera is placed where you stand, turned to the spot you clicked. Up to ${MAX_CAMERAS}.` }),
    el('li', { textContent: 'Download each camera as a PNG view.' })),
    el('p', { textContent: 'You can also open a world: the one in Scene Builder, a saved world file, or a template. Cameras and PNG views work the same way, and the world is not changed.' }),
    el('p', { textContent: 'No splat yet? Photos, One image and Text make one on your own Modal account. The cost is shown first and nothing is sent without your tick.' }), howClose);

  const starts = createStarts({ frame, open: openMade, showStart: () => screen('start'), log: (task, state, detail) => log(task, state, detail) });
  start.querySelector('.vm-opts').after(starts.madeBox);
  canvasBox.append(view, start, ...starts.cards, tools, camPanel, full, status);
  // The tool buttons wrap into more rows in a narrow window or with a long name, so the side panel is told where they end and stays below them.
  new ResizeObserver(() => canvasBox.style.setProperty('--vm-under', `${Math.max(140, tools.offsetTop + tools.offsetHeight + 22)}px`)).observe(tools);
  root.append(canvasBox, fileInput, worldInput, how);
  const step = createStepIn({
    frame, box: stepBox, root, log: (task, state, detail) => log(task, state, detail), keep: (bytes, entry) => starts.keepMade(bytes, entry),
    busy: () => busy, pose: () => ({ position: camera.position.toArray(), target: camera.position.clone().add(new THREE.Vector3(...directionOf(yaw, pitch))).toArray() }),
    poseKey: () => poseKey(), goTo: (position, target) => goTo(position, target), viewCam: () => fileCam(), capture: () => captureGaps(), centres: () => placeCentres(),
    open: (bytes, entry, pose) => openStepped(bytes, entry, pose), visible: () => shown(), tell: (ok, message) => tell(ok, message),
  });

  // ---------- small helpers ----------
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); frame.say(message); };
  const log = (task, state, detail) => frame.log({ task, status: state, detail, route: 'view-maker' });
  const crumb = () => frame.setCrumb({ session: current ? current.name : 'Untitled session', saved: current && (cameras.length || flipped) ? 'Saved in this browser' : null }, 'view-maker');
  const shown = () => !root.hidden && root.isConnected;
  const screen = (which) => {
    start.hidden = which !== 'start'; starts.screen(which, start);
    const open3d = which === 'splat' || which === 'world';
    view.hidden = !open3d; tools.hidden = !open3d; camPanel.hidden = !open3d;
    canvasBox.dataset.screen = which; status.textContent = '';
    if (!open3d) { placing = false; stop(); }
    if (which !== 'splat') step.show(null);
  };

  // ---------- 3D ----------
  function ensureCamera() {
    if (camera) return;
    camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.05, 5000);
    markers = new THREE.Group();
    new ResizeObserver(resize).observe(view);
  }
  function newRenderer(id, antialias) {
    const r = new THREE.WebGLRenderer({ antialias });
    r.setClearColor(0xffffff, 1);
    r.domElement.id = id;
    view.append(r.domElement);
    return r;
  }
  function use(stage) {
    renderer = stage.renderer; scene = stage.scene;
    for (const s of [splatStage, worldStage]) if (s) s.renderer.domElement.hidden = s !== stage;
    scene.add(markers); drawn = '';
  }
  async function ensureView() {
    ensureCamera();
    if (!splatStage) {
      sparkMod = await import(SPARK);
      const r = newRenderer('vm-gl', false), s = new THREE.Scene();
      r.setClearColor(0x000000, 1);   // scans are trained against black: on white their dark, slightly see-through parts turn blotchy
      spark = new sparkMod.SparkRenderer({ renderer: r });
      s.add(spark);
      splatStage = { renderer: r, scene: s };
    }
  }
  function ensureWorldStage() {
    ensureCamera();
    if (worldStage) return;
    const draw = createWorldDraw(THREE), s = new THREE.Scene(), { hemi, sun } = draw.makeLights();
    s.add(hemi, sun, sun.target);
    const r = newRenderer('vm-world-gl', true);
    worldStage = { renderer: r, scene: s, draw, hemi, sun, group: null, owned: [], faces: null, pipe: createFinish(THREE, r) };
    mountMoving(s);
  }
  // Effects and weather are drawn by the same two views Scene Builder uses. They read the world that is open here and change nothing.
  const moving = new Set();
  function mountMoving(s) {
    const empty = createWorld('empty');
    const app = { nlStore: () => ({ getWorld: () => current?.world ?? empty }), getScene: () => ({ sky: current?.desc?.sky ?? { weather: 'clear' } }), subscribe: (f) => { moving.add(f); return () => moving.delete(f); } };
    const invalidate = () => { drawn = ''; }, say = (r) => tell(r.ok, r.message);
    worldStage.weather = mountWeatherView({ app, scene: s, invalidate, say, host: view, controls: false });
    worldStage.effects = mountEffectsView({ app, scene: s, invalidate, say, host: view });
  }
  let movedAt = 0;
  let changedAt = 0, splatAt = 0;   // a scan is drawn on every frame for 3 s after a change (its dots are sorted and loaded in the background), then once a second: 800,000 dots 60 times a second is a lot of work for a picture that stands still
  function resize() {
    if (!renderer || busy || !view.clientWidth || !view.clientHeight) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(view.clientWidth, view.clientHeight, false);
    camera.aspect = view.clientWidth / view.clientHeight; camera.updateProjectionMatrix();
    drawn = '';
  }
  const aim = () => { const d = directionOf(yaw, pitch); camera.lookAt(camera.position.x + d[0], camera.position.y + d[1], camera.position.z + d[2]); };
  const frameNo = () => new Promise((r) => requestAnimationFrame(r));
  function tick(t) {
    raf = requestAnimationFrame(tick);
    const dt = Math.min((t - last) / 1000 || 0, 0.1); last = t;
    if (busy || !shown() || !current) return;
    const [r, u, f] = moveAxes(keys);
    if (r || u || f) {
      const step = current.radius * 0.6 * dt, d = directionOf(yaw, pitch);
      camera.position.addScaledVector(new THREE.Vector3(...d), f * step);
      camera.position.addScaledVector(new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), r * step);
      camera.position.y += u * step;
    }
    aim();
    const state = `${camera.position.toArray()}|${yaw}|${pitch}|${stamp}`;
    // fire, smoke and falling rain or snow move, about thirty pictures a second
    const alive = current.kind === 'world' && (worldStage.effects.animating() || worldStage.weather.animating()) && t - movedAt >= 33;
    if (alive) movedAt = t;
    if (state !== drawn) changedAt = t;
    const scan = current.kind === 'splat' && (t - changedAt < 3000 || t - splatAt >= 1000);
    if (scan) splatAt = t;
    if (scan || alive || state !== drawn) { if (current.kind === 'world') worldStage.pipe.render(scene, camera); else renderer.render(scene, camera); drawn = state; }
    view.dataset.eye = camera.position.toArray().map((v) => v.toFixed(4)).join(',');
    view.dataset.look = `${yaw.toFixed(4)},${pitch.toFixed(4)}`;
    if (current.kind === 'splat') step.seen(poseKey());
  }
  const poseKey = () => [...camera.position.toArray(), yaw, pitch, Number(flipped)].map((v) => v.toFixed(3)).join(',');
  onPictures(() => { drawn = ''; });   // a free material has arrived: draw again
  const run = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };
  function stop() { cancelAnimationFrame(raf); raf = 0; keys.clear(); }

  function goTo(position, target) {
    camera.position.set(...position);
    ({ yaw, pitch } = anglesOf(target.map((v, i) => v - position[i])));
    aim();
  }
  function overview() {
    if (current.kind === 'world') { const v = viewOf(current.boxes, { fov: camera.fov, aspect: camera.aspect, single: current.lone }); goTo(v.position, v.target); return; }
    if (current.stand) { const at = (p) => (flipped ? flipPoint(p) : p); goTo(at(current.stand.position), at(current.stand.target)); return; }
    const c = current.centre.toArray(), r = current.radius;
    goTo([c[0], c[1] + r * 0.5, c[2] + r * 1.2], c);
  }
  // A small wire pyramid at each camera, pointing where it looks. Hidden while a view is being saved.
  function drawMarkers() {
    stamp++;
    for (const m of [...markers.children]) { markers.remove(m); m.geometry.dispose(); m.material.dispose(); }
    const s = current.radius * 0.06;
    for (const c of cameras) {
      const p = new THREE.Vector3(...c.position), f = new THREE.Vector3(...c.target).sub(p).normalize();
      const right = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0));
      if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
      right.normalize();
      const up = new THREE.Vector3().crossVectors(right, f);
      const q = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => p.clone().addScaledVector(f, s).addScaledVector(right, a * s * 0.7).addScaledVector(up, b * s * 0.45));
      const pts = [];
      for (let i = 0; i < 4; i++) pts.push(p, q[i], q[i], q[(i + 1) % 4]);
      const line = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xd97757, depthTest: false, transparent: true, fog: false }));
      line.renderOrder = 999; markers.add(line);   // transparent + last, so the splats do not paint over it
    }
    view.dataset.markers = String(markers.children.length);
  }

  // ---------- cameras ----------
  // The store may answer at once or later, so writes wait in line.
  const readStore = async () => { try { return await frame.keep.get(CAMERAS_KEY); } catch { return null; } };
  let writing = Promise.resolve();
  const keep = () => {
    if (!current) return;
    const key = current.key, state = { cameras: [...cameras], flipped };
    writing = writing.then(async () => frame.keep.put(CAMERAS_KEY, writeKept(await readStore(), key, state))).catch(() => tell(false, 'This browser would not keep the cameras.'));
  };
  function drawList() {
    camCount.textContent = `${cameras.length} of ${MAX_CAMERAS}${cameras.length ? '' : '. Press Set cameras, then click the view.'}`;
    camList.replaceChildren(...cameras.map((c) => {
      const go = button(`vm-go-${c.number}`, 'Look', `Jumps the view to camera ${c.number}.`, 'vm-mini'), get = button(`vm-png-${c.number}`, 'PNG', `Saves the view of camera ${c.number} as a picture.`, 'vm-mini'), del = button(`vm-del-${c.number}`, 'Remove', `Takes camera ${c.number} away.`, 'vm-mini');
      go.setAttribute('aria-label', `Look through ${viewName(c)}`); get.setAttribute('aria-label', `Download ${viewName(c)} as PNG`); del.setAttribute('aria-label', `Remove ${viewName(c)}`);
      go.addEventListener('click', () => { if (busy) return; goTo(c.position, c.target); tell(true, `Looking through ${viewName(c)}.`); });
      get.addEventListener('click', () => saveViews([c]));
      del.addEventListener('click', () => { if (busy) return; cameras = removeCamera(cameras, c.number); changed(); tell(true, `${viewName(c)} removed.`); });
      return el('li', {}, el('span', { textContent: viewName(c) }), go, get, del);
    }));
    allBtn.disabled = busy || !cameras.length;
    addHere.disabled = busy || cameras.length >= MAX_CAMERAS;
  }
  function changed() { keep(); drawMarkers(); drawList(); crumb(); }
  function place(target) {
    const r = addCamera(cameras, { position: camera.position.toArray(), target });
    if (!r.ok) return tell(false, r.message);
    cameras = r.list; changed();
    tell(true, `${viewName(r.camera)} placed. Move away to see its marker, or download its PNG.`);
  }
  // Spot clicked: the splat point under the pointer, or else a point along the same ray at the distance of the middle of the splat.
  function clickedSpot(x, y) {
    const b = view.getBoundingClientRect();
    camera.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((x - b.left) / b.width) * 2 - 1, -((y - b.top) / b.height) * 2 + 1), camera);
    let hit = null;
    try { hit = ray.intersectObject(current.kind === 'world' ? worldStage.group : mesh, current.kind === 'world')[0] ?? null; } catch { hit = null; }
    return (hit ? hit.point : ray.ray.at(Math.max(camera.position.distanceTo(current.centre), current.radius * 0.5), new THREE.Vector3())).toArray();
  }

  // ---------- saving views ----------
  // Spark sorts the splats for a viewpoint in the background, so a new viewpoint is drawn until that sort has landed.
  async function settle() {
    const eye = new THREE.Vector3(), dir = new THREE.Vector3();
    camera.getWorldPosition(eye); camera.getWorldDirection(dir);
    for (let i = 0; i < 300; i++) {
      renderer.render(scene, camera);
      await frameNo();
      if (i >= 2 && !spark.sorting && !spark.sortDirty && spark.sortedCenter.distanceTo(eye) < 0.01 && spark.sortedDir.dot(dir) > 0.99) return true;
    }
    return false;
  }
  async function saveViews(list) {
    if (busy || !current || !list.length) return;
    busy = true; drawList(); for (const n of [setBtn, flipBtn, toScene, another, closeBtn]) n.disabled = true;
    const eye = camera.position.clone(), was = [yaw, pitch], run0 = loadRun;
    let done = 0;
    try {
      if (current.kind === 'world' && current.heads) { tell(true, 'Waiting for the human heads to load...'); await worldStage.faces.ensure(); if (run0 !== loadRun) return; }
      renderer.setPixelRatio(1); renderer.setSize(VIEW_WIDTH, VIEW_HEIGHT, false);
      camera.aspect = VIEW_WIDTH / VIEW_HEIGHT; camera.updateProjectionMatrix();
      markers.visible = false;
      if (current.kind === 'world') scene.userData.stillEffects = true;   // a saved picture catches each effect at a good moment
      for (const c of list) {
        tell(true, `Drawing ${viewName(c)}...`);
        goTo(c.position, c.target);
        if (current.kind === 'splat') { if (!(await settle())) throw new Error('the splats did not finish sorting'); }
        else await frameNo();
        if (run0 !== loadRun) return;
        if (current.kind === 'world') worldStage.pipe.render(scene, camera); else renderer.render(scene, camera);
        const picture = current.kind === 'world' && current.credits.length ? credited(renderer.domElement, current.credits) : renderer.domElement;   // read at once, before the screen is refreshed
        let blob = await new Promise((r) => picture.toBlob(r, 'image/png'));
        if (!blob) throw new Error('the browser could not make the picture');
        if (current.ai) blob = await markAi(blob);   // a view of a place made by AI says so in its file
        const name = viewFileName(current.name, c);
        const a = el('a', { tip: 'Saves the file.', href: URL.createObjectURL(blob), download: name });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        done++;
        log('Save view PNG', 'Succeeded', `${name}, ${VIEW_WIDTH} x ${VIEW_HEIGHT}`);
      }
      tell(true, done === 1 ? `Saved ${viewFileName(current.name, list[0])}.` : `Saved ${done} views.`);
    } catch (e) {
      log('Save view PNG', 'Failed', `${current?.name}: ${e?.message ?? e}`);
      tell(false, `Could not save the view: ${e?.message ?? e}.`);
    } finally {
      busy = false; markers.visible = true;
      if (scene) scene.userData.stillEffects = false;
      drawn = '';
      camera.position.copy(eye); [yaw, pitch] = was; resize(); aim();
      for (const n of [setBtn, flipBtn, toScene, another, closeBtn]) n.disabled = false;
      drawList();
    }
  }

  // ---------- for Step in ----------
  // The camera as the FILE sees it: the turn the page gave the scan (level, "Turn upright") is taken back.
  function fileCam() {
    const back = mesh.quaternion.clone().invert(), at = (v) => v.applyQuaternion(back).toArray().map((x) => x || 0);
    const d = new THREE.Vector3(...directionOf(yaw, pitch));
    return { position: at(camera.position.clone()), target: at(camera.position.clone().add(d)), fov: camera.fov, up: at(new THREE.Vector3(0, 1, 0)) };
  }
  // The view drawn twice at 1280x720, on black and on white, after the splats have sorted: where the two differ, something shows through.
  async function captureGaps() {
    if (busy || current?.kind !== 'splat') return null;
    busy = true; drawList();
    const run0 = loadRun, colour = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), back = scene.background;
    const read = document.createElement('canvas'); read.width = STEP_W; read.height = STEP_H;
    const g = read.getContext('2d', { willReadFrequently: true });
    const shoot = (hex) => {
      renderer.setClearColor(hex, 1); if (back) scene.background = new THREE.Color(hex);
      renderer.render(scene, camera);
      g.drawImage(renderer.domElement, 0, 0, STEP_W, STEP_H);   // read at once, before the screen is refreshed
      return g.getImageData(0, 0, STEP_W, STEP_H).data;
    };
    try {
      renderer.setPixelRatio(1); renderer.setSize(STEP_W, STEP_H, false);
      camera.aspect = STEP_W / STEP_H; camera.updateProjectionMatrix();
      markers.visible = false; aim();
      if (!(await settle())) throw new Error('the splats did not finish sorting.');
      if (run0 !== loadRun) return null;
      return { onBlack: shoot(0x000000), onWhite: shoot(0xffffff), cam: fileCam() };
    } finally {
      busy = false; markers.visible = true;
      renderer.setClearColor(colour, alpha); scene.background = back;
      resize(); if (run0 === loadRun && current?.kind === 'splat') renderer.render(scene, camera);
      drawList();
    }
  }
  // Where the splats of the open place are, in the file's own space; read once for each place.
  function placeCentres() {
    const of = current;
    of.centres ??= (async () => {
      const read = await readSplatCentres({ fileName: of.file.name, bytes: new Uint8Array(await of.file.arrayBuffer()), format: of.format });
      if (!read.ok) throw new Error(read.message);
      return read.centres;
    })();
    return of.centres;
  }
  // The bigger place takes the old one's spot: same eye, same direction, same way up.
  async function openStepped(file, entry, pose) {
    const turned = flipped;
    if (!(await openMade(file, entry))) return false;
    if (flipped !== turned) flipBtn.click();
    goTo(pose.position, pose.target);
    return true;
  }

  // Map data must keep its credit, so it is written along the bottom of each picture.
  function credited(source, credits) {
    const out = el('canvas', { width: source.width, height: source.height }), g = out.getContext('2d');
    g.drawImage(source, 0, 0);
    g.font = '16px system-ui, sans-serif'; g.textBaseline = 'middle';
    credits.forEach((line, i) => {
      const y = out.height - 14 - (credits.length - 1 - i) * 24, w = Math.min(g.measureText(line).width, out.width - 24);
      g.fillStyle = 'rgba(255,255,255,0.8)'; g.fillRect(6, y - 12, w + 12, 24);
      g.fillStyle = '#141413'; g.fillText(line, 12, y, out.width - 24);
    });
    return out;
  }

  // ---------- opening a world ----------
  // Frees the materials of a group that is gone, except those that `next` still uses (the town's fronts share one: building its program again takes a second).
  function dropMaterials(group, next = null) {
    const used = new Set();
    next?.traverse((o) => { for (const m of [o.material].flat()) used.add(m); });
    group.traverse((o) => { for (const m of [o.material].flat()) if (!used.has(m)) m?.dispose?.(); });
  }
  function clearWorld() {
    if (!worldStage?.group) return;
    const { group, owned, scene: s } = worldStage;
    s.remove(group);
    dropMaterials(group);
    for (const x of owned.splice(0)) x.dispose();
    worldStage.group = null;
  }
  // Builds the three.js objects of a world the way Scene Builder does: items, height grid, cast at the start of the clip.
  function buildWorld(world, desc, plan) {
    const { draw, owned, pipe } = worldStage, group = new THREE.Group();
    const look = finishOf(world), finish = { ...look, level: pipe.setFinish({ style: look.style }) };   // the Look, as in Scene Builder
    draw.itemsInto(group, desc.meshes, { finish, fronts: desc.fronts, kit: frontKitFor({ fronts: desc.fronts, level: finish.level, redraw: kitCame }) });
    const terrain = desc.meshes.find((m) => m.type === 'terrain');
    const extras = draw.terrainExtras(terrain, { finish });
    if (terrain) group.add(draw.terrainObject(terrain, { finish }));
    if (extras) group.add(extras);
    const own = (m) => { owned.push(m); return m; };
    for (const e of plan) {
      const { object, rig } = draw.castObject(e, { own, faces: worldStage.faces, models: worldStage.models });
      draw.poseCast(e, object, rig, 0);
      group.add(object);
    }
    draw.tick(group, 0, envFor(desc.sky, finish.level));
    return group;
  }
  const countThings = (world) => ['ground', 'build', 'cast'].reduce((n, l) => n + world.layers[l].items.length, 0);
  async function showWorld(world, name, text) {
    if (busy) return false;
    const before = canvasBox.dataset.state;
    try {
      const desc = buildScene(world), plan = buildCastPlan(world), heads = plan.some((e) => e.face);
      ensureWorldStage();
      if (heads && !worldStage.faces) {
        worldStage.faces = createFaces();
        worldStage.faces.on((st) => { if (st !== 'loading' && current?.kind === 'world' && current.heads) redrawWorld(); });
      }
      const key = fileKey(`world:${name}`, textHash(text));
      const mine = ++loadRun;
      await writing;
      await ensureMovements(world);   // people are drawn mid-movement, as in Scene Builder
      worldStage.models ??= createPersonStore();
      worldStage.models.keep(plan);
      await worldStage.models.ready(plan);   // and as their own 3D models
      const kept = await readStore();
      if (mine !== loadRun) return false;
      const group = buildWorld(world, desc, plan);
      clearWorld();
      if (mesh) { splatStage.scene.remove(mesh); mesh.dispose?.(); mesh = null; }
      worldStage.group = group; worldStage.scene.add(group);
      group.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(group);
      if (box.isEmpty()) box.set(new THREE.Vector3(-10, 0, -10), new THREE.Vector3(10, 4, 10));
      const centre = box.getCenter(new THREE.Vector3());
      const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.5);
      worldStage.draw.applySky(desc.sky, { scene: worldStage.scene, sun: worldStage.sun, hemi: worldStage.hemi, centre });
      const boxes = group.children.filter((o) => !o.userData.ground).map((o) => new THREE.Box3().setFromObject(o)).filter((b) => !b.isEmpty()).map((b) => ({ min: b.min.toArray(), max: b.max.toArray() }));
      const lone = !world.layers.build.items.length && !world.layers.ground.items.length && world.layers.cast.items.length > 0;   // a character or an animal on its own
      current = { kind: 'world', world, desc, plan, heads, name, key, centre, radius, boxes, lone, credits: [...collectCredits(world), ...(desc.meshes.some((m) => m.photo && heldPhoto(m.photo)) ? [AERIAL_CREDIT] : [])] };
      use(worldStage);
      for (const f of moving) f();
      camera.near = Math.max(radius / 500, 0.05); camera.far = Math.max(radius * 100, 2000); camera.fov = FOV; camera.updateProjectionMatrix();
      ({ cameras } = readKept(kept, key)); flipped = false;
      const things = countThings(world);
      nameOut.textContent = name; infoOut.textContent = `${things} object${things === 1 ? '' : 's'}`;
      if (heads) worldStage.faces.ensure();
      showOpen('world');
      log('Open world', 'Succeeded', `${name}, ${things} object${things === 1 ? '' : 's'}`);
      const back = cameras.length ? ` Your ${cameras.length} saved camera${cameras.length === 1 ? ' is' : 's are'} back.` : '';
      tell(true, things ? `Opened ${name}.${back}` : `Opened ${name}. This world has nothing in it yet.`);
      return true;
    } catch (e) {
      if (before === undefined) delete canvasBox.dataset.state; else canvasBox.dataset.state = before;
      log('Open world', 'Failed', `${name}: ${e?.message ?? e}`);
      tell(false, `The world could not be drawn: ${e?.message ?? e}`);
      return false;
    }
  }
  // Once the head model is in, the same world is built again with the real heads.
  function kitCame() { if (current?.kind === 'world' && worldStage?.group) redrawWorld(); }   // the ready-made parts of the building fronts have arrived
  function redrawWorld() {
    const group = worldStage.group;
    worldStage.group = null;
    const owned = worldStage.owned.splice(0);
    const next = buildWorld(current.world, current.desc, current.plan);
    worldStage.scene.remove(group);
    dropMaterials(group, next);
    for (const x of owned) x.dispose();
    worldStage.group = next; worldStage.scene.add(next); stamp++;
  }
  // The screen with the 3D view, its tools and the camera list, set up for what is open.
  function showOpen(kind) {
    const world = kind === 'world';
    placing = false; setBtn.setAttribute('aria-pressed', 'false'); setBtn.textContent = 'Set cameras'; view.classList.remove('vm-placing');
    for (const n of [flipBtn, toScene, another]) n.hidden = world;
    view.setAttribute('aria-label', `${world ? 'World' : 'Splat'} view. Move with W A S D Q E, look with a right drag or a two-finger drag.`);
    viewNote.textContent = world ? `Each view is a ${VIEW_WIDTH} x ${VIEW_HEIGHT} PNG of the world as it stands at the start of its clip. Fire, rain and other moving things are caught mid-move.` : `Each view is a ${VIEW_WIDTH} x ${VIEW_HEIGHT} PNG drawn from the splat. Places the capture never saw stay empty.`;
    const note = world ? [notDrawn(current.world), ...current.credits].filter(Boolean).join(' ') : '';
    worldNote.textContent = note; worldNote.hidden = !note;
    screen(world ? 'world' : 'splat'); resize(); overview(); drawMarkers(); drawList(); crumb(); run();
    canvasBox.dataset.state = 'ready';
  }
  // The world Scene Builder has open, as a copy: nothing is written back.
  async function useSceneWorld() {
    if (busy) return;
    useScene.disabled = true;
    try {
      const app = await frame.whenApp();
      const text = saveWorld(app.nlStore().getWorld());
      const r = readWorldText(text);
      if (!r.ok) throw new Error(r.message);
      await showWorld(r.world, r.world.name, text);
    } catch (e) {
      log('Open world', 'Failed', `Scene Builder world: ${e?.message ?? e}`);
      tell(false, 'The world in Scene Builder could not be read, so nothing was opened.');
    } finally { useScene.disabled = false; }
  }
  async function openWorldFile(file) {
    if (!file || busy) return;
    let text = null;
    try { if (file.size <= MAX_WORLD_CHARS) text = await file.text(); } catch { text = null; }
    const r = readWorldText(text);
    if (!r.ok) { log('Open world', 'Failed', `${file.name}: ${NOT_A_WORLD}`); tell(false, r.message); return; }
    showWorld(r.world, r.world.name, text);
  }
  // What the Templates page left behind: read once, removed, then opened.
  let taking = false;
  async function takePrefill() {
    if (location.hash.split('/')[1] !== 'view-maker' || busy || taking) return;
    taking = true;
    try {
      let text = null;
      try { text = await frame.keep.get(PREFILL_KEY); } catch { /* storage blocked: nothing to take */ }
      if (!text) return;
      try { await frame.keep.remove?.(PREFILL_KEY); } catch { /* it will be offered again */ }
      const r = parsePrefill(text);
      if (!r.ok) { log('Open world', 'Failed', r.message); tell(false, r.message); return; }
      await showWorld(r.world, r.name, r.text);
    } finally { taking = false; }
  }

  // ---------- opening a file ----------
  // The level turn first (only for a place this page made), then "Turn upright" (half a turn about x).
  function turnMesh(level) {
    mesh.quaternion.identity();
    if (level) mesh.quaternion.copy(level);
    if (flipped) mesh.quaternion.premultiply(new THREE.Quaternion(1, 0, 0, 0));
    mesh.updateMatrixWorld(true);
  }
  // A place made here, and where a person would stand inside it. The app writes it y up; when it could not tell up from the cameras, the points decide.
  async function standIn(file, made, format) {
    const read = await readSplatCentres({ fileName: file.name, bytes: new Uint8Array(await file.arrayBuffer()), format });
    if (!read.ok) return { level: null, stand: null };
    if (made.mode === 'picture') {   // through the picture's own lens, so that it fills the view; a place that was stepped into keeps the first one's
      const lens = pictureLens(read.centres), stand = made.fov ? pictureView(read.centres) : lens ? { position: [0, 0, 0], target: lens.target } : pictureView(read.centres);
      return { level: null, stand: stand ?? standingView(read.centres), fov: made.fov ?? lens?.fov };
    }
    const up = made.upright ? { flat: false } : findUpFor(read.centres, { yUp: true });
    const first = firstPhotoView(read.centres);   // where the first photo was taken; only without it is a spot guessed from the points
    if (!up.flat) return { level: null, stand: first ?? standingView(read.centres) };
    const R = rotationFromTo(up.up, [0, 1, 0]);
    const level = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().set(R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, 0, 0, 0, 1));
    return { level, stand: turnView(first, R) ?? standingView(levelCentres(read.centres, up.up)) };
  }
  // What the three starts hand over: the same open as a file picked here, then what was made is said beside its name.
  async function openMade(file, made) {
    if (busy) return false;
    const ok = await open(file, made);
    if (ok && made.note) infoOut.textContent += `. ${made.note}`;
    return ok;
  }
  async function open(file, made = null) {
    if (!file || busy) return false;
    const mine = ++loadRun;
    canvasBox.dataset.state = 'reading';
    try {
      const head = new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer());
      const r = await inspectSplat({ fileName: file.name, head, size: file.size });
      if (!r.ok) throw new Error(r.message);
      tell(true, `Loading ${r.message}`);
      const bytes = new Uint8Array(await file.arrayBuffer());
      await ensureView();
      const next = new sparkMod.SplatMesh({ fileBytes: bytes, fileName: r.fileName });
      await next.initialized;
      await writing;
      const kept = await readStore();
      const placed = made ? await standIn(file, made, r.format) : { level: null, stand: null };
      if (mine !== loadRun) { next.dispose?.(); return false; }
      clearWorld();
      if (mesh) { splatStage.scene.remove(mesh); mesh.dispose?.(); }
      mesh = next; splatStage.scene.add(mesh);
      const key = fileKey(r.fileName, r.count);
      ({ cameras, flipped } = readKept(kept, key));
      turnMesh(placed.level);
      const box = mesh.getBoundingBox(true);
      const centre = box.getCenter(new THREE.Vector3());
      if (placed.level) centre.applyQuaternion(placed.level);
      if (flipped) centre.fromArray(flipPoint(centre.toArray()));
      current = { kind: 'splat', made, format: r.format, file, name: r.fileName, count: r.count, key, centre, radius: Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.5), level: placed.level, stand: placed.stand, ai: made?.mode === 'picture', up: !made ? '' : made.mode === 'picture' || made.upright ? 'keep' : 'yup' };
      use(splatStage);
      camera.near = current.radius / 500; camera.far = current.radius * 100; camera.fov = current.fov = placed.fov ?? FOV; camera.updateProjectionMatrix();
      nameOut.textContent = r.fileName; infoOut.textContent = `${r.count.toLocaleString('en-US')} points`;
      showOpen('splat');
      step.show(current);
      log('Open splat', 'Succeeded', `${r.fileName}, ${r.count.toLocaleString('en-US')} points`);
      tell(true, cameras.length ? `Opened ${r.fileName}. Your ${cameras.length} saved camera${cameras.length === 1 ? ' is' : 's are'} back.` : `Opened ${r.fileName}.`);
      return true;
    } catch (e) {
      if (mine !== loadRun) return false;
      canvasBox.dataset.state = 'failed';
      log('Open splat', 'Failed', `${file.name}: ${e?.message ?? e}`);
      tell(false, `Could not open that file: ${e?.message ?? e}`);
      return false;
    }
  }
  function close() {
    loadRun++;
    if (mesh) { splatStage.scene.remove(mesh); mesh.dispose?.(); mesh = null; }
    clearWorld();
    current = null; cameras = []; flipped = false; delete canvasBox.dataset.state;
    screen('start'); crumb();
  }

  // ---------- hand over to Scene Builder: the Captured panel takes the same file, exactly as if it were picked there ----------
  async function openInScene() {
    if (!current || busy) return;
    const { file, name } = current;
    toScene.disabled = true; tell(true, 'Opening in Scene Builder...');
    try {
      await frame.whenApp();
      const input = document.getElementById('captured-file'), panel = document.getElementById('captured-panel');
      if (!input || !panel) throw new Error('the Captured panel is not on this page');
      const dt = new DataTransfer(); dt.items.add(file);
      input.dataset.flip = String(flipped); input.dataset.up = current.up ?? '';   // what is seen here is what arrives there
      delete panel.dataset.state; delete panel.dataset.ok;
      frame.navigate('scene-builder');
      input.files = dt.files; input.dispatchEvent(new Event('change', { bubbles: true }));
      const t0 = performance.now();
      while (panel.dataset.state !== 'ready') {
        if (panel.dataset.state === 'failed' || panel.dataset.ok === 'false') throw new Error(document.getElementById('captured-status')?.textContent || 'the file was refused');
        if (performance.now() - t0 > 90000) throw new Error('it took too long');
        await new Promise((r) => setTimeout(r, 100));
      }
      log('Open in Scene Builder', 'Succeeded', name);
    } catch (e) {
      log('Open in Scene Builder', 'Failed', `${name}: ${e?.message ?? e}`);
      tell(false, `Scene Builder could not take the file: ${e?.message ?? e}`);
    } finally { toScene.disabled = false; }
  }

  // ---------- events ----------
  for (const [n, which] of [[photosTile, 'photos'], [imageTile, 'image'], [textTile, 'text']]) n.addEventListener('click', () => { screen(which); starts.focus(which); });
  for (const n of [openFile, another]) n.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => { const f = fileInput.files?.[0]; fileInput.value = ''; open(f); });
  canvasBox.addEventListener('dragover', (e) => e.preventDefault());
  canvasBox.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (f && !['photos', 'image', 'text'].includes(canvasBox.dataset.screen)) (/\.json$/i.test(f.name) ? openWorldFile : open)(f); });
  useScene.addEventListener('click', useSceneWorld);
  openWorldBtn.addEventListener('click', () => worldInput.click());
  worldInput.addEventListener('change', () => { const f = worldInput.files?.[0]; worldInput.value = ''; openWorldFile(f); });
  window.addEventListener('hashchange', takePrefill);
  howBtn.addEventListener('click', () => how.showModal());
  howClose.addEventListener('click', () => how.close());
  docsBtn.addEventListener('click', () => { location.hash = '#/developer/docs'; });
  full.addEventListener('click', async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await canvasBox.requestFullscreen(); } catch { tell(false, 'This browser did not allow full screen.'); }
  });
  setBtn.addEventListener('click', () => {
    placing = !placing; setBtn.setAttribute('aria-pressed', String(placing)); view.classList.toggle('vm-placing', placing);
    setBtn.textContent = placing ? 'Done setting cameras' : 'Set cameras';
    tell(true, placing ? 'Click the view: a camera is placed where you stand, turned to the spot you clicked.' : 'Camera setting is off.');
  });
  addHere.addEventListener('click', () => { if (!busy && current) place(camera.position.clone().addScaledVector(new THREE.Vector3(...directionOf(yaw, pitch)), current.radius).toArray()); });
  flipBtn.addEventListener('click', () => {
    if (!mesh || busy) return;
    flipped = !flipped; cameras = flipCameras(cameras);
    turnMesh(current.level);
    current.centre.fromArray(flipPoint(current.centre.toArray()));
    overview(); changed(); tell(true, flipped ? 'Turned upright. Cameras turned with it.' : 'Turned back.');
  });
  toScene.addEventListener('click', openInScene);
  closeBtn.addEventListener('click', close);
  allBtn.addEventListener('click', () => saveViews([...cameras]));

  // Keys count only while this page is showing and nothing is being typed.
  window.addEventListener('keydown', (e) => {
    if (!shown() || !current || view.hidden || root.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName)) return;
    const key = e.key.toLowerCase();
    if ('wasdqe'.includes(key) && key.length === 1) { keys.add(key); e.preventDefault(); e.stopPropagation(); }
  }, { capture: true });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()), { capture: true });
  window.addEventListener('blur', () => keys.clear());

  const pointers = new Map();
  let travelled = 0;
  view.addEventListener('contextmenu', (e) => e.preventDefault());
  view.addEventListener('pointerdown', (e) => {
    view.focus({ preventScroll: true });
    if (!pointers.size) travelled = 0; else travelled = 99;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    view.setPointerCapture(e.pointerId);
  });
  view.addEventListener('pointermove', (e) => {
    const was = pointers.get(e.pointerId);
    if (!was || busy) return;
    const dx = e.clientX - was[0], dy = e.clientY - was[1];
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    travelled += Math.hypot(dx, dy);
    if (travelled > 4) ({ yaw, pitch } = look({ yaw, pitch }, dx / pointers.size, dy / pointers.size));
  });
  const release = (e) => {
    const was = pointers.delete(e.pointerId);
    if (was && e.type === 'pointerup' && placing && !busy && current && e.button === 0 && !pointers.size && travelled <= 4) place(clickedSpot(e.clientX, e.clientY));
  };
  view.addEventListener('pointerup', release);
  view.addEventListener('pointercancel', release);
  // A trackpad's two-finger drag arrives as wheel events: small steps look around; a mouse wheel notch or a pinch moves forward or back.
  view.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (!current || busy) return;
    const notch = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 100);
    if (e.ctrlKey || notch) camera.position.addScaledVector(new THREE.Vector3(...directionOf(yaw, pitch)), -Math.sign(e.deltaY) * current.radius * 0.1);
    else ({ yaw, pitch } = look({ yaw, pitch }, e.deltaX, e.deltaY, 0.003));
  }, { passive: false });

  window.addEventListener('hashchange', () => keys.clear());
  screen('start'); crumb();
  takePrefill();
}
