// Settings > Advanced panel (browser layer, DOM only). Logic and checks are in ./src/advsettings.mjs.
// Today ONE thing changes what this page does: "Turn off the connection to Syok" replaces the page bridge's api and apiRaw with functions that refuse
// (so words, voice, clip upload and film sending stop), and map tile and area downloads (site/editor/mapload.js) and the free assets
// (site/editor/assets-service.js) read the same switch and are blocked too. The owner's endpoints (AI provider, cloud GPU such as Modal / RunPod / Beam, API, MCP) are
// saved on this device only and are NOT called by the page yet; the panel says so. No key, token or password is asked for, held or sent here.
// Nothing changes until Apply, and Apply stays disabled until the risk box is ticked. Mounts into <div id="settings-panel">.
import { offTip } from './src/editor/shell.mjs';
import { setLtxRuntime, ltxStatus, LTX_ENDPOINT_NAME, LTX_LICENCE } from './src/ltx.mjs';
import { setSuccessorRuntime, successorStatus, SUCCESSOR_NOTE } from './src/successor.mjs';
import { setSplatRuntime, splatStatus, SPLAT_ENDPOINT_NAME } from './src/splatjob.mjs';
import { KINDS, GPU_PRESETS, CONSENT_TEXT, MAX_ENDPOINTS, loadConfigState, saveConfig, setConnectionsOffRuntime, normaliseConfig, applyConfig, describeChanges, checkEndpoint, OFF_NOTE, UNREADABLE_MESSAGE } from './src/advsettings.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const copy = (c) => ({ connectionsOff: c.connectionsOff, endpoints: c.endpoints.map((e) => ({ ...e })), ...(c.ltxOn === true ? { ltxOn: true } : {}), ...(c.successorOn === true ? { successorOn: true } : {}), ...(c.splatOn === true ? { splatOn: true } : {}) });
const OFF_MESSAGE = 'The page\'s own calls to Syok are turned off in Settings > Advanced. Turn the connection back on there to use this.';

// Replace (or restore) the bridge's two network functions. The originals are kept on the bridge object so turning it back on restores exactly them.
export function enforceConnections(bridge, off) {
  setConnectionsOffRuntime(off === true);                        // map downloads (mapload.js) and free assets (assets-service.js) read the same switch
  if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('syok:connections', { detail: { off: off === true } }));   // the free assets shelf listens
  if (!bridge || typeof bridge !== 'object') return false;
  for (const name of ['api', 'apiRaw']) {
    if (typeof bridge[name] !== 'function' && typeof bridge['__orig_' + name] !== 'function') continue;
    if (typeof bridge['__orig_' + name] !== 'function') bridge['__orig_' + name] = bridge[name];
    bridge[name] = off ? async () => { throw Object.assign(new Error(OFF_MESSAGE), { code: 'connections_off' }); } : bridge['__orig_' + name];
  }
  return true;
}

// Tells the rest of the page whether the optional LTX engine is listed in Film (off unless switched on and saved here). The Film panel redraws on the event.
export function enforceLtx(config) {
  setLtxRuntime(ltxStatus(config));
  setSuccessorRuntime(successorStatus(config));   // the successor test entry is listed the same way, by its own switch
  document.dispatchEvent(new CustomEvent('syok-ltx-changed'));
}

// Tells the Captured panel whether its optional "photos to splat" section may show (only when switched on here AND an endpoint named SPLAT is saved).
export function enforceSplat(config) {
  setSplatRuntime(splatStatus(config));
  document.dispatchEvent(new CustomEvent('syok-splat-changed'));
}

