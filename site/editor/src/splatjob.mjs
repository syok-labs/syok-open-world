// Photos -> splat on the owner's OWN rented GPU (Phase 6, the part that needs no GPU to write). OFF by default, never called by this page.
// Pure: no DOM, no network, no storage, no keys. What is here: (1) the on/off state read from Settings > Advanced (same gate as LTX: a tickbox, the risk
// box, and the owner's own endpoint, here named "SPLAT"), (2) the request contract for one job, built only after the capture gate (./capturegate.mjs)
// passes and the size caps below hold, (3) a cost-estimate field that says "unknown" until someone measures it, (4) the job's status states and the
// plain-words refusal reasons, (5) a reader for what the endpoint sends back, and (6) a blur measure for the browser step that feeds the gate.
// deploy/modal-splat/app.py is an UNTESTED example endpoint that takes this contract. Nothing in this file has been run against a GPU or a real photo set.
import { checkCapture, MIN_FRAMES, MIN_SHORT_SIDE, summarise } from './capturegate.mjs';
import { GPU_USD_PER_SECOND } from './ltx.mjs';

export const SPLAT_ID = 'splat-from-photos';
export const SPLAT_ENDPOINT_NAME = 'SPLAT';          // the Cloud GPU endpoint the owner saves in Settings > Advanced under this name
export const CONTRACT = 'syok-splat-job/1';
export const SFM = 'colmap';                          // poses: COLMAP (BSD-3-Clause)
export const TRAINER = 'gsplat';                      // training: gsplat by nerfstudio (Apache-2.0). The original 3DGS code is non-commercial and is NOT used.
export const MATCHERS = Object.freeze(['exhaustive', 'sequential']);
export const DEFAULT_MATCHER = 'exhaustive';
// Caps. MIN comes from the capture gate; every other number is OUR OWN cap (cost and memory), not read from any tool's documentation.
export const MIN_PHOTOS = MIN_FRAMES;                 // 30
export const MAX_PHOTOS = 300;
export const MAX_PHOTO_BYTES = 25 * 1024 * 1024;      // 25 MiB for one photo
export const MAX_TOTAL_BYTES = 1024 * 1024 * 1024;    // 1 GiB for the whole zip
export const ITERATIONS = Object.freeze({ min: 1000, max: 30000, default: 7000 });   // gsplat's own example trains 30,000 steps and saves at 7,000 and 30,000
export const LONG_SIDE = Object.freeze({ min: 640, max: 2400, default: 1600 });      // photos are scaled down to this before COLMAP, to bound memory
export const OUTPUT_FORMAT = 'ply';
export const MAX_RESULT_BYTES = 2 * 1024 * 1024 * 1024;   // refuse to read a claimed result bigger than this (the page loads up to 500 MB, see splatlayer.mjs)

export const STATES = Object.freeze(['draft', 'refused', 'queued', 'running', 'succeeded', 'failed']);
// Plain-words reasons. 'gate' ones come from the capture gate on this page; 'endpoint' ones can only come back from the owner's endpoint.
export const REFUSALS = Object.freeze({
  no_input: 'No list of photos was given.',
  too_few_photos: `At least ${MIN_PHOTOS} photos are needed to rebuild a place.`,
  too_many_photos: `At most ${MAX_PHOTOS} photos can go in one job (our own cost cap).`,
  photo_too_large: `A single photo is bigger than ${MAX_PHOTO_BYTES / 1048576} MiB.`,
  total_too_large: `The photos together are bigger than ${MAX_TOTAL_BYTES / 1073741824} GiB.`,
  bad_file: 'Some files are not readable pictures.',
  low_resolution: `Most photos are smaller than ${MIN_SHORT_SIDE} pixels on the short side.`,
  blurry: 'Too many photos are blurry.',
  people: 'People appear in too many photos.',
  gaps: 'Too many photos share less than half their view with a neighbour.',
  bad_request: 'The request did not match the contract.',
  unauthorised: 'The endpoint refused the call (its own sign-in check).',
  no_poses: 'COLMAP could not work out where any photo was taken.',
  few_registered: 'COLMAP placed fewer than 60% of the photos, so the place would have holes.',
  out_of_memory: 'The GPU ran out of memory. Use fewer photos, a smaller long side, or a bigger card.',
  timeout: 'The job took longer than the endpoint allows.',
  scale_unavailable: 'No scale estimate is made by this version; set the real scale with two points in the Captured panel.',
  bad_response: 'The endpoint answered in a form this page does not understand.',
});
const GATE_TO_REFUSAL = Object.freeze({ no_input: 'no_input', bad_entries: 'bad_file', too_few: 'too_few_photos', low_resolution: 'low_resolution', blurry: 'blurry', people: 'people', gaps: 'gaps' });
const MIN_REGISTERED_SHARE = 0.6;    // the example endpoint refuses below this; a starting value, not measured

