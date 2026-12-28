// The "Free assets" shelf (docs/polyhaven.md): sky photos, materials and things from Poly Haven, to pick from. Browser layer only.
// Nothing is asked of Poly Haven until the person (or the words box) opens the shelf. Pictures come straight from Poly Haven's picture server,
// lazily, and are never copied. What a pick does is registered by the part that knows how (./assets-actions.js).
import { CREDIT, fitsImport } from './src/polyhaven.mjs';
import { assetsService } from './assets-service.js';
import { assetAction } from './assets-actions.js';
import { isReady as sketchfabReady } from './src/sketchfab.mjs';
import { createSketchfabTab, SKETCHFAB_TAB } from './sketchfab-panel.js';
import { createFabTab, FAB_TAB } from './fab-panel.js';

const ADDRESS = 'free-assets';   // #/scene-builder/free-assets opens the shelf
const PAUSE_MS = 450;            // a search is asked only after a pause in typing (the service allows 150 a minute)
const KINDS = [
  { id: 'sky', label: 'Skies', tip: 'Shows sky photos to put around your world.', many: 'sky photos', use: 'Uses this sky photo as the sky of your world.' },
  { id: 'material', label: 'Materials', tip: 'Shows real surfaces such as brick, wood and stone.', many: 'materials', use: 'Uses this material on a surface in your world.' },
  { id: 'thing', label: 'Things', tip: 'Shows real objects to stand in your world.', many: 'things', use: 'Puts this thing into your world.' },
];
const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const groupName = (g) => (g ? g.charAt(0).toUpperCase() + g.slice(1).replace(/[_-]+/g, ' ') : 'Other');

