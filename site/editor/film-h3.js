// The Film panel's MiniMax H3 box (browser layer): the quality picker, whether the fal.ai or Magic Hour key or the person's own Modal app is
// saved, the licence tick of the Modal engine, the Magic Hour picture upload through the person's router, the copy of a finished Modal video
// into the person's storage, and the download of a finished video from its file host (or from that storage). The router paths and request shapes
// are all in ./src/filmsend-h3.mjs. Nothing here starts a job: the panel makes the one start call after the estimate and the tick.
import { H3_ENGINES, H3_TERRITORY_TICK, H3_TERRITORY_LICENCE, H3_TERRITORY_REFUSED, h3Engine, h3KeyCall, h3WhereCall, h3ModalStopped, parseH3Key, mhPicture, mhUploadUrlCall, parseMhUpload, mhPutCall, h3ModalSaveCall, parseH3ModalSave, H3_MODAL_ID, H3_COMPARE, H3_COMPARE_RESOLUTION, H3_COMPARE_LIMIT } from './src/filmsend-h3.mjs';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };

// A finished file (a video here, a model in ./picturemesh-box.js) from its file host or the person's own storage, by the page's one such request.
// No cookies and no referrer go with it.
export async function fromFileHost(url) {
  let r;
  try { r = await window.fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }); }
  catch { throw new Error('its file host could not be read from this page.'); }
  if (!r.ok) throw new Error(`its file host answered ${r.status}.`);
  return r;
}

export function createH3Box({ onChange }) {
  const keys = new Map(), picked = new Map(), asked = new Set();   // engine id -> true / false; engine id -> chosen quality; ids the router was asked about
  let shown = '', blocked = false;   // blocked: a "not available where you are" answer was seen on this page
  const resolution = el('select', { tip: 'Choose a cheaper or a sharper video.', id: 'film-h3-resolution' }); resolution.setAttribute('aria-label', 'MiniMax H3 quality');
  // How the clip is filmed (own Modal app only). Never stored: it is back to Usual on every load and after every send.
  const recipe = el('select', { tip: 'Usual clip, or a speed test of three ways.', id: 'film-recipe', autocomplete: 'off' });
  recipe.append(el('option', { value: '', textContent: 'Usual' }), el('option', { value: H3_COMPARE, textContent: 'Speed test: the same shot three ways in one clip' }));
  recipe.style.maxWidth = '100%';
  const recipeRow = el('div', { className: 'bar', hidden: true }, el('label', { textContent: 'How to film it ' }, recipe));
  const recipeNote = el('p', { id: 'film-recipe-note', className: 'note', hidden: true, textContent: H3_COMPARE_LIMIT });
  // Puts the quality list in step with the choice: held at 480p for the speed test, the person's own pick otherwise.
  function hold() {
    const e = h3Engine(shown), on = recipe.value === H3_COMPARE;
    resolution.disabled = on; recipeNote.hidden = !on;
    if (e) resolution.value = on ? H3_COMPARE_RESOLUTION : picked.get(shown) ?? e.resolutions[0];
  }
  const state = el('p', { id: 'film-h3-key', className: 'note', role: 'status' });
  const link = el('a', { tip: 'Opens the finished video in a new tab.', id: 'film-h3-link', textContent: 'Open the finished MiniMax H3 video', target: '_blank', rel: 'noopener noreferrer', hidden: true });
  // The person's declaration. It is never stored: it is unticked every time the page loads.
  const outside = el('input', { tip: 'Tick this only if it is true for you.', id: 'film-h3-territory', type: 'checkbox', autocomplete: 'off' });
  const terms = el('div', { id: 'film-h3-terms', hidden: true }, el('p', { className: 'note', textContent: H3_TERRITORY_LICENCE }), el('label', {}, outside, ` ${H3_TERRITORY_TICK}`));
  const node = el('div', { id: 'film-h3-box', hidden: true }, el('div', { className: 'bar' }, el('label', { textContent: 'MiniMax H3 quality ' }, resolution)), recipeRow, recipeNote, state, terms);
  outside.addEventListener('change', () => onChange());
  resolution.addEventListener('change', () => { picked.set(shown, resolution.value); onChange(); });
  recipe.addEventListener('change', () => { hold(); onChange(); });
  function draw() {
    const e = h3Engine(shown); if (!e) return;
    const k = keys.get(shown);
    const what = e.territory ? 'Modal app' : `${e.service} key`;
    state.textContent = blocked && e.territory ? H3_TERRITORY_REFUSED : k === true ? `Your ${what} is ${e.territory ? 'connected' : 'saved'}. MiniMax H3 is charged to ${e.territory ? 'your Modal account' : 'it'} only after your tick.` : k === false ? e.keyHelp : asked.has(shown) ? `Checking your ${what}...` : `Your ${what} is checked when you press Make it real.`;
  }
  return {
    node, link,
    show(engine) {
      if (shown === engine) return;
      shown = engine;
      const e = h3Engine(engine);
      resolution.replaceChildren(...e.resolutions.map((r, i) => el('option', { value: r, textContent: i ? r : `${r} (draft, cheapest)` })));
      terms.hidden = !e.territory;
      recipeRow.hidden = engine !== H3_MODAL_ID; recipe.value = ''; hold();
      draw();
    },
    resolution: () => resolution.value,
    recipe: () => recipe.value,
    usual() { recipe.value = ''; hold(); },
    terms: () => ({ territory: outside.checked, blocked }),
    block() { blocked = true; draw(); onChange(); },
    // Modal only: true when the router says MiniMax H3 is not offered here. The router answers by itself: Modal is not called, nothing is billed.
    async notHere(bridge) {
      if (blocked) return true;
      if (typeof bridge?.api !== 'function' || bridge.signedIn?.() === false) return false;
      try { const c = h3WhereCall(); await bridge.api(c.path, c.init); return false; } catch (e) { return h3ModalStopped(e); }
    },
    // Modal only: copies the finished video into the person's own storage (no graphics card, no charge) and answers its link.
    async save(bridge, job) { const c = h3ModalSaveCall(job); return parseH3ModalSave(await bridge.api(c.path, c.init)); },
    connected: (engine) => keys.get(engine) ?? null,
    asked: (engine) => asked.has(engine),
    // Asks the router whether the key is saved. It reads only, and starts nothing.
    async ask(bridge, engine) {
      if (!H3_ENGINES.some((e) => e.id === engine) || typeof bridge?.api !== 'function' || bridge.signedIn?.() === false) return;
      const before = keys.get(engine);
      asked.add(engine); draw();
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
    // The finished video's bytes, so the Library can keep it.
    async download(url) { return new Blob([await (await fromFileHost(url)).arrayBuffer()], { type: 'video/mp4' }); },
  };
}