// ---------- on / off state (same shape as ltx.mjs) ----------
// config = the saved Advanced Settings ({ connectionsOff, endpoints, splatOn? }). Status: 'off' | 'no_endpoint' | 'ready'.
// 'ready' means only that the owner switched it on and saved an endpoint. It does NOT mean sending works: this page does not call the endpoint.
export function splatEndpointOf(config) {
  const list = Array.isArray(config?.endpoints) ? config.endpoints : [];
  return list.find((e) => e && e.kind === 'gpu' && typeof e.name === 'string' && e.name.trim().toLowerCase() === SPLAT_ENDPOINT_NAME.toLowerCase()) ?? null;
}
export function splatStatus(config) {
  if (config?.splatOn !== true) return 'off';
  return splatEndpointOf(config) ? 'ready' : 'no_endpoint';
}
let runtime = 'off';
export const setSplatRuntime = (status) => { runtime = status === 'ready' || status === 'no_endpoint' ? status : 'off'; };
export const getSplatRuntime = () => runtime;
export function splatMissing(status = runtime) {
  if (status === 'off') return ['"Photos to splat" is switched off. Turn it on in Settings > Advanced (tick the risk box, then Apply).'];
  if (status === 'no_endpoint') return [`No endpoint is saved for it. In Settings > Advanced add a Cloud GPU endpoint named "${SPLAT_ENDPOINT_NAME}" with your own address, then Apply.`];
  return ['Sending to your endpoint is not built in this version: this page only checks the photos and shows the request it would send. Nothing is sent and nothing is spent.'];
}

// ---------- the request ----------
const isInt = (v) => Number.isInteger(v);
const clean = (s, n = 60) => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\u2028\u2029]/g, ' ').slice(0, n);

// Reasons the request cannot be built, as [{ code, message }]. Empty list = it can. Never throws.
// photos: [{ name?, width, height, bytes, blur?, people?, overlap? }] (the facts the browser step measured; nothing here reads a picture).
export function splatRefusals(args) {
  const { photos, iterations = ITERATIONS.default, maxLongSide = LONG_SIDE.default, matcher = DEFAULT_MATCHER } = args ?? {};
  const out = [];
  const add = (code, extra) => out.push({ code, message: REFUSALS[code] + (extra ? ' ' + extra : '') });
  if (!Array.isArray(photos)) { add('no_input'); return out; }
  if (photos.length > MAX_PHOTOS) add('too_many_photos', `${photos.length} were given.`);
  const used = photos.slice(0, MAX_PHOTOS);
  const big = used.filter((p) => p && typeof p === 'object' && isInt(p.bytes) && p.bytes > MAX_PHOTO_BYTES);
  if (big.length) add('photo_too_large', `${big.length} photo${big.length === 1 ? '' : 's'} (for example ${clean(big[0].name ?? 'one photo')}).`);
  const noSize = used.filter((p) => !p || typeof p !== 'object' || !isInt(p.bytes) || p.bytes <= 0);
  if (noSize.length) add('bad_file', `${noSize.length} have no readable file size.`);
  const total = used.reduce((s, p) => s + (p && isInt(p.bytes) && p.bytes > 0 ? p.bytes : 0), 0);
  if (total > MAX_TOTAL_BYTES) add('total_too_large', `${Math.round(total / 1048576)} MiB were given.`);
  const gate = checkCapture({ frames: used, source: 'photos' });
  const seen = new Set(out.map((o) => o.code));
  for (const p of gate.problems) {
    if (p.severity !== 'stop') continue;
    const code = GATE_TO_REFUSAL[p.code] ?? 'bad_request';
    if (code === 'bad_file' && seen.has('bad_file')) continue;
    out.push({ code, message: p.message }); seen.add(code);
  }
  if (!isInt(iterations) || iterations < ITERATIONS.min || iterations > ITERATIONS.max) out.push({ code: 'bad_request', message: `iterations must be a whole number from ${ITERATIONS.min} to ${ITERATIONS.max}.` });
  if (!isInt(maxLongSide) || maxLongSide < LONG_SIDE.min || maxLongSide > LONG_SIDE.max) out.push({ code: 'bad_request', message: `max_long_side must be a whole number from ${LONG_SIDE.min} to ${LONG_SIDE.max}.` });
  if (!MATCHERS.includes(matcher)) out.push({ code: 'bad_request', message: `matcher must be one of ${MATCHERS.join(', ')}.` });
  return out;
}

