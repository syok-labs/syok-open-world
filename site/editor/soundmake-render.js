// Sound maker (browser layer): plays a recipe from ./src/soundmake.mjs into the browser's offline audio renderer, on this device.
// Nothing is sent, no sound device is opened and no sound file is read.
import { MAKE_RATE, LOOP_SECONDS, noiseSamples } from './src/soundmake.mjs';

export async function renderRecipe(recipe) {
  const length = Math.max(1, Math.round(recipe.seconds * MAKE_RATE)), end = recipe.seconds;
  const ctx = new OfflineAudioContext(1, length, MAKE_RATE), buffers = new Map();
  const noise = (colour, seed) => {
    const key = `${colour}:${seed}`;
    if (!buffers.has(key)) {
      const b = ctx.createBuffer(1, LOOP_SECONDS * MAKE_RATE, MAKE_RATE); b.copyToChannel(noiseSamples(colour, b.length, seed), 0); buffers.set(key, b);
    }
    return buffers.get(key);
  };
  // Adding three or more signals at one point rounds differently from run to run (the browser does not fix the order), but adding two never does.
  // So sounds that overlap go to different "lanes", and the lanes are added two at a time: the same recipe then gives exactly the same samples.
  const lanes = [];
  const lane = (from, until) => {
    let l = lanes.find((x) => x.free <= from);
    if (!l) { l = { node: ctx.createGain(), free: 0 }; lanes.push(l); }
    l.free = until;
    return l.node;
  };
  const filter = (f) => { const n = ctx.createBiquadFilter(); n.type = f.type; n.frequency.value = f.freq; n.Q.value = f.q; return n; };
  for (const b of recipe.beds) {
    const src = ctx.createBufferSource(), gain = ctx.createGain();
    src.buffer = noise(b.colour, b.seed); src.loop = true; src.playbackRate.value = b.speed;
    gain.gain.setValueAtTime(b.env[0][1], 0);
    let last = 0;
    for (const [t, g] of b.env.slice(1)) { if (t > last) { gain.gain.linearRampToValueAtTime(g, t); last = t; } }
    src.connect(filter(b.filter)).connect(gain).connect(lane(0, Infinity)); src.start(0);
  }
  const shape = (gain, t, dur, level, attack, release) => {
    const stop = Math.min(end, t + dur), peak = Math.min(stop, t + Math.max(0.002, attack));
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(level, peak);
    if (release !== undefined) { const from = Math.max(peak, stop - release); gain.gain.setValueAtTime(level, from); }
    gain.gain.linearRampToValueAtTime(0, Math.max(peak + 0.001, stop));
    return stop;
  };
  for (const h of [...recipe.hits].sort((a, b) => a.t - b.t)) {
    if (h.t >= end) continue;
    const src = ctx.createBufferSource(), gain = ctx.createGain(), f = filter(h.filter);
    src.buffer = noise(h.colour, recipe.seed + 7); src.loop = true;
    if (h.sweepTo) { f.frequency.setValueAtTime(h.filter.freq, h.t); f.frequency.exponentialRampToValueAtTime(h.sweepTo, h.t + h.dur); }
    const stop = shape(gain, h.t, h.dur, h.gain, h.attack);
    src.connect(f).connect(gain).connect(lane(h.t, stop + 0.05)); src.start(h.t, h.offset ?? 0); src.stop(stop + 0.01);
  }
  for (const n of [...recipe.tones].sort((a, b) => a.t - b.t)) {
    if (n.t >= end) continue;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = n.wave; osc.frequency.setValueAtTime(n.freq, n.t);
    if (n.endFreq) osc.frequency.linearRampToValueAtTime(n.endFreq, n.t + n.dur);
    const stop = shape(gain, n.t, n.dur, n.gain, n.attack, n.release);
    let out = osc;
    if (n.lowpass) out = osc.connect(filter({ type: 'lowpass', freq: n.lowpass, q: 0.5 }));
    out.connect(gain).connect(lane(n.t, stop + 0.05)); osc.start(n.t); osc.stop(stop + 0.01);
  }
  let sum = null;
  for (const { node } of lanes) {
    if (!sum) { sum = node; continue; }
    const two = ctx.createGain(); sum.connect(two); node.connect(two); sum = two;
  }
  sum?.connect(ctx.destination);
  const samples = (await ctx.startRendering()).getChannelData(0);
  let top = 0; for (let i = 0; i < samples.length; i++) top = Math.max(top, Math.abs(samples[i]));
  if (top > 0) { const k = recipe.peak / top; for (let i = 0; i < samples.length; i++) samples[i] *= k; }
  return samples;
}
