// Film (Phase 4, editor core): shots, their states, the engine list and the cost estimate. Pure: no DOM, no network, no dependencies on a browser.
// site/editor/film-panel.js draws it. NOTHING here talks to a video engine: "Make draft" only builds a film job package (the files, the size,
// the engine and the prompt text) so the owner can see exactly what would be sent. Sending is a later step.
//
// How a shot becomes finished video (PLAN.md, "How a shot becomes finished video"): every shot is made small first (a draft) and enlarged only
// once approved, because most first attempts are retaken or dropped.
import { weatherWords } from './weather.mjs';
import { effectWords } from './effects.mjs';
import { CLIP_NAME, DEPTH_NAME, PATH_NAME } from './recorder-ui.mjs';
import { buildPrompt } from './package.mjs';
import { castPieces, castPromptFor, fitCastPrompt } from './actions.mjs';
import { LTX_ENGINE, LTX_ID, getLtxRuntime, ltxMissing, buildLtxJob, ltxEstimate } from './ltx.mjs';
import { MODAL_ID, MODAL_ENGINE, MODAL_PROMPT_MAX, MODAL_MAX_SECONDS, modalEstimate, WAN_ENGINES, WAN_IDS, wanEstimate } from './filmsend-modal.mjs';
import { DEPTH_ENGINES, DEPTH_IDS, DEPTH_PROMPT_MAX, depthEstimate, DEPTH_NOTE } from './filmsend-depth.mjs';
import { H3_ENGINES, H3_IDS, H3_MAX_SECONDS, H3_PROMPT_MAX, h3Engine, h3Estimate } from './filmsend-h3.mjs';
import { SUCCESSOR_ENGINE, SUCCESSOR_ID, SUCCESSOR_WARNING, getSuccessorRuntime, successorMissing, successorEstimate } from './successor.mjs';
import { shotSegments } from './multicam.mjs';
export { UPSCALE_TARGETS, UPSCALE_METHODS, UPSCALE_LABEL, DEFAULT_UPSCALE_TARGET, DEFAULT_UPSCALE_METHOD, planUpscale, upscaleNotes, upscaleDataText, upscaleFromData, defaultFpsFor } from './upscale.mjs';

// Sizes. The draft is 544 pixels high and NOT 540 because 960 by 544 is the size LTX's own first stage works at, and video models work in
// blocks of 16 pixels (544 = 34 x 16; 540 is not a multiple of 16). The enlarged size is exactly double in both directions: 1920 by 1088
// (1088 = 68 x 16), not 1080. Two things are not proven yet (PLAN.md; measured in Phases 4 and 8): whether LTX's first stage can be saved by
// itself as a draft, and how much GPU time the smaller size really saves.
export const DRAFT_SIZE = Object.freeze({ width: 960, height: 544 });
export const ENLARGED_SIZE = Object.freeze({ width: 1920, height: 1088 });

export const ESTIMATE_LABEL = 'estimate, not measured';
export const MAX_SECONDS = 600;
export const MAX_RETAKES = 20;

