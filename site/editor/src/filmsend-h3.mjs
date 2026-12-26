// The Film step's MiniMax H3 engines: the same model reached through two hosted services, each on the person's OWN key saved in their Syok
// account. Pure: no DOM, no network, no keys. This is the ONE place that knows the router's routes for them (read in the router's code on
// 26 Dec 2026: src/fal.ts, src/falextra.ts, src/effects.ts, src/customer-worker-entry.ts). Nothing here changes the router.
// NEVER RUN: no real request was made with either engine and nothing was paid.
export const H3_FAL_ID = 'h3-fal';
export const H3_MH_ID = 'h3-magichour';
export const H3_MODEL = 'minimax-h3';
export const H3_MIN_SECONDS = 5;          // the shortest length asked for (fal.ai's own shortest; the default)
export const H3_MAX_SECONDS = 15;         // the router's longest for fal.ai; used for Magic Hour too
export const H3_PROMPT_MAX = 2000;        // the router cuts Magic Hour words here
export const H3_POLL_FOR_MS = 30 * 60000;
export const H3_MAX_PICTURE_CHARS = 14000000;   // the router cuts a longer picture off
// Prices a second, from fal.ai's page for MiniMax H3 picture-to-video (fal.ai/models/minimax/h3/image-to-video).
export const H3_FAL_RATE = Object.freeze({ '480p': 0.05, '768p': 0.06, read: '26 Dec 2026', source: "fal.ai's page price" });
// Where a finished video is downloaded from. The page's connect-src policy (site/index.html) names exactly these.
export const H3_CLIP_HOSTS = Object.freeze(['fal.media', '*.fal.media', 'videos.magichour.ai']);

export const H3_ENGINES = Object.freeze([
  Object.freeze({
    id: H3_FAL_ID, service: 'fal.ai', label: 'MiniMax H3 on your fal.ai key: first and last picture', says: 'MiniMax H3 on fal.ai', where: 'your fal.ai account', key: 'fal',
    keyHelp: 'Save your fal.ai key first, in Syok AI under Menu, Providers, fal.ai.', resolutions: Object.freeze(['480p', '768p']), lastPicture: true,
    note: 'MiniMax H3 through fal.ai, on your own fal.ai key. It starts from your start picture and, if you attach one, ends on your end picture. What happens in between is invented: your camera move is not guaranteed. It was never run from this page.',
  }),
  Object.freeze({
    id: H3_MH_ID, service: 'Magic Hour', label: 'MiniMax H3 on your Magic Hour key: start picture', says: 'MiniMax H3 on Magic Hour', where: 'your Magic Hour account', key: 'magichour',
    keyHelp: 'Save your Magic Hour key first, in Syok AI under Menu, Providers, Video effects.', resolutions: Object.freeze(['480p', '720p']), lastPicture: false,
    note: 'MiniMax H3 through Magic Hour, on your own Magic Hour key. It starts from your start picture only and invents what happens next: your camera move is not guaranteed. It was never run from this page.',
  }),
]);
export const H3_IDS = Object.freeze(H3_ENGINES.map((e) => e.id));
export const h3Engine = (id) => H3_ENGINES.find((e) => e.id === id) ?? null;
const known = (id) => { const e = h3Engine(id); if (!e) throw new Error(`unknown MiniMax H3 engine "${id}"`); return e; };

// The length asked for: the shot rounded up to whole seconds, never under 5.
export const h3Seconds = (shotSeconds) => Math.min(H3_MAX_SECONDS, Math.max(H3_MIN_SECONDS, Math.ceil(Number(shotSeconds) - 1e-9) || H3_MIN_SECONDS));
const resolutionOf = (e, resolution) => (e.resolutions.includes(resolution) ? resolution : e.resolutions[0]);

