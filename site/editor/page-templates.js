/* Templates page: ready-made places, characters, animals and film layouts. "Use" asks which tool to open one in and does the landing.
   The list, the search, the tool choices and every rule about what is added or replaced are in ./src/templatecatalog.mjs. */
import * as C from './src/templatecatalog.mjs';
import { fitPlan, worldToScreen } from './src/layoutbuilder.mjs';
import * as T from './src/timeline.mjs';
import { MAX_NAME } from './src/versions.mjs';

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const attrs = (n, list) => { for (const [k, v] of Object.entries(list)) n.setAttribute(k, v); return n; };
const tipped = (n, tip) => attrs(n, { 'data-tip': tip });
const button = (textContent, tip, props = {}) => tipped(el('button', { type: 'button', textContent, ...props }), tip);
const SIZE = [320, 200];
const TYPE_TIPS = { '': 'Show every kind of template.', place: 'Show only places you can open.', character: 'Show only characters you can add.', animal: 'Show only animals you can add.', film: 'Show only layouts for the Film Editor.' };
const ROUTE_TIPS = { 'scene-builder': 'Open this in the 3D editor.', 'layout-builder': 'Open this in the view from above.', 'view-maker': 'Open this alone for taking pictures.', 'film-editor': 'Open this layout in the Film Editor.' };

// ---- pictures: the made picture when there is one, else a small drawing from the template's own data ----
function paintShapes(ctx, width, height, world, view) {
  const { shapes, bounds } = C.drawing(world, view);
  if (!bounds) return;
  // a place is fitted like the plan view; a character or animal is fitted to its own size, so a cat fills its card as a horse does
  const fit = (size, span) => (size * 0.8) / Math.max(span, 0.3);
  const at = view === 'front' ? { cx: (bounds.minX + bounds.maxX) / 2, cz: (bounds.minZ + bounds.maxZ) / 2, ppm: Math.min(fit(width, bounds.maxX - bounds.minX), fit(height, bounds.maxZ - bounds.minZ)) }
    : fitPlan(bounds, width, height, { margin: 0.08, maxPpm: 70 });
  for (const s of shapes) {
    const [x, y] = worldToScreen(at, width, height, s.x, s.y), w = Math.max(1.5, s.w * at.ppm), h = Math.max(1.5, s.h * at.ppm);
    ctx.save(); ctx.translate(x, y); ctx.rotate(s.turn);
    ctx.globalAlpha = s.thin ? 0.6 : 1;
    ctx.fillStyle = s.colour; ctx.strokeStyle = 'rgba(20,20,19,.28)'; ctx.lineWidth = 0.75;
    ctx.beginPath();
    if (s.point) { ctx.moveTo(-w / 2, h / 2); ctx.lineTo(0, -h / 2); ctx.lineTo(w / 2, h / 2); ctx.closePath(); }
    else if (s.round) ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
    else ctx.rect(-w / 2, -h / 2, w, h);
    ctx.fill(); ctx.stroke(); ctx.restore();
  }
}
function paintSlots(ctx, width, height, film) {
  const slots = C.filmSlots(film), gap = 8, w = (width - gap * (slots.length + 1)) / slots.length, h = height * 0.5, y = (height - h) / 2;
  ctx.font = '500 11px Inter, system-ui, sans-serif'; ctx.textAlign = 'center';
  slots.forEach((words, i) => {
    const x = gap + i * (w + gap);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#A3A199'; ctx.setLineDash([4, 3]); ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h); ctx.setLineDash([]);
    ctx.fillStyle = '#C6613F'; ctx.fillText(String(i + 1), x + w / 2, y + 16);
    ctx.fillStyle = '#3D3D3A';
    const lines = T.wrapText(words, w - 8, (t) => ctx.measureText(t).width).slice(0, 3);
    lines.forEach((line, n) => ctx.fillText(line, x + w / 2, y + h / 2 + 4 + n * 13, w - 6));
  });
}
function picture(entry, { draw = true } = {}) {
  if (C.THUMB_IDS.includes(entry.id)) return { node: el('img', { src: `editor/template-thumbs/${entry.id}.webp`, alt: `Picture of ${entry.name}`, loading: 'lazy', decoding: 'async', width: SIZE[0], height: SIZE[1] }), paint: null };
  const canvas = attrs(el('canvas', { width: SIZE[0], height: SIZE[1] }), { role: 'img', 'aria-label': `Drawing of ${entry.name}` });
  const paint = () => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    try {
      if (entry.type === 'film') paintSlots(ctx, ...SIZE, entry.film());
      else paintShapes(ctx, ...SIZE, C.worldFor(entry), entry.type === 'place' ? 'plan' : 'front');
    } catch { ctx.fillText('No drawing', 12, 24); }
    canvas.dataset.drawn = 'true';
  };
  if (draw) paint();
  return { node: canvas, paint };
}

