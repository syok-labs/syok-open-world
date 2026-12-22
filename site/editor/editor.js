// Browser layer of the editor. The only file that touches three.js and the DOM.
// three.js comes from site/vendor/three through the import map in index.html (no CDN).
// The editor logic lives in ./src/ (copied from the repo's src/ by `npm run build:site`).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createEditorApp, templateChoices, DEFAULT_TEMPLATE } from './src/editor/app.mjs';
import { mountPanels } from './panels.js';
import { mountGuide } from './guide.js';
import { mountShootPanel } from './shoot-panel.js';
import { isPanelItem } from './src/editor/shoot-panel.mjs';
import { mountRecorder } from './recorder.js';
import { createFaces } from './faces.js';
import { headBoxCentre, addFacePersonOps } from './src/face.mjs';
import { createNl } from './src/nl.mjs';
import { createBridgeComplete } from './src/nl-bridge.mjs';
import { createVoice } from './src/voice.mjs';
import { createNlController } from './src/editor/ui-nl.mjs';
import { localStorageAdapter, memoryAdapter } from './src/storage.mjs';

const $ = (id) => document.getElementById(id);
const status = $('status');
const say = (r) => { status.textContent = r.message; status.dataset.ok = String(r.ok); };

let adapter, storageNote = '';
try { adapter = localStorageAdapter(window.localStorage); window.localStorage.getItem('syok-open-world:probe'); }
catch (e) { adapter = memoryAdapter(); storageNote = ' Saving to this browser is blocked here, so saves last only until you close the page.'; }

const app = createEditorApp({ adapter, template: DEFAULT_TEMPLATE });
mountGuide({ app, adapter, say }); // first-run tour + keyboard shortcuts; wraps app actions before any button is wired