// ---------- engines (data only: nothing here calls anything) ----------
// Every fact that nobody on this project has measured or re-opened for this code is { value, unverified: true } with its source.
// Numbers come from PLAN.md ("Free ways to finish a shot", researched 10 December 2026); the plan itself says nothing was run, so no
// draft count is measured. Phase 4 closes only when an estimate has been compared with a real charge.
const U = (value, source) => ({ value, unverified: true, source });
const NOT_BUILT = 'The call to the engine is not built in this version.';
// The data layer's fallback for a shot with no engine named. It was never built, so the Film panel does not offer it first: it gives new shots the first
// engine that can send (firstSendable in ./engines.mjs: MiniMax H3 on the person's own Modal).
export const DEFAULT_ENGINE = 'wan21-vace-modal';
export const PROMPT_LIMIT = 800;            // the Alibaba routes' limit (filmsend.mjs MAX_PROMPT); the Modal route takes more
export const ENGINES = Object.freeze({
  'wan21-vace-modal': Object.freeze({
    id: 'wan21-vace-modal',
    name: 'Open Wan 2.1 VACE on your own Modal account (not built yet)',
    route: 'open-model-own-modal',
    isDefault: true,
    draftSize: { ...DRAFT_SIZE, unverified: true, source: 'PLAN.md: engine makes a draft at 960 by 544' },
    maxClipSeconds: U(null, 'PLAN.md states no maximum'),
    // US$30 free credit a month covers an estimated 160 to 390 five-second drafts (plan: "Estimated ... Not measured").
    freeAllowance: U('US$30 of Modal credit every month', 'PLAN.md, Free ways to finish a shot, route 1'),
    draftsPerFreeMonth: U({ low: 160, high: 390, clipSeconds: 5, usd: 30 }, 'PLAN.md estimate, not measured'),
    usdPerClipSecond: U({ low: 30 / 390 / 5, high: 30 / 160 / 5 }, 'derived from the plan\'s 160 to 390 drafts for US$30'),
    needs: ['Your own Modal account (it may ask for a payment card)', 'The Wan 2.1 VACE room on Modal, which is new work and not built yet'],
    missing: [NOT_BUILT, 'The Wan 2.1 VACE room on your Modal account is not built yet.', 'Your Modal account is not connected.'],
  }),
  'hosted-own-key': Object.freeze({
    id: 'hosted-own-key',
    name: 'A hosted video service on your own key (not built yet)',
    route: 'hosted-own-key',
    isDefault: false,
    draftSize: { ...DRAFT_SIZE, unverified: true, source: 'PLAN.md: 960 by 544, or the lowest size a hosted service offers' },
    maxClipSeconds: U(null, 'depends on the service; none chosen'),
    freeAllowance: U(null, 'PLAN.md found no hosted service with a renewing free allowance that accepts a whitebox clip'),
    usdPerClipSecond: U(null, 'no service chosen, so no price is known'),
    needs: ['A key of your own for the service you pick'],
    missing: [NOT_BUILT, 'No hosted service is chosen yet, so its limits and price are unknown.', 'No key is connected.'],
  }),
  'alibaba-wan21-vace-plus': Object.freeze({
    id: 'alibaba-wan21-vace-plus',
    name: 'Alibaba wan2.1-vace-plus (small free start)',
    route: 'alibaba-model-studio',
    isDefault: false,
    draftSize: { width: 1280, height: 720, label: '720P', unverified: true, source: 'PLAN.md: output fixed at 720P (1280 by 720 is our reading of "720P")' },
    maxClipSeconds: U(5, 'PLAN.md: clips of 5 seconds or less'),
    freeAllowance: U({ seconds: 50, once: true, withinDays: 90, region: 'Singapore' }, 'PLAN.md: 50 seconds, once, within 90 days of activation, Singapore region only; owner\'s account status not checked'),
    usdPerClipSecond: U({ low: 0.10, high: 0.10 }, 'PLAN.md: US$0.10 a second after the free part (International, 720P)'),
    freeSeconds: U(50, 'PLAN.md'),
    needs: ['Your own Alibaba Model Studio key', 'Alibaba\'s "Free quota only" switch on, so nothing is charged after the free part'],
    missing: [NOT_BUILT, 'The repainting call for wan2.1-vace-plus is not built yet.', 'No Alibaba key is connected.'],
  }),
  [MODAL_ID]: MODAL_ENGINE,
  ...Object.fromEntries(WAN_ENGINES.map((w) => [w.id, Object.freeze({
    id: w.id,
    name: w.label,
    route: 'open-model-own-modal',
    isDefault: false,
    uiNote: w.note,
    draftSize: { width: 832, height: 480, unverified: true, source: 'The Modal app: 480p quality at 16:9 is 832 by 480; 9:16 and 1:1 differ.' },
    maxClipSeconds: U(MODAL_MAX_SECONDS, 'The Modal app makes 1 to 5 s; the router passes on 3 or 5.'),
    freeAllowance: U('US$30 of Modal credit every month', 'modal.com/pricing, read 24 Dec 2026'),
    usdPerClipSecond: U(null, 'Modal bills GPU seconds, not clip seconds: see the estimate.'),
    needs: ['Your own Modal account with the studio app deployed (it may ask for a payment card)', 'Its address and password saved in Syok AI Creative Studio (this page never sees them)', 'A realistic start picture for the shot'],
    missing: ['Make draft sends nothing: press Make it real.', 'A start picture is needed, then the estimate and your tick.'],
  })])),
  ...Object.fromEntries(DEPTH_ENGINES.map((d) => [d.id, Object.freeze({
    id: d.id,
    name: `${d.label}: depth-guided repaint (your own ${d.provider} key)`,
    route: 'hosted-own-key-depth',
    isDefault: false,
    uiNote: DEPTH_NOTE,
    draftSize: { width: 1280, height: 720, unverified: true, source: 'The size the router asks for follows the clip and the chosen resolution.' },
    maxClipSeconds: U(d.maxSeconds, 'The engine\'s own page, read 25 Dec 2026.'),
    freeAllowance: U('none', 'No free allowance is claimed.'),
    usdPerClipSecond: U(null, `Priced by ${d.provider} per job: see the estimate.`),
    needs: [`Your own ${d.provider} key, saved in your Syok account`, 'A router that offers the depth-guided engines (router update #685)'],
    missing: ['Make draft sends nothing: press Make it real.', 'The estimate and your tick are needed before anything is sent.'],
  })])),
  ...Object.fromEntries(H3_ENGINES.map((h) => [h.id, Object.freeze({
    id: h.id,
    name: h.label,
    route: 'hosted-own-key-h3',
    isDefault: false,
    uiNote: h.note,
    draftSize: { width: 854, height: 480, unverified: true, source: 'MiniMax H3 follows the shape of the start picture.' },
    maxClipSeconds: U(H3_MAX_SECONDS, 'The router passes on 5 to 15 s for fal.ai and the Modal app takes up to 15 s; the same limit is used for Magic Hour.'),
    freeAllowance: U('none', 'No free allowance is claimed.'),
    usdPerClipSecond: U(null, `Priced by ${h.service}: see the estimate.`),
    needs: [h.territory ? 'Your own "Syok Swap H3" Modal app, connected in your Syok account' : `Your own ${h.service} key, saved in your Syok account`, 'A realistic start picture for the shot', ...(h.territory ? ['Your tick that you are outside the US, EU, UK and South Korea'] : [])],
    missing: ['Make draft sends nothing: press Make it real.', 'A start picture is needed, then the estimate and your tick.'],
  })])),
});
export const ENGINE_IDS = Object.keys(ENGINES);
// The optional LTX engine is kept out of ENGINES and ENGINE_IDS on purpose: it is off by default and is listed only while the owner has switched it on
// (availableEngineIds). Every lookup below goes through engineOf / known so a shot that already uses it still reads correctly.
// The successor test entry (Alibaba wan3.0-video, never run) is kept out the same way and is listed only while its test switch is on.
export const OPTIONAL_ENGINES = Object.freeze({ [LTX_ID]: LTX_ENGINE, [SUCCESSOR_ID]: SUCCESSOR_ENGINE });
// True while an optional engine is switched off (it is then not listed, not given to a shot and not restored from a saved state).
const optionalOff = (id) => (id === LTX_ID ? getLtxRuntime() === 'off' : id === SUCCESSOR_ID ? getSuccessorRuntime() === 'off' : false);
const known = (id) => (typeof id === 'string' && Object.hasOwn(ENGINES, id) ? ENGINES[id] : typeof id === 'string' && Object.hasOwn(OPTIONAL_ENGINES, id) ? OPTIONAL_ENGINES[id] : null);
export const engineInfo = (id) => known(id);
const engineOf = (id) => { const e = known(id); if (!e) throw new Error(`unknown engine "${id}" (allowed: ${[...ENGINE_IDS, ...Object.keys(OPTIONAL_ENGINES)].join(', ')})`); return e; };
// The engines the Film panel may list: always the built-in ones; LTX and the successor test entry only while switched on in Settings > Advanced.
export const availableEngineIds = () => [...ENGINE_IDS, ...Object.keys(OPTIONAL_ENGINES).filter((id) => !optionalOff(id))];
// An engine id the shot may be given now: an optional engine is refused while it is off.
const allowedNow = (id) => {
  engineOf(id);
  if (id === LTX_ID && optionalOff(id)) throw new Error('The LTX engine is switched off. Turn it on in Settings > Advanced first.');
  if (id === SUCCESSOR_ID && optionalOff(id)) throw new Error('The successor test entry is switched off. Turn it on in Settings > Advanced first.');
  return id;
};

