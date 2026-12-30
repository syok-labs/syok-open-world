// View Maker's three starts (photos or a video, one picture, words): a 3D place made on the person's OWN Modal account. Pure: no DOM, no
// storage, no network, no keys. This is the ONE place that knows the router's scan routes, what is sent, what each answer means, how the
// photos are zipped and sized, which frames of a video are used and what this browser remembers. The page part is site/editor/viewmaker-starts.js.
// One picture was run from this page twice on 28 Dec 2026 (29 and 32 seconds on the graphics card). Photos were run once,
// on 29 Dec 2026: 39 photos of a room, Quick, 116 seconds on the card, every photo placed, 924,626 splats. Full quality was never run.
import { GPU_USD_PER_SECOND } from './ltx.mjs';
import { BLUR_MIN, MIN_SHORT_SIDE } from './capturegate.mjs';
import { zipStore } from './zip.mjs';

export const SCAN_PATH = '/v1/effects/modal/scan';
export const SCAN_KIND = 'scan';
export const MIN_PHOTOS = 2, MAX_PHOTOS = 120;
export const FEW_PHOTOS = 20;                          // under this, holes are likely (advice, not a limit)
export const MAX_ZIP_BYTES = 90 * 1024 * 1024;         // the router takes 96 MB for the whole upload
export const QUALITIES = Object.freeze([Object.freeze({ id: 'quick', name: 'Quick' }), Object.freeze({ id: 'full', name: 'Full' })]);
export const PICTURE_SIDE = 2048;                      // one picture is scaled to at most this long side
export const PICTURE_WARNING = 'Only what the picture shows is made; a little behind each object is guessed. Looking around is fine; step more than about 30 cm and you will see gaps.';
export const SCAN_JOB_KEY = 'view-maker:scan-job';     // a paid run whose result is not kept here yet (the store adds its own prefix)
export const MADE_KEY = 'view-maker:made';             // the places kept in this browser
export const ASSET_PREFIX = 'vm-scan:';                // their files, in the browser's own database
export const POLL_FOR_MS = 90 * 60000;                 // the app stops a run after 45 minutes; waiting for a card comes on top
export const RUN_CAP_MINUTES = 45;
export const PHOTOS_RUN_SECONDS = 116;                 // the one measured run: 39 photos, Quick, 29 Dec 2026

// ---------- photos ----------
// photos: [{ name, width, height, blur? }] as measured on this device. Only an unreadable or impossible set stops; the rest is advice.
export function photoNotes(photos) {
  const list = Array.isArray(photos) ? photos : [], out = [], stop = (text) => out.push({ level: 'stop', text }), note = (text) => out.push({ level: 'note', text });
  const names = (a) => a.slice(0, 5).map((p) => String(p.name ?? 'one photo').slice(0, 60)).join(', ') + (a.length > 5 ? `, and ${a.length - 5} more` : '');
  if (list.length < MIN_PHOTOS) stop(`At least ${MIN_PHOTOS} photos are needed. For one picture, use One image.`);
  if (list.length > MAX_PHOTOS) stop(`At most ${MAX_PHOTOS} photos can go in one run. ${list.length} were chosen: choose fewer.`);
  const bad = list.filter((p) => !(p?.width > 0 && p?.height > 0));
  if (bad.length) stop(`${bad.length} of the files could not be read as a picture (${names(bad)}). Remove them and choose again.`);
  if (list.length >= MIN_PHOTOS && list.length < FEW_PHOTOS) note(`Only ${list.length} photos: holes are likely. ${FEW_PHOTOS} or more, each overlapping the next, is safer.`);
  const blurry = list.filter((p) => Number.isFinite(p?.blur) && p.blur < BLUR_MIN);
  if (blurry.length) note(`${blurry.length} of ${list.length} look blurry (${names(blurry)}). Sharper ones give a better place.`);
  const small = list.filter((p) => p?.width > 0 && Math.min(p.width, p.height) < MIN_SHORT_SIDE);
  if (small.length) note(`${small.length} are smaller than ${MIN_SHORT_SIDE} pixels on the short side (${names(small)}), so fine detail will be lost.`);
  return out;
}