export function mountPage({ root, frame }) {
  const { entries } = C.catalogue();
  const state = { query: '', type: '', category: '' };

  const status = attrs(el('p', { id: 'tp-status', className: 'tp-status' }), { role: 'status', 'aria-live': 'polite' });
  const search = tipped(attrs(el('input', { id: 'tp-search', type: 'search', placeholder: 'Search, for example beach or office', autocomplete: 'off' }), { 'aria-label': 'Search templates' }), 'Type a word to find matching templates.');
  const types = attrs(el('div', { className: 'tp-seg' }, ...C.TYPES.map((t) => attrs(button(t.label, TYPE_TIPS[t.id]), { 'data-type': t.id, 'aria-pressed': String(!t.id) }))), { role: 'group', 'aria-label': 'Kind of template' });
  const chips = attrs(el('div', { id: 'tp-chips', className: 'tp-chips' }), { role: 'group', 'aria-label': 'Category' });
  const found = attrs(el('p', { id: 'tp-count', className: 'tp-count' }), { role: 'status', 'aria-live': 'polite' });
  const empty = el('p', { id: 'tp-empty', className: 'tp-empty', textContent: 'No template matches. Try another word, or choose All.', hidden: true });
  const grid = attrs(el('ul', { id: 'tp-grid', className: 'tp-grid' }), { 'aria-label': 'Templates' });
  const page = el('div', { className: 'tp-page' },
    el('header', { className: 'ws-head' }, el('h1', { textContent: 'Templates' }),
      el('p', { className: 'ws-sub', textContent: 'Ready-made places, characters, animals and film layouts. Press Use to open one in a tool.' })),
    el('div', { className: 'tp-bar' }, search, types), chips, found, status, grid, empty);
  root.replaceChildren(page);

  // cards are made once and then shown or hidden; drawings are painted a few at a time so the page stays quick
  const cards = new Map(), queue = [];
  for (const entry of entries) {
    const pic = picture(entry, { draw: false });
    if (pic.paint) queue.push(pic.paint);
    const use = button('Use', 'Choose which tool to open this in.', { className: 'tp-use' });
    use.setAttribute('aria-label', `Use ${entry.name}`);
    use.addEventListener('click', () => openChooser(entry, use));
    const card = tipped(el('li', { className: 'tp-card' }, el('div', { className: 'tp-pic' }, pic.node), el('h2', { textContent: entry.name }),
      el('span', { className: 'tp-cat', textContent: entry.category }), el('p', { textContent: entry.about }), use), entry.about);
    card.dataset.id = entry.id; card.dataset.type = entry.type;
    cards.set(entry.id, card); grid.append(card);
  }
  const paintSome = () => { for (const paint of queue.splice(0, 8)) paint(); if (queue.length) setTimeout(paintSome, 0); };
  paintSome();

  function draw() {
    const ofType = C.searchCatalogue(state.query, { type: state.type }, entries);
    const counts = C.categoryCounts(ofType);
    if (state.category && !counts.some((c) => c.name === state.category)) state.category = '';
    const shown = new Set(C.searchCatalogue(state.query, { type: state.type, category: state.category }, entries).map((e) => e.id));
    for (const [id, card] of cards) card.hidden = !shown.has(id);
    // the chips are redrawn, so the one that had the focus gets it back
    const held = chips.contains(document.activeElement) ? document.activeElement.dataset.category : null;
    chips.replaceChildren(...[{ name: '', count: ofType.length }, ...counts].map((c) => {
      const b = attrs(button('', c.name ? `Show only the ${c.name.toLowerCase()} templates.` : 'Show templates from every category.'), { 'data-category': c.name, 'aria-pressed': String(state.category === c.name) });
      b.append(el('span', { textContent: c.name || 'Every category' }), el('b', { textContent: String(c.count) }));
      return b;
    }));
    if (held !== null) [...chips.children].find((b) => b.dataset.category === held)?.focus();
    for (const b of types.children) b.setAttribute('aria-pressed', String(b.dataset.type === state.type));
    found.textContent = `${shown.size} template${shown.size === 1 ? '' : 's'}`;
    empty.hidden = shown.size > 0;
  }
  search.addEventListener('input', () => { state.query = search.value; draw(); });
  types.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { state.type = b.dataset.type; state.category = ''; draw(); } });
  chips.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { state.category = b.dataset.category; draw(); } });
  draw();

  // ---- the chooser ----
  let dialog = null; // { scrim, box, opener, inert, busy }
  function close(refocus = true) {
    if (!dialog) return;
    const { scrim, opener, inert } = dialog;
    dialog = null;
    for (const n of inert) n.inert = false;
    scrim.remove();
    if (refocus && opener.isConnected) opener.focus();
  }
  // Everything beside the dialog, at every level up to the body, cannot be reached while it is open.
  function shutOut(node) {
    const out = [];
    for (let n = node; n && n !== document.body; n = n.parentElement) for (const s of n.parentElement.children) if (s !== n && !s.inert && !/^(SCRIPT|STYLE)$/.test(s.tagName)) { s.inert = true; out.push(s); }
    return out;
  }
  function show(title, ...body) {
    dialog.box.replaceChildren(el('h2', { id: 'tp-dialog-title', textContent: title }), ...body);
    (dialog.box.querySelector('button') ?? dialog.box).focus();
  }
  const cancelButton = (text = 'Cancel', tip = 'Close this and change nothing.') => button(text, tip, { id: 'tp-cancel', className: 'tp-quiet', onclick: () => close() });
  function openChooser(entry, opener) {
    close(false);
    const box = attrs(el('div', { id: 'tp-dialog', className: 'tp-dialog', tabIndex: -1 }), { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tp-dialog-title' });
    const scrim = el('div', { className: 'tp-scrim' }, box);
    root.append(scrim);
    dialog = { scrim, box, opener, inert: shutOut(scrim), busy: false };
    scrim.addEventListener('pointerdown', (e) => { if (e.target === scrim) { e.preventDefault(); close(); } });
    scrim.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (e.key !== 'Tab') return;
      const all = [...box.querySelectorAll('button')], first = all[0], last = all.at(-1);
      if (e.shiftKey && (document.activeElement === first || document.activeElement === box)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    const tools = C.toolsFor(entry);
    const choices = tools.map((t) => {
      const b = button('', ROUTE_TIPS[t.route], { className: 'tp-tool' });
      b.dataset.route = t.route;
      b.append(el('span', { className: 'tp-tool-name' }, el('strong', { textContent: t.label }), ...(t.recommended ? [el('em', { textContent: 'Recommended' })] : [])), el('span', { textContent: t.why }));
      b.addEventListener('click', () => use(entry, t));
      return b;
    });
    show(`Use “${entry.name}”`, el('div', { className: 'tp-pic' }, picture(entry).node), el('p', { textContent: entry.about }),
      el('div', { className: 'tp-tools' }, ...choices), ...(entry.type === 'film' ? [el('p', { id: 'tp-film-only', className: 'tp-note', textContent: C.FILM_ONLY })] : []), el('div', { className: 'tp-actions' }, cancelButton()));
  }
  // One plain question before something is replaced. Resolves true only for the yes button.
  function ask(title, text, yes, yesTip, no) {
    return new Promise((resolve) => {
      const mine = dialog;
      const go = button(yes, yesTip, { id: 'tp-confirm', className: 'tp-primary', onclick: () => resolve(true) });
      show(title, el('p', { id: 'tp-question', textContent: text }), el('div', { className: 'tp-actions' }, cancelButton(no, 'Close this and keep what you have.'), go));
      new MutationObserver((_, watch) => { if (!mine.scrim.isConnected) { watch.disconnect(); resolve(false); } }).observe(root, { childList: true });
    });
  }
  window.addEventListener('hashchange', () => { if (root.hidden) close(false); });
  document.addEventListener('syok:route', (e) => { if (e.detail.route !== 'templates') close(false); });

  // ---- landing ----
  const log = (task, ok, detail) => frame.log({ task, status: ok ? 'Succeeded' : 'Failed', detail, route: 'templates' });
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); frame.say(message); };
  const failed = (task, message) => { close(); tell(false, message); log(task, false, message); };
  // the line on the page the person lands on, so they read there what happened (that page may still be building itself on a first visit)
  function sayThere(route, message, tries = 40) {
    const id = { 'scene-builder': 'status', 'layout-builder': 'lb-status' }[route];
    if (!id) return;
    const line = document.getElementById(id);
    if (line) {
      line.textContent = message; line.dataset.ok = 'true'; line.hidden = false;
      if (id === 'lb-status') setTimeout(() => { if (line.textContent === message) line.hidden = true; }, 8000); // that page's line is a passing note
    }
    else if (tries) setTimeout(() => sayThere(route, message, tries - 1), 100);
  }
  function arrive(route, task, message, detail) {
    close(false);
    tell(true, message);
    log(task, true, detail);
    if (route === 'scene-builder' && document.documentElement.dataset.doorOpen === 'true') document.getElementById('door-skip')?.click();
    frame.navigate(route);
    frame.say(message);
    sayThere(route, message);
  }

  async function use(entry, tool) {
    if (!dialog || dialog.busy) return;
    const mine = dialog;
    mine.busy = true;
    const task = entry.type === 'place' ? 'Template opened' : entry.type === 'film' ? 'Film layout opened' : 'Template added';
    const detail = `${entry.name} in ${tool.label}`;
    try {
      if (entry.type === 'film') await useFilm(entry, task, detail);
      else if (tool.route === 'view-maker') {
        await frame.keep.put(C.VIEW_PREFILL_KEY, C.viewPrefill(entry));
        if (dialog !== mine) return;
        arrive(tool.route, 'Template opened', `Sent “${entry.name}” to View Maker. Your world was not changed.`, detail);
      } else {
        const app = await frame.whenApp();
        if (dialog !== mine) return;
        const world = app.nlStore().getWorld();
        if (entry.type === 'place') {
          let back = 'Undo brings your earlier world back.';
          if (!app.isStartingWorld()) {
            const kept = await keepFirst(entry, world);
            if (!kept) return;
            back = kept.name ? `Your earlier world is saved in Activity as “${kept.name}”. Undo also brings it back while this page stays open.` : 'Undo brings your earlier world back until you close or reload this page.';
          }
          const r = app.restoreWorld(C.worldFor(entry), { reframe: true });
          if (!r.ok) return failed(task, r.message);
          arrive(tool.route, task, `Opened “${entry.name}” in ${tool.label}. ${back}`, detail);
        } else {
          const { ops, ids } = C.castOps(world, entry.cast(), app.viewCentre?.());
          const r = app.addFromTemplate(ops);
          if (!r.ok) return failed(task, r.message);
          app.select('cast', ids[0]);
          arrive(tool.route, task, `Added “${entry.name}” to your world and opened ${tool.label}. Undo takes it back.`, detail);
        }
      }
    } catch (e) {
      failed(task, `That could not be opened: ${e.message}`);
    }
  }

  // Before a world with something to lose is replaced: ask, then save it as a version (Activity can restore it after a reload).
  // Resolves null when nothing may be replaced, { name } when the version was saved, { name: '' } when the person chose to go on without it.
  async function keepFirst(entry, world) {
    const mine = dialog, n = C.itemCount(world), name = `Before template: ${entry.name}`.slice(0, MAX_NAME);
    const captured = world.layers.ground.items.some((i) => i.kind === 'splat') ? ' The captured place file is not kept in a version, so you pick that file again after restoring.' : '';
    const yes = await ask('Replace the world you have open?', `“${world.name}” is open now, with ${n} thing${n === 1 ? '' : 's'} in it. “${entry.name}” takes its place. First your world is saved as a version named “${name}”. Bring it back from Activity, under “Versions of this world”, or press Undo while this page stays open.${captured}`,
      'Save and replace', 'Save your world, then open the template.', 'Keep my world');
    if (!yes || dialog !== mine) return null;
    const request = { name };
    document.dispatchEvent(new CustomEvent('syok:keep-version', { detail: request }));
    const saved = (await request.done) ?? { ok: false, message: 'Versions are not available on this page.' };
    if (dialog !== mine) return null;
    if (saved.ok) return { name };
    const anyway = await ask('Your world could not be saved', `${saved.message} Nothing has been changed. If you replace “${world.name}” now, it is lost when you close or reload this page; until then, Undo can bring it back.`,
      'Replace it anyway', 'Open the template and lose your world on closing.', 'Keep my world');
    return anyway && dialog === mine ? { name: '' } : null;
  }

  async function useFilm(entry, task, detail) {
    const mine = dialog;
    const film = entry.film(), stored = await frame.keep.get(T.FILM_KEY), kept = await frame.keep.get(T.FILM_BEFORE_KEY);
    if (dialog !== mine) return;
    let now = null;
    if (stored) { try { now = T.fromJson(stored); } catch { now = undefined; } }
    // worth keeping: a film with something in it (or one that cannot be read) that is not just an untouched layout from here
    const layouts = new Set(entries.filter((e) => e.type === 'film').map((e) => T.toJson(e.film())));
    const keep = now === undefined || (!!now && now.items.length > 0 && !layouts.has(T.toJson(now)));
    if (keep) {
      const n = now?.items.length;
      const ok = await ask('Replace the film you are making?', `Your film${n ? `, with ${n} thing${n === 1 ? '' : 's'} on it,` : ''} is open now. “${entry.name}” takes its place. Your film is kept: press “Bring back my earlier film” in Film Editor.${kept && kept !== stored ? ' It takes the place of the film kept last time.' : ''}`,
        'Use the layout', 'Keep your film aside and open the layout.', 'Keep my film');
      if (!ok) return;
      await frame.keep.put(T.FILM_BEFORE_KEY, stored); // first, so a browser that will not keep it stops here with nothing lost
    }
    await frame.keep.put(T.FILM_KEY, T.toJson(film));
    const message = keep ? `Opened the “${entry.name}” layout. Your earlier film is kept: press “Bring back my earlier film”.` : `Opened the “${entry.name}” layout in Film Editor.`;
    arrive('film-editor', task, message, detail);
    document.dispatchEvent(new CustomEvent('syok:film-open', { detail: { film, message } }));
  }
}
