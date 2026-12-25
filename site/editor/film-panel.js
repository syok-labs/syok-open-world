// Film panel (browser layer): lists one shot per camera of the shoot, lets you pick an engine, shows a cost estimate, and walks a shot through
// Make draft, Approve, Retake and Drop. DOM only: no three.js and no network call of its own. All logic is in ./src/film.mjs and ./src/filmsend.mjs.
// "Make draft" ONLY builds the film job package (files, size, engine, prompt text) and shows it.
// "Upload clip" (own button: the owner pressing it) puts the clip the recorder just made into Alibaba's temporary storage (kept 48 hours, under the owner's own key) through the same bridge, and fills the link box with the oss:// link. It never starts an engine job.
// "Send to engine" works for the Alibaba routes only (wan2.1-vace-plus by default; wan2.7-videoedit can be chosen under Send route; wan3.0-video is the send route of the successor test entry, which exists only while its switch is on in Settings > Advanced) and stays disabled, with a plain reason, until the owner has chosen the clip
// file, pasted a public link to it, reviewed the estimate and ticked the confirm box. It sends only through window.SyokOpenWorldBridge.api (the
// page's own signed-in bridge to the owner's router: the panel never sees or stores a key or token), at most 2 times per session.
// Shot states (state, engine, prompt text, number of drafts) are kept on this device through the same storage as Save (app.keepGet / keepPut / keepRemove), checked on read by ./src/film.mjs, and cleared when the world is replaced by a different one. Clip links, keys and tokens are never kept.
// "Write an upscale recipe into the edit files" (a tick box, off by default) only keeps the owner's choice in this panel's data-upscale attribute; the Edit export then writes the plan as comment lines (./src/upscale.mjs). No upscaler is run, nothing is sent, no file is read.
// Mounts into <div id="film-panel">.
import { shotsFromWorld, transition, canDo, setEngine, setPrompt, buildJobPackage, estimateCost, takeRows, setPick, KEEP_NAME, worldKey, serializeShots, applyKept, keptIsFor, ENGINES, ENGINE_IDS, engineInfo, availableEngineIds, DRAFT_SIZE, ENLARGED_SIZE, ESTIMATE_LABEL, OPTIONAL_ENGINES, UPSCALE_TARGETS, UPSCALE_METHODS, UPSCALE_LABEL, DEFAULT_UPSCALE_TARGET, DEFAULT_UPSCALE_METHOD, planUpscale, upscaleDataText, defaultFpsFor } from './src/film.mjs';
import { ESTIMATE_EXPLAIN, STOPPED_NOTE, taskLine, SEND_ENGINE, MAX_SENDS_PER_SESSION, POLL_MS, sendProblems, buildSendRequest, confirmSummary, createGate, createTask, applyPoll, applyPollError, cancelTask, isTerminal, addResult, resultKey, buildStartCall, buildPollCall, parseStart, parsePoll, SEND_ENGINES, SEND_ENGINE_NAMES, SEND_ENGINE_VIDEOEDIT, SEND_ENGINE_WAN30, SUCCESSOR_ID, SUCCESSOR_RATE_NOTE, successorEstimate, DEFAULT_SEND_ENGINE, VIDEOEDIT, CONTROLS, CONTROL, maxSecondsFor, minSecondsFor, resolutionsFor, defaultResolutionFor, controlDisabledReason, videoeditEstimate, RATE_NOTE } from './src/filmsend.mjs';
import { runShotChecks, blockers, summariseChecks } from './src/shotchecks.mjs';
import { checkClip, expectedFromShot, summariseClip } from './src/clipcheck.mjs';
import { readClip } from './clip-reader.js';
import { checkStage, buildStageCall, parseStage, stageErrorMessage, safeName, DEFAULT_NAME } from './src/clipupload.mjs';

const USED_KEY = 'syok_film_sends';   // how many sends this tab has made (a count only; no key, token or link is ever stored)
const readUsed = () => { try { const n = Number(window.sessionStorage.getItem(USED_KEY)); return Number.isInteger(n) && n >= 0 && n <= MAX_SENDS_PER_SESSION ? n : MAX_SENDS_PER_SESSION; } catch { return 0; } };
const writeUsed = (n) => { try { window.sessionStorage.setItem(USED_KEY, String(n)); } catch { /* storage blocked: the count then lives in this page only */ } };

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const usd = (v) => (v === null ? 'unknown' : `US$${v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '.00')}`);

