// The sounds of the effects and of rain, heard in the 3D view while the person has ticked "Hear them". Off until then. Made on this device
// from numbers (./src/soundmake.mjs), like the film's background sounds: nothing is downloaded or sent, and nothing is saved in the world.
import { soundRecipe, MAKE_RATE } from './src/soundmake.mjs';
import { EFFECT_SOUNDS } from './src/scenesound.mjs';
import { fallsFrom, amountOf } from './src/weather.mjs';
import { renderRecipe } from './soundmake-render.js';

const LOOPS = { fire: { seconds: 8, gain: 0.7 }, rain: { seconds: 8, gain: 0.6 }, water: { seconds: 8, gain: 0.5 } };

export function createEffectSound({ app, scene, clock, box }) {
  let ctx = null, timer = 0;
  const buffers = new Map(), loops = new Map(), seen = new Map(); // sound -> buffer promise; sound -> { node, gain }; effect id -> the time it last happened
  const host = document.getElementById('viewport');
  const buffer = (sound) => {
    if (!buffers.has(sound)) {
      buffers.set(sound, renderRecipe(soundRecipe(sound, { seconds: LOOPS[sound]?.seconds, seed: 3 })).then((samples) => {
        const b = ctx.createBuffer(1, samples.length, MAKE_RATE); b.copyToChannel(samples, 0); return b;
      }));
    }
    return buffers.get(sound);
  };
  const play = (sound, loop, volume) => buffer(sound).then((b) => {
    if (!ctx) return null;
    const node = ctx.createBufferSource(), gain = ctx.createGain();
    node.buffer = b; node.loop = loop; gain.gain.value = volume;
    node.connect(gain).connect(ctx.destination); node.start();
    return { node, gain };
  });
  const stopLoop = (sound) => { const l = loops.get(sound); loops.delete(sound); l?.then?.((x) => x?.node.stop()); };

  function tick() {
    const heard = host.clientWidth > 0 && !document.hidden && !scene.userData.recording;
    const { items, time, still } = clock(), world = app.nlStore().getWorld();
    const wanted = new Map();
    if (heard) {
      if (fallsFrom(world.sky) === 'rain') wanted.set('rain', LOOPS.rain.gain * Math.max(0.3, amountOf(world.sky)));
      for (const it of items) {
        const sound = EFFECT_SOUNDS[it.effect];
        const on = time >= it.start && (it.loop || time < it.start + it.length);
        if (sound && LOOPS[sound]) { if (on) wanted.set(sound, LOOPS[sound].gain); continue; }
        if (!sound || still) continue;
        // a blast or a splash: once each time it happens
        const when = on ? it.start + Math.floor((time - it.start) / it.length) * it.length : -1;
        const fresh = when >= 0 && seen.has(it.id) ? seen.get(it.id) !== when : when >= 0 && time - when < 0.3;
        seen.set(it.id, when);
        if (fresh) { play(sound, false, 0.8); box.dataset.shots = String(Number(box.dataset.shots ?? 0) + 1); }
      }
    }
    for (const sound of [...loops.keys()]) if (!wanted.has(sound)) stopLoop(sound);
    for (const [sound, volume] of wanted) {
      if (!loops.has(sound)) loops.set(sound, play(sound, true, volume));
      else loops.get(sound).then((x) => { if (x) x.gain.gain.value = volume; });
    }
    box.dataset.playing = [...wanted.keys()].sort().join(' ');
  }

  return {
    // Must be called from a press, or the browser keeps the page quiet.
    start() {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;
      ctx ??= new Ctx({ sampleRate: MAKE_RATE });
      ctx.resume?.();
      seen.clear();
      if (!timer) timer = setInterval(tick, 100);
      tick();
      return true;
    },
    stop() {
      clearInterval(timer); timer = 0;
      for (const sound of [...loops.keys()]) stopLoop(sound);
      box.dataset.playing = '';
    },
  };
}
