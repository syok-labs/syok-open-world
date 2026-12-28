// The "Sketchfab" tab of the Free assets shelf (docs/sketchfab.md). Browser layer only. assets-panel.js makes this only when the client ID is
// filled in, so without it nothing here is on the page. Signing in opens Sketchfab in a small window; its answer comes back over a channel.
import { newState, authorizeUrl, PROVIDED_LINE, LICENCE_NAMES, MESSAGES } from './src/sketchfab.mjs';
import { sketchfabService, sketchfabBlocked } from './sketchfab-service.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
export const SKETCHFAB_TAB = { id: 'sketchfab', label: 'Sketchfab', tip: 'Shows free 3D models that people shared.', many: 'models' };

export function createSketchfabTab({ say }) {
  const note = el('p', { id: 'sketchfab-note', className: 'note', textContent: `${PROVIDED_LINE}. Each one keeps its author's credit.` });
  const connect = el('button', { type: 'button', id: 'sketchfab-connect', textContent: 'Connect Sketchfab', tip: 'Signs you in, so that you can download models.' });
  const disconnect = el('button', { type: 'button', id: 'sketchfab-disconnect', textContent: 'Disconnect', tip: 'Forgets your Sketchfab sign-in in this browser.', hidden: true });
  const bar = el('div', { id: 'sketchfab-bar', hidden: true }, note, el('div', { className: 'bar' }, connect, disconnect));
  let waiting = null;   // the state sent to Sketchfab, while its window is open

  async function mark() {
    const on = await sketchfabService().connected();
    connect.hidden = on; disconnect.hidden = !on;
    bar.dataset.connected = String(on);
  }
  // The window is opened straight from the press (or the browser blocks it), and cut loose from this page before it goes anywhere.
  connect.addEventListener('click', () => {
    const off = sketchfabBlocked();
    if (off) { say(off); return; }
    const state = newState((n) => crypto.getRandomValues(new Uint8Array(n)));
    const win = window.open('about:blank', '_blank', 'popup,width=560,height=720');
    if (!win) { say('Your browser blocked the sign-in window. Allow pop-ups for this page, then press Connect Sketchfab again.'); return; }
    win.opener = null;
    win.location.replace(authorizeUrl(state));
    waiting = state;
    say('Sign in to Sketchfab in the window that opened.');
  });
  const channel = new BroadcastChannel('syok-sketchfab-signin');
  channel.addEventListener('message', async (e) => {
    if (e.data?.type !== 'returned' || !waiting) return;   // another tab's sign-in
    const r = await sketchfabService().connect(e.data.fragment, waiting);
    channel.postMessage({ type: 'answered', ok: r.ok });
    say(r.ok ? 'Sketchfab is connected. Pick a model.' : r.message);
    if (!r.ok) return;   // a wrong answer does not end the wait for the right one
    waiting = null;
    await mark();
    document.dispatchEvent(new CustomEvent('syok:sketchfab-connected'));
  });
  disconnect.addEventListener('click', async () => {
    waiting = null;
    await sketchfabService().disconnect();
    await mark();
    say('Sketchfab is disconnected here. Models already in your world stay.');
  });

  function card(entry, pick) {
    const picture = el('img', { loading: 'lazy', decoding: 'async', alt: '', width: 256, height: 256, referrerPolicy: 'no-referrer' });
    if (entry.thumb) picture.src = entry.thumb; else picture.style.visibility = 'hidden';
    picture.addEventListener('error', () => { picture.style.visibility = 'hidden'; });
    const b = el('button', { type: 'button', className: 'assets-card', tip: entry.tooBig ? 'This one cannot be added, because it is too big.' : 'Downloads this model and puts it into your world.' },
      picture, el('span', { textContent: entry.name }), el('small', { textContent: `by ${entry.author}` }), el('small', { textContent: LICENCE_NAMES[entry.licence] }));
    b.dataset.id = entry.id;
    if (entry.tooBig) {
      b.setAttribute('aria-disabled', 'true'); b.dataset.big = 'true';
      b.append(el('small', { textContent: 'Too big for this page' }));
    } else b.addEventListener('click', () => pick(entry));
    const link = el('a', { className: 'sketchfab-link', href: entry.page, target: '_blank', rel: 'noopener noreferrer', textContent: 'View on Sketchfab', tip: 'Opens the page of this model in a new tab.' });
    return el('div', { className: 'sketchfab-card' }, b, link);
  }

  return {
    bar,
    show(on) { bar.hidden = !on; if (on) mark(); },
    // -> { ok, message, nodes, count } for these words
    async results(words, pick) {
      const off = sketchfabBlocked();
      if (off) return { ok: false, message: off };
      if (!words) return { ok: true, message: 'Type what you want to find, such as chair.', nodes: [] };
      const r = await sketchfabService().search(words);
      if (!r.ok) return r;
      const message = r.entries.length ? (r.partial ? 'Sketchfab answered only part of the search, so some models are missing.' : '') : 'No models match those words.';
      return { ok: true, message, nodes: r.entries.length ? [el('div', { className: 'assets-cards' }, ...r.entries.map((e) => card(e, pick)))] : [] };
    },
    signedOutText: MESSAGES.connectFirst,
    mark,
  };
}