// ---------- cost estimate ----------
// estimateCost({ seconds, engine, retakes, freeSecondsLeft }) -> { label, engine, billedSeconds, lowUsd, highUsd, allowed, notes }
// seconds = length of the shot. A retake costs the same as the original (PLAN.md), so billed seconds = seconds x (1 + retakes).
// lowUsd / highUsd are US dollars (null when no price is known). The label is always 'estimate, not measured'.
export function estimateCost({ seconds, engine = DEFAULT_ENGINE, retakes = 0, freeSecondsLeft } = {}) {
  const e = engineOf(engine);
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_SECONDS) throw new Error(`seconds must be a number above 0 and at most ${MAX_SECONDS}`);
  if (!Number.isInteger(retakes) || retakes < 0 || retakes > MAX_RETAKES) throw new Error(`retakes must be a whole number from 0 to ${MAX_RETAKES}`);
  const notes = ['Not measured: Phase 4 closes only when this estimate has been compared with a real charge.'];
  const billedSeconds = seconds * (1 + retakes);
  const out = { label: ESTIMATE_LABEL, engine: e.id, seconds, retakes, billedSeconds, lowUsd: null, highUsd: null, allowed: true, notes };
  const max = e.maxClipSeconds.value;
  if (max !== null && seconds > max) { out.allowed = false; notes.push(`${e.name} takes clips of ${max} seconds or less; this shot is ${seconds} seconds. Cut it shorter.`); return out; }
  if (e.id === MODAL_ID) {   // billed by GPU second, not by clip second: one run costs about the same for a 3 s or a 5 s shot
    const m = modalEstimate({ retakes });
    out.lowUsd = m.lowUsd; out.highUsd = m.highUsd; notes.push(m.text);
    return out;
  }
  if (WAN_IDS.includes(e.id)) {   // billed by GPU second, like the LTX engine
    const w = wanEstimate({ engine: e.id, retakes });
    out.lowUsd = w.lowUsd; out.highUsd = w.highUsd; notes.push(w.text);
    return out;
  }
  if (H3_IDS.includes(e.id)) {   // fal.ai: a price a second at the smallest size; Magic Hour: credits, not known here
    const v = h3Estimate({ engine: e.id, seconds, resolution: h3Engine(e.id).resolutions[0], retakes });
    out.billedSeconds = v.billedSeconds * (1 + retakes); out.lowUsd = out.highUsd = v.usd === null ? null : Math.round(v.usd * (1 + retakes) * 100) / 100; notes.push(v.text);
    return out;
  }
  if (DEPTH_IDS.includes(e.id)) {   // priced per job by the engine's own rule; the size here is the recorder's usual 1280 by 720, the send step uses the real clip's
    const d = depthEstimate({ engine: e.id, resolution: DEPTH_ENGINES.find((x) => x.id === e.id).resolutions[0], clip: { seconds, width: 1280, height: 720 } });
    out.lowUsd = out.highUsd = Math.round(d.usd * (1 + retakes) * 100) / 100; notes.push(d.text);
    return out;
  }
  const price = e.usdPerClipSecond.value;
  if (!price) { notes.push(e.id === LTX_ID ? `Cost: unknown. ${ltxEstimate({ seconds: Math.min(seconds, e.maxClipSeconds.value) }).note}` : 'No price is known for this route yet, so no cost range can be given.'); return out; }
  let paid = billedSeconds;
  if (e.id === 'alibaba-wan21-vace-plus') {
    const free = freeSecondsLeft === undefined ? e.freeSeconds.value : freeSecondsLeft;
    if (typeof free !== 'number' || !Number.isFinite(free) || free < 0) throw new Error('freeSecondsLeft must be a number of seconds, 0 or more');
    paid = Math.max(0, billedSeconds - free);
    notes.push(`The first ${Math.min(free, billedSeconds)} s fall inside the free part, once; only if your account is still inside its 90 days (not checked).`);
  } else if (e.id === 'wan21-vace-modal') {
    notes.push('Covered by Modal\'s US$30 monthly free credit until that is used up.');
  } else if (e.id === SUCCESSOR_ID) {
    paid = billedSeconds;   // the price is already per shot second, input plus output (see successor.mjs)
    notes.push(successorEstimate({ seconds: Math.min(seconds, e.maxClipSeconds.value) }).note, 'Test entry, never run: the real charge is unknown.');
  }
  const r4 = (v) => Math.round(v * 10000) / 10000;
  out.lowUsd = r4(paid * price.low); out.highUsd = r4(paid * price.high);
  return out;
}

