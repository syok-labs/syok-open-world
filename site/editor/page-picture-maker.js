// Picture Maker page (browser layer). Draws pictures over the page's signed-in bridge (the page never sees or stores a key or token), with one of
// three engines: the free picture maker (the default, sent at once), the person's connected providers, or their Alibaba key. Nothing that can spend
// is sent before the estimate, a tick and a Send press. One call per picture, never retried. All rules are in ./src/picturemaker.mjs.
import * as P from './src/picturemaker.mjs';
import { loadLibrary, saveLibrary } from './src/library.mjs';
import { keepClip } from './clip-keeper.js';
import { markAiBytes } from './src/aimark.mjs';
import { lineWanted, wantLine } from './ai-mark.js';
import { drawAiLine } from './film-draw.js';
import { spend, spendBlock, spendNote } from './spend-gate.js';
import { putAsset, getAsset, removeClip } from './clipstore.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const attrs = (n, a) => { for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); return n; };
const btn = (id, text, tip, props = {}) => el('button', { id, tip, type: 'button', textContent: text, ...props });
// Our own 24x24 line icon (no namespace address needed: the HTML parser places it).
const ADD_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7M4 17l5-5 4 4 3-3 4 4M18 3v6M15 6h6"/></svg>';
const MAX_FILE = 20 * 1024 * 1024, MAX_SIDE = 2048;

// A picture from the device, drawn once into a canvas (longest side at most 2048) and handed on as a JPEG data address. Nothing is uploaded here.
async function readRef(file) {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') throw new Error(`${file.name} is not a PNG, JPEG or WebP picture.`);
  if (file.size > MAX_FILE) throw new Error(`${file.name} is over 20 MB.`);
  let bmp; try { bmp = await createImageBitmap(file); } catch { throw new Error(`${file.name} could not be read as a picture.`); }
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = el('canvas', { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  return { src: fitted(c), name: file.name };
}
// A JPEG of the canvas, made smaller until the router will take it.
function fitted(c) {
  let src = c.toDataURL('image/jpeg', 0.9);
  while (src.length > P.MAX_SEND_REF && c.width > 256) {
    const small = el('canvas', { width: Math.round(c.width * 0.75), height: Math.max(1, Math.round(c.height * 0.75)) });
    small.getContext('2d').drawImage(c, 0, 0, small.width, small.height);
    c = small; src = c.toDataURL('image/jpeg', 0.9);
  }
  return src;
}
// A made picture that is too long to send back is redrawn smaller. A web link is left as it is.
async function sendable(url) {
  if (!P.isData(url) || url.length <= P.MAX_SEND_REF) return url;
  const img = new Image(); img.src = url; await img.decode();
  const c = el('canvas', { width: img.naturalWidth, height: img.naturalHeight });
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0);
  return fitted(c);
}
// The bytes of a data address, decoded here: nothing goes over the network.
function blobOf(url) {
  const [head, data] = url.split(',');
  return new Blob([Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0))], { type: head.slice(5, head.indexOf(';')) });
}
// A made picture as it is saved: its file says AI made it (./src/aimark.mjs), and the words are written on it when the person asked for that.
// A picture that is only a web link is left as it is: this page may not read it.
async function marked(url) {
  if (!P.isData(url)) return url;
  if (lineWanted()) {
    const img = new Image(); img.src = url; await img.decode();
    const c = el('canvas', { width: img.naturalWidth, height: img.naturalHeight }), g = c.getContext('2d');
    g.drawImage(img, 0, 0); drawAiLine(g, c.width, c.height);
    url = c.toDataURL(blobOf(url).type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.92);
  }
  const [head, data] = url.split(','), out = markAiBytes(Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0)));
  if (!out) return url;
  let text = ''; for (let i = 0; i < out.length; i += 32768) text += String.fromCharCode(...out.subarray(i, i + 32768));
  return `${head},${btoa(text)}`;
}

