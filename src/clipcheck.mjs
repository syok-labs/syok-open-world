// Automatic clip check (Phase 8): the checks run on a returned or imported video clip, against the shot it belongs to. Pure: no DOM, no network, no dependencies
// beyond the existing clip guard and shot helpers. The browser (site/editor/film-panel.js) reads the clip with a hidden video element, copies a few small frames onto a
// canvas and hands the numbers here; this file only judges numbers, so it is tested with synthetic frames.
// Every rule returns { ok, rule, message, severity } in the same shape as ./shotchecks.mjs: severity 'block' (show "Fix first") or 'warn'. A passing rule still returns a short
// message so the panel can show a tick. These results are ADVICE shown next to the shot: they never start, stop or unlock a send. The upload guard (checkStage in ./clipupload.mjs)
// is untouched and is only ASKED here, so a file it would refuse is reported, never let through.
// The numbers in LIMITS are STARTING VALUES from common practice: tighten them, never loosen them to make a clip pass. They were measured against real H.264 clips made with ffmpeg
// (docs/threshold-measurements.md, pinned by test/threshold-measurements.test.mjs): none was changed. No clip made by a real video model was available, so the black and frozen limits
// are still unproven on that kind of footage; the document lists the cases to look at first. The two false alarms it found (a still scene with a small moving thing read frozen; a dark scene with a lit thing read black)
// were fixed by the METHOD, not by a number: the frozen rule also looks at the largest change in any one block and the black rule also looks at the brightest 0.1% of the picture.
import { checkStage } from './clipupload.mjs';
import { shotsOf, cuesInShot } from './soundshots.mjs';

export const LIMITS = Object.freeze({
  lengthTolerance: 0.1,       // the clip may differ from the shot by this fraction of the shot length (video models round lengths) ...
  lengthToleranceMin: 0.25,   // ... but never by less than this many seconds
  lengthBlockFraction: 0.5,   // off by more than this fraction of the shot: 'block' instead of 'warn'
  aspectTolerance: 0.02,      // relative difference between clip width/height and the camera's aspect
  aspectBlockFraction: 0.15,
  minWidth: 256, minHeight: 144,   // under this the picture is too small to judge or to use
  blackLuma: 16,              // mean brightness (0 to 255) at or under this counts as a black frame
  blackWarnFraction: 0.5,     // this share of the sampled frames black: warn
  blackBlockFraction: 0.9,    // this share black: block
  frozenDiff: 0.5,            // mean brightness change (0 to 255) between two sampled frames at or under this counts as "the same picture"
  frozenWarnFraction: 0.5,    // this share of the neighbouring pairs the same: warn
  frozenBlockFraction: 1,     // every pair the same: block
});
export const RULES = Object.freeze(['clip_file', 'clip_length', 'clip_size', 'clip_black', 'clip_frozen', 'clip_audio']);
// 'clip_silent' is ADVICE that appears only when the page could measure the sound (clip.audioLevel), so it is not in RULES: a clip that was not measured shows the same rows as before.
// It only ever warns and never blocks. SILENT_PEAK_DB is not in LIMITS because LIMITS is pinned by a test; it was chosen by measuring real clips (docs/threshold-measurements.md).
export const ADVICE_RULES = Object.freeze(['clip_silent']);
export const SILENT_PEAK_DB = -60;   // loudest point of the sound, in dB below the loudest possible (dBFS); at or under this the sound track counts as silent ...
export const SILENT_RMS_DB = -70;    // ... and so does one whose average level is at or under this (a steady faint hiss has a peak about 12 dB over its average and would slip past the peak alone)
// Added after measuring (docs/threshold-measurements.md, "Frozen and black: the method"). They are separate constants because LIMITS is pinned by a test, and none of the LIMITS numbers moved.
export const FROZEN_LOCAL_DIFF = 1.5;     // a pair of frames is "the same picture" only if the mean change is at or under frozenDiff AND no one block of the picture changed by more than this on average
export const BLACK_BRIGHT_PERCENTILE = 0.999;   // a frame is not black if the brightest 0.1% of its pixels ...
export const BLACK_BRIGHT_LUMA = 32;      // ... are brighter than this (twice blackLuma): a dark scene with something lit in it, as opposed to a failed black clip
export const FROZEN_GRID = 8;          // frames are cut into this many blocks across and down to find the largest local change
export const DB_FLOOR = -120;        // what digital silence (all zeros) is reported as, so the number can be shown and compared
export const SAMPLES = 8, MAX_SAMPLES = 16, MAX_SIDE = 160;   // frames sampled per clip, and the longest side they are drawn at (small on purpose)
const r1 = (v) => Math.round(v * 10) / 10;
const res = (rule, ok, message, severity = 'warn') => ({ ok, rule, message, severity });
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// Times (seconds) at which to take frames: the middle of n equal slices, so the first and last instants (often black fades) are not the only evidence.
export function sampleTimes(duration, n = SAMPLES) {
  if (!isNum(duration) || duration <= 0) return [];
  const k = Math.min(MAX_SAMPLES, Math.max(1, Math.floor(n)));
  return Array.from({ length: k }, (_, i) => Math.round(((i + 0.5) / k) * duration * 1000) / 1000);
}
// Size to draw a frame at: the clip's own shape, longest side MAX_SIDE.
export function sampleSize(width, height) {
  if (!isNum(width) || !isNum(height) || width <= 0 || height <= 0) return null;
  const s = MAX_SIDE / Math.max(width, height);
  return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)) };
}

