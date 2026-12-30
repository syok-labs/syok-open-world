// The Syok Community's approved shared works: finding one, downloading it and counting a use. What each part does: docs/community.md.
// Pure: no DOM, no storage and no network of its own. createCommunity is handed the function that asks Syok's server (the page hands it the
// bridge's own, so the address and the sign-in are the bridge's). Every word from the server is data: cleaned to one short line here,
// put on screen as text only, never followed. Every message below is made here from fixed words.
import { cleanText, MAX_AUTHOR, MAX_TITLE } from './sketchfab-refs.mjs';
import { SYOK, SYOK_LICENCE, isWorkId, checkSyokOrigin } from './community-refs.mjs';
import { readModel } from './glbimport.mjs';
import { stampCredit } from './model-stamp.mjs';

export const PREFIX = '/v1/community3d';
export const MAX_FILE_BYTES = 30 * 1024 * 1024;
export const MAX_ITEMS = 6;
export const PLAIN_WAIT_MS = 3000, ASKED_WAIT_MS = 20_000, DOWNLOAD_WAIT_MS = 180_000;
const HASH = /^[0-9a-f]{64}$/;

export const MESSAGES = Object.freeze({
  closed: 'The Syok Community is not open yet.',
  offline: 'The Syok Community could not be reached. Check your internet connection and try again.',
  bad: 'The Syok Community did not answer properly. Try again in a moment.',
  gone: 'The Syok Community no longer has that work.',
  busy: 'The Syok Community is busy. Wait a minute and try again.',
  tooBig: 'That work is over 30 MB, so it was not added.',
  changed: 'The file of that work is not the one the Syok Community listed, so it was not added.',
  unfit: 'That work cannot be used here: its file is not complete, is too detailed, or holds something this page cannot draw.',
  stopped: 'The download from the Syok Community stopped part way. Try again.',
});
const statusText = (status) => (status === 404 ? MESSAGES.gone : status === 429 ? MESSAGES.busy : MESSAGES.bad);
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// One card of the server -> our entry, or null when anything in it is not as promised.
export function readCard(card) {
  if (!isObject(card) || !isWorkId(card.id) || card.licence !== SYOK_LICENCE || !Number.isSafeInteger(card.size) || card.size <= 0) return null;
  const name = cleanText(card.name, MAX_TITLE), author = cleanText(card.maker?.name, MAX_AUTHOR);
  const sha256 = typeof card.sha256 === 'string' && HASH.test(card.sha256) ? card.sha256 : null;
  if (!name || !author || !sha256) return null;
  return { id: card.id, name, author, size: card.size, sha256, match: card.match === 'good' ? 'good' : 'close' };
}
export const originOf = (entry) => ({ from: SYOK, id: entry.id, author: cleanText(entry.author, MAX_AUTHOR), licence: 'by', name: cleanText(entry.name, MAX_TITLE) });

async function sha256(bytes) {
  return [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// The bytes of an answer, never more than `max`: a longer one is dropped as soon as it is longer.
async function bytesUpTo(answer, max) {
  if (Number(answer.headers?.get?.('content-length')) > max) { await answer.body?.cancel?.().catch(() => {}); return null; }
  const reader = answer.body?.getReader?.();
  if (!reader) { const all = new Uint8Array(await answer.arrayBuffer()); return all.length > max ? null : all; }
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { await reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all;
}

class Plain extends Error {}

// ask(path, init) works like the bridge's apiRaw: it answers with the response. signedIn() -> true or false. blocked() -> the sentence that
// says why nothing may be asked (the connection switch), or null.
export function createCommunity({ ask, signedIn = () => false, blocked = () => null } = {}) {
  const stopAfter = (ms, signal) => {
    const limit = AbortSignal.timeout(ms);
    if (!signal) return limit;
    if (AbortSignal.any) return AbortSignal.any([signal, limit]);
    const both = new AbortController(), end = () => both.abort();   // an older browser
    for (const s of [signal, limit]) if (s.aborted) end(); else s.addEventListener('abort', end, { once: true });
    return both.signal;
  };
  const check = () => { const why = blocked(); if (why) throw new Plain(why); };

  async function get(path, signal) {
    check();
    let answer;
    try { answer = await ask(PREFIX + path, { method: 'GET', signal }); } catch { throw new Plain(MESSAGES.offline); }
    check();   // the switch may have been turned off while the answer was on its way
    if (!answer.ok) throw new Plain(statusText(answer.status));
    return answer;
  }
  const readJson = async (answer) => { try { return await answer.json(); } catch { throw new Plain(MESSAGES.bad); } };
  const safely = async (work) => {
    try { return { ok: true, ...(await work()) }; }
    catch (e) { return { ok: false, message: e instanceof Plain ? e.message : 'Something went wrong with that work. Try again.' }; }
  };

  return {
    // -> { ok, open, items } best first. It answers within `wait`, or as soon as `signal` stops it, whatever the server or the sign-in does.
    find(words, { wait = PLAIN_WAIT_MS, signal } = {}) {
      let timer;
      const late = new Promise((done) => { const no = () => done({ ok: false, message: MESSAGES.offline }); timer = setTimeout(no, wait); if (signal?.aborted) no(); else signal?.addEventListener('abort', no, { once: true }); });
      const asked = safely(async () => {
        const q = encodeURIComponent(String(words ?? '').trim().slice(0, 60).toWellFormed());
        const json = await readJson(await get(`/find?q=${q}&kind=thing`, stopAfter(wait, signal)));
        if (!isObject(json) || json.ok !== true || typeof json.open !== 'boolean' || !Array.isArray(json.items)) throw new Plain(MESSAGES.bad);
        return { open: json.open, items: json.open ? json.items.slice(0, MAX_ITEMS).map(readCard).filter(Boolean) : [] };
      });
      return Promise.race([asked, late]).finally(() => clearTimeout(timer));
    },
    // origin = what the world keeps about the work -> { glb } ready for the model import, the credit written inside it.
    // entry = its card from find; without one (a world opened again) the card is asked for first.
    model: (origin, { entry = null, onStart, signal } = {}) => safely(async () => {
      if (checkSyokOrigin(origin)) throw new Plain(MESSAGES.gone);
      const limit = stopAfter(DOWNLOAD_WAIT_MS, signal);
      let card = entry;
      if (!card) {
        const json = await readJson(await get(`/m/${origin.id}`, limit));
        card = readCard(json?.model);
        if (json?.ok !== true || !card || card.id !== origin.id) throw new Plain(MESSAGES.bad);
      }
      if (card.size > MAX_FILE_BYTES) throw new Plain(MESSAGES.tooBig);
      await onStart?.(card.size);
      const answer = await get(`/m/${origin.id}/file`, limit);
      let bytes;
      try { bytes = await bytesUpTo(answer, MAX_FILE_BYTES); } catch { throw new Plain(MESSAGES.stopped); }
      if (!bytes) throw new Plain(MESSAGES.tooBig);
      if (await sha256(bytes) !== card.sha256) throw new Plain(MESSAGES.changed);
      const read = readModel(bytes, 'model.glb');   // refuses a file that points outside itself, and one this page cannot draw
      if (!read.ok) throw new Plain(MESSAGES.unfit);   // the import's own sentences are for a file one can change
      return { glb: stampCredit(read.glb, origin) };
    }),
    // counts that a signed-in person used it. Nothing waits for it and a failure says nothing.
    used(id) {
      if (!isWorkId(id) || blocked() || !signedIn()) return;
      Promise.resolve().then(() => ask(`${PREFIX}/m/${id}/use`, { method: 'POST', body: '{}' })).catch(() => {});
    },
  };
}
