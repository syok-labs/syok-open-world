// The engine registry of the Film step: one adapter per way of turning a shot into a finished clip, so an engine can be swapped without
// touching the panel. Pure: no DOM, no network, no keys. An adapter only builds requests and reads answers; the page's bridge sends them.
// Adapter: { id, engine (the shot engine it belongs to), label, needs, built, limits, resultKinds, provider,
//   canSend(ctx) -> { ok, reasons[] }, estimate(shot, options), buildRequest(shot, ctx), start(request) -> { path, init },
//   parseStart(answer) -> { taskId, job, done }, pollCall(task), parseStatus(answer) -> { state, videoUrl, error, job? },
//   finalError(error), pollOptions, confirmLines(request, sent) }
import { ENGINE_IDS, DEFAULT_ENGINE, OPTIONAL_ENGINES, engineInfo, setEngine, PROMPT_LIMIT } from './film.mjs';
import { sendProblems, buildSendRequest, sendEstimate, confirmSummary, buildStartCall, buildPollCall, parseStart, parsePoll, checkResultVideo, shotEngineFor, maxSecondsFor, minSecondsFor, resolutionsFor, SEND_ENGINE_VACE, SEND_ENGINE_VIDEOEDIT, SEND_ENGINE_WAN30, MAX_CLIP_BYTES, SEND_RULE } from './filmsend.mjs';
import { DEPTH_ENGINES, depthClipProblem, lookProblem, depthPromptProblem, depthEstimate, depthStartCall, depthBody, depthEstimateCall, quoteText, parseDepthStart, depthJobCall, parseDepthJob, offerProblem, DEPTH_PROMPT_MAX, DEPTH_DONE, DEPTH_POLL_FOR_MS, MAX_SEND_BYTES } from './filmsend-depth.mjs';
import { H3_ENGINES, H3_FAL_ID, H3_MODAL_ID, H3_MODAL_DONE, H3_MODAL_POLL_FOR_MS, H3_SAVE_DAYS, h3ModalStart, parseH3ModalStart, h3ModalPoll, parseH3ModalStatus, h3ModalRefusal, h3ModalStopped, H3_MAX_SECONDS, H3_PROMPT_MAX, H3_POLL_FOR_MS, h3Problems, h3Estimate, buildH3Request, falStart, falPoll, parseFal, parseFalStart, falFinalError, mhStart, parseMhStart, mhPoll, parseMhPoll, h3ResultProblem } from './filmsend-h3.mjs';
import { MODAL_ID, DEPTH_GUIDED_ID, DEPTH_GUIDED_LABEL, DEPTH_GUIDED_WHY, MODAL_MAX_SECONDS, MODAL_PROMPT_MAX, MODAL_RESOLUTIONS, MODAL_SIZES, GPU_RATE, modalProblems, modalEstimate, buildModalRequest, buildModalStart, parseModalStart, buildModalPoll, parseModalPoll, modalFinalError, durationFor, WAN_ID, WAN_ENGINES, wanProblems, wanEstimate, buildWanRequest, buildWanStart } from './filmsend-modal.mjs';

const verdict = (reasons) => ({ ok: reasons.length === 0, reasons });
const signIn = (ctx) => (ctx.signedIn === false ? ['Sign in to Syok AI first.'] : []);

function alibaba(route, label, accepts) {
  return Object.freeze({
    id: `alibaba-${route}`, engine: shotEngineFor(route), route, label, provider: 'Alibaba', built: true,
    needs: { account: 'Syok AI sign-in', key: 'alibaba' },
    limits: { minSeconds: minSecondsFor(route), maxSeconds: maxSecondsFor(route), wholeSeconds: route !== SEND_ENGINE_VACE, sizes: route === SEND_ENGINE_VACE ? ['720P'] : [...resolutionsFor(route)], maxClipBytes: MAX_CLIP_BYTES, promptChars: PROMPT_LIMIT, accepts },
    resultKinds: ['https-mp4'],
    canSend: (ctx) => verdict([...signIn(ctx), ...sendProblems({ shot: ctx.shot, clip: ctx.clip, link: ctx.link, sendEngine: route })]),
    estimate: (shot, options = {}) => sendEstimate({ sendEngine: route, seconds: shot.seconds, resolution: options.resolution }),
    buildRequest: (shot, ctx) => buildSendRequest({ shot, pkg: ctx.pkg, clipLink: ctx.link, sendEngine: route, control: ctx.control, resolution: ctx.resolution, ...(route === SEND_ENGINE_VACE ? {} : { videoeditRef: ctx.refImage }) }),
    start: buildStartCall,
    parseStart: (answer) => { const taskId = parseStart(answer); return { taskId, job: taskId, done: null }; },
    pollCall: (task) => buildPollCall(task.job ?? task.taskId),
    parseStatus: parsePoll,
    finalError: () => false,
    pollOptions: {},
    confirmLines: (request, sent) => confirmSummary(request, sent).lines,
  });
}

