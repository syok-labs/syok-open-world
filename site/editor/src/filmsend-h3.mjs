// The Film step's MiniMax H3 engines: the same model reached through two hosted services, each on the person's OWN key saved in their Syok
// account, and through the person's OWN Modal app ("Syok Swap H3", the one Syok Swap uses). Pure: no DOM, no network, no keys. This is the
// ONE place that knows the router's routes for them (read in the router's code on 26 Dec 2026: src/fal.ts, src/falextra.ts, src/effects.ts,
// src/modalh3.ts, src/mediastore.ts, src/customer-worker-entry.ts). Nothing here changes the router.
// The two hosted services were NEVER RUN. The own-Modal engine was run once, by the owner on the live page, on 27 Dec 2026 (H3_MODAL_RUN).
import { GPU_USD_PER_SECOND } from './ltx.mjs';

export const H3_FAL_ID = 'h3-fal';
export const H3_MH_ID = 'h3-magichour';
export const H3_MODAL_ID = 'h3-modal';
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

// ---- the person's own Modal app ----
// MiniMax H3's licence leaves out some countries. The person declares they are outside them with this exact sentence (the same one the Modal
// app holds as TERRITORY_CONSENT_TEXT in h3_territory.py); the router and the app also check the country of every request themselves.
export const H3_TERRITORY_TICK = 'I am outside the US, EU, UK and South Korea';
export const H3_TERRITORY_LICENCE = "MiniMax H3's licence does not cover the US, the EU, the UK and South Korea, and Syok also checks the visitor's country on every request.";
export const H3_TERRITORY_REFUSED = 'MiniMax H3 is not available where you are (its licence leaves out the US, the EU, the UK and South Korea), so nothing more is sent.';
export const H3_MODAL_MAX_PICTURE_BYTES = 8 * 1024 * 1024;   // the Modal app's limit on one picture
export const H3_MODAL_POLL_FOR_MS = 75 * 60000;              // the app gives a film run up after its 60 minute limit and 5 spare
export const H3_MODAL_DONE = 'h3-modal-finished';            // finished on Modal: there is no link until it is saved to the person's storage
export const H3_SAVE_DAYS = 3;
// The one real run of the own-Modal engine. usdAtMost: the usage page also held a deploy and a model download, so the clip cost no more than this.
export const H3_MODAL_RUN = Object.freeze({ date: '27 Dec 2026', seconds: 5, resolution: '480p', took: 102, usdAtMost: 0.18 });
const RAN = `${H3_MODAL_RUN.seconds} s at ${H3_MODAL_RUN.resolution} took ${H3_MODAL_RUN.took} seconds and cost at most about US$${H3_MODAL_RUN.usdAtMost.toFixed(2)} on the owner's account`;

