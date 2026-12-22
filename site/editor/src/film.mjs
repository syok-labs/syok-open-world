// Film (Phase 4, editor core): shots, their states, the engine list and the cost estimate. Pure: no DOM, no network, no dependencies on a browser.
// site/editor/film-panel.js draws it. NOTHING here talks to a video engine: "Make draft" only builds a film job package (the files, the size,
// the engine and the prompt text) so the owner can see exactly what would be sent. Sending is a later step.
//
// How a shot becomes finished video (PLAN.md, "How a shot becomes finished video"): every shot is made small first (a draft) and enlarged only
// once approved, because most first attempts are retaken or dropped.
import { CLIP_NAME, DEPTH_NAME, PATH_NAME } from './recorder-ui.mjs';
import { buildPrompt } from './package.mjs';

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
export const DEFAULT_ENGINE = 'wan21-vace-modal';
export const ENGINES = Object.freeze({
  'wan21-vace-modal': Object.freeze({
    id: 'wan21-vace-modal',
    name: 'Open Wan 2.1 VACE on your own Modal account (default)',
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
    name: 'A hosted video service on your own key',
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
});
export const ENGINE_IDS = Object.keys(ENGINES);
const engineOf = (id) => { const e = ENGINES[id]; if (!e) throw new Error(`unknown engine "${id}" (allowed: ${ENGINE_IDS.join(', ')})`); return e; };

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
  const price = e.usdPerClipSecond.value;
  if (!price) { notes.push('No price is known for this route yet, so no cost range can be given.'); return out; }
  let paid = billedSeconds;
  if (e.id === 'alibaba-wan21-vace-plus') {
    const free = freeSecondsLeft === undefined ? e.freeSeconds.value : freeSecondsLeft;
    if (typeof free !== 'number' || !Number.isFinite(free) || free < 0) throw new Error('freeSecondsLeft must be a number of seconds, 0 or more');
    paid = Math.max(0, billedSeconds - free);
    notes.push(`The first ${Math.min(free, billedSeconds)} s fall inside the free part, once; only if your account is still inside its 90 days (not checked).`);
  } else if (e.id === 'wan21-vace-modal') {
    notes.push('Covered by Modal\'s US$30 monthly free credit until that is used up.');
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
  engineOf(engine);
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
  return { ...shot, status, takes };
}
const verb = (a) => ({ make_draft: 'made into a draft', approve: 'approved', retake: 'retaken', drop: 'dropped', enlarge: 'enlarged' })[a];
// A take records that a package was built. It never claims a video exists: rendered stays false until an engine really returns one.
function makeTake(shot) { return { n: shot.takes.length + 1, engine: shot.engine, size: { ...engineOf(shot.engine).draftSize }, packageBuilt: true, rendered: false }; }

export function setEngine(shot, engine) {
  engineOf(engine);
  if (shot.status !== 'draft' && shot.status !== 'retaken') throw new Error('The engine can only be changed on a shot that is a draft or waiting for a retake.');
  return { ...shot, engine };
}
export function setPrompt(shot, prompt) { return { ...shot, prompt: text(prompt, 'prompt') }; }
export function setLookPicture(shot, name) { return { ...shot, lookPicture: name === null ? null : text(name, 'lookPicture', 200) }; }

// Shots from the world's shoot layer: one per camera, the time range from the cut list (a camera cut in twice gets its first range and the
// total seconds). With no cut list every camera gets the whole preview length. Existing shots keep their state, takes, engine and prompt.
export function shotsFromWorld(world, previous = []) {
  const layer = world?.layers?.shoot; if (!layer) throw new Error('the world has no shoot layer');
  const cams = (layer.items ?? []).filter((i) => i.kind === 'camera');
  const total = layer.duration ?? 10, cuts = layer.cuts ?? [];
  const old = new Map(previous.map((s) => [s.cameraId, s]));
  return cams.map((c) => {
    const mine = cuts.filter((k) => k.camera === c.id);
    const start = mine.length ? Math.min(...mine.map((k) => k.start)) : 0;
    const end = mine.length ? Math.max(...mine.map((k) => k.end)) : total;
    const prev = old.get(c.id);
    if (prev) return { ...prev, cameraName: c.name ?? c.id, start, end, seconds: Math.round((end - start) * 1000) / 1000, whiteboxClips: [{ ...prev.whiteboxClips[0], start, end }] };
    return createShot({ id: `shot-${c.id}`, cameraId: c.id, cameraName: c.name ?? c.id, start, end });
  });
}

// ---------- film job package (what would be sent; built, never sent) ----------
export function buildJobPackage(shot) {
  const e = engineOf(shot.engine);
  const prompt = shot.prompt.trim() ? { text: shot.prompt.trim(), warnings: [] } : (() => { const r = buildPrompt({ subject: `Shot from ${shot.cameraName}`, durationSeconds: shot.seconds }, 'generic'); return { text: r.prompt, warnings: r.warnings }; })();
  const est = estimateCost({ seconds: shot.seconds, engine: shot.engine });
  const size = { width: e.draftSize.width, height: e.draftSize.height };
  return {
    shotId: shot.id, cameraId: shot.cameraId, engine: e.id, engineName: e.name,
    size, enlargedLater: { ...ENLARGED_SIZE },
    files: { whiteboxClip: CLIP_NAME, depthPass: DEPTH_NAME, cameraPath: PATH_NAME, lookPicture: shot.lookPicture },
    range: { start: shot.start, end: shot.end, seconds: shot.seconds },
    prompt: prompt.text, warnings: [...prompt.warnings, ...(est.allowed ? [] : est.notes.slice(1)), ...(shot.lookPicture ? [] : ['No look picture chosen: the first frame is left to the engine.'])],
    needs: [...e.needs],
    send: { enabled: false, missing: [...e.missing] },
    estimate: est,
    sent: false,
  };
}
