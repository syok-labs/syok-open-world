// Free 3D models from Sketchfab (sketchfab.com): searching, signing in and downloading. What each part does: docs/sketchfab.md.
// Pure: no DOM, no storage and no network of its own. createSketchfab is handed the function that gets an address and the ones that keep the
// sign-in, so tests stand in for the service. Every message below is made here from fixed words: none can carry the sign-in token.
import { SKETCHFAB, isModelId, cleanText, modelPage, checkSketchfabOrigin, creditLine, MAX_AUTHOR, MAX_TITLE } from './sketchfab-refs.mjs';
import { parseGlb, writeGlb, readModel, tooBigText, MAX_MODEL_BYTES, MAX_TRIANGLES } from './glbimport.mjs';

export * from './sketchfab-refs.mjs';

// THE ONE VALUE TO FILL IN: the client ID Sketchfab gives for this app (docs/sketchfab.md). While it is empty, the page shows no Sketchfab tab.
export const CLIENT_ID = '';
export const isReady = () => CLIENT_ID !== '';

const SCHEME = 'https:';
export const HOSTS = Object.freeze({ api: 'api.sketchfab.com', site: 'sketchfab.com', media: 'sketchfab-prod-media.s3.amazonaws.com' });
// The hosts the page reads bytes from, so they are on its connect-src list.
export const CONNECT_HOSTS = Object.freeze(['*.' + HOSTS.site, HOSTS.media]);
export const PAGE_SIZE = 24;
const WORDS_MAX = 100, TIMEOUT_MS = 180_000, STATE = /^[0-9a-f]{32}$/, TOKEN = /^[A-Za-z0-9._~+\/=-]{8,512}$/;
const LABELS = Object.freeze({ by: 'CC Attribution', cc0: 'CC0 Public Domain' });

export const MESSAGES = Object.freeze({
  refused: 'Sketchfab did not connect. Press Connect Sketchfab to try again.',
  connectFirst: 'Connect Sketchfab first, then pick the model again.',
  signInAgain: 'Your Sketchfab sign-in has ended. Press Connect Sketchfab to sign in again.',
  forbidden: 'Sketchfab does not allow your account to download this model.',
  gone: 'Sketchfab no longer has that model.',
  busy: 'Sketchfab is busy. Wait a minute and try again.',
  offline: 'Sketchfab could not be reached. Check your internet connection and try again.',
  bad: 'Sketchfab did not answer properly. Try again in a moment.',
  stopped: 'The download from Sketchfab stopped part way. Try again.',
  notKept: 'This browser did not let the page keep your Sketchfab sign-in.',
});
export const statusText = (status) => (status === 401 ? MESSAGES.signInAgain : status === 403 ? MESSAGES.forbidden
  : status === 404 ? MESSAGES.gone : status === 429 ? MESSAGES.busy : MESSAGES.bad);

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const plainAddress = (url) => {
  if (typeof url !== 'string') return null;
  try { const u = new URL(url); return u.protocol === SCHEME && !u.port && !u.username && !u.password ? u : null; } catch { return null; }
};
const ownHost = (host) => host === HOSTS.site || host.endsWith('.' + HOSTS.site);
// A file may come only from a host ending in .sketchfab.com, or from the one storage host.
export const allowedDownloadUrl = (url) => { const u = plainAddress(url); return !!u && (u.hostname.endsWith('.' + HOSTS.site) || u.hostname === HOSTS.media); };
export const hostRefusedText = (url) => {
  let host = '';
  try { host = new URL(url).hostname.slice(0, 100); } catch { /* not an address */ }
  return `Sketchfab sent the download to ${host || 'an address that cannot be read'}, which this page does not trust, so nothing was downloaded.`;
};

export function searchUrl(words, licence, count = PAGE_SIZE) {
  if (!Object.hasOwn(LABELS, licence)) throw new Error('unknown licence');
  const q = encodeURIComponent(String(words ?? '').trim().slice(0, WORDS_MAX).toWellFormed());
  return SCHEME + '//' + HOSTS.api + `/v3/search?type=models&q=${q}&downloadable=true&count=${count}&license=${licence}`;
}

