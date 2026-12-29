// Film Editor page (browser layer): puts kept clips, titles, voice, music and sound effects on layers, previews the film and exports it as one MP4.
// All editing rules are in ./src/timeline.mjs. The film is saved in this browser after every change; its media files are the ones the Library keeps.
// Nothing is uploaded and no engine is called from here.
import * as T from './src/timeline.mjs';
import { ACCEPT, checkClipFile, lengthText, fileNameFor } from './src/clips.mjs';
import { loadLibrary } from './src/library.mjs';
import { listClips, getClipFile } from './clipstore.js';
import { busyWhile, keepClip } from './clip-keeper.js';
import { createPlayer } from './film-player.js';
import { exportFilm } from './film-export.js';
import { mountFilmSound } from './filmsound-panel.js';
import { MADE, MIXED } from './src/aimark.mjs';
import { aiMarkOf, lineWanted, wantLine } from './ai-mark.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const attrs = (n, list) => { for (const [k, v] of Object.entries(list)) n.setAttribute(k, v); return n; };
const btn = (id, text, tip, onclick, extra = {}) => el('button', { type: 'button', id, tip, textContent: text, onclick, ...extra });
const ZOOMS = [4, 8, 16, 32, 64, 128, 256], SNAP_PX = 8, HEAD_PX = 190;   // pixels per second; HEAD_PX is the width of the layer names (also in the style sheet)
const CLIP_MIME = 'application/x-syok-clip';
const typing = (n) => n instanceof HTMLElement && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName));
const wordsFor = (e) => (e.name === 'FilmError' ? e.message : e.message || 'Something went wrong.');

