// Character / prop reference sheets: a record tied to cast ids (cast.mjs) plus the PROMPT TEXT for an image model.
// Pure and deterministic: no network, no DOM, no dependencies. The prompt is only text; nothing here calls a model.
// Record: { id, name, role, look, views: [view names], seed: integer 0..2^32-1, source: 'generated'|'uploaded'|'hand_made', castIds: [cast ids], kind?: 'character'|'prop' }
export const SHEET_SOURCES = ['generated', 'uploaded', 'hand_made'];
export const SHEET_KINDS = ['character', 'prop'];
export const VIEWS = ['front', 'front-three-quarter', 'side', 'back-three-quarter', 'back', 'top', 'face-closeup'];
export const DEFAULT_VIEWS = ['front', 'side', 'back'];
export const MAX_TEXT = 600, MAX_NAME = 60, MAX_CAST_IDS = 20;
const isStr = (v) => typeof v === 'string';
const oneLine = (s) => !/[\r\n]/.test(s);

// null when valid, else a plain error. castList (optional): the world's cast items; every castId must exist in it.
export function validateSheet(s, castList) {
  if (!s || typeof s !== 'object') return 'sheet is not an object';
  if (!isStr(s.id) || !s.id) return 'sheet needs a non-empty string id';
  if (!isStr(s.name) || !s.name.trim() || s.name.length > MAX_NAME || !oneLine(s.name)) return `name must be one line of 1..${MAX_NAME} characters`;
  if (s.kind !== undefined && !SHEET_KINDS.includes(s.kind)) return `kind must be one of ${SHEET_KINDS.join(', ')}`;
  if (!isStr(s.role) || !s.role.trim() || s.role.length > MAX_NAME || !oneLine(s.role)) return `role must be one line of 1..${MAX_NAME} characters`;
  if (!isStr(s.look) || !s.look.trim() || s.look.length > MAX_TEXT) return `look must be a description of 1..${MAX_TEXT} characters`;
  if (!Array.isArray(s.views) || !s.views.length) return 'views must be a non-empty list';
  if (!s.views.every((v) => VIEWS.includes(v))) return `views must be from: ${VIEWS.join(', ')}`;
  if (new Set(s.views).size !== s.views.length) return 'views must not repeat';
  if (!Number.isInteger(s.seed) || s.seed < 0 || s.seed > 4294967295) return 'seed must be an integer 0..4294967295';
  if (!SHEET_SOURCES.includes(s.source)) return `source must be one of ${SHEET_SOURCES.join(', ')}`;
  if (!Array.isArray(s.castIds) || s.castIds.length > MAX_CAST_IDS || !s.castIds.every((c) => isStr(c) && c)) return `castIds must be a list of at most ${MAX_CAST_IDS} cast ids`;
  if (new Set(s.castIds).size !== s.castIds.length) return 'castIds must not repeat';
  if (castList !== undefined) {
    const ids = new Set(castList.map((c) => c.id));
    for (const c of s.castIds) if (!ids.has(c)) return `castIds: no cast member "${c}"`;
  }
  return null;
}

export function makeSheet(input, castList) {
  const s = { kind: 'character', views: [...DEFAULT_VIEWS], seed: 0, source: 'generated', castIds: [], ...input };
  const e = validateSheet(s, castList);
  if (e) throw new Error(e);
  return s;
}

const VIEW_TEXT = { front: 'front view', 'front-three-quarter': 'front three-quarter view', side: 'side profile view', 'back-three-quarter': 'back three-quarter view', back: 'back view', top: 'top-down view', 'face-closeup': 'face close-up' };

// Deterministic reference-sheet prompt: same record, same text. Throws on an invalid record.
export function buildSheetPrompt(sheet) {
  const e = validateSheet(sheet);
  if (e) throw new Error(e);
  const what = sheet.kind === 'prop' ? 'prop' : 'character';
  const look = sheet.look.trim().replace(/\s+/g, ' ');
  const views = sheet.views.map((v) => VIEW_TEXT[v]).join(', ');
  return [
    `Reference sheet of one ${what}: ${sheet.name.trim()}, ${sheet.role.trim()}.`,
    `Look: ${look}`,
    `Show the same ${what} in ${sheet.views.length} ${sheet.views.length === 1 ? 'view' : 'views'}, side by side in this order: ${views}.`,
    'Plain neutral grey background, even soft lighting, full body visible in every view, identical proportions, colours and details in every view, no text, no logos, no extra people or objects.',
    `Seed: ${sheet.seed}.`
  ].join('\n');
}
