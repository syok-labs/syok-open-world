// The successor route for Film repaint (Phase 4 follow-up): a TEST ENTRY for Alibaba's wan3.0-video, the model docs/film-successor.md names to
// replace wan2.1-vace-plus (retires 1 March 2027). OFF by default, never called by this page. Pure: no DOM, no network, no storage, no keys.
// What is here: the engine entry (data only), the on/off state read from Settings > Advanced ("successorOn"), a cost estimate and the plain
// wording about its limits. WHAT IS NOT HERE: any call to Alibaba (the page sends through its own bridge, see filmsend-alibaba.mjs). Sending is built
// since the router gained the engine 'wan30' in its repaint call (router change 680); "Send to engine" for this route needs the switch below to be on,
// the estimate to be reviewed and the confirm tick, like the other two Alibaba routes.
// THIS ROUTE HAS NEVER BEEN RUN: no real request was made from this page, no key was used, nothing was paid. Every name and number below was READ in Alibaba's own
// Model Studio pages on 23 and 24 Dec 2026 (through a page reader, so quotes are paraphrases) and is tagged with where.
//   Names: wan3.0-video (standard) and wan3.0-video-prime (the page says some tasks may run at the standard rate and are then billed as standard).
//   Request page (Wan 3.0 video generation API reference): input.prompt (up to 20000 characters; "Video 1" and "Image 1" refer to media in order),
//   input.media = a list of { type, url } with type first_frame, last_frame, reference_image (up to 10), reference_video (up to 5 clips, 15 s in total
//   or less), reference_audio, file or link; parameters resolution (480P, 720P or 1080P, default 1080P), ratio (adaptive by default), duration
//   (integer, default 5; with a video input, input plus output seconds must not exceed 30; -1 lets the model choose), seed, prompt_extend (default true),
//   watermark (default false). The page's editing example sends ONE reference_video and a text prompt. There is NO depth, pose or layout control field.
//   Model pages: video editing is listed as supported; billed seconds = input seconds + output seconds; US dollars per second (Singapore, International):
//   wan3.0-video 0.05 (480P), 0.10 (720P), 0.20 (1080P); wan3.0-video-prime 0.068, 0.14, 0.28. No free quota is mentioned on either model page.
//   Decommissioning page: the 1 March 2027 row lists wan2.1-vace-plus, wan2.7-videoedit and the happyhorse models; it has no row for wan3.0.
//   The page's own host for the Singapore region is a per-workspace address, not the dashscope-intl address the router uses today: the router change must settle that.
const read = (value, source) => ({ value, unverified: false, source });
const U = (value, source) => ({ value, unverified: true, source });

export const SUCCESSOR_ID = 'alibaba-wan30-video';
export const SUCCESSOR_MODEL = 'wan3.0-video';
export const SUCCESSOR_MODEL_PRIME = 'wan3.0-video-prime';
export const SUCCESSOR_PRICE_PER_SECOND = Object.freeze({ '480P': 0.05, '720P': 0.10, '1080P': 0.20 });   // US$, Singapore International, per billed second
export const SUCCESSOR_MAX_CLIP_SECONDS = 15;                    // reference_video: 15 s in total or less (and input plus output must be 30 s or less)
export const SUCCESSOR_MAX_TOTAL_SECONDS = 30;
// What the router's repaint call accepts for engine 'wan30' (read in the router change 680): seconds a WHOLE number 2 to 15, resolution 480P, 720P or 1080P.
// The first test defaults to 480P, the cheapest, so a first real run costs the least. control and strength are ignored by the router and are never sent.
export const SUCCESSOR_SEND = Object.freeze({ minSeconds: 2, maxSeconds: SUCCESSOR_MAX_CLIP_SECONDS, resolutions: Object.freeze(['480P', '720P', '1080P']), defaultResolution: '480P' });
export const SUCCESSOR_DRAFT = Object.freeze({ width: 1280, height: 720, label: '720P' });   // our reading of "720P", as for the VACE entry

export const SUCCESSOR_NOTE = 'Test entry, never run. This route (Alibaba wan3.0-video) has not been tried: no real request was ever made to it from here, so nobody knows yet whether it keeps the layout of your whitebox shot. It cannot lock the layout with depth the way wan2.1-vace-plus can; it only follows your clip and your words. Send to engine is built for it (estimate and confirm first, 480P by default, 2 to 15 s) and spends your own Alibaba credit only when you confirm; the first run is a test.';
export const SUCCESSOR_WARNING = 'This route is a test entry that has never been run. It has no depth, pose or layout control, so it may not keep the camera path and the object positions of your shot. Check the result before relying on it.';