// Loudness of decoded sound: channels = [Float32Array ...] with samples from -1 to 1 (what an AudioBuffer's getChannelData gives). Returns { peakDb, rmsDb } in dBFS
// (0 = the loudest possible, -120 = nothing at all) over all channels together, or null when there is no sound to measure.
export function levelOfSamples(channels) {
  if (!Array.isArray(channels) || channels.length === 0) return null;
  let peak = 0, sum = 0, n = 0;
  for (const ch of channels) {
    if (!ch || typeof ch.length !== 'number') return null;
    for (let i = 0; i < ch.length; i++) { const v = ch[i], a = v < 0 ? -v : v; if (a > peak) peak = a; sum += v * v; }
    n += ch.length;
  }
  if (n === 0 || !Number.isFinite(sum) || !Number.isFinite(peak)) return null;
  const db = (x) => (x > 0 ? Math.max(DB_FLOOR, 20 * Math.log10(x)) : DB_FLOOR);
  return { peakDb: db(peak), rmsDb: db(Math.sqrt(sum / n)) };
}

// frame: { width, height, data } with data = RGBA bytes (what canvas getImageData gives). Mean brightness 0..255 (Rec. 709 weights), or null when the frame is unusable.
export function lumaOf(frame) {
  if (!frame || !frame.data || !isNum(frame.width) || !isNum(frame.height) || frame.data.length < frame.width * frame.height * 4 || frame.width * frame.height <= 0) return null;
  const d = frame.data, n = frame.width * frame.height; let sum = 0;
  for (let i = 0; i < n; i++) sum += 0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2];
  return sum / n;
}
// Brightness (0..255, rounded) that this share of the frame's pixels is at or under: lumaPercentile(frame, 0.99) is the brightness of the brightest 1% of the picture. null when the frame is unusable.
export function lumaPercentile(frame, p) {
  if (!frame || !frame.data || !isNum(frame.width) || !isNum(frame.height) || frame.data.length < frame.width * frame.height * 4 || frame.width * frame.height <= 0 || !isNum(p)) return null;
  const d = frame.data, n = frame.width * frame.height, hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) hist[Math.min(255, Math.max(0, Math.round(0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2])))]++;
  const need = Math.min(1, Math.max(0, p)) * n; let acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= need) return v; }
  return 255;
}
// Largest change in any one region: the frame is cut into grid x grid blocks and this is the highest MEAN absolute brightness difference of one block (0..255), or null when the
// frames cannot be compared. A small bright thing moving across a still picture barely moves the mean of the whole frame, but it moves the mean of the blocks it crosses.
export function frameLocalDiff(a, b, grid = FROZEN_GRID) {
  if (!a || !b || a.width !== b.width || a.height !== b.height || !a.data || !b.data) return null;
  const w = a.width, h = a.height, n = w * h; if (!(n > 0) || a.data.length < n * 4 || b.data.length < n * 4) return null;
  const g = Math.max(1, Math.floor(grid)), sums = new Float64Array(g * g), counts = new Uint32Array(g * g);
  for (let y = 0; y < h; y++) {
    const by = Math.min(g - 1, Math.floor((y * g) / h));
    for (let x = 0; x < w; x++) {
      const j = (y * w + x) * 4, k = by * g + Math.min(g - 1, Math.floor((x * g) / w));
      sums[k] += Math.abs((0.2126 * a.data[j] + 0.7152 * a.data[j + 1] + 0.0722 * a.data[j + 2]) - (0.2126 * b.data[j] + 0.7152 * b.data[j + 1] + 0.0722 * b.data[j + 2]));
      counts[k]++;
    }
  }
  let best = 0; for (let k = 0; k < g * g; k++) if (counts[k] > 0) best = Math.max(best, sums[k] / counts[k]);
  return best;
}
// Mean absolute brightness difference between two frames of the same size, 0..255, or null when they cannot be compared.
export function frameDiff(a, b) {
  if (!a || !b || a.width !== b.width || a.height !== b.height || !a.data || !b.data) return null;
  const n = a.width * a.height; if (!(n > 0) || a.data.length < n * 4 || b.data.length < n * 4) return null;
  let sum = 0;
  for (let i = 0; i < n; i++) { const j = i * 4; sum += Math.abs((0.2126 * a.data[j] + 0.7152 * a.data[j + 1] + 0.0722 * a.data[j + 2]) - (0.2126 * b.data[j] + 0.7152 * b.data[j + 1] + 0.0722 * b.data[j + 2])); }
  return sum / n;
}

