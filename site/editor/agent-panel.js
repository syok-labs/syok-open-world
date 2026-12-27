// Outside-agent control (browser layer, DOM only), part of Settings > Advanced. OFF by default and off again every time the page opens: only the list of allowed origins is kept (on this
// device), never the on switch. Turning it on follows the same pattern as the rest of Settings > Advanced: change the draft, tick the risk box, press Apply (disabled until the box is ticked).
// While it is on, this page offers the page object window.SyokOpenWorldAgent and answers postMessage requests, but ONLY from origins on the list (exact match) and only back to that origin.
// The interface is given the editor app and nothing else: no bridge, no sign-in, no saved endpoint, no key. All rules and answers are in ./src/agentapi.mjs; see docs/agent-api.md.
// Mounts into the "Advanced" box made by settings-panel.js (or into <div id="settings-panel"> when that box is missing).
import { AGENT_CONSENT_TEXT, MAX_ORIGINS, PROTOCOL, createAgentApi, handleMessage, loadAgentConfig, saveAgentConfig, normaliseAgentConfig, normaliseOrigin, applyAgentConfig, describeAgentChanges } from './src/agentapi.mjs';
import { logChange, changeNote } from './ai-changes.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const OBJECT_NAME = 'SyokOpenWorldAgent';
const CHANGES = ['apply', 'undo', 'redo', 'export'];   // the calls that do something: each gets an Activity row (reads do not)