export function h3Estimate({ engine, seconds, resolution, retakes = 0 } = {}) {
  const e = known(engine), r = resolutionOf(e, resolution), billed = h3Seconds(seconds), n = 1 + retakes;
  if (e.id === H3_MH_ID) {
    return { label: 'price not known', engine: e.id, resolution: r, billedSeconds: billed, usd: null, text: `MiniMax H3 on Magic Hour, ${billed} s at ${r}${retakes ? `, ${n} runs` : ''}: the price in Magic Hour credits is not known to this page (estimate, not a bill: none can be given). Magic Hour shows the credits it charged afterwards, and free credits may cover it.` };
  }
  const usd = Math.round(billed * H3_FAL_RATE[r] * 100) / 100, total = Math.round(usd * n * 100) / 100;
  return { label: 'estimate, not a bill', engine: e.id, resolution: r, billedSeconds: billed, usd, text: `About US$${total.toFixed(2)} for MiniMax H3 on fal.ai: ${n > 1 ? `${n} runs of ` : ''}${billed} s at ${r}, US$${H3_FAL_RATE[r]} a second (${H3_FAL_RATE.source}, read ${H3_FAL_RATE.read}; estimate, not a bill).` };
}

const PICTURE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
function pictureProblem(value, which) {
  if (typeof value !== 'string' || !value) return `Attach a realistic ${which} picture.`;
  if (!PICTURE.test(value)) return `The ${which} picture must be a PNG, JPEG or WebP picture from your device.`;
  if (value.length > H3_MAX_PICTURE_CHARS) return `The ${which} picture is too big (about 10 MB at most).`;
  return '';
}

// Everything that stops a send. connected: true, false, or null while the router has not answered yet.
export function h3Problems({ engine, shot, startPicture, endPicture, connected } = {}) {
  const e = known(engine);
  if (!shot) return ['There is no shot selected.'];
  const p = [];
  if (shot.engine !== e.id) p.push(`Pick ${e.label} under Engine.`);
  if (shot.status !== 'draft' || !shot.takes?.length) p.push('Make a draft first: the package is what gets sent.');
  if (connected === false) p.push(e.keyHelp);
  else if (connected !== true) p.push(`Your ${e.service} key has not been checked yet. Press Make it real.`);
  if (!(shot.seconds > 0) || shot.seconds > H3_MAX_SECONDS) p.push(`This shot is ${shot.seconds} s; MiniMax H3 makes ${H3_MAX_SECONDS} s or less here. Cut it shorter.`);
  const a = pictureProblem(startPicture, 'start'); if (a) p.push(a);
  if (e.lastPicture && endPicture) { const b = pictureProblem(endPicture, 'end'); if (b) p.push(b); }
  return p;
}

export function buildH3Request({ engine, shot, prompt, startPicture, endPicture, resolution, connected } = {}) {
  const e = known(engine);
  const bad = h3Problems({ engine, shot, startPicture, endPicture, connected });
  if (bad.length) throw new Error(bad[0]);
  const text = String(prompt ?? '').trim();
  if (text.length < 3) throw new Error('Write one sentence about what should happen.');
  if (text.length > H3_PROMPT_MAX) throw new Error(`The prompt is ${text.length} characters; the limit for sending is ${H3_PROMPT_MAX}.`);
  return { engine: e.id, shotId: shot.id, take: shot.takes.length, prompt: text, startPicture, endPicture: e.lastPicture ? (endPicture || '') : '', resolution: resolutionOf(e, resolution), duration: h3Seconds(shot.seconds), seconds: shot.seconds };
}

const post = (path, body) => ({ path, init: { method: 'POST', body: JSON.stringify(body) } });
const get = (path) => ({ path, init: { method: 'GET' } });

// ---- is the key saved? (reads only) ----
export const h3KeyCall = (engine) => get(known(engine).id === H3_FAL_ID ? '/v1/fal/status' : '/v1/effects/keys');
export function parseH3Key(engine, answer) {
  if (known(engine).id === H3_FAL_ID) return answer?.connected === true;
  return Array.isArray(answer?.services) && answer.services.some((s) => s?.provider === 'magichour' && s.connected === true);
}

