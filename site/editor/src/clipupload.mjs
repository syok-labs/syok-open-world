// Direct upload of the finished whitebox clip to the owner's own storage (Phase 4 follow-up to Film "Send to engine"). Pure: no DOM, no network, no keys.
// site/editor/film-panel.js sends the request this file builds through the page's own bridge (window.SyokOpenWorldBridge.api) and nothing else.
// The router call is the one the web app already uses (hosehmanagement/syok-ai-web app/store.js, read-only): PUT /v1/store/files?name=<name>
// with the file as the body and a Content-Type header, answer { file: { url, ... } }. Limits are the router's (src/mediastore.ts): 90 MB on paid plans,
// 25 MB on the free plan (the router tells us in plain words when the free limit is hit, and that message is shown as it is).
import { checkClipLink, isOssLink } from './filmsend.mjs';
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

// ---------- Alibaba staging (the route the Film panel's Upload clip uses) ----------
// Alibaba's servers cannot download from the owner's own storage address, so for the Alibaba engine the recorded clip is sent as raw video bytes to
// POST /v1/qwen/stage on the owner's own router, which puts it in Alibaba's free temporary storage (kept 48 hours, under the owner's own Alibaba key)
// and answers { url, expiresHours: 48 } where url starts with the oss scheme. Alibaba reads that link itself; the router adds the header it needs.
export const STAGE_PATH = '/v1/qwen/stage';
export const MAX_STAGE_BYTES = 20 * 1024 * 1024;   // the router's limit for staged clips
export const STAGE_HOURS = 48;
export const STAGE_TYPES = Object.freeze(['video/mp4', 'video/webm']);

// clip: { type, bytes, head? }. Returns '' when fine, else one plain sentence.
export function checkStage(clip, engine = 'vace') {
  if (!clip || typeof clip !== 'object') return 'There is no recorded clip yet. Record one first, or paste a link instead.';
  if (engine === 'wan30') { if (clip.type !== 'video/mp4') return 'wan3.0-video takes the recording as an MP4 file (the staging step only accepts MP4 or WebM, and the engine needs an .mp4 or .mov link). This recording is not an MP4, so paste a link to an MP4 or MOV instead.'; }
  else if (engine === 'videoedit') { if (!['video/mp4', 'video/quicktime'].includes(clip.type)) return 'wan2.7-videoedit takes an MP4 or MOV clip. This recording is not one of those, so paste a link to an MP4 or MOV instead.'; }
  else if (!STAGE_TYPES.includes(clip.type)) return 'The clip must be an MP4 or WebM video.';
  if (!Number.isFinite(clip.bytes) || clip.bytes <= 0) return 'The clip is empty.';
  if (clip.bytes > MAX_STAGE_BYTES) return `The clip is ${(clip.bytes / 1048576).toFixed(1)} MB; Alibaba's temporary storage takes at most ${MAX_STAGE_BYTES / 1048576} MB. Record a shorter or smaller clip.`;
  if (clip.head !== undefined && clip.type === 'video/mp4') {
    const h = clip.head;
    if (!(h instanceof Uint8Array) || h.length < 8 || String.fromCharCode(h[4], h[5], h[6], h[7]) !== 'ftyp') return 'That clip does not look like an MP4 file.';
  }
  return '';
}
// -> { path, init } for bridge.api(path, init): the file itself is the body; the Content-Type header replaces the bridge's JSON default.
// engine 'videoedit' or 'wan30' adds ?engine=videoedit or ?engine=wan30 (the router stages it for that model); the default 'vace' call is unchanged.
export function buildStageCall({ blob, engine = 'vace' } = {}) {
  if (engine !== 'vace' && engine !== 'videoedit' && engine !== 'wan30') throw new Error(`unknown send engine "${engine}"`);
  const bytes = blob && Number.isFinite(blob.size) ? blob.size : NaN;
  const bad = checkStage({ type: blob && blob.type, bytes }, engine);
  if (bad) throw new Error(bad);
  return { path: engine === 'videoedit' || engine === 'wan30' ? `${STAGE_PATH}?engine=${engine}` : STAGE_PATH, init: { method: 'POST', body: blob, headers: { 'Content-Type': blob.type } } };
}
// Reads the answer (a url that starts with the oss scheme, and expiresHours) -> { url, expiresHours }. Throws a plain sentence when there is no usable link.
export function parseStage(answer) {
  const url = answer && typeof answer.url === 'string' ? answer.url.trim() : '';
  if (!isOssLink(url) || checkClipLink(url) !== '') throw new Error('Alibaba storage did not return a usable oss:// link. Try again, or paste a public link yourself.');
  const h = Number(answer.expiresHours);
  return { url, expiresHours: Number.isFinite(h) && h > 0 && h <= 24 * 30 ? h : STAGE_HOURS };
}
export function stageErrorMessage(err) {
  const status = err && Number(err.status), text = err && err.message ? String(err.message) : '';
  if (status === 401) return 'Please sign in to Syok AI, then try again.';
  if (status === 413) return text || `The clip is too big for Alibaba's temporary storage (the most is ${MAX_STAGE_BYTES / 1048576} MB).`;
  if (status === 429) return 'Too many requests. Wait a moment and try again.';
  if (status >= 500) return `Alibaba storage is busy right now. Try again soon, or paste a public link instead.${text ? ` (${text})` : ''}`;
  return text ? `Saving the clip to Alibaba storage failed: ${text}` : 'Saving the clip to Alibaba storage failed. You can still paste a public link instead.';
}
