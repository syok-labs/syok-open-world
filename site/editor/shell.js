// Editor shell (browser layer): the tools around the 3D view of the Scene Builder. DOM only. The panels themselves are not touched: they were
// placed into groups by the markup in index.html, and this file only decides which group is showing, wires the rail, the section chips and the four
// steps, keeps the world name, and sends the Escape key to the right place. All names, groups and rules come from ./src/editor/shell.mjs.
// No network, no timers, no storage. The popover menus belong to the app frame (frame.js).
import { STEPS, RAIL, MORE, ICONS, worldTitle, closedPanel, openPanel, closePanel, togglePanel, railExpanded, stepExpanded, escapeAction, stepOf } from './src/editor/shell.mjs';
import { TOOLS_BOOK } from './src/toolbook.mjs';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const icon = (d) => { const w = document.createElement('span'); w.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`; return w.firstChild; };

export function mountShell({ app, menus }) {
  const root = document.documentElement;
  const editor = $('editor'), side = $('side-panel'), sideTitle = $('side-title'), rail = $('rail'), more = $('menu-more'), nameEl = $('world-name'), chips = $('side-chips');
  if (!editor || !side || !rail) return;
  let panel = closedPanel();
  let panelOpener = null, revealed = false;
  const items = RAIL.flatMap((g) => g.items);
  const tipFor = (target) => TOOLS_BOOK.find((t) => t.where.control === target)?.tip;
  const MORE_TIPS = { 'worldcheck-panel': tipFor('world-check-box'), 'edit-tools': 'Moves or removes the object you have selected.', 'edit-export': 'Downloads your kept cuts for a video editor.', 'city-box': tipFor('city-box'), 'assets-panel': tipFor('assets-box'), guide: 'Shows the checklist of first things to try.' };

  // ---- rail and the more menu ----
  const railButtons = [];
  for (const g of RAIL) {
    const box = el('div', { className: 'rail-group', role: 'group' });
    box.setAttribute('aria-label', g.label);
    box.setAttribute('aria-label', g.label); // the written label is hidden in a low window
    box.append(el('span', { className: 'rail-glabel', textContent: g.label }));
    for (const it of g.items) {
      const b = el('button', { type: 'button', className: 'rail-btn', title: it.name });
      b.dataset.group = it.group; b.dataset.target = it.target; b.id = `rail-${it.id}`; b.dataset.tip = tipFor(it.target);
      b.setAttribute('aria-label', it.name); b.setAttribute('aria-controls', 'side-panel'); b.setAttribute('aria-expanded', 'false');
      b.append(icon(ICONS[it.icon]), el('span', { className: 'rail-lbl', textContent: it.label }));
      b.addEventListener('click', (e) => togglePanelFor(it.group, it.target, b, e));
      railButtons.push([b, it]); box.append(b);
    }
    rail.append(box);
  }
  const moreBtn = el('button', { type: 'button', className: 'rail-btn rail-more', id: 'rail-more', title: 'More panels' });
  moreBtn.setAttribute('data-menu', 'menu-more');
  moreBtn.setAttribute('aria-label', 'More panels'); moreBtn.setAttribute('aria-haspopup', 'true'); moreBtn.setAttribute('aria-expanded', 'false'); moreBtn.setAttribute('aria-controls', 'menu-more');
  moreBtn.append(icon(ICONS.more), el('span', { className: 'rail-lbl', textContent: 'More' }));
  moreBtn.dataset.tip = 'Shows the rest of the tool panels.';
  rail.append(el('div', { className: 'rail-group', role: 'group' }, moreBtn));
  rail.lastChild.setAttribute('aria-label', 'More');
  for (const m of MORE) {
    const b = el('button', { type: 'button', className: 'mi', id: m.id, textContent: m.label });
    b.dataset.tip = MORE_TIPS[m.target];
    b.addEventListener('click', (e) => { menus.close(false); setPanel(openPanel(panel, m.group, m.target), moreBtn, e); });
    more.append(b);
  }

  // ---- the section chips inside the panel: the same targets as the rail ----
  const chipButtons = items.map((it) => {
    const b = el('button', { type: 'button', id: `chip-${it.id}`, className: 'chip', textContent: it.label, title: it.name });
    b.setAttribute('aria-pressed', 'false'); b.dataset.tip = tipFor(it.target);
    b.addEventListener('click', (e) => setPanel(openPanel(panel, it.group, it.target), panelOpener, e));
    chips?.append(b);
    return [b, it];
  });

  // ---- the four steps ----
  const stepButtons = [...document.querySelectorAll('#steps .step')];
  for (const b of stepButtons) b.addEventListener('click', (e) => togglePanelFor(b.dataset.step, null, b, e));

  // ---- the right-hand column ----
  function togglePanelFor(group, target, opener, e) { menus.close(false); setPanel(togglePanel(panel, group, target), opener, e); }
  function setPanel(next, opener, e) {
    const wasOpen = panel.open;
    panel = next;
    revealed = false;
    if (next.open) {
      panelOpener = opener || panelOpener;
      if (!wasOpen) document.dispatchEvent(new CustomEvent('syok:panel-open'));
      document.dispatchEvent(new CustomEvent('syok:close-start'));
    }
    draw();
    if (next.open) {
      const t = next.target && $(next.target);
      if (t) t.scrollIntoView({ block: 'nearest' }); else side.querySelector('.side-body').scrollTop = 0;
      if (e && e.detail === 0 && e.type === 'click') sideTitle.focus(); // opened from the keyboard: the column is next to be read
    }
  }
  function draw() {
    side.dataset.open = String(panel.open);
    editor.dataset.panel = panel.open ? 'open' : 'closed';
    for (const g of document.querySelectorAll('[data-group]')) { if (g.classList.contains('group')) g.dataset.active = String(panel.open && g.dataset.group === panel.group); }
    const here = items.find((it) => it.group === panel.group && it.target === panel.target);
    sideTitle.textContent = here?.name ?? stepOf(panel.group)?.label ?? 'Build';
    for (const [b, it] of railButtons) b.setAttribute('aria-expanded', String(railExpanded(panel, it)));
    for (const [b, it] of chipButtons) b.setAttribute('aria-pressed', String(railExpanded(panel, it)));
    for (const b of stepButtons) {
      const s = STEPS.find((x) => x.id === b.dataset.step);
      b.setAttribute('aria-expanded', String(stepExpanded(panel, s)));
      // with the column closed the first step still reads as "where you are", as the pill always shows one
      if (stepExpanded(panel, s) || (!panel.open && s.id === panel.group)) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    }
    $('toggle-side')?.setAttribute('aria-pressed', String(panel.open));
  }
  $('side-close').addEventListener('click', () => closeSide(true));
  function closeSide(refocus) {
    const was = panel.open;
    panel = closePanel(panel); draw();
    if (was && refocus && panelOpener && document.contains(panelOpener)) panelOpener.focus();
  }
  $('toggle-side').addEventListener('click', (e) => setPanel(panel.open ? closePanel(panel) : openPanel(panel, panel.group, panel.target), e.currentTarget, e));
  $('toggle-rail').addEventListener('click', (e) => {
    const off = editor.dataset.rail !== 'off';
    editor.dataset.rail = off ? 'off' : 'on';
    e.currentTarget.setAttribute('aria-pressed', String(!off));
    menus.close(false);
  });
  document.addEventListener('syok:inspector-open', () => closeSide(false));

  // ---- Escape closes the column (the frame closes menus first); never while the tour owns the key or an open list wants it ----
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || root.dataset.route !== 'scene-builder') return;
    const t = e.target, listOpen = !!(t && t.getAttribute && t.getAttribute('role') === 'combobox' && t.getAttribute('aria-expanded') === 'true');
    const act = escapeAction({ menuOpen: menus.isOpen(), panelOpen: panel.open, busy: root.dataset.tourOpen === 'true' || listOpen });
    if (act === 'panel') { e.preventDefault(); closeSide(true); }
  });

  // ---- the guided tour points at controls that sit in a closed column: open it for that step, and close it again after ----
  document.addEventListener('syok:reveal', (e) => {
    const g = e.detail?.closest?.('.group');
    if (g) {
      if (!(panel.open && panel.group === g.dataset.group)) { const was = panel.open; panel = openPanel(panel, g.dataset.group, null); revealed = revealed || !was; draw(); }
    } else if (revealed) { revealed = false; closeSide(false); }
  });
  document.addEventListener('syok:reveal-end', () => { if (revealed) { revealed = false; closeSide(false); } });

  // ---- a control on another page, in a closed menu or in a closed column is opened when something moves focus to it (the start card, the tour) ----
  const nativeFocus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function focusRevealing(...args) {
    if (this instanceof HTMLElement) {
      const route = this.closest('.route');
      if (route && route.hidden) document.dispatchEvent(new CustomEvent('syok:navigate', { detail: route.dataset.route }));
      const m = this.closest('.shell-menu');
      if (m) { if (m.dataset.open !== 'true') menus.show(m.id); const sub = this.closest('[data-sub]'); if (sub) sub.hidden = false; }
      const g = this.closest('.group');
      if (g && !(panel.open && panel.group === g.dataset.group)) { panel = openPanel(panel, g.dataset.group, null); draw(); }
    }
    return nativeFocus.apply(this, args);
  };

  // ---- world name ----
  const showName = () => { const t = worldTitle(app.worldName()); nameEl.textContent = t; nameEl.title = t; };
  app.subscribe((ev) => { showName(); if (ev?.reframe) document.dispatchEvent(new CustomEvent('syok:close-start')); });
  showName();

  // the 3D view changes size when the sidebar or a page change; the editor listens for a window resize
  if (typeof ResizeObserver === 'function') {
    let queued = 0;
    new ResizeObserver(() => { cancelAnimationFrame(queued); queued = requestAnimationFrame(() => window.dispatchEvent(new Event('resize'))); }).observe($('viewport'));
  }
  draw();
}