const noAi = (tag) => [tag?.slug, tag?.name].some((t) => typeof t === 'string' && t.toLowerCase().replace(/[^a-z]/g, '') === 'noai');
// The smallest picture at least 200 wide, else the widest; only from Sketchfab's own hosts.
function thumbOf(images) {
  const good = (Array.isArray(images) ? images : []).filter((i) => { const u = plainAddress(i?.url); return u && ownHost(u.hostname) && Number.isFinite(i.width); }).sort((a, b) => a.width - b.width);
  return (good.find((i) => i.width >= 200) ?? good.at(-1))?.url ?? '';
}
// One search answer (asked for one licence) -> our entries. Left out: age-restricted, tagged NoAI, another licence, no .glb file.
export function parseResults(json, licence) {
  if (!isObject(json) || !Array.isArray(json.results)) return null;
  const out = [];
  for (const r of json.results) {
    if (!isObject(r) || !isModelId(r.uid) || r.isAgeRestricted !== false) continue;
    if (!Array.isArray(r.tags) || r.tags.some(noAi)) continue;
    if (r.license?.label !== LABELS[licence]) continue;
    const glb = r.archives?.glb;
    if (!isObject(glb)) continue;
    const name = cleanText(r.name, MAX_TITLE) || 'Model without a name';
    const author = cleanText(r.user?.displayName, MAX_AUTHOR) || cleanText(r.user?.username, MAX_AUTHOR);
    if (!author) continue;   // nobody to credit
    const bytes = Number.isFinite(glb.size) ? glb.size : null, triangles = Number.isFinite(glb.faceCount) ? glb.faceCount : Number.isFinite(r.faceCount) ? r.faceCount : null;
    const page = plainAddress(r.viewerUrl);
    out.push({
      id: r.uid, name, author, licence, thumb: thumbOf(r.thumbnails?.images), page: page && ownHost(page.hostname) ? page.href : modelPage(r.uid),
      bytes, triangles, tooBig: bytes > MAX_MODEL_BYTES || triangles > MAX_TRIANGLES,
    });
  }
  return out;
}
// The two searches, taken in turn, each model once.
export function mergeResults(...lists) {
  const seen = new Set(), out = [];
  for (let i = 0; lists.some((l) => i < (l?.length ?? 0)); i++) for (const list of lists) {
    const e = list?.[i];
    if (e && !seen.has(e.id)) { seen.add(e.id); out.push(e); }
  }
  return out;
}

export const originOf = (entry) => ({ from: SKETCHFAB, id: entry.id, author: cleanText(entry.author, MAX_AUTHOR), licence: entry.licence, name: cleanText(entry.name, MAX_TITLE) });

