// Library: one place where every take, whitebox clip, reference and sound lands, with stars, plus saved versions of the world.
// Pure: no DOM, no network, no storage calls of its own. Saving and loading go through an adapter you pass in, shaped like
// window.localStorage (see src/storage.mjs): { get(key), put(key, text), remove?(key) }, each may return a promise.
// Records are small plain objects; the library is a plain JSON value. Every function returns a new library and never changes its input.
import { saveWorld, loadWorld } from './world.mjs';
import { isClipId } from './clips.mjs';

export const FORMAT = 'syok-open-world-library';
export const VERSION = 1;
export const ITEM_TYPES = Object.freeze(['take', 'whitebox', 'reference', 'sound', 'version', 'model']);
export const TYPE_LABELS = Object.freeze({ take: 'Take', whitebox: 'Whitebox clip', reference: 'Reference', sound: 'Sound', version: 'Saved version', model: 'Model' });
export const SORTS = Object.freeze(['newest', 'oldest', 'stars', 'title']);
export const MAX_ITEMS = 2000;
export const MAX_TITLE = 120, MAX_NOTE = 2000, MAX_SOURCE = 500, MAX_TAGS = 20, MAX_TAG = 40, MAX_ID = 80;
export const MAX_PAYLOAD = 1_000_000;          // characters of a saved world inside a "version" record
export const MAX_SAVED_CHARS = 4_000_000;      // what we will hand to a browser store (most allow about 5 million)
export const DEFAULT_KEY = 'syok-open-world-library';
export const WORLD_KIND_PREFIX = 'library_';   // events-layer items of kind library_take, library_whitebox, ... are listed too

export class LibraryError extends Error { constructor(code, message) { super(message); this.name = 'LibraryError'; this.code = code; } }

const isStr = (v) => typeof v === 'string';
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._~-]*$/;
const validDate = (s) => isStr(s) && /^\d{4}-\d{2}-\d{2}T/.test(s) && !Number.isNaN(Date.parse(s));

// Error text for one record, or null when it is fine.
export function checkItem(it) {
  if (!it || typeof it !== 'object' || Array.isArray(it)) return 'a library record must be an object';
  if (!isStr(it.id) || !it.id || it.id.length > MAX_ID || !ID_RE.test(it.id)) return `id must be 1 to ${MAX_ID} letters, digits, dots, dashes or underscores`;
  if (!ITEM_TYPES.includes(it.type)) return `${it.id}: type must be one of ${ITEM_TYPES.join(', ')}`;
  if (!isStr(it.title) || !it.title.trim() || it.title.length > MAX_TITLE) return `${it.id}: the title must be 1 to ${MAX_TITLE} characters`;
  if (!Number.isInteger(it.stars) || it.stars < 0 || it.stars > 5) return `${it.id}: stars must be a whole number from 0 to 5`;
  if (!validDate(it.createdAt)) return `${it.id}: createdAt must be a date like 2026-12-22T10:00:00.000Z`;
  if (it.note !== undefined && (!isStr(it.note) || it.note.length > MAX_NOTE)) return `${it.id}: the note must be text of at most ${MAX_NOTE} characters`;
  if (it.source !== undefined && (!isStr(it.source) || it.source.length > MAX_SOURCE)) return `${it.id}: source must be text of at most ${MAX_SOURCE} characters (a file name, or where you found it)`;
  if (it.tags !== undefined) {
    if (!Array.isArray(it.tags) || it.tags.length > MAX_TAGS || !it.tags.every((t) => isStr(t) && t.trim() && t.length <= MAX_TAG)) return `${it.id}: tags must be at most ${MAX_TAGS} short words`;
  }
  if (it.clip !== undefined && (!isClipId(it.clip) || it.type === 'version')) return `${it.id}: clip must be the id of a kept media file`;
  if (it.payload !== undefined) {
    if (it.type !== 'version') return `${it.id}: only a saved version carries a payload`;
    if (!isStr(it.payload) || it.payload.length > MAX_PAYLOAD) return `${it.id}: the saved world is too big (at most ${MAX_PAYLOAD} characters)`;
  }
  if (it.type === 'version' && it.payload === undefined) return `${it.id}: a saved version must hold its world`;
  return null;
}

export function createLibrary() { return { format: FORMAT, version: VERSION, items: [] }; }