export function mountPage({ root, frame }) {
  const adapter = frame.keep;
  let history = T.createHistory(T.createFilm()), selected = null, target = null, zoom = 3, ready = false, exporting = null, result = null;
  let media = new Map();       // clip id -> { ...record, title, url (address of its small picture) }
  const aiClips = new Map();   // clip id -> true when AI made it: the file says so, or an engine of the Film step made it
  const film = () => history.now, item = () => T.findItem(film(), selected);

  // ---- the page ----
  const status = attrs(el('p', { id: 'fe-status', className: 'fe-status' }), { role: 'status', 'aria-live': 'polite' });
  const tell = (text, ok = true) => { status.textContent = text; status.dataset.ok = String(ok); };
  const attempt = (work) => { try { return work(); } catch (e) { tell(wordsFor(e), false); return null; } };

  const picker = el('input', { type: 'file', id: 'fe-file', tip: 'Choose videos, pictures or sounds from your computer.', accept: ACCEPT, multiple: true, className: 'fe-hidden' }); attrs(picker, { 'aria-label': 'Add files from this computer', tabindex: '-1' });
  const bin = attrs(el('ul', { id: 'fe-bin', className: 'fe-bin' }), { 'aria-label': 'Your clips' });
  const binBox = attrs(el('section', { className: 'fe-box fe-left' }, el('div', { className: 'fe-row' }, el('h2', { textContent: 'Your clips' }), btn('fe-add-files', 'Add files', 'Brings in videos, pictures and sounds from your computer.', () => picker.click())), picker, bin), { 'aria-label': 'Your clips' });

  const canvas = attrs(el('canvas', { id: 'fe-canvas', width: 1280, height: 720 }), { role: 'img', 'aria-label': 'Preview of the film' });
  const playBtn = btn('fe-play', 'Play', 'Plays or pauses the film.', () => (player.playing() ? player.pause() : player.play()));
  const clock = el('span', { id: 'fe-clock', className: 'fe-clock' });
  const view = el('section', { className: 'fe-box fe-view' }, el('div', { className: 'fe-screen' }, canvas),
    el('div', { className: 'fe-row fe-mid' }, btn('fe-first', 'To start', 'Jumps back to the beginning of the film.', () => player.seek(0)), playBtn, clock));
  const inspector = attrs(el('section', { id: 'fe-inspector', className: 'fe-box fe-right' }), { 'aria-label': 'Selected item' });

  const sizeSel = attrs(el('select', { id: 'fe-size', tip: 'Choose the shape and size of the picture.' }, ...T.SIZES.map((s) => el('option', { value: s.id, textContent: s.label }))), { 'aria-label': 'Picture size' });
  sizeSel.addEventListener('change', () => change(() => T.setSize(film(), sizeSel.value)));
  const undoBtn = btn('fe-undo', 'Undo', 'Takes back your last change.', () => step(T.undo, 'Undid the last change.')), redoBtn = btn('fe-redo', 'Redo', 'Puts back the change you undid.', () => step(T.redo, 'Redid the change.'));
  const splitBtn = btn('fe-split', 'Split', 'Cuts the selected item in two at the playhead.', split), copyBtn = btn('fe-copy', 'Duplicate', 'Makes a second copy of the selected item.', copy), delBtn = btn('fe-delete', 'Delete', 'Removes the selected item and leaves a gap.', () => remove(false)), closeBtn = btn('fe-delete-close', 'Delete and close gap', 'Removes the item and pulls the rest closer.', () => remove(true));
  const exportBtn = btn('fe-export', 'Export MP4', 'Makes the finished film as one video file.', startExport, { className: 'fe-primary' });
  const dissolveBtn = btn('fe-dissolve', 'Cross-dissolve', 'Fades one picture into the next one beside it, or stops.', dissolve);
  const bar = attrs(el('div', { className: 'fe-row fe-tools fe-group' }, btn('fe-title', 'Add title', 'Puts words on the screen at the playhead.', addTitle), splitBtn, copyBtn, delBtn, closeBtn, dissolveBtn, undoBtn, redoBtn, el('span', { className: 'fe-space' }),
    btn('fe-zoom-out', '−', 'Shows more time on the time line.', () => setZoom(zoom - 1), { title: 'Show more time' }), btn('fe-zoom-in', '+', 'Shows less time, so items look bigger.', () => setZoom(zoom + 1), { title: 'Show less time' }), sizeSel, btn('fe-new', 'New film', 'Starts an empty film after asking you.', newFilm), btn('fe-sound', 'Sound for this film', 'Opens voices, background sounds and music.', () => soundBox.open()), exportBtn), { role: 'toolbar', 'aria-label': 'Film tools' });
  bar.querySelector('#fe-zoom-out').setAttribute('aria-label', 'Show more time'); bar.querySelector('#fe-zoom-in').setAttribute('aria-label', 'Show less time');

  const progress = attrs(el('progress', { id: 'fe-progress', max: 1, value: 0 }), { 'aria-label': 'Export progress' }), exportText = el('span', { id: 'fe-export-text' });
  const stopBtn = btn('fe-export-stop', 'Stop', 'Stops making the video file.', () => { if (!exporting) return; exportText.textContent = 'Stopping...'; exporting.abort(); });
  const keepBtn = btn('fe-export-keep', 'Keep a copy in the Library', 'Saves the finished film with your other files.', keepResult), saveBtn = btn('fe-export-save', 'Save again', 'Downloads the finished film once more.', () => saveResult());
  const exportBox = el('div', { id: 'fe-export-box', className: 'fe-row fe-box', hidden: true }, progress, exportText, stopBtn, saveBtn, keepBtn);

  // "Made with AI": AI footage the page knows about is marked without being asked; the person can mark other films, and can have it written on the picture.
  const aiFound = el('span', { id: 'fe-ai-found', className: 'fe-hint', hidden: true, textContent: 'AI footage: the file is marked “made with AI”.' });
  const aiMarkBox = el('input', { type: 'checkbox', id: 'fe-ai-mark', tip: 'Tick when you used AI footage from elsewhere.' }), aiMarkRow = el('label', {}, aiMarkBox, ' Mark the file as made with AI');
  const aiLineBox = el('input', { type: 'checkbox', id: 'fe-ai-line', tip: 'Writes the words in the corner of the picture.', checked: lineWanted() });
  aiLineBox.addEventListener('change', () => { wantLine(aiLineBox.checked); player.setLine(aiLineBox.checked); });
  const aiRow = el('div', { id: 'fe-ai-row', className: 'fe-row' }, aiFound, aiMarkRow, el('label', {}, aiLineBox, ' Write “Made with AI” on the picture'));
  // The word for the file: all pictures AI, some of them, or none.
  function aiKind() {
    const off = new Set(film().tracks.filter((t) => t.hidden || t.guide).map((t) => t.id));
    const seen = film().items.filter((i) => (i.kind === 'video' || i.kind === 'image') && !off.has(i.track));
    const made = seen.filter((i) => aiClips.get(i.asset)).length;
    if (made) return made === seen.length ? MADE : MIXED;
    return aiMarkBox.checked ? MIXED : '';
  }
  function drawAi() { const found = film().items.some((i) => aiClips.get(i.asset)); aiFound.hidden = !found; aiMarkRow.hidden = found; }

  const ruler = el('div', { id: 'fe-ruler', className: 'fe-ruler' }), rows = el('div', { className: 'fe-rows' }), head = el('div', { id: 'fe-playhead', className: 'fe-playhead' });
  const lanes = el('div', { id: 'fe-lanes', className: 'fe-lanes' }, ruler, rows, head);
  const time = attrs(el('section', { id: 'fe-time', tip: 'The film time line, with all layers.', className: 'fe-box fe-time', tabIndex: -1 }, lanes), { 'aria-label': 'Layers of the film' });
  const layerBar = el('div', { className: 'fe-row fe-group' }, btn('fe-add-picture-layer', 'Add picture layer', 'Adds another row for videos and pictures.', () => addLayer('picture')), btn('fe-add-sound-layer', 'Add sound layer', 'Adds another row for sounds.', () => addLayer('sound')),
    el('span', { className: 'fe-hint', textContent: 'Higher layers cover lower ones. Drag an item to move it, drag its ends to trim it. Keys: Space plays, S splits, Delete removes, arrows step one frame.' }));
  // A film layout from Templates takes the place of the film that was open; that one is kept, and this button swaps it back.
  const earlierBtn = btn('fe-earlier', 'Bring back my earlier film', 'Swaps in the film you had before the template layout.', bringBack);
  const earlierRow = el('div', { id: 'fe-earlier-row', className: 'fe-row', hidden: true }, earlierBtn);
  root.replaceChildren(el('h1', { className: 'fe-hidden', textContent: 'Film Editor' }), el('div', { className: 'fe-top' }, binBox, view, inspector), bar, el('div', { className: 'fe-row fe-say' }, status, aiRow), earlierRow, exportBox, time, layerBar);
  const soundBox = mountFilmSound({ host: root, frame, adapter, film, apply: change, refresh: () => readMedia() });

  const player = createPlayer({ canvas, file: getClipFile, onFrame: (n, playing) => {
    playBtn.textContent = playing ? 'Pause' : 'Play';
    drawHead(); clock.textContent = `${T.timecode(n, film().fps)} of ${T.timecode(T.filmLength(film()), film().fps)}`;
    if (playing) follow();
  }, onLoading: (on) => { if (on) clock.textContent = 'Getting the sound ready...'; } });

  // ---- changing the film ----
  function save() { try { Promise.resolve(adapter.put(T.FILM_KEY, T.toJson(film()))).then(() => crumb(), notSaved); } catch { notSaved(); } }
  const crumb = (saved = 'Saved in this browser') => frame.setCrumb({ session: 'My film', saved }, 'film-editor');
  const notSaved = () => (crumb(null), tell('This browser would not save the film. Export it before you close the page.', false));
  function show() { if (!item()) selected = null; player.setFilm(film()); draw(); }
  // work returns a new film, or { film, id } to select what it made. A refused change is explained and changes nothing.
  function change(work, message = '') {
    if (!ready) return false;
    const r = attempt(work); if (!r) { draw(); return false; }
    const next = r.film ?? r;
    history = T.commit(history, next); if (r.id) selected = r.id;
    show(); if (message) tell(message); save();
    return true;
  }
  function step(way, message) { const next = way(history); if (next === history) return; history = next; show(); tell(message); save(); }
  function split() { if (item()) change(() => T.splitItem(film(), selected, player.frame()), 'Split in two.'); }
  function copy() { if (item()) change(() => T.duplicateItem(film(), selected), 'Duplicated.'); }
  function remove(closeGap) { const it = item(); if (it) change(() => T.deleteItem(film(), it.id, closeGap), `Took "${it.name}" out of the film. The file is still in your clips.`); }
  function addTitle() { change(() => T.addItem(film(), trackFor('title'), { kind: 'title' }, player.frame()), 'Added a title. Type its words on the right.') && inspector.querySelector('textarea')?.select(); }
  function dissolve() {
    const it = item(); if (!it) return;
    let on = false;
    if (change(() => { const r = T.crossDissolve(film(), it.id); on = r.on; return r; })) tell(on ? 'The two pictures now dissolve into each other. Press Cross-dissolve again to stop.' : 'Back to a plain cut.');
  }
  function addLayer(kind) { change(() => T.addTrack(film(), kind), 'Added a layer.'); }
  function newFilm() { change(() => T.createFilm({ width: film().width, height: film().height, fps: film().fps }), 'Started a new film. Press Undo to get the last one back.'); }
  function setZoom(z) { zoom = Math.max(0, Math.min(ZOOMS.length - 1, z)); drawTime(); drawHead(); follow(); }

  // The layer a new item goes to: the one the person marked, when it fits, else the usual one for its kind.
  function trackFor(kind, seconds = 0) {
    const fits = film().tracks.filter((t) => t.kind === T.trackKindFor(kind) && (!t.guide || (kind === 'title' && t.id === target)));   // a guide layer takes notes, and only when marked
    const usual = { title: 'titles', image: 'over', video: 'main', audio: seconds > 30 ? 'music' : 'voice' }[kind];
    return (fits.find((t) => t.id === target) ?? fits.find((t) => t.id === usual) ?? fits[0]).id;
  }
  function addMedia(id, track = null, at = undefined) {
    const m = media.get(id); if (!m) { tell('That file is not in this browser any more.', false); return; }
    const to = track ?? trackFor(m.kind, m.duration);
    const start = at !== undefined ? at : m.kind === 'video' ? null : player.frame();   // videos line up one after another; pictures and sounds start at the red line
    const name = film().tracks.find((t) => t.id === to).name;
    change(() => T.addItem(film(), to, { kind: m.kind, asset: id, name: m.title, seconds: m.duration }, start), `Added "${m.title}" to ${name}.`);
  }

  // ---- clips ----
  async function readMedia() {
    const clips = await listClips(); let titles = new Map();
    let engineMade = new Set();
    try { const items = (await loadLibrary(adapter)).items.filter((i) => i.clip); titles = new Map(items.map((i) => [i.clip, i.title])); engineMade = new Set(items.filter((i) => i.tags?.includes('engine')).map((i) => i.clip)); } catch { /* the Library page explains a damaged library */ }
    for (const c of clips) {
      if (c.kind === 'audio' || aiClips.has(c.id)) continue;
      const blob = engineMade.has(c.id) ? null : await getClipFile(c.id).catch(() => null);
      aiClips.set(c.id, engineMade.has(c.id) || !!(blob && await aiMarkOf(blob)));
    }
    const next = new Map();
    for (const c of clips.sort((a, b) => b.createdAt.localeCompare(a.createdAt))) next.set(c.id, { ...c, title: titles.get(c.id) ?? c.name, url: media.get(c.id)?.url ?? (c.poster ? URL.createObjectURL(c.poster) : null) });
    for (const [id, m] of media) if (!next.has(id) && m.url) URL.revokeObjectURL(m.url);
    media = next; drawBin(); drawTime(); drawAi();
  }
  function drawBin() {
    bin.replaceChildren(...[...media.values()].map((m) => {
      const pic = m.url ? el('img', { src: m.url, alt: '' }) : el('span', { className: 'fe-note-icon', textContent: '♪' });
      const b = btn('', '', `Puts ${m.title} into your film.`, () => addMedia(m.id), { className: 'fe-clip', draggable: true, title: `Add "${m.title}" to the film` });
      b.dataset.clip = m.id; b.dataset.kind = m.kind;
      b.append(pic, el('span', { className: 'fe-clip-name', textContent: m.title }), el('span', { className: 'fe-clip-info', textContent: m.kind === 'image' ? 'Picture' : lengthText(m.duration) }));
      b.addEventListener('dragstart', (e) => { e.dataTransfer.setData(CLIP_MIME, m.id); e.dataTransfer.effectAllowed = 'copy'; });
      return el('li', {}, b);
    }));
    if (!media.size) bin.append(el('li', { className: 'fe-hint', textContent: 'No clips yet. Record a shoot in the Scene Builder, or press Add files.' }));
  }
  async function addFiles(files) {
    let kept = 0; const problems = [];
    for (const f of files) {
      const bad = checkClipFile(f); if (bad) { problems.push(`${f.name}: ${bad}`); continue; }
      tell(`Keeping ${f.name}...`);
      try { await keepClip(adapter, { blob: f, name: f.name }); kept++; } catch (e) { problems.push(`${f.name}: ${e.message}`); }
    }
    tell([kept ? `Added ${kept} file${kept === 1 ? '' : 's'} to your clips. Press one to put it in the film.` : '', ...problems].filter(Boolean).join(' '), !problems.length);
  }
  picker.addEventListener('change', () => { const files = [...picker.files]; picker.value = ''; if (files.length) addFiles(files); });
  root.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  root.addEventListener('drop', (e) => { if (e.dataTransfer.files.length) { e.preventDefault(); addFiles([...e.dataTransfer.files]); } });
  document.addEventListener('syok:library', () => { if (ready) busyWhile(readMedia()).catch(() => {}); });
  // Another page (the Library's "Put in film") hands over a clip. It may arrive before the saved film has been read.
  const waiting = [];
  document.addEventListener('syok:film-add', (e) => { if (ready) addMedia(e.detail); else waiting.push(e.detail); });

  // ---- layers ----
  const pxPerFrame = () => ZOOMS[zoom] / film().fps;
  const frameAt = (clientX) => (clientX - lanes.getBoundingClientRect().left - HEAD_PX) / pxPerFrame();
  function drawHead() { head.style.left = `${HEAD_PX + player.frame() * pxPerFrame()}px`; }
  function follow() { // keep the red line in sight
    const x = player.frame() * pxPerFrame(), room = time.clientWidth - HEAD_PX;
    if (x < time.scrollLeft || x > time.scrollLeft + room - 30) time.scrollLeft = Math.max(0, x - room * 0.2);
  }
  function drawTime() {
    const focus = rows.contains(document.activeElement) ? document.activeElement.id : null;
    const f = film(), k = pxPerFrame(), seconds = Math.ceil(T.filmLength(f) / f.fps) + 10, every = [1, 2, 5, 10, 30, 60].find((s) => s * ZOOMS[zoom] >= 60) ?? 60;
    lanes.style.width = `${HEAD_PX + Math.max(seconds * ZOOMS[zoom], time.clientWidth - HEAD_PX - 4)}px`;
    ruler.replaceChildren(...Array.from({ length: Math.floor(seconds / every) + 1 }, (_, i) => { const n = el('span', { textContent: `${Math.floor(i * every / 60)}:${String(i * every % 60).padStart(2, '0')}` }); n.style.left = `${HEAD_PX + i * every * ZOOMS[zoom]}px`; return n; }));
    rows.replaceChildren(...f.tracks.map((t) => {
      const name = btn(`fe-target-${t.id}`, t.name, `Chooses whether new items go onto ${t.name}.`, () => { target = target === t.id ? null : t.id; drawTime(); }, { className: 'fe-layer-name', title: 'Press to add new items to this layer' }); attrs(name, { 'aria-pressed': String(target === t.id) });
      const flags = [];
      if (t.kind === 'picture') flags.push(attrs(btn(`fe-hide-${t.id}`, t.hidden ? 'Show' : 'Hide', `${t.hidden ? 'Shows' : 'Hides'} everything on ${t.name}.`, () => change(() => T.setTrack(film(), t.id, { hidden: !t.hidden }))), { 'aria-label': `${t.hidden ? 'Show' : 'Hide'} ${t.name}` }));
      if (t.kind === 'sound' || f.items.some((i) => i.track === t.id && i.kind === 'video')) flags.push(attrs(btn(`fe-mute-${t.id}`, t.muted ? 'Unmute' : 'Mute', `${t.muted ? 'Turns on' : 'Silences'} the sound of ${t.name}.`, () => change(() => T.setTrack(film(), t.id, { muted: !t.muted }))), { 'aria-label': `${t.muted ? 'Unmute' : 'Mute'} ${t.name}` }));
      if (t.id.startsWith('layer-') && !f.items.some((i) => i.track === t.id)) flags.push(attrs(btn(`fe-drop-${t.id}`, 'Remove', 'Takes this empty row away.', () => change(() => T.removeTrack(film(), t.id), 'Removed the empty layer.')), { 'aria-label': `Remove ${t.name}` }));
      const lane = el('div', { className: 'fe-lane' }, ...T.itemsOn(f, t.id).map((it) => drawItem(it, k)));
      if (t.guide) flags.push(el('span', { className: 'fe-guide', textContent: 'Guide: not in the saved film' }));
      const row = el('div', { className: 'fe-track' }, el('div', { className: 'fe-layer' }, name, ...flags), lane);
      if (t.guide) row.dataset.guide = 'true';
      row.dataset.track = t.id; row.dataset.kind = t.kind; row.dataset.off = String(t.kind === 'picture' ? t.hidden : t.muted);
      return row;
    }));
    if (focus !== null) (document.getElementById(focus.startsWith('fe-item-') ? `fe-${selected}` : focus) ?? time).focus({ preventScroll: true });   // the keyboard stays where it was, or goes with the selected item
  }
  function drawItem(it, k) {
    const m = media.get(it.asset), lost = it.asset && ready && !m;
    const n = el('div', { className: 'fe-item', tip: `Press to select ${it.name}, drag to move it.`, tabIndex: 0, title: lost ? `${it.name}: the file is not in this browser` : it.name }, el('span', { className: 'fe-grip', textContent: '' }), el('span', { className: 'fe-item-name', textContent: `${it.dissolve ? '⤫ ' : ''}${it.speed ? `${it.speed}× ` : ''}${it.kind === 'title' ? it.text : it.name}` }), el('span', { className: 'fe-grip', textContent: '' }));
    attrs(n, { role: 'button', 'aria-pressed': String(it.id === selected), 'aria-label': `${it.name}, from ${T.timecode(it.start, film().fps)}, ${lengthText(it.length / film().fps)}` });
    Object.assign(n.dataset, { item: it.id, kind: it.kind, lost: String(!!lost), dissolve: String(it.dissolve ?? 0), speed: String(T.speedOf(it)) }); n.id = `fe-${it.id}`;
    n.children[0].dataset.side = 'start'; n.children[2].dataset.side = 'end';
    n.style.left = `${it.start * k}px`; n.style.width = `${it.length * k}px`;
    if (m?.url) { n.style.backgroundImage = `url(${m.url})`; }
    return n;
  }
  function select(id) {
    if (selected === id) return;
    selected = id; drawInspector(); drawButtons();
    for (const n of rows.querySelectorAll('.fe-item')) n.setAttribute('aria-pressed', String(n.dataset.item === id));
  }
  // The nearest edge of another item, the red line or the start of the film, when it is close enough to snap to.
  function snap(at, ignore) {
    let best = at, gap = SNAP_PX / pxPerFrame();
    for (const e of [0, player.frame(), ...film().items.filter((i) => i.id !== ignore).flatMap((i) => [i.start, T.endOf(i)])]) if (Math.abs(e - at) < gap) { gap = Math.abs(e - at); best = e; }
    return Math.round(best);
  }
  rows.addEventListener('pointerdown', (e) => {
    const pressed = e.target.closest('.fe-item'); if (!pressed || e.button !== 0) return;
    if (inspector.contains(document.activeElement)) document.activeElement.blur();   // takes a value that was typed but not entered; the layers are then drawn again
    const n = document.getElementById(pressed.id); if (!n) return;
    const it = T.findItem(film(), n.dataset.item), side = e.target.dataset.side ?? null, from = e.clientX, k = pxPerFrame();
    select(it.id); n.focus({ preventScroll: true }); n.setPointerCapture(e.pointerId);
    let work = null, moved = false;
    const move = (ev) => {
      if (!moved && Math.abs(ev.clientX - from) < 4 && Math.abs(ev.clientY - e.clientY) < 8) return;
      moved = true;
      const by = (ev.clientX - from) / k; let next = null;
      if (side) { const edge = (side === 'start' ? it.start : T.endOf(it)) + by; work = () => T.trimItem(film(), it.id, side, snap(edge, it.id)); }
      else {
        const start = it.start + by, a = snap(start, it.id), b = snap(start + it.length, it.id) - it.length, at = Math.abs(a - start) <= Math.abs(b - start) && a !== Math.round(start) ? a : b !== Math.round(start) ? b : a;
        const over = [...rows.children].find((r) => { const q = r.getBoundingClientRect(); return ev.clientY >= q.top && ev.clientY < q.bottom; });
        const track = over && over.dataset.kind === T.trackKindFor(it.kind) ? over.dataset.track : it.track;
        work = () => T.moveItem(film(), it.id, at, track);
      }
      try { next = T.findItem(work(), it.id); } catch { work = null; return; }
      // the item is shown where it would land; the film itself changes once, when the button is let go
      n.style.left = `${next.start * k}px`; n.style.width = `${next.length * k}px`;
      n.style.transform = next.track === it.track ? '' : `translateY(${rows.querySelector(`[data-track="${next.track}"]`).offsetTop - n.closest('.fe-track').offsetTop}px)`;
    };
    const end = (ev) => {
      for (const [type, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) n.removeEventListener(type, f);
      if (moved && work && ev.type === 'pointerup') { change(work); document.getElementById(`fe-${it.id}`)?.focus({ preventScroll: true }); } else if (moved) drawTime();
    };
    for (const [type, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) n.addEventListener(type, f);
  });
  rows.addEventListener('focusin', (e) => { const n = e.target.closest('.fe-item'); if (n) select(n.dataset.item); });
  rows.addEventListener('dragover', (e) => { if (e.target.closest('.fe-track') && [...e.dataTransfer.types].includes(CLIP_MIME)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  rows.addEventListener('drop', (e) => {
    const id = e.dataTransfer.getData(CLIP_MIME), row = e.target.closest('.fe-track'), m = media.get(id); if (!m || !row) return;
    e.preventDefault(); addMedia(id, row.dataset.kind === T.trackKindFor(m.kind) ? row.dataset.track : null, snap(Math.max(0, frameAt(e.clientX)), null));
  });
  // press or drag on the time ruler, or press an empty part of a layer, to move the red line
  ruler.addEventListener('pointerdown', (e) => {
    ruler.setPointerCapture(e.pointerId); player.seek(frameAt(e.clientX));
    const move = (ev) => player.seek(frameAt(ev.clientX));
    ruler.addEventListener('pointermove', move); ruler.addEventListener('lostpointercapture', () => ruler.removeEventListener('pointermove', move), { once: true });
  });
  rows.addEventListener('click', (e) => { if (e.target.classList.contains('fe-lane')) { select(null); player.seek(frameAt(e.clientX)); } });

  // ---- the selected item ----
  function field(label, input, apply) {
    const id = selected;   // the item this field was drawn for: a press on another item selects that one before this value is taken
    input.addEventListener('change', () => { change(() => T.setItem(film(), id, apply(input))); });
    input.dataset.tip = `Change ${label.toLowerCase().replace(/ *\(.*\)$/, '')} of the selected item.`;
    return el('label', { className: 'fe-field' }, el('span', { textContent: label }), input);
  }
  const number = (id, value, min, max, step = 1) => el('input', { type: 'number', id, value: String(value), min: String(min), max: String(max), step: String(step) });
  function drawInspector() {
    const it = item(), fps = film().fps, focus = inspector.contains(document.activeElement) ? document.activeElement.id : '';
    if (!it) { inspector.replaceChildren(el('h2', { textContent: 'Selected item' }), el('p', { className: 'fe-hint', textContent: 'Press an item on a layer to change its volume, fades, size or words.' })); return; }
    const secs = (id, key) => field(key === 'fadeIn' ? 'Fade in (seconds)' : 'Fade out (seconds)', number(id, Math.round(it[key] / fps * 100) / 100, 0, 60, 0.1), (n) => ({ [key]: Math.round(Number(n.value) * fps) }));
    const out = [el('h2', { textContent: it.name }), el('p', { className: 'fe-hint', textContent: `Starts at ${T.timecode(it.start, fps)}, lasts ${(it.length / fps).toFixed(2)} seconds.` })];
    if (film().tracks.find((t) => t.id === it.track)?.guide) out.push(el('p', { className: 'fe-hint', textContent: 'This is a guide note. It is not in the saved film.' }));
    if (it.kind === 'title') {
      const font = el('select', { id: 'fe-font' }, ...T.FONTS.map((f) => el('option', { value: f, textContent: f }))); font.value = it.font;
      out.push(field('Words', el('textarea', { id: 'fe-text', rows: 2, maxLength: T.MAX_TEXT, value: it.text }), (n) => ({ text: n.value })),
        field('Letter size (percent of the height)', number('fe-letter', it.size, 2, 40, 0.5), (n) => ({ size: Number(n.value) })), field('Letters', font, (n) => ({ font: n.value })),
        field('Colour', el('input', { type: 'color', id: 'fe-color', value: it.color }), (n) => ({ color: n.value })), field('Dark box behind the words', el('input', { type: 'checkbox', id: 'fe-backing', checked: it.backing }), (n) => ({ backing: n.checked })));
    }
    if (it.sourceLength !== undefined) {
      const speed = el('select', { id: 'fe-speed' }, ...T.SPEEDS.map((v) => el('option', { value: String(v), textContent: v === 1 ? 'Normal (1×)' : `${v}×` })));
      if (!T.SPEEDS.includes(T.speedOf(it))) speed.append(el('option', { value: String(it.speed), textContent: `${it.speed}×` }));
      speed.value = String(T.speedOf(it));
      const id = it.id, label = el('label', { className: 'fe-field' }, el('span', { textContent: 'Speed' }), speed);
      speed.dataset.tip = 'Plays this slower or faster; its length follows.';
      speed.addEventListener('change', () => { change(() => T.setSpeed(film(), id, Number(speed.value)), Number(speed.value) === 1 ? 'Back to normal speed.' : `Now at ${speed.value}× speed.`); });
      out.push(label);
      if (it.speed) out.push(el('p', { id: 'fe-speed-note', className: 'fe-hint', textContent: 'Its sound follows, so it sounds higher when faster and lower when slower. Set Volume to 0 to mute it.' }));
    }
    if (it.volume !== undefined) out.push(field('Volume (percent)', number('fe-volume', Math.round(it.volume * 100), 0, T.MAX_VOLUME * 100, 5), (n) => ({ volume: Number(n.value) / 100 })));
    out.push(secs('fe-fade-in', 'fadeIn'), secs('fe-fade-out', 'fadeOut'));
    if (it.scale !== undefined) out.push(field('Size (percent)', number('fe-scale', it.scale, 5, 500), (n) => ({ scale: Number(n.value) })));
    if (it.x !== undefined) out.push(field('Left to right (percent)', number('fe-x', it.x, -100, 200), (n) => ({ x: Number(n.value) })), field('Top to bottom (percent)', number('fe-y', it.y, -100, 200), (n) => ({ y: Number(n.value) })));
    inspector.replaceChildren(...out);
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });   // stepping a number with the arrow keys keeps going
  }
  function drawButtons() {
    const none = !item(); for (const b of [splitBtn, copyBtn, delBtn, closeBtn]) b.disabled = none;
    dissolveBtn.disabled = none || item().kind === 'audio'; dissolveBtn.setAttribute('aria-pressed', String(!none && !!item().dissolve));
    undoBtn.disabled = !history.past.length; redoBtn.disabled = !history.future.length; exportBtn.disabled = !film().items.length || !!exporting; sizeSel.value = T.sizeOf(film());
  }
  function draw() { drawTime(); drawHead(); drawInspector(); drawButtons(); drawAi(); root.dataset.items = String(film().items.length); soundBox?.draw(); }

  // ---- keys ----
  window.addEventListener('keydown', (e) => {
    if (root.hidden || !ready || e.defaultPrevented || typing(e.target) || document.querySelector('dialog[open], .shell-menu[data-open="true"]')) return;
    const onItem = e.target instanceof Element && !!e.target.closest('.fe-item'), onButton = e.target instanceof Element && !!e.target.closest('button, a') && !onItem;
    const done = () => { e.preventDefault(); e.stopPropagation(); };
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'KeyZ' || e.code === 'KeyY')) { done(); (e.code === 'KeyY' || e.shiftKey ? redoBtn : undoBtn).click(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space' && !onButton) { done(); playBtn.click(); }
    else if (e.code === 'KeyS') { done(); split(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { done(); remove(e.shiftKey); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { done(); player.seek(player.frame() + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? film().fps : 1)); follow(); }
    else if (e.key === 'Home' || e.key === 'End') { done(); player.seek(e.key === 'Home' ? 0 : T.filmLength(film())); follow(); }
  }, { capture: true });
  document.addEventListener('syok:route', () => { if (root.hidden) player.pause(); else if (ready) { drawTime(); follow(); } });

  // ---- export ----
  async function startExport() {
    if (exporting || !film().items.length) return;
    player.pause(); exporting = new AbortController(); drawButtons();
    exportBox.hidden = false; saveBtn.hidden = keepBtn.hidden = true; stopBtn.hidden = progress.hidden = false; progress.value = 0; exportText.textContent = 'Opening the clips...';
    try {
      const r = await exportFilm({ film: film(), file: getClipFile, ai: aiKind(), line: aiLineBox.checked, sounds: player.sounds, signal: exporting.signal, progress: (n, all) => { progress.value = n / all; exportText.textContent = `Frame ${n} of ${all}`; } });
      result = r.blob; saveResult(); saveBtn.hidden = keepBtn.hidden = false;
      exportText.textContent = `Film saved as an MP4: ${r.picture} picture, ${r.sound ? `${r.sound} sound` : 'no sound'}, ${lengthText(r.frames / film().fps)}. ${r.notes.join(' ')}`;
      root.dataset.exported = JSON.stringify({ picture: r.picture, sound: r.sound, bytes: r.blob.size });
      root.dataset.aiMark = await aiMarkOf(r.blob);
      frame.log({ task: 'Film exported', status: 'Succeeded', detail: `${film().items.length} items` });
    } catch (e) {
      exportText.textContent = e.name === 'AbortError' ? 'Export stopped. Nothing was saved.' : `The film was not exported: ${e.message}`;
      if (e.name !== 'AbortError') frame.log({ task: 'Film exported', status: 'Failed', detail: e.message });
    } finally { exporting = null; stopBtn.hidden = progress.hidden = true; drawButtons(); }
  }
  function saveResult() {
    if (!result) return;
    const url = URL.createObjectURL(result), a = el('a', { tip: 'Saves the finished film.', href: url, download: fileNameFor('My film', 'video/mp4') });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 20000);
  }
  async function keepResult() {
    if (!result) return;
    keepBtn.disabled = true;
    try { await keepClip(adapter, { blob: result, name: 'My film.mp4', type: 'take', title: 'My film' }); keepBtn.hidden = true; tell('Kept a copy of the film in the Library.'); } catch (e) { tell(e.message, false); }
    finally { keepBtn.disabled = false; }
  }

  // ---- layouts from Templates, and the film kept from before one ----
  async function showEarlier() { try { earlierRow.hidden = !(await adapter.get(T.FILM_BEFORE_KEY)); } catch { earlierRow.hidden = true; } }
  async function bringBack() {
    let earlier;
    try { earlier = T.fromJson(await adapter.get(T.FILM_BEFORE_KEY)); } catch (e) { tell(`The earlier film could not be opened (${wordsFor(e)}). It is still kept.`, false); return; }
    const now = film();
    try {
      if (now.items.length) await adapter.put(T.FILM_BEFORE_KEY, T.toJson(now)); else await adapter.remove?.(T.FILM_BEFORE_KEY);
    } catch { tell('This browser would not keep the film you have open, so nothing was changed.', false); return; }
    change(() => earlier, now.items.length ? 'Your earlier film is back. The other one is now the kept film.' : 'Your earlier film is back.');
    showEarlier();
  }
  // The frame writes the new film to storage first; this puts it on screen when the page was already open (Undo then returns the old one too).
  document.addEventListener('syok:film-open', (e) => { if (ready) change(() => e.detail.film, e.detail.message); showEarlier(); });

  // ---- start ----
  crumb(); draw(); player.setLine(aiLineBox.checked); player.setFilm(film());
  let opened = '';   // what Templates says about the layout it just opened, when this page was not loaded yet
  document.addEventListener('syok:film-open', (e) => { if (!ready) opened = e.detail.message; });
  (async () => {
    let problem = '';
    try { const text = await adapter.get(T.FILM_KEY); if (text) history = T.createHistory(T.fromJson(text)); }
    catch (e) { problem = `The film saved in this browser could not be opened (${wordsFor(e)}), so this is a new one.`; }
    try { await readMedia(); } catch { problem ||= 'This browser does not let the page keep files, so clips cannot be added here.'; }
    ready = true; show(); if (problem) tell(problem, false);
    root.dataset.ready = 'true';
    for (const id of waiting.splice(0)) addMedia(id);
    showEarlier();
    if (opened && !problem) tell(opened);
  })();
}