// ---- the speed test (own Modal app only): one run that films the same shot three ways, one after the other, in one clip ----
export const H3_COMPARE = 'compare';                         // the form field recipe=compare; the usual way sends no field at all
export const H3_COMPARE_SECONDS = 5, H3_COMPARE_RESOLUTION = '480p', H3_COMPARE_USD = 0.40;
export const H3_COMPARE_LIMIT = 'The speed test is always 5 seconds at 480p, so the quality is held at 480p.';
export const H3_COMPARE_COST = 'up to about US$0.40 and about 3 to 5 minutes: a guess, not measured';
export const H3_OLDER_APP = 'Your Modal app is an older version, so this clip was filmed the usual way only.';
const SPEED_NAMES = Object.freeze([['usual', 'Usual'], ['half', 'half the steps'], ['sparse', 'skipping far parts']]);
// The line under a speed-test clip, from the app's status answer. speeds: [{ name, seconds }], in any state of completeness: only what is there is said.
// sparseRan: true, false (the third part was filmed the usual way) or null (not known).
export function h3SpeedsLine(speeds, sparseRan) {
  const rows = Array.isArray(speeds) ? speeds : [];
  const said = SPEED_NAMES.flatMap(([name, says]) => {
    const v = rows.find((r) => r?.name === name)?.seconds;
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? [`${says} ${v < 10 ? Math.round(v * 10) / 10 : Math.round(v)} s`] : [];
  });
  const times = said.length ? `${said.join(', ').replace(/^./, (c) => c.toUpperCase())}` : 'This clip holds the shot three ways, but the times could not be read';
  const third = sparseRan === true ? '' : sparseRan === false ? ' Skipping far parts did not run, so the third part was filmed the usual way.' : ' It is not known whether the shortcut in the third part ran.';
  return third ? `${times}.${third}` : times;
}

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
  Object.freeze({
    id: H3_MODAL_ID, service: 'Modal', label: 'MiniMax H3 on your own Modal account: first and last picture', says: 'MiniMax H3 on Modal', where: 'your Modal dashboard', key: 'modalh3',
    keyHelp: 'Connect your "Syok Swap H3" Modal app first, the same one Syok Swap uses: in Syok AI, open Recast, Syok Swap, MiniMax H3.', resolutions: Object.freeze(['480p', '576p', '736p', '768p', '1080p']), lastPicture: true, territory: true,
    note: 'MiniMax H3 on your own Modal account, through your "Syok Swap H3" app (the one Syok Swap uses). It starts from your start picture and, if you attach one, ends on your end picture. What happens in between is invented: your camera move is not guaranteed. It was run once from this page, on ' + `${H3_MODAL_RUN.date}: ${RAN}. One run, so it is a guide, not a price.`,
  }),
]);
export const H3_IDS = Object.freeze(H3_ENGINES.map((e) => e.id));
export const h3Engine = (id) => H3_ENGINES.find((e) => e.id === id) ?? null;
const known = (id) => { const e = h3Engine(id); if (!e) throw new Error(`unknown MiniMax H3 engine "${id}"`); return e; };

// The length asked for: the shot rounded up to whole seconds, never under 5.
export const h3Seconds = (shotSeconds) => Math.min(H3_MAX_SECONDS, Math.max(H3_MIN_SECONDS, Math.ceil(Number(shotSeconds) - 1e-9) || H3_MIN_SECONDS));
const resolutionOf = (e, resolution) => (e.resolutions.includes(resolution) ? resolution : e.resolutions[0]);