// A cold Modal card takes minutes before the first frame (and a first run downloads the model), so LTX is asked about for longer than Alibaba's 10 minutes.
export const LTX_POLL_FOR_MS = 35 * 60000;
const modal = Object.freeze({
  id: MODAL_ID, engine: MODAL_ID, route: null, label: 'LTX-2 on your own Modal account: first and last frame', provider: 'Modal', built: true,
  needs: { account: 'Syok AI sign-in', key: 'modal' },
  limits: { minSeconds: 0, maxSeconds: MODAL_MAX_SECONDS, wholeSeconds: false, sizes: MODAL_RESOLUTIONS.map((r) => `${r} ${MODAL_SIZES[r]['16:9'].join(' by ')}`), promptChars: MODAL_PROMPT_MAX, accepts: { clip: false, depth: false, firstFrame: true, lastFrame: true, pictures: 0 } },
  resultKinds: ['data-mp4', 'https-mp4'],
  frameSize: (request) => MODAL_SIZES[request.resolution]?.[request.aspect],
  canSend: (ctx) => verdict([...signIn(ctx), ...modalProblems({ shot: ctx.shot, startPicture: ctx.startPicture, endPicture: ctx.endPicture })]),
  estimate: (shot, options = {}) => modalEstimate(options),
  buildRequest: (shot, ctx) => buildModalRequest({ shot, prompt: ctx.pkg?.prompt, startPicture: ctx.startPicture, endPicture: ctx.endPicture, aspect: ctx.aspect, resolution: ctx.resolution }),
  start: buildModalStart,
  parseStart: (answer) => { const r = parseModalStart(answer); return { taskId: r.job ?? 'modal-finished', job: r.job, done: r.done }; },
  pollCall: (task) => buildModalPoll(task.job),
  parseStatus: parseModalPoll,
  finalError: modalFinalError,
  pollOptions: { provider: 'Modal', where: 'your Modal dashboard', check: checkResultVideo, timeoutMs: LTX_POLL_FOR_MS },
  confirmLines: (request, sent) => [
    `Make one ${request.duration} s clip${request.duration === durationFor(request.seconds) && request.duration !== request.seconds ? ` (your shot is ${request.seconds} s; the engine only makes 3 s or 5 s)` : ''} with LTX-2 on your own Modal account, through your own Syok router. First and last frame, ${request.resolution}, ${request.aspect}.`,
    'Your start picture, your end picture and the words below are sent to Modal. The camera move between the two pictures is not guaranteed.',
    `Words sent: ${request.prompt}`,
    `Cost: ${modalEstimate().text}`,
    'This is an estimate, not a price. Modal measures the real GPU time and charges your own Modal account for it. Nothing is spent until you tick the box and press Make it real again.',
    `${SEND_RULE} Sends that started a job in this tab and did not fail: ${sent}. A failed send is not counted.`,
  ],
});