// The engine entry. Same shape as the entries in film.mjs ENGINES.
export const SUCCESSOR_ENGINE = Object.freeze({
  id: SUCCESSOR_ID,
  name: 'Alibaba wan3.0-video, the planned successor to VACE (test entry, never run, off by default)',
  route: 'alibaba-model-studio',
  isDefault: false,
  optional: true,
  neverRun: true,
  uiNote: SUCCESSOR_NOTE,
  modelNames: Object.freeze({ standard: SUCCESSOR_MODEL, prime: SUCCESSOR_MODEL_PRIME }),
  draftSize: { ...SUCCESSOR_DRAFT, unverified: true, source: 'Request page: resolution 480P, 720P or 1080P. 1280 by 720 is our reading of "720P"; the real output size was never seen.' },
  maxClipSeconds: read(SUCCESSOR_MAX_CLIP_SECONDS, 'Request page: reference_video 15 s in total or less; input plus output seconds must be 30 or less. The length of the output of an edit is NOT stated (duration defaults to 5 unless sent), so a send would have to set it.'),
  freeAllowance: U(null, 'Neither model page mentions a free quota. docs/film-successor.md noted 30 s on the price page on 23 Dec 2026; the two readings disagree, so nothing is promised. Check the Alibaba console.'),
  usdPerClipSecond: U({ low: 2 * SUCCESSOR_PRICE_PER_SECOND['720P'], high: 2 * SUCCESSOR_PRICE_PER_SECOND['720P'] }, 'Model page: US$0.10 a second at 720P, and the billed time is input plus output. We count a shot of N seconds as N in plus N out, which assumes the output is as long as the shot (not stated). Nothing was compared with a real charge.'),
  needs: [
    'The test switch for this route turned on in Settings > Advanced (it is off by default)',
    'Your own Alibaba Model Studio key in your Syok account',
    'The wan30 engine in the repaint call of your own Syok router (added in the private router repository; this page cannot see whether your router has it deployed)',
  ],
  missing: [],   // filled by successorMissing()
});

// ---------- on / off state ----------
// config = the saved Advanced Settings ({ connectionsOff, endpoints, ltxOn?, successorOn? }). Status: 'off' | 'on'.
export const successorStatus = (config) => (config?.successorOn === true ? 'on' : 'off');
// The state as the running page sees it. The settings panel sets it on load and after every Apply; film.mjs reads it. Default: off.
let runtime = 'off';
export const setSuccessorRuntime = (status) => { runtime = status === 'on' ? 'on' : 'off'; };
export const getSuccessorRuntime = () => runtime;
export function successorMissing(status = runtime) {
  if (status === 'off') return ['The successor test entry is switched off. Turn it on in Settings > Advanced (tick the risk box, then Apply).'];
  return ['Make draft sends nothing. To send, use Send to engine in the Film panel: it needs the clip link, the estimate review and the confirm tick. This route has never been run, so the first send is a test and it spends your own Alibaba credit.'];
}
// Length rule for a send: a WHOLE number of seconds, 2 to 15 (the router refuses anything else). '' when fine, else one plain sentence.
export function successorSecondsProblem(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < SUCCESSOR_SEND.minSeconds || seconds > SUCCESSOR_SEND.maxSeconds) return `This shot is ${seconds} s; wan3.0-video takes ${SUCCESSOR_SEND.minSeconds} to ${SUCCESSOR_SEND.maxSeconds} s. Cut it shorter or make it longer.`;
  if (!Number.isInteger(seconds)) return `This shot is ${seconds} s; wan3.0-video only takes a whole number of seconds. Change the shot length to a whole number of seconds (for example ${Math.round(seconds)} s) by moving its start or end time.`;
  return '';
}
export function successorResolutionProblem(resolution) {
  return SUCCESSOR_SEND.resolutions.includes(resolution) ? '' : `resolution must be one of ${SUCCESSOR_SEND.resolutions.join(', ')}`;
}

// ---------- cost estimate ----------
// Always an estimate. seconds = the shot length. Billed time is input plus output, so a shot of N seconds is counted as 2N at the 720P price.
export function successorEstimate({ seconds, resolution = '720P', retakes = 0 } = {}) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) throw new Error('seconds must be a number above 0');
  if (!Object.hasOwn(SUCCESSOR_PRICE_PER_SECOND, resolution)) throw new Error(`resolution must be one of ${Object.keys(SUCCESSOR_PRICE_PER_SECOND).join(', ')}`);
  if (!Number.isInteger(retakes) || retakes < 0 || retakes > 20) throw new Error('retakes must be a whole number from 0 to 20');
  const billed = seconds * 2 * (1 + retakes), usd = Math.round(billed * SUCCESSOR_PRICE_PER_SECOND[resolution] * 10000) / 10000;
  return { label: 'estimate, not measured', engine: SUCCESSOR_ID, resolution, seconds, retakes, perSecond: SUCCESSOR_PRICE_PER_SECOND[resolution], billedSeconds: billed, lowUsd: usd, highUsd: usd, note: `Billed seconds are input plus output, counted here as ${billed} s at US$${SUCCESSOR_PRICE_PER_SECOND[resolution]} a second (${resolution}). The output length of an edit is not stated by Alibaba, and this route has never been run.` };
}
