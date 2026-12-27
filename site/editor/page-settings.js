/* Settings page: a left list and one section at a time (#/settings/<section>). Advanced settings holds the existing panel that editor.js mounts
   (moved here with every id kept). Nothing on this page asks for, shows or holds a key. The only call it can make is the account's own /v1/me
   through the page bridge, to show who is signed in. */
import { QUALITIES, QUALITY_KEY } from './src/finish.mjs';
import { SETTINGS_GROUPS, SETTINGS_SECTIONS, sectionLabel, subRoute, usageRows, dateText } from './src/workspace.mjs';
import { TEMPLATE_NAMES, buildTemplate } from './src/templates.mjs';
import { ACTIVITY_KEY, parseLog } from './src/activity.mjs';
import { LOGBOOK_KEY, KEEP_DAYS, MAX_ROWS, parseLogbook, toolNames, filterByTool } from './src/logbook.mjs';
import { logbookWritten } from './ai-changes.js';
import { VERSIONS_NAME, parseVersions, listVersions, restoreVersion } from './src/versions.mjs';
import { loadFromStorage } from './src/storage.mjs';
import { parseCap, monthLine } from './src/spendcap.mjs';
import { spendState, setCap } from './spend-gate.js';
import { DEFAULT_TEMPLATE, SAVE_NAME } from './src/editor/app.mjs';
import { ICONS } from './src/editor/frame.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const note = (textContent, props = {}) => el('p', { className: 'ws-note', textContent, ...props });
const card = (...rows) => el('div', { className: 'ws-box' }, ...rows);
const row = (title, sub, ...right) => el('div', { className: 'ws-row' }, el('div', {}, el('b', { textContent: title }), el('small', { textContent: sub })), ...(right.length ? [el('span', { className: 'ws-space' }), ...right] : []));
export const TEMPLATE_KEY = 'settings:template';
const NAV_ICONS = { profile: ICONS.user, security: 'M6 11h12v9H6z M8 11V8a4 4 0 018 0v3', general: ICONS.gear, members: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7z M2 20c0-4 3-6 7-6s7 2 7 6 M16 5a3 3 0 010 6 M18 14c3 .5 4 3 4 6', worlds: ICONS.folder, billing: ICONS.card, keys: ICONS.key, advanced: ICONS.sliders, usage: ICONS.chart, logbook: 'M6 4h12v16H6z M9 8h6 M9 12h6 M9 16h4' };
const icon = (d) => { const w = document.createElement('span'); w.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`; return w.firstChild; };
const square = (d) => el('span', { className: 'ws-sq' }, icon(d));

export function mountPage({ root, frame }) {
  const signed = () => !!frame.bridge?.signedIn?.();
  const sections = new Map(), links = new Map(), redraw = {};
  const section = (id, ...kids) => { const s = el('section', { id: `pane-${id}` }, el('h2', { textContent: sectionLabel(id) }), ...kids); s.dataset.settingsSection = id; s.hidden = true; sections.set(id, s); return s; };

  /* ---- Profile ---- */
  const who = el('b', { id: 'profile-name' }), mail = el('small', { id: 'profile-email' }), side = el('span'), how = el('small'), badge = el('span');
  const motion = ['On', 'Off'].map((t) => el('button', { id: `motion-${t.toLowerCase()}`, tip: `Turns calm motion ${t.toLowerCase()} for this browser.`, type: 'button', textContent: t, onclick: () => setMotion(t === 'On') }));
  const motionSeg = el('div', { className: 'ws-seg', role: 'group' }, ...motion); motionSeg.setAttribute('aria-label', 'Reduce motion');
  let asked = false;
  const motionRow = row('Reduce motion', 'Keeps animations still. Saved in this browser.', motionSeg);
  motionRow.prepend(square(ICONS.pulse));
  // how much of the Look is drawn: a choice of this browser, never saved in a world (finish.js reads it)
  const quality = el('select', { id: 'set-picture-quality', tip: 'Choose how much this computer draws for shadows and glow.' },
    ...[['auto', 'Auto'], ['low', 'Low'], ['high', 'High']].map(([value, textContent]) => el('option', { value, textContent })));
  try { const q = window.localStorage.getItem(QUALITY_KEY); quality.value = QUALITIES.includes(q) ? q : 'auto'; } catch (e) { quality.value = 'auto'; }
  quality.addEventListener('change', () => {
    try { window.localStorage.setItem(QUALITY_KEY, quality.value); } catch (e) { /* no storage: the choice cannot be kept */ }
    document.dispatchEvent(new CustomEvent('syok:picture-quality'));
  });
  const qualityRow = row('Picture quality', 'Auto suits most computers. Saved in this browser.', quality);
  redraw.profile = () => {
    const on = signed();
    if (!asked || !on) { who.textContent = on ? 'Signed in to Syok' : 'Not signed in'; mail.textContent = on ? '' : 'Sign in to use words, voice and film sending.'; }
    side.replaceChildren(on ? el('a', { className: 'ws-btn', tip: 'Opens your account in the Syok app.', href: '/app/', textContent: 'Manage in Syok' }) : el('a', { className: 'ws-btn primary', id: 'profile-signin', tip: 'Sign in to use words, voice and film.', href: frame.bridge?.signInUrl?.() ?? '/app/', textContent: 'Sign in' }));
    how.textContent = on ? 'Syok account' : 'Handled by your Syok account';
    badge.className = on ? 'ws-pill ok' : 'ws-pill'; badge.textContent = on ? 'Connected' : 'Not connected';
    drawMotion();
    if (on && !asked) {
      asked = true;
      /* wait for the editor first: by then a saved "connection off" is enforced on the bridge, so this call is refused like every other */
      frame.whenApp().then(() => frame.bridge.api('/v1/me')).then((me) => {
        const email = typeof me?.user?.email === 'string' ? me.user.email : '', name = typeof me?.user?.name === 'string' ? me.user.name.trim() : '';
        if (name || email) { who.textContent = name || email; mail.textContent = name ? email : ''; }
      }, () => { /* offline, or the connection switch is off: "Signed in to Syok" stays */ });
    }
  };
  section('profile',
    card(el('div', { className: 'ws-row' }, el('span', { className: 'ws-avatar' }), el('div', {}, who, mail), el('span', { className: 'ws-space' }), side),
      el('div', { className: 'ws-row' }, square(NAV_ICONS.security), el('div', {}, el('b', { textContent: 'Sign in' }), how), el('span', { className: 'ws-space' }), badge)),
    el('h3', { textContent: 'Display preferences' }), note('Saved in this browser and used on every page.'),
    card(motionRow, qualityRow));

  /* ---- Security, Billing ---- */
  section('security', note('Signing in, your password and the security of your account are handled by your Syok account. This page has no sign-in of its own and keeps no password or key.'),
    card(row('Syok account', 'Sign-in and security settings live there.', el('a', { className: 'ws-btn', tip: 'Goes to Syok for sign-in and security.', href: '/app/', textContent: 'Open the Syok app' }))));
  section('billing', note('This page has no billing and takes no payment.'),
    card(row('Film and pictures', 'Paid to your own provider through your own key. The estimate is shown before anything is sent.')));

  /* ---- General ---- */
  const tpl = el('select', { id: 'settings-template', tip: 'Choose the world you start with next time.' }, ...TEMPLATE_NAMES.map((id) => el('option', { value: id, textContent: buildTemplate(id).name })));
  tpl.setAttribute('aria-label', 'Default template for new worlds');
  const tplStatus = note('', { id: 'settings-template-status', role: 'status' });
  redraw.general = async () => { const v = await frame.keep.get(TEMPLATE_KEY); tpl.value = TEMPLATE_NAMES.includes(v) ? v : DEFAULT_TEMPLATE; };
  tpl.addEventListener('change', async () => {
    try { await frame.keep.put(TEMPLATE_KEY, tpl.value); tplStatus.textContent = 'Saved. The next time this page opens it starts from this template.'; }
    catch { tplStatus.textContent = 'This browser would not keep the choice (its storage is blocked or full).'; }
  });
  // there are no member accounts here: working with other people is done with a live link, in the Share menu
  const friends = el('button', { id: 'settings-friends', className: 'ws-btn', tip: 'Opens the live link in the Share menu.', type: 'button', textContent: 'Build with friends' });
  friends.addEventListener('click', () => { frame.navigate('scene-builder'); setTimeout(() => { if (document.getElementById('menu-share').dataset.open !== 'true') document.querySelector('[data-menu="menu-share"]').click(); }, 0); });
  section('general', card(row('Default template for new worlds', 'The world this page opens with. Kept in this browser.', tpl),
    row('Work together', 'Friends join your world through a live link. There are no member accounts or roles.', friends)), tplStatus);

  /* ---- Worlds ---- */
  const worlds = el('div', { id: 'settings-worlds', className: 'ws-box' }), worldsStatus = note('', { id: 'settings-worlds-status', role: 'status' });
  const open = async (world) => {
    const app = await frame.whenApp(), r = app.restoreWorld(world);
    frame.say(r.message);
    if (r.ok) frame.navigate('scene-builder'); else worldsStatus.textContent = r.message;
  };
  const worldRow = (id, name, sub, world) => { const r = row(name, sub, el('button', { id: `world-open-${id}`, tip: `Opens the world called ${name}.`, className: 'ws-btn', type: 'button', textContent: 'Open', onclick: () => open(world()) })); r.dataset.world = id; return r; };
  redraw.worlds = async () => {
    const rows = [];
    try { const r = await loadFromStorage({ get: (k) => frame.keep.get(k), put: (k, v) => frame.keep.put(k, v) }, SAVE_NAME, { recover: true }); rows.push(worldRow('saved', r.world.name, 'Saved in this browser with Save', () => r.world)); }
    catch { /* nothing saved, or the saved text cannot be read: the editor's Load says why */ }
    const { store } = parseVersions(await frame.keep.get(VERSIONS_NAME));
    for (const v of listVersions(store)) rows.push(worldRow(v.id, v.name, `Saved version, ${dateText(v.savedAt)}`, () => restoreVersion(store, v.id)));
    worlds.replaceChildren(...(rows.length ? rows : [row('No saved worlds yet', 'Use Save in Scene Builder, or save a version in Activity.')]));
  };
  section('worlds', note('Worlds saved in this browser. Opening one replaces the world on screen as one step, and Undo brings it back.'), worlds, worldsStatus);

  /* ---- Logbook: what the AI changed (./ai-changes.js writes it, ./src/logbook.mjs holds the rules) ---- */
  const logTool = el('select', { id: 'logbook-tool', tip: 'Shows only the changes one tool made.' }); logTool.setAttribute('aria-label', 'Tool');
  const logClear = el('button', { id: 'logbook-clear', type: 'button', className: 'ws-btn', textContent: 'Clear logbook', tip: 'Empties the logbook, after asking you once.' });
  const logYes = el('button', { id: 'logbook-clear-yes', type: 'button', className: 'ws-btn primary', textContent: 'Yes, clear it', tip: 'Deletes every row of the logbook for good.' });
  const logNo = el('button', { id: 'logbook-clear-no', type: 'button', className: 'ws-btn', textContent: 'Keep it', tip: 'Closes this question and keeps the logbook.' });
  const logAsk = el('div', { id: 'logbook-ask', className: 'ws-row', hidden: true }, el('b', { textContent: 'Clear every row? This cannot be undone.' }), el('span', { className: 'ws-space' }), logYes, logNo);
  logAsk.setAttribute('role', 'group'); logAsk.setAttribute('aria-label', 'Clear the logbook?');
  const logBody = el('tbody', { id: 'logbook-rows' }), logEmpty = note('', { id: 'logbook-empty' });
  const logTable = el('div', { className: 'ws-table' }, el('table', {}, el('thead', {}, el('tr', {}, ...['When', 'Tool', 'You said', 'What changed'].map((t) => el('th', { scope: 'col', textContent: t })))), logBody));
  redraw.logbook = async () => {
    const rows = parseLogbook(await frame.keep.get(LOGBOOK_KEY));
    const names = toolNames(rows), chosen = names.includes(logTool.value) ? logTool.value : '';
    logTool.replaceChildren(el('option', { value: '', textContent: 'All tools' }), ...names.map((n) => el('option', { value: n, textContent: n })));
    logTool.value = chosen;
    logTool.hidden = names.length < 2;   // a filter comes only when there are two tools to choose between
    const shown = filterByTool(rows, chosen);
    logBody.replaceChildren(...shown.map((r) => el('tr', {}, el('td', { textContent: dateText(r.at) }), el('td', { className: 'ws-task', textContent: r.name }), el('td', { textContent: r.sentence || '(no words)' }), el('td', { textContent: r.line }))));
    logTable.hidden = !shown.length; logEmpty.hidden = !!shown.length;
    logEmpty.textContent = 'Nothing yet. When the AI changes your world, it is written here.';
    logClear.disabled = !rows.length;
    logClear.dataset.tip = rows.length ? 'Empties the logbook, after asking you once.' : 'There is nothing in the logbook to clear.';
    if (!rows.length) logAsk.hidden = true;
  };
  logTool.addEventListener('change', () => redraw.logbook());
  logClear.addEventListener('click', () => { logAsk.hidden = false; logNo.focus(); });
  logNo.addEventListener('click', () => { logAsk.hidden = true; logClear.focus(); });
  logYes.addEventListener('click', async () => {
    logAsk.hidden = true;
    await logbookWritten();
    await frame.keep.put(LOGBOOK_KEY, '[]');
    redraw.logbook();
  });
  section('logbook', note(`Every change the AI made, newest first. Kept in this browser only: the last ${MAX_ROWS} changes, for ${KEEP_DAYS} days.`),
    el('div', { className: 'ws-bar' }, logTool, el('span', { className: 'ws-space' }), logClear), logAsk, logTable, logEmpty);

  /* ---- Keys ---- */
  const keyState = el('span', { id: 'settings-key-state' });
  redraw.keys = () => { keyState.className = signed() ? 'ws-pill ok' : 'ws-pill'; keyState.textContent = signed() ? 'This browser is signed in' : 'This browser is not signed in'; };
  const account = document.getElementById('account-note');
  section('keys', card(row('Where your keys live', 'In the Syok app, under Settings. They are never typed, shown or kept on this page.', el('a', { className: 'ws-btn', tip: 'Goes to Syok, where your keys are kept.', href: '/app/', textContent: 'Open the Syok app' })),
    row('Sign-in', 'This page uses your Syok sign-in to reach your own keys.', keyState)), ...(account ? [account] : []));

  /* ---- Advanced: the existing panel, ids unchanged ---- */
  const wrap = document.getElementById('settings-wrap');
  section('advanced', ...(wrap ? [wrap] : [note('The advanced panel could not be loaded.')]));

  /* ---- Usage ---- */
  const usageBody = el('tbody', { id: 'usage-rows' }), usageEmpty = note('No film sends or picture or mesh jobs yet.', { id: 'usage-empty' });
  const usageTable = el('div', { className: 'ws-table' }, el('table', {}, el('thead', {}, el('tr', {}, ...['Job', 'Status', 'Estimate shown', 'Created'].map((t) => el('th', { scope: 'col', textContent: t })))), usageBody));
  /* The monthly limit: every dollar estimate that is sent is added up in this browser, and a send over the limit is stopped. */
  const capInput = el('input', { id: 'spend-cap-amount', type: 'text', inputMode: 'decimal', autocomplete: 'off', placeholder: 'No limit', tip: 'Sends over this amount a month are stopped.' });
  const capSave = el('button', { id: 'spend-cap-save', type: 'button', className: 'ws-btn', textContent: 'Save limit', tip: 'Keeps this monthly limit in this browser.' });
  const capNow = el('p', { id: 'spend-cap-now', className: 'ws-note' }), capSaid = el('p', { id: 'spend-cap-said', className: 'ws-note' });
  capInput.setAttribute('aria-label', 'Monthly spending limit in US dollars');
  function drawCap() {
    const s = spendState();
    capInput.value = s.cap === null ? '' : String(s.cap);
    capNow.textContent = s.damaged ? 'Your saved limit could not be read, so paid sends are stopped until you save it again.' : monthLine(s);
  }
  capSave.addEventListener('click', () => {
    try { const cap = parseCap(capInput.value); setCap(cap); drawCap(); capSaid.textContent = cap === null ? 'Saved: no limit.' : `Saved: at most US$${cap.toFixed(2)} a month.`; }
    catch (e) { capSaid.textContent = e.message; }
  });
  capInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') capSave.click(); });
  redraw.usage = async () => {
    drawCap(); capSaid.textContent = '';
    const rows = usageRows(parseLog(await frame.keep.get(ACTIVITY_KEY)));
    usageBody.replaceChildren(...rows.map((r) => el('tr', {}, el('td', { className: 'ws-task', textContent: r.task }), el('td', { textContent: r.status }), el('td', { textContent: r.detail }), el('td', { textContent: dateText(r.at) }))));
    usageTable.hidden = !rows.length; usageEmpty.hidden = !!rows.length;
  };
  section('usage', card(row('Monthly spending limit (US$)', 'Adds up the highest estimate of each paid send from this browser. It cannot see your bills, and sends with no known price are not added.', capInput, capSave)), capNow, capSaid, note('Jobs run from this browser in the last 30 days, with the estimate shown before each. This is not a bill: your provider\'s own page has the real charges.'), usageTable, usageEmpty);

  /* ---- Reduce motion: the same setting as the account menu's switch (html data-reduce-motion). The frame owns it, so this presses its button. ---- */
  const reduced = () => document.documentElement.dataset.reduceMotion === 'true';
  function drawMotion() { motion[0].setAttribute('aria-pressed', String(reduced())); motion[1].setAttribute('aria-pressed', String(!reduced())); }
  function setMotion(on) { if (on !== reduced()) document.getElementById('acct-motion')?.click(); }
  new MutationObserver(drawMotion).observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion'] });

  const nav = el('nav', { className: 'ws-nav' });
  nav.setAttribute('aria-label', 'Settings sections');
  for (const g of SETTINGS_GROUPS) {
    nav.append(el('h4', { textContent: g.label }));
    for (const [id, label] of g.items) { const a = el('a', { href: `#/settings/${id}`, tip: `Shows the ${label.toLowerCase()} settings.` }, icon(NAV_ICONS[id]), label); a.dataset.section = id; links.set(id, a); nav.append(a); }
  }
  const source = root.querySelector('.shell-source');
  root.replaceChildren(el('header', { className: 'ws-head' }, el('h1', { textContent: 'Settings' })),
    el('div', { className: 'ws-set' }, nav, el('div', { className: 'ws-col' }, ...SETTINGS_SECTIONS.map((id) => sections.get(id)))), ...(source ? [source] : []));

  let current = '';
  function show() {
    const id = subRoute(location.hash, 'settings', SETTINGS_SECTIONS);
    if (!id) return;
    current = id;
    for (const [k, s] of sections) s.hidden = k !== id;
    for (const [k, a] of links) a.toggleAttribute('aria-current', k === id);
    redraw[id]?.();
  }
  window.addEventListener('hashchange', show);
  document.addEventListener('syok:activity', () => { if (current === 'usage') redraw.usage(); });
  document.addEventListener('syok:logbook', () => { if (current === 'logbook') redraw.logbook(); });
  show();
  if (!current) { sections.get('profile').hidden = false; current = 'profile'; redraw.profile(); }
}
