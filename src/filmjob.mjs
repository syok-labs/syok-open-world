// A paid video that is being made, or is finished and not yet kept: the small record this browser holds, so closing the page does not lose it, and
// the Library record the finished video gets. Pure: no DOM, no network, no keys (a job code names a job; it holds no key and no address of yours).
export const JOB_KEY = 'syok-open-world:film-job';
const clean = (v, max) => String(v ?? '').slice(0, max);
const isJob = (v) => typeof v === 'string' && /^[A-Za-z0-9._-]{4,2000}$/.test(v);

export function jobText(j) { return j ? JSON.stringify(j) : ''; }
// -> the record, or null for anything damaged, unknown or from an engine that is not there any more.
export function readJob(text, engineIds) {
  try {
    const j = JSON.parse(text);
    if (!isJob(j.job) || !engineIds.includes(j.engine) || !Number.isFinite(j.startedAt)) return null;
    return { engine: j.engine, job: j.job, shotId: clean(j.shotId, 60), take: Number.isInteger(j.take) && j.take > 0 ? j.take : 1, title: clean(j.title, 100) || 'Shot', prompt: clean(j.prompt, 2000), resolution: clean(j.resolution, 10), aspect: clean(j.aspect, 10), duration: Number(j.duration) > 0 ? Number(j.duration) : 0, startedAt: j.startedAt };
  } catch { return null; }
}
export function finishedRecord(j, engineLabel) {
  return { type: 'take', title: `${j.title}: finished video`.slice(0, 120), name: 'Finished video.mp4', note: `${engineLabel}, ${j.resolution}. ${j.prompt}`.slice(0, 2000), tags: ['engine', j.engine] };
}
