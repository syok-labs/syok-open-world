// Edit export: the cut list and kept takes of a shoot (see shoot.mjs) as a CMX3600 EDL and an OpenTimelineIO (.otio) JSON timeline.
// Pure functions, no network, no DOM, no dependencies. The .otio JSON follows the public OTIO schema (Timeline.1, Stack.1, Track.1, Clip.2,
// ExternalReference.1, TimeRange.1, RationalTime.1) as written by OpenTimelineIO 0.18.
// Model: the whole rendered clip is ONE media file (default "Whitebox clip.mp4"). Every kept cut is a clip whose SOURCE range is that cut's
// frames inside the file (start = cut.start*fps) and whose RECORD range is packed one after another on a single video track, starting at
// 01:00:00:00 (the usual timeline start). Cuts marked not kept are left out and the later ones move up, so the record side has no gaps.
// Takes: optional [{ cut: index into shoot.cuts, name?: string, kept?: boolean (default true) }]. Frame rate: the shoot's integer fps, non-drop.
export const MAX_EDIT_NAME = 80;
export const START_HOURS = 1;

const isInt = (v) => Number.isInteger(v);
const frameOf = (shoot, seconds) => Math.round(seconds * shoot.fps);

function check(shoot, takes, media, title) {
  if (!shoot || typeof shoot !== 'object' || !Array.isArray(shoot.cuts) || !Array.isArray(shoot.cameras)) throw new Error('shoot must come from createShoot');
  if (!isInt(shoot.fps) || shoot.fps < 1 || shoot.fps > 120) throw new Error('fps must be an integer 1..120 (non-drop timecode)');
  if (!shoot.cuts.length) throw new Error('shoot has no cuts');
  for (const [i, c] of shoot.cuts.entries()) {
    if (!shoot.cameras.some((x) => x.id === c.camera)) throw new Error(`cut ${i}: unknown camera "${c.camera}"`);
    const a = c.start * shoot.fps, b = c.end * shoot.fps;
    if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a - Math.round(a)) > 1e-6 || Math.abs(b - Math.round(b)) > 1e-6 || !(b > a)) throw new Error(`cut ${i}: start and end must sit on whole frames, end after start`);
  }
  if (!Array.isArray(takes)) throw new Error('takes must be a list');
  const seen = new Set();
  for (const t of takes) {
    if (!t || !isInt(t.cut) || t.cut < 0 || t.cut >= shoot.cuts.length) throw new Error('take.cut must be the index of a cut');
    if (seen.has(t.cut)) throw new Error(`cut ${t.cut} has two takes`);
    seen.add(t.cut);
    if (t.name !== undefined && (typeof t.name !== 'string' || !t.name.trim() || t.name.length > MAX_EDIT_NAME)) throw new Error(`take name must be a text of 1..${MAX_EDIT_NAME} characters`);
    if (t.kept !== undefined && typeof t.kept !== 'boolean') throw new Error('take.kept must be true or false');
  }
  for (const [k, v] of [['media', media], ['title', title]]) if (typeof v !== 'string' || !v.trim() || v.length > MAX_EDIT_NAME || /[\r\n]/.test(v)) throw new Error(`${k} must be one line of 1..${MAX_EDIT_NAME} characters`);
}

// The kept clips with source and record ranges in frames. Throws when nothing is kept.
export function editClips(shoot, { takes = [], media = 'Whitebox clip.mp4', title = 'Syok Open World cut' } = {}) {
  check(shoot, takes, media, title);
  const by = new Map(takes.map((t) => [t.cut, t]));
  const startFrame = START_HOURS * 3600 * shoot.fps;
  let rec = startFrame;
  const out = [];
  shoot.cuts.forEach((c, i) => {
    const t = by.get(i);
    if (t && t.kept === false) return;
    const srcIn = frameOf(shoot, c.start), srcOut = frameOf(shoot, c.end), dur = srcOut - srcIn;
    out.push({ index: out.length + 1, cut: i, camera: c.camera, name: (t && t.name) || c.camera, srcIn, srcOut, recIn: rec, recOut: rec + dur, frames: dur });
    rec += dur;
  });
  if (!out.length) throw new Error('every take is marked not kept: nothing to export');
  return out;
}