export function mountPage({ root, frame }) {
  const state = { refs: [], aspect: P.DEFAULT_ASPECT, count: 4, improve: true, filmLight: false, staged: null, busy: false, stop: false, engine: P.DEFAULT_ENGINE, chosen: false, key: 'checking', keyError: '', free: 'checking', keys: null, results: [] };
  const bridge = () => frame.bridge || window.SyokOpenWorldBridge || null;
  const signedIn = () => { const b = bridge(); return !!b && typeof b.signedIn === 'function' && b.signedIn(); };

  const status = attrs(el('p', { id: 'pm-status', className: 'pm-status' }), { role: 'status', 'aria-live': 'polite' });
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); frame.say(message); };

  const file = attrs(el('input', { tip: 'Choose pictures the new one should follow.', id: 'pm-ref-file', type: 'file', accept: 'image/png,image/jpeg,image/webp', multiple: true, hidden: true }), { 'aria-label': 'Reference pictures' });
  const refAdd = attrs(btn('pm-ref-add', '', 'Adds up to three pictures to copy the look of.'), { 'aria-label': 'Add reference pictures (up to 3)', title: 'Add reference pictures (up to 3)' }); refAdd.innerHTML = ADD_ICON;
  const prompt = attrs(el('input', { tip: 'Type what you want the picture to show.', id: 'pm-prompt', type: 'text', placeholder: 'Describe a place', autocomplete: 'off' }), { 'aria-label': 'Describe a place' });
  const generate = btn('pm-generate', 'Generate', 'Shows the price first; nothing is spent yet.', { className: 'pm-primary' }); generate.append(el('span', { className: 'pm-tag', textContent: 'estimate first' })); generate.setAttribute('aria-describedby', 'pm-why');

  const aspect = attrs(el('select', { tip: 'Choose a wide, tall or square picture.', id: 'pm-aspect' }, ...Object.keys(P.ASPECTS).map((a) => el('option', { value: a, textContent: a }))), { 'aria-label': 'Aspect' }); aspect.value = state.aspect;
  const counts = P.COUNTS.map((n) => btn(`pm-count-${n}`, String(n), `Makes ${n} picture${n === 1 ? '' : 's'} at a time.`));
  const countBox = attrs(el('span', { className: 'pm-seg' }, ...counts), { role: 'group', 'aria-label': 'Images' });
  const sw = (id, label, tip) => attrs(btn(id, '', tip, { className: 'pm-switch' }), { role: 'switch', 'aria-label': label });
  const improve = sw('pm-improve', 'Improve prompt', 'Lets your words be expanded with more detail.'), light = sw('pm-light', 'Film lighting', 'Adds cinema style lighting words to yours.');

  const engine = attrs(el('select', { tip: 'Choose who makes the picture and who pays.', id: 'pm-engine' }, ...Object.entries(P.ENGINES).map(([id, e]) => el('option', { value: id, textContent: e.label }))), { 'aria-label': 'Engine' }); engine.value = state.engine;
  const engineNote = el('p', { id: 'pm-engine-note', className: 'pm-small' });
  const other = btn('pm-other-engine', 'Use my connected providers', 'Changes the engine to one that edits pictures.', { className: 'pm-quiet', hidden: true });
  const thumbs = attrs(el('ul', { id: 'pm-refs', className: 'pm-refs', hidden: true }), { 'aria-label': 'Reference pictures' });
  const refNote = el('p', { id: 'pm-ref-note', className: 'pm-small', hidden: true, textContent: 'With reference pictures the model edits them, so Aspect and Improve prompt do not apply.' });
  const why = el('p', { id: 'pm-why', className: 'pm-why' });
  const signIn = el('a', { id: 'pm-signin', tip: 'Sign in so pictures can be made.', className: 'pm-quiet', textContent: 'Sign in', hidden: true });
  const recheck = btn('pm-recheck', 'Check again', 'Asks your Syok account once more.', { className: 'pm-quiet', hidden: true });

  const estimate = el('p', { id: 'pm-estimate' });
  const tick = el('input', { tip: 'Tick to agree to the price shown.', id: 'pm-tick', type: 'checkbox' });
  const tickText = el('span', {});
  const send = btn('pm-send', 'Send', 'Makes the pictures and uses your credit.', { className: 'pm-primary', disabled: true });
  const cancel = btn('pm-cancel', 'Cancel', 'Closes the price without spending anything.', { className: 'pm-quiet' });
  const confirm = attrs(el('div', { id: 'pm-confirm', className: 'pm-confirm', hidden: true }, estimate,
    el('label', {}, tick, tickText),
    el('div', { className: 'pm-actions' }, send, cancel)), { role: 'group', 'aria-label': 'Cost estimate' });
  const stop = btn('pm-stop', 'Stop after this picture', 'Finishes the current one and makes no more.', { className: 'pm-quiet', hidden: true });

  const examples = P.EXAMPLES.map((x, i) => btn(`pm-example-${i}`, '', `Fills the box with the ${x.title.toLowerCase()} example.`, { className: 'pm-card' }));
  examples.forEach((b, i) => { const x = P.EXAMPLES[i]; b.append(el('b', { textContent: x.title }), el('span', { textContent: x.text })); b.addEventListener('click', () => { prompt.value = x.text; changed(); prompt.focus(); }); });
  const empty = el('div', { id: 'pm-empty', className: 'pm-empty' }, el('h2', { textContent: 'Start with a place' }), el('p', { textContent: 'Type a description, or begin from one of these.' }), el('div', { className: 'pm-cards' }, ...examples));
  const grid = attrs(el('ul', { id: 'pm-grid', className: 'pm-grid' }), { 'aria-label': 'Pictures' });
  const made = el('div', { id: 'pm-made', className: 'pm-made', hidden: true },
    el('p', { className: 'pm-small', textContent: 'Download what you want to keep; each picture says how long it lasts. If Download opens the picture instead of saving it, save it from that tab. Send to Library keeps the picture file when this page has it, and otherwise its name, prompt and link.' }), grid);

  const label = (text) => el('span', { className: 'pm-label', textContent: text });
  root.append(el('div', { className: 'pm' },
    el('div', { className: 'pm-head' },
      el('div', { className: 'pm-row' }, refAdd, file, prompt, generate),
      el('div', { className: 'pm-row pm-controls' }, el('span', { className: 'pm-group' }, label('Engine'), engine), el('span', { className: 'pm-group' }, label('Aspect'), aspect), el('span', { className: 'pm-group' }, label('Images'), countBox),
        el('span', { className: 'pm-rule' }), el('span', { className: 'pm-group' }, improve, label('Improve prompt')), el('span', { className: 'pm-group' }, light, label('Film lighting'))),
      engineNote, thumbs, refNote,
      el('div', { className: 'pm-gate' }, why, signIn, recheck, other), confirm, stop, status),
    empty, made));

  const saveResults = () => Promise.resolve(frame.keep.put(P.RESULTS_KEY, P.serializeResults(state.results))).catch(() => tell(false, 'This browser would not keep the list of results. Download your pictures before you leave.'));

  const spends = () => P.ENGINES[state.engine].spends;
  function blocked() {
    if (!bridge()) return 'The Syok connection is not available on this page.';
    if (!signedIn()) return 'Generate needs your Syok account. Sign in first.';
    if (state.engine === 'alibaba') {
      if (state.key === 'checking') return 'Checking your account for an Alibaba key...';
      if (state.key === 'no-key') return 'No Qwen (Alibaba Model Studio) key is saved in your Syok account. Add it in Syok: Menu, Providers, Qwen.';
    }
    if (state.engine === 'free') {
      if (state.free === 'checking') return 'Checking that your account can make free pictures...';
      if (state.free === 'closed') return 'The free picture maker needs a paid Syok plan or free trial: Menu, Account, Plan & billing.';
      if (state.free === 'old') return 'Your Syok router cannot promise a free picture, so nothing will be sent. Update your router, or choose another engine.';
      if (state.free === 'unknown') return 'Your account could not be checked, so nothing will be sent. Press Check again.';
    }
    return P.refProblem(state.engine, state.refs.map((r) => r.src));
  }
  function draw() {
    const out = blocked(), editing = state.refs.length > 0;
    const note = out || (state.engine === 'alibaba' && state.key === 'unknown' ? `Could not check your key (${state.keyError}). You can still try.` : '');
    why.textContent = note; why.hidden = !note;
    engine.value = state.engine; engine.disabled = state.busy;
    engineNote.textContent = P.ENGINES[state.engine].note;
    tickText.textContent = ` ${P.TICK_TEXT[state.engine] ?? ''}`;
    generate.querySelector('.pm-tag').hidden = !spends();
    generate.dataset.tip = spends() ? 'Shows the price first; nothing is spent yet.' : 'Makes the pictures now, without charging your keys.';
    other.hidden = !(signedIn() && state.engine === 'free' && editing); other.disabled = state.busy;
    signIn.hidden = !bridge() || signedIn();
    if (!signIn.hidden && typeof bridge().signInUrl === 'function') signIn.href = bridge().signInUrl('/syok-open-world/');
    recheck.hidden = !(signedIn() && ((state.engine === 'alibaba' && (state.key === 'no-key' || state.key === 'unknown')) || (state.engine === 'free' && state.free !== 'ok' && state.free !== 'checking')));
    generate.disabled = state.busy || out !== '' || !prompt.value.trim() || !confirm.hidden;
    prompt.maxLength = P.promptLimit(state.filmLight);
    for (const c of [prompt, light, ...counts, ...examples]) c.disabled = state.busy;
    aspect.disabled = improve.disabled = state.busy || editing;
    aspect.title = improve.title = editing ? refNote.textContent : '';
    aspect.dataset.tip = editing ? refNote.textContent : 'Choose a wide, tall or square picture.';
    improve.dataset.tip = editing ? refNote.textContent : 'Lets your words be expanded with more detail.';
    refAdd.disabled = state.busy || state.refs.length >= P.MAX_REFS;   // the free maker takes none, but a picture can be added first and the engine chosen after
    counts.forEach((b, i) => b.setAttribute('aria-pressed', String(P.COUNTS[i] === state.count)));
    improve.setAttribute('aria-checked', String(state.improve && !editing)); light.setAttribute('aria-checked', String(state.filmLight));
    refNote.hidden = !editing; thumbs.hidden = !editing;
    send.disabled = state.busy || !tick.checked || !state.staged || out !== '';
    stop.hidden = !state.busy; stop.disabled = state.stop;
    empty.hidden = state.results.length > 0; made.hidden = state.results.length === 0;
  }
  function unstage() { state.staged = null; tick.checked = false; confirm.hidden = true; }
  function changed() { unstage(); draw(); }

  function drawRefs() {
    thumbs.replaceChildren(...state.refs.map((r, i) => {
      const x = attrs(btn(`pm-ref-remove-${i}`, '×', `Stops using the picture ${r.name}.`, { disabled: state.busy }), { 'aria-label': `Remove ${r.name}` });
      x.addEventListener('click', () => { state.refs.splice(i, 1); drawRefs(); changed(); });
      return el('li', {}, el('img', { src: r.src, alt: r.name }), x);
    }));
  }

  function card(row, i) {
    const img = el('img', { src: row.url, alt: row.prompt, loading: 'lazy' });
    img.addEventListener('error', () => { img.replaceWith(el('p', { className: 'pm-gone', textContent: 'This picture could not be loaded. Its link may have expired.' })); });
    const by = el('p', { className: 'pm-small pm-by', textContent: `Made by ${P.madeBy(row)}. ${P.lifeNote(row)}` });
    const get = el('a', { tip: 'Saves this picture to your computer.', id: `pm-download-${i}`, className: 'pm-quiet', textContent: 'Download', href: row.url, download: P.fileName(row), target: '_blank', rel: 'noopener noreferrer' });
    const ready = marked(row.url).then((url) => { get.href = url; return url; }, () => row.url);   // the saved copy carries the mark
    const use = btn(`pm-use-${i}`, 'Use as reference', 'Makes your next pictures follow this one.', { className: 'pm-quiet', disabled: state.busy || state.refs.length >= P.MAX_REFS });
    use.addEventListener('click', async () => {
      let src = row.url;
      try { src = await sendable(row.url); } catch { tell(false, 'That picture could not be read.'); return; }
      if (state.refs.length >= P.MAX_REFS) return;
      if (state.refs.some((r) => r.src === src)) { tell(false, 'That picture is already a reference.'); return; }
      state.refs.push({ src, name: P.fileName(row) }); drawRefs(); drawGrid(); changed(); tell(true, 'Added as a reference. Describe what to change, then Generate.');
    });
    const lib = btn(`pm-library-${i}`, row.inLibrary ? 'In Library' : 'Send to Library', row.inLibrary ? 'This picture is already in your Library.' : 'Keeps this picture in your Library.', { className: 'pm-quiet', disabled: !!row.inLibrary });
    lib.addEventListener('click', async () => {
      lib.disabled = true;
      try {
        let r;
        if (P.isData(row.url)) {   // the picture itself is here: keep the file, so the Film step can use it
          r = await keepClip(frame.keep, { blob: blobOf(await ready), name: P.fileName(row), type: 'reference', title: P.libraryTitle(row), note: P.libraryNote(row), tags: ['picture'] });
        } else {
          r = P.libraryAdd(await loadLibrary(frame.keep), row);
          await saveLibrary(frame.keep, r.library);
        }
        row.inLibrary = true; lib.textContent = 'In Library'; await saveResults();
        document.dispatchEvent(new CustomEvent('syok:library'));
        frame.log({ task: 'Send to Library', status: 'Succeeded', detail: `Picture kept as ${r.id}` });
        tell(true, `Added ${r.id} to the Library.`);
      } catch (e) { lib.disabled = false; frame.log({ task: 'Send to Library', status: 'Failed', detail: e.message }); tell(false, e.message); }
    });
    return el('li', { className: 'pm-result' }, img, el('p', { className: 'pm-prompt-used', textContent: row.prompt }), by, el('div', { className: 'pm-actions' }, get, use, lib));
  }
  function drawGrid() { grid.replaceChildren(...state.results.map(card)); }

  async function checkKey() {
    if (!signedIn()) { state.key = 'checking'; draw(); return; }
    try {
      const a = await bridge().api(P.STATUS_ROUTE);
      state.key = a && a.hasKey === false ? 'no-key' : 'ok';
    } catch (e) { state.key = 'unknown'; state.keyError = P.errorText(e); }
    draw();
  }
  // Asks the router to promise a free picture. 404: a router that does not know `freeOnly` and could use a paid key, so nothing may be sent to it.
  async function askFree() {
    try {
      const a = await bridge().api(P.FREE_ROUTE);
      return a?.pictures === true ? 'ok' : a?.pictures === false ? 'closed' : 'old';
    } catch (e) { return e?.status === 404 ? 'old' : 'unknown'; }
  }
  async function checkKeys() {
    try { state.keys = P.pictureKeys(await bridge().api(P.KEYS_ROUTE)); } catch { state.keys = null; }
  }
  // Looks up what the chosen engine needs to know. Signed out, nothing is asked.
  async function check() {
    if (!signedIn()) { state.key = state.free = 'checking'; draw(); return; }
    if (state.engine === 'alibaba') return checkKey();
    if (state.engine === 'free') state.free = await askFree();
    else await checkKeys();
    draw();
  }

  // Keeps the bytes of a picture that came as data, so it is still here after a reload.
  async function keepBytes(row) {
    if (!P.isData(row.url)) return;
    const key = `${P.KEY_PREFIX}${crypto.randomUUID()}`;
    try { await putAsset(key, row.url); row.key = key; }
    catch { frame.log({ task: 'Picture', status: 'Failed', detail: 'This browser would not keep the picture. Download it before you leave.' }); }
  }

  const usdEach = (engine) => (engine === 'alibaba' ? P.PRICE.usd : null);   // for the monthly limit; null = no price is known
  async function run(job) {
    if (!job || state.busy || blocked()) { draw(); return; }
    const spending = P.ENGINES[job.engine].spends;
    const over = spending ? spendBlock(usdEach(job.engine) === null ? null : usdEach(job.engine) * job.count) : '';
    if (over) { tell(false, over); return; }
    unstage(); state.busy = true; state.stop = false; drawRefs(); drawGrid(); draw();
    let done = 0, failure = '';
    const makers = new Set();
    if (job.engine === 'free') {   // asked again right before sending: the account may have changed in another tab
      state.free = await askFree();
      if (state.free !== 'ok') { state.busy = false; drawRefs(); drawGrid(); draw(); tell(false, `${blocked()} Nothing was sent.`); return; }
    }
    for (let i = 0; i < job.count && !state.stop; i++) {
      tell(true, `Making picture ${i + 1} of ${job.count}. This can take a minute.`);
      const what = `${i + 1} of ${job.count}: ${job.body.prompt.slice(0, 80)}`;
      const paid = spending ? spend(usdEach(job.engine)) : null;
      if (paid && !paid.ok) { failure = paid.line; break; }
      try {
        const answer = await bridge().api(P.routeOf(job.engine), { method: 'POST', body: JSON.stringify(job.body) });
        const got = job.engine === 'alibaba' ? { url: P.parseAnswer(answer), provider: 'alibaba', model: P.MODEL } : P.parseMedia(answer);
        const row = { ...got, prompt: job.body.prompt, at: new Date().toISOString() };
        await keepBytes(row);
        const all = [row, ...state.results];
        state.results = P.addResult(state.results, row);
        for (const old of all.slice(state.results.length)) if (old.key) removeClip(old.key).catch(() => {});
        makers.add(P.madeBy(row));
        done++; frame.log({ task: 'Picture', status: 'Succeeded', detail: `${what}. ${P.madeBy(row)}` });
        drawGrid(); draw(); await saveResults();
      } catch (e) {
        if (e?.status >= 400 && e.status < 500) paid?.back();   // a clear no: nothing was made
        failure = P.errorText(e); if (job.engine === 'alibaba' && failure.includes('key')) state.key = 'unknown', state.keyError = failure;
        frame.log({ task: 'Picture', status: 'Failed', detail: `${what}. ${failure}` });
        break;   // never retried, and the pictures after a failure are not asked for
      }
    }
    state.busy = false; drawRefs(); drawGrid(); draw();
    const by = makers.size ? ` by ${[...makers].join(' and ')}` : '';
    if (failure) tell(false, `${failure} ${done} of ${job.count} made; nothing more was sent.`);
    else tell(true, done < job.count ? `Stopped. ${done} of ${job.count} made${by}.` : `${done} picture${done > 1 ? 's' : ''} made${by}.`);
  }

  generate.addEventListener('click', async () => {
    if (blocked() || state.busy) return;
    let job;
    try {
      const body = P.buildBody({ prompt: prompt.value, engine: state.engine, aspect: state.aspect, improve: state.improve, filmLight: state.filmLight, refs: state.refs.map((r) => r.src) });
      job = { engine: state.engine, body, count: state.count };
    } catch (e) { tell(false, e.message); return; }
    if (!spends()) return run(job);   // nothing of the person's can be charged: no price, no tick
    state.staged = job;
    const limit = spendNote(usdEach(job.engine) === null ? null : usdEach(job.engine) * job.count);
    estimate.textContent = [job.engine === 'alibaba' ? P.estimateText(state.count) : P.providersEstimateText(state.count, state.keys), limit].filter(Boolean).join(' ');
    tick.checked = false; confirm.hidden = false; status.textContent = ''; draw(); tick.focus();
  });
  const pickEngine = (id) => {
    state.engine = P.engineOf(id); state.chosen = true;
    Promise.resolve(frame.keep.put(P.ENGINE_KEY, state.engine)).catch(() => {});   // blocked storage: it is just not remembered
    status.textContent = ''; changed(); check();
  };
  engine.addEventListener('change', () => pickEngine(engine.value));
  other.addEventListener('click', () => pickEngine('providers'));
  prompt.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && !generate.disabled) generate.click(); });
  tick.addEventListener('change', draw);
  send.addEventListener('click', () => { if (tick.checked) run(state.staged); else draw(); });
  cancel.addEventListener('click', () => { changed(); tell(true, 'Nothing was sent.'); });
  stop.addEventListener('click', () => { state.stop = true; draw(); tell(true, 'The picture being made will finish (it may already be charged). No more will be sent.'); });
  prompt.addEventListener('input', changed);
  aspect.addEventListener('change', () => { state.aspect = aspect.value; changed(); });
  counts.forEach((b, i) => b.addEventListener('click', () => { state.count = P.COUNTS[i]; changed(); }));
  improve.addEventListener('click', () => { state.improve = !state.improve; changed(); });
  light.addEventListener('click', () => { state.filmLight = !state.filmLight; changed(); });
  refAdd.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const files = [...file.files]; file.value = '';
    let problem = '';
    for (const f of files) {
      if (state.refs.length >= P.MAX_REFS) { problem = `Only ${P.MAX_REFS} reference pictures can be used.`; break; }
      try { state.refs.push(await readRef(f)); } catch (e) { problem = e.message; }
    }
    drawRefs(); drawGrid(); changed(); if (problem) tell(false, problem);
  });
  recheck.addEventListener('click', () => { state.key = state.free = 'checking'; draw(); check(); });
  // The account can change in another tab (sign in, add a key): look again when the person comes back.
  const back = () => { if (!state.busy && !root.hidden && (state.engine === 'providers' || (state.engine === 'free' ? state.free : state.key) !== 'ok')) check(); else draw(); };
  window.addEventListener('focus', back);
  window.addEventListener('hashchange', back);

  // Layout Builder's "Send to Picture Maker" leaves a description of the plan behind: put it in the input once, then forget it. Nothing is sent.
  async function takePrefill() {
    if (location.hash.split('/')[1] !== 'picture-maker' || state.busy) return;
    let text = null;
    try { text = await frame.keep.get('picture-maker:prefill'); } catch { /* storage blocked: nothing to take */ }
    if (!text) return;
    try { await frame.keep.remove?.('picture-maker:prefill'); } catch { /* it will be offered again */ }
    prompt.value = String(text).slice(0, P.promptLimit(state.filmLight));
    changed();
  }
  window.addEventListener('hashchange', takePrefill);

  frame.setCrumb({ session: 'Untitled session', saved: 'Saved in this browser' });
  draw();
  takePrefill();
  async function loadResults() {
    let rows = [];
    try { rows = P.parseResults(await frame.keep.get(P.RESULTS_KEY)); } catch { return; }
    rows = await Promise.all(rows.map(async (r) => {
      if (!r.key) return r;
      try { const url = await getAsset(r.key); return typeof url === 'string' ? { ...r, url } : null; } catch { return null; }
    }));
    state.results = [...state.results, ...rows.filter(Boolean)]; drawGrid(); draw();
  }
  loadResults();
  // The engine chosen last time, unless one was chosen while this was being read.
  Promise.resolve(frame.keep.get(P.ENGINE_KEY)).catch(() => null).then((id) => { if (!state.chosen && id) state.engine = P.engineOf(id); draw(); check(); });
}
