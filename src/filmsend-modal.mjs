// The Film step's second engine: LTX-2 on the person's own Modal account, "first and last frame". Pure: no DOM, no network, no keys.
// This is the ONE place that knows the router's generate contract for it (POST /v1/gen/run, GET /v1/gen/job), which already exists on the
// person's own Worker: the page's bridge adds the sign-in header, and the router holds the Modal address and password. Nothing here changes it.
// WHY first and last frame, and not "video in": the deployed LTX room pins the input video's frames as finished frames, so sending the grey
// whitebox clip would hand the grey clip back. So the engine gets a realistic START picture and a realistic END picture (made from the shot's
// first and last whitebox frames) and one sentence, and it invents the movement between them. The camera move is NOT guaranteed.
// NEVER RUN from this page: no real request was made, no GPU was started, nothing was paid. The shapes below were read in the router's and the
// Modal app's code on 24 and 25 Dec 2026.
export const MODAL_ID = 'modal-ltx-frames';
export const DEPTH_GUIDED_ID = 'modal-ltx-depth';
export const DEPTH_GUIDED_LABEL = 'Modal depth-guided (not built)';
export const DEPTH_GUIDED_WHY = 'Not built on Modal: that needs a new depth-guided room in your Modal app. Nothing can be sent with it. The fal.ai and WaveSpeed engines are depth-guided.';
export const GEN_RUN_PATH = '/v1/gen/run';
export const GEN_JOB_PATH = '/v1/gen/job';
export const MODAL_MODEL = 'ltx-i2v';
export const MODAL_MAX_SECONDS = 5;
export const MODAL_DURATIONS = Object.freeze([3, 5]);          // the only lengths the router passes on; any other value is silently dropped there
export const MODAL_PROMPT_MIN = 3, MODAL_PROMPT_MAX = 2000;
export const MAX_PICTURE_CHARS = 14000000;                     // the Modal app's limit on one picture's base64 text (about 10 MB)
export const MODAL_RESOLUTIONS = Object.freeze(['480p', '720p']);
export const DEFAULT_MODAL_RESOLUTION = '480p';                // the cheapest
export const MODAL_SIZES = Object.freeze({
  '480p': Object.freeze({ '16:9': [768, 448], '9:16': [448, 768], '1:1': [640, 640] }),
  '720p': Object.freeze({ '16:9': [1024, 576], '9:16': [576, 1024], '1:1': [832, 832] }),
});

// ---------- the price: an estimate, never measured ----------
export const GPU_RATE = Object.freeze({ a100: 0.000747, h100: 0.001192, source: 'modal.com/pricing', read: '24 Dec 2026' });
// Seconds of GPU time billed for one clip. None of these was measured for LTX on this account: the Modal app's notes say a cold start takes
// 2 to 5 minutes and the card stays up 3 idle minutes after; a warm run is taken as about a minute.
export const RUN_SECONDS = Object.freeze({ warm: 60, coldMax: 480 });
export const MODAL_ESTIMATE_LABEL = 'estimate, not measured';

export function ratioFor(aspect) {
  const a = Number(aspect);
  if (!(a > 0)) return '16:9';
  const near = [['16:9', 16 / 9], ['1:1', 1], ['9:16', 9 / 16]].sort((x, y) => Math.abs(Math.log(a / x[1])) - Math.abs(Math.log(a / y[1])));
  return near[0][0];
}
export const durationFor = (seconds) => (seconds <= 3 ? 3 : 5);
export function sizeFor(resolution = DEFAULT_MODAL_RESOLUTION, ratio = '16:9') {
  const s = MODAL_SIZES[resolution]?.[ratio];
  if (!s) throw new Error(`resolution must be one of ${MODAL_RESOLUTIONS.join(', ')}`);
  return { width: s[0], height: s[1] };
}

export function modalEstimate({ retakes = 0 } = {}) {
  if (!Number.isInteger(retakes) || retakes < 0 || retakes > 20) throw new Error('retakes must be a whole number from 0 to 20');
  const r2 = (v) => Math.round(v * 100) / 100, n = 1 + retakes;
  const lowUsd = r2(RUN_SECONDS.warm * GPU_RATE.a100 * n), highA100 = r2(RUN_SECONDS.coldMax * GPU_RATE.a100 * n), highUsd = r2(RUN_SECONDS.coldMax * GPU_RATE.h100 * n);
  return {
    label: MODAL_ESTIMATE_LABEL, engine: MODAL_ID, lowUsd, highUsd,
    text: `US$${lowUsd.toFixed(2)} to US$${highA100.toFixed(2)} on an A100 80 GB, up to US$${highUsd.toFixed(2)} if Modal gives an H100 instead (${MODAL_ESTIMATE_LABEL}). GPU rate: A100 80 GB US$${GPU_RATE.a100} a second, H100 US$${GPU_RATE.h100} a second (${GPU_RATE.source}, read ${GPU_RATE.read}; prices change). The low figure is a warm card (about ${RUN_SECONDS.warm} s); the high one is a cold start with the 3 idle minutes it stays up after (about ${RUN_SECONDS.coldMax / 60} minutes). Modal's monthly free credit is used first.`,
  };
}

const PICTURE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
export function pictureProblem(value, which) {
  if (typeof value !== 'string' || !value) return `Attach a realistic ${which} picture.`;
  if (!PICTURE.test(value)) return `The ${which} picture must be a PNG, JPEG or WebP picture from your device.`;
  if (value.length - value.indexOf(',') - 1 > MAX_PICTURE_CHARS) return `The ${which} picture is too big (about 10 MB at most).`;
  return '';
}

