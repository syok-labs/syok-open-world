// "My Syok storage" (in the Share menu): worlds kept in the person's OWN Syok storage as well as this browser, and the links made from
// there. The routes and rules are in ./src/cloudworlds.mjs; the file that travels is the "everything" world file (./src/worldbundle.mjs).
// Nothing is sent before a press, except after the person ticks "Also keep a copy when I press Save world". No account call is made at load.
import * as cloud from './src/cloudworlds.mjs';
import { sizeWords, MAX_BUNDLE_BYTES } from './src/worldbundle.mjs';
import { bundleOf, openBundle, missingWords, browserRoom } from './bundle-actions.js';
import { downloadKept } from './kept-download.js';

const AUTO_KEY = 'cloud:auto';
const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };

export function mountStoragePanel({ app, say }) {
  const root = document.getElementById('storage-panel');
  const bridge = () => window.SyokOpenWorldBridge;
  if (!root) return { afterSave: async () => {}, send: async () => null };

  const status = el('p', { id: 'cloud-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  const signIn = el('a', { tip: 'Sign in to use your own storage.', id: 'cloud-signin', textContent: 'Sign in', hidden: true });
  const save = el('button', { tip: 'Puts a copy of this world in your storage.', id: 'cloud-save', type: 'button', textContent: 'Save a copy to my storage' });
  const show = el('button', { tip: 'Lists the worlds and links kept there.', id: 'cloud-list-show', type: 'button', textContent: 'Show what is there' });
  const auto = el('input', { tip: 'Each Save world also sends a copy to your storage.', id: 'cloud-auto', type: 'checkbox' });
  const room = el('p', { id: 'cloud-room', className: 'note' });
  const rows = el('ul', { id: 'cloud-list', className: 'shoot-list' }); rows.setAttribute('aria-label', 'Kept in my storage');
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'My Syok storage' }),
    el('p', { className: 'note', textContent: 'Keeps your worlds in your own Syok storage (your own Cloudflare account) as well as this browser, with their imported models and captured scan.' }),
    el('div', { className: 'bar' }, save, show, signIn),
    el('label', { className: 'check' }, auto, ' Also keep a copy when I press Save world'),
    room, status, rows));

  app.keepGet(AUTO_KEY).then((v) => { auto.checked = v === '1'; });
  auto.addEventListener('change', async () => {
    await app.keepPut(AUTO_KEY, auto.checked ? '1' : '0');
    tell(true, auto.checked ? 'From now on, Save world also keeps a new copy in your storage. Old copies stay until you delete them in the list here.' : 'Save world now keeps the world in this browser only.');
  });

  async function ready() {
    signIn.hidden = true;
    const a = await cloud.available(bridge());
    if (a.ok) return true;
    if (a.signIn) { signIn.href = bridge()?.signInUrl?.() ?? '#'; signIn.hidden = false; }
    tell(false, a.message);
    return false;
  }
  async function showRoom(u) {
    const here = await browserRoom();
    room.textContent = `Room left in your storage: ${sizeWords(u.left)} of ${sizeWords(u.quota)}.${here === null ? '' : ` In this browser: ${sizeWords(here)}.`}`;
  }

  // A big upload shows its size and the room left first, and goes on the second press of the same button for the same size.
  let asked = '';
  /** Sends this world (as it is now) to the given folder. -> the kept file, or null after saying why not. */
  async function send({ folder, press = 'save', quiet = false, say: speak = tell, team = false } = {}) {
    if (!(await ready())) return null;
    try {
      const world = app.nlStore().getWorld();
      // only the person's own saved copies keep every file; anything else is a link somebody else opens
      const made = await bundleOf(world, folder === cloud.SAVES ? 'storage' : 'link', { team }), u = await cloud.usage(bridge());
      await showRoom(u);
      const why = cloud.tooBig(made.bytes.length, u, sizeWords);
      if (why) { speak(false, why); return null; }
      const mark = `${press}:${made.bytes.length}`;
      if (made.bytes.length > cloud.CONFIRM_BYTES && asked !== mark) {
        asked = mark;
        speak(!quiet, `This sends ${sizeWords(made.bytes.length)} to your storage, which has ${sizeWords(u.left)} left. Press ${quiet ? '"Save a copy to my storage"' : 'the same button again'} to send it.`);
        return null;
      }
      asked = '';
      speak(true, `Sending ${sizeWords(made.bytes.length)} to your storage...`);
      const how = { blocks: u.blocks, progress: (sent, all) => sent && speak(true, `Sending to your storage: ${sizeWords(sent)} of ${sizeWords(all)}. Keep this page open.`) };
      const file = folder === cloud.LINKS ? await cloud.upload(bridge(), { ...how, folder, name: cloud.fileName(world.name), bytes: made.bytes }) : await cloud.saveCopy(bridge(), { ...how, name: world.name, bytes: made.bytes });
      showRoom(await cloud.usage(bridge())).catch(() => {});
      if (!rows.hidden && rows.childElementCount) refresh().catch(() => {});
      return { file, words: made.words, missing: made.missing, note: made.note, size: made.bytes.length };
    } catch (e) { speak(false, `${e.message} Nothing was lost: the world is still here.`); return null; }
  }
  save.addEventListener('click', async () => {
    save.disabled = true;
    const r = await send({ folder: cloud.SAVES });
    if (r) tell(true, `Kept in your storage (${sizeWords(r.size)})${r.words ? ` with ${r.words}` : ''}.${missingWords(r.missing)}`);
    save.disabled = false;
  });

  async function refresh() {
    const files = await cloud.list(bridge());
    rows.replaceChildren();
    if (!files.length) rows.append(el('li', { className: 'note', textContent: 'Nothing is kept there yet.' }));
    for (const f of files) {
      const what = `${f.name} (${f.friends ? 'for friends' : f.link ? 'link' : 'saved'}, ${sizeWords(f.size)}, ${f.createdAt ? new Date(f.createdAt).toISOString().slice(0, 16).replace('T', ' ') : ''})`;
      const open = el('button', { type: 'button', className: 'cloud-open', tip: 'Opens this copy in the editor.', textContent: 'Open' });
      const del = el('button', { type: 'button', className: 'cloud-delete', tip: f.link ? 'Deletes this file, which ends its link.' : 'Deletes this copy from your storage.', textContent: 'Delete' });
      // two presses, because the world on screen goes away and Undo does not bring it back
      open.addEventListener('click', async () => {
        if (open.dataset.sure !== '1') { open.dataset.sure = '1'; open.textContent = 'Press again to replace the world on screen'; return; }
        delete open.dataset.sure; open.textContent = 'Open';
        open.disabled = true;
        try { tell(true, 'Downloading...'); const r = await openBundle(app, await downloadKept(f.url, MAX_BUNDLE_BYTES, (got, all) => tell(true, `Downloading: ${sizeWords(got)} of ${sizeWords(all)}.`))); tell(r.ok, r.ok ? `${r.message} Undo does not bring the old world back.` : r.message); }
        catch (e) { tell(false, e.message); }
        open.disabled = false;
      });
      // two presses, because a deleted file cannot be brought back
      del.addEventListener('click', async () => {
        if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = 'Press again to delete'; return; }
        try { await cloud.remove(bridge(), f.id); await refresh(); showRoom(await cloud.usage(bridge())); tell(true, f.link ? 'Deleted. Its link stops working within an hour.' : 'Deleted from your storage.'); }
        catch (e) { tell(false, e.message); }
      });
      const li = el('li', { className: 'bar' }, el('span', { textContent: what }), ...(f.friends ? [] : [open]), del); li.dataset.id = f.id;
      rows.append(li);
    }
  }
  show.addEventListener('click', async () => {
    if (!(await ready())) return;
    try { await refresh(); await showRoom(await cloud.usage(bridge())); tell(true, 'This is what your storage holds.'); }
    catch (e) { tell(false, e.message); }
  });

  return {
    /** After Save world: only when the tick is on. Adds its own line to the one Save world showed. */
    async afterSave(saved) {
      if (!auto.checked || !saved?.ok) return;
      const both = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message: `${saved.message} ${message}` }); };
      const r = await send({ folder: cloud.SAVES, press: 'save', quiet: true, say: both });
      if (r) both(true, `A copy is in your Syok storage too.${missingWords(r.missing)}`);
    },
    send,
    /** A link to a copy of this world kept in the person's own storage. -> the address, or null after saying why. */
    async link(speak, { team = false } = {}) {
      const r = await send({ folder: cloud.LINKS, press: 'link', say: speak, team });
      if (!r) return null;
      const fragment = cloud.linkFragment(bridge().workerName(), r.file.id);
      if (!fragment) { speak(false, 'The link could not be made for this address.'); return null; }
      return { ...r, url: location.href.split('#')[0] + fragment };
    },
    ready,
  };
}

