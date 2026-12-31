// Sound maker (browser layer): plays a recording of ./sounds/ (renderSound), or a recipe from ./src/soundmake.mjs (renderRecipe), into the
// browser's offline audio renderer, on this device. Nothing is sent and no sound device is opened. The only files read are this page's own
// recordings, each the first time a sound needs it.
import { MAKE_RATE, LOOP_SECONDS, noiseSamples, random } from './src/soundmake.mjs';
import { recordingFor } from './src/soundreal.mjs';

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
  const { lane, finish } = lanesOf(ctx);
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
  return finish(recipe.peak);
}

// Adding three or more signals at one point rounds differently from run to run (the browser does not fix the order), but adding two never does.
// So sounds that overlap go to different "lanes", and the lanes are added two at a time: the same plan then gives exactly the same samples.
// finish() renders, and makes the loudest point exactly `peak`.
function lanesOf(ctx) {
  const lanes = [];
  return {
    lane(from, until) {
      let l = lanes.find((x) => x.free <= from);
      if (!l) { l = { node: ctx.createGain(), free: 0 }; lanes.push(l); }
      l.free = until;
      return l.node;
    },
    async finish(peak) {
      let sum = null;
      for (const { node } of lanes) {
        if (!sum) { sum = node; continue; }
        const two = ctx.createGain(); sum.connect(two); node.connect(two); sum = two;
      }
      sum?.connect(ctx.destination);
      const samples = (await ctx.startRendering()).getChannelData(0);
      let top = 0; for (let i = 0; i < samples.length; i++) top = Math.max(top, Math.abs(samples[i]));
      if (top > 0) { const k = peak / top; for (let i = 0; i < samples.length; i++) samples[i] *= k; }
      return samples;
    },
  };
}

// ---- recordings ----
const HOME = new URL('./sounds/', import.meta.url);
let manifest = null;
const loaded = new Map();                    // recording name -> promise of its decoded sound
async function file(name) {
  const answer = await fetch(new URL(name, HOME));
  if (!answer.ok) throw new Error(`The file ${name} could not be read.`);
  return answer;
}
// The list of recordings and their credits (sounds.json). A failed read is tried again the next time.
export function soundManifest() {
  manifest ??= file('sounds.json').then((a) => a.json()).catch((e) => { manifest = null; throw e; });
  return manifest;
}
async function recording(name) {
  const entry = (await soundManifest()).sounds?.[name];
  if (!entry || !/^[a-z0-9-]+\.mp3$/.test(entry.file)) throw new Error(`There is no recording called ${name}.`);
  if (!loaded.has(name)) {
    loaded.set(name, file(entry.file).then((a) => a.arrayBuffer()).then((b) => new OfflineAudioContext(1, 1, MAKE_RATE).decodeAudioData(b))
      .catch((e) => { loaded.delete(name); throw e; }));
  }
  return { entry, buffer: await loaded.get(name) };
}

const FADE = 0.4;                            // seconds, at both ends of a lasting sound
async function playRecording(kind, opts, recipe) {
  const name = recordingFor(kind, opts), { entry, buffer } = await recording(name);
  const next = random([...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, recipe.seed + 1));
  const takes = (entry.takes ?? []).filter(([from, long]) => from >= 0 && long > 0 && from < buffer.duration);
  if (!entry.loop && !takes.length) throw new Error(`The recording ${name} has nothing to play.`);
  const pick = () => takes[Math.floor(next() * takes.length)];
  const once = kind !== 'footsteps' && !entry.loop ? pick() : null;
  const seconds = recipe.natural && once ? once[1] : recipe.seconds;
  const length = Math.max(1, Math.round(seconds * MAKE_RATE)), ctx = new OfflineAudioContext(1, length, MAKE_RATE), { lane, finish } = lanesOf(ctx);
  // one piece of the recording, from `offset`, heard from second t; a piece cut off by the end is faded, not chopped
  const piece = (t, [offset, long], level = 1, rate = 1) => {
    const src = ctx.createBufferSource(), gain = ctx.createGain(), until = t + long / rate;
    src.buffer = buffer; src.playbackRate.value = rate; gain.gain.setValueAtTime(level, t);
    if (until > seconds) { gain.gain.setValueAtTime(level, Math.max(t, seconds - 0.05)); gain.gain.linearRampToValueAtTime(0, seconds); }
    src.connect(gain).connect(lane(t, until + 0.05)); src.start(t, offset, long);
  };
  if (kind === 'footsteps') {
    const when = opts.times ?? Array.from({ length: Math.ceil(seconds / 0.55) }, (_, i) => 0.15 + i * 0.55);
    let last = -1;
    for (const t of when.filter((x) => x >= 0 && x < seconds - 0.02).sort((a, b) => a - b)) {
      let n = Math.floor(next() * (last < 0 ? takes.length : takes.length - 1));
      if (last >= 0 && takes.length > 1 && n >= last) n += 1;                  // never the same take twice in a row
      n = Math.min(n, takes.length - 1); last = n;
      piece(t, takes[n], 10 ** (-(next() * 2) / 20), 0.97 + next() * 0.06);    // up to 2 dB softer, pitch within 3%
    }
  } else if (entry.loop) {
    const from = Math.max(0, entry.loop[0]), to = Math.min(buffer.duration, entry.loop[1]);
    if (!(to > from)) throw new Error(`The recording ${name} has nothing to repeat.`);
    const src = ctx.createBufferSource(), gain = ctx.createGain(), fade = Math.min(FADE, seconds / 2);
    src.buffer = buffer; src.loop = true; src.loopStart = from; src.loopEnd = to;
    gain.gain.setValueAtTime(0, 0); gain.gain.linearRampToValueAtTime(1, fade);
    gain.gain.setValueAtTime(1, Math.max(fade, seconds - fade)); gain.gain.linearRampToValueAtTime(0, seconds);
    src.connect(gain).connect(lane(0, Infinity)); src.start(0, from + next() * (to - from));
  } else piece(0, once);
  const samples = await finish(recipe.peak);
  if (!samples.some((v) => v !== 0)) throw new Error(`The recording ${name} is silent.`);
  return { samples, computer: false, recording: name };
}

// One sound. recipe: recipeFor() of ./src/soundreal.mjs. Gives { samples, computer }: computer is true when the recording could not be
// read, so the computer's own made sound was used. When the computer has nothing like it, this fails with a plain message.
export async function renderSound(kind, opts, recipe) {
  try { return await playRecording(kind, opts, recipe); } catch (e) {
    if (!recipe.standIn) throw new Error('That recording could not be loaded, and the computer cannot make this sound itself. Try again.', { cause: e });
    return { samples: await renderRecipe(recipe), computer: true };
  }
}
