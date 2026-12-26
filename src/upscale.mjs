// Upscale PLAN (Phase 4 follow-up): the plan says shots are made small first (a draft) and "enlarged before export in later stages". This file works out
// HOW, as plain text: target sizes the video models accept, which open tool could do it, the size and cost notes, and the exact commands the owner
// would run on their own computer. Pure: no DOM, no network, no storage. NOTHING here runs an upscaler, starts a program, reads a clip or sends anything.
// The Film panel can write the plan into the Edit export files as comment lines; that is the only thing it does with it.
//
// Licence rule (policy/approved.json, PLAN.md): only Apache-2.0, MIT or BSD tools are OFFERED. Read at the primary files on 24 Dec 2026:
//   Real-ESRGAN (xinntao/Real-ESRGAN) LICENSE file: BSD 3-Clause. Real-ESRGAN-ncnn-vulkan (xinntao/Real-ESRGAN-ncnn-vulkan) LICENSE file: MIT.
//   NOT offered: Video2X (k4yt3x/video2x) LICENSE file is the GNU Affero General Public License v3. ffmpeg (ffmpeg.org legal page): LGPL 2.1 or later by
//   default, GPL 2 or later when built with GPL parts. ffmpeg is therefore NOT an offered tool and is never bundled, linked or called by this page; its
//   command text appears in the recipes because every Real-ESRGAN video recipe needs a program to take a clip apart and put it back together, and the
//   owner runs whatever copy they already have. SwinIR (JingyunLiang/SwinIR) is Apache-2.0 code but was not studied for video use, so it is not offered.
//   The weights: the Real-ESRGAN repository files read state no separate licence for the model files. That is NOT verified as "free for any use"; it only
//   means none was found. The owner downloads them from the project's own releases; this repository never ships them.
//   Commands are copied from the project's own documents: README of Real-ESRGAN-ncnn-vulkan (flags -i -o -n -s -f), docs/anime_video_model.md of
//   Real-ESRGAN (frame extraction and merge with ffmpeg), inference_realesrgan_video.py (flags -i -n -o -s --suffix, output name <name>_<suffix>.mp4).
//   NOTHING below was run, and no picture was judged by eye.
export const UPSCALE_LABEL = 'plan only: nothing was run, nothing is upscaled by this page';
export const APPROVED_UPSCALE_LICENCES = Object.freeze(['Apache-2.0', 'MIT', 'BSD-2-Clause', 'BSD-3-Clause']);
export const BLOCK = 16;               // video models work in blocks of 16 pixels (see film.mjs); LTX's two-stage pipeline needs 64 (ltx.mjs)
export const MAX_ASPECT_DRIFT = 0.01;  // the plan stretches to the target size: refused when the shape would change by more than 1 percent
export const MAX_SOURCE_SIDE = 8192;
export const MAX_FPS = 120;
export const MAX_SECONDS = 600;

// Target sizes. Every one is a multiple of 16 so an engine that takes it back in (a second pass, LTX's own upscaler) accepts it; 1920 by 1088 and
// 3840 by 2176 are also multiples of 64. 1080 is NOT a multiple of 16, so 1920 by 1080 is not offered: crop 8 rows in the editor if you need exact 1080.
const target = (id, width, height, label) => Object.freeze({ id, width, height, label, multipleOf16: width % 16 === 0 && height % 16 === 0, multipleOf64: width % 64 === 0 && height % 64 === 0 });
export const UPSCALE_TARGETS = Object.freeze({
  'hd-1088': target('hd-1088', 1920, 1088, '1920 by 1088 (exactly twice the 960 by 544 draft; the plan\'s enlarged size)'),
  'qhd-1440': target('qhd-1440', 2560, 1440, '2560 by 1440'),
  'uhd-2176': target('uhd-2176', 3840, 2176, '3840 by 2176 (very large files; slow)'),
});
export const DEFAULT_UPSCALE_TARGET = 'hd-1088';

