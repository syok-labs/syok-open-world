// The app frame (browser layer): the left sidebar, the top bar with its breadcrumb, the routes, the popover menus and the object the tool pages get.
// DOM only. Names and rules come from ./src/editor/frame.mjs. No network, no timers. The only things remembered are the sidebar state, the motion
// switch and the Activity log, all through the same storage adapter as Save. The page modules are imported here and mounted the first time their
// route is opened.
import { ROUTES, TOOLS, WORKSPACE, DEV_MAIN, DEV_RESOURCES, ICONS, SIDEBAR_NAME, MOTION_NAME, parseRoute, routeHash, modeOf, crumbsFor, sidebarCollapsed, sidebarText, motionPaused, motionText } from './src/editor/frame.mjs';
import { ACTIVITY_KEY, parseLog, addEntry, serializeLog } from './src/activity.mjs';
import { SAVE_NAME } from './src/editor/app.mjs';
import { worldTitle } from './src/editor/shell.mjs';
import { catalogue } from './src/templatecatalog.mjs';
import './tip.js';
import { toolForRoute } from './src/toolbook.mjs';
import { keepStartCardsClear } from './keepclear.js';
import { mountPage as viewMaker } from './page-view-maker.js';
import { mountPage as layoutBuilder } from './page-layout-builder.js';
import { mountPage as pictureMaker } from './page-picture-maker.js';
import { mountPage as lighting } from './page-lighting.js';
import { mountPage as meshMaker } from './page-mesh-maker.js';
import { mountPage as splatViewer } from './page-splat-viewer.js';
import { mountPage as filmEditor } from './page-film-editor.js';
import { mountPage as library } from './page-library.js';
import { mountPage as templates } from './page-templates.js';
import { mountPage as activity } from './page-activity.js';
import { mountPage as connectors, takeSignInReturn } from './page-connectors.js';
import { mountPage as settings } from './page-settings.js';
import { mountPage as developer } from './page-developer.js';

const PAGES = { 'view-maker': viewMaker, 'layout-builder': layoutBuilder, 'picture-maker': pictureMaker, lighting, 'mesh-maker': meshMaker, 'splat-viewer': splatViewer, 'film-editor': filmEditor, library, templates, activity, connectors, settings, developer };
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const attrs = (n, list) => { for (const [k, v] of Object.entries(list)) n.setAttribute(k, v); return n; };
export const icon = (name) => { const w = document.createElement('span'); w.innerHTML = `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${ICONS[name] ?? ICONS.box}"/></svg>`; return w.firstChild; };
const narrow = () => matchMedia('(max-width:700px)').matches;

