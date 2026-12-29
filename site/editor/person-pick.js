// "Use my own 3D person": the row in a cast person's card. A model already in the world or the Library is chosen, or a .glb, .gltf, .fbx or .zip
// is opened the same way "Import my model" opens it (nothing is uploaded). If the skeleton maker cannot tell which way the figure faces, four
// small pictures ask. Every change is one set_person_model operation, so one Undo step.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { listModels, getModelFile } from './clipstore.js';
import { loadPerson } from './person-model.js';
import { usedModels, modelClipId } from './src/glbimport.mjs';
import { readFabStamp } from './src/leaving.mjs';
import { readStamp } from './src/sketchfab.mjs';
import { ACCEPT } from './src/modelfiles.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
// per person, kept while the card is made again: the line shown, and the question about its front
const notes = new Map(), asking = new Map();
let busy = false;

// The four sides a figure can face in its own file, and the arrow that points that way on the floor, seen from above.
const SIDES = [[0, '↓'], [90, '→'], [180, '↑'], [270, '←']];
// A small picture of the model from each side, so the person only has to find the one that shows the face.
async function sidePictures(bytes) {
  const loader = new GLTFLoader();
  loader.register((parser) => { parser.textureLoader = new THREE.TextureLoader(parser.options.manager); return { name: 'syok_textures' }; });
  const gltf = await loader.parseAsync(bytes.slice().buffer, ''), canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(96, 128, false);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0xf4f3ee);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 2.4), gltf.scene);
  gltf.scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(gltf.scene, true), mid = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const half = Math.max(size.y, size.x * 4 / 3, size.z * 4 / 3) * 0.55, far = half * 6;
  const camera = new THREE.OrthographicCamera(-half * 0.75, half * 0.75, half, -half, far / 100, far * 3);
  const out = SIDES.map(([deg]) => {
    const a = (deg * Math.PI) / 180;
    camera.position.set(mid.x + Math.sin(a) * far, mid.y, mid.z + Math.cos(a) * far); camera.lookAt(mid);
    renderer.render(scene, camera);
    return canvas.toDataURL('image/png');
  });
  gltf.scene.traverse((o) => { o.geometry?.dispose(); for (const m of [o.material].flat().filter(Boolean)) m.dispose(); });
  renderer.dispose(); renderer.forceContextLoss();
  return out;
}

