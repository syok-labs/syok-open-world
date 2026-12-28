// Share panel (browser layer): "Make share link" packs the whole world into the part of the address after "#", and opening such an
// address restores it as a remix. The fragment is never sent to any server by the browser, so nothing is uploaded.
// All logic is in ./src/share.mjs. Mounts into <div id="share-panel">. No network.
import { needsBundle, sizeWords, wantedFiles, carriedWords } from './src/worldbundle.mjs';
import { bundleOf, download, missingWords } from './bundle-actions.js';
import { worldFileName } from './src/viewmaker.mjs';
import { fabModels } from './src/leaving.mjs';
import { FAB_SENTENCE, TEAM_LABEL } from './src/fab-refs.mjs';
import { worldToFragment, fragmentToWorld, hasShare, noticeFor, hasCaptured, hasMapData, sketchfabNotice, MAP_NOTICE, MAX_FRAGMENT_CHARS } from './src/share.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };

export function mountSharePanel({ app, say, storage }) {
  const root = document.getElementById('share-panel');
  if (!root) return;
  const status = el('p', { id: 'share-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  const make = el('button', { tip: 'Makes a link that shows your world.', id: 'share-make', type: 'button', textContent: 'Make share link' });
  const copy = el('button', { tip: 'Copies the link so you can send it.', id: 'share-copy', type: 'button', textContent: 'Copy link', disabled: true });
  const out = el('input', { tip: 'The link to your shared world.', id: 'share-link', type: 'text', readOnly: true, size: 50 }); out.setAttribute('aria-label', 'Share link');
  const noticeText = el('span', { id: 'share-notice-text', textContent: MAP_NOTICE });
  const notice = el('p', { id: 'share-notice', className: 'note', hidden: true }, noticeText, el('span', { textContent: ' (A reminder, not legal advice.)' }));
  const showNotice = () => { const t = noticeFor(app.nlStore().getWorld()); notice.hidden = !t; if (t) noticeText.textContent = t; };
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Share and remix' }),
    el('p', { className: 'note', textContent: `Packs this whole world into a link (up to ${MAX_FRAGMENT_CHARS / 1024} KB). The world travels inside the link, after the "#", which your browser never sends to any server. Whoever opens it gets their own copy, named "(remix)". A captured place (a splat) travels as its label, file name, scale, levelling and credit only: the splat file is never in a link, so the person who opens it must have the same file.` }),
    el('div', { className: 'bar' }, make, out, copy), notice, status));
  app.subscribe(showNotice); showNotice();

  // A link holds the world's text only, up to 100 KB. A bigger world, or one with imported models or a scan, goes as a whole world file:
  // by a link to the person's own storage, or downloaded. Both buttons stay hidden until they are needed.
  const carry = el('button', { tip: 'Uploads everything to your storage and links it.', id: 'share-carry', type: 'button', textContent: 'Make a link that carries everything', hidden: true });
  const asFile = el('button', { tip: 'Downloads one file with everything in it.', id: 'share-file', type: 'button', textContent: 'Download it as a file', hidden: true });
  const carryNote = el('p', { id: 'share-carry-note', className: 'note', hidden: true, textContent: 'Anyone who has that link can download everything in it, and the link shows your Worker address. Delete the file in My Syok storage below to end it.' });
  // Fab models stay out of a link unless the person says the people who open it work on the project with them. Asked anew for every link.
  const team = el('input', { tip: 'Tick only if everyone who opens it works with you.', id: 'share-team', type: 'checkbox' });
  const teamBox = el('div', { id: 'share-team-box', hidden: true }, el('label', { className: 'check' }, team, ` ${TEAM_LABEL}`),
    el('p', { className: 'note', textContent: `${FAB_SENTENCE} Without this tick a link leaves your Fab models out, and they see a plain box.` }));
  make.parentElement.after(el('div', { className: 'bar' }, carry, asFile), teamBox, carryNote);
  const offerAll = (on) => { carry.hidden = !on || !storage; asFile.hidden = !on; carryNote.hidden = !on || !storage; teamBox.hidden = !on || !storage || !fabModels(app.nlStore().getWorld()).size; team.checked = false; };
  app.subscribe(() => { offerAll(false); });
  carry.addEventListener('click', async () => {
    carry.disabled = true;
    const r = await storage.link(tell, { team: team.checked });
    if (r) {
      out.value = r.url; copy.disabled = false;
      // this link does carry the files, so the warnings that the short link leaves them out would be wrong now; the map credit stays
      const w = app.nlStore().getWorld(), kept = [hasMapData(w) ? MAP_NOTICE : null, sketchfabNotice(w)].filter(Boolean).join('. ');
      noticeText.textContent = kept || MAP_NOTICE; notice.hidden = !kept;
      tell(true, `Link ready: it carries the world${r.words ? ` and ${r.words}` : ''} (${sizeWords(r.size)}, kept in your storage).${missingWords(r.missing)}${r.note}`);
      team.checked = false;
    }
    carry.disabled = false;
  });
  asFile.addEventListener('click', async () => {
    try {
      const world = app.nlStore().getWorld(), r = await bundleOf(world, 'download'), name = `${worldFileName(world.name)}.world.zip`;
      download(r.bytes, name);
      tell(true, `Downloaded ${name} (${sizeWords(r.bytes.length)})${r.words ? ` with ${r.words}` : ''}. Send it any way you like; "Open a world file" opens it.${missingWords(r.missing)}${r.note}`);
    } catch (e) { tell(false, e.message); }
  });

  make.addEventListener('click', () => {
    try {
      const link = location.href.split('#')[0] + worldToFragment(app.nlStore().getWorld());
      out.value = link; copy.disabled = false; showNotice(); root.dataset.linkChars = String(link.length);
      const world = app.nlStore().getWorld(), files = needsBundle(world) ? wantedFiles(world) : null;
      offerAll(!!files);
      tell(true, `Link ready (${Math.ceil(link.length / 1024)} KB). Copy it and send it; opening it makes a remix.${files ? ` It does not carry ${carriedWords(files.models.length, files.scan)}: use a button below for that.` : ''}`);
    } catch (e) {
      out.value = ''; copy.disabled = true; root.dataset.linkChars = '';
      offerAll(e.code === 'too_big');
      tell(false, e.code === 'too_big' ? `${e.message} Or use a button below: it carries everything.` : e.message);
    }
  });
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(out.value); tell(true, 'Link copied.'); }
    catch { out.select(); tell(false, 'Your browser did not allow copying. The link is selected: press Ctrl+C (or Cmd+C).'); }
  });

  // opening an address that carries a world
  function openFromAddress() {
    if (!hasShare(location.hash)) return;
    try {
      const world = fragmentToWorld(location.hash);
      const r = app.openWorld(world);
      history.replaceState(null, '', location.pathname + location.search); // the fragment is used once; a later reload does not undo your edits
      root.dataset.opened = world.name;
      tell(r.ok, r.ok ? `Opened a shared world as a remix: "${world.name}". Your own saved project is untouched until you press Save.${hasCaptured(world) ? ' It has a captured place, but the splat file is not in the link: pick the same file in the Captured panel to see it.' : ''}` : r.message);
    } catch (e) { history.replaceState(null, '', location.pathname + location.search); tell(false, e.message); }
  }
  window.addEventListener('hashchange', openFromAddress);
  openFromAddress();
}
