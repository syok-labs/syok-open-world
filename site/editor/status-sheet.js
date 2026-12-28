// System status (account menu): a sheet that checks each thing when it opens. It only reads: nothing is sent to an engine and nothing is spent.
import { statusRows, statusSummary, STATES, ENGINE_CALLS } from './src/systemstatus.mjs';
import { mapDownloadBlocked } from './src/advsettings.mjs';
import { openEnvelope } from './src/storage.mjs';
import { saveWorld } from './src/world.mjs';
import { SAVE_NAME } from './src/editor/app.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };

export function mountStatus({ app }) {
  const list = el('ul', { id: 'status-rows', className: 'status-rows' });
  const summary = el('p', { id: 'status-summary' });
  summary.setAttribute('role', 'status'); summary.setAttribute('aria-live', 'polite');
  const signIn = el('a', { id: 'status-signin', textContent: 'Sign in', tip: 'Signs you in to your Syok account.', hidden: true });
  const again = el('button', { id: 'status-again', type: 'button', textContent: 'Check again', tip: 'Runs every check once more.' });
  const close = el('button', { id: 'status-close', type: 'button', textContent: 'Close', tip: 'Closes the status sheet.' });
  const dialog = el('dialog', { id: 'status-dialog', className: 'toolbook-dialog' }, el('h2', { id: 'status-title', textContent: 'System status' }), summary, list, el('div', { className: 'bar' }, signIn, again, close));
  dialog.setAttribute('aria-labelledby', 'status-title');
  document.body.append(dialog);

  const storage = () => { try { return window.localStorage; } catch { return null; } };
  function webgl() {
    try {
      const gl = document.createElement('canvas').getContext('webgl2') ?? document.createElement('canvas').getContext('webgl');
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      return !!gl;
    } catch { return false; }
  }
  async function lastSave() {
    const raw = await app.keepGet(SAVE_NAME);
    if (!raw) return null;
    try {
      const saved = openEnvelope(raw), env = JSON.parse(raw);
      return { savedAt: new Date(env.savedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }), same: saveWorld(saved) === saveWorld(app.nlStore().getWorld()) };
    } catch { return 'unreadable'; }
  }

  let run = 0;
  async function check() {
    const mine = ++run, bridge = window.SyokOpenWorldBridge;
    summary.textContent = 'Checking…'; list.replaceChildren(); again.disabled = true;
    const signedIn = !!bridge?.signedIn?.(), switchOff = mapDownloadBlocked(storage()) !== null;
    let answer = null, engines = null;
    if (signedIn && !switchOff) {
      const ask = (path) => bridge.api(path, { method: 'GET' });
      try { await ask('/v1/me'); answer = { ok: true }; } catch (e) { answer = { ok: false, message: e?.message }; }
      if (answer.ok) {
        const names = Object.keys(ENGINE_CALLS), got = await Promise.allSettled(names.map((n) => ask(ENGINE_CALLS[n])));
        engines = Object.fromEntries(names.map((n, i) => [n, got[i].status === 'fulfilled' ? got[i].value : null]));
      }
    }
    let estimate = {};
    try { estimate = (await navigator.storage?.estimate?.()) ?? {}; } catch { estimate = {}; }
    const rows = statusRows({ signedIn, switchOff, answer, engines, storage: { lasting: app.lasting(), usage: estimate.usage, quota: estimate.quota }, webgl: webgl(), save: await lastSave(), fresh: app.isUnchangedNewWorld() });
    if (mine !== run) return;
    signIn.hidden = signedIn || !bridge?.signInUrl;
    if (!signIn.hidden) signIn.href = bridge.signInUrl(location.pathname + location.hash);
    list.replaceChildren(...rows.map((r) => {
      const li = el('li', {}, el('b', { textContent: r.label }), el('span', { className: 'status-state', textContent: STATES[r.state] }), el('small', { textContent: r.text }));
      li.dataset.row = r.id; li.dataset.state = r.state;
      return li;
    }));
    summary.textContent = statusSummary(rows);
    again.disabled = false;
  }
  again.addEventListener('click', check);
  close.addEventListener('click', () => dialog.close());
  const open = () => { if (!dialog.open) dialog.showModal(); return check(); };
  document.getElementById('acct-status')?.addEventListener('click', open);
  return { open };
}