// Which of the gate's measurements were not supplied (so the person is told what was NOT checked).
function unmeasured(photos) {
  const some = (k) => photos.some((p) => p && typeof p === 'object' && p[k] !== undefined);
  return ['blur', 'people', 'overlap'].filter((k) => !some(k));
}

// -> { ok, status: 'draft' | 'refused', request, refusals, gate, estimate, summary }. Never throws and never sends. request is plain data with no key, link or file name:
// the photos themselves travel as a zip in a separate part of the call (see deploy/modal-splat/README.md); names stay on the person's device.
export function buildSplatJob(args = {}) {
  const { photos, iterations = ITERATIONS.default, maxLongSide = LONG_SIDE.default, matcher = DEFAULT_MATCHER } = args ?? {};
  const refusals = splatRefusals({ photos, iterations, maxLongSide, matcher });
  const list = Array.isArray(photos) ? photos.slice(0, MAX_PHOTOS) : [];
  const gate = checkCapture({ frames: list, source: 'photos' });
  const estimate = estimateSplatCost({ photoCount: list.length, iterations });
  if (refusals.length) return { ok: false, status: 'refused', request: null, refusals, gate, estimate, summary: `Not ready to send: ${refusals[0].message}` };
  const request = {
    contract: CONTRACT,
    photos: { count: list.length, total_bytes: list.reduce((s, p) => s + p.bytes, 0), min_short_side: Math.min(...list.map((p) => Math.min(p.width, p.height))) },
    params: { sfm: SFM, matcher, trainer: TRAINER, iterations, max_long_side: maxLongSide, output: OUTPUT_FORMAT },
    scale: { method: 'typed_by_person', estimator: null },
    gate: { ok: gate.ok, warnings: gate.problems.filter((p) => p.severity === 'warn').map((p) => p.code), unmeasured: unmeasured(list) },
  };
  return { ok: true, status: 'draft', request, refusals: [], gate, estimate, summary: `Ready to send (this page does not send it). ${summarise(gate)}` };
}

// ---------- cost estimate ----------
// Always an estimate, and 'unknown' for the dollar figure: nobody has measured GPU seconds for COLMAP plus gsplat on this project. Only the GPU's price per second was read.
export function estimateSplatCost({ photoCount, iterations } = {}) {
  return {
    label: 'estimate, not measured', photoCount: isInt(photoCount) ? photoCount : null, iterations: isInt(iterations) ? iterations : null,
    gpuSeconds: null, lowUsd: null, highUsd: null, text: 'unknown',
    note: `The cost is unknown: GPU seconds for pose finding plus training have not been measured. The only price read is the GPU's own (Modal, 23 Dec 2026: H100 US$${GPU_USD_PER_SECOND.H100} a second, A100 80 GB US$${GPU_USD_PER_SECOND.A100_80GB}, L40S US$${GPU_USD_PER_SECOND.L40S}); the first call also pays for building the image. Set a spending limit in your cloud account before the first run.`,
  };
}

