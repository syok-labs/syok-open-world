// Worlds in the person's OWN Syok storage: their own Worker and their own Cloudflare R2 bucket, through the /v1/store routes the Syok AI
// "Storage" screen already uses (the Syok router's src/mediastore.ts). Pure: the bridge (site/bridge.js) is handed in, so nothing here knows
// an address or a session. Nothing runs by itself: every call follows a press, or a tick the person set.
//   GET /v1/store/usage · GET /v1/store/files · PUT /v1/store/files?folder=&name= (body = the file) · DELETE /v1/store/files/:id
// A kept file is served at <own Worker>/m/<id>.zip with no sign-in: whoever has that address can download it. That is what a link is.

export const SAVES = 'Open World/worlds';
export const LINKS = 'Open World/links';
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
  return { left: Math.max(0, Number(u.quotaBytes) - Number(u.usedBytes)) || 0, quota: Number(u.quotaBytes) || 0, maxFile: Number(u.maxFileBytes) || 0 };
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
const OURS = (f) => f && f.kind !== 'folder' && (f.folder === SAVES || f.folder === LINKS) && /\.zip$/.test(f.name);

/** The worlds and links kept there, newest first. */
export async function list(bridge) {
  const r = await bridge.api('/v1/store/files');
  return (Array.isArray(r.files) ? r.files : []).filter(OURS).map((f) => ({ id: String(f.id), name: nameOf(String(f.name).replace(/(\.world)?( \(\d+\))?\.zip$/, '')), file: String(f.name), size: Number(f.size) || 0, createdAt: Number(f.createdAt) || 0, link: f.folder === LINKS, url: String(f.url ?? '') }))
    .sort((a, b) => b.createdAt - a.createdAt);
}
export async function upload(bridge, { folder, name, bytes }) {
  const res = await bridge.apiRaw(`/v1/store/files?folder=${encodeURIComponent(folder)}&name=${encodeURIComponent(name)}`, { method: 'PUT', headers: { 'Content-Type': 'application/zip' }, body: new Blob([bytes], { type: 'application/zip' }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.file?.id) throw new Error(data.message || `Your storage did not take the file (${res.status}).`);
  return data.file;
}
export async function remove(bridge, id) {
  await bridge.api(`/v1/store/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
/** Saves one world as a new copy. Nothing is ever removed by itself: two different worlds can have the same name. The list has a Delete button. */
export async function saveCopy(bridge, { name, bytes }) {
  return upload(bridge, { folder: SAVES, name: fileName(name), bytes });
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