export function mountAssetsPanel({ service = assetsService } = {}) {
  const box = document.getElementById('assets-box');
  if (!box) return null;
  const summary = box.querySelector('summary');
  summary.textContent = CREDIT;

  let say = () => {};
  // Sketchfab's tab exists only once its client ID is filled in (src/sketchfab.mjs); until then nothing of it is on the page.
  const sketchfab = sketchfabReady() ? createSketchfabTab({ say: (text) => say(text) }) : null;
  // The Fab tab is always there: it asks nobody anything, so no connection switch or sign-in holds it back (./fab-panel.js).
  const fab = createFabTab({ say: (text) => say(text), box, active: () => kind === FAB_TAB });
  const kinds = sketchfab ? [...KINDS, FAB_TAB, SKETCHFAB_TAB] : [...KINDS, FAB_TAB];
  const tabs = kinds.map((k) => {
    const b = el('button', { type: 'button', id: `assets-tab-${k.id}`, className: 'chip', textContent: k.label, tip: k.tip });
    b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', 'assets-grid');
    b.addEventListener('click', () => show(k));
    return b;
  });
  const tabList = el('div', { className: 'assets-tabs' }, ...tabs);
  tabList.setAttribute('role', 'tablist'); tabList.setAttribute('aria-label', 'Kind of free asset');
  tabList.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault(); e.stopPropagation();
    const next = (kinds.indexOf(kind) + step + kinds.length) % kinds.length;
    tabs[next].focus(); show(kinds[next]);
  });
  const search = el('input', { type: 'search', id: 'assets-search', autocomplete: 'off', spellcheck: false, maxLength: 80, tip: 'Type what you are looking for, such as wooden table.' });
  search.setAttribute('aria-label', 'Search free assets'); search.placeholder = 'Search';
  const status = el('p', { id: 'assets-status', className: 'note' });
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const again = el('button', { type: 'button', id: 'assets-again', textContent: 'Try again', hidden: true, tip: 'Asks Poly Haven for the list once more.' });
  const againTip = again.dataset.tip;
  const grid = el('div', { id: 'assets-grid' });
  grid.setAttribute('role', 'tabpanel');
  box.append(tabList, ...(sketchfab ? [sketchfab.bar] : []), fab.bar, search, status, again, grid);

  let kind = KINDS[0], opened = false, busy = false, asked = 0, timer = 0;
  say = (text) => { status.textContent = String(text?.message ?? text ?? ''); };
  function marks() {
    kinds.forEach((k, i) => { tabs[i].setAttribute('aria-selected', String(k === kind)); tabs[i].tabIndex = k === kind ? 0 : -1; });
    sketchfab?.show(kind === SKETCHFAB_TAB);
    fab.show(kind === FAB_TAB);
    summary.textContent = sketchfab || kind === FAB_TAB ? 'Free assets' : CREDIT;   // not all of it is from Poly Haven
    search.hidden = grid.hidden = kind === FAB_TAB;   // the Fab tab has its own words box and nothing to list
    again.dataset.tip = kind === SKETCHFAB_TAB ? 'Asks Sketchfab the same search once more.' : againTip;
    grid.setAttribute('aria-labelledby', `assets-tab-${kind.id}`);
  }

  function card(entry, k) {
    const fits = k.id !== 'thing' || fitsImport(entry);
    const picture = el('img', { loading: 'lazy', decoding: 'async', alt: '', width: 256, height: 256, src: entry.thumb });
    picture.addEventListener('error', () => { picture.style.visibility = 'hidden'; });
    const b = el('button', { type: 'button', className: 'assets-card', tip: fits ? k.use : 'This one cannot be added, because it is too detailed.' }, picture, el('span', { textContent: entry.name }));
    b.dataset.id = entry.id;
    if (!fits) {
      b.setAttribute('aria-disabled', 'true'); b.dataset.big = 'true';   // not "disabled": the reason still shows on hover and focus
      b.append(el('small', { textContent: 'Too detailed for this page' }));
    } else b.addEventListener('click', () => pick(entry, k));
    return b;
  }

  async function pick(entry, k) {
    if (busy) return;
    const action = assetAction(k.id);
    if (!action) { say('This kind cannot be used yet.'); return; }
    busy = true; box.dataset.busy = 'true';
    for (const b of grid.querySelectorAll('.assets-card:not([data-big])')) b.setAttribute('aria-disabled', 'true');
    say(`Getting ${entry.name}…`);
    try {
      const r = await action(entry, { say });
      if (k === SKETCHFAB_TAB) sketchfab.mark();   // the sign-in may just have ended
      say(r?.message ?? (r?.ok ? `${entry.name} is in your world.` : `${entry.name} could not be used.`));
    } catch { say(`${entry.name} could not be used. Try again.`); }
    finally {
      busy = false; delete box.dataset.busy;
      for (const b of grid.querySelectorAll('.assets-card:not([data-big])')) b.removeAttribute('aria-disabled');
    }
  }

  function draw(entries, k, grouped) {
    const cards = (list) => el('div', { className: 'assets-cards' }, ...list.map((e) => {
      const c = card(e, k);
      if (busy && !c.dataset.big) c.setAttribute('aria-disabled', 'true');
      return c;
    }));
    if (!grouped) { grid.replaceChildren(cards(entries)); return; }
    const groups = new Map();
    for (const e of entries) { if (!groups.has(e.group)) groups.set(e.group, []); groups.get(e.group).push(e); }
    grid.replaceChildren(...[...groups].sort(([a], [b]) => a.localeCompare(b)).flatMap(([g, list]) => [el('h3', { textContent: groupName(g) }), cards(list)]));
  }

  // The list or the search result of the chosen tab. A newer question makes an older answer void.
  async function fill() {
    clearTimeout(timer);
    const mine = ++asked, k = kind, words = search.value.trim();
    again.hidden = true;
    if (k === FAB_TAB) { grid.removeAttribute('aria-busy'); grid.replaceChildren(); if (!busy) say(''); return; }
    grid.setAttribute('aria-busy', 'true');
    if (!busy) say(words ? 'Searching…' : `Loading ${k.many}…`);
    if (k === SKETCHFAB_TAB) {
      let found;
      try { found = await sketchfab.results(words, (entry) => pick(entry, k)); }
      catch { found = { ok: false, message: 'Sketchfab cannot be reached just now.' }; }
      if (mine !== asked) return;
      grid.removeAttribute('aria-busy');
      grid.replaceChildren(...(found.nodes ?? []));
      again.hidden = found.ok; grid.scrollTop = 0;
      if (busy) for (const b of grid.querySelectorAll('.assets-card:not([data-big])')) b.setAttribute('aria-disabled', 'true');
      else say(found.message);
      return;
    }
    let r;
    try { r = words ? await service().search(words, k.id) : await service().catalogue(k.id); }
    catch { r = { ok: false, message: 'The free assets cannot be reached just now.' }; }
    if (mine !== asked) return;
    grid.removeAttribute('aria-busy');
    if (!r.ok) { grid.replaceChildren(); if (!busy) say(r.message); again.hidden = false; return; }
    draw(r.entries, k, !words);
    grid.scrollTop = 0;
    if (!busy) say(r.entries.length ? '' : `No ${k.many} match those words.`);
  }

  function show(k) {
    kind = k; opened = true; marks();
    grid.replaceChildren();
    fill();
  }
  const load = () => { if (!opened) show(kind); };
  search.addEventListener('input', () => { opened = true; asked += 1; clearTimeout(timer); timer = setTimeout(fill, PAUSE_MS); });
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fill(); } });
  again.addEventListener('click', fill);
  // The connection switch was applied as OFF: pictures go at once (ones not yet loaded would still be asked for), and the service says why.
  // Back ON, the line stays until Try again or a tab is pressed.
  document.addEventListener('syok:connections', (e) => { if (e.detail?.off && opened) { grid.replaceChildren(); fill(); } });
  // Loading starts with the person: a press on the heading, or the words box bringing the shelf up (it unfolds the box, then focuses the heading).
  summary.addEventListener('click', () => { if (!box.open) load(); });
  summary.addEventListener('focus', () => { if (box.open) load(); });

  // The More menu's "Free assets" (the shell opens the column first), the Library's button and the address all come here.
  const more = document.getElementById('more-assets');
  more?.addEventListener('click', () => { box.open = true; load(); box.scrollIntoView({ block: 'start' }); });
  const byAddress = (route, sub) => { if (route === 'scene-builder' && sub === ADDRESS) more?.click(); };
  document.addEventListener('syok:route', (e) => byAddress(e.detail?.route, e.detail?.sub));
  const [, route, sub] = location.hash.split('/');
  setTimeout(() => byAddress(route, sub), 0);
  // the words box asked for something on the shelf ("find a wooden table"): the right tab, the words in the box, and the search
  document.addEventListener('syok:assets-search', (e) => {
    const next = [...KINDS, FAB_TAB].find((k) => k.id === e.detail?.kind) ?? KINDS[0];
    if (next === FAB_TAB) fab.fill(e.detail?.words);
    box.open = true; opened = true; kind = next; marks();
    search.value = String(e.detail?.words ?? '').slice(0, 80);
    grid.replaceChildren(); fill();
    box.scrollIntoView({ block: 'nearest' });
  });
  marks();
  return { open: () => more?.click() };
}
