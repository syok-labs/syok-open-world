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

// ---- what a world or this browser keeps of a sheet. A cast member keeps { look, views, seed, pictures, use? } in its own optional field
// `sheet` (op set_sheet, one Undo step). A prop that is not in the cast is kept in this browser's list (PROPS_KEY). A picture is either a
// file kept in this browser ({ clip: clip id }) or, when its bytes could not be kept, the maker's own web link ({ link }). ----
export const MAX_PICTURES = 6, MAX_PROPS = 60;
export const PROPS_KEY = 'open-world:prop-sheets';
const goodPicture = (p) => !!p && typeof p === 'object' && (isStr(p.clip) ? p.clip.length > 0 && p.clip.length <= 120 && p.link === undefined : isStr(p.link) && /^https:\/\/[\x21-\x7e]{1,500}$/.test(p.link))
  && Object.keys(p).every((k) => k === 'clip' || k === 'link' || (k === 'by' && isStr(p.by) && p.by.length <= 80));
export const pictureId = (p) => p?.clip ?? p?.link ?? '';
// null when valid, else a plain error. `keep` is the object in cast item `sheet` (or the same fields of a prop).
export function checkKeptSheet(keep) {
  if (!keep || typeof keep !== 'object' || Array.isArray(keep)) return 'sheet must be an object';
  const unknown = Object.keys(keep).find((k) => !['look', 'views', 'seed', 'pictures', 'use'].includes(k));
  if (unknown) return `unknown sheet field "${unknown}"`;
  const e = validateSheet({ id: 'x', name: 'x', role: 'x', look: keep.look, views: keep.views, seed: keep.seed, source: 'generated', castIds: [] });
  if (e) return `sheet: ${e}`;
  if (!Array.isArray(keep.pictures) || keep.pictures.length > MAX_PICTURES || !keep.pictures.every(goodPicture)) return `sheet pictures must be a list of at most ${MAX_PICTURES}`;
  if (keep.use !== undefined && !keep.pictures.some((p) => pictureId(p) === keep.use)) return 'sheet "use" must be one of its pictures';
  return null;
}
// Adds a picture at the front and makes it the one in use; the oldest goes when the list is full.
export function withPicture(keep, picture) {
  const id = pictureId(picture);
  return { ...keep, pictures: [picture, ...keep.pictures.filter((p) => pictureId(p) !== id)].slice(0, MAX_PICTURES), use: id };
}
export function withoutPicture(keep, id) {
  const { use, ...rest } = keep, pictures = keep.pictures.filter((p) => pictureId(p) !== id);
  const next = use === id ? pictureId(pictures[0]) : use;
  return { ...rest, pictures, ...(next ? { use: next } : {}) };
}
// The picture Film uses: the chosen one, else the newest, else null.
export const usedPicture = (keep) => keep?.pictures?.find((p) => pictureId(p) === keep.use) ?? keep?.pictures?.[0] ?? null;

// What a cast member is on a sheet. A crowd is many people, so it has none.
export const sheetKindOf = (member) => (member?.kind === 'crowd' ? null : member?.kind === 'vehicle' ? 'prop' : 'character');
// The words a new sheet starts with, from what the world already knows. look: the person's full look (look.mjs castLooks), when there is one.
export function startingLook(member, look) {
  if (member.kind === 'vehicle') return 'A car, plain paint, four wheels.';
  if (member.kind !== 'person') return `A ${String(member.kind).replace(/_/g, ' ')}, natural colours.`;
  if (!look) return 'An adult in everyday clothes.';
  const say = (v) => String(v).replace(/_/g, ' ');
  const bits = [`${say(look.build)} build`, `about ${look.height} m tall`, `${say(look.head)}${look.head === 'bald' ? '' : ` (${colourWord(look.headColour)})`}`,
    `${colourWord(look.top)} top`, `${colourWord(look.bottomColour)} ${look.bottom}`, `${colourWord(look.skin)} skin`, ...(look.carry === 'none' ? [] : [`carries a ${say(look.carry)}`])];
  return `${bits.join(', ')}.`;
}
// The nearest plain colour word for '#rrggbb'.
const WORDS = [['black', 28, 28, 28], ['white', 242, 242, 242], ['grey', 128, 128, 128], ['red', 214, 40, 40], ['orange', 247, 127, 0], ['yellow', 255, 210, 63], ['green', 46, 158, 68],
  ['teal', 15, 139, 141], ['light blue', 110, 198, 255], ['blue', 29, 78, 216], ['dark blue', 34, 48, 79], ['purple', 123, 44, 191], ['pink', 255, 143, 179], ['brown', 110, 70, 40],
  ['tan', 200, 161, 101], ['light', 241, 201, 165], ['medium', 192, 127, 74], ['deep brown', 92, 58, 33]];
export function colourWord(hex) {
  const n = parseInt(String(hex).slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  let best = 'grey', far = Infinity;
  for (const [w, ...v] of WORDS) { const d = v.reduce((t, x, i) => t + (x - c[i]) ** 2, 0); if (d < far) { far = d; best = w; } }
  return best;
}

// The browser's list of prop sheets <-> text. A damaged entry is left out.
export function parseProps(text) {
  let rows; try { rows = JSON.parse(text); } catch { return []; }
  if (!Array.isArray(rows)) return [];
  return rows.filter((r) => r && isStr(r.id) && /^prop-\d{1,9}$/.test(r.id) && isStr(r.name) && r.name.trim() && r.name.length <= MAX_NAME && oneLine(r.name)
    && !checkKeptSheet({ look: r.look, views: r.views, seed: r.seed, pictures: r.pictures, ...(r.use === undefined ? {} : { use: r.use }) })).slice(0, MAX_PROPS);
}
export const nextPropId = (rows) => `prop-${1 + Math.max(0, ...rows.map((r) => Number(r.id.slice(5)) || 0))}`;