export function validateLibrary(lib) {
  const errors = [];
  if (!lib || typeof lib !== 'object') return ['the library is not an object'];
  if (lib.format !== FORMAT) errors.push(`format must be "${FORMAT}"`);
  if (lib.version !== VERSION) errors.push(`version must be ${VERSION}`);
  if (!Array.isArray(lib.items)) return [...errors, 'items must be a list'];
  if (lib.items.length > MAX_ITEMS) errors.push(`at most ${MAX_ITEMS} records`);
  const seen = new Set();
  for (const it of lib.items) {
    const e = checkItem(it); if (e) errors.push(e);
    else if (seen.has(it.id)) errors.push(`id "${it.id}" is used twice`);
    else seen.add(it.id);
  }
  return errors;
}
const must = (lib) => { const e = validateLibrary(lib); if (e.length) throw new LibraryError('invalid', e[0]); };
const clean = (it) => { const o = { id: it.id, type: it.type, title: it.title.trim(), stars: it.stars, createdAt: it.createdAt }; for (const k of ['note', 'source', 'tags', 'clip', 'payload']) if (it[k] !== undefined) o[k] = k === 'tags' ? [...it[k]] : it[k]; return o; };

function nextId(lib, type) {
  const used = new Set(lib.items.map((i) => i.id));
  let n = 1; while (used.has(`${type}-${n}`)) n++;
  return `${type}-${n}`;
}

// input: { type, title, id?, stars?, note?, source?, tags?, clip?, payload?, createdAt? }. clip = the id of the media file kept for it (src/clips.mjs). Returns { library, id }.
export function addItem(lib, input, now = new Date()) {
  must(lib);
  if (lib.items.length >= MAX_ITEMS) throw new LibraryError('full', `The library is full (${MAX_ITEMS} records). Delete some first.`);
  const it = { stars: 0, createdAt: now.toISOString(), ...input };
  if (it.id === undefined) it.id = nextId(lib, ITEM_TYPES.includes(it.type) ? it.type : 'item');
  const e = checkItem(it); if (e) throw new LibraryError('bad_item', e);
  if (lib.items.some((i) => i.id === it.id)) throw new LibraryError('duplicate', `There is already a record "${it.id}".`);
  return { library: { ...lib, items: [...lib.items, clean(it)] }, id: it.id };
}
export function removeItem(lib, id) {
  must(lib);
  if (!lib.items.some((i) => i.id === id)) throw new LibraryError('not_found', `No record "${id}".`);
  return { ...lib, items: lib.items.filter((i) => i.id !== id) };
}
// patch may change title, stars, note, source, tags. Type, id, date, clip and payload cannot change.
export function updateItem(lib, id, patch) {
  must(lib);
  const cur = lib.items.find((i) => i.id === id);
  if (!cur) throw new LibraryError('not_found', `No record "${id}".`);
  const allowed = ['title', 'stars', 'note', 'source', 'tags'];
  for (const k of Object.keys(patch || {})) if (!allowed.includes(k)) throw new LibraryError('bad_patch', `"${k}" cannot be changed (you can change ${allowed.join(', ')}).`);
  const next = { ...cur, ...patch };
  const e = checkItem(next); if (e) throw new LibraryError('bad_item', e);
  return { ...lib, items: lib.items.map((i) => (i.id === id ? clean(next) : i)) };
}
export const setStars = (lib, id, stars) => updateItem(lib, id, { stars });

// Filter and sort. Never changes the library. query matches title, note, source and tags, ignoring case.
export function listItems(lib, { type = null, minStars = 0, query = '', sort = 'newest' } = {}) {
  must(lib);
  if (type !== null && !ITEM_TYPES.includes(type)) throw new LibraryError('bad_filter', `type must be one of ${ITEM_TYPES.join(', ')}`);
  if (!SORTS.includes(sort)) throw new LibraryError('bad_filter', `sort must be one of ${SORTS.join(', ')}`);
  if (!Number.isInteger(minStars) || minStars < 0 || minStars > 5) throw new LibraryError('bad_filter', 'minStars must be a whole number from 0 to 5');
  const q = String(query).trim().toLowerCase();
  const rows = lib.items.filter((i) => (type === null || i.type === type) && i.stars >= minStars
    && (!q || [i.title, i.note, i.source, ...(i.tags ?? [])].some((s) => isStr(s) && s.toLowerCase().includes(q))));
  const byDate = (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt);
  const cmp = { newest: byDate, oldest: (a, b) => -byDate(a, b), stars: (a, b) => b.stars - a.stars || byDate(a, b), title: (a, b) => a.title.localeCompare(b.title) }[sort];
  return rows.map(clean).sort(cmp);
}

