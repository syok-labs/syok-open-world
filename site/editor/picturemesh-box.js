// "Make a model from a picture", inside "My own models" (browser layer). The routes, the request shapes and the estimate are in
// ./src/picturemesh.mjs. The rule: the first press only checks the connection and shows the estimate with a tick box; the second press, with the
// tick, sends once. Nothing is ever sent again by itself. A paid run is remembered in this browser until its model is in the world, so "Stop
// waiting", a reload or a failed save never needs a second paid send. The finished file goes the way an imported model goes (place_model, one
// Undo step) through `place`, given by ./glbimport-panel.js.
import { MESH_ENGINES, MESH_DETAILS, MESH_LICENCE_LINE, MESH_JOB_KEY, MESH_POLL_FOR_MS, meshEngine, meshPictureProblem, meshName, readMeshJob } from './src/picturemesh.mjs';
import { spendBlock, spendNote } from './spend-gate.js';
import { MAX_MODEL_BYTES, tooBigText } from './src/glbimport.mjs';
import { logRow } from './log-row.js';
import { fromFileHost } from './film-h3.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const POLL_MS = 5000, MAX_MISSES = 5;

export function createPictureMeshBox({ app, place }) {
  const picked = el('input', { id: 'picmesh-file', type: 'file', accept: 'image/png,image/jpeg,image/webp', tip: 'Choose one clear picture of a single object.' });
  const view = el('img', { id: 'picmesh-view', alt: 'The picture you chose', hidden: true });
  view.style.cssText = 'display:block;max-width:100%;max-height:140px;';
  const detail = el('select', { id: 'picmesh-detail', tip: 'High asks for a finer shape and may cost more.' }, ...MESH_DETAILS.map((d) => el('option', { value: d.id, textContent: d.name })));
  const engine = el('select', { id: 'picmesh-engine', tip: 'Choose which maker builds the model, on whose account.' }, ...MESH_ENGINES.map((e) => el('option', { value: e.id, textContent: e.name })));
  const note = el('p', { id: 'picmesh-note', className: 'note' });
  const sent = el('p', { id: 'picmesh-sent', className: 'note', textContent: 'Only when you press the second time, the picture goes through Syok to your own account.' });
  const licence = el('p', { id: 'picmesh-licence', className: 'note', textContent: MESH_LICENCE_LINE });
  const estimate = el('p', { id: 'picmesh-estimate', className: 'note', hidden: true });
  const tick = el('input', { id: 'picmesh-tick', type: 'checkbox', autocomplete: 'off', tip: 'Tick to agree that this run is billed to you.' });
  const tickRow = el('label', { id: 'picmesh-tick-row', hidden: true }, tick, ' I agree this run is billed to my own account.');
  const make = el('button', { id: 'picmesh-make', type: 'button', className: 'btn', textContent: 'Make the model', tip: 'Shows the cost first; a second press sends once.' });
  const stop = el('button', { id: 'picmesh-stop', type: 'button', textContent: 'Stop waiting', hidden: true, tip: 'Stops asking; the run carries on and is billed.' });
  const again = el('button', { id: 'picmesh-again', type: 'button', textContent: 'Check again', hidden: true, tip: 'Asks about the earlier run; this starts nothing new.' });
  const forget = el('button', { id: 'picmesh-forget', type: 'button', textContent: 'Forget this model', hidden: true, tip: 'Stops remembering that run; it is still billed.' });
  const link = el('a', { id: 'picmesh-link', textContent: 'Open the saved model file', target: '_blank', rel: 'noopener noreferrer', hidden: true, tip: 'Downloads the finished model from your own storage.' });
  const status = el('p', { id: 'picmesh-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const row = (...kids) => el('div', { className: 'bar' }, ...kids);
  const node = el('details', { id: 'picmesh-box' },
    el('summary', { textContent: 'Make a model from a picture', tip: 'Builds a 3D object from one picture you choose.' }),
    row(el('label', { textContent: 'Picture ' }, picked)), view,
    row(el('label', { textContent: 'Detail ' }, detail), el('label', { textContent: 'Engine ' }, engine)),
    note, sent, licence, estimate, tickRow, row(make, stop, again, forget, link), status);

  // idle -> staged (the estimate is on screen) -> idle again once sent. `busy`: a press is being answered or a run is being watched.
  let staged = false, busy = false, watch = 0, turn = 0, kept = null, url = '';
  const current = () => meshEngine(engine.value) ?? MESH_ENGINES[0];
  const bridge = () => window.SyokOpenWorldBridge;
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); };
  const log = (state, words) => logRow(app, { task: 'Model from a picture', status: state, detail: words, route: 'scene-builder' });
  function draw() {
    note.textContent = current().note;
    estimate.hidden = tickRow.hidden = !staged;
    estimate.textContent = staged ? [current().estimate(detail.value), spendNote(null)].filter(Boolean).join(' ') : '';
    make.disabled = busy || !!kept || (staged && !tick.checked);
    stop.hidden = !(busy && kept);
    again.hidden = forget.hidden = busy || !kept;
    link.hidden = !url; if (url) link.href = url; else link.removeAttribute('href');
    node.dataset.state = busy ? 'busy' : staged ? 'staged' : kept ? 'waiting' : 'idle';
  }
  const unstage = () => { staged = false; tick.checked = false; };
  picked.addEventListener('change', () => {
    unstage();
    if (view.src) URL.revokeObjectURL(view.src);
    const f = picked.files[0], bad = f ? meshPictureProblem(f) : '';
    view.hidden = !f || !!bad;
    if (f && !bad) view.src = URL.createObjectURL(f); else view.removeAttribute('src');
    if (bad) tell(false, bad); else status.textContent = '';
    draw();
  });
  for (const s of [detail, engine]) s.addEventListener('change', () => { unstage(); draw(); });
  tick.addEventListener('change', draw);

  async function remember(rec) { kept = rec; try { await app.keepPut(MESH_JOB_KEY, rec ? JSON.stringify(rec) : ''); } catch { /* not kept: the run is still watched in this page */ } }
  const storedJob = async () => { try { return readMeshJob(await app.keepGet(MESH_JOB_KEY)); } catch { return null; } };

  // First press: is the connection saved? Then the estimate. Nothing is sent.
  async function review() {
    const bad = meshPictureProblem(picked.files[0]);
    if (bad) { tell(false, bad); return; }
    const b = bridge();
    if (typeof b?.api !== 'function') { tell(false, 'The Syok connection is not available on this page.'); return; }
    if (typeof b.signedIn === 'function' && !b.signedIn()) { tell(false, 'Please sign in to Syok AI to make a model.'); return; }
    const e = current();
    tell(true, 'Checking your connection...');
    try {
      const call = e.keyCall();
      if (!e.connected(await b.api(call.path, call.init))) { tell(false, e.notConnected); return; }
    } catch (err) { tell(false, `Your connection could not be checked, so nothing was sent: ${err.message}`); return; }
    staged = true; tick.checked = false;
    tell(true, 'Read the estimate, tick the box, then press Make the model again.');
  }

  // Second press, with the tick: one send.
  async function send() {
    const file = picked.files[0], e = current(), level = detail.value;
    unstage();   // the tick is used up by this press, whatever happens next
    const other = await storedJob();
    if (other) { kept = other; tell(false, 'An earlier model is not in your world yet. Press Check again, or Forget this model.'); return; }
    const name = meshName(file?.name);
    const over = spendBlock(null);
    if (over) { tell(false, over); return; }
    let started;
    url = '';
    tell(true, 'Sending your picture...'); draw();
    try {
      const call = e.send({ picture: file, detail: level });
      started = e.started(await bridge().api(call.path, call.init));
    } catch (err) {
      const r = e.refusal(err);
      tell(false, r.message); log('Failed', `${name}: ${r.message}`);
      return;
    }
    await remember({ engine: e.id, job: started.job, name, startedAt: Date.now() });
    log('Started', `${name}. ${e.estimate(level)}`);
    await follow(kept);
  }

  // Asks about one run until it ends, then brings its model in. Starts nothing.
  async function follow(rec) {
    const mine = ++watch, e = meshEngine(rec.engine), here = () => mine === watch;
    const ms = Math.min(30000, Math.max(50, Number(node.dataset.pollMs) || POLL_MS)), until = Date.now() + MESH_POLL_FOR_MS;
    let misses = 0;
    tell(true, 'Started. Waiting for the model. You can press Stop waiting and check again later.'); draw();
    for (;;) {
      await new Promise((go) => setTimeout(go, ms));
      if (!here()) return;
      let answer;
      try { const call = e.poll(rec.job); answer = e.status(await bridge().api(call.path, call.init)); misses = 0; }
      catch (err) {
        if (!here()) return;
        misses += 1;
        if (err.status === 404) { await remember(null); tell(false, 'Your Modal app no longer has that run, so no model can be brought in.'); log('Failed', `${rec.name}: the run is gone.`); return; }
        if (misses >= MAX_MISSES || Date.now() > until) { tell(false, `${err.message} The run may still be going: press Check again later.`); return; }
        continue;
      }
      if (!here()) return;
      if (answer.state === 'done') break;
      if (answer.state === 'failed') { await remember(null); tell(false, `The model could not be made: ${answer.error}`); log('Failed', `${rec.name}: ${answer.error}`); return; }
      tell(true, answer.state === 'queued' ? 'Waiting for a graphics card on your account...' : 'Your account is making the model...');
      if (Date.now() > until) { tell(false, 'This is taking very long, so the page stopped asking. Press Check again later.'); return; }
    }
    await bring(rec, e, here);
  }

  // Copies the finished file into the person's own storage, fetches it, and places it. A failure here leaves the run remembered.
  async function bring(rec, e, here) {
    tell(true, 'The model is made. Copying it into your storage...');
    try {
      if (!url) { const call = e.save(rec.job), answer = await bridge().api(call.path, call.init); if (!here()) return; url = e.saved(answer); }
      const response = await fromFileHost(url);
      const declared = Number(response.headers.get('content-length') || 0);
      if (declared > MAX_MODEL_BYTES) throw new Error(tooBigText(declared));
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!here()) return;
      const placed = await place(bytes, rec.name);
      if (!placed.ok) throw new Error(placed.message);
      await remember(null);
      tell(true, `${rec.name} is in your world and in your Library. Undo takes it out of the world.`);
      log('Succeeded', `${rec.name} is in your world.`);
    } catch (err) {
      if (!here()) return;
      tell(false, `The model is made but is not in your world yet: ${err.message} Press Check again; that sends nothing new.`);
      log('Failed', `${rec.name}: ${err.message}`);
    }
  }

  // One press at a time.
  async function press(work) {
    if (busy) return;
    busy = true; draw();
    const mine = ++turn;
    try { await work(); }
    catch (err) { tell(false, `That did not work: ${err.message}`); }
    finally { if (turn === mine) { busy = false; draw(); } }   // after "Stop waiting" the buttons are already free, and may be in use again
  }
  make.addEventListener('click', () => {
    if (make.disabled) return;
    press(staged && tick.checked ? send : review);
  });
  stop.addEventListener('click', () => { watch += 1; turn += 1; busy = false; tell(true, 'Stopped waiting. The run carries on and is billed; press Check again later.'); draw(); });
  again.addEventListener('click', () => { if (kept) press(() => follow(kept)); });
  forget.addEventListener('click', async () => { watch += 1; url = ''; await remember(null); tell(true, 'Forgotten here. If the run is still going, it finishes and is billed as usual.'); draw(); });
  storedJob().then((j) => {
    if (!j || busy || kept) return;
    kept = j; tell(true, `${j.name} from an earlier press is not in your world yet. Press Check again.`); draw();
  });
  draw();
  return node;
}
