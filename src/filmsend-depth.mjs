// The Film step's depth-guided repaint engines: the engine reads how far away everything is in the whitebox clip (its depth), keeps the shapes and
// the camera move, and paints what the words say. Pure: no DOM, no network, no keys. This is the ONE file that names these router paths (router
// pull request syok-ai-router#685, src/depthvideo.ts). The engine key is the person's own (fal.ai or WaveSpeed) and stays on their router.
// NOT RUN YET with a real engine. Prices were read on the engines' own pages on 25 Dec 2026:
//   fal.ai LTX-2 19B distilled video-to-video: US$0.0008 per megapixel (width x height x pictures), rounded up
//   WaveSpeed LTX-2 19B control: 480p US$0.03 and 720p US$0.04 a second, whole seconds; the smallest charge is 3 s on one of its pages and 5 s on another, so 5 is used
//   WaveSpeed Wan 2.1 14B VACE: 480p US$0.30 or 720p US$0.40 up to 5 s, US$0.45 or US$0.60 up to 10 s
export const DEPTH_NOTE = 'Guided by depth, so it follows your camera move. Not tested with a real clip yet, so the picture quality is unknown.';
export const DEPTH_ENGINES = Object.freeze([
  Object.freeze({ id: 'depth-fal-ltx2', router: 'fal-ltx2', label: 'LTX-2 on fal.ai', provider: 'fal.ai', resolutions: Object.freeze(['576p', '720p']), minSeconds: 1, maxSeconds: 15, picture: 'It becomes the first moment of the video, so it must show the same view as the start of the clip.' }),
  Object.freeze({ id: 'depth-ws-ltx2', router: 'ws-ltx2', label: 'LTX-2 on WaveSpeed', provider: 'WaveSpeed', resolutions: Object.freeze(['480p', '720p']), minSeconds: 1, maxSeconds: 15, picture: 'It shows the engine what things should look like.' }),
  Object.freeze({ id: 'depth-ws-vace', router: 'ws-vace', label: 'Wan 2.1 VACE on WaveSpeed', provider: 'WaveSpeed', resolutions: Object.freeze(['480p', '720p']), minSeconds: 1, maxSeconds: 10, picture: 'It shows the engine what things should look like.' }),
]);
export const DEPTH_IDS = Object.freeze(DEPTH_ENGINES.map((e) => e.id));
export const MAX_SEND_BYTES = 20 * 1024 * 1024;   // the router's limit for a file it hosts for an hour
export const DEPTH_PROMPT_MAX = 2000;
export const FAL_FPS = 30;                        // what the router asks of fal.ai, whatever the clip has; fal.ai charges per picture
export const DEPTH_POLL_FOR_MS = 20 * 60 * 1000;
export const DEPTH_DONE = 'clip:ready';           // the job is finished; the video itself is fetched through the router, not from an address
const PICTURES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }, VIDEOS = { 'video/mp4': 'mp4', 'video/quicktime': 'mov' };

export const depthEngine = (id) => DEPTH_ENGINES.find((e) => e.id === id) ?? null;

// clip = { type, bytes, seconds, width, height }; tags = its Library tags. '' when it can be sent, else one plain sentence.
export function depthClipProblem(clip, tags = [], engine = DEPTH_ENGINES[0]) {
  if (!clip) return 'Choose a clip from your Library.';
  if (tags.includes('depth')) return 'This is the depth clip. Choose the whitebox clip that was recorded with it: the engine works out the depth itself.';
  if (!VIDEOS[clip.type]) return 'The clip must be an MP4 or MOV video.';
  if (clip.bytes > MAX_SEND_BYTES) return `The clip is ${(clip.bytes / 1048576).toFixed(1)} MB; the most that can be sent is ${MAX_SEND_BYTES / 1048576} MB.`;
  if (!(clip.seconds > 0) || !(clip.width > 0) || !(clip.height > 0)) return 'The length or size of this clip could not be read.';
  if (Math.min(clip.width, clip.height) < 64 || Math.max(clip.width, clip.height) > 8192 || Math.max(clip.width, clip.height) / Math.min(clip.width, clip.height) > 3) return `The clip is ${clip.width} by ${clip.height}; that shape cannot be sent.`;
  if (clip.seconds < engine.minSeconds) return `The clip is ${clip.seconds.toFixed(1)} s; the shortest is ${engine.minSeconds} s.`;
  if (clip.seconds > engine.maxSeconds) return `The clip is ${clip.seconds.toFixed(1)} s; this engine takes ${engine.maxSeconds} s at most. Cut it in the Film Editor and export the piece first.`;
  return '';
}
export function lookProblem(look) {
  if (!look) return '';
  if (!PICTURES[look.type]) return 'The look picture must be a PNG, JPG or WebP.';
  return look.bytes > MAX_SEND_BYTES ? `The look picture is bigger than ${MAX_SEND_BYTES / 1048576} MB.` : '';
}
export function depthPromptProblem(text) {
  const n = String(text ?? '').trim().length;
  return n === 0 ? 'Describe what the video should look like.' : n > DEPTH_PROMPT_MAX ? `The description is ${n} characters; the most is ${DEPTH_PROMPT_MAX}.` : '';
}

