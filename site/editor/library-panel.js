// Library tab (browser layer): lists every take, whitebox clip, reference and sound with stars, and keeps them in this browser.
// All logic is in ./src/library.mjs. Records are saved through the same browser store the project uses (the adapter passed in).
// Mounts into <div id="library-panel">. No network. Records the world itself holds in its events layer are listed too (read only).
import { createLibrary, addItem, saveVersion, restoreVersion, removeItem, setStars, combinedItems, loadLibrary, saveLibrary, ITEM_TYPES, TYPE_LABELS, SORTS, MAX_TITLE, MAX_NOTE } from './src/library.mjs';

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const field = (label, input) => { const l = el('label', { textContent: label }); l.append(input); return l; };
const ADDABLE = ITEM_TYPES.filter((t) => t !== 'version');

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
  const filterType = el('select', { id: 'library-filter-type' }, el('option', { value: '', textContent: 'All kinds' }), ...ITEM_TYPES.map((t) => el('option', { value: t, textContent: TYPE_LABELS[t] })));
  const filterStars = el('select', { id: 'library-filter-stars' }, ...[0, 1, 2, 3, 4, 5].map((n) => el('option', { value: String(n), textContent: n ? `${n} star${n > 1 ? 's' : ''} or more` : 'Any stars' })));
  const sortSel = el('select', { id: 'library-sort' }, ...SORTS.map((s) => el('option', { value: s, textContent: { newest: 'Newest first', oldest: 'Oldest first', stars: 'Most stars', title: 'Title A to Z' }[s] })));
  const search = el('input', { id: 'library-search', type: 'search', size: 16 });
  const versionName = el('input', { id: 'library-version-name', type: 'text', maxLength: MAX_TITLE, size: 28 });
  const saveVer = el('button', { id: 'library-save-version', type: 'button', textContent: 'Save a version' });
  const confirmText = el('span', { id: 'library-restore-text' });
  const confirmYes = el('button', { id: 'library-restore-yes', type: 'button', textContent: 'Yes, replace my world' });
  const confirmNo = el('button', { id: 'library-restore-no', type: 'button', textContent: 'Cancel' });
  const confirmBox = el('div', { id: 'library-restore-confirm', hidden: true, role: 'alertdialog' }, confirmText, confirmYes, confirmNo);
  confirmBox.setAttribute('aria-label', 'Confirm restore');
  let pendingRestore = null;
  const list = el('ul', { id: 'library-list', className: 'shoot-list' }); list.setAttribute('aria-label', 'Library records');
  root.append(el('details', { id: 'library-box', className: 'panel' }, el('summary', { textContent: 'Library: takes, whitebox clips, references, sounds' }),
    el('p', { className: 'note', textContent: 'Everything you keep for this project, with stars. Saved in this browser. Nothing is uploaded.' }),
    el('div', { className: 'bar' }, field('Kind', typeSel), field('Title', title), field('Note (optional)', note), add),
    el('div', { className: 'bar' }, field('Version name', versionName), saveVer),
    el('p', { className: 'note', textContent: 'A saved version is a copy of your whole world as it is right now. Restore puts a saved version back in place of the world you have open; you are asked first, and Undo brings your world back.' }),
    confirmBox,
    el('div', { className: 'bar' }, field('Show', filterType), field('Stars', filterStars), field('Order', sortSel), field('Search', search)),
    list, status));

  function render() {
    const rows = combinedItems(lib, app.nlStore().getWorld(), { type: filterType.value || null, minStars: Number(filterStars.value), sort: sortSel.value, query: search.value });
    list.replaceChildren();
    if (!rows.length) list.append(el('li', { className: 'note', textContent: ready ? 'Nothing here yet. Add a take, clip, reference or sound above.' : 'Loading your library...' }));
    for (const r of rows) {
      const li = el('li', { className: 'bar' }); li.dataset.id = r.id; li.dataset.from = r.from; li.dataset.stars = String(r.stars);
      li.append(el('span', { textContent: `${TYPE_LABELS[r.type]}: ${r.title}${r.from === 'world' ? ' (kept in this world)' : ''}${r.note ? ` - ${r.note}` : ''}` }));
      for (let n = 1; n <= 5; n++) {
        const b = el('button', { type: 'button', textContent: n <= r.stars ? '★' : '☆', disabled: r.from === 'world' }); b.dataset.act = 'star'; b.dataset.n = String(n); b.dataset.id = r.id; b.id = `library-star-${r.id}-${n}`;
        b.setAttribute('aria-label', `${n} star${n > 1 ? 's' : ''} for ${r.title}`); b.setAttribute('aria-pressed', String(n <= r.stars));
        li.append(b);
      }
      if (r.from === 'library' && r.type === 'version') { const rb = el('button', { type: 'button', textContent: 'Restore' }); rb.dataset.act = 'restore'; rb.dataset.id = r.id; rb.id = `library-restore-${r.id}`; rb.setAttribute('aria-label', `Restore ${r.title}`); li.append(rb); }
      if (r.from === 'library') { const d = el('button', { type: 'button', textContent: 'Delete' }); d.dataset.act = 'delete'; d.dataset.id = r.id; d.id = `library-delete-${r.id}`; d.setAttribute('aria-label', `Delete ${r.title}`); li.append(d); }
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
      await change(r.library, `Added ${r.id} to the library.`); title.value = ''; note.value = '';
    } catch (e) { tell(false, e.message); }
  });
  saveVer.addEventListener('click', async () => {
    if (!ready) { tell(false, 'The library is still loading. Try again in a moment.'); return; }
    try {
      const r = saveVersion(lib, app.nlStore().getWorld(), versionName.value || `${app.worldName()} (saved version)`);
      await change(r.library, `Saved a version of your world as ${r.id}.`); versionName.value = '';
    } catch (e) { tell(false, e.message); }
  });
  const closeConfirm = () => { pendingRestore = null; confirmBox.hidden = true; };
  confirmNo.addEventListener('click', () => { closeConfirm(); tell(true, 'Nothing was changed.'); });
  confirmYes.addEventListener('click', () => {
    const id = pendingRestore; closeConfirm(); if (!id) return;
    try { const r = app.restoreWorld(restoreVersion(lib, id)); tell(r.ok, r.ok ? `Restored ${id}. Your earlier world is one Undo away.` : r.message); }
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
  for (const c of [filterType, filterStars, sortSel]) c.addEventListener('change', render);
  search.addEventListener('input', render);
  app.subscribe(() => render());
  // Another page (Picture Maker's Send to Library) wrote the stored library: read it again, so the next change here does not overwrite that record.
  document.addEventListener('syok:library', () => { loadLibrary(adapter).then((l) => { lib = l; ready = true; render(); }, (e) => { tell(false, e.message); }); });
  render();
  loadLibrary(adapter).then((l) => { lib = l; ready = true; render(); }, (e) => { ready = true; render(); tell(false, `${e.message} It was not changed; fix or clear it before adding records.`); root.dataset.damaged = 'true'; });
}
