// Clip store (browser layer): keeps media files in this browser's own database (IndexedDB) so they are still there after the page is closed.
// Nothing is uploaded. Two stores: "meta" (small records, plus a small picture of the clip) and "data" (the bytes). Rules are in ./src/clips.mjs.
import { clipId, clipMeta, storeErrorText } from './src/clips.mjs';
import { probe } from './media-probe.js';

const DB = 'syok-open-world-clips';
let opening = null;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const r = window.indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('meta', { keyPath: 'id' }); r.result.createObjectStore('data'); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null; }; r.result.onclose = () => { opening = null; }; resolve(r.result); };
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('another tab is holding the storage'));
  }).catch((e) => { opening = null; throw e; });
  return opening;
}
// Runs one transaction; resolves with what `work` asked for once everything is written.
async function run(mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(['meta', 'data'], mode);
    const req = work(t.objectStore('meta'), t.objectStore('data'));
    t.oncomplete = () => resolve(req?.result);
    t.onabort = t.onerror = () => reject(t.error ?? new Error('the write was stopped'));
  });
}

// Ask the browser, once, not to clear the clips when the disk runs low. It may say no; nothing depends on the answer.
let asked = false;
function askToKeep() { if (asked) return; asked = true; try { navigator.storage?.persist?.().catch(() => {}); } catch { /* not offered here */ } }

// Keeps a file. Returns its record. Throws an Error whose message is ready to show.
export async function putClip(blob, name) {
  const base = { id: clipId(crypto.randomUUID()), type: blob.type, name, size: blob.size, createdAt: new Date().toISOString() };
  const checked = clipMeta(base);   // refuses a wrong kind or size before anything is read
  const { poster, ...facts } = await probe(blob, checked);
  if (checked.kind !== 'audio' && !facts.width) throw new Error('This browser cannot open that file, so it was not kept.');
  if (checked.kind === 'audio' && !facts.duration) throw new Error('This browser cannot play that sound, so it was not kept.');
  const meta = { ...clipMeta({ ...base, ...facts }), ...(poster ? { poster } : {}) };
  try { await run('readwrite', (m, d) => { d.put(new Blob([blob], { type: meta.type }), meta.id); m.put(meta); }); }
  catch (e) { throw new Error(storeErrorText(e)); }
  askToKeep();
  return meta;
}
// Only reading must not create the database: a page where nothing was ever kept stores nothing.
async function listAll() {
  if (window.indexedDB.databases && !(await window.indexedDB.databases()).some((d) => d.name === DB)) return [];
  return run('readonly', (m) => m.getAll());
}
// Media only: an imported 3D model is kept beside the clips but is not something a film can play.
export const listClips = async () => (await listAll()).filter((c) => c.kind !== 'model');
export const listModels = async () => (await listAll()).filter((c) => c.kind === 'model');
// Keeps an imported 3D model (already checked, src/glbimport.mjs) under the id that comes from its hash. Returns its record.
export async function putModel(blob, { id, name }) {
  const meta = { id, kind: 'model', type: 'model/gltf-binary', name, size: blob.size, createdAt: new Date().toISOString() };
  try { await run('readwrite', (m, d) => { d.put(new Blob([blob], { type: meta.type }), id); m.put(meta); }); }
  catch (e) { throw new Error(storeErrorText(e)); }
  askToKeep();
  return meta;
}
// The model's bytes, or undefined. Like listing, looking for it never creates the database.
export async function getModelFile(id) {
  if (window.indexedDB.databases && !(await window.indexedDB.databases()).some((d) => d.name === DB)) return undefined;
  return getClipFile(id);
}
export const getClip = (id) => run('readonly', (m) => m.get(id));          // the record, or undefined
export const getClipFile = (id) => run('readonly', (m, d) => d.get(id));   // the bytes as a Blob, or undefined
export const removeClip = (id) => run('readwrite', (m, d) => { m.delete(id); d.delete(id); });
// Downloaded free assets (src/polyhaven.mjs: its keys start "ph-"), a Uint8Array or text each. Only the "data" store is used, so they never
// show up among the clips. Hand these two to createPolyhaven as keepGet and keepPut. Looking for one never creates the database.
export async function putAsset(key, value) {
  try { await run('readwrite', (m, d) => { d.put(value, key); }); }
  catch (e) { throw new Error(storeErrorText(e)); }
  askToKeep();
}
export async function getAsset(key) {
  if (window.indexedDB.databases && !(await window.indexedDB.databases()).some((d) => d.name === DB)) return undefined;
  return getClipFile(key);
}
// A person's own effect files (the effect and its pictures), kept under the hash of their bytes. Only the "data" store is used, so they never
// show up among the clips. Looking for one never creates the database.
export async function putEffectFiles(key, record) {
  try { await run('readwrite', (m, d) => { d.put(record, `fx:${key}`); }); }
  catch (e) { throw new Error(storeErrorText(e)); }
  askToKeep();
}
export async function getEffectFiles(key) {
  if (window.indexedDB.databases && !(await window.indexedDB.databases()).some((d) => d.name === DB)) return undefined;
  return getClipFile(`fx:${key}`);
}
