// Sound maker (Sound for this film): ambience, sound effects and a simple temp music track made from nothing but numbers, on this device.
// Pure: no DOM, no Web Audio, no network, no sample files. A "recipe" lists noise beds, short noise hits and tones with their times and
// loudness; site/editor/soundmake-render.js plays a recipe into an OfflineAudioContext. The same kind, settings and seed give the same recipe.

export const MAKE_RATE = 48000;
export const MAX_MAKE_SECONDS = 600;
export const LOOP_SECONDS = 11;
export const SURFACES = Object.freeze(['pavement', 'wood', 'grass', 'gravel', 'sand', 'snow', 'tile', 'heels', 'leaves', 'puddle']);
export const SOUNDS = Object.freeze({
  rain: 'Rain', wind: 'Wind', waves: 'Sea waves', water: 'Water lapping', crowd: 'Crowd murmur', city: 'City hum', room: 'Quiet room',
  footsteps: 'Footsteps', door: 'Door', whoosh: 'Whoosh',
  fire: 'Crackling fire', blast: 'Explosion', splash: 'Splash',
});
export const SHORT_SECONDS = Object.freeze({ door: 1.4, whoosh: 1.1, footsteps: 4, blast: 2.6, splash: 1.3 });
export const MOOD_MODES = Object.freeze(['major', 'minor']);
export const MIN_BPM = 50, MAX_BPM = 150, DEFAULT_BPM = 80;

const r4 = (v) => Math.round(v * 1e4) / 1e4;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const TAU = Math.PI * 2;

// A small seeded number source (mulberry32): the same seed gives the same numbers on every computer.
export function random(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One loop of noise. colour: white (hiss), pink (softer), brown (rumble), drops (single rain drops).
export function noiseSamples(colour, length, seed) {
  const out = new Float32Array(length), next = random(seed);
  if (colour === 'drops') {
    for (let i = 0; i < length; i += 1 + Math.floor(next() * 900)) {
      const size = 0.15 + next() * next() * 0.85, f = 0.15 + next() * 0.5;
      for (let k = 0; k < 160; k++) out[(i + k) % length] += size * Math.exp(-k / 28) * Math.sin(k * f * TAU * 0.5);
    }
    return out;
  }
  let last = 0, b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < length; i++) {
    const w = next() * 2 - 1;
    if (colour === 'brown') { last = (last + 0.02 * w) / 1.02; out[i] = clamp(last * 3.5, -1, 1); }
    else if (colour === 'pink') { b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; out[i] = clamp((b0 + b1 + b2 + w * 0.1848) * 0.2, -1, 1); }
    else out[i] = w;
  }
  return out;
}

// A loudness line with a new random value every `every` seconds (from..to), so a bed never sounds like a machine.
function wander(next, seconds, every, lo, hi) {
  const out = [[0, r4(lo + next() * (hi - lo))]];
  for (let t = every * (0.5 + next()); t < seconds; t += every * (0.5 + next())) out.push([r4(t), r4(lo + next() * (hi - lo))]);
  out.push([r4(seconds), r4(lo + next() * (hi - lo))]);
  return out;
}
const flat = (seconds, g) => [[0, g], [seconds, g]];
const bed = (colour, seed, filter, env, speed = 1) => ({ colour, seed, speed, filter, env });
const hit = (t, dur, gain, colour, type, freq, q, extra = {}) => ({ t: r4(t), dur: r4(dur), gain: r4(gain), colour, filter: { type, freq: r4(freq), q }, attack: 0.004, ...extra });