// Which moments of a video are looked at: evenly spaced groups, a few moments in each; the sharpest of each group becomes a photo.
export const FRAMES_PER_SECOND = 3, FRAMES_PER_GROUP = 3;
export function videoFrameGroups(duration) {
  if (!(Number.isFinite(duration) && duration > 0)) return [];
  const count = Math.min(MAX_PHOTOS, Math.max(MIN_PHOTOS, Math.floor(duration * FRAMES_PER_SECOND))), span = duration / count;
  return Array.from({ length: count }, (_, g) => Array.from({ length: FRAMES_PER_GROUP }, (__, k) => (g + (k + 0.5) / FRAMES_PER_GROUP) * span));
}
// The index of the sharpest one (the first when none has a score).
export const sharpestIndex = (scores) => scores.reduce((best, s, i) => (Number.isFinite(s) && !(scores[best] >= s) ? i : best), 0);

// ---------- size fitting ----------
export const SIZE_STEPS = Object.freeze([[1600, 0.9], [1600, 0.8], [1280, 0.8], [1024, 0.75], [800, 0.7], [640, 0.6]].map(([side, quality]) => Object.freeze({ side, quality })));
// What one photo may weigh so that all of them fit the zip (200 bytes each are left for the zip's own records).
export const photoBudget = (count, max = MAX_ZIP_BYTES) => Math.floor(max / Math.max(1, count)) - 200;
// encode({ side, quality }) -> { size, ... }. The first step that fits the budget, or a plain refusal.
export async function fitPicture(encode, budget) {
  for (const step of SIZE_STEPS) {
    const made = await encode(step);
    if (made.size <= budget) return made;
  }
  throw new Error('One photo stays too big even when made small. Choose fewer photos.');
}
// JPEG bytes -> one zip with plain names (no folders, no names from the person's device).
export function zipPhotos(files, max = MAX_ZIP_BYTES) {
  if (files.length < MIN_PHOTOS || files.length > MAX_PHOTOS) throw new Error(`Choose ${MIN_PHOTOS} to ${MAX_PHOTOS} photos.`);
  const zip = zipStore(files.map((data, i) => ({ name: `photo-${String(i + 1).padStart(3, '0')}.jpg`, data })));
  if (zip.length > max) throw new Error('The photos together are too big to send. Choose fewer photos.');
  return zip;
}

// ---------- the upload ----------
// The page's bridge sets a JSON content type unless one is given, so the form's own type (with its boundary) is handed over with it, and the
// router needs the length, which a Blob has.
export function scanForm({ mode, quality = 'quick', photos, picture } = {}, boundary = `syok-scan-${Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')}`) {
  if (mode !== 'photos' && mode !== 'picture') throw new Error('Choose photos or one picture.');
  if (!QUALITIES.some((q) => q.id === quality)) throw new Error('Choose Quick or Full.');
  const file = mode === 'photos' ? photos : picture;
  if (!file?.size) throw new Error(mode === 'photos' ? 'Choose the photos first.' : 'Choose a picture first.');
  if (mode === 'photos' && file.size > MAX_ZIP_BYTES) throw new Error('The photos together are too big to send. Choose fewer photos.');
  const field = (name, value) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
  const [name, fileName, fileType] = mode === 'photos' ? ['photos', 'photos.zip', 'application/zip'] : ['picture', 'picture.jpg', 'image/jpeg'];
  const parts = [field('mode', mode), field('quality', quality), `--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${fileName}"\r\nContent-Type: ${fileType}\r\n\r\n`, file, '\r\n', `--${boundary}--\r\n`];
  const type = `multipart/form-data; boundary=${boundary}`;
  return { type, body: new Blob(parts, { type }) };
}

export function scanEstimate({ mode, quality = 'quick', count = 1, bytes = 0 } = {}) {
  const q = QUALITIES.find((x) => x.id === quality)?.name ?? QUALITIES[0].name;
  const what = mode === 'photos' ? `One 3D place from ${count} photos (${(bytes / 1048576).toFixed(1)} MB), ${q} quality` : 'One 3D place from one picture';
  const cost = (seconds) => ((seconds + 60) * GPU_USD_PER_SECOND.L40S).toFixed(2);   // the card stays on for a minute afterwards
  const time = mode === 'photos' ? (quality === 'full' ? 'Full quality has not been timed yet and takes longer than Quick, so no total can be given' : `One run on 29 Dec 2026 (39 photos, Quick) took ${PHOTOS_RUN_SECONDS} seconds, which is about US$${cost(PHOTOS_RUN_SECONDS)} with the minute the card stays on afterwards, plus the time to start it. More photos can take longer`) : `Two runs on 28 Dec 2026 took about 30 seconds each, which is about US$${cost(30)} with the minute the card stays on afterwards, plus the time to start it`;
  return `${what}. ${time}. Modal's L40S graphics card costs US$${GPU_USD_PER_SECOND.L40S} a second (modal.com/pricing, read 23 Dec 2026), and a run is stopped after ${RUN_CAP_MINUTES} minutes. Modal bills your own account, and its monthly free credit may cover it. This is an estimate, not a price.`;
}