// Everything that stops a send. Empty list = the request may be reviewed.
export function modalProblems({ shot, startPicture, endPicture } = {}) {
  if (!shot) return ['There is no shot selected.'];
  const p = [];
  if (shot.engine !== MODAL_ID) p.push('Pick the Modal first and last frame engine under Engine.');
  if (shot.status !== 'draft' || !shot.takes?.length) p.push('Make a draft first: the package is what gets sent.');
  if (!(shot.seconds > 0) || shot.seconds > MODAL_MAX_SECONDS) p.push(`This shot is ${shot.seconds} s; the engine makes ${MODAL_MAX_SECONDS} s or less. Cut it shorter.`);
  const a = pictureProblem(startPicture, 'start'); if (a) p.push(a);
  const b = pictureProblem(endPicture, 'end'); if (b) p.push(b);
  return p;
}

export function buildModalRequest({ shot, prompt, startPicture, endPicture, aspect, resolution = DEFAULT_MODAL_RESOLUTION } = {}) {
  const bad = modalProblems({ shot, startPicture, endPicture });
  if (bad.length) throw new Error(bad[0]);
  const text = String(prompt ?? '').trim();
  if (text.length < MODAL_PROMPT_MIN) throw new Error('Write one sentence about what should happen.');
  if (text.length > MODAL_PROMPT_MAX) throw new Error(`The prompt is ${text.length} characters; the limit for sending is ${MODAL_PROMPT_MAX}.`);
  if (!MODAL_RESOLUTIONS.includes(resolution)) throw new Error(`resolution must be one of ${MODAL_RESOLUTIONS.join(', ')}`);
  return { engine: MODAL_ID, shotId: shot.id, take: shot.takes.length, prompt: text, startPicture, endPicture, aspect: ratioFor(aspect), duration: durationFor(shot.seconds), resolution, seconds: shot.seconds };
}

// The exact body the router takes. raw: true keeps the words as typed (the router would otherwise rewrite them).
export function buildModalStart(req) {
  return { path: GEN_RUN_PATH, init: { method: 'POST', body: JSON.stringify({ provider: 'modal', model: MODAL_MODEL, raw: true, prompt: req.prompt, images: [req.startPicture], lastImage: req.endPicture, aspect: req.aspect, duration: req.duration, resolution: req.resolution }) } };
}

const JOB_RE = /^[A-Za-z0-9_-]{8,600}$/;   // the router's job code is base64url text, longer than an Alibaba task id
export function buildModalPoll(job) {
  if (typeof job !== 'string' || !JOB_RE.test(job)) throw new Error('bad job code');
  return { path: `${GEN_JOB_PATH}?job=${encodeURIComponent(job)}`, init: { method: 'GET' } };
}
// The router answers { url } when the clip is ready, or { pending: true, status, job } while it runs.
export function parseModalPoll(resp) {
  if (resp && typeof resp.url === 'string' && resp.url) return { state: 'done', videoUrl: resp.url, error: null, job: null };
  if (resp && resp.pending === true && typeof resp.job === 'string' && JOB_RE.test(resp.job)) return { state: resp.status === 'queued' || resp.status === 'pending' ? 'queued' : 'running', videoUrl: null, error: null, job: resp.job };
  throw new Error(resp && resp.error ? String(resp.error) : 'The router sent an answer this page does not know.');
}
export function parseModalStart(resp) {
  const p = parseModalPoll(resp);
  return { job: p.job, done: p.state === 'done' ? p : null };
}
// True when an error from a poll means the job itself is over (asking again cannot help). "Could not reach Modal" is not one of these.
export function modalFinalError(err) { return /couldn.t make this one|refused this one|finished but sent no|job code/i.test(String(err?.message ?? '')); }

// The engine entry for src/film.mjs (same shape as the entries there).
const U = (value, source) => ({ value, unverified: true, source });
export const MODAL_HONEST = 'LTX-2 on your own Modal account makes a clip from a start picture, an end picture and your sentence. The camera move between the two pictures is NOT guaranteed: the engine invents what happens in between. It was never run from this page.';
export const MODAL_ENGINE = Object.freeze({
  id: MODAL_ID,
  name: 'LTX-2 on your own Modal account: first and last frame',
  route: 'open-model-own-modal',
  isDefault: false,
  uiNote: MODAL_HONEST,
  draftSize: { width: 768, height: 448, unverified: true, source: 'The Modal app: 480p quality at 16:9 is 768 by 448; 9:16 and 1:1 differ.' },
  maxClipSeconds: U(MODAL_MAX_SECONDS, 'The Modal app makes 1 to 5 s; the router passes on 3 or 5.'),
  freeAllowance: U('US$30 of Modal credit every month', `${GPU_RATE.source}, read ${GPU_RATE.read}`),
  usdPerClipSecond: U(null, 'Modal bills GPU seconds, not clip seconds: see the estimate.'),
  needs: ['Your own Modal account with the studio app deployed (it may ask for a payment card)', 'Its address and password saved in Syok AI Creative Studio (this page never sees them)', 'A realistic start picture and end picture for the shot'],
  missing: ['Make draft sends nothing: press Make it real.', 'A start picture and an end picture are needed, then the estimate and your tick.'],
});
