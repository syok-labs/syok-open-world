// A paid video that is being made, or is finished and not yet kept: the small record this browser holds, so closing the page does not lose it, and
// the Library record the finished video gets. Pure: no DOM, no network, no keys (a job code names a job; it holds no key).
// A depth-guided send is written down BEFORE it is posted (job '', with its request id and what was sent), so an answer that never arrives can be
// asked for again with the same id. That part holds the one-hour link to the lent file and the ten-minute confirm token, until the job code is known.
export const JOB_KEY = 'syok-open-world:film-job';
const clean = (v, max) => String(v ?? '').slice(0, max);
const isJob = (v) => typeof v === 'string' && /^[A-Za-z0-9._-]{4,2000}$/.test(v);
const SENT = ['engine', 'resolution', 'prompt', 'seconds', 'width', 'height', 'videoUrl', 'imageUrl', 'confirmToken'];
const pending = (j) => j.job === '' && typeof j.requestId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(j.requestId)
  && typeof j.send?.videoUrl === 'string' && typeof j.send?.confirmToken === 'string' && JSON.stringify(j.send).length <= 8000;

export function jobText(j) { return j ? JSON.stringify(j) : ''; }
// -> the record, or null for anything damaged, unknown or from an engine that is not there any more.
export function readJob(text, engineIds) {
  try {
    const j = JSON.parse(text);
    const waiting = pending(j);
    if (!(isJob(j.job) || waiting) || !engineIds.includes(j.engine) || !Number.isFinite(j.startedAt)) return null;
    const send = waiting ? { requestId: j.requestId, send: Object.fromEntries(SENT.filter((k) => j.send[k] !== undefined).map((k) => [k, j.send[k]])) } : {};
    return { ...send, engine: j.engine, job: j.job, shotId: clean(j.shotId, 60), take: Number.isInteger(j.take) && j.take > 0 ? j.take : 1, title: clean(j.title, 100) || 'Shot', prompt: clean(j.prompt, 2000), resolution: clean(j.resolution, 10), aspect: clean(j.aspect, 10), duration: Number(j.duration) > 0 ? Number(j.duration) : 0, startedAt: j.startedAt, ...(j.recipe === 'compare' ? { recipe: 'compare' } : {}) };
  } catch { return null; }
}
// More than one job can be waiting at once (each is its own paid video). One is stored as it always was, several as a list.
export const MAX_JOBS = 5;
export function readJobs(text, engineIds) {
  try { const v = JSON.parse(text); return (Array.isArray(v) ? v : [v]).map((x) => readJob(JSON.stringify(x), engineIds)).filter(Boolean).slice(-MAX_JOBS); }
  catch { return []; }
}
export const jobsText = (list) => (list.length ? JSON.stringify(list.length === 1 ? list[0] : list) : '');
export const sameJob = (a, b) => !!(a && b && ((b.job && a.job === b.job) || (b.requestId && a.requestId === b.requestId)));
// The list with `record` in the place of `was` (the same job under an older code, or before it had one), or added at the end.
export function putJob(list, record, was = record) {
  const at = list.findIndex((j) => sameJob(j, was));
  return at < 0 ? [...list, record] : list.map((j, i) => (i === at ? record : j));
}
export const dropJob = (list, was) => list.filter((j) => !sameJob(j, was));
// Why a new send for this shot must wait: '' when it may go. A shot with a video still waiting is not paid for twice.
export function sendRefusal(list, shotId) {
  const same = list.find((j) => j.shotId === shotId);
  if (same) return `A video for "${same.title}" is still waiting (see the line above the shot list). Bring it in, or press Forget this video, before you send this shot again.`;
  return list.length >= MAX_JOBS ? `${MAX_JOBS} videos are still waiting (see above the shot list). Bring one in, or forget one, before you send another.` : '';
}

export function finishedRecord(j, engineLabel) {
  return { type: 'take', title: `${j.title}: finished video`.slice(0, 120), name: 'Finished video.mp4', note: `${engineLabel}, ${j.resolution}. ${j.prompt}`.slice(0, 2000), tags: ['engine', j.engine] };
}
