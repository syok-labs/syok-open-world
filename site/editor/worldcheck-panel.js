// The "Check my world" box: one button, one summary line, one row for each check. The checks are ./src/worldcheck.mjs.
// Nothing is changed, sent or spent here. Other panels add what they know when asked (the syok:world-facts event).
import { checkWorld, WATCH_LINE, PASSED, PROBLEM } from './src/worldcheck.mjs';
import { usedModels, modelClipId } from './src/glbimport.mjs';
import { getModelFile } from './clipstore.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const REFRESH_MS = 250;

export function mountWorldCheck({ app, go }) {
  const box = document.getElementById('world-check-box');
  if (!box) return null;
  const run = el('button', { id: 'world-check-run', type: 'button', className: 'primary', textContent: 'Check my world', tip: 'Looks at your world again; nothing is changed or spent.' });
  const summary = el('p', { id: 'world-check-summary', role: 'status' }); summary.setAttribute('aria-live', 'polite');
  const list = el('ul', { id: 'world-check-list', className: 'world-check-list' }); list.setAttribute('aria-label', 'World checks');
  const last = el('p', { id: 'world-check-last', className: 'note', textContent: WATCH_LINE });
  box.append(el('div', { className: 'bar' }, run), summary, list, last);

  async function facts() {
    const f = { waits: [] };
    document.dispatchEvent(new CustomEvent('syok:world-facts', { detail: f }));   // the Film and Versions panels fill this in
    await Promise.all(f.waits);
    try {
      const have = [];
      for (const m of usedModels(app.nlStore().getWorld())) if (await getModelFile(modelClipId(m.model.hash))) have.push(m.model.hash);
      f.modelFiles = have;
    } catch { /* storage blocked: the row says Not checked */ }
    f.level = document.getElementById('viewport')?.dataset.finishLevel ?? null;
    return f;
  }
  let turn = 0;
  async function check() {
    const mine = ++turn;
    const known = await facts();
    if (mine !== turn) return null;
    const r = checkWorld(app.nlStore().getWorld(), known);
    list.replaceChildren(...r.rows.map((x) => {
      const li = el('li', { className: 'world-check-row' }, el('strong', { textContent: `${x.verdict}: ${x.title}` }), el('span', { className: 'note', textContent: x.why }));
      li.dataset.id = x.id; li.dataset.verdict = x.verdict;
      if (x.fix && x.verdict !== PASSED) {
        const b = el('button', { type: 'button', textContent: x.verdict === PROBLEM ? 'Fix this' : 'Go there', tip: `Takes you to where you can see to: ${x.title.slice(0, 40).replace(/[.\s]+$/, '')}.` });
        b.addEventListener('click', () => go(x.fix));
        li.append(b);
      }
      return li;
    }));
    summary.textContent = r.summary;
    box.dataset.checked = String((Number(box.dataset.checked) || 0) + 1);
    return r;
  }
  run.addEventListener('click', check);
  box.addEventListener('toggle', () => { if (box.open) check(); });
  // the list follows the world while the box is open, so it is never an old answer
  let timer = 0;
  const later = () => { if (!box.open) return; clearTimeout(timer); timer = setTimeout(check, REFRESH_MS); };
  app.subscribe(later);
  document.addEventListener('syok-film-changed', () => { if (!box.dataset.quiet) later(); });
  return { run: () => { box.open = true; return check(); } };
}
