// The second Alibaba send route: wan2.7-videoedit (router: ?engine=videoedit on the stage call, engine 'videoedit' in the repaint body).
// Pure: no DOM, no network, no keys. The default route stays 'vace' (wan2.1-vace-plus) and nothing about it changes; this file only holds what is
// different when the owner picks videoedit: clip length 2 to 10 s, mp4 or mov, a resolution (720P or 1080P) that sets the price per second,
// and NO depth/pose/strength control (so the page must not send one and shows the control picker greyed out).
// Prices are the figures the router/PLAN documents for wan2.7-videoedit; they are an estimate and not measured against a real charge.
// Third route (the successor test entry): wan3.0-video, router engine 'wan30'. It belongs to the successor shot engine, not to the Alibaba vace shot engine.
import { SUCCESSOR_SEND, successorSecondsProblem, successorResolutionProblem } from './successor.mjs';
export const SEND_ENGINE_VACE = 'vace';
export const SEND_ENGINE_VIDEOEDIT = 'videoedit';
export const SEND_ENGINE_WAN30 = 'wan30';
export const SEND_ENGINES = Object.freeze([SEND_ENGINE_VACE, SEND_ENGINE_VIDEOEDIT, SEND_ENGINE_WAN30]);
export const DEFAULT_SEND_ENGINE = SEND_ENGINE_VACE;
export const SEND_ENGINE_NAMES = Object.freeze({ vace: 'wan2.1-vace-plus (depth control, up to 5 s)', videoedit: 'wan2.7-videoedit (no control picker, 2 to 10 s)', wan30: 'wan3.0-video (newer, never tried for real, clips of 2 to 15 s)' });

export const VIDEOEDIT = Object.freeze({
  model: 'wan2.7-videoedit',
  minSeconds: 2,
  maxSeconds: 10,
  resolutions: Object.freeze(['720P', '1080P']),
  defaultResolution: '720P',
  usdPerSecond: Object.freeze({ '720P': 0.10, '1080P': 0.15 }),
  clipTypes: Object.freeze(['video/mp4', 'video/quicktime']),
  clipExtensions: /\.(mp4|mov)$/i,
});
export const VACE_MAX_SECONDS = 5;

export const isSendEngine = (e) => SEND_ENGINES.includes(e);
export const checkSendEngine = (e) => { if (!isSendEngine(e)) throw new Error(`unknown send engine "${e}" (allowed: ${SEND_ENGINES.join(', ')})`); return e; };
export const maxSecondsFor = (e) => (checkSendEngine(e) === SEND_ENGINE_VIDEOEDIT ? VIDEOEDIT.maxSeconds : e === SEND_ENGINE_WAN30 ? SUCCESSOR_SEND.maxSeconds : VACE_MAX_SECONDS);
export const minSecondsFor = (e) => (checkSendEngine(e) === SEND_ENGINE_VIDEOEDIT ? VIDEOEDIT.minSeconds : e === SEND_ENGINE_WAN30 ? SUCCESSOR_SEND.minSeconds : 0);

// The control picker (depth, pose ...) belongs to vace only. '' = the picker is usable, else the one-line reason it is greyed out.
export const controlDisabledReason = (e) => (checkSendEngine(e) === SEND_ENGINE_VIDEOEDIT ? 'wan2.7-videoedit has no depth, pose or strength control, so nothing is sent for them.' : e === SEND_ENGINE_WAN30 ? 'wan3.0-video has no depth, pose or strength control, so nothing is sent for them.' : '');
// The resolutions a route offers, its default, and the check. vace sends none (fixed 720P on the router side).
export const resolutionsFor = (e) => (checkSendEngine(e) === SEND_ENGINE_WAN30 ? SUCCESSOR_SEND.resolutions : VIDEOEDIT.resolutions);
export const defaultResolutionFor = (e) => (checkSendEngine(e) === SEND_ENGINE_WAN30 ? SUCCESSOR_SEND.defaultResolution : VIDEOEDIT.defaultResolution);
export function checkResolutionFor(e, r) { if (checkSendEngine(e) === SEND_ENGINE_WAN30) { const bad = successorResolutionProblem(r); if (bad) throw new Error(bad); return r; } return checkResolution(r); }
export const sendSecondsProblem = (e, seconds) => (checkSendEngine(e) === SEND_ENGINE_WAN30 ? successorSecondsProblem(seconds) : videoeditSecondsProblem(seconds));