// Wan 2.2 on the same Modal app and router route as LTX-2, from a start picture only (./filmsend-modal.mjs).
// ctx: { shot, signedIn, startPicture }. An end picture in the context is never sent.
function wan(e) {
  return Object.freeze({
    id: e.id, engine: e.id, route: null, label: e.label, provider: 'Modal', built: true, wan: true,
    needs: { account: 'Syok AI sign-in', key: 'modal' },
    limits: { minSeconds: 0, maxSeconds: MODAL_MAX_SECONDS, wholeSeconds: false, sizes: MODAL_RESOLUTIONS.map((r) => `${r} ${e.sizes[r]['16:9'].join(' by ')}`), promptChars: MODAL_PROMPT_MAX, accepts: { clip: false, depth: false, firstFrame: true, lastFrame: false, pictures: 0 } },
    resultKinds: ['data-mp4', 'https-mp4'],
    frameSize: (request) => e.sizes[request.resolution]?.[request.aspect],
    canSend: (ctx) => verdict([...signIn(ctx), ...wanProblems({ engine: e.id, shot: ctx.shot, startPicture: ctx.startPicture })]),
    estimate: (shot, options = {}) => wanEstimate({ engine: e.id, retakes: options.retakes }),
    buildRequest: (shot, ctx) => buildWanRequest({ engine: e.id, shot, prompt: ctx.pkg?.prompt, startPicture: ctx.startPicture, aspect: ctx.aspect, resolution: ctx.resolution, length: ctx.length }),
    start: buildWanStart,
    parseStart: modal.parseStart,
    pollCall: modal.pollCall,
    parseStatus: parseModalPoll,
    finalError: modalFinalError,
    pollOptions: { ...modal.pollOptions, timeoutMs: e.pollForMs },
    confirmLines: (request, sent) => [
      `Make one ${request.duration} s clip${request.duration === request.seconds ? '' : ` (your shot is ${request.seconds} s; ${request.duration} s are made)`} with ${e.says} on your own Modal account, through your own Syok router. Start picture only, ${request.resolution}, ${request.aspect}.`,
      'Your start picture and the words below are sent to Modal. No end picture is sent. The camera move is not guaranteed.',
      `Words sent: ${request.prompt}`,
      `Cost: ${wanEstimate({ engine: e.id }).text}`,
      'This is an estimate, not a price. Modal measures the real GPU time and charges your own Modal account for it. Nothing is spent until you tick the box and press Make it real again.',
      `${SEND_RULE} Sends that started a job in this tab and did not fail: ${sent}. A failed send is not counted.`,
    ],
  });
}

