// Film panel (browser layer): lists one shot per camera of the shoot, lets you pick an engine, shows a cost estimate, and walks a shot through
// Make draft, Approve, Retake and Drop, and has ONE "Make it real" button per shot: it prepares the chosen engine's request (the engines are
// adapters in ./src/engines.mjs), shows the estimate, and after the tick a second press sends and the finished clip appears on this page. DOM only: no three.js and no network call of its own. All logic is in ./src/film.mjs and ./src/filmsend.mjs.
// "Make draft" ONLY builds the film job package (files, size, engine, prompt text) and shows it.
// "Upload clip" (own button: the owner pressing it) puts the clip the recorder just made into Alibaba's temporary storage (kept 48 hours, under the owner's own key) through the same bridge, and fills the link box with the oss:// link. It never starts an engine job.
// Sending (the second press of Make it real) works for the Alibaba routes (wan2.1-vace-plus; wan2.7-videoedit can be chosen under Send route; wan3.0-video is the send route of the successor test entry, which
// exists only while its switch is on in Settings > Advanced) and for MiniMax H3 (on the person's own Modal it is the default), and for Wan 2.2 and LTX-2 on the person's own Modal account. It stays disabled, with a plain reason,
// until what the engine needs is there, the estimate has been reviewed and the confirm box ticked: EVERY send needs that, and a failed send is not counted. It sends only through
// window.SyokOpenWorldBridge.api (the page's own signed-in bridge to the owner's router: the panel never sees or stores a key or token).
// Shot states (state, engine, prompt text, number of drafts) are kept on this device through the same storage as Save (app.keepGet / keepPut / keepRemove), checked on read by ./src/film.mjs, and cleared when the world is replaced by a different one. Clip links, keys and tokens are never kept.
// "Write an upscale recipe into the edit files" (a tick box, off by default) only keeps the owner's choice in this panel's data-upscale attribute; the Edit export then writes the plan as comment lines (./src/upscale.mjs). No upscaler is run, nothing is sent, no file is read.
// Mounts into <div id="film-panel">.
import { shotsFromWorld, transition, canDo, setEngine, setPrompt, buildJobPackage, estimateCost, takeRows, markSent, setPick, KEEP_NAME, worldKey, serializeShots, applyKept, keptIsFor, ENGINES, engineInfo, availableEngineIds, DRAFT_SIZE, ENLARGED_SIZE, ESTIMATE_LABEL, OPTIONAL_ENGINES, UPSCALE_TARGETS, UPSCALE_METHODS, UPSCALE_LABEL, DEFAULT_UPSCALE_TARGET, DEFAULT_UPSCALE_METHOD, planUpscale, upscaleDataText, defaultFpsFor } from './src/film.mjs';
import { ESTIMATE_EXPLAIN, STOPPED_NOTE, taskLine, SEND_ENGINE, POLL_MS, createGate, createTask, applyPoll, applyPollError, cancelTask, isTerminal, addResult, resultKey, isDataClip, dataClipBytes, SEND_ENGINES, SEND_ENGINE_NAMES, SEND_ENGINE_VIDEOEDIT, SEND_ENGINE_WAN30, SUCCESSOR_ID, SUCCESSOR_RATE_NOTE, successorEstimate, DEFAULT_SEND_ENGINE, VIDEOEDIT, CONTROLS, CONTROL, maxSecondsFor, minSecondsFor, resolutionsFor, defaultResolutionFor, controlDisabledReason, videoeditEstimate, RATE_NOTE, sendEstimate } from './src/filmsend.mjs';
import { runShotChecks, blockers, summariseChecks } from './src/shotchecks.mjs';
import { checkClip, expectedFromShot, summariseClip } from './src/clipcheck.mjs';
import { cutLongShot, carryShots, isLong } from './src/longshot.mjs';
import { readClip } from './clip-reader.js';
import { checkStage, buildStageCall, parseStage, stageErrorMessage, safeName, DEFAULT_NAME } from './src/clipupload.mjs';
import { adapterFor, adapterById, engineOptions, newShotEngine, pickEngine, afterH3Refusal, H3_SWITCH_LINE } from './src/engines.mjs';
import { DEPTH_IDS, DEPTH_DONE, offerProblem, depthEngine, parseDepthQuote, quoteLine, quoteRefusal, startRefusal } from './src/filmsend-depth.mjs';
import { JOB_KEY, readJobs, jobsText, sameJob, putJob, dropJob, sendRefusal, finishedRecord } from './src/filmjob.mjs';
import { createDepthBox } from './film-depth.js';
import { libraryChoices } from './film-library.js';
import { MODAL_ID, WAN_IDS, wanEngine, modalEstimate, wanEstimate } from './src/filmsend-modal.mjs';
import { createFramesBox } from './film-frames.js';
import { keepClip } from './clip-keeper.js';
import { markAi } from './ai-mark.js';
import { spend, spendBlock, spendNote } from './spend-gate.js';
import { markAiBytes } from './src/aimark.mjs';
import { H3_IDS, H3_MH_ID, H3_TERRITORY_REFUSED, h3Engine, h3Refused, h3IsLink, h3Estimate } from './src/filmsend-h3.mjs';
import { createH3Box } from './film-h3.js';


const USED_KEY = 'syok_film_sends';   // how many sends started a job in this tab and did not fail (a count shown to the person, not a limit; no key, token or link is ever stored)
const readUsed = () => { try { const n = Number(window.sessionStorage.getItem(USED_KEY)); return Number.isInteger(n) && n >= 0 ? n : 0; } catch { return 0; } };
const writeUsed = (n) => { try { window.sessionStorage.setItem(USED_KEY, String(n)); } catch { /* storage blocked: the count then lives in this page only */ } };

// Kept once MiniMax H3 has been refused here (the router or the person's app said so): new shots in this browser then start on Wan 2.2.
const H3_NOT_HERE_NAME = 'film-h3-not-here';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const usd = (v) => (v === null ? 'unknown' : `US$${v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '.00')}`);