// ---------- shots and their states ----------
// status: draft | approved | retaken | dropped | enlarged. The brief names the first four; 'enlarged' is what an approved shot becomes
// when the separate enlarge step is done ("approved -> enlarged").
export const STATUSES = Object.freeze(['draft', 'approved', 'retaken', 'dropped', 'enlarged']);
export const ACTIONS = Object.freeze(['make_draft', 'approve', 'retake', 'drop', 'enlarge']);
const NEXT = {
  draft: { make_draft: 'draft', approve: 'approved', retake: 'retaken', drop: 'dropped' },
  retaken: { make_draft: 'draft', drop: 'dropped' },
  approved: { enlarge: 'enlarged' },
  enlarged: {},
  dropped: {},
};
export const nextActions = (shot) => Object.keys(NEXT[shot.status] ?? {}).filter((a) => canDo(shot, a));
export function canDo(shot, action) {
  if (!ACTIONS.includes(action)) return false;
  if (NEXT[shot.status]?.[action] === undefined) return false;
  const t = shot.takes.length;
  if (action === 'make_draft') return shot.status === 'retaken' || t === 0;   // a draft already waiting must be judged first
  if (action === 'approve' || action === 'retake') return t > 0;
  return true;
}

const text = (v, what, max = 2000) => { if (typeof v !== 'string') throw new Error(`${what} must be text`); const s = v.trim(); if (s.length > max) throw new Error(`${what} is longer than ${max} characters`); return s; };

