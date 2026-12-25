// Media probe (browser layer): opens a file in a hidden element on this page to learn its length and picture size and to draw a small picture of it.
// The file stays on this device. A fact that cannot be read is left out.
const LOAD_MS = 15000, SEEK_MS = 5000, POSTER_WIDTH = 320;

function once(target, type, ms) {
  return new Promise((resolve, reject) => {
    const stop = () => { clearTimeout(timer); target.removeEventListener(type, ok); target.removeEventListener('error', bad); };
    const ok = () => { stop(); resolve(); }, bad = () => { stop(); reject(new Error('unreadable')); };
    const timer = setTimeout(bad, ms);
    target.addEventListener(type, ok); target.addEventListener('error', bad);
  });
}
async function posterOf(source, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(POSTER_WIDTH, width); canvas.height = Math.max(1, Math.round(canvas.width * height / width));
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((r) => canvas.toBlob((b) => r(b ?? undefined), 'image/webp', 0.8));
}

export async function probe(blob, { kind, type }) {
  const address = URL.createObjectURL(blob.type === type ? blob : new Blob([blob], { type })), out = {};
  const media = document.createElement(kind === 'image' ? 'img' : kind);
  try {
    if (kind === 'image') {
      media.src = address; await media.decode();
      out.width = media.naturalWidth; out.height = media.naturalHeight;
      out.poster = await posterOf(media, out.width, out.height);
      return out;
    }
    media.muted = true; media.preload = 'auto'; media.playsInline = true;
    const ready = once(media, 'loadeddata', LOAD_MS); media.src = address; await ready;
    if (media.duration === Infinity) {   // a browser recorder's WebM has no stored length: jumping far ahead makes the browser work it out
      const known = once(media, 'durationchange', SEEK_MS).catch(() => {}); media.currentTime = 1e7; await known;
    }
    if (Number.isFinite(media.duration)) out.duration = media.duration;
    if (kind === 'video' && media.videoWidth) {
      out.width = media.videoWidth; out.height = media.videoHeight;
      const seeked = once(media, 'seeked', SEEK_MS); media.currentTime = Math.min(0.5, (out.duration ?? 0) / 3); await seeked.catch(() => {});
      out.poster = await posterOf(media, out.width, out.height);
    }
  } catch { /* what could not be read stays out */ }
  finally { media.removeAttribute('src'); media.load?.(); URL.revokeObjectURL(address); }
  return out;
}
