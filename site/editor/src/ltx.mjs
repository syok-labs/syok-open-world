// LTX, the optional video engine (Phase 8). OFF by default, never bundled, never called by this page. Pure: no DOM, no network, no storage, no keys.
// What is here: the engine entry, the on/off state read from Settings > Advanced, and the request builder that turns a shot into the job body
// the owner's own endpoint would take (deploy/modal-ltx/ has an UNTESTED example the owner can deploy on their own Modal account).
// Nothing in this file has been run against a GPU. Every number below is tagged with where it was read; see docs/film-successor.md, section "LTX".
//
// Sources read on 24 Dec 2026 (all quoted facts are paraphrased in the docs):
//   LTX-2 repository, packages/ltx-pipelines/src/ltx_pipelines/utils/helpers.py: assert_resolution (two-stage pipelines need a multiple of 64,
//   one-stage a multiple of 32) and snap_frames_to_grid (a frame count must be 8 x k + 1); distilled.py: DistilledPipeline asserts the two-stage rule.
//   LTX-2 README: the Quick Start examples use 121 frames; prompts are kept within 200 words.
//   Hugging Face model card for LTX-2.5: width and height divisible by 32, num_frames % 8 == 1, examples at 24 fps.
const read = (value, source) => ({ value, unverified: false, source });
const unknown = (source) => ({ value: null, unverified: true, source });

export const LTX_ID = 'ltx';
export const LTX_ENDPOINT_NAME = 'LTX';             // the Cloud GPU endpoint the owner saves in Settings > Advanced under this name
export const LTX_PIPELINE = 'distilled';            // the one pipeline this builder supports (README quick start); others are refused
export const LTX_SIZE_DIVISOR = 64;                 // distilled is a two-stage pipeline: height and width must be multiples of 64
export const LTX_FRAME_STEP = 8;                    // a clip has 8 x k + 1 frames
export const LTX_FPS = 24;                          // the only frame rate in the documented examples
export const LTX_DEFAULT_SIZE = Object.freeze({ width: 960, height: 512 });   // "540p": 540 is not a multiple of 64, 512 is the nearest valid height at or below it
export const LTX_MIN_SIZE = Object.freeze({ width: 256, height: 256 });
export const LTX_MAX_SIZE = Object.freeze({ width: 1920, height: 1088 });     // our own cap (cost); 1920 x 1088 are both multiples of 64
export const LTX_MIN_FRAMES = 9;
export const LTX_MAX_FRAMES = 121;                  // our own cap: the only length the docs show for LTX-2.5. The docs state no maximum.
export const LTX_DEFAULT_FRAMES = 121;              // 5 s at 24 fps
export const LTX_MAX_PROMPT_WORDS = 200;            // README: "Keep within 200 words"
export const LTX_MAX_PROMPT_CHARS = 2000;
export const LTX_MAX_SEED = 2147483647;
export const LTX_MAX_CLIP_SECONDS = (LTX_MAX_FRAMES - 1) / LTX_FPS;           // 5 s
export const GPU_USD_PER_SECOND = Object.freeze({ H100: 0.001192, A100_80GB: 0.000747, L40S: 0.000553 });   // modal.com/pricing as read on 23 Dec 2026; prices change

export const LTX_LICENCE = Object.freeze({
  name: 'LTX-2.x Community License (weights); Apache-2.0 (code)',
  commercialLimit: 'Entities with annual revenue of US$10,000,000 or more (counting affiliates under common control) need a paid licence from Lightricks for any commercial use.',
  notBundled: 'The weights are never in this repository. The owner accepts the terms on Hugging Face and downloads them on their own cloud account.',
  notVerified: 'Whether the owner (with their affiliates) is under the revenue limit has not been checked and is the owner\'s to confirm.',
});