// ---- popover menus: one open at a time; a button with data-menu="id" opens and closes it ----
function createMenus() {
  let open = null; // { menu, trigger }
  const triggerFor = (id) => [...document.querySelectorAll(`[data-menu="${id}"]`)].find((b) => b.getClientRects().length) ?? document.querySelector(`[data-menu="${id}"]`);
  function place(menu, trigger) {
    if (menu.id === 'menu-more' || !trigger) return; // placed by the style sheet, beside the rail
    const t = trigger.getBoundingClientRect(), w = menu.offsetWidth, W = document.documentElement.clientWidth, H = window.innerHeight;
    // with the shared Syok header above the page (syok-header-adapter.js) no menu may start under it
    const floor = document.documentElement.classList.contains('syh-on') ? 58 : 0;
    const seen = trigger.getClientRects().length > 0;   // a button that is not showing: the menu takes the top right corner
    let left = seen ? t.left : W;
    if (left + w > W - 8) left = (seen ? t.right : W - 8) - w;
    Object.assign(menu.style, { left: `${Math.max(8, Math.min(left, W - w - 8))}px`, top: '', bottom: '', maxHeight: '' });
    // the style sheet gives every menu a top: the side that is not used must say "auto", or an upward menu would stretch down the whole window
    const up = t.bottom > H * 0.66;
    if (up) Object.assign(menu.style, { top: 'auto', bottom: `${Math.max(8, H - t.top + 6)}px`, maxHeight: `${Math.max(160, t.top - 16)}px` });
    else { const top = Math.max(floor, t.bottom + 6); Object.assign(menu.style, { top: `${top}px`, maxHeight: `${Math.max(160, H - top - 10)}px` }); }
  }
  function close(refocus) {
    if (!open) return;
    const { menu, trigger } = open;
    open = null;
    menu.dataset.open = 'false';
    for (const b of document.querySelectorAll(`[data-menu="${menu.id}"]`)) b.setAttribute('aria-expanded', 'false');
    if (refocus && trigger && document.contains(trigger) && trigger.getClientRects().length) trigger.focus();
  }
  function show(id, trigger = null, focusIn = false) {
    const menu = $(id);
    if (!menu || open?.menu === menu) return;
    close(false);
    const t = trigger ?? triggerFor(id);
    open = { menu, trigger: t };
    menu.dataset.open = 'true';
    if (t) t.setAttribute('aria-expanded', 'true');
    menu.dispatchEvent(new CustomEvent('syok:menu-open'));
    place(menu, t);
    if (focusIn) menu.querySelector('button:not([disabled]):not([hidden]),select,input,summary,a[href]')?.focus();
  }
  for (const m of document.querySelectorAll('.shell-menu')) m.dataset.open = 'false';
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-menu]');
    if (b) { if (open?.menu.id === b.dataset.menu) close(false); else show(b.dataset.menu, b, e.detail === 0); return; }
    // choosing something in a menu closes it, unless the menu is one that stays open for repeated use
    if (open && open.menu.contains(e.target) && !open.menu.hasAttribute('data-stays') && e.target.closest('button,a') && !e.target.closest('[data-stays]')) close(false);
  });
  document.addEventListener('pointerdown', (e) => {
    if (!open || open.menu.contains(e.target) || e.target.closest?.(`[data-menu="${open.menu.id}"]`) || e.target.closest?.('#tour-box')) return;
    close(false);
  }, true);
  window.addEventListener('resize', () => {
    if (!open) return;
    if (!open.trigger?.isConnected) open.trigger = triggerFor(open.menu.id);   // the header draws its buttons again
    place(open.menu, open.trigger);
  });
  // something (the tour, the focus patch) needs a control that sits in a menu: open the menu that holds it, or close the open one
  document.addEventListener('syok:reveal', (e) => {
    const n = e.detail; if (!n) return;
    const m = n.closest('.shell-menu');
    if (m) { show(m.id); const sub = n.closest('[data-sub]'); if (sub) sub.hidden = false; } else close(false); // the folded part is opened after the menu, which folds it on opening
  });
  return { show, close, isOpen: () => !!open, current: () => open?.menu.id ?? null };
}

// ---- a very short window (under 600 px tall): the view and panel switches fold behind one button, and the message line opens on a press ----
// The looks are all in site.css; this only says when the folded row is open, and lets the message be reached by keyboard and touch while it is one line.
const FOLDED = '#view-menu, .pair, #act-share';

function mountShortView() {
  const editor = $('editor'), more = $('short-more-btn'), card = $('status-card');
  if (!editor || !more || !card) return;
  const short = window.matchMedia('(max-height:599px)');
  const isOpen = () => editor.dataset.more === 'open';
  const set = (on) => {
    if (on) editor.dataset.more = 'open'; else delete editor.dataset.more;
    more.setAttribute('aria-expanded', String(on));
  };
  more.addEventListener('click', () => set(!isOpen()));
  // A switch that was pressed has done its work, so the row goes away. One that opens a menu stays: the menu hangs from it.
  editor.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b && b.closest(FOLDED) && !b.hasAttribute('data-menu')) setTimeout(() => set(false), 0);
  });
  document.addEventListener('pointerdown', (e) => {
    if (isOpen() && !e.target.closest?.(`${FOLDED}, #short-more, .shell-menu`)) set(false);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !isOpen()) return;
    e.preventDefault(); set(false); more.focus();
  });
  const sync = () => {
    if (short.matches) { card.tabIndex = 0; card.dataset.tip = 'Shows the whole of the latest message.'; }
    else { set(false); card.removeAttribute('tabindex'); delete card.dataset.tip; }
  };
  short.addEventListener('change', sync);
  sync();
}