// Methods (all offered ones are Apache-2.0, MIT or BSD).
const method = (o) => Object.freeze(o);
export const UPSCALE_METHODS = Object.freeze({
  'realesrgan-ncnn': method({
    id: 'realesrgan-ncnn', name: 'Real-ESRGAN, portable program (ncnn-vulkan) on your own graphics card', tool: 'Real-ESRGAN-ncnn-vulkan', repo: 'xinntao/Real-ESRGAN-ncnn-vulkan', licence: 'MIT',
    models: Object.freeze(['realesr-animevideov3', 'realesrgan-x4plus']), defaultModel: 'realesr-animevideov3', fixedScaleModels: Object.freeze(['realesrgan-x4plus']),
    hardware: 'a graphics card with Vulkan (the project lists Intel, AMD and Nvidia)',
  }),
  'realesrgan-python': method({
    id: 'realesrgan-python', name: 'Real-ESRGAN, Python video script on your own computer', tool: 'Real-ESRGAN', repo: 'xinntao/Real-ESRGAN', licence: 'BSD-3-Clause',
    models: Object.freeze(['realesr-animevideov3', 'RealESRGAN_x4plus']), defaultModel: 'realesr-animevideov3', fixedScaleModels: Object.freeze([]),
    hardware: 'a computer that can run the project\'s Python script; a graphics card is expected for a sensible speed (not measured)',
  }),
});
export const DEFAULT_UPSCALE_METHOD = 'realesrgan-ncnn';
// Anime-trained models: the project says realesr-animevideov3 is made for anime video. How it looks on repainted live-action style footage is NOT known.
export const QUALITY_NOTE = 'realesr-animevideov3 is made for anime video and realesrgan-x4plus for general pictures (project documents). How either looks on your repainted shots was not tested: judge a short test by eye before running a whole shoot.';

// Frame rates the engines document (Alibaba: 30 fps by default for wan3.0-video; the VACE page lists 30 fps; LTX: 24). Anything else is a guess: the owner must check.
const ENGINE_FPS = Object.freeze({ 'alibaba-wan21-vace-plus': 30, 'alibaba-wan30-video': 30, 'wan-modal': 24, 'wanhd-modal': 16, ltx: 24 });
export const defaultFpsFor = (engineId) => (Object.hasOwn(ENGINE_FPS, engineId) ? { fps: ENGINE_FPS[engineId], known: true } : { fps: 24, known: false });

const isInt = (v) => Number.isInteger(v);
const ratio = (v) => Math.round(v * 1e6) / 1e6;
const approx = (a, b) => Math.abs(a - b) < 1e-9;

