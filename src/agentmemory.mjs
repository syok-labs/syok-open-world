// Agent memory adapter CONTRACT (Phase 5 lead: Hindsight, github.com/hindsightai/hindsight, MIT). OFF by default. Pure: no DOM, no global network API, no timers.
// Nothing here is wired into the page, nothing runs Hindsight, and Hindsight is not a dependency. This file fixes, and tests, the rules a later panel must follow:
//   1. WHAT may be remembered: only the owner's own word-commands (the sentence they typed or said) and whether each was ACCEPTED or REJECTED, with a short reason.
//      Never a key, a token, a password, a pasted file, an uploaded file, a world file, a picture, a name of a file or any address with a secret in it.
//   2. WHERE: by default only in this browser (the local store below, through a storage object with getItem / setItem / removeItem, the same shape agentapi.mjs uses).
//   3. A server: only one the owner runs themselves (a Hindsight server on their own machine or their own host), reached through an INJECTED `send` function. This file
//      never builds a request to a hosted service, never holds a key (if the owner's server needs one, the owner's own adapter adds it), and sends nothing by itself.
// Hindsight facts below were read from its README, its LICENSE and its API reference page on 24 December 2026 (page copies the fetch tool marked as stored copies dated 1 to 24 Dec 2026);
// none of the paths were run against a server. UNVERIFIED: every path and field name in the connector (see docs/agent-memory.md).

export const MEMORY_STORE_KEY = 'syok_open_world_agent_memory';
export const STORE_VERSION = 1;
export const MAX_RECORDS = 200, MAX_SENTENCE = 300, MAX_REASON = 160, MAX_HINTS = 5, MAX_HINT_CHARS = 200;
export const DEFAULT_BANK = 'syok-open-world';
export const CONSENT_VERSION = 1;
export const CONSENT_TEXT = 'I understand that Agent memory keeps the sentences I give the words box, and whether each worked, in this browser, and, only if I connect my own Hindsight server and press Send, on that server. It never keeps keys or files. I can turn it off and forget everything at any time.';
export const STORED_FIELDS = Object.freeze(['id', 'at', 'outcome (accepted or rejected)', 'sentence (the words you typed, at most 300 characters)', 'applied (how many changes it made)', 'reason (a short plain message, rejected only)', 'synced (sent to your own server or not)']);
export const NEVER_STORED = Object.freeze(['keys, tokens and passwords', 'uploaded or pasted files and their names', 'your world file or pictures', 'anything that looks like a secret (such a sentence is not remembered at all)']);

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// ---- the secret and file filter (best effort: it is a safety net, the preview below is how the owner checks what would leave this browser) ---------------------------
const SECRET_PATTERNS = [
  /\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{16,}/, /\bsyk_[A-Za-z0-9]{8,}/i, /\bBearer\s+[A-Za-z0-9._~+/-]{12,}/i, /\bAKIA[0-9A-Z]{16}\b/, /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./, /-----BEGIN [A-Z ]*PRIVATE KEY/, /[A-Fa-f0-9]{32,}/, /[A-Za-z0-9+/=_-]{40,}/,
  /\b(?:api[ _-]?key|secret|passw(?:or)?d|token)\b\s*(?:is|=|:)\s*\S{6,}/i, /[?&](?:key|token|apikey|api_key|access_token|auth)=[^\s&]{6,}/i,
  /data:[a-z]+\/[a-z0-9.+-]+(?:;[a-z0-9=.-]+)*,/i, /\b[\w-]+\.(?:pdf|docx?|zip|png|jpe?g|webp|mp4|mov|wav|mp3|glb|ply|splat)\b/i,
];
export function looksSecret(text) { return typeof text === 'string' && SECRET_PATTERNS.some((re) => re.test(text)); }

