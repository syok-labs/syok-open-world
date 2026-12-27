// Plays the sample effects and a person's own Effekseer files with the vendored Effekseer runtime (site/vendor/effekseer, MIT).
// The runtime is added to the page only when a world first has such an effect. It draws into the same WebGL context as the view, after
// three.js has drawn, and three.js then forgets what it knew about the context state, as the runtime's own three.js sample does.
// The same scene time always gives the same picture: each effect is started with a fixed seed and stepped in whole frames of 1/60 s.
import { effectDef, FILE_EFFECT, isEffectFile } from './src/effects.mjs';
import { seedOf } from './src/effects-particles.mjs';
import { getEffectFiles, putEffectFiles } from './clipstore.js';

const VENDOR = new URL('../vendor/effekseer/', import.meta.url).href;
const SAMPLE_FILES = `${VENDOR}samples/`;
const OWN = 'own:';
const FPS = 60, MAX_STEPS = 3600, WAIT_MS = 20000, MAX_BYTES = 20 * 1024 * 1024;
const BROKEN = 'The effect player could not load, so sample effects and your own files are hidden. Everything else works as before.';

const nextPowerOfTwo = (v) => Math.min(2048, 2 ** Math.ceil(Math.log2(Math.max(1, v))));
function square(image) {
  const w = nextPowerOfTwo(image.width), h = nextPowerOfTwo(image.height);
  if (w === image.width && h === image.height) return image;
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  canvas.getContext('2d').drawImage(image, 0, 0, w, h);
  return canvas;
}

let runtime = null;
function loadRuntime() {
  runtime ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timer = setTimeout(() => reject(new Error('it took too long')), WAIT_MS);
    const done = (fn, value) => { clearTimeout(timer); fn(value); };
    script.onload = () => {
      const lib = globalThis.effekseer;
      if (!lib) return done(reject, new Error('it did not start'));
      lib.initRuntime(`${VENDOR}effekseer.wasm`, () => done(resolve, lib), () => done(reject, new Error('it did not start')));
    };
    script.onerror = () => done(reject, new Error('its file is missing'));
    script.src = `${VENDOR}effekseer.min.js`;
    document.head.append(script);
  });
  return runtime;
}

