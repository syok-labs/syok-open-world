// Editor shell (browser layer): Cinemap-style chrome around the full-window 3D view. DOM only. The panels themselves are not touched: they were placed
// into groups by the markup in index.html, and this file only decides which group is showing, wires the rail, the four steps and the top-right menus,
// keeps the world name, and sends the Escape key to the right place. All names, groups and rules come from ./src/editor/shell.mjs.
// No network, no timers, no storage. While the entry screen is open the page keeps its old single-column layout (every panel showing); this file
// switches to the shell when the entry screen is closed, by setting data-shell="on" on the page element.
import { STEPS, RAIL, MORE, ICONS, worldTitle, shellMode, closedPanel, openPanel, closePanel, togglePanel, railExpanded, stepExpanded, escapeAction, stepOf } from './src/editor/shell.mjs';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const icon = (d) => { const w = document.createElement('span'); w.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`; return w.firstChild; };

export function mountShell({ app }) {
  const root = document.documentElement;
  const editor = $('editor'), side = $('side-panel'), sideTitle = $('side-title'), rail = $('rail'), more = $('menu-more'), nameEl = $('world-name');
  if (!editor || !side || !rail) return;
  let panel = closedPanel();
  let openMenuId = null, menuOpener = null, panelOpener = null;
  const menus = [...document.querySelectorAll('.shell-menu')];
  const triggers = new Map(); // menu id -> its button

  const on = () => root.dataset.shell === 'on';
  function applyMode() {
    const next = shellMode({ doorReady: root.dataset.doorReady === 'true', doorOpen: root.dataset.doorOpen === 'true' });
    if (next === on()) return next;
    if (next) root.dataset.shell = 'on'; else delete root.dataset.shell;
    placeDoorAgain(next);
    if (!next) { closeMenu(false); panel = closedPanel(); draw(); } else draw();
    return next;
  }
  // "About this page" (the entry screen's own button) sits under the world name while the shell is on, and back in the page flow otherwise.
  const again = $('door-again'), doorBox = $('front-door'), title = document.querySelector('.shell-title');
  function placeDoorAgain(shell) {
    if (!again || !title || !doorBox) return;
    if (shell) title.append(again); else doorBox.after(again);
  }

  // ---- rail and the more menu ----
  const railButtons = [];
  for (const g of RAIL) {
    const box = el('div', { className: 'rail-group', role: 'group' });
    box.setAttribute('aria-label', g.label);
    box.append(el('span', { className: 'rail-glabel', textContent: g.label }));
    for (const it of g.items) {
      const b = el('button', { type: 'button', className: 'rail-btn', title: it.name });
      b.dataset.group = it.group; b.dataset.target = it.target; b.id = `rail-${it.id}`;
      b.setAttribute('aria-label', it.name); b.setAttribute('aria-controls', 'side-panel'); b.setAttribute('aria-expanded', 'false');
      b.append(icon(ICONS[it.icon]), el('span', { className: 'rail-lbl', textContent: it.label }));
      b.addEventListener('click', (e) => togglePanelFor(it.group, it.target, b, e));
      railButtons.push([b, it]); box.append(b);
    }
    rail.append(box);
  }
  const moreBtn = el('button', { type: 'button', className: 'rail-btn rail-more', id: 'rail-more', title: 'More panels' });
  moreBtn.setAttribute('aria-label', 'More panels'); moreBtn.setAttribute('aria-haspopup', 'true'); moreBtn.setAttribute('aria-expanded', 'false'); moreBtn.setAttribute('aria-controls', 'menu-more');
  moreBtn.append(icon(ICONS.more), el('span', { className: 'rail-lbl', textContent: 'More' }));
  rail.append(el('div', { className: 'rail-group', role: 'group' }, moreBtn));
  rail.lastChild.setAttribute('aria-label', 'More');
  triggers.set('menu-more', moreBtn);
  for (const m of MORE) {
    const b = el('button', { type: 'button', id: m.id, textContent: m.label });
    b.addEventListener('click', (e) => { closeMenu(false); setPanel(openPanel(panel, m.group, m.target), moreBtn, e); });
    more.append(b);
  }

  // ---- the four steps ----
  const stepButtons = [...document.querySelectorAll('#steps .step')];
  for (const b of stepButtons) b.addEventListener('click', (e) => togglePanelFor(b.dataset.step, null, b, e));

  // ---- the right-hand column ----
  function togglePanelFor(group, target, opener, e) { closeMenu(false); setPanel(togglePanel(panel, group, target), opener, e); }
  function setPanel(next, opener, e) {
    panel = next;
    if (next.open) panelOpener = opener || panelOpener;
    draw();
    if (next.open) {
      const t = next.target && $(next.target);
      if (t) t.scrollIntoView({ block: 'start' }); else side.querySelector('.side-body').scrollTop = 0;
      if (e && e.detail === 0 && e.type === 'click') sideTitle.focus(); // opened from the keyboard: the column is next to be read
    }
  }
  function draw() {
    const shell = on();
    side.dataset.open = String(shell && panel.open);
    editor.dataset.panel = shell && panel.open ? 'open' : 'closed';
    for (const g of document.querySelectorAll('[data-group]')) { if (g.classList.contains('group')) g.dataset.active = String(panel.open && g.dataset.group === panel.group); }
    sideTitle.textContent = stepOf(panel.group)?.label ?? 'Build';
    for (const [b, it] of railButtons) b.setAttribute('aria-expanded', String(railExpanded(panel, it)));
    for (const b of stepButtons) {
      const s = STEPS.find((x) => x.id === b.dataset.step);
      b.setAttribute('aria-expanded', String(stepExpanded(panel, s)));
      if (stepExpanded(panel, s)) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    }
  }
  $('side-close').addEventListener('click', () => closeSide(true));
  function closeSide(refocus) {
    const was = panel.open;
    panel = closePanel(panel); draw();
    if (was && refocus && panelOpener && document.contains(panelOpener)) panelOpener.focus();
  }

  // ---- top-right menus ----
  function closeMenu(refocus) {
    if (!openMenuId) return;
    const m = $(openMenuId), t = triggers.get(openMenuId);
    m.dataset.open = 'false'; if (t) t.setAttribute('aria-expanded', 'false');
    openMenuId = null;
    if (refocus && menuOpener && document.contains(menuOpener)) menuOpener.focus();
    menuOpener = null;
  }
  function openMenu(id, trigger, focusIn) {
    if (openMenuId === id) return;
    closeMenu(false);
    const m = $(id); if (!m) return;
    m.dataset.open = 'true'; openMenuId = id; menuOpener = trigger;
    if (trigger) { trigger.setAttribute('aria-expanded', 'true'); triggers.set(id, trigger); }
    if (id === 'menu-settings') { const d = $('settings-wrap'); if (d) d.open = true; }
    if (focusIn) { const f = m.querySelector('button:not([disabled]),select,input,summary,a[href]'); if (f) f.focus(); }
  }
  for (const b of document.querySelectorAll('[data-menu]')) {
    triggers.set(b.dataset.menu, b);
    b.addEventListener('click', (e) => { if (openMenuId === b.dataset.menu) closeMenu(false); else openMenu(b.dataset.menu, b, e.detail === 0); });
  }
  moreBtn.addEventListener('click', (e) => { if (openMenuId === 'menu-more') closeMenu(false); else openMenu('menu-more', moreBtn, e.detail === 0); });
  // choosing something in the Project or More menu closes it; History and Share stay open for repeated use
  for (const id of ['menu-project', 'menu-more']) $(id).addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) closeMenu(false); });
  document.addEventListener('pointerdown', (e) => {
    if (!openMenuId || !on()) return;
    const m = $(openMenuId), t = triggers.get(openMenuId);
    if (m.contains(e.target) || (t && t.contains(e.target))) return;
    closeMenu(false);
  }, true);

  // ---- Escape: a menu first, then the column; never while the tour owns the key or an open list wants it ----
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !on()) return;
    const t = e.target, listOpen = !!(t && t.getAttribute && t.getAttribute('role') === 'combobox' && t.getAttribute('aria-expanded') === 'true');
    const act = escapeAction({ menuOpen: !!openMenuId, panelOpen: panel.open, busy: root.dataset.tourOpen === 'true' || listOpen });
    if (act === 'menu') { e.preventDefault(); closeMenu(true); } else if (act === 'panel') { e.preventDefault(); closeSide(true); }
  });

  // ---- a control inside a closed menu or column is opened when something moves focus to it (the entry screen's ways in, the tour) ----
  const nativeFocus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function focusRevealing(...args) {
    if (applyMode() && this instanceof HTMLElement) {
      const m = this.closest('.shell-menu');
      if (m && m.dataset.open !== 'true') { openMenu(m.id, triggers.get(m.id) || null, false); }
      const g = this.closest('.group');
      if (g && !(panel.open && panel.group === g.dataset.group)) { panel = openPanel(panel, g.dataset.group, null); panelOpener = panelOpener || null; draw(); }
    }
    return nativeFocus.apply(this, args);
  };

  // ---- world name ----
  const showName = () => { const t = worldTitle(app.worldName()); nameEl.textContent = t; nameEl.title = t; };
  app.subscribe(showName); showName();

  // ---- the page follows the entry screen ----
  new MutationObserver(applyMode).observe(root, { attributes: true, attributeFilter: ['data-door-ready', 'data-door-open'] });
  // the 3D view changes size when the shell switches on or off; the editor listens for a window resize
  if (typeof ResizeObserver === 'function') {
    let queued = 0;
    new ResizeObserver(() => { cancelAnimationFrame(queued); queued = requestAnimationFrame(() => window.dispatchEvent(new Event('resize'))); }).observe($('viewport'));
  }
  for (const m of menus) m.dataset.open = 'false';
  draw(); applyMode();
}
