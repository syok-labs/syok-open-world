// Worlds in the person's OWN Syok storage: their own Worker and their own Cloudflare R2 bucket, through the /v1/store routes the Syok AI
// "Storage" screen already uses (the Syok router's src/mediastore.ts). Pure: the bridge (site/bridge.js) is handed in, so nothing here knows
// an address or a session. Nothing runs by itself: every call follows a press, or a tick the person set.
//   GET /v1/store/usage · GET /v1/store/files · PUT /v1/store/files?folder=&name= (body = the file) · DELETE /v1/store/files/:id
// One request can carry 90 MB, so a bigger file goes block by block, each block sent again if it fails, and the storage joins them:
//   POST /v1/store/parts?folder=&name=&size= · PUT /v1/store/parts/:id/:n · GET /v1/store/parts/:id · POST /v1/store/parts/:id/done · DELETE /v1/store/parts/:id
// A kept file is served at <own Worker>/m/<id>.zip with no sign-in: whoever has that address can download it. That is what a link is.

import { sha256Bytes } from './worldbundle.mjs';

export const SAVES = 'Open World/worlds';
export const LINKS = 'Open World/links';
export const FRIENDS = 'Open World/friends';   // big files for friends building live, deleted when the owner stops sharing
export const BLOCKS_FROM = 24 * 1024 * 1024;   // from this size on a file goes block by block, so a dropped connection costs one block and not the whole file
export const CONFIRM_BYTES = 5 * 1024 * 1024; // a bigger upload shows its size and the room left, and waits for a second press
export const FRAGMENT = '#from=';
const LINK_RE = /^#from=([a-z0-9-]+\.[a-z0-9-]+)\/([rob][a-f0-9]{32})$/;

export const NEEDS = 'Your Syok storage needs a signed-in account with your own Worker and Cloudflare R2 (Syok AI, Storage screen). Until then, download a world file instead.';

/** -> { ok } or { ok:false, signIn, message } */
export async function available(bridge) {
  if (!bridge?.signedIn?.()) return { ok: false, signIn: true, message: 'Sign in to your Syok account to use your own storage. A world file works without it.' };
  await bridge.ready?.();
  return bridge.workerUrl?.() ? { ok: true } : { ok: false, signIn: false, message: NEEDS };
}
export async function usage(bridge) {
  const u = await bridge.api('/v1/store/usage');
  return { left: Math.max(0, Number(u.quotaBytes) - Number(u.usedBytes)) || 0, quota: Number(u.quotaBytes) || 0, maxFile: Math.max(Number(u.maxFileBytes) || 0, Number(u.partsMaxBytes) || 0), blocks: Number(u.partsMaxBytes) > 0 };
}
/** Why a file of this size cannot be kept there, or ''. */
export function tooBig(size, u, words) {
  if (u.maxFile && size > u.maxFile) return `This is ${words(size)}, and one file in your storage can be ${words(u.maxFile)} at most. Download a world file instead.`;
  if (size > u.left) return `This is ${words(size)}, and your storage has ${words(u.left)} left. Delete old files, or download a world file instead.`;
  return '';
}
// A file name the storage keeps unchanged. It drops letters that are not plain Latin ones, so a name with any of those (夜市) travels as its
// letters written in hex after "u8-", and nameOf reads it back: otherwise every such world would be called "world".
const MAX_HEX = 120;   // 40 Chinese letters
export function slug(name) {
  const plain = String(name ?? '').normalize('NFKC').trim(), bare = plain.normalize('NFKD').replace(/\p{M}+/gu, '');
  if (/[^\x00-\x7f]/.test(bare.replace(/[\p{P}\p{S}\p{Z}]/gu, ''))) {
    let hex = '';
    for (const ch of plain) { const h = [...new TextEncoder().encode(ch)].map((b) => b.toString(16).padStart(2, '0')).join(''); if (hex.length + h.length > MAX_HEX) break; hex += h; }
    return `u8-${hex}`;
  }
  return bare.replace(/[^A-Za-z0-9 _-]+/g, ' ').trim().replace(/\s+/g, '-').slice(0, 50).replace(/^-+|-+$/g, '') || 'world';
}
const nameOf = (stem) => {
  const m = /^u8-((?:[0-9a-f]{2}){1,60})$/.exec(stem);
  if (!m) return stem;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(m[1].match(/../g), (h) => parseInt(h, 16))).replace(/[\p{Cc}\p{Cf}]/gu, '') || stem; } catch { return stem; }
};
export const fileName = (name) => `${slug(name)}.world.zip`;
const OURS = (f) => f && f.kind !== 'folder' && (f.folder === SAVES || f.folder === LINKS || f.folder === FRIENDS) && /\.zip$/.test(f.name);