/** Opening a link to a world kept in somebody's storage: the person is asked before anything is downloaded. */
export function mountStorageLinks({ app, say }) {
  function offer() {
    const url = cloud.linkTarget(location.hash);
    if (!url) return;
    history.replaceState(null, '', location.pathname + location.search);
    const go = el('button', { tip: 'Downloads the shared world and opens it.', id: 'from-open', type: 'button', textContent: 'Open it' });
    const no = el('button', { tip: 'Closes this without downloading anything.', id: 'from-decline', type: 'button', textContent: 'Not now' });
    const card = el('div', { id: 'from-card', className: 'live-card', role: 'dialog' },
      el('h2', { textContent: 'Open a shared world?' }),
      el('p', { textContent: `It is downloaded from the sharer's own storage (${new URL(url).hostname}), with any 3D models and scan in it. Opening it replaces what is on your screen now, so save your own world first if you want to keep it.` }),
      el('div', { className: 'bar' }, go, no));
    card.setAttribute('aria-label', 'Open a shared world');
    go.addEventListener('click', async () => {
      go.disabled = no.disabled = true;
      say({ ok: true, message: 'Downloading the shared world...' });
      let r;
      try { r = await openBundle(app, await downloadKept(url, MAX_BUNDLE_BYTES, (got, all) => say({ ok: true, message: `Downloading the shared world: ${sizeWords(got)} of ${sizeWords(all)}.` })), { remix: true }); } catch (e) { r = { ok: false, message: e.message }; }
      card.remove();
      document.documentElement.dataset.fromLink = String(r.ok);
      say(r);
    });
    no.addEventListener('click', () => card.remove());
    document.body.append(card);
  }
  window.addEventListener('hashchange', offer);
  offer();
}