// The engine entry. Same shape as the entries in film.mjs ENGINES. Facts nobody has measured are { value, unverified: true, source }.
export const LTX_ENGINE = Object.freeze({
  id: LTX_ID,
  name: 'LTX-2.5 on your own cloud GPU (optional, off by default)',
  route: 'open-model-own-endpoint',
  isDefault: false,
  optional: true,
  draftSize: { ...LTX_DEFAULT_SIZE, unverified: true, source: 'a multiple of 64 for the distilled pipeline (helpers.py); 540 high is not valid, 512 is the nearest below' },
  maxClipSeconds: read(LTX_MAX_CLIP_SECONDS, '121 frames at 24 fps: our cap from the documented examples; the docs state no maximum'),
  freeAllowance: unknown('none known: LTX itself is free to download for owners under the revenue limit; the GPU time is paid to the cloud provider (Modal gives a monthly credit; check your plan)'),
  usdPerClipSecond: unknown('GPU seconds needed per clip second have not been measured, so no price per clip second is known'),
  needs: [
    'The LTX engine switched on in Settings > Advanced (it is off by default)',
    'Your own cloud GPU endpoint saved there under the name "LTX" (for example the Modal example in deploy/modal-ltx/, which you deploy yourself)',
    'A Hugging Face account that has accepted the LTX-2.5 terms (the weights are about 66 GiB and are downloaded by your own cloud account)',
    'If your company has US$10M or more in yearly revenue, a paid licence from Lightricks',
  ],
  missing: [],   // filled from the owner's settings by ltxMissing()
});

// ---------- on / off state ----------
// config = the saved Advanced Settings ({ connectionsOff, endpoints, ltxOn? }). Status: 'off' | 'no_endpoint' | 'ready'.
// 'ready' means only that the owner switched it on and saved an endpoint. It does NOT mean sending works: this page does not call the endpoint.
export function ltxEndpointOf(config) {
  const list = Array.isArray(config?.endpoints) ? config.endpoints : [];
  return list.find((e) => e && e.kind === 'gpu' && typeof e.name === 'string' && e.name.trim().toLowerCase() === LTX_ENDPOINT_NAME.toLowerCase()) ?? null;
}
export function ltxStatus(config) {
  if (config?.ltxOn !== true) return 'off';
  return ltxEndpointOf(config) ? 'ready' : 'no_endpoint';
}
// The state as the running page sees it. The settings panel sets it on load and after every Apply; film.mjs reads it. Default: off.
let runtime = 'off';
export const setLtxRuntime = (status) => { runtime = status === 'ready' || status === 'no_endpoint' ? status : 'off'; };
export const getLtxRuntime = () => runtime;
export function ltxMissing(status = runtime) {
  if (status === 'off') return ['The LTX engine is switched off. Turn it on in Settings > Advanced (tick the risk box, then Apply).'];
  if (status === 'no_endpoint') return ['No endpoint is saved for it. In Settings > Advanced add a Cloud GPU endpoint named "LTX" with your own address, then Apply.'];
  return ['Sending to your endpoint is not built in this version: this page only shows the request it would send. Nothing is sent and nothing is spent.'];
}