export function mountFrame({ adapter, bridge = null }) {
  const root = document.documentElement;
  const menus = createMenus();
  const live = $('frame-live');
  const say = (text) => { if (live) { live.textContent = ''; live.textContent = String(text ?? ''); } };
  const keep = adapter;
  for (const b of document.querySelectorAll('[data-lead]')) b.prepend(icon(b.dataset.lead));
  // other parts of the page leave an empty holder with data-icon="name"; the icon is drawn here, so the drawings live in one place
  document.addEventListener('syok:icons', (e) => { for (const n of (e.detail ?? document).querySelectorAll('[data-icon]:empty')) n.append(icon(n.dataset.icon)); });
  const read = async (name) => { try { return await keep.get(name); } catch { return null; } };
  const write = (name, text) => { try { keep.put(name, text); } catch { /* storage blocked: it will not be remembered */ } };

  // Escape closes an open menu before anything else.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || root.dataset.tourOpen === 'true' || !menus.isOpen()) return;
    e.preventDefault(); menus.close(true);
  });

  // ---- sidebar ----
  const side = $('sidebar');
  // the hover sentence of an entry: the tool book's for a tool or workspace page, its own for a developer page
  const DEV_TIPS = { quickstart: 'First steps for letting an agent use this page.', docs: 'Lists the documents that explain how to build with this.', 'api-keys': 'Explains why this page needs no keys.', operations: 'Lists what outside agents have changed here.', playground: 'Send one test request and read the reply.' };
  const tipOf = (t) => (t.route === 'developer' ? DEV_TIPS[t.sub] : toolForRoute(t.route).tip);
  const navItem = (t) => {
    const a = el('a', { className: 'nav-it', href: routeHash(t.route, t.sub ?? ''), title: t.label }, icon(t.icon), el('span', { className: 'lbl', textContent: t.label }));
    a.dataset.route = t.route; a.dataset.sub = t.sub ?? ''; a.dataset.tip = tipOf(t);
    return a;
  };
  const modeBtn = (id, label, ic, tip) => attrs(el('button', { type: 'button', id: `mode-${id}`, title: label }, icon(ic), el('span', { className: 'lbl', textContent: label })), { 'data-mode': id, 'aria-pressed': 'false', 'data-tip': tip });
  const studioBtn = modeBtn('studio', 'Studio', 'grid', 'Shows the tools for building and filming.'), devBtn = modeBtn('developer', 'Developer', 'code', 'Shows the pages for outside agents and programs.');
  const worldsBtn = attrs(el('button', { type: 'button', id: 'side-worlds', className: 'nav-it', title: 'My worlds' }, icon('folder'), el('span', { className: 'lbl', textContent: 'My worlds' }), icon('chev')), { 'data-menu': 'menu-world', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'data-tip': 'Opens, saves or starts again with your worlds.' });
  const studio = el('div', { id: 'side-studio', className: 'side-list' }, worldsBtn, el('h2', { textContent: 'Tools' }),
    attrs(el('nav', {}, ...TOOLS.map(navItem)), { 'aria-label': 'Tools' }), el('h2', { textContent: 'Workspace' }),
    attrs(el('nav', {}, ...WORKSPACE.map(navItem)), { 'aria-label': 'Workspace' }));
  const developerList = el('div', { id: 'side-developer', className: 'side-list' },
    attrs(el('nav', {}, ...DEV_MAIN.map(navItem)), { 'aria-label': 'Developer' }), el('h2', { textContent: 'Resources' }),
    attrs(el('nav', {}, ...DEV_RESOURCES.map(navItem)), { 'aria-label': 'Resources' }));
  const keyTitle = el('b', { id: 'key-state' });
  const keyBox = el('div', { id: 'key-status', className: 'side-key' }, icon('key'), el('div', { className: 'lbl' }, keyTitle, el('small', { textContent: 'Film estimate shown before sending' })));
  const accName = el('b', { id: 'side-account-name' });
  const avatar = attrs(el('span', { className: 'avatar' }), { 'aria-hidden': 'true' });
  const account = attrs(el('button', { type: 'button', id: 'side-account', className: 'side-account' }, avatar, el('span', { className: 'lbl' }, accName, el('small', { textContent: 'Personal workspace' })), icon('chev')), { 'data-menu': 'menu-account', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-label': 'Account', 'data-tip': 'Shows your account, usage and motion choice.' });
  side.replaceChildren(
    attrs(el('div', { className: 'mode-seg' }, studioBtn, devBtn), { role: 'group', 'aria-label': 'Mode' }),
    studio, developerList, el('div', { className: 'side-space' }), keyBox, account);

  const signedIn = () => { try { return !!bridge?.signedIn?.(); } catch { return false; } };
  function drawAccount() {
    const yes = signedIn(), name = yes ? 'Signed in to Syok' : 'Not signed in';
    let initial = '';
    try { initial = bridge?.account?.()?.initial ?? ''; } catch { initial = ''; }
    keyTitle.textContent = name; accName.textContent = name; avatar.textContent = initial; $('acct-who').textContent = name;
    keyBox.title = `${name}. Film estimate shown before sending.`; keyBox.dataset.signedIn = String(yes);
    const signIn = $('acct-signin');
    signIn.hidden = yes || typeof bridge?.signInUrl !== 'function';
    if (!signIn.hidden) signIn.href = bridge.signInUrl(location.pathname + location.hash);
  }
  $('menu-account').addEventListener('syok:menu-open', drawAccount);
  window.addEventListener('focus', drawAccount);
  window.addEventListener('storage', drawAccount);
  drawAccount();
  Promise.resolve(bridge?.ready).then(drawAccount).catch(() => {});

  // ---- motion switch ----
  const motionBtn = $('acct-motion');
  let paused = false;
  function drawMotion() {
    if (paused) root.dataset.reduceMotion = 'true'; else delete root.dataset.reduceMotion;
    motionBtn.querySelector('span').textContent = paused ? 'Play motion' : 'Pause motion';
    motionBtn.setAttribute('aria-pressed', String(paused));
  }
  motionBtn.addEventListener('click', () => { paused = !paused; write(MOTION_NAME, motionText(paused)); drawMotion(); say(paused ? 'Motion paused.' : 'Motion playing.'); });

  // ---- collapse ----
  const toggle = $('side-toggle'), scrim = $('side-scrim');
  let collapsed = false;
  function drawSide() {
    root.dataset.sidebar = collapsed ? 'collapsed' : 'open';
    const shown = narrow() ? root.dataset.sidebarOpen === 'true' : !collapsed;
    toggle.setAttribute('aria-expanded', String(shown));
  }
  const slide = (on) => { if (on) root.dataset.sidebarOpen = 'true'; else delete root.dataset.sidebarOpen; scrim.hidden = !on; drawSide(); };
  toggle.addEventListener('click', () => {
    menus.close(false);
    if (narrow()) { slide(root.dataset.sidebarOpen !== 'true'); return; }
    collapsed = !collapsed; write(SIDEBAR_NAME, sidebarText(collapsed)); drawSide();
  });
  scrim.addEventListener('click', () => slide(false));
  side.addEventListener('click', (e) => { if (e.target.closest('a')) slide(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented && root.dataset.sidebarOpen === 'true') { e.preventDefault(); slide(false); (document.getElementById('syhPane') ?? toggle).focus(); } });
  matchMedia('(max-width:700px)').addEventListener('change', () => slide(false));

  // ---- routes ----
  let current = null, lastStudio = 'scene-builder', appNow = null, appResolve, savedText = null, savedName = '', unsaved = () => false;
  const appReady = new Promise((r) => { appResolve = r; });
  const mounted = new Set(), crumbOf = new Map();
  const toolCrumb = $('crumb-tool'), sessionCrumb = $('crumb-session'), sessionText = $('crumb-session-text'), parentCrumb = $('crumb-parent'), savedNote = $('crumb-saved');
  const go = (hash) => { if (location.hash !== hash) location.hash = hash; apply(hash); };
  const navigate = (route, sub = '') => go(routeHash(route, sub));

  function drawCrumb() {
    const { route, sub } = current, c = crumbsFor(route, sub), own = crumbOf.get(route) ?? {};
    parentCrumb.hidden = !c.parent; $('crumb-parent-sep').hidden = !c.parent;
    if (c.parent) parentCrumb.replaceChildren(icon(c.parent.icon), el('span', { textContent: c.parent.label }), icon('chev'));
    toolCrumb.replaceChildren(icon(c.icon), el('span', { textContent: c.label }), ...(c.menu ? [icon('chev')] : []));
    toolCrumb.disabled = !c.menu;
    toolCrumb.dataset.tip = c.menu ? 'Lists every tool so you can switch pages.' : 'Names the page you are on now.';
    const scene = route === 'scene-builder', tool = c.kind === 'tool';
    $('crumb-sep').hidden = !tool;
    sessionCrumb.hidden = !scene;
    sessionText.hidden = !tool || scene;
    sessionText.textContent = own.session ?? c.session ?? '';
    const note = scene ? (savedText ?? 'Not saved yet') : own.saved ?? null;
    savedNote.hidden = !note || !tool; savedNote.textContent = note ?? '';
    $('top-tutorial').hidden = !tool;
    $('topbar-agent').hidden = route !== 'layout-builder';
  }
  function apply(hash) {
    const next = parseRoute(hash);
    if (!next) return;
    if (current && next.route === current.route && next.sub === current.sub) return;
    const changed = !current || next.route !== current.route;
    current = next;
    if (modeOf(next.route) === 'studio') lastStudio = next.route;
    menus.close(false);
    root.dataset.route = next.route;
    for (const s of document.querySelectorAll('#app-main > .route')) s.hidden = s.dataset.route !== next.route;
    const dev = modeOf(next.route) === 'developer';
    studio.hidden = dev; developerList.hidden = !dev;
    studioBtn.setAttribute('aria-pressed', String(!dev)); devBtn.setAttribute('aria-pressed', String(dev));
    for (const a of side.querySelectorAll('a.nav-it')) {
      const on = a.dataset.route === next.route && (!a.dataset.sub || a.dataset.sub === next.sub);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    drawCrumb();
    if (changed && PAGES[next.route] && !mounted.has(next.route)) {
      mounted.add(next.route);
      try { Promise.resolve(PAGES[next.route]({ root: $(`route-${next.route}`), frame: api })).catch((e) => say(`This page could not be opened: ${e.message}`)); }
      catch (e) { say(`This page could not be opened: ${e.message}`); }
    }
    document.dispatchEvent(new CustomEvent('syok:route', { detail: { ...next } }));
    if (next.route === 'scene-builder') window.dispatchEvent(new Event('resize'));
    if (next.route === 'settings' && next.sub === 'advanced') { // the agent settings sit folded inside Settings > Advanced: unfold them
      const wrap = $('settings-wrap'), box = $('adv-box');
      wrap.open = true; if (box) box.open = true; (box ?? wrap).scrollIntoView({ block: 'start' });
    } else if (next.route === 'settings' && next.sub) $(`settings-${next.sub}`)?.scrollIntoView({ block: 'start' });
  }

  const api = Object.freeze({
    keep, say,
    bridge,
    navigate,
    current: () => ({ ...current }),
    setCrumb({ session, saved } = {}, route = current?.route) {
      crumbOf.set(route, { session, saved });
      if (current?.route === route) drawCrumb();
    },
    whenApp: () => appReady,
    log: (() => {
      let queue = Promise.resolve();
      return (entry) => {
        queue = queue.then(async () => {
          const rows = addEntry(parseLog(await read(ACTIVITY_KEY)), { route: current?.route, ...entry });
          write(ACTIVITY_KEY, serializeLog(rows));
          document.dispatchEvent(new CustomEvent('syok:activity'));
        }).catch(() => {});
        return queue;
      };
    })(),
  });

  studioBtn.addEventListener('click', () => { if (current.route === 'developer') navigate(lastStudio); });
  devBtn.addEventListener('click', () => { if (current.route !== 'developer') navigate('developer'); });

  // the two menus of the breadcrumb
  $('menu-tools').addEventListener('syok:menu-open', () => {
    const list = current.route === 'developer' ? [...DEV_MAIN, ...DEV_RESOURCES] : TOOLS;
    $('menu-tools').replaceChildren(...list.map((t) => {
      const a = el('a', { className: 'mi', href: routeHash(t.route, t.sub ?? '') }, icon(t.icon), el('span', { textContent: t.label }));
      a.dataset.tip = tipOf(t);
      if (t.route === current.route && (!t.sub || t.sub === current.sub)) a.setAttribute('aria-current', 'page');
      return a;
    }));
  });
  window.addEventListener('hashchange', () => apply(location.hash));
  document.addEventListener('syok:navigate', (e) => { if (ROUTES.includes(e.detail)) navigate(e.detail); });

  // ---- the Scene Builder's part: the world menu and the honest "saved" note ----
  const nameIn = (text) => { try { return worldTitle(JSON.parse(JSON.parse(text).world).name); } catch { return ''; } };
  function setApp(app) {
    appNow = app; appResolve(app);
    const nameEl = $('menu-world-name'), noteEl = $('menu-world-note'), recent = $('menu-recent');
    let savedWorld = null;
    const snapshot = () => JSON.stringify(app.nlStore().getWorld());
    const first = snapshot();   // nothing is lost by leaving a world nobody has changed
    unsaved = () => snapshot() !== (savedWorld ?? first);
    read(SAVE_NAME).then((text) => { savedName ||= nameIn(text); });
    const drawSaved = () => {
      savedText = savedWorld !== null && savedWorld === snapshot() ? 'Saved in this browser' : 'Not saved yet';
      if (current) drawCrumb();
    };
    for (const name of ['save', 'load']) {
      const orig = app[name];
      app[name] = async function (...a) { const r = await orig.apply(app, a); if (r?.ok) { savedWorld = snapshot(); savedName = worldTitle(app.worldName()); drawSaved(); } return r; };
    }
    app.subscribe(() => { if (savedWorld !== null) drawSaved(); });
    drawSaved();
    $('menu-world').addEventListener('syok:menu-open', async () => {
      nameEl.textContent = worldTitle(app.worldName());
      noteEl.textContent = savedText === 'Saved in this browser' ? 'Saved in this browser' : 'Not saved yet. Press Save world to keep it in this browser.';
      $('world-template').hidden = true; $('world-template-toggle').setAttribute('aria-expanded', 'false');
      const name = nameIn(await read(SAVE_NAME));
      recent.replaceChildren(name ? attrs(el('button', { type: 'button', className: 'mi', textContent: name }), { 'data-recent': 'saved', 'data-tip': 'Opens the world you last saved here.' }) : el('p', { className: 'note', textContent: 'No saved world in this browser yet.' }));
    });
    recent.addEventListener('click', (e) => { if (e.target.closest('[data-recent]')) $('load').click(); });
  }
  $('world-template-toggle').addEventListener('click', (e) => {
    const box = $('world-template');
    box.hidden = !box.hidden;
    e.currentTarget.setAttribute('aria-expanded', String(!box.hidden));
    if (!box.hidden) $('template').focus();
  });
  $('menu-world-new').addEventListener('click', () => { navigate('scene-builder'); document.dispatchEvent(new CustomEvent('syok:show-start')); });
  for (const id of ['start-template', 'load']) $(id).addEventListener('click', () => navigate('scene-builder'));
  $('menu-world-share').addEventListener('click', () => { navigate('scene-builder'); menus.show('menu-share'); });

  (async () => {
    collapsed = sidebarCollapsed(await read(SIDEBAR_NAME)); drawSide();
    paused = motionPaused(await read(MOTION_NAME)); drawMotion();
  })();
  drawSide();
  takeSignInReturn(); // back from an app's sign-in (Connectors): the address is cleaned and opens that page
  apply(parseRoute(location.hash) ? location.hash : '');
  keepStartCardsClear($('app-main'));
  mountShortView();
  // ---- what the shared Syok header asks this frame (syok-header-adapter.js). A copy that runs elsewhere has no such header. ----
  const press = (id) => { navigate('scene-builder'); $(id).click(); };
  function places() {
    const page = (label, group, words, route, sub = '') => ({ t: label, s: group, k: words ?? '', run: () => navigate(route, sub) });
    const openMenu = (id) => () => { navigate('scene-builder'); menus.show(id); };
    return [
      { t: 'Save world', s: 'Action', k: 'keep project', run: () => press('save') },
      { t: 'Export', s: 'Action', k: 'download glb godot level file', run: openMenu('menu-export') },
      { t: 'Share', s: 'Action', k: 'link send copy', run: openMenu('menu-share') },
      { t: 'New world', s: 'Action', k: 'start again', run: () => $('menu-world-new').click() },
      { t: 'Open saved world', s: 'Action', k: 'load', run: () => press('load') },
      ...(savedName ? [{ t: savedName, s: 'Saved world', k: 'open load', run: () => press('load') }] : []),
      ...[...TOOLS, ...WORKSPACE].map((t) => page(t.label, 'Page', tipOf(t), t.route)),
      page('Settings', 'Page', 'account usage billing keys', 'settings'),
      page('Connect your agent', 'Page', 'coding agent advanced settings', 'settings', 'advanced'),
      ...[...DEV_MAIN, ...DEV_RESOURCES].map((t) => page(t.label, 'Developer', tipOf(t), t.route, t.sub)),
      // a template opens its own chooser on the Templates page, the same as pressing Use there
      ...catalogue().entries.map((e) => ({ t: e.name, s: 'Template', k: `${e.category} ${e.type}`, run: () => { navigate('templates'); document.querySelector(`#route-templates .tp-card[data-id="${e.id}"] .tp-use`)?.click(); } })),
    ];
  }
  window.SyokOpenWorldFrame = Object.freeze({
    paneOpen: () => (narrow() ? root.dataset.sidebarOpen === 'true' : !collapsed),
    togglePane: () => toggle.click(),
    paneWidth: () => (narrow() || collapsed ? 0 : side.getBoundingClientRect().width),
    navigate, places,
    busy: () => unsaved() || !($('record-progress')?.hidden ?? true),
  });
  document.dispatchEvent(new CustomEvent('syok:frame-ready'));

  return { api, menus, setApp, navigate };
}
