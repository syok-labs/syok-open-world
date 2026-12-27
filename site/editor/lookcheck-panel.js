// The "Look check" box: what makes the world look fake, one plain sentence each, with a tick and one button that fixes what is ticked.
// The checks and the fixes are ./src/lookcheck.mjs. Nothing changes until a press, one press is one Undo step, and nothing leaves this device.
import { checkLook, planFixes, fixedSentence } from './src/lookcheck.mjs';
import { reportChange, changeNote } from './ai-changes.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const REFRESH_MS = 150;

export function mountLookCheck({ app, say = () => {} }) {
  const box = document.getElementById('look-check-box');
  if (!box) return null;
  const summary = box.querySelector('summary');
  const intro = el('p', { className: 'note', textContent: 'Finds what makes your world look fake. Nothing changes until you press Fix.' });
  const list = el('ul', { id: 'look-check-list', className: 'look-check-list' });
  const fix = el('button', { id: 'look-check-fix', type: 'button', className: 'primary', textContent: 'Fix what is ticked', tip: 'Fixes every ticked line at once; Undo takes it back.' });
  const again = el('button', { id: 'look-check-again', type: 'button', textContent: 'Check again', tip: 'Looks at your world once more.' });
  const status = el('p', { id: 'look-check-status', className: 'note' });
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  box.append(intro, list, el('div', { className: 'bar' }, fix, again), status);

  const unticked = new Set();   // what the person unticked stays unticked when the list is drawn again
  let found = [], timer = 0;
  const level = () => document.getElementById('viewport')?.dataset.finishLevel ?? null;   // what the view draws with (./finish.js)
  const ticked = () => found.filter((f) => f.fix && !unticked.has(f.id)).map((f) => f.id);
  const ready = () => { fix.disabled = !ticked().length; fix.hidden = !found.some((f) => f.fix); };

  function row(f) {
    const words = el('span', {}, el('strong', { textContent: f.what }), el('span', { className: 'note', textContent: f.why }));
    if (!f.fix) return el('li', { className: 'look-check-row' }, el('div', {}, words));
    words.append(el('span', { className: 'look-check-fix-words', textContent: `Fix: ${f.fix.label}` }));
    const tick = el('input', { type: 'checkbox', checked: !unticked.has(f.id), tip: 'Untick this to leave it as it is.' });
    tick.addEventListener('change', () => { if (tick.checked) unticked.delete(f.id); else unticked.add(f.id); ready(); });
    return el('li', { className: 'look-check-row' }, el('label', {}, tick, words));
  }
  function check() {
    found = checkLook(app.nlStore().getWorld(), { level: level() });
    list.replaceChildren(...found.map((f) => { const li = row(f); li.dataset.id = f.id; return li; }));
    status.textContent = found.length ? `${found.length} ${found.length === 1 ? 'thing' : 'things'} to look at.` : 'Nothing looks fake here.';
    ready();
    return found;
  }
  function apply(ids) {
    const plan = planFixes(app.nlStore().getWorld(), ids);
    if (!plan.ops.length) return { ok: false, message: 'There is nothing to fix.' };
    const before = app.nlStore().getWorld();
    const r = app.applyInternal(plan.ops);   // one call is one Undo step
    if (!r.ok) return r;
    const what = reportChange(app, { tool: 'look-check', before });
    if (!what.changed) return { ok: false, message: what.line };
    return { ok: true, message: `${fixedSentence(plan.done)} Undo takes it all back.`, change: what.line };
  }
  fix.addEventListener('click', () => {
    const r = apply(ticked());
    check();
    status.textContent = r.message; say(r);
    changeNote(status, r.change);
  });
  again.addEventListener('click', () => { unticked.clear(); changeNote(status); check(); });

  function open() {
    box.open = true;
    summary.focus();   // focusing opens the page and the panel column that hold the box (./shell.js)
    box.scrollIntoView({ block: 'nearest' });
    return check();
  }
  const close = () => { box.open = false; };
  box.addEventListener('toggle', () => { if (box.open) check(); });
  // the list follows the world (Undo, a new template) while the box is open
  const later = () => { if (!box.open) return; clearTimeout(timer); timer = setTimeout(() => { const said = status.textContent; check(); if (said.startsWith('Fixed')) status.textContent = said; }, REFRESH_MS); };
  app.subscribe(later);
  document.addEventListener('syok:picture-quality', later);
  document.addEventListener('syok:look-check', () => open());
  return { open, close, check };
}
