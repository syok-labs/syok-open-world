// The browser side of the "everything" world file (./src/worldbundle.mjs): gathering a world's imported models and captured scan from this
// browser, and opening such a file again. Used by Download world file, Versions, Share and My Syok storage.
// The scan is the file the Captured panel holds in this visit (its `splatFile`, and `splatKey`: which scan that is); this file does not read or change how that panel keeps it.
import { buildBundle, readBundle, wantedFiles, scanItem, sizeWords, carriedWords } from './src/worldbundle.mjs';
import { splatKeyOf } from './src/splatlayer.mjs';
import { modelClipId } from './src/glbimport.mjs';
import { mayLeave, leavingNote, fabModels } from './src/leaving.mjs';
import { missingFabText } from './src/fab-refs.mjs';
import { getModelFile } from './clipstore.js';
import { keepModel } from './clip-keeper.js';

const panel = () => document.getElementById('captured-panel');

/** The scan file for this world if the page holds it now, else null. Two different scans can have one file name, so the format and the number
 * of points must match too: another world's scan never goes into this world's file, link or friends' pages. */
export function scanFile(world) {
  const item = scanItem(world), root = panel(), f = root?.splatFile;
  return item && f && f.name === item.fileName && root.splatKey === splatKeyOf(item) ? f : null;
}
/** way: where the file is going (./src/leaving.mjs WAYS): it decides which model files may go. team: the person's tick for a link. */
export async function gather(world, way, { team = false } = {}) {
  const want = wantedFiles(world), models = [], missing = [], kept = [], left = [];
  for (const m of want.models) {
    const blob = await getModelFile(modelClipId(m.hash)).catch(() => undefined);
    if (!blob) { missing.push(m.name); continue; }
    const bytes = new Uint8Array(await blob.arrayBuffer()), may = mayLeave(way, { world, hash: m.hash, bytes, team });
    if (!may.send) { left.push(m.name); continue; }
    if (may.fab) kept.push(m.name);
    models.push({ name: m.name, bytes });
  }
  let scan = null;
  if (want.scan) {
    const f = scanFile(world);
    if (f) scan = { ...want.scan, bytes: new Uint8Array(await f.arrayBuffer()) }; else missing.push(want.scan.name);
  }
  return { models, scan, missing, note: leavingNote(way, { kept, left }) };
}
export const missingWords = (missing) => (missing.length ? ` Not in it, because this browser does not hold ${missing.length === 1 ? 'the file' : 'these files'} now: ${missing.join(', ')}.` : '');
/** -> { bytes, words, missing, note } : note = what to add to the line shown, about models that may not be passed on. */
export async function bundleOf(world, way, options) {
  const got = await gather(world, way, options);
  return { bytes: await buildBundle(world, got), words: carriedWords(got.models.length, got.scan), missing: got.missing, note: got.note };
}
export function download(bytes, name, type = 'application/zip') {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
/** How many more bytes this browser says it can keep, or null when it does not say. */
export async function browserRoom() {
  try { const e = await navigator.storage.estimate(); return Number.isFinite(e.quota) ? Math.max(0, e.quota - (e.usage ?? 0)) : null; } catch { return null; }
}
const keeping = (app) => ({ get: (k) => app.keepGet(k), put: async (k, v) => { if (!(await app.keepPut(k, v))) throw new Error('This browser did not let the page save the Library.'); } });
export async function keepModelFile(app, hash, name, bytes) {
  await keepModel(keeping(app), { blob: new Blob([bytes]), id: modelClipId(hash), name });
}

/** Hands a scan to the Captured panel, the same way picking the file does. The world already names it, so nothing in the world changes. */
export async function showScan(app, scan) {
  const root = panel(), input = document.getElementById('captured-file'), item = app.captured?.();
  if (!root || !input || !item) return false;   // no 3D drawing here, so there is no Captured panel to hand it to
  const source = document.getElementById('captured-source'), licence = document.getElementById('captured-licence');
  if (source && item.credit) source.value = item.credit.source ?? source.value;
  if (licence && item.credit) licence.value = item.credit.licence ?? licence.value;
  const list = new DataTransfer();
  list.items.add(new File([scan.bytes], scan.name));
  input.files = list.files;
  root.dataset.state = 'reading';
  input.dispatchEvent(new Event('change'));
  for (let i = 0; i < 600 && root.dataset.state === 'reading'; i++) await new Promise((r) => setTimeout(r, 100));
  return root.dataset.state === 'ready';
}

/** Opens the bytes of a world file with everything in it. Nothing is opened unless the whole file is good. -> { ok, message } */
export async function openBundle(app, bytes, { remix = false } = {}) {
  let got;
  try { got = await readBundle(bytes); } catch (e) { return { ok: false, message: e.message }; }
  const need = got.models.reduce((n, m) => n + m.bytes.length, 0), room = await browserRoom();
  if (room !== null && need > room) return { ok: false, message: `This world's models need ${sizeWords(need)} and this browser has ${sizeWords(room)} left, so it was not opened. Delete old files in the Library first.` };
  try { for (const m of got.models) await keepModelFile(app, m.hash, m.name, m.bytes); }
  catch (e) { return { ok: false, message: `${e.message} The world was not opened.` }; }
  if (remix && !String(got.world.name).endsWith(' (remix)')) got.world.name = `${got.world.name} (remix)`;
  const done = app.openWorld(got.world);
  if (!done.ok) return done;
  document.dispatchEvent(new CustomEvent('syok:library'));
  let scanWords = '';
  if (got.scan) scanWords = (await showScan(app, got.scan)) ? '' : ' The captured scan could not be drawn here.';
  const carried = carriedWords(got.models.length, got.scan);
  // a Fab model whose file did not come and is not here already gets its own sentence, not "this browser does not hold"
  const fabs = fabModels(got.world), lacking = [];
  for (const [hash, name] of fabs) if (!got.models.some((m) => m.hash === hash) && !(await getModelFile(modelClipId(hash)).catch(() => undefined))) lacking.push(name);
  const gone = got.missing.filter((n) => ![...fabs.values()].includes(n));
  return { ok: true, message: `${done.message}${carried ? ` It came with ${carried}.` : ''}${scanWords}${missingWords(gone)}${lacking.map((n) => ` ${missingFabText(n)}`).join('')}` };
}