// A shot: one camera of the shoot. whiteboxClips lists the recorded files and the time range of this camera in them.
export function createShot({ id, cameraId, cameraName, start = 0, end, engine = DEFAULT_ENGINE, lookPicture = null, prompt = '' } = {}) {
  const sid = text(id ?? '', 'id', 100); if (!sid) throw new Error('shot needs an id');
  const cid = text(cameraId ?? '', 'cameraId', 100); if (!cid) throw new Error('shot needs a camera id');
  if (engine !== DEFAULT_ENGINE) allowedNow(engine); else engineOf(engine);
  if (typeof start !== 'number' || typeof end !== 'number' || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) throw new Error('a shot needs a start time of 0 or more and an end time after it');
  if (lookPicture !== null) text(lookPicture, 'lookPicture', 200);
  return {
    id: sid, cameraId: cid, cameraName: cameraName ? text(cameraName, 'cameraName', 100) : cid, start, end, seconds: Math.round((end - start) * 1000) / 1000,
    whiteboxClips: [{ clip: CLIP_NAME, depth: DEPTH_NAME, cameraPath: PATH_NAME, start, end }],
    lookPicture, engine, prompt: text(prompt, 'prompt'), status: 'draft', takes: [],
  };
}

export function transition(shot, action) {
  if (!shot || !STATUSES.includes(shot.status)) throw new Error('not a shot');
  if (!ACTIONS.includes(action)) throw new Error(`unknown action "${action}" (allowed: ${ACTIONS.join(', ')})`);
  if (NEXT[shot.status][action] === undefined) throw new Error(`a ${shot.status} shot cannot be ${verb(action)}`);
  if (!canDo(shot, action)) throw new Error(action === 'make_draft' ? 'This shot already has a draft waiting: approve it, retake it or drop it first.' : `Make a draft first: there is nothing to ${action} yet.`);
  const status = NEXT[shot.status][action];
  const takes = action === 'make_draft' ? [...shot.takes, makeTake(shot)] : shot.takes;
  // takeLog: what each draft was made with (draft number, engine, prompt text). Plain text only, never a link, key or token.
  const takeLog = action === 'make_draft' ? [...(shot.takeLog ?? []), { n: takes.length, engine: shot.engine, prompt: String(shot.prompt ?? '').trim().slice(0, MAX_LOG_PROMPT) }] : shot.takeLog;
  return { ...shot, status, takes, ...(takeLog ? { takeLog } : {}) };
}
export const MAX_LOG_PROMPT = 500;
// The earlier takes of a shot as plain rows for a list: draft number, engine, prompt text, status (the newest take has the shot's status, earlier ones were retaken) and whether it is the owner's pick.
export function takeRows(shot) {
  const log = Array.isArray(shot?.takeLog) ? shot.takeLog : [], takes = Array.isArray(shot?.takes) ? shot.takes : [];
  return takes.map((t, i) => ({ n: t.n, engine: t.engine, prompt: log[i] && log[i].n === t.n ? log[i].prompt : '', status: i === takes.length - 1 ? shot.status : 'retaken', picked: shot.pick === t.n }));
}
// Marks one take as the pick (or clears it with null). Only a take that exists can be picked.
export function setPick(shot, n) {
  if (n === null) { const { pick, ...rest } = shot; return rest; }
  if (!Number.isInteger(n) || n < 1 || n > shot.takes.length) throw new Error(`There is no take ${n} to pick.`);
  return { ...shot, pick: n };
}
const verb = (a) => ({ make_draft: 'made into a draft', approve: 'approved', retake: 'retaken', drop: 'dropped', enlarge: 'enlarged' })[a];
// A take records that a package was built. It never claims a video exists: rendered stays false until an engine really returns one.
function makeTake(shot) { return { n: shot.takes.length + 1, engine: shot.engine, size: { ...engineOf(shot.engine).draftSize }, packageBuilt: true, rendered: false }; }