export function h3Estimate({ engine, seconds, resolution, retakes = 0, recipe } = {}) {
  const e = known(engine), r = resolutionOf(e, resolution), billed = h3Seconds(seconds), n = 1 + retakes;
  if (e.id === H3_MODAL_ID && recipe === H3_COMPARE) {
    return { label: 'a guess, not measured', engine: e.id, resolution: H3_COMPARE_RESOLUTION, billedSeconds: H3_COMPARE_SECONDS, usd: H3_COMPARE_USD, text: `Speed test on your own Modal account, three takes of ${H3_COMPARE_SECONDS} s at ${H3_COMPARE_RESOLUTION}: ${H3_COMPARE_COST}${retakes ? ` for each of ${n} runs` : ''}. Modal bills your own account.` };
  }
  if (e.id === H3_MODAL_ID) {   // one run was timed, so it is a guide and no total is worked out from it
    return { label: 'price not known', engine: e.id, resolution: r, billedSeconds: billed, usd: null, text: `MiniMax H3 on your own Modal account, ${billed} s at ${r}${retakes ? `, ${n} runs` : ''}: one run is the only guide (estimate, not a bill). On ${H3_MODAL_RUN.date}, ${RAN}. Other lengths and sizes were not timed. The app uses an L40S graphics card unless you changed it, US$${GPU_USD_PER_SECOND.L40S} a second (modal.com/pricing, read 23 Dec 2026). Modal bills your own account, and its monthly free credit may cover it.` };
  }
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
export function h3Problems({ engine, shot, startPicture, endPicture, connected, territory, blocked } = {}) {
  const e = known(engine);
  if (!shot) return ['There is no shot selected.'];
  const p = [];
  if (e.territory && blocked) p.push(H3_TERRITORY_REFUSED);
  else if (e.territory && territory !== true) p.push(`Tick "${H3_TERRITORY_TICK}" first.`);
  if (shot.engine !== e.id) p.push(`Pick ${e.label} under Engine.`);
  if (shot.status !== 'draft' || !shot.takes?.length) p.push('Make a draft first: the package is what gets sent.');
  if (connected === false) p.push(e.keyHelp);
  else if (connected !== true) p.push(`Your ${e.territory ? 'Modal app connection' : `${e.service} key`} has not been checked yet. Press Make it real.`);
  if (!(shot.seconds > 0) || shot.seconds > H3_MAX_SECONDS) p.push(`This shot is ${shot.seconds} s; MiniMax H3 makes ${H3_MAX_SECONDS} s or less here. Cut it shorter.`);
  const a = pictureProblem(startPicture, 'start'); if (a) p.push(a);
  if (e.lastPicture && endPicture) { const b = pictureProblem(endPicture, 'end'); if (b) p.push(b); }
  if (e.id === H3_MODAL_ID) {
    for (const [picture, which] of [[startPicture, 'start'], [endPicture, 'end']]) if (!pictureProblem(picture, which) && (picture.split(',')[1].length * 3) / 4 > H3_MODAL_MAX_PICTURE_BYTES) p.push(`The ${which} picture is over 8 MB. Use a smaller one.`);
  }
  return p;
}

export function buildH3Request({ engine, shot, prompt, startPicture, endPicture, resolution, connected, territory, blocked, recipe } = {}) {
  const e = known(engine);
  const bad = h3Problems({ engine, shot, startPicture, endPicture, connected, territory, blocked });
  if (bad.length) throw new Error(bad[0]);
  const text = String(prompt ?? '').trim();
  if (text.length < 3) throw new Error('Write one sentence about what should happen.');
  if (text.length > H3_PROMPT_MAX) throw new Error(`The prompt is ${text.length} characters; the limit for sending is ${H3_PROMPT_MAX}.`);
  return { engine: e.id, shotId: shot.id, take: shot.takes.length, prompt: text, startPicture, endPicture: e.lastPicture ? (endPicture || '') : '', resolution: resolutionOf(e, resolution), duration: h3Seconds(shot.seconds), seconds: shot.seconds, ...(e.territory ? { territory: true } : {}),
    ...(e.id === H3_MODAL_ID && recipe === H3_COMPARE ? { recipe: H3_COMPARE, resolution: H3_COMPARE_RESOLUTION, duration: H3_COMPARE_SECONDS } : {}) };
}

const post = (path, body) => ({ path, init: { method: 'POST', body: JSON.stringify(body) } });
const get = (path) => ({ path, init: { method: 'GET' } });
const MODAL_PATH = '/v1/effects/modal/h3';

// ---- is the key saved? (reads only) ----
export const h3KeyCall = (engine) => get(known(engine).id === H3_FAL_ID ? '/v1/fal/status' : '/v1/effects/keys');
export function parseH3Key(engine, answer) {
  if (known(engine).id === H3_FAL_ID) return answer?.connected === true;
  return Array.isArray(answer?.services) && answer.services.some((s) => s?.provider === known(engine).key && s.connected === true);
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

// ---- the person's own Modal app: one multipart send that starts the paid run, then the status, then a copy into the person's own storage ----
// The pictures and words as one upload. It is built here as one Blob: the page's bridge sets a JSON content type unless one is given, so the
// form's own type (with its boundary) has to be handed over with it, and the router needs the length, which a Blob has.
export function h3ModalForm(req, boundary = `syok-h3-${Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')}`) {
  const parts = [];
  const field = (name, value) => parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`);
  const file = (name, dataUrl) => {
    const p = mhPicture(dataUrl), bin = atob(p.base64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    parts.push(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${name}.${p.extension}"\r\nContent-Type: ${p.type}\r\n\r\n`, bytes, '\r\n');
  };
  file('start', req.startPicture);
  if (req.endPicture) file('end', req.endPicture);
  field('prompt', req.prompt); field('territory', 'yes'); field('resolution', req.resolution); field('length', String(req.duration));
  if (req.recipe === H3_COMPARE) field('recipe', H3_COMPARE);   // the usual way sends no field, so that request is as it always was
  parts.push(`--${boundary}--\r\n`);
  const type = `multipart/form-data; boundary=${boundary}`;
  return { type, body: new Blob(parts, { type }) };
}
export function h3ModalStart(req) {
  if (req.territory !== true) throw new Error(`Tick "${H3_TERRITORY_TICK}" first.`);
  const form = h3ModalForm(req);
  return { path: `${MODAL_PATH}/film`, init: { method: 'POST', body: form.body, headers: { 'Content-Type': form.type } } };
}
const MODAL_JOB = /^[0-9a-f]{16}$/;
const modalJob = (job) => { if (typeof job !== 'string' || !MODAL_JOB.test(job)) throw new Error('bad job code'); return job; };
export function parseH3ModalStart(a) {
  if (typeof a?.job !== 'string' || !MODAL_JOB.test(a.job)) throw new Error('Your Modal app did not return a job. It may have started.');
  return { taskId: a.job, job: a.job, done: null };
}
export const h3ModalPoll = (job) => get(`${MODAL_PATH}/status/${modalJob(job)}`);
// The paid run of a film clip is the job's "swap" stage: queued, generating, then done or error (h3_engine.py status).
export function parseH3ModalStatus(a) {
  const state = a?.kind === 'film' ? a.swap?.state : '';
  const out = (s, more = {}) => ({ state: s, videoUrl: null, error: null, job: null, ...more });
  if (state === 'queued') return out('queued');
  if (state === 'generating') return out('running');
  if (state === 'done') {
    // A finished speed test carries the key "speeds" (the list may be empty or partial). An older app sends no such key.
    return out('done', { videoUrl: H3_MODAL_DONE, ...('speeds' in a ? { speeds: Array.isArray(a.speeds) ? a.speeds : [], sparseRan: a.sparse_ran ?? null } : {}) });
  }
  if (state === 'error') return out('failed', { error: `MiniMax H3 on Modal: ${a.swap.message || 'it could not finish this one.'}` });
  throw new Error(a?.error ? String(a.error) : 'The router sent an answer this page does not know.');
}
export const h3ModalSaveCall = (job) => post(`${MODAL_PATH}/save/${modalJob(job)}`, {});
export function parseH3ModalSave(a) {
  const url = a?.file?.url;
  if (typeof url !== 'string' || !h3IsLink(url)) throw new Error('Your storage did not give a link to the saved video.');
  return url;
}
const territoryRefusal = (err) => err?.status === 451 || err?.code === 'territory';
// Asks the router alone whether MiniMax H3 is offered where this request comes from. Its territory check is the first thing on every h3 route
// (src/modalh3.ts), and "where" is no job code, so the answer is 451, "not connected" or "unknown job": Modal is never called and nothing is billed.
export const h3WhereCall = () => get(`${MODAL_PATH}/mask/where`);
// What a refusal from the Modal route means, as the whole line to show; '' for any other error.
export function h3ModalRefusal(err) {
  if (territoryRefusal(err)) return H3_TERRITORY_REFUSED;
  if (err?.status === 409 && err.data?.weights === 'downloading') return `MiniMax H3 on Modal: ${err.data.message || 'the model files are still downloading to your Modal account.'} No clip was started and no graphics card is charged. Press Make it real again later.`;
  return '';
}
export const h3ModalStopped = territoryRefusal;

// A refusal the service itself gave (the router passes its 4xx on) started nothing.
export const h3Refused = (err) => err?.data?.status >= 400 && err.data.status < 500;
export const h3IsLink = (url) => /^https:\/\/[^\s]+$/.test(url);
export const h3ResultProblem = (url) => (h3IsLink(url) ? '' : 'no usable link');
