// Scene Builder package P5: "Import my model (GLB)". The person's own textured models in the main scene.
// Browser layer (three.js and the DOM). The rules and every world change are in ./src/glbimport.mjs (place_model, one Undo step each);
// the file's bytes stay in this browser (./clipstore.js), the world holds only its id and size. An imported file is never uploaded. A free thing from
// Poly Haven (./assets-things.js) is requested when placed by the shelf or a sentence, or fetched again because its item has an origin. The second
// way in, a model made from a picture (./picturemesh-box.js), sends that one picture to the person's own account after their tick and press.
// Mounts into <div id="glbimport-panel">. A model whose file is not in this browser shows as a labelled box, never as an error.
import { shapedGround, standY } from './src/walkgrid.mjs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneRigged } from 'three/addons/utils/SkeletonUtils.js';
import { isModelItem, modelItems, personModelItems, modelClipId, readModel, parseGlb, countTriangles, tooBigText, MIN_SCALE, MAX_SCALE, MAX_MODEL_BYTES } from './src/glbimport.mjs';
import { mergeModels } from './src/glbmerge.mjs';
import { ACCEPT, LIMITS_TEXT, sortModelFiles, extOf } from './src/modelfiles.mjs';
import { FAB, FAB_SENTENCE, LOOKS_FAB, looksLikeFab, tidyName, missingFabText } from './src/fab-refs.mjs';
import { mayLeave, leavingNote, readFabStamp, stampFab } from './src/leaving.mjs';
import { capFor } from './src/modelshrink.mjs';
import { registerAssetAction } from './assets-actions.js';
import { openModelZip } from './src/modelzip.mjs';
import { shrinkModel } from './model-shrink.js';
import { sceneToGlb } from './src/glb.mjs';
import { sampleHeight } from './src/terrain.mjs';
import { getModelFile } from './clipstore.js';
import { loadPerson } from './person-model.js';
import { keepModel } from './clip-keeper.js';
import { registerThings, fetchThingAgain } from './assets-things.js';
import { registerSketchfabThings, fetchSketchfabAgain } from './sketchfab-things.js';
import { registerCommunityThings, fetchCommunityAgain } from './community-things.js';
import { isReady as sketchfabReady, readStamp, PROVIDED_LINE, SKETCHFAB } from './src/sketchfab.mjs';
import { creditLineOf, creditPageOf } from './src/model-credits.mjs';
import { SYOK } from './src/community-refs.mjs';
import { looseFinder, looseChains, swayingCopy } from './sway-model.js';
import { buildCastPlan } from './src/editor/shoot-panel.mjs';
import { windOf } from './src/weather.mjs';
import { createPictureMeshBox } from './picturemesh-box.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const CONVERT = './model-convert.js';   // the OBJ, STL and FBX readers: loaded only when such a file is brought in
const field = (label, input) => { const l = el('label', { textContent: label }); l.append(input); return l; };
const r2 = (v) => Math.round(v * 100) / 100, r4 = (v) => Math.round(v * 1e4) / 1e4 || 0;
const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
// A Sketchfab model can only be downloaded again once the client ID is filled in; until then it is a missing file like any other.
// A Fab model is never fetched: the person opens the file they downloaded.
const canFetchAgain = (it) => !!it.origin && it.origin.from !== FAB && (it.origin.from !== SKETCHFAB || sketchfabReady());
const sizeOfItem = (it) => (it.model.bounds ?? [1, 1, 1]).map((v) => v * (it.scale ?? 1));
const sizeWords = (s) => `${s.map(r2).join(' × ')} m (width × height × depth)`;

const SOURCES = { [SKETCHFAB]: 'Sketchfab', [SYOK]: 'the Syok Community' };
const sourceOf = (origin) => SOURCES[origin.from] ?? 'Poly Haven';
const LARGEST_SIDE = [0.05, 50];   // a community work outside this, in metres, is sized to 1 m
// A thing fetched again whose file Poly Haven has since changed: not the bytes this world named, so they are used but not kept.
const newer = new Map(); // hash in the world -> bytes
const hashOf = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
const bytesOf = async (hash) => { const b = await getModelFile(modelClipId(hash)); return b ? new Uint8Array(await b.arrayBuffer()) : newer.get(hash); };