export function timecode(frame, fps) {
  if (!isInt(frame) || frame < 0) throw new Error('frame must be a whole number, 0 or more');
  const f = frame % fps, s = Math.floor(frame / fps), p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}:${p(f)}`;
}

export function toEDL(shoot, opts = {}) {
  const clips = editClips(shoot, opts);
  const title = opts.title || 'Syok Open World cut', media = opts.media || 'Whitebox clip.mp4';
  const lines = [`TITLE: ${title}`, 'FCM: NON-DROP FRAME', ''];
  for (const c of clips) {
    const tc = [c.srcIn, c.srcOut, c.recIn, c.recOut].map((f) => timecode(f, shoot.fps)).join(' ');
    lines.push(`${String(c.index).padStart(3, '0')}  AX       V     C        ${tc}`, `* FROM CLIP NAME: ${c.name}`, `* SOURCE FILE: ${media}`, `* CAMERA: ${c.camera}`, '');
  }
  return lines.join('\n');
}

const rt = (value, rate) => ({ OTIO_SCHEMA: 'RationalTime.1', rate, value });
const tr = (start, dur, rate) => ({ OTIO_SCHEMA: 'TimeRange.1', duration: rt(dur, rate), start_time: rt(start, rate) });

// Returns the .otio document as a plain object; use toOTIOString for the file text.
export function toOTIO(shoot, opts = {}) {
  const clips = editClips(shoot, opts);
  const title = opts.title || 'Syok Open World cut', media = opts.media || 'Whitebox clip.mp4';
  const r = shoot.fps;
  const children = clips.map((c) => ({
    OTIO_SCHEMA: 'Clip.2', metadata: { syok: { camera: c.camera, cut: c.cut, record_start_frame: c.recIn } }, name: c.name,
    source_range: tr(c.srcIn, c.frames, r), effects: [], markers: [], enabled: true, color: null,
    media_references: { DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', metadata: {}, name: media, available_range: tr(0, shoot.frames, r), available_image_bounds: null, target_url: media } },
    active_media_reference_key: 'DEFAULT_MEDIA'
  }));
  return {
    OTIO_SCHEMA: 'Timeline.1', metadata: {}, name: title, global_start_time: rt(START_HOURS * 3600 * r, r),
    tracks: { OTIO_SCHEMA: 'Stack.1', metadata: {}, name: 'tracks', source_range: null, effects: [], markers: [], enabled: true, color: null,
      children: [{ OTIO_SCHEMA: 'Track.1', metadata: {}, name: 'V1', source_range: null, effects: [], markers: [], enabled: true, color: null, children, kind: 'Video' }] }
  };
}
export const toOTIOString = (shoot, opts) => JSON.stringify(toOTIO(shoot, opts), null, 4) + '\n';

// Final Cut Pro XML (FCPXML 1.10, also read by DaVinci Resolve and Premiere's importer): same cut list as the EDL and OTIO, as asset-clips on one spine.
// Times are exact fractions "N/<fps>s". The sequence starts at 01:00:00:00 (tcStart), non-drop. The media link is the bare file name, so the editor asks you
// to locate "Whitebox clip.mp4" on first open; no path or address is written. width/height default to 1920x1080 (set opts.width / opts.height to match the render).
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function toFCPXML(shoot, opts = {}) {
  const clips = editClips(shoot, opts);
  const title = opts.title || 'Syok Open World cut', media = opts.media || 'Whitebox clip.mp4';
  const width = opts.width ?? 1920, height = opts.height ?? 1080;
  for (const [k, v] of [['width', width], ['height', height]]) if (!isInt(v) || v < 16 || v > 8192) throw new Error(`${k} must be a whole number 16..8192`);
  const r = shoot.fps, t = (f) => `${f}/${r}s`, startFrame = START_HOURS * 3600 * r;
  const total = clips[clips.length - 1].recOut - startFrame;
  const L = [
    '<?xml version="1.0" encoding="UTF-8"?>', '<!DOCTYPE fcpxml>', '<fcpxml version="1.10">', '  <resources>',
    `    <format id="r1" frameDuration="${t(1)}" width="${width}" height="${height}"/>`,
    `    <asset id="r2" name="${xml(media)}" start="0s" duration="${t(shoot.frames)}" hasVideo="1" format="r1">`,
    `      <media-rep kind="original-media" src="${xml(encodeURIComponent(media))}"/>`, '    </asset>', '  </resources>',
    '  <library>', `    <event name="${xml(title)}">`, `      <project name="${xml(title)}">`,
    `        <sequence format="r1" duration="${t(total)}" tcStart="${t(startFrame)}" tcFormat="NDF">`, '          <spine>'
  ];
  for (const c of clips) L.push(`            <asset-clip ref="r2" name="${xml(c.name)}" offset="${t(c.recIn)}" start="${t(c.srcIn)}" duration="${t(c.frames)}" format="r1" tcFormat="NDF"/>`);
  L.push('          </spine>', '        </sequence>', '      </project>', '    </event>', '  </library>', '</fcpxml>', '');
  return L.join('\n');
}

// ---------- download files (the browser layer only wraps these in a Blob) ----------
// File names use letters, digits, space, dot, hyphen and underscore only.
export const EDIT_FORMATS = Object.freeze([
  Object.freeze({ id: 'edl', label: 'EDL', ext: 'edl', mime: 'text/plain' }),
  Object.freeze({ id: 'otio', label: 'OTIO', ext: 'otio', mime: 'application/json' }),
  Object.freeze({ id: 'fcpxml', label: 'Final Cut XML', ext: 'fcpxml', mime: 'application/xml' })
]);
export function editFileName(title, ext) {
  if (!EDIT_FORMATS.some((f) => f.ext === ext)) throw new Error('unknown edit file type');
  const base = String(title ?? '').replace(/[^A-Za-z0-9 ._-]/g, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, MAX_EDIT_NAME).trim();
  return `${base || 'Syok Open World cut'}.${ext}`;
}
// Takes list for editClips: every cut of a camera in droppedCameras is marked not kept.
export function keptTakes(shoot, droppedCameras = []) {
  if (!shoot || !Array.isArray(shoot.cuts)) throw new Error('shoot must come from createShoot');
  const gone = new Set(droppedCameras);
  return shoot.cuts.map((c, i) => ({ cut: i, kept: !gone.has(c.camera) }));
}
export function keptCutCount(shoot, droppedCameras = []) { return keptTakes(shoot, droppedCameras).filter((t) => t.kept).length; }
export function buildEditFile(shoot, formatId, { droppedCameras = [], title = 'Syok Open World cut' } = {}) {
  const f = EDIT_FORMATS.find((x) => x.id === formatId);
  if (!f) throw new Error('unknown edit format');
  const opts = { takes: keptTakes(shoot, droppedCameras), title };
  const text = formatId === 'edl' ? toEDL(shoot, opts) : formatId === 'otio' ? toOTIOString(shoot, opts) : toFCPXML(shoot, opts);
  return { filename: editFileName(title, f.ext), mime: f.mime, text };
}
