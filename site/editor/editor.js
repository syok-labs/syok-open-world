// Browser layer of the editor. The only file that touches three.js and the DOM.
// three.js comes from site/vendor/three through the import map in index.html (no CDN).
// The editor logic lives in ./src/ (copied from the repo's src/ by `npm run build:site`).
import { offTip } from './src/editor/shell.mjs';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createEditorApp, templateChoices, DEFAULT_TEMPLATE } from './src/editor/app.mjs';
import { mountPanels } from './panels.js';
import { mountSkyPhoto } from './sky-photo.js';
import { mountWeatherView } from './weather-view.js';
import { mountEffectsView } from './effects-view.js';
import { mountEffectsPanel } from './effects-panel.js';
import { mountDigPanel } from './dig-panel.js';
import { mountPicturePanel } from './picture-panel.js';
import { mountWordsAttach } from './words-attach.js';
import { withLinks } from './src/wordsinput.mjs';
import { guessMessages, addGuesses } from './src/briefguess.mjs';
import { mountAreaPanel } from './area-panel.js';
import { mountAerial } from './aerial.js';
import { mountStreetCamera } from './street-camera.js';
import { withStreetWalk } from './src/streetcamera.mjs';
import { mountPlacePanel } from './place-panel.js';
import { mountLookCheck } from './lookcheck-panel.js';
import { mountWorldCheck } from './worldcheck-panel.js';
import { mountBriefOffer } from './brief-offer.js';
import { flyTo } from './src/streetsearch.mjs';
import { mountLibraryPanel } from './library-panel.js';
import { mountVersionsPanel } from './versions-panel.js';
import { mountGuide } from './guide.js';
import { mountTour } from './tour.js';
import { mountFrontDoor } from './front-door.js';
import { mountShootPanel } from './shoot-panel.js';
import { mountFilmPanel } from './film-panel.js';
import { mountOverlayPanel } from './overlay-panel.js';
import { mountSoundPanel } from './sound-panel.js';
import { mountInteriorsPanel } from './interiors-panel.js';
import { mountBiblePanel } from './bible-panel.js';
import { mountCapturedPanel } from './captured-panel.js';
import { mountEditExport } from './edit-export.js';
import { mountSettingsPanel } from './settings-panel.js';
import { mountAgentPanel } from './agent-panel.js';
import { createWorldDraw } from './src/worlddraw.mjs';
import { frontKitFor } from './front-kit.js';
import { mountSway } from './sway-view.js';
import { createFinish, registerPass } from './finish.js';
import { mountPhotoPicture } from './photo-picture.js';
import { finishOf, envFor, createFrameWatch } from './src/finish.mjs';
import { createProgramKeeper } from './src/programkeep.mjs';
import { registerRich, resetRich } from './src/richdraw.mjs';
import { registerSurface, resetSurfaces } from './src/surfaces.mjs';
import { mountRecorder } from './recorder.js';
import { createFaces } from './faces.js';
import { ensureMovements, onMovements } from './movements.js';
import { mountAssetMaterials } from './assets-material.js';
import { picturesSettled, onPictures } from './src/assetsurfaces.mjs';
import { createNl } from './src/nl.mjs';
import { createBridgeComplete } from './src/nl-bridge.mjs';
import { createVoice } from './src/voice.mjs';
import { createNlController } from './src/editor/ui-nl.mjs';
import { reportWords, trackStore, changeNote, aiInput } from './ai-changes.js';
import { mountClarify } from './clarify-panel.js';
import { mountTalk } from './talk-panel.js';
import { createToolOpener } from './toolopen.js';
import { withPicker, pickTool } from './src/toolpick.mjs';
import { withThings } from './assets-things.js';
import { withCommunity } from './community-things.js';
import { publicTools } from './src/toolbook.mjs';
import { localStorageAdapter, memoryAdapter } from './src/storage.mjs';
import { heightRange } from './src/terrain.mjs';
import { saveWorld } from './src/world.mjs';
import { readWorldText, worldFileName, MAX_WORLD_CHARS } from './src/viewmaker.mjs';
import { startTemplate } from './src/workspace.mjs';
import { mountSharePanel } from './share-panel.js';
import { mountShell } from './shell.js';
import { mountAssetsPanel } from './assets-panel.js';
import { bindSketchfab } from './sketchfab-service.js';
import { mountFrame } from './frame.js';
import { mountStatus } from './status-sheet.js';
import { mountViewTools } from './viewtools.js';
import { createWalking } from './walking.js';
// seam P1 begin
import { mountActionsPanel } from './actions-panel.js';
// seam P1 end

// seam P2 begin
import { mountDirectorPanel } from './director-panel.js';
import { mountPhysics } from './physics-panel.js';
import { mountPlay } from './play-panel.js';
// seam P2 end

// seam P3 begin
import { mountMulticamPanel } from './multicam-panel.js';
// seam P3 end

// seam P4 begin
import { mountCamrigPanel } from './camrig-panel.js';
// seam P4 end

// seam P5 begin
import { mountGlbimportPanel, withModels } from './glbimport-panel.js';
// seam P5 end

import { mountStoragePanel, mountStorageLinks } from './storage-panel.js';
import { bundleOf, openBundle, missingWords, download } from './bundle-actions.js';
import { needsBundle, isZip, sizeWords, MAX_BUNDLE_BYTES } from './src/worldbundle.mjs';
// seam P9b begin
import { mountLivePanel } from './live-panel.js';
import { mountPhonecamPanel } from './phonecam-panel.js';
// seam P9b end

