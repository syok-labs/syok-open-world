// Bible panel (browser layer): the project Bible kept in the world file: characters (name, short description, look note), locations (name, note, optional link to an
// object or camera) and style notes. Paste screenplay text and press Read screenplay to add the names it finds. Save writes ONE set_bible operation (one Undo step).
// DOM only: no three.js and no network call of its own; the pasted text never leaves the page. All logic is in ./src/bible.mjs. Mounts into <div id="bible-panel">.
import { readReference, readDocumentReference, readOcrReference, documentKind, addReference, refFileLimit, REF_ACCEPT, OCR_ACCEPT, MAX_REFERENCES, MAX_OCR_PAGES, MAX_OCR_BYTES, OCR_TIMEOUT_MS } from './src/bibleref.mjs';
import { extractDocument, renderPdfPages } from './docread.js';
import { guessMessages, addGuesses } from './src/briefguess.mjs';
import { createBridgeComplete } from './src/nl-bridge.mjs';
import { recognizeText } from './ocr.js';
import { parseScreenplay, mergeImport, normalizeBible, checkBible, MAX_CHARACTERS, MAX_LOCATIONS, MAX_NAME, MAX_TEXT, MAX_STYLE, MAX_INPUT, MAX_BRIEF_WORDS, MAX_BRIEF_LINES, MAX_BRIEF_LINE, MAX_BRIEF_FIRST, BRIEF_BY } from './src/bible.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };

