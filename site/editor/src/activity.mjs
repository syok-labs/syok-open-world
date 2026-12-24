/* Activity log (pure rules, no DOM, no storage calls of its own). The frame stores the text under ACTIVITY_KEY through the same
   browser-store adapter the editor uses for Save. Rows are newest first, at most MAX_ROWS, and rows older than KEEP_DAYS are dropped on write. */
export const ACTIVITY_KEY = 'activity:log';
export const MAX_ROWS = 500;
export const KEEP_DAYS = 30;
export const STATUSES = Object.freeze(['Started', 'Succeeded', 'Failed']);

const DAY = 86400000;
const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const timeOf = (row) => Date.parse(row.at);
const isRow = (r) => !!r && typeof r === 'object' && typeof r.id === 'string' && typeof r.task === 'string' && typeof r.detail === 'string'
  && typeof r.route === 'string' && typeof r.at === 'string' && STATUSES.includes(r.status) && Number.isFinite(Date.parse(r.at));
const copy = (r) => ({ id: r.id, task: r.task, status: r.status, detail: r.detail, route: r.route, at: r.at });

/* Stored text to rows. Anything unreadable is an empty list; a damaged row is left out. */
export function parseLog(stored) {
  let list;
  try { list = JSON.parse(stored); } catch { return []; }
  return Array.isArray(list) ? list.filter(isRow).map(copy).slice(0, MAX_ROWS) : [];
}

let counter = 0;
const defaultId = (now) => `a${now.toString(36)}-${(counter++).toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;

/* A new list with the row on top. A row without a task or with an unknown status is refused: the same list comes back. */
export function addEntry(rows, { task, status, detail = '', route = '' } = {}, now = Date.now(), makeId = defaultId) {
  const list = Array.isArray(rows) ? rows : [];
  const name = text(task, 80);
  if (!name || !STATUSES.includes(status)) return list;
  const row = { id: String(makeId(now)), task: name, status, detail: text(detail, 300), route: text(route, 40), at: new Date(now).toISOString() };
  const oldest = now - KEEP_DAYS * DAY;
  return [row, ...list.filter((r) => isRow(r) && timeOf(r) >= oldest)].slice(0, MAX_ROWS);
}

/* task and status match exactly; an empty value means all. days keeps rows from the last N days. */
export function filterLog(rows, { task, status, days, now = Date.now() } = {}) {
  const oldest = Number.isFinite(days) && days > 0 ? now - days * DAY : -Infinity;
  return (Array.isArray(rows) ? rows : []).filter((r) => (!task || r.task === task) && (!status || r.status === status) && timeOf(r) >= oldest);
}

export const serializeLog = (rows) => JSON.stringify((Array.isArray(rows) ? rows : []).filter(isRow).slice(0, MAX_ROWS).map(copy));

export const taskNames = (rows) => [...new Set((Array.isArray(rows) ? rows : []).map((r) => r.task))].sort((a, b) => a.localeCompare(b));