// One footfall on each surface: [seconds, loudness, noise colour, filter, frequency, sharpness, seconds after the first].
const STEP = {
  pavement: [[0.07, 1, 'white', 'bandpass', 1700, 1.2, 0], [0.09, 0.8, 'brown', 'lowpass', 320, 0.7, 0]],
  wood: [[0.11, 1, 'brown', 'bandpass', 240, 4, 0], [0.05, 0.45, 'white', 'bandpass', 1300, 2, 0.004]],
  grass: [[0.16, 0.55, 'pink', 'highpass', 1400, 0.7, 0], [0.12, 0.5, 'brown', 'lowpass', 260, 0.7, 0]],
  gravel: [[0.05, 0.9, 'white', 'bandpass', 2600, 0.9, 0], [0.05, 0.7, 'white', 'bandpass', 3400, 1.4, 0.03], [0.06, 0.6, 'white', 'bandpass', 1900, 1.4, 0.07], [0.1, 0.5, 'brown', 'lowpass', 300, 0.7, 0]],
  sand: [[0.2, 0.6, 'pink', 'bandpass', 900, 0.6, 0]],
  snow: [[0.13, 0.7, 'white', 'lowpass', 2100, 1, 0], [0.13, 0.55, 'pink', 'bandpass', 700, 1.5, 0.06]],
  tile: [[0.04, 1, 'white', 'bandpass', 2400, 2.5, 0], [0.07, 0.7, 'brown', 'lowpass', 400, 0.8, 0]],
  heels: [[0.025, 1, 'white', 'bandpass', 3200, 4, 0], [0.04, 0.5, 'white', 'bandpass', 2000, 3, 0.09]],
  leaves: [[0.08, 0.7, 'white', 'highpass', 2500, 0.8, 0], [0.09, 0.55, 'white', 'bandpass', 3800, 1.2, 0.05], [0.1, 0.4, 'pink', 'highpass', 1500, 0.7, 0.1]],
  puddle: [[0.09, 0.8, 'white', 'bandpass', 1100, 0.8, 0], [0.18, 0.55, 'pink', 'highpass', 2000, 0.6, 0.03]],
};
function stepHits(next, times, surface, loud = 1) {
  const out = [];
  times.forEach((t, n) => {
    const foot = n % 2 ? 0.93 : 1.07, level = loud * (0.8 + next() * 0.35);
    for (const [dur, g, colour, type, freq, q, after] of STEP[surface]) out.push(hit(t + after, dur, g * level, colour, type, freq * foot * (0.9 + next() * 0.2), q, { offset: r4(next() * (LOOP_SECONDS - 1)) }));
  });
  return out;
}

function checkCommon(seconds, seed) {
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_MAKE_SECONDS) throw new Error(`A made sound is more than 0 and at most ${MAX_MAKE_SECONDS} seconds long.`);
  if (!Number.isInteger(seed) || seed < 0) throw new Error('The variation number must be a whole number, 0 or more.');
}

