// World versions: up to MAX_VERSIONS named snapshots of the whole world, kept on this device only.
// Pure: no DOM, no network, no storage calls of its own. The panel passes the stored text in and writes the text back through the same
// storage the editor already uses for Save (app.keepGet / keepPut / keepRemove). Every entry is checked again on read, so corrupt or
// hostile stored text is ignored entry by entry and never thrown on.
// Never kept: keys, tokens, or links that expire. A world that holds any of those is refused when saved, and an entry that holds one is ignored when read.
import { validateWorld, LAYERS } from './world.mjs';

export const VERSIONS_FORMAT = 'syok-open-world-versions';
export const VERSIONS_VERSION = 1;
export const VERSIONS_NAME = 'world-versions';
export const MAX_VERSIONS = 20, MAX_NAME = 80, MAX_WORLD_CHARS = 300000, MAX_TOTAL_CHARS = 1500000;
const ID_RE = /^v-[0-9]{1,6}$/;
// Things that must never sit in a kept copy: Alibaba temporary links, signed query strings, tokens, router keys (syk_) and provider keys (sk-).
const SECRET_RE = /oss:\/\/|[?&](?:x-amz-signature|signature|expires|access_token|token|api_key|key)=|\bsyk_[A-Za-z0-9]{8,}|\bsk-[A-Za-z0-9_-]{16,}|bearer\s+[A-Za-z0-9._-]{16,}/i;

export class VersionsError extends Error { constructor(code, message) { super(message); this.name = 'VersionsError'; this.code = code; } }
const fail = (code, message) => { throw new VersionsError(code, message); };

export const createVersions = () => ({ format: VERSIONS_FORMAT, version: VERSIONS_VERSION, versions: [] });

const cleanName = (name) => {
  const n = typeof name === 'string' ? name.trim() : '';
  if (n.length < 1 || n.length > MAX_NAME) fail('bad_name', `A version name must be 1 to ${MAX_NAME} characters.`);
  return n;
};
// One stored entry checked; the cleaned entry, or null to ignore it.
function checkEntry(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
  if (typeof e.id !== 'string' || !ID_RE.test(e.id) || typeof e.name !== 'string' || e.name.trim().length < 1 || e.name.length > MAX_NAME) return null;
  if (typeof e.savedAt !== 'string' || e.savedAt.length > 40 || Number.isNaN(Date.parse(e.savedAt))) return null;
  let text; try { text = JSON.stringify(e.world); } catch { return null; }
  if (typeof text !== 'string' || text.length > MAX_WORLD_CHARS || SECRET_RE.test(text)) return null;
  try { if (validateWorld(e.world).length) return null; } catch { return null; }
  return { id: e.id, name: e.name.trim(), savedAt: e.savedAt, world: JSON.parse(text) };
}

// Stored text to a store. Returns { store, ignored, damaged }: damaged is true when the text as a whole is unusable (then the store is empty).
export function parseVersions(raw) {
  const empty = { store: createVersions(), ignored: 0, damaged: false };
  if (raw === null || raw === undefined || raw === '') return empty;
  const bad = { store: createVersions(), ignored: 0, damaged: true };
  if (typeof raw !== 'string' || raw.length > MAX_TOTAL_CHARS) return bad;
  let data; try { data = JSON.parse(raw); } catch { return bad; }
  if (!data || typeof data !== 'object' || data.format !== VERSIONS_FORMAT || data.version !== VERSIONS_VERSION || !Array.isArray(data.versions)) return bad;
  const seen = new Set(), versions = []; let ignored = 0;
  for (const e of data.versions) {
    const c = checkEntry(e);
    if (!c || seen.has(c.id) || versions.length >= MAX_VERSIONS) { ignored += 1; continue; }
    seen.add(c.id); versions.push(c);
  }
  return { store: { ...createVersions(), versions }, ignored, damaged: false };
}

// Store to text for the storage; null when there is nothing to keep (the caller then removes the stored text).
export function serializeVersions(store) {
  if (!store || !Array.isArray(store.versions)) fail('bad_store', 'Not a versions store.');
  if (store.versions.length === 0) return null;
  const text = JSON.stringify({ format: VERSIONS_FORMAT, version: VERSIONS_VERSION, versions: store.versions });
  if (text.length > MAX_TOTAL_CHARS) fail('too_big', `Your saved versions would take ${text.length} characters, more than the ${MAX_TOTAL_CHARS} this device store is given. Delete a version first.`);
  return text;
}