export function mountBiblePanel({ app, say }) {
  const root = document.getElementById('bible-panel');
  if (!root) return;
  const world = () => app.nlStore().getWorld();
  let draft = structuredClone(app.bible()), dirty = false, counter = 0;
  const status = el('p', { id: 'bible-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  const btn = (id, text, tip) => el('button', { id, tip, type: 'button', textContent: text });
  const chars = el('div', { id: 'bible-characters' }), locs = el('div', { id: 'bible-locations' });
  const style = el('textarea', { tip: 'Describe the look and mood the film should have.', id: 'bible-style', rows: 3, cols: 60, maxLength: MAX_STYLE, placeholder: 'Look, tone, colours, lenses, references: free text' }); style.setAttribute('aria-label', 'Style notes');
  const paste = el('textarea', { tip: 'Paste your script here to read it.', id: 'bible-paste', rows: 6, cols: 60, maxLength: MAX_INPUT, placeholder: 'Paste screenplay text (plain Fountain style: INT. KITCHEN - DAY, NAMES in capitals, dialogue under them)' }); paste.setAttribute('aria-label', 'Screenplay text');
  const addChar = btn('bible-add-character', 'Add character', 'Adds a new person to the story notes.'), addLoc = btn('bible-add-location', 'Add location', 'Adds a new place to the story notes.');
  const read = btn('bible-read', 'Read screenplay', 'Finds people and places in the pasted script.'), save = btn('bible-save', 'Save Bible', 'Keeps the story notes in the world file.'), revert = btn('bible-revert', 'Discard changes', 'Throws away what you changed since saving.');
  const scenes = el('ul', { id: 'bible-scenes', className: 'note' });
  const refs = el('div', { id: 'bible-references' });
  const refFile = el('input', { tip: 'Attach a picture or document to refer to.', id: 'bible-ref-file', type: 'file', accept: REF_ACCEPT }); refFile.setAttribute('aria-label', 'Attach a reference file');
  const ocrFile = el('input', { tip: 'Choose a scanned page or photo of text.', id: 'bible-ocr-file', type: 'file', accept: OCR_ACCEPT }); ocrFile.setAttribute('aria-label', 'Choose a scanned PDF or a picture to read');
  const ocrPages = el('input', { tip: 'Type which pages of the document to read.', id: 'bible-ocr-pages', type: 'text', size: 8, maxLength: 12, placeholder: 'e.g. 1-5' });
  const ocrLang = el('select', { tip: 'Choose the language written in the picture.', id: 'bible-ocr-lang' }, el('option', { value: 'eng', textContent: 'English (default)' }), el('option', { value: 'chi_sim', textContent: '简体中文 Simplified Chinese' })); ocrLang.setAttribute('aria-label', 'Language of the text in the picture');
  const ocrRun = btn('bible-ocr-run', 'Read text from picture (OCR)', 'Turns the words in the picture into typed text.'); ocrRun.disabled = true;
  // ---- the brief: what the person wants, at the top of the page ----
  const area = (id, label, max, rows, tip, placeholder) => { const t = el('textarea', { tip, id, rows, cols: 60, maxLength: max, placeholder }); t.setAttribute('aria-label', label); return t; };
  const briefWords = area('bible-brief-words', 'In your words', MAX_BRIEF_WORDS, 3, 'Say what you want made, in your own words.', 'What do you want to make?');
  const briefFirst = area('bible-brief-first', 'First ten seconds', MAX_BRIEF_FIRST, 2, 'Say what the viewer should see first.', 'What the viewer sees first');
  const LISTS = [['keep', 'keep', 'Keep', 'Adds a thing that must stay.'], ['avoid', 'avoid', 'Avoid', 'Adds a thing you do not want.'], ['outOfScope', 'out', 'Out of scope', 'Adds a thing not to try for now.']];
  const boxes = Object.fromEntries(LISTS.map(([key, short]) => [key, el('div', { id: `bible-brief-${short}` })]));
  const adds = Object.fromEntries(LISTS.map(([key, short, label, tip]) => [key, btn(`bible-${short}-add`, `Add to ${label}`, tip)]));
  const briefBox = el('div', { id: 'bible-brief' }, el('h3', { textContent: 'My brief' }),
    el('p', { className: 'note', textContent: 'All of this is optional. The built-in AI will not remove or rename a thing named under Keep; what you do by hand is never stopped.' }),
    el('label', { textContent: 'In your words ' }, briefWords),
    ...LISTS.flatMap(([key, , label]) => [el('h4', { textContent: label }), boxes[key], adds[key]]),
    el('label', { textContent: 'First ten seconds ' }, briefFirst));
  const brief = () => (draft.brief ??= {});
  // the AI proposes lines from "In your words"; each is marked "guessed" and nothing is saved until Save Bible
  const guess = btn('bible-brief-guess', 'Suggest lines from my words', 'Sends your words to Syok AI, which proposes lines.');
  const guessStatus = el('p', { id: 'bible-brief-guess-status', className: 'note', role: 'status' });
  briefWords.parentElement.after(guess, el('p', { className: 'note', textContent: 'Only “In your words” is sent, to your Syok account (paid plan), when you press.' }), guessStatus);
  guess.addEventListener('click', async () => {
    const words = draft.brief?.words ?? '';
    if (!words.trim()) { guessStatus.textContent = 'Type something in “In your words” first.'; briefWords.focus(); return; }
    guess.disabled = true; guessStatus.textContent = 'Asking Syok AI…';
    try {
      const reply = await createBridgeComplete(window.SyokOpenWorldBridge, { maxTokens: 600 })(guessMessages(words));
      const r = addGuesses(draft.brief ?? {}, reply);
      if (!r.ok) guessStatus.textContent = 'The answer could not be read. Nothing was added.';
      else if (!r.added) guessStatus.textContent = 'It had no new line to suggest. Nothing was added.';
      else { draft.brief = r.brief; dirty = true; drawBrief(); drawState(); guessStatus.textContent = `${r.added} line${r.added === 1 ? '' : 's'} added, marked “guessed”. Change or remove any, then press Save Bible.`; }
    } catch (e) { guessStatus.textContent = e.message; } finally { guess.disabled = false; }
  });
  function drawBrief() {
    if (briefWords.value !== (draft.brief?.words ?? '')) briefWords.value = draft.brief?.words ?? '';
    if (briefFirst.value !== (draft.brief?.first ?? '')) briefFirst.value = draft.brief?.first ?? '';
    for (const [key, short, label] of LISTS) {
      const rows = draft.brief?.[key] ?? [];
      boxes[key].replaceChildren(...rows.map((line, i) => {
        const who = el('span', { className: 'note', id: `bible-${short}-${i}-by`, textContent: BRIEF_BY[line.by] ?? BRIEF_BY.you });
        const text = el('input', { tip: `Type one short line for ${label}.`, id: `bible-${short}-${i}`, type: 'text', size: 32, maxLength: MAX_BRIEF_LINE, value: line.text }); text.setAttribute('aria-label', `${label} line ${i + 1}`);
        text.addEventListener('input', () => { line.text = text.value; line.by = 'you'; who.textContent = BRIEF_BY.you; touched(); });
        const del = btn(`bible-${short}-${i}-remove`, 'Remove', 'Takes this line out of your brief.');
        del.addEventListener('click', () => { brief()[key] = rows.filter((x) => x !== line); dirty = true; drawBrief(); drawState(); });
        return el('div', { className: 'bar' }, text, who, del);
      }));
      adds[key].disabled = rows.length >= MAX_BRIEF_LINES;
    }
  }
  for (const [key] of LISTS) adds[key].addEventListener('click', () => { brief()[key] = [...(draft.brief[key] ?? []), { text: '', by: 'you' }]; dirty = true; drawBrief(); drawState(); boxes[key].lastElementChild?.querySelector('input')?.focus(); });
  briefWords.addEventListener('input', () => { brief().words = briefWords.value; touched(); });
  briefFirst.addEventListener('input', () => { brief().first = briefFirst.value; touched(); });
  // the offer under the words box saved "In your words" while this page held unsaved edits: keep it in them too
  document.addEventListener('syok:brief-words', (e) => { if (dirty) { brief().words = e.detail; drawBrief(); } });
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Bible: characters, locations, style' }), briefBox,
    el('p', { className: 'note', textContent: 'Notes for the whole project, saved in the world file with Save Bible (one Undo step). Pasted text is read in this page only and is not sent anywhere.' }),
    el('h3', { textContent: 'Characters' }), chars, addChar, el('h3', { textContent: 'Locations' }), locs, addLoc,
    el('h3', { textContent: 'Style notes' }), style,
    el('h3', { textContent: 'Reference files' }),
    el('p', { className: 'note', textContent: `Attach plain text, Markdown or Fountain notes, a PDF or Word (.docx) file, or a small image (PNG, JPEG, GIF or WebP), as reference notes. From a PDF or Word file only the text is kept (no pictures, no layout; a scanned PDF has no text to read: use the OCR box below). At most ${MAX_REFERENCES} files. They are read in this page only, kept in the world file when you press Save Bible, and never sent anywhere.` }),
    refs, el('div', { className: 'bar' }, refFile),
    el('h3', { textContent: 'Read text from a picture (OCR)' }),
    el('p', { className: 'note', textContent: `For a scanned PDF (pages that are pictures of text) or a PNG, JPEG or WebP picture of a page, in English (the default) or Simplified Chinese. Choose the file and the language, then press the button: only then does this page load the reading engine and its English language file (about 8 MB, from this site, nothing from anywhere else); Simplified Chinese adds one more language file (about 2.5 MB, also from this site) and only when you pick it. The text is read in this page and nothing is uploaded. At most ${MAX_OCR_PAGES} pages and ${Math.round(MAX_OCR_BYTES / 1000000)} MB, and it stops after ${OCR_TIMEOUT_MS / 1000} seconds. OCR can make mistakes: read the text it gives you and correct it before you rely on it. The result is kept as a text reference like any other.` }),
    el('div', { className: 'bar' }, ocrFile, el('label', { textContent: 'PDF pages (blank = all) ' }, ocrPages), el('label', { textContent: 'Language ' }, ocrLang), ocrRun),
    el('h3', { textContent: 'Import from a screenplay' }), paste, el('div', { className: 'bar' }, read), scenes,
    el('div', { className: 'bar' }, save, revert), status));

  const refList = () => draft.references ?? [];
  function drawRefs() {
    refs.replaceChildren(...refList().map((r) => {
      const size = r.kind === 'text' ? `${r.text.length} characters` : `${Math.round(r.data.length * 3 / 4 / 1000)} KB ${r.mime.replace('image/', '').toUpperCase()}`;
      const del = btn(`bible-${r.id}-remove`, 'Remove', `Takes the file ${r.name} out of the notes.`); del.setAttribute('aria-label', `Remove reference ${r.name}`);
      del.addEventListener('click', () => { draft.references = refList().filter((x) => x !== r); if (!draft.references.length) delete draft.references; dirty = true; drawRefs(); drawState(); tell(true, `Removed ${r.name}. Not saved yet.`); });
      const body = r.kind === 'text'
        ? el('details', {}, el('summary', { tip: 'Opens the words read from this file.', textContent: 'Show text' }), el('pre', { className: 'note', textContent: r.text.slice(0, 2000) + (r.text.length > 2000 ? '\n(first 2000 characters shown)' : '') }))
        : el('img', { src: `data:${r.mime};base64,${r.data}`, alt: r.name, className: 'refthumb' });
      const script = r.kind === 'text' ? btn(`bible-${r.id}-screenplay`, 'Use this reference as screenplay', `Reads ${r.name.length > 30 ? 'this file' : r.name} for people and places, like a pasted script.`) : null;
      script?.addEventListener('click', () => { paste.value = r.text.slice(0, MAX_INPUT); read.click(); scenes.scrollIntoView({ block: 'nearest' }); });
      return el('div', { id: `bible-ref-${r.id}`, className: 'bar' }, el('strong', { textContent: r.name }), el('span', { className: 'note', textContent: `${r.kind}, ${size}` }), body, ...(script ? [script] : []), del);
    }));
  }
  async function attach(f) {
    const limit = refFileLimit(f.name);
    if (f.size > limit) return tell(false, `${f.name} is too big to attach (over ${Math.round(limit / 1000)} KB).`);
    let bytes; try { bytes = new Uint8Array(await f.arrayBuffer()); } catch { return tell(false, `Could not read ${f.name}.`); }
    const input = { name: f.name, type: f.type, bytes };
    let read;
    if (documentKind(input)) {
      refFile.disabled = true; tell(true, `Reading the text of ${f.name} in this page...`);
      try { read = await readDocumentReference(input, extractDocument); } finally { refFile.disabled = false; }
    } else read = readReference(input);
    const r = addReference(refList(), read);
    if (!r.ok) return tell(false, r.message);
    draft.references = r.references; dirty = true; drawRefs(); drawState(); tell(true, r.message);
    return true;
  }
  refFile.addEventListener('change', () => { const f = refFile.files && refFile.files[0]; refFile.value = ''; if (f) attach(f); });
  // a document attached in the words box: kept as a reference and, when nothing else here is unsaved, saved at once (one Undo step)
  document.addEventListener('syok:bible-attach', async (e) => {
    const d = e.detail;
    d.taken = true;
    const clean = !dirty;
    addChar.focus();   // focusing opens the panel that holds the Bible (shell.js)
    if (!await attach(d.file)) return d.done(status.textContent);
    refs.lastElementChild?.scrollIntoView({ block: 'nearest' });
    const where = `${d.file.name} went to the Story bible, under Reference files.`;
    if (!clean) return d.done(`${where} Press Save Bible there to keep it with your other changes.`);
    commit();
    d.done(dirty ? status.textContent : `${where} It is saved; Undo takes it back.`);
  });
  ocrFile.addEventListener('change', () => {
    const f = ocrFile.files && ocrFile.files[0];
    if (f && f.size > MAX_OCR_BYTES) { ocrFile.value = ''; ocrRun.disabled = true; return tell(false, `${f.name} is too big for text recognition (over ${Math.round(MAX_OCR_BYTES / 1000000)} MB).`); }
    ocrRun.disabled = !f;   // choosing a file loads nothing: the engine starts only when the button is pressed
  });
  ocrRun.addEventListener('click', async () => {
    const f = ocrFile.files && ocrFile.files[0];
    if (!f) return tell(false, 'Choose a scanned PDF or a picture first.');
    let bytes; try { bytes = new Uint8Array(await f.arrayBuffer()); } catch { return tell(false, `Could not read ${f.name}.`); }
    ocrRun.disabled = true; ocrFile.disabled = true; ocrLang.disabled = true; refFile.disabled = true; root.dataset.ocr = 'running';
    let read;
    try {
      tell(true, `Reading the text of ${f.name} in this page. This can take a while...`);
      read = await readOcrReference({ name: f.name, type: f.type, bytes, pages: ocrPages.value, lang: ocrLang.value },
        (kind, data, opts) => recognizeText(kind, data, opts, { renderPages: renderPdfPages, onProgress: (m) => { status.textContent = m; } }));
    } finally { ocrFile.disabled = false; ocrLang.disabled = false; refFile.disabled = false; ocrFile.value = ''; ocrRun.disabled = true; root.dataset.ocr = 'idle'; }
    const r = addReference(refList(), read);
    if (!r.ok) return tell(false, r.message);
    draft.references = r.references; dirty = true; drawRefs(); drawState();
    tell(true, `${r.message} OCR can make mistakes: check the text (press Show text) before you rely on it.`);
  });
  const touched = () => { dirty = true; drawState(); };
  const field = (id, label, value, max, set, size = 24) => {
    const i = el('input', { tip: `Type the ${label.toLowerCase()} for this entry.`, id, type: 'text', size, maxLength: max, value: value ?? '' }); i.setAttribute('aria-label', label);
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
      const del = btn(`bible-${c.id}-remove`, 'Remove', 'Takes this person out of the story notes.'); del.addEventListener('click', () => { draft.characters = draft.characters.filter((x) => x !== c); dirty = true; drawRows(); drawState(); });
      return el('div', { id: `bible-char-${c.id}`, className: 'bar' },
        field(`bible-${c.id}-name`, 'Name', c.name, MAX_NAME, (v) => { c.name = v; }),
        field(`bible-${c.id}-description`, 'Short description', c.description, MAX_TEXT, (v) => { c.description = v; }, 36),
        field(`bible-${c.id}-look`, 'Look', c.look, MAX_TEXT, (v) => { c.look = v; }, 30), del);
    }));
    locs.replaceChildren(...draft.locations.map((l) => {
      const sel = el('select', { tip: 'Choose the object or camera this place means.', id: `bible-${l.id}-link` }); sel.setAttribute('aria-label', 'Linked object or camera');
      const opts = [['', 'No link'], ...links]; if (l.link && !opts.some(([v]) => v === l.link)) opts.push([l.link, `${l.link} (not in this world)`]);
      for (const [v, t] of opts) sel.append(el('option', { value: v, textContent: t }));
      sel.value = l.link ?? ''; sel.addEventListener('change', () => { if (sel.value) l.link = sel.value; else delete l.link; touched(); });
      const del = btn(`bible-${l.id}-remove`, 'Remove', 'Takes this place out of the story notes.'); del.addEventListener('click', () => { draft.locations = draft.locations.filter((x) => x !== l); dirty = true; drawRows(); drawState(); });
      return el('div', { id: `bible-loc-${l.id}`, className: 'bar' },
        field(`bible-${l.id}-name`, 'Name', l.name, MAX_NAME, (v) => { l.name = v; }),
        field(`bible-${l.id}-note`, 'Note', l.note, MAX_TEXT, (v) => { l.note = v; }, 36), el('label', { textContent: 'Link ' }, sel), del);
    }));
  }
  function drawState() {
    const n = normalizeBible(draft), dropped = draft.characters.length + draft.locations.length - n.characters.length - n.locations.length;
    root.dataset.characters = String(draft.characters.length); root.dataset.locations = String(draft.locations.length); root.dataset.references = String(refList().length); root.dataset.dirty = String(dirty);
    addChar.disabled = draft.characters.length >= MAX_CHARACTERS; addLoc.disabled = draft.locations.length >= MAX_LOCATIONS;
    save.disabled = !dirty || !!checkBible(n); revert.disabled = !dirty;
    if (dropped > 0 && dirty) status.textContent = `${dropped} row${dropped === 1 ? '' : 's'} with an empty or repeated name will be left out when you save.`;
  }
  const load = () => { draft = structuredClone(app.bible()); dirty = false; style.value = draft.style; drawBrief(); drawRows(); drawRefs(); drawState(); };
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
  function commit() {
    const b = normalizeBible({ ...draft, style: style.value });
    const e = checkBible(b); if (e) return tell(false, e);
    const done = app.setBible({ op: 'set_bible', bible: b });
    if (!done.ok) return tell(false, done.message);
    load(); tell(true, done.message);
  }
  save.addEventListener('click', commit);
  revert.addEventListener('click', () => { load(); tell(true, 'Changes discarded.'); });
  app.subscribe(() => { if (!dirty) { try { load(); } catch (e) { tell(false, e.message); } } else drawRows(); });
  load();
}