export function mountSettingsPanel({ say } = {}) {
  const root = document.getElementById('settings-panel');
  if (!root) return;
  const store = (() => { try { return window.localStorage; } catch { return { getItem() { return null; }, setItem() { throw new Error('blocked'); } }; } })();
  const loaded = loadConfigState(store);
  let applied = loaded.config, draft = copy(applied), unreadable = loaded.unreadable, consentSnap = '';
  const bridge = () => window.SyokOpenWorldBridge;

  const state = el('p', { id: 'adv-state', className: 'note', role: 'status' }); state.setAttribute('aria-live', 'polite');
  const off = el('input', { tip: 'Stops this page using any added connections.', id: 'adv-connections-off', type: 'checkbox' });
  const list = el('ul', { id: 'adv-list', className: 'shoot-list' }); list.setAttribute('aria-label', 'Your endpoints');
  const name = el('input', { tip: 'Type a short name for this connection.', id: 'adv-name', type: 'text', maxLength: 40, size: 16, autocomplete: 'off', placeholder: 'Name' }); name.setAttribute('aria-label', 'Endpoint name');
  const kind = el('select', { tip: 'Choose what sort of service this is.', id: 'adv-kind' }, ...Object.entries(KINDS).map(([v, t]) => el('option', { value: v, textContent: t })));
  kind.setAttribute('aria-label', 'Kind');
  const url = el('input', { tip: 'Paste the web address of the service.', id: 'adv-url', type: 'text', maxLength: 200, size: 36, autocomplete: 'off', spellcheck: false, placeholder: 'Address, starting with https; add :port if needed' }); url.setAttribute('aria-label', 'Endpoint address');
  const add = el('button', { tip: 'Adds this service to the list below.', id: 'adv-add', type: 'button', textContent: 'Add endpoint' });
  const presets = GPU_PRESETS.map((g) => el('button', { tip: `Fills in the form for a ${g} machine.`, id: `adv-preset-${g.toLowerCase()}`, type: 'button', textContent: `Add ${g}`, onclick: () => { consent.checked = false; name.value = g; kind.value = 'gpu'; url.focus(); msg(`Fill in your own ${g} address, then press Add endpoint. Keys are not entered here.`); } }));
  const ltxOn = el('input', { tip: 'Offers this extra video engine in the list.', id: 'adv-ltx-on', type: 'checkbox' });
  const ltxAdd = el('button', { tip: 'Fills in the form for the extra video engine.', id: 'adv-preset-ltx', type: 'button', textContent: `Add ${LTX_ENDPOINT_NAME} endpoint`, onclick: () => { consent.checked = false; name.value = LTX_ENDPOINT_NAME; kind.value = 'gpu'; url.focus(); msg(`Fill in your own address for ${LTX_ENDPOINT_NAME}, then press Add endpoint. Keys are not entered here.`); } });
  const successorOn = el('input', { tip: 'Offers the newer video engine in the list.', id: 'adv-successor-on', type: 'checkbox' });
  const splatOn = el('input', { tip: 'Offers building 3D places from photos.', id: 'adv-splat-on', type: 'checkbox' });
  const splatAdd = el('button', { tip: 'Fills in the form for the photo service.', id: 'adv-preset-splat', type: 'button', textContent: `Add ${SPLAT_ENDPOINT_NAME} endpoint`, onclick: () => { consent.checked = false; name.value = SPLAT_ENDPOINT_NAME; kind.value = 'gpu'; url.focus(); msg(`Fill in your own address for ${SPLAT_ENDPOINT_NAME}, then press Add endpoint. Keys are not entered here.`); } });
  const changes = el('ul', { id: 'adv-changes' }); changes.setAttribute('aria-label', 'What Apply will change');
  const consent = el('input', { tip: 'Tick to agree to these connection changes.', id: 'adv-consent', type: 'checkbox' });
  const apply = el('button', { tip: 'Saves the changes to your connections.', id: 'adv-apply', type: 'button', textContent: 'Apply', disabled: true });
  const discard = el('button', { tip: 'Throws away changes you have not saved.', id: 'adv-discard', type: 'button', textContent: 'Discard changes' });
  const status = el('p', { id: 'adv-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const msg = (t, ok = true) => { status.textContent = t; status.dataset.ok = String(ok); if (say) say({ ok, message: t }); };

  const box = el('details', { id: 'adv-box', className: 'panel' }, el('summary', { tip: 'Opens settings for connecting your own services.', textContent: 'Advanced' }),
    el('p', { className: 'note', textContent: 'For technical users. These choices can cost credits or tokens, break things, or send your work somewhere you did not mean. Nothing changes until you tick the box and press Apply. Keys are never typed here: keep them in your own Syok account.' }),
    el('div', { className: 'bar' }, el('label', {}, off, ' Turn off the connection to Syok (the page\'s own words, voice, upload, film sending, map downloads, free assets and the Syok Community stop; background sign-in renewal to the router may continue)')), state,
    el('p', { className: 'note', textContent: 'Your own endpoints: AI provider, cloud GPU, API or MCP server. They are saved on this device only. This page does not call them yet; today only the switch above changes what the page does.' }),
    list,
    el('div', { className: 'bar' }, name, kind, url, add),
    el('div', { className: 'bar', role: 'group', 'aria-label': 'Cloud GPU shortcuts' }, ...presets),
    el('p', { className: 'note', textContent: `Optional LTX video engine (off by default). ${LTX_LICENCE.commercialLimit} ${LTX_LICENCE.notBundled} ${LTX_LICENCE.notVerified} Switching it on only lists it under Film > Engine; this page does not send anything to your endpoint, and you deploy that endpoint yourself.` }),
    el('div', { className: 'bar' }, el('label', {}, ltxOn, ' Turn on the optional LTX video engine'), ltxAdd),
    el('p', { className: 'note', textContent: `Test entry for the planned successor to the VACE repaint route (off by default). ${SUCCESSOR_NOTE} Switching it on lists it under Film > Engine; nothing is sent until you review the estimate and confirm a send.` }),
    el('div', { className: 'bar' }, el('label', {}, successorOn, ' Turn on the successor test entry (wan3.0-video, never run)')),
    el('p', { className: 'note', textContent: 'Optional "photos to splat" (off by default). It adds a section to the Captured panel that checks your photos on this device and shows the job it would send to YOUR rented GPU. This page does not send anything and spends nothing; the example you would deploy yourself (deploy/modal-splat/) is untested, and its cost per place is unknown.' }),
    el('div', { className: 'bar' }, el('label', {}, splatOn, ' Turn on the optional photos-to-splat section'), splatAdd),
    el('p', { className: 'note', textContent: 'What Apply will change:' }), changes,
    el('div', { className: 'bar' }, el('label', {}, consent, ' ' + CONSENT_TEXT)),
    el('div', { className: 'bar' }, apply, discard), status);
  root.append(box);

  const sameAs = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function draw() {
    if (consent.checked && consentSnap !== JSON.stringify(draft)) consent.checked = false;   // any change after a tick needs a fresh tick
    off.checked = draft.connectionsOff; ltxOn.checked = draft.ltxOn === true; successorOn.checked = draft.successorOn === true; splatOn.checked = draft.splatOn === true;
    list.replaceChildren(...draft.endpoints.map((e, i) => el('li', {}, `${e.name} (${KINDS[e.kind]}): ${e.url} `, el('button', { type: 'button', tip: `Takes ${e.name} off the list.`, textContent: 'Remove', onclick: () => { draft.endpoints.splice(i, 1); consent.checked = false; draw(); } }))));
    let plain = [];
    try { plain = describeChanges(applied, normaliseConfig(draft).config); } catch (e) { plain = [String(e.message)]; }
    changes.replaceChildren(...(plain.length ? plain : ['Nothing yet.']).map((t) => el('li', { textContent: t })));
    offTip(apply, !consent.checked || (sameAs(applied, draft) && !unreadable), 'Change something and tick the box first.');
    apply.setAttribute('aria-disabled', String(apply.disabled));
    state.textContent = `Connection to Syok: ${applied.connectionsOff ? 'OFF' : 'on'}. Saved endpoints: ${applied.endpoints.length}.`;
    root.dataset.ltx = ltxStatus(applied);
    root.dataset.successor = successorStatus(applied); root.dataset.splat = splatStatus(applied);
    root.dataset.connectionsOff = String(applied.connectionsOff);
  }
  off.addEventListener('change', () => { draft.connectionsOff = off.checked; consent.checked = false; draw(); });
  ltxOn.addEventListener('change', () => { if (ltxOn.checked) draft.ltxOn = true; else delete draft.ltxOn; consent.checked = false; draw(); });
  successorOn.addEventListener('change', () => { if (successorOn.checked) draft.successorOn = true; else delete draft.successorOn; consent.checked = false; draw(); });
  splatOn.addEventListener('change', () => { if (splatOn.checked) draft.splatOn = true; else delete draft.splatOn; consent.checked = false; draw(); });
  consent.addEventListener('change', () => { consentSnap = JSON.stringify(draft); draw(); });
  add.addEventListener('click', () => {
    if (draft.endpoints.length >= MAX_ENDPOINTS) return msg(`At most ${MAX_ENDPOINTS} endpoints.`, false);
    const r = checkEndpoint({ name: name.value, kind: kind.value, url: url.value });
    if (!r.ok) return msg(r.error, false);
    if (draft.endpoints.some((e) => e.name.toLowerCase() === r.value.name.toLowerCase())) return msg(`An endpoint called "${r.value.name}" is already in the list.`, false);
    draft.endpoints.push(r.value); name.value = ''; url.value = ''; consent.checked = false; msg(['Added to the draft. It is not saved until you tick the box and press Apply.', ...r.warnings].join(' ')); draw();
  });
  discard.addEventListener('click', () => { draft = copy(applied); consent.checked = false; msg('Changes discarded.'); draw(); });
  apply.addEventListener('click', () => {
    try {
      const { config, warnings } = applyConfig(draft, { acknowledged: consent.checked });
      const saved = saveConfig(store, config);
      applied = config; unreadable = !saved && unreadable; draft = copy(config); consent.checked = false;
      enforceConnections(bridge(), applied.connectionsOff); enforceLtx(applied); enforceSplat(applied);
      if (saved) unreadable = false;
      if (!saved) msg(['This browser blocked saving. The change is applied for this visit only.', applied.connectionsOff ? 'The connection to Syok is OFF.' : '', ...warnings].filter(Boolean).join(' '), false);
      else msg(['Applied.', applied.connectionsOff ? 'The connection to Syok is OFF (' + OFF_NOTE + ').' : '', ...warnings].filter(Boolean).join(' '));
    } catch (e) { msg(String(e.message), false); }
    draw();
  });
  enforceConnections(bridge(), applied.connectionsOff);   // a saved "off" holds after a reload
  enforceLtx(applied); enforceSplat(applied);
  draw();
  if (unreadable) msg(UNREADABLE_MESSAGE + '.', false);
}
