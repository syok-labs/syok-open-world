// Mesh Maker: turns the points of a splat file from your own device into a coloured surface and saves it as a .glb. Nothing is uploaded.
import { offTip } from './src/editor/shell.mjs';
import { el, icon, iconButton, download, openSplatFile, createStage } from './splat-stage.js';
import { buildMesh, meshScene, boundsOf, boxFromShares, suggestCell, TARGETS, MAX_SMOOTH } from './src/meshmaker.mjs';
import { meshName, sizeText } from './src/splatview.mjs';
import { sceneToGlb } from './src/glb.mjs';

const ACCEPT = '.ply,.splat,.spz';
const HELP = {
  interior: 'Rooms, corridors and other enclosed places, seen from inside.',
  exterior: 'A scene seen from around it, looking inward.',
  object: 'One thing, such as a chair or a statue, seen from all sides.',
};
const WHOLE = { x: [0, 1], y: [0, 1], z: [0, 1] };

export function mountPage({ root, frame }) {
  let stage = null, stageNote = '', file = null, made = null, loadRun = 0, meshObject = null, boxObject = null, busy = false;
  let shares = structuredClone(WHOLE);

  const input = el('input', { id: 'mm-file', type: 'file', accept: ACCEPT, hidden: true });
  input.dataset.tip = 'Choose a 3D scan file from your computer.';
  const dropText = el('span', { id: 'mm-drop-text', textContent: 'Choose or drop SPZ, PLY or SPLAT' });
  const drop = el('button', { id: 'mm-drop', type: 'button', className: 'mm-drop' }, icon('up', 24), dropText);
  drop.dataset.tip = 'Choose a 3D scan file from your computer.';

  const cards = el('div', { className: 'mm-cards' }, ...Object.entries(TARGETS).map(([key, t]) => {
    const radio = el('input', { id: `mm-target-${key}`, type: 'radio', name: 'mm-target', value: key, checked: key === 'interior' });
    radio.dataset.tip = `Says the scan is: ${HELP[key]}`;
    radio.addEventListener('change', stale);
    return el('label', { className: 'mm-card' }, el('b', { textContent: t.text }), el('small', { textContent: HELP[key] }), radio);
  }));
  cards.setAttribute('role', 'radiogroup'); cards.setAttribute('aria-label', 'What are you meshing?');

  const num = (id, props, label, tip) => { const n = el('input', { id, type: 'number', ...props }); n.dataset.tip = tip; n.addEventListener('input', stale); return el('label', { className: 'mm-field' }, el('span', { textContent: label }), n); };
  const cellRow = num('mm-cell', { min: 0.0001, step: 'any', value: 0.25 }, 'Cell size (the file\'s units; metres if the splat is to scale)', 'Smaller cells give finer detail and take longer.');
  const minRow = num('mm-min', { min: 1, max: 1000, step: 1, value: 2 }, 'Points in a cell to count it as solid', 'Raise this to leave out stray faint points.');
  const smoothRow = num('mm-smooth', { min: 0, max: MAX_SMOOTH, step: 1, value: 3 }, `Smoothing passes (0 to ${MAX_SMOOTH})`, 'Rounds off the blocky edges of the shape.');
  const cellIn = cellRow.querySelector('input'), minIn = minRow.querySelector('input'), smoothIn = smoothRow.querySelector('input');
  const summary = el('summary', {}, icon('chevron', 14), el('span', { textContent: 'Advanced' }));
  summary.dataset.tip = 'Opens finer settings for how the shape is made.';
  const flip = el('input', { id: 'mm-flip', type: 'checkbox' });
  flip.dataset.tip = 'Flips a scan that appears upside down.';
  const advanced = el('details', { id: 'mm-advanced', className: 'mm-advanced' }, summary,
    cellRow, minRow, smoothRow, el('label', { className: 'mm-check' }, flip, el('span', { textContent: 'Turn upside down (many photo-trained splats are)' })));

  const whole = el('input', { id: 'mm-area-whole', type: 'radio', name: 'mm-area', checked: true }), boxed = el('input', { id: 'mm-area-box', type: 'radio', name: 'mm-area' });
  whole.dataset.tip = 'Uses every point of the scan.'; boxed.dataset.tip = 'Uses only the points inside a box you set.';
  const sliderBox = el('div', { id: 'mm-sliders', className: 'mm-sliders', hidden: true });
  const sliders = {};
  for (const axis of ['x', 'y', 'z']) {
    sliders[axis] = [0, 1].map((end) => {
      const s = el('input', { id: `mm-box-${axis}${end}`, type: 'range', min: 0, max: 100, step: 1, value: end * 100 });
      s.setAttribute('aria-label', `Box ${axis} ${end ? 'to' : 'from'}`);
      s.dataset.tip = `Moves the ${end ? 'far' : 'near'} side of the box along ${axis}.`;
      s.addEventListener('input', () => { shares[axis][end] = Number(s.value) / 100; drawBox(); stale(); });
      return s;
    });
    sliderBox.append(el('label', {}, el('span', { textContent: axis }), ...sliders[axis]));
  }
  for (const r of [whole, boxed]) r.addEventListener('change', () => { sliderBox.hidden = !boxed.checked; drawBox(); stale(); });

  const create = el('button', { id: 'mm-create', type: 'button', className: 'mm-create', textContent: 'Create mesh', disabled: true });
  create.dataset.tip = 'Builds the solid shape from your scan.';
  const note = el('p', { id: 'mm-status', className: 'mm-note' });
  note.setAttribute('role', 'status'); note.setAttribute('aria-live', 'polite');

  const panel = el('div', { id: 'mm-panel', className: 'mm-panel' },
    el('div', { className: 'mm-scroll' },
      el('h3', { textContent: 'Splat' }), drop, input,
      el('h3', { textContent: 'What are you meshing?' }), cards, advanced,
      el('h3', { textContent: 'Choose the area to mesh' }), el('small', { textContent: 'Mesh the whole scene, or mark a region with a box.' }),
      el('div', { className: 'mm-areas' }, el('label', {}, whole, el('span', { textContent: 'Whole scene' })), el('label', {}, boxed, el('span', { textContent: 'A box' }))),
      sliderBox,
      el('small', { id: 'mm-honest', textContent: 'The result is a surface made from where the splat\'s points sit, coloured from those points. It is not a photo-real mesh. The download also carries a collision shape for Godot.' })),
    note, create);

  const canvasBox = el('div', { className: 'mm-stage' });
  const panelBtn = iconButton('mm-panel-toggle', 'panel', 'Show or hide the settings panel', 'Hides or brings back the settings on the left.', () => {
    panel.hidden = !panel.hidden; panelBtn.setAttribute('aria-expanded', String(!panel.hidden));
  });
  panelBtn.setAttribute('aria-expanded', 'true');
  const check = (id, text, checked, tip) => { const c = el('input', { id, type: 'checkbox', checked }); c.dataset.tip = tip; c.addEventListener('change', showLayers); return [c, el('label', {}, c, el('span', { textContent: text }))]; };
  const [showSplat, showSplatRow] = check('mm-show-splat', 'Faint splat behind the mesh', true, 'Shows the scan faintly behind the new shape.');
  const [wire, wireRow] = check('mm-wire', 'Wireframe', false, 'Draws only the edges of the shape.');
  const fitBtn = el('button', { id: 'mm-reset', type: 'button', textContent: 'Reset the view', disabled: true });
  fitBtn.dataset.tip = 'Moves the camera back to see the whole scan.';
  const viewMenu = el('div', { id: 'mm-view-menu', className: 'mm-menu mm-view-menu', hidden: true }, showSplatRow, wireRow, fitBtn);
  const viewBtn = iconButton('mm-view', 'menu', 'View menu', 'Opens what to show in the view.', () => toggle(viewMenu, viewBtn));
  const dl = el('button', { id: 'mm-download', type: 'button', textContent: 'Download GLB', disabled: true });
  dl.dataset.tip = 'Saves the shape as a 3D model file.';
  const clear = el('button', { id: 'mm-clear', type: 'button', textContent: 'Clear', disabled: true });
  clear.dataset.tip = 'Removes the scan and the shape from this page.';
  const moreMenu = el('div', { id: 'mm-more-menu', className: 'mm-menu mm-more-menu', hidden: true }, dl, clear);
  const moreBtn = iconButton('mm-more', 'dots', 'Mesh menu', 'Opens download and clear.', () => toggle(moreMenu, moreBtn));
  const result = el('p', { id: 'mm-result', className: 'mm-result' });
  const canvas = el('div', { className: 'mm-canvas' }, canvasBox,
    el('div', { className: 'mm-float mm-panel-btn' }, panelBtn), el('div', { className: 'mm-float mm-view-btn' }, viewBtn), el('div', { className: 'mm-float mm-more-btn' }, moreBtn),
    viewMenu, moreMenu, result);
  const split = el('div', { className: 'mm-split' }, panel, canvas);
  root.append(split);

  function toggle(menu, button) { const open = menu.hidden; closeMenus(); menu.hidden = !open; button.setAttribute('aria-expanded', String(open)); }
  function closeMenus() { viewMenu.hidden = true; moreMenu.hidden = true; viewBtn.setAttribute('aria-expanded', 'false'); moreBtn.setAttribute('aria-expanded', 'false'); }
  const tell = (message) => { note.textContent = message; frame.say?.(message); };
  const target = () => cards.querySelector('input:checked').value;
  const crumb = () => frame.setCrumb({ session: file ? file.fileName : 'Untitled session', saved: null }, 'mesh-maker');

  function buttons() {
    offTip(create, busy || !file?.centres, busy ? 'Wait until the mesh is made first.' : 'Choose a scan first.');
    offTip(dl, !made, 'Create the mesh first.'); offTip(clear, !file, 'Choose a scan first.'); offTip(fitBtn, !file, 'Choose a scan first.');
    root.dataset.mesh = made ? (made.stale ? 'stale' : 'current') : 'none';
  }
  /* A setting changed after the mesh was made: the mesh stays, and says it is from the earlier settings. */
  function stale() {
    if (!made || made.stale) return;
    made.stale = true;
    result.textContent += ' Settings changed since: press Create mesh again.';
    buttons();
  }
  function dropMesh() {
    made = null; result.textContent = '';
    if (meshObject) { stage.scene.remove(meshObject); meshObject.geometry.dispose(); meshObject.material.dispose(); meshObject = null; }
    for (const key of ['quads', 'triangles', 'vertices', 'solid', 'coloured']) delete root.dataset[key];
    showLayers();
  }
  function showLayers() {
    if (stage?.splat) { stage.splat.visible = !meshObject || showSplat.checked; stage.splat.opacity = meshObject ? 0.06 : 1; }
    if (meshObject) meshObject.material.wireframe = wire.checked;
  }
  function drawBox() {
    if (!stage) return;
    if (boxObject) { stage.scene.remove(boxObject); boxObject.dispose(); boxObject = null; }
    if (!file || !boxed.checked || !file.centres) return;
    const { THREE } = stage, b = boxFromShares(boundsOf(stage.centres()), shares);
    boxObject = new THREE.Box3Helper(new THREE.Box3(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max)), new THREE.Color('#D97757'));
    stage.scene.add(boxObject);
    root.dataset.box = JSON.stringify(b);
  }

  function ensureStage() {
    if (stage || stageNote) return stage;
    try {
      stage = createStage(canvasBox);
      const { THREE } = stage, sun = new THREE.DirectionalLight(0xffffff, 1.6);
      sun.position.set(2, 3, 4);
      stage.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a877d, 1.4), sun);
    } catch (e) { stageNote = `This browser cannot draw 3D here (WebGL is off or not supported): ${e?.message ?? e}`; }
    return stage;
  }

  async function load(f) {
    const mine = ++loadRun;
    if (!ensureStage()) return tell(stageNote);
    root.dataset.state = 'reading';
    tell(`Reading ${f.name}. The first time also loads the splat renderer (about 2.8 MB, from this site).`);
    const opened = await openSplatFile(f);
    if (mine !== loadRun) return;
    const back = () => { root.dataset.state = file ? 'ready' : 'empty'; };
    if (!opened.ok) { back(); return tell(opened.message); }
    if (!opened.centres) { back(); return tell(`${opened.fileName} cannot be meshed. ${opened.centresNote}`); }
    try {
      if (!(await stage.show(opened))) return;
    } catch (e) { back(); return tell(`Could not draw that file: ${e?.message ?? e}`); }
    dropMesh();
    file = opened; shares = structuredClone(WHOLE); flip.checked = false;
    for (const axis of ['x', 'y', 'z']) sliders[axis].forEach((s, end) => { s.value = String(end * 100); });
    cellIn.value = String(suggestCell(file.centres));
    stage.fit(); drawBox();
    dropText.textContent = `${file.fileName} · ${file.count.toLocaleString('en-US')} points · ${sizeText(file.size)}`;
    root.dataset.state = 'ready'; root.dataset.count = String(file.count); root.dataset.read = String(file.read);
    crumb(); buttons();
    tell(file.read < file.count ? `Loaded. The mesh is made from ${file.read.toLocaleString('en-US')} sampled points (faint ones are left out).` : `Loaded ${file.fileName}. Press Create mesh.`);
  }

  async function makeMesh() {
    if (!file?.centres || busy) return;
    busy = true; buttons(); closeMenus(); tell('Working...');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const task = 'Make mesh', source = file;
    try {
      const centres = stage.centres();
      const options = { target: target(), cell: Number(cellIn.value), minPoints: Number(minIn.value), smooth: Number(smoothIn.value), box: boxed.checked ? boxFromShares(boundsOf(centres), shares) : undefined, colours: source.colours ?? undefined };
      const r = buildMesh(centres, options);
      dropMesh();
      if (!r.ok) { frame.log({ task, status: 'Failed', detail: `${source.fileName}: ${r.message}` }); return tell(r.message); }
      const { THREE } = stage, g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(r.positions, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(r.normals, 3));
      g.setIndex(new THREE.BufferAttribute(Uint32Array.from(r.indices), 1));
      if (r.colours) {   // the file holds screen colours; three.js wants linear light
        const c = new THREE.Color(), out = new Float32Array(r.colours.length);
        for (let i = 0; i < out.length; i += 3) c.setRGB(r.colours[i], r.colours[i + 1], r.colours[i + 2], THREE.SRGBColorSpace).toArray(out, i);
        g.setAttribute('color', new THREE.BufferAttribute(out, 3));
      }
      meshObject = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: r.colours ? 0xffffff : 0xb9b7ae, vertexColors: !!r.colours, roughness: 0.9, side: THREE.DoubleSide }));
      stage.scene.add(meshObject);
      made = { ...r, fileName: source.fileName, stale: false };
      showLayers();
      const text = `${r.quads.toLocaleString('en-US')} faces (${r.triangles.toLocaleString('en-US')} triangles) from ${r.stats.solid.toLocaleString('en-US')} solid cells of ${r.stats.cell}.`;
      result.textContent = `${r.colours ? 'Coloured surface' : 'Surface with no colours (the file has none)'}, not a photo-real mesh: ${text}${r.stats.left ? ` ${r.stats.left.toLocaleString('en-US')} cells apart from the largest part were left out.` : ''}`;
      root.dataset.coloured = String(!!r.colours);
      Object.assign(root.dataset, { quads: String(r.quads), triangles: String(r.triangles), vertices: String(r.vertices), solid: String(r.stats.solid) });
      frame.log({ task, status: 'Succeeded', detail: `${source.fileName}, ${TARGETS[r.stats.target].text}: ${text}` });
      tell('Mesh made. Download it from the menu at the top right.');
    } catch (e) {
      frame.log({ task, status: 'Failed', detail: `${source.fileName}: ${e?.message ?? e}` }); tell(`Could not make the mesh: ${e?.message ?? e}`);
    } finally { busy = false; buttons(); }
  }

  create.addEventListener('click', makeMesh);
  dl.addEventListener('click', () => {
    closeMenus();
    if (!made) return;
    const task = 'Download mesh', name = meshName(made.fileName);
    try {
      const glb = sceneToGlb(meshScene(made, made.fileName));
      download(new Blob([glb], { type: 'model/gltf-binary' }), name);
      frame.log({ task, status: 'Succeeded', detail: `${name}, ${sizeText(glb.length)}` });
      tell(`Saved ${name} (${sizeText(glb.length)})${made.stale ? ', made with the earlier settings' : ''}.`);
    } catch (e) { frame.log({ task, status: 'Failed', detail: `${name}: ${e?.message ?? e}` }); tell(`Could not write the .glb: ${e?.message ?? e}`); }
  });
  clear.addEventListener('click', () => {
    closeMenus(); loadRun++;
    if (stage) { dropMesh(); stage.remove(); file = null; drawBox(); }
    dropText.textContent = 'Choose or drop SPZ, PLY or SPLAT';
    root.dataset.state = 'empty'; delete root.dataset.count;
    crumb(); buttons(); tell('Cleared.');
  });
  fitBtn.addEventListener('click', () => { closeMenus(); stage.fit(); });
  flip.addEventListener('change', () => { if (!file) return; stage.setFlip(flip.checked); dropMesh(); stage.fit(); drawBox(); buttons(); });

  drop.addEventListener('click', () => input.click());
  input.addEventListener('change', () => { const f = input.files?.[0]; input.value = ''; if (f) load(f); });
  split.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('mm-over'); });
  split.addEventListener('dragleave', () => drop.classList.remove('mm-over'));
  split.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('mm-over'); const f = e.dataTransfer?.files?.[0]; if (f) load(f); });
  canvasBox.addEventListener('pointerdown', closeMenus);
  document.addEventListener('keydown', (e) => { if (!root.hidden && e.key === 'Escape') closeMenus(); });
  root.dataset.state = 'empty';
  buttons(); crumb();
}
