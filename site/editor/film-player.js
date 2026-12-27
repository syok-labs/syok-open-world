// Film player (browser layer): the preview of the Film Editor. Videos play in hidden elements kept in step with the sound clock; each frame is drawn by film-draw.js.
import { filmLength, endOf, usesAsset, secondAt, speedOf, tailOf } from './src/timeline.mjs';
import { drawFrame, loadFonts } from './film-draw.js';
import { readSounds, scheduleMix, RATE } from './film-sound.js';

const AHEAD = 2;          // seconds: a video this close to its cut is opened and waiting on its first frame
const SLIP = 0.12;        // seconds a playing video may be off before it is put right

// file(clipId) gives the kept Blob or undefined. onFrame(frame, playing) is called whenever the shown frame changes, onLoading(on) around getting the sound ready.
export function createPlayer({ canvas, file, onFrame, onLoading }) {
  const g = canvas.getContext('2d');
  let line = false, film = null, frame = 0, playing = false, ctx = null, nodes = [], startedAt = 0, startedFrame = 0, raf = 0, turn = 0;
  const addresses = new Map();        // clip id -> promise of an address on this page, or null
  const videos = new Map();           // item id -> { el, asset }
  const stills = new Map();           // clip id -> <img>
  const sounds = new Map();           // clip id -> AudioBuffer or null (no sound)
  const address = (asset) => { if (!addresses.has(asset)) addresses.set(asset, file(asset).then((b) => (b ? URL.createObjectURL(b) : null), () => null)); return addresses.get(asset); };
  const redraw = () => { if (film) drawFrame(g, film, frame, pictureOf, { guides: true, line }); };

  function videoFor(item) {
    let v = videos.get(item.id);
    if (v && v.asset !== item.asset) { drop(item.id); v = null; }
    if (!v) {
      const el = document.createElement('video'); el.muted = true; el.playsInline = true; el.preload = 'auto';
      v = { el, asset: item.asset }; videos.set(item.id, v);
      for (const e of ['seeked', 'loadeddata']) el.addEventListener(e, () => { if (!playing) redraw(); });
      // Those two events can come before the new frame can be drawn (Chrome then paints nothing, or the frame before), and nothing would draw again.
      // The browser calls this each time a frame really is ready, so the still preview is drawn once more then.
      const painted = () => { if (videos.get(item.id) !== v) return; if (!playing) redraw(); el.requestVideoFrameCallback(painted); };
      el.requestVideoFrameCallback?.(painted);
      address(item.asset).then((url) => { if (url && videos.get(item.id) === v) { el.src = url; if (!playing) place(item, el); } });
    }
    return v.el;
  }
  function drop(id) { const v = videos.get(id); if (!v) return; v.el.pause(); v.el.removeAttribute('src'); v.el.load(); videos.delete(id); }
  // past its end an item is only shown under a cross-dissolve, and then its file runs on
  const timeIn = (item) => secondAt(film, item, item.start + Math.min(item.length + tailOf(film, item) - 1, Math.max(0, frame - item.start)));
  function place(item, el) { const t = timeIn(item); if (Math.abs(el.currentTime - t) > 0.25 / film.fps) el.currentTime = t; }

  function pictureOf(item) {
    if (item.kind === 'image') {
      let img = stills.get(item.asset);
      if (!img) { img = new Image(); stills.set(item.asset, img); img.addEventListener('load', () => { if (!playing) redraw(); }); address(item.asset).then((url) => { if (url) img.src = url; }); }
      return img.naturalWidth ? { source: img, width: img.naturalWidth, height: img.naturalHeight } : null;
    }
    const el = videoFor(item);
    return el.readyState >= 2 ? { source: el, width: el.videoWidth, height: el.videoHeight } : null;
  }
  // Opens the videos at and just after the playhead, closes the rest, and keeps the playing ones in step.
  function sync() {
    const near = AHEAD * film.fps, keep = new Set();
    for (const item of film.items) {
      const last = endOf(item) + tailOf(film, item);
      if (item.kind !== 'video' || frame >= last + 1 || item.start > frame + near) continue;
      keep.add(item.id);
      const el = videoFor(item), on = frame >= item.start && frame < last;
      el.playbackRate = speedOf(item);
      if (playing && on) {
        if (Math.abs(el.currentTime - timeIn(item)) > SLIP) el.currentTime = timeIn(item);
        if (el.paused) el.play().catch(() => {});
      } else { if (!el.paused) el.pause(); if (el.readyState >= 1) place(item, el); }
    }
    for (const id of [...videos.keys()]) if (!keep.has(id)) drop(id);
  }
  const silence = () => { for (const n of nodes) { try { n.stop(); } catch { /* it had ended */ } } nodes = []; };
  function show(next) { frame = next; sync(); redraw(); onFrame(frame, playing); }
  function tick() {
    if (!playing) return;
    const next = startedFrame + Math.floor(Math.max(0, ctx.currentTime - startedAt) * film.fps), end = filmLength(film);
    if (next >= end) { pause(); show(Math.max(0, end - 1)); return; }
    if (next !== frame) show(next); else redraw();
    raf = requestAnimationFrame(tick);
  }
  async function play() {
    if (playing || !film || !filmLength(film)) return;
    const mine = ++turn;
    ctx ??= new AudioContext({ sampleRate: RATE });
    if (frame >= filmLength(film) - 1) frame = 0;
    playing = true; onFrame(frame, true);
    onLoading(true);
    try { await Promise.all([ctx.resume(), loadFonts(film), readSounds(ctx, film, file, sounds)]); } finally { onLoading(false); }
    if (mine !== turn || !playing) return;
    startedAt = ctx.currentTime + 0.05; startedFrame = frame;
    nodes = scheduleMix(ctx, film, sounds, frame / film.fps, Infinity, startedAt);
    sync(); raf = requestAnimationFrame(tick);
  }
  function pause() {
    if (!playing) return;
    turn++; playing = false; cancelAnimationFrame(raf); silence(); sync(); redraw(); onFrame(frame, false);
  }
  return {
    play, pause, redraw,
    setLine(on) { line = on; redraw(); },
    playing: () => playing, frame: () => frame, sounds,
    seek(to) { const was = playing; pause(); show(Math.max(0, Math.min(Math.round(to), Math.max(0, filmLength(film) - 1)))); if (was) play(); },
    // The film changed. The preview stops, because the sound that is already playing belongs to the film as it was.
    setFilm(next) {
      pause(); film = next;
      for (const a of sounds.keys()) if (!usesAsset(film, a)) sounds.delete(a);   // decoded sound is large
      if (canvas.width !== film.width || canvas.height !== film.height) { canvas.width = film.width; canvas.height = film.height; }
      loadFonts(film).then(() => { if (!playing) redraw(); });
      show(Math.min(frame, Math.max(0, filmLength(film) - 1)));
    },
  };
}