// What the shot says the clip should be: { seconds, aspect, expectAudio }. seconds from the Film panel's shot, aspect from its camera,
// expectAudio true when the Sound panel has at least one cue inside the shot. wholeShoot: true when the clip holds the whole shoot (what the recorder makes), so the length to
// compare with is the shoot's duration, and sound is expected if any cue exists. Never throws; missing parts come back as null.
export function expectedFromShot({ world, shot, wholeShoot = false } = {}) {
  const cam = (world?.layers?.shoot?.items ?? []).find((i) => i && i.kind === 'camera' && i.id === shot?.cameraId) ?? null;
  let expectAudio = false;
  try {
    const all = shotsOf(world);
    expectAudio = wholeShoot ? all.some((s) => cuesInShot(world, s).length > 0) : (() => { const s = all.find((x) => x.id === shot?.id) ?? all.find((x) => x.cameraId === shot?.cameraId); return !!s && cuesInShot(world, s).length > 0; })();
  } catch { expectAudio = false; }
  const total = world?.layers?.shoot?.duration;
  return { seconds: wholeShoot ? (isNum(total) ? total : null) : (isNum(shot?.seconds) ? shot.seconds : null), aspect: isNum(cam?.aspect) && cam.aspect > 0 ? cam.aspect : null, expectAudio };
}

// Does an MP4 hold a sound track? true / false, or null when the file cannot be read as MP4 (not MP4, or no movie box in the bytes given). Walks the boxes only; nothing is decoded.
export function audioInMp4(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 16) return null;
  const u32 = (o) => ((bytes[o] * 16777216) + (bytes[o + 1] << 16) + (bytes[o + 2] << 8) + bytes[o + 3]);
  const tag = (o) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  // Boxes between start and end: [type, payloadStart, boxEnd]. A bad size stops the walk.
  const boxes = (start, end) => {
    const out = []; let o = start;
    while (o + 8 <= end && out.length < 4096) {
      let size = u32(o), head = 8;
      if (size === 1) { if (o + 16 > end) break; size = u32(o + 8) * 4294967296 + u32(o + 12); head = 16; }
      else if (size === 0) size = end - o;
      if (size < head || o + size > end) break;
      out.push([tag(o + 4), o + head, o + size]); o += size;
    }
    return out;
  };
  const moov = boxes(0, bytes.length).find((b) => b[0] === 'moov');
  if (!moov) return null;
  let audio = false, tracks = 0;
  for (const trak of boxes(moov[1], moov[2]).filter((b) => b[0] === 'trak')) {
    const mdia = boxes(trak[1], trak[2]).find((b) => b[0] === 'mdia'); if (!mdia) continue;
    const hdlr = boxes(mdia[1], mdia[2]).find((b) => b[0] === 'hdlr'); if (!hdlr || hdlr[2] - hdlr[1] < 12) continue;
    tracks++; if (tag(hdlr[1] + 8) === 'soun') audio = true;
  }
  return tracks > 0 ? audio : null;
}

