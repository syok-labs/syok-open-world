// Versions panel (browser layer): named snapshots of the whole world, kept on this device only (up to 20).
// All logic is in ./src/versions.mjs. Stored through the same storage the editor uses for Save (app.keepGet / keepPut / keepRemove).
// Restore replaces the world as ONE undo step (app.restoreWorld). No network. Mounts into <div id="versions-panel">.
import { parseVersions, serializeVersions, saveVersion, deleteVersion, restoreVersion, listVersions, capturedText, diffWorlds, VERSIONS_NAME, MAX_VERSIONS, MAX_NAME } from './src/versions.mjs';
import { logRow } from './log-row.js';
import { bundleOf, download, missingWords } from './bundle-actions.js';
import { worldFileName } from './src/viewmaker.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };

export function mountVersionsPanel({ app, say }) {
  const root = document.getElementById('versions-panel');
  if (!root) return;
  let store = parseVersions(null).store, ready = false;
  document.addEventListener('syok:log-row', (e) => logRow(app, e.detail)); // the Film and agent panels only announce their jobs; the Activity row is written here
  const world = () => app.nlStore().getWorld();
  const status = el('p', { id: 'versions-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  const name = el('input', { tip: 'Type a name to remember this version by.', id: 'versions-name', type: 'text', maxLength: MAX_NAME, size: 28 }); name.setAttribute('aria-label', 'Version name');
  const save = el('button', { tip: 'Keeps a copy of the world as it is now.', id: 'versions-save', type: 'button', textContent: 'Save a version' });
  const list = el('ul', { id: 'versions-list', className: 'shoot-list' }); list.setAttribute('aria-label', 'Saved versions');
  const diff = el('p', { id: 'versions-diff', className: 'note', role: 'status', tabIndex: 0, tip: 'Tells you what differs from the chosen version.' }); diff.setAttribute('aria-live', 'polite');
  root.append(el('details', { id: 'versions-box', className: 'panel' }, el('summary', { tip: 'Shows the copies of this world you saved.', textContent: 'Versions of this world' }),
    el('p', { className: 'note', textContent: `Save the world as it is now under a name (up to ${MAX_VERSIONS}). Kept on this device only; nothing is uploaded. Restore puts a version back as one step, and Undo brings your world back. A captured place (a splat) is kept as its label, file name, scale, levelling and credit only: the splat file is never kept in a version, so after a restore pick the same file again in the Captured panel, unless this browser still keeps it (the last 3 scans), when it comes back by itself.` }),
    el('div', { className: 'bar' }, el('label', { textContent: 'Name ' }, name), save), list, diff, status));

  const write = async (next) => {
    const text = serializeVersions(next);
    const ok = text === null ? await app.keepRemove(VERSIONS_NAME) : await app.keepPut(VERSIONS_NAME, text);
    if (!ok) throw new Error('This browser would not keep the versions (its storage is blocked or full).');
    store = next;
  };
  function render() {
    list.replaceChildren();
    const rows = listVersions(store);
    if (!rows.length) list.append(el('li', { className: 'note', textContent: ready ? 'No saved versions yet.' : 'Loading...' }));
    for (const r of rows) {
      const li = el('li', { className: 'bar' }); li.dataset.id = r.id;
      li.append(el('span', { textContent: `${r.name} (${r.items} item${r.items === 1 ? '' : 's'}, ${r.savedAt.slice(0, 16).replace('T', ' ')})${capturedText(r.captured)}` }));
      for (const [act, text] of [['compare', 'Changes since'], ['restore', 'Restore'], ['delete', 'Delete']]) {
        const b = el('button', { type: 'button', textContent: text, tip: `${text} the saved version called ${r.name}.`, id: `versions-${act}-${r.id}` }); b.dataset.act = act; b.dataset.id = r.id; b.setAttribute('aria-label', `${text} ${r.name}`); li.append(b);
      }
      // the version with its imported models and scan, as one file that "Open a world file" opens complete
      const whole = el('button', { type: 'button', textContent: 'World file', tip: `Downloads ${r.name} with its models and scan.`, id: `versions-file-${r.id}` }); whole.dataset.act = 'file'; whole.dataset.id = r.id; whole.setAttribute('aria-label', `World file of ${r.name}`); li.append(whole);
      list.append(li);
    }
    root.dataset.count = String(store.versions.length);
  }
  // The one way a version is saved: the button below, and any page that must keep the world before replacing it.
  async function keepNow(as) {
    try { const r = saveVersion(store, world(), as); await write(r.store); render(); tell(true, `Saved ${r.id}.`); logRow(app, { task: 'Version saved', status: 'Succeeded', detail: `${r.id}: ${r.store.versions.at(-1).name}`, route: 'activity' }); return { ok: true, message: `Saved ${r.id}.` }; }
    catch (e) { tell(false, e.message); logRow(app, { task: 'Version saved', status: 'Failed', detail: e.message, route: 'activity' }); return { ok: false, message: e.message }; }
  }
  save.addEventListener('click', async () => {
    if (!ready) { tell(false, 'Still loading your versions. Try again in a moment.'); return; }
    if ((await keepNow(name.value)).ok) name.value = '';
  });
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    try {
      const id = b.dataset.id;
      if (b.dataset.act === 'compare') { const d = diffWorlds(restoreVersion(store, id), world()); diff.textContent = `Since ${id}: ${d.summary}`; diff.dataset.summary = d.summary; return; }
      if (b.dataset.act === 'file') {
        const w = restoreVersion(store, id), made = await bundleOf(w, 'download'), file = `${worldFileName(w.name)}-${id}.world.zip`;
        download(made.bytes, file);
        tell(true, `Downloaded ${file}${made.words ? ` with ${made.words}` : ''}.${missingWords(made.missing)}${made.note}`); return;
      }
      if (b.dataset.act === 'restore') { const w = restoreVersion(store, id), r = app.restoreWorld(w); logRow(app, { task: 'Version restored', status: r.ok ? 'Succeeded' : 'Failed', detail: r.ok ? id : r.message, route: 'activity' }); const cap = (w.layers.ground?.items ?? []).find((x) => x && x.kind === 'splat'); tell(r.ok, r.ok ? `Restored ${id}. Your earlier world is one Undo away.${cap ? ` It has a captured place, but the splat file is not in a version: pick "${cap.fileName}" again to draw it.` : ''}` : r.message); return; }
      await write(deleteVersion(store, id)); render(); tell(true, `Deleted ${id}.`);
    } catch (err) { tell(false, err.message); }
  });
  render();
  let damaged = false;
  const loaded = Promise.resolve(app.keepGet(VERSIONS_NAME)).then((raw) => {
    const r = parseVersions(raw); store = r.store; ready = true; damaged = r.damaged; render();
    if (r.damaged) { root.dataset.damaged = 'true'; tell(false, 'The saved versions on this device could not be read, so none are shown. Saving a new one replaces them.'); }
    else if (r.ignored) tell(false, `${r.ignored} saved version${r.ignored === 1 ? ' was' : 's were'} damaged and ignored.`);
  });
  document.addEventListener('syok:world-facts', (e) => { e.detail.waits.push(loaded.then(() => { if (!damaged) e.detail.versions = store.versions; }, () => {})); });
  // detail: { name }. The listener puts detail.done, a promise of { ok, message }. ok only when the version will still be there after a reload.
  // An unreadable store is not written over without the person pressing Save themself.
  document.addEventListener('syok:keep-version', (e) => {
    e.detail.done = loaded.then(() => {
      if (!app.lasting()) return { ok: false, message: 'This browser blocks storage, so nothing can be kept after the page closes.' };
      if (damaged && !store.versions.length) return { ok: false, message: 'The versions already saved on this device could not be read, so nothing was written over them.' };
      return keepNow(e.detail.name);
    });
  });
}
