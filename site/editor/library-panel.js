// Library tab (browser layer): lists every take, whitebox clip, reference and sound with stars, and keeps them in this browser.
// All logic is in ./src/library.mjs. Records are saved through the same browser store the project uses (the adapter passed in).
// Mounts into <div id="library-panel">. No network. Records the world itself holds in its events layer are listed too (read only).
import { createLibrary, addItem, saveVersion, restoreVersion, removeItem, setStars, combinedItems, loadLibrary, saveLibrary, ITEM_TYPES, TYPE_LABELS, SORTS, MAX_TITLE, MAX_NOTE } from './src/library.mjs';
import { ageText, libraryTab, inTab, isPicture, LIBRARY_TABS, SORT_LABELS } from './src/workspace.mjs';
import { logRow } from './log-row.js';

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const field = (label, input) => { const l = el('label', { textContent: label }); l.append(input); return l; };
const ADDABLE = ITEM_TYPES.filter((t) => t !== 'version');
/* Our own 24 by 24 line icons, one per kind, for a tile that has no picture of its own. */
const ICONS = {
  take: 'M4 4h16v16H4z M8 4v16 M16 4v16 M4 9h4 M4 15h4 M16 9h4 M16 15h4',
  whitebox: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z M4 7.5l8 4.5 8-4.5 M12 12v9',
  reference: 'M4 5h16v14H4z M9 9.5a1.5 1.5 0 100 .01 M5 17l5-5 4 4 2-2 3 3',
  sound: 'M5 9h3l5-4v14l-5-4H5z M16 9a4 4 0 010 6',
  version: 'M12 4l8 4-8 4-8-4z M4 12l8 4 8-4 M4 16l8 4 8-4',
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
  const typeSel = el('select', { id: 'library-type' }, ...ADDABLE.map((t) => el('option', { value: t, textContent: TYPE_LABELS[t] })));
  const title = el('input', { id: 'library-title', type: 'text', maxLength: MAX_TITLE, size: 28 });
  const note = el('input', { id: 'library-note', type: 'text', maxLength: MAX_NOTE, size: 28 });
  const add = el('button', { id: 'library-add', type: 'button', textContent: 'Add to library' });
  const filterType = el('select', { id: 'library-filter-type' }, el('option', { value: '', textContent: 'All media' }), ...ITEM_TYPES.map((t) => el('option', { value: t, textContent: TYPE_LABELS[t] })));
  const filterStars = el('select', { id: 'library-filter-stars' }, ...[0, 1, 2, 3, 4, 5].map((n) => el('option', { value: String(n), textContent: n ? `${n} star${n > 1 ? 's' : ''} or more` : 'Any stars' })));
  const sortSel = el('select', { id: 'library-sort' }, ...SORTS.map((s) => el('option', { value: s, textContent: SORT_LABELS[s] })));
  const search = el('input', { id: 'library-search', type: 'search', size: 16, placeholder: 'Search' });
  for (const [c, name] of [[filterType, 'Kind of media'], [filterStars, 'Stars'], [sortSel, 'Order'], [search, 'Search the library']]) c.setAttribute('aria-label', name);
  let tab = 'outputs';
  const tabs = el('div', { className: 'ws-seg', role: 'group' }, ...LIBRARY_TABS.map((t) => el('button', { id: `library-tab-${t}`, type: 'button', textContent: t === 'outputs' ? 'Outputs' : 'Uploads', onclick: () => { showTab(t); filterType.value = ''; render(); } })));
  tabs.setAttribute('aria-label', 'Made here or uploaded');
  const showTab = (t) => { tab = t; for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.id === `library-tab-${t}`)); root.dataset.tab = t; };
  const versionName = el('input', { id: 'library-version-name', type: 'text', maxLength: MAX_TITLE, size: 28 });
  const saveVer = el('button', { id: 'library-save-version', type: 'button', textContent: 'Save a version' });
  const confirmText = el('span', { id: 'library-restore-text' });
  const confirmYes = el('button', { id: 'library-restore-yes', type: 'button', textContent: 'Yes, replace my world' });
  const confirmNo = el('button', { id: 'library-restore-no', type: 'button', textContent: 'Cancel' });
  const confirmBox = el('div', { id: 'library-restore-confirm', hidden: true, role: 'alertdialog' }, confirmText, confirmYes, confirmNo);
  confirmBox.setAttribute('aria-label', 'Confirm restore');
  let pendingRestore = null;
  const list = el('ul', { id: 'library-list', className: 'lib-grid' }); list.setAttribute('aria-label', 'Library records');
  const box = el('details', { id: 'library-box', className: 'lib-add' }, el('summary', { textContent: 'Add' }),
    el('div', { className: 'lib-pop' },
      el('p', { className: 'note', textContent: 'Keep a take, whitebox clip, reference or sound for this project, with stars. Saved in this browser. Nothing is uploaded.' }),
      el('div', { className: 'bar' }, field('Kind', typeSel), field('Title', title), field('Note (optional)', note), add),
      el('div', { className: 'bar' }, field('Version name', versionName), saveVer),
      el('p', { className: 'note', textContent: 'A saved version is a copy of your whole world as it is right now. Restore puts a saved version back in place of the world you have open; you are asked first, and Undo brings your world back.' })));
  root.append(el('div', { className: 'lib-bar' }, tabs, filterType, filterStars, search, el('span', { className: 'lib-space' }), box, sortSel), confirmBox, status, list);
  showTab('outputs');

  function render() {
    const rows = inTab(combinedItems(lib, app.nlStore().getWorld(), { type: filterType.value || null, minStars: Number(filterStars.value), sort: sortSel.value, query: search.value }), tab);
    list.replaceChildren();
    if (!rows.length) list.append(el('li', { className: 'lib-empty', textContent: !ready ? 'Loading your library...' : tab === 'uploads' ? 'Nothing here yet. Press Add to keep a reference.' : 'Nothing here yet. Runs do not add themselves: press Add to keep a take, clip or sound.' }));
    for (const r of rows) {
      const li = el('li', { className: 'lib-tile' }); li.dataset.id = r.id; li.dataset.from = r.from; li.dataset.stars = String(r.stars);
      const name = el('div', { className: 'lib-name', title: r.note ?? '' }, el('span', { className: 'lib-kind', textContent: `${TYPE_LABELS[r.type]}: ` }), r.title, el('span', { className: 'lib-where', textContent: r.from === 'world' ? ' (kept in this world)' : '' }));
      const acts = el('div', { className: 'lib-acts' });
      for (let n = 1; n <= 5; n++) {
        const b = el('button', { type: 'button', className: 'lib-star', textContent: n <= r.stars ? '★' : '☆', disabled: r.from === 'world' }); b.dataset.act = 'star'; b.dataset.n = String(n); b.dataset.id = r.id; b.id = `library-star-${r.id}-${n}`;
        b.setAttribute('aria-label', `${n} star${n > 1 ? 's' : ''} for ${r.title}`); b.setAttribute('aria-pressed', String(n <= r.stars));
        acts.append(b);
      }
      if (r.from === 'library' && r.type === 'version') { const rb = el('button', { type: 'button', textContent: 'Restore' }); rb.dataset.act = 'restore'; rb.dataset.id = r.id; rb.id = `library-restore-${r.id}`; rb.setAttribute('aria-label', `Restore ${r.title}`); acts.append(rb); }
      if (r.from === 'library') { const d = el('button', { type: 'button', textContent: 'Delete' }); d.dataset.act = 'delete'; d.dataset.id = r.id; d.id = `library-delete-${r.id}`; d.setAttribute('aria-label', `Delete ${r.title}`); acts.append(d); }
      li.append(el('div', { className: 'lib-thumb' }, thumb(r), acts), name, el('div', { className: 'lib-age', textContent: ageText(r.createdAt) }), ...(r.note ? [el('div', { className: 'lib-note', textContent: r.note })] : []));
      list.append(li);
    }
    root.dataset.count = String(rows.length);
  }
  async function change(next, message) {
    try { await saveLibrary(adapter, next); lib = next; render(); tell(true, message); }
    catch (e) { tell(false, e.message); }
  }
  add.addEventListener('click', async () => {
    if (!ready) { tell(false, 'The library is still loading. Try again in a moment.'); return; }
    try {
      const r = addItem(lib, { type: typeSel.value, title: title.value, ...(note.value.trim() ? { note: note.value.trim() } : {}) });
      showTab(libraryTab(typeSel.value)); filterType.value = ''; await change(r.library, `Added ${r.id} to the library.`); title.value = ''; note.value = '';
    } catch (e) { tell(false, e.message); }
  });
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
      else await change(removeItem(lib, b.dataset.id), `Deleted ${b.dataset.id}.`);
    } catch (err) { tell(false, err.message); }
  });
  filterType.addEventListener('change', () => { // stay on this tab when it has that kind (pictures made here are stored as references); otherwise go to the kind's own tab
    if (filterType.value && !inTab(combinedItems(lib, app.nlStore().getWorld(), { type: filterType.value }), tab).length) showTab(libraryTab(filterType.value));
    render();
  });
  for (const c of [filterStars, sortSel]) c.addEventListener('change', render);
  search.addEventListener('input', render);
  app.subscribe(() => render());
  // Another page (Picture Maker's Send to Library) wrote the stored library: read it again, so the next change here does not overwrite that record.
  document.addEventListener('syok:library', () => { loadLibrary(adapter).then((l) => { lib = l; ready = true; render(); }, (e) => { tell(false, e.message); }); });
  render();
  loadLibrary(adapter).then((l) => { lib = l; ready = true; render(); }, (e) => { ready = true; render(); tell(false, `${e.message} It was not changed; fix or clear it before adding records.`); root.dataset.damaged = 'true'; });
}