export function checkResolution(r) {
  if (!VIDEOEDIT.resolutions.includes(r)) throw new Error(`resolution must be one of ${VIDEOEDIT.resolutions.join(' or ')}`);
  return r;
}
// Length rule for videoedit: a WHOLE number of seconds, 2 to 10. '' when fine, else one plain sentence.
// DECISION: the router refuses a fractional length for wan2.7-videoedit, so the page refuses it first (before any paid call) and says how to fix it. Shot lengths
// are already rounded to 3 decimals (src/film.mjs), so float noise such as 3.9999999999999996 cannot reach this rule and no tolerance is used: 4.5 is refused, 4 and 4.0 pass.
// The request body is not touched: a whole number is sent exactly as before.
export function videoeditSecondsProblem(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < VIDEOEDIT.minSeconds || seconds > VIDEOEDIT.maxSeconds) return `This shot is ${seconds} s; wan2.7-videoedit takes ${VIDEOEDIT.minSeconds} to ${VIDEOEDIT.maxSeconds} s. Cut it shorter or make it longer.`;
  if (!Number.isInteger(seconds)) return `This shot is ${seconds} s; wan2.7-videoedit only takes a whole number of seconds. Change the shot length to a whole number of seconds (for example ${Math.round(seconds)} s) by moving its start or end time.`;
  return '';
}
// Clip name / type for videoedit (mp4 or mov). Same shape as filmsend.checkClip's input.
export function videoeditClipProblem(clip, maxBytes) {
  if (!clip || typeof clip.name !== 'string') return 'Choose the clip file so its name and size can be checked (it is not uploaded).';
  if (!VIDEOEDIT.clipExtensions.test(clip.name) || (clip.type && !VIDEOEDIT.clipTypes.includes(clip.type))) return 'The clip must be an MP4 or MOV file.';
  if (!Number.isFinite(clip.bytes) || clip.bytes <= 0) return 'The clip file looks empty.';
  if (clip.bytes > maxBytes) return `The clip is ${(clip.bytes / 1048576).toFixed(1)} MB; the limit is ${maxBytes / 1048576} MB.`;
  return '';
}

// Billing rule read on Alibaba's page (help/en/model-studio/wan2-7-videoedit, 25 Dec 2026): input and output videos are both billed by the second, at the price of the output size.
// The $ per second note, always with both prices, so the estimate line says what drives the number.
export const RATE_NOTE = 'wan2.7-videoedit costs about US$0.10 per second at 720P and US$0.15 per second at 1080P, counting both the clip you send and the video you get back, with no free part counted here.';
export function videoeditEstimate({ seconds, resolution = VIDEOEDIT.defaultResolution, retakes = 0 } = {}) {
  checkResolution(resolution);
  const bad = videoeditSecondsProblem(seconds); if (bad) throw new Error(bad);
  if (!Number.isInteger(retakes) || retakes < 0 || retakes > 20) throw new Error('retakes must be a whole number from 0 to 20');
  const perSecond = VIDEOEDIT.usdPerSecond[resolution], billedSeconds = seconds * 2 * (1 + retakes);   // the clip sent in is billed as well as the video that comes out
  const usd = Math.round(billedSeconds * perSecond * 10000) / 10000;
  return { label: 'estimate, not measured', engine: SEND_ENGINE_VIDEOEDIT, resolution, perSecond, seconds, retakes, billedSeconds, lowUsd: usd, highUsd: usd, note: RATE_NOTE };
}

// Optional reference picture for videoedit (the router adds it as a reference_image; negative prompt and seed are NOT accepted by the repaint route).
// '' when blank or fine, else one plain sentence. Same rule as the vace reference link: public https, no sign-in part, .png .jpg .jpeg or .webp.
export const REF_IMAGE_EXTENSIONS = /\.(png|jpe?g|webp)$/i;
export function videoeditRefProblem(link) {
  if (link === undefined || link === null || link === '') return '';
  if (typeof link !== 'string') return 'The reference picture link must be text.';
  if (!link.trim()) return '';
  const s = link.trim();
  if (s.length > 2000 || !/^https:\/\/[\x21-\x7e]+$/.test(s)) return 'The reference picture link must be a public https link with no spaces.';
  let u; try { u = new URL(s); } catch { return 'The reference picture link is not a valid link.'; }
  if (u.username || u.password) return 'The reference picture link must not contain a name or password.';
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || !h.includes('.') || h.endsWith('.local') || h.endsWith('.internal') || /^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[')) return 'The reference picture link must use a public host name (not localhost or an IP address).';
  if (!REF_IMAGE_EXTENSIONS.test(u.pathname)) return 'The reference picture link must point straight at a .png, .jpg or .webp picture.';
  return '';
}