// planUpscale({ source: { width, height }, target?, method?, model?, fps, seconds? }) -> { ok, problems, ... }.
// Never throws for a bad input: ok is false, problems says why in plain words, and there is no recipe. With ok true everything below is plain data/text.
export function planUpscale({ source, target: targetId = DEFAULT_UPSCALE_TARGET, method: methodId = DEFAULT_UPSCALE_METHOD, model, fps, seconds } = {}) {
  const problems = [];
  const t = typeof targetId === 'string' && Object.hasOwn(UPSCALE_TARGETS, targetId) ? UPSCALE_TARGETS[targetId] : null;
  const m = typeof methodId === 'string' && Object.hasOwn(UPSCALE_METHODS, methodId) ? UPSCALE_METHODS[methodId] : null;
  if (!t) problems.push(`Unknown target size "${String(targetId).slice(0, 30)}" (allowed: ${Object.keys(UPSCALE_TARGETS).join(', ')}).`);
  if (!m) problems.push(`Unknown method "${String(methodId).slice(0, 30)}" (allowed: ${Object.keys(UPSCALE_METHODS).join(', ')}). Only Apache-2.0, MIT and BSD tools are offered.`);
  const sw = source?.width, sh = source?.height;
  if (!isInt(sw) || !isInt(sh) || sw < 64 || sh < 64 || sw > MAX_SOURCE_SIDE || sh > MAX_SOURCE_SIDE) problems.push(`The clip size must be whole numbers from 64 to ${MAX_SOURCE_SIDE} on each side.`);
  if (typeof fps !== 'number' || !Number.isFinite(fps) || fps < 1 || fps > MAX_FPS) problems.push(`The frame rate must be a number from 1 to ${MAX_FPS}.`);
  if (seconds !== undefined && (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_SECONDS)) problems.push(`The length must be a number of seconds above 0 and at most ${MAX_SECONDS}.`);
  let mdl = model === undefined ? m?.defaultModel : model;
  if (m && !m.models.includes(mdl)) { problems.push(`The model "${String(mdl).slice(0, 40)}" is not one of ${m.models.join(', ')} for this method.`); mdl = m.defaultModel; }
  if (problems.length) return { ok: false, problems, label: UPSCALE_LABEL };

  if (sw >= t.width && sh >= t.height) problems.push(`The clip is ${sw} by ${sh}, which is already as big as or bigger than ${t.width} by ${t.height}. Pick a bigger target or skip upscaling.`);
  else if (sw > t.width || sh > t.height) problems.push(`The clip is ${sw} by ${sh}, wider or taller than ${t.width} by ${t.height}. Pick a bigger target.`);
  const drift = Math.abs(sw / sh - t.width / t.height) / (t.width / t.height);
  if (drift > MAX_ASPECT_DRIFT) problems.push(`The clip shape (${sw} by ${sh}) differs from ${t.width} by ${t.height} by ${(drift * 100).toFixed(1)} percent, more than the ${MAX_ASPECT_DRIFT * 100} percent this plan allows, so the picture would look stretched. Crop or pad the clip in your editor first.`);
  const need = Math.max(t.width / sw, t.height / sh);
  const fixed = m.fixedScaleModels.includes(mdl);
  let scale, outscale = null;
  if (m.id === 'realesrgan-ncnn') {
    scale = fixed ? 4 : [2, 3, 4].find((s) => s >= need - 1e-9);
    if (!scale || need > 4 + 1e-9) problems.push(`This needs the clip made ${ratio(need)} times bigger; the program's scales are 2, 3 and 4. Pick a closer target.`);
  } else {
    outscale = Math.ceil(need * 1000 - 1e-9) / 1000;
    scale = outscale;
    if (need > 4 + 1e-9) problems.push(`This needs the clip made ${ratio(need)} times bigger; the models are trained for 4 times. Pick a closer target.`);
  }
  if (problems.length) return { ok: false, problems, label: UPSCALE_LABEL };

  const modelW = m.id === 'realesrgan-ncnn' ? sw * scale : null, modelH = m.id === 'realesrgan-ncnn' ? sh * scale : null;
  const exact = m.id === 'realesrgan-ncnn' ? modelW === t.width && modelH === t.height : (approx(sw * outscale, t.width) && approx(sh * outscale, t.height));
  const finalScale = !exact;
  const frames = seconds === undefined ? null : Math.round(seconds * fps);
  const pixelRatio = Math.round((t.width * t.height) / (sw * sh) * 100) / 100;
  const mb = (px) => Math.round((px * 3 * frames) / 1048576);
  const notes = [
    `Size: the picture would have ${pixelRatio} times as many pixels (${sw} by ${sh} to ${t.width} by ${t.height}). The finished file is expected to grow too; by how much was not measured.`,
    ...(frames === null ? [] : [`Frames: about ${frames} (${seconds} s at ${fps} frames a second). If saved as separate pictures, the new frames come to at most about ${mb(t.width * t.height)} MB before compression (PNG files are usually smaller; not measured), so keep free disk space.`]),
    `Cost in money: none from this page. It runs on ${m.hardware}, so the cost is your own computer's time and power. How long it takes was not measured.`,
    QUALITY_NOTE,
    ...(drift > 0.0001 ? [`The picture is stretched by ${(drift * 100).toFixed(2)} percent to reach exactly ${t.width} by ${t.height}.`] : []),
  ];
  const outName = `output-${t.width}x${t.height}.mp4`, enc = '-c:v libx264 -crf 18 -pix_fmt yuv420p';
  const scaleFilter = `scale=${t.width}:${t.height}:flags=lanczos`;
  let steps;
  if (m.id === 'realesrgan-ncnn') {
    steps = [
      { id: 'folders', text: 'mkdir frames out_frames', what: 'Make two empty folders next to your clip.' },
      { id: 'extract', text: 'ffmpeg -i input.mp4 -qscale:v 1 -qmin 1 -qmax 1 -vsync 0 frames/frame%08d.png', what: 'Take the clip apart into pictures (from the Real-ESRGAN video guide).' },
      { id: 'upscale', text: `realesrgan-ncnn-vulkan -i frames -o out_frames -n ${mdl} -s ${scale} -f png`, what: `Enlarge every picture ${scale} times (${modelW} by ${modelH}).` },
      { id: 'merge', text: `ffmpeg -framerate ${fps} -i out_frames/frame%08d.png -i input.mp4 -map 0:v -map "1:a?" ${enc}${finalScale ? ` -vf ${scaleFilter}` : ''} -c:a copy ${outName}`, what: `Put the pictures back into a video${finalScale ? ` at exactly ${t.width} by ${t.height}` : ''} and keep the sound if the clip has any.` },
    ];
  } else {
    steps = [
      { id: 'upscale', text: `python inference_realesrgan_video.py -i input.mp4 -n ${mdl} -s ${outscale} --suffix out -o results`, what: `Enlarge the clip ${outscale} times with the project's own video script; it writes results/input_out.mp4.` },
      ...(finalScale ? [{ id: 'fit', text: `ffmpeg -i results/input_out.mp4 -vf ${scaleFilter} ${enc} -c:a copy ${outName}`, what: `Fit the result to exactly ${t.width} by ${t.height}.` }] : [{ id: 'rename', text: `ffmpeg -i results/input_out.mp4 -c copy ${outName}`, what: 'Give the result its final name (no re-encoding).' }]),
    ];
  }
  const licence = {
    tool: m.tool, repo: m.repo, licence: m.licence, offered: APPROVED_UPSCALE_LICENCES.includes(m.licence),
    text: `${m.tool} (${m.repo}) is ${m.licence}, read from its LICENSE file on 24 Dec 2026. No separate licence for the model files was found in the repository files read; that does not prove they are free for every use, so check the project's release page before commercial use.`,
    ffmpeg: 'The recipe also uses ffmpeg, which you run yourself from your own copy: it is LGPL 2.1 or later by default and GPL 2 or later when built with GPL parts (ffmpeg.org legal page). This page does not bundle, link or call it; only its command text is shown, and it is not one of the offered tools.',
  };
  return {
    ok: true, problems: [], label: UPSCALE_LABEL, source: { width: sw, height: sh, fps, ...(seconds === undefined ? {} : { seconds }) }, target: { id: t.id, width: t.width, height: t.height },
    method: m.id, methodName: m.name, model: mdl, scale, ...(outscale === null ? {} : { outscale }), finalScale, pixelRatio, frames, steps, notes, licence,
    recipe: steps.map((s) => s.text).join('\n'),
    placeholders: 'Replace input.mp4 with your clip\'s file name. The names frames, out_frames and results are folders next to it.',
  };
}