// ---- saved versions: a snapshot of the whole world, kept as a record ----
export function saveVersion(lib, world, title, now = new Date()) {
  let payload; try { payload = saveWorld(world); } catch (e) { throw new LibraryError('bad_world', `This world cannot be saved as a version: ${e.message}`); }
  if (payload.length > MAX_PAYLOAD) throw new LibraryError('too_big', `This world is too big to keep as a version (${payload.length} characters, the limit is ${MAX_PAYLOAD}).`);
  return addItem(lib, { type: 'version', title, payload }, now);
}
export function restoreVersion(lib, id) {
  must(lib);
  const it = lib.items.find((i) => i.id === id);
  if (!it) throw new LibraryError('not_found', `No record "${id}".`);
  if (it.type !== 'version') throw new LibraryError('not_version', `"${id}" is not a saved version.`);
  try { return loadWorld(it.payload); } catch (e) { throw new LibraryError('bad_world', `The saved world in "${id}" cannot be opened: ${e.message}`); }
}

// ---- records kept in the world itself (events layer): items of kind library_<type> ----
// They may carry title, stars, note and source as extra fields; missing ones fall back to the id and zero stars. Read-only view.
export function worldItems(world) {
  const out = [];
  for (const it of world?.layers?.events?.items ?? []) {
    if (!it || !isStr(it.kind) || !it.kind.startsWith(WORLD_KIND_PREFIX)) continue;
    const type = it.kind.slice(WORLD_KIND_PREFIX.length);
    if (!ITEM_TYPES.includes(type) || type === 'version') continue;
    const stars = Number.isInteger(it.stars) && it.stars >= 0 && it.stars <= 5 ? it.stars : 0;
    out.push({ id: it.id, type, title: isStr(it.title) && it.title.trim() ? it.title.trim().slice(0, MAX_TITLE) : it.id, stars, createdAt: validDate(it.createdAt) ? it.createdAt : '1970-01-01T00:00:00.000Z', ...(isStr(it.note) ? { note: it.note.slice(0, MAX_NOTE) } : {}), ...(isStr(it.source) ? { source: it.source.slice(0, MAX_SOURCE) } : {}), from: 'world' });
  }
  return out;
}
// What the Library tab shows: this library's records (from: 'library') then the world's (from: 'world'). A world id the library already has is skipped.
export function combinedItems(lib, world, filter = {}) {
  const mine = listItems(lib, filter).map((i) => ({ ...i, from: 'library' }));
  const have = new Set(mine.map((i) => i.id));
  const probe = { ...createLibrary(), items: worldItems(world).map(({ from, ...i }) => i).filter((i) => !checkItem(i)) };
  const theirs = listItems(probe, filter).filter((i) => !have.has(i.id)).map((i) => ({ ...i, from: 'world' }));
  return [...mine, ...theirs];
}

// ---- text form and the storage adapter ----
export const toJson = (lib) => { must(lib); return JSON.stringify(lib); };
export function fromJson(text) {
  let lib; try { lib = JSON.parse(text); } catch { throw new LibraryError('bad_json', 'The saved library is not readable (it is not valid JSON).'); }
  const e = validateLibrary(lib); if (e.length) throw new LibraryError('invalid', `The saved library is not valid: ${e[0]}`);
  return { ...lib, items: lib.items.map(clean) };
}
function checkAdapter(a) { if (!a || typeof a.get !== 'function' || typeof a.put !== 'function') throw new LibraryError('bad_adapter', 'storage adapter needs get(key) and put(key, text)'); }
export async function saveLibrary(adapter, lib, key = DEFAULT_KEY) {
  checkAdapter(adapter);
  const text = toJson(lib);
  if (text.length > MAX_SAVED_CHARS) throw new LibraryError('too_big', `The library is too big to keep in this browser (${text.length} characters, the limit is ${MAX_SAVED_CHARS}). Delete some saved versions.`);
  await adapter.put(key, text);
  return { chars: text.length };
}
// Nothing stored yet gives an empty library. Damaged text throws (it is never replaced silently).
export async function loadLibrary(adapter, key = DEFAULT_KEY) {
  checkAdapter(adapter);
  const text = await adapter.get(key);
  if (text === null || text === undefined) return createLibrary();
  return fromJson(text);
}
