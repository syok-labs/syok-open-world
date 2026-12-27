// Scene Builder package P1: people you can tell apart, with written actions. One card per cast member: colour, name, role, a small timeline,
// the actions written for them (add, edit, delete, drag or arrow keys to move in time) and, for people, what they say.
// DOM only. All rules are in ./src/actions.mjs. Every change goes through one operation, so it is one Undo step.
// Spoken lines are the Sound panel's own items (set_sound): both panels show the same data. Mounts into #actions-panel.
import { actionRows, spokenLines, addActionOp, changeActionOp, removeActionOp, movedTimes, addLineOp, changeLineOp, removeLineOp, MAX_ACTION_TEXT } from './src/actions.mjs';
import { castLooks } from './src/look.mjs';
import { openSheetBox } from './charsheet-panel.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const named = (node, label) => { node.setAttribute('aria-label', label); return node; };
const field = (text, input) => el('label', {}, el('span', { textContent: text }), input);
const r1 = (v) => Math.round(v * 10) / 10;

// Keeps a list of nodes in step with a list of items without rebuilding them, so typing, focus and clicks are never lost.
function keyed(box, map, items, make, update) {
  const keep = new Set(items.map((i) => i.id));
  for (const [id, row] of map) if (!keep.has(id)) { row.node.remove(); map.delete(id); }
  items.forEach((item, at) => {
    let row = map.get(item.id);
    if (!row) { row = make(item); map.set(item.id, row); }
    if (box.children[at] !== row.node) {
      const focused = row.node.contains(document.activeElement) ? document.activeElement : null;
      box.insertBefore(row.node, box.children[at] ?? null);
      focused?.focus();
    }
    update(row, item);
  });
}
// Writes the world's value into a box only when the world changed it, so words being typed are not thrown away.
const put = (input, value, force = false) => { const v = String(value ?? ''); if (force || input.dataset.v !== v) { input.value = v; input.dataset.v = v; } };

