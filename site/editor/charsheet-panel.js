// Reference sheets (browser layer): one box, opened from a cast card or for a prop, that writes the sheet's words, gets the picture made and keeps
// it with the character. The engines, the body sent and the estimate are Picture Maker's own (./src/picturemaker.mjs): the free maker is sent at
// once, anything that can spend shows the estimate and waits for the tick and Send. One call per press, never retried. Rules: ./src/charsheet.mjs.
// A cast member's sheet is saved in the world (one Undo step); a prop's sheet is kept in this browser. Pictures are kept in the Library.
import { spend, spendNote } from './spend-gate.js';
import * as S from './src/charsheet.mjs';
import * as P from './src/picturemaker.mjs';
import { castLooks } from './src/look.mjs';
import { loadLibrary, saveLibrary } from './src/library.mjs';
import { keepClip } from './clip-keeper.js';
import { getClipFile } from './clipstore.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const attrs = (n, a) => { for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); return n; };
const btn = (id, text, tip, props = {}) => el('button', { id, tip, type: 'button', textContent: text, ...props });
const VIEW_NAMES = { front: 'Front', 'front-three-quarter': 'Front, turned a little', side: 'Side', 'back-three-quarter': 'Back, turned a little', back: 'Back', top: 'From above', 'face-closeup': 'Face close up' };
const NEW = 'new';

const libraryStore = (app) => ({ get: (name) => app.keepGet(name), put: async (name, text) => { if (!(await app.keepPut(name, text))) throw new Error('This browser did not save the list.'); } });
const seedOf = (text) => { let a = 2166136261; for (const ch of text) a = Math.imul(a ^ ch.codePointAt(0), 16777619) >>> 0; return a; };
const label = (m) => m.name || m.id;

// Every sheet that has a picture: the cast of the open world first, then the things kept in this browser. Used by the Film panel too.
export async function sheetsWithPictures(app) {
  const cast = app.nlStore().getWorld().layers.cast.items.filter((m) => m.sheet?.pictures.length).map((m) => ({ key: `cast:${m.id}`, name: label(m), picture: S.usedPicture(m.sheet) }));
  const props = S.parseProps(await app.keepGet(S.PROPS_KEY)).filter((p) => p.pictures.length).map((p) => ({ key: p.id, name: p.name, picture: S.usedPicture(p) }));
  return [...cast, ...props];
}

let box = null;   // one box for the page, made on first use
export function openSheetBox({ app, say, id = null }) {
  box ||= createBox({ app, say });
  box.open(id);
}