// A take was sent: from now on it names the engine it was sent with, which may not be the one that was selected when its draft was made.
export function markSent(shot, n, engine) {
  if (!shot?.takes?.some((t) => t.n === n) || !known(engine)) return shot;
  const size = { ...engineOf(engine).draftSize };
  return { ...shot, takes: shot.takes.map((t) => (t.n === n ? { ...t, engine, size } : t)), ...(shot.takeLog ? { takeLog: shot.takeLog.map((t) => (t.n === n ? { ...t, engine } : t)) } : {}) };
}
export function setEngine(shot, engine) {
  allowedNow(engine);
  if (shot.status !== 'draft' && shot.status !== 'retaken') throw new Error('The engine can only be changed on a shot that is a draft or waiting for a retake.');
  return { ...shot, engine };
}
export function setPrompt(shot, prompt) { return { ...shot, prompt: text(prompt, 'prompt') }; }
export function setLookPicture(shot, name) { return { ...shot, lookPicture: name === null ? null : text(name, 'lookPicture', 200) }; }

// Shots from the world's shoot layer (shotSegments in multicam.mjs): with a cut list, one per cut, so a camera cut to twice gets two shots and
// nothing overlaps; with none, one per camera for the whole preview length. Existing shots (matched by id) keep their state, takes, engine and prompt.
export function shotsFromWorld(world, previous = [], engine = DEFAULT_ENGINE) {
  if (!world?.layers?.shoot) throw new Error('the world has no shoot layer');
  const old = new Map(previous.map((s) => [s.id, s]));
  // castText: the words about the people this shot sees (./actions.mjs), worked out again on every call; it is never stored.
  const people = (shot) => { const { castText, ...rest } = shot, pieces = castPieces(world, rest); return pieces.length ? { ...rest, castText: pieces } : rest; };
  return shotSegments(world).map(({ id, cameraId, name, start, end, slot, dropKey }) => {
    const parts = { ...(slot ? { slot } : {}), ...(dropKey ? { dropKey } : {}) };
    const { slot: s0, dropKey: d0, ...prev } = old.get(id) ?? {};
    if (old.has(id)) return people({ ...prev, cameraName: name, start, end, seconds: Math.round((end - start) * 1000) / 1000, whiteboxClips: [{ ...prev.whiteboxClips[0], start, end }], ...parts });
    return people({ ...createShot({ id, cameraId, cameraName: name, start, end, engine }), ...parts });
  });
}

