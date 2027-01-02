// "Photo picture" (Export menu): draws the view as it is now with real light bounces, in this browser, and lets the person save it.
// The sums and words are in ./src/photopic.mjs, the copy of the view in ./photo-copy.js. The path tracer (site/vendor/pathtracer,
// about 1.5 MB) is fetched from this site only when the button is pressed. Nothing is sent anywhere.
//   mountPhotoPicture({ app, adapter, say, log, world, view, grab, pause }) -> { open() }
//     view(): { width, aspect } of the 3D view; grab(fn): runs fn(page) inside one drawing of the view; pause(on): the page's own drawing.
import { QUALITY, WIDTHS, NO_WEBGPU, NO_START, STALLED, LOST, GROUND_PHOTO_NOTE, pictureSize, wrapLine, autoWidth, secondsLeft, passLine, tooBig, leftOutLine } from './src/photopic.mjs';
import { fallsFrom, amountOf } from './src/weather.mjs';
import { collectCredits } from './src/geo.mjs';
import { AERIAL_CREDIT } from './src/groundphoto.mjs';
import { copyScene, gather, countTriangles, solidFronts } from './photo-copy.js';
import { keepClip } from './clip-keeper.js';
import { offTip } from './src/editor/shell.mjs';

const BUNDLE = '../vendor/pathtracer/pathtracer.min.mjs';   // loaded only when Photo picture is pressed
const QUIET_SECONDS = 120;   // this long on screen without any step forward and the person is told, instead of waiting for ever
const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const nextFrame = () => new Promise((done) => setTimeout(done, 30));

// for test/e2e/photopic.mjs only (?photo-test=1): a stand-in for the path tracer, which no test machine can run, and a short wait
const test = new URLSearchParams(location.search).get('photo-test') === '1' ? (window.SyokOpenWorldPhotoTest = { engine: null, quiet: null, limits: null, last: null }) : null;

// The path tracer on the graphics chip.  prepare() builds, sample() works on the picture, passes() says how far it got.
function traced(T, copy, { width, height }, { adapter, target, lost, stepped }) {
  const renderer = new T.WebGPURenderer({ antialias: false, requiredLimits: { maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize, maxBufferSize: adapter.limits.maxBufferSize } });
  let tracer = null, samples = null, complete = false;
  return {
    canvas: renderer.domElement,
    async prepare() {
      renderer.setPixelRatio(1); renderer.setSize(width, height, false);
      renderer.toneMapping = copy.tone; renderer.toneMappingExposure = copy.exposure;
      renderer.onDeviceLost = () => {};
      await renderer.init();
      const device = renderer.backend.device;
      if (!renderer.backend.isWebGPUBackend || !device) throw new Error(NO_WEBGPU);
      device.lost.then((info) => { if (info.reason !== 'destroyed') lost(); });
      device.addEventListener('uncapturederror', (e) => { if (e.error instanceof GPUOutOfMemoryError) lost(); });
      tracer = new T.WebGPUPathTracer(renderer);
      tracer.dynamicLowRes = false; tracer.renderDelay = 0; tracer.fadeDuration = 0; tracer.maxSamples = target;
      tracer.addEventListener('progress', (e) => {
        if (e.samples) samples = e.samples;
        stepped(e.stage, e.samples ? e.samples.avg : e.progress ?? 0);
      });
      tracer.addEventListener('complete', () => { complete = true; });
      await tracer.setScene(copy.scene, copy.camera);
    },
    sample() { tracer.renderSample(); },
    wait: () => renderer.backend.device.queue.onSubmittedWorkDone(),
    passes: () => (complete ? target : samples ? samples.avg : 0),
    done: () => complete || (samples?.min ?? 0) >= target,
    // the graphics chip first finishes what it was given: taking its memory away while a result is still being read back fails loudly
    async dispose() {
      const device = renderer.backend?.device, old = tracer;
      tracer = null;
      if (device) await Promise.race([device.queue.onSubmittedWorkDone().then(() => new Promise((done) => setTimeout(done, 300))), new Promise((done) => setTimeout(done, 10000))]).catch(() => {});
      for (const free of [() => old?.dispose(), () => renderer.dispose(), () => device?.destroy()]) { try { free(); } catch (e) { /* half built: what exists is freed */ } }
    },
  };
}

