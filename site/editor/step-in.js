// "Step in" (browser layer): a box in View Maker's side panel for a place made from ONE picture. The person moves inside the place, the page
// finds the pixels nothing covers, a picture engine of the person's own paints them (estimate, tick, one press, one send), and only those
// pixels become new splats, after Keep. The rules are in ./src/stepin.mjs; this file draws, asks and keeps. Nothing is sent before the tick
// and nothing is sent again by itself.
import { offTip } from './src/editor/shell.mjs';
import * as P from './src/picturemaker.mjs';
import * as S from './src/stepin.mjs';
import { zip, unzip } from './src/splatsave.mjs';
import { MAX_POINTS } from './src/splatlayer.mjs';
import { spend, spendBlock, spendNote } from './spend-gate.js';
import { markAi, lineWanted } from './ai-mark.js';
import { drawAiLine } from './film-draw.js';

export const W = 1280, H = 720;
const PAYING = ['providers', 'alibaba'];   // the engines that can take a picture to work from
const NOTHING = 0.003;                     // under this share of the view there is nothing worth painting
const NOTHING_LINE = 'There is nothing to fill yet. Take a step to the side or back.';
// Lets the page draw its "Working..." line before a second or two of counting.
const breathe = () => new Promise((go) => { requestAnimationFrame(() => setTimeout(go, 0)); setTimeout(go, 300); });
const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const button = (id, label, tip, cls = 'vm-btn vm-quiet') => el('button', { id, tip, type: 'button', className: cls, textContent: label });
const live = (n) => { n.setAttribute('role', 'status'); n.setAttribute('aria-live', 'polite'); return n; };

const canvas = (rgba) => {
  const c = el('canvas', { width: W, height: H });
  if (rgba) c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), W, H), 0, 0);
  return c;
};
const blobOf = (c, type, quality) => new Promise((done, fail) => c.toBlob((b) => (b ? done(b) : fail(new Error('the browser could not make the picture'))), type, quality));
// The picture that is sent: a JPEG data address, made smaller until the router will take it.
function sendable(c) {
  let src = c.toDataURL('image/jpeg', 0.92);
  while (src.length > P.MAX_SEND_REF && c.width > 256) {
    const small = el('canvas', { width: Math.round(c.width * 0.8), height: Math.round(c.height * 0.8) });
    small.getContext('2d').drawImage(c, 0, 0, small.width, small.height);
    c = small; src = c.toDataURL('image/jpeg', 0.92);
  }
  return src;
}
// The view as it is sent: what nothing covers is solid black.
function blackened(onBlack, mask) {
  const out = new Uint8ClampedArray(onBlack);
  for (let i = 0; i < mask.length; i++) if (mask[i]) { out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = 0; out[i * 4 + 3] = 255; }
  return out;
}
// The engine's answer as pixels of our size; a picture of another shape is cut at its edges, never stretched. A data address is decoded
// here; a web link is read only if its host allows it.
async function pixelsOf(address) {
  const img = new Image();
  if (!P.isData(address)) img.crossOrigin = 'anonymous';
  img.referrerPolicy = 'no-referrer'; img.src = address;
  await img.decode();
  const c = canvas(), g = c.getContext('2d', { willReadFrequently: true });
  const k = Math.max(W / img.naturalWidth, H / img.naturalHeight), dw = img.naturalWidth * k, dh = img.naturalHeight * k;
  g.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
  return g.getImageData(0, 0, W, H).data;
}
// The place's file with the new splats added; the old ones stay as they were.
async function grown(file, splats) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return { format: 'spz', bytes: await zip(S.addToSpz(await unzip(bytes), splats)) };
  if (bytes[0] === 0x70 && bytes[1] === 0x6c && bytes[2] === 0x79) return { format: 'ply', bytes: S.addToPly(bytes, splats) };
  throw new Error('Gaps can only be filled in a .spz or .ply place.');
}
const percent = (share) => (share < 0.01 ? 'less than 1%' : `about ${Math.round(share * 100)}%`);
const freshCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
function nextName(name) {
  const m = /^(.*?), stepped in(?: (\d+))?$/.exec(name), base = m ? m[1] : name, suffix = m ? `, stepped in ${Number(m[2] || 1) + 1}` : ', stepped in';
  return base.slice(0, 80 - suffix.length) + suffix;
}