// ---- Export GLB with the imported models in it, their own materials and pictures included. Works without the 3D view too. ----
export async function withModels(app, result) {
  if (!result?.ok) return result;
  const world = app.nlStore().getWorld(), items = modelItems(world);
  const people = personModelItems(world);   // cast people drawn as the user's own models
  if (!items.length && !people.length) return result;
  try {
    const list = [], drop = [], ground = shapedGround(world);
    let kept = 0, missing = 0;
    const fabs = [];   // Fab models that go into this file: it is the person's own download, so they stay in, with one sentence
    for (const it of items) {
      const person = it.stand && world.layers.cast.items.find((c) => c.id === it.stand);
      const place = { name: `build/${it.id}`, clip: it.clip ?? null, position: person ? [person.position[0], standY(ground, person.position), person.position[2]] : it.position, rotationY: person ? person.heading ?? 0 : it.rotationY ?? 0, scale: it.scale ?? 1 };
      if (person) drop.push(`cast/${person.id}#`);
      const glb = await bytesOf(it.model.hash).catch(() => undefined);
      const way = glb && mayLeave('download', { world, hash: it.model.hash, bytes: glb });
      if (way?.send) { if (way.fab) fabs.push(way.name); list.push({ ...place, key: it.model.hash, glb, base: it.model.base }); kept++; continue; }
      const [w, h, d] = (it.model.bounds ?? [1, 1, 1]).map((v) => Math.max(v, 0.01));
      list.push({ ...place, name: `${place.name} (file not in this browser)`, key: `missing:${it.id}`, glb: sceneToGlb({ parts: [{ id: `${it.id}-box`, kind: 'box', size: [w, h, d], position: [0, h / 2, 0], color: '#b0aea4' }] }) });
      missing++;
    }
    // a person drawn as a model: it takes the simple figure's place, standing as it was brought in (the same way out, the same rules)
    let worn = 0, unworn = 0;
    const plan = people.length ? buildCastPlan(world) : [];
    for (const it of people) {
      const e = plan.find((x) => x.id === it.id);
      if (!e || items.some((i) => i.stand === it.id)) continue;
      const glb = await bytesOf(it.model.hash).catch(() => undefined);
      const way = glb && mayLeave('download', { world, hash: it.model.hash, bytes: glb });
      const person = way?.send ? await loadPerson(it.model.hash, { height: e.look.height, facing: e.facing }) : null;
      if (!person?.ok) { unworn++; continue; }
      if (way.fab) fabs.push(way.name);
      const { turn, units, origin } = person.place;
      person.dispose();
      drop.push(`cast/${it.id}#`);
      list.push({ name: `cast/${it.id} (own model)`, key: it.model.hash, glb, clip: null, base: origin, position: e.base.position, rotationY: e.base.heading - turn, scale: e.scale / units });
      worn++;
    }
    const merged = mergeModels(result.bytes, list, drop);
    const bytes = fabs.length ? stampFab(merged, fabs[0]) : merged;   // brought in again, this file is still known to hold Fab models
    const words = `${worn ? ` ${worn === 1 ? '1 person is' : `${worn} people are`} exported as your own 3D model, standing still.` : ''}${unworn ? ` ${unworn === 1 ? '1 person’s own 3D model is' : `${unworn} people’s own 3D models are`} not in this browser or could not be read: the simple figure is exported.` : ''}${kept ? ` ${plural(kept, 'imported model')} with ${kept === 1 ? 'its' : 'their'} own textures.` : ''}${missing ? ` ${plural(missing, 'model')} not in this browser: exported as a plain box.` : ''}`;
    return { ...result, bytes, message: `${result.message.replace(/\(\d+ bytes\)/, `(${bytes.length} bytes)`)}${words}${leavingNote('download', { kept: fabs })}` };
  } catch (e) { return { ok: false, message: `Could not put the imported models in the file: ${e.message}` }; }
}

// ---- loading a model for the view ----
// Pictures inside the file are decoded as images: the default decoder would need a network permission this page does not give.
async function parse(glb) {
  const loader = new GLTFLoader();
  loader.register((parser) => { parser.textureLoader = new THREE.TextureLoader(parser.options.manager); return { name: 'syok_textures' }; });
  return loader.parseAsync(glb.slice().buffer, '');
}
// The model is never animated here, so a rigged or morphed mesh is turned into a plain one in its file pose.
// That way the colour view, the depth clip, picking and the size all agree.
function freeze(root, finder) {
  root.updateMatrixWorld(true);
  const bent = [];
  const moving = [], lights = [];
  root.traverse((o) => { if (o.isLight) lights.push(o); else if (o.isSkinnedMesh || (o.isMesh && o.morphTargetInfluences?.some((v) => v))) moving.push(o); });
  for (const l of lights) l.removeFromParent(); // a model's own lamps would relight the whole set
  const v = new THREE.Vector3();
  const made = moving.map((m) => {
    m.skeleton?.update();
    const geometry = m.geometry.clone(), at = geometry.attributes.position, out = new Float32Array(at.count * 3);
    for (let i = 0; i < at.count; i++) { m.getVertexPosition(i, v); v.toArray(out, i * 3); }
    const weights = finder.weights(m);   // read before the weights are dropped below
    geometry.setAttribute('position', new THREE.BufferAttribute(out, 3));
    for (const name of ['skinIndex', 'skinWeight']) geometry.deleteAttribute(name);
    geometry.morphAttributes = {}; geometry.computeVertexNormals(); geometry.boundingBox = geometry.boundingSphere = null;
    const still = new THREE.Mesh(geometry, m.material);
    still.name = m.name; still.position.copy(m.position); still.quaternion.copy(m.quaternion); still.scale.copy(m.scale);
    if (weights) bent.push({ mesh: still, weights });
    return [m, still];
  });
  for (const [m, still] of made) { while (m.children.length) still.add(m.children[0]); m.parent.add(still); m.removeFromParent(); }
  root.updateMatrixWorld(true);
  return bent;
}
async function prepare(glb) {
  const gltf = await parse(glb), root = gltf.scene;
  // A model with movements of its own also keeps an untouched copy, so a chosen one can play.
  let moving = null;
  if (gltf.animations?.length) {
    const rigged = cloneRigged(root), lamps = [];
    rigged.traverse((o) => { if (o.isLight) lamps.push(o); else if (o.isMesh) o.frustumCulled = false; });
    for (const l of lamps) l.removeFromParent();
    moving = { root: rigged, clips: gltf.animations };
  }
  const finder = looseFinder(root), bent = freeze(root, finder);
  const chains = looseChains(root, finder, bent), order = [];
  root.traverse((o) => order.push(o));
  const box = new THREE.Box3().setFromObject(root, true);
  if (box.isEmpty()) throw new Error('That model has nothing to show.');
  const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
  return { root, moving, chains, bent: bent.map((b) => ({ node: order.indexOf(b.mesh), weights: b.weights })), bounds: size.toArray().map(r4), base: [r4(centre.x), r4(box.min.y), r4(centre.z)], triangles: countTriangles(parseGlb(glb).json) };
}
function disposeModel(root) {
  root.traverse((o) => {
    o.geometry?.dispose();
    for (const m of [o.material].flat().filter(Boolean)) { for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose(); }
  });
}
function labelSprite(text) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), font = '600 40px system-ui, sans-serif';
  const short = text.length > 34 ? `${text.slice(0, 33)}…` : text;
  g.font = font; c.width = Math.ceil(g.measureText(short).width) + 36; c.height = 60;
  g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#FAF9F5'; g.strokeStyle = '#D97757'; g.lineWidth = 4; g.beginPath(); g.roundRect(2, 2, c.width - 4, c.height - 4, 14); g.fill(); g.stroke();
  g.fillStyle = '#141413'; g.fillText(short, c.width / 2, c.height / 2 + 2);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, toneMapped: false, fog: false }));
  s.material.allowOverride = false;
  s.scale.set((0.28 * c.width) / c.height, 0.28, 1); s.renderOrder = 10; s.userData.helper = true; // never in a recording
  return s;
}