// ---------- film job package (what would be sent; built, never sent) ----------
// world (optional): when given, the people in frame and their written actions and lines follow the sentence, within the engine's limit.
export function buildJobPackage(shot, { world } = {}) {
  const e = engineOf(shot.engine);
  const prompt = shot.prompt.trim() ? { text: shot.prompt.trim(), warnings: [] } : (() => { const r = buildPrompt({ subject: `Shot from ${shot.cameraName}`, durationSeconds: shot.seconds }, 'generic'); return { text: r.prompt, warnings: r.warnings }; })();
  const limit = e.id === MODAL_ID || WAN_IDS.includes(e.id) ? MODAL_PROMPT_MAX : H3_IDS.includes(e.id) ? H3_PROMPT_MAX : DEPTH_IDS.includes(e.id) ? DEPTH_PROMPT_MAX : PROMPT_LIMIT;
  const cast = world ? castPromptFor(world, shot, limit, prompt.text) : fitCastPrompt(prompt.text, shot.castText, limit); prompt.text = cast.text;
  // the weather the clip shows, said in words too
  const sky = world ? fitCastPrompt(prompt.text, [weatherWords(world.sky)].filter(Boolean), limit) : null;
  if (sky) { prompt.text = sky.text; if (sky.left) prompt.warnings = [...prompt.warnings, 'The weather words did not fit the engine\'s character limit and were left out.']; }
  // the effects the shot shows (fire, smoke ...), in words, after the weather and within the same limit
  const fx = world ? fitCastPrompt(prompt.text, effectWords(world, shot), limit) : null;
  if (fx) { prompt.text = fx.text; if (fx.left) prompt.warnings = [...prompt.warnings, 'Some effect words did not fit the engine\'s character limit and were left out.']; }
  if (cast.left) prompt.warnings = [...prompt.warnings, `${cast.left} note${cast.left === 1 ? '' : 's'} about people did not fit the engine's character limit and ${cast.left === 1 ? 'was' : 'were'} left out. Your sentence was kept whole.`];
  const est = estimateCost({ seconds: shot.seconds, engine: shot.engine });
  const size = { width: e.draftSize.width, height: e.draftSize.height };
  return {
    shotId: shot.id, cameraId: shot.cameraId, engine: e.id, engineName: e.name,
    size, enlargedLater: { ...ENLARGED_SIZE },
    files: { whiteboxClip: CLIP_NAME, depthPass: DEPTH_NAME, cameraPath: PATH_NAME, lookPicture: shot.lookPicture },
    range: { start: shot.start, end: shot.end, seconds: shot.seconds },
    prompt: prompt.text, warnings: [...prompt.warnings, ...(est.allowed ? [] : est.notes.slice(1)), ...(shot.lookPicture ? [] : ['No look picture chosen: the first frame is left to the engine.']), ...(e.id === LTX_ID ? ['The LTX request is text only: the whitebox clip, depth pass and look picture are not part of it, so this engine does not hold the layout of your shot.'] : []), ...(e.id === SUCCESSOR_ID ? [SUCCESSOR_WARNING] : [])],
    needs: [...e.needs],
    send: { enabled: false, missing: e.id === LTX_ID ? ltxMissing() : e.id === SUCCESSOR_ID ? successorMissing() : [...e.missing] },
    estimate: est,
    sent: false,
    ...(e.id === LTX_ID ? { ltx: ltxPart(shot, prompt.text) } : {}),
  };
}
// What the LTX job body for this shot would be, or why it cannot be built. Only text on screen: nothing here is ever sent.
function ltxPart(shot, promptText) {
  try { return { request: buildLtxJob({ prompt: promptText, seconds: shot.seconds }), refusal: null }; } catch (err) { return { request: null, refusal: String(err.message) }; }
}

// ---------- keeping shot states on this device ----------
// Film keep: remembers each shot's state on this device so a page reload brings it back. Pure: no DOM, no network, no storage calls of its own.
// The panel passes in the storage the editor already uses for Save (see src/storage.mjs); this file only builds and checks the small text.
// What is kept per shot: the camera id, the state, the engine, the prompt text and how many drafts were made. Nothing else:
// never a clip, a link (Alibaba result links expire in 48 hours), a key, a token or anything signed.

export const KEEP_FORMAT = 'syok-open-world-film-shots';
export const KEEP_VERSION = 1;
export const KEEP_NAME = 'film-shots';
export const MAX_KEEP_SHOTS = 200, MAX_KEEP_TAKES = 50, MAX_KEEP_PROMPT = 2000, MAX_KEEP_CHARS = 400000;

// Which world these states belong to: the camera ids of the shoot, sorted. A different set of cameras is a different world.
export function worldKey(world) {
  const items = world?.layers?.shoot?.items;
  if (!Array.isArray(items)) return '';
  return items.filter((i) => i && i.kind === 'camera' && typeof i.id === 'string').map((i) => i.id).sort().join('|');
}

// Text to store for these shots in this world, or null when there is nothing worth keeping (no shots, or every shot is still untouched).
export function serializeShots(world, shots) {
  const key = worldKey(world);
  if (!key || !Array.isArray(shots)) return null;
  const rows = shots.filter((s) => s && typeof s.cameraId === 'string').slice(0, MAX_KEEP_SHOTS).map((s) => ({
    cameraId: s.cameraId, ...(s.slot ? { part: s.slot } : {}), status: s.status, engine: s.engine,
    prompt: typeof s.prompt === 'string' ? s.prompt.slice(0, MAX_KEEP_PROMPT) : '',
    ...(s.auto ? { auto: true } : {}),
    takes: Array.isArray(s.takes) ? Math.min(s.takes.length, MAX_KEEP_TAKES) : 0,
  }));
  // An engine the page chose itself (auto) is not worth keeping on its own; one the person picked is.
  if (!rows.some((r) => r.status !== 'draft' || r.takes > 0 || r.prompt !== '' || !r.auto && r.engine !== DEFAULT_ENGINE)) return null;
  // Optional extras at the top level, written only when there is something in them: the take history per camera and the picked take per camera.
  const log = {}, picks = {};
  for (const s of shots.slice(0, MAX_KEEP_SHOTS)) {
    if (!s || typeof s.cameraId !== 'string') continue;
    if (Array.isArray(s.takeLog) && s.takeLog.length) log[keptKey(s)] = s.takeLog.slice(0, MAX_KEEP_TAKES).map((t) => ({ n: t.n, engine: t.engine, prompt: String(t.prompt ?? '').slice(0, MAX_LOG_PROMPT) }));
    if (Number.isInteger(s.pick)) picks[keptKey(s)] = s.pick;
  }
  return JSON.stringify({ format: KEEP_FORMAT, version: KEEP_VERSION, world: key, shots: rows, ...(Object.keys(log).length ? { log } : {}), ...(Object.keys(picks).length ? { picks } : {}) });
}