function createBox({ app, say }) {
  const bridge = () => window.SyokOpenWorldBridge || null;
  const signedIn = () => { const b = bridge(); return !!b && typeof b.signedIn === 'function' && b.signedIn(); };
  const world = () => app.nlStore().getWorld();
  const members = () => world().layers.cast.items.filter((m) => S.sheetKindOf(m));
  let props = [], subject = NEW, draft = null, staged = null, busy = false, free = 'checking', urls = [];

  const status = attrs(el('p', { id: 'sheet-status', className: 'note' }), { role: 'status', 'aria-live': 'polite' });
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };

  const who = el('select', { id: 'sheet-who', tip: 'Choose whose reference sheet you are making.' });
  const name = el('input', { id: 'sheet-name', tip: 'Type what this thing is called.', type: 'text', maxLength: S.MAX_NAME, placeholder: 'For example brass lantern', autocomplete: 'off' });
  const nameRow = el('label', { textContent: 'Name of the thing ' }, name);
  const look = el('textarea', { id: 'sheet-look', tip: 'Describe how it looks: colours, clothes, shape.', rows: 3, maxLength: S.MAX_TEXT });
  const ticks = S.VIEWS.map((v) => el('input', { id: `sheet-view-${v}`, type: 'checkbox', tip: `Includes this view on the sheet: ${VIEW_NAMES[v].toLowerCase()}.`, value: v }));
  const views = attrs(el('div', { className: 'sheet-views' }, ...ticks.map((t, i) => el('label', {}, t, ` ${VIEW_NAMES[S.VIEWS[i]]}`))), { role: 'group', 'aria-label': 'Views on the sheet' });
  const words = el('pre', { id: 'sheet-words', className: 'sheet-words' });
  const wordsBox = el('details', {}, el('summary', { textContent: 'See the words that are sent', tip: 'Shows the exact words the picture maker gets.' }), words);
  const engine = el('select', { id: 'sheet-engine', tip: 'Choose who makes the picture and who pays.' }, ...Object.entries(P.ENGINES).map(([k, e]) => el('option', { value: k, textContent: e.label })));
  const engineNote = el('p', { id: 'sheet-engine-note', className: 'note' });
  const make = btn('sheet-make', 'Make the sheet', 'Gets one picture showing it from each view.', { className: 'primary' }); make.setAttribute('aria-describedby', 'sheet-why');   // why it is off is written beside it
  const signIn = el('a', { id: 'sheet-signin', textContent: 'Sign in', tip: 'Sign in so pictures can be made.', hidden: true });
  const why = el('p', { id: 'sheet-why', className: 'note' });
  const estimate = el('p', { id: 'sheet-estimate', className: 'note' });
  const tick = el('input', { id: 'sheet-tick', type: 'checkbox', tip: 'Tick to agree to the price shown.' });
  const tickText = el('span');
  const send = btn('sheet-send', 'Send', 'Makes the picture and uses your credit.', { className: 'primary' });
  const cancel = btn('sheet-cancel', 'Cancel', 'Closes the price without spending anything.');
  const confirm = attrs(el('div', { id: 'sheet-confirm', hidden: true }, estimate, el('label', {}, tick, tickText), el('div', { className: 'bar' }, send, cancel)), { role: 'group', 'aria-label': 'Cost estimate' });
  const file = attrs(el('input', { id: 'sheet-file', type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true, tip: 'Choose a picture of your own for this sheet.' }), { 'aria-label': 'Your own picture' });
  const own = btn('sheet-own', 'Add my own picture', 'Keeps a picture from your computer on this sheet.');
  const grid = attrs(el('ul', { id: 'sheet-pictures', className: 'sheet-pictures' }), { 'aria-label': 'Pictures on this sheet' });
  const close = btn('sheet-close', 'Close', 'Goes back to your world.');
  const dialog = el('dialog', { id: 'sheet-dialog', className: 'toolbook-dialog sheet-dialog' },
    el('h2', { id: 'sheet-title', textContent: 'Reference sheet' }),
    el('p', { className: 'note', textContent: 'One picture that shows a character or thing from several sides, so later pictures and videos can keep it looking the same.' }),
    el('label', { textContent: 'Who or what ' }, who), nameRow,
    el('label', { textContent: 'How it looks' }, look), views, wordsBox,
    el('label', { textContent: 'Engine ' }, engine), engineNote,
    el('div', { className: 'bar' }, make, own, file, signIn), why, confirm, status, grid,
    el('div', { className: 'bar' }, close));
  dialog.setAttribute('aria-labelledby', 'sheet-title');
  document.body.append(dialog);

  // ---- the chosen subject ----
  const member = () => (subject.startsWith('cast:') ? members().find((m) => m.id === subject.slice(5)) ?? null : null);
  const prop = () => props.find((p) => p.id === subject) ?? null;
  const fresh = (text) => ({ look: text, views: [...S.DEFAULT_VIEWS], seed: seedOf(subject), pictures: [] });
  function kept() {
    const m = member(); if (m) return m.sheet ?? fresh(S.startingLook(m, castLooks(world().layers.cast.items).get(m.id)));
    const p = prop(); if (p) return { look: p.look, views: p.views, seed: p.seed, pictures: p.pictures, ...(p.use ? { use: p.use } : {}) };
    return fresh('');
  }
  const subjectName = () => (member() ? label(member()) : prop()?.name ?? name.value.trim());
  function record() {
    const m = member();
    return { id: m?.id ?? (prop()?.id || 'new'), name: subjectName().slice(0, S.MAX_NAME), role: (m ? m.role || (S.sheetKindOf(m) === 'prop' ? 'vehicle' : m.kind === 'person' ? 'character' : m.kind.replace(/_/g, ' ')) : 'prop').replace(/[\r\n]+/g, ' '),
      kind: m ? S.sheetKindOf(m) : 'prop', look: draft.look, views: draft.views, seed: draft.seed, source: 'generated', castIds: m ? [m.id] : [] };
  }
  // Saves `next` for the subject `at` (which may no longer be the one on screen: a picture can arrive after the person looked elsewhere).
  // One save after another: two that overlap would each read the old list, and a new thing would be made twice.
  const inTurn = (work) => { let last = Promise.resolve(); return (...args) => { const mine = last.then(() => work(...args)); last = mine.catch(() => {}); return mine; }; };
  const save = inTurn(saveNow);
  async function saveNow(at, next, propName) {
    if (at.startsWith('cast:')) {
      const id = at.slice(5);
      if (!members().some((m) => m.id === id)) throw new Error('That character is no longer in this world. The picture is in your Library.');
      const r = app.setSheet(id, next); if (!r.ok) throw new Error(r.message);
      return at;
    }
    const rows = S.parseProps(await app.keepGet(S.PROPS_KEY));
    let row = rows.find((p) => p.id === at);
    if (!row) { if (rows.length >= S.MAX_PROPS) throw new Error(`This browser keeps ${S.MAX_PROPS} thing sheets at most.`); row = { id: S.nextPropId(rows), name: propName }; rows.push(row); }
    for (const k of Object.keys(row)) if (k !== 'id' && k !== 'name') delete row[k];
    Object.assign(row, next, propName ? { name: propName } : {});
    if (!(await app.keepPut(S.PROPS_KEY, JSON.stringify(rows)))) throw new Error('This browser did not save the sheet.');
    props = rows;
    return row.id;
  }

  // ---- drawing ----
  function fillWho() {
    who.replaceChildren(...members().map((m) => el('option', { value: `cast:${m.id}`, textContent: label(m) })), ...props.map((p) => el('option', { value: p.id, textContent: `${p.name} (a thing)` })), el('option', { value: NEW, textContent: 'A new thing…' }));
    who.value = subject;
    if (who.value !== subject) { subject = NEW; who.value = NEW; }
  }
  function load() {
    draft = kept(); look.value = draft.look; name.value = prop()?.name ?? '';
    for (const t of ticks) t.checked = draft.views.includes(t.value);
    unstage(); status.textContent = ''; draw(); drawPictures();
  }
  function problem() {
    if (!subjectName()) return 'Give the thing a name first.';
    if (!look.value.trim()) return 'Describe how it looks first.';
    if (!draft.views.length) return 'Tick at least one view.';
    return '';
  }
  function blocked() {
    if (!bridge()) return 'The Syok connection is not available on this page. You can still add your own picture.';
    if (!signedIn()) return 'You are not signed in to Syok AI, which making the picture needs. You can still add your own picture.';
    if (engine.value === 'free' && free !== 'ok') return free === 'checking' ? 'Checking that your account can make free pictures...' : 'The free picture maker is not available on your account. Choose another engine, or add your own picture.';
    return '';
  }
  function draw() {
    nameRow.hidden = !!member();
    const bad = problem(), out = bad || blocked();
    words.textContent = bad ? bad : S.buildSheetPrompt(record());
    engineNote.textContent = P.ENGINES[engine.value].note;
    tickText.textContent = ` ${P.TICK_TEXT[engine.value] ?? ''}`;
    why.textContent = out; why.hidden = !out;
    signIn.hidden = !bridge() || signedIn();
    if (!signIn.hidden && typeof bridge().signInUrl === 'function') signIn.href = bridge().signInUrl('/syok-open-world/');
    make.disabled = busy || out !== '' || !confirm.hidden;
    for (const c of [who, name, look, engine, own, ...ticks]) c.disabled = busy;
    send.disabled = busy || !tick.checked || !staged;
  }
  function unstage() { staged = null; tick.checked = false; confirm.hidden = true; }

  let drawing = 0;
  async function drawPictures() {
    const mine = ++drawing, k = draft, rows = [];
    urls.forEach((u) => URL.revokeObjectURL(u)); urls = [];
    for (const [i, p] of k.pictures.entries()) {
      const id = S.pictureId(p), used = S.pictureId(S.usedPicture(k)) === id;
      let src = p.link ?? '';
      if (p.clip) { const blob = await getClipFile(p.clip).catch(() => null); if (blob) { src = URL.createObjectURL(blob); urls.push(src); } }
      if (mine !== drawing) return;   // a newer drawing has started; words typed meanwhile do not stop this one
      const view = src ? el('img', { src, alt: `${subjectName()} reference sheet ${i + 1}` }) : el('p', { className: 'note', textContent: 'This picture is not kept in this browser.' });
      const use = btn(`sheet-use-${i}`, used ? 'In use' : 'Use this one', 'Makes this the picture used in the Film step.', { disabled: used });
      use.addEventListener('click', () => change({ ...draft, use: id }, 'This picture is the one in use now.'));
      const remove = btn(`sheet-remove-${i}`, 'Remove', 'Takes this picture off the sheet; the Library keeps it.');
      remove.addEventListener('click', () => change(S.withoutPicture(draft, id), 'Taken off the sheet.'));
      const bar = el('div', { className: 'bar' }, use, remove);
      if (src) bar.append(el('a', { id: `sheet-download-${i}`, textContent: 'Download', tip: 'Saves this picture to your computer.', href: src, download: `${subjectName() || 'sheet'} reference.${p.link ? 'png' : 'jpg'}`, target: '_blank', rel: 'noopener noreferrer' }));
      rows.push(el('li', {}, view, el('p', { className: 'note', textContent: `${p.by ?? 'Picture'}${p.link ? '. A web link that may stop working; download it now.' : ''}` }), bar));
    }
    if (mine === drawing) grid.replaceChildren(...rows);
  }
  async function change(next, message) {
    try {
      const at = await save(subject, next, prop()?.name);
      subject = at; draft = next; fillWho(); draw(); drawPictures();
      if (message) tell(true, message);
      document.dispatchEvent(new CustomEvent('syok:sheets'));
    } catch (e) { tell(false, e.message); draw(); }
  }
  // Typed words and ticked views are kept once there is something to keep them with (a character, or a named thing).
  function edited() {
    draft = { ...draft, look: look.value, views: S.VIEWS.filter((v) => ticks.find((t) => t.value === v).checked) };
    unstage(); draw();
  }
  const keepWords = inTurn(keepWordsNow);
  async function keepWordsNow() {
    if (S.checkKeptSheet(draft) || !subjectName() || (subject === NEW && !name.value.trim())) return;
    const before = kept();
    if (subject !== NEW && before.look === draft.look && String(before.views) === String(draft.views) && (!prop() || prop().name === subjectName())) return;
    if (subject.startsWith('cast:') && !member()?.sheet && before.look === draft.look && String(before.views) === String(draft.views)) return;
    try { subject = await save(subject, draft, member() ? undefined : name.value.trim() || prop()?.name); fillWho(); draw(); } catch (e) { tell(false, e.message); }
  }

  // Puts a picture (bytes or a web link) on the sheet of `at`, as it was when the send was made.
  async function addPicture(at, sheet, title, { blob, link, by }) {
    let picture;
    if (blob) {
      const r = await keepClip(libraryStore(app), { blob, name: `${title.replace(/[^\w-]+/g, ' ').trim() || 'sheet'} reference.${blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg'}`, type: 'reference', title: `Reference sheet: ${title}`.slice(0, 120), note: `Reference sheet, ${by}.`, tags: ['sheet'] });
      picture = { clip: r.clip.id, by };
    } else {
      picture = { link, by };
      const r = P.libraryAdd(await loadLibrary(libraryStore(app)), { url: link, prompt: `Reference sheet: ${title}`, provider: '', at: new Date().toISOString() });
      await saveLibrary(libraryStore(app), r.library);
      document.dispatchEvent(new CustomEvent('syok:library'));
    }
    const m = at.startsWith('cast:') ? members().find((x) => x.id === at.slice(5)) : null;
    const now = m?.sheet ?? (at.startsWith('cast:') ? null : props.find((p) => p.id === at));
    const base = now ? { look: now.look, views: now.views, seed: now.seed, pictures: now.pictures, ...(now.use ? { use: now.use } : {}) } : sheet;
    const next = S.withPicture(base, picture);
    const saved = await save(at, next, at.startsWith('cast:') ? undefined : title);
    if (subject === at) { subject = saved; draft = next; fillWho(); await drawPictures(); }
    document.dispatchEvent(new CustomEvent('syok:sheets'));
  }

  const blobOf = (url) => { const [head, data] = url.split(','); return new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: head.slice(5, head.indexOf(';')) }); };
  const usdOf = (id) => (id === 'alibaba' ? P.PRICE.usd : null);   // for the monthly limit; null = no price is known
  async function run(job) {
    if (!job || busy || blocked()) return draw();
    // the monthly limit: written down in the same breath as the send, and taken back only after a clear no
    const paid = P.ENGINES[job.engine].spends ? spend(usdOf(job.engine)) : null;
    unstage();
    if (paid && !paid.ok) { draw(); return tell(false, paid.line); }
    busy = true; draw();
    let answered = false;
    try {
      if (job.engine === 'free') {   // asked again right before sending: the account may have changed in another tab
        free = await askFree();
        if (free !== 'ok') throw new Error(`${blocked()} Nothing was sent.`);
      }
      tell(true, 'Making the reference sheet. This can take a minute.');
      const answer = await bridge().api(P.routeOf(job.engine), { method: 'POST', body: JSON.stringify(job.body) });
      answered = true;
      const got = job.engine === 'alibaba' ? { url: P.parseAnswer(answer), provider: 'alibaba', model: P.MODEL } : P.parseMedia(answer);
      const by = `made by ${P.madeBy(got)}`.slice(0, 80);
      await addPicture(job.at, job.sheet, job.title, P.isData(got.url) ? { blob: blobOf(got.url), by } : { link: got.url, by });
      tell(true, `The reference sheet of ${job.title} is ready.`);
    } catch (e) { if (!answered && e?.status >= 400 && e.status < 500) paid?.back(); tell(false, P.errorText(e)); }
    busy = false; draw();
  }

  async function askFree() {
    try { const a = await bridge().api(P.FREE_ROUTE); return a?.pictures === true ? 'ok' : 'closed'; } catch { return 'closed'; }
  }
  async function check() {
    if (signedIn() && engine.value === 'free') { free = 'checking'; draw(); free = await askFree(); }
    draw();
  }

  make.addEventListener('click', async () => {
    if (busy || problem() || blocked()) return draw();
    await keepWords();
    let job;
    try {
      job = { engine: engine.value, at: subject, sheet: draft, title: subjectName(), body: P.buildBody({ prompt: S.buildSheetPrompt(record()), engine: engine.value, aspect: '16:9' }) };
    } catch (e) { return tell(false, e.message); }
    if (!P.ENGINES[job.engine].spends) return run(job);
    let keys = null;
    const asked = JSON.stringify([engine.value, subject, draft, name.value]);
    if (job.engine === 'providers') { try { keys = P.pictureKeys(await bridge().api(P.KEYS_ROUTE)); } catch { keys = null; } }
    if (JSON.stringify([engine.value, subject, draft, name.value]) !== asked) { draw(); return tell(true, 'Something was changed meanwhile, so press the button again.'); }
    staged = job;
    estimate.textContent = [job.engine === 'alibaba' ? P.estimateText(1) : P.providersEstimateText(1, keys), spendNote(usdOf(job.engine))].filter(Boolean).join(' ');
    tick.checked = false; confirm.hidden = false; status.textContent = ''; draw(); tick.focus();
  });
  tick.addEventListener('change', draw);
  send.addEventListener('click', () => { if (tick.checked) run(staged); });
  cancel.addEventListener('click', () => { unstage(); draw(); tell(true, 'Nothing was sent.'); });
  engine.addEventListener('change', () => { unstage(); Promise.resolve(app.keepPut(P.ENGINE_KEY, engine.value)); check(); });
  who.addEventListener('change', () => { subject = who.value; load(); });
  name.addEventListener('input', () => { unstage(); draw(); });
  look.addEventListener('input', edited);
  for (const t of ticks) t.addEventListener('change', () => { edited(); keepWords(); });
  for (const c of [look, name]) c.addEventListener('change', keepWords);
  own.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const f = file.files[0]; file.value = '';
    if (!f) return;
    if (problem()) return tell(false, problem());
    if (!f.type.startsWith('image/') || f.type === 'image/svg+xml' || f.size > 20 * 1024 * 1024) return tell(false, `${f.name} is not a PNG, JPEG or WebP picture under 20 MB.`);
    try {
      await keepWords();
      await addPicture(subject, draft, subjectName(), { blob: f, by: 'your own picture' });
      tell(true, 'Your picture is on the sheet.'); draw();
    } catch (e) { tell(false, e.message); }
  });
  close.addEventListener('click', () => dialog.close());
  app.subscribe(() => { if (dialog.open && !busy) { fillWho(); const now = member(); if (now) { draft = kept(); look.value = draft.look; for (const t of ticks) t.checked = draft.views.includes(t.value); drawPictures(); } draw(); } });

  return {
    async open(id) {
      props = S.parseProps(await app.keepGet(S.PROPS_KEY));
      subject = id ? `cast:${id}` : props.length ? props[0].id : NEW;
      const saved = await app.keepGet(P.ENGINE_KEY);
      engine.value = P.engineOf(saved);
      fillWho(); load();
      if (!dialog.open) dialog.showModal();
      check();
    },
  };
}