// A cleaned sentence or { error }. A word command is one short sentence: long text, many lines, secrets and file-like text are refused.
export function cleanSentence(raw) {
  if (typeof raw !== 'string') return { error: 'The sentence must be text.' };
  const s = raw.trim();
  if (!s) return { error: 'The sentence is empty.' };
  if (s.length > MAX_SENTENCE) return { error: `A word command is at most ${MAX_SENTENCE} characters; longer text (pasted text or a file?) is not remembered.` };
  if ((s.match(/\n/g) || []).length > 2) return { error: 'Several lines of text are not a word command and are not remembered.' };
  if (looksSecret(s)) return { error: 'This looks like it contains a key, a token, a password, a file or file data, so it is not remembered.' };
  return { sentence: s.replace(/\s+/g, ' ') };
}

// ---- one record -------------------------------------------------------------------------------------------------------------------------------------------------
// Rebuilds a record from untrusted input with ONLY the fields in STORED_FIELDS (anything else is dropped). Returns { record } or { error }.
export function normaliseRecord(raw) {
  if (!raw || typeof raw !== 'object') return { error: 'Not a record.' };
  if (typeof raw.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(raw.id)) return { error: 'Bad id.' };
  if (raw.outcome !== 'accepted' && raw.outcome !== 'rejected') return { error: 'The outcome must be accepted or rejected.' };
  if (!isNum(raw.at) || raw.at <= 0 || raw.at > 4102444800000) return { error: 'Bad time.' };
  const s = cleanSentence(raw.sentence); if (s.error) return { error: s.error };
  const applied = isNum(raw.applied) && raw.applied >= 0 && raw.applied <= 1000 ? Math.floor(raw.applied) : 0;
  const rec = { id: raw.id, at: Math.floor(raw.at), outcome: raw.outcome, sentence: s.sentence, applied, synced: raw.synced === true };
  if (raw.outcome === 'rejected' && typeof raw.reason === 'string') {
    const reason = clip(raw.reason.replace(/\s+/g, ' ').trim(), MAX_REASON);
    if (reason && !looksSecret(reason)) rec.reason = reason;
  }
  return { record: rec };
}

// What the page learns after one run of the words box: result = what nl.run returns ({ ok, applied, error }); undone = the owner pressed Undo straight after.
// accepted = it worked and was kept; rejected = it did not work, or the owner undid it. A run that changed nothing and failed nothing is not recorded.
export function recordFromRun({ sentence, result, undone = false, now, id } = {}) {
  const s = cleanSentence(sentence); if (s.error) return { ok: false, reason: s.error };
  if (!result || typeof result !== 'object') return { ok: false, reason: 'No result to remember.' };
  const worked = result.ok === true && isNum(result.applied) && result.applied > 0;
  if (!worked && result.ok === true) return { ok: false, reason: 'The run changed nothing, so there is nothing to remember.' };
  const outcome = worked && !undone ? 'accepted' : 'rejected';
  const reason = outcome === 'rejected' ? (undone && worked ? 'The owner undid it right after.' : typeof result.error === 'string' ? result.error : '') : '';
  const n = normaliseRecord({ id: id ?? `m${isNum(now) ? now : 0}`, at: isNum(now) ? now : 1, outcome, sentence: s.sentence, applied: worked ? result.applied : 0, reason, synced: false });
  return n.record ? { ok: true, record: n.record } : { ok: false, reason: n.error };
}