// A snapshot of this world under a name. Refuses when full (20), when the world is invalid or too big, or when it holds a key, token or expiring link.
export function saveVersion(store, world, name, now = new Date()) {
  const n = cleanName(name);
  if (store.versions.length >= MAX_VERSIONS) fail('full', `You already keep ${MAX_VERSIONS} versions. Delete one first.`);
  const errors = validateWorld(world);
  if (errors.length) fail('bad_world', `This world cannot be saved as a version: ${errors[0]}`);
  const text = JSON.stringify(world);
  if (text.length > MAX_WORLD_CHARS) fail('too_big', `This world is too big to keep as a version (${text.length} characters, the limit is ${MAX_WORLD_CHARS}).`);
  if (SECRET_RE.test(text)) fail('secret', 'This world holds something that looks like a key, a token or a link that expires, so it was not kept.');
  const id = `v-${store.versions.reduce((m, v) => Math.max(m, Number(v.id.slice(2))), 0) + 1}`;
  const next = { ...store, versions: [...store.versions, { id, name: n, savedAt: now.toISOString(), world: JSON.parse(text) }] };
  serializeVersions(next);   // throws when the total would not fit
  return { store: next, id };
}

export function deleteVersion(store, id) {
  if (!store.versions.some((v) => v.id === id)) fail('not_found', `No saved version "${id}".`);
  return { ...store, versions: store.versions.filter((v) => v.id !== id) };
}

// The saved world, as a fresh copy. The panel hands it to app.restoreWorld, which replaces the world as ONE undo step.
export function restoreVersion(store, id) {
  const v = store.versions.find((x) => x.id === id);
  if (!v) fail('not_found', `No saved version "${id}".`);
  return JSON.parse(JSON.stringify(v.world));
}

const count = (w) => LAYERS.reduce((n, l) => n + (w.layers[l]?.items?.length ?? 0), 0);
// Newest first, for a list.
// captured: the metadata of the captured place kept in that version (file name, scale, whether the scale was set and the ground levelled), or null. The splat file itself is never kept.
const capturedOf = (w) => { const it = (w.layers.ground?.items ?? []).find((x) => x && x.kind === 'splat'); return it ? { fileName: it.fileName, scale: it.scale, scaleSet: !!it.scaleSet, levelled: !!it.levelled } : null; };
export function listVersions(store) {
  return [...store.versions].reverse().map((v) => ({ id: v.id, name: v.name, savedAt: v.savedAt, items: count(v.world), captured: capturedOf(v.world) }));
}
export const capturedText = (c) => (c ? ` Captured place "${c.fileName}": scale ${c.scale}${c.scaleSet ? '' : ' (not checked)'}, ${c.levelled ? 'levelled' : 'not levelled'}. The splat file is not kept in a version.` : '');

// ---- what changed between two worlds ----
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const samePos = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-6);
const index = (w) => { const m = new Map(); for (const l of LAYERS) for (const it of w.layers[l]?.items ?? []) m.set(`${l}/${it.id}`, it); return m; };
const isCam = (key, it) => key.startsWith('shoot/') && it.kind === 'camera';
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Compares two worlds (from `a` to `b`). Objects are every item of every layer except cameras. moved = the position changed; edited = something else changed.
// Cameras are counted on their own: added, removed, changed (any field, a move included).
export function diffWorlds(a, b) {
  const A = index(a), B = index(b);
  const d = { added: 0, removed: 0, moved: 0, edited: 0, camerasAdded: 0, camerasRemoved: 0, camerasChanged: 0 };
  for (const [k, it] of B) { if (!A.has(k)) d[isCam(k, it) ? 'camerasAdded' : 'added'] += 1; }
  for (const [k, it] of A) {
    if (!B.has(k)) { d[isCam(k, it) ? 'camerasRemoved' : 'removed'] += 1; continue; }
    const nb = B.get(k);
    const movedOnly = !samePos(it.position, nb.position), rest = same({ ...it, position: 0 }, { ...nb, position: 0 });
    if (rest && !movedOnly) continue;                 // identical, or a position difference too small to matter
    if (isCam(k, it)) d.camerasChanged += 1;
    else if (movedOnly) d.moved += 1;
    else d.edited += 1;
  }
  d.nameChanged = a.name !== b.name;
  const parts = [];
  if (d.added) parts.push(`${plural(d.added, 'object', 'objects')} added`);
  if (d.removed) parts.push(`${plural(d.removed, 'object', 'objects')} removed`);
  if (d.moved) parts.push(`${plural(d.moved, 'object', 'objects')} moved`);
  if (d.edited) parts.push(`${plural(d.edited, 'object', 'objects')} edited`);
  const cams = [];
  if (d.camerasAdded) cams.push(`${d.camerasAdded} added`);
  if (d.camerasRemoved) cams.push(`${d.camerasRemoved} removed`);
  if (d.camerasChanged) cams.push(`${d.camerasChanged} changed`);
  if (cams.length) parts.push(`cameras: ${cams.join(', ')}`);
  if (d.nameChanged) parts.push('world renamed');
  d.summary = parts.length ? parts.join('; ') : 'No differences.';
  return d;
}
