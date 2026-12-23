// Bible panel (browser layer): the project Bible kept in the world file: characters (name, short description, look note), locations (name, note, optional link to an
// object or camera) and style notes. Paste screenplay text and press Read screenplay to add the names it finds. Save writes ONE set_bible operation (one Undo step).
// DOM only: no three.js and no network call of its own; the pasted text never leaves the page. All logic is in ./src/bible.mjs. Mounts into <div id="bible-panel">.
import { parseScreenplay, mergeImport, normalizeBible, checkBible, MAX_CHARACTERS, MAX_LOCATIONS, MAX_NAME, MAX_TEXT, MAX_STYLE, MAX_INPUT } from './src/bible.mjs';

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

export function mountBiblePanel({ app, say }) {
  const root = document.getElementById('bible-panel');
  if (!root) return;
  const world = () => app.nlStore().getWorld();
  let draft = structuredClone(app.bible()), dirty = false, counter = 0;
  const status = el('p', { id: 'bible-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  const btn = (id, text) => el('button', { id, type: 'button', textContent: text });
  const chars = el('div', { id: 'bible-characters' }), locs = el('div', { id: 'bible-locations' });
  const style = el('textarea', { id: 'bible-style', rows: 3, cols: 60, maxLength: MAX_STYLE, placeholder: 'Look, tone, colours, lenses, references: free text' }); style.setAttribute('aria-label', 'Style notes');
  const paste = el('textarea', { id: 'bible-paste', rows: 6, cols: 60, maxLength: MAX_INPUT, placeholder: 'Paste screenplay text (plain Fountain style: INT. KITCHEN - DAY, NAMES in capitals, dialogue under them)' }); paste.setAttribute('aria-label', 'Screenplay text');
  const addChar = btn('bible-add-character', 'Add character'), addLoc = btn('bible-add-location', 'Add location');
  const read = btn('bible-read', 'Read screenplay'), save = btn('bible-save', 'Save Bible'), revert = btn('bible-revert', 'Discard changes');
  const scenes = el('ul', { id: 'bible-scenes', className: 'note' });
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Bible: characters, locations, style' }),
    el('p', { className: 'note', textContent: 'Notes for the whole project, saved in the world file with Save Bible (one Undo step). Pasted text is read in this page only and is not sent anywhere.' }),
    el('h3', { textContent: 'Characters' }), chars, addChar, el('h3', { textContent: 'Locations' }), locs, addLoc,
    el('h3', { textContent: 'Style notes' }), style,
    el('h3', { textContent: 'Import from a screenplay' }), paste, el('div', { className: 'bar' }, read), scenes,
    el('div', { className: 'bar' }, save, revert), status));

  const touched = () => { dirty = true; drawState(); };
  const field = (id, label, value, max, set, size = 24) => {
    const i = el('input', { id, type: 'text', size, maxLength: max, value: value ?? '' }); i.setAttribute('aria-label', label);
    i.addEventListener('input', () => { set(i.value); touched(); });
    return el('label', { textContent: `${label} ` }, i);
  };
  const linkChoices = () => {
    const out = [], w = world();
    for (const [layer, l] of Object.entries(w.layers)) for (const it of l.items) { if (out.length >= 300) break; if ((it.label ?? l.label) !== 'map_data' && it.kind !== 'terrain') out.push([it.id, `${it.name || it.id} (${layer})`]); }
    return out;
  };
  function drawRows() {
    const links = linkChoices();
    chars.replaceChildren(...draft.characters.map((c) => {
      const del = btn(`bible-${c.id}-remove`, 'Remove'); del.addEventListener('click', () => { draft.characters = draft.characters.filter((x) => x !== c); dirty = true; drawRows(); drawState(); });
      return el('div', { id: `bible-char-${c.id}`, className: 'bar' },
        field(`bible-${c.id}-name`, 'Name', c.name, MAX_NAME, (v) => { c.name = v; }),
        field(`bible-${c.id}-description`, 'Short description', c.description, MAX_TEXT, (v) => { c.description = v; }, 36),
        field(`bible-${c.id}-look`, 'Look', c.look, MAX_TEXT, (v) => { c.look = v; }, 30), del);
    }));
    locs.replaceChildren(...draft.locations.map((l) => {
      const sel = el('select', { id: `bible-${l.id}-link` }); sel.setAttribute('aria-label', 'Linked object or camera');
      const opts = [['', 'No link'], ...links]; if (l.link && !opts.some(([v]) => v === l.link)) opts.push([l.link, `${l.link} (not in this world)`]);
      for (const [v, t] of opts) sel.append(el('option', { value: v, textContent: t }));
      sel.value = l.link ?? ''; sel.addEventListener('change', () => { if (sel.value) l.link = sel.value; else delete l.link; touched(); });
      const del = btn(`bible-${l.id}-remove`, 'Remove'); del.addEventListener('click', () => { draft.locations = draft.locations.filter((x) => x !== l); dirty = true; drawRows(); drawState(); });
      return el('div', { id: `bible-loc-${l.id}`, className: 'bar' },
        field(`bible-${l.id}-name`, 'Name', l.name, MAX_NAME, (v) => { l.name = v; }),
        field(`bible-${l.id}-note`, 'Note', l.note, MAX_TEXT, (v) => { l.note = v; }, 36), el('label', { textContent: 'Link ' }, sel), del);
    }));
  }
  function drawState() {
    const n = normalizeBible(draft), dropped = draft.characters.length + draft.locations.length - n.characters.length - n.locations.length;
    root.dataset.characters = String(draft.characters.length); root.dataset.locations = String(draft.locations.length); root.dataset.dirty = String(dirty);
    addChar.disabled = draft.characters.length >= MAX_CHARACTERS; addLoc.disabled = draft.locations.length >= MAX_LOCATIONS;
    save.disabled = !dirty || !!checkBible(n); revert.disabled = !dirty;
    if (dropped > 0 && dirty) status.textContent = `${dropped} row${dropped === 1 ? '' : 's'} with an empty or repeated name will be left out when you save.`;
  }
  const load = () => { draft = structuredClone(app.bible()); dirty = false; style.value = draft.style; drawRows(); drawState(); };
  const fresh = (prefix) => { let id; do { id = `${prefix}${++counter}`; } while ([...draft.characters, ...draft.locations].some((x) => x.id === id)); return id; };
  addChar.addEventListener('click', () => { draft.characters.push({ id: fresh('c'), name: '' }); dirty = true; drawRows(); drawState(); });
  addLoc.addEventListener('click', () => { draft.locations.push({ id: fresh('l'), name: '' }); dirty = true; drawRows(); drawState(); });
  style.addEventListener('input', () => { draft.style = style.value; touched(); });
  read.addEventListener('click', () => {
    const p = parseScreenplay(paste.value);
    scenes.replaceChildren(...p.scenes.slice(0, 50).map((s) => el('li', { textContent: `${s.heading || '(before the first heading)'}: ${s.action.length} action line${s.action.length === 1 ? '' : 's'}, ${s.dialogue.length} speaking part${s.dialogue.length === 1 ? '' : 's'}` })));
    if (!p.scenes.length) return tell(false, 'No scenes found. Paste plain screenplay text first.');
    const m = mergeImport({ ...draft, style: style.value }, p); draft = m.bible; dirty = true; style.value = draft.style; drawRows(); drawState();
    tell(true, `Read ${p.scenes.length} scene${p.scenes.length === 1 ? '' : 's'}${p.truncated ? ' (text was cut at the limit)' : ''}: added ${m.addedCharacters} character${m.addedCharacters === 1 ? '' : 's'} and ${m.addedLocations} location${m.addedLocations === 1 ? '' : 's'}, skipped ${m.skipped} already there or over the limit. Not saved yet.`);
  });
  save.addEventListener('click', () => {
    const b = normalizeBible({ ...draft, style: style.value });
    const e = checkBible(b); if (e) return tell(false, e);
    const done = app.setBible({ op: 'set_bible', bible: b });
    if (!done.ok) return tell(false, done.message);
    load(); tell(true, done.message);
  });
  revert.addEventListener('click', () => { load(); tell(true, 'Changes discarded.'); });
  app.subscribe(() => { if (!dirty) { try { load(); } catch (e) { tell(false, e.message); } } else drawRows(); });
  load();
}
