// View Maker's three starts (browser layer): the Photos, One image and Text cards, and the one "run box" they share. The routes, the upload,
// the estimate and the answers are in ./src/scanjob.mjs; the pictures for Text are Picture Maker's own engines (./src/picturemaker.mjs).
// The rule: the first press only checks the connection and shows the estimate with a tick box; the second press, with the tick, sends once.
// Nothing is ever sent again by itself. A paid run is remembered in this browser until its place is kept here, so "Stop waiting", a reload
// or a failed save never needs a second paid send.
import { offTip } from './src/editor/shell.mjs';
import * as S from './src/scanjob.mjs';
import { spend, spendBlock, spendNote } from './spend-gate.js';
import * as P from './src/picturemaker.mjs';
import { laplacianVariance, fitLongSide } from './src/splatjob.mjs';
import { putAsset, getAsset, removeClip } from './clipstore.js';
import { fromFileHost } from './film-h3.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const live = (n) => { n.setAttribute('role', 'status'); n.setAttribute('aria-live', 'polite'); return n; };
const button = (id, label, tip, cls = 'vm-btn vm-quiet') => el('button', { id, tip, type: 'button', className: cls, textContent: label });
const POLL_MS = 5000, MAX_MISSES = 5;

const canvasOf = (source, width, height, side) => {
  const size = fitLongSide(width, height, side), c = el('canvas', size), g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(source, 0, 0, c.width, c.height);
  return c;
};
const jpeg = (c, quality) => new Promise((done, fail) => c.toBlob((b) => (b ? done(b) : fail(new Error('the browser could not make the picture'))), 'image/jpeg', quality));
function sharpness(c) {
  const small = canvasOf(c, c.width, c.height, 256), px = small.getContext('2d').getImageData(0, 0, small.width, small.height).data;
  const gray = new Float32Array(small.width * small.height);
  for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  return laplacianVariance(gray, small.width, small.height) ?? undefined;
}
const isVideo = (f) => String(f.type).startsWith('video') || /\.(mp4|mov|webm|m4v)$/i.test(f.name);
const stem = (name) => String(name ?? '').replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'place';

