// Clip reader (browser layer, DOM only): opens a video clip in a hidden video element on this page, reads its length and picture size, copies a few small frames onto a
// canvas and returns the numbers that ./src/clipcheck.mjs judges. The clip stays on this device: it is read through a local blob address that is revoked afterwards, and
// nothing is sent anywhere. The sound track is looked for in the MP4 boxes (nothing is decoded). Every step has a time limit; a clip that cannot be read comes back with
// duration and size missing, which the checks report in plain words. Used by site/editor/film-panel.js.
import { SAMPLES, sampleTimes, sampleSize, audioInMp4 } from './src/clipcheck.mjs';

const MAX_AUDIO_SCAN_BYTES = 40 * 1024 * 1024;   // bigger files: the sound track is reported as "could not tell"
const META_MS = 10000, SEEK_MS = 5000;

// Resolves on the first of: the event, an error event, or the time limit (then rejects). Listeners are removed either way.
function wait(target, type, ms) {
  return new Promise((resolve, reject) => {
    let done = false;
    const end = (fn, v) => { if (done) return; done = true; clearTimeout(timer); target.removeEventListener(type, ok); target.removeEventListener('error', bad); fn(v); };
    const ok = () => end(resolve), bad = () => end(reject, new Error('The browser could not read this video.'));
    const timer = setTimeout(() => end(reject, new Error('The video took too long to load.')), ms);
    target.addEventListener(type, ok); target.addEventListener('error', bad);
  });
}

function typeFromHead(head) {
  if (head.length >= 8 && String.fromCharCode(head[4], head[5], head[6], head[7]) === 'ftyp') return 'video/mp4';
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'video/webm';
  return '';
}

// blob: the clip. Returns { type, bytes, head, duration, width, height, hasAudio, frames } for checkClip. Never throws.
export async function readClip(blob, { samples = SAMPLES } = {}) {
  const out = { type: blob && blob.type ? blob.type : '', bytes: blob ? blob.size : 0, head: undefined, duration: NaN, width: NaN, height: NaN, hasAudio: null, frames: [] };
  if (!blob || typeof blob.size !== 'number' || blob.size <= 0) return out;
  try { out.head = new Uint8Array(await blob.slice(0, 12).arrayBuffer()); } catch { return out; }
  if (!out.type) out.type = typeFromHead(out.head);
  if (out.type === 'video/mp4' && blob.size <= MAX_AUDIO_SCAN_BYTES) { try { out.hasAudio = audioInMp4(new Uint8Array(await blob.arrayBuffer())); } catch { out.hasAudio = null; } }
  const address = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.muted = true; video.preload = 'auto'; video.playsInline = true; video.setAttribute('aria-hidden', 'true');
  try {
    video.src = address;
    await wait(video, 'loadedmetadata', META_MS);
    out.width = video.videoWidth; out.height = video.videoHeight;
    if (video.duration === Infinity) {   // a recorder's WebM has no stored length: jumping far forward makes the browser work it out
      const known = wait(video, 'durationchange', 3000).catch(() => {});
      video.currentTime = 1e7; await known;
    }
    out.duration = Number.isFinite(video.duration) ? video.duration : NaN;
    const size = sampleSize(out.width, out.height), times = sampleTimes(out.duration, samples);
    if (!size || times.length === 0) return out;
    const canvas = document.createElement('canvas'); canvas.width = size.width; canvas.height = size.height;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) return out;
    for (const t of times) {
      const seeked = wait(video, 'seeked', SEEK_MS);
      video.currentTime = Math.min(t, Math.max(0, out.duration - 0.001));
      try { await seeked; } catch { continue; }
      g.drawImage(video, 0, 0, size.width, size.height);
      const px = g.getImageData(0, 0, size.width, size.height);
      out.frames.push({ width: px.width, height: px.height, data: px.data });
    }
  } catch { /* what could not be read stays missing and is reported by the checks */ }
  finally { video.removeAttribute('src'); video.load(); URL.revokeObjectURL(address); }
  return out;
}