// ---- the local store (browser only, off by default) ---------------------------------------------------------------------------------------------------------
// Storage layout, one key: { v, enabled, consent, records }. `enabled` only counts when `consent` equals the current CONSENT_VERSION. Nothing is written while it is off.
export function createLocalMemory(storage, { now = () => Date.now() } = {}) {
  let seq = 0;
  const read = () => {
    let o = null; try { const t = storage && storage.getItem(MEMORY_STORE_KEY); o = t ? JSON.parse(t) : null; } catch { o = null; }
    const records = o && Array.isArray(o.records) ? o.records.map((r) => normaliseRecord(r).record).filter(Boolean).slice(-MAX_RECORDS) : [];
    return { enabled: !!(o && o.enabled === true && o.consent === CONSENT_VERSION), records };
  };
  const write = (state) => { try { storage.setItem(MEMORY_STORE_KEY, JSON.stringify({ v: STORE_VERSION, enabled: state.enabled, consent: state.enabled ? CONSENT_VERSION : 0, records: state.records })); return true; } catch { return false; } };
  const api = {
    enabled: () => read().enabled,
    list: () => read().records,
    count: () => read().records.length,
    // Turning it on needs the owner's explicit acknowledgement of CONSENT_TEXT.
    enable({ acknowledged } = {}) {
      if (acknowledged !== true) return { ok: false, reason: 'Agent memory stays off until you accept the notice.' };
      const s = read(); s.enabled = true; return write(s) ? { ok: true } : { ok: false, reason: 'This browser would not save the setting.' };
    },
    disable() { const s = read(); s.enabled = false; return write(s) ? { ok: true } : { ok: false, reason: 'This browser would not save the setting.' }; },
    // Records one run. A no-op (and NO write) while off.
    record(run) {
      const s = read();
      if (!s.enabled) return { ok: false, off: true, reason: 'Agent memory is off.' };
      const t = now(), r = recordFromRun({ ...run, now: t, id: `m${t}-${++seq}` });
      if (!r.ok) return r;
      s.records = [...s.records, r.record].slice(-MAX_RECORDS);
      return write(s) ? { ok: true, record: r.record } : { ok: false, reason: 'This browser would not save it.' };
    },
    remove(id) { const s = read(); const n = s.records.length; s.records = s.records.filter((r) => r.id !== id); return write(s) && s.records.length < n ? { ok: true } : { ok: false, reason: 'No such record.' }; },
    forgetAll() { const s = read(); s.records = []; return write(s) ? { ok: true } : { ok: false, reason: 'This browser would not save it.' }; },
    markSynced(ids) { const s = read(), set = new Set(ids); s.records = s.records.map((r) => (set.has(r.id) ? { ...r, synced: true } : r)); return write(s); },
    exportText() { return JSON.stringify({ format: 'syok-open-world-agent-memory', version: STORE_VERSION, records: read().records }, null, 2); },
  };
  return api;
}

// ---- the connector to a Hindsight server the OWNER runs ----------------------------------------------------------------------------------------------------
const HOSTED = /(^|\.)(hindsight\.ai|vectorize\.io)$/i;
// Returns { ok, url } (origin only) or { ok:false, reason }. http only for this device; https for the owner's own host; the vendor's hosted cloud is refused.
export function normaliseServerUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 200) return { ok: false, reason: 'Give the server address as text.' };
  let u; try { u = new URL(raw.trim()); } catch { return { ok: false, reason: 'That is not a web address.' }; }
  if (u.username || u.password) return { ok: false, reason: 'No user name or password inside the address.' };
  if (u.search || u.hash || (u.pathname !== '/' && u.pathname !== '')) return { ok: false, reason: 'Give the server address only (no path, no extra parts).' };
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
  if (u.protocol === 'http:' && !local) return { ok: false, reason: 'http is only allowed for a server on this device (localhost). Use https for another host.' };
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, reason: 'Only http (this device) or https.' };
  if (HOSTED.test(u.hostname)) return { ok: false, reason: 'A hosted Hindsight service is not a server you run yourself; it is not allowed here.' };
  return { ok: true, url: u.origin };
}
export const normaliseBankId = (raw) => (typeof raw === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(raw) ? { ok: true, bank: raw } : { ok: false, reason: 'A memory bank name is letters, numbers, - and _, up to 64.' });

// Request builders (pure). Paths and fields as listed on hindsight.ai/oss/api-reference on 24 Dec 2026, a stored copy of the page; NOT run against a server.
export const hindsightPaths = (bank) => ({
  retain: `/v1/default/banks/${bank}/memories`, recall: `/v1/default/banks/${bank}/memories/recall`, clear: `/v1/default/banks/${bank}/memories`, health: '/health',
});
export function retainRequest(bank, records) {
  const items = records.map((r) => ({ content: r.sentence, context: `The owner's own word command in Syok Open World; outcome: ${r.outcome}${r.reason ? `; reason: ${r.reason}` : ''}`, document_id: r.id, timestamp: new Date(r.at).toISOString() }));
  return { path: hindsightPaths(bank).retain, method: 'POST', body: { items, async: true } };
}
export const recallRequest = (bank, query) => ({ path: hindsightPaths(bank).recall, method: 'POST', body: { query: String(query ?? '').slice(0, MAX_SENTENCE), max_tokens: 400 } });

