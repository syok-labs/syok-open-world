// The Film panel's box for the depth-guided engines (browser layer): which clip is repainted (this shot, or a video from the Library), an optional
// look picture, the size, and what the person's router offers. It also carries these engines' three router calls through the page's bridge: asking
// what is offered, lending the files for an hour, and fetching the finished video. It decides nothing about sending: the Film panel asks the price and, only after the tick, sends the start call through send().
import * as D from './src/filmsend-depth.mjs';
import { libraryFile } from './film-library.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const option = (value, textContent) => el('option', { value, textContent });
const field = (label, input) => el('label', { textContent: label }, input);

export function createDepthBox({ onChange }) {
  const clipSel = el('select', { tip: 'Choose which clip gets repainted.', id: 'film-depth-clip' }), lookSel = el('select', { tip: 'Choose a picture that shows the style wanted.', id: 'film-depth-look' }), sizeSel = el('select', { tip: 'Choose how large the repainted video is.', id: 'film-depth-size' });
  const keyNote = el('p', { id: 'film-depth-key', className: 'note' }), lookNote = el('p', { className: 'note' });
  const node = el('div', { id: 'film-depth-box', hidden: true },
    el('p', { className: 'note', textContent: `${D.DEPTH_NOTE} It keeps the shapes and the camera move of the clip and paints what your words describe.` }),
    el('div', { className: 'bar' }, field('Clip to repaint ', clipSel), field('Size ', sizeSel)),
    el('div', { className: 'bar' }, field('Look picture (optional, from your Library) ', lookSel)), lookNote, keyNote);
  let videos = [], pictures = [], offered = null, asking = null, again = null, engineId = '', outdated = false;
  const fill = (sel, first, list) => { const keep = sel.value; sel.replaceChildren(option('', first), ...list.map((c) => option(c.id, c.title))); if (list.some((c) => c.id === keep)) sel.value = keep; };
  fill(clipSel, 'This shot (recorded when you press Make it real)', []); fill(lookSel, 'None', []);
  for (const s of [clipSel, lookSel, sizeSel]) s.addEventListener('change', () => onChange());
  const asInfo = (c) => ({ from: c.id, type: c.clip.type, bytes: c.clip.size, seconds: c.clip.duration, width: c.clip.width, height: c.clip.height });
  function draw() {
    const e = D.depthEngine(engineId); if (!e) return;
    if (sizeSel.dataset.engine !== e.id) { const keep = sizeSel.value; sizeSel.replaceChildren(...e.resolutions.map((r) => option(r, r))); sizeSel.dataset.engine = e.id; if (e.resolutions.includes(keep)) sizeSel.value = keep; }
    lookNote.textContent = lookSel.value ? e.picture : '';
    const why = outdated ? D.OUTDATED : D.offerProblem(offered, e);
    keyNote.textContent = why || `Your ${e.provider} key is saved in your Syok account.`;
  }
  return {
    node,
    show(id) { engineId = id; draw(); },
    // The router answered 404 to the price question: it is older than this page. Cleared when it gives a price.
    setOutdated(on) { outdated = on; draw(); },
    setLibrary(choices) { videos = choices.videos; pictures = choices.pictures; fill(clipSel, 'This shot (recorded when you press Make it real)', videos); fill(lookSel, 'None', pictures); draw(); },
    // null = this shot; else the chosen Library video as the engines read it
    libraryClip() { const c = videos.find((v) => v.id === clipSel.value); return c ? { ...asInfo(c), clipId: c.clip.id, tags: c.tags, title: c.title } : null; },
    look() { const c = pictures.find((p) => p.id === lookSel.value); return c ? { from: c.id, type: c.clip.type, bytes: c.clip.size, clipId: c.clip.id } : null; },
    // Chooses the look picture by its file (a reference sheet). False when this list has no such file; '' chooses none.
    setLookClip(clipId) { const c = pictures.find((p) => p.clip.id === clipId); lookSel.value = c ? c.id : ''; draw(); onChange(); return !!c; },
    resolution: () => sizeSel.value,
    offered: () => offered,
    // Asks the router what it offers (starts nothing). An older router answers 404: it offers none. Any other failure: not known.
    // Asked again while an answer is on its way (a key saved in another tab): that answer may be old, so it asks once more after it.
    ask(bridge) {
      if (asking) { again = bridge; return asking; }
      if (typeof bridge?.api !== 'function' || bridge.signedIn?.() === false) return Promise.resolve();
      const call = D.enginesCall();
      const before = JSON.stringify(offered);
      asking = bridge.api(call.path, call.init).then((a) => { offered = D.offeredList(a); }, (e) => { offered = e?.status === 404 ? [] : null; })
        .then(() => {
          asking = null; draw(); if (JSON.stringify(offered) !== before) onChange();   // asking again and hearing the same does not take a tick back
          if (!again) return undefined;
          const next = again; again = null; return this.ask(next);
        });
      return asking;
    },
    // One price or start call, made by the Film panel.
    send: (bridge, call) => bridge.api(call.path, call.init),
    // Lends the clip (and the look picture) to the person's router for an hour -> { videoUrl, imageUrl? }
    async lend(bridge, request, shotBlob) {
      const host = async (blob) => { if (!blob) throw new Error('This file is no longer in this browser.'); const c = D.hostCall(blob); return D.parseHost(await bridge.api(c.path, c.init)); };
      const clipBlob = request.clip.from === 'shot' ? shotBlob : await libraryFile(videos.find((v) => v.id === request.clip.from)?.clip.id);
      const videoUrl = await host(clipBlob);
      const picture = request.look ? await libraryFile(pictures.find((p) => p.id === request.look.from)?.clip.id) : null;
      return { videoUrl, ...(request.look ? { imageUrl: await host(picture) } : {}) };
    },
    // The finished video, passed through the router (the page may not read it from the engine's own address).
    async finishedVideo(bridge, job) {
      const c = D.depthClipCall(job), r = await bridge.apiRaw(c.path, c.init);
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `the router answered ${r.status}`);
      const type = (r.headers.get('content-type') ?? '').split(';')[0];
      return new Blob([await r.arrayBuffer()], { type: type.startsWith('video/') ? type : 'video/mp4' });
    },
  };
}