// host: { frame, box, root, log, busy(), pose(), poseKey(), goTo(position, target), viewCam(), capture(), centres(), open(file, entry, pose), keep(bytes, entry) }
export function createStepIn(host) {
  const { frame, box } = host;
  const bridge = () => frame.bridge || window.SyokOpenWorldBridge || null;
  const signedIn = () => { const b = bridge(); return !!b && (typeof b.signedIn !== 'function' || b.signedIn()); };

  // ---------- the box ----------
  const moves = S.MOVES.map((m) => { const b = button(`vm-step-${m.id}`, m.label, m.tip, 'vm-mini'); b.addEventListener('click', () => move(m.id)); return b; });
  const gap = live(el('p', { id: 'vm-step-gap', className: 'vm-step-gap' }));
  const fill = button('vm-step-fill', 'Fill the gaps', 'Shows what painting them costs; nothing is sent yet.', 'vm-btn');
  const engine = el('select', { id: 'vm-step-engine', tip: 'Choose who paints the gaps and who pays.' }, ...PAYING.map((id) => el('option', { value: id, textContent: P.ENGINES[id].label })));
  const engineNote = el('small', { id: 'vm-step-engine-note' });
  const price = el('p', { id: 'vm-step-estimate', className: 'vm-estimate' });
  const tick = el('input', { id: 'vm-step-tick', type: 'checkbox', autocomplete: 'off', tip: 'Tick to agree to the cost shown above.' });
  const tickText = el('span');
  const send = button('vm-step-send', 'Send', 'Sends this view once to be painted.', 'vm-btn');
  const ask = el('div', { id: 'vm-step-ask', className: 'vm-step-ask', hidden: true },
    el('label', { className: 'vm-step-engine' }, 'Painted by', engine), engineNote, price, el('label', { className: 'vm-step-agree' }, tick, tickText), send);
  const signIn = el('a', { id: 'vm-step-signin', tip: 'Sign in so a picture can be made.', textContent: 'Sign in', hidden: true });
  const show = button('vm-step-show', 'Look at the result', 'Shows the before and after pictures again.', 'vm-btn');
  const look = button('vm-step-refused', 'Look at that picture', 'Shows what the engine drew; nothing was added.');
  const link = el('a', { id: 'vm-step-link', tip: 'Opens the picture the engine made.', textContent: 'Open that picture', target: '_blank', rel: 'noopener noreferrer', hidden: true });
  const status = live(el('p', { id: 'vm-step-status', className: 'vm-step-status' }));
  box.append(el('h2', { textContent: 'Step in' }),
    el('p', { className: 'vm-step-how', textContent: 'This place came from one picture, so going further shows empty gaps. 1. Move with these buttons, or fly. 2. Press Fill the gaps.' }),
    el('div', { className: 'vm-step-moves' }, ...moves), gap, fill, ask, signIn, show, look, link, status);

  // ---------- the before and after box ----------
  const beforeImg = el('img', { id: 'vm-step-before', alt: 'The view with its gaps, before painting' });
  const afterImg = el('img', { id: 'vm-step-after', alt: 'The same view with the gaps painted by AI' });
  const keep = button('vm-step-keep', 'Keep', 'Adds the painted parts and opens the bigger place.', 'vm-btn');
  const toss = button('vm-step-toss', 'Throw away', 'Forgets this picture; your place stays as it was.');
  const save = button('vm-step-save', 'Save picture', 'Downloads the painted picture, marked as made by AI.');
  const later = button('vm-step-later', 'Decide later', 'Closes this box; the result stays in Step in.');
  const beforeFig = el('figure', {}, el('figcaption', { textContent: 'Before: black is missing' }), beforeImg);
  const afterTitle = el('figcaption'), pair = el('div', { className: 'vm-step-pair' }, beforeFig, el('figure', {}, afterTitle, afterImg));
  const dialogTitle = el('h2', { id: 'vm-step-title' }), dialogNote = el('p', { id: 'vm-step-note' }), dialogStatus = live(el('p', { id: 'vm-step-keep-status', className: 'vm-step-status' }));
  const dialog = el('dialog', { id: 'vm-step-dialog', className: 'vm-dialog vm-step-dialog' }, dialogTitle, pair, dialogNote, dialogStatus, el('div', { className: 'vm-row' }, keep, toss, save, later));
  dialog.setAttribute('aria-labelledby', 'vm-step-title');
  host.root.append(dialog);

  // ---------- state ----------
  // staged: the estimate on screen, for one view. result: a paid picture waiting for Keep or Throw away. refused: a picture that was not used.
  let place = null, staged = null, result = null, refused = null, busy = '', seenKey = '', run = 0, near = null;
  const say = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); if (message) frame.say(message); };
  const gapLine = (text, state) => { gap.textContent = text; box.dataset.gaps = state; };
  const MOVE_AGAIN = 'You moved. Press Fill the gaps to look at this spot.';

  function draw() {
    const waiting = !!result, why = busy === 'send' ? 'A picture is being made; wait for it.' : busy ? 'Wait until the view has been checked.' : '';
    moves.forEach((b) => offTip(b, !!busy, why));
    offTip(fill, !!busy || waiting || !!staged, why || (waiting ? 'Keep or throw away the last picture first.' : 'Answer the price question below first.'));
    ask.hidden = !staged;
    offTip(send, !!busy || !staged || !tick.checked, why || 'Tick the box to agree first.');
    engine.disabled = tick.disabled = !!busy;
    show.hidden = !waiting;
    look.hidden = !refused || refused.web; link.hidden = !refused?.web; if (refused?.web) link.href = refused.address;
    signIn.hidden = signedIn() || !bridge() || box.dataset.gaps !== 'found';
    if (!signIn.hidden && typeof bridge().signInUrl === 'function') signIn.href = bridge().signInUrl('/syok-open-world/');
    box.dataset.state = busy || (staged ? 'staged' : waiting ? 'result' : 'idle');
    for (const b of [keep, toss, save]) b.disabled = busy === 'keep';
  }
  const unstage = () => { const had = !!staged; staged = null; tick.checked = false; return had; };

  // Looks at the view as it is now: which pixels does nothing cover? Free, and nothing leaves the browser.
  async function measure() {
    gapLine('Working...', 'looking');
    await breathe();
    const shot = await host.capture();
    if (!shot) { gapLine('', 'new'); return null; }
    seenKey = host.poseKey();
    await breathe();
    // painted: where (almost) nothing is. sealed: also the thin cracks between dots, whose own colour is known, so nobody has to paint them.
    const cover = S.seeThrough(shot.onBlack, shot.onWhite), found = S.holes(cover, W, H, { under: S.MEND_FROM }), sealed = S.holes(cover, W, H, { under: 240, grow: 1 }).mask, some = found.share >= NOTHING;
    gapLine(some ? `From here, ${percent(found.share)} of the view is missing (${found.count.toLocaleString('en-US')} dots of the picture).` : NOTHING_LINE, some ? 'found' : 'none');
    box.dataset.holes = String(found.count);
    let adds = 0;
    for (let i = 0; i < sealed.length; i++) adds += sealed[i] |= found.mask[i];
    box.dataset.adds = String(adds);
    return { onBlack: blackened(S.mend(shot.onBlack, cover), found.mask), sealed, adds, cam: shot.cam, ...found, key: seenKey };
  }
  async function work(kind, job) {
    if (busy) return;
    if (host.busy()) { say(false, 'Wait until the camera views are saved.'); return; }   // the camera must not move under them
    busy = kind; draw();
    const mine = run;
    try { await job(() => mine === run); }
    catch (e) { if (mine === run) say(false, `That did not work: ${e?.message ?? e} Nothing was added.`); }
    finally { if (mine === run) { busy = ''; draw(); } }
  }

  // One step by button. How far a step goes depends on how close the nearest things ahead are.
  const move = (id) => work('look', async (here) => {
    unstage(); refused = null; say(true, '');
    const centres = await host.centres();
    const cam = host.viewCam();
    const d = [...S.depthOf(centres, cam, 320, 180)].filter(Number.isFinite).sort((a, b) => a - b);
    if (!here()) return;
    if (d.length) near = d[Math.floor(d.length * 0.1)];
    const next = S.moveCamera(host.pose(), id, near ?? 1);
    host.goTo(next.position, next.target);
    seenKey = host.poseKey();
    await measure();
  });

  // What has to be true before an engine may be offered: which ones are connected. null means the account could not be asked.
  async function connected() {
    const out = { providers: null, alibaba: null, keys: null };
    try { out.keys = P.pictureKeys(await bridge().api(P.KEYS_ROUTE)); out.providers = out.keys.length > 0; } catch { /* not known */ }
    try { out.alibaba = (await bridge().api(P.STATUS_ROUTE))?.hasKey !== false; } catch { /* not known */ }
    return out;
  }
  const FREE_LINE = 'The free picture maker cannot fill gaps: it cannot work from your picture.';
  function priceFor(shot, has) {
    const id = engine.value, usd = id === 'alibaba' ? P.PRICE.usd : null;
    price.textContent = [id === 'alibaba' ? P.estimateText(1) : P.providersEstimateText(1, has.keys), spendNote(usd)].filter(Boolean).join(' ');
    tickText.textContent = ` ${P.TICK_TEXT[id]}`;
    staged = { shot, has, engine: id }; tick.checked = false;
  }
  const review = () => work('look', async (here) => {
    unstage(); refused = null; say(true, '');
    const shot = await measure();
    if (!here() || !shot) return;
    if (shot.share < NOTHING) return;
    // checked before anything can be paid for: the new points must still fit
    if (place.count + shot.adds > MAX_POINTS) { say(false, `These gaps would take the place past ${MAX_POINTS.toLocaleString('en-US')} points, so nothing was sent. Move closer to fill less.`); return; }
    try { place.grows ??= !!(await grown(place.file, { centres: new Float32Array([0, 0, -1]), colours: new Uint8Array(3), sizes: new Float32Array([0.01]), count: 1 })); }
    catch (e) { say(false, `This place's file cannot take new parts: ${String(e?.message ?? e).replace(/\.$/, '')}. Nothing was sent.`); return; }
    if (!here()) return;
    if (!bridge()) { say(false, 'The Syok connection is not available on this page.'); return; }
    if (!signedIn()) { say(false, 'Please sign in to Syok AI first. Painting uses your own picture keys.'); return; }
    say(true, 'Checking which picture engines you have connected...');
    const [has, chosen] = await Promise.all([connected(), Promise.resolve(frame.keep.get(P.ENGINE_KEY)).catch(() => null)]);
    if (!here()) return;
    if (host.poseKey() !== shot.key) { say(true, ''); gapLine(MOVE_AGAIN, 'stale'); return; }
    if (has.providers === false && has.alibaba === false) { say(false, `No picture engine is connected. Add a picture key in Syok (Menu, Providers), such as Qwen. ${FREE_LINE}`); return; }
    for (const o of engine.options) o.disabled = has[o.value] === false;
    const usable = PAYING.filter((id) => has[id] !== false);
    engine.value = usable.includes(chosen) ? chosen : usable.find((id) => has[id]) ?? usable[0];
    engineNote.textContent = FREE_LINE;
    priceFor(shot, has);
    say(true, 'Read the cost, tick the box, then press Send. Nothing has been sent.');
    draw(); ask.hidden = false; status.scrollIntoView({ block: 'nearest' });   // the price, the tick and Send come into view together
  });

  // The press on Send, with the tick: one send.
  const paint = () => work('send', async (here) => {
    const job = staged;
    unstage();   // the tick is used up by this press, whatever happens next
    if (!job) return;
    if (host.poseKey() !== job.shot.key) { gapLine(MOVE_AGAIN, 'stale'); say(false, 'You moved, so nothing was sent.'); return; }
    if (!signedIn()) { say(false, 'Please sign in to Syok AI first. Nothing was sent.'); return; }
    const usd = job.engine === 'alibaba' ? P.PRICE.usd : null, over = spendBlock(usd);
    if (over) { say(false, over); return; }
    const { shot } = job, before = canvas(shot.onBlack);
    const body = P.buildBody({ prompt: S.askFor(shot.share), engine: job.engine, refs: [sendable(before)] });
    const centres = await host.centres();
    if (!here()) return;
    const paid = spend(usd);
    if (!paid.ok) { say(false, paid.line); return; }
    say(true, 'Painting the gaps. This can take a minute.'); draw();
    let address;
    try {
      const answer = await bridge().api(P.routeOf(job.engine), { method: 'POST', body: JSON.stringify(body) });
      address = job.engine === 'alibaba' ? P.parseAnswer(answer) : P.parseMedia(answer).url;
    } catch (e) {
      if (e?.status >= 400 && e.status < 500) paid.back();   // a clear no: nothing was made
      host.log('Fill the gaps', 'Failed', P.errorText(e));
      if (here()) say(false, `${P.errorText(e)} Nothing was added, and nothing more was sent.`);
      return;
    }
    if (!here()) return;
    const web = !P.isData(address);
    let pixels;
    try { pixels = await pixelsOf(address); }
    catch {
      refused = web ? { address, web } : null;
      host.log('Fill the gaps', 'Failed', 'The answer could not be read as a picture.');
      say(false, `The engine answered, but this page could not read its picture, so nothing was added.${web ? ' You can open it to look.' : ''}`);
      return;
    }
    if (!here()) return;
    say(true, 'Working...'); await breathe();
    const same = S.matches(shot.onBlack, pixels, shot.mask, W, H);
    if (!same.ok) {
      refused = { address, web };
      host.log('Fill the gaps', 'Failed', 'The engine drew a different picture.');
      say(false, 'The engine drew a different picture instead of only filling the gaps, so it was not used and nothing was added.');
      return;
    }
    await breathe();
    const rgba = S.blend(shot.onBlack, pixels, shot.mask, same.shift, W, H);
    const depth = S.fillDepth(S.depthOf(centres, shot.cam, W, H), shot.sealed, W, H);
    const splats = S.newSplats({ rgba, mask: shot.sealed, depth, cam: shot.cam, w: W, h: H, behind: centres });   // never in front of what the picture showed
    const after = canvas(rgba);
    result = { splats, after, before: before.toDataURL('image/png'), picture: after.toDataURL('image/png'), name: place.made.name };
    host.log('Fill the gaps', 'Succeeded', `${splats.count.toLocaleString('en-US')} new points ready to keep`);
    say(true, 'The gaps are painted. Keep it or throw it away.');
    open();
  });

  // ---------- the result ----------
  function open() {
    if (!result) return;
    dialogTitle.textContent = 'Keep the painted parts?';
    beforeImg.src = result.before; afterImg.src = result.picture; afterTitle.textContent = 'After: gaps painted by AI';
    dialogNote.textContent = 'Only the black parts were painted. Keep makes a new, bigger place; the one you have stays under Places you made.';
    dialogStatus.textContent = ''; beforeFig.hidden = false; pair.classList.remove('vm-step-one');
    for (const b of [keep, toss, save]) b.hidden = false;
    later.textContent = 'Decide later';
    if (!dialog.open) dialog.showModal();
  }
  function openRefused() {
    if (!refused) return;
    dialogTitle.textContent = 'This picture was not used';
    afterImg.src = refused.address; afterTitle.textContent = 'What the engine drew';
    dialogNote.textContent = 'It changed parts that were already there, so nothing was added to your place.';
    dialogStatus.textContent = ''; beforeFig.hidden = true; pair.classList.add('vm-step-one');
    for (const b of [keep, toss, save]) b.hidden = true;
    later.textContent = 'Close';
    dialog.showModal();
  }
  keep.addEventListener('click', () => work('keep', async (here) => {
    if (!result || !place) return;
    dialogStatus.textContent = 'Working... adding the painted parts.'; dialogStatus.dataset.ok = 'true';
    try {
      await breathe();
      const { splats } = result, made = await grown(place.file, splats);
      if (!here()) return;
      const entry = { job: freshCode(), name: nextName(place.made.name), format: made.format, mode: 'picture', note: `${splats.count.toLocaleString('en-US')} of them were added by Step in`, upright: place.made.upright === true, fov: place.fov };
      const stored = await host.keep(made.bytes, entry);
      if (!here()) return;
      const pose = host.pose();
      if (!(await host.open(new File([made.bytes], `${entry.name}.${entry.format}`), entry, pose))) throw new Error('the new place could not be opened.');
      // opening the new place has cleared this result
      say(stored, stored ? 'Kept. The bigger place is open and under Places you made.' : 'The bigger place is open, but this browser would not keep it.');
      host.log('Keep the painted parts', 'Succeeded', entry.name);
    } catch (e) {
      dialogStatus.textContent = `${String(e?.message ?? e).replace(/\.$/, '')}. Your place was not changed.`; dialogStatus.dataset.ok = 'false';
      host.log('Keep the painted parts', 'Failed', String(e?.message ?? e));
    }
  }));
  toss.addEventListener('click', () => { result = null; dialog.close(); say(true, 'Thrown away. Nothing was added. The engine may still charge for that picture.'); draw(); });
  save.addEventListener('click', async () => {
    if (!result) return;
    const c = canvas(); c.getContext('2d').drawImage(result.after, 0, 0);
    if (lineWanted()) drawAiLine(c.getContext('2d'), c.width, c.height);
    const blob = await markAi(await blobOf(c, 'image/png'));
    const a = el('a', { tip: 'Saves the file.', href: URL.createObjectURL(blob), download: `${result.name.replace(/[^\p{L}\p{N} ,()-]+/gu, ' ').trim().slice(0, 60)} painted.png` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    dialogStatus.textContent = 'Picture saved.'; dialogStatus.dataset.ok = 'true';
  });
  later.addEventListener('click', () => dialog.close());
  show.addEventListener('click', open);
  look.addEventListener('click', openRefused);
  fill.addEventListener('click', review);
  send.addEventListener('click', () => { if (tick.checked) paint(); });
  tick.addEventListener('change', draw);
  engine.addEventListener('change', () => { if (!staged) return; priceFor(staged.shot, staged.has); say(true, 'The engine changed, so read the cost and tick the box again.'); draw(); });

  return {
    // Which place is open now (null or one not made from a single picture: the box is absent).
    show(next) {
      run += 1; busy = '';
      const had = result;
      place = next?.made?.mode === 'picture' ? next : null;
      staged = result = refused = near = null; tick.checked = false; seenKey = '';
      if (dialog.open) dialog.close();
      box.hidden = !place; box.dataset.holes = ''; gapLine('', 'new'); say(true, '');
      if (had && !place) frame.say('The painted picture was not kept.');
      draw();
    },
    // Called while the view is drawn: moving in any way takes the shown cost away.
    seen(key) {
      if (!place || busy || !seenKey || key === seenKey) return;
      seenKey = '';
      if (unstage()) say(true, 'You moved, so that cost was taken away. Nothing was sent.'); else if (!result) say(true, '');
      if (!result) gapLine(MOVE_AGAIN, 'stale');
      draw();
    },
  };
}
