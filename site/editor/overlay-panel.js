// "Match by eye" (browser layer): a video or a picture of yours laid see-through over the 3D view, so a shot can be lined up with it by looking.
// It is only a picture on the screen: nothing is read from it, nothing is sent, it is not saved in the world and it is never in a recorded clip.
// The file stays in this page until it is taken away or the page is closed. A video follows the preview time slider by itself.
import { offTip } from './src/editor/shell.mjs';
import { libraryChoices, libraryFile } from './film-library.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };

export function mountOverlayPanel({ app }) {
  const root = document.getElementById('overlay-panel'), host = document.getElementById('viewport');
  if (!root || !host) return;
  let shown = null, address = '', choices = [];
  const store = { get: (name) => app.keepGet(name), put: async () => {} };

  const status = el('p', { id: 'overlay-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const file = el('input', { id: 'overlay-file', type: 'file', accept: 'video/mp4,video/webm,video/quicktime,image/png,image/jpeg,image/webp', tip: 'Choose a video or picture from your computer.' }); file.setAttribute('aria-label', 'A video or picture to lay over the view');
  const kept = el('select', { id: 'overlay-library', tip: 'Choose a video or picture you have kept.' });
  const see = el('input', { id: 'overlay-strength', type: 'range', min: 10, max: 90, step: 5, value: 50, tip: 'Slide to see more of the file or of your world.' });
  const play = el('button', { id: 'overlay-play', type: 'button', textContent: 'Play the video', hidden: true, tip: 'Plays or pauses the video over the view.' });
  const time = el('input', { id: 'overlay-time', type: 'range', min: 0, max: 1, step: 0.01, value: 0, tip: 'Slide to move through the video.' });
  const timeRow = el('label', { textContent: 'Moment in the video ', hidden: true }, time);
  const off = el('button', { id: 'overlay-off', type: 'button', textContent: 'Take it away', disabled: true, tip: 'Removes the file from over the view.' });
  root.append(el('details', { id: 'match-by-eye-box', className: 'panel' },
    el('summary', { textContent: 'Match a shot by eye', tip: 'Opens a see-through picture or video over the view.' }),
    el('p', { className: 'note', textContent: 'Lay a photo or a video of the shot you want over the view, then move the view until they line up. It stays on this page only: it is not saved, sent or recorded.' }),
    el('div', { className: 'bar' }, el('label', { textContent: 'From your computer ' }, file)),
    el('div', { className: 'bar' }, el('label', { textContent: 'Or from your Library ' }, kept)),
    el('div', { className: 'bar' }, el('label', { textContent: 'See-through ' }, see)),
    el('div', { className: 'bar' }, play, timeRow, off), status));

  const say = (text, ok = true) => { status.textContent = text; status.dataset.ok = String(ok); };
  const video = () => (shown && shown.tagName === 'VIDEO' ? shown : null);
  const draw = () => {
    const v = video();
    play.hidden = !v; timeRow.hidden = !v; offTip(off, !shown, 'Add a picture or clip above first.');
    play.textContent = v && !v.paused ? 'Pause the video' : 'Play the video';
  };
  function takeAway() {
    if (shown) { if (video()) shown.pause(); shown.remove(); shown = null; }
    if (address) { URL.revokeObjectURL(address); address = ''; }
    draw();
  }
  function show(blob, name) {
    const isVideo = String(blob.type).startsWith('video/'), isPicture = String(blob.type).startsWith('image/');
    if (!isVideo && !isPicture) { say(`${name} is not a video or a picture.`, false); return; }
    takeAway();
    address = URL.createObjectURL(blob);
    const n = isVideo ? el('video', { muted: true, playsInline: true, loop: true, preload: 'auto' }) : el('img', { alt: '' });
    n.id = 'view-overlay'; n.setAttribute('aria-hidden', 'true');
    Object.assign(n.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'contain', pointerEvents: 'none', opacity: String(see.value / 100) });
    n.addEventListener('error', () => { if (shown !== n) return; takeAway(); say(`This browser cannot show ${name}.`, false); });
    if (isVideo) {
      n.addEventListener('loadedmetadata', () => { time.max = String(Number.isFinite(n.duration) ? n.duration : 1); time.value = '0'; follow(); });
      for (const e of ['play', 'pause']) n.addEventListener(e, draw);
      n.addEventListener('timeupdate', () => { time.value = String(n.currentTime); });
    }
    n.src = address; shown = n; host.append(n); draw();
    say(`${name} is over the view. Turn and move the view until they line up.`);
  }
  // the preview time of the shoot moves the video to the same second
  function follow() {
    const v = video(), scrub = document.getElementById('shoot-scrub');
    if (!v || !v.paused || !scrub || !Number.isFinite(v.duration)) return;
    v.currentTime = Math.min(Number(scrub.value) || 0, Math.max(0, v.duration - 0.05));
  }
  document.addEventListener('input', (e) => { if (e.target.id === 'shoot-scrub') follow(); });
  file.addEventListener('change', () => { const f = file.files && file.files[0]; file.value = ''; if (f) show(f, f.name); });
  see.addEventListener('input', () => { if (shown) shown.style.opacity = String(see.value / 100); });
  play.addEventListener('click', () => { const v = video(); if (!v) return; if (v.paused) v.play().catch(() => say('The video could not be played.', false)); else v.pause(); });
  time.addEventListener('input', () => { const v = video(); if (v) { v.pause(); v.currentTime = Number(time.value); } });
  off.addEventListener('click', () => { takeAway(); say('Taken away.'); });

  async function readLibrary() {
    try { const c = await libraryChoices(store); choices = [...c.videos, ...c.pictures]; } catch { choices = []; }
    kept.replaceChildren(el('option', { value: '', textContent: choices.length ? 'Choose one' : 'Nothing kept yet' }), ...choices.map((x) => el('option', { value: x.id, textContent: x.title })));
  }
  kept.addEventListener('change', async () => {
    const c = choices.find((x) => x.id === kept.value); kept.value = ''; if (!c) return;
    const blob = await libraryFile(c.clip.id).catch(() => null);
    if (blob) show(new Blob([blob], { type: c.clip.type }), c.title); else say(`${c.title} is no longer in this browser.`, false);
  });
  root.querySelector('details').addEventListener('toggle', (e) => { if (e.target.open) readLibrary(); });
  document.addEventListener('syok:library', () => { if (root.querySelector('details').open) readLibrary(); });
  readLibrary(); draw();
}