const $ = (id) => document.getElementById(id);
const status = $('status');
const say = (r) => { status.textContent = r.message; status.dataset.ok = String(r.ok); };

let adapter, storageNote = '';
try { adapter = localStorageAdapter(window.localStorage); window.localStorage.getItem('syok-open-world:probe'); }
catch (e) { adapter = { ...memoryAdapter(), lasting: false }; storageNote = ' Saving to this browser is blocked here, so saves last only until you close the page.'; }

/* Settings > General can name the template this page starts from; an unknown or unreadable value means the usual one. */
let chosen = null;
try { chosen = adapter.get('settings:template'); } catch (e) { chosen = null; }
const app = createEditorApp({ adapter, template: startTemplate(chosen, templateChoices().map((t) => t.id), DEFAULT_TEMPLATE) });
mountGuide({ app, adapter, say }); // first-run tour + keyboard shortcuts; wraps app actions before any button is wired
const appFrame = mountFrame({ adapter, bridge: window.SyokOpenWorldBridge ?? null }); // sidebar, top bar, routes and menus
appFrame.setApp(app);
const systemStatus = mountStatus({ app }); // account menu > System status
mountFrontDoor({ adapter }); // first-view entry screen: three ways in, the facts, the privacy list; closed once, remembered, never over the editor
mountTour({ adapter, say }); // spotlight tour of the page: offered in the first-run box, re-opened from the Help button

