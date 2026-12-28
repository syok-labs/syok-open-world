// "Make a model from a picture": one textured 3D model from one picture, on the person's OWN account. Pure: no DOM, no storage, no network, no
// keys. This is the ONE place that knows the router's routes for it. An engine is one small object in MESH_ENGINES:
//   { id, name, note, key (the saved connection it needs), where (where its bill is), estimate(detail), send(request), started(answer),
//     poll(job), status(answer), save(job), saved(answer), refusal(error) }
// Another engine is another object here; the panel (site/editor/picturemesh-box.js) does not change.
// The one engine today was run from this page once (28 Dec 2026, Standard): 90 seconds on the graphics card.
import { GPU_USD_PER_SECOND } from './ltx.mjs';

export const MESH_MAX_PICTURE_BYTES = 10 * 1024 * 1024;
export const MESH_TYPES = Object.freeze({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' });
export const MESH_DETAILS = Object.freeze([Object.freeze({ id: 'standard', name: 'Standard' }), Object.freeze({ id: 'high', name: 'High' })]);
export const MESH_LICENCE_LINE = 'Not for military or weapon-related uses: the licence of a model this depends on forbids them.';
export const MESH_JOB_KEY = 'syok-open-world:mesh-job';   // a paid run that is not in the world yet (a job code names a job; it holds no key)
export const MESH_POLL_FOR_MS = 40 * 60000;
export const MESH_MAX_SEED = 2147483647;

export function meshPictureProblem(picture) {
  if (!picture) return 'Choose a picture first.';
  if (!Object.hasOwn(MESH_TYPES, picture.type)) return 'The picture must be a JPG, PNG or WebP picture.';
  if (!(picture.size > 0)) return 'That picture file is empty. Choose another one.';
  if (picture.size > MESH_MAX_PICTURE_BYTES) return 'That picture is over 10 MB. Use a smaller one.';
  return '';
}

const JOB = /^[0-9a-f]{16}$/;
const jobCode = (job) => { if (typeof job !== 'string' || !JOB.test(job)) throw new Error('bad job code'); return job; };
export const isMeshJob = (job) => typeof job === 'string' && JOB.test(job);

// ---- TRELLIS.2 on the person's own Modal app (the same app, and saved connection, as MiniMax H3) ----
const MODAL_PATH = '/v1/effects/modal/mesh';

// The picture and the choices as one upload. The page's bridge sets a JSON content type unless one is given, so the form's own type (with its
// boundary) is handed over with it, and the router needs the length, which a Blob has. The picture's bytes go unchanged.
export function meshForm({ picture, detail, seed } = {}, boundary = `syok-mesh-${Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')}`) {
  const bad = meshPictureProblem(picture);
  if (bad) throw new Error(bad);
  if (!MESH_DETAILS.some((d) => d.id === detail)) throw new Error('Choose Standard or High under Detail.');
  if (seed !== undefined && !(Number.isInteger(seed) && seed >= 0 && seed <= MESH_MAX_SEED)) throw new Error('The seed must be a whole number.');
  const field = (name, value) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
  const parts = [`--${boundary}\r\nContent-Disposition: form-data; name="picture"; filename="picture.${MESH_TYPES[picture.type]}"\r\nContent-Type: ${picture.type}\r\n\r\n`, picture, '\r\n', field('detail', detail)];
  if (seed !== undefined) parts.push(field('seed', String(seed)));
  parts.push(`--${boundary}--\r\n`);
  const type = `multipart/form-data; boundary=${boundary}`;
  return { type, body: new Blob(parts, { type }) };
}

function modalEstimate(detail) {
  const name = MESH_DETAILS.find((d) => d.id === detail)?.name ?? MESH_DETAILS[0].name;
  const time = detail === 'high' ? 'High has not been timed, so no total can be given; Standard took about 90 seconds in one run' : `one run on 28 Dec 2026 took about 90 seconds, which is about US$${((90 + 60) * GPU_USD_PER_SECOND.L40S).toFixed(2)} with the minute the card stays on afterwards, plus the time to start it`;
  return `One model at ${name} detail: ${time}. Modal's L40S graphics card costs US$${GPU_USD_PER_SECOND.L40S} a second (modal.com/pricing, read 23 Dec 2026). Modal bills your own account, and its monthly free credit may cover it. This is an estimate, not a price.`;
}

export const TRELLIS_MODAL = Object.freeze({
  id: 'trellis2-modal',
  name: 'TRELLIS.2 on your own Modal account',
  note: 'It makes one textured 3D model from one picture. The back of the object is guessed. Made with TRELLIS.2 (MIT licence). Built with DINOv3.',
  key: 'modalh3',
  where: 'your Modal dashboard',
  keyCall: () => ({ path: '/v1/effects/keys', init: { method: 'GET' } }),
  connected: (answer) => Array.isArray(answer?.services) && answer.services.some((s) => s?.provider === 'modalh3' && s.connected === true),
  notConnected: 'Your Modal app is not connected: connect it in the main Syok app under Providers (the same Modal app MiniMax H3 uses).',
  estimate: modalEstimate,
  send(request) {
    const form = meshForm(request);
    return { path: MODAL_PATH, init: { method: 'POST', body: form.body, headers: { 'Content-Type': form.type } } };
  },
  started(answer) {
    if (!isMeshJob(answer?.job)) throw new Error('Your Modal app did not return a job. It may have started.');
    return { job: answer.job };
  },
  poll: (job) => ({ path: `${MODAL_PATH}/status/${jobCode(job)}`, init: { method: 'GET' } }),
  // The answer has the shape of the film job's: the paid run is its "swap" stage (queued, generating, then done or error).
  status(answer) {
    const stage = answer?.kind === 'mesh' ? answer.swap : null;
    if (stage?.state === 'queued') return { state: 'queued', error: null };
    if (stage?.state === 'generating') return { state: 'running', error: null };
    if (stage?.state === 'done') return { state: 'done', error: null };
    if (stage?.state === 'error') return { state: 'failed', error: String(stage.message || 'It could not finish this one.') };
    throw new Error(answer?.error ? String(answer.error) : 'The router sent an answer this page does not know.');
  },
  save: (job) => ({ path: `${MODAL_PATH}/save/${jobCode(job)}`, init: { method: 'POST', body: '{}' } }),
  saved(answer) {
    const url = answer?.file?.url;
    if (typeof url !== 'string' || !/^https:\/\/[^\s]+$/.test(url)) throw new Error('Your storage did not give a link to the saved model.');
    return url;
  },
  // What a failed send means: the line to show, and whether a paid run may have started all the same.
  refusal(error) {
    const status = error?.status, said = String(error?.message || 'The send failed.');
    if (status === 409 && error.data?.weights === 'downloading') return { message: `${error.data.message || 'The model files are still downloading to your Modal account.'} No model was started and no graphics card is charged. Press Make the model again later.`, unsure: false };
    if (status === 413) return { message: 'That picture is too big for your router, so nothing was started. Use a smaller one.', unsure: false };
    const unsure = !(status >= 400 && status < 500) || /may have started/.test(said);
    if (!unsure) return { message: `${said} Nothing was started.`, unsure };
    return { message: /may have started/.test(said) ? `${said} Look in your Modal dashboard before you send again.` : `${said} It may have started, so look in your Modal dashboard before you send again.`, unsure };
  },
});

export const MESH_ENGINES = Object.freeze([TRELLIS_MODAL]);
export const meshEngine = (id) => MESH_ENGINES.find((e) => e.id === id) ?? null;

// The kept record of a paid run -> { engine, job, name, startedAt }, or null for anything damaged or from an engine that is gone.
export function readMeshJob(text) {
  try {
    const j = JSON.parse(text);
    if (!meshEngine(j.engine) || !isMeshJob(j.job) || !Number.isFinite(j.startedAt)) return null;
    return { engine: j.engine, job: j.job, name: String(j.name || 'Model from a picture').slice(0, 100), startedAt: j.startedAt };
  } catch { return null; }
}
// The model's name, from the picture's file name.
export const meshName = (file) => `${String(file ?? '').replace(/\.[A-Za-z0-9]{1,5}$/, '').trim().slice(0, 80) || 'picture'} (from a picture)`;
