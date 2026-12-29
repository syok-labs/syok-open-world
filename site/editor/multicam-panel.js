// Scene Builder package P3 (browser layer): every camera of the scene side by side, cut between them with keys 1 to 9, and the cut track.
// Each tile is drawn from the same scene by the page's own renderer into a small corner of its canvas (which the open view covers), only while
// this view is open, with the Look the view has (its own pipeline, ./finish.js), and copied into the tile's own picture. The canvas itself is never resized, so the page layout does not move. The scene's clock is the Shoot panel's preview (#shoot-scrub and #shoot-play), so the cast moves exactly as in the preview.
// All logic and every world change is in ./src/multicam.mjs: one press = one set_cut_list operation = one Undo step.
import { offTip } from './src/editor/shell.mjs';
import * as THREE from 'three';
import { MAX_VIEWS, keyIndex, viewCameras, cutTrack, cutIndexAt, durationOf, snapTime, cutAt, setCutCamera, moveCutStart, removeCut, autoCutOps } from './src/multicam.mjs';
import { rigPose } from './src/camrig.mjs';

export const TILE_W = 320, TILE_H = 180;   // the most pixels one camera is drawn with
const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const btn = (id, text, tip, extra = {}) => el('button', { id, tip, type: 'button', textContent: text, ...extra });
const secs = (n) => `${(Math.round(n * 100) / 100).toFixed(2)} s`;

