// The Film panel's MiniMax H3 box (browser layer): the quality picker, whether the fal.ai or Magic Hour key is saved, the Magic Hour picture
// upload through the person's router, and the download of a finished video from the service's file host. The router paths and request shapes
// are all in ./src/filmsend-h3.mjs. Nothing here starts a job: the panel makes the one start call after the estimate and the tick.
import { H3_ENGINES, h3Engine, h3KeyCall, parseH3Key, mhPicture, mhUploadUrlCall, parseMhUpload, mhPutCall } from './src/filmsend-h3.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };

export function createH3Box({ onChange }) {
  const keys = new Map(), picked = new Map();   // engine id -> true / false; engine id -> chosen quality
  let shown = '';
  const resolution = el('select', { tip: 'Choose a cheaper or a sharper video.', id: 'film-h3-resolution' }); resolution.setAttribute('aria-label', 'MiniMax H3 quality');
  const state = el('p', { id: 'film-h3-key', className: 'note', role: 'status' });
  const link = el('a', { tip: 'Opens the finished video in a new tab.', id: 'film-h3-link', textContent: 'Open the finished MiniMax H3 video', target: '_blank', rel: 'noopener noreferrer', hidden: true });
  const node = el('div', { id: 'film-h3-box', hidden: true }, el('div', { className: 'bar' }, el('label', { textContent: 'MiniMax H3 quality ' }, resolution)), state);
  resolution.addEventListener('change', () => { picked.set(shown, resolution.value); onChange(); });
  function draw() {
    const e = h3Engine(shown); if (!e) return;
    const k = keys.get(shown);
    state.textContent = k === true ? `Your ${e.service} key is saved. MiniMax H3 is charged to it only after your tick.` : k === false ? e.keyHelp : `Checking your ${e.service} key...`;
  }
  return {
    node, link,
    show(engine) {
      if (shown === engine) return;
      shown = engine;
      const e = h3Engine(engine);
      resolution.replaceChildren(...e.resolutions.map((r, i) => el('option', { value: r, textContent: i ? r : `${r} (draft, cheapest)` })));
      resolution.value = picked.get(engine) ?? e.resolutions[0];
      draw();
    },
    resolution: () => resolution.value,
    connected: (engine) => keys.get(engine) ?? null,
    // Asks the router whether the key is saved. It reads only, and starts nothing.
    async ask(bridge, engine) {
      if (!H3_ENGINES.some((e) => e.id === engine) || typeof bridge?.api !== 'function' || bridge.signedIn?.() === false) return;
      const before = keys.get(engine);
      try { const c = h3KeyCall(engine); keys.set(engine, parseH3Key(engine, await bridge.api(c.path, c.init))); }
      catch { keys.delete(engine); }
      draw(); if (keys.get(engine) !== before) onChange();   // only a change takes a tick back
    },
    // Magic Hour only: puts the start picture where Magic Hour can read it (free: no job is made). Returns its file name there.
    async upload(bridge, dataUrl) {
      const p = mhPicture(dataUrl), bin = atob(p.base64), bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const ask = mhUploadUrlCall(p.extension), to = parseMhUpload(await bridge.api(ask.path, ask.init));
      const put = mhPutCall(to.uploadUrl, new Blob([bytes], { type: p.type }));
      await bridge.api(put.path, put.init);
      return to.filePath;
    },
    // The finished video's bytes, so the Library can keep it. No cookies and no referrer go with the request.
    async download(url) {
      let r;
      try { r = await window.fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }); }
      catch { throw new Error('its file host could not be read from this page.'); }
      if (!r.ok) throw new Error(`its file host answered ${r.status}.`);
      return new Blob([await r.arrayBuffer()], { type: 'video/mp4' });
    },
  };
}
