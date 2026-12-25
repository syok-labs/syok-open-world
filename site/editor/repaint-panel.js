// Film step: "Turn a clip into a finished video" (browser layer). Hidden unless the new video engines are switched on in Settings > Advanced.
// A whitebox clip from the Library is lent to the owner's own router for an hour, the engine there repaints it with the owner's own key, and the finished video is
// kept in the Library. Rules, prices and router calls are in ./src/depthengine.mjs. Nothing is sent before the estimate is ticked and the button is pressed.
// A running job is remembered in this browser until its video is kept, so closing the page does not lose a video that was paid for.
// Mounts into <div id="repaint-panel">. The only network use is the page's own bridge (window.SyokOpenWorldBridge).
import * as D from './src/depthengine.mjs';
import { loadLibrary } from './src/library.mjs';
import { listClips, getClipFile } from './clipstore.js';
import { keepClip } from './clip-keeper.js';
import { logRow } from './log-row.js';

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const field = (label, input) => { const l = el('label', { textContent: label }); l.append(input); return l; };
const option = (value, textContent) => el('option', { value, textContent });

export function mountRepaintPanel({ app, say, adapter }) {
  const root = document.getElementById('repaint-panel');
  if (!root) return;
  const bridge = () => window.SyokOpenWorldBridge;
  const clipSel = el('select', { id: 'repaint-clip' }), lookSel = el('select', { id: 'repaint-look' }), sizeSel = el('select', { id: 'repaint-size' });
  const engineSel = el('select', { id: 'repaint-engine' }, ...D.DEPTH_ENGINES.map((e) => option(e.id, e.label)));
  const prompt = el('textarea', { id: 'repaint-prompt', rows: 4, maxLength: D.MAX_PROMPT, placeholder: 'What the finished video should look like: the place, the people and their clothes, the light, the mood.' });
  const useWords = el('button', { id: 'repaint-use-shot', type: 'button', textContent: 'Use the words from Film shots' });
  const lookNote = el('p', { className: 'note' }), keyNote = el('p', { id: 'repaint-key', className: 'note' }), cost = el('p', { id: 'repaint-cost', className: 'note' });
  const agree = el('input', { id: 'repaint-agree', type: 'checkbox' });
  const send = el('button', { id: 'repaint-send', type: 'button', textContent: 'Make the finished video', disabled: true });
  const status = el('p', { id: 'repaint-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const again = el('button', { id: 'repaint-again', type: 'button', textContent: 'Check again', hidden: true });
  const forget = el('button', { id: 'repaint-forget', type: 'button', textContent: 'Stop waiting for it', hidden: true });
  root.append(el('details', { id: 'repaint-box', className: 'panel', open: true }, el('summary', { textContent: 'Turn a clip into a finished video' }),
    el('p', { className: 'note', textContent: `${D.DEPTH_NOTE} The engine keeps the shapes and the camera move of your whitebox clip and paints what you describe.` }),
    el('div', { className: 'bar' }, field('Whitebox clip', clipSel), field('Engine', engineSel), field('Size', sizeSel)), keyNote,
    field('What it should look like', prompt), el('div', { className: 'bar' }, useWords, field('Look picture (optional)', lookSel)), lookNote,
    cost, el('div', { className: 'bar' }, el('label', {}, agree, ' I have read the estimate. Send this clip and charge my own engine account.')),
    el('div', { className: 'bar' }, send, again, forget), status));

  let clips = new Map(), job = null, busy = false, watching = false, engines = null, shown = '';
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  const log = (state, detail) => logRow(app, { task: 'Film: finished video', status: state, detail, route: 'scene-builder' });
  const picked = () => clips.get(clipSel.value), look = () => clips.get(lookSel.value), engine = () => D.engineById(engineSel.value);
  const problem = () => { const c = picked(); return D.clipProblem(c?.clip, c?.tags, engine()) || D.promptProblem(prompt.value) || D.pictureProblem(look()?.clip); };

  function draw() {
    root.hidden = D.getDepthRuntime() !== 'on';
    root.dataset.job = job ? 'waiting' : ''; root.dataset.busy = String(busy);
    const e = engine(), keepSize = sizeSel.value;
    if (sizeSel.dataset.engine !== e.id) { sizeSel.replaceChildren(...e.resolutions.map((r) => option(r, r))); sizeSel.dataset.engine = e.id; if (e.resolutions.includes(keepSize)) sizeSel.value = keepSize; }
    lookNote.textContent = look() ? e.picture : '';
    const known = engines?.find((x) => x.id === e.id);
    keyNote.textContent = engines === null ? '' : !known ? 'Your router does not offer this engine yet.' : known.connected ? `Your ${e.provider} key is saved in your Syok account.` : `No ${e.provider} key is saved in your Syok account yet, so this engine cannot run.`;
    const c = picked(), why = problem();
    let line = why;
    if (c && !D.clipProblem(c.clip, c.tags, e)) { const est = D.depthEstimate({ engine: e.id, resolution: sizeSel.value, clip: c.clip }).text; line = why ? `${est} ${why}` : est; }
    cost.textContent = line;
    if (line !== shown) { agree.checked = false; shown = line; }                // a different clip, size or price needs a fresh tick
    agree.disabled = !!why || busy || !!job;
    send.disabled = !!why || busy || !!job || !agree.checked || known?.connected === false;
    again.hidden = !job || watching || busy; forget.hidden = !job || busy;
  }
  async function readClips() {
    const [lib, files] = await Promise.all([loadLibrary(adapter).catch(() => ({ items: [] })), listClips().catch(() => [])]);
    const byId = new Map(files.map((f) => [f.id, f])), keep = [clipSel.value, lookSel.value];
    clips = new Map(lib.items.filter((i) => byId.has(i.clip)).map((i) => [i.id, { title: i.title, tags: i.tags ?? [], clip: byId.get(i.clip) }]).reverse());
    const all = [...clips], videos = all.filter(([, c]) => c.clip.kind === 'video' && !c.tags.includes('depth')), pictures = all.filter(([, c]) => c.clip.kind === 'image');
    clipSel.replaceChildren(option('', videos.length ? 'Choose a clip' : 'No clips yet: press Record first'), ...videos.map(([id, c]) => option(id, c.title)));
    lookSel.replaceChildren(option('', 'None'), ...pictures.map(([id, c]) => option(id, c.title)));
    for (const [s, v] of [[clipSel, keep[0]], [lookSel, keep[1]]]) if (clips.has(v)) s.value = v;
    draw();
  }
  async function readEngines() {
    const b = bridge(); if (D.getDepthRuntime() !== 'on' || !b?.signedIn?.()) return;
    try { const c = D.enginesCall(), a = await b.api(c.path, c.init); engines = Array.isArray(a?.engines) ? a.engines : []; }
    catch (e) { engines = e?.status === 404 ? [] : null; }                       // 404: the router has no such engines yet
    draw();
  }
  const store = async (j) => { job = j; await adapter.put(D.JOB_KEY, j ? D.jobText(j) : ''); };

  async function call(c) { return bridge().api(c.path, c.init); }
  async function host(id) { const blob = await getClipFile(id); if (!blob) throw new Error('This file is no longer in this browser.'); return D.parseHost(await call(D.hostCall(blob))); }
  async function start() {
    const b = bridge(), c = picked(), l = look(), ask = { engine: engineSel.value, resolution: sizeSel.value, prompt: prompt.value, clip: c?.clip };
    if (problem() || !agree.checked || job || busy) return draw();
    if (typeof b?.api !== 'function') return tell(false, 'The Syok connection is not available on this page.');
    if (!b.signedIn?.()) return tell(false, 'Please sign in to Syok AI first.');
    busy = true; agree.checked = false; draw();
    let sending = false;
    try {
      tell(true, 'Lending the clip to your router for an hour...');
      const videoUrl = await host(c.clip.id), imageUrl = l ? await host(l.clip.id) : undefined;
      tell(true, 'Starting the engine...'); sending = true;
      const id = D.parseStart(await call(D.startCall({ ...ask, videoUrl, imageUrl })));
      job = { job: id, engine: ask.engine, resolution: ask.resolution, title: c.title, prompt: ask.prompt.trim(), startedAt: Date.now() };
      log('Started', cost.textContent.split(' (')[0]);
      await store(job).catch(() => {});                                         // even if this browser cannot remember it, keep waiting for it now
    } catch (e) {
      // An answer from the router says what happened. No answer at all after the start was sent means it may be running.
      tell(false, sending && !e?.status && !/may have started/.test(e.message) ? `The connection broke while starting (${e.message}). It may have started, so check your ${engine().provider} account before sending again.` : e.message);
      log('Failed', status.textContent.slice(0, 200));
    } finally { busy = false; draw(); }
    if (job) watch();
  }

  async function watch() {
    if (watching || !job) return;
    const mine = job; watching = true; draw();
    const name = D.engineById(mine.engine).label, from = Date.now(), wait = Math.max(50, Number(root.dataset.pollMs) || D.POLL_MS); let misses = 0;
    tell(true, `${name} is working on "${mine.title}". This can take several minutes. You can keep building, or close the page and come back.`);
    try {
      while (job === mine) {
        let a = null;
        try { a = D.parseJob(await call(D.jobCall(mine.job))); misses = 0; } catch (e) { misses += 1; if (misses >= 4) { tell(false, `Could not check the video: ${e.message} It is not lost. Press Check again later.`); return; } }
        if (job !== mine) return;
        if (a?.state === 'failed') { await store(null); log('Failed', (a.error ?? '').slice(0, 200)); tell(false, a.error ?? `${name} could not make this video.`); return; }
        if (a?.state === 'done') { await fetchVideo(mine); return; }
        if (Date.now() - from > D.POLL_FOR_MS) { tell(false, `${name} has not finished after ${D.POLL_FOR_MS / 60000} minutes. It may still be running. Press Check again later.`); return; }
        await new Promise((r) => setTimeout(r, wait));
      }
    } finally { watching = false; draw(); }
  }
  async function fetchVideo(mine) {
    tell(true, 'The video is finished. Bringing it to your Library...');
    try {
      const c = D.clipCall(mine.job), r = await bridge().apiRaw(c.path, c.init);
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `the router answered ${r.status}`);
      const type = (r.headers.get('content-type') ?? '').split(';')[0];
      const kept = await keepClip(adapter, { ...D.libraryRecord(mine), blob: new Blob([await r.arrayBuffer()], { type }) });
      if (job === mine) await store(null);
      log('Succeeded', `${kept.id} in the library`); tell(true, `Finished. The video is in your Library as ${kept.id}.`);
    } catch (e) { tell(false, `The video is finished but could not be brought here yet: ${e.message} Press Check again. The engine's own site keeps it for a while too.`); }
  }

  for (const s of [clipSel, engineSel, sizeSel, lookSel, agree]) s.addEventListener('change', draw);
  prompt.addEventListener('input', draw);
  useWords.addEventListener('click', () => { const t = document.getElementById('film-prompt')?.value.trim(); if (t) { prompt.value = t; draw(); } else tell(false, 'There are no words in Film shots yet. Write them there, or here.'); });
  send.addEventListener('click', start);
  again.addEventListener('click', watch);
  forget.addEventListener('click', async () => { await store(null).catch(() => {}); tell(true, 'Stopped waiting. If the engine is still working, it finishes and charges your account as usual; its own site then has the video.'); draw(); });
  document.addEventListener('syok:library', readClips);
  const wake = async () => {                                                    // on load, and whenever the switch in Settings changes
    draw(); if (D.getDepthRuntime() !== 'on') return;
    await readClips(); readEngines();
    if (!job && !busy) { job = D.readJob(await adapter.get(D.JOB_KEY)); if (job) watch(); }
  };
  document.addEventListener('syok-ltx-changed', wake);
  wake();
}