// ---- controls ----
const picker = $('template');
for (const t of templateChoices()) picker.append(Object.assign(document.createElement('option'), { value: t.id, textContent: t.label }));
picker.value = app.template();
const ui = { undo: $('undo'), redo: $('redo'), save: $('save'), load: $('load'), exp: $('export'), del: $('delete'), move: [...document.querySelectorAll('[data-move]')], start: $('start-template') };
ui.start.addEventListener('click', () => say(app.newFromTemplate(picker.value)));
ui.undo.addEventListener('click', () => app.undo());
ui.redo.addEventListener('click', () => app.redo());
ui.del.addEventListener('click', () => say(app.removeSelected()));
for (const b of ui.move) b.addEventListener('click', () => { const [dx, dz] = b.dataset.move.split(',').map(Number); say(app.nudgeSelected(dx, dz)); });
ui.save.addEventListener('click', async () => say(await app.save()));
ui.load.addEventListener('click', async () => { const r = await app.load(); say(r); if (r.ok) picker.value = app.template(); });
// ---- human heads: the model loads only when a cast person with a face needs it ----
let faceNote = '';
const faces = createFaces({ onChange: (st) => {
  if (st === 'loading') faceNote = 'Loading the human head model (about 32 MB, once)...';
  else if (st === 'ready') faceNote = 'Head model ready.';
  else if (st === 'failed') faceNote = `The head model could not be loaded (${faces.error()}), so heads show as plain boxes.`;
  say({ ok: st !== 'failed', message: faceNote });
  if (st !== 'loading') rebuildHeads(); // never from inside a rebuild: 'loading' is reported while one is running
} });
let rebuildHeads = () => {}, focusOn = () => {}; // set once the 3D view exists
$('add-face').addEventListener('click', () => {
  try { const { id, ops } = addFacePersonOps(app.nlStore().getWorld()); app.nlStore().apply(ops); app.select('cast', id); focusOn(id); say({ ok: true, message: `Added ${id} with a face. Use "Say what to change" to change it, for example: give ${id} a happy face.` }); }
  catch (e) { say({ ok: false, message: `Could not add a person: ${e.message}` }); }
});
ui.exp.addEventListener('click', async () => {
  if (app.needsHeads()) await faces.ensure();
  const r = app.exportGlb({ headPieces: (f) => faces.pieces(f) }); say(r);
  if (!r.ok) return;
  const url = URL.createObjectURL(new Blob([r.bytes], { type: 'model/gltf-binary' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: r.filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});
function refreshButtons() {
  host.dataset.shapes = String(app.getScene().meshes.length);
  ui.undo.disabled = !app.canUndo(); ui.redo.disabled = !app.canRedo();
  const sel = app.selectedItem();
  ui.del.disabled = !sel; for (const b of ui.move) b.disabled = !sel;
  $('selection').textContent = sel ? `Selected: ${sel.id} (${sel.kind}) at ${sel.position.map((v) => Math.round(v * 10) / 10).join(', ')}` : 'Nothing selected. Click an object.';
}

// ---- words and voice (the model call goes only through window.SyokOpenWorldBridge) ----
const nlCtl = createNlController({
  nl: createNl({ store: app.nlStore(), complete: createBridgeComplete(window.SyokOpenWorldBridge) }),
  voice: createVoice({ root: window }),
});
const nlInput = $('nl-input'), nlBuild = $('nl-build'), nlMic = $('nl-mic'), nlStatus = $('nl-status');
nlMic.hidden = !nlCtl.voiceSupported;
nlCtl.subscribe((st) => {
  nlStatus.textContent = st.message; nlStatus.dataset.state = st.phase;
  const busy = st.phase === 'working'; nlBuild.disabled = busy; nlMic.disabled = busy; nlInput.disabled = busy;
  if (st.phase === 'done') nlInput.value = '';
});
$('nl-form').addEventListener('submit', (e) => { e.preventDefault(); nlCtl.submit(nlInput.value); });
nlMic.addEventListener('click', async () => {
  const r = await nlCtl.listen();
  if (r.ok) { nlInput.value = r.text; nlCtl.submit(r.text); }
});

// ---- viewport ----
$('editor').hidden = false; // show before measuring the viewport
const host = $('viewport');
let renderer = null;
try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch (e) { renderer = null; }
if (!renderer) {
  host.textContent = 'This browser cannot draw 3D (WebGL is off or missing). Templates, Save, Load and Export GLB still work.';
  host.classList.add('nogl');
  for (const id of ['starter-shoot', 'record']) { $(id).disabled = true; $(id).title = 'Needs 3D drawing (WebGL), which is off here.'; }
  app.subscribe(refreshButtons); refreshButtons();
} else {
  const W = () => host.clientWidth || 640, H = () => host.clientHeight || 400;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(W(), H(), false); // CSS sets the displayed size
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101018);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 2.2); scene.add(hemi); // colours and strength follow the Sky panel
  const dl = new THREE.DirectionalLight(0xffffff, 2); dl.position.set(30, 50, 40); scene.add(dl, dl.target);
  const camera = new THREE.PerspectiveCamera(50, W() / H(), 0.1, 2000);
  const controls = new OrbitControls(camera, renderer.domElement);

  const GEO = {
    box: new THREE.BoxGeometry(1, 1, 1),
    cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
    cone: new THREE.ConeGeometry(0.5, 1, 24),
    sphere: new THREE.SphereGeometry(0.5, 24, 16),
    plane: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  };
  const deg = Math.PI / 180;
  let group = new THREE.Group(); scene.add(group);

  function frame() {
    const box = new THREE.Box3().setFromObject(group);
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3()), r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 10);
    controls.target.copy(c);
    camera.position.set(c.x + r * 0.9, c.y + r * 0.7, c.z + r * 1.1);
    controls.update();
  }
  // A head is up to four meshes (skin, eyes, teeth, tongue) sharing one placement. Until the model is loaded it is a plain box.
  const headGeo = new Map(); // faceKey -> [{ name, geometry }]
  function addHead(m) {
    const ready = faces.state() === 'ready';
    if (!ready) {
      if (faces.state() === 'idle') faces.ensure();
      const box = new THREE.Mesh(GEO.box, new THREE.MeshStandardMaterial({ color: m.colour }));
      box.position.set(...headBoxCentre({ position: m.position, rotationY: m.rotation[1], scale: m.scale[0] }));
      box.rotation.set(0, m.rotation[1] * deg, 0); box.scale.set(...m.size);
      box.userData = { layer: m.layer, id: m.id }; group.add(box);
      return;
    }
    const key = JSON.stringify(m.face);
    let geos = headGeo.get(key);
    if (!geos) {
      geos = faces.pieces(m.face).map((p) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(p.positions, 3)); g.setAttribute('normal', new THREE.BufferAttribute(p.normals, 3)); g.setIndex(new THREE.BufferAttribute(p.indices, 1));
        g.computeBoundingSphere(); return { name: p.name, colour: p.colour, roughness: p.roughness, geometry: g };
      });
      headGeo.set(key, geos);
      while (headGeo.size > 16) { const k = headGeo.keys().next().value; headGeo.get(k).forEach((x) => x.geometry.dispose()); headGeo.delete(k); }
    }
    for (const p of geos) {
      const mesh = new THREE.Mesh(p.geometry, new THREE.MeshStandardMaterial({ color: p.name === 'skin' ? m.colour : p.colour, roughness: p.roughness, metalness: 0 }));
      mesh.position.set(...m.position); mesh.rotation.set(0, m.rotation[1] * deg, 0); mesh.scale.set(...m.scale);
      mesh.userData = { layer: m.layer, id: m.id }; group.add(mesh);
    }
  }
  function rebuild(ev = {}) {
    scene.remove(group);
    group.traverse((o) => o.material?.dispose());
    group = new THREE.Group();
    for (const m of app.getScene().meshes) {
      if (m.type === 'terrain') continue; // drawn by panels.js
      if (isPanelItem(m.layer, m)) continue; // cast, cameras and routes are drawn by shoot-panel.js
      const mat = new THREE.MeshStandardMaterial({ color: m.colour, side: m.type === 'plane' ? THREE.DoubleSide : THREE.FrontSide });
      const mesh = new THREE.Mesh(GEO[m.type] ?? GEO.box, mat);
      mesh.position.set(...m.position);
      mesh.rotation.set(m.rotation[0] * deg, m.rotation[1] * deg, m.rotation[2] * deg);
      mesh.scale.set(m.size[0] || 1, m.type === 'plane' ? 1 : m.size[1], m.size[2] || 1);
      mesh.userData = { layer: m.layer, id: m.id };
      group.add(mesh);
    }
    scene.add(group);
    if (ev.reframe) frame();
    refreshButtons();
  }
  app.subscribe(rebuild);
  rebuild({ reframe: true });
  rebuildHeads = () => rebuild();
  // Moves the camera to a metre or so in front of a cast person's head (the face looks toward +z).
  focusOn = (id) => {
    const m = app.getScene().meshes.find((x) => x.id === id && x.type === 'head'); if (!m) return;
    const c = headBoxCentre({ position: m.position, rotationY: m.rotation[1], scale: m.scale[0] });
    controls.target.set(...c); camera.position.set(c[0] + 0.45, c[1] + 0.12, c[2] + 1.15); controls.update();
  };

  // Click selects (a drag is an orbit, not a click).
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(group.children, false)[0];
    if (hit) app.select(hit.object.userData.layer, hit.object.userData.id); else app.clearSelection();
  });
  mountPanels({ app, scene, camera, controls, renderer, host, hemi, sun: dl, say });
  mountShootPanel({ app, scene, camera, controls, renderer, host, say });
  mountRecorder({ app, scene });
  const resize = () => { renderer.setSize(W(), H(), false); camera.aspect = W() / H(); camera.updateProjectionMatrix(); };
  window.addEventListener('resize', resize);
  (function loop() { controls.update(); renderer.render(scene, camera); requestAnimationFrame(loop); })();
}
say({ ok: true, message: 'Ready. Pick a template, click an object to move or delete it, then Save or Export GLB.' + storageNote });
