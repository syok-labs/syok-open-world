// Direct upload of the finished whitebox clip to the owner's own storage (Phase 4 follow-up to Film "Send to engine"). Pure: no DOM, no network, no keys.
// site/editor/film-panel.js sends the request this file builds through the page's own bridge (window.SyokOpenWorldBridge.api) and nothing else.
// The router call is the one the web app already uses (hosehmanagement/syok-ai-web app/store.js, read-only): PUT /v1/store/files?name=<name>
// with the file as the body and a Content-Type header, answer { file: { url, ... } }. Limits are the router's (src/mediastore.ts): 90 MB on paid plans,
// 25 MB on the free plan (the router tells us in plain words when the free limit is hit, and that message is shown as it is).
export const UPLOAD_PATH = '/v1/store/files';
export const MAX_UPLOAD_BYTES = 90 * 1024 * 1024;   // the router's largest per-file limit
export const DEFAULT_NAME = 'Whitebox clip.mp4';
export const MP4_TYPE = 'video/mp4';

// The router keeps only letters, digits, space . ( ) + - and _ in a name (80 characters); do the same here so the name we show is the name it keeps.
export function safeName(raw = DEFAULT_NAME) {
  let n = String(raw ?? '').replace(/[\\/]+/g, ' ').replace(/\.{2,}/g, ' ').replace(/[^\w .()+-]/g, '').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
  n = n.replace(/\.mp4$/i, '').trim().slice(0, 76).trim();
  return `${n || 'Whitebox clip'}.mp4`;
}

// clip: { name, type, bytes, head? }. head = the first bytes of the file (optional); when given they must show an MP4 ("ftyp" at byte 4).
// Returns '' when fine, else one plain sentence.
export function checkUpload(clip) {
  if (!clip || typeof clip !== 'object') return 'There is no recorded clip yet. Record one first, or paste a link instead.';
  if (clip.type !== MP4_TYPE) return 'The clip must be an MP4 file.';
  if (!Number.isFinite(clip.bytes) || clip.bytes <= 0) return 'The clip is empty.';
  if (clip.bytes > MAX_UPLOAD_BYTES) return `The clip is ${(clip.bytes / 1048576).toFixed(1)} MB; the most that can be saved is ${MAX_UPLOAD_BYTES / 1048576} MB.`;
  if (clip.head !== undefined) {
    const h = clip.head;
    if (!(h instanceof Uint8Array) || h.length < 8 || String.fromCharCode(h[4], h[5], h[6], h[7]) !== 'ftyp') return 'That clip does not look like an MP4 file.';
  }
  return '';
}

// -> { path, init } for bridge.api(path, init). body is the file itself (a Blob); the Content-Type header replaces the bridge's JSON default.
export function buildUploadCall({ blob, name = DEFAULT_NAME } = {}) {
  const bytes = blob && Number.isFinite(blob.size) ? blob.size : NaN;
  const bad = checkUpload({ type: blob && blob.type, bytes });
  if (bad) throw new Error(bad);
  return { path: `${UPLOAD_PATH}?name=${encodeURIComponent(safeName(name))}`, init: { method: 'PUT', body: blob, headers: { 'Content-Type': MP4_TYPE } } };
}

// Reads the router's answer { file: { url } } -> the https link. Throws a plain sentence when the answer has no usable link.
export function parseUpload(answer) {
  const url = answer && answer.file && typeof answer.file.url === 'string' ? answer.file.url.trim() : '';
  let u = null; try { u = new URL(url); } catch { /* handled below */ }
  if (!u || u.protocol !== 'https:' || url.length > 2000) throw new Error('The upload finished but no public https link came back. Check Storage, My files, and paste the link yourself.');
  return url;
}

// Plain-language reasons for the errors the router and the bridge give (status is on the error the bridge throws).
export function uploadErrorMessage(err) {
  const status = err && Number(err.status), text = err && err.message ? String(err.message) : '';
  if (status === 401 || status === 403 && !/space|files/i.test(text)) return 'Please sign in to Syok AI, then try the upload again.';
  if (status === 413) return text || 'The router says the clip is too big for your plan.';
  if (status === 402) return 'Your plan does not include storage. Save the clip yourself and paste a link instead.';
  if (status === 429) return 'Too many requests. Wait a moment and try again.';
  if (status >= 500) return 'Syok storage is busy right now. Try again soon, or paste a link instead.';
  return text ? `The upload failed: ${text}` : 'The upload failed. You can still paste a link instead.';
}