// ---------- what goes into the Edit export files ----------
// One-line comments, no new fields in any file format: the edit file only gains notes. A plan that is not ok gives no lines (and the panel says why).
const oneLine = (v) => String(v).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/ {2,}/g, ' ').trim();
export function upscaleNotes(plan) {
  if (!plan || plan.ok !== true) return [];
  const lines = [
    `UPSCALE PLAN (${plan.label}): ${plan.source.width}x${plan.source.height} to ${plan.target.width}x${plan.target.height} with ${plan.methodName}, model ${plan.model}, scale ${plan.scale}.`,
    ...plan.notes.map((n) => `UPSCALE NOTE: ${n}`),
    ...plan.steps.map((s, i) => `UPSCALE STEP ${i + 1}: ${s.text}`),
    `UPSCALE FILE NAMES: ${plan.placeholders}`,
    `UPSCALE LICENCE: ${plan.licence.text}`,
    `UPSCALE FFMPEG: ${plan.licence.ffmpeg}`,
  ];
  return lines.map(oneLine);
}

// The panel hands the page's choices to the Edit export as a small JSON text (a data attribute). These two turn it back into a checked plan.
export const upscaleDataText = (o) => JSON.stringify({ target: o.target, method: o.method, model: o.model, fps: o.fps, width: o.width, height: o.height, ...(o.seconds === undefined ? {} : { seconds: o.seconds }) });
export function upscaleFromData(text) {
  if (typeof text !== 'string' || text === '' || text.length > 2000) return { plan: null, problem: '' };
  let o; try { o = JSON.parse(text); } catch { return { plan: null, problem: 'The upscale choice could not be read, so no upscale notes were written.' }; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { plan: null, problem: 'The upscale choice could not be read, so no upscale notes were written.' };
  const plan = planUpscale({ source: { width: o.width, height: o.height }, target: o.target, method: o.method, model: o.model, fps: o.fps, seconds: o.seconds });
  return plan.ok ? { plan, problem: '' } : { plan: null, problem: `Upscale notes were not written: ${plan.problems[0]}` };
}