export function createStarts({ frame, open, showStart, log }) {
  const bridge = () => frame.bridge || window.SyokOpenWorldBridge || null;
  const read = async (name) => { try { return await frame.keep.get(name); } catch { return null; } };
  const put = async (name, text) => { try { await frame.keep.put(name, text); return true; } catch { return false; } };
  const drop = async (name) => { try { await frame.keep.remove?.(name); } catch { /* it will be offered again */ } };
  function needBridge() {
    const b = bridge();
    if (typeof b?.api !== 'function') return 'The Syok connection is not available on this page.';
    if (typeof b.signedIn === 'function' && !b.signedIn()) return 'Please sign in to Syok AI first.';
    return '';
  }

  // ---------- the run box (one, moved into whichever card is showing) ----------
  const estimate = el('p', { id: 'vm-estimate', className: 'vm-estimate', hidden: true });
  const tick = el('input', { id: 'vm-tick', type: 'checkbox', autocomplete: 'off', tip: 'Tick to agree that this run is billed to you.' });
  const tickRow = el('label', { id: 'vm-tick-row', hidden: true }, tick, ' I agree this run is billed to my own Modal account.');
  const make = button('vm-make', 'Make the 3D place', 'Shows the cost first; a second press sends once.', 'vm-btn');
  const stop = button('vm-stop', 'Stop waiting', 'Stops asking; the run carries on and is billed.');
  const again = button('vm-again', 'Check again', 'Asks about the earlier run; this starts nothing new.');
  const forget = button('vm-forget', 'Forget this run', 'Stops remembering that run; it is still billed.');
  const link = el('a', { id: 'vm-result-link', tip: 'Downloads the finished file from your own storage.', textContent: 'Open the saved file', target: '_blank', rel: 'noopener noreferrer', hidden: true });
  const status = live(el('p', { id: 'vm-run-status', className: 'vm-progress' }));
  const runBox = el('div', { id: 'vm-run', className: 'vm-run' }, estimate, tickRow, el('div', { className: 'vm-row' }, make, stop, again, forget, link), status);

  // idle -> staged (the estimate is on screen) -> idle again once sent. `busy`: a press is being answered or a run is being watched.
  let staged = null, busy = false, watch = 0, turn = 0, kept = null, url = '', source = null;
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); frame.say(message); };
  function draw() {
    estimate.hidden = tickRow.hidden = !staged;
    estimate.textContent = staged ? [S.scanEstimate(staged.estimate), spendNote(null)].filter(Boolean).join(' ') : '';
    make.hidden = !source;
    offTip(make, busy || !!kept || !source?.ready() || (!!staged && !tick.checked), busy || kept ? 'A run is waiting; finish it first.' : !source?.ready() ? 'Add your photos or video first.' : 'Tick the box to agree first.');
    stop.hidden = !(busy && kept);
    again.hidden = forget.hidden = busy || !kept;
    link.hidden = !url; if (url) link.href = url; else link.removeAttribute('href');
    runBox.dataset.state = busy ? 'busy' : staged ? 'staged' : kept ? 'waiting' : 'idle';
  }
  const unstage = () => { staged = null; tick.checked = false; };
  let changes = 0;   // counted, so that an upload prepared before a change is never offered or sent after it
  const changed = () => { changes++; unstage(); if (!busy && !kept) status.textContent = ''; draw(); };
  tick.addEventListener('change', draw);

  async function remember(rec) { kept = rec; if (rec) await put(S.SCAN_JOB_KEY, JSON.stringify(rec)); else await drop(S.SCAN_JOB_KEY); }

  // First press: is the connection saved? Then the upload is prepared and the estimate shown. Nothing is sent.
  async function review() {
    const src = source, was = changes, missing = needBridge();
    if (missing) { tell(false, missing); return; }
    tell(true, 'Checking your connection...');
    try {
      const call = S.SCAN.keyCall();
      if (!S.SCAN.connected(await bridge().api(call.path, call.init))) { tell(false, S.SCAN.notConnected); return; }
    } catch (e) { tell(false, `Your connection could not be checked, so nothing was sent: ${e.message}`); return; }
    tell(true, 'Getting it ready on this device...');
    const ready = await src.prepare();
    if (source !== src) return;
    if (changes !== was) { tell(true, 'Something was changed meanwhile, so press Make the 3D place again.'); return; }
    staged = ready; tick.checked = false;
    tell(true, 'Read the estimate, tick the box, then press Make the 3D place again.');
  }

  // Second press, with the tick: one send.
  async function send() {
    const job = staged;
    unstage();   // the tick is used up by this press, whatever happens next
    const over = spendBlock(null);
    if (over) { tell(false, over); return; }
    const other = S.readScanJob(await read(S.SCAN_JOB_KEY));
    if (other) { kept = other; tell(false, 'An earlier place is not here yet. Press Check again, or Forget this run.'); return; }
    url = '';
    tell(true, 'Sending...'); draw();
    let started;
    try {
      const call = S.SCAN.send(job.request);
      started = S.SCAN.started(await bridge().api(call.path, call.init));
    } catch (e) {
      const r = S.SCAN.refusal(e);
      tell(false, r.message); log('Make 3D place', 'Failed', `${job.name}: ${r.message}`);
      return;
    }
    await remember({ job: started.job, mode: job.request.mode, name: job.name, startedAt: Date.now() });
    log('Make 3D place', 'Started', `${job.name}. ${S.scanEstimate(job.estimate)}`);
    await follow(kept);
  }

  // Asks about one run until it ends, then brings its place in. Starts nothing.
  async function follow(rec) {
    const mine = ++watch, here = () => mine === watch;
    const ms = Math.min(30000, Math.max(50, Number(runBox.dataset.pollMs) || POLL_MS)), until = Date.now() + S.POLL_FOR_MS;
    let misses = 0, answer;
    tell(true, 'Started. Waiting for the place. You can press Stop waiting and check again later.'); draw();
    for (;;) {
      await new Promise((go) => setTimeout(go, ms));
      if (!here()) return;
      try { const call = S.SCAN.poll(rec.job); answer = S.SCAN.status(await bridge().api(call.path, call.init)); misses = 0; }
      catch (e) {
        if (!here()) return;
        misses += 1;
        if (e.status === 404) { await remember(null); tell(false, 'Your Modal app no longer has that run, so no place can be brought in.'); log('Make 3D place', 'Failed', `${rec.name}: the run is gone.`); return; }
        if (misses >= MAX_MISSES || Date.now() > until) { tell(false, `${e.message} The run may still be going: press Check again later.`); return; }
        continue;
      }
      if (!here()) return;
      if (answer.state === 'done') break;
      if (answer.state === 'failed') { await remember(null); tell(false, `The place could not be made: ${answer.error}`); log('Make 3D place', 'Failed', `${rec.name}: ${answer.error}`); return; }
      tell(true, answer.step ? `Your account is working: ${answer.step}` : answer.state === 'queued' ? 'Waiting for a graphics card on your account...' : 'Your account is making the place...');
      if (Date.now() > until) { tell(false, 'This is taking very long, so the page stopped asking. Press Check again later.'); return; }
    }
    await bring(rec, answer, here);
  }

  // Copies the finished file into the person's own storage, fetches it, keeps it in this browser and opens it. A failure leaves the run remembered.
  async function bring(rec, done, here) {
    const note = done.summary;
    tell(true, 'The place is made. Copying it into your storage...');
    try {
      if (!url) { const call = S.SCAN.save(rec.job), answer = await bridge().api(call.path, call.init); if (!here()) return; url = S.SCAN.saved(answer); }
      const bytes = new Uint8Array(await (await fromFileHost(url)).arrayBuffer());
      if (!here()) return;
      const format = S.scanFormat(bytes);
      if (!format) throw new Error('the file is not a 3D scan.');
      const entry = { job: rec.job, name: rec.name, format, mode: rec.mode, note, upright: done.upright };
      const stored = await keepMade(bytes, entry);
      const opened = await open(new File([bytes], `${entry.name}.${format}`), entry);
      if (!opened) throw new Error('the file could not be opened.');
      if (stored) await remember(null);
      tell(stored, stored ? `${rec.name} is open and kept in this browser.` : `${rec.name} is open, but this browser would not keep it. Press Open the saved file to download it.`);
      log('Make 3D place', 'Succeeded', `${rec.name}${note ? `: ${note}` : ''}`);
    } catch (e) {
      if (!here()) return;
      url = '';
      tell(false, `The place is made but is not here yet: ${e.message} Press Check again; that sends nothing new.`);
      log('Make 3D place', 'Failed', `${rec.name}: ${e.message}`);
    }
  }

  // A place kept under "Places you made" (also one that "Step in" made bigger). False when this browser would not keep it.
  async function keepMade(bytes, entry) {
    try {
      await putAsset(S.ASSET_PREFIX + entry.job, bytes);
      if (!(await put(S.MADE_KEY, JSON.stringify(S.addMade(S.readMade(await read(S.MADE_KEY)), entry))))) return false;
    } catch { return false; }
    drawMade();
    return true;
  }

  // One press at a time.
  async function press(work) {
    if (busy) return;
    busy = true; draw();
    const mine = ++turn;
    try { await work(); }
    catch (e) { tell(false, `That did not work: ${e.message}`); }
    finally { if (turn === mine) { busy = false; draw(); } }   // after "Stop waiting" the buttons are already free, and may be in use again
  }
  make.addEventListener('click', () => { if (!make.disabled) press(staged && tick.checked ? send : review); });
  stop.addEventListener('click', () => { watch += 1; turn += 1; busy = false; tell(true, 'Stopped waiting. The run carries on and is billed; press Check again later.'); draw(); });
  again.addEventListener('click', () => { if (kept) press(() => follow(kept)); });
  forget.addEventListener('click', async () => { watch += 1; url = ''; await remember(null); tell(true, 'Forgotten here. If the run is still going, it finishes and is billed as usual.'); draw(); });

  // ---------- places kept in this browser (on the start card) ----------
  const madeList = el('ul', { id: 'vm-made', className: 'vm-made' });
  const madeBox = el('div', { id: 'vm-made-box', hidden: true }, el('b', { textContent: 'Places you made' }), madeList);
  async function drawMade() {
    const list = S.readMade(await read(S.MADE_KEY));
    madeBox.hidden = !list.length;
    madeList.replaceChildren(...list.map((m, i) => {
      const go = button(`vm-made-${i}`, 'Open', 'Opens this kept place again.', 'vm-mini'), del = button(`vm-made-del-${i}`, 'Remove', 'Deletes this kept place from this browser.', 'vm-mini');
      go.setAttribute('aria-label', `Open ${m.name}`); del.setAttribute('aria-label', `Remove ${m.name}`);
      go.addEventListener('click', async () => {
        let bytes; try { bytes = await getAsset(S.ASSET_PREFIX + m.job); } catch { bytes = null; }
        if (!bytes) { frame.say('That place is no longer in this browser.'); return; }
        open(new File([bytes], `${m.name}.${m.format}`), m);
      });
      del.addEventListener('click', async () => {
        await put(S.MADE_KEY, JSON.stringify(S.readMade(await read(S.MADE_KEY)).filter((x) => x.job !== m.job)));
        try { await removeClip(S.ASSET_PREFIX + m.job); } catch { /* the list entry is gone all the same */ }
        drawMade();
      });
      return el('li', {}, el('span', { textContent: m.name }), go, del);
    }));
  }

  // ---------- cards ----------
  const card = (id, title, sub, ...kids) => {
    const back = button(`vm-${id}-back`, 'Back', 'Goes back to the start choices.');
    back.addEventListener('click', () => showStart());
    return el('div', { className: 'vm-card vm-startcard', id: `vm-${id}-card`, hidden: true }, el('h2', { textContent: title }), el('p', { className: 'vm-sub', textContent: sub }), ...kids, el('div', { className: 'vm-row' }, back));
  };
  const sentNote = (extra = '') => el('p', { className: 'vm-why', textContent: 'Nothing is sent until the second press. Then it goes through Syok to your own Modal account.' + extra });

  // ----- photos or one video -----
  const files = el('input', { id: 'vm-photos', type: 'file', multiple: true, accept: 'image/jpeg,image/png,image/webp,video/*', tip: 'Choose photos of one place, or one video.' });
  files.setAttribute('aria-label', 'Photos of the place, or one video');
  const quality = el('select', { id: 'vm-quality', tip: 'Full works longer for finer detail and costs more.' }, ...S.QUALITIES.map((q) => el('option', { value: q.id, textContent: q.name })));
  const progress = live(el('p', { id: 'vm-progress', className: 'vm-progress' }));
  const gate = el('ul', { id: 'vm-gate', className: 'vm-gate' }); gate.setAttribute('aria-label', 'Photo check');
  const photosCard = card('photos', 'Photos of a place',
    `Pick ${S.MIN_PHOTOS} to ${S.MAX_PHOTOS} photos of one place, or one video of a slow walk through it. ${S.FEW_PHOTOS} or more overlapping photos is safer. They are checked and made smaller on this device.`,
    el('div', { className: 'vm-row' }, files), el('div', { className: 'vm-row' }, el('label', {}, 'Quality ', quality)), progress, gate, sentNote());
  let photos = [], photoRun = 0;   // [{ name, width, height, blur, blob? (a video frame), file? }]
  const photosReady = () => photos.length > 0 && !S.photoNotes(photos).some((n) => n.level === 'stop');

  async function measure(file) {
    const out = { name: file.name, file, width: 0, height: 0 };
    try {
      const bmp = await createImageBitmap(file);
      out.width = bmp.width; out.height = bmp.height;
      out.blur = sharpness(canvasOf(bmp, bmp.width, bmp.height, 256)); bmp.close?.();
    } catch { /* unreadable: width stays 0 */ }
    return out;
  }
  // Frames of one video, read here: evenly spaced groups, the sharpest moment of each.
  async function framesOf(file, mine) {
    const video = el('video', { muted: true, preload: 'auto' }), src = URL.createObjectURL(file);
    const wait = (name) => new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error('this browser could not read that video.')), 20000);
      video.addEventListener(name, () => { clearTimeout(timer); done(); }, { once: true });
      video.addEventListener('error', () => { clearTimeout(timer); fail(new Error('this browser could not read that video.')); }, { once: true });
    });
    const seek = (t) => { const p = wait('seeked'); video.currentTime = t; return p; };
    try {
      const loaded = wait('loadeddata'); video.src = src; await loaded;
      if (!Number.isFinite(video.duration)) await seek(1e7);   // some recordings only tell their length once the end has been looked for
      const groups = S.videoFrameGroups(video.duration), out = [];
      if (!groups.length || !video.videoWidth) throw new Error('this browser could not read that video.');
      for (const [g, times] of groups.entries()) {
        const seen = [];
        for (const t of times) {
          await seek(t);
          if (mine !== photoRun) return [];
          const c = canvasOf(video, video.videoWidth, video.videoHeight, 1600);
          seen.push({ c, blur: sharpness(c) });
        }
        const best = seen[S.sharpestIndex(seen.map((s) => s.blur))];
        out.push({ name: `frame ${g + 1}`, width: video.videoWidth, height: video.videoHeight, blur: best.blur, file: await jpeg(best.c, 0.92) });
        progress.textContent = `Taking pictures from the video on this device: ${g + 1} of ${groups.length}...`;
      }
      return out;
    } finally { video.removeAttribute('src'); video.load(); URL.revokeObjectURL(src); }
  }
  async function checkPhotos() {
    const mine = ++photoRun, picked = [...files.files];
    photos = []; gate.replaceChildren(); changed(); photosCard.dataset.state = 'reading';
    if (!picked.length) { progress.textContent = ''; photosCard.dataset.state = 'idle'; return; }
    try {
      const videos = picked.filter(isVideo);
      let found = [];
      if (videos.length && picked.length > 1) throw new Error('choose either photos or one video, not both.');
      if (videos.length) found = await framesOf(picked[0], mine);
      else if (picked.length > S.MAX_PHOTOS) found = picked.map((f) => ({ name: f.name, file: f, width: 1600, height: 1200 }));   // not read: refused by count
      else for (const [i, f] of picked.entries()) {
        found.push(await measure(f));
        if (mine !== photoRun) return;
        progress.textContent = `Checked ${i + 1} of ${picked.length} photos on this device...`;
      }
      if (mine !== photoRun) return;
      photos = found;
      const notes = S.photoNotes(photos), ok = photosReady();
      gate.replaceChildren(...notes.map((n) => el('li', { className: n.level === 'stop' ? 'vm-stop' : 'vm-note', textContent: `${n.level === 'stop' ? 'Stop' : 'Note'}: ${n.text}` })));
      progress.textContent = `${videos.length ? `Took ${photos.length} pictures from the video` : `Checked ${photos.length} photo${photos.length === 1 ? '' : 's'}`} on this device. Nothing was sent.${ok ? '' : ' Not ready.'}`;
      photosCard.dataset.state = ok ? 'ready' : 'refused';
      log('Check photos', ok ? 'Succeeded' : 'Failed', progress.textContent);
    } catch (e) {
      if (mine !== photoRun) return;
      photosCard.dataset.state = 'failed'; progress.textContent = `The check could not finish: ${e?.message ?? e}`;
      log('Check photos', 'Failed', progress.textContent);
    }
    draw();
  }
  files.addEventListener('change', checkPhotos);
  quality.addEventListener('change', changed);
  async function preparePhotos() {
    const list = photos, level = quality.value, budget = S.photoBudget(list.length), out = [];
    for (const [i, p] of list.entries()) {
      const bmp = await createImageBitmap(p.file);
      const made = await S.fitPicture(async ({ side, quality: q }) => jpeg(canvasOf(bmp, bmp.width, bmp.height, side), q), budget);
      bmp.close?.();
      out.push(new Uint8Array(await made.arrayBuffer()));
      tell(true, `Getting it ready on this device: ${i + 1} of ${list.length}...`);
    }
    const zip = new Blob([S.zipPhotos(out)], { type: 'application/zip' });
    return { name: `Place from ${list.length} photos`, request: { mode: 'photos', quality: level, photos: zip }, estimate: { mode: 'photos', quality: level, count: list.length, bytes: zip.size } };
  }

  // ----- one picture (also where Text ends up) -----
  const preview = (id) => { const i = el('img', { id, alt: 'The picture the place will be made from', className: 'vm-preview', hidden: true }); return i; };
  async function pictureFrom(drawable, width, height) { return jpeg(canvasOf(drawable, width, height, S.PICTURE_SIDE), 0.92); }
  const show = (img, blob) => { if (img.src) URL.revokeObjectURL(img.src); img.hidden = !blob; if (blob) img.src = URL.createObjectURL(blob); else img.removeAttribute('src'); };
  const pictureSource = (get) => ({
    ready: () => !!get(),
    async prepare() { const p = get(); return { name: p.name, request: { mode: 'picture', quality: 'full', picture: p.blob }, estimate: { mode: 'picture' } }; },
  });

  const imageFile = el('input', { id: 'vm-image-file', type: 'file', accept: 'image/jpeg,image/png,image/webp', tip: 'Choose one clear picture of a place.' });
  imageFile.setAttribute('aria-label', 'Picture of the place');
  const imageView = preview('vm-image-view'), imageNote = live(el('p', { id: 'vm-image-note', className: 'vm-progress' }));
  const imageCard = card('image', 'One picture', 'Pick one picture of a place. A 3D place is made from it.',
    el('p', { id: 'vm-image-warning', className: 'vm-warning', textContent: S.PICTURE_WARNING }), el('div', { className: 'vm-row' }, imageFile), imageNote, imageView, sentNote());
  let one = null, imageRun = 0;
  imageFile.addEventListener('change', async () => {
    const mine = ++imageRun, f = imageFile.files[0];
    one = null; show(imageView, null); imageNote.textContent = ''; changed();
    if (!f) return;
    try {
      const bmp = await createImageBitmap(f), blob = await pictureFrom(bmp, bmp.width, bmp.height);
      bmp.close?.();
      if (mine !== imageRun) return;
      one = { name: `${stem(f.name)} (from a picture)`, blob }; show(imageView, blob);
    } catch { if (mine === imageRun) imageNote.textContent = 'That file could not be read as a picture. Use a JPG, PNG or WebP picture.'; }
    draw();
  });

  // ----- words: a picture first (Picture Maker's engines, its own estimate and tick), then as one picture -----
  const words = el('input', { id: 'vm-words', type: 'text', maxLength: P.MAX_PROMPT, placeholder: 'Describe a place', autocomplete: 'off', tip: 'Type what the place should look like.' });
  words.setAttribute('aria-label', 'Describe a place');
  const engine = el('select', { id: 'vm-words-engine', tip: 'Choose who makes the picture and who pays.' }, ...Object.entries(P.ENGINES).map(([id, e]) => el('option', { value: id, textContent: e.label })));
  engine.value = P.DEFAULT_ENGINE; engine.setAttribute('aria-label', 'Picture engine');
  const engineNote = el('p', { id: 'vm-words-note', className: 'vm-why' });
  const paint = button('vm-words-make', 'Make the picture', 'Makes the picture, showing any cost first.', 'vm-btn');
  const price = el('p', { id: 'vm-words-estimate', className: 'vm-estimate' });
  const picTick = el('input', { id: 'vm-words-tick', type: 'checkbox', autocomplete: 'off', tip: 'Tick to agree to the picture cost shown.' });
  const picTickText = el('span');
  const picSend = button('vm-words-send', 'Send for the picture', 'Makes one picture and uses your credit.', 'vm-btn');
  const priceBox = el('div', { id: 'vm-words-confirm', hidden: true }, price, el('label', {}, picTick, picTickText), el('div', { className: 'vm-row' }, picSend));
  const picStatus = live(el('p', { id: 'vm-words-status', className: 'vm-progress' }));
  const picView = preview('vm-words-picture');
  const picLink = el('a', { id: 'vm-words-link', tip: 'Opens the picture so you can save it.', textContent: 'Open the picture', target: '_blank', rel: 'noopener noreferrer', hidden: true });
  const textCard = card('text', 'Words to a place', 'First a picture is made from your words. Then the 3D place is made from that picture. Each has its own cost and its own tick.',
    el('div', { className: 'vm-row' }, words), el('div', { className: 'vm-row' }, el('label', {}, 'Picture by ', engine), paint), engineNote, priceBox, picStatus, picView, picLink,
    el('p', { id: 'vm-words-warning', className: 'vm-warning', textContent: S.PICTURE_WARNING }), sentNote());
  let painted = null, painting = false, pending = null, picRun = 0;
  const say = (ok, message) => { picStatus.textContent = message; picStatus.dataset.ok = String(ok); };
  function drawText() {
    engineNote.textContent = P.ENGINES[P.engineOf(engine.value)].note;
    offTip(paint, painting || !words.value.trim() || !priceBox.hidden, !words.value.trim() ? 'Type your words first.' : 'Answer the price question below first.');
    offTip(picSend, painting || !picTick.checked || !pending, 'Tick the box to agree first.');
    words.disabled = engine.disabled = painting;
  }
  const unprice = () => { pending = null; picTick.checked = false; priceBox.hidden = true; drawText(); };
  const newWords = () => { picRun += 1; painted = null; show(picView, null); picLink.hidden = true; say(true, ''); unprice(); changed(); };
  words.addEventListener('input', newWords);
  engine.addEventListener('change', () => { newWords(); put(P.ENGINE_KEY, P.engineOf(engine.value)); });
  picTick.addEventListener('change', drawText);
  words.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && !paint.disabled) paint.click(); });

  // What has to be true before this engine may be asked: '' when it may.
  async function refusalFor(id) {
    const missing = needBridge();
    if (missing) return missing;
    if (id === 'free') {
      let a; try { a = await bridge().api(P.FREE_ROUTE); } catch (e) { return e?.status === 404 ? 'Your Syok router cannot promise a free picture, so nothing was sent. Choose another engine.' : 'Your account could not be checked, so nothing was sent.'; }
      return a?.pictures === true ? '' : a?.pictures === false ? 'The free picture maker needs a paid Syok plan or free trial: Menu, Account, Plan & billing.' : 'Your Syok router cannot promise a free picture, so nothing was sent. Choose another engine.';
    }
    if (id === 'alibaba') {
      try { if ((await bridge().api(P.STATUS_ROUTE))?.hasKey === false) return 'No Qwen (Alibaba Model Studio) key is saved in your Syok account. Add it in Syok: Menu, Providers, Qwen.'; } catch { /* unknown: the send will say */ }
    }
    return '';
  }
  // The picture as bytes on this device: a data address is decoded here; a web link is read only if its host allows it.
  async function localPicture(address) {
    const img = new Image();
    if (!P.isData(address)) img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer'; img.src = address;
    await img.decode();
    return pictureFrom(img, img.naturalWidth, img.naturalHeight);
  }
  async function fetchPicture(job) {
    const mine = picRun;
    unprice(); painting = true; drawText(); say(true, 'Making the picture. This can take a minute.');
    try {
      const no = await refusalFor(job.engine);
      if (no) { say(false, no); return; }
      const paid = P.ENGINES[job.engine].spends ? spend(job.engine === 'alibaba' ? P.PRICE.usd : null) : null;
      if (paid && !paid.ok) { say(false, paid.line); return; }
      const answer = await bridge().api(P.routeOf(job.engine), { method: 'POST', body: JSON.stringify(job.body) });
      const address = job.engine === 'alibaba' ? P.parseAnswer(answer) : P.parseMedia(answer).url;
      let blob;
      try { blob = await localPicture(address); }
      catch {
        if (!P.isData(address)) { picLink.href = address; picLink.hidden = false; }
        say(false, 'The picture was made, but this page could not read it. Open it, save it, then use it under One image.'); return;
      }
      if (mine !== picRun) return;
      painted = { name: `${job.body.prompt.slice(0, 50)} (from words)`, blob }; show(picView, blob);
      say(true, 'Here is the picture. If you like it, make the 3D place below; if not, change the words.');
      log('Make picture for a place', 'Succeeded', job.body.prompt.slice(0, 80));
    } catch (e) {
      say(false, `${P.errorText(e)} Nothing more was sent.`); log('Make picture for a place', 'Failed', P.errorText(e));
    } finally { painting = false; drawText(); draw(); }
  }
  paint.addEventListener('click', async () => {
    if (painting || !words.value.trim()) return;
    const id = P.engineOf(engine.value), asked = words.value;
    let job; try { job = { engine: id, body: P.buildBody({ prompt: words.value, engine: id, improve: true }) }; } catch (e) { say(false, e.message); return; }
    newWords();
    if (!P.ENGINES[id].spends) return fetchPicture(job);   // nothing of the person's can be charged: no price, no tick
    painting = true; drawText();
    const no = await refusalFor(id);
    let keys = null;
    if (!no && id === 'providers') { try { keys = P.pictureKeys(await bridge().api(P.KEYS_ROUTE)); } catch { keys = null; } }
    painting = false;
    if (no) { say(false, no); drawText(); return; }
    if (words.value !== asked || P.engineOf(engine.value) !== id) { say(true, 'Something was changed meanwhile, so press the button again.'); drawText(); return; }
    pending = job; price.textContent = [id === 'alibaba' ? P.estimateText(1) : P.providersEstimateText(1, keys), spendNote(id === 'alibaba' ? P.PRICE.usd : null)].filter(Boolean).join(' ');
    picTickText.textContent = ` ${P.TICK_TEXT[id]}`; priceBox.hidden = false; say(true, ''); drawText();
  });
  picSend.addEventListener('click', () => { if (pending && picTick.checked && !painting) fetchPicture(pending); });

  const SOURCES = {
    photos: { ready: photosReady, prepare: preparePhotos },
    image: pictureSource(() => one),
    text: pictureSource(() => painted),
  };
  const cards = { photos: photosCard, image: imageCard, text: textCard };
  // Which card is showing: its source feeds the run box. 'start' shows the run box only while a run is waiting.
  function screen(which, startHost) {
    for (const [k, c] of Object.entries(cards)) c.hidden = k !== which;
    if (which === 'start') drawMade();
    const host = cards[which] ?? startHost;
    if (source !== (SOURCES[which] ?? null)) { source = SOURCES[which] ?? null; unstage(); if (!busy && !kept) status.textContent = ''; }
    if (cards[which]) host.insertBefore(runBox, host.lastChild); else host.append(runBox);
    if (which === 'text') drawText();
    draw();
  }

  read(P.ENGINE_KEY).then((id) => { if (id && !words.value) { engine.value = P.engineOf(id); drawText(); } });
  read(S.SCAN_JOB_KEY).then((text) => {
    const j = S.readScanJob(text);
    if (!j || busy || kept) return;
    kept = j; tell(true, `${j.name} from an earlier press is not here yet. Press Check again.`); draw();
  });
  drawText();
  return { cards: Object.values(cards), madeBox, keepMade, screen, focus: (which) => ({ photos: files, image: imageFile, text: words })[which]?.focus() };
}