// kind: a key of SOUNDS. opts: { seconds, seed, surface, times (footsteps: the moment of every step, seconds) }.
export function soundRecipe(kind, { seconds, seed = 1, surface = 'pavement', times } = {}) {
  if (!Object.hasOwn(SOUNDS, kind)) throw new Error(`There is no made sound called "${kind}".`);
  const long = seconds ?? SHORT_SECONDS[kind] ?? 10;
  checkCommon(long, seed);
  const next = random(seed * 31 + Object.keys(SOUNDS).indexOf(kind) + 1), s = () => Math.floor(next() * 1e9);
  const out = { kind, seconds: long, seed, peak: 0.35, beds: [], hits: [], tones: [] };
  if (kind === 'rain') {
    out.beds.push(bed('pink', s(), { type: 'highpass', freq: 500, q: 0.5 }, wander(next, long, 2, 0.5, 0.75)), bed('drops', s(), { type: 'bandpass', freq: 2800, q: 0.6 }, wander(next, long, 3, 0.6, 1)), bed('brown', s(), { type: 'lowpass', freq: 500, q: 0.5 }, flat(long, 0.2)));
  } else if (kind === 'wind') {
    out.beds.push(bed('brown', s(), { type: 'bandpass', freq: 320, q: 0.8 }, wander(next, long, 2.2, 0.25, 1)), bed('pink', s(), { type: 'bandpass', freq: 750, q: 3 }, wander(next, long, 1.7, 0, 0.4), 0.9));
  } else if (kind === 'waves' || kind === 'water') {
    const sea = kind === 'waves', env = [[0, sea ? 0.15 : 0.1]], foam = [[0, 0]];
    for (let t = 0; t < long;) {
      const period = sea ? 6 + next() * 4 : 1.2 + next() * 1.4, crest = t + period * (sea ? 0.45 : 0.3);
      env.push([r4(crest), r4(0.7 + next() * 0.3)], [r4(t + period), r4(sea ? 0.12 : 0.05)]);
      foam.push([r4(crest - period * 0.1), 0.05], [r4(crest + period * 0.12), r4(0.3 + next() * 0.3)], [r4(t + period), 0]);
      t += period;
    }
    out.beds.push(bed('brown', s(), { type: 'lowpass', freq: sea ? 650 : 900, q: 0.6 }, env), bed('white', s(), { type: 'highpass', freq: sea ? 1800 : 2600, q: 0.5 }, foam.map(([t, g]) => [t, r4(g * (sea ? 0.5 : 0.25))])));
    if (!sea) out.peak = 0.22;
  } else if (kind === 'crowd') {
    for (const [freq, speed] of [[310, 1], [480, 0.93], [650, 1.07], [860, 0.87], [1150, 1.13]]) out.beds.push(bed('pink', s(), { type: 'bandpass', freq, q: 4 }, wander(next, long, 0.16, 0.05, freq < 900 ? 1 : 0.55), speed));
    out.beds.push(bed('brown', s(), { type: 'lowpass', freq: 600, q: 0.5 }, flat(long, 0.3)));
    out.peak = 0.25;
  } else if (kind === 'city') {
    out.beds.push(bed('brown', s(), { type: 'lowpass', freq: 380, q: 0.6 }, wander(next, long, 3, 0.55, 0.85)), bed('pink', s(), { type: 'bandpass', freq: 900, q: 0.5 }, wander(next, long, 4, 0.08, 0.2)));
    for (let t = 1 + next() * 3; t < long; t += 3 + next() * 6) out.hits.push(hit(t, Math.min(3, long - t), 0.35 + next() * 0.3, 'pink', 'bandpass', 420 + next() * 500, 0.9, { attack: 1.4, offset: r4(next() * 5) }));
    out.tones.push({ t: 0, dur: long, gain: 0.04, wave: 'sine', freq: 98, attack: 0.5, release: 0.5 });
    out.peak = 0.25;
  } else if (kind === 'room') {
    out.beds.push(bed('brown', s(), { type: 'lowpass', freq: 220, q: 0.5 }, flat(long, 0.8)), bed('pink', s(), { type: 'bandpass', freq: 1500, q: 0.4 }, flat(long, 0.05)));
    out.peak = 0.08;
  } else if (kind === 'footsteps') {
    if (!SURFACES.includes(surface)) throw new Error(`The ground must be one of ${SURFACES.join(', ')}.`);
    const when = times ?? Array.from({ length: Math.ceil(long / 0.55) }, (_, i) => 0.15 + i * 0.55);
    out.hits = stepHits(next, when.filter((t) => t >= 0 && t < long - 0.02), surface);
    out.surface = surface;
  } else if (kind === 'door') {
    for (let i = 0; i < 5; i++) out.tones.push({ t: r4(i * 0.1), dur: 0.12, gain: 0.12, wave: 'sawtooth', freq: r4(190 + next() * 90 + i * 25), endFreq: r4(260 + next() * 90 + i * 25), attack: 0.03, release: 0.05, lowpass: 1100 });
    out.hits.push(hit(0.02, 0.05, 0.5, 'white', 'bandpass', 2200, 2), hit(0.82, 0.3, 1, 'brown', 'lowpass', 280, 1.2), hit(0.83, 0.05, 0.6, 'white', 'bandpass', 1500, 2));
    out.peak = 0.5;
  } else if (kind === 'fire') {
    // a low roar that flickers, and dry cracks at uneven moments
    out.beds.push(bed('brown', s(), { type: 'lowpass', freq: 420, q: 0.7 }, wander(next, long, 0.35, 0.35, 0.8)), bed('pink', s(), { type: 'bandpass', freq: 1100, q: 0.6 }, wander(next, long, 0.5, 0.02, 0.14)));
    for (let t = 0.05 + next() * 0.2; t < long - 0.05; t += 0.03 + next() * next() * 0.5) out.hits.push(hit(t, 0.008 + next() * 0.03, 0.15 + next() * next() * 0.85, 'white', 'bandpass', 1500 + next() * 3500, 1.5 + next() * 3, { attack: 0.001, offset: r4(next() * 8) }));
    out.peak = 0.3;
  } else if (kind === 'blast') {
    out.hits.push(hit(0, Math.min(0.12, long), 1, 'white', 'lowpass', 3500, 0.7, { attack: 0.002 }), hit(0.01, long * 0.95, 1, 'brown', 'lowpass', 900, 0.9, { attack: 0.01, sweepTo: 90 }), hit(0.05, long * 0.6, 0.5, 'pink', 'bandpass', 500, 0.6, { attack: 0.02, offset: r4(next() * 5) }));
    for (let t = 0.15; t < long * 0.7; t += 0.04 + next() * 0.12) out.hits.push(hit(t, 0.02 + next() * 0.05, 0.35 * (1 - t / long), 'white', 'bandpass', 700 + next() * 2200, 2, { offset: r4(next() * 8) }));
    out.tones.push({ t: 0, dur: r4(long * 0.7), gain: 0.5, wave: 'sine', freq: 70, endFreq: 30, attack: 0.005, release: r4(long * 0.55) });
    out.peak = 0.6;
  } else if (kind === 'splash') {
    out.hits.push(hit(0, Math.min(0.18, long), 0.9, 'white', 'bandpass', 900, 0.7, { attack: 0.005 }), hit(0.03, long * 0.7, 0.8, 'pink', 'highpass', 1600, 0.6, { attack: 0.08, offset: r4(next() * 5) }));
    for (let t = 0.2; t < long * 0.9; t += 0.025 + next() * 0.09) out.tones.push({ t: r4(t), dur: 0.05, gain: r4(0.2 * (1 - t / long)), wave: 'sine', freq: r4(600 + next() * 900), endFreq: r4(1300 + next() * 1200), attack: 0.003, release: 0.03 });
    out.peak = 0.45;
  } else {                                   // whoosh
    out.hits.push(hit(0, long * 0.95, 1, 'pink', 'bandpass', 260, 1.4, { attack: long * 0.55, sweepTo: 2600, offset: r4(next() * 5) }));
    out.peak = 0.5;
  }
  return out;
}