export function mountAgentPanel({ app, say } = {}) {
  const host = document.getElementById('adv-box') || document.getElementById('settings-panel');
  if (!host || !app) return;
  const store = (() => { try { return window.localStorage; } catch { return { getItem() { return null; }, setItem() { throw new Error('blocked'); } }; } })();
  let applied = { enabled: false, config: loadAgentConfig(store) };            // enabled is never read from storage
  let draft = { enabled: false, origins: [...applied.config.origins] };
  let consentSnap = '', calls = 0, last = '';
  const api = createAgentApi({ app });

  const state = el('p', { id: 'agent-state', className: 'note', role: 'status' }); state.setAttribute('aria-live', 'polite');
  const enabled = el('input', { tip: 'Lets another program send changes to this page.', id: 'agent-enabled', type: 'checkbox' });
  const list = el('ul', { id: 'agent-origins', className: 'shoot-list' }); list.setAttribute('aria-label', 'Origins allowed to talk to this page');
  const origin = el('input', { tip: 'Type the web address of the allowed program.', id: 'agent-origin', type: 'text', maxLength: 200, size: 36, autocomplete: 'off', spellcheck: false, placeholder: 'Origin of the page or program, starting with https' }); origin.setAttribute('aria-label', 'Origin to allow');
  const add = el('button', { tip: 'Adds that address to the allowed list.', id: 'agent-add', type: 'button', textContent: 'Add origin' });
  const changes = el('ul', { id: 'agent-changes' }); changes.setAttribute('aria-label', 'What Apply will change for outside-agent control');
  const consent = el('input', { tip: 'Tick to agree to these access changes.', id: 'agent-consent', type: 'checkbox' });
  const apply = el('button', { tip: 'Saves who is allowed to send changes.', id: 'agent-apply', type: 'button', textContent: 'Apply', disabled: true });
  const discard = el('button', { tip: 'Throws away changes you have not saved.', id: 'agent-discard', type: 'button', textContent: 'Discard changes' });
  const status = el('p', { id: 'agent-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const msg = (t, ok = true) => { status.textContent = t; status.dataset.ok = String(ok); if (say) say({ ok, message: t }); };

  const box = el('fieldset', { id: 'agent-box', className: 'panel' }, el('legend', { textContent: 'Outside-agent control (off)' }),
    el('p', { className: 'note', textContent: `Lets another page or program read this world, check and apply changes, undo and export, through window.${OBJECT_NAME} and messages. It is off now and is off again each time this page opens. While it is on, anything on the origins listed here (and any script on this page) can change or export your world, and each change can use your work or credits. It cannot see keys, sign-in, saved endpoints or the Syok connection, and it makes no network calls of its own. Messages from any origin not listed are ignored.` }),
    el('p', { id: 'agent-self', className: 'note', textContent: `This page's own origin is ${window.location.origin}. List an origin only if you trust it.` }),
    el('div', { className: 'bar' }, el('label', {}, enabled, ' Allow outside agents to control this page (this visit only)')), state,
    list, el('div', { className: 'bar' }, origin, add),
    el('p', { className: 'note', textContent: 'What Apply will change:' }), changes,
    el('div', { className: 'bar' }, el('label', {}, consent, ' ' + AGENT_CONSENT_TEXT)),
    el('div', { className: 'bar' }, apply, discard), status);
  host.append(box);

  // ---- the two doors: the page object and postMessage. Both exist only while it is on. ----
  const run = (method, params) => { calls += 1; last = typeof method === 'string' ? method.slice(0, 20) : '?'; const r = api.call(method, params); drawState(); if (r.ok && typeof r.changed === 'boolean') { changeNote(state, `Developer: ${r.line}`); if (r.changed) logChange(app, { tool: 'developer', line: r.line }); } if (CHANGES.includes(method)) document.dispatchEvent(new CustomEvent('syok:log-row', { detail: { task: `Agent: ${method}`, status: r.ok && r.changed !== false ? 'Succeeded' : 'Failed', detail: r.ok ? r.message ?? r.filename ?? '' : r.error, route: 'developer' } })); return r; };
  function onMessage(ev) {
    const r = handleMessage({ origin: ev.origin, data: ev.data }, { enabled: applied.enabled, origins: applied.config.origins, api: { call: run } });
    if (!r || !ev.source || typeof ev.source.postMessage !== 'function') return;
    try { ev.source.postMessage(r.message, r.origin); } catch { /* the sender went away */ }
  }
  function install() {
    if (!Object.getOwnPropertyDescriptor(window, OBJECT_NAME)) {
      const o = Object.freeze({ protocol: PROTOCOL, call: run, describe: () => api.describe() });
      Object.defineProperty(window, OBJECT_NAME, { value: o, configurable: true, enumerable: false, writable: false });
    }
    window.addEventListener('message', onMessage);
  }
  function uninstall() {
    window.removeEventListener('message', onMessage);
    try { delete window[OBJECT_NAME]; } catch { /* already gone */ }
  }
  function drawState() {
    box.querySelector('legend').textContent = `Outside-agent control (${applied.enabled ? 'ON' : 'off'})`;
    state.textContent = `Outside-agent control: ${applied.enabled ? 'ON for this visit' : 'off'}. Allowed origins saved: ${applied.config.origins.length}.${applied.enabled ? ` Calls so far: ${calls}${last ? ` (last: ${last})` : ''}.` : ''}`;
    root().dataset.agent = applied.enabled ? 'on' : 'off'; root().dataset.agentCalls = String(calls);
  }
  const root = () => box;

  const sameAs = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function draw() {
    if (consent.checked && consentSnap !== JSON.stringify(draft)) consent.checked = false;   // any change after a tick needs a fresh tick
    enabled.checked = draft.enabled;
    list.replaceChildren(...draft.origins.map((o, i) => el('li', {}, `${o} `, el('button', { type: 'button', tip: `Stops allowing ${o}.`, textContent: 'Remove', onclick: () => { draft.origins.splice(i, 1); consent.checked = false; draw(); } }))));
    let plain = [];
    try { plain = describeAgentChanges(applied, { enabled: draft.enabled, config: normaliseAgentConfig({ origins: draft.origins }) }); } catch (e) { plain = [String(e.message)]; }
    changes.replaceChildren(...(plain.length ? plain : ['Nothing yet.']).map((t) => el('li', { textContent: t })));
    apply.disabled = !consent.checked || sameAs({ enabled: applied.enabled, origins: applied.config.origins }, draft); apply.dataset.tip = apply.disabled ? 'Change something and tick the box first.' : 'Saves who is allowed to send changes.';
    apply.setAttribute('aria-disabled', String(apply.disabled));
    drawState();
  }
  enabled.addEventListener('change', () => { draft.enabled = enabled.checked; consent.checked = false; draw(); });
  consent.addEventListener('change', () => { consentSnap = JSON.stringify(draft); draw(); });
  add.addEventListener('click', () => {
    if (draft.origins.length >= MAX_ORIGINS) return msg(`At most ${MAX_ORIGINS} origins.`, false);
    const r = normaliseOrigin(origin.value);
    if (!r.ok) return msg(r.error, false);
    if (draft.origins.includes(r.value)) return msg(`${r.value} is already in the list.`, false);
    draft.origins.push(r.value); origin.value = ''; consent.checked = false;
    msg('Added to the draft. It is not saved or active until you tick the box and press Apply.'); draw();
  });
  discard.addEventListener('click', () => { draft = { enabled: applied.enabled, origins: [...applied.config.origins] }; consent.checked = false; msg('Changes discarded.'); draw(); });
  apply.addEventListener('click', () => {
    try {
      const r = applyAgentConfig({ origins: draft.origins }, { enable: draft.enabled, acknowledged: consent.checked });
      const saved = saveAgentConfig(store, r.config);
      applied = { enabled: r.enabled, config: r.config }; draft = { enabled: r.enabled, origins: [...r.config.origins] }; consent.checked = false;
      if (applied.enabled) install(); else uninstall();
      msg([applied.enabled ? 'Outside-agent control is ON for this visit.' : 'Outside-agent control is off.', saved ? '' : 'This browser blocked saving the origin list, so it lasts for this visit only.'].filter(Boolean).join(' '), saved);
    } catch (e) { msg(String(e.message), false); }
    draw();
  });
  draw();
}