/** The worlds and links kept there, newest first. */
export async function list(bridge) {
  const r = await bridge.api('/v1/store/files');
  return (Array.isArray(r.files) ? r.files : []).filter(OURS).map((f) => ({ id: String(f.id), name: nameOf(String(f.name).replace(/(\.world)?( \(\d+\))?\.zip$/, '')), file: String(f.name), size: Number(f.size) || 0, createdAt: Number(f.createdAt) || 0, link: f.folder === LINKS, friends: f.folder === FRIENDS, url: String(f.url ?? '') }))
    .sort((a, b) => b.createdAt - a.createdAt);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const again = (status) => status === 408 || status === 429 || status >= 500;   // worth another try; anything else is a real no
/** One call, tried up to four times. -> the answer's data. */
async function steady(bridge, path, opts, pause) {
  for (let n = 1; ; n++) {
    let res = null;
    try { res = await bridge.apiRaw(path, opts); } catch (e) { if (n > 3) throw new Error('The connection dropped while sending. Press the same button again to go on from there.'); }
    if (res) {
      const data = await res.json().catch(() => ({}));
      if (res.ok) return data;
      if (n > 3 || !again(res.status)) throw Object.assign(new Error(data.message || `Your storage did not take the file (${res.status}).`), { status: res.status });
    }
    await pause(n * 1500);
  }
}
let broken = null;   // the last upload that STOPPED before its end: { key, id }, so the next press goes on from there. One still running is never in here
/** A big file, block by block, two at a time. progress(sent, total) after each block; halted() true: give it up. -> the kept file */
export async function sendBlocks(bridge, { folder, name, bytes, type = 'application/zip', progress = () => {}, pause = wait, halted = () => false }) {
  const key = `${folder}|${name}|${await sha256Bytes(bytes)}`;
  let up = null;
  const old = broken;
  broken = null;
  if (old?.key === key) up = (await steady(bridge, `/v1/store/parts/${old.id}`, { method: 'GET' }, pause).catch(() => null))?.upload ?? null;
  else if (old) await bridge.apiRaw(`/v1/store/parts/${old.id}`, { method: 'DELETE' }).catch(() => {});
  up ??= (await steady(bridge, `/v1/store/parts?folder=${encodeURIComponent(folder)}&name=${encodeURIComponent(name)}&size=${bytes.length}`, { method: 'POST', headers: { 'Content-Type': type } }, pause)).upload;
  if (!up || !/^r[a-f0-9]{32}$/.test(up.id) || !(up.partBytes > 0) || up.parts !== Math.ceil(bytes.length / up.partBytes)) throw new Error('Your storage gave an answer this page does not understand.');
  const giveUp = async () => { await bridge.apiRaw(`/v1/store/parts/${up.id}`, { method: 'DELETE' }).catch(() => {}); throw new Error('Stopped.'); };
  const done = new Set(up.done ?? []), todo = Array.from({ length: up.parts }, (_, i) => i + 1).filter((n) => !done.has(n));
  const part = (n) => bytes.subarray((n - 1) * up.partBytes, n * up.partBytes);
  let sent = [...done].reduce((a, n) => a + part(n).length, 0), stop = false;
  progress(sent, bytes.length);
  const lane = async () => {
    while (todo.length && !stop && !halted()) {
      const n = todo.shift();
      try { await steady(bridge, `/v1/store/parts/${up.id}/${n}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: new Blob([part(n)]) }, pause); } catch (e) { stop = true; throw e; }
      sent += part(n).length; progress(sent, bytes.length);
    }
  };
  const ends = await Promise.allSettled([lane(), lane()]), bad = ends.find((e) => e.status === 'rejected');
  if (halted()) await giveUp();
  if (bad) { broken = { key, id: up.id }; throw bad.reason; }
  let file;
  try { ({ file } = await steady(bridge, `/v1/store/parts/${up.id}/done`, { method: 'POST' }, pause)); } catch (e) { broken = { key, id: up.id }; throw e; }
  if (!file?.id) throw new Error('Your storage gave an answer this page does not understand.');
  return file;
}
/** Keeps one file, in one request or block by block. blocks: whether this storage takes blocks (usage() says). */
export async function upload(bridge, { folder, name, bytes, blocks = false, progress, pause, halted }) {
  if (blocks && bytes.length > BLOCKS_FROM) return sendBlocks(bridge, { folder, name, bytes, progress, pause, halted });
  const res = await bridge.apiRaw(`/v1/store/files?folder=${encodeURIComponent(folder)}&name=${encodeURIComponent(name)}`, { method: 'PUT', headers: { 'Content-Type': 'application/zip' }, body: new Blob([bytes], { type: 'application/zip' }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.file?.id) throw new Error(data.message || `Your storage did not take the file (${res.status}).`);
  return data.file;
}
export async function remove(bridge, id) {
  await bridge.api(`/v1/store/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
/** Saves one world as a new copy. Nothing is ever removed by itself: two different worlds can have the same name. The list has a Delete button. */
export async function saveCopy(bridge, { name, bytes, ...how }) {
  return upload(bridge, { ...how, folder: SAVES, name: fileName(name), bytes });
}

/** The part of a share address that names a kept file. */
export function linkFragment(workerName, id) {
  const f = `${FRAGMENT}${workerName}/${id}`;
  return LINK_RE.test(f) ? f : null;
}
/** "#from=…" -> the one address it can mean, or null. Only a workers.dev address of a person's Worker, only a stored file. */
export function linkTarget(hash) {
  const m = LINK_RE.exec(typeof hash === 'string' ? hash : '');
  // put together in pieces, as site/bridge.js does: the shipped files hold no address as a whole, and this one is only ever a person's Worker
  return m ? 'https:' + '//' + `${m[1]}.workers.dev/m/${m[2]}.zip` : null;
}
