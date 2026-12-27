// Film sound (browser layer): the mix. The preview plays it live and the export renders it to samples, through the same function.
import { soundPlan, loudnessFrom } from './src/timeline.mjs';

export const RATE = 48000;

// Decodes one kept file's sound. A video without a sound track gives null.
export async function decodeSound(ctx, file) {
  try { return await ctx.decodeAudioData(await file.arrayBuffer()); } catch { return null; }
}
// Decodes what the film plays and `sounds` (clip id -> AudioBuffer or null) does not hold yet, one file at a time so big files do not pile up in memory.
export async function readSounds(ctx, film, file, sounds) {
  for (const { asset } of soundPlan(film)) if (!sounds.has(asset)) { const blob = await file(asset).catch(() => null); sounds.set(asset, blob ? await decodeSound(ctx, blob) : null); }
}
// Starts every planned sound that is heard between `from` and `until` (film seconds) on ctx, so that film second `from` is heard at ctx second `at`.
// buffers: clip id -> AudioBuffer or null. Returns the started nodes.
export function scheduleMix(ctx, film, buffers, from, until, at = 0) {
  const nodes = [];
  for (const s of soundPlan(film)) {
    const buffer = buffers.get(s.asset), into = Math.max(0, from - s.start);
    if (!buffer || into >= s.length || s.start >= until) continue;
    const when = at + Math.max(0, s.start - from), node = ctx.createBufferSource(), gain = ctx.createGain();
    const [[t0, g0], ...rest] = loudnessFrom(s, into);
    gain.gain.setValueAtTime(g0, when);
    for (const [t, g] of rest) gain.gain.linearRampToValueAtTime(g, when + t - t0);
    node.buffer = buffer; node.connect(gain).connect(ctx.destination);
    const speed = s.speed ?? 1;   // a faster or slower item plays its sound at that speed too (the pitch moves with it)
    node.playbackRate.value = speed;
    node.start(when, s.offset + into * speed, (s.length - into) * speed);
    nodes.push(node);
  }
  return nodes;
}
// A stretch of the film's sound as samples.
export function renderMix(film, buffers, from, until) {
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.round((until - from) * RATE)), RATE);
  scheduleMix(ctx, film, buffers, from, until);
  return ctx.startRendering();
}