// ---------- request builder ----------
const isInt = (v) => Number.isInteger(v);
// Frames for a length in seconds: the smallest 8 x k + 1 that covers it (5 s at 24 fps is 120 frames of time, so 121). Refuses a length that cannot fit.
export function framesForSeconds(seconds, fps = LTX_FPS) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) throw new Error('seconds must be a number above 0');
  if (fps !== LTX_FPS) throw new Error(`fps must be ${LTX_FPS}: it is the only frame rate in the documented examples`);
  const frames = Math.ceil(Math.round(seconds * fps * 1e6) / 1e6 / LTX_FRAME_STEP) * LTX_FRAME_STEP + 1;
    if (frames > LTX_MAX_FRAMES) throw new Error(`${seconds} s is longer than this builder allows (${LTX_MAX_FRAMES} frames, ${LTX_MAX_CLIP_SECONDS} s at ${LTX_FPS} fps). Cut the shot shorter.`);
  return frames;
}
// Every reason a job body cannot be built, in plain words (empty list = fine).
export function ltxProblems({ prompt, width = LTX_DEFAULT_SIZE.width, height = LTX_DEFAULT_SIZE.height, frames = LTX_DEFAULT_FRAMES, fps = LTX_FPS, seed = 0, pipeline = LTX_PIPELINE } = {}) {
  const p = [];
  if (typeof prompt !== 'string' || !prompt.trim()) p.push('The prompt is empty.');
  else {
    if (prompt.trim().length > LTX_MAX_PROMPT_CHARS) p.push(`The prompt is ${prompt.trim().length} characters; the limit is ${LTX_MAX_PROMPT_CHARS}.`);
    const words = prompt.trim().split(/\s+/).length;
    if (words > LTX_MAX_PROMPT_WORDS) p.push(`The prompt is ${words} words; LTX's own guide says to keep within ${LTX_MAX_PROMPT_WORDS}.`);
  }
  if (pipeline !== LTX_PIPELINE) p.push(`Only the "${LTX_PIPELINE}" pipeline is supported here.`);
  for (const [name, v, lo, hi] of [['width', width, LTX_MIN_SIZE.width, LTX_MAX_SIZE.width], ['height', height, LTX_MIN_SIZE.height, LTX_MAX_SIZE.height]]) {
    if (!isInt(v)) p.push(`${name} must be a whole number.`);
    else if (v % LTX_SIZE_DIVISOR !== 0) p.push(`${name} ${v} is not a multiple of ${LTX_SIZE_DIVISOR}, which this pipeline requires (540 high is not valid; ${LTX_DEFAULT_SIZE.height} is the nearest below).`);
    else if (v < lo || v > hi) p.push(`${name} ${v} is outside ${lo} to ${hi}.`);
  }
  if (!isInt(frames)) p.push('frames must be a whole number.');
  else if ((frames - 1) % LTX_FRAME_STEP !== 0) p.push(`frames ${frames} must be ${LTX_FRAME_STEP} x k + 1 (for example 9, 17, 121).`);
  else if (frames < LTX_MIN_FRAMES || frames > LTX_MAX_FRAMES) p.push(`frames ${frames} is outside ${LTX_MIN_FRAMES} to ${LTX_MAX_FRAMES}.`);
  if (fps !== LTX_FPS) p.push(`fps must be ${LTX_FPS}.`);
  if (!isInt(seed) || seed < 0 || seed > LTX_MAX_SEED) p.push(`seed must be a whole number from 0 to ${LTX_MAX_SEED}.`);
  return p;
}
// -> the job body (plain data, snake_case like the pipeline's own arguments). Throws with the first reason when it cannot be built.
// There is no key, token, link or file in it: the owner's endpoint holds its own keys.
export function buildLtxJob(args = {}) {
  const { prompt, width = LTX_DEFAULT_SIZE.width, height = LTX_DEFAULT_SIZE.height, fps = LTX_FPS, seed = 0, pipeline = LTX_PIPELINE } = args;
  let { frames } = args;
  if (frames === undefined) frames = args.seconds === undefined ? LTX_DEFAULT_FRAMES : framesForSeconds(args.seconds, fps);
  const bad = ltxProblems({ prompt, width, height, frames, fps, seed, pipeline });
  if (bad.length) throw new Error(bad[0]);
  return { pipeline, prompt: prompt.trim(), width, height, num_frames: frames, frame_rate: fps, seed };
}

// ---------- cost estimate ----------
// Always an estimate, and 'unknown' for the dollar figure: nobody has measured GPU seconds per clip second for LTX. The only price read is the GPU's price per second.
export function ltxEstimate({ seconds } = {}) {
  const frames = framesForSeconds(seconds);
  return {
    label: 'estimate, not measured', engine: LTX_ID, seconds, frames, lowUsd: null, highUsd: null, text: 'unknown',
    note: `The cost is unknown: GPU seconds per clip second have not been measured. The only price read is the GPU's own (Modal, 23 Dec 2026: H100 US$${GPU_USD_PER_SECOND.H100} a second, A100 80 GB US$${GPU_USD_PER_SECOND.A100_80GB}, L40S US$${GPU_USD_PER_SECOND.L40S}); the weights download adds time on a cold start.`,
  };
}