// Same sum as the router's falSize, so the estimate is for the size that is really asked for.
export function falSize(width, height, resolution) {
  const short = resolution === '720p' ? 720 : 576, long = Math.round((short * Math.max(width, height)) / Math.min(width, height) / 32) * 32;
  return width >= height ? { width: long, height: short } : { width: short, height: long };
}
// -> { usd, text }. An estimate only: the engine's own bill counts.
export function depthEstimate({ engine, resolution, clip }) {
  const e = depthEngine(engine); if (!e || !e.resolutions.includes(resolution)) throw new Error('Choose an engine and a size.');
  let cents, how;
  if (e.router === 'fal-ltx2') {
    const s = falSize(clip.width, clip.height, resolution), frames = Math.ceil(clip.seconds * FAL_FPS) + 1;
    cents = Math.ceil((s.width * s.height * frames) / 1e6) * 0.08; how = `${frames} pictures of ${s.width} by ${s.height}, at ${FAL_FPS} pictures a second`;
  } else if (e.router === 'ws-ltx2') {
    const s = Math.max(5, Math.ceil(clip.seconds)); cents = s * (resolution === '720p' ? 4 : 3); how = `charged as ${s} s at ${resolution}`;
  } else {
    const long = clip.seconds > 5; cents = resolution === '720p' ? (long ? 60 : 40) : (long ? 45 : 30); how = `charged as ${long ? 10 : 5} s at ${resolution}`;
  }
  const usd = Math.ceil(cents - 1e-9) / 100;
  return { usd, text: `About US$${usd.toFixed(2)} (${how}). This is an estimate, not measured, from the price on ${e.provider}'s page read on 25 Dec 2026; it is not a bill. ${e.provider} charges your own account.` };
}

// ---------- the calls: { path, init } for the bridge ----------
const BASE = '/v1/effects/depth/';
export const enginesCall = () => ({ path: `${BASE}engines`, init: { method: 'GET' } });
export function hostCall(blob) {
  const ext = VIDEOS[blob?.type] ?? PICTURES[blob?.type]; if (!ext) throw new Error('This kind of file cannot be sent.');
  if (!(blob.size > 0) || blob.size > MAX_SEND_BYTES) throw new Error(`A file must be ${MAX_SEND_BYTES / 1048576} MB or less.`);
  return { path: `/v1/effects/files?ext=${ext}`, init: { method: 'PUT', body: blob, headers: { 'Content-Type': blob.type } } };
}
export function parseHost(a) { if (typeof a?.url !== 'string' || !/^https:\/\/[^\s]+$/.test(a.url)) throw new Error('Your router did not give the file an address.'); return a.url; }
export function depthStartCall({ engine, resolution, prompt, clip, videoUrl, imageUrl }) {
  const e = depthEngine(engine), bad = !e || !e.resolutions.includes(resolution) ? 'Choose an engine and a size.' : depthPromptProblem(prompt); if (bad) throw new Error(bad);
  return { path: `${BASE}start`, init: { method: 'POST', body: JSON.stringify({ engine: e.router, resolution, prompt: prompt.trim(), seconds: clip.seconds, width: clip.width, height: clip.height, videoUrl, ...(imageUrl ? { imageUrl } : {}) }) } };
}
export const isDepthJob = (v) => typeof v === 'string' && /^[fw]\.[A-Za-z0-9_-]{4,1990}$/.test(v);
export function parseDepthStart(a) { if (!isDepthJob(a?.job)) throw new Error('Your router did not return a job. It may have started, so check your engine account before sending again.'); return a.job; }
const jobPath = (step, job) => { if (!isDepthJob(job)) throw new Error('bad job code'); return { path: `${BASE}${step}?job=${encodeURIComponent(job)}`, init: { method: 'GET' } }; };
export const depthJobCall = (job) => jobPath('job', job);
export const depthClipCall = (job) => jobPath('clip', job);
export function parseDepthJob(a) {
  if (!['working', 'done', 'failed'].includes(a?.state)) throw new Error('Your router sent an answer this page does not know.');
  return { state: a.state === 'working' ? 'running' : a.state, videoUrl: a.state === 'done' ? DEPTH_DONE : null, error: typeof a.error === 'string' && a.error ? a.error : null };
}
// What the router offers: null = not known yet, [] = none (an older router answers 404), else its list.
export const offeredList = (answer) => (Array.isArray(answer?.engines) ? answer.engines.filter((x) => x && typeof x.id === 'string').map((x) => ({ id: x.id, connected: x.connected === true })) : []);
export function offerProblem(offered, engine) {
  if (offered === null || offered === undefined) return 'Your router has not said yet which of these engines it has.';
  const known = offered.find((x) => x.id === engine.router);
  if (!known) return 'Your router does not offer this engine yet (it needs router update #685).';
  return known.connected ? '' : `This engine needs your ${engine.provider} key: add it in your Syok account first.`;
}
