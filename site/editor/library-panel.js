// Library tab (browser layer): lists every take, whitebox clip, reference and sound with stars, and keeps them in this browser.
// All logic is in ./src/library.mjs. Records are saved through the same browser store the project uses (the adapter passed in).
// A record can carry a real media file (a recorded clip, or a file the person adds): the bytes are in the browser's database (./clipstore.js) and can be played,
// downloaded and deleted here. The recorder's colour and depth clips are kept by themselves as soon as they are finished.
// Mounts into <div id="library-panel">. No network. Records the world itself holds in its events layer are listed too (read only).
import { createLibrary, addItem, saveVersion, restoreVersion, removeItem, setStars, combinedItems, loadLibrary, saveLibrary, ITEM_TYPES, TYPE_LABELS, SORTS, MAX_TITLE, MAX_NOTE } from './src/library.mjs';
import { ageText, tabFor, inTab, isPicture, LIBRARY_TABS, SORT_LABELS } from './src/workspace.mjs';
import { logRow } from './log-row.js';
import { ACCEPT, mediaType, kindOf, checkClipFile, titleFrom, fileNameFor, lengthText, sizeText } from './src/clips.mjs';
import { listClips, listModels, getClipFile, removeClip } from './clipstore.js';
import { modelItems, modelClipId } from './src/glbimport.mjs';
import { busyWhile, keepClip } from './clip-keeper.js';
import { readFabStamp, leavingNote } from './src/leaving.mjs';
import { FILM_KEY } from './src/timeline.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const ACT_TIPS = { place: 'Puts this model into your scene.', download: 'Saves this file to your computer.', play: 'Opens it so you can see or hear it.', film: 'Adds it to your film.' };
const field = (label, input) => { const l = el('label', { textContent: label }); l.append(input); return l; };
const ADDABLE = ITEM_TYPES.filter((t) => t !== 'version' && t !== 'model');   // a model is added in the Scene Builder, where its file is checked
/* Our own 24 by 24 line icons, one per kind, for a tile that has no picture of its own. */
const ICONS = {
  take: 'M4 4h16v16H4z M8 4v16 M16 4v16 M4 9h4 M4 15h4 M16 9h4 M16 15h4',
  whitebox: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z M4 7.5l8 4.5 8-4.5 M12 12v9',
  reference: 'M4 5h16v14H4z M9 9.5a1.5 1.5 0 100 .01 M5 17l5-5 4 4 2-2 3 3',
  sound: 'M5 9h3l5-4v14l-5-4H5z M16 9a4 4 0 010 6',
  version: 'M12 4l8 4-8 4-8-4z M4 12l8 4 8-4 M4 16l8 4 8-4',
  model: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z M4 7.5l8 4.5 8-4.5 M12 12v9 M8 5.3l8 4.5',
};
const icon = (type) => { const w = document.createElement('span'); w.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${ICONS[type]}"/></svg>`; return w.firstChild; };

/* A picture from Picture Maker keeps its link: show it while the link still works, and the kind's icon after that. */
const thumb = (r) => {
  if (!isPicture(r) || !r.source?.startsWith('https:')) return icon(r.type);
  const img = el('img', { src: r.source, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' });
  img.addEventListener('error', () => img.replaceWith(icon(r.type)));
  return img;
};

export function mountLibraryPanel({ app, say, adapter }) {
  const root = document.getElementById('library-panel');
  if (!root) return;
  let lib = createLibrary(), ready = false;
  const status = el('p', { id: 'library-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  const typeSel = el('select', { tip: 'Choose what sort of file this is.', id: 'library-type' }, ...ADDABLE.map((t) => el('option', { value: t, textContent: TYPE_LABELS[t] })));
  const title = el('input', { tip: 'Type a name to find it by.', id: 'library-title', type: 'text', maxLength: MAX_TITLE, size: 28 });
  const note = el('input', { tip: 'Add a few words to remember it by.', id: 'library-note', type: 'text', maxLength: MAX_NOTE, size: 28 });
  const file = el('input', { tip: 'Choose a file from your computer.', id: 'library-file', type: 'file', accept: ACCEPT });
  const add = el('button', { tip: 'Keeps this file in your Library.', id: 'library-add', type: 'button', textContent: 'Add to library' });
  const filterType = el('select', { tip: 'Shows only one kind of thing.', id: 'library-filter-type' }, el('option', { value: '', textContent: 'All media' }), ...ITEM_TYPES.map((t) => el('option', { value: t, textContent: TYPE_LABELS[t] })));
  const filterStars = el('select', { tip: 'Shows only items with enough stars.', id: 'library-filter-stars' }, ...[0, 1, 2, 3, 4, 5].map((n) => el('option', { value: String(n), textContent: n ? `${n} star${n > 1 ? 's' : ''} or more` : 'Any stars' })));
  const sortSel = el('select', { tip: 'Choose the order of the list.', id: 'library-sort' }, ...SORTS.map((s) => el('option', { value: s, textContent: SORT_LABELS[s] })));
  const search = el('input', { tip: 'Type part of a name to find it.', id: 'library-search', type: 'search', size: 16, placeholder: 'Search' });
  for (const [c, name] of [[filterType, 'Kind of media'], [filterStars, 'Stars'], [sortSel, 'Order'], [search, 'Search the library']]) c.setAttribute('aria-label', name);
  let tab = 'outputs';
  const tabs = el('div', { className: 'ws-seg', role: 'group' }, ...LIBRARY_TABS.map((t) => el('button', { tip: `Shows the ${t === 'outputs' ? 'things you made here' : 'files you added yourself'}.`, id: `library-tab-${t}`, type: 'button', textContent: t === 'outputs' ? 'Outputs' : 'Uploads', onclick: () => { showTab(t); filterType.value = ''; render(); } })));
  tabs.setAttribute('aria-label', 'Made here or uploaded');
  const showTab = (t) => { tab = t; for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.id === `library-tab-${t}`)); root.dataset.tab = t; };
  const versionName = el('input', { tip: 'Type a name for this copy of your world.', id: 'library-version-name', type: 'text', maxLength: MAX_TITLE, size: 28 });
  const saveVer = el('button', { tip: 'Keeps a copy of your world as it is now.', id: 'library-save-version', type: 'button', textContent: 'Save a version' });
  const confirmText = el('span', { id: 'library-restore-text' });
  const confirmYes = el('button', { tip: 'Swaps your current world for the saved copy.', id: 'library-restore-yes', type: 'button', textContent: 'Yes, replace my world' });
  const confirmNo = el('button', { tip: 'Keeps your world as it is.', id: 'library-restore-no', type: 'button', textContent: 'Cancel' });
  const confirmBox = el('div', { id: 'library-restore-confirm', hidden: true, role: 'alertdialog' }, confirmText, confirmYes, confirmNo);
  confirmBox.setAttribute('aria-label', 'Confirm restore');
  let pendingRestore = null;
  const list = el('ul', { id: 'library-list', className: 'lib-grid' }); list.setAttribute('aria-label', 'Library records');
  const box = el('details', { id: 'library-box', className: 'lib-add' }, el('summary', { tip: 'Opens the boxes for adding your own file.', textContent: 'Add' }),
    el('div', { className: 'lib-pop' },
      el('p', { className: 'note', textContent: 'Keep a video, picture or sound file from this computer, or just a note about one. Files stay in this browser on this computer. Nothing is uploaded.' }),
      el('div', { className: 'bar' }, field('File (optional)', file), field('Kind', typeSel), field('Title', title), field('Note (optional)', note), add),
      el('div', { className: 'bar' }, field('Version name', versionName), saveVer),
      el('p', { className: 'note', textContent: 'A saved version is a copy of your whole world as it is right now. Restore puts a saved version back in place of the world you have open; you are asked first, and Undo brings your world back.' })));
  const room = el('p', { id: 'library-room', className: 'note', hidden: true });
  const playerTitle = el('h2', { id: 'library-player-title' }), playerView = el('div', { className: 'lib-view' });
  const playerFacts = el('p', { className: 'note' }), playerClose = el('button', { tip: 'Closes the viewer.', id: 'library-player-close', type: 'button', textContent: 'Close' });
  const player = el('dialog', { id: 'library-player' }, playerTitle, playerView, playerFacts, playerClose); player.setAttribute('aria-labelledby', 'library-player-title');
  root.append(el('div', { className: 'lib-bar' }, tabs, filterType, filterStars, search, el('span', { className: 'lib-space' }), box, sortSel), confirmBox, status, room, list, player);
  showTab('outputs');

  // ---- the media files behind the records ----
  let files = new Map();                 // clip id -> its record (with a small picture)
  const posters = new Map();             // clip id -> address of that picture on this page
  let armed = null;                      // the record whose Delete was pressed once
  async function readFiles() {
    try { files = new Map([...await listClips(), ...await listModels()].map((c) => [c.id, c])); } catch { files = new Map(); }
    for (const [id, url] of posters) if (!files.has(id)) { URL.revokeObjectURL(url); posters.delete(id); }
    const bytes = [...files.values()].reduce((n, c) => n + c.size, 0);
    room.hidden = files.size === 0;
    room.textContent = `${files.size} file${files.size === 1 ? '' : 's'} kept in this browser, ${sizeText(bytes)}. Clearing this browser's site data deletes them, so download the ones you cannot lose.`;
    root.dataset.files = String(files.size);
  }
  const posterFor = (c) => { if (!posters.has(c.id)) posters.set(c.id, URL.createObjectURL(c.poster)); return posters.get(c.id); };
  const picture = (r) => { const c = files.get(r.clip); return c?.poster ? el('img', { src: posterFor(c), alt: '' }) : thumb(r); };
  const factsOf = (c) => [lengthText(c.duration), c.width ? `${c.width} by ${c.height}` : '', sizeText(c.size)].filter(Boolean).join(', ');
  const fileOf = async (id) => { const b = await getClipFile(id); if (!b) throw new Error('This file is no longer in this browser.'); return b; };
  let playing = null;
  async function play(r) {
    const c = files.get(r.clip), blob = await fileOf(r.clip);
    if (playing) URL.revokeObjectURL(playing);
    playing = URL.createObjectURL(blob);
    const view = c.kind === 'image' ? el('img', { src: playing, alt: r.title }) : el(c.kind, { src: playing, controls: true, autoplay: true, loop: c.kind === 'video' });
    view.id = 'library-player-media';
    playerTitle.textContent = r.title; playerFacts.textContent = factsOf(c); playerView.replaceChildren(view);
    if (!player.open) player.showModal();
  }
  player.addEventListener('close', () => { playerView.replaceChildren(); if (playing) URL.revokeObjectURL(playing); playing = null; });
  playerClose.addEventListener('click', () => player.close());
  async function download(r) {
    const blob = await fileOf(r.clip), url = URL.createObjectURL(blob);
    const a = el('a', { tip: 'Saves the file.', href: url, download: blob.type === 'model/gltf-binary' ? `${fileNameFor(r.title, '')}.glb` : fileNameFor(r.title, blob.type) }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 20000);
    // a model file saved to the person's own computer: a Fab one gets its sentence
    const fab = blob.type === 'model/gltf-binary' && readFabStamp(new Uint8Array(await blob.arrayBuffer()));
    if (fab) tell(true, `Downloaded ${fab.name}.${leavingNote('download', { kept: [fab.name] })}`);
  }

  function render() {
    const rows = inTab(combinedItems(lib, app.nlStore().getWorld(), { type: filterType.value || null, minStars: Number(filterStars.value), sort: sortSel.value, query: search.value }), tab);
    list.replaceChildren();
    if (!rows.length) list.append(el('li', { className: 'lib-empty', textContent: !ready ? 'Loading your library...' : tab === 'uploads' ? 'Nothing here yet. Press Add to keep a file from this computer.' : 'Nothing here yet. Press Record in the Scene Builder and the finished clips land here by themselves.' }));
    for (const r of rows) {
      const li = el('li', { className: 'lib-tile' }); li.dataset.id = r.id; li.dataset.from = r.from; li.dataset.stars = String(r.stars);
      const name = el('div', { className: 'lib-name', title: r.note ?? '' }, el('span', { className: 'lib-kind', textContent: `${TYPE_LABELS[r.type]}: ` }), r.title, el('span', { className: 'lib-where', textContent: r.from === 'world' ? ' (kept in this world)' : '' }));
      const acts = el('div', { className: 'lib-acts' });
      for (let n = 1; n <= 5; n++) {
        const b = el('button', { type: 'button', className: 'lib-star', tip: `Gives ${r.title} ${n} of five stars.`, textContent: n <= r.stars ? '★' : '☆', disabled: r.from === 'world' }); b.dataset.act = 'star'; b.dataset.n = String(n); b.dataset.id = r.id; b.id = `library-star-${r.id}-${n}`;
        b.setAttribute('aria-label', `${n} star${n > 1 ? 's' : ''} for ${r.title}`); b.setAttribute('aria-pressed', String(n <= r.stars));
        acts.append(b);
      }
      if (r.from === 'library' && r.type === 'version') { const rb = el('button', { type: 'button', textContent: 'Restore', tip: 'Brings this saved copy of your world back.' }); rb.dataset.act = 'restore'; rb.dataset.id = r.id; rb.id = `library-restore-${r.id}`; rb.setAttribute('aria-label', `Restore ${r.title}`); acts.append(rb); }
      const kept = files.get(r.clip);
      const offered = !kept ? [] : kept.kind === 'model' ? [['place', 'Add to scene'], ['download', 'Download']] : [['play', kept.kind === 'image' ? 'View' : 'Play'], ['download', 'Download'], ['film', 'Put in film']];
      for (const [act, label] of offered) { const b = el('button', { type: 'button', textContent: label, tip: ACT_TIPS[act] ?? `Uses ${r.title} with ${label.toLowerCase()}.` }); b.dataset.act = act; b.dataset.id = r.id; b.id = `library-${act}-${r.id}`; b.setAttribute('aria-label', `${label} ${r.title}`); acts.append(b); }
      if (r.from === 'library') { const d = el('button', { type: 'button', textContent: armed === r.id ? 'Press again to delete' : 'Delete', tip: armed === r.id ? 'Removes it for good when pressed.' : 'Removes it, after asking you once more.' }); d.dataset.act = 'delete'; d.dataset.id = r.id; d.id = `library-delete-${r.id}`; d.setAttribute('aria-label', `Delete ${r.title}`); acts.append(d); }
      const facts = kept ? factsOf(kept) : r.clip ? 'The file is not in this browser' : '';
      li.append(el('div', { className: 'lib-thumb' }, picture(r), acts), name, el('div', { className: 'lib-age', textContent: [ageText(r.createdAt), facts].filter(Boolean).join(', ') }), ...(r.note ? [el('div', { className: 'lib-note', textContent: r.note })] : []));
      list.append(li);
    }
    root.dataset.count = String(rows.length);
  }
  async function change(next, message) {
    try { await saveLibrary(adapter, next); lib = next; render(); tell(true, message); }
    catch (e) { tell(false, e.message); }
  }
  file.addEventListener('change', () => { // a chosen file fills in its own title and kind; both can still be changed
    const f = file.files[0]; if (!f) return;
    const problem = checkClipFile(f); if (problem) { file.value = ''; tell(false, problem); return; }
    if (!title.value.trim()) title.value = titleFrom(f.name);
    typeSel.value = kindOf(mediaType(f)) === 'audio' ? 'sound' : 'reference';
  });
  add.addEventListener('click', async () => {
    if (!ready) { tell(false, 'The library is still loading. Try again in a moment.'); return; }
    const f = file.files[0], type = typeSel.value, words = note.value.trim() ? { note: note.value.trim() } : {};
    try {
      if (f) {
        add.disabled = true; tell(true, `Keeping ${f.name}...`);
        const r = await keepClip(adapter, { blob: f, name: f.name, type, title: title.value || f.name, ...words });
        showTab(tabFor(type)); filterType.value = ''; await reload(); tell(true, `Added ${r.id} to the library, with its file.`);
      } else {
        const r = addItem(lib, { type, title: title.value, ...words });
        showTab(tabFor(type)); filterType.value = ''; await change(r.library, `Added ${r.id} to the library.`);
      }
      title.value = ''; note.value = ''; file.value = '';
    } catch (e) { tell(false, e.message); }
    finally { add.disabled = false; }
  });
  // The recorder finished a clip: keep it without being asked. The clip was also saved as a download, so a failure here loses nothing.
  async function keepRecorded(detail, what) {
    if (!(detail?.blob instanceof Blob)) return;
    try {
      const r = await keepClip(adapter, { blob: detail.blob, name: detail.name, type: 'whitebox', title: `${app.worldName()}: ${what}`, tags: ['recorded', ...(what === 'depth clip' ? ['depth'] : [])] });
      logRow(app, { task: 'Clip kept', status: 'Succeeded', detail: `${r.id} in the library`, route: 'library' });
    } catch (e) { tell(false, `The recorded clip was not kept in the Library: ${e.message}`); }
  }
  document.addEventListener('syok-clip-ready', (e) => keepRecorded(e.detail, 'whitebox clip'));
  document.addEventListener('syok-depth-ready', (e) => keepRecorded(e.detail, 'depth clip'));
  saveVer.addEventListener('click', async () => {
    if (!ready) { tell(false, 'The library is still loading. Try again in a moment.'); return; }
    try {
      const r = saveVersion(lib, app.nlStore().getWorld(), versionName.value || `${app.worldName()} (saved version)`);
      showTab('outputs'); filterType.value = ''; await change(r.library, `Saved a version of your world as ${r.id}.`); versionName.value = '';
      logRow(app, { task: 'Version saved', status: 'Succeeded', detail: `${r.id} in the library`, route: 'library' });
    } catch (e) { tell(false, e.message); }
  });
  const closeConfirm = () => { pendingRestore = null; confirmBox.hidden = true; };
  confirmNo.addEventListener('click', () => { closeConfirm(); tell(true, 'Nothing was changed.'); });
  confirmYes.addEventListener('click', () => {
    const id = pendingRestore; closeConfirm(); if (!id) return;
    try { const r = app.restoreWorld(restoreVersion(lib, id)); logRow(app, { task: 'Version restored', status: r.ok ? 'Succeeded' : 'Failed', detail: r.ok ? `${id} from the library` : r.message, route: 'library' }); tell(r.ok, r.ok ? `Restored ${id}. Your earlier world is one Undo away.` : r.message); }
    catch (e) { tell(false, e.message); }
  });
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    try {
      if (b.dataset.act === 'restore') {
        const t = lib.items.find((i) => i.id === b.dataset.id)?.title ?? b.dataset.id;
        pendingRestore = b.dataset.id; confirmText.textContent = `Replace the world you have open with "${t}"? Press Undo afterwards to get your current world back.`; confirmBox.hidden = false; confirmYes.focus(); return;
      }
      if (b.dataset.act === 'star') { const cur = lib.items.find((i) => i.id === b.dataset.id)?.stars; const n = Number(b.dataset.n); await change(setStars(lib, b.dataset.id, cur === n ? 0 : n), `Set ${b.dataset.id} to ${cur === n ? 0 : n} star${cur === n ? 's' : n > 1 ? 's' : ''}.`); }
      else if (b.dataset.act === 'film') { const { clip } = lib.items.find((i) => i.id === b.dataset.id); document.dispatchEvent(new CustomEvent('syok:navigate', { detail: 'film-editor' })); document.dispatchEvent(new CustomEvent('syok:film-add', { detail: clip })); }
      else if (b.dataset.act === 'place') { const { clip } = lib.items.find((i) => i.id === b.dataset.id); document.dispatchEvent(new CustomEvent('syok:navigate', { detail: 'scene-builder' })); document.dispatchEvent(new CustomEvent('syok:model-add', { detail: clip })); }
      else if (b.dataset.act === 'play' || b.dataset.act === 'download') { const r = lib.items.find((i) => i.id === b.dataset.id); await (b.dataset.act === 'play' ? play(r) : download(r)); }
      else {
        const { id } = b.dataset, clip = lib.items.find((i) => i.id === id)?.clip;
        if (files.has(clip) && armed !== id) { // a real file goes for good, so it takes a second press
          armed = id; render(); document.getElementById(b.id)?.focus(); 
          const inFilm = String((await adapter.get(FILM_KEY)) ?? '').includes(clip);
          const inWorld = modelItems(app.nlStore().getWorld()).some((i) => modelClipId(i.model.hash) === clip);
          tell(true, `${inFilm ? 'This file is used in your film, which will miss it. ' : ''}${inWorld ? 'This model is in your world, which will show a plain box until you pick the file again. ' : ''}This deletes the file from this browser for good. Press again to delete.`); return;
        }
        armed = null; await change(removeItem(lib, id), `Deleted ${id}.`);
        if (clip && !lib.items.some((i) => i.id === id || i.clip === clip)) { await removeClip(clip); document.dispatchEvent(new CustomEvent('syok:library')); }
      }
    } catch (err) { tell(false, err.message); }
  });
  filterType.addEventListener('change', () => { // stay on this tab when it has that kind (pictures made here are stored as references); otherwise go to the kind's own tab
    if (filterType.value && !inTab(combinedItems(lib, app.nlStore().getWorld(), { type: filterType.value }), tab).length) showTab(tabFor(filterType.value));
    render();
  });
  for (const c of [filterStars, sortSel]) c.addEventListener('change', render);
  search.addEventListener('input', render);
  app.subscribe(() => render());
  // Another page (Picture Maker's Send to Library) wrote the stored library: read it again, so the next change here does not overwrite that record.
  const reload = () => busyWhile((async () => { lib = await loadLibrary(adapter); ready = true; await readFiles(); render(); })());   // the records first: a press while the files are read must not save an older list
  document.addEventListener('syok:library', () => { reload().catch((e) => { tell(false, e.message); }); });
  render();
  reload().catch((e) => { ready = true; render(); tell(false, `${e.message} It was not changed; fix or clear it before adding records.`); root.dataset.damaged = 'true'; });
}