// ---- fal.ai ----
export function falStart(req) {
  return post('/v1/fal/run', { kind: 'video', model: H3_MODEL, prompt: req.prompt, images: [req.startPicture], ...(req.endPicture ? { endImage: req.endPicture } : {}), duration: req.duration, resolution: req.resolution });
}
const JOB = /^[A-Za-z0-9._-]{4,2000}$/;
export function falPoll(job) {
  if (typeof job !== 'string' || !JOB.test(job)) throw new Error('bad job code');
  return get(`/v1/fal/job?job=${encodeURIComponent(job)}`);
}
export function parseFal(a) {
  if (a && typeof a.url === 'string' && a.url) return { state: 'done', videoUrl: a.url, error: null, job: null };
  if (a && a.pending === true && typeof a.job === 'string' && JOB.test(a.job)) return { state: a.status === 'IN_QUEUE' ? 'queued' : 'running', videoUrl: null, error: null, job: a.job };
  throw new Error(a && a.error ? String(a.error) : 'The router sent an answer this page does not know. It may have started.');
}
export function parseFalStart(a) { const p = parseFal(a); return { taskId: p.job ?? 'h3-finished', job: p.job, done: p.state === 'done' ? p : null }; }
export const falFinalError = (err) => /couldn.t finish this one|finished but sent no|didn.t like|job code/i.test(String(err?.message ?? ''));

// ---- Magic Hour: ask for an upload address, put the picture through the router, then start one job ----
const PICTURE_TYPES = Object.freeze({ jpeg: 'jpg', png: 'png', webp: 'webp' });
export function mhPicture(dataUrl) {
  const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(String(dataUrl));
  if (!m) throw new Error('The start picture could not be read.');
  return { type: `image/${m[1]}`, extension: PICTURE_TYPES[m[1]], base64: m[2] };
}
export const mhUploadUrlCall = (extension) => post('/v1/effects/magichour/upload-urls', { items: [{ type: 'image', extension }] });
export function parseMhUpload(a) {
  const item = a?.items?.[0];
  if (typeof item?.upload_url !== 'string' || !item.upload_url.startsWith('https://') || typeof item.file_path !== 'string' || !item.file_path) throw new Error('Magic Hour did not give an upload address.');
  return { uploadUrl: item.upload_url, filePath: item.file_path };
}
export const mhPutCall = (uploadUrl, blob) => ({ path: `/v1/effects/magichour/upload?to=${encodeURIComponent(uploadUrl)}`, init: { method: 'PUT', body: blob, headers: { 'Content-Type': blob.type } } });
export function mhStart(req, filePath) {
  return post('/v1/effects/magichour/image-to-video', { imageFilePath: filePath, endSeconds: req.duration, model: H3_MODEL, resolution: req.resolution, prompt: req.prompt });
}
const MH_ID = /^[A-Za-z0-9_-]{4,200}$/;
export function parseMhStart(a) {
  if (typeof a?.id !== 'string' || !MH_ID.test(a.id)) throw new Error(a?.error ? String(a.error) : 'Magic Hour did not return a job. It may have started.');
  return { taskId: a.id, job: a.id, done: null, credits: Number.isFinite(a.creditsCharged) ? a.creditsCharged : null };
}
export function mhPoll(job) {
  if (typeof job !== 'string' || !MH_ID.test(job)) throw new Error('bad job code');
  return get(`/v1/effects/magichour/video/${encodeURIComponent(job)}`);
}
export function parseMhPoll(a) {
  const credits = Number.isFinite(a?.creditsCharged) ? a.creditsCharged : null;
  if (a?.state === 'complete') return { state: 'done', videoUrl: typeof a.downloadUrl === 'string' ? a.downloadUrl : '', error: null, job: null, credits };
  if (a?.state === 'error' || a?.state === 'canceled') return { state: 'failed', videoUrl: null, error: `MiniMax H3 on Magic Hour: ${a.error || 'it could not finish this one.'}`, job: null, credits };
  if (a?.state === 'draft' || a?.state === 'queued') return { state: 'queued', videoUrl: null, error: null, job: null, credits };
  if (a?.state === 'rendering' || a?.state === 'unknown') return { state: 'running', videoUrl: null, error: null, job: null, credits };
  throw new Error(a?.error ? String(a.error) : 'The router sent an answer this page does not know.');
}

// A refusal the service itself gave (the router passes its 4xx on) started nothing.
export const h3Refused = (err) => err?.data?.status >= 400 && err.data.status < 500;
export const h3ResultProblem = (url) => (/^https:\/\/[^\s]+$/.test(url) ? '' : 'no usable link');
