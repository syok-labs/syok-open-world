// Sound generation client (Phase 5, first trial). Turns one shot's TEXT cues into requests for routes that ALREADY exist in the owner's router, shows an
// estimate, and only after an explicit confirmation sends them one at a time through the page's own bridge. Pure: no DOM, no global network API, no storage.
// The bridge (window.SyokOpenWorldBridge shape: signedIn, isPaid, api, apiRaw) and the audio decoder are INJECTED, so every test runs on fakes.
//
// Owner decisions this follows (24 Dec 2026): the first sound trial uses FREE routes only; it shows an estimate and asks for confirmation before any
// spend; it stops at any card payment or non-commercial licence; a Sound switch per shot; spoken lines are timed by the REAL audio length.
//
// The free list (read from hosehmanagement/syok-ai-router src on 24 Dec 2026; nothing here was run against them):
//   melo  POST /v1/voice/speak {text, lang: en|es|fr}  -> audio/mpeg bytes. MeloTTS on the owner's own Cloudflare Workers AI. TRAP: when the owner has switched
//         Amazon Polly on for read-aloud, the router tries Polly FIRST (it answers with an X-Syok-Voice header naming it) and AWS may charge. So this route is
//         only used after GET /v1/aws says use.speak is not true, and a Polly answer stops the run. The paid `voice: "premium"` is never sent.
//   fish  POST /v1/fish/speak {text, model: "s2.1-pro-free", format: "mp3"} -> {url: "data:audio/...", format, bytes, model}. The owner's own Fish Audio key
//         must already be saved in the Syok app (this page never sees a key). Only the free model is allowed; no voice id is sent (a library voice's licence is unread).
// Music and ambience have NO free route (the only one found, fal stable-audio, is paid and its price and licence were not read): they are refused, not sent.
import { MAX_LINE_CHARS, estimateSpeechSeconds } from './soundplan.mjs';

export const FISH_FREE_MODEL = 's2.1-pro-free';
export const ROUTES = Object.freeze({
  melo: Object.freeze({ id: 'melo', label: 'Cloudflare MeloTTS (your own free daily allowance)', path: '/v1/voice/speak', langs: Object.freeze(['en', 'es', 'fr']), maxChars: 1500, preflight: '/v1/aws' }),
  fish: Object.freeze({ id: 'fish', label: `Fish Audio free model ${FISH_FREE_MODEL} (your own Fish Audio key)`, path: '/v1/fish/speak', langs: Object.freeze([]), maxChars: MAX_LINE_CHARS, preflight: '/v1/fish/status' }),
});
export const ROUTE_IDS = Object.freeze(Object.keys(ROUTES));
const FREE_POST_PATHS = Object.freeze(ROUTE_IDS.map((r) => ROUTES[r].path));
const PREFLIGHT_PATHS = Object.freeze(ROUTE_IDS.map((r) => ROUTES[r].preflight));
export const MAX_RUN_LINES = 10;          // a proposal for the first trial (the owner's trial was "3 lines"); raise only on purpose
export const MAX_RUN_CHARS = 2000;
export const MAX_AUDIO_BYTES = 12_000_000; // same ceiling the Fish route applies
export const MELO_NEURONS_PER_MINUTE = 19, FREE_NEURONS_PER_DAY = 10000;   // the router author's own code comment, NOT re-measured

// What nobody has checked. Shown in the panel and the docs; the trial must settle these before any claim.
export const UNVERIFIED = Object.freeze([
  'How the voices sound: no audio from either route was heard by anyone building this.',
  'The real free limits of Cloudflare Workers AI and of the Fish Audio free model: the figures here are the router code comments, which may be out of date.',
  'Whether audio from the Fish Audio free model may be used in a commercial film: its terms were not read.',
  'Whether MeloTTS output is suited to film: it only speaks English, Spanish and French.',
  'That a live route answers as the router source says: nothing here was sent to a real route.',
]);
export const NO_FREE_ROUTE = Object.freeze({
  music: 'Music has no free route yet: the only music route found (fal stable-audio) is paid, and its price and licence were not read. Nothing was sent.',
  ambience: 'Ambience has no route at all yet. Nothing was sent.',
});

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r2 = (x) => Math.round(x * 100) / 100;
const fail = (code, message) => Object.assign(new Error(message), { code });