export function mountFilmPanel({ app, say }) {
  const root = document.getElementById('film-panel');
  if (!root) return;
  const world = () => app.nlStore().getWorld();
  let shots = [], selected = null, retakes = 0, pkg = null;
  const gate = createGate({ used: readUsed() });
  let lastClip = null, uploading = false;   // lastClip: the recorder's newest finished clip (kept in memory only)
  let clip = null, staged = null, task = null, results = {}, timer = null;
  let kept = null, keptLoaded = false, syncedKey = '', lastText = null;   // kept: the stored text read once at load; lastText: what is stored now
  const forget = () => { kept = null; lastText = null; Promise.resolve(app.keepRemove(KEEP_NAME)).catch(() => {}); };
  function persist() {
    if (!keptLoaded || shots.length === 0) return;
    const text = serializeShots(world(), shots);
    if (text === lastText) return;
    if (text === null) { forget(); return; }
    lastText = text; Promise.resolve(app.keepPut(KEEP_NAME, text)).catch(() => {});
  }
  const status = el('p', { id: 'film-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  const btn = (id, text, extra = {}) => el('button', { id, type: 'button', textContent: text, ...extra });

  const list = el('ul', { id: 'film-list', className: 'shoot-list' }); list.setAttribute('aria-label', 'Shots');
  const engine = el('select', { id: 'film-engine' }); engine.setAttribute('aria-label', 'Engine');
  // The engine list: the built-in engines always; the optional LTX engine only while it is switched on in Settings > Advanced (and a shot that already uses it keeps showing it).
  function fillEngines(keep) {
    const ids = availableEngineIds(); if (keep && !ids.includes(keep) && engineInfo(keep)) ids.push(keep);
    if (engine.dataset.ids === ids.join('|')) return;
    engine.dataset.ids = ids.join('|');
    engine.replaceChildren(...ids.map((id) => el('option', { value: id, textContent: engineInfo(id).name })));
  }
  fillEngines(null);
  const retakeCount = el('input', { id: 'film-retakes', type: 'number', min: 0, max: 20, step: 1, value: 0 });
  const prompt = el('textarea', { id: 'film-prompt', rows: 3, maxLength: 2000, placeholder: 'Describe the shot (optional). Left empty, a plain prompt is made from the camera name and length.' }); prompt.setAttribute('aria-label', 'Prompt text');
  const estimate = el('p', { id: 'film-estimate', className: 'note' });
  const sizes = el('p', { id: 'film-sizes', className: 'note', textContent: `Drafts are ${DRAFT_SIZE.width} by ${DRAFT_SIZE.height} and approved shots are enlarged to ${ENLARGED_SIZE.width} by ${ENLARGED_SIZE.height}. The height is 544, not 540, because 960 by 544 is the size the video model's first stage works at.` });
  const engineNote = el('p', { id: 'film-engine-note', className: 'note', hidden: true });
  // Upscale option (export side). Plan and recipe only: nothing is run, nothing is read from a clip, nothing is sent.
  const upOn = el('input', { id: 'film-upscale-on', type: 'checkbox' });
  const upTarget = el('select', { id: 'film-upscale-target' }); upTarget.setAttribute('aria-label', 'Upscale target size');
  for (const t of Object.values(UPSCALE_TARGETS)) upTarget.append(el('option', { value: t.id, textContent: t.label }));
  upTarget.value = DEFAULT_UPSCALE_TARGET;
  const upMethod = el('select', { id: 'film-upscale-method' }); upMethod.setAttribute('aria-label', 'Upscale method');
  for (const m of Object.values(UPSCALE_METHODS)) upMethod.append(el('option', { value: m.id, textContent: `${m.name} (${m.licence})` }));
  upMethod.value = DEFAULT_UPSCALE_METHOD;
  const upModel = el('select', { id: 'film-upscale-model' }); upModel.setAttribute('aria-label', 'Upscale model');
  const upFps = el('input', { id: 'film-upscale-fps', type: 'number', min: 1, max: 120, step: 'any', value: 30, size: 5 }); upFps.setAttribute('aria-label', 'Frame rate of the finished clip');
  const upNote = el('p', { id: 'film-upscale-note', className: 'note', role: 'status' }); upNote.setAttribute('aria-live', 'polite');
  const upRecipe = el('pre', { id: 'film-upscale-recipe', className: 'note', hidden: true, tabIndex: 0 });
  const upBox = el('div', { id: 'film-upscale-box', className: 'panel' },
    el('p', { className: 'note', textContent: `Upscale before export (a plan, not an upscaler). Shots are made small first and enlarged later. Tick the box to write a recipe into the Edit export files (EDL, OTIO, Final Cut XML) as notes. ${UPSCALE_LABEL}. The commands are for you to run on your own computer; only Apache-2.0, MIT and BSD tools are offered.` }),
    el('div', { className: 'bar' }, el('label', {}, upOn, ' Write an upscale recipe into the edit files')),
    el('div', { className: 'bar' }, el('label', { textContent: 'Target size ' }, upTarget), el('label', { textContent: 'Method ' }, upMethod), el('label', { textContent: 'Model ' }, upModel), el('label', { textContent: 'Frame rate ' }, upFps)),
    upNote, upRecipe);
  const make = btn('film-make-draft', 'Make draft'), approve = btn('film-approve', 'Approve'), retake = btn('film-retake', 'Retake'), drop = btn('film-drop', 'Drop');
  const send = btn('film-send', 'Send to engine', { disabled: true }); send.setAttribute('aria-disabled', 'true'); send.setAttribute('aria-describedby', 'film-send-missing');
  const missing = el('p', { id: 'film-send-missing', className: 'note' });
  // Alibaba route only: the clip file (name and size are checked, the file is not read or uploaded) and the public link to it.
  // Send route (Alibaba only): vace is the default and unchanged; videoedit (wan2.7-videoedit) has no control picker, takes 2 to 10 s and is priced per second by resolution.
  const sendEngine = el('select', { id: 'film-send-engine' }); sendEngine.setAttribute('aria-label', 'Alibaba send route');
  for (const id of SEND_ENGINES) sendEngine.append(el('option', { value: id, textContent: SEND_ENGINE_NAMES[id] }));
  const controlPick = el('select', { id: 'film-control' }); controlPick.setAttribute('aria-label', 'Control');
  for (const c of CONTROLS) controlPick.append(el('option', { value: c, textContent: c }));
  controlPick.value = CONTROL;
  const controlWhy = el('span', { id: 'film-control-why', className: 'note' });
  const resolutionPick = el('select', { id: 'film-resolution' }); resolutionPick.setAttribute('aria-label', 'Resolution');
  let resolutionFor = '';   // the route the resolution list was last built for (videoedit: 720P and 1080P; wan30: 480P, 720P and 1080P, 480P first)
  const fillResolutions = (r) => { if (resolutionFor === r) return; resolutionFor = r; resolutionPick.replaceChildren(...resolutionsFor(r).map((v) => el('option', { value: v, textContent: v }))); resolutionPick.value = defaultResolutionFor(r); };
  fillResolutions(SEND_ENGINE_VIDEOEDIT);
  const resolutionLabel = el('label', { textContent: 'Resolution ' }, resolutionPick);
  const refImage = el('input', { id: 'film-ref-image', type: 'text', size: 50, autocomplete: 'off', spellcheck: false, placeholder: 'Optional: public https link to a .png, .jpg or .webp reference picture' }); refImage.setAttribute('aria-label', 'Reference picture link (optional)');
  const refLabel = el('label', { textContent: 'Reference picture (optional) ' }, refImage);
  const clipFile = el('input', { id: 'film-clip-file', type: 'file', accept: 'video/mp4,.mp4,video/quicktime,.mov' }); clipFile.setAttribute('aria-label', 'Clip file (checked here, not uploaded)');
  const clipLink = el('input', { id: 'film-clip-link', type: 'text', size: 50, autocomplete: 'off', spellcheck: false, placeholder: 'Press Upload clip, or paste a public link to the .mp4 clip' }); clipLink.setAttribute('aria-label', 'Public link to the clip');
  for (const box of [clipLink, refImage]) box.style.maxWidth = '100%';   // a 50 character box must not push the page sideways on a phone
  const upload = btn('film-upload', 'Upload clip', { disabled: true }); upload.setAttribute('aria-describedby', 'film-upload-note');
  const uploadNote = el('p', { id: 'film-upload-note', className: 'note', role: 'status' }); uploadNote.setAttribute('aria-live', 'polite');
  const review = btn('film-review', 'Review before sending', { disabled: true });
  const confirmText = el('p', { id: 'film-confirm-text', className: 'note' });
  const confirmCheck = el('input', { id: 'film-confirm-check', type: 'checkbox' });
  const confirmBox = el('div', { id: 'film-confirm', hidden: true }, confirmText, el('label', {}, confirmCheck, ' I have read this and want to send it.'));
  const stopBtn = btn('film-stop', 'Stop waiting', { hidden: true });
  const taskNote = el('p', { id: 'film-task', className: 'note', role: 'status' }); taskNote.setAttribute('aria-live', 'polite');
  const resultNote = el('p', { id: 'film-result', className: 'note', hidden: true, tabIndex: 0 });
  const playBtn = btn('film-result-play', 'Play on this page', { hidden: true });
  const resultVideo = el('video', { id: 'film-result-video', controls: true, preload: 'none', hidden: true }); resultVideo.setAttribute('aria-label', 'Finished clip from the engine'); resultVideo.style.maxWidth = '100%';
  const lengthNote = el('p', { id: 'film-length-note', className: 'note' });
  const sendBox = el('div', { id: 'film-send-box', hidden: true },
    el('p', { className: 'note', textContent: 'Alibaba downloads the clip itself, so it needs a link it can reach. Press Upload clip to save the clip you just recorded in Alibaba\'s temporary storage (kept for 48 hours, under your own Alibaba key) and fill in the link below. No job is started until you review and confirm. You can also save a clip yourself and paste a public https link here (anyone with such a link can see the clip). The file chosen below is only checked for its name and size; it is not read or sent. The clip must hold only this shot (this page cannot read its real length); the length limit is shown under Send route.' }),
    el('div', { className: 'bar' }, el('label', { textContent: 'Send route ' }, sendEngine), el('label', { textContent: 'Control ' }, controlPick), controlWhy, resolutionLabel), el('div', { className: 'bar' }, refLabel), lengthNote,
    el('div', { className: 'bar' }, el('label', { textContent: 'Clip file ' }, clipFile)),
    el('div', { className: 'bar' }, upload), uploadNote,
    el('div', { className: 'bar' }, el('label', { textContent: 'Public link to the clip ' }, clipLink), review),
    confirmBox, el('div', { className: 'bar' }, stopBtn), taskNote, resultNote, el('div', { className: 'bar' }, playBtn), resultVideo);
  // "Check this shot": hand-written rules (./src/shotchecks.mjs) run on the selected shot. A failed 'block' result keeps Send to engine off until it is fixed or the owner ticks "send anyway".
  const checksNote = el('p', { id: 'film-checks-summary', className: 'note', role: 'status' }); checksNote.setAttribute('aria-live', 'polite');
  const checksList = el('ul', { id: 'film-checks', className: 'shoot-list' }); checksList.setAttribute('aria-label', 'Check this shot');
  const overrideCheck = el('input', { id: 'film-checks-override', type: 'checkbox' });
  const overrideBox = el('div', { id: 'film-checks-override-box', hidden: true }, el('label', {}, overrideCheck, ' Send anyway: I have read the problems above and want to send this shot as it is.'));
  let checks = [], checksKey = '', overrideFor = '';
  const checkBlocked = () => blockers(checks).length > 0 && !(overrideCheck.checked && overrideFor === checksKey);
  // The successor shot engine always sends with wan30 (no choice); the Alibaba vace shot engine chooses between vace and videoedit.
  const route = () => { const s = cur(); return s && s.engine === SUCCESSOR_ID ? SEND_ENGINE_WAN30 : (sendEngine.value === SEND_ENGINE_VIDEOEDIT ? SEND_ENGINE_VIDEOEDIT : DEFAULT_SEND_ENGINE); };
  const videoedit = (s) => s.engine === SEND_ENGINE && route() === SEND_ENGINE_VIDEOEDIT;   // videoedit applies only on the Alibaba shot engine
  const wan30 = (s) => s.engine === SUCCESSOR_ID && route() === SEND_ENGINE_WAN30;   // wan30 applies only on the successor test entry
  function drawChecks(s) {
    try { checks = runShotChecks({ world: world(), shot: s, engine: s.engine, ...(videoedit(s) ? { maxClipSeconds: VIDEOEDIT.maxSeconds, engineName: VIDEOEDIT.model } : {}) }); } catch (e) { checks = [{ ok: false, rule: 'checker', severity: 'block', message: `The checker could not run (${e.message}).` }]; }
    const key = `${s.id}|${s.engine}|${blockers(checks).map((c) => `${c.rule}:${c.message}`).join('|')}`;
    if (key !== checksKey) { checksKey = key; overrideCheck.checked = false; overrideFor = ''; }   // any change to the problems takes the override back
    checksList.replaceChildren(...checks.map((c) => { const li = el('li', { textContent: `${c.ok ? 'OK' : (c.severity === 'block' ? 'Fix first' : 'Warning')}: ${c.message}` }); li.dataset.rule = c.rule; li.dataset.ok = String(c.ok); li.dataset.severity = c.severity; return li; }));
    checksNote.textContent = `Check this shot: ${summariseChecks(checks)}`;
    overrideBox.hidden = blockers(checks).length === 0;
    root.dataset.checksBlocked = String(blockers(checks).length);
  }
  overrideCheck.addEventListener('change', () => { overrideFor = overrideCheck.checked ? checksKey : ''; draw(); });
  // "Check this clip": the automatic clip check (./src/clipcheck.mjs) on a returned or imported clip, against the selected shot. Advice only: it never starts, stops or unlocks a send, and the upload guard is untouched.
  const clipNote = el('p', { id: 'film-clipcheck-summary', className: 'note', role: 'status' }); clipNote.setAttribute('aria-live', 'polite');
  const clipList = el('ul', { id: 'film-clipcheck', className: 'shoot-list' }); clipList.setAttribute('aria-label', 'Check this clip');
  const clipRecorded = btn('film-clipcheck-recorded', 'Check the recorded clip', { disabled: true });
  const clipPick = el('input', { id: 'film-clipcheck-file', type: 'file', accept: 'video/mp4,video/webm,.mp4,.webm' }); clipPick.setAttribute('aria-label', 'Clip file to check (read on this device, not uploaded)');
  const clipBox = el('div', { id: 'film-clipcheck-box' },
    el('p', { className: 'note', textContent: 'Check this clip: pick a clip that came back from an engine (or the one you just recorded) and this page checks its length, picture size and shape, black or frozen frames and, when the shot has sound cues, whether it has a sound track. The file is read on this device only and is not uploaded. These results are advice: they do not change what you can send.' }),
    el('div', { className: 'bar' }, clipRecorded, el('label', { textContent: 'Or choose a clip file ' }, clipPick)), clipNote, clipList);
  const clipResults = new Map();   // shot id -> { name, results } (kept in this page only, never stored)
  let clipBusy = false;
  function drawClipChecks(s) {
    const r = clipResults.get(s.id);
    clipRecorded.disabled = clipBusy || !lastClip;
    clipList.replaceChildren(...(r ? r.results : []).map((c) => { const li = el('li', { textContent: `${c.ok ? 'OK' : (c.severity === 'block' ? 'Fix first' : 'Warning')}: ${c.message}` }); li.dataset.rule = c.rule; li.dataset.ok = String(c.ok); li.dataset.severity = c.severity; return li; }));
    clipNote.textContent = clipBusy ? 'Reading the clip on this device...' : (r ? `Check this clip (${r.name}): ${summariseClip(r.results)}` : `No clip checked for this shot yet.${lastClip ? ' Press "Check the recorded clip" or choose a file.' : ' Choose a clip file, or record one first.'}`);
    root.dataset.clipChecked = r ? String(r.results.filter((c) => !c.ok).length) : '';
  }
  async function runClipCheck(blob, name, wholeShoot = false) {
    const s = cur(); if (!s || clipBusy) return;
    clipBusy = true; draw();
    try {
      const data = await readClip(blob);
      clipResults.set(s.id, { name, results: checkClip({ clip: data, expected: expectedFromShot({ world: world(), shot: s, wholeShoot }) }) });
      tell(true, `Checked "${name}" against ${wholeShoot ? 'the whole shoot (the recorder saves every shot in one clip)' : s.cameraName}.`);
    } catch (e) { tell(false, `The clip could not be checked (${e.message}).`); }
    finally { clipBusy = false; draw(); }
  }
  clipRecorded.addEventListener('click', () => { if (lastClip) runClipCheck(lastClip.blob, String(lastClip.name).slice(0, 60), true); });
  clipPick.addEventListener('change', () => { const f = clipPick.files && clipPick.files[0]; if (f) runClipCheck(f, String(f.name).slice(0, 60)); clipPick.value = ''; });
  const takesList = el('ul', { id: 'film-takes', className: 'shoot-list' }); takesList.setAttribute('aria-label', 'Takes of this shot');
  const out = el('pre', { id: 'film-package', className: 'note', hidden: true, tabIndex: 0 });
  const detail = el('div', { id: 'film-detail' },
    el('div', { className: 'bar' }, el('label', { textContent: 'Engine ' }, engine), el('label', { textContent: 'Retakes you expect ' }, retakeCount)),
    el('label', { textContent: 'Prompt text ' }, prompt), engineNote, estimate,
    checksNote, checksList, overrideBox, clipBox,
    el('div', { className: 'bar' }, make, approve, retake, drop, send), missing, takesList, sendBox, out);
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Film: shots to finished video' }),
    el('p', { className: 'note', textContent: 'One shot per camera, or one per cut once there is a cut list. Make draft only builds the package that would be sent. Sending is built for the Alibaba route only, needs your confirmation first, and is limited to 2 sends per session.' }),
    list, detail, sizes, upBox, status));

  const cur = () => shots.find((s) => s.id === selected) ?? null;
  const replace = (s) => { shots = shots.map((x) => (x.id === s.id ? s : x)); };
  function sync() {
    const first = shots.length === 0;
    shots = shotsFromWorld(world(), shots);
    if (!shots.some((s) => s.id === selected)) { selected = shots[0]?.id ?? null; pkg = null; }
    if (first && shots.length > 0 && keptLoaded) {
      if (kept !== null && keptIsFor(kept, world())) { const r = applyKept(kept, world(), shots); shots = r.shots; lastText = kept; if (r.restored) tell(true, `Brought back ${r.restored} shot state${r.restored === 1 ? '' : 's'} saved on this device.`); }
      else if (kept !== null) forget();   // stored states belong to another world
    }
    if (shots.length > 0) syncedKey = worldKey(world());
  }
  function draw() {
    list.replaceChildren(...shots.map((s) => {
      const b = btn(`film-select-${s.id}`, `${s.cameraName}: ${s.seconds} s, ${s.status}${s.takes.length ? `, ${s.takes.length} take${s.takes.length === 1 ? '' : 's'}` : ''}`); b.dataset.id = s.id; b.dataset.status = s.status; b.setAttribute('aria-pressed', String(s.id === selected));
      return el('li', {}, b);
    }));
    persist();
    root.dataset.shots = String(shots.length);
    root.dataset.clipName = clip && typeof clip.name === 'string' && clip.name ? clip.name : (lastClip && typeof lastClip.name === 'string' ? lastClip.name : '');   // the clip file the owner chose, else the one the recorder just made: the Edit export names it in the files
    root.dataset.dropped = JSON.stringify(shots.filter((x) => x.status === 'dropped').map((x) => x.dropKey ?? x.cameraId));
    document.dispatchEvent(new CustomEvent('syok-film-changed'));
    const s = cur();
    detail.hidden = !s; upBox.hidden = !s;
    if (!s) { root.dataset.upscale = ''; root.dataset.upscaleOk = ''; }
    root.dataset.selected = s?.id ?? ''; root.dataset.status = s?.status ?? '';
    if (!s) return;
    fillEngines(s.engine); engine.value = s.engine; engine.disabled = !(s.status === 'draft' || s.status === 'retaken');
    const info = engineInfo(s.engine); engineNote.textContent = info && info.uiNote ? info.uiNote : ''; engineNote.hidden = !engineNote.textContent;
    if (document.activeElement !== prompt) prompt.value = s.prompt;
    for (const [b, a] of [[make, 'make_draft'], [approve, 'approve'], [retake, 'retake'], [drop, 'drop']]) b.disabled = !canDo(s, a);
    try {
      if (wan30(s)) { fillResolutions(SEND_ENGINE_WAN30); const v = successorEstimate({ seconds: s.seconds, resolution: resolutionPick.value, retakes }); estimate.textContent = `US$${v.lowUsd.toFixed(2)} for ${v.billedSeconds} billed s of drafts at ${v.resolution} (${ESTIMATE_LABEL}). ${SUCCESSOR_RATE_NOTE} ${v.note} ${ESTIMATE_EXPLAIN}`; estimate.dataset.label = v.label; }
      else if (videoedit(s)) { fillResolutions(SEND_ENGINE_VIDEOEDIT); const v = videoeditEstimate({ seconds: s.seconds, resolution: resolutionPick.value, retakes }); estimate.textContent = `US$${v.lowUsd.toFixed(2)} for ${v.billedSeconds} billed s of drafts at ${v.resolution} (${ESTIMATE_LABEL}). ${RATE_NOTE} ${ESTIMATE_EXPLAIN}`; estimate.dataset.label = v.label; }
      else {
      const e = estimateCost({ seconds: s.seconds, engine: s.engine, retakes });
      estimate.textContent = `${e.allowed ? (e.lowUsd === null ? 'unknown' : `${usd(e.lowUsd)} to ${usd(e.highUsd)}`) : 'Not possible with this engine'} for ${e.billedSeconds} s of drafts (${ESTIMATE_LABEL}). ${e.notes.slice(1).join(' ')} ${ESTIMATE_EXPLAIN}`;
      estimate.dataset.label = e.label;
      }
    } catch (err) { estimate.textContent = err.message; }
    drawUpscale(s);
    drawChecks(s);
    drawClipChecks(s);
    drawTakes(s);
    drawSend(s);
    out.hidden = !pkg || pkg.shotId !== s.id;
    if (!out.hidden) out.textContent = JSON.stringify(pkg, null, 2);
  }
  // ---- upscale option: the plan for the selected shot's engine output, kept in data-upscale for the Edit export (nothing is run) ----
  let upFpsFor = '';
  function drawUpscale(s) {
    const info = engineInfo(s.engine), size = info ? info.draftSize : null;
    const f = defaultFpsFor(s.engine);
    if (upFpsFor !== s.engine) { upFpsFor = s.engine; upFps.value = String(f.fps); }
    const m = UPSCALE_METHODS[upMethod.value] ?? UPSCALE_METHODS[DEFAULT_UPSCALE_METHOD];
    const want = upModel.value, models = m.models;
    if (upModel.dataset.method !== m.id) { upModel.dataset.method = m.id; upModel.replaceChildren(...models.map((x) => el('option', { value: x, textContent: x }))); upModel.value = m.defaultModel; }
    else if (!models.includes(want)) upModel.value = m.defaultModel;
    const choice = { target: upTarget.value, method: m.id, model: upModel.value, fps: Number(upFps.value), width: size ? size.width : 0, height: size ? size.height : 0, seconds: s.seconds };
    const plan = planUpscale({ source: { width: choice.width, height: choice.height }, target: choice.target, method: choice.method, model: choice.model, fps: choice.fps, seconds: choice.seconds });
    upRecipe.hidden = !plan.ok; upRecipe.textContent = plan.ok ? plan.recipe : '';
    upNote.textContent = plan.ok
      ? `Plan for ${s.cameraName} (${choice.width} by ${choice.height} from ${info.name}): ${plan.notes.join(' ')} ${f.known ? '' : 'The frame rate of this engine\'s clips is not known: check your clip and set it above. '}${upOn.checked ? 'This recipe will be written into the edit files you download.' : 'Not written into the edit files until you tick the box.'}`
      : `No plan: ${plan.problems[0]}`;
    root.dataset.upscale = upOn.checked && plan.ok ? upscaleDataText(choice) : '';
    root.dataset.upscaleOk = String(plan.ok);
  }
  for (const c of [upOn, upTarget, upMethod, upModel, upFps]) c.addEventListener('change', draw);
  upFps.addEventListener('input', draw);
  // ---- earlier takes: draft number, engine, prompt, status, and the owner's pick (kept with the shot states on this device) ----
  function drawTakes(s) {
    const rows = takeRows(s);
    takesList.replaceChildren(...rows.map((t) => {
      const b = btn(`film-pick-${t.n}`, t.picked ? 'Picked (press to clear)' : 'Mark as pick'); b.dataset.n = String(t.n); b.setAttribute('aria-pressed', String(t.picked));
      const li = el('li', { className: 'bar' }, el('span', { textContent: `Take ${t.n}: ${engineInfo(t.engine)?.name ?? t.engine}, ${t.status}${t.prompt ? `, "${t.prompt.slice(0, 60)}"` : ''}${t.picked ? ' (pick)' : ''}` }), b);
      li.dataset.n = String(t.n); li.dataset.picked = String(t.picked); return li;
    }));
    if (!rows.length) takesList.append(el('li', { className: 'note', textContent: 'No takes yet.' }));
  }
  takesList.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-n]'), s = cur(); if (!b || !s) return;
    try { const n = Number(b.dataset.n); replace(setPick(s, s.pick === n ? null : n)); draw(); } catch (err) { tell(false, err.message); }
  });
  // ---- Send to engine (Alibaba route only) ----
  const unstage = () => { staged = null; gate.unstage(); confirmCheck.checked = false; confirmBox.hidden = true; };
  const active = () => task && !isTerminal(task);
  function drawSend(s) {
    const w30 = s.engine === SUCCESSOR_ID, alibaba = s.engine === SEND_ENGINE || w30;   // both Alibaba shot engines have a send box; the successor one is the test entry
    sendBox.hidden = !alibaba;
    for (const o of sendEngine.options) o.disabled = o.value === SEND_ENGINE_WAN30 ? !w30 : w30;   // wan30 only for the successor entry; the other two only for the vace entry
    if (w30) sendEngine.value = SEND_ENGINE_WAN30; else if (sendEngine.value === SEND_ENGINE_WAN30) sendEngine.value = DEFAULT_SEND_ENGINE;
    sendEngine.disabled = w30;
    const ve = route() === SEND_ENGINE_VIDEOEDIT || w30, why = controlDisabledReason(route());
    if (alibaba) fillResolutions(route() === SEND_ENGINE_WAN30 ? SEND_ENGINE_WAN30 : SEND_ENGINE_VIDEOEDIT);
    controlPick.disabled = ve; controlWhy.textContent = why; resolutionLabel.hidden = !ve; resolutionLabel.style.display = ve ? '' : 'none'; refLabel.hidden = !ve; refLabel.style.display = ve ? '' : 'none';   // the page's label rule would otherwise beat the hidden attribute
    lengthNote.textContent = `Longest shot for this route: ${maxSecondsFor(route())} s${ve ? ` (shortest ${minSecondsFor(route())} s)` : ''}.${w30 ? ` ${SUCCESSOR_RATE_NOTE} This route has never been run.` : (ve ? ` ${RATE_NOTE}` : '')}`;
    root.dataset.sendEngine = route();
    root.dataset.sends = String(gate.state().used);
    let off = '';
    if (!alibaba) { off = `Missing: ${buildJobPackage(s).send.missing.join(' ')}`; unstage(); }
    else {
      const problems = sendProblems({ shot: s, clip, link: clipLink.value, used: gate.state().used, sendEngine: route() });
      if (results[`${s.id}#${s.takes.length}`]) problems.push('This take already has its result. Retake it and make a new draft to send again.');
      review.disabled = problems.length > 0 || active();
      if (problems.length) { off = `Missing: ${problems.join(' ')}`; unstage(); }
      else if (active()) off = 'A send is running. Wait for it to finish or press Stop waiting.';
      else if (!gate.state().confirmed) off = 'Missing: press "Review before sending", read the estimate and tick the confirm box.';
      else if (checkBlocked()) off = 'Check this shot found a problem to fix first (see the list above), or tick "Send anyway".';
    }
    drawUpload();
    send.disabled = off !== '';
    send.setAttribute('aria-disabled', String(send.disabled));
    missing.textContent = off ? `Send to engine is off. ${off}` : 'Ready: this exact request was confirmed. Pressing Send to engine sends it once.';
    root.dataset.sendReady = String(!send.disabled);
    const t = task && task.shotId === s.id ? task : null;
    stopBtn.hidden = !active();
    taskNote.textContent = taskLine(t);
    root.dataset.task = t ? t.state : '';
    const r = results[`${s.id}#${s.takes.length}`] ?? (t && t.state === 'done' ? results[resultKey(t)] : null);
    resultNote.hidden = !r;
    resultNote.textContent = r ? `Finished clip link (Alibaba keeps it for about 24 hours, so save it soon): ${r.url}` : '';
    const playable = r && String(r.url).toLowerCase().startsWith('https:') ? r.url : '';
    if (resultVideo.dataset.url !== playable) { resultVideo.dataset.url = playable; resultVideo.removeAttribute('src'); resultVideo.hidden = true; }
    playBtn.hidden = !playable || !resultVideo.hidden;
  }
  playBtn.addEventListener('click', () => { const u = resultVideo.dataset.url; if (!u) return; resultVideo.src = u; resultVideo.hidden = false; playBtn.hidden = true; });
  const bridge = () => window.SyokOpenWorldBridge;
  function drawUpload() {
    const problem = lastClip ? checkStage({ type: lastClip.blob.type, bytes: lastClip.blob.size }, route()) : 'No clip recorded in this tab yet. Press Record in the Shoot panel first, or paste a link below.';
    upload.disabled = uploading || problem !== '';
    uploadNote.textContent = uploading ? 'Uploading the clip...' : (problem || `Ready: "${safeName(lastClip.name)}", ${(lastClip.blob.size / 1048576).toFixed(1)} MB. Upload clip saves it in Alibaba\'s temporary storage for 48 hours under your own Alibaba key; it does not start an engine job.`);
  }
  async function doUpload() {
    if (uploading || !lastClip) return;
    const b = bridge();
    if (!b || typeof b.api !== 'function') { tell(false, 'The Syok connection is not available on this page. Paste a link instead.'); return draw(); }
    if (typeof b.signedIn === 'function' && !b.signedIn()) { tell(false, 'Please sign in to Syok AI to upload the clip, or paste a link instead.'); return draw(); }
    let call;
    try { call = route() === SEND_ENGINE_VIDEOEDIT || route() === SEND_ENGINE_WAN30 ? buildStageCall({ blob: lastClip.blob, engine: route() }) : buildStageCall({ blob: lastClip.blob }); } catch (e) { tell(false, e.message); return draw(); }
    uploading = true; draw();
    try {
      const head = new Uint8Array(await lastClip.blob.slice(0, 12).arrayBuffer());
      const bad = checkStage({ type: lastClip.blob.type, bytes: lastClip.blob.size, head }, route());
      if (bad) throw new Error(bad);
      const staged = parseStage(await b.api(call.path, call.init));
      clipLink.value = staged.url; unstage();
      tell(true, `Clip saved in Alibaba's temporary storage for ${staged.expiresHours} hours under your own Alibaba key, and the link is filled in below. Nothing was sent to an engine; review and confirm when ready.`);
    } catch (e) { tell(false, stageErrorMessage(e)); }
    finally { uploading = false; draw(); }
  }
  const sleep = (ms) => new Promise((go) => { timer = setTimeout(go, ms); });
  async function poll(mine) {
    const ms = Math.min(30000, Math.max(50, Number(root.dataset.pollMs) || POLL_MS));
    while (task && task.taskId === mine.taskId && !isTerminal(task)) {
      await sleep(ms);
      if (!task || task.taskId !== mine.taskId || isTerminal(task)) break;
      let answer = null, failure = null;
      try { const call = buildPollCall(task.taskId); answer = parsePoll(await bridge().api(call.path, call.init)); } catch (e) { failure = e; }
      if (!task || task.taskId !== mine.taskId || isTerminal(task)) break;   // stopped (or replaced) while the call was in flight: a stopped task stays stopped and its message is not overwritten
      task = failure ? applyPollError(task, failure.message || 'no answer', Date.now()) : applyPoll(task, answer, Date.now());
      if (task.state === 'done') { try { results = addResult(results, task); } catch { /* already recorded */ } }
      if (isTerminal(task)) announce(task.state === 'done' ? 'Succeeded' : 'Failed', task.state === 'done' ? shownEstimate : `${shownEstimate}. ${task.error || 'The job was stopped.'}`);
      if (isTerminal(task)) tell(task.state === 'done', task.state === 'done' ? 'Alibaba finished the clip.' : (task.error || 'The job was stopped.'));
      draw();
      if (isTerminal(task)) break;
    }
  }
  /* The Activity row is written by versions-panel.js; this panel only announces the job, with the estimate that was on screen. */
  const announce = (status, detail) => document.dispatchEvent(new CustomEvent('syok:log-row', { detail: { task: 'Film: send to engine', status, detail, route: 'scene-builder' } }));
  let shownEstimate = '';
  async function doSend() {
    const s = cur(); if (!s || !staged) { tell(false, 'Review the send first.'); return draw(); }
    const b = bridge();
    if (!b || typeof b.api !== 'function') { tell(false, 'The Syok connection is not available on this page.'); return draw(); }
    if (typeof b.signedIn === 'function' && !b.signedIn()) { tell(false, 'Please sign in to Syok AI to send a shot.'); return draw(); }
    if (checkBlocked()) { tell(false, 'Check this shot found a problem to fix first, or tick "Send anyway".'); return draw(); }
    const request = staged;
    shownEstimate = /^.*?\)/.exec(estimate.textContent)?.[0] ?? estimate.textContent.slice(0, 160);
    try { gate.beginSend(request); } catch (e) { tell(false, e.message); return draw(); }
    writeUsed(gate.state().used); staged = null; confirmCheck.checked = false; confirmBox.hidden = true;
    task = null; tell(true, 'Sending to the router...'); draw();
    try {
      const call = buildStartCall(request);
      const id = parseStart(await b.api(call.path, call.init));
      task = createTask({ shotId: request.shotId, take: request.take, taskId: id, now: Date.now() });
      tell(true, 'Started. Checking for the result.'); announce('Started', shownEstimate); draw();
      poll(task);
    } catch (e) { announce('Failed', `${shownEstimate}. ${e.message || 'The send failed.'}`); tell(false, `${e.message || 'The send failed.'} This still counts as one of your ${MAX_SENDS_PER_SESSION} sends.`); draw(); }
  }
  refImage.addEventListener('input', () => { unstage(); draw(); });
  for (const c of [sendEngine, controlPick, resolutionPick]) c.addEventListener('change', () => { unstage(); draw(); });   // any change to what would be sent takes the confirmation back
  clipFile.addEventListener('change', () => { const f = clipFile.files && clipFile.files[0]; clip = f ? { name: f.name, type: f.type, bytes: f.size } : null; unstage(); draw(); });
  clipLink.addEventListener('input', () => { unstage(); draw(); });
  review.addEventListener('click', () => {
    const s = cur(); if (!s) return;
    try {
      const request = buildSendRequest({ shot: s, pkg: buildJobPackage(s), clipLink: clipLink.value, sendEngine: route(), control: controlPick.value, resolution: resolutionPick.value, ...(route() === SEND_ENGINE_VIDEOEDIT || route() === SEND_ENGINE_WAN30 ? { videoeditRef: refImage.value } : {}) });
      staged = request; gate.stage(request); confirmCheck.checked = false;
      confirmText.textContent = confirmSummary(request, gate.state().used).lines.join(' ');
      confirmBox.hidden = false; tell(true, 'Read the estimate, then tick the box to confirm. Nothing has been sent.');
    } catch (e) { unstage(); tell(false, e.message); }
    draw();
  });
  confirmCheck.addEventListener('change', () => { try { if (confirmCheck.checked) gate.confirm(); else gate.unconfirm(); } catch (e) { confirmCheck.checked = false; tell(false, e.message); } draw(); });
  stopBtn.addEventListener('click', () => { if (task) { task = cancelTask(task); clearTimeout(timer); tell(true, STOPPED_NOTE); draw(); } });

  const act = (action, msg) => {
    const s = cur(); if (!s) return;
    unstage();
    try {
      const n = transition(s, action); replace(n);
      if (action === 'make_draft') { pkg = buildJobPackage(n); tell(true, `${msg} Nothing was sent.`); } else tell(true, msg);
    } catch (err) { tell(false, err.message); }
    draw();
  };
  make.addEventListener('click', () => act('make_draft', 'Draft package built (not sent).'));
  approve.addEventListener('click', () => act('approve', 'Approved. Enlarging is a separate step, not built yet.'));
  retake.addEventListener('click', () => act('retake', 'Marked for retake. Change the prompt or engine, then Make draft.'));
  drop.addEventListener('click', () => act('drop', 'Dropped.'));
  engine.addEventListener('change', () => { const s = cur(); if (!s) return; unstage(); try { replace(setEngine(s, engine.value)); pkg = null; tell(true, 'Engine changed.'); } catch (e) { tell(false, e.message); } draw(); });
  prompt.addEventListener('input', () => { const s = cur(); if (!s) return; unstage(); try { replace(setPrompt(s, prompt.value)); } catch (e) { tell(false, e.message); } });
  prompt.addEventListener('change', draw);
  retakeCount.addEventListener('change', () => { const v = Number(retakeCount.value); if (Number.isInteger(v) && v >= 0 && v <= 20) { retakes = v; tell(true, 'Estimate updated.'); } else tell(false, 'Retakes must be a whole number from 0 to 20.'); draw(); });
  list.addEventListener('click', (e) => { const b = e.target.closest('button[data-id]'); if (!b) return; selected = b.dataset.id; pkg = null; unstage(); draw(); });
  send.addEventListener('click', doSend);
  upload.addEventListener('click', doUpload);
  // An optional engine (LTX, the successor test entry) was switched on or off in Settings > Advanced: a shot that was waiting on one that is now off goes back to the default engine; the list is rebuilt either way.
  document.addEventListener('syok-ltx-changed', () => {
    const avail = availableEngineIds(), gone = (x) => { const i = engineInfo(x.engine); return !!(i && i.optional) && !avail.includes(x.engine); };
    if (Object.keys(OPTIONAL_ENGINES).some((id) => !avail.includes(id))) { shots = shots.map((x) => (gone(x) && (x.status === 'draft' || x.status === 'retaken') ? setEngine(x, ENGINE_IDS[0]) : x)); pkg = null; unstage(); }
    draw();
  });
  document.addEventListener('syok-clip-ready', (e) => { const d = e.detail; if (d && d.blob && typeof d.blob.size === 'number') { lastClip = { blob: d.blob, name: typeof d.name === 'string' ? d.name : DEFAULT_NAME }; draw(); } });
  const refresh = () => { try { sync(); draw(); } catch (e) { tell(false, e.message); } };
  // A different world (Start from template, Load, a share link) clears the kept states; the same cameras coming back keeps them.
  app.subscribe((ev) => {
    if (ev && ev.reframe && syncedKey !== '' && worldKey(world()) !== syncedKey) { shots = []; selected = null; pkg = null; syncedKey = ''; unstage(); forget(); draw(); }
    refresh();
  });
  Promise.resolve(app.keepGet(KEEP_NAME)).catch(() => null).then((t) => { kept = typeof t === 'string' ? t : null; keptLoaded = true; shots = []; refresh(); });
  refresh();
}
