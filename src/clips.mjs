// Clips: the rules for keeping real media files (video, picture, sound) beside the Library's records. Pure: no DOM, no storage, no network.
// The bytes live in the browser's own database (site/editor/clipstore.js); a Library record points at its file with `clip: <id>`.

export const CLIP_KINDS = Object.freeze(['video', 'image', 'audio']);
export const MAX_CLIP_BYTES = 1024 * 1024 * 1024;   // our own cap for one file: a browser database can hold more, but reading it back would not be pleasant
export const MAX_CLIP_NAME = 120;
export const ACCEPT = 'video/mp4,video/webm,video/quicktime,image/png,image/jpeg,image/webp,audio/mpeg,audio/wav,audio/mp4,audio/ogg,audio/flac,.mp4,.webm,.mov,.png,.jpg,.jpeg,.webp,.mp3,.wav,.m4a,.ogg,.flac';

const TYPES = Object.freeze({
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
  'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/flac': 'flac',
});
const ALIASES = Object.freeze({ 'audio/mp3': 'audio/mpeg', 'audio/x-wav': 'audio/wav', 'audio/wave': 'audio/wav', 'audio/vnd.wave': 'audio/wav', 'audio/x-m4a': 'audio/mp4', 'audio/aac': 'audio/mp4', 'audio/x-flac': 'audio/flac', 'image/jpg': 'image/jpeg' });
const BY_END = Object.freeze({ mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', flac: 'audio/flac' });

const ID_RE = /^clip-[a-z0-9]{8,40}$/;
export const isClipId = (v) => typeof v === 'string' && ID_RE.test(v);
export const clipId = (uuid) => `clip-${String(uuid).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 32)}`;

const endOf = (name) => /\.([a-z0-9]{2,5})$/i.exec(String(name ?? ''))?.[1].toLowerCase() ?? '';

// The media type of a file from what the browser says, else from the end of its name; '' when it is not a kind we keep.
export function mediaType({ type = '', name = '' } = {}) {
  const t = String(type).toLowerCase().split(';')[0].trim(), known = ALIASES[t] ?? t;
  if (TYPES[known]) return known;
  return t === '' || t === 'application/octet-stream' ? BY_END[endOf(name)] ?? '' : '';
}
export const kindOf = (type) => (TYPES[type] ? type.split('/')[0] : '');

// Error text for a file, or null when it can be kept.
export function checkClipFile({ type = '', name = '', size } = {}) {
  if (!mediaType({ type, name })) return 'This kind of file cannot be kept. Choose a video (MP4, WebM, MOV), a picture (PNG, JPG, WebP) or a sound (MP3, WAV, M4A, OGG, FLAC).';
  if (!Number.isFinite(size) || size <= 0) return 'This file is empty.';
  if (size > MAX_CLIP_BYTES) return `This file is too big to keep (${sizeText(size)}, the limit is ${sizeText(MAX_CLIP_BYTES)}).`;
  return null;
}

export function sizeText(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1000) return `${bytes} bytes`;
  if (bytes < 1e6) return `${Math.round(bytes / 1000)} KB`;
  if (bytes < 1e9) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${(bytes / 1e9).toFixed(1)} GB`;
}
export function lengthText(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const tenths = Math.round(seconds * 10), m = Math.floor(tenths / 600), s = (tenths % 600) / 10;
  return m ? `${m}:${String(Math.floor(s)).padStart(2, '0')}` : `${s.toFixed(1)} s`;
}

// A title from a file name: no ending, no odd spacing. A file name to save under: the title plus the ending of its type.
export const titleFrom = (name) => String(name ?? '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/\s+/g, ' ').trim().slice(0, MAX_CLIP_NAME) || 'Untitled';
export const fileNameFor = (title, type) => `${String(title ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Clip'}${TYPES[type] ? `.${TYPES[type]}` : ''}`;

// The small record kept next to the bytes. Numbers that are not known are left out, never guessed.
export function clipMeta({ id, type = '', name = '', size, duration, width, height, createdAt }) {
  if (!isClipId(id)) throw new Error('A clip needs an id like clip-1a2b3c4d.');
  const problem = checkClipFile({ type, name, size }); if (problem) throw new Error(problem);
  const media = mediaType({ type, name });
  const out = { id, kind: kindOf(media), type: media, name: String(name || 'Clip').slice(0, MAX_CLIP_NAME), size, createdAt };
  if (Number.isFinite(duration) && duration > 0 && out.kind !== 'image') out.duration = duration;
  if (Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0 && out.kind !== 'audio') { out.width = width; out.height = height; }
  return out;
}

// The Library kind a file starts as: a sound is a sound, anything else the person brings in is a reference until they say otherwise.
export const libraryTypeFor = (kind) => (kind === 'audio' ? 'sound' : 'reference');

// What a failed write means, in plain words.
export function storeErrorText(e) {
  if (e?.name === 'QuotaExceededError') return 'This browser has no room left for the file. Delete some clips from the Library, or free some space on this computer, then try again.';
  return `The file could not be kept in this browser (${e?.message || 'its storage is blocked'}).`;
}
