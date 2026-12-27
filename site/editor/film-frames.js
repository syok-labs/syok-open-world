// The Film panel's "first and last frame" box (browser layer): the two pictures the Modal LTX engine needs for a shot, next to the shot's own
// first and last whitebox frames. Pictures stay in this page: they are read from the person's device, made smaller and kept in memory until the
// page is closed. Nothing is uploaded or sent from here; the Film panel sends them only after the estimate and the tick.
import { MODAL_RESOLUTIONS, DEFAULT_MODAL_RESOLUTION, wanEngine } from './src/filmsend-modal.mjs';
import { MODAL_NOTE } from './src/engines.mjs';
import { libraryFile } from './film-library.js';
import { h3Engine } from './src/filmsend-h3.mjs';

const MAX_FILE = 20 * 1024 * 1024, MAX_SIDE = 1280;
const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const WHICH = [['start', 'Start picture'], ['end', 'End picture']];

// A picture from the device, drawn once into a canvas (longest side at most 1280) and handed on as a JPEG data address.
async function readPicture(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error(`${file.name} is not a PNG, JPEG or WebP picture.`);
  if (file.size > MAX_FILE) throw new Error(`${file.name} is over 20 MB.`);
  let bmp; try { bmp = await createImageBitmap(file); } catch { throw new Error(`${file.name} could not be read as a picture.`); }
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = el('canvas', { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  return c.toDataURL('image/jpeg', 0.92);
}

// onChange() runs whenever something that would be sent changes; say(ok, message) reports a problem with a file.
export function createFramesBox({ onChange, say }) {
  const pictures = new Map();   // shot id -> { start, end }
  const frames = new Map();     // shot id -> { key, first, last }
  let shown = '', library = [];   // library: the pictures kept in the Library
  const resolution = el('select', { tip: 'Choose a cheaper or a sharper video.', id: 'film-modal-resolution' }); resolution.setAttribute('aria-label', 'Quality');
  for (const r of MODAL_RESOLUTIONS) resolution.append(el('option', { value: r, textContent: r === '480p' ? '480p (cheapest)' : '720p' }));
  resolution.value = DEFAULT_MODAL_RESOLUTION;
  resolution.addEventListener('change', () => onChange());
  const length = el('select', { tip: 'Makes a shorter or longer Wan clip.', id: 'film-wan-length' }, el('option', { value: 'auto', textContent: 'As the shot needs' }), el('option', { value: '3', textContent: '3 seconds (cheaper)' }), el('option', { value: '5', textContent: '5 seconds' }));
  length.setAttribute('aria-label', 'Clip length');
  length.addEventListener('change', () => onChange());
  const slots = WHICH.map(([which, label]) => {
    const file = el('input', { tip: `Attach a realistic picture for the ${which} of the shot.`, id: `film-picture-${which}`, type: 'file', accept: 'image/png,image/jpeg,image/webp' }); file.setAttribute('aria-label', `${label} (a realistic picture from your device)`);
    const frame = el('img', { id: `film-frame-${which}`, alt: `Whitebox ${which === 'start' ? 'first' : 'last'} frame of this shot`, hidden: true });
    const picture = el('img', { id: `film-picture-${which}-view`, alt: `${label} chosen for this shot`, hidden: true });
    const save = el('a', { tip: 'Saves this plain preview picture to your computer.', id: `film-frame-${which}-save`, textContent: 'Save this whitebox frame', hidden: true, download: `Whitebox ${which === 'start' ? 'first' : 'last'} frame.png` });
    file.addEventListener('change', async () => {
      const f = file.files && file.files[0], shot = shown; if (!f || !shot) return;
      try { const data = await readPicture(f); pictures.set(shot, { ...pictures.get(shot), [which]: data }); }
      catch (e) { const p = { ...pictures.get(shot) }; delete p[which]; pictures.set(shot, p); say(false, e.message); }
      file.value = ''; draw(); onChange();
    });
    const kept = el('select', { tip: `Use a kept picture for the ${which} of the shot.`, id: `film-picture-${which}-library` }, el('option', { value: '', textContent: 'Choose one' }));
    kept.addEventListener('change', async () => {
      const c = library.find((x) => x.id === kept.value), shot = shown; if (!c || !shot) return;
      try { const blob = await libraryFile(c.clip.id); if (!blob) throw new Error(`${c.title} is no longer in this browser.`); const data = await readPicture(new File([blob], c.title, { type: c.clip.type })); pictures.set(shot, { ...pictures.get(shot), [which]: data }); }
      catch (e) { const p = { ...pictures.get(shot) }; delete p[which]; pictures.set(shot, p); say(false, e.message); }
      kept.value = ''; draw(); onChange();
    });
    const node = el('div', { className: 'film-slot' }, el('strong', { textContent: label }),
      el('div', { className: 'film-pair' }, frame, picture), save, el('label', { textContent: 'Realistic picture ' }, file), el('label', { textContent: 'or from your Library ' }, kept));
    return { which, node, frame, picture, save, kept };
  });
  const HOW = 'How: press Make it real to draw this shot\'s first and last whitebox frames. Save them, make a realistic picture of each (in Picture Maker, with the frame and your character pictures as references), and attach the two pictures here. Then press Make it real again.';
  const note = el('p', { className: 'note', textContent: MODAL_NOTE }), how = el('p', { className: 'note', textContent: HOW });
  const lengthLabel = el('label', { textContent: 'Length ', hidden: true }, length);
  const quality = el('div', { className: 'bar' }, el('label', { textContent: 'Quality ' }, resolution), lengthLabel);
  const unsent = el('p', { id: 'film-end-unsent', className: 'note', textContent: 'Your end picture is not sent: this engine uses the start picture only.', hidden: true });
  const node = el('div', { id: 'film-modal-box', hidden: true }, note, how,
    el('div', { className: 'film-slots' }, ...slots.map((s) => s.node)),
    unsent, quality);
  let startOnly = false;
  const image = (img, src) => { if (src) { if (img.getAttribute('src') !== src) img.src = src; img.hidden = false; } else { img.removeAttribute('src'); img.hidden = true; } };
  function draw() {
    const p = pictures.get(shown) ?? {}, f = frames.get(shown);
    for (const s of slots) {
      const frame = f ? (s.which === 'start' ? f.first : f.last) : '';
      image(s.frame, frame); image(s.picture, p[s.which]);
      s.save.hidden = !frame; if (frame) s.save.href = frame; else s.save.removeAttribute('href');
    }
    unsent.hidden = !(startOnly && p.end);
  }
  return {
    node,
    // The same pictures serve the Wan 2.2 and MiniMax H3 engines. H3 brings its own quality picker; Wan and one H3 engine take no end picture.
    forEngine(engine) {
      const h = h3Engine(engine), w = wanEngine(engine);
      startOnly = !!w || (!!h && !h.lastPicture);
      note.textContent = h ? h.note : w ? w.note : MODAL_NOTE;
      how.textContent = startOnly ? 'Press Make it real to draw this shot\'s first frame. Attach a realistic start picture, then press Make it real again.'
        : h ? 'Press Make it real to draw this shot\'s first and last frame. Attach a realistic start picture; the end picture is optional. Then press Make it real again.' : HOW;
      quality.hidden = !!h; quality.style.display = h ? 'none' : '';
      lengthLabel.hidden = !w; lengthLabel.style.display = w ? '' : 'none';
      slots[1].node.hidden = startOnly; slots[1].node.style.display = startOnly ? 'none' : '';
      draw();
    },
    setLibrary(list) { library = list; for (const s of slots) s.kept.replaceChildren(el('option', { value: '', textContent: list.length ? 'Choose one' : 'No pictures kept yet' }), ...list.map((c) => el('option', { value: c.id, textContent: c.title }))); },
    show(shotId) { if (shown !== shotId) { shown = shotId; draw(); } },
    pictures: (shotId) => ({ startPicture: pictures.get(shotId)?.start ?? '', endPicture: pictures.get(shotId)?.end ?? '' }),
    resolution: () => resolution.value,
    wanLength: () => length.value,
    hasFrames: (shotId, key) => frames.get(shotId)?.key === key,
    setFrames(shotId, key, ends) { frames.set(shotId, { key, first: ends.first, last: ends.last }); draw(); },
    clear() { pictures.clear(); frames.clear(); shown = ''; draw(); },
  };
}