// What a recall answer becomes: plain short hints, NEVER instructions. Unknown shapes give no hints. The page may show them; it must not run them or add them to a prompt unseen.
export function hintsFrom(answer) {
  const list = answer && typeof answer === 'object' ? (Array.isArray(answer.results) ? answer.results : Array.isArray(answer.memories) ? answer.memories : Array.isArray(answer.items) ? answer.items : []) : [];
  const out = [];
  for (const x of list) {
    const t = typeof x === 'string' ? x : x && typeof x.text === 'string' ? x.text : x && typeof x.content === 'string' ? x.content : '';
    const s = t.replace(/\s+/g, ' ').trim();
    if (s && !looksSecret(s)) out.push({ hint: clip(s, MAX_HINT_CHARS), source: 'agent memory', untrusted: true });
    if (out.length >= MAX_HINTS) break;
  }
  return out;
}

// send({ url, method, headers, body }) -> Promise of a Response-like { ok, status, json() }. The owner's own adapter supplies it (and any header their server needs).
export function createHindsightConnector({ baseUrl, bank = DEFAULT_BANK, send } = {}) {
  const u = normaliseServerUrl(baseUrl); if (!u.ok) return { ok: false, reason: u.reason };
  const b = normaliseBankId(bank); if (!b.ok) return { ok: false, reason: b.reason };
  if (typeof send !== 'function') return { ok: false, reason: 'A send function is needed.' };
  const call = (req) => send({ url: u.url + req.path, method: req.method, headers: req.body ? { 'Content-Type': 'application/json' } : {}, body: req.body ? JSON.stringify(req.body) : undefined });
  const guard = async (fn) => { try { return await fn(); } catch { return { ok: false, reason: 'Could not reach your server.' }; } };
  return {
    ok: true, server: u.url, bank: b.bank,
    health: () => guard(async () => { const r = await call({ path: hindsightPaths(b.bank).health, method: 'GET' }); return r && r.ok ? { ok: true } : { ok: false, reason: `The server answered ${r ? r.status : 'nothing'}.` }; }),
    // Exactly what would be sent, for the owner to read first.
    preview: (records) => retainRequest(b.bank, records.map((r) => normaliseRecord(r).record).filter(Boolean)),
    retain: (records) => guard(async () => {
      const clean = records.map((r) => normaliseRecord(r).record).filter(Boolean);
      if (!clean.length) return { ok: false, reason: 'Nothing to send.' };
      const r = await call(retainRequest(b.bank, clean));
      return r && r.ok ? { ok: true, sent: clean.map((x) => x.id) } : { ok: false, reason: `The server answered ${r ? r.status : 'nothing'}.` };
    }),
    recall: (query) => guard(async () => {
      const r = await call(recallRequest(b.bank, query));
      if (!r || !r.ok) return { ok: false, reason: `The server answered ${r ? r.status : 'nothing'}.` };
      let data = null; try { data = await r.json(); } catch { data = null; }
      return { ok: true, hints: hintsFrom(data) };
    }),
    clear: () => guard(async () => { const r = await call({ path: hindsightPaths(b.bank).clear, method: 'DELETE' }); return r && r.ok ? { ok: true } : { ok: false, reason: `The server answered ${r ? r.status : 'nothing'}.` }; }),
  };
}

// Sends the records not yet sent, when the owner presses Send (never by itself): marks them as sent only if the server accepted them.
export async function syncPending(memory, connector) {
  if (!memory.enabled()) return { ok: false, reason: 'Agent memory is off.' };
  if (!connector || connector.ok !== true) return { ok: false, reason: 'No server is connected.' };
  const pending = memory.list().filter((r) => !r.synced);
  if (!pending.length) return { ok: true, sent: 0 };
  const r = await connector.retain(pending);
  if (!r.ok) return r;
  memory.markSynced(r.sent);
  return { ok: true, sent: r.sent.length };
}