// ---------- the answers ----------
const JOB = /^[0-9a-f]{16}$/;
export const isScanJob = (job) => typeof job === 'string' && JOB.test(job);
const jobCode = (job) => { if (!isScanJob(job)) throw new Error('bad job code'); return job; };
const count = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
// The app's scan.json as it comes with the status: what it used, placed and made. Anything missing is left out.
export function scanSummary(answer) {
  const s = answer?.scan ?? answer?.summary ?? {};
  const used = count(s.photos_used), placed = count(s.photos_placed), splats = count(s.splats ?? s.splat_count);
  const out = [];
  if (used !== null && placed !== null && used > 1) out.push(`${placed} of ${used} photos placed`);
  if (splats !== null) out.push(`${splats.toLocaleString('en-US')} splats`);
  return out.join(', ');
}

export const SCAN = Object.freeze({
  keyCall: () => ({ path: '/v1/effects/keys', init: { method: 'GET' } }),
  connected: (answer) => Array.isArray(answer?.services) && answer.services.some((s) => s?.provider === 'modalh3' && s.connected === true),
  notConnected: 'Your Modal app is not connected: connect it in the main Syok app under Providers (the same Modal app MiniMax H3 uses).',
  send(request) {
    const form = scanForm(request);
    return { path: SCAN_PATH, init: { method: 'POST', body: form.body, headers: { 'Content-Type': form.type } } };
  },
  started(answer) {
    if (!isScanJob(answer?.job)) throw new Error('Your Modal app did not return a job. It may have started.');
    return { job: answer.job };
  },
  poll: (job) => ({ path: `${SCAN_PATH}/status/${jobCode(job)}`, init: { method: 'GET' } }),
  // The film job's shape: the paid run is its "swap" stage (queued, generating, then done or error).
  status(answer) {
    const stage = answer?.kind === SCAN_KIND ? answer.swap : null;
    const step = String(stage?.step ?? answer?.step ?? '').slice(0, 120);
    if (stage?.state === 'queued') return { state: 'queued', error: null, step };
    if (stage?.state === 'generating') return { state: 'running', error: null, step };
    if (stage?.state === 'done') return { state: 'done', error: null, step, summary: scanSummary(answer), upright: answer.scan?.up === 'from the cameras' };
    if (stage?.state === 'error') return { state: 'failed', error: String(stage.message || 'It could not finish this one.'), step };
    throw new Error(answer?.error ? String(answer.error) : 'The router sent an answer this page does not know.');
  },
  save: (job) => ({ path: `${SCAN_PATH}/save/${jobCode(job)}`, init: { method: 'POST', body: '{}' } }),
  saved(answer) {
    const url = answer?.file?.url;
    if (typeof url !== 'string' || !/^https:\/\/[^\s]+$/.test(url)) throw new Error('Your storage did not give a link to the saved place.');
    return url;
  },
  // What a failed send means: the line to show, and whether a paid run may have started all the same.
  refusal(error) {
    const status = error?.status, said = String(error?.message || 'The send failed.');
    if (status === 409 && error.data?.weights === 'downloading') return { message: `${error.data.message || 'The model files are still downloading to your Modal account.'} No run was started and no graphics card is charged. Press Make the 3D place again later.`, unsure: false };
    if (status === 413) return { message: 'That upload is too big for your router, so nothing was started. Use fewer or smaller photos.', unsure: false };
    const warned = /may (still )?have started/.test(said);   // the router's own line when Modal did not confirm a start
    const unsure = !(status >= 400 && status < 500) || warned;
    if (!unsure) return { message: `${said} Nothing was started.`, unsure };
    return { message: warned ? said : `${said} It may have started, so look in your Modal dashboard before you send again.`, unsure };
  },
});