// Which kept row belongs to a shot: the camera, or for a later cut of the same camera that part of it.
function keptKey(s) { return s.slot ?? s.cameraId; }
const isInt = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
// One stored row checked against its shot; the cleaned row, or null to ignore it.
function checkRow(r, shot) {
  if (!r || typeof r !== 'object' || Array.isArray(r) || r.cameraId !== shot.cameraId) return null;
  if (!STATUSES.includes(r.status) || !known(r.engine) || optionalOff(r.engine) || typeof r.prompt !== 'string' || r.prompt.length > MAX_KEEP_PROMPT || !isInt(r.takes, MAX_KEEP_TAKES)) return null;
  if (r.status !== 'draft' && r.status !== 'dropped' && r.takes < 1) return null;   // approved / retaken / enlarged need a draft behind them
  return r;
}

const own = (o, k) => (o && typeof o === 'object' && !Array.isArray(o) && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
// Puts stored states onto freshly built shots. Anything wrong (bad JSON, wrong format, another world, a bad row) is ignored and the shots stay as they are.
// Returns { shots, restored } where restored counts the shots changed.
export function applyKept(raw, world, shots) {
  const same = { shots, restored: 0 };
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_KEEP_CHARS) return same;
  let data; try { data = JSON.parse(raw); } catch { return same; }
  if (!data || typeof data !== 'object' || data.format !== KEEP_FORMAT || data.version !== KEEP_VERSION || !Array.isArray(data.shots) || data.shots.length > MAX_KEEP_SHOTS) return same;
  if (typeof data.world !== 'string' || data.world === '' || data.world !== worldKey(world)) return same;
  const byCamera = new Map(); for (const r of data.shots) if (r && typeof r === 'object' && typeof r.cameraId === 'string') byCamera.set(typeof r.part === 'string' ? r.part : r.cameraId, r);
  let restored = 0;
  const out = shots.map((s) => {
    const r = checkRow(byCamera.get(keptKey(s)), s); if (!r) return s;
    restored += 1;
    const lg = own(data.log, keptKey(s));
    const logged = Array.isArray(lg) && lg.length === r.takes && lg.every((t, i) => t && typeof t === 'object' && t.n === i + 1 && known(t.engine) && typeof t.prompt === 'string' && t.prompt.length <= MAX_LOG_PROMPT);
    // each take keeps its own engine from the log; without a usable log, the shot's engine is all there is to go by
    const takes = Array.from({ length: r.takes }, (_, i) => { const engine = logged ? lg[i].engine : r.engine; return { n: i + 1, engine, size: { ...engineOf(engine).draftSize }, packageBuilt: true, rendered: false }; });
    const { auto, ...base } = s;   // a kept shot is the page's choice only if it was kept that way; otherwise it is left as the person had it
    const next = { ...base, ...(r.auto === true ? { auto: true } : {}), status: r.status, engine: r.engine, prompt: r.prompt.trim(), takes };
    if (logged) next.takeLog = lg.map((t) => ({ n: t.n, engine: t.engine, prompt: t.prompt }));
    const pk = own(data.picks, keptKey(s));
    if (Number.isInteger(pk) && pk >= 1 && pk <= r.takes) next.pick = pk;
    return next;
  });
  return { shots: out, restored };
}

// True when the stored text belongs to this world (used to decide whether a replaced world should clear it).
export function keptIsFor(raw, world) {
  try { const d = JSON.parse(raw); return !!d && d.format === KEEP_FORMAT && d.world === worldKey(world) && worldKey(world) !== ''; } catch { return false; }
}
