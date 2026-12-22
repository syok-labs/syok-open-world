// Library tab (browser layer): lists every take, whitebox clip, reference and sound with stars, and keeps them in this browser.
// All logic is in ./src/library.mjs. Records are saved through the same browser store the project uses (the adapter passed in).
// Mounts into <div id="library-panel">. No network. Records the world itself holds in its events layer are listed too (read only).
import { createLibrary, addItem, removeItem, setStars, combinedItems, loadLibrary, saveLibrary, ITEM_TYPES, TYPE_LABELS, SORTS, MAX_TITLE, MAX_NOTE } from './src/library.mjs';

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
  const list = el('ul', { id: 'library-list', className: 'shoot-list' }); list.setAttribute('aria-label', 'Library records');
  root.append(el('details', { id: 'library-box', className: 'panel' }, el('summary', { textContent: 'Library: takes, whitebox clips, references, sounds' }),
    el('p', { className: 'note', textContent: 'Everything you keep for this project, with stars. Saved in this browser. Nothing is uploaded.' }),
    el('div', { className: 'bar' }, field('Kind', typeSel), field('Title', title), field('Note (optional)', note), add),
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
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    try {
      if (b.dataset.act === 'star') { const cur = lib.items.find((i) => i.id === b.dataset.id)?.stars; const n = Number(b.dataset.n); await change(setStars(lib, b.dataset.id, cur === n ? 0 : n), `Set ${b.dataset.id} to ${cur === n ? 0 : n} star${cur === n ? 's' : n > 1 ? 's' : ''}.`); }
      else await change(removeItem(lib, b.dataset.id), `Deleted ${b.dataset.id}.`);
    } catch (err) { tell(false, err.message); }
  });
  for (const c of [filterType, filterStars, sortSel]) c.addEventListener('change', render);
  search.addEventListener('input', render);
  app.subscribe(() => render());
  render();
  loadLibrary(adapter).then((l) => { lib = l; ready = true; render(); }, (e) => { ready = true; render(); tell(false, `${e.message} It was not changed; fix or clear it before adding records.`); root.dataset.damaged = 'true'; });
}