// Depth-guided repaint on the person's own fal.ai or WaveSpeed key, through their router (needs router update #685).
// ctx: { shot, signedIn, offered, clip: { from, type, bytes, seconds, width, height }, clipTags, look: { from, type, bytes } | null, pkg, resolution }
// clip = null with fromShot true means "this shot, not recorded yet".
function depth(e) {
  const reasons = (ctx) => {
    const s = ctx.shot;
    if (!s) return ['There is no shot selected.'];
    const out = [...signIn(ctx)];
    if (s.engine !== e.id) out.push(`Pick ${e.label} under Engine.`);
    if (s.status !== 'draft' || !s.takes?.length) out.push('Make a draft first: the package is what gets sent.');
    const offer = offerProblem(ctx.offered, e); if (offer) out.push(offer);
    if (!ctx.clip && ctx.fromShot) { if (s.seconds > e.maxSeconds || s.seconds < e.minSeconds) out.push(`This shot is ${s.seconds} s; the engine takes ${e.minSeconds} to ${e.maxSeconds} s.`); else out.push('Press Make it real to record this shot.'); }
    else { const c = depthClipProblem(ctx.clip, ctx.clipTags, e); if (c) out.push(c); }
    const look = lookProblem(ctx.look); if (look) out.push(look);
    return out;
  };
  return Object.freeze({
    id: e.id, engine: e.id, route: null, label: `${e.label}: depth-guided repaint`, provider: e.provider, built: true, depth: true,
    needs: { account: 'Syok AI sign-in', key: e.provider === 'fal.ai' ? 'fal' : 'wavespeed' },
    limits: { minSeconds: e.minSeconds, maxSeconds: e.maxSeconds, wholeSeconds: false, sizes: [...e.resolutions], maxClipBytes: MAX_SEND_BYTES, promptChars: DEPTH_PROMPT_MAX, accepts: { clip: true, depth: false, firstFrame: false, lastFrame: false, pictures: 1 } },
    resultKinds: ['router-mp4'],
    canSend: (ctx) => verdict(reasons(ctx)),
    estimate: (shot, options = {}) => depthEstimate({ engine: e.id, resolution: options.resolution ?? e.resolutions[0], clip: options.clip ?? { seconds: shot.seconds, width: 1280, height: 720 } }),
    buildRequest: (shot, ctx) => {
      const bad = reasons({ ...ctx, shot }); if (bad.length) throw new Error(bad[0]);
      const resolution = e.resolutions.includes(ctx.resolution) ? ctx.resolution : e.resolutions[0];
      const prompt = String(ctx.pkg?.prompt ?? '').trim(), words = depthPromptProblem(prompt); if (words) throw new Error(words);
      const { from, type, bytes, seconds, width, height } = ctx.clip;
      return { engine: e.id, shotId: shot.id, take: shot.takes.length, resolution, prompt, clip: { from, type, bytes, seconds, width, height }, look: ctx.look ? { from: ctx.look.from, type: ctx.look.type, bytes: ctx.look.bytes } : null };
    },
    quote: (lent) => { const body = depthBody(lent); return { body, call: depthEstimateCall(body) }; },   // lent = the request plus videoUrl (and imageUrl)
    start: depthStartCall,                       // { requestId, send: the estimate's body plus confirmToken }
    parseStart: (answer) => { const job = parseDepthStart(answer); return { taskId: job, job, done: null }; },
    pollCall: (task) => depthJobCall(task.job),
    parseStatus: parseDepthJob,
    finalError: () => false,
    pollOptions: { provider: e.provider, where: `your ${e.provider} account`, timeoutMs: DEPTH_POLL_FOR_MS, check: (u) => (u === DEPTH_DONE ? '' : 'no video') },
    confirmLines: (request, sent, quote) => [
      `Repaint one ${Math.round(request.clip.seconds * 10) / 10} s clip (${request.clip.from === 'shot' ? 'this shot, recorded just now' : 'the clip you chose from your Library'}) with ${e.label} on your own ${e.provider} key, through your own Syok router, at ${request.resolution}.`,
      `The clip${request.look ? ', your look picture' : ''} and the words below are sent: your router lends the file${request.look ? 's' : ''} to ${e.provider} for an hour.`,
      `Words sent: ${request.prompt}`,
      quote ? `Cost: ${quoteText({ engine: e.id, resolution: request.resolution, quote, pageUsd: depthEstimate({ engine: e.id, resolution: request.resolution, clip: request.clip }).usd })}` : `Cost: ${depthEstimate({ engine: e.id, resolution: request.resolution, clip: request.clip }).text}`,
      `${quote ? `The files are on your router now; nothing has gone to ${e.provider} yet. ` : ''}Nothing is spent until you tick the box and press Make it real again.`,
      `${SEND_RULE} Sends that started a job in this tab and did not fail: ${sent}. A failed send is not counted.`,
    ],
  });
}
// MiniMax H3 through a hosted service on the person's own key, or on their own Modal app (./filmsend-h3.mjs).
// ctx: { shot, signedIn, connected, startPicture, endPicture; the Modal app also: territory (their tick), blocked (a 451 answer was seen) }
// The Modal app's finished video has no link: the panel saves it to the person's storage (savesToStorage). Magic Hour needs the picture uploaded first, so its start() takes the request plus the uploaded file's name (filePath).
function h3(e) {
  const fal = e.id === H3_FAL_ID, modal = e.id === H3_MODAL_ID;
  return Object.freeze({
    id: e.id, engine: e.id, route: null, label: e.label, provider: e.says, built: true, h3: true,
    needs: { account: 'Syok AI sign-in', key: e.key },
    limits: { minSeconds: 0, maxSeconds: H3_MAX_SECONDS, wholeSeconds: false, sizes: [...e.resolutions], promptChars: H3_PROMPT_MAX, accepts: { clip: false, depth: false, firstFrame: true, lastFrame: e.lastPicture, pictures: 0 } },
    resultKinds: ['https-mp4'],
    canSend: (ctx) => verdict([...signIn(ctx), ...h3Problems({ ...ctx, engine: e.id })]),
    estimate: (shot, options = {}) => h3Estimate({ engine: e.id, seconds: shot.seconds, resolution: options.resolution, retakes: options.retakes }),
    buildRequest: (shot, ctx) => buildH3Request({ engine: e.id, shot, prompt: ctx.pkg?.prompt, startPicture: ctx.startPicture, endPicture: ctx.endPicture, resolution: ctx.resolution, connected: ctx.connected, territory: ctx.territory, blocked: ctx.blocked }),
    ...(modal ? { savesToStorage: true, territory: true, refusal: h3ModalRefusal, stopped: h3ModalStopped } : {}),
    start: fal ? falStart : modal ? h3ModalStart : (request) => mhStart(request, request.filePath),
    parseStart: fal ? parseFalStart : modal ? parseH3ModalStart : parseMhStart,
    pollCall: (task) => (fal ? falPoll : modal ? h3ModalPoll : mhPoll)(task.job),
    parseStatus: fal ? parseFal : modal ? parseH3ModalStatus : parseMhPoll,
    finalError: fal ? falFinalError : () => false,
    pollOptions: { provider: e.says, where: e.where, timeoutMs: modal ? H3_MODAL_POLL_FOR_MS : H3_POLL_FOR_MS, check: modal ? (url) => (url === H3_MODAL_DONE ? '' : 'not finished') : h3ResultProblem },
    confirmLines: (request, sent) => [
      `Make one ${request.duration} s clip${request.duration === request.seconds ? '' : ` (your shot is ${request.seconds} s; at least 5 whole seconds are made)`} with ${e.says} on your own ${modal ? 'Modal account' : `${e.service} key`}, through your own Syok router, at ${request.resolution}.`,
      `${request.endPicture ? 'Your start picture, your end picture' : 'Your start picture'} and the words below are sent to ${modal ? 'your own Modal app' : e.service}. The camera move is not guaranteed.`,
      ...(modal ? [`The finished clip is then copied into your own Cloudflare storage and kept there ${H3_SAVE_DAYS} days, so connect Storage in Syok AI first. If the model files are not on your Modal account yet, their download starts instead and no clip is made.`] : []),
      `Words sent: ${request.prompt}`,
      `Cost: ${h3Estimate({ engine: e.id, seconds: request.seconds, resolution: request.resolution }).text}`,
      `${e.service} charges your own account for it. Nothing is spent until you tick the box and press Make it real again.`,
      `${SEND_RULE} Sends that started a job in this tab and did not fail: ${sent}. A failed send is not counted.`,
    ],
  });
}
// Kept so an old saved choice still has a name and a reason. It is not in the Engine list and cannot be built or sent.
const depthGuided = Object.freeze({
  id: DEPTH_GUIDED_ID, engine: null, route: null, label: DEPTH_GUIDED_LABEL, provider: 'Modal', built: false, disabledReason: DEPTH_GUIDED_WHY,
  needs: { account: 'Syok AI sign-in', key: 'modal' },
  limits: { minSeconds: 0, maxSeconds: 0, sizes: [], accepts: { clip: true, depth: true, firstFrame: true, lastFrame: false, pictures: 0 } },
  resultKinds: [],
  canSend: () => verdict([DEPTH_GUIDED_WHY]),
  estimate: () => null,
  buildRequest: () => { throw new Error(DEPTH_GUIDED_WHY); },
});