// .spz is gzip, .ply starts with "ply": told from the bytes, so a wrong name cannot mislead.
export function scanFormat(bytes) {
  if (bytes?.[0] === 0x1f && bytes[1] === 0x8b) return 'spz';
  if (bytes?.[0] === 0x70 && bytes[1] === 0x6c && bytes[2] === 0x79) return 'ply';
  return null;
}

// ---------- what this browser remembers ----------
export function readScanJob(text) {
  try {
    const j = JSON.parse(text);
    if (!isScanJob(j.job) || !['photos', 'picture'].includes(j.mode) || !Number.isFinite(j.startedAt)) return null;
    return { job: j.job, mode: j.mode, name: String(j.name || '3D place').slice(0, 80), startedAt: j.startedAt };
  } catch { return null; }
}
export const LENS_MIN = 15, LENS_MAX = 90;            // degrees, the view of a place made from one picture
export function readMade(text) {
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list.filter((m) => m && isScanJob(m.job) && typeof m.name === 'string' && ['spz', 'ply'].includes(m.format) && ['photos', 'picture'].includes(m.mode))
      .map((m) => ({ job: m.job, name: m.name.slice(0, 80), format: m.format, mode: m.mode, note: String(m.note || '').slice(0, 200), upright: m.upright === true, ...(m.fov >= LENS_MIN && m.fov <= LENS_MAX ? { fov: m.fov } : {}) })) : [];
  } catch { return []; }
}
export const addMade = (list, entry) => [entry, ...list.filter((m) => m.job !== entry.job)];

// ---------- where to stand in a place made from one picture ----------
// The picture was taken from the middle of the file's own space. When every point is on one side of it, seen from there the place looks as
// the picture did: { position, target }. Otherwise null (the middle is not where the picture was taken).
export function pictureView(centres, share = 0.95) {
  const n = (centres?.length ?? 0) / 3;
  if (!(n >= 1)) return null;
  const axis = (k) => Float64Array.from({ length: n }, (_, i) => centres[i * 3 + k]).sort()[Math.floor((n - 1) / 2)];
  const target = [axis(0), axis(1), axis(2)], len = Math.hypot(...target);
  if (!(len > 0)) return null;
  let inside = 0;
  for (let i = 0; i < n; i++) {
    const p = [centres[i * 3], centres[i * 3 + 1], centres[i * 3 + 2]];
    if ((p[0] * target[0] + p[1] * target[1] + p[2] * target[2]) > Math.cos((70 * Math.PI) / 180) * len * Math.hypot(...p)) inside++;
  }
  return inside / n >= share ? { position: [0, 0, 0], target } : null;
}

// The lens of that picture: a place made from one picture fills exactly the picture seen from 0,0,0 straight ahead (-z). -> { fov: degrees from
// top to bottom of the view, target } or null when the points do not look like that.
export function pictureLens(centres, aspect = 16 / 9) {
  const n = Math.floor((centres?.length ?? 0) / 3);
  if (n < 100) return null;
  const x = new Float64Array(n), y = new Float64Array(n), z = new Float64Array(n);
  let front = 0;
  for (let i = 0; i < n; i++) { const d = -centres[i * 3 + 2]; if (!(d > 0)) continue; x[front] = centres[i * 3] / d; y[front] = centres[i * 3 + 1] / d; z[front++] = d; }
  if (front < n * 0.99) return null;
  const at = (a, p) => a[Math.floor(p * (front - 1))], sorted = [x, y, z].map((a) => a.subarray(0, front).sort());
  const [left, right, low, high] = [-at(sorted[0], 0.002), at(sorted[0], 0.998), -at(sorted[1], 0.002), at(sorted[1], 0.998)];
  if (!(Math.min(left, right, low, high) > 0) || Math.max(left, right) > 1.2 * Math.min(left, right) || Math.max(low, high) > 1.2 * Math.min(low, high)) return null;
  // A wide picture fills the whole view (its top and bottom run a little over). A square or tall one is shown whole, with the sides empty.
  const tall = Math.min(low, high), wide = Math.min(left, right), fov = (2 * Math.atan((wide < tall * 1.2 ? tall : Math.min(tall, wide / aspect)) * 0.99) * 180) / Math.PI;
  return fov >= LENS_MIN && fov <= LENS_MAX ? { fov: Math.round(fov * 100) / 100, target: [0, 0, -at(sorted[2], 0.5)] } : null;
}
