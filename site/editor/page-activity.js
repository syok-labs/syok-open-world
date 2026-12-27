/* Activity page: the history rows of the Activity log (src/activity.mjs), with filters, and below them the saved versions panel that editor.js mounts. No network. */
import { ACTIVITY_KEY, STATUSES, parseLog, filterLog, taskNames } from './src/activity.mjs';
import { dateText } from './src/workspace.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const option = (value, textContent) => el('option', { value, textContent });
const PILL = { Succeeded: 'ok', Failed: 'bad', Started: 'wait' };

export function mountPage({ root, frame }) {
  const task = el('select', { id: 'activity-task', tip: 'Shows only one kind of job.' }); task.setAttribute('aria-label', 'Task');
  const state = el('select', { id: 'activity-state', tip: 'Shows only jobs that succeeded or failed.' }, option('', 'All states'), ...STATUSES.map((s) => option(s, s))); state.setAttribute('aria-label', 'State');
  const days = el('select', { id: 'activity-days', tip: 'Choose how far back to look.' }, option('30', 'Last 30 days'), option('7', 'Last 7 days')); days.setAttribute('aria-label', 'Period');
  const body = el('tbody', { id: 'activity-rows' });
  const table = el('table', {}, el('thead', {}, el('tr', {}, ...['Task', 'Status', 'Operation', 'Created'].map((t) => el('th', { scope: 'col', textContent: t })))), body);
  const empty = el('p', { id: 'activity-empty', className: 'ws-empty' });
  const wrap = el('div', { className: 'ws-table' }, table);

  async function draw() {
    const rows = parseLog(await frame.keep.get(ACTIVITY_KEY));
    const names = taskNames(rows), chosen = names.includes(task.value) ? task.value : '';
    task.replaceChildren(option('', 'All tasks'), ...names.map((n) => option(n, n)));
    task.value = chosen;
    const shown = filterLog(rows, { task: chosen, status: state.value, days: Number(days.value) });
    body.replaceChildren(...shown.map((r) => el('tr', { title: r.detail },
      el('td', { className: 'ws-task', textContent: r.task }),
      el('td', {}, el('span', { className: `ws-pill ${PILL[r.status]}`, textContent: r.status })),
      el('td', { className: 'ws-mono', textContent: r.id }),
      el('td', { textContent: dateText(r.at) }))));
    wrap.hidden = !shown.length;
    empty.hidden = !!shown.length;
    empty.textContent = rows.length ? 'Nothing matches these filters.' : 'Nothing yet. Saving a version, exporting and other jobs you run show up here.';
  }
  for (const s of [task, state, days]) s.addEventListener('change', draw);
  document.addEventListener('syok:activity', draw);
  window.addEventListener('hashchange', () => { if (!root.hidden) draw(); });

  root.prepend(
    el('header', { className: 'ws-head' }, el('h1', { textContent: 'Activity' }),
      el('p', { className: 'ws-sub' }, 'History and saved versions for this world, newest first. Spending across the account is in ', el('a', { href: '#/settings/usage', tip: 'Opens the spending summary.', textContent: 'Usage' }), '.')),
    el('div', { className: 'ws-bar' }, task, state, el('span', { className: 'ws-space' }), days),
    wrap, empty,
    el('p', { id: 'activity-logbook', className: 'ws-note' }, 'What the AI changed in your world is listed in ', el('a', { href: '#/settings/logbook', tip: 'Opens the list of AI changes.', textContent: 'Settings > Logbook' }), '.'),
    el('h2', { textContent: 'Saved versions' }));
  draw();
}
