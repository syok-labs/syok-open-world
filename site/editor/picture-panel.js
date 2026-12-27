// "Start from a picture": the person picks a picture (kept in the Library), sees exactly what would be sent, and presses a button
// before anything leaves this device. Their Syok account reads it into checked world operations, applied as one Undo step.
// Without an account or a paid plan, the colours of the picture can still set the sky and the ground, with nothing sent at all.
import { checkPicture, picturePrompt, readDescription, pictureOps, readColours, colourOps, PICTURE_TYPES, PICTURE_TAG, MAX_SIDE, MAX_SEND_CHARS } from './src/picturebuild.mjs';
import { createBridgeComplete } from './src/nl-bridge.mjs';
import { loadLibrary } from './src/library.mjs';
import { sizeText } from './src/clips.mjs';
import { keepClip } from './clip-keeper.js';
import { reportChange, changeNote, changesNothing } from './ai-changes.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };

export function mountPicturePanel({ app }) {
  const root = document.getElementById('picture-panel');
  if (!root) return;
  const store = { get: (name) => app.keepGet(name), put: async (name, text) => { if (!(await app.keepPut(name, text))) throw new Error('this browser did not save the list.'); } };
  const bridge = () => window.SyokOpenWorldBridge;

  const file = el('input', { tip: 'Choose a photo or drawing of a place.', id: 'picture-file', type: 'file', accept: PICTURE_TYPES.join(',') });
  const thumb = el('img', { id: 'picture-thumb', alt: 'The picture you picked' });
  const replace = el('input', { tip: 'Clears the scene before building from the picture.', id: 'picture-replace', type: 'checkbox', checked: true });
  const sends = el('p', { id: 'picture-sends', className: 'note' });
  const words = el('pre', { id: 'picture-words', textContent: picturePrompt() });
  const need = el('p', { id: 'picture-need', className: 'note' });
  const signIn = el('a', { tip: 'Sign in so the picture can be read.', id: 'picture-signin', textContent: 'Sign in to Syok' });
  const send = el('button', { tip: 'Sends the picture and builds a scene from it.', id: 'picture-send', type: 'button', className: 'primary', textContent: 'Send picture and build' });
  const colours = el('button', { tip: 'Uses only the picture colours, on this device.', id: 'picture-colours', type: 'button', textContent: 'Use the colours only (nothing is sent)' });
  const status = el('p', { id: 'picture-status', className: 'note', role: 'status' });
  const ready = el('div', { id: 'picture-ready', hidden: true }, thumb,
    el('label', {}, replace, 'Take away what is in the scene now (Undo brings it back)'),
    sends, el('details', {}, el('summary', { tip: 'Shows the exact words sent with your picture.', textContent: 'Show the words sent with it' }), words),
    need, signIn, el('div', { className: 'bar' }, send, colours));
  const cards = el('ul', { id: 'picture-cards' });
  const box = el('details', { id: 'picture-box', className: 'panel' },
    el('summary', { tip: 'Opens building a scene from a picture.', textContent: 'Start from a picture' }),
    el('p', { className: 'note', textContent: 'Pick a photo or drawing of a place. It is kept in your Library. Nothing is sent until you press Send.' }),
    el('label', {}, 'Picture (PNG, JPG or WebP)', file), ready, status, cards);
  root.append(box);
  root.dataset.mounted = 'true';

  let picked = null, busy = false;   // picked: { url (the smaller copy to send), bitmap }
  const tell = (text, ok = true) => { status.textContent = text; status.dataset.ok = String(ok); changeNote(status); };

  // what stands between the person and "Send", or null
  function missing() {
    const b = bridge();
    if (!b || typeof b.api !== 'function') return 'Reading a picture needs your Syok account, and it cannot be reached from this page.';
    if (typeof b.signedIn === 'function' && !b.signedIn()) return 'Reading a picture needs your Syok account on a paid plan. Sign in first, or use the colours only.';
    if (typeof b.isPaid === 'function' && !b.isPaid()) return 'Reading a picture needs a paid Syok plan. You can still use the colours only.';
    return null;
  }
  function drawNeed() {
    const why = missing(), b = bridge();
    need.textContent = why ?? '';
    signIn.hidden = !(why && b && typeof b.signedIn === 'function' && !b.signedIn() && b.signInUrl);
    if (!signIn.hidden) signIn.href = b.signInUrl('/syok-open-world/');
    send.disabled = !!why || !picked || busy;
    colours.disabled = !picked || busy;
    file.disabled = busy;
  }

  // the copy that is sent: a JPEG no longer than MAX_SIDE, small enough for the route
  function smaller(bitmap) {
    for (let side = MAX_SIDE; side >= 256; side = Math.floor(side * 0.75)) {
      const k = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const c = el('canvas', { width: Math.max(1, Math.round(bitmap.width * k)), height: Math.max(1, Math.round(bitmap.height * k)) });
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bitmap, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', 0.85);
      if (url.length <= MAX_SEND_CHARS) return { url, width: c.width, height: c.height };
    }
    throw new Error('This picture could not be made small enough to send.');
  }

  async function pick(f) {
    picked = null; ready.hidden = true;
    const why = checkPicture({ type: f.type, size: f.size });
    if (why) return tell(why, false);
    busy = true; drawNeed();
    try {
      let bitmap;
      try { bitmap = await createImageBitmap(f); } catch { return tell('That file says it is a picture, but it could not be opened as one.', false); }
      const copy = smaller(bitmap);
      picked = { ...copy, bitmap };
      thumb.src = copy.url; ready.hidden = false;
      const size = sizeText(Math.round((copy.url.length - copy.url.indexOf(',') - 1) * 0.75));
      sends.textContent = `What will be sent: a smaller copy of this picture (${copy.width} x ${copy.height}, about ${size}) and the words below, to your Syok account. It is read with your own Gemini key if you added one, otherwise by Syok's built-in picture reader.`;
      try {
        await keepClip(store, { blob: f, name: f.name, type: 'reference', title: f.name.replace(/\.[^.]+$/, ''), tags: [PICTURE_TAG] });
        tell('Kept in your Library. Nothing has been sent.');
      } catch (e) { tell(`The picture could not be kept in your Library (${e.message}). You can still build from it. Nothing has been sent.`, false); }
    } catch (e) { tell(e.message, false); } finally { busy = false; drawNeed(); }
  }

  // a picture attached in the words box: it lands here, ready for Send or for the colours
  document.addEventListener('syok:picture-attach', (e) => {
    const d = e.detail;
    d.taken = true;
    if (busy) return d.done('Start from a picture is busy. Attach the picture again in a moment.');
    box.open = true;
    file.focus();   // focusing opens the panel that holds it (shell.js)
    pick(d.file).then(() => {
      box.scrollIntoView({ block: 'nearest' });
      d.done(picked ? 'The picture went to “Start from a picture” in the Build panel. Nothing is sent until you press Send there.' : status.textContent);
    });
  });

  // one batch, one Undo step
  // ai: the AI read the picture, so what changed is said and written in the logbook (the colours button asks no AI)
  function apply(ops, message, { ai = false } = {}) {
    const before = app.nlStore().getWorld();
    const r = ops.length && !(ai && changesNothing(before, ops)) ? app.nlStore().apply(ops) : null;
    if (r && r.ok === false) return tell(r.message ?? 'The change could not be applied.', false);
    const what = ai ? reportChange(app, { tool: 'start-picture', before }) : null;
    if (what && !what.changed) return tell(`${ops.kept ? `${ops.kept} ` : ''}${what.line}`, false);
    tell(`${message} Undo takes it all back.`);
    if (what) changeNote(status, what.line);
    document.dispatchEvent(new CustomEvent('syok:fly-to', { detail: { x: 0, y: 0, z: 0 } }));   // look at what was built
  }

  send.addEventListener('click', async () => {
    if (!picked || busy || missing()) return drawNeed();
    busy = true; drawNeed();
    tell('Sending the picture and waiting for the answer…');
    const world = app.nlStore().getWorld();
    try {
      const complete = createBridgeComplete(bridge(), { maxTokens: 4000, image: picked.url });
      const reply = await complete([{ role: 'system', content: picturePrompt() }, { role: 'user', content: 'Describe the place in this picture as the JSON object.' }]);
      if (app.nlStore().getWorld() !== world && JSON.stringify(app.nlStore().getWorld()) !== JSON.stringify(world)) return tell('The scene changed while the picture was being read, so nothing was applied. Press Send again.', false);
      const d = readDescription(reply);
      const ops = pictureOps(world, d, { replace: replace.checked });
      apply(ops,
        `${ops.kept ? `${ops.kept} ` : ''}Built from the picture: ${d.items.length} object${d.items.length === 1 ? '' : 's'} and ${d.people.length} stand-in${d.people.length === 1 ? '' : 's'}.${d.skipped ? ` ${d.skipped} thing${d.skipped === 1 ? ' was' : 's were'} left out because the editor has no such object or no room.` : ''}${d.summary ? ` ${d.summary}` : ''}`, { ai: true });
    } catch (e) {
      const text = e.code === 'not_paid' ? 'Reading a picture needs a paid Syok plan. You can still use the colours only.'
        : e.code === 'signed_out' ? 'Your Syok session ended. Sign in again, or use the colours only.' : e.message;
      tell(`${text} Nothing was changed.`, false);
    } finally { busy = false; drawNeed(); }
  });

  colours.addEventListener('click', () => {
    if (!picked || busy) return;
    const c = el('canvas', { width: 48, height: 48 }), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(picked.bitmap, 0, 0, 48, 48);
    const read = readColours(g.getImageData(0, 0, 48, 48).data, 48, 48);
    try { apply(colourOps(app.nlStore().getWorld(), read), `Sky and ground colour taken from the picture: ${read.sky.weather} sky, ${read.material} ground. Nothing was sent and no objects were built.`); }
    catch (e) { tell(e.message, false); }
  });

  // the reference cards: the newest pictures used here, from the Library
  async function drawCards() {
    let items = [];
    try { items = (await loadLibrary(store)).items.filter((i) => i.tags?.includes(PICTURE_TAG)).slice(-3).reverse(); } catch { /* the Library page says what is wrong */ }
    cards.replaceChildren(...items.map((i) => el('li', {}, el('strong', { textContent: i.title }),
      el('span', { className: 'note', textContent: ' Reference picture in your Library. In the Film step you can choose it under "from your Library" as a look picture.' }))));
  }
  document.addEventListener('syok:library', drawCards);

  file.addEventListener('change', () => { const f = file.files?.[0]; if (f) pick(f); file.value = ''; });
  box.addEventListener('toggle', drawNeed);
  bridge()?.ready?.().then(drawNeed, () => {});

  // ---- the start card gets one more button (added from here, so front-door.js stays as it is) ----
  function addToStartCard() {
    const ways = document.getElementById('door-ways');
    if (!ways || document.getElementById('door-picture')) return;
    const go = el('button', { tip: 'Builds a scene from a photo of yours.', id: 'door-picture', type: 'button', textContent: 'Start from a picture' });
    go.addEventListener('click', () => {
      document.dispatchEvent(new CustomEvent('syok:close-start'));
      box.open = true;
      file.focus();   // focusing opens the panel that holds it (shell.js)
      file.click();
    });
    // below the quick tour, so the keyboard order of the three ways, the share link and the tour stays as it is
    (document.querySelector('#door-walk')?.closest('#front-door > *') ?? ways.parentElement.lastElementChild).after(go);
  }
  document.addEventListener('syok:icons', (e) => { if (e.detail?.id === 'front-door') addToStartCard(); });
  addToStartCard();
  drawNeed(); drawCards();
}
