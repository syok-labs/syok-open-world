// The ONE place that knows the router's Alibaba repaint contract. Pure: no DOM, no network, no keys. It only builds the path and body of a
// call and reads the answer; the page's own bridge (site/bridge.js) sends it and adds the sign-in header.
// STATUS OF THE CONTRACT: DRAFT. POST /v1/qwen/repaint is being built in the router in parallel and may change. If it does, change ONLY this file
// (and its test). The poll route GET /v1/qwen/video/:id already exists in the router and answers { state: 'working'|'done'|'failed', videoUrl, error };
// Alibaba's own shape { output: { task_status, video_url, message } } is accepted too, so either spelling of the draft works.
export const START_PATH = '/v1/qwen/repaint';
export const pollPath = (taskId) => `/v1/qwen/video/${taskId}`;
export const TASK_ID_RE = /^[\w-]{8,64}$/;   // the router refuses anything else, so the page checks it before building a path

// req: { videoUrl, prompt, control, strength, refImageUrl?, seconds? } -> { path, init }. init has no headers: the bridge adds them.
// req.sendEngine 'wan30' (wan3.0-video, router change 680) is built exactly like videoedit with engine 'wan30'.
// req.sendEngine 'videoedit' (wan2.7-videoedit): the body carries engine + resolution + seconds and NO control/strength (the model has none). Anything else is the original vace body, unchanged.
export function buildStartCall(req) {
  if (req.sendEngine === 'wan30') {   // wan3.0-video: engine + resolution + seconds, no control/strength; seed and promptExtend are never sent (the router defaults apply)
    const b = { engine: 'wan30', videoUrl: req.videoUrl, prompt: req.prompt, resolution: req.resolution };
    if (req.seconds !== undefined) b.seconds = req.seconds;
    if (req.refImageUrl) b.refImageUrl = req.refImageUrl;
    return { path: START_PATH, init: { method: 'POST', body: JSON.stringify(b) } };
  }
  if (req.sendEngine === 'videoedit') {
    const b = { engine: 'videoedit', videoUrl: req.videoUrl, prompt: req.prompt, resolution: req.resolution };
    if (req.seconds !== undefined) b.seconds = req.seconds;
    if (req.refImageUrl) b.refImageUrl = req.refImageUrl;
    return { path: START_PATH, init: { method: 'POST', body: JSON.stringify(b) } };
  }
  const body = { videoUrl: req.videoUrl, prompt: req.prompt, control: req.control, strength: req.strength };
  if (req.refImageUrl) body.refImageUrl = req.refImageUrl;
  if (req.seconds !== undefined) body.seconds = req.seconds;
  return { path: START_PATH, init: { method: 'POST', body: JSON.stringify(body) } };
}
export function parseStart(resp) {
  const id = resp?.taskId ?? resp?.task_id ?? resp?.output?.task_id;
  if (typeof id !== 'string' || !TASK_ID_RE.test(id)) throw new Error(resp?.error ? String(resp.error) : 'The router did not return a task id.');
  return id;
}
export function buildPollCall(taskId) {
  if (typeof taskId !== 'string' || !TASK_ID_RE.test(taskId)) throw new Error('bad task id');
  return { path: pollPath(taskId), init: { method: 'GET' } };
}
// -> { state: 'queued'|'running'|'done'|'failed'|'cancelled', videoUrl: string|null, error: string|null }
export function parsePoll(resp) {
  const raw = resp?.state ?? resp?.output?.task_status;
  const url = resp?.videoUrl ?? resp?.output?.video_url ?? null;
  const err = resp?.error ?? resp?.output?.message ?? null;
  const map = { working: 'running', running: 'running', RUNNING: 'running', queued: 'queued', PENDING: 'queued', done: 'done', SUCCEEDED: 'done', failed: 'failed', FAILED: 'failed', UNKNOWN: 'failed', cancelled: 'cancelled', CANCELED: 'cancelled' };
  const state = map[raw];
  if (!state) throw new Error('The router sent a job state this page does not know.');
  return { state, videoUrl: typeof url === 'string' ? url : null, error: typeof err === 'string' ? err : null };
}