export function createRuntimePlayer({ invalidate, say, host: element = null }) {
  const contexts = new Map();   // renderer -> { ctx, effects: Map, playing: Map, waiting: Map }
  const own = new Map();        // file key -> Map of lower-case file name -> Blob
  const missing = new Map();    // file key -> Set of names the effect asked for and nobody gave
  let told = false;
  const host = () => element ?? document.getElementById('viewport');
  const trouble = () => { host().dataset.effectRuntime = 'failed'; if (!told) { told = true; say({ ok: false, message: BROKEN }); } };

  // The runtime asks this for every picture, model and sound an effect names. Sounds are not used: it gets an empty one, or it waits for ever.
  function resource(path, onload, onerror) {
    if (/\.(wav|ogg|mp3)$/i.test(path)) return void queueMicrotask(() => onload(new ArrayBuffer(0)));
    const fail = () => onerror?.('not found', path);
    const image = (url, after = () => {}) => {
      const img = new Image();
      img.onload = () => { after(); onload(square(img)); };
      img.onerror = () => { after(); fail(); };
      img.src = url;
    };
    if (path.startsWith(SAMPLE_FILES)) return image(path);
    const m = /^own:([0-9a-f]{64})\/(.*)$/.exec(path);
    if (!m) return fail();
    const name = m[2].split(/[\\/]/).pop(), blob = own.get(m[1])?.get(name.toLowerCase());
    if (!blob) { if (!missing.has(m[1])) missing.set(m[1], new Set()); missing.get(m[1]).add(name); return fail(); }
    if (/\.(png|jpe?g)$/i.test(name)) { const url = URL.createObjectURL(blob); return image(url, () => URL.revokeObjectURL(url)); }
    blob.arrayBuffer().then(onload, fail);
  }

  async function contextFor(renderer) {
    const lib = await loadRuntime();
    let state = contexts.get(renderer);
    if (!state) {
      renderer.resetState();
      const ctx = lib.createContext();
      ctx.init(renderer.getContext(), { instanceMaxCount: 2000, squareMaxCount: 4000 });
      ctx.setRestorationOfStatesFlag(false);
      ctx.setResourceLoader(resource);
      renderer.resetState();
      state = { ctx, effects: new Map(), playing: new Map() };
      contexts.set(renderer, state);
    }
    return state;
  }

  async function ownFiles(key) {
    if (!own.has(key)) {
      const record = await getEffectFiles(key);
      if (!record) throw new Error('Your effect file is not in this browser. Choose it again in the Effects box.');
      own.set(key, new Map(record.files.map((f) => [f.name.toLowerCase(), f.blob])));
    }
    return own.get(key);
  }

  const keyOf = (item) => (item.effect === FILE_EFFECT ? item.file.key : item.effect);

  // Loads one effect into one context, once. state.effects holds { effect, ready, done }.
  function load(renderer, state, item) {
    const key = keyOf(item);
    let entry = state.effects.get(key);
    if (entry) return entry;
    entry = { effect: null, done: false };
    state.effects.set(key, entry);
    entry.ready = (async () => {
      let data, scale, redirect;
      if (item.effect === FILE_EFFECT) {
        const files = await ownFiles(key);
        data = await files.get(item.file.name.toLowerCase()).arrayBuffer();
        scale = 0.35; redirect = (p) => `${OWN}${key}/${p}`; missing.delete(key);
      } else {
        const def = effectDef(item.effect);
        data = `${SAMPLE_FILES}${def.sample}`; scale = def.scale;
      }
      const effect = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('The effect did not finish loading.')), WAIT_MS);
        const loaded = state.ctx.loadEffect(data, scale, () => { clearTimeout(timer); queueMicrotask(() => resolve(loaded)); },
          () => { clearTimeout(timer); queueMicrotask(() => reject(new Error('The effect could not be read.'))); }, redirect);
        // the runtime says nothing at all about bytes it cannot read, so that is checked here
        if (typeof data !== 'string' && !loaded.nativeptr) { clearTimeout(timer); reject(new Error('The effect could not be read. It may be made for a newer Effekseer.')); }
      });
      renderer.resetState();
      entry.effect = effect; entry.done = true;
      host().dataset.effectRuntime = 'ready';
      invalidate();
    })();
    entry.ready.catch((e) => { entry.done = true; renderer.resetState(); if (item.effect === FILE_EFFECT) say({ ok: false, message: e.message }); else trouble(); });
    return entry;
  }

  function step(state, item, t) {
    const entry = state.effects.get(keyOf(item)), rec = state.playing.get(item.id);
    const stop = () => { rec?.handle.stop(); state.playing.delete(item.id); };
    const tau = t - item.start;
    if (!entry?.effect || !(tau >= 0) || (!item.loop && tau >= item.length)) return stop();
    const cycle = item.loop ? Math.floor(tau / item.length) : 0, local = item.loop ? tau % item.length : tau;
    const target = Math.min(MAX_STEPS, Math.floor(local * FPS + 1e-6) + 1);
    const signature = JSON.stringify([keyOf(item), item.position, item.size, item.start, item.length, item.loop, cycle]);
    let now = rec;
    if (!now || now.signature !== signature || target < now.frame) {
      stop();
      const handle = state.ctx.play(entry.effect, ...item.position);
      if (!handle) return;
      handle.setRandomSeed(seedOf(item.id) % 2147483647);
      handle.setScale(item.size, item.size, item.size);
      now = { handle, signature, frame: 0 };
      state.playing.set(item.id, now);
    }
    for (; now.frame < target; now.frame++) { state.ctx.beginUpdate(); state.ctx.updateHandle(now.handle, 1); state.ctx.endUpdate(); }
  }

  return {
    // Called after three.js has drawn the scene. timeOf(item) is the scene time that item is shown at.
    draw(renderer, camera, items, timeOf, { count = true } = {}) {
      const state = contexts.get(renderer);
      if (!state) { contextFor(renderer).then(() => invalidate(), trouble); return; }
      for (const item of items) load(renderer, state, item);
      for (const [id, rec] of state.playing) if (!items.some((i) => i.id === id)) { rec.handle.stop(); state.playing.delete(id); }
      for (const item of items) step(state, item, timeOf(item));
      if (count) host().dataset.effectHandles = String(state.playing.size);
      if (!state.playing.size) return;
      state.ctx.setProjectionMatrix(camera.projectionMatrix.elements);
      state.ctx.setCameraMatrix(camera.matrixWorldInverse.elements);
      state.ctx.draw();
      renderer.resetState();
    },
    // Loads everything a renderer will need, so that its very first frame already has the effects. Failures are told, not thrown.
    async prepare(renderer, items) {
      if (!items.length) return;
      try {
        const state = await contextFor(renderer);
        await Promise.allSettled(items.map((item) => load(renderer, state, item).ready));
      } catch { trouble(); }
    },
    release(renderer) {
      const state = contexts.get(renderer);
      if (!state) return;
      state.ctx.stopAll();
      globalThis.effekseer.releaseContext(state.ctx);
      contexts.delete(renderer);
    },
    // A person's own files: read here, tried once, kept in this browser. Returns { key, name }. Throws a sentence ready to show.
    async keep(renderer, chosen) {
      const main = chosen.find((f) => /\.(efk|efkefc)$/i.test(f.name));
      if (!main) throw new Error('Choose an effect file ending in .efk or .efkefc, with its pictures.');
      if (chosen.reduce((n, f) => n + f.size, 0) > MAX_BYTES) throw new Error('Those files are over 20 MB, so they were not used.');
      const bytes = new Uint8Array(await new Blob([...chosen].sort((a, b) => (a.name < b.name ? -1 : 1))).arrayBuffer());
      if (!isEffectFile(new Uint8Array(await main.slice(0, 4).arrayBuffer()))) throw new Error('That is not an Effekseer effect file.');
      const key = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
      own.set(key, new Map(chosen.map((f) => [f.name.toLowerCase(), f])));
      let state;
      try { state = await contextFor(renderer); } catch { trouble(); throw new Error(BROKEN); }
      state.effects.delete(key);
      const item = { effect: FILE_EFFECT, file: { key, name: main.name } };
      try { await load(renderer, state, item).ready; } catch (e) {
        state.effects.delete(key);
        const want = [...(missing.get(key) ?? [])];
        throw new Error(want.length ? `This effect also needs: ${want.join(', ')}. Choose them all together.` : e.message);
      }
      await putEffectFiles(key, { name: main.name, files: chosen.map((f) => ({ name: f.name, blob: f.slice(0, f.size, f.type) })) });
      return { key, name: main.name };
    },
  };
}