// ---- who may use it ---------------------------------------------------------------------------------------------------------------------------------
// OFF unless signed in and the plan allows words (the same two checks the words feature makes in nl-bridge.mjs).
export function soundGate(bridge) {
  if (!bridge || typeof bridge.api !== 'function' || typeof bridge.apiRaw !== 'function') return { ok: false, code: 'no_bridge', reason: 'The Syok connection is not available on this page.' };
  if (typeof bridge.signedIn !== 'function' || !bridge.signedIn()) return { ok: false, code: 'signed_out', reason: 'Please sign in to Syok AI to make sound.' };
  if (typeof bridge.isPaid !== 'function' || !bridge.isPaid()) return { ok: false, code: 'not_paid', reason: 'Making sound needs a Syok AI plan that allows words and voice.' };
  return { ok: true, code: 'ok', reason: '' };
}

// ---- the plan: requests + estimate (nothing is sent here) ------------------------------------------------------------------------------------------
// FNV-1a over the exact requests: a confirmation only counts for the plan it was given for, so editing a line afterwards needs a new confirmation.
function fnv(text) { let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); }
const idOf = (route, lang, requests) => `plan-${fnv(JSON.stringify([route, lang, requests.map((r) => [r.cueId, r.path, r.init.body])]))}`;

function bodyFor(route, text, lang) {
  return JSON.stringify(route === 'melo' ? { text, lang } : { text, model: FISH_FREE_MODEL, format: 'mp3' });
}

// cues: one shot's cues as soundshots.cuesInShot returns them (local times). Returns { ok, route, lang, requests, refused, problems, estimate, planId }.
export function planSound(cues, { route = 'melo', lang = 'en' } = {}) {
  const problems = [], refused = [], requests = [];
  const spec = ROUTES[route];
  if (!spec) return { ok: false, route, lang, requests, refused, problems: [{ level: 'block', message: `"${route}" is not on the free list (${ROUTE_IDS.join(', ')}).` }], estimate: null, planId: null };
  if (route === 'melo' && !spec.langs.includes(lang)) problems.push({ level: 'block', message: `MeloTTS speaks ${spec.langs.join(', ')}; "${lang}" is not available on it.` });
  if (!Array.isArray(cues)) cues = [];
  for (const c of cues) {
    if (!c || typeof c !== 'object') continue;
    if (c.type === 'music' || c.type === 'ambience') { refused.push({ cueId: c.id, type: c.type, reason: NO_FREE_ROUTE[c.type] }); continue; }
    if (c.type !== 'dialogue') continue;
    const text = typeof c.text === 'string' ? c.text.trim() : '';
    if (!text) { refused.push({ cueId: c.id, type: 'dialogue', reason: 'The line is empty.' }); continue; }
    if (text.length > spec.maxChars) { refused.push({ cueId: c.id, type: 'dialogue', reason: `The line is ${text.length} characters; ${spec.id} takes at most ${spec.maxChars}.` }); continue; }
    if (c.voice) problems.push({ level: 'warn', message: `Line "${c.id}": the voice name "${c.voice}" is ignored. Only the route's default voice is on the free list.` });
    requests.push({ cueId: c.id, route, text, chars: text.length, path: spec.path, init: { method: 'POST', body: bodyFor(route, text, lang) } });
  }
  if (requests.length > MAX_RUN_LINES) problems.push({ level: 'block', message: `At most ${MAX_RUN_LINES} lines in one trial run; this shot has ${requests.length}.` });
  const chars = requests.reduce((n, r) => n + r.chars, 0);
  if (chars > MAX_RUN_CHARS) problems.push({ level: 'block', message: `At most ${MAX_RUN_CHARS} characters in one trial run; this shot has ${chars}.` });
  if (!requests.length) problems.push({ level: 'block', message: 'There is no spoken line to make. Add a spoken line and Save the cues first.' });
  const seconds = r2(requests.reduce((n, r) => n + estimateSpeechSeconds(r.text), 0));
  const neurons = r2((seconds / 60) * MELO_NEURONS_PER_MINUTE);
  const estimate = {
    route, routeLabel: spec.label, lines: requests.length, chars, estimatedSeconds: seconds, secondsAreEstimate: true,
    moneyCharged: 0, currency: 'USD', priceBasis: 'free routes only; no price was read, none is charged by this page',
    allowance: route === 'melo'
      ? { unit: 'neurons', claimedPerMinute: MELO_NEURONS_PER_MINUTE, estimatedUse: neurons, dailyFree: FREE_NEURONS_PER_DAY, basis: 'router source comment, not re-measured' }
      : { unit: 'unknown', basis: 'the Fish Audio free limit is not known' },
    needsConfirm: true, unverified: [...UNVERIFIED], refusedCount: refused.length,
  };
  const ok = !problems.some((p) => p.level === 'block');
  return { ok, route, lang, requests, refused, problems, estimate, planId: ok ? idOf(route, lang, requests) : null };
}

