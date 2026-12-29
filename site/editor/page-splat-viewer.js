// Splat Viewer: look at a splat file from your own device, frame a picture of it and save it as a PNG. Nothing is uploaded.
import { el, icon, iconButton, download, openSplatFile, createStage } from './splat-stage.js';
import { boxFromShares } from './src/meshmaker.mjs';
import { makeHistory, BACKGROUNDS, ASPECTS, frameRect, pictureName, sizeText } from './src/splatview.mjs';
import { makeSaved, savedName } from './src/splatsave.mjs';
import { readFailure } from './src/splatlayer.mjs';

const ACCEPT = '.ply,.splat,.spz';
const WHOLE = { x: [0, 1], y: [0, 1], z: [0, 1] };

export function mountPage({ root, frame }) {
  let stage = null, stageNote = '', file = null, picked = null, loadRun = 0;
  let view = { bg: 'white', gizmo: false, flip: false, crop: null }, mode = 'view', bgPicked = false;   // until one is picked, a scan opens on black, which scans are trained against

  const canvasBox = el('div', { className: 'sv-stage' });
  const input = el('input', { id: 'sv-file', type: 'file', accept: ACCEPT, hidden: true });
  input.dataset.tip = 'Choose a 3D scan file from your computer.';
  const drop = el('button', { id: 'sv-drop', type: 'button', className: 'sv-card' }, icon('up', 26), el('strong', { textContent: 'Drop or click a splat' }), el('small', { textContent: 'SPZ · PLY · SPLAT' }), el('small', { id: 'sv-limits', textContent: 'Up to 500 MB and 3,000,000 points.' }));
  drop.dataset.tip = 'Choose a 3D scan file from your computer.';
  const status = el('p', { id: 'sv-status', className: 'sv-status' });
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const guide = el('div', { id: 'sv-guide', className: 'sv-guide', hidden: true });

  const undo = iconButton('sv-undo', 'undo', 'Undo the last view change', 'Goes back to how the view was before.', () => step(history.undo()));
  const redo = iconButton('sv-redo', 'redo', 'Redo the view change', 'Puts the undone view change back.', () => step(history.redo()));
  const modeBtn = (id, name, label, key, value, tip) => {
    const b = el('button', { id, type: 'button' }, icon(name, 15), el('span', { textContent: label }), el('i', { textContent: key }));
    b.dataset.tip = tip;
    b.addEventListener('click', () => setMode(value));
    return b;
  };
  const viewBtn = modeBtn('sv-mode-view', 'eye', 'View', '1', 'view', 'Look around the scan freely.'), picBtn = modeBtn('sv-mode-picture', 'camera', 'Picture', '2', 'picture', 'Frame and save a picture of the scan.');

  const bgMenu = el('div', { id: 'sv-bg-menu', className: 'sv-menu sv-bg-menu', hidden: true }, ...Object.entries(BACKGROUNDS).map(([key, b]) => {
    const item = el('button', { id: `sv-bg-${key}`, type: 'button' }, el('span', { className: `sv-swatch sv-sw-${key}` }), el('span', { textContent: b.text }));
    item.dataset.tip = `Puts a ${b.text.toLowerCase()} backdrop behind the scan.`;
    item.addEventListener('click', () => { bgPicked = true; change({ bg: key }); closeMenus(); });
    return item;
  }));
  const bgBtn = iconButton('sv-bg', 'palette', 'Background colour', 'Chooses the colour behind the scan.', () => toggleMenu(bgMenu, bgBtn));
  const gizmoBtn = iconButton('sv-gizmo', 'gizmo', 'Axes marker: x red, y green, z blue', 'Shows coloured arrows for the three directions.', () => change({ gizmo: !view.gizmo }));
  const cropBtn = iconButton('sv-crop', 'lasso', 'Crop box: hide points outside a box', 'Hides stray points outside a box you set.', () => { change({ crop: view.crop ? null : structuredClone(WHOLE) }); });
  const shotBtn = iconButton('sv-shot', 'video', 'Save picture', 'Saves what you see as a picture file.', () => savePicture());
  const resetBtn = iconButton('sv-reset', 'target', 'Reset the view; press again to see the whole scan', 'Goes back to the first view; press again for everything.', () => reset());
  const fullBtn = iconButton('sv-full', 'expand', 'Full screen', 'Fills the whole screen with the view.', () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    wrap.requestFullscreen?.().catch(() => tell('This browser did not allow full screen.'));
  });
  if (!document.fullscreenEnabled) { fullBtn.disabled = true; fullBtn.title = 'This browser has no full screen'; }

  const cropPanel = el('div', { id: 'sv-crop-panel', className: 'sv-panel sv-crop-panel', hidden: true }, el('strong', { textContent: 'Crop box' }));
  const sliders = {};
  for (const axis of ['x', 'y', 'z']) {
    sliders[axis] = [0, 1].map((end) => {
      const s = el('input', { id: `sv-crop-${axis}${end}`, type: 'range', min: 0, max: 100, step: 1, value: end * 100 });
      s.setAttribute('aria-label', `Crop ${axis} ${end ? 'to' : 'from'}`);
      s.dataset.tip = `Moves the ${end ? 'far' : 'near'} side of the crop along ${axis}.`;
      s.addEventListener('input', () => {
        const next = structuredClone(view.crop ?? WHOLE); next[axis][end] = Number(s.value) / 100; view = { ...view, crop: next }; apply();
      });
      s.addEventListener('change', commit);
      return s;
    });
    cropPanel.append(el('label', {}, el('span', { textContent: axis }), ...sliders[axis]));
  }
  const flip = el('input', { id: 'sv-flip', type: 'checkbox' });
  flip.dataset.tip = 'Flips a scan that appears upside down.';
  flip.addEventListener('change', () => { change({ flip: flip.checked }); stage.openView(); commit(); });

  const info = el('span', { id: 'sv-info' });
  const chip = el('div', { id: 'sv-chip', className: 'sv-panel sv-chip', hidden: true }, info, el('label', {}, flip, el('span', { textContent: ' Upside down' })));

  const aspect = el('select', { id: 'sv-aspect' }, ...[['whole', 'Whole view'], ['wide', '16 : 9'], ['square', 'Square'], ['tall', '9 : 16']].map(([value, textContent]) => el('option', { value, textContent })));
  aspect.setAttribute('aria-label', 'Picture shape');
  aspect.dataset.tip = 'Chooses how wide or tall the picture is.';
  aspect.addEventListener('change', () => drawGuide());
  const save = el('button', { id: 'sv-save', type: 'button', className: 'sv-primary', textContent: 'Save picture' });
  save.dataset.tip = 'Saves the framed picture to your computer.';
  save.addEventListener('click', () => savePicture());
  const picBar = el('div', { id: 'sv-picture-bar', className: 'sv-panel sv-picture-bar', hidden: true }, el('label', {}, el('span', { textContent: 'Shape ' }), aspect), save);

  const openScene = el('button', { id: 'sv-open-scene', type: 'button', textContent: 'Open in Scene Builder' });
  openScene.dataset.tip = 'Puts this scan into your world.';
  const saveSpz = el('button', { id: 'sv-save-spz', type: 'button', textContent: 'Save as SPZ' });
  saveSpz.dataset.tip = 'Downloads the scan as you see it.';
  const savePly = el('button', { id: 'sv-save-ply', type: 'button', textContent: 'Save as PLY' });
  savePly.dataset.tip = 'Downloads the scan for other 3D programs.';
  const another = el('button', { id: 'sv-another', type: 'button', textContent: 'Load another file' });
  another.dataset.tip = 'Picks a different scan file.';
  const closeFile = el('button', { id: 'sv-close', type: 'button', textContent: 'Close this file' });
  closeFile.dataset.tip = 'Removes the scan from this page.';
  const moreMenu = el('div', { id: 'sv-more-menu', className: 'sv-menu sv-more-menu', hidden: true }, openScene, saveSpz, savePly, another, closeFile);
  const moreBtn = iconButton('sv-more', 'dots', 'File menu', 'Opens what you can do with this file.', () => toggleMenu(moreMenu, moreBtn));
  const more = el('div', { className: 'sv-float sv-more', hidden: true }, moreBtn);

  const wrap = el('div', { className: 'sv-canvas' }, canvasBox, guide,
    el('div', { className: 'sv-float sv-left' }, undo, redo),
    el('div', { className: 'sv-pill' }, viewBtn, picBtn),
    el('div', { className: 'sv-right' }, el('div', { className: 'sv-float' }, bgBtn), el('div', { className: 'sv-float' }, gizmoBtn, cropBtn, shotBtn, resetBtn), el('div', { className: 'sv-float' }, fullBtn)),
    bgMenu, cropPanel, drop, chip, picBar, more, moreMenu, status, input);
  root.append(wrap);

  const history = makeHistory(snapshot());
  function snapshot() {
    return { ...view, position: stage ? stage.camera.position.toArray().map((v) => +v.toFixed(5)) : null, target: stage ? stage.controls.target.toArray().map((v) => +v.toFixed(5)) : null };
  }
  let fade = 0;
  const tell = (message) => {
    status.textContent = message; status.classList.remove('sv-quiet'); frame.say?.(message);
    clearTimeout(fade); fade = setTimeout(() => status.classList.add('sv-quiet'), 6000);   /* so it does not sit on top of the splat */
  };
  const mark = () => { wrap.dataset.view = JSON.stringify({ ...snapshot(), up: stage && file ? stage.up() : null }); };
  /* First press: the view the scan opened with. Pressed while already there: the whole scan from outside. */
  function reset() {
    const before = snapshot();
    stage.openView();
    const there = JSON.stringify(snapshot()) === JSON.stringify(before);
    if (there) stage.fit();
    commit();
    tell(there ? 'Showing the whole scan.' : 'View reset.');
  }
  function commit() { history.push(snapshot()); mark(); buttons(); }
  function change(patch) { view = { ...view, ...patch }; apply(); commit(); }
  function step(state) {
    if (!state) return;
    const { position, target, ...rest } = state;
    view = rest; apply();
    if (position && stage) { stage.camera.position.set(...position); stage.controls.target.set(...target); stage.controls.update(); }
    mark(); buttons();
  }
  function apply() {
    wrap.dataset.bg = view.bg;
    if (stage) {
      stage.setFlip(view.flip);
      stage.setAxes(view.gizmo);
      stage.setCrop(file && view.crop ? boxFromShares(stage.bounds(0), view.crop) : null);
    }
    flip.checked = view.flip;
    gizmoBtn.setAttribute('aria-pressed', String(view.gizmo));
    cropBtn.setAttribute('aria-pressed', String(!!view.crop));
    cropPanel.hidden = !(file && view.crop);
    if (view.crop) for (const axis of ['x', 'y', 'z']) sliders[axis].forEach((s, end) => { s.value = String(Math.round(view.crop[axis][end] * 100)); });
    for (const key of Object.keys(BACKGROUNDS)) bgMenu.querySelector(`#sv-bg-${key}`).setAttribute('aria-pressed', String(key === view.bg));
  }
  function buttons() {
    undo.disabled = !history.canUndo; redo.disabled = !history.canRedo;
    for (const b of [gizmoBtn, cropBtn, shotBtn, resetBtn]) { b.disabled = !file; }
  }
  function toggleMenu(menu, button) {
    const open = menu.hidden;
    closeMenus();
    menu.hidden = !open; button.setAttribute('aria-expanded', String(open));
  }
  function closeMenus() { bgMenu.hidden = true; moreMenu.hidden = true; bgBtn.setAttribute('aria-expanded', 'false'); moreBtn.setAttribute('aria-expanded', 'false'); }

  function setMode(next) {
    mode = next;
    viewBtn.setAttribute('aria-pressed', String(mode === 'view')); picBtn.setAttribute('aria-pressed', String(mode === 'picture'));
    picBar.hidden = !(mode === 'picture' && file);
    if (mode === 'picture' && !file) tell('Load a splat first, then frame your picture.');
    drawGuide();
  }
  const rectNow = () => frameRect(canvasBox.clientWidth, canvasBox.clientHeight, mode === 'picture' ? ASPECTS[aspect.value] : null, 24);
  function drawGuide() {
    const on = mode === 'picture' && !!file;
    guide.hidden = !on;
    if (!on) return;
    const r = rectNow();
    Object.assign(guide.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` });
  }
  new ResizeObserver(drawGuide).observe(canvasBox);

  function savePicture() {
    if (!file || !stage) return;
    const task = 'Save splat picture';
    try {
      stage.render();
      const r = rectNow(), k = stage.canvas.width / canvasBox.clientWidth;
      const out = el('canvas', { width: Math.max(1, Math.round(r.width * k)), height: Math.max(1, Math.round(r.height * k)) }), g = out.getContext('2d');
      const bg = BACKGROUNDS[view.bg];
      if (bg.stops) { const fill = g.createLinearGradient(0, 0, 0, out.height); bg.stops.forEach((c, i) => fill.addColorStop(i, c)); g.fillStyle = fill; } else g.fillStyle = bg.color;
      g.fillRect(0, 0, out.width, out.height);
      g.drawImage(stage.canvas, Math.round(r.x * k), Math.round(r.y * k), out.width, out.height, 0, 0, out.width, out.height);
      const name = pictureName(file.fileName);
      out.toBlob((blob) => {
        if (!blob) { frame.log({ task, status: 'Failed', detail: name }); return tell('The browser could not make the picture.'); }
        download(blob, name);
        frame.log({ task, status: 'Succeeded', detail: `${name}, ${out.width} x ${out.height} px` });
        tell(`Saved ${name} (${out.width} x ${out.height} px).`);
      }, 'image/png');
    } catch (e) { frame.log({ task, status: 'Failed', detail: String(e?.message ?? e) }); tell(`Could not save the picture: ${e?.message ?? e}`); }
  }

  // The scan as shown here (levelled, upside down or not, cut to the crop box). When your world holds this same scan, its size and place go on too.
  async function saveScan(to) {
    closeMenus();
    if (!file || !stage?.spark) return;
    const task = 'Save scan file', name = savedName(file.fileName, to), mine = file;
    const seen = { quaternion: stage.splat.quaternion.toArray(), crop: view.crop ? boxFromShares(stage.bounds(0), view.crop) : null };
    tell(`Making the .${to} file\u2026`);
    try {
      const place = document.getElementById('captured-panel')?.placementFor?.(mine.fileName, mine.count) ?? null;
      const made = await makeSaved(stage.spark.transcodeSpz, { bytes: mine.bytes.slice(), fileName: mine.fileName, to, view: seen, place });
      download(new Blob([made.bytes]), name);
      const how = `${made.count.toLocaleString('en-US')} points${seen.crop ? ', cut to the crop box' : ''}${place ? ", with your world's level, size and place" : ', levelled as you see it'}`;
      frame.log({ task, status: 'Succeeded', detail: `${name}, ${how}` });
      tell(`Saved ${name}: ${how}.`);
    } catch (e) { frame.log({ task, status: 'Failed', detail: String(e?.message ?? e) }); tell(`Could not save it: ${e?.message ?? e}`); }
  }
  saveSpz.addEventListener('click', () => saveScan('spz'));
  savePly.addEventListener('click', () => saveScan('ply'));

  function ensureStage() {
    if (stage || stageNote) return stage;
    try {
      stage = createStage(canvasBox);
      let wheel = 0;
      stage.controls.addEventListener('end', () => { clearTimeout(wheel); wheel = setTimeout(commit, 250); });
    } catch (e) { stageNote = `This browser cannot draw 3D here (WebGL is off or not supported): ${e?.message ?? e}`; }
    return stage;
  }
  const crumb = () => frame.setCrumb({ session: file ? file.fileName : 'Untitled session', saved: null }, 'splat-viewer');

  async function load(f) {
    const mine = ++loadRun;
    closeMenus();
    if (!ensureStage()) return tell(stageNote);
    root.dataset.state = 'reading';
    tell(`Reading ${f.name}. The first time also loads the splat renderer (about 2.8 MB, from this site).`);
    const opened = await openSplatFile(f);
    if (mine !== loadRun) return;
    if (!opened.ok) { root.dataset.state = file ? 'ready' : 'empty'; return tell(opened.message); }
    try {
      if (!(await stage.show(opened))) return;
    } catch (e) { root.dataset.state = file ? 'ready' : 'empty'; return tell(`Could not draw that file. ${readFailure(e)}`); }
    file = opened; picked = f;
    view = { ...view, flip: false, crop: null, ...(bgPicked ? {} : { bg: 'black' }) };
    apply();
    const inside = stage.level();
    stage.openView();
    history.reset(snapshot()); mark();
    drop.hidden = true; chip.hidden = false; more.hidden = false;
    info.textContent = `${file.fileName} · ${file.count.toLocaleString('en-US')} points · ${sizeText(file.size)}`;
    root.dataset.state = 'ready'; root.dataset.count = String(file.count);
    crumb(); buttons(); setMode(mode);
    tell(inside ? `Loaded ${file.fileName}. You are inside it: drag to turn, scroll to move closer. Upside down? Tick the box.` : `Loaded ${file.fileName}. It is not wide and flat, so you see it whole. Drag to turn, scroll to zoom.`);
  }
  function unload() {
    loadRun++; stage?.remove();
    file = null; picked = null; view = { ...view, flip: false, crop: null };
    apply(); history.reset(snapshot()); closeMenus();
    drop.hidden = false; chip.hidden = true; more.hidden = true; info.textContent = '';
    root.dataset.state = 'empty'; delete root.dataset.count;
    crumb(); buttons(); setMode('view'); tell('Closed the file.');
  }

  drop.addEventListener('click', () => input.click());
  another.addEventListener('click', () => { closeMenus(); input.click(); });
  closeFile.addEventListener('click', unload);
  input.addEventListener('change', () => { const f = input.files?.[0]; input.value = ''; if (f) load(f); });
  wrap.addEventListener('dragover', (e) => { e.preventDefault(); wrap.classList.add('sv-over'); });
  wrap.addEventListener('dragleave', () => wrap.classList.remove('sv-over'));
  wrap.addEventListener('drop', (e) => { e.preventDefault(); wrap.classList.remove('sv-over'); const f = e.dataTransfer?.files?.[0]; if (f) load(f); });
  canvasBox.addEventListener('pointerdown', closeMenus);
  document.addEventListener('keydown', (e) => {
    if (root.hidden || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName)) return;
    if (e.key === '1') setMode('view'); else if (e.key === '2') setMode('picture'); else if (e.key === 'Escape') closeMenus();
  });

  /* The Scene Builder's Captured panel takes the same file object through its own file box, so it checks and loads it as if picked there. */
  openScene.addEventListener('click', async () => {
    closeMenus();
    if (!picked) return;
    await frame.whenApp();
    const box = document.getElementById('captured-file');
    if (!box) return tell('The Scene Builder is not ready for this file.');
    const dt = new DataTransfer(); dt.items.add(picked);
    box.files = dt.files;
    box.dataset.flip = String(!!stage?.flipped);   // what is seen here is what arrives there
    box.dispatchEvent(new Event('change', { bubbles: true }));
    frame.log({ task: 'Open splat in Scene Builder', status: 'Started', detail: picked.name });
    frame.navigate('scene-builder');
    frame.say?.(`Sent ${picked.name} to the Captured place panel in Scene Builder.`);
  });

  root.dataset.state = 'empty';
  setMode('view'); apply(); buttons(); crumb();
}