// ---- signing in ----
// random(n) -> n random bytes (the browser's own source, handed in).
export const newState = (random) => [...random(16)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const authorizeUrl = (state, clientId = CLIENT_ID) => SCHEME + '//' + HOSTS.site
  + `/oauth2/authorize/?state=${encodeURIComponent(state)}&response_type=token&client_id=${encodeURIComponent(clientId)}&approval_prompt=auto`;
// What came back after "#" (or "?"). The state must be the one we sent. A refusal always says the same words.
export function readReturn(fragment, state, now = Date.now()) {
  const no = { ok: false, message: MESSAGES.refused };
  if (typeof fragment !== 'string' || typeof state !== 'string' || !STATE.test(state)) return no;
  const p = new URLSearchParams(fragment.replace(/^[#?]/, ''));
  const token = p.get('access_token') ?? '', seconds = Number(p.get('expires_in'));
  if (p.get('state') !== state || p.has('error') || !TOKEN.test(token) || !(seconds > 0)) return no;
  return { ok: true, token, expires: now + Math.min(seconds, 400 * 86400) * 1000 };
}

// ---- the credit inside the model file, so it stays with the file wherever that goes (the Library, a world file, a download) ----
export function stampCredit(glb, origin) {
  const { json, bin } = parseGlb(glb), extras = isObject(json.asset?.extras) ? json.asset.extras : {};
  json.asset = { ...json.asset, copyright: creditLine(origin), extras: { ...extras, syokCredit: origin } };
  return writeGlb(json, bin);
}
export function readStamp(glb) {
  try { const o = parseGlb(glb).json.asset?.extras?.syokCredit; return o && !checkSketchfabOrigin(o) ? structuredClone(o) : null; } catch { return null; }
}

// ---- the service ----
// get(url, init) works like the browser's own request function. keepGet() -> the kept text or nothing; keepPut(text) keeps it and says true
// when it did; keepRemove() forgets it. The token goes to HOSTS.api only, in one header of the download question.
class Plain extends Error { constructor(message, code) { super(message); this.code = code; } }
export function createSketchfab({ get, keepGet, keepPut, keepRemove, now = Date.now } = {}) {
  async function token() {
    let r = null;
    try { r = JSON.parse(await keepGet()); } catch { return null; }
    return isObject(r) && typeof r.token === 'string' && TOKEN.test(r.token) && r.expires > now() ? r.token : null;
  }
  const forget = async () => { try { await keepRemove(); } catch { /* storage blocked: nothing was kept either */ } };

  async function ask(url, init) {
    let answer;
    try { answer = await get(url, { method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(TIMEOUT_MS), ...init }); }
    catch { throw new Plain(MESSAGES.offline); }
    if (!answer.ok) throw new Plain(statusText(answer.status), answer.status === 401 ? 'signed_out' : undefined);
    return answer;
  }
  const readJson = async (answer) => { try { return await answer.json(); } catch { throw new Plain(MESSAGES.bad); } };
  const safely = async (work) => {
    try { return { ok: true, ...(await work()) }; }
    catch (e) { return { ok: false, message: e instanceof Plain ? e.message : 'Something went wrong with that model. Try again.', ...(e instanceof Plain && e.code ? { code: e.code } : {}) }; }
  };

  return {
    connected: async () => !!(await token()),
    // fragment = what Sketchfab sent back, state = what we sent
    connect: (fragment, state) => safely(async () => {
      const r = readReturn(fragment, state, now());
      if (!r.ok) throw new Plain(r.message);
      if (!(await keepPut(JSON.stringify({ token: r.token, expires: r.expires })))) throw new Plain(MESSAGES.notKept);
      return {};
    }),
    disconnect: forget,
    search: (words) => safely(async () => {
      const got = await Promise.allSettled(Object.keys(LABELS).map(async (licence) => {
        const list = parseResults(await readJson(await ask(searchUrl(words, licence))), licence);
        if (!list) throw new Plain(MESSAGES.bad);
        return list;
      }));
      const good = got.filter((g) => g.status === 'fulfilled');
      if (!good.length) throw got[0].reason;
      return { entries: mergeResults(...good.map((g) => g.value)), partial: good.length < got.length };
    }),
    // origin = what the world keeps about the model -> { glb } ready for the model import, the credit written inside it
    model: (origin, { onStart } = {}) => safely(async () => {
      if (checkSketchfabOrigin(origin)) throw new Plain(MESSAGES.gone);
      const key = await token();
      if (!key) throw new Plain(MESSAGES.connectFirst, 'signed_out');
      let listed;
      try {
        listed = await readJson(await ask(SCHEME + '//' + HOSTS.api + `/v3/models/${origin.id}/download`, { headers: { Authorization: `Bearer ${key}` }, redirect: 'error' }));
      } catch (e) {
        if (e.code === 'signed_out') await forget();
        throw e;
      }
      const file = listed?.glb;
      if (!isObject(file) || typeof file.url !== 'string') throw new Plain('Sketchfab has no .glb file of this model, so it cannot be added.');
      const big = tooBigText(file.size);
      if (big) throw new Plain(big);
      if (!allowedDownloadUrl(file.url)) throw new Plain(hostRefusedText(file.url));
      await onStart?.(Number.isFinite(file.size) ? file.size : 0);
      const answer = await ask(file.url);   // no sign-in here: the address is already signed
      if (answer.url && !allowedDownloadUrl(answer.url)) throw new Plain(hostRefusedText(answer.url));
      let bytes;
      try { bytes = new Uint8Array(await answer.arrayBuffer()); } catch { throw new Plain(MESSAGES.stopped); }
      const read = readModel(bytes, 'model.glb');
      if (!read.ok) throw new Plain(read.message);
      return { glb: stampCredit(read.glb, origin) };
    }),
  };
}