export function mountGlbimportPanel({ app, scene, camera, host, say, invalidate }) {
  const root = document.getElementById('glbimport-panel');
  if (!root) return { pick: () => null };
  const world = () => app.nlStore().getWorld();
  const status = el('p', { id: 'glbimport-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };

  // ---- panel ----
  const file = el('input', { tip: 'Choose a model file, with its pictures if it has any.', id: 'glbimport-file', type: 'file', multiple: true, accept: `${ACCEPT},.zip,model/gltf-binary,model/gltf+json`, hidden: true });
  const again = el('input', { tip: 'Choose the same model file once more.', id: 'glbimport-again-file', type: 'file', multiple: true, accept: file.accept, hidden: true });
  const pickButton = el('button', { tip: 'Brings your own 3D model into the scene.', id: 'glbimport-add', type: 'button', className: 'btn', textContent: 'Import my model' });
  const list = el('ul', { id: 'glbimport-list', className: 'shoot-list' }); list.setAttribute('aria-label', 'Imported models in this world');
  const detail = el('div', { id: 'glbimport-detail' });
  const box = el('fieldset', { id: 'glbimport-box', className: 'panel' }, el('legend', { textContent: 'My own models' }),
    el('div', { className: 'bar' }, pickButton, file, again),
    el('p', { className: 'note', textContent: 'Or drop the file here or on the 3D view. It keeps its own colours and pictures, stays in this browser and is never uploaded.' }),
    el('p', { id: 'glbimport-limits', className: 'note', textContent: LIMITS_TEXT }),
    status, list, detail);
  root.append(box);
  pickButton.addEventListener('click', () => file.click());

  // ---- the files behind the models ----
  const cache = new Map(); // hash -> { state: 'loading' | 'ready' | 'missing', model?, done: Promise }
  function load(hash) {
    let e = cache.get(hash);
    if (e) return e;
    e = { state: 'loading' }; cache.set(hash, e);
    e.done = (async () => {
      try { const glb = await bytesOf(hash) ?? await fetchAgain(hash); e.model = glb ? await prepare(glb) : null; } catch { e.model = null; }
      e.state = e.model ? 'ready' : 'missing';
      const fabItem = !e.model && cache.get(hash) === e && modelItems(world()).find((i) => i.model.hash === hash && i.origin?.from === FAB);
      if (fabItem) tell(false, missingFabText(fabItem.model.name));
      if (cache.get(hash) === e) { redraw(); document.dispatchEvent(new CustomEvent('syok:sway-parts')); }
    })();
    return e;
  }

  // A model that came from Poly Haven, Sketchfab or the Syok Community and is not kept here (another device, cleared storage) is downloaded
  // again by itself. A Community file that is no longer the one the world named is not used.
  const why = new Map(); // hash -> why it could not be
  const keeping = { get: (k) => app.keepGet(k), put: async (k, v) => { if (!(await app.keepPut(k, v))) throw new Error('This browser did not let the page save the Library.'); } };
  async function fetchAgain(hash) {
    const item = modelItems(world()).find((i) => i.model.hash === hash && canFetchAgain(i));
    if (!item) return null;
    why.delete(hash);
    const again = { [SKETCHFAB]: fetchSketchfabAgain, [SYOK]: fetchCommunityAgain }[item.origin.from] ?? fetchThingAgain;
    let got = await again(item, (message) => tell(true, message));
    if (got.ok && item.origin.from === SYOK && await hashOf(got.glb) !== hash) got = { ok: false, message: 'The work in the Syok Community has changed since it was added, so the new file is not used.' };
    if (!got.ok) { why.set(hash, got.message); tell(false, `${item.model.name} could not be downloaded, so a plain box stands in its place. ${got.message}`); return null; }
    if (await hashOf(got.glb) !== hash) newer.set(hash, got.glb);
    else await keepModel(keeping, { blob: new Blob([got.glb]), id: modelClipId(hash), name: item.model.name }).catch(() => newer.set(hash, got.glb)); // not kept: still drawn
    tell(true, newer.has(hash) ? `${item.model.name} is shown, as ${sourceOf(item.origin)} has it now.` : `${item.model.name} is back.`);
    return got.glb;
  }

  // ---- 3D ----
  const group = new THREE.Group(); group.name = 'imported-models'; scene.add(group);
  let objs = new Map(), owned = [], outline = null; // item id -> { item, holder }
  const own = (x) => { owned.push(x); return x; };
  function placeholder(item) {
    const [w, h, d] = sizeOfItem(item).map((v) => Math.max(v, 0.1)), k = item.scale ?? 1;
    const geometry = own(new THREE.BoxGeometry(w / k, h / k, d / k).translate(0, h / k / 2, 0));
    const g = new THREE.Group();
    g.add(new THREE.Mesh(geometry, own(new THREE.MeshStandardMaterial({ color: 0xE5E3DA, roughness: 0.9, transparent: true, opacity: 0.75 }))));
    const edges = new THREE.LineSegments(own(new THREE.EdgesGeometry(geometry)), own(new THREE.LineBasicMaterial({ color: 0xD97757 })));
    const label = labelSprite(`Missing model: ${item.model.name}`); own(label.material); own(label.material.map);
    label.position.y = h / k + 0.35 / k; label.scale.multiplyScalar(1 / k);
    g.add(edges, label);
    return g;
  }
  // ---- loose pieces (tail, ear, hair, cape ...) swing at the moment the rest of the scene is drawn at (./sway-model.js) ----
  let swaying = [], swayTime = 0, plan = null;
  // ---- a model's own movement: every copy has its own player, set to the same moment as the rest of the scene ----
  let playing = [];
  const clipName = (clips, i) => clips[i]?.name?.slice(0, 40) || `Movement ${i + 1}`;
  function playTo(time) {
    if (!playing.length) { delete root.dataset.anim; return; }
    const out = {};
    for (const p of playing) {
      p.mixer.setTime(p.duration > 0 ? time % p.duration : 0);
      p.made.updateMatrixWorld(true);
      // lets a test read where the moving part is: the first thing the movement moves, and how it has turned
      const node = p.first && p.made.getObjectByName(p.first);
      if (node) out[p.id] = [...node.position.toArray(), node.quaternion.w].map(r2);
    }
    root.dataset.anim = JSON.stringify({ t: r2(time), items: out });
  }
  // In the quiet view (no preview, no recording, the clock at the start) a movement runs by itself.
  let idle = false;
  scene.userData.modelsMoving = () => playing.length > 0 && idle;
  scene.userData.idleModels = (now) => {
    idle = now !== null && swayTime === 0 && !scene.userData.recording && !scene.userData.previewPlaying?.();
    if (idle) playTo(now);
    else if (now === null && swayTime === 0 && !scene.userData.recording) playTo(0); // "reduce motion": it holds its first moment
  };
  const swayFrames = {};
  function poseModels(time) {
    swayTime = time;
    playTo(time);
    if (!swaying.length) { delete root.dataset.sway; return; }
    const wind = windOf(world().sky), out = {};
    for (const { item, copy } of swaying) out[item.id] = copy.pose(time, item, item.stand ? plan?.find((e) => e.id === item.stand) : undefined, wind);
    root.dataset.sway = JSON.stringify({ t: time, items: out });   // lets a test read how far each piece has turned, in degrees
    if (scene.userData.recording && Number.isInteger(time * 4) && time <= 10) { swayFrames[time] = out; root.dataset.swayRender = JSON.stringify(swayFrames); }
  }
  scene.userData.poseModels = poseModels;
  scene.userData.modelSways = (hash) => { const e = cache.get(hash); return e?.state === 'ready' ? e.model.chains?.length > 0 : null; };
  function draw() {
    group.clear();
    swaying = []; plan = buildCastPlan(world());
    for (const p of playing) p.mixer.stopAllAction();
    playing = [];
    for (const x of owned) x.dispose();
    owned = []; objs = new Map(); outline = null;
    const sel = app.selectedItem();
    for (const item of modelItems(world())) {
      const entry = load(item.model.hash);
      const holder = new THREE.Group();
      holder.position.set(...item.position); holder.rotation.y = ((item.rotationY ?? 0) * Math.PI) / 180; holder.scale.setScalar(item.scale ?? 1);
      holder.userData = { layer: 'build', id: item.id };
      if (entry.state === 'ready') {
        const inner = new THREE.Group(); inner.position.set(...(item.model.base ?? entry.model.base).map((v) => -v));
        const clip = entry.model.moving?.clips[item.clip];
        const made = clip ? cloneRigged(entry.model.moving.root) : entry.model.root.clone(true); inner.add(made);
        holder.add(inner);
        if (clip) {
          const mixer = new THREE.AnimationMixer(made); mixer.clipAction(clip).play();
          playing.push({ id: item.id, made, mixer, duration: clip.duration, first: THREE.PropertyBinding.parseTrackName(clip.tracks[0]?.name ?? '.none').nodeName });
        } else {
          const copy = swayingCopy(made, entry.model);
          if (copy) { swaying.push({ item, copy }); owned.push(...copy.geometries); }
        }
      } else if (entry.state === 'missing') holder.add(placeholder(item));
      group.add(holder); objs.set(item.id, { item, holder });
    }
    const chosen = sel?.layer === 'build' && objs.get(sel.id);
    if (chosen) {
      outline = new THREE.BoxHelper(chosen.holder, 0xD97757); own(outline.geometry); own(outline.material);
      outline.userData.helper = true; group.add(outline);
    }
    poseModels(swayTime);
    root.dataset.models = JSON.stringify([...objs.values()].map(({ item }) => ({ id: item.id, state: load(item.model.hash).state })));
    invalidate();
  }
  // A stand-in takes its person's place in every frame (preview, route and recording), and the plain figure is not drawn.
  const before = scene.onBeforeRender;
  scene.onBeforeRender = (...args) => {
    before.apply(scene, args);
    for (const { item, holder } of objs.values()) {
      if (!item.stand) continue;
      let figure = null;
      for (const g of scene.children) { figure = g.children.find((c) => c.userData.castId === item.stand); if (figure) break; }
      if (!figure) continue; // the person is gone: the model stays at its own place
      figure.traverse((o) => { if (o.isMesh && !o.userData.helper) o.visible = false; });
      holder.position.copy(figure.position); holder.rotation.set(0, figure.rotation.y, 0); holder.updateMatrixWorld(true);
      outline?.update();
      root.dataset.standing = JSON.stringify({ id: item.id, person: item.stand, at: holder.position.toArray().map(r2) });
    }
  };
  // Recording waits until every model is in the scene.
  const beforeRecord = scene.userData.beforeRecord;
  scene.userData.beforeRecord = async () => {
    await beforeRecord?.();
    await Promise.all(modelItems(world()).map((i) => load(i.model.hash).done));
  };

  // ---- world changes ----
  function apply(ops, message) {
    const r = app.placeModels(ops.map((o) => ({ op: 'place_model', ...o })));
    tell(r.ok, r.ok ? message : r.message);
    return r.ok;
  }
  const nextId = () => { const used = new Set(world().layers.build.items.map((i) => i.id)); let n = 1; while (used.has(`model-${n}`)) n++; return `model-${n}`; };
  // The point on the ground in the middle of the view; when the view looks at the sky or far away, 10 metres ahead.
  function viewPoint() {
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(0, 0), camera);
    const terrain = app.terrain(), o = ray.ray.origin, d = ray.ray.direction;
    let y = 0, x = null, z = null;
    for (let i = 0; i < 4; i++) {
      const t = d.y < -0.01 ? (y - o.y) / d.y : -1;
      if (t < 0 || t > 150) { x = null; break; }
      x = o.x + d.x * t; z = o.z + d.z * t;
      const h = terrain ? sampleHeight(terrain, x, z) : 0; y = Number.isFinite(h) ? h : 0;
    }
    if (x === null) {
      const flat = Math.hypot(d.x, d.z) || 1; x = o.x + (d.x / flat) * 10; z = o.z + (d.z / flat) * 10;
      const h = terrain ? sampleHeight(terrain, x, z) : 0; y = Number.isFinite(h) ? h : 0;
    }
    const clamp = (v) => r2(Math.max(-1000, Math.min(1000, v)));
    return [clamp(x), clamp(y), clamp(z)];
  }
  // Reads, checks, shows that it can be drawn, then keeps it. Returns { model, triangles } for the world, or null after saying why not.
  // files: one model file, and for an OBJ or FBX the material file and pictures picked with it, or one .zip holding them (./src/modelzip.mjs).
  // An OBJ, STL or FBX is turned into a GLB first, and a model over the size kept has its pictures made smaller (./model-shrink.js).
  // fab: the file was opened as a download from Fab: it is marked so, inside the file and on the item, and its name is tidied.
  const progress = (message) => { status.textContent = message; status.dataset.ok = 'true'; say({ ok: true, message }); };
  async function take(files, label, { fab = false } = {}) {
    let list = [...files], zipNotes = [], zipped = false;
    // an own file named the way Fab names its downloads is one, whichever way it was brought in
    const guessed = !fab && label === undefined && list.some((f) => looksLikeFab(f.name));
    if (guessed) fab = true;
    const cap = capFor(navigator.deviceMemory);
    if (list.length === 1 && extOf(list[0].name) === 'zip') {
      progress(`Opening ${list[0].name}...`);
      if (fab) label ??= list[0].name;   // a Fab download is named by the zip: the names inside it need not say what it is
      try { ({ files: list, notes: zipNotes } = await openModelZip(list[0], { cap })); zipped = true; }
      catch (e) { tell(false, e.plain ? e.message : 'That zip file could not be opened.'); return null; }
    }
    const sorted = sortModelFiles(list, zipped ? cap : undefined);
    if (!sorted.ok) { tell(false, sorted.message); return null; }
    const f = sorted.main;
    label ??= f.name;
    // a .glb or .gltf can be made smaller, and so can what a zip holds once converted; a loose OBJ, STL or FBX keeps the plain limit
    const limit = zipped || !sorted.convert ? cap : MAX_MODEL_BYTES;
    if (f.size > limit) { tell(false, limit > MAX_MODEL_BYTES ? `${tooBigText(f.size, limit)} Choose the mid or low version if there is one.` : tooBigText(f.size)); return null; }
    progress(`Reading ${label}...`);
    let bytes, notes = [], as = f.name;
    if (sorted.convert) {
      try { const { toGlb } = await import(CONVERT); ({ bytes, notes } = await toGlb(f, sorted.sides)); }
      catch (e) { tell(false, e.message); return null; }
      as = 'converted.glb';
    } else bytes = new Uint8Array(await f.arrayBuffer());
    notes = [...notes, ...zipNotes, ...(guessed ? [LOOKS_FAB] : [])];
    const room = fab ? MAX_MODEL_BYTES - 4096 : MAX_MODEL_BYTES;   // the Fab mark is written into the file afterwards
    if (bytes.length > room) {
      try {
        const made = await shrinkModel(bytes, as, { limit: room, progress });
        bytes = made.bytes; as = 'smaller.glb';
        if (made.note) notes.push(made.note);
      } catch (e) { tell(false, e.message); return null; }
    }
    const read = readModel(bytes, as);
    if (!read.ok) { tell(false, read.message); return null; }
    // where it came from: the mark inside the file (a Sketchfab credit, or Fab), or the person opened it as a Fab download
    let glb = read.glb, origin = readStamp(glb) ?? readFabStamp(glb);
    if (!origin && fab) { origin = { from: FAB, name: tidyName(label) }; glb = stampFab(glb, origin.name); }
    const name = origin?.from === FAB ? origin.name : label.slice(0, 120);
    let model;
    try { model = await prepare(glb); } catch { tell(false, `That model could not be drawn, so it was not imported. Export ${label} again as a .glb file.`); return null; }
    const hash = await hashOf(glb);
    try { await keepModel(keeping, { blob: new Blob([glb]), id: modelClipId(hash), name }); }
    catch (e) { disposeModel(model.root); tell(false, e.message); return null; }
    cache.set(hash, { state: 'ready', model, done: Promise.resolve() });
    return { origin, clips: model.moving?.clips.length ?? 0, model: { hash, name, size: glb.length, bounds: model.bounds, base: model.base }, triangles: model.triangles, notes };
  }
  const odd = (h) => (h > 20 ? ' That is very big for real life: type a height below if it is wrong.' : h < 0.05 ? ' That is very small for real life: type a height below if it is wrong.' : '');
  // A model with movements of its own starts playing its first one; the box below chooses another, or none.
  function put(model, triangles, origin, words, notes = [], clips = 0, scale) {
    const id = nextId();
    const moves = clips ? [`It moves: its ${clips === 1 ? 'own movement plays' : `first of ${clips} movements plays (choose another below)`}.`] : [];
    if (!apply([{ id, model, position: viewPoint(), ...(origin ? { origin } : {}), ...(clips ? { clip: 0 } : {}), ...(scale ? { scale } : {}) }], words ?? [`Placed ${model.name}: ${plural(triangles, 'triangle')}, ${sizeWords(model.bounds)}.${odd(model.bounds[1])}`, ...moves, ...notes].join(' '))) return false;
    app.select('build', id);
    document.dispatchEvent(new CustomEvent('syok:close-start'));
    return true;
  }
  let busy = false;
  // The same way in for "Use my own 3D person" (./person-pick.js): the file is read, checked and kept, and nothing is placed in the world.
  app.takeModelFiles = async (files) => {
    if (busy || !files.length) return { ok: false, message: 'Another model is still being brought in. Try again in a moment.' };
    busy = true; pickButton.disabled = true;
    try { const t = await take(files); return t ? { ok: true, ...t } : { ok: false, message: status.textContent }; }
    catch (e) { return { ok: false, message: `Could not import that model: ${e.message}` }; }
    finally { busy = false; pickButton.disabled = false; }
  };
  async function importFiles(files) {
    if (busy || !files.length) return;
    busy = true; pickButton.disabled = true;
    try { const t = await take(files); if (t) put(t.model, t.triangles, t.origin, undefined, t.notes, t.clips); }
    catch (e) { tell(false, `Could not import that model: ${e.message}`); }
    finally { busy = false; pickButton.disabled = false; }
  }
  // The Fab tab's file (./fab-panel.js): the way an own model goes, marked as from Fab. A Fab model that is waiting for its file gets it
  // back instead of a second copy being placed.
  registerAssetAction(FAB, async ({ files }) => {
    if (busy) return { ok: false, message: 'Another model is being added. Try again in a moment.' };
    busy = true; pickButton.disabled = true;
    try {
      const waiting = modelItems(world()).filter((i) => i.origin?.from === FAB && cache.get(i.model.hash)?.state === 'missing');
      const t = await take(files, undefined, { fab: true });
      if (!t) return { ok: false, message: status.textContent };
      if (waiting.some((i) => i.model.hash === t.model.hash)) { tell(true, `Found ${t.model.name} again.`); redraw(); return { ok: true, message: status.textContent }; }
      const same = waiting.filter((i) => i.origin.name === t.origin?.name);
      const ok = same.length
        ? apply(same.map((i) => ({ id: i.id, change: true, model: t.model, origin: t.origin })), [`${t.model.name} is back.`, ...t.notes].join(' '))
        : put(t.model, t.triangles, t.origin, undefined, t.notes, t.clips);
      return { ok, message: status.textContent };
    } catch (e) { return { ok: false, message: `Could not import that model: ${e.message}` }; }
    finally { busy = false; pickButton.disabled = false; }
  });
  // A thing from Poly Haven goes the way a file from the device goes, and keeps where it came from. One Undo step.
  registerThings({ items: () => modelItems(world()), place: async ({ glb, name, origin }) => {
    if (busy) return { ok: false, message: 'Another model is being added. Try again in a moment.' };
    busy = true; pickButton.disabled = true;
    try {
      const t = await take([new File([glb], 'thing.glb')], name);
      const done = `Added ${name} from Poly Haven, at its real size. Undo takes it back.`;
      const before = app.nlStore().getWorld();   // taken after the download and the file are ready, just before the one step that places it
      if (t && put(t.model, t.triangles, origin, done, [], t.clips)) return { ok: true, message: done, before, after: app.nlStore().getWorld() };
      return { ok: false, message: status.textContent };
    } catch (e) { return { ok: false, message: `Could not add ${name}: ${e.message}` }; }
    finally { busy = false; pickButton.disabled = false; }
  } });
  // A Sketchfab model goes the same way; its credit is kept on the item and inside the file.
  registerSketchfabThings({ place: async ({ glb, name, origin, done }) => {
    if (busy) return { ok: false, message: 'Another model is being added. Try again in a moment.' };
    busy = true; pickButton.disabled = true;
    try {
      const t = await take([new File([glb], 'sketchfab.glb')], name);
      if (t && put(t.model, t.triangles, origin, done, [], t.clips)) return { ok: true, message: done };
      return { ok: false, message: status.textContent };
    } catch (e) { return { ok: false, message: `Could not add ${name}: ${e.message}` }; }
    finally { busy = false; pickButton.disabled = false; }
  } });
  // A work from the Syok Community goes the same way. 3D Studio files are in metres: one that is tiny or huge is sized to 1 m and said so.
  registerCommunityThings({ place: async ({ glb, name, origin, done }) => {
    if (busy) return { ok: false, message: 'Another model is being added. Try again in a moment.' };
    busy = true; pickButton.disabled = true;
    try {
      const t = await take([new File([glb], 'community.glb')], name);
      if (!t) return { ok: false, message: status.textContent };
      const largest = Math.max(...t.model.bounds), odd = largest > 0 && (largest < LARGEST_SIDE[0] || largest > LARGEST_SIDE[1]);
      const scale = odd ? Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(1e6 / largest) / 1e6)) : undefined;
      const words = odd ? `${done} Its file was ${largest < 1 ? 'tiny' : 'huge'}, so it was sized to ${r2(largest * scale)} m on its longest side.` : done;
      const before = app.nlStore().getWorld();   // taken just before the one step that places it
      if (put(t.model, t.triangles, origin, words, [], t.clips, scale)) return { ok: true, message: words, before, after: app.nlStore().getWorld() };
      return { ok: false, message: status.textContent };
    } catch (e) { return { ok: false, message: `Could not add ${name}: ${e.message}` }; }
    finally { busy = false; pickButton.disabled = false; }
  } });
  // signed in just now: the boxes that were waiting for it are tried again
  document.addEventListener('syok:sketchfab-connected', () => {
    for (const i of modelItems(world())) if (i.origin?.from === SKETCHFAB && cache.get(i.model.hash)?.state === 'missing') cache.delete(i.model.hash);
    redraw();
  });
  // The second way in: a model made from a picture (./picturemesh-box.js). Its file goes the way a file from the device goes. One Undo step.
  async function placeMade(bytes, name) {
    if (busy) return { ok: false, message: 'Another model is being added. Try again in a moment.' };
    busy = true; pickButton.disabled = true;
    try {
      const t = await take([new File([bytes], 'made.glb')], name);
      return { ok: !!t && put(t.model, t.triangles, undefined, undefined, [], t.clips), message: status.textContent };
    } catch (e) { return { ok: false, message: `Could not add ${name}: ${e.message}` }; }
    finally { busy = false; pickButton.disabled = false; }
  }
  status.before(createPictureMeshBox({ app, place: placeMade }));
  file.addEventListener('change', () => { const files = [...file.files]; file.value = ''; importFiles(files); });
  // "Pick the file again": the same file brings every copy back; a different one takes their place, in one Undo step.
  let wanted = null;
  again.addEventListener('change', async () => {
    const files = [...again.files], old = wanted; again.value = '';
    if (!files.length || !old) return;
    const fab = modelItems(world()).some((i) => i.model.hash === old && i.origin?.from === FAB);
    const t = await take(files, undefined, { fab }).catch((e) => { tell(false, e.message); return null; });
    if (!t) return;
    if (t.model.hash === old) { tell(true, `Found ${t.model.name} again.`); redraw(); return; }
    const same = modelItems(world()).filter((i) => i.model.hash === old);
    if (same.length) apply(same.map((i) => ({ id: i.id, change: true, model: t.model, ...(t.origin ? { origin: t.origin } : {}) })), `${t.model.name} is not the same file as before. It now takes that model's place. Undo takes it back.`);
  });

  // ---- drop a file on the panel or the 3D view ----
  for (const target of [box, host]) {
    target.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
    target.addEventListener('drop', (e) => {
      const files = [...(e.dataTransfer?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      importFiles(files);
    });
  }
  // Library page, "Add to scene".
  document.addEventListener('syok:model-add', async (e) => {
    try {
      const blob = await getModelFile(e.detail);
      if (!blob) { tell(false, 'That model file is no longer in this browser.'); return; }
      const lib = JSON.parse((await app.keepGet('syok-open-world-library')) ?? '{}');
      const name = lib.items?.find((i) => i.clip === e.detail)?.source ?? 'model';
      await importFiles([new File([blob], /\.glb$/i.test(name) ? name : `${name.replace(/\.(gltf|obj|stl|fbx)$/i, '')}.glb`)]);
    } catch (err) { tell(false, `Could not add that model: ${err.message}`); }
  });
  // A file was added to or deleted from the Library: look again.
  document.addEventListener('syok:library', async () => {
    for (const [hash, e] of [...cache]) {
      if (e.state === 'loading') continue;
      const there = !!(await getModelFile(modelClipId(hash)).catch(() => undefined));
      if (there === (e.state === 'ready') || cache.get(hash) !== e) continue;
      if (e.model) disposeModel(e.model.root);
      cache.delete(hash);
    }
    redraw();
  });

  // ---- the list and the selected model ----
  list.addEventListener('click', (e) => { const b = e.target.closest('button[data-id]'); if (b) app.select('build', b.dataset.id); });
  function drawList() {
    const sel = app.selectedItem();
    list.replaceChildren(...modelItems(world()).map((i) => {
      const gone = load(i.model.hash).state === 'missing';
      const b = el('button', { type: 'button', tip: `Shows the settings for ${i.model.name}.`, id: `glbimport-select-${i.id}`, textContent: `${i.model.name}${gone ? ' (file missing)' : ''}` });
      b.dataset.id = i.id; b.setAttribute('aria-pressed', String(sel?.layer === 'build' && sel.id === i.id));
      return el('li', { className: 'bar' }, b);
    }));
  }
  function drawDetail() {
    const focus = detail.contains(document.activeElement) ? document.activeElement.id : null;
    detail.replaceChildren();
    const sel = app.selectedItem();
    const item = sel?.layer === 'build' ? modelItems(world()).find((i) => i.id === sel.id) : null;
    if (!item) return;
    const entry = load(item.model.hash), size = sizeOfItem(item), scale = item.scale ?? 1;
    detail.append(el('p', { id: 'glbimport-info', className: 'note', textContent: `${item.model.name}: ${entry.state === 'ready' ? `${plural(entry.model.triangles, 'triangle')}, ` : ''}${sizeWords(size)}.` }));
    const credit = creditLineOf(item.origin);
    if (credit) detail.append(el('p', { id: 'glbimport-credit', className: 'note' }, `${item.origin.from === SKETCHFAB ? PROVIDED_LINE : 'From the Syok Community'}. Credit: ${credit} `,
      el('a', { href: creditPageOf(item.origin), target: '_blank', rel: 'noopener noreferrer', textContent: 'Open its page', tip: 'Opens the page of this model in a new tab.' })));
    if (item.origin?.from === FAB) detail.append(el('p', { id: 'glbimport-fab', className: 'note', textContent: `From Fab. ${FAB_SENTENCE}` }));
    if (entry.state === 'missing' && canFetchAgain(item)) {
      const b = el('button', { tip: item.origin.from === SKETCHFAB ? 'Downloads this model from Sketchfab once more.' : `Downloads this thing from ${sourceOf(item.origin)} once more.`, id: 'glbimport-retry', type: 'button', className: 'btn', textContent: 'Try again' });
      b.addEventListener('click', () => { cache.delete(item.model.hash); redraw(); });
      detail.append(el('p', { id: 'glbimport-missing', className: 'note', textContent: `This thing could not be downloaded, so a plain box stands in its place. ${why.get(item.model.hash) ?? ''}` }), el('div', { className: 'bar' }, b));
    } else if (entry.state === 'missing') {
      const b = el('button', { tip: 'Lets you choose the missing model file.', id: 'glbimport-again', type: 'button', className: 'btn', textContent: 'Pick the file again' });
      b.addEventListener('click', () => { wanted = item.model.hash; again.click(); });
      detail.append(el('p', { id: 'glbimport-missing', className: 'note', textContent: item.origin?.from === FAB ? missingFabText(item.model.name) : 'This model\'s file is not in this browser, so a plain box stands in its place.' }), el('div', { className: 'bar' }, b));
    }
    const number = (id, value, change, tip) => { const n = el('input', { id, tip, type: 'number', step: 'any', value, size: 7 }); n.addEventListener('change', () => { const v = Number(n.value); if (n.value === '' || !Number.isFinite(v)) { tell(false, 'Type a number.'); drawDetail(); } else change(v); }); return n; };
    const rescale = (s, words) => {
      if (!(s >= MIN_SCALE && s <= MAX_SCALE)) { tell(false, `The scale must be from ${MIN_SCALE} to ${MAX_SCALE} times the file's own size.`); drawDetail(); return; }
      apply([{ id: item.id, change: true, scale: Math.round(s * 1e6) / 1e6 }], words);
    };
    const tall = item.model.bounds?.[1] ?? 0;
    const height = number('glbimport-height', r2(size[1]), (v) => { if (v > 0) rescale(v / tall, `${item.model.name} is now ${r2(v)} m tall.`); else { tell(false, 'The height must be above 0.'); drawDetail(); } }, 'Type how tall the model should be, in metres.');
    height.disabled = !tall;
    const times = number('glbimport-scale', r4(scale), (v) => rescale(v, `${item.model.name} is now ${r4(v)} times its file size.`), 'Type how many times bigger than the file it is.');
    const turn = number('glbimport-turn', r2(item.rotationY ?? 0), (v) => apply([{ id: item.id, change: true, rotationY: v }], `Turned ${item.model.name}.`), 'Type how far to turn the model, in degrees.');
    const people = world().layers.cast.items.filter((c) => c.kind === 'person');
    const stand = el('select', { tip: 'Choose which person this model stands in for.', id: 'glbimport-stand' }, el('option', { value: '', textContent: 'No one (a prop)' }), ...people.map((p) => el('option', { value: p.id, textContent: p.name ?? p.id })));
    stand.value = people.some((p) => p.id === item.stand) ? item.stand : '';
    stand.addEventListener('change', () => apply([{ id: item.id, change: true, stand: stand.value || null }], stand.value ? `${item.model.name} now stands in for that person and follows their route.` : `${item.model.name} is a prop again.`));
    let movement = null;
    if (entry.state === 'ready' && entry.model.moving) {
      const clips = entry.model.moving.clips;
      movement = el('select', { tip: 'Choose which movement this model plays.', id: 'glbimport-clip' }, el('option', { value: '', textContent: 'Stand still' }), ...clips.map((c, i) => el('option', { value: String(i), textContent: clipName(clips, i) })));
      movement.value = clips[item.clip] ? String(item.clip) : '';
      movement.addEventListener('change', () => apply([{ id: item.id, change: true, clip: movement.value === '' ? null : Number(movement.value) }], movement.value === '' ? `${item.model.name} now stands still.` : `${item.model.name} now plays "${clipName(clips, Number(movement.value))}".`));
    }
    const duplicate = el('button', { tip: 'Puts a second copy of this model beside it.', id: 'glbimport-duplicate', type: 'button', textContent: 'Duplicate' });
    duplicate.addEventListener('click', () => {
      const id = nextId(), x = item.position[0] + size[0] + 0.5;
      if (apply([{ id, model: item.model, position: [r2(Math.min(1000, x)), item.position[1], item.position[2]], ...(item.rotationY === undefined ? {} : { rotationY: item.rotationY }), ...(item.origin ? { origin: item.origin } : {}), ...(item.clip === undefined ? {} : { clip: item.clip }), scale }], `Copied ${item.model.name}.`)) app.select('build', id);
    });
    const remove = el('button', { tip: 'Removes this model from the scene.', id: 'glbimport-delete', type: 'button', textContent: 'Delete' });
    remove.addEventListener('click', () => { const r = app.removeSelected(); tell(r.ok, r.message); });
    detail.append(el('div', { className: 'bar' }, field('Height (m)', height), field('Scale (times)', times), field('Turn (degrees)', turn)),
      el('div', { className: 'bar' }, field('Stands in for', stand), ...(movement ? [field('Movement', movement)] : [])), el('div', { className: 'bar' }, duplicate, remove));
    if (focus) document.getElementById(focus)?.focus();
  }

  function redraw() { if (scene.userData.recording) return; draw(); drawList(); drawDetail(); }
  app.subscribe(redraw);
  redraw();
  root.dataset.mounted = 'true';

  const hits = new THREE.Raycaster();
  return {
    pick(raycaster) {
      hits.set(raycaster.ray.origin, raycaster.ray.direction); hits.camera = camera;
      let best = null;
      for (const { item, holder } of objs.values()) {
        const hit = hits.intersectObject(holder, true).find((h) => h.object.isMesh);
        if (hit && (!best || hit.distance < best.distance)) best = { id: item.id, distance: hit.distance };
      }
      return best;
    },
    isModelItem,
  };
}