// One plain paragraph the panel shows before the Confirm button.
export function describeEstimate(plan) {
  const e = plan && plan.estimate; if (!e) return '';
  const left = e.allowance.unit === 'neurons' ? ` About ${e.allowance.estimatedUse} of the ${e.allowance.dailyFree} free neurons a day (the router author's figure, not measured).` : ' The free limit of this route is not known.';
  return `${e.lines} spoken line${e.lines === 1 ? '' : 's'}, ${e.chars} characters, about ${e.estimatedSeconds} s of speech (an estimate; the real length is measured from the audio). Route: ${e.routeLabel}. Money charged by this page: ${e.moneyCharged}.${left} ${e.refusedCount ? `${e.refusedCount} cue${e.refusedCount === 1 ? '' : 's'} will NOT be sent (no free route or too long). ` : ''}Nothing is sent until you confirm; it stops at once if any step asks for a card payment.`;
}

// ---- the guard: a request outside the free list is refused, whoever built it ------------------------------------------------------------------------
export function assertFreeRequest(req) {
  const bad = (m) => { throw fail('not_free', `Refused: ${m}`); };
  if (!req || typeof req !== 'object' || !req.init || typeof req.init.body !== 'string') bad('not a sound request.');
  if (req.init.method !== 'POST') bad('only POST on the free list.');
  if (!FREE_POST_PATHS.includes(req.path)) bad(`"${req.path}" is not on the free list.`);
  let body; try { body = JSON.parse(req.init.body); } catch { bad('the body is not JSON.'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) bad('the body is not an object.');
  if (typeof body.text !== 'string' || !body.text.trim()) bad('no text.');
  if (req.path === '/v1/voice/speak') {
    if (Object.keys(body).some((k) => k !== 'text' && k !== 'lang')) bad('MeloTTS takes only text and lang (no premium voice, no speaker).');
    if (!ROUTES.melo.langs.includes(body.lang)) bad(`language "${body.lang}" is not on MeloTTS.`);
    if (body.text.length > ROUTES.melo.maxChars) bad('line too long.');
  } else {
    if (Object.keys(body).some((k) => k !== 'text' && k !== 'model' && k !== 'format')) bad('Fish Audio: only text, model and format (no voice id, no speed).');
    if (body.model !== FISH_FREE_MODEL) bad(`only the free model ${FISH_FREE_MODEL}.`);
    if (body.format !== 'mp3') bad('only mp3.');
    if (body.text.length > ROUTES.fish.maxChars) bad('line too long.');
  }
  return true;
}

// ---- the confirmation --------------------------------------------------------------------------------------------------------------------------------
// The panel calls this ONLY from the Confirm button's click. A plan that is not ok cannot be confirmed.
export function confirmPlan(plan) {
  if (!plan || !plan.ok || !plan.planId) throw fail('not_ok', 'This plan has problems to fix first.');
  return Object.freeze({ planId: plan.planId, confirmed: true });
}

// ---- running a confirmed plan ----------------------------------------------------------------------------------------------------------------------
const STOP_TEXT = {
  not_confirmed: 'Not confirmed: nothing was sent.',
  payment: 'Stopped: the route asked for a payment or says there is no credit. Nothing more was sent.',
  rate_limited: 'Stopped: the route says too many requests, or the free allowance may be used up. Nothing more was sent.',
  no_ai: 'Stopped: the router has no speech service on this account yet.',
  failed: 'Stopped: the route did not give usable audio.',
  polly_on: 'Stopped before sending: Amazon Polly is switched on for read-aloud in your Syok account. The router tries Polly first and AWS may charge you. Switch it off in the Syok app, or use the Fish free route.',
  polly_used: 'Stopped: the answer came from Amazon Polly, which is not on the free list. AWS may have charged your own AWS account for it. Nothing more was sent.',
  preflight_failed: 'Stopped before sending: could not check the account settings, so the free route could not be confirmed.',
  no_fish_key: 'Stopped before sending: no Fish Audio key is saved in your Syok account. Add it in the Syok app; this page never takes a key.',
  model_mismatch: 'Stopped: the router answered with a model that is not the free one. The audio was discarded.',
  bad_audio: 'Stopped: the answer was not usable audio.',
  aborted: 'Stopped by you.',
};
const stopWith = (code, extra = '') => ({ code, message: STOP_TEXT[code] + (extra ? ` ${extra}` : '') });
const statusStop = (status) => (status === 402 || status === 403 ? 'payment' : status === 429 ? 'rate_limited' : status === 503 ? 'no_ai' : 'failed');

function decodeBase64(b64) {
  const bin = atob(b64); const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}
const mimeOk = (m) => /^audio\/(mpeg|mp3|wav|x-wav|ogg|opus|mp4|aac)\b/i.test(m);

async function measure(decode, bytes) {
  if (typeof decode !== 'function') return null;
  try { const s = await decode(bytes.slice(0).buffer); return isNum(s) && s > 0 ? r2(s) : null; } catch { return null; }
}

// bridge: window.SyokOpenWorldBridge-shaped. decode(arrayBuffer) -> seconds (the page uses the browser's offline audio decoder). onProgress({done,total,cueId}).
// Returns { ok, ran, stopped: null | {code,message}, results: [{cueId, ok, blob, mime, bytes, seconds, estimatedSeconds, lengthSource, route}] }.
// It never throws, never retries, and stops the whole run at the first problem. The audio stays in memory (Blob) and is returned to the caller only.
export async function runSound(plan, confirmation, { bridge, decode, onProgress, signal } = {}) {
  const out = { ok: false, ran: 0, stopped: null, results: [] };
  const stop = (code, extra) => { out.stopped = stopWith(code, extra); return out; };
  if (!plan || !plan.ok || !confirmation || confirmation.confirmed !== true || confirmation.planId !== plan.planId || idOf(plan.route, plan.lang, plan.requests) !== plan.planId) return stop('not_confirmed');
  const gate = soundGate(bridge);
  if (!gate.ok) { out.stopped = { code: gate.code, message: gate.reason }; return out; }
  try { for (const r of plan.requests) assertFreeRequest(r); } catch (e) { out.stopped = { code: e.code || 'not_free', message: e.message }; return out; }
  const spec = ROUTES[plan.route];
  // Preflight: only reads the account's own settings.
  try {
    const pre = await bridge.api(spec.preflight, { method: 'GET' });
    if (plan.route === 'melo' && (!pre || typeof pre !== 'object' || !pre.use || typeof pre.use !== 'object' || pre.use.speak !== false)) return stop(pre && pre.use && pre.use.speak === true ? 'polly_on' : 'preflight_failed');
    if (plan.route === 'fish') {
      if (!pre || pre.hasKey !== true) return stop(pre && typeof pre === 'object' && pre.hasKey === false ? 'no_fish_key' : 'preflight_failed');
      if (!Array.isArray(pre.models) || !pre.models.includes(FISH_FREE_MODEL)) return stop('preflight_failed', `The free model ${FISH_FREE_MODEL} is not listed by the router.`);
    }
  } catch { return stop('preflight_failed'); }
  for (let i = 0; i < plan.requests.length; i++) {
    const req = plan.requests[i];
    if (signal && signal.aborted) return stop('aborted');
    let bytes, mime;
    try {
      if (plan.route === 'melo') {
        const res = await bridge.apiRaw(req.path, req.init);
        if (!res || !res.ok) return stop(statusStop(res && res.status));
        if (/polly/i.test((res.headers && res.headers.get && res.headers.get('X-Syok-Voice')) || '')) return stop('polly_used');
        mime = String((res.headers && res.headers.get && res.headers.get('Content-Type')) || '').split(';')[0].trim();
        bytes = new Uint8Array(await res.arrayBuffer());
      } else {
        const data = await bridge.api(req.path, req.init);
        if (!data || typeof data.url !== 'string') return stop('bad_audio');
        if (data.model !== FISH_FREE_MODEL) return stop('model_mismatch');
        const m = /^data:(audio\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(data.url);
        if (!m) return stop('bad_audio');
        mime = m[1]; bytes = decodeBase64(m[2]);
      }
    } catch (e) { return stop(e && e.status ? statusStop(e.status) : 'failed'); }
    if (!mimeOk(mime) || bytes.length < 100 || bytes.length > MAX_AUDIO_BYTES) return stop('bad_audio');
    const seconds = await measure(decode, bytes);
    out.results.push({ cueId: req.cueId, ok: true, route: plan.route, mime, bytes: bytes.length, blob: new Blob([bytes], { type: mime }), seconds, estimatedSeconds: estimateSpeechSeconds(req.text), lengthSource: seconds === null ? 'unmeasured' : 'measured' });
    out.ran += 1;
    if (typeof onProgress === 'function') { try { onProgress({ done: i + 1, total: plan.requests.length, cueId: req.cueId }); } catch { /* a display problem never changes the run */ } }
  }
  out.ok = true;
  return out;
}

// ---- timing by the REAL length ----------------------------------------------------------------------------------------------------------------------
// shot: { length }; cues: the shot's cues (local times); results: runSound results. A line with a measured length ends at t + seconds; one without keeps the
// estimate and says so. Warnings: a line running past the shot end, or the same person still speaking when their next line starts.
export function timedLines(shot, cues, results) {
  const byCue = new Map((results || []).filter((r) => r && r.ok).map((r) => [r.cueId, r]));
  const lines = [], warnings = [], lastEnd = new Map();
  for (const c of [...(cues || [])].filter((x) => x && x.type === 'dialogue').sort((a, b) => a.t - b.t)) {
    const got = byCue.get(c.id);
    if (!got) continue;
    const measured = isNum(got.seconds), len = measured ? got.seconds : estimateSpeechSeconds(c.text), end = r2(c.t + len);
    lines.push({ cueId: c.id, start: c.t, end, seconds: len, source: measured ? 'measured' : 'estimate' });
    if (shot && isNum(shot.length) && end > shot.length + 1e-6) warnings.push(`Line "${c.id}" runs ${r2(end - shot.length)} s past the end of the ${shot.length} s shot (${measured ? 'measured length' : 'estimate: the length could not be measured'}).`);
    const prev = lastEnd.get(c.cast);
    if (prev !== undefined && c.t < prev - 1e-6) warnings.push(`Line "${c.id}" starts at ${c.t} s while the same person is still speaking the line before (until ${prev} s).`);
    lastEnd.set(c.cast, Math.max(prev ?? 0, end));
  }
  return { lines, warnings };
}

// ---- the Sound switch per shot ---------------------------------------------------------------------------------------------------------------------
// enabled: Set or array of shot ids the owner switched on (default none). Returns the shots that would be made, in order.
export function shotsToMake(shots, enabled) {
  const on = new Set(enabled || []);
  return (shots || []).filter((s) => s && on.has(s.id));
}