// ---- controls ----
const walking = createWalking({ app, say }); // walking routes: people and animals go round things; nothing loads until first needed
app.setWalking(walking);
const picker = $('template');
for (const t of templateChoices()) picker.append(Object.assign(document.createElement('option'), { value: t.id, textContent: t.label }));
picker.value = app.template();
const ui = { undo: $('undo'), redo: $('redo'), save: $('save'), load: $('load'), exp: $('export'), expLevel: $('export-level'), expGodot: $('export-godot'), expLod: $('export-lod'), del: $('delete'), move: [...document.querySelectorAll('[data-move]')], start: $('start-template') };
ui.start.addEventListener('click', () => say(app.newFromTemplate(picker.value)));
ui.undo.addEventListener('click', () => app.undo());
ui.redo.addEventListener('click', () => app.redo());
ui.del.addEventListener('click', () => say(app.removeSelected()));
for (const b of ui.move) b.addEventListener('click', () => { const [dx, dz] = b.dataset.move.split(',').map(Number); say(app.nudgeSelected(dx, dz)); });
const storage = mountStoragePanel({ app, say }); // "My Syok storage" in the Share menu; nothing is sent before a press or the person's tick
ui.save.addEventListener('click', async () => { const r = await app.save(); say(r); await storage.afterSave(r); });
ui.load.addEventListener('click', async () => { const r = await app.load(); say(r); if (r.ok) picker.value = app.template(); });
// ---- a world as a file on this computer: open one, or download the one on screen. The file is the world text itself (the format Save writes). ----
// It is read in this page only and sent nowhere. A file that is not a world changes nothing; Undo does not bring the old world back, as with a template.
const fileInput = $('open-file-input');
$('open-file').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
  const f = fileInput.files?.[0]; fileInput.value = '';
  if (!f) return;
  // a world file with everything in it (.world.zip), told by its first bytes
  if (isZip(new Uint8Array(await f.slice(0, 4).arrayBuffer()))) {
    const got = f.size > MAX_BUNDLE_BYTES ? { ok: false, message: 'That file is too big to be a world, so nothing was opened.' } : await openBundle(app, new Uint8Array(await f.arrayBuffer()));
    say(got.ok ? { ok: true, message: `${got.message} It is not saved in this browser until you press Save world.` } : got);
    appFrame.api.log({ task: 'Open a world file', status: got.ok ? 'Succeeded' : 'Failed', detail: got.ok ? f.name : `${f.name}: ${got.message}` });
    return;
  }
  let text = null;
  try { if (f.size <= MAX_WORLD_CHARS) text = await f.text(); } catch (e) { text = null; }
  const r = readWorldText(text);
  const done = r.ok ? app.openWorld(r.world) : { ok: false, message: f.size > MAX_WORLD_CHARS ? 'That file is too big to be a world, so nothing was opened.' : r.message };
  say(done.ok ? { ok: true, message: `${done.message} It is not saved in this browser until you press Save world.` } : done);
  appFrame.api.log({ task: 'Open a world file', status: done.ok ? 'Succeeded' : 'Failed', detail: done.ok ? f.name : `${f.name}: ${done.message}` });
});
// A world with imported models or a captured scan downloads as one .world.zip that carries them; any other world is the plain text file.
$('save-file').addEventListener('click', async () => {
  const world = app.nlStore().getWorld();
  if (needsBundle(world)) {
    try {
      const r = await bundleOf(world, 'download'), name = `${worldFileName(app.worldName())}.world.zip`;
      download(r.bytes, name);
      say({ ok: true, message: `Downloaded ${name} (${sizeWords(r.bytes.length)})${r.words ? ` with ${r.words}` : ''}. Open it again with "Open a world file".${missingWords(r.missing)}${r.note}` });
      appFrame.api.log({ task: 'Download world file', status: 'Succeeded', detail: name });
    } catch (e) { say({ ok: false, message: `Could not make the file: ${e.message}` }); }
    return;
  }
  let text;
  try { text = saveWorld(app.nlStore().getWorld()); } catch (e) { say({ ok: false, message: `Could not make the file: ${e.message}` }); return; }
  const name = `${worldFileName(app.worldName())}.world.json`;
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  say({ ok: true, message: `Downloaded ${name}. Open it again with "Open a world file".` });
  appFrame.api.log({ task: 'Download world file', status: 'Succeeded', detail: name });
});
// ---- human heads: the model loads only when a cast person with a face needs it ----
const faces = createFaces();
faces.on((st) => {
  const message = st === 'loading' ? 'Loading the human head model (about 32 MB, once)...' : st === 'ready' ? 'Head model ready.' : `The head model could not be loaded (${faces.error()}), so heads show as plain boxes.`;
  say({ ok: st !== 'failed', message });
});
const SIMPLIFIER = '../vendor/meshoptimizer/meshopt_simplifier.js';   // loaded only when far copies are asked for
const downloadGlb = async (godot, farCopies = false) => {
  if (app.needsHeads()) await faces.ensure();
  let lod = null;
  if (farCopies) {
    try { const { MeshoptSimplifier } = await import(SIMPLIFIER); await MeshoptSimplifier.ready; lod = MeshoptSimplifier.simplify; }
    catch (e) { say({ ok: false, message: `The part that makes lighter copies could not be loaded (${e.message}). Nothing was downloaded.` }); return; }
  }
  const r = await withModels(app, app.exportGlb({ headPieces: (f) => faces.pieces(f), godot, lod })); say(r); // withModels: imported models go in with their textures
  appFrame.api.log({ task: godot ? 'Export for Godot' : farCopies ? 'Export with far copies' : 'Export GLB', status: r.ok ? 'Succeeded' : 'Failed', detail: r.message });
  if (!r.ok) return;
  const url = URL.createObjectURL(new Blob([r.bytes], { type: 'model/gltf-binary' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: r.filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};
ui.exp.addEventListener('click', () => downloadGlb(false));
ui.expGodot.addEventListener('click', () => downloadGlb(true));
ui.expLod.addEventListener('click', () => downloadGlb(false, true));
ui.expLevel.addEventListener('click', () => {
  const r = app.exportLevel(); say(r);
  appFrame.api.log({ task: 'Export level', status: r.ok ? 'Succeeded' : 'Failed', detail: r.message });
  if (!r.ok) return;
  const url = URL.createObjectURL(new Blob([r.text], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: r.filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});
function refreshButtons() {
  host.dataset.shapes = String(app.getScene().meshes.length);
  offTip(ui.undo, !app.canUndo(), 'Nothing to take back yet; change something first.'); offTip(ui.redo, !app.canRedo(), 'Nothing to put back yet; use Undo first.');
  const sel = app.selectedItem();
  offTip(ui.del, !sel, 'Click an item first, then remove it here.'); for (const b of ui.move) offTip(b, !sel, 'Click an item first, then move it here.');
  $('selection').textContent = sel ? `Selected: ${sel.id} (${sel.kind}) at ${sel.position.map((v) => Math.round(v * 10) / 10).join(', ')}` : 'Nothing selected. Click an object.';
}

mountVersionsPanel({ app, say }); // named snapshots of the world, kept on this device
mountLibraryPanel({ app, say, adapter }); // takes, clips, references and sounds with stars, kept in this browser
mountInteriorsPanel({ app, say });
mountPlacePanel({ app }); // About this place: what the world's record says about its map data
mountAreaPanel({ app, say }); // loads real buildings, roads and terrain on a button press; nothing is requested before that
mountAerial({ app }); // the Dutch aerial photo on the ground: a tick box in the Area panel, for places in the Netherlands only
const streetCam = mountStreetCamera({ app, say }); // "Walk the camera down a street", in the Find a street box
// My brief, "Suggest lines from my words": one request through the person's own Syok account, only on a press
app.suggestBrief = async (words, brief) => { const reply = await createBridgeComplete(window.SyokOpenWorldBridge, { maxTokens: 600 })(guessMessages(words)); return addGuesses(brief(), reply); };
mountPicturePanel({ app }); // "Start from a picture": nothing is sent before its button is pressed
app.lookCheck = mountLookCheck({ app, say }); // "Look check": lists what looks fake; nothing changes until a press
let goTo = null;   // set below, once the tool opener exists
app.worldCheck = mountWorldCheck({ app, go: (fix) => goTo?.(fix) }); // "Check my world": what is ready and what is not

// ---- words and voice (the model call goes only through window.SyokOpenWorldBridge) ----
const physics = mountPhysics({ app, say });   // falling and colliding: subscribes before the view, so it knows of a change first
app.physics = physics;
const wordsStore = trackStore(physics.storeForWords(app.nlStore())); // remembers the world before and after, so the line says what really changed
const wordsCtl = physics.wordsController(reportWords(createNlController({
  nl: createNl({ store: wordsStore, complete: createBridgeComplete(window.SyokOpenWorldBridge, { stop: () => aiInput.signal() }) }),
  voice: createVoice({ root: window }),
}), { app, store: wordsStore }));
// seam P2 begin
const directorCtl = mountDirectorPanel({ app, say, nlCtl: wordsCtl, walking });
// seam P2 end
// a sentence that clearly asks for another tool opens it (./src/toolpick.mjs); every other sentence goes on as before
let photo = null;   // Photo picture (Export menu): needs the 3D view, so it is made with it
const opener = createToolOpener({ frame: appFrame.api, special: { 'system-status': () => systemStatus.open(), 'view-replay': () => openReplay(), 'photo-picture': () => openPhoto() } });
function openPhoto() {
  if (!photo) { say({ ok: false, message: 'Photo picture needs the 3D view, which cannot start in this browser.' }); return; }
  if (document.documentElement.dataset.route !== 'scene-builder') appFrame.api.navigate('scene-builder');
  setTimeout(() => photo.open(), 100);   // after the page is showing, so the view has its size
}
// View replay lives in the Layout Builder's scene menu: go there, wait for the plan to be drawn, and press it
function openReplay(tries = 60) {
  if (document.documentElement.dataset.route !== 'layout-builder') appFrame.api.navigate('layout-builder');
  const button = document.getElementById('lb-canvas')?.dataset.ready === 'true' ? document.getElementById('lb-m-replay') : null;   // made by that page, not in index.html
  if (button) button.click(); else if (tries > 0) setTimeout(() => openReplay(tries - 1), 100);
}
// Sway's slider sits in the Inspector, which starts closed: open it first, so the opener has something to show
const openTool = (tool, sentence) => { if (tool.id === 'sway' && $('toggle-inspector').getAttribute('aria-pressed') !== 'true') $('toggle-inspector').click(); const opened = opener.open(tool, sentence);
  // Check my world runs at once, and its summary line joins the line that names the tool
  return tool.id === 'world-check' && app.worldCheck ? Promise.resolve(opened).then(() => app.worldCheck.run()).then((r) => r?.summary) : opened; };
// "Fix this" in Check my world: the page or panel where the thing is changed; a shot is also picked in the Film panel
goTo = ({ route, panel, shot }) => {
  opener.go({ where: route ? { route } : { route: 'scene-builder', control: shot && $(`film-select-${shot}`) ? `film-select-${shot}` : panel } });
  if (shot) $(`film-select-${shot}`)?.click();
};
// outermost: a sentence with a web link is explained and goes nowhere (./src/wordsinput.mjs)
// "add a wooden boat": a shared work of the Syok Community (./community-things.js), asked before Poly Haven and the words box
const communityCtl = withCommunity(withThings(directorCtl, { app }), { app, taken: (s) => directorCtl.handles(s) || !!pickTool(s, { route: appFrame.api.current().route }) });
const nlCtl = withLinks(withStreetWalk(withPicker(communityCtl, { route: () => appFrame.api.current().route, open: openTool }), { walk: streetCam.walk }));
mountWordsAttach(); // Attach: a picture or a document goes to the tool that takes it
const nlInput = $('nl-input'), nlBuild = $('nl-build'), nlMic = $('nl-mic'), nlStatus = $('nl-status');
nlMic.hidden = !nlCtl.voiceSupported;
nlCtl.subscribe((st) => {
  nlStatus.textContent = st.message; nlStatus.dataset.state = st.phase;
  changeNote(nlStatus, st.change);
  const busy = st.phase === 'working'; nlBuild.disabled = busy; nlMic.disabled = busy; nlInput.disabled = busy;
  if (st.phase === 'done' || st.opened) nlInput.value = '';
});
const clarifier = mountClarify({ root: $('nl-clarify'), nlCtl, input: nlInput }); // one short question when the words are too vague; Skip sends them as typed
mountTalk({ app, nlCtl, clarifier, input: nlInput, mic: nlMic }); // hands-free: listen, build the same way, answer aloud, listen again
mountBriefOffer({ app, say }); // offers the first description as the brief; listens before the words box empties itself
$('nl-form').addEventListener('submit', (e) => { e.preventDefault(); clarifier.go(nlInput.value); });
nlMic.addEventListener('click', async () => {
  const r = await nlCtl.listen();
  if (r.ok) { nlInput.value = r.text; clarifier.go(r.text); }
});

// ---- viewport ----
$('editor').hidden = false; // show before measuring the viewport
mountShell({ app, menus: appFrame.menus }); // the tools around the 3D view: rail, steps, panel column; the panels themselves are untouched
bindSketchfab(app); // the Sketchfab sign-in is kept through the page's own storage helper
mountAssetsPanel(); // "Free assets": nothing is asked of Poly Haven before the shelf is opened
const views = mountViewTools({ app, say }); // view menu, Outline, Inspector and the Export menu
const host = $('viewport');
let renderer = null;
try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch (e) { renderer = null; }
if (!renderer) {
  host.textContent = 'This browser cannot draw 3D (WebGL is off or missing). Templates, Save, Load and Export still work.';
  host.classList.add('nogl');
  for (const id of ['starter-shoot', 'record']) { $(id).disabled = true; $(id).title = 'Needs 3D drawing (WebGL), which is off here.'; }
  app.subscribe(refreshButtons); refreshButtons();
  views?.noView();
  mountSettingsPanel({ say }); // DOM only: a saved connection-off switch must still be enforced when the 3D view cannot start
} else {
  const W = () => host.clientWidth || 640, H = () => host.clientHeight || 400;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(W(), H(), false); // CSS sets the displayed size
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x101018);
  const draw = createWorldDraw(THREE); // the same drawing code View Maker uses
  const { hemi, sun: dl } = draw.makeLights();
  scene.add(hemi, dl, dl.target);
  const camera = new THREE.PerspectiveCamera(50, W() / H(), 0.1, 2000);
  const controls = new OrbitControls(camera, renderer.domElement);
  app.viewCentre = () => ({ x: controls.target.x, z: controls.target.z }); // Templates adds a character or animal where the camera looks

  let group = new THREE.Group(); scene.add(group);

  // ---- the Look: how the world is drawn (./finish.js) ----
  const pipe = createFinish(THREE, renderer);
  let look = finishOf(), sky = null, recordingLevel = null, moving = false, testRecordLevel = null;
  const finishNow = () => ({ style: look.style, wear: look.wear, level: recordingLevel ?? pipe.level() });
  const stillMotion = () => document.documentElement.dataset.reduceMotion === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  let ticking = null; // what moves by itself, listed once after each redraw (not by walking the scene on every frame)
  let built = 0;      // how many times the scene's objects were put together again (the frame loop does not judge the computer by that work)
  const tickLook = (time) => draw.tick((ticking ||= draw.tickers(scene)), time, envFor(scene.userData.skyPhoto ? scene.userData.sky : sky, finishNow().level));

  // How far the view can see follows how far away it is looking: up to 500 metres nothing changes (0.1 to 2000 metres, as always). From further
  // away, such as the whole of a loaded mountain, the far limit moves out so the land is not cut off, and the near limit moves out with it so
  // distant ground and the roads lying on it are still told apart.
  const fitDepth = () => {
    const d = camera.position.distanceTo(controls.target), far = Math.max(2000, d * 4), near = far > 2000 ? Math.min(20, Math.max(0.1, d / 400)) : 0.1;
    if (far === camera.far && near === camera.near) return;
    camera.far = far; camera.near = near; camera.updateProjectionMatrix();
    host.dataset.viewDepth = `${Math.round(near * 100) / 100},${Math.round(far)}`;   // lets a test read how far the view sees
  };
  controls.addEventListener('change', fitDepth);
  function frame() {
    const box = new THREE.Box3().setFromObject(group);
    // The ground is drawn outside the group. Ground with more than 100 metres between its lowest and highest point (a mountain from map data)
    // is part of what the view must show; lower ground is left out, so every world made before frames exactly as it did.
    const t = app.terrain?.(), range = t ? heightRange(t) : null;
    if (range && range.max - range.min > 100) {
      const o = t.position ?? [0, 0, 0], e = (t.size - 1) * t.cell;
      box.union(new THREE.Box3(new THREE.Vector3(o[0], o[1] + range.min, o[2]), new THREE.Vector3(o[0] + e, o[1] + range.max, o[2] + e)));
    }
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3()), r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 10);
    controls.target.copy(c);
    camera.position.set(c.x + r * 0.9, c.y + r * 0.7, c.z + r * 1.1);
    controls.update(); fitDepth();
  }
  // "Find a street" (area-panel.js) asks for a view of one point: the camera keeps its angle and moves there, in a short glide.
  let glide = 0;
  document.addEventListener('syok:fly-to', (ev) => {
    const d = ev.detail;
    if (!d || ![d.x, d.y, d.z].every(Number.isFinite)) return;
    const to = flyTo(camera.position, controls.target, d);
    const from = { p: camera.position.clone(), t: controls.target.clone() }, t0 = performance.now(), len = document.documentElement.dataset.reduceMotion === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 600;
    const id = ++glide;
    (function step(now) {
      if (id !== glide) return;
      const k = len === 0 ? 1 : Math.min(1, (now - t0) / len), e = k * k * (3 - 2 * k);
      camera.position.set(from.p.x + (to.position.x - from.p.x) * e, from.p.y + (to.position.y - from.p.y) * e, from.p.z + (to.position.z - from.p.z) * e);
      controls.target.set(from.t.x + (to.target.x - from.t.x) * e, from.t.y + (to.target.y - from.t.y) * e, from.t.z + (to.target.z - from.t.z) * e);
      controls.update(); invalidate();
      if (k < 1) requestAnimationFrame(step); else host.dataset.flownTo = [to.target.x, to.target.y, to.target.z].map((n) => Math.round(n * 100) / 100).join(',');
    })(t0);
  });
  // The view is drawn only when something changed: the camera, the world, a control, the window, or an animation that says so.
  // A slow heartbeat redraws twice a second in case something changed the scene without telling anyone.
  let stale = 2;
  const invalidate = () => { stale = 2; };
  // Materials that have left the scene are handed to the keeper (src/programkeep.mjs). It lets them go after the new scene has been drawn, and
  // keeps one material for each shader program that would otherwise be thrown away and built again: letting them go at once froze the view for
  // about a second after every edit on a small graphics chip, and again at every change between day and night.
  // A tree's material has a shadow material of its own (it bends the shadow with the wind) that is let go with it, so that one's programs count
  // as the tree material's: without this the shadow programs were still thrown away and built again at dusk and dawn.
  const shadowOf = new WeakMap();
  const programsIn = (m) => [...(renderer.properties.get(m).programs?.values() ?? [])];
  const keeper = createProgramKeeper({ programsOf: (m) => (shadowOf.has(m) ? [...programsIn(m), ...programsIn(shadowOf.get(m))] : programsIn(m)) });
  const materialsOf = (root, into = new Set()) => {
    root.traverse((o) => { for (const m of [].concat(o.material ?? [])) { into.add(m); if (o.customDepthMaterial) shadowOf.set(m, o.customDepthMaterial); } });
    return into;
  };
  function redraw() { rebuild(); scene.userData.redrawTerrain?.(); invalidate(); }
  function rebuild(ev = {}) {
    scene.remove(group);
    keeper.retire(materialsOf(group));
    group = new THREE.Group();
    const desc = app.getScene();
    look = finishOf(app.nlStore().getWorld()); sky = desc.sky;
    pipe.setFinish({ style: look.style });
    draw.itemsInto(group, desc.meshes, { finish: finishNow(), fronts: desc.fronts, kit: frontKitFor({ fronts: desc.fronts, level: finishNow().level, redraw }) });
    scene.add(group);
    if (keeper.waiting() > 1500) keeper.settle(materialsOf(scene)); // many changes with no frame drawn between them (another page is showing)
    ticking = null; built++;
    if (ev.reframe) frame();
    refreshButtons();
  }
  app.subscribe(rebuild);
  rebuild({ reframe: true });
  mountAssetMaterials({ app, say, lookLevel: () => finishNow().level }); // the free-asset shelf's materials
  // a small JPEG of the view as it is now, for "Ask the AI to look" (lookcheck-panel.js). Made only when asked; nothing is sent here.
  app.viewPicture = () => {
    pipe.render(scene, camera, { time: 0 }); // drawn and read in the same turn, so the picture is not yet cleared
    const from = renderer.domElement, k = Math.min(1, 1024 / Math.max(from.width, from.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(from.width * k)); c.height = Math.max(1, Math.round(from.height * k));
    c.getContext('2d').drawImage(from, 0, 0, c.width, c.height);
    invalidate();
    return c.toDataURL('image/jpeg', 0.85);
  };
  onPictures(() => invalidate()); // a material's pictures have arrived: draw now, not at the next idle redraw (up to half a second later)

  // what the panels and the recorder use (they import only three and src copies)
  scene.userData.finish = {
    now: finishNow,
    tick: tickLook,
    changed() { ticking = null; built++; }, // something outside rebuild() replaced objects (the ground)
    // materials that something outside rebuild() took out of the scene (the ground's): let go by the keeper, not at once
    retire(materials) { keeper.retire(materials); invalidate(); },
    // a pipeline for another renderer of this scene, at the level the scene is drawn at now
    pipeFor(other, options) { const p = createFinish(THREE, other, options); p.setFinish({ style: look.style, level: finishNow().level }); return p; },
    // the level for one recording, kept until the returned function is called; the scene is drawn again only when it differs from the view's
    beginRecording() {
      const level = testRecordLevel ?? pipe.recordLevel(), differs = level !== finishNow().level;
      recordingLevel = level;
      if (differs) redraw();
      return () => { recordingLevel = null; if (differs) redraw(); };
    },
  };
  // Photo picture (./photo-picture.js): one drawing of the view with the Look, read while the sky, ground and lamps are in it. At level
  // 'plain' the world is put together at 'good' for that drawing and put back; a selected item is not painted as selected in it.
  async function grabForPhoto(fn) {
    await picturesSettled();
    if (app.needsHeads()) await faces.ensure();
    if (scene.userData.recording) throw new Error('a recording is running');
    const chosen = app.selectedItem(), plain = finishNow().level === 'plain';
    if (chosen) app.clearSelection();
    try {
      if (plain) { recordingLevel = 'good'; redraw(); }
      const time = stillMotion() ? 0 : performance.now() / 1000;
      tickLook(time);
      return pipe.grab(scene, camera, fn, { time });
    } finally {
      if (plain) { recordingLevel = null; redraw(); }
      if (chosen) app.select(chosen.layer, chosen.id);
      invalidate();
    }
  }
  photo = mountPhotoPicture({
    app, adapter, say, log: (entry) => appFrame.api.log(entry), world: () => app.nlStore().getWorld(),
    view: () => ({ width: renderer.domElement.width, aspect: camera.aspect }),
    grab: grabForPhoto, pause: (on) => { scene.userData.photographing = on; invalidate(); },
  });
  // for test/e2e/finish.mjs only: lets the test register a stand-in drawer and surface in this page
  if (new URLSearchParams(location.search).get('finish-test') === '1') {
    window.SyokOpenWorldFinishTest = {
      registerRich, registerSurface, registerPass, redraw,
      clear() { resetRich(); resetSurfaces(); }, // takes away every detailed shape and special surface, so the test says exactly what is plugged in
      recordAt(level) { testRecordLevel = level; }, // a test machine would otherwise record at 'plain'
      objects: () => group.children,
      // puts the camera at `from`, looking at `to` (test/e2e/maprich.mjs takes its pictures with this)
      look(from, to) { camera.position.set(...from); controls.target.set(...to); controls.update(); invalidate(); },
      // Draws the view n times, one right after the other, and waits for the graphics chip each time. Returns the milliseconds of each picture.
      // It does not wait for the screen, so it also measures in a window that is hidden. size: [width, height] in real pixels, put back afterwards.
      time(n = 10, size = null) {
        const gl = renderer.getContext(), one = new Uint8Array(4), ratio = renderer.getPixelRatio(), was = renderer.getSize(new THREE.Vector2()), out = [];
        if (size) { renderer.setPixelRatio(1); renderer.setSize(size[0], size[1], false); camera.aspect = size[0] / size[1]; camera.updateProjectionMatrix(); }
        for (let i = 0; i < n; i++) {
          const t0 = performance.now();
          pipe.render(scene, camera, { time: i / 30 });
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one);
          out.push(performance.now() - t0);
        }
        const { calls, triangles } = renderer.info.render;
        if (size) { renderer.setPixelRatio(ratio); renderer.setSize(was.x, was.y, false); camera.aspect = was.x / was.y; camera.updateProjectionMatrix(); }
        invalidate();
        return { ms: out, calls, triangles };
      },
      programs: () => renderer.info.programs.map((p) => { const k = String(p.cacheKey).split(","); return `${k[0]}:${k.at(-1).slice(0, 40)}#${p.id}`; }), // the shader programs alive now (test/e2e/programs.mjs names the ones built again)
      // where an object's middle is on the page, in CSS pixels
      screenOf(object) {
        const v = new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3()).project(camera), r = renderer.domElement.getBoundingClientRect();
        return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height];
      },
    };
  }

  // Click selects (a drag is an orbit, not a click).
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (views?.onGizmo() || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(group.children, false)[0];
    // seam P5 begin
    const model = glbimport.pick(ray);
    if (model && (!hit || model.distance < hit.distance)) { app.select('build', model.id); return; }
    // seam P5 end
    if (hit) app.select(hit.object.userData.layer, hit.object.userData.id); else app.clearSelection();
  });
  mountPanels({ app, scene, camera, controls, renderer, host, hemi, sun: dl, say });
  const weatherView = mountWeatherView({ app, scene, invalidate, say });
  scene.userData.walking = walking; // moving crowds walk person by person
  app.viewFrom = () => camera.position.toArray(); // a push comes from the side the person looks from
  // sway: flags and tree tops follow the wind, and imported models' loose pieces swing, at the same moment as everything else
  const swayView = mountSway({ app, scene, say });
  scene.userData.poseMotion = (time) => { physics.pose(group, time); swayView.poseItems(group, time); scene.userData.poseModels?.(time); };
  scene.userData.prepareMotion = () => physics.ensure();
  scene.userData.playMotion = (time) => { swayView.poseItems(group, time); scene.userData.poseModels?.(time); }; // Play moves the loose things itself
  mountShootPanel({ app, scene, camera, controls, renderer, host, say, faces });
  streetCam.useView({ scene, camera, controls, host, invalidate }); // so its Preview can look through the new camera
  // effects: fire, smoke, water and the rest, in the view and in the recording, and the box that places them
  const effectsView = mountEffectsView({ app, scene, invalidate, say });
  mountEffectsPanel({ app, scene, say, player: effectsView.player, renderer, clock: effectsView.clock });
  // rock blocks: caves, tunnels and overhangs, carved by hand on the view or by a ready shape
  mountDigPanel({ app, THREE, scene, camera, renderer, host, say, invalidate, group: () => group });
  scene.userData.beforeRecord = async () => {
    await walking.crowdsReady(app.nlStore().getWorld(), scene.userData.refreshCast); // a moving crowd must be walking person by person first
    await physics.ensure(); physics.pose(group, 0); // loose things have their baked motion and stand where the shot starts
    await picturesSettled(); // free materials must not change in the middle of a clip
    if (app.needsHeads()) await faces.ensure(); // heads must be real before frames are drawn
    await ensureMovements(app.nlStore().getWorld()); // and people move as they do in the view
    await scene.userData.peopleReady?.(); // and those drawn as the user's own 3D models are loaded
  };
  mountFilmPanel({ app, say });
  mountOverlayPanel({ app });
  mountSoundPanel({ app, say });
  mountBiblePanel({ app, say });
  mountCapturedPanel({ app, scene, camera, controls, renderer, host, say });
  mountEditExport({ app, say });
  app.toolBook = publicTools();
  mountSettingsPanel({ say });
  mountAgentPanel({ app, say });
  mountRecorder({ app, scene });
  mountSkyPhoto({ app, scene, draw, sun: dl, hemi, controls, invalidate, say }); // after the Sky panel and the views that wrap the drawing
  // seam P1 begin
  mountActionsPanel({ app, say });
  // seam P1 end

  // seam P3 begin
  const multicam = mountMulticamPanel({ app, scene, camera, renderer, host, say, invalidate });
  // seam P3 end

  // seam P4 begin
  mountCamrigPanel({ app, say });
  // seam P4 end

  // seam P5 begin
  const glbimport = mountGlbimportPanel({ app, scene, camera, renderer, host, say, invalidate });
  // seam P5 end
  // seam P9b begin
  mountPhonecamPanel({ app, scene, camera, controls, say, invalidate });
  mountLivePanel({ app, say, camera, renderer, host });
  // seam P9b end
  views?.attach({ scene, camera, controls, renderer, invalidate, groups: () => group });
  mountPlay({ app, scene, camera, controls, renderer, invalidate, say, groups: () => group }); // walk the scene at eye height
  walking.attachView({ scene, invalidate });
  controls.addEventListener('change', invalidate);
  app.subscribe(invalidate);
  // the aerial photo arrived (aerial.js): the ground is drawn again, and so is everything else when the map's water and green must give way to it
  document.addEventListener('syok:ground-photo', () => { if (app.getScene().meshes.some((m) => m.kind === 'area')) rebuild(); scene.userData.redrawTerrain?.(); invalidate(); });
  for (const type of ['pointerdown', 'pointerup', 'wheel', 'keydown', 'input', 'change', 'click', 'syok:fly-to', 'syok-film-changed', 'syok:route']) document.addEventListener(type, invalidate, { capture: true, passive: true });
  faces.on(invalidate);
  // ready movements for people (movements.js): fetched when the world has people; the cast is posed again once they are here
  let toldOffline = false;   // said once: a later change tries the files again without taking over the status line
  onMovements((state, message) => { if (state === 'failed') { if (!toldOffline) say({ ok: false, message }); toldOffline = true; } else if (!scene.userData.recording) { scene.userData.restoreCast?.(); invalidate(); } });
  const moveWorld = () => ensureMovements(app.nlStore().getWorld());
  app.subscribe(moveWorld); moveWorld();
  const resize = () => { if (!host.clientWidth) return; pipe.rebase(Math.min(window.devicePixelRatio || 1, 2)); renderer.setSize(W(), H(), false); pipe.setSize(W(), H()); camera.aspect = W() / H(); camera.updateProjectionMatrix(); invalidate(); };
  window.addEventListener('resize', resize);
  // the view also changes size with no window resize (the sidebar collapsing, a panel opening): the picture must be drawn again at the new shape, not stretched
  if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(host);
  // The viewport is not drawn while the recorder draws the shoot (scene.userData.recording): two WebGL renderers drawing the same scene at once made each recorded frame take as long as the viewport's own redraws allowed, so the recording time depended on how busy the machine was.
  let drawnAt = 0, warmedFor = -1, warming = 0, warmedKey = '';
  const told = new Set();   // each change of level is said once
  // "Auto" picture quality: the watch (src/finish.mjs) times the frame after a drawn one, leaves one frame undrawn before a level is given up,
  // and does not judge frames that carry editing work. Returns true when this frame must be left undrawn.
  const watch = createFrameWatch({ sample: (ms, now) => pipe.pace(ms, now), idle: (ms, now) => pipe.paceIdle(ms, now) });
  const keepPace = (now) => {
    const { level, hold } = watch.begin(now, built, !scene.userData.recording && !scene.userData.photographing && !document.hidden);
    if (level) {
      const was = finishNow().level, step = `${was}>${level}`;
      redraw();
      if (!told.has(step)) say({ ok: true, message: level === 'best' ? 'Look: this computer is quick, so the picture now has a soft glow as well.' : level === 'good' && was === 'plain' ? 'Look: the film look is back on, since this computer is keeping up now.' : level === 'good' ? 'Look: the glow is off to keep this computer quick.' : 'Look: the film look is off because this computer was slow with it.' });
      told.add(step);
    }
    return hold;
  };
  document.addEventListener('syok:picture-quality', () => redraw()); // the Settings page
  (function loop(now = 0) {
    requestAnimationFrame(loop);
    if (!host.clientWidth) return; // another page is showing
    const hold = keepPace(now);
    views?.step(now);
    controls.update(); // fires "change" while the camera is still moving
    if (scene.userData.recording) { invalidate(); return; }
    if (scene.userData.photographing) { invalidate(); return; }   // the graphics chip is busy with the photo picture
    if (hold) return; // this frame is left undrawn so the next one tells the browser's own pace
    if (pipe.probing(now)) invalidate(); // the Look was switched off as too slow: a short burst of plain frames now and then shows whether to try it again
    if (!stale && !scene.userData.previewPlaying?.() && !scene.userData.splatShown?.() && now - drawnAt < (weatherView.animating() || effectsView.animating() || moving || scene.userData.modelsMoving?.() ? 33 : 500)) return;
    if (stale) stale--;
    drawnAt = now;
    const time = stillMotion() ? 0 : now / 1000;
    moving = tickLook(time) > 0 && !stillMotion(); // something in the Look moves by itself (wind, water)
    scene.userData.idleModels?.(stillMotion() ? null : now / 1000); // a brought-in model's own movement
    // seam P3 begin
    views?.render(() => (multicam.active() ? multicam.draw() : finishNow().level === 'plain' ? renderer.render(scene, camera) : pipe.render(scene, camera, { time })));
    // seam P3 end
    if (keeper.waiting()) keeper.settle(materialsOf(scene)); // the new scene has been drawn: what only the old one used can go
    if (warmedFor !== built) {   // a little after the scene last changed, the programs for the lamps' other state are built ahead (pipe.warm)
      warmedFor = built;
      clearTimeout(warming);
      warming = setTimeout(() => {
        if (scene.userData.recording || scene.userData.photographing || finishNow().level === 'plain') return;
        if (pipe.warmKey(scene) !== warmedKey) { pipe.warm(scene, camera); warmedKey = pipe.warmKey(scene); host.dataset.warms = String((Number(host.dataset.warms) || 0) + 1); }
        host.dataset.warmed = String(built);
      }, 900);
    }
    watch.drawn(now, built, !pipe.watching());
  })();
}
say({ ok: true, message: 'Ready. Pick a template, click an object to move or delete it, then Save or Export.' + storageNote });

// Share and remix links: opens a world from the address fragment (#world=...) and makes links. Last, so every panel already listens for world changes.
mountSharePanel({ app, say, storage });
mountStorageLinks({ app, say }); // a link to a world kept in somebody's storage asks before it downloads
