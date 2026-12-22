// Film panel (browser layer): lists one shot per camera of the shoot, lets you pick an engine, shows a cost estimate, and walks a shot through
// Make draft, Approve, Retake and Drop. DOM only: no three.js, no network of any kind. All logic is in ./src/film.mjs.
// "Make draft" ONLY builds the film job package (files, size, engine, prompt text) and shows it. "Send to engine" is disabled and says what is missing.
// Shot states live in this page only (they are not in the world file yet), so they are gone when the page is reloaded.
// Mounts into <div id="film-panel">.
import { shotsFromWorld, transition, canDo, setEngine, setPrompt, buildJobPackage, estimateCost, ENGINES, ENGINE_IDS, DRAFT_SIZE, ENLARGED_SIZE, ESTIMATE_LABEL } from './src/film.mjs';

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const usd = (v) => (v === null ? 'unknown' : `US$${v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '.00')}`);

export function mountFilmPanel({ app, say }) {
  const root = document.getElementById('film-panel');
  if (!root) return;
  const world = () => app.nlStore().getWorld();
  let shots = [], selected = null, retakes = 0, pkg = null;
  const status = el('p', { id: 'film-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  const btn = (id, text, extra = {}) => el('button', { id, type: 'button', textContent: text, ...extra });

  const list = el('ul', { id: 'film-list', className: 'shoot-list' }); list.setAttribute('aria-label', 'Shots');
  const engine = el('select', { id: 'film-engine' }); engine.setAttribute('aria-label', 'Engine');
  for (const id of ENGINE_IDS) engine.append(el('option', { value: id, textContent: ENGINES[id].name }));
  const retakeCount = el('input', { id: 'film-retakes', type: 'number', min: 0, max: 20, step: 1, value: 0 });
  const prompt = el('textarea', { id: 'film-prompt', rows: 3, maxLength: 2000, placeholder: 'Describe the shot (optional). Left empty, a plain prompt is made from the camera name and length.' }); prompt.setAttribute('aria-label', 'Prompt text');
  const estimate = el('p', { id: 'film-estimate', className: 'note' });
  const sizes = el('p', { id: 'film-sizes', className: 'note', textContent: `Drafts are ${DRAFT_SIZE.width} by ${DRAFT_SIZE.height} and approved shots are enlarged to ${ENLARGED_SIZE.width} by ${ENLARGED_SIZE.height}. The height is 544, not 540, because 960 by 544 is the size the video model's first stage works at.` });
  const make = btn('film-make-draft', 'Make draft'), approve = btn('film-approve', 'Approve'), retake = btn('film-retake', 'Retake'), drop = btn('film-drop', 'Drop');
  const send = btn('film-send', 'Send to engine', { disabled: true }); send.setAttribute('aria-disabled', 'true'); send.setAttribute('aria-describedby', 'film-send-missing');
  const missing = el('p', { id: 'film-send-missing', className: 'note' });
  const out = el('pre', { id: 'film-package', className: 'note', hidden: true, tabIndex: 0 });
  const detail = el('div', { id: 'film-detail' },
    el('div', { className: 'bar' }, el('label', { textContent: 'Engine ' }, engine), el('label', { textContent: 'Retakes you expect ' }, retakeCount)),
    el('label', { textContent: 'Prompt text ' }, prompt), estimate,
    el('div', { className: 'bar' }, make, approve, retake, drop, send), missing, out);
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Film: shots to finished video' }),
    el('p', { className: 'note', textContent: 'One shot per camera. Nothing is sent anywhere in this version: Make draft only builds the package that would be sent.' }),
    list, detail, sizes, status));

  const cur = () => shots.find((s) => s.id === selected) ?? null;
  const replace = (s) => { shots = shots.map((x) => (x.id === s.id ? s : x)); };
  function sync() { shots = shotsFromWorld(world(), shots); if (!shots.some((s) => s.id === selected)) { selected = shots[0]?.id ?? null; pkg = null; } }
  function draw() {
    list.replaceChildren(...shots.map((s) => {
      const b = btn(`film-select-${s.id}`, `${s.cameraName}: ${s.seconds} s, ${s.status}${s.takes.length ? `, ${s.takes.length} take${s.takes.length === 1 ? '' : 's'}` : ''}`); b.dataset.id = s.id; b.dataset.status = s.status; b.setAttribute('aria-pressed', String(s.id === selected));
      return el('li', {}, b);
    }));
    root.dataset.shots = String(shots.length);
    const s = cur();
    detail.hidden = !s;
    root.dataset.selected = s?.id ?? ''; root.dataset.status = s?.status ?? '';
    if (!s) return;
    engine.value = s.engine; engine.disabled = !(s.status === 'draft' || s.status === 'retaken');
    if (document.activeElement !== prompt) prompt.value = s.prompt;
    for (const [b, a] of [[make, 'make_draft'], [approve, 'approve'], [retake, 'retake'], [drop, 'drop']]) b.disabled = !canDo(s, a);
    try {
      const e = estimateCost({ seconds: s.seconds, engine: s.engine, retakes });
      estimate.textContent = `${e.allowed ? `${usd(e.lowUsd)} to ${usd(e.highUsd)}` : 'Not possible with this engine'} for ${e.billedSeconds} s of drafts (${ESTIMATE_LABEL}). ${e.notes.slice(1).join(' ')}`;
      estimate.dataset.label = e.label;
    } catch (err) { estimate.textContent = err.message; }
    const m = buildJobPackage(s).send.missing;
    missing.textContent = `Send to engine is off. Missing: ${m.join(' ')}`;
    out.hidden = !pkg || pkg.shotId !== s.id;
    if (!out.hidden) out.textContent = JSON.stringify(pkg, null, 2);
  }
  const act = (action, msg) => {
    const s = cur(); if (!s) return;
    try {
      const n = transition(s, action); replace(n);
      if (action === 'make_draft') { pkg = buildJobPackage(n); tell(true, `${msg} Nothing was sent.`); } else tell(true, msg);
    } catch (err) { tell(false, err.message); }
    draw();
  };
  make.addEventListener('click', () => act('make_draft', 'Draft package built (not sent).'));
  approve.addEventListener('click', () => act('approve', 'Approved. Enlarging is a separate step, not built yet.'));
  retake.addEventListener('click', () => act('retake', 'Marked for retake. Change the prompt or engine, then Make draft.'));
  drop.addEventListener('click', () => act('drop', 'Dropped.'));
  engine.addEventListener('change', () => { const s = cur(); if (!s) return; try { replace(setEngine(s, engine.value)); pkg = null; tell(true, 'Engine changed.'); } catch (e) { tell(false, e.message); } draw(); });
  prompt.addEventListener('input', () => { const s = cur(); if (!s) return; try { replace(setPrompt(s, prompt.value)); } catch (e) { tell(false, e.message); } });
  prompt.addEventListener('change', draw);
  retakeCount.addEventListener('change', () => { const v = Number(retakeCount.value); if (Number.isInteger(v) && v >= 0 && v <= 20) { retakes = v; tell(true, 'Estimate updated.'); } else tell(false, 'Retakes must be a whole number from 0 to 20.'); draw(); });
  list.addEventListener('click', (e) => { const b = e.target.closest('button[data-id]'); if (!b) return; selected = b.dataset.id; pkg = null; draw(); });
  send.addEventListener('click', () => tell(false, 'Sending is not built in this version.'));
  const refresh = () => { try { sync(); draw(); } catch (e) { tell(false, e.message); } };
  app.subscribe(refresh);
  refresh();
}
