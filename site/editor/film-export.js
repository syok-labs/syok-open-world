// Film export (browser layer): renders the film frame by frame, mixes the sound and writes one MP4 with the vendored Mediabunny (loaded only when Export is pressed).
// Each source video is decoded at the exact time a film frame needs, so the result does not depend on how fast this computer is. Everything stays on this page.
import { exportLength, soundPlan, endOf, secondAt, tailOf } from './src/timeline.mjs';
import { CODEC_LADDER } from './src/recorder-ui.mjs';
import { drawFrame, loadFonts } from './film-draw.js';
import { markAiBytes } from './src/aimark.mjs';
import { readSounds, renderMix, RATE } from './film-sound.js';

const MEDIABUNNY = '../vendor/mediabunny/mediabunny.min.mjs';
const SOUND_LADDER = ['aac', 'mp3', 'opus'];
const SOUND_NAMES = { aac: 'AAC', mp3: 'MP3', opus: 'Opus' }, PICTURE_NAMES = { avc: 'H.264', vp9: 'VP9', av1: 'AV1' };
const PIECE = 10;   // seconds of sound mixed at a time

// file(clipId) gives the kept Blob or undefined. progress(done, total) counts frames. signal stops the work (it then throws an AbortError).
// sounds holds the sound the preview has already decoded, and gets the rest.
// Returns { blob, frames, picture, sound, notes }: the MP4, its length in frames, the codecs used (sound null when the film is silent) and plain remarks for the person.
export async function exportFilm({ film, file, sounds, progress = () => {}, signal, ai = '', line = false }) {
  const total = exportLength(film), fps = film.fps, notes = [];   // guide notes are neither drawn (drawFrame below) nor counted
  if (!total) throw new Error(film.items.length ? 'The film holds only guide notes. Add a clip or a title first.' : 'The film is empty. Add a clip first.');
  const mb = await import(MEDIABUNNY);
  const picture = await mb.getFirstEncodableVideoCodec(CODEC_LADDER, { width: film.width, height: film.height });
  if (!picture) throw new Error('This browser cannot write video at this size. Try a smaller picture size, or use the newest Chrome or Edge.');

  // ---- open every file the film uses ----
  const files = new Map(), stills = new Map(), readers = new Map(), loud = new Set(), open = [];
  let output = null;
  try {
    for (const it of film.items) {
      if (!it.asset || files.has(it.asset)) continue;
      const blob = await file(it.asset);
      if (!blob) throw new Error(`The file of "${it.name}" is not in this browser any more. Delete it from the film or add the file again.`);
      files.set(it.asset, blob);
      if (it.kind === 'image') { stills.set(it.asset, await createImageBitmap(blob)); continue; }
      const input = new mb.Input({ source: new mb.BlobSource(blob), formats: mb.ALL_FORMATS }); open.push(input);
      if (it.kind === 'video') {
        const track = await input.getPrimaryVideoTrack();
        if (!track || !(await track.canDecode())) throw new Error(`This browser cannot read the picture of "${it.name}" for export.`);
        readers.set(it.asset, { track, first: await track.getFirstTimestamp() });
      }
      if (await input.getPrimaryAudioTrack()) loud.add(it.asset);
    }
    const plan = soundPlan(film).filter((s) => loud.has(s.asset));
    await readSounds(new OfflineAudioContext(2, 1, RATE), film, async (a) => files.get(a), sounds);
    for (const s of plan) {
      if (!sounds.get(s.asset)) throw new Error(`This browser cannot read the sound of "${s.name}". Set its volume to 0 to export without it.`);
    }
    await loadFonts(film);

    // ---- the MP4 ----
    const canvas = new OffscreenCanvas(film.width, film.height), g = canvas.getContext('2d', { alpha: false });
    output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
    const pictures = new mb.CanvasSource(canvas, { codec: picture, quality: mb.QUALITY_HIGH });
    output.addVideoTrack(pictures, { frameRate: fps });
    let sound = null, mix = null;
    if (plan.length) {
      sound = await mb.getFirstEncodableAudioCodec(SOUND_LADDER, { numberOfChannels: 2, sampleRate: RATE });
      if (!sound) throw new Error('This browser cannot write sound into an MP4. Use the newest Chrome or Edge, or mute every layer.');
      if (sound === 'opus') notes.push('The sound is in Opus, because this browser cannot write AAC. VLC and Chrome play it; some other players may stay silent.');
      mix = new mb.AudioBufferSource({ codec: sound, quality: mb.QUALITY_HIGH });
      output.addAudioTrack(mix);
    }
    await output.start();

    // One reader per item, each with canvases of its own (one clip can be on several layers at once), asked for exactly the times its frames need, in order.
    const running = new Map();
    const read = async (it) => {
      if (!running.has(it.id)) {
        const { track, first } = readers.get(it.asset);
        const times = Array.from({ length: it.length + tailOf(film, it) }, (_, k) => Math.max(first, secondAt(film, it, it.start + k)));
        running.set(it.id, { frames: new mb.CanvasSink(track, { poolSize: 2 }).canvasesAtTimestamps(times), last: null });
      }
      const r = running.get(it.id), next = await r.frames.next();
      if (next.value) r.last = next.value.canvas;   // a gap in the source holds the picture before it
      return r.last;
    };
    const shown = new Map(), hidden = new Set(film.tracks.filter((t) => t.hidden).map((t) => t.id));
    for (let frame = 0; frame < total; frame++) {
      signal?.throwIfAborted();
      if (mix && frame % (PIECE * fps) === 0) await mix.add(await renderMix(film, sounds, frame / fps, Math.min(total, frame + PIECE * fps) / fps));
      shown.clear();
      for (const it of film.items) if (it.kind === 'video' && !hidden.has(it.track) && frame >= it.start && frame < endOf(it) + tailOf(film, it)) shown.set(it.id, await read(it));
      drawFrame(g, film, frame, (it) => { const s = it.kind === 'image' ? stills.get(it.asset) : shown.get(it.id); return s ? { source: s, width: s.width, height: s.height } : null; }, { line });
      await pictures.add(frame / fps, 1 / fps);
      for (const [id, r] of running) if (((i) => endOf(i) + tailOf(film, i))(film.items.find((i) => i.id === id)) === frame + 1) { await r.frames.return(); running.delete(id); }
      progress(frame + 1, total);
    }
    await output.finalize();
    let bytes = new Uint8Array(output.target.buffer);
    if (ai) bytes = markAiBytes(bytes, ai) ?? bytes;   // `ai`: the "made with AI" word for the file (./src/aimark.mjs), or none
    return { blob: new Blob([bytes], { type: 'video/mp4' }), frames: total, picture: PICTURE_NAMES[picture], sound: SOUND_NAMES[sound] ?? null, notes };
  } catch (e) {
    if (output && output.state !== 'finalized') await output.cancel().catch(() => {});
    throw e;
  } finally { for (const i of open) i.dispose(); for (const s of stills.values()) s.close(); }
}
