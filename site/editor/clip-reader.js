// Clip reader (browser layer, DOM only): opens a video clip in a hidden video element on this page, reads its length and picture size, copies a few small frames onto a
// canvas and returns the numbers that ./src/clipcheck.mjs judges. The clip stays on this device: it is read through a local blob address that is revoked afterwards, and
// nothing is sent anywhere. The sound track is looked for in the MP4 boxes, and for a small MP4 that has one its loudness is measured with the browser's own sound decoder. Every step has a time limit; a clip that cannot be read comes back with
// duration and size missing, which the checks report in plain words. Used by site/editor/film-panel.js.
import { SAMPLES, sampleTimes, sampleSize, audioInMp4, levelOfSamples } from './src/clipcheck.mjs';

const MAX_AUDIO_SCAN_BYTES = 40 * 1024 * 1024;   // bigger files: the sound track is reported as "could not tell"
// The sound LEVEL is measured by decoding the sound with the browser's own decoder (an OfflineAudioContext: it makes no sound, opens no device and needs no click). The decoded sound
// is held in memory (about 10 MB for 30 s of stereo), so only small files are measured; a bigger file, a browser that cannot decode it, or a decode that takes too long gives no level
// and the "silent" advice is simply not shown for it. Needs no new permission: the sound never leaves this page, and the page's content rules (connect-src only) are not involved.
const MAX_AUDIO_DECODE_BYTES = 16 * 1024 * 1024, DECODE_MS = 8000;
const META_MS = 10000, SEEK_MS = 5000;
const PLAY_MAX_MS = 20000, PLAY_TICK_MS = 30;   // the play-through fallback for a WebM that will not seek (see sampleByPlaying): at most this long in all

// bytes: an ArrayBuffer of the whole MP4 (it is handed to the decoder and not usable afterwards). Returns { peakDb, rmsDb } or null.
async function measureAudioLevel(bytes) {
  const Ctx = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Ctx) return null;
  let timer;
  try {
    const decoded = await Promise.race([new Ctx(1, 1, 44100).decodeAudioData(bytes), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('The sound took too long to decode.')), DECODE_MS); })]);
    const channels = []; for (let c = 0; c < decoded.numberOfChannels; c++) channels.push(decoded.getChannelData(c));
    return levelOfSamples(channels);
  } catch { return null; }
  finally { clearTimeout(timer); }
}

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

const sameBytes = (a, b) => { if (a.data.length !== b.data.length) return false; for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return false; return true; };

// A WebM written by a browser's own recorder has no seek index, and Firefox then answers every seek after the first few with the same picture (measured in Firefox 162: the
// 'seeked' event fires but the frame does not change), which the frozen check would wrongly read as a frozen clip. Playing the clip through does not seek, so it shows the real
// pictures. Used only for a WebM whose seeks gave two neighbouring pictures that are identical (the first seeks can still be right); a clip that really is frozen plays back identical too, so the answer for it does not change.
// Costs up to the clip's own length (capped at PLAY_MAX_MS) and, like any playback, is slowed by a hidden tab; frames not reached in time are simply not sampled.
async function sampleByPlaying(video, times, size, g) {
  const frames = [];
  try {
    const seeked = wait(video, 'seeked', SEEK_MS); video.currentTime = 0; await seeked.catch(() => {});
    await video.play();
    const t0 = Date.now();
    await new Promise((resolve) => {
      const timer = setInterval(() => {
        while (frames.length < times.length && video.currentTime >= times[frames.length]) {
          g.drawImage(video, 0, 0, size.width, size.height);
          const px = g.getImageData(0, 0, size.width, size.height);
          frames.push({ width: px.width, height: px.height, data: px.data });
        }
        if (frames.length >= times.length || video.ended || Date.now() - t0 > PLAY_MAX_MS) { clearInterval(timer); resolve(); }
      }, PLAY_TICK_MS);
    });
  } catch { /* playing is refused or failed: the seeked frames stay as they were */ }
  finally { try { video.pause(); } catch { /* nothing to pause */ } }
  return frames;
}

// blob: the clip. Returns { type, bytes, head, duration, width, height, hasAudio, audioLevel (only when measured), frames } for checkClip. Never throws.
export async function readClip(blob, { samples = SAMPLES } = {}) {
  const out = { type: blob && blob.type ? blob.type : '', bytes: blob ? blob.size : 0, head: undefined, duration: NaN, width: NaN, height: NaN, hasAudio: null, frames: [] };
  if (!blob || typeof blob.size !== 'number' || blob.size <= 0) return out;
  try { out.head = new Uint8Array(await blob.slice(0, 12).arrayBuffer()); } catch { return out; }
  if (!out.type) out.type = typeFromHead(out.head);
  if (out.type === 'video/mp4' && blob.size <= MAX_AUDIO_SCAN_BYTES) {
    try {
      const all = await blob.arrayBuffer();
      out.hasAudio = audioInMp4(new Uint8Array(all));
      if (out.hasAudio === true && blob.size <= MAX_AUDIO_DECODE_BYTES) out.audioLevel = await measureAudioLevel(all);
    } catch { out.hasAudio = null; }
  }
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
    if (out.type === 'video/webm' && out.frames.length >= 3 && out.frames.some((f, i) => i > 0 && sameBytes(f, out.frames[i - 1]))) {
      const played = await sampleByPlaying(video, times, size, g);
      if (played.length >= 3) out.frames = played;
    }
  } catch { /* what could not be read stays missing and is reported by the checks */ }
  finally { video.removeAttribute('src'); video.load(); URL.revokeObjectURL(address); }
  return out;
}
