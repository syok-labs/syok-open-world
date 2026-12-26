// Film "Send to engine" (Phase 4, Alibaba route ONLY). Pure: no DOM, no network, no keys. site/editor/film-panel.js draws it and sends through the
// page's own bridge. This file decides: is a send allowed, what exactly is sent, what it will cost (an estimate), and what a job's state is.
// The router call itself (path, body, answer shape) lives only in ./filmsend-alibaba.mjs because that contract is still a draft.
//
// Why a link is needed: Alibaba downloads the clip itself, so it needs a link it can reach: an oss:// link (Upload clip stages the recorded clip in
// Alibaba's own temporary storage, kept 48 hours under the owner's own key) or a public https link to a finished .mp4 that the owner pasted.
// The page checks the chosen file's size and name locally (that file is never read or sent) and the link's shape.
import { ENGINES, estimateCost, ESTIMATE_LABEL } from './film.mjs';
import { buildStartCall, buildPollCall, parseStart, parsePoll } from './filmsend-alibaba.mjs';
import { SEND_ENGINE_VACE, SEND_ENGINE_VIDEOEDIT, SEND_ENGINE_WAN30, DEFAULT_SEND_ENGINE, VIDEOEDIT, checkSendEngine, checkResolution, checkResolutionFor, defaultResolutionFor, controlDisabledReason, videoeditSecondsProblem, videoeditClipProblem, videoeditRefProblem, videoeditEstimate, RATE_NOTE } from './videoedit.mjs';
import { SUCCESSOR_ID, SUCCESSOR_MODEL, SUCCESSOR_SEND, SUCCESSOR_PRICE_PER_SECOND, successorEstimate, successorSecondsProblem, getSuccessorRuntime } from './successor.mjs';

export { buildStartCall, buildPollCall, parseStart, parsePoll };
export { SEND_ENGINE_VACE, SEND_ENGINE_VIDEOEDIT, SEND_ENGINE_WAN30, DEFAULT_SEND_ENGINE, VIDEOEDIT, SUCCESSOR_SEND, controlDisabledReason, videoeditEstimate, RATE_NOTE };
export { SEND_ENGINES, SEND_ENGINE_NAMES, maxSecondsFor, minSecondsFor, resolutionsFor, defaultResolutionFor } from './videoedit.mjs';
export { SUCCESSOR_ID, successorEstimate };
// The shot engine a route needs: vace and videoedit send from the Alibaba vace shot engine, wan30 from the successor test entry.
export const shotEngineFor = (sendEngine) => (sendEngine === SEND_ENGINE_WAN30 ? SUCCESSOR_ID : SEND_ENGINE);
export const SEND_ENGINE = 'alibaba-wan21-vace-plus';
export const MAX_CLIP_SECONDS = 5;
export const MAX_CLIP_BYTES = 50 * 1024 * 1024;
export const DEFAULT_STRENGTH = 1;                 // Alibaba rejected 0.9 live (context_scale must be a whole number); docs list default 1.0
export const CONTROL = 'depth';
export const CONTROLS = Object.freeze(['depth', 'posebodyface', 'posebody', 'scribble']);   // the control_condition values Alibaba documents for wan2.1-vace-plus (docs/phase4-engines.md); vace only
export const MAX_PROMPT = 800;
export const POLL_MS = 5000;
export const POLL_TIMEOUT_MS = 10 * 60 * 1000;
export const MAX_POLL_ERRORS = 3;
export const MAX_RESULT_BYTES = 60 * 1024 * 1024;   // the largest finished clip taken as a data: address
// The cost guard is the confirm step, not a count: every send needs its own estimate, tick and press.
export const SEND_RULE = 'Every send needs its own estimate, your tick and a second press of Make it real. Nothing is ever sent twice by itself.';
export const TASK_STATES = Object.freeze(['queued', 'running', 'done', 'failed', 'cancelled']);