// ---- the temp music track: a slow chord pad and a low pulse ----
const CHORDS = { major: [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]], minor: [[0, 3, 7], [8, 12, 15], [3, 7, 10], [10, 14, 17]] };
const HOME = 220;                             // the note A, in hertz
const note = (semitones) => r4(HOME * 2 ** (semitones / 12));
export function scoreRecipe({ seconds, bpm = DEFAULT_BPM, mode = 'major', seed = 1 } = {}) {
  checkCommon(seconds, seed);
  if (!MOOD_MODES.includes(mode)) throw new Error('The mood must be major or minor.');
  if (!Number.isFinite(bpm) || bpm < MIN_BPM || bpm > MAX_BPM) throw new Error(`The tempo must be ${MIN_BPM} to ${MAX_BPM} beats a minute.`);
  const next = random(seed * 17 + (mode === 'minor' ? 5 : 3)), key = Math.floor(next() * 7) - 3, beat = 60 / bpm, bar = beat * 4;
  const out = { kind: 'score', seconds, seed, bpm, mode, peak: 0.3, beds: [], hits: [], tones: [] };
  for (let i = 0, t = 0; t < seconds - 0.05; i++, t += bar) {
    const last = t + bar >= seconds - 0.05, chord = CHORDS[mode][last ? 0 : i % 4], dur = Math.min(bar + 0.3, seconds - t);
    for (const n of chord) out.tones.push({ t: r4(t), dur: r4(dur), gain: 0.16, wave: 'triangle', freq: note(key + n), attack: r4(Math.min(0.5, dur / 3)), release: r4(Math.min(0.6, dur / 3)), lowpass: 1400 });
    for (let b = 0; b < 4; b++) {
      const at = t + b * beat; if (at >= seconds - 0.1) break;
      out.tones.push({ t: r4(at), dur: r4(Math.min(beat * 0.8, seconds - at)), gain: b ? 0.22 : 0.34, wave: 'sine', freq: note(key + chord[0] - 12), attack: 0.01, release: r4(Math.min(beat * 0.6, (seconds - at) * 0.6)) });
      if (b % 2 && next() > 0.35) out.tones.push({ t: r4(at), dur: r4(Math.min(beat, seconds - at)), gain: 0.07, wave: 'sine', freq: note(key + chord[Math.floor(next() * 3)] + 12), attack: 0.02, release: r4(Math.min(beat * 0.7, (seconds - at) * 0.6)) });
    }
  }
  return out;
}

// A WAV file (16-bit, one channel) of the samples.
export function wavBytes(samples, rate = MAKE_RATE) {
  const out = new Uint8Array(44 + samples.length * 2), v = new DataView(out.buffer);
  const word = (at, text) => { for (let i = 0; i < text.length; i++) out[at + i] = text.charCodeAt(i); };
  word(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); word(8, 'WAVE'); word(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  word(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.round(clamp(samples[i], -1, 1) * 32767), true);
  return out;
}
