// Share panel (browser layer): "Make share link" packs the whole world into the part of the address after "#", and opening such an
// address restores it as a remix. The fragment is never sent to any server by the browser, so nothing is uploaded.
// All logic is in ./src/share.mjs. Mounts into <div id="share-panel">. No network.
import { worldToFragment, fragmentToWorld, hasShare, noticeFor, hasCaptured, MAP_NOTICE, MAX_FRAGMENT_CHARS } from './src/share.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };

export function mountSharePanel({ app, say }) {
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

  make.addEventListener('click', () => {
    try {
      const link = location.href.split('#')[0] + worldToFragment(app.nlStore().getWorld());
      out.value = link; copy.disabled = false; root.dataset.linkChars = String(link.length);
      tell(true, `Link ready (${Math.ceil(link.length / 1024)} KB). Copy it and send it; opening it makes a remix.`);
    } catch (e) { out.value = ''; copy.disabled = true; root.dataset.linkChars = ''; tell(false, e.message); }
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