export function personPickBox({ app, member, entry, models, tell }) {
  const id = member.id, label = member.name ?? id;
  const box = el('fieldset', { id: 'person-own-box', className: 'panel' }, el('legend', { textContent: `Use my own 3D person` }));
  const line = el('p', { id: 'person-own-note', className: 'note', role: 'status' });
  const apply = (fields, message) => {
    notes.set(id, message);
    try { app.nlStore().apply([{ op: 'set_person_model', id, ...fields }], { internal: true }); tell(true, message); }
    catch (e) { notes.set(id, e.message.replace(/^operation \d+: /, '')); tell(false, notes.get(id)); line.textContent = notes.get(id); }
  };
  const say = (ok, message) => { notes.set(id, message); tell(ok, message); document.getElementById('person-own-note')?.replaceChildren(message); };

  // Checks that this kept file can stand and move as a person, then uses it. facing: only when the person has said.
  async function use(hash, info, facing) {
    say(true, `Looking at ${info.name}...`);
    const person = await loadPerson(hash, { height: entry?.look.height, facing });
    if (!person.ok) {
      if (!person.needFacing) return say(false, person.message);
      const blob = await getModelFile(modelClipId(hash));
      asking.set(id, { hash, info, pictures: await sidePictures(new Uint8Array(await blob.arrayBuffer())).catch(() => []) });
      say(true, 'Which way is the front? Press the picture that shows the face.');
      return draw();
    }
    person.dispose(); asking.delete(id);
    const moves = person.how === 'own bones' ? 'It moves with its own bones.' : 'A skeleton was made for it.';
    apply({ model: hash, ...info, ...(facing === undefined ? {} : { facing }) }, `${label} is now ${info.name}. ${moves} "Back to the simple figure" undoes this.`);
  }
  const run = async (job) => {
    if (busy) return say(false, 'One moment: the last model is still being looked at.');
    busy = true;
    try { await job(); } catch (e) { say(false, `That model could not be used: ${e.message}`); } finally { busy = false; }
  };

  const select = el('select', { id: 'person-own-list', tip: 'Choose a 3D model you brought in before.' }, el('option', { value: '', textContent: 'Choose one of my models' }));
  const file = el('input', { id: 'person-own-file', type: 'file', multiple: true, hidden: true, accept: `${ACCEPT},.zip,model/gltf-binary,model/gltf+json`, tip: 'Choose a model file, with its pictures if any.' });
  const open = el('button', { id: 'person-own-open', type: 'button', textContent: 'Open a 3D file', tip: 'Brings in a .glb, .gltf, .fbx or .zip file.' });
  const back = el('button', { id: 'person-own-back', type: 'button', textContent: 'Back to the simple figure', hidden: !member.model, tip: 'Removes your model from this person only.' });
  const front = el('div', { id: 'person-own-front', className: 'bar' });
  Object.assign(front.style, { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' });

  // the world's own models first, then everything else kept in the Library of this browser
  const known = new Map();
  for (const m of usedModels(app.nlStore().getWorld())) if (!known.has(m.model.hash)) known.set(m.model.hash, { name: m.model.name, size: m.model.size, origin: m.origin });
  for (const [hash, m] of known) select.append(el('option', { value: hash, textContent: m.name }));
  const here = new Set([...known.keys()].map(modelClipId));
  listModels().then((list) => { for (const c of list) if (!here.has(c.id)) select.append(el('option', { value: c.id, textContent: c.name })); if (member.model) select.value = member.model; }, () => {});
  select.value = member.model ?? '';

  select.addEventListener('change', () => run(async () => {
    const v = select.value; if (!v) return;
    if (known.has(v)) { const { name, size, origin } = known.get(v); return use(v, { name, ...(size ? { size } : {}), ...(origin ? { origin } : {}) }); }
    // a Library file: its full fingerprint is worked out from the file, and the marks written inside it come with it
    const blob = await getModelFile(v); if (!blob) return say(false, 'That file is not in this browser any more.');
    const bytes = new Uint8Array(await blob.arrayBuffer()), hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const origin = readStamp(bytes) ?? readFabStamp(bytes);
    await use(hash, { name: select.selectedOptions[0].textContent.slice(0, 120), size: bytes.length, ...(origin ? { origin } : {}) });
  }));
  open.addEventListener('click', () => file.click());
  file.addEventListener('change', () => { const files = [...file.files]; file.value = ''; if (files.length) run(async () => {
    if (!app.takeModelFiles) return say(false, 'Models can be brought in once the 3D view is running.');
    say(true, `Reading ${files[0].name}...`);
    const got = await app.takeModelFiles(files);
    if (!got.ok) return say(false, got.message);
    models.retry();
    await use(got.model.hash, { name: got.model.name, size: got.model.size, ...(got.origin ? { origin: got.origin } : {}) });
  }); });
  back.addEventListener('click', () => { asking.delete(id); apply({ model: null }, `${label} is the simple figure again.`); });

  function draw() {
    const ask = asking.get(id);
    front.replaceChildren(...(ask ? SIDES.map(([deg, arrow], i) => {
      const b = el('button', { id: `person-own-front-${deg}`, type: 'button', tip: 'Says the face is seen from this side.' });
      if (ask.pictures[i]) b.append(el('img', { src: ask.pictures[i], width: 72, height: 96, alt: `The model seen from side ${i + 1}` }), el('br'));
      b.append(`${arrow} Front is this way`);
      b.addEventListener('click', () => run(() => use(ask.hash, ask.info, deg)));
      return b;
    }) : []));
  }
  draw();
  const state = member.model && entry ? models.get(entry) : null;
  line.textContent = state && state.state !== 'ready' ? state.message : notes.get(id) ?? (member.model ? `Now: ${member.modelInfo?.name ?? 'your 3D model'}. It does the same movements as the simple figure.` : 'A standing person with arms held a little away from the body works best. It stays in this browser.');
  box.append(el('div', { className: 'bar' }, el('label', { textContent: 'My models' }, select), open, file, back), front, line);
  return box;
}
