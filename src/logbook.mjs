/* The logbook of what the AI changed (pure rules, no DOM, no storage calls of its own). Same care as the Activity log (./activity.mjs): the page
   stores the text under LOGBOOK_KEY in this browser only; rows are newest first, at most MAX_ROWS, and rows older than KEEP_DAYS are dropped.
   A row holds the time, the tool (its id and name from the tool book), the sentence the person typed or said, and the change line. Never a
   picture and never a key: anything that looks like one is hidden before it is kept. */
export const LOGBOOK_KEY = 'ai:logbook';
export const MAX_ROWS = 200;
export const KEEP_DAYS = 30;
export const MAX_TEXT = 200;

const DAY = 86400000;
const HIDDEN = '[hidden]';
/* data: addresses (pictures), well known key shapes, and any long unbroken run of letters and digits */
const SECRETS = [/data:[^\s"']+/gi, /\b(?:sk|pk|rk|gsk|xai|hf|ghp|gho|github_pat|AIza|AKIA|ya29|eyJ)[-_A-Za-z0-9.]{12,}/g,
  /\b(?=[A-Za-z0-9_+/=-]*\d)(?=[A-Za-z0-9_+/=-]*[A-Za-z])[A-Za-z0-9_+/=-]{32,}/g];
const clean = (v, max) => {
  if (typeof v !== 'string') return '';
  let t = v;
  for (const re of SECRETS) t = t.replace(re, HIDDEN);
  return t.replace(/\s+/g, ' ').trim().slice(0, max);
};

const isRow = (r) => !!r && typeof r === 'object' && typeof r.id === 'string' && typeof r.tool === 'string' && typeof r.name === 'string'
  && typeof r.sentence === 'string' && typeof r.line === 'string' && typeof r.at === 'string' && Number.isFinite(Date.parse(r.at));
/* only the known fields, cut again, so a damaged or edited store cannot smuggle anything longer in */
const copy = (r) => ({ id: clean(r.id, 60), tool: clean(r.tool, 40), name: clean(r.name, 60), sentence: clean(r.sentence, MAX_TEXT), line: clean(r.line, MAX_TEXT), at: r.at });
const fresh = (rows, now) => (Array.isArray(rows) ? rows : []).filter((r) => isRow(r) && Date.parse(r.at) >= now - KEEP_DAYS * DAY);

/* Stored text to rows. Anything unreadable is an empty list; a damaged or too old row is left out. */
export function parseLogbook(stored, now = Date.now()) {
  let list;
  try { list = JSON.parse(stored); } catch { return []; }
  return fresh(list, now).map(copy).slice(0, MAX_ROWS);
}

let counter = 0;
const defaultId = (now) => `l${now.toString(36)}-${(counter++).toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;

/* A new list with the row on top. A row without a tool or a change line is refused: the same list comes back. */
export function addRow(rows, { tool, name, sentence = '', line } = {}, now = Date.now(), makeId = defaultId) {
  const list = Array.isArray(rows) ? rows : [];
  const row = { id: String(makeId(now)), tool: clean(tool, 40), name: clean(name, 60), sentence: clean(sentence, MAX_TEXT), line: clean(line, MAX_TEXT), at: new Date(now).toISOString() };
  if (!row.tool || !row.name || !row.line) return list;
  return [row, ...fresh(list, now)].slice(0, MAX_ROWS);
}

export const serializeLogbook = (rows) => JSON.stringify((Array.isArray(rows) ? rows : []).filter(isRow).slice(0, MAX_ROWS).map(copy));
export const toolNames = (rows) => [...new Set((Array.isArray(rows) ? rows : []).map((r) => r.name))].sort((a, b) => a.localeCompare(b));
/* An empty name means every tool. */
export const filterByTool = (rows, name) => (Array.isArray(rows) ? rows : []).filter((r) => !name || r.name === name);