// ---------- what comes back ----------
// Reads the endpoint's JSON answer. Never throws. -> { ok, status, reasons: [{code,message}], result, cost, notes }.
//   answer = { status, job_id?, reasons?: [{code, message?}], result?: { format:'ply', bytes, points?, photos_total?, photos_registered? }, gpu_seconds?, scale_estimate? }
// 'ok' is true only for status 'succeeded' with a well-formed result. A scale estimate is NEVER used (none is made by this version): it is dropped and noted.
export function readSplatAnswer(answer) {
  const fail = (code, extra) => ({ ok: false, status: 'failed', reasons: [{ code, message: REFUSALS[code] + (extra ? ' ' + extra : '') }], result: null, cost: unknownCost(), notes: [] });
  if (!answer || typeof answer !== 'object' || Array.isArray(answer)) return fail('bad_response');
  const status = answer.status;
  if (!STATES.includes(status) || status === 'draft') return fail('bad_response', `Unknown status "${clean(status)}".`);
  const notes = [];
  if (answer.scale_estimate !== undefined && answer.scale_estimate !== null) notes.push(REFUSALS.scale_unavailable);
  const cost = costFrom(answer);
  if (status === 'refused' || status === 'failed') {
    const raw = Array.isArray(answer.reasons) ? answer.reasons.slice(0, 10) : [];
    const reasons = raw.map((r) => {
      const code = r && typeof r.code === 'string' ? r.code : '';
      if (Object.prototype.hasOwnProperty.call(REFUSALS, code)) return { code, message: REFUSALS[code] };
      return { code: 'unknown', message: `The endpoint gave a reason this page does not know ("${clean(code, 40)}").` };
    });
    if (!reasons.length) reasons.push({ code: 'unknown', message: 'The endpoint gave no reason.' });
    return { ok: false, status, reasons, result: null, cost, notes };
  }
  if (status === 'queued' || status === 'running') return { ok: false, status, reasons: [], result: null, cost, notes };
  const r = answer.result;
  const good = r && typeof r === 'object' && r.format === OUTPUT_FORMAT && isInt(r.bytes) && r.bytes > 0 && r.bytes <= MAX_RESULT_BYTES
    && (r.points === undefined || (isInt(r.points) && r.points > 0))
    && (r.photos_total === undefined || (isInt(r.photos_total) && r.photos_total > 0))
    && (r.photos_registered === undefined || (isInt(r.photos_registered) && r.photos_registered >= 0 && r.photos_registered <= (r.photos_total ?? Infinity)));
  if (!good) return fail('bad_response', 'A finished job must name a .ply result with a size.');
  const result = { format: OUTPUT_FORMAT, bytes: r.bytes, points: r.points ?? null, photosTotal: r.photos_total ?? null, photosRegistered: r.photos_registered ?? null };
  if (result.photosTotal && result.photosRegistered !== null && result.photosRegistered / result.photosTotal < MIN_REGISTERED_SHARE) notes.push(`Only ${result.photosRegistered} of ${result.photosTotal} photos were placed: expect holes.`);
  notes.push('A finished file still needs checking by eye, levelling and a typed real scale in the Captured panel. No real capture has been tested.');
  return { ok: true, status, reasons: [], result, cost, notes };
}
const unknownCost = () => ({ measured: false, gpuSeconds: null, usd: null, text: 'unknown' });
function costFrom(a) {
  const g = a.gpu_seconds;
  if (typeof g === 'number' && Number.isFinite(g) && g > 0 && g < 1e7) return { measured: true, gpuSeconds: g, usd: null, text: `unknown in dollars (your endpoint reported ${Math.round(g)} GPU seconds; price them from your own cloud usage page)` };
  return unknownCost();
}

// ---------- blur measure (for the browser step that feeds the gate) ----------
// Variance of the 4-neighbour Laplacian over a grey image (values 0..255, row by row). Higher = sharper. null if the input is not a w x h grey image of at least 3 x 3.
// The gate's BLUR_MIN (100) is a starting value for this kind of score; it was NOT calibrated for the size the panel scales photos to (long side 256), so a sharp
// picture of a plain wall also scores low. The Phase 6 trial must tune it.
export function laplacianVariance(gray, w, h) {
  if (!isInt(w) || !isInt(h) || w < 3 || h < 3 || !gray || typeof gray.length !== 'number' || gray.length !== w * h) return null;
  let n = 0, sum = 0, sum2 = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w] - 4 * gray[i];
      sum += v; sum2 += v * v; n++;
    }
  }
  const mean = sum / n;
  return Math.max(0, sum2 / n - mean * mean);
}
// Size to scale a picture to so its long side is at most max (never up). -> { width, height }.
export function fitLongSide(width, height, max = 256) {
  if (!isInt(width) || !isInt(height) || width <= 0 || height <= 0) return null;
  const k = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(3, Math.round(width * k)), height: Math.max(3, Math.round(height * k)) };
}

// Plain lines for the panel: what the request holds and what it leaves out.
export function describeJob(job) {
  if (!job || !job.ok) return [job?.summary ?? 'No job.'];
  const r = job.request;
  return [
    `${r.photos.count} photos, ${(r.photos.total_bytes / 1048576).toFixed(1)} MiB, shortest side ${r.photos.min_short_side} px.`,
    `COLMAP (${r.params.matcher} matching) for the camera positions, then gsplat for ${r.params.iterations} steps, photos scaled to a long side of ${r.params.max_long_side} px; returns a .ply.`,
    'Scale: not estimated. Set the real scale with two points in this panel after the file comes back.',
    r.gate.unmeasured.length ? `Not measured here: ${r.gate.unmeasured.join(', ')}.` : 'Every gate measurement was supplied.',
    `Cost: ${job.estimate.text}.`,
  ];
}