// ---------- the link ----------
// Returns '' when fine, else a plain sentence. Must be https, a plain host name (no sign-in part, no IP address), and end in .mp4.
export function checkLink(link, what = 'The clip link', ext = /\.mp4$/i, extWords = 'an .mp4 file') {
  if (typeof link !== 'string' || !link.trim()) return `${what} is empty.`;
  const s = link.trim();
  if (s.length > 2000 || !/^https:\/\/[\x21-\x7e]+$/.test(s)) return `${what} must be a public https link with no spaces.`;
  let u; try { u = new URL(s); } catch { return `${what} is not a valid link.`; }
  if (u.username || u.password) return `${what} must not contain a name or password.`;
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || !h.includes('.') || h.endsWith('.local') || h.endsWith('.internal') || /^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[')) return `${what} must use a public host name that Alibaba can reach (not localhost or an IP address).`;
  if (!ext.test(u.pathname)) return `${what} must point straight at ${extWords}.`;
  return '';
}

// The clip link only: either a public https link (the rules above) or an oss:// link, which is what Alibaba's own temporary storage hands back after
// the page stages the clip there (the stage route, named only in clipupload.mjs). Only the clip link may be an oss link: the reference picture and the finished-clip link still go
// through checkLink and stay https only. An oss:// link has a bucket name, a path, no sign-in part, no query, no spaces.
export function isOssLink(link) { return typeof link === 'string' && /^oss:[/][/]/i.test(link.trim()); }
export function checkClipLink(link, what = 'The clip link') {
  if (!isOssLink(link)) return checkLink(link, what);
  const s = link.trim();
  if (s.length > 2000 || !/^oss:\/\/[A-Za-z0-9._-]+\/[A-Za-z0-9._~%!$()*+,;=:@\/-]+$/.test(s)) return `${what} is not a valid oss:// link from Alibaba's temporary storage.`;
  if (/\/\.\.?(\/|$)/.test(s)) return `${what} is not a valid oss:// link from Alibaba's temporary storage.`;
  return '';
}

// ---------- the clip (name, type and size only: the page never reads or sends the file) ----------
export function checkClip(clip, sendEngine = DEFAULT_SEND_ENGINE) {
  if (sendEngine === SEND_ENGINE_VIDEOEDIT || sendEngine === SEND_ENGINE_WAN30) return videoeditClipProblem(clip, MAX_CLIP_BYTES);
  if (!clip || typeof clip.name !== 'string') return 'Choose the clip file so its name and size can be checked (it is not uploaded).';
  if (!/\.mp4$/i.test(clip.name) || (clip.type && clip.type !== 'video/mp4')) return 'The clip must be an MP4 file.';
  if (!Number.isFinite(clip.bytes) || clip.bytes <= 0) return 'The clip file looks empty.';
  if (clip.bytes > MAX_CLIP_BYTES) return `The clip is ${(clip.bytes / 1048576).toFixed(1)} MB; the limit is ${MAX_CLIP_BYTES / 1048576} MB.`;
  return '';
}

// Everything that stops a send, in plain words. Empty list = a send may be confirmed. `used` = sends already made this session.
export function sendProblems({ shot, clip, link, sendEngine = DEFAULT_SEND_ENGINE } = {}) {
  const p = [];
  if (!shot) return ['There is no shot selected.'];
  if (sendEngine === SEND_ENGINE_WAN30) {
    if (getSuccessorRuntime() === 'off') p.push('The successor test entry is switched off. Turn it on in Settings > Advanced first (tick the risk box, then Apply).');
    if (shot.engine !== SUCCESSOR_ID) p.push('Sending with wan3.0-video needs the successor test entry. Pick it under Engine.');
  } else if (shot.engine !== SEND_ENGINE) p.push(`Sending is built for one engine only: ${ENGINES[SEND_ENGINE].name}. Pick it under Engine.`);
  if (shot.status !== 'draft' || shot.takes.length === 0) p.push('Make a draft first: the package is what gets sent.');
  if (sendEngine === SEND_ENGINE_VIDEOEDIT) { const t = videoeditSecondsProblem(shot.seconds); if (t) p.push(t); }
  else if (sendEngine === SEND_ENGINE_WAN30) { const t = successorSecondsProblem(shot.seconds); if (t) p.push(t); }
  else if (!(shot.seconds > 0) || shot.seconds > MAX_CLIP_SECONDS) p.push(`This shot is ${shot.seconds} s; the engine takes ${MAX_CLIP_SECONDS} s or less. Cut it shorter.`);
  const c = checkClip(clip, sendEngine); if (c) p.push(c);
  const l = checkClipLink(link); if (l) p.push(l);
  return p;
}

// ---------- the request (what is sent, built from the draft package) ----------
// pkg = buildJobPackage(shot). Returns a plain object; nothing in it is a key or a token.
// sendEngine 'videoedit': the request has sendEngine + resolution and NO control or strength; an optional videoeditRef (the plain refImageUrl argument is still ignored here; https .png/.jpg/.webp, the router's reference_image) is added only when given; 'vace' (default) is exactly as before.
export function buildSendRequest({ shot, pkg, clipLink, strength = DEFAULT_STRENGTH, refImageUrl, control = CONTROL, sendEngine = DEFAULT_SEND_ENGINE, resolution, videoeditRef } = {}) {
  checkSendEngine(sendEngine);
  if (resolution === undefined) resolution = defaultResolutionFor(sendEngine);   // vace: ignored; videoedit 720P (unchanged); wan30 480P, the cheapest, for the first test
  const bad = sendProblems({ shot, clip: { name: 'x.mp4', type: 'video/mp4', bytes: 1 }, link: clipLink, sendEngine });
  if (bad.length) throw new Error(bad[0]);
  if (!pkg || pkg.shotId !== shot.id || pkg.engine !== shotEngineFor(sendEngine)) throw new Error('The draft package does not match this shot.');
  if (sendEngine === SEND_ENGINE_VACE) {
    if (typeof strength !== 'number' || !(strength >= 0 && strength <= 1)) throw new Error('strength must be a number from 0 to 1');
    if (!CONTROLS.includes(control)) throw new Error(`control must be one of ${CONTROLS.join(', ')}`);
  } else checkResolutionFor(sendEngine, resolution);
  const prompt = String(pkg.prompt ?? '').trim();
  if (!prompt) throw new Error('The prompt is empty.');
  if (prompt.length > MAX_PROMPT) throw new Error(`The prompt is ${prompt.length} characters; the limit for sending is ${MAX_PROMPT}.`);
  if (sendEngine === SEND_ENGINE_VIDEOEDIT || sendEngine === SEND_ENGINE_WAN30) {
    const out = { engine: shotEngineFor(sendEngine), sendEngine, shotId: shot.id, take: shot.takes.length, videoUrl: clipLink.trim(), prompt, seconds: shot.seconds, resolution };
    const bad = videoeditRefProblem(videoeditRef); if (bad) throw new Error(bad);
    if (typeof videoeditRef === 'string' && videoeditRef.trim()) out.refImageUrl = videoeditRef.trim();   // optional; blank leaves the body exactly as before
    return out;
  }
  const req = { engine: SEND_ENGINE, shotId: shot.id, take: shot.takes.length, videoUrl: clipLink.trim(), prompt, control, strength, seconds: shot.seconds };
  if (refImageUrl) { const e = checkLink(refImageUrl, 'The reference picture link', /\.(png|jpe?g|webp)$/i, 'a .png, .jpg or .webp picture'); if (e) throw new Error(e); req.refImageUrl = refImageUrl.trim(); }
  return req;
}

// ---------- the estimate shown before sending ----------
// Plain words for a beginner: what the number on screen is. Shown next to the estimate in the Film panel and in the confirm step. No number or rule depends on them.
export const ESTIMATE_EXPLAIN = 'This is an estimate, not a price. The provider measures the real usage and charges for that. Nothing is spent until you confirm and press Make it real again.';
export const ESTIMATE_EXPLAIN_CONFIRM = 'This is an estimate, not a price. Alibaba measures the real usage and charges your own Alibaba account for that. Nothing is spent until you tick the box and press Make it real again.';
export const SUCCESSOR_RATE_NOTE = `wan3.0-video costs about US$${SUCCESSOR_PRICE_PER_SECOND['480P'].toFixed(2)} per billed second at 480P, US$${SUCCESSOR_PRICE_PER_SECOND['720P'].toFixed(2)} at 720P and US$${SUCCESSOR_PRICE_PER_SECOND['1080P'].toFixed(2)} at 1080P, and the billed time is the clip you send plus the clip you get back, with no free part counted here.`;
const usd = (v) => `US$${v.toFixed(2)}`;
export function sendEstimate(request, freeSecondsLeft) {
  if (request.sendEngine === SEND_ENGINE_WAN30) {
    const v = successorEstimate({ seconds: request.seconds, resolution: request.resolution });
    return { ...v, text: `${usd(v.lowUsd)} for ${v.billedSeconds} billed s at ${v.resolution} (${v.seconds} s of clip in plus ${v.seconds} s out, at US$${v.perSecond.toFixed(2)} a second). ${SUCCESSOR_RATE_NOTE} This route has never been run, so the real charge is unknown (${ESTIMATE_LABEL}).` };
  }
  if (request.sendEngine === SEND_ENGINE_VIDEOEDIT) {
    const v = videoeditEstimate({ seconds: request.seconds, resolution: request.resolution });
    return { ...v, text: `${usd(v.lowUsd)} for ${v.billedSeconds} billed s at ${v.resolution} (${v.seconds} s of clip in plus ${v.seconds} s out). ${RATE_NOTE} (${ESTIMATE_LABEL}).` };
  }
  const e = estimateCost({ seconds: request.seconds, engine: SEND_ENGINE, retakes: 0, ...(freeSecondsLeft === undefined ? {} : { freeSecondsLeft }) });
  return { ...e, text: `${usd(e.lowUsd)} to ${usd(e.highUsd)} for ${e.billedSeconds} s (${ESTIMATE_LABEL}). The first ${Math.min(50, e.billedSeconds)} s may be free, once, if your Alibaba account is still inside its free part (not checked).` };
}
// The words of the confirm step. Always contains the estimate and its label.
export function confirmSummary(request, used = 0) {
  const e = sendEstimate(request);
  return {
    estimate: e,
    lines: [
      `Send one ${request.seconds} s shot to Alibaba (${request.sendEngine === SEND_ENGINE_VIDEOEDIT ? `${VIDEOEDIT.model}, ${request.resolution}, no depth or pose control` : request.sendEngine === SEND_ENGINE_WAN30 ? `${SUCCESSOR_MODEL}, ${request.resolution}, no depth or pose control, a test route that has never been run` : 'wan2.1-vace-plus'}) through your own Syok router and your own Alibaba key.`,
      isOssLink(request.videoUrl)
        ? `The clip is saved in Alibaba's temporary storage for 48 hours under your own Alibaba key, and Alibaba reads it from there: ${request.videoUrl}`
        : `Alibaba will download this link, so anyone with it can see the clip: ${request.videoUrl}`,
      ...(request.refImageUrl ? [`Reference picture Alibaba will download: ${request.refImageUrl}`] : []),
      `Cost: ${e.text}`,
      ESTIMATE_EXPLAIN_CONFIRM,
      `${SEND_RULE} Sends that started a job in this tab and did not fail: ${used}. A failed send is not counted.`,
    ],
  };
}

// ---------- the confirm gate: nothing is sent unless the exact request on screen was confirmed, and sends are counted ----------
export function createGate({ used = 0 } = {}) {
  if (!Number.isInteger(used) || used < 0) throw new Error('bad gate settings');
  let staged = null, confirmed = false, count = used;
  const fp = (r) => JSON.stringify(r);
  return {
    state: () => ({ used: count, staged: staged !== null, confirmed }),
    stage(request) { const f = fp(request); if (f !== staged) { staged = f; confirmed = false; } },
    unstage() { staged = null; confirmed = false; },
    confirm() { if (staged === null) throw new Error('Review the send first.'); confirmed = true; },
    unconfirm() { confirmed = false; },
    // started(): the engine took the job. failed(): that job came to nothing, so it is taken off the count again.
    started() { count += 1; return count; },
    failed() { count = Math.max(0, count - 1); return count; },
    // Call right before the network call. Throws unless this exact request was confirmed; then the confirmation is used up.
    beginSend(request) {
      if (staged === null || fp(request) !== staged) throw new Error('This is not the request you reviewed.');
      if (!confirmed) throw new Error('Confirm the send first.');
      confirmed = false; staged = null;
      return { n: count + 1 };
    },
  };
}

// ---------- a finished clip ----------
// '' when the address is a usable finished clip: a public https .mp4, or a data:video/mp4 address (the Modal route sends the clip itself)
// of a believable size whose first bytes really are an MP4's. Nothing is fetched here.
const DATA_MP4 = 'data:video/mp4;base64,';
export const isDataClip = (url) => typeof url === 'string' && url.startsWith(DATA_MP4);
export const dataClipBytes = (url) => { const b = url.length - DATA_MP4.length; return Math.floor((b * 3) / 4) - (url.endsWith('==') ? 2 : url.endsWith('=') ? 1 : 0); };
export function checkResultVideo(url) {
  if (!isDataClip(url)) return checkLink(url, 'The finished clip link');
  const body = url.slice(DATA_MP4.length);
  if (body.length < 16 || body.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(body)) return 'The finished clip is not readable.';
  if (dataClipBytes(url) > MAX_RESULT_BYTES) return `The finished clip is over ${MAX_RESULT_BYTES / 1048576} MB, so this page does not open it.`;
  if (atob(body.slice(0, 16)).slice(4, 8) !== 'ftyp') return 'The finished clip is not an MP4 file.';
  return '';
}

// ---------- the job: poll state machine ----------
export const isTerminal = (t) => t.state === 'done' || t.state === 'failed' || t.state === 'cancelled';
export function createTask({ shotId, take, taskId, now }) {
  return { shotId, take, taskId, state: 'queued', startedAt: now, polls: 0, errors: 0, resultUrl: null, error: null, reason: null };
}
// parsed = parsePoll(answer). A finished task never changes again (so one take has one result).
// provider / where name the engine's owner in the messages; check decides which finished-clip addresses are accepted (default: a public https .mp4 only).
export function applyPoll(task, parsed, now, { timeoutMs = POLL_TIMEOUT_MS, provider = 'Alibaba', where = "Alibaba's console", check = (u) => checkLink(u, 'The finished clip link') } = {}) {
  if (isTerminal(task)) return task;
  const t = { ...task, polls: task.polls + 1, errors: 0 };
  if (parsed.state === 'done') {
    const bad = check(parsed.videoUrl ?? '');
    if (bad) return { ...t, state: 'failed', error: `${provider} said the clip is done but sent no usable link.`, reason: 'no_link' };
    return { ...t, state: 'done', resultUrl: parsed.videoUrl.trim() };
  }
  if (parsed.state === 'failed') return { ...t, state: 'failed', error: parsed.error || `${provider} could not make this clip.`, reason: 'engine' };
  if (parsed.state === 'cancelled') return { ...t, state: 'cancelled', reason: 'engine' };
  if (now - task.startedAt > timeoutMs) return { ...t, state: 'failed', error: `No answer after ${Math.round(timeoutMs / 60000)} minutes. Check ${where} before trying again; the job may still be running there.`, reason: 'timeout' };
  return { ...t, state: parsed.state };
}
// A poll that could not be read or reached. Three in a row fail the task (the job may still run at the provider).
export function applyPollError(task, message, now, { timeoutMs = POLL_TIMEOUT_MS, provider = 'Alibaba' } = {}) {
  if (isTerminal(task)) return task;
  const t = { ...task, errors: task.errors + 1 };
  if (t.errors >= MAX_POLL_ERRORS) return { ...t, state: 'failed', error: `Could not check the job ${MAX_POLL_ERRORS} times in a row (${message}). It may still be running at ${provider}.`, reason: 'poll_errors' };
  if (now - task.startedAt > timeoutMs) return { ...t, state: 'failed', error: 'No answer in time.', reason: 'timeout' };
  return t;
}
// Stops this page from asking. It does NOT stop the job at Alibaba (no cancel call is built), so it may still be billed.
export function cancelTask(task) { return isTerminal(task) ? task : { ...task, state: 'cancelled', reason: 'user' }; }
// Plain words for the Stop waiting button and the job line. Stopping only stops THIS PAGE from asking: no cancel call exists, so the provider may still finish and charge.
export const STOP_WARNING = 'Stop waiting only stops this page from asking. It does not cancel the job: the provider may still finish the clip and charge for it.';
export const STOPPED_NOTE = 'This page stopped asking. The job was NOT cancelled: the provider may still finish the clip and charge for it.';
export const JOB_ID_NOTE = 'To see whether it finished or was charged, look for this job id in your Alibaba console.';
// The line shown under the Film panel's Send box for the current job. Starts exactly as before ("Take N: state. error"); then the job id, and the warnings that apply.
export function taskLine(t) {
  if (!t) return '';
  const parts = [`Take ${t.take}: ${t.state}${t.error ? `. ${t.error}` : ''}`];
  if (t.state === 'cancelled' && t.reason === 'user') parts.push(STOPPED_NOTE);
  else if (!isTerminal(t)) parts.push(STOP_WARNING);
  if (String(t.provider).startsWith('MiniMax H3')) parts.push(`To see whether it finished or what it cost, look in your ${t.provider.replace('MiniMax H3 on ', '')} account.`);
  else if (t.provider === 'Modal') parts.push('To see whether it finished or what it cost, look in your Modal dashboard.');
  else if (typeof t.taskId === 'string' && t.taskId) parts.push(`Job id: ${t.taskId}. ${JOB_ID_NOTE}`);
  return parts.join('. ').replace(/\.\. /g, '. ');
}
// One result per take: a second result for the same shot and take is refused, and only a done task can be recorded.
export const resultKey = (t) => `${t.shotId}#${t.take}`;
export function addResult(results, task) {
  if (task.state !== 'done' || !task.resultUrl) throw new Error('Only a finished job has a result.');
  const k = resultKey(task);
  if (Object.hasOwn(results, k)) throw new Error('This take already has its result.');
  return { ...results, [k]: { url: task.resultUrl, taskId: task.taskId } };
}