// mountActionsPanel({ app, say }): mounts into #actions-panel.
export function mountActionsPanel({ app, say }) {
  const root = document.getElementById('actions-panel');
  if (!root) return;
  const world = () => app.nlStore().getWorld();
  const status = el('p', { id: 'actions-status', className: 'note', role: 'status' });
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  const run = (makeOp, message) => {
    try {
      const op = makeOp(world());
      const apply = { set_sound: (o) => app.setSound(o), set_actions: (o) => app.setActions(o) }[op.op];
      if (apply) { const r = apply(op); if (!r.ok) throw new Error(r.message); }
      else app.nlStore().apply([op]);
      tell(true, message); return true;
    } catch (e) { tell(false, e.message.replace(/^(Could not do that: )?(operation \d+: )?/, '')); render(true); return false; }
  };
  const list = el('div', { id: 'actions-cast' });
  const empty = el('p', { className: 'note', textContent: 'Add a person above. Each person gets a card here: a name, a role and what they do.' });
  const thing = el('button', { tip: 'Makes a picture sheet for an object in your story.', id: 'sheet-thing', type: 'button', textContent: 'Reference sheet for a thing' });
  thing.addEventListener('click', () => openSheetBox({ app, say }));
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'People: who they are and what they do' }),
    el('p', { className: 'note', textContent: 'Times are seconds from the start of the clip. Names, roles, actions and spoken lines go into the words of each shot that sees the person (Film step).' }),
    empty, list, el('div', { className: 'bar', id: 'sheet-block' }, thing), status));

  const cards = new Map();
  const castItems = () => world().layers.cast.items;
  const duration = () => world().layers.shoot.duration ?? 10;

  function makeCard(m) {
    const id = m.id, person = m.kind === 'person';
    const colour = named(el('input', { tip: 'Pick the colour of this person\'s top.', id: `act-colour-${id}`, type: 'color', className: 'act-colour' }), 'Top colour');
    const name = el('input', { tip: 'Type what this person is called.', id: `act-name-${id}`, type: 'text', maxLength: 60, placeholder: 'Name', autocomplete: 'off' });
    const role = el('input', { tip: 'Type what this person does for a living.', id: `act-role-${id}`, type: 'text', maxLength: 60, placeholder: 'For example fisherman', autocomplete: 'off' });
    const lane = el('div', { className: 'act-lane', id: `act-lane-${id}` });
    const scale = el('p', { className: 'act-scale' });
    const rows = el('div', { className: 'act-rows' }), lines = el('div', { className: 'act-rows' });
    const num = (nid, label) => named(el('input', { tip: `Sets ${label.toLowerCase()}.`, id: nid, type: 'number', min: 0, max: 600, step: 0.1, className: 'act-num' }), label);
    const newText = named(el('input', { tip: 'Describe something this person should do.', id: `act-new-${id}`, type: 'text', maxLength: MAX_ACTION_TEXT, placeholder: 'What they do, for example: Walks to the market stall and waves', autocomplete: 'off' }), 'New action');
    const newStart = num(`act-new-start-${id}`, 'New action starts at (seconds)'), newEnd = num(`act-new-end-${id}`, 'New action ends at (seconds)');
    const add = el('button', { tip: 'Adds the typed action to this person.', id: `act-add-${id}`, type: 'button', textContent: 'Add action' });
    const newLine = named(el('input', { tip: 'Type words for this person to say.', id: `act-line-new-${id}`, type: 'text', maxLength: 300, placeholder: 'What they say', autocomplete: 'off' }), 'New spoken line');
    const newAt = num(`act-line-new-at-${id}`, 'New line starts at (seconds)');
    const addLine = el('button', { tip: 'Adds the typed words to this person.', id: `act-line-add-${id}`, type: 'button', textContent: 'Add line' });
    const sheet = el('button', { tip: 'Makes pictures of this one from several sides.', id: `act-sheet-${id}`, type: 'button', textContent: 'Reference sheet' });
    sheet.addEventListener('click', () => openSheetBox({ app, say, id }));
    const node = el('section', { className: 'act-card', id: `act-card-${id}` },
      el('div', { className: 'act-who' }, ...(person ? [colour] : []), field('Name', name), field('Role', role)),
      ...(m.kind === 'crowd' ? [] : [el('div', { className: 'bar' }, sheet)]),
      lane, scale, rows,
      el('div', { className: 'act-add' }, newText, field('From', newStart), field('To', newEnd), add),
      ...(person ? [lines, el('div', { className: 'act-add' }, newLine, field('At', newAt), addLine)] : []));
    node.dataset.cast = id;
    const card = { node, colour, name, role, lane, scale, rows, lines, newStart, newEnd, newAt, rowMap: new Map(), lineMap: new Map(), barMap: new Map(), markMap: new Map() };

    const current = () => castItems().find((x) => x.id === id);
    name.addEventListener('change', () => { const v = name.value.trim(); if (!v) { put(name, current().name ?? id, true); return tell(false, 'A name cannot be empty.'); } run(() => ({ op: 'set_cast', id, name: v }), `Renamed to ${v}. Undo takes it back.`); });
    role.addEventListener('change', () => run(() => ({ op: 'set_cast', id, role: role.value.trim() }), 'Role saved. Undo takes it back.'));
    colour.addEventListener('change', () => { const r = app.setLook(id, 'top', colour.value); tell(r.ok, r.message); });
    for (const b of [newStart, newEnd, newAt]) b.addEventListener('input', () => { b.dataset.mine = '1'; });
    const doAdd = () => {
      const text = newText.value.trim();
      if (!text) { newText.focus(); return tell(false, 'Write what they do first.'); }
      delete newStart.dataset.mine; delete newEnd.dataset.mine;
      const start = Number(newStart.value), end = Number(newEnd.value);
      newText.value = '';
      if (!run((w) => addActionOp(w, id, { start, end, text }), 'Action added. Undo takes it back.')) newText.value = text;
    };
    const doLine = () => {
      const text = newLine.value.trim();
      if (!text) { newLine.focus(); return tell(false, 'Write what they say first.'); }
      const t = Number(newAt.value); newLine.value = ''; delete newAt.dataset.mine;
      if (!run((w) => addLineOp(w, id, { t, text }), 'Line added. The Sound panel shows it too.')) newLine.value = text;
    };
    add.addEventListener('click', doAdd); addLine.addEventListener('click', doLine);
    for (const [box, fn] of [[newText, doAdd], [newLine, doLine]]) box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); fn(); } });
    return card;
  }

  const nudge = (id, ds, de) => {
    const a = actionRows(world()).find((x) => x.id === id);
    if (!a) return;
    const patch = de ? { end: r1(Math.min(600, Math.max(a.start + 0.1, a.end + de))) } : movedTimes(a, r1(a.start + ds));
    if (patch.start === a.start && (patch.end ?? a.end) === a.end) return;
    run((w) => changeActionOp(w, id, patch), `Action now ${patch.start ?? a.start} to ${patch.end} s.`);
  };
  const removeAction = (card, id) => {
    const had = card.node.contains(document.activeElement);
    if (run((w) => removeActionOp(w, id), 'Action deleted. Undo brings it back.') && had) card.node.querySelector('.act-add input').focus();
  };

  // The bar of one action on the timeline: drag it, or focus it and use the arrow keys (Shift = 1 second, Alt = change the end), Delete removes it.
  function makeBar(card, a) {
    const node = el('button', { tip: 'Drag to move this action along the time line.', id: `act-bar-${a.id}`, type: 'button', className: 'act-bar' });
    let drag = null;
    node.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const item = actionRows(world()).find((x) => x.id === a.id);
      drag = { x: e.clientX, width: card.lane.getBoundingClientRect().width, span: Number(card.lane.dataset.span), item, start: item.start };
      node.setPointerCapture(e.pointerId); node.focus();
    });
    node.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const { start } = movedTimes(drag.item, r1(drag.item.start + ((e.clientX - drag.x) / drag.width) * drag.span), drag.span);
      drag.start = start; node.style.left = `${(start / drag.span) * 100}%`;
    });
    const stop = (apply) => {
      if (!drag) return;
      const { item, start, span } = drag; drag = null;
      node.style.left = `${(item.start / span) * 100}%`;
      if (apply && start !== item.start) { const p = movedTimes(item, start, span); run((w) => changeActionOp(w, item.id, p), `Action moved to ${p.start} to ${p.end} s. Undo takes it back.`); }
    };
    node.addEventListener('pointerup', () => stop(true));
    node.addEventListener('pointercancel', () => stop(false));
    node.addEventListener('keydown', (e) => {
      const dir = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      if (dir && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopPropagation(); const by = dir * (e.shiftKey ? 1 : 0.1); nudge(a.id, e.altKey ? 0 : by, e.altKey ? by : 0); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); removeAction(card, a.id); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); }
    });
    return { node };
  }
  function makeRow(card, a) {
    const text = named(el('textarea', { tip: 'Change what the person does in this action.', id: `act-text-${a.id}`, rows: 3, maxLength: MAX_ACTION_TEXT }), 'Action');
    const start = named(el('input', { tip: 'Set when this action begins, in seconds.', id: `act-start-${a.id}`, type: 'number', min: 0, max: 600, step: 0.1, className: 'act-num' }), 'Action starts at (seconds)');
    const end = named(el('input', { tip: 'Set when this action finishes, in seconds.', id: `act-end-${a.id}`, type: 'number', min: 0, max: 600, step: 0.1, className: 'act-num' }), 'Action ends at (seconds)');
    const del = el('button', { tip: 'Removes this action from the person.', id: `act-del-${a.id}`, type: 'button', textContent: 'Delete' });
    text.addEventListener('change', () => run((w) => changeActionOp(w, a.id, { text: text.value }), 'Action saved. Undo takes it back.'));
    text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); text.blur(); } });
    for (const [box, k] of [[start, 'start'], [end, 'end']]) box.addEventListener('change', () => run((w) => changeActionOp(w, a.id, { [k]: box.value === '' ? NaN : Number(box.value) }), 'Time changed. Undo takes it back.'));
    del.addEventListener('click', () => removeAction(card, a.id));
    return { node: el('div', { className: 'act-row' }, text, el('div', { className: 'act-times' }, field('From', start), field('To', end), del)), text, start, end };
  }
  function makeLine(a) {
    const text = named(el('input', { tip: 'Change the words the person says.', id: `act-line-${a.id}`, type: 'text', maxLength: 300 }), 'Spoken line');
    const at = named(el('input', { tip: 'Set when these words are said, in seconds.', id: `act-line-at-${a.id}`, type: 'number', min: 0, max: 600, step: 0.1, className: 'act-num' }), 'Line starts at (seconds)');
    const del = el('button', { tip: 'Removes these words from the person.', id: `act-line-del-${a.id}`, type: 'button', textContent: 'Delete' });
    text.addEventListener('change', () => run((w) => changeLineOp(w, a.id, { text: text.value.trim() }), 'Line saved. The Sound panel shows it too.'));
    at.addEventListener('change', () => run((w) => changeLineOp(w, a.id, { t: at.value === '' ? NaN : Number(at.value) }), 'Time changed. Undo takes it back.'));
    del.addEventListener('click', () => run((w) => removeLineOp(w, a.id), 'Line deleted. Undo brings it back.'));
    return { node: el('div', { className: 'act-line' }, el('span', { className: 'act-says', textContent: 'Says' }), text, el('div', { className: 'act-times' }, field('At', at), del)), text, at };
  }

  function render(force = false) {
    const w = world(), cast = w.layers.cast.items, looks = castLooks(cast), acts = actionRows(w), lines = spokenLines(w);
    empty.hidden = cast.length > 0;
    keyed(list, cards, cast, makeCard, (card, m) => {
      const mine = acts.filter((a) => a.cast === m.id), said = lines.filter((a) => a.cast === m.id);
      const label = m.name ?? m.id;
      card.node.setAttribute('aria-label', label);
      put(card.name, label, force); put(card.role, m.role ?? '', force);
      const look = looks.get(m.id);
      if (look) put(card.colour, look.top, force);
      card.node.style.setProperty('--who', look?.top ?? '#73726c');
      const span = Math.max(duration(), ...mine.map((a) => a.end), ...said.map((a) => a.t + 1));
      card.lane.dataset.span = String(span);
      card.scale.textContent = `0 s to ${r1(span)} s`;
      keyed(card.lane, card.barMap, mine, (a) => makeBar(card, a), (bar, a) => {
        Object.assign(bar.node.style, { left: `${(a.start / span) * 100}%`, width: `${((a.end - a.start) / span) * 100}%`, top: `${4 + mine.indexOf(a) * 18}px` });
        bar.node.textContent = a.text;
        bar.node.title = `${a.text} (${a.start} to ${a.end} s). Drag, or use the arrow keys.`;
        bar.node.setAttribute('aria-label', `${label}: ${a.text}, ${a.start} to ${a.end} seconds. Arrow keys move it, Alt and arrow keys change the end, Delete removes it.`);
      });
      card.lane.style.height = `${8 + Math.max(1, mine.length) * 18 + (said.length ? 8 : 0)}px`;
      card.lane.querySelectorAll('.act-mark').forEach((n) => n.remove());
      for (const a of said) { const mark = el('span', { className: 'act-mark', title: `Says "${a.text}" at ${a.t} s` }); mark.style.left = `${(a.t / span) * 100}%`; card.lane.append(mark); }
      keyed(card.rows, card.rowMap, mine, (a) => makeRow(card, a), (row, a) => { put(row.text, a.text, force); put(row.start, a.start, force); put(row.end, a.end, force); });
      if (m.kind === 'person') keyed(card.lines, card.lineMap, said, makeLine, (row, a) => { put(row.text, a.text, force); put(row.at, a.t, force); });
      // where the next action or line would start: after the ones already there
      const next = r1(Math.min(599, Math.max(0, ...mine.map((a) => a.end))));
      const from = next < duration() ? next : 0;
      if (!card.newStart.dataset.mine) card.newStart.value = String(from);
      if (!card.newEnd.dataset.mine) card.newEnd.value = String(r1(Math.min(from + 3, Math.max(duration(), from + 0.1))));
      if (!card.newAt.dataset.mine) card.newAt.value = card.newAt.value || '0';
    });
    root.dataset.people = String(cast.length); root.dataset.actions = String(acts.length); root.dataset.lines = String(lines.length);
  }
  app.subscribe(() => render());
  render();
  root.dataset.mounted = 'true';
}