export function mountFilmPanel({ app, say }) {
  const root = document.getElementById('film-panel');
  if (!root) return;
  const world = () => app.nlStore().getWorld();
  let shots = [], selected = null, retakes = 0, pkg = null;
  const gate = createGate({ used: readUsed() });
  // The Library's record list, through the same storage as Save. keepPut answers false instead of throwing, so turn that into an error the person sees.
  const libraryStore = { get: (name) => app.keepGet(name), put: async (name, text) => { if (!(await app.keepPut(name, text))) throw new Error('this browser did not save the list.'); } };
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
  const btn = (id, text, tip, extra = {}) => el('button', { id, tip: typeof tip === 'string' ? tip : undefined, type: 'button', textContent: text, ...(typeof tip === 'string' ? extra : tip) });

  const list = el('ul', { id: 'film-list', className: 'shoot-list' }); list.setAttribute('aria-label', 'Shots');
  const engine = el('select', { tip: 'Choose which video engine makes this shot.', id: 'film-engine' }); engine.setAttribute('aria-label', 'Engine');
  // The engine list: the ones that can send first; the optional engines only while switched on in Settings > Advanced (and a shot that already uses one keeps showing it); the not-built entry is disabled.
  function fillEngines(keep) {
    const ids = availableEngineIds(); if (keep && !ids.includes(keep) && engineInfo(keep)) ids.push(keep);
    if (engine.dataset.ids === ids.join('|')) return;
    engine.dataset.ids = ids.join('|');
    engine.replaceChildren(...engineOptions(ids).map((o) => el('option', { value: o.id, textContent: o.label, disabled: o.disabled })));
  }
  fillEngines(null);
  const retakeCount = el('input', { tip: 'Set how many spare tries to count in the price.', id: 'film-retakes', type: 'number', min: 0, max: 20, step: 1, value: 0 });
  const prompt = el('textarea', { tip: 'Describe in your own words what the shot shows.', id: 'film-prompt', rows: 3, maxLength: 2000, placeholder: 'Describe the shot (optional). Left empty, a plain prompt is made from the camera name and length.' }); prompt.setAttribute('aria-label', 'Prompt text');
  const estimate = el('p', { id: 'film-estimate', className: 'note' });
  const sizes = el('p', { id: 'film-sizes', className: 'note', textContent: `Drafts are ${DRAFT_SIZE.width} by ${DRAFT_SIZE.height} and approved shots are enlarged to ${ENLARGED_SIZE.width} by ${ENLARGED_SIZE.height}. The height is 544, not 540, because 960 by 544 is the size the video model's first stage works at.` });
  const engineNote = el('p', { id: 'film-engine-note', className: 'note', hidden: true });
  // Upscale option (export side). Plan and recipe only: nothing is run, nothing is read from a clip, nothing is sent.
  const upOn = el('input', { tip: 'Adds enlarging notes to the files for editing.', id: 'film-upscale-on', type: 'checkbox' });
  const upTarget = el('select', { tip: 'Choose how large the finished picture should be.', id: 'film-upscale-target' }); upTarget.setAttribute('aria-label', 'Upscale target size');
  for (const t of Object.values(UPSCALE_TARGETS)) upTarget.append(el('option', { value: t.id, textContent: t.label }));
  upTarget.value = DEFAULT_UPSCALE_TARGET;
  const upMethod = el('select', { tip: 'Choose which free tool would enlarge it.', id: 'film-upscale-method' }); upMethod.setAttribute('aria-label', 'Upscale method');
  for (const m of Object.values(UPSCALE_METHODS)) upMethod.append(el('option', { value: m.id, textContent: `${m.name} (${m.licence})` }));
  upMethod.value = DEFAULT_UPSCALE_METHOD;
  const upModel = el('select', { tip: 'Choose which enlarging model to note down.', id: 'film-upscale-model' }); upModel.setAttribute('aria-label', 'Upscale model');
  const upFps = el('input', { tip: 'Set how many pictures play each second.', id: 'film-upscale-fps', type: 'number', min: 1, max: 120, step: 'any', value: 30, size: 5 }); upFps.setAttribute('aria-label', 'Frame rate of the finished clip');
  const upNote = el('p', { id: 'film-upscale-note', className: 'note', role: 'status' }); upNote.setAttribute('aria-live', 'polite');
  const upRecipe = el('pre', { tip: 'The notes added to your edit files.', id: 'film-upscale-recipe', className: 'note', hidden: true, tabIndex: 0 });
  const upBox = el('div', { id: 'film-upscale-box', className: 'panel' },
    el('p', { className: 'note', textContent: `Upscale before export (a plan, not an upscaler). Shots are made small first and enlarged later. Tick the box to write a recipe into the Edit export files (EDL, OTIO, Final Cut XML) as notes. ${UPSCALE_LABEL}. The commands are for you to run on your own computer; only Apache-2.0, MIT and BSD tools are offered.` }),
    el('div', { className: 'bar' }, el('label', {}, upOn, ' Write an upscale recipe into the edit files')),
    el('div', { className: 'bar' }, el('label', { textContent: 'Target size ' }, upTarget), el('label', { textContent: 'Method ' }, upMethod), el('label', { textContent: 'Model ' }, upModel), el('label', { textContent: 'Frame rate ' }, upFps)),
    upNote, upRecipe);
  const cutLong = btn('film-cut-long', 'Cut into 15 s shots', 'Splits this long shot so each part can be made real.', { hidden: true });
  const make = btn('film-make-draft', 'Make draft', 'Makes a quick low-size version of this shot.'), approve = btn('film-approve', 'Approve', 'Marks this shot as good enough to keep.'), retake = btn('film-retake', 'Retake', 'Asks for another try of this shot.'), drop = btn('film-drop', 'Drop', 'Leaves this shot out of the film.');
  const missing = el('p', { id: 'film-send-missing', className: 'note' });
  // Alibaba route only: the clip file (name and size are checked, the file is not read or uploaded) and the public link to it.
  // Send route (Alibaba only): vace is the default and unchanged; videoedit (wan2.7-videoedit) has no control picker, takes 2 to 10 s and is priced per second by resolution.
  const sendEngine = el('select', { tip: 'Choose which way the clip is sent.', id: 'film-send-engine' }); sendEngine.setAttribute('aria-label', 'Alibaba send route');
  for (const id of SEND_ENGINES) sendEngine.append(el('option', { value: id, textContent: SEND_ENGINE_NAMES[id] }));
  const controlPick = el('select', { tip: 'Choose what the engine copies from your clip.', id: 'film-control' }); controlPick.setAttribute('aria-label', 'Control');
  for (const c of CONTROLS) controlPick.append(el('option', { value: c, textContent: c }));
  controlPick.value = CONTROL;
  const controlWhy = el('span', { id: 'film-control-why', className: 'note' });
  const resolutionPick = el('select', { tip: 'Choose how sharp the finished video is.', id: 'film-resolution' }); resolutionPick.setAttribute('aria-label', 'Resolution');
  let resolutionFor = '';   // the route the resolution list was last built for (videoedit: 720P and 1080P; wan30: 480P, 720P and 1080P, 480P first)
  const fillResolutions = (r) => { if (resolutionFor === r) return; resolutionFor = r; resolutionPick.replaceChildren(...resolutionsFor(r).map((v) => el('option', { value: v, textContent: v }))); resolutionPick.value = defaultResolutionFor(r); };
  fillResolutions(SEND_ENGINE_VIDEOEDIT);
  const resolutionLabel = el('label', { textContent: 'Resolution ' }, resolutionPick);
  const refImage = el('input', { tip: 'Paste a link to a picture showing the look.', id: 'film-ref-image', type: 'text', size: 50, autocomplete: 'off', spellcheck: false, placeholder: 'Optional: public https link to a .png, .jpg or .webp reference picture' }); refImage.setAttribute('aria-label', 'Reference picture link (optional)');
  const refLabel = el('label', { textContent: 'Reference picture (optional) ' }, refImage);
  const clipFile = el('input', { tip: 'Choose a clip to check its name and size.', id: 'film-clip-file', type: 'file', accept: 'video/mp4,.mp4,video/quicktime,.mov' }); clipFile.setAttribute('aria-label', 'Clip file (checked here, not uploaded)');
  const clipLink = el('input', { tip: 'Paste a public link to your clip.', id: 'film-clip-link', type: 'text', size: 50, autocomplete: 'off', spellcheck: false, placeholder: 'Press Upload clip, or paste a public link to the .mp4 clip' }); clipLink.setAttribute('aria-label', 'Public link to the clip');
  for (const box of [clipLink, refImage]) box.style.maxWidth = '100%';   // a 50 character box must not push the page sideways on a phone
  const upload = btn('film-upload', 'Upload clip', 'Sends your recorded clip to temporary storage for the engine.', { disabled: true }); upload.setAttribute('aria-describedby', 'film-upload-note');
  const uploadNote = el('p', { id: 'film-upload-note', className: 'note', role: 'status' }); uploadNote.setAttribute('aria-live', 'polite');
  const confirmText = el('p', { id: 'film-confirm-text', className: 'note' });
  const confirmCheck = el('input', { tip: 'Tick to agree before anything is sent.', id: 'film-confirm-check', type: 'checkbox' });
  const confirmPrice = el('p', { id: 'film-confirm-price', hidden: true }, el('strong'));   // a depth-guided send: the router's price, right above the tick
  const confirmBox = el('div', { id: 'film-confirm', hidden: true }, confirmText, confirmPrice, el('label', {}, confirmCheck, ' I have read this and want to send it.'));
  const stopBtn = btn('film-stop', 'Stop waiting', { hidden: true });
  stopBtn.dataset.tip = 'Stops waiting here without cancelling the job itself.';
  const taskNote = el('p', { id: 'film-task', className: 'note', role: 'status' }); taskNote.setAttribute('aria-live', 'polite');
  const resultNote = el('p', { tip: 'Tells you where the finished video is.', id: 'film-result', className: 'note', hidden: true, tabIndex: 0 });
  const playBtn = btn('film-result-play', 'Play on this page', 'Plays the finished video right here.', { hidden: true });
  const resultVideo = el('video', { id: 'film-result-video', controls: true, preload: 'none', hidden: true }); resultVideo.setAttribute('aria-label', 'Finished clip from the engine'); resultVideo.style.maxWidth = '100%';
  const lengthNote = el('p', { id: 'film-length-note', className: 'note' });
  const sendBox = el('div', { id: 'film-send-box', hidden: true },
    el('p', { className: 'note', textContent: 'Alibaba downloads the clip itself, so it needs a link it can reach. Press Upload clip to save the clip you just recorded in Alibaba\'s temporary storage (kept for 48 hours, under your own Alibaba key) and fill in the link below. No job is started until you press Make it real, read the estimate and tick the box. You can also save a clip yourself and paste a public https link here (anyone with such a link can see the clip). The file chosen below is only checked for its name and size; it is not read or sent. The clip must hold only this shot (this page cannot read its real length); the length limit is shown under Send route.' }),
    el('div', { className: 'bar' }, el('label', { textContent: 'Send route ' }, sendEngine), el('label', { textContent: 'Control ' }, controlPick), controlWhy, resolutionLabel), el('div', { className: 'bar' }, refLabel), lengthNote,
    el('div', { className: 'bar' }, el('label', { textContent: 'Clip file ' }, clipFile)),
    el('div', { className: 'bar' }, upload), uploadNote,
    el('div', { className: 'bar' }, el('label', { textContent: 'Public link to the clip ' }, clipLink)));
  // Shared by every engine that can send: the estimate and tick, the job line, and the finished clip.
  const saveResult = btn('film-result-save', 'Save clip', 'Saves the finished video to your computer.', { hidden: true });
  const h3Box = createH3Box({ onChange: () => { unstage(); draw(); } });
  const runBox = el('div', { id: 'film-run-box', hidden: true }, el('div', { className: 'bar' }, stopBtn), taskNote, resultNote, el('div', { className: 'bar' }, playBtn, saveResult, h3Box.link), resultVideo);
  const real = btn('film-real', 'Make it real', { className: 'primary', disabled: true }); real.setAttribute('aria-describedby', 'film-real-note film-send-missing');   // the one button: first press shows the estimate, the second (after the tick) sends
  real.dataset.tip = 'Shows the price first, then makes a realistic video.';
  const realNote = el('p', { id: 'film-real-note', className: 'note' });
  const framesBox = createFramesBox({ onChange: () => { unstage(); draw(); }, say: (ok, message) => tell(ok, message) });
  const depthBox = createDepthBox({ onChange: () => { unstage(); draw(); } });
  const credits = new Map();   // `shot#take` -> the credits Magic Hour said it charged
  // A paid video that is still being made, or finished and not yet in the Library, is remembered in this browser; this line shows it, whatever shot is picked.
  const keptNote = el('p', { id: 'film-kept-note', className: 'note', role: 'status' }); keptNote.setAttribute('aria-live', 'polite');
  const keptAgain = btn('film-kept-again', 'Check again', 'Asks whether the earlier video is ready now.'), keptForget = btn('film-kept-forget', 'Forget this video', 'Stops remembering this earlier video job.'), keptSave = btn('film-kept-save', 'Save the video to this computer', 'Downloads the finished earlier video.', { hidden: true });
  const keptMore = el('ul', { id: 'film-kept-more', className: 'note', hidden: true });
  const keptBox = el('div', { id: 'film-kept', hidden: true }, keptNote, el('div', { className: 'bar' }, keptAgain, keptSave, keptForget), keptMore);
  // "Check this shot": hand-written rules (./src/shotchecks.mjs) run on the selected shot. A failed 'block' result keeps sending off until it is fixed or the owner ticks "send anyway".
  const checksNote = el('p', { id: 'film-checks-summary', className: 'note', role: 'status' }); checksNote.setAttribute('aria-live', 'polite');
  const checksList = el('ul', { id: 'film-checks', className: 'shoot-list' }); checksList.setAttribute('aria-label', 'Check this shot');
  const overrideCheck = el('input', { tip: 'Tick to send even with warnings showing.', id: 'film-checks-override', type: 'checkbox' });
  const overrideBox = el('div', { id: 'film-checks-override-box', hidden: true }, el('label', {}, overrideCheck, ' Send anyway: I have read the problems above and want to send this shot as it is.'));
  let checks = [], checksKey = '', overrideFor = '';
  const checkBlocked = () => blockers(checks).length > 0 && !(overrideCheck.checked && overrideFor === checksKey);
  // The successor shot engine always sends with wan30 (no choice); the Alibaba vace shot engine chooses between vace and videoedit.
  const route = () => { const s = cur(); return s && s.engine === SUCCESSOR_ID ? SEND_ENGINE_WAN30 : (sendEngine.value === SEND_ENGINE_VIDEOEDIT ? SEND_ENGINE_VIDEOEDIT : DEFAULT_SEND_ENGINE); };
  const videoedit = (s) => s.engine === SEND_ENGINE && route() === SEND_ENGINE_VIDEOEDIT;   // videoedit applies only on the Alibaba shot engine
  const wan30 = (s) => s.engine === SUCCESSOR_ID && route() === SEND_ENGINE_WAN30;   // wan30 applies only on the successor test entry
  // Cutting a long shot can move the ids of later parts of the same camera: what this page holds for them moves too.
  function rekey(moved) {
    const changed = [...moved].filter(([from, to]) => from !== to); if (!changed.length) return;
    const to = new Map(changed), name = (key) => { const [id, take] = key.split('#'); return to.has(id) ? `${to.get(id)}#${take}` : key; };
    results = Object.fromEntries(Object.entries(results).map(([k, v]) => [name(k), v]));
    for (const map of [credits, held, h3Results]) { const rows = [...map].map(([k, v]) => [name(k), v]); map.clear(); for (const [k, v] of rows) map.set(k, v); }
    const kept = [...inLibrary].map(name); inLibrary.clear(); for (const k of kept) inLibrary.add(k);
    const checked = [...clipResults].map(([k, v]) => [to.get(k) ?? k, v]); clipResults.clear(); for (const [k, v] of checked) clipResults.set(k, v);
  }
  function drawChecks(s) {
    try { checks = runShotChecks({ world: world(), shot: s, engine: s.engine, ...(videoedit(s) ? { maxClipSeconds: VIDEOEDIT.maxSeconds, engineName: VIDEOEDIT.model } : {}) }); } catch (e) { checks = [{ ok: false, rule: 'checker', severity: 'block', message: `The checker could not run (${e.message}).` }]; }
    const key = `${s.id}|${s.engine}|${blockers(checks).map((c) => `${c.rule}:${c.message}`).join('|')}`;
    if (key !== checksKey) { checksKey = key; overrideCheck.checked = false; overrideFor = ''; }   // any change to the problems takes the override back
    checksList.replaceChildren(...checks.map((c) => { const li = el('li', { textContent: `${c.ok ? 'OK' : (c.severity === 'block' ? 'Fix first' : 'Warning')}: ${c.message}` }); li.dataset.rule = c.rule; li.dataset.ok = String(c.ok); li.dataset.severity = c.severity; return li; }));
    checksNote.textContent = `Check this shot: ${summariseChecks(checks)}`;
    cutLong.hidden = !isLong(s); cutLong.disabled = sending || !!active();
    overrideBox.hidden = blockers(checks).length === 0;
    root.dataset.checksBlocked = String(blockers(checks).length);
  }
  overrideCheck.addEventListener('change', () => { overrideFor = overrideCheck.checked ? checksKey : ''; draw(); });
  // "Check this clip": the automatic clip check (./src/clipcheck.mjs) on a returned or imported clip, against the selected shot. Advice only: it never starts, stops or unlocks a send, and the upload guard is untouched.
  const clipNote = el('p', { id: 'film-clipcheck-summary', className: 'note', role: 'status' }); clipNote.setAttribute('aria-live', 'polite');
  const clipList = el('ul', { id: 'film-clipcheck', className: 'shoot-list' }); clipList.setAttribute('aria-label', 'Check this clip');
  const clipRecorded = btn('film-clipcheck-recorded', 'Check the recorded clip', 'Looks for problems in the clip you just recorded.', { disabled: true });
  const clipPick = el('input', { tip: 'Choose a clip to check on this device.', id: 'film-clipcheck-file', type: 'file', accept: 'video/mp4,video/webm,.mp4,.webm' }); clipPick.setAttribute('aria-label', 'Clip file to check (read on this device, not uploaded)');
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
  async function runClipCheck(blob, name, wholeShoot = false, forShot = null, expected = null) {
    const s = forShot ?? cur(); if (!s || clipBusy) return;
    clipBusy = true; draw();
    try {
      const data = await readClip(blob);
      clipResults.set(s.id, { name, results: checkClip({ clip: data, expected: { ...expectedFromShot({ world: world(), shot: s, wholeShoot }), ...(expected ?? {}) } }) });
      tell(true, `Checked "${name}" against ${wholeShoot ? 'the whole shoot (the recorder saves every shot in one clip)' : s.cameraName}.`);
    } catch (e) { tell(false, `The clip could not be checked (${e.message}).`); }
    finally { clipBusy = false; draw(); }
  }
  clipRecorded.addEventListener('click', () => { if (lastClip) runClipCheck(lastClip.blob, String(lastClip.name).slice(0, 60), true); });
  clipPick.addEventListener('change', () => { const f = clipPick.files && clipPick.files[0]; if (f) runClipCheck(f, String(f.name).slice(0, 60)); clipPick.value = ''; });
  const takesList = el('ul', { id: 'film-takes', className: 'shoot-list' }); takesList.setAttribute('aria-label', 'Takes of this shot');
  const out = el('pre', { tip: 'The full details prepared for this shot.', id: 'film-package', className: 'note', hidden: true, tabIndex: 0 });
  const detail = el('div', { id: 'film-detail' },
    el('div', { className: 'bar' }, el('label', { textContent: 'Engine ' }, engine), el('label', { textContent: 'Retakes you expect ' }, retakeCount)),
    el('label', { textContent: 'Prompt text ' }, prompt), engineNote, estimate,
    checksNote, checksList, el('div', { className: 'bar' }, cutLong), overrideBox,
    framesBox.node, h3Box.node, depthBox.node, confirmBox, el('div', { className: 'bar' }, real), realNote, missing, runBox,
    el('div', { className: 'bar' }, make, approve, retake, drop), clipBox, takesList, sendBox, out);
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Film: shots to finished video' }),
    el('p', { className: 'note', textContent: 'One shot per camera, or one per cut once there is a cut list. Press Make it real to see the estimate. Tick the box and press it again to send; nothing goes to an engine before that. Every send needs both; a failed send is not counted. Make draft only builds the package.' }),
    keptBox, list, detail, sizes, upBox, status));

  const cur = () => shots.find((s) => s.id === selected) ?? null;
  const replace = (s) => { shots = shots.map((x) => (x.id === s.id ? s : x)); };
  const sentWith = (shotId, take, engineId) => { const s = shots.find((x) => x.id === shotId); if (s) replace(markSent(s, take, engineId)); };   // the take list names what was really sent
  let notHere = false;
  const startEngine = () => newShotEngine(notHere);
  // MiniMax H3 was refused: a shot whose engine the page chose moves to Wan 2.2; a hand-picked one stays. Answers the one line to show. Nothing is sent.
  function refusedHere(shotId, unsent = true) {
    notHere = true; h3Box.block(); Promise.resolve(app.keepPut(H3_NOT_HERE_NAME, '1')).catch(() => {});
    const s = shots.find((x) => x.id === shotId), next = afterH3Refusal(s, { unsent });
    if (!next) return H3_TERRITORY_REFUSED;
    replace(next); pkg = null; unstage();
    return H3_SWITCH_LINE;
  }
  function sync() {
    const first = shots.length === 0;
    const had = new Set(shots.map((s) => s.id));
    shots = shotsFromWorld(world(), shots, startEngine()).map((s) => (had.has(s.id) ? s : { ...s, auto: true }));
    if (!shots.some((s) => s.id === selected)) { selected = shots[0]?.id ?? null; pkg = null; }
    if (first && shots.length > 0 && keptLoaded) {
      if (kept !== null && keptIsFor(kept, world())) { const r = applyKept(kept, world(), shots); shots = r.shots; lastText = kept; if (r.restored) tell(true, `Brought back ${r.restored} shot state${r.restored === 1 ? '' : 's'} saved on this device.`); }
      else if (kept !== null) forget();   // stored states belong to another world
    }
    if (shots.length > 0) syncedKey = worldKey(world());
  }
  function draw() {
    list.replaceChildren(...shots.map((s) => {
      const b = btn(`film-select-${s.id}`, `${s.cameraName}: ${s.seconds} s, ${s.status}${s.takes.length ? `, ${s.takes.length} take${s.takes.length === 1 ? '' : 's'}` : ''}`, `Opens the shot from ${s.cameraName}.`); b.dataset.id = s.id; b.dataset.status = s.status; b.setAttribute('aria-pressed', String(s.id === selected));
      return el('li', {}, b);
    }));
    persist();
    root.dataset.shots = String(shots.length);
    root.dataset.clipName = clip && typeof clip.name === 'string' && clip.name ? clip.name : (lastClip && typeof lastClip.name === 'string' ? lastClip.name : '');   // the clip file the owner chose, else the one the recorder just made: the Edit export names it in the files
    root.dataset.dropped = JSON.stringify(shots.filter((x) => x.status === 'dropped').map((x) => x.dropKey ?? x.cameraId));
    document.dispatchEvent(new CustomEvent('syok-film-changed'));
    const s = cur();
    detail.hidden = !s; upBox.hidden = !s;
    drawKept();
    if (!s) { root.dataset.upscale = ''; root.dataset.upscaleOk = ''; }
    root.dataset.selected = s?.id ?? ''; root.dataset.status = s?.status ?? '';
    if (!s) return;
    fillEngines(s.engine); engine.value = s.engine; engine.disabled = !(s.status === 'draft' || s.status === 'retaken');
    const info = engineInfo(s.engine); engineNote.textContent = info && info.uiNote ? info.uiNote : ''; engineNote.hidden = !engineNote.textContent;
    if (document.activeElement !== prompt) prompt.value = s.prompt;
    for (const [b, a] of [[make, 'make_draft'], [approve, 'approve'], [retake, 'retake'], [drop, 'drop']]) b.disabled = !canDo(s, a);
    if (depthEngine(s.engine)) depthBox.show(s.engine);
    try {
      if (depthEngine(s.engine)) {
        const info = depthBox.libraryClip() ?? shotClipFor(s) ?? undefined;
        const v = adapterFor(s.engine).estimate(s, { resolution: depthBox.resolution(), clip: info });
        // "About" is the page's own figure; once the router has measured the file, its figure replaces it.
        const q = quote?.shotId === s.id ? quote : null, usdNow = q ? q.usd : v.usd;
        const first = q ? `US$${q.usd.toFixed(2)}, your router's price for the file it measured (${Math.round(q.measured.seconds * 100) / 100} s, ${q.measured.width} by ${q.measured.height}). An estimate, not a bill.` : v.text;
        estimate.textContent = `${first}${retakes ? ` With ${retakes} retake${retakes === 1 ? '' : 's'}: about US$${(usdNow * (1 + retakes)).toFixed(2)}.` : ''} ${ESTIMATE_EXPLAIN}`;
        estimate.dataset.label = ESTIMATE_LABEL;
      }
      else if (h3Engine(s.engine)) {
        h3Box.show(s.engine);
        const v = adapterFor(s.engine).estimate(s, { resolution: h3Box.resolution(), retakes });
        estimate.textContent = `${v.text} ${ESTIMATE_EXPLAIN}`; estimate.dataset.label = v.label;
      }
      else if (wan30(s)) { fillResolutions(SEND_ENGINE_WAN30); const v = successorEstimate({ seconds: s.seconds, resolution: resolutionPick.value, retakes }); estimate.textContent = `US$${v.lowUsd.toFixed(2)} for ${v.billedSeconds} billed s of drafts at ${v.resolution} (${ESTIMATE_LABEL}). ${SUCCESSOR_RATE_NOTE} ${v.note} ${ESTIMATE_EXPLAIN}`; estimate.dataset.label = v.label; }
      else if (videoedit(s)) { fillResolutions(SEND_ENGINE_VIDEOEDIT); const v = videoeditEstimate({ seconds: s.seconds, resolution: resolutionPick.value, retakes }); estimate.textContent = `US$${v.lowUsd.toFixed(2)} for ${v.billedSeconds} billed s of drafts at ${v.resolution} (${ESTIMATE_LABEL}). ${RATE_NOTE} ${ESTIMATE_EXPLAIN}`; estimate.dataset.label = v.label; }
      else if (s.engine === MODAL_ID || wanEngine(s.engine)) {
        const e = estimateCost({ seconds: s.seconds, engine: s.engine, retakes });
        estimate.textContent = e.allowed ? `${usd(e.lowUsd)} to ${usd(e.highUsd)} for ${1 + retakes} run${retakes ? 's' : ''} (${ESTIMATE_LABEL}). ${e.notes.slice(1).join(' ')} ${ESTIMATE_EXPLAIN}` : `Not possible with this engine. ${e.notes.slice(1).join(' ')}`;
        estimate.dataset.label = e.label;
      }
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
      const b = btn(`film-pick-${t.n}`, t.picked ? 'Picked (press to clear)' : 'Mark as pick', `Chooses or unchooses take ${t.n} as the best one.`); b.dataset.n = String(t.n); b.setAttribute('aria-pressed', String(t.picked));
      const li = el('li', { className: 'bar' }, el('span', { textContent: `Take ${t.n}: ${engineInfo(t.engine)?.name ?? t.engine}, ${t.status}${t.prompt ? `, "${t.prompt.slice(0, 60)}"` : ''}${t.picked ? ' (pick)' : ''}` }), b);
      li.dataset.n = String(t.n); li.dataset.picked = String(t.picked); return li;
    }));
    if (!rows.length) takesList.append(el('li', { className: 'note', textContent: 'No takes yet.' }));
  }
  takesList.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-n]'), s = cur(); if (!b || !s) return;
    try { const n = Number(b.dataset.n); replace(setPick(s, s.pick === n ? null : n)); draw(); } catch (err) { tell(false, err.message); }
  });
  // ---- sending ----
  // quote: the router's price and confirm token for exactly the staged depth request. Whatever takes the tick back drops it too.
  let quote = null, quoteTimer = null;
  const unstage = () => { staged = null; quote = null; clearTimeout(quoteTimer); gate.unstage(); confirmCheck.checked = false; confirmBox.hidden = true; };
  const active = () => task && !isTerminal(task);
  const signedIn = () => { const b = bridge(); return !b || typeof b.signedIn !== 'function' || b.signedIn(); };
  const cameraOf = (s) => (world().layers?.shoot?.items ?? []).find((i) => i.kind === 'camera' && i.id === s.cameraId) ?? null;
  // The request this shot would send now, or a thrown plain sentence. Alibaba routes take the clip link and their pickers; Modal takes the two pictures.
  function requestFor(s) {
    const a = adapterFor(s.engine, route()); if (!a) throw new Error(`Nothing can be sent with this engine. ${buildJobPackage(s).send.missing.join(' ')}`);
    const pkg = buildJobPackage(s, { world: world() });
    if (a.depth) return a.buildRequest(s, { ...depthContext(s), pkg });
    if (a.h3) return a.buildRequest(s, { pkg, ...framesBox.pictures(s.id), resolution: h3Box.resolution(), connected: h3Box.connected(a.id), ...h3Box.terms() });
    if (a.id === MODAL_ID || a.wan) return a.buildRequest(s, { pkg, ...framesBox.pictures(s.id), aspect: cameraOf(s)?.aspect, resolution: framesBox.resolution(), length: framesBox.wanLength() });
    return a.buildRequest(s, { pkg, link: clipLink.value, control: controlPick.value, resolution: resolutionPick.value, refImage: refImage.value });
  }
  // What stops a send of this shot, apart from the estimate and the tick. [] = it may be reviewed.
  function problemsFor(s) {
    const a = adapterFor(s.engine, route()); if (!a) return buildJobPackage(s).send.missing;
    const problems = [...a.canSend(a.depth ? { ...depthContext(s), pkg: buildJobPackage(s, { world: world() }) } : { shot: s, clip, link: clipLink.value, ...framesBox.pictures(s.id), ...(a.h3 ? { signedIn: signedIn(), connected: h3Box.connected(a.id), ...h3Box.terms() } : {}) }).reasons];
    if (results[`${s.id}#${s.takes.length}`]) problems.push('This take already has its result. Retake it and make a new draft to send again.');
    return problems;
  }
  // ---- the depth-guided engines: the clip is this shot (recorded here) or a video from the Library ----
  const shotClips = new Map();   // shot id -> { key, blob, from: 'shot', type, bytes, seconds, width, height }
  const shotClipFor = (s) => { const c = shotClips.get(s.id); return c && c.key === shotKey(s) ? c : null; };
  function depthContext(s) {
    const lib = depthBox.libraryClip();
    return { shot: s, signedIn: signedIn(), offered: depthBox.offered(), clip: lib ?? shotClipFor(s), fromShot: !lib, clipTags: lib?.tags, look: depthBox.look(), resolution: depthBox.resolution() };
  }
  // ---- a paid job is remembered until its video is in the Library (Modal and the depth-guided engines: their video is gone if the page forgets the job) ----
  const keeps = (engineId) => engineId === MODAL_ID || WAN_IDS.includes(engineId) || DEPTH_IDS.includes(engineId) || H3_IDS.includes(engineId);
  const held = new Map();        // `shot#take` -> the finished video's bytes, in this page only
  let keptJob = null, resumed = '', delivering = '';
  let others = [];   // the other remembered videos: `keptJob` is the one the buttons act on
  const storedJobs = async () => readJobs(await app.keepGet(JOB_KEY), [MODAL_ID, ...WAN_IDS, ...DEPTH_IDS, ...H3_IDS]);
  async function writeJobs(list) { others = list.filter((j) => !sameJob(j, keptJob)); await app.keepPut(JOB_KEY, jobsText(list)); }
  async function rememberJob(rec, was = rec) { const list = putJob(await storedJobs(), rec, was); keptJob = rec; await writeJobs(list); }
  async function unremember(was) {   // only this one: other jobs, and other tabs' jobs, stay
    if (sameJob(keptJob, was)) keptJob = null;   // at once: the screen is drawn again before the browser's store has answered
    others = dropJob(others, was);
    const list = await storedJobs();
    if (list.some((j) => sameJob(j, was))) await writeJobs(dropJob(list, was));
  }
  const forgetJob = (job) => unremember({ job });
  const forgetPending = (requestId) => unremember({ requestId });
  function refuseIfWaiting(list, shotId) {
    const line = sendRefusal(list, shotId); if (!line) return;
    keptJob = list.find((j) => j.shotId === shotId) ?? keptJob ?? list.at(-1); others = list.filter((j) => !sameJob(j, keptJob));
    throw new Error(line);
  }
  const watching = () => !!(keptJob && ((task && task.job && !isTerminal(task) && task.provider) || (delivering && delivering === keptJob.job)));
  function drawMore() {
    keptMore.replaceChildren(...others.map((j, i) => {
      const show = btn(`film-kept-show-${i}`, 'Show this one', 'Shows the buttons for this other video.', { disabled: watching() || sending });
      show.addEventListener('click', () => { const at = others.indexOf(j); if (at < 0) return; others.splice(at, 1, ...(keptJob ? [keptJob] : [])); keptJob = j; draw(); });
      return el('li', {}, `Also waiting: "${j.title}" from ${adapterFor(j.engine).provider}. `, show);
    }));
    keptMore.hidden = !others.length;
  }
  function drawKept() {
    if (!keptJob && others.length && !sending && !delivering) keptJob = others.pop();
    drawMore();
    const unanswered = !!keptJob && !keptJob.job;   // sent (or about to be) and no job code yet
    keptBox.hidden = !keptJob || (unanswered && sending) || (watching() && resumed !== keptJob.job);
    keptAgain.disabled = sending;
    if (!keptJob) return;
    const busy = watching(), a = adapterFor(keptJob.engine);
    keptNote.textContent = unanswered ? `It may have started: no answer arrived about "${keptJob.title}" (sent to your router for ${a.provider}). Check again asks your router about this same request, so it can never make a second video. If your router never got the first message, this starts that one video at the price you confirmed.`
      : busy ? `${a.provider} is still working on "${keptJob.title}". ${app.lasting() ? 'You can close this page and come back.' : 'Keep this page open: this browser cannot remember the job.'}`
      : `A video for "${keptJob.title}" from ${a.provider} is not in your Library yet. It may be finished, or still being made.`;
    keptAgain.hidden = busy; keptForget.hidden = !!delivering && delivering === keptJob.job; keptSave.hidden = !held.has(`${keptJob.shotId}#${keptJob.take}`);
  }
  function resume(rec) {
    if (sending || active() || delivering) return;
    if (!rec.job) { keptJob = rec; draw(); return; }   // no job code yet: it is asked for only when Check again is pressed
    const a = adapterFor(rec.engine); keptJob = rec; resumed = rec.job;
    task = { ...createTask({ shotId: rec.shotId, take: rec.take, taskId: rec.job, now: Date.now() }), job: rec.job, provider: a.provider };
    poll(task, a, { shotId: rec.shotId, take: rec.take, prompt: rec.prompt, resolution: rec.resolution, aspect: rec.aspect, duration: rec.duration });
    draw();
  }
  keptAgain.addEventListener('click', () => { if (keptJob?.job) resume(keptJob); else if (keptJob) checkAgain(keptJob); });
  keptForget.addEventListener('click', async () => {
    const j = keptJob; if (!j) return;
    if (j.job && task && task.job === j.job) { task = cancelTask(task); clearTimeout(timer); }
    await (j.job ? forgetJob(j.job) : forgetPending(j.requestId));
    tell(true, 'Forgotten here. If the engine is still working, it finishes and charges your account as usual; its own site then has the video.'); draw();
  });
  keptSave.addEventListener('click', () => {
    const blob = keptJob && held.get(`${keptJob.shotId}#${keptJob.take}`); if (!blob) return;
    const url = URL.createObjectURL(blob), a = el('a', { tip: 'Saves the finished video.', href: url, download: 'Finished clip.mp4' }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 20000);
  });
  // A finished video from Modal (it came as data), a depth-guided engine (fetched through the router) or MiniMax H3 (a link on the service's file host, or on the person's own Modal a copy made into their storage first): show it, check it, keep it in the Library.
  async function deliver(a, request, done) {
    const key = `${done.shotId}#${done.take}`;
    const mine = keptJob && keptJob.job === done.job ? keptJob : null;
    delivering = done.job; draw();
    try {
      let blob = null;
      if (a.depth) {
        const still = (await storedJobs()).some((j) => sameJob(j, mine));
        if (mine && app.lasting() && !still) { keptJob = null; tell(true, 'Another tab already brought this video to your Library.'); return; }
        blob = await depthBox.finishedVideo(bridge(), done.job);
      } else if (a.savesToStorage) {   // one copy per finished job: a second try to download reuses the link
        let url = results[key]?.url;
        if (!h3IsLink(url)) { url = await h3Box.save(bridge(), done.job); results = { ...results, [key]: { ...results[key], url } }; }
        blob = await h3Box.download(url);
      } else if (a.h3) blob = await h3Box.download(done.resultUrl);
      else if (isDataClip(done.resultUrl)) blob = clipBlob(done.resultUrl);
      else { await forgetJob(done.job); return; }   // a plain link: the page may not read it, so it is only shown
      blob = await markAi(blob);   // every copy of an engine's video says in its file that AI made it
      held.set(key, blob);
      const s = shots.find((x) => x.id === done.shotId);
      let checked = null;   // the clip check says its piece first, so what happened to the video is the line that stays
      if (s) { const size = a.depth || a.h3 ? null : a.frameSize?.(request); checked = Promise.resolve(runClipCheck(blob, 'Finished clip', false, s, size ? { seconds: request.duration, aspect: size[0] / size[1] } : a.h3 ? { seconds: request.duration } : null)).catch(() => {}); }
      try {
        const rec = finishedRecord(mine ?? { engine: a.id, title: s?.cameraName ?? 'Shot', prompt: request.prompt, resolution: request.resolution }, a.label);
        await keepClip(libraryStore, { ...rec, blob });
        inLibrary.add(key);
        await forgetJob(done.job);
        await checked;
        tell(true, `${a.provider} finished the video. It is in your Library as "${rec.title}".`);
      } catch (e) { await checked; tell(false, `The video is finished and here, but the Library could not keep it: ${e.message} Save it to your computer.`); }
    } catch (e) {
      let refused = a.refusal?.(e) ?? '';
      if (refused) refused = refusedHere(done.shotId, false);   // saving is only refused for the country
      const open = !a.savesToStorage || h3IsLink(results[key]?.url);   // a Modal video has no link until it is in the person's storage
      tell(false, refused || (a.h3 ? `${a.provider} finished the video, but this page could not bring it in: ${e.message} ${open ? `Use "Open the finished MiniMax H3 video" and save it soon${mine ? ', or press Check again' : ''}.` : 'Press Check again (above the shot list) soon.'}`
        : `The video is finished but could not be brought here yet: ${e.message} Press Check again.`));
    }
    finally { delivering = ''; draw(); }
  }

  async function readLibrary() {
    try { const c = await libraryChoices(libraryStore); depthBox.setLibrary(c); framesBox.setLibrary(c.pictures); draw(); } catch { /* no Library in this browser: the pickers stay empty */ }
  }
  document.addEventListener('syok:library', readLibrary);
  window.addEventListener('focus', () => { const s = cur(); if (s && h3Engine(s.engine) && h3Box.asked(s.engine)) h3Box.ask(bridge(), s.engine); });   // a key saved in another tab is picked up on return
  window.addEventListener('focus', () => { const s = cur(); if (s && depthEngine(s.engine)) depthBox.ask(bridge()); });   // a key added in another tab is picked up on return

  let sending = false, realBusy = false, askedFor = '';
  function drawSend(s) {
    const w30 = s.engine === SUCCESSOR_ID, alibaba = s.engine === SEND_ENGINE || w30;   // both Alibaba shot engines have a send box; the successor one is the test entry
    const modal = s.engine === MODAL_ID || !!wanEngine(s.engine), depth = !!depthEngine(s.engine), h3 = !!h3Engine(s.engine), sendable = alibaba || modal || depth || h3;
    sendBox.hidden = !alibaba;
    runBox.hidden = !sendable;
    framesBox.node.hidden = !modal && !h3; framesBox.forEngine(s.engine); framesBox.show(s.id);
    h3Box.node.hidden = !h3; if (h3) h3Box.show(s.engine);
    depthBox.node.hidden = !depth;
    const picking = `${s.engine}|${s.auto ? 'page' : 'hand'}`;
    if (askedFor !== picking) {   // once per pick: read what the Library holds, and ask the router what it offers (neither starts anything)
      askedFor = picking;
      if (modal || depth || h3) readLibrary();
      if (h3 && !s.auto) h3Box.ask(bridge(), s.engine);   // an engine the page chose itself asks nothing until Make it real is pressed
      if (depth) depthBox.ask(bridge());
    }
    for (const o of sendEngine.options) o.disabled = o.value === SEND_ENGINE_WAN30 ? !w30 : w30;   // wan30 only for the successor entry; the other two only for the vace entry
    if (w30) sendEngine.value = SEND_ENGINE_WAN30; else if (sendEngine.value === SEND_ENGINE_WAN30) sendEngine.value = DEFAULT_SEND_ENGINE;
    sendEngine.disabled = w30;
    const ve = route() === SEND_ENGINE_VIDEOEDIT || w30, why = controlDisabledReason(route());
    if (alibaba) fillResolutions(route() === SEND_ENGINE_WAN30 ? SEND_ENGINE_WAN30 : SEND_ENGINE_VIDEOEDIT);
    controlPick.disabled = ve; controlWhy.textContent = why; resolutionLabel.hidden = !ve; resolutionLabel.style.display = ve ? '' : 'none'; refLabel.hidden = !ve; refLabel.style.display = ve ? '' : 'none';   // the page's label rule would otherwise beat the hidden attribute
    lengthNote.textContent = `Longest shot for this route: ${maxSecondsFor(route())} s${ve ? ` (shortest ${minSecondsFor(route())} s)` : ''}.${w30 ? ` ${SUCCESSOR_RATE_NOTE} This route has never been run.` : (ve ? ` ${RATE_NOTE}` : '')}`;
    root.dataset.sendEngine = modal ? 'modal' : depth || h3 ? s.engine : route();
    root.dataset.sends = String(gate.state().used);
    const running = sending || active();
    if (staged && staged.shotId !== s.id) unstage();
    let off = '', reviewable = false;
    if (!sendable) { off = `Missing: ${buildJobPackage(s).send.missing.join(' ')}`; unstage(); }
    else {
      const problems = problemsFor(s);
      reviewable = problems.length === 0 && !running;   // nothing but the estimate and the tick is missing
      if (problems.length) { off = `Missing: ${problems.join(' ')}`; unstage(); }
      else if (running) off = 'A send is running. Wait for it to finish or press Stop waiting.';
      else if (!gate.state().confirmed) off = staged ? 'Missing: tick the confirm box, then press "Make it real" again to send.' : 'Missing: press "Make it real", read the estimate and tick the confirm box.';
      else if (checkBlocked()) off = 'Check this shot found a problem to fix first (see the list above), or tick "Send anyway".';
    }
    const locked = s.status !== 'draft' && s.status !== 'retaken';
    const ready = staged !== null && off === '' && !realBusy && !locked;
    // With the estimate on screen the button sends, so it works only once ticked; before that it prepares the shot.
    real.disabled = staged !== null ? !ready : !sendable || running || realBusy || locked;
    realNote.hidden = staged !== null;
    realNote.textContent = !sendable ? `Make it real cannot use this engine: ${buildJobPackage(s).send.missing.join(' ')} Pick another under Engine.`
      : locked ? `This shot is ${s.status}, so it is not sent again. Pick another shot.`
      : wanEngine(s.engine) ? 'The first press draws this shot\'s first frame.'
      : modal ? 'The first press draws this shot\'s first and last frame.'
      : h3 ? 'The first press checks your key and draws this shot\'s frames. Nothing is sent to MiniMax H3.'
      : depth ? 'The first press records this shot only, or takes the Library video you chose, lends it to your router and asks for the price. Nothing goes to the engine.'
      : 'The first press records this shot only and saves it in Alibaba\'s temporary storage for 48 hours under your own Alibaba key (no charge, no job).';
    if (alibaba) drawUpload();
    real.setAttribute('aria-disabled', String(real.disabled));
    missing.textContent = ready ? 'Ready: this exact request was confirmed. Pressing Make it real sends it once.' : `Nothing is sent yet. ${off}`;
    root.dataset.sendReady = String(ready);
    root.dataset.reviewable = String(reviewable);
    const t = task && task.shotId === s.id ? task : null;
    stopBtn.hidden = !active();
    taskNote.textContent = taskLine(t);
    root.dataset.task = t ? t.state : '';
    const now = `${s.id}#${s.takes.length}`;
    if (results[now]) drawResult(results[now], now);
    else drawResult(t && t.state === 'done' ? results[resultKey(t)] : null, t ? resultKey(t) : '');
  }
  // The finished clip. A link plays from its own host, a clip that came as data plays from memory; either way only when Play is pressed.
  let resultUrl = '', localUrl = '';
  const h3Results = new Map();   // `shot#take` -> the service that made this MiniMax H3 result
  const inLibrary = new Set();   // `shot#take` whose finished video the Library took
  const clipBlob = (url) => { const bin = atob(url.slice(url.indexOf(',') + 1)), bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new Blob([markAiBytes(bytes) ?? bytes], { type: 'video/mp4' }); };
  // A result is a public link, a clip that came as data, or (depth-guided engines) bytes this page fetched: `held:shot#take`.
  const inPage = (url) => isDataClip(url) || url.startsWith('held:');
  const localAddress = () => { if (!localUrl) localUrl = URL.createObjectURL(resultUrl.startsWith('held:') ? held.get(resultUrl.slice(5)) : clipBlob(resultUrl)); return localUrl; };
  function drawResult(r, key) {
    const url = r ? String(r.url) : '', data = isDataClip(url), depthDone = url === DEPTH_DONE, mine = depthDone ? held.get(key) : null;
    const kept_ = inLibrary.has(key) ? ' It is also kept in this browser\'s Library; press Save clip for a copy on your device.' : ' Press Save clip for a copy on your device.';
    resultNote.hidden = !r;
    const h3Done = r && h3Results.has(key) ? h3Results.get(key) : null, got = h3Done ? held.get(key) : null;
    const h3Link = h3Done && h3IsLink(url);
    h3Box.link.hidden = !h3Link; if (h3Link) h3Box.link.href = url; else h3Box.link.removeAttribute('href');
    const charged = credits.has(key) ? ` Magic Hour charged ${credits.get(key)} credits.` : '';
    resultNote.textContent = !r ? '' : h3Done ? (got ? `Finished MiniMax H3 clip from your ${h3Done} account (${(got.size / 1048576).toFixed(1)} MB).${charged}${kept_}` : `Finished MiniMax H3 video on your ${h3Done} account.${charged} It is not on this page: ${h3Link ? 'open the link and save it soon' : 'press Check again (above the shot list) soon'}.`) : data ? `Finished clip from your Modal account (${(dataClipBytes(url) / 1048576).toFixed(1)} MB).${kept_}`
      : depthDone ? (mine ? `Finished clip from your own engine account (${(mine.size / 1048576).toFixed(1)} MB).${kept_}` : 'The engine says the clip is finished; it is not on this page yet.')
      : `Finished clip link (Alibaba keeps it for about 24 hours, so save it soon): ${url}`;
    const next = got ? `held:${key}` : data || url.toLowerCase().startsWith('https:') ? url : mine ? `held:${key}` : '';
    if (next !== resultUrl) {
      if (localUrl) URL.revokeObjectURL(localUrl);
      localUrl = ''; resultUrl = next; resultVideo.removeAttribute('src'); resultVideo.hidden = true;
    }
    resultVideo.dataset.url = inPage(next) ? 'data' : next;
    playBtn.hidden = !next || !resultVideo.hidden;
    saveResult.hidden = !inPage(next);
  }
  playBtn.addEventListener('click', () => { if (!resultUrl) return; resultVideo.src = inPage(resultUrl) ? localAddress() : resultUrl; resultVideo.hidden = false; playBtn.hidden = true; });
  saveResult.addEventListener('click', () => { if (!inPage(resultUrl)) return; const a = el('a', { tip: 'Saves the finished video.', href: localAddress(), download: 'Finished clip.mp4' }); document.body.append(a); a.click(); a.remove(); });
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
    let done = false;
    try {
      const head = new Uint8Array(await lastClip.blob.slice(0, 12).arrayBuffer());
      const bad = checkStage({ type: lastClip.blob.type, bytes: lastClip.blob.size, head }, route());
      if (bad) throw new Error(bad);
      const staged = parseStage(await b.api(call.path, call.init));
      clipLink.value = staged.url; unstage();
      done = true;
      tell(true, `Clip saved in Alibaba's temporary storage for ${staged.expiresHours} hours under your own Alibaba key, and the link is filled in below. Nothing was sent to an engine; press Make it real when ready.`);
    } catch (e) { tell(false, stageErrorMessage(e)); }
    finally { uploading = false; draw(); }
    return done;
  }
  const sleep = (ms) => new Promise((go) => { timer = setTimeout(go, ms); });
  // A job reached its end: record the result (or take the failed send off the count), tell the person, check and keep the clip.
  function finish(a, request) {
    const done = { ...task };
    if (done.state === 'done') {
      try { results = addResult(results, done); } catch { /* already recorded */ }
      if (a.h3) h3Results.set(resultKey(done), h3Engine(a.id).service);
      if (a.h3 && Number.isFinite(done.credits)) credits.set(resultKey(done), done.credits);
    } else {
      gate.failed(); writeUsed(gate.state().used);
      if (done.reason === 'engine' && keptJob && keptJob.job === done.job) forgetJob(done.job);   // the engine itself said no: nothing is left to bring in
    }
    announce(done.state === 'done' ? 'Succeeded' : 'Failed', done.state === 'done' ? shownEstimate : `${shownEstimate}. ${done.error || 'The job was stopped.'}`);
    tell(done.state === 'done', done.state === 'done' ? `${a.provider} finished the clip.` : (done.error || 'The job was stopped.'));
    if (done.state === 'done' && keeps(a.id)) deliver(a, request, done);
  }
  async function poll(mine, a, request) {
    const ms = Math.min(30000, Math.max(50, Number(root.dataset.pollMs) || POLL_MS));
    while (task && task.taskId === mine.taskId && !isTerminal(task)) {
      await sleep(ms);
      if (!task || task.taskId !== mine.taskId || isTerminal(task)) break;
      let answer = null, failure = null;
      try { const call = a.pollCall(task); answer = a.parseStatus(await bridge().api(call.path, call.init)); } catch (e) { failure = e; }
      if (!task || task.taskId !== mine.taskId || isTerminal(task)) break;   // stopped (or replaced) while the call was in flight: a stopped task stays stopped and its message is not overwritten
      if (failure && a.stopped?.(failure)) task = { ...task, state: 'failed', error: refusedHere(task.shotId, false), reason: 'territory' };   // nothing more is asked; the job stays remembered
      else if (failure && a.finalError(failure)) task = { ...task, state: 'failed', error: `${a.h3 ? `${a.provider}: ` : ''}${failure.message}`, reason: 'engine' };
      else task = failure ? applyPollError(task, failure.message || 'no answer', Date.now(), a.pollOptions) : applyPoll(task, answer, Date.now(), a.pollOptions);
      if (answer && answer.job && answer.job !== task.job) {   // the Modal route hands out a new job code with each answer
        const old = task.job; task = { ...task, job: answer.job };
        if (keptJob && keptJob.job === old) { keptJob = { ...keptJob, job: answer.job }; if ((await storedJobs()).some((j) => j.job === old)) await rememberJob(keptJob, { job: old }); if (task.taskId !== mine.taskId || isTerminal(task)) break; }
      }
      if (a.h3 && answer && Number.isFinite(answer.credits)) task = { ...task, credits: answer.credits };
      if (isTerminal(task)) finish(a, request);
      draw();
      if (isTerminal(task)) break;
    }
  }
  /* The Activity row is written by versions-panel.js; this panel only announces the job, with the estimate that was on screen. */
  const announce = (status, detail) => document.dispatchEvent(new CustomEvent('syok:log-row', { detail: { task: 'Film: send to engine', status, detail, route: 'scene-builder' } }));
  let shownEstimate = '';
  async function doSend() {
    const s = cur(); if (!s || !staged) { tell(false, 'Press Make it real first, to see the estimate.'); return draw(); }
    const b = bridge();
    if (!b || typeof b.api !== 'function') { tell(false, 'The Syok connection is not available on this page.'); return draw(); }
    if (typeof b.signedIn === 'function' && !b.signedIn()) { tell(false, 'Please sign in to Syok AI to send a shot.'); return draw(); }
    if (checkBlocked()) { tell(false, 'Check this shot found a problem to fix first, or tick "Send anyway".'); return draw(); }
    const request = staged, a = adapterById(keeps(s.engine) ? s.engine : `alibaba-${staged.sendEngine ?? DEFAULT_SEND_ENGINE}`);
    const q = quote;
    if (a.depth && !(q && Date.now() < q.expiresAt)) { expired(); return; }
    shownEstimate = /^.*?\)/.exec(estimate.textContent)?.[0] ?? estimate.textContent.slice(0, 160);
    const usd = usdOf(a, request), over = spendBlock(usd);
    if (over) { tell(false, over); return draw(); }
    try { gate.beginSend(request); } catch (e) { tell(false, e.message); return draw(); }
    staged = null; quote = null; clearTimeout(quoteTimer); confirmCheck.checked = false; confirmBox.hidden = true;
    task = null; sending = true; resumed = ''; tell(true, 'Sending to the router...'); draw();
    if (a.depth) return sendDepth(s, a, request, q);
    let called = false;   // true once the start call is on its way: from then on a failure may still have started a job
    let paid = null;      // the amount written down against the monthly limit
    try {
      if (keeps(a.id)) refuseIfWaiting(await storedJobs(), request.shotId);
      // Magic Hour reads the picture from its own storage: put it there first (free, no job), then start the one job.
      const lent = a.id === H3_MH_ID ? { ...request, filePath: await h3Box.upload(b, request.startPicture) } : request;
      const call = a.start(lent);
      paid = spend(usd); if (!paid.ok) throw new Error(paid.line);
      called = true;
      const started = a.parseStart(await b.api(call.path, call.init));
      gate.started(); writeUsed(gate.state().used);
      sentWith(request.shotId, request.take, a.engine);
      if (keeps(a.id) && !started.done) await rememberJob({ engine: a.id, job: started.job, shotId: request.shotId, take: request.take, title: s.cameraName, prompt: request.prompt, resolution: request.resolution, aspect: request.aspect ?? '', duration: request.duration ?? 0, startedAt: Date.now() });
      task = { ...createTask({ shotId: request.shotId, take: request.take, taskId: started.taskId, now: Date.now() }), job: started.job, provider: a.provider };
      tell(true, `${a.h3 ? `${a.provider}: started` : 'Started'}. Checking for the result.`); announce('Started', shownEstimate);
      sending = false;
      if (a.h3 && Number.isFinite(started.credits)) task = { ...task, credits: started.credits };
      if (started.done) { task = applyPoll(task, started.done, Date.now(), a.pollOptions); finish(a, request); }
      else poll(task, a, request);
      draw();
    } catch (e) {
      let refused = a.refusal?.(e) ?? '';   // a refusal with its own whole line (the country, or model files still downloading)
      if (refused) { paid?.back(); sending = false; if (a.stopped(e)) refused = refusedHere(request.shotId); announce('Failed', `${shownEstimate}. ${refused}`); tell(false, refused); draw(); return; }
      const why = `${a.h3 ? `${a.provider}: ` : ''}${e.message || 'The send failed.'}`;
      // A clear "no" from the router (4xx) started nothing. A dropped connection, a server error or an answer with no job may have: it is never sent again by itself.
      const unsure = called && !(e.status >= 400 && e.status < 500) && !(a.h3 && h3Refused(e)) && !/may have started/.test(why);
      if (unsure) sentWith(request.shotId, request.take, a.engine);
      else paid?.back();   // surely nothing started
      sending = false; announce('Failed', `${shownEstimate}. ${why}`);
      tell(false, `${why} This failed send is not counted.${unsure ? ` It may have started, so look in ${a.pollOptions.where ?? "Alibaba's console"} before you send again.` : ''}`); draw();
    }
  }
  // ---- depth-guided engines: one request id for one confirmed send, written down before it is posted ----
  async function sendDepth(s, a, request, q) {
    let rec, paid = null;
    try {
      refuseIfWaiting(await storedJobs(), request.shotId);
      rec = { engine: a.id, job: '', requestId: window.crypto.randomUUID(), send: { ...q.body, confirmToken: q.confirmToken }, shotId: request.shotId, take: request.take, title: s.cameraName, prompt: request.prompt, resolution: request.resolution, aspect: '', duration: q.measured.seconds, startedAt: Date.now() };
      paid = spend(q.usd); if (!paid.ok) throw new Error(paid.line);
      await rememberJob(rec);
    } catch (e) { paid?.back(); sending = false; announce('Failed', `${shownEstimate}. ${e.message}`); tell(false, `${e.message} This failed send is not counted.`); draw(); return; }
    await postStart(a, rec, false, paid);
  }
  // Posts the start call (again = "Check again": the same request id and the same words, so the router answers a known one without sending).
  async function postStart(a, rec, again, paid = null) {
    let job;
    try { job = a.parseStart(await depthBox.send(bridge(), a.start(rec))).job; }
    catch (e) {
      const r = startRefusal(e, { again, ageMs: Date.now() - rec.startedAt });
      if (r.badClip) shotClips.delete(rec.shotId);
      if (r.kind === 'nothing') { paid?.back(); await forgetPending(rec.requestId); }
      else sentWith(rec.shotId, rec.take, a.engine);
      sending = false;
      const where = a.pollOptions.where;
      const more = r.kind === 'nothing' ? (again ? ' Nothing was started.' : ' This failed send is not counted.')
        : r.kind === 'forgotten' ? ` Your router no longer remembers a request this old, so look in ${where}, then press Forget this video.`
        : `${again ? '' : ' This failed send is not counted.'}${/may have started/.test(r.text) ? '' : ` It may have started, so look in ${where} before you send again.`} Press Check again (above the shot list) to ask your router about this same request.`;
      announce('Failed', `${shownEstimate}. ${r.text}`); tell(false, `${r.text}${more}`); draw(); return;
    }
    gate.started(); writeUsed(gate.state().used);
    sentWith(rec.shotId, rec.take, a.engine);
    const { send, requestId, ...done } = rec;
    await rememberJob({ ...done, job }, { requestId });
    task = { ...createTask({ shotId: rec.shotId, take: rec.take, taskId: job, now: Date.now() }), job, provider: a.provider };
    sending = false; resumed = again ? job : '';
    tell(true, 'Started. Checking for the result.'); announce('Started', shownEstimate);
    poll(task, a, rec);
    draw();
  }
  async function checkAgain(rec) {
    if (sending || active() || delivering) return;
    const b = bridge(), a = adapterFor(rec.engine);
    if (typeof b?.api !== 'function' || b.signedIn?.() === false) { tell(false, 'Please sign in to Syok AI to check this video.'); return; }
    sending = true; task = null; draw();
    const list = await storedJobs();
    if (app.lasting() && !list.some((j) => j.requestId === rec.requestId)) {
      sending = false; keptJob = null;
      const now = list.find((j) => j.shotId === rec.shotId) ?? list.at(-1);
      others = list.filter((j) => j !== now);
      if (now) resume(now); else tell(true, 'Another tab already dealt with this request.'); draw(); return;
    }
    shownEstimate = 'Checking an earlier send';
    await postStart(a, rec, true);
  }
  // ---- the price of a depth-guided send comes from the router, for the file it measured itself ----
  // The highest dollar figure the estimate on screen shows, for the monthly limit. null = no price is known for this engine.
  function usdOf(a, request) {
    if (a.depth) return quote?.usd ?? null;
    if (a.h3) return h3Estimate({ engine: a.id, seconds: request.seconds, resolution: request.resolution }).usd;
    if (a.wan) return wanEstimate({ engine: a.id }).highUsd;
    if (a.id === MODAL_ID) return modalEstimate().highUsd;
    const e = sendEstimate(request); return e.highUsd ?? e.lowUsd ?? null;
  }
  function showConfirm(request, lines) {
    staged = request; gate.stage(request); confirmCheck.checked = false;
    const limit = spendNote(usdOf(adapterFor(cur().engine, route()), request));
    confirmText.textContent = [...lines, ...(limit ? [limit] : [])].join(' ');
    confirmPrice.hidden = !quote; confirmPrice.firstChild.textContent = quote ? quoteLine(quote) : '';
    confirmBox.hidden = false; tell(true, 'Read the estimate, tick the box, then press Make it real again. Nothing has been sent.');
  }
  function expired() {
    unstage(); tell(true, 'The price was older than ten minutes, so the tick is cleared. Press Make it real to ask for it again. Nothing was sent.'); draw();
  }
  // Lends the files once and asks the price. It starts nothing.
  async function quoteDepth(s, a) {
    const b = bridge();
    if (typeof b?.api !== 'function') throw new Error('The Syok connection is not available on this page.');
    const request = requestFor(s), asked = JSON.stringify(request);
    const still = () => { try { return cur()?.id === s.id && JSON.stringify(requestFor(cur())) === asked; } catch { return false; } };
    const changed = 'Something changed while the price was being asked. Press Make it real again. Nothing was sent.';
    tell(true, 'Lending the clip to your router and asking it for the price. Nothing goes to the engine.');
    const files = await depthBox.lend(b, request, shotClips.get(s.id)?.blob);
    if (!still()) { tell(false, changed); return; }
    const { call, body } = a.quote({ ...request, ...files });
    let got;
    try { got = parseDepthQuote(await depthBox.send(b, call)); }
    catch (e) {
      const r = quoteRefusal(e);
      if (r.badClip) shotClips.delete(s.id);
      depthBox.setOutdated(r.outdated); tell(false, r.text); return;
    }
    depthBox.setOutdated(false);
    if (!still()) { tell(false, changed); return; }
    quote = { ...got, body, shotId: s.id, expiresAt: Date.now() + got.expiresInSeconds * 1000 };
    quoteTimer = setTimeout(expired, got.expiresInSeconds * 1000);
    showConfirm(request, a.confirmLines(request, gate.state().used, quote));
  }
  // Shows the estimate for the exact request and waits for the tick. Nothing is sent.
  function reviewNow() {
    const s = cur(); if (!s) return;
    try {
      const request = requestFor(s), a = adapterFor(s.engine, route());
      showConfirm(request, a.confirmLines(request, gate.state().used));
    } catch (e) { unstage(); tell(false, e.message); }
    draw(); reveal();
  }
  const reveal = () => { if (!confirmBox.hidden) { confirmBox.scrollIntoView({ block: 'nearest' }); real.scrollIntoView({ block: 'nearest' }); } };   // the estimate and the button come to the person
  // Asks the recorder (recorder.js) for this shot alone: its end frames, or its clip.
  async function renderShot(s, want) {
    const detail = { shot: s, want };
    document.dispatchEvent(new CustomEvent('syok-shot-render', { detail }));
    if (!detail.promise) throw new Error('The 3D view is not available, so the shot cannot be drawn.');
    return detail.promise;
  }
  const shotKey = (s) => JSON.stringify([s.cameraId, s.start, s.end, cameraOf(s), world().layers?.cast ?? null, world().layers?.events ?? null]);
  let madeLink = null;   // { link, key }: the storage link Make it real filled in, and the shot it holds
  // The first press of the one button: get this shot ready for the chosen engine and show the estimate. It never sends to an engine.
  async function makeReal() {
    let s = cur(); if (!s || realBusy || sending || active()) return;
    realBusy = true; unstage(); draw();
    try {
      if (s.status === 'draft' && s.takes.length && results[`${s.id}#${s.takes.length}`]) { s = transition(s, 'retake'); replace(s); }
      if (s.status === 'retaken' || s.takes.length === 0) { s = transition(s, 'make_draft'); replace(s); pkg = buildJobPackage(s, { world: world() }); draw(); }
      const a = adapterFor(s.engine, route()); if (!a) throw new Error(buildJobPackage(s).send.missing.join(' '));
      const key = shotKey(s);
      if (a.territory && await h3Box.notHere(bridge())) { if (cur()?.id === s.id) tell(false, refusedHere(s.id)); return; }   // one line, and nothing is sent
      if (a.h3) await h3Box.ask(bridge(), a.id);
      if (a.id === MODAL_ID || a.wan || a.h3) {
        if (!framesBox.hasFrames(s.id, key)) {
          try { framesBox.setFrames(s.id, key, await renderShot(s, 'ends')); }
          catch (e) { tell(false, `The whitebox frames could not be drawn (${e.message}).`); }
        }
      } else if (a.depth) {
        await depthBox.ask(bridge());
        if (!depthBox.libraryClip() && !shotClipFor(s) && s.seconds >= depthEngine(a.id).minSeconds && s.seconds <= depthEngine(a.id).maxSeconds) {
          const made = await renderShot(s, 'clip');
          root.dataset.shotClipFrames = String(made.frames);
          shotClips.set(s.id, { key, blob: made.blob, from: 'shot', type: made.blob.type.split(';')[0], bytes: made.blob.size, seconds: made.seconds, width: made.width, height: made.height });
        }
      } else {
        const stale = madeLink && clipLink.value === madeLink.link && madeLink.key !== `${route()}|${key}`;
        if (!clipLink.value.trim() || stale) {
          if (!signedIn()) throw new Error('Please sign in to Syok AI first: the clip has to be saved where Alibaba can read it.');
          const made = await renderShot(s, 'clip');
          lastClip = { blob: made.blob, name: made.name }; clip = { name: made.name, type: made.blob.type, bytes: made.blob.size }; clipFile.value = '';
          root.dataset.shotClipFrames = String(made.frames);
          clipLink.value = '';
          if (!(await doUpload())) return;
          madeLink = { link: clipLink.value, key: `${route()}|${key}` };
        }
      }
      if (cur()?.id !== s.id) return;
      const problems = problemsFor(s);
      if (problems.length) tell(false, `Not ready yet: ${problems.join(' ')}`);
      else if (a.depth) { await quoteDepth(s, a); draw(); reveal(); }
      else reviewNow();
    } catch (e) { tell(false, e.message); }
    finally { realBusy = false; draw(); }
  }
  real.addEventListener('click', () => (staged ? doSend() : makeReal()));
  refImage.addEventListener('input', () => { unstage(); draw(); });
  for (const c of [sendEngine, controlPick, resolutionPick]) c.addEventListener('change', () => { unstage(); draw(); });   // any change to what would be sent takes the confirmation back
  clipFile.addEventListener('change', () => { const f = clipFile.files && clipFile.files[0]; clip = f ? { name: f.name, type: f.type, bytes: f.size } : null; unstage(); draw(); });
  clipLink.addEventListener('input', () => { unstage(); draw(); });
  confirmCheck.addEventListener('change', () => { try { if (confirmCheck.checked) gate.confirm(); else gate.unconfirm(); } catch (e) { confirmCheck.checked = false; tell(false, e.message); } draw(); });
  stopBtn.addEventListener('click', () => { if (task) { task = cancelTask(task); clearTimeout(timer); tell(true, STOPPED_NOTE); draw(); } });

  const act = (action, msg) => {
    const s = cur(); if (!s) return;
    unstage();
    try {
      const n = transition(s, action); replace(n);
      if (action === 'make_draft') { pkg = buildJobPackage(n, { world: world() }); tell(true, `${msg} Nothing was sent.`); } else tell(true, msg);
    } catch (err) { tell(false, err.message); }
    draw();
  };
  make.addEventListener('click', () => act('make_draft', 'Draft package built (not sent).'));
  // A long shot becomes several of 15 s or less (one Undo step of the cut list). Each keeps the words and a hand-picked engine.
  cutLong.addEventListener('click', () => {
    const s = cur(); if (!s || sending || active()) return;
    const r = cutLongShot(world(), s); if (!r.ok) { tell(false, r.message); return; }
    const before = shots; unstage(); pkg = null;
    app.nlStore().apply(r.ops);
    const carried = carryShots(world(), before, shots); shots = carried.shots;
    rekey(carried.moved);
    draw(); tell(true, `Cut into ${r.parts} shots of about ${Math.round(r.seconds * 10) / 10} s each. Undo takes it back.`);
  });
  approve.addEventListener('click', () => act('approve', 'Approved. Enlarging is a separate step, not built yet.'));
  retake.addEventListener('click', () => act('retake', 'Marked for retake. Change the prompt or engine, then Make draft.'));
  drop.addEventListener('click', () => act('drop', 'Dropped.'));
  engine.addEventListener('change', () => { const s = cur(); if (!s) return; unstage(); try { replace(pickEngine(s, engine.value)); pkg = null; tell(true, 'Engine changed.'); } catch (e) { tell(false, e.message); } draw(); });
  prompt.addEventListener('input', () => { const s = cur(); if (!s) return; unstage(); try { replace(setPrompt(s, prompt.value)); } catch (e) { tell(false, e.message); } });
  prompt.addEventListener('change', draw);
  retakeCount.addEventListener('change', () => { const v = Number(retakeCount.value); if (Number.isInteger(v) && v >= 0 && v <= 20) { retakes = v; tell(true, 'Estimate updated.'); } else tell(false, 'Retakes must be a whole number from 0 to 20.'); draw(); });
  list.addEventListener('click', (e) => { const b = e.target.closest('button[data-id]'); if (!b) return; selected = b.dataset.id; pkg = null; unstage(); draw(); });
  upload.addEventListener('click', doUpload);
  // An optional engine (LTX, the successor test entry) was switched on or off in Settings > Advanced: a shot that was waiting on one that is now off goes back to the default engine; the list is rebuilt either way.
  document.addEventListener('syok-ltx-changed', () => {
    const avail = availableEngineIds(), gone = (x) => { const i = engineInfo(x.engine); return !!(i && i.optional) && !avail.includes(x.engine); };
    if (Object.keys(OPTIONAL_ENGINES).some((id) => !avail.includes(id))) { shots = shots.map((x) => (gone(x) && (x.status === 'draft' || x.status === 'retaken') ? { ...setEngine(x, startEngine()), auto: true } : x)); pkg = null; unstage(); }
    draw();
  });
  document.addEventListener('syok-clip-ready', (e) => { const d = e.detail; if (d && d.blob && typeof d.blob.size === 'number') { lastClip = { blob: d.blob, name: typeof d.name === 'string' ? d.name : DEFAULT_NAME }; draw(); } });
  const refresh = () => { try { sync(); draw(); } catch (e) { tell(false, e.message); } };
  // A different world (Start from template, Load, a share link) clears the kept states; the same cameras coming back keeps them.
  app.subscribe((ev) => {
    if (ev && ev.reframe && syncedKey !== '' && worldKey(world()) !== syncedKey) { shots = []; selected = null; pkg = null; syncedKey = ''; unstage(); forget(); draw(); }
    refresh();
    // if the change altered what would be sent, the confirmation is taken back
    if (staged) { const s = cur(); let same = false; try { same = !!s && JSON.stringify(requestFor(s)) === JSON.stringify(staged); } catch { same = false; } if (!same) { unstage(); draw(); } }
  });
  // A paid job from before the page was closed is picked up again (asking about it starts nothing and costs nothing).
  (async () => {
    try { await bridge()?.ready?.(); } catch { /* not signed in: the check below says so */ }
    const list = await storedJobs(), rec = list.at(-1); if (rec && !task) { others = list.slice(0, -1); resume(rec); }
  })().catch(() => {});
  // "Check my world" (./worldcheck-panel.js) asks what this panel knows: the shots, their drafts and which start pictures are attached.
  document.addEventListener('syok:world-facts', (e) => {
    if (!keptLoaded) return;
    e.detail.shots = shots;
    e.detail.pictures = Object.fromEntries(shots.map((s) => [s.id, !!(depthEngine(s.engine) ? depthBox.look() : framesBox.pictures(s.id).startPicture)]));
    e.detail.checkOptions = Object.fromEntries(shots.filter(videoedit).map((s) => [s.id, { maxClipSeconds: VIDEOEDIT.maxSeconds, engineName: VIDEOEDIT.model }]));
  });
  const read = (name) => Promise.resolve(app.keepGet(name)).catch(() => null);
  Promise.all([read(KEEP_NAME), read(H3_NOT_HERE_NAME)]).then(([t, n]) => { notHere = notHere || n === '1'; kept = typeof t === 'string' ? t : null; keptLoaded = true; shots = []; refresh(); });
  refresh();
}