export const ADAPTERS = Object.freeze([
  modal,
  ...WAN_ENGINES.map(wan),
  alibaba(SEND_ENGINE_VACE, 'Alibaba wan2.1-vace-plus (depth control)', { clip: true, depth: false, firstFrame: false, lastFrame: false, pictures: 0 }),
  alibaba(SEND_ENGINE_VIDEOEDIT, 'Alibaba wan2.7-videoedit', { clip: true, depth: false, firstFrame: false, lastFrame: false, pictures: 1 }),
  alibaba(SEND_ENGINE_WAN30, 'Alibaba wan3.0-video (successor test entry)', { clip: true, depth: false, firstFrame: false, lastFrame: false, pictures: 1 }),
  ...DEPTH_ENGINES.map(depth),
  ...H3_ENGINES.map(h3),
  depthGuided,
]);
export const adapterById = (id) => ADAPTERS.find((a) => a.id === id) ?? null;
// The adapter for a shot engine (and, for Alibaba, the chosen send route). null = that engine has no way to send.
export function adapterFor(shotEngine, route) {
  const mine = ADAPTERS.filter((a) => a.built && a.engine === shotEngine);
  return mine.find((a) => a.route === route) ?? mine[0] ?? null;
}
export const canEverSend = (shotEngine) => adapterFor(shotEngine) !== null;
// The engine a new shot gets: the data layer's default when it can send, else NEW_SHOT_ENGINE (MiniMax H3 on the person's own Modal), else the first that can.
// Changing the default for new shots is this one line (the owner's decision).
export const NEW_SHOT_ENGINE = H3_MODAL_ID;
export const firstSendable = (ids = ENGINE_IDS) => [DEFAULT_ENGINE, NEW_SHOT_ENGINE, ...ids].find((id) => ids.includes(id) && canEverSend(id)) ?? ids[0];
// MiniMax H3's licence leaves out some countries. Once it has been refused (only the router and the app decide that), new shots start on the fallback engine named here:
// Wan 2.2 (the owner's decision, 27 Dec 2026, after seeing one test run of each: the cheaper, quicker Wan 2.2, not Wan 2.2 A14B). Change the fallback on this one line (and its sentence).
export const H3_FALLBACK_ENGINE = WAN_ID;
export const H3_SWITCH_LINE = 'MiniMax H3 is not available where you are, so this shot now uses Wan 2.2, which has no such limit.';
export const newShotEngine = (h3Refused = false, ids = ENGINE_IDS) => (h3Refused ? H3_FALLBACK_ENGINE : firstSendable(ids));
// shot.auto: the page chose this shot's engine. Picking an engine by hand takes the mark off, and the page never changes a hand-picked engine.
export function pickEngine(shot, id) { const { auto, ...rest } = shot; return setEngine(rest, id); }
// The shot to use instead after MiniMax H3 was refused, or null to leave it as it is (hand-picked, another engine, or past changing).
// unsent: the refusal came before any clip was made, so the waiting draft is re-marked with the new engine too.
export function afterH3Refusal(shot, { unsent = true } = {}) {
  if (!shot?.auto || shot.engine !== H3_MODAL_ID || (shot.status !== 'draft' && shot.status !== 'retaken')) return null;
  const next = setEngine(shot, H3_FALLBACK_ENGINE), last = next.takes.length - 1;
  if (!unsent || shot.status !== 'draft' || last < 0) return next;
  const size = { ...engineInfo(H3_FALLBACK_ENGINE).draftSize };
  return { ...next, takes: next.takes.map((t, i) => (i === last ? { ...t, engine: H3_FALLBACK_ENGINE, size } : t)), ...(next.takeLog ? { takeLog: next.takeLog.map((t) => (t.n === last + 1 ? { ...t, engine: H3_FALLBACK_ENGINE } : t)) } : {}) };
}
// The Engine list: only engines that can send, the default first. The optional engines (switched on by the owner in Settings > Advanced) stay listed
// while they are on. Engines this version cannot send with are not offered; an old shot that names one is moved by replaceGone below.
const offered = (id) => canEverSend(id) || Object.hasOwn(OPTIONAL_ENGINES, id);
export function engineOptions(ids = ENGINE_IDS) {
  return ids.filter(offered).sort((a, b) => (canEverSend(b) - canEverSend(a)) || ((b === firstSendable(ids)) - (a === firstSendable(ids))))
    .map((id) => ({ id, label: engineInfo(id).name }));
}
export const GONE_LINE = (name) => `A saved shot named a video engine that cannot send, so it now uses ${name}.`;
// Shots that name an engine the list no longer offers are moved to `to`. Returns { shots, moved }; nothing is sent and past drafts keep their record.
export function replaceGone(shots, to) {
  let moved = 0;
  const next = shots.map((s) => { if (offered(s.engine)) return s; moved++; return { ...s, engine: to, auto: true }; });
  return { shots: next, moved };
}

export const MODAL_NOTE = `Character pictures cannot go along separately: put your characters into the start and end pictures (Picture Maker takes reference pictures). GPU price read at ${GPU_RATE.source} on ${GPU_RATE.read}.`;