// mountMulticamPanel({ app, scene, camera, renderer, host, say, invalidate }): mounts into #multicam-panel.
// While active() is true the page calls draw() instead of drawing its own view; draw() never runs while a clip is being recorded.
export function mountMulticamPanel({ app, scene, renderer, say, invalidate }) {
  const root = document.getElementById('multicam-panel'), editor = document.getElementById('editor');
  const none = { active: () => false, draw() {}, views: MAX_VIEWS };
  if (!root || !editor) return none;
  const world = () => app.nlStore().getWorld();
  let open = false, cameras = [], tiles = [], shown = null, reasons = null, draws = 0, liveId = '';

  // ---- the box in the panel column ----
  const openBtn = btn('multicam-open', 'Open Multicam view', 'Shows every camera side by side.');
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Multicam: see all cameras and cut' }),
    el('p', { className: 'note', textContent: `Shows every camera (up to ${MAX_VIEWS}) side by side. While it is open, keys 1 to 9 or a click on a picture cut to that camera at the current time.` }),
    el('div', { className: 'bar' }, openBtn)));

  // ---- the view itself: a light sheet over the 3D view ----
  const play = btn('multicam-play', 'Play', 'Starts or pauses every camera view together.'), scrub = el('input', { tip: 'Slide to move to another moment in the scene.', id: 'multicam-scrub', type: 'range', min: 0, max: 10, step: 0.01, value: 0 }), timeText = el('span', { id: 'multicam-time', className: 'note' });
  scrub.setAttribute('aria-label', 'Time in seconds');
  const undo = btn('multicam-undo', 'Undo', 'Take back the last change.', { title: 'Take back the last change' }), auto = btn('multicam-auto', 'Auto cut', 'Picks the camera changes for you.'), record = btn('multicam-record', 'Record the cut', 'Makes a video that follows your camera changes.', { className: 'primary' }), close = btn('multicam-close', 'Close', 'Goes back to the single camera view.');
  const status = el('p', { id: 'multicam-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const grid = el('div', { id: 'multicam-grid' });
  const bar = el('div', { id: 'multicam-track' }), head = el('div', { id: 'multicam-head' }), strip = el('div', { id: 'multicam-strip' }, bar, head);
  const rows = el('ol', { id: 'multicam-cuts' }); rows.setAttribute('aria-label', 'Cut track');
  const view = el('div', { id: 'multicam-view', hidden: true, tabIndex: -1 },
    el('div', { className: 'mc-top' }, el('h2', { textContent: 'Multicam' }), play, scrub, timeText, undo, auto, record, close),
    status, grid,
    el('h3', { textContent: 'Cut track: which camera is showing' }), strip, rows,
    el('p', { className: 'note', textContent: `Auto cut starts on the widest camera, cuts to the one whose subject is speaking or moving, holds each camera at least 2 seconds, and never cuts between two cameras less than 30 degrees apart. Change anything below; Undo takes back one change.` }));
  view.setAttribute('role', 'region'); view.setAttribute('aria-label', 'Multicam view');
  editor.append(view);
  let under = [];   // what this view switched off while it is open

  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  // The one clock: the Shoot panel's preview time.
  const clock = () => document.getElementById('shoot-scrub');
  const playBtn = () => document.getElementById('shoot-play');
  const now = () => Number(clock()?.value ?? 0);
  const playing = () => scene.userData.previewPlaying?.() === true;
  const seek = (t) => { const s = clock(); if (!s) return; s.value = String(t); s.dispatchEvent(new Event('input', { bubbles: true })); invalidate(); };

  function apply(r) {
    if (!r.ok) { tell(false, r.message); return false; }
    const saved = r.ops.length ? app.setCuts(r.ops[0]) : { ok: true };
    if (!saved.ok) { tell(false, saved.message); return false; }
    tell(true, r.message); invalidate(); return true;
  }
  const cutTo = (i) => {
    const cam = cameras[i];
    if (!cam) { tell(false, `There is no camera ${i + 1}.`); return; }
    apply(cutAt(world(), cam.id, now()));
  };

  // ---- tiles ----
  const nameOf = (id) => { const i = cameras.findIndex((c) => c.id === id); return i < 0 ? (world().layers.shoot.items.find((c) => c.id === id)?.name ?? id) : `${i + 1}. ${cameras[i].name}`; };
  function buildTiles() {
    tiles = cameras.map((c, i) => {
      const canvas = el('canvas', { width: TILE_W, height: TILE_H });
      const lens = el('span', { className: 'mc-lens' }), live = el('span', { className: 'mc-live', textContent: 'Showing' });
      const b = el('button', { type: 'button', className: 'mc-tile', id: `multicam-tile-${i + 1}`, tip: `Switches the video to camera ${i + 1} from this moment.` }, canvas, el('span', { className: 'mc-label' }, el('span', { className: 'mc-key', textContent: String(i + 1) }), el('span', { className: 'mc-name', textContent: c.name }), lens, live));
      b.dataset.camera = c.id;
      b.addEventListener('click', () => cutTo(i));
      return { button: b, canvas, lens, context: canvas.getContext('2d') };
    });
    grid.replaceChildren(...tiles.map((x) => x.button));
    if (!tiles.length) grid.append(el('p', { className: 'note', textContent: 'No cameras yet. Close this, then press "Add camera" or "Starter 3-camera shoot".' }));
  }

  // ---- cut track ----
  function drawTrack() {
    const cuts = cutTrack(world()), d = durationOf(world()), focus = view.contains(document.activeElement) ? document.activeElement.id : null;
    bar.replaceChildren(...cuts.map((c, i) => {
      const n = cameras.findIndex((x) => x.id === c.camera) + 1;
      const s = btn(`multicam-seg-${i}`, n ? String(n) : '·', `Jumps to the part filmed by ${nameOf(c.camera)}.`, { title: `${nameOf(c.camera)}: ${secs(c.start)} to ${secs(c.end)}. Press to go there.` });
      s.style.width = `${((c.end - c.start) / d) * 100}%`; s.dataset.tone = String((n - 1 + 9) % 3);
      s.addEventListener('click', () => seek(c.start));
      return s;
    }));
    rows.replaceChildren(...cuts.map((c, i) => {
      const pick = el('select', { tip: 'Choose which camera this part uses.', id: `multicam-cut-camera-${i}` }, ...cameras.filter((x) => x.keyframes.length).map((x) => el('option', { value: x.id, textContent: nameOf(x.id) })));
      if (![...pick.options].some((o) => o.value === c.camera)) pick.append(el('option', { value: c.camera, textContent: nameOf(c.camera) }));
      pick.value = c.camera; pick.setAttribute('aria-label', `Camera of cut ${i + 1}`);
      pick.addEventListener('change', () => { if (!apply(setCutCamera(world(), i, pick.value))) drawTrack(); });
      const start = el('input', { tip: 'Set when this part begins, in seconds.', id: `multicam-cut-start-${i}`, type: 'number', min: 0, max: d, step: 0.25, value: Math.round(c.start * 1000) / 1000, disabled: i === 0 }); start.setAttribute('aria-label', `Start of cut ${i + 1} in seconds`);
      start.addEventListener('change', () => { if (!apply(moveCutStart(world(), i, start.value === '' ? NaN : Number(start.value)))) drawTrack(); });
      const del = btn(`multicam-cut-remove-${i}`, 'Remove', 'Takes this camera change out of the list.', { disabled: cuts.length === 1 }); if (del.disabled) del.dataset.tip = 'Add a second camera change first, then remove one.';
      if (i === 0) start.dataset.tip = 'The first camera change always starts at zero.'; del.setAttribute('aria-label', `Remove cut ${i + 1}`);
      del.addEventListener('click', () => apply(removeCut(world(), i)));
      const why = reasons?.track === JSON.stringify(cuts) ? reasons.why[i] : '';   // only while the track is still the one Auto cut made
      const li = el('li', {}, pick, el('label', {}, 'from ', start, ' s'), el('span', { className: 'note', textContent: `to ${secs(c.end)}${why ? ` · ${why}` : ''}` }), del);
      li.dataset.camera = c.camera; li.dataset.start = String(c.start); li.dataset.end = String(c.end);
      return li;
    }));
    if (!cuts.length) rows.append(el('li', { className: 'note', textContent: 'No cuts yet. Press a number key, click a picture, or press Auto cut.' }));
    view.dataset.cuts = JSON.stringify(cuts);
    if (focus) document.getElementById(focus)?.focus();
  }

  function refresh() {
    const w = world(), next = viewCameras(w);
    const same = next.length === cameras.length && next.every((c, i) => c.id === cameras[i].id && c.name === cameras[i].name);
    cameras = next; shown = w;
    if (!same || !grid.firstChild) buildTiles();
    scrub.max = String(durationOf(w));
    offTip(undo, !app.canUndo(), 'Nothing to take back yet; change something first.');
    drawTrack(); showClock();
  }
  function showClock() {
    const t = now(), cuts = cutTrack(world()), i = cutIndexAt(cuts, snapTime(world(), t));
    scrub.value = String(t); timeText.textContent = secs(t);
    head.style.left = `${(t / durationOf(world())) * 100}%`;
    play.textContent = playing() ? 'Pause' : 'Play'; play.setAttribute('aria-pressed', String(playing()));
    liveId = i < 0 ? '' : cuts[i].camera;
    for (const x of tiles) x.button.setAttribute('aria-pressed', String(x.button.dataset.camera === liveId));
    [...bar.children].forEach((s, n) => { if (n === i) s.setAttribute('aria-current', 'true'); else s.removeAttribute('aria-current'); });
    view.dataset.live = liveId; view.dataset.time = String(t);
  }

  // ---- drawing: each camera into the renderer at tile size, then copied into the tile ----
  const eye = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 1000), background = new THREE.Color(0xf0eee6), before = new THREE.Color(), size = new THREE.Vector2();
  let lookPipe = null;   // the Look for the tiles: its own chain at tile size, so the view's full-size one is left as it is
  function lookFor() {
    const finish = scene.userData.finish, now = finish?.now();
    if (!now || now.level === 'plain') return null;
    lookPipe ||= finish.pipeFor(renderer, { ownsRatio: false });
    lookPipe.setFinish({ style: now.style, level: now.level });
    return lookPipe;
  }
  function draw() {
    if (!open || scene.userData.recording) return;
    showClock();
    const canvas = renderer.domElement, pr = renderer.getPixelRatio();
    const fit = Math.min(1, canvas.width / TILE_W, canvas.height / TILE_H), boxW = Math.floor(TILE_W * fit), boxH = Math.floor(TILE_H * fit);   // canvas pixels of one tile
    // three.js takes these rectangles in CSS units from the bottom left corner
    const area = (x, y, w, h) => { renderer.setViewport(x / pr, y / pr, w / pr, h / pr); renderer.setScissor(x / pr, y / pr, w / pr, h / pr); };
    const hidden = [];
    scene.traverse((o) => { if (o.visible && (o.isLine || o.isLineSegments || o.isGridHelper || o.userData.helper)) hidden.push(o); });
    for (const o of hidden) o.visible = false;
    renderer.getClearColor(before); const alpha = renderer.getClearAlpha(), t = now();
    const pipe = lookFor();
    view.dataset.look = pipe ? pipe.level() : 'plain';
    try {
      cameras.forEach((c, i) => {
        const tile = tiles[i], ctx = tile.context;
        if (!c.keyframes.length) { ctx.fillStyle = '#F0EEE6'; ctx.fillRect(0, 0, TILE_W, TILE_H); tile.lens.textContent = 'no keyframe yet'; return; }
        const s = rigPose(c, shown, t);   // the same pose as the live view and the recorder (follow, handheld, gimbal)
        const w = Math.round(Math.min(boxW, boxH * c.aspect)), h = Math.round(Math.min(boxH, boxW / c.aspect));
        renderer.setScissorTest(true); area(0, 0, boxW, boxH); renderer.setClearColor(background, 1); renderer.clear();
        area(Math.floor((boxW - w) / 2), Math.floor((boxH - h) / 2), w, h);
        eye.fov = s.vfov; eye.aspect = c.aspect; eye.near = c.near; eye.far = c.far; eye.updateProjectionMatrix();
        eye.position.set(...s.position); eye.lookAt(...s.target);
        if (pipe) pipe.render(scene, eye, { time: t, shot: { ...s, aperture: c.aperture }, size: [w, h] });
        else renderer.render(scene, eye);
        ctx.drawImage(canvas, 0, canvas.height - boxH, boxW, boxH, 0, 0, TILE_W, TILE_H);
        tile.lens.textContent = `${Math.round(s.focalLength)} mm`;
      });
    } finally {
      renderer.getSize(size);
      renderer.setScissorTest(false); renderer.setViewport(0, 0, size.x, size.y); renderer.setScissor(0, 0, size.x, size.y); renderer.setClearColor(before, alpha);
      for (const o of hidden) o.visible = true;
    }
    view.dataset.draws = String(++draws);
  }

  // ---- open and close ----
  function setOpen(on) {
    if (open === on) return;
    open = on; view.hidden = !on; editor.dataset.multicam = on ? 'open' : 'closed';
    // the view lies over the whole editor: what is under it cannot be pressed, so the keyboard and screen readers must not land there either
    for (const n of under) n.inert = false;
    under = on ? [...editor.children].filter((n) => n !== view && !n.inert) : [];
    for (const n of under) n.inert = true;
    if (on) { refresh(); view.focus({ preventScroll: true }); tell(true, 'Multicam view open. Press 1 to 9 to cut.'); }
    else {
      if (playing()) playBtn()?.click();
      openBtn.focus({ preventScroll: true });
    }
    invalidate();
  }
  openBtn.addEventListener('click', () => setOpen(true));
  close.addEventListener('click', () => setOpen(false));
  document.addEventListener('syok:show-start', () => setOpen(false));   // the start card would open behind this view
  document.addEventListener('syok:route', () => { if (document.documentElement.dataset.route !== 'scene-builder') setOpen(false); });
  play.addEventListener('click', () => { playBtn()?.click(); showClock(); invalidate(); });
  scrub.addEventListener('input', () => { seek(Number(scrub.value)); showClock(); });
  undo.addEventListener('click', () => { app.undo(); tell(true, 'Undone.'); });
  auto.addEventListener('click', () => {
    const r = autoCutOps(world());
    reasons = r.ok ? { track: JSON.stringify(r.cuts), why: r.plan.map((c) => c.why) } : null;
    apply(r); drawTrack();
  });
  // The recorder is the page's own: it draws the cut track as one clip, with its depth pass and camera path.
  record.addEventListener('click', () => {
    const b = document.getElementById('record');
    if (!b || b.disabled) { tell(false, 'A recording is already running.'); return; }
    if (!cutTrack(world()).length) { tell(false, 'There are no cuts yet. Press a number key or Auto cut first.'); return; }
    if (playing()) playBtn()?.click();
    b.click();
  });
  const recordStatus = document.getElementById('record-status');
  if (recordStatus) new MutationObserver(() => { if (open && recordStatus.textContent) status.textContent = recordStatus.textContent; }).observe(recordStatus, { childList: true, characterData: true, subtree: true });

  document.addEventListener('keydown', (e) => {
    if (!open || e.ctrlKey || e.metaKey || e.altKey || document.documentElement.dataset.route !== 'scene-builder') return;
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); return; }
    const i = keyIndex(e.key);
    if (i < 0 || e.repeat || e.target.closest?.('input:not([type=range]):not([type=checkbox]), textarea, select, [contenteditable="true"]')) return;
    e.preventDefault(); cutTo(i);
  });
  app.subscribe(() => { if (open && !scene.userData.recording) refresh(); });

  root.dataset.mounted = 'true';
  return { active: () => open, draw, views: MAX_VIEWS };
}
