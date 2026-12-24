// Audio length (browser layer, no network): measures how long a piece of sound really is by decoding it with the browser's own offline decoder (an OfflineAudioContext:
// it opens no sound device and plays nothing). Used by site/editor/sound-panel.js so that spoken lines are timed by their REAL length, not by the words-per-second estimate.
// The sound is held in memory only while it is decoded (about 10 MB for 30 s of stereo), so only small files are measured; anything else gives an error and the panel keeps the estimate.
const MAX_DECODE_BYTES = 12 * 1024 * 1024, DECODE_MS = 8000;

// bytes: an ArrayBuffer (it is handed to the decoder and not usable afterwards). Resolves to seconds (a number above 0); rejects with a plain message otherwise.
export async function decodeSeconds(bytes) {
  const Ctx = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Ctx) throw new Error('This browser cannot measure sound length.');
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength === 0 || bytes.byteLength > MAX_DECODE_BYTES) throw new Error('The sound is empty or too large to measure.');
  let timer;
  try {
    const decoded = await Promise.race([new Ctx(1, 1, 44100).decodeAudioData(bytes), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('The sound took too long to decode.')), DECODE_MS); })]);
    if (!(decoded.duration > 0) || !Number.isFinite(decoded.duration)) throw new Error('The sound has no length.');
    return decoded.duration;
  } finally { clearTimeout(timer); }
}