export function mountPhotoPicture({ app, adapter, say, log, world, view, grab, pause }) {
  const button = document.getElementById('photo-picture');
  const quality = el('select', { id: 'photo-quality', tip: 'Fine takes about five times as long and has less grain.' },
    el('option', { value: 'quick', textContent: `Quick (about ${QUALITY.quick} passes)` }), el('option', { value: 'fine', textContent: `Fine (about ${QUALITY.fine} passes)` }));
  const size = el('select', { id: 'photo-size', tip: 'How many dots wide the picture is; wider takes longer.' },
    el('option', { value: 'auto', textContent: 'Automatic' }), ...WIDTHS.map((w) => el('option', { value: String(w), textContent: `${w} wide` })));
  const picture = el('canvas', { id: 'photo-canvas', hidden: true });
  picture.setAttribute('role', 'img'); picture.setAttribute('aria-label', 'The photo picture of your view');
  const status = el('p', { id: 'photo-status' }); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const note = el('p', { id: 'photo-note', className: 'note', hidden: true });
  const start = el('button', { id: 'photo-start', type: 'button', textContent: 'Start again', tip: 'Makes a new picture of the view with these choices.' });
  const stop = el('button', { id: 'photo-stop', type: 'button', textContent: 'Stop', tip: 'Ends the work now and keeps what you see.' });
  const save = el('button', { id: 'photo-save', type: 'button', textContent: 'Save picture', tip: 'Downloads this picture to your computer as a PNG.' });
  const keep = el('button', { id: 'photo-keep', type: 'button', textContent: 'Keep in Library', tip: 'Puts a copy of this picture on your Library page.' });
  const close = el('button', { id: 'photo-close', type: 'button', textContent: 'Close', tip: 'Ends the work and frees the memory it used.' });
  const title = el('h2', { id: 'photo-title', textContent: 'Photo picture' });
  const dialog = el('dialog', { id: 'photo-dialog', className: 'photo-dialog' }, title,
    el('p', { textContent: 'Draws the view you see now with real light bounces, on your own computer. The picture gets cleaner while it works.' }),
    el('div', { className: 'photo-row' }, el('label', {}, 'Quality ', quality), el('label', {}, 'Size ', size)),
    picture, status, note, el('div', { className: 'photo-row' }, start, stop, save, keep, close));
  dialog.setAttribute('aria-labelledby', 'photo-title');
  document.body.append(dialog);

  let run = 0;            // the work under way; a new number ends the old one
  let job = null;         // { engine, copy, timer }
  let passes = 0, started = 0, credits = [];

  function state(name, words) {
    dialog.dataset.state = name; status.textContent = words;
    const busy = name === 'preparing' || name === 'rendering', has = passes >= 1 && !picture.hidden;
    // a control that is off says why in its hover sentence
    const wait = 'Not yet: the picture is still being made.';
    for (const c of [start, quality, size]) offTip(c, busy, wait);
    offTip(stop, !busy, 'Nothing is being made, so there is nothing to stop.');
    offTip(save, busy || !has, busy ? wait : 'There is no picture yet, so there is nothing to save.');
    offTip(keep, busy || !has, busy ? wait : 'There is no picture yet, so there is nothing to keep.');
  }

  function free() {
    const old = job; job = null;
    if (!old) return;
    clearInterval(old.timer);
    const release = async () => {
      const { engine, copy } = old;
      old.engine = old.copy = null;
      await engine?.dispose();
      copy?.dispose();
    };
    // a part still being built is freed when it has finished building (or after a few seconds, if it never does)
    if (old.building) Promise.race([old.building.catch(() => {}), new Promise((done) => setTimeout(done, 5000))]).then(release); else release();
    pause(false);
  }

  function end(name, words, message = null) {
    run++; free(); state(name, words);
    log({ task: 'Photo picture', status: name === 'failed' ? 'Failed' : 'Succeeded', detail: message ?? words });
  }
  const fail = (words) => end('failed', words);

  // what is on screen is what is saved: the picture, then the credits that must travel with it
  function present(source) {
    const g = picture.getContext('2d');
    g.drawImage(source, 0, 0, picture.width, picture.height);
    g.font = '16px system-ui, sans-serif'; g.textBaseline = 'middle';
    // a long credit (a model's name, author, licence and page) goes onto more lines, never squeezed: it has to be readable
    const lines = credits.flatMap((credit) => wrapLine(credit, (line) => g.measureText(line).width <= picture.width - 24));
    lines.forEach((text, i) => {
      const y = picture.height - 14 - (lines.length - 1 - i) * 24, wide = Math.min(g.measureText(text).width, picture.width - 24);
      g.fillStyle = 'rgba(255, 255, 255, 0.8)'; g.fillRect(8, y - 11, wide + 8, 22);
      g.fillStyle = '#141413'; g.fillText(text, 12, y, picture.width - 24);
    });
    picture.hidden = false;
  }

  async function make() {
    free();
    const token = ++run, current = () => token === run;
    passes = 0; picture.hidden = true; note.hidden = true; note.textContent = '';
    state('preparing', 'Checking the graphics chip.');
    let gpu = null;
    if (!test?.engine) {
      try { gpu = await navigator.gpu?.requestAdapter(); } catch (e) { gpu = null; }
      if (!current()) return;
      // a stand-in adapter made of software is far too slow for this work, and can take the whole tab down
      if (!gpu || gpu.info?.isFallbackAdapter || gpu.isFallbackAdapter) { fail(NO_WEBGPU); return; }
    }
    state('preparing', 'Fetching the photo maker (about 1.5 MB, the first time).');
    let T;
    try { T = await import(BUNDLE); } catch (e) { if (current()) fail('The photo maker could not be loaded. Check the connection and try again.'); return; }
    if (!current()) return;
    state('preparing', 'Copying the view. The page stands still for a moment.');
    await nextFrame();
    if (!current()) return;

    const target = QUALITY[quality.value] ?? QUALITY.quick;
    const shape = view(), width = Number(size.value) || autoWidth({ viewWidth: shape.width, memory: navigator.deviceMemory ?? 0 });
    const dims = pictureSize(shape.aspect, width), sky = app.getScene().sky;
    let copy = null, big = null;
    try {
      await grab((page) => {
        if (!current()) return;
        const falls = fallsFrom(sky), found = gather(page.scene, page.camera, { falls });
        const limits = test?.limits ?? { maxBinding: gpu?.limits.maxStorageBufferBindingSize, memory: navigator.deviceMemory ?? 0 };
        found.solid = solidFronts(found.meshes, page.camera, limits);
        const counts = countTriangles(found.meshes, found.solid);
        big = tooBig(counts, limits);
        if (!big) copy = copyScene(T, page, { falls, amount: falls ? amountOf(sky) : 0, found });
        if (test) test.last = { counts, big, dims, leftOut: copy ? [...copy.leftOut] : [], groundPhoto: !!copy?.groundPhoto, objects: copy?.scene.children.length ?? 0 };
      });
    } catch (e) {
      console.warn('photo picture:', e);
      if (current()) fail(`The view could not be copied: ${e.message}`);
      return;
    }
    if (!current()) { copy?.dispose(); return; }
    if (big) { fail(big); return; }

    credits = [...collectCredits(world()), ...(copy.aerial ? [AERIAL_CREDIT] : [])];
    const lines = [leftOutLine(copy.leftOut), copy.groundPhoto ? GROUND_PHOTO_NOTE : ''].filter(Boolean);
    note.textContent = lines.join(' '); note.hidden = !lines.length;
    picture.width = dims.width; picture.height = dims.height;

    pause(true);
    started = performance.now();
    let quiet = 0, last = '', first = null, latest = null, stage = 'building';
    const mine = job = { copy, engine: null, timer: 0, building: null };
    // no error is thrown when the graphics chip cannot run the work: passes just stay at nothing, so time without a step is watched
    mine.timer = setInterval(() => { if (current() && !document.hidden && ++quiet >= (test?.quiet ?? QUIET_SECONDS)) fail(passes >= 1 ? STALLED : NO_START); }, 1000);
    const stepped = (name, value) => {
      const step = `${name} ${Math.floor(value * 20)}`;   // a twentieth of the building, or of a pass, is a step forward
      stage = name;
      if (step !== last) { last = step; quiet = 0; }
    };
    const lost = () => { if (current()) fail(LOST); };
    try {
      mine.engine = (test?.engine ?? traced)(T, copy, dims, { adapter: gpu, target, lost, stepped });
      state('preparing', 'Getting the scene ready.');
      mine.building = Promise.resolve(mine.engine.prepare());
      await mine.building;
      mine.building = null;
      if (!current()) return;
      state('rendering', 'Working on the first pass. The first time this can take a minute.');
      while (current()) {
        mine.engine.sample();
        passes = Math.min(target, mine.engine.passes());
        if (passes >= 1) {
          present(mine.engine.canvas);   // drawn in the same turn as sample(), while the graphics canvas still holds it
          const now = { passes, ms: performance.now() };
          first ||= now;
          if (!latest || Math.floor(passes) > Math.floor(latest.passes)) latest = now;
          status.textContent = passLine(passes, target, secondsLeft(first, latest, target));
        } else if (stage === 'compiling') status.textContent = 'Getting the graphics chip ready. The first time this can take a minute.';
        if (mine.engine.done()) break;
        await mine.engine.wait();
        await new Promise((done) => setTimeout(done, 0));
      }
      if (!current()) return;
      passes = target;
      const took = Math.round((performance.now() - started) / 1000);
      end('done', `Done: ${target} passes in ${took} ${took === 1 ? 'second' : 'seconds'}.`);
      say({ ok: true, message: 'The photo picture is ready.' });
    } catch (e) {
      console.warn('photo picture:', e);
      if (current()) fail(e?.message === NO_WEBGPU ? NO_WEBGPU : NO_START);
    }
  }

  const fileName = () => `${(world()?.name || 'world').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'world'}-photo-picture.png`;
  const png = () => new Promise((ok, no) => picture.toBlob((b) => (b ? ok(b) : no(new Error('the picture could not be written'))), 'image/png'));

  start.addEventListener('click', () => make());
  stop.addEventListener('click', () => {
    const at = Math.floor(passes), target = QUALITY[quality.value] ?? QUALITY.quick;
    end('stopped', at >= 1 ? `Stopped at pass ${at} of ${target}. You can save what you see.` : 'Stopped before the first pass.');
  });
  save.addEventListener('click', async () => {
    try {
      const url = URL.createObjectURL(await png()), name = fileName();
      el('a', { href: url, download: name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      say({ ok: true, message: `Saved ${name} to your downloads.` });
    } catch (e) { say({ ok: false, message: `Not saved: ${e.message}.` }); }
  });
  keep.addEventListener('click', async () => {
    offTip(keep, true, 'There is nothing more to keep: this picture is in the Library.');
    try {
      await keepClip(adapter, { blob: await png(), name: fileName(), title: `Photo picture of ${world()?.name || 'my world'}`, ...(credits.length ? { note: credits.join(' ').slice(0, 500) } : {}) });
      status.textContent = 'Kept in your Library.';
    } catch (e) { offTip(keep, false); status.textContent = `Not kept: ${e.message}`; }
  });
  // Everything that ends with the dialog, done at once. The dialog's own 'close' event comes later, possibly after it has been
  // opened again, so it is only for the ways of closing that do not come through here (the Escape key).
  let ended = true;
  function shut() {
    ended = true;
    run++; free(); passes = 0; picture.hidden = true; picture.width = picture.height = 1; dialog.dataset.state = 'closed';
    if (dialog.open) dialog.close();
  }
  close.addEventListener('click', shut);
  dialog.addEventListener('close', () => { if (!dialog.open && !ended) shut(); });
  window.addEventListener('hashchange', () => { if (dialog.open) shut(); });

  function open() {
    if (dialog.open) return;
    ended = false;
    dialog.showModal();
    make();
  }
  button?.addEventListener('click', open);
  return { open };
}