// clip: { type, bytes, head?, duration, width, height, hasAudio (true | false | null = could not tell), frames: [{ width, height, data }] }
// expected: from expectedFromShot. Never throws: a clip that cannot be read comes back as one block that says so.
export function checkClip({ clip, expected: want, limits = {} } = {}) {
  const L = { ...LIMITS, ...limits }, expected = want && typeof want === 'object' ? want : {};
  if (!clip || typeof clip !== 'object') return [res('clip_file', false, 'There is no clip to check yet. Record one, or choose a video file.', 'block')];
  const out = [];
  // the existing upload guard is asked, never replaced: a clip it refuses is reported (it is still refused at upload)
  const guard = checkStage({ type: clip.type, bytes: clip.bytes, head: clip.head });
  out.push(guard ? res('clip_file', false, `The upload guard would refuse this file: ${guard}`, 'warn') : res('clip_file', true, 'The file type and size are accepted by the upload guard.'));

  // length
  if (!isNum(clip.duration) || clip.duration <= 0) out.push(res('clip_length', false, 'The length of this clip could not be read, so it cannot be compared with the shot.', 'block'));
  else if (!isNum(expected.seconds) || expected.seconds <= 0) out.push(res('clip_length', true, `The clip is ${r1(clip.duration)} s. The shot has no length to compare with.`));
  else {
    const diff = Math.abs(clip.duration - expected.seconds), tol = Math.max(L.lengthToleranceMin, expected.seconds * L.lengthTolerance);
    if (diff <= tol + 1e-9) out.push(res('clip_length', true, `The clip is ${r1(clip.duration)} s and the shot is ${r1(expected.seconds)} s.`));
    else out.push(res('clip_length', false, `The clip is ${r1(clip.duration)} s but the shot is ${r1(expected.seconds)} s (${clip.duration < expected.seconds ? 'too short' : 'too long'} by ${r1(diff)} s). Retake it or cut the shot to match.`, diff > expected.seconds * L.lengthBlockFraction ? 'block' : 'warn'));
  }

  // frame size and shape
  if (!isNum(clip.width) || !isNum(clip.height) || clip.width <= 0 || clip.height <= 0) out.push(res('clip_size', false, 'The picture size of this clip could not be read.', 'block'));
  else {
    const a = clip.width / clip.height, size = `${Math.round(clip.width)} by ${Math.round(clip.height)}`;
    const rel = isNum(expected.aspect) && expected.aspect > 0 ? Math.abs(a - expected.aspect) / expected.aspect : null;
    if (rel !== null && rel > L.aspectTolerance) out.push(res('clip_size', false, `The picture is ${size} (shape ${r1(a * 100) / 100}) but the camera is set to shape ${r1(expected.aspect * 100) / 100}. The shot will be cropped or stretched. Retake it, or change the camera's aspect.`, rel > L.aspectBlockFraction ? 'block' : 'warn'));
    else if (clip.width < L.minWidth || clip.height < L.minHeight) out.push(res('clip_size', false, `The picture is only ${size}. Under ${L.minWidth} by ${L.minHeight} is too small to use.`, 'warn'));
    else out.push(res('clip_size', true, `The picture is ${size}${rel === null ? '' : ', the shape the camera asks for'}.`));
  }

  // picture content: black and frozen frames
  const frames = Array.isArray(clip.frames) ? clip.frames : [];
  const lumas = frames.map(lumaOf).filter((v) => v !== null);
  // a frame is black when it is dark on average AND even its brightest 0.1% is dim: a night scene with lights or a dark scene with a lit thing is dark but visible (measured, see BLACK_BRIGHT_LUMA)
  const isBlack = (f) => { const m = lumaOf(f); return m !== null && m <= L.blackLuma && (lumaPercentile(f, BLACK_BRIGHT_PERCENTILE) ?? 0) <= BLACK_BRIGHT_LUMA; };
  if (lumas.length === 0) {
    out.push(res('clip_black', false, 'No frames could be read from this clip, so black frames could not be checked.', 'warn'));
    out.push(res('clip_frozen', false, 'No frames could be read from this clip, so frozen frames could not be checked.', 'warn'));
  } else {
    const black = frames.filter(isBlack).length, bf = black / lumas.length;
    if (bf >= L.blackBlockFraction) out.push(res('clip_black', false, `${black} of ${lumas.length} sampled frames are black. The clip is empty or failed. Retake it.`, 'block'));
    else if (bf >= L.blackWarnFraction) out.push(res('clip_black', false, `${black} of ${lumas.length} sampled frames are black. Most of the clip is dark: look at it before using it.`, 'warn'));
    else out.push(res('clip_black', true, black ? `${black} of ${lumas.length} sampled frames are black, so most of the clip has a picture.` : `None of the ${lumas.length} sampled frames is black.`));
    const diffs = []; for (let i = 0; i + 1 < frames.length; i++) { const d = frameDiff(frames[i], frames[i + 1]); if (d !== null) diffs.push({ mean: d, local: frameLocalDiff(frames[i], frames[i + 1]) ?? d }); }
    if (diffs.length === 0) out.push(res('clip_frozen', false, 'Too few comparable frames to tell whether the picture moves.', 'warn'));
    else {
      const same = diffs.filter((d) => d.mean <= L.frozenDiff && d.local <= FROZEN_LOCAL_DIFF).length, sf = same / diffs.length;
      if (sf >= L.frozenBlockFraction) out.push(res('clip_frozen', false, 'Every sampled frame is the same picture: the clip looks frozen. Retake it.', 'block'));
      else if (sf >= L.frozenWarnFraction) out.push(res('clip_frozen', false, `${same} of ${diffs.length} neighbouring sampled frames are the same picture: part of the clip looks frozen.`, 'warn'));
      else out.push(res('clip_frozen', true, 'The picture changes from frame to frame, so it is not frozen.'));
    }
  }

  // sound
  if (!expected.expectAudio) out.push(res('clip_audio', true, 'No sound cues are set for this shot, so no sound is expected.'));
  else if (clip.hasAudio === true) out.push(res('clip_audio', true, 'The clip has a sound track, as the shot\'s sound cues expect.'));
  else if (clip.hasAudio === false) out.push(res('clip_audio', false, 'The shot has sound cues but this clip has no sound track. Audio is missing.', 'warn'));
  else out.push(res('clip_audio', false, 'The shot has sound cues, but this page could not tell whether the clip has a sound track. Play it to check.', 'warn'));

  // a sound track that exists but is silent (advice only, and only when the page measured the sound)
  const lv = clip.audioLevel;
  if (expected.expectAudio && clip.hasAudio === true && lv && isNum(lv.peakDb) && isNum(lv.rmsDb)) {
    if (lv.peakDb <= SILENT_PEAK_DB || lv.rmsDb <= SILENT_RMS_DB) out.push(res('clip_silent', false, `The clip has a sound track but it is silent (its loudest point is ${Math.round(lv.peakDb)} dB and its average is ${Math.round(lv.rmsDb)} dB; sound that quiet cannot be heard). The shot has sound cues, so retake it or add the sound yourself.`, 'warn'));
    else out.push(res('clip_silent', true, `The sound track is not silent (its loudest point is ${Math.round(lv.peakDb)} dB).`));
  }
  return out;
}

export const clipBlockers = (results) => results.filter((r) => !r.ok && r.severity === 'block');
export function summariseClip(results) {
  const b = clipBlockers(results).length, w = results.filter((r) => !r.ok && r.severity !== 'block').length;
  if (!b && !w) return 'All clip checks passed.';
  return `${b} problem${b === 1 ? '' : 's'} found in the clip, ${w} warning${w === 1 ? '' : 's'}.`;
}
