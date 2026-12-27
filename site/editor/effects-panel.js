// The Effects box of the Scene Builder: pick fire, smoke, water and more, watch a small preview, add it, then change or remove it.
// The catalogue is ./src/effects.mjs. An effect is placed by the same rules as a typed sentence (./src/director.mjs), and every change is
// a checked operation and one Undo step.
import { CATEGORIES, EFFECTS, SAMPLES, SAMPLE_GROUP, FILE_GROUP, FILE_EFFECT, SIZE_MIN, SIZE_MAX, LENGTH_MIN, effectDef, effectItems, effectName } from './src/effects.mjs';
import { particlesAt, FRAME, STRIDE, SHAPE } from './src/effects-particles.mjs';
import { compileIntents } from './src/director.mjs';
import { applyOperations } from './src/ops.mjs';
import { createEffectSound } from './effects-sound.js';
import { createSampleShots } from './effects-thumbs.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const field = (label, input, out) => el('label', { className: 'effects-field' }, el('span', { textContent: label }), input, ...(out ? [out] : []));
const still = () => document.documentElement.dataset.reduceMotion === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches;

// One small picture of an effect, seen from the front, drawn with the same numbers as the 3D view.
export function drawPreview(canvas, def, t) {
  const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
  g.clearRect(0, 0, W, H);
  const frame = FRAME[def.id];
  if (!frame) {                                   // a sample needs the player, so its tile shows a plain mark
    g.strokeStyle = '#D97757'; g.lineWidth = 3;
    for (const r of [0.14, 0.27, 0.4]) { g.beginPath(); g.arc(W / 2, H / 2, r * H, 0, Math.PI * 2); g.stroke(); }
    return;
  }
  const [width, low, high] = frame, scale = Math.min(W / width, H / (high - low));
  const item = { id: `preview-${def.id}`, effect: def.id, position: [0, 0, 0], size: 1, start: 0, length: def.length, loop: true };
  const { data, count } = particlesAt(item, t);
  for (let i = 0; i < count; i++) {
    const [x, y, , w, h, r, gr, b, a, shape, turn, , ax, ay] = data.slice(i * STRIDE, i * STRIDE + STRIDE);
    const flat = shape >= SHAPE.flatGlow && shape <= SHAPE.flatStick;
    g.save();
    g.translate(W / 2 + x * scale, H - (y - low) * scale);
    g.globalAlpha = shape === SHAPE.flatGlow || shape === SHAPE.soft || shape === SHAPE.puff ? a * 0.6 : a;
    g.fillStyle = g.strokeStyle = `rgb(${Math.round(r * 255)},${Math.round(gr * 255)},${Math.round(b * 255)})`;
    if (shape === SHAPE.streak || shape === SHAPE.drop) g.rotate(Math.atan2(ax, ay || 1e-6));
    else g.rotate(-turn);
    const wide = Math.max(1, w * scale), tall = Math.max(1, (flat ? h * 0.3 : h) * scale);
    g.beginPath();
    if (shape === SHAPE.stick || shape === SHAPE.flatStick) g.rect(-wide / 2, -tall / 2, wide, tall);
    else g.ellipse(0, 0, wide / 2, tall / 2, 0, 0, Math.PI * 2);
    if (shape === SHAPE.flatRing) { g.lineWidth = 1.5; g.stroke(); } else g.fill();
    g.restore();
  }
}

export function mountEffectsPanel({ app, scene, say, player, renderer, clock }) {
  const root = document.getElementById('effects-panel');
  if (!root) return;
  const world = () => app.nlStore().getWorld();
  const status = el('p', { id: 'effects-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  // one checked change, one Undo step
  const apply = (ops, message) => {
    try {
      const done = app.restoreWorld(applyOperations(world(), ops, { internal: true }));
      if (!done.ok) throw new Error(done.message);
      tell(true, message);
    } catch (e) { tell(false, `Could not change the effects: ${e.message}`); }
  };

  const groups = [...CATEGORIES, SAMPLE_GROUP, FILE_GROUP];
  let group = CATEGORIES[0], chosen = EFFECTS[0].id, ownFile = null, editing = null;

  const kinds = el('div', { id: 'effects-kinds', className: 'effects-kinds', role: 'group' }); kinds.setAttribute('aria-label', 'Kinds of effect');
  const tiles = el('div', { id: 'effects-tiles', className: 'effects-tiles', role: 'group' }); tiles.setAttribute('aria-label', 'Effects of this kind');
  const about = el('p', { id: 'effects-about', className: 'note' });
  const fileInput = el('input', { tip: 'Choose an effect file together with its pictures.', id: 'effects-file', type: 'file', multiple: true, accept: '.efk,.efkefc,.efkmodel,.efkmat,.efkcurve,.png,.jpg', hidden: true });
  const fileButton = el('button', { tip: 'Reads your own effect here; nothing is uploaded.', id: 'effects-open', type: 'button', textContent: 'Open my effect file' });
  const fileRow = el('div', { className: 'bar' }, fileButton, fileInput);

  const range = (id, tip, min, max, step, value) => el('input', { tip, id, type: 'range', min, max, step, value });
  const controls = (prefix) => {
    const size = range(`${prefix}-size`, 'Slide to make the effect smaller or bigger.', SIZE_MIN, SIZE_MAX, 0.05, 1);
    const start = range(`${prefix}-start`, 'Slide to choose when the effect begins.', 0, 30, 0.5, 0);
    const length = range(`${prefix}-length`, 'Slide to choose how long the effect lasts.', LENGTH_MIN, 60, 0.2, 10);
    const loop = el('input', { tip: 'Tick to keep the effect going or repeating.', id: `${prefix}-loop`, type: 'checkbox' });
    const outs = [el('output'), el('output'), el('output')];
    const show = () => { outs[0].textContent = `× ${Number(size.value)}`; outs[1].textContent = `${Number(start.value)} s`; outs[2].textContent = `${Math.round(Number(length.value) * 10) / 10} s`; };
    for (const i of [size, start, length]) i.addEventListener('input', show);
    const set = (v) => { start.max = String(Math.max(30, Math.ceil(v.start))); length.max = String(Math.max(60, Math.ceil(v.length))); size.value = v.size; start.value = v.start; length.value = v.length; loop.checked = v.loop; show(); };
    const nodes = [field('Size', size, outs[0]), field('Starts at', start, outs[1]), field('Lasts', length, outs[2]), el('label', { className: 'effects-check' }, loop, el('span', { textContent: 'Loop' }))];
    return { size, start, length, loop, set, nodes, read: () => ({ size: Number(size.value), start: Number(start.value), length: Math.round(Number(length.value) * 10) / 10, loop: loop.checked }) };
  };

  const fresh = controls('effects-new');
  // the sounds of fires, splashes, blasts and rain: off until ticked, and not saved in the world
  const hear = el('input', { tip: 'Tick to hear fires, splashes, blasts and rain in the view.', id: 'effects-sound', type: 'checkbox' });
  const hearRow = el('label', { className: 'effects-check' }, hear, el('span', { textContent: 'Hear them (sound on)' }));
  const sound = clock ? createEffectSound({ app, scene, clock, box: hearRow }) : null;
  hear.addEventListener('change', () => {
    if (!hear.checked) { sound?.stop(); return tell(true, 'Sound is off.'); }
    if (!sound?.start()) { hear.checked = false; return tell(false, 'This browser cannot make sound.'); }
    tell(true, 'Sound is on: fires, fountains, splashes, blasts and rain can be heard. Films get them under Sound for this film.');
  });
  const addButton = el('button', { tip: 'Puts it at the selected thing, or mid view.', id: 'effects-add', type: 'button', className: 'btn', textContent: 'Add to my world' });

  const listTitle = el('h3', { className: 'effects-h', textContent: 'In your world' });
  const list = el('ul', { id: 'effects-list', className: 'effects-list' }); list.setAttribute('aria-label', 'Effects in this world');
  const empty = el('p', { id: 'effects-empty', className: 'note', textContent: 'No effects yet. Pick one above, or type “add a campfire”.' });
  const edit = controls('effects-edit');
  const editBox = el('div', { id: 'effects-edit', hidden: true }, ...edit.nodes);

  root.append(el('fieldset', { id: 'effects-box', className: 'panel' }, el('legend', { textContent: 'Effects' }),
    kinds, tiles, fileRow, about, ...fresh.nodes, el('div', { className: 'bar' }, addButton), hearRow, status, listTitle, empty, list, editBox));

  const defNow = () => (group === FILE_GROUP ? effectDef(FILE_EFFECT) : effectDef(chosen));
  function showTiles() {
    for (const b of kinds.children) b.setAttribute('aria-pressed', String(b.dataset.group === group));
    const defs = group === SAMPLE_GROUP ? SAMPLES : EFFECTS.filter((d) => d.category === group);
    tiles.replaceChildren(...defs.map((d) => {
      const canvas = el('canvas', { width: 96, height: 72 }); canvas.setAttribute('aria-hidden', 'true');
      const b = el('button', { tip: d.about, type: 'button', className: 'effects-tile' }, canvas, el('span', { textContent: d.name }));
      b.dataset.effect = d.id;
      b.addEventListener('click', () => choose(d.id));
      drawPreview(canvas, d, FRAME[d.id]?.[3] ?? 0);
      return b;
    }));
    // the sample tiles show pictures taken from the real effect; the player loads the first time they are looked at
    if (group === SAMPLE_GROUP) samples?.load(defs).then(() => drawSamples(0));
    fileRow.hidden = group !== FILE_GROUP;
  }
  const samples = player && renderer ? createSampleShots({ player }) : null;
  const drawSamples = (seconds) => {
    for (const b of tiles.children) {
      const frames = samples?.frames(b.dataset.effect);
      if (!frames) continue;
      const i = still() ? Math.floor(frames.length / 3) : Math.floor(seconds * 10) % frames.length, c = b.firstChild;
      c.getContext('2d').drawImage(frames[i], 0, 0, c.width, c.height);
      b.dataset.frame = String(i);
    }
  };
  function choose(id) {
    chosen = id;
    for (const b of tiles.children) b.setAttribute('aria-pressed', String(b.dataset.effect === id));
    const def = defNow();
    about.textContent = group === FILE_GROUP ? (ownFile ? `Ready to add: ${ownFile.name}` : 'Effekseer files (.efk or .efkefc). They are read on your computer and stay in this browser.') : def.about;
    addButton.disabled = group === FILE_GROUP && !ownFile;
    fresh.set({ size: 1, start: 0, length: def.length, loop: def.loop });
  }
  for (const name of groups) {
    const b = el('button', { tip: name === FILE_GROUP ? 'Use an effect file from your computer.' : name === SAMPLE_GROUP ? 'Shows the ready-made sample effects.' : `Shows the ${name.toLowerCase()} effects.`, type: 'button', textContent: name });
    b.dataset.group = name;
    b.addEventListener('click', () => { group = name; showTiles(); choose(name === SAMPLE_GROUP ? SAMPLES[0].id : name === FILE_GROUP ? FILE_EFFECT : EFFECTS.find((d) => d.category === name).id); });
    kinds.append(b);
  }

  addButton.addEventListener('click', () => {
    const w = world(), id = group === FILE_GROUP ? FILE_EFFECT : chosen, set = fresh.read();
    const selected = app.selectedItem()?.id ?? null;
    const r = compileIntents(w, [{ do: 'effect', effect: id, ...(selected ? { place: 'it', prep: id === 'chimney_smoke' ? 'on' : 'by' } : {}), ...set, ...(id === FILE_EFFECT ? { file: { ...ownFile } } : {}) }], { selected, centre: app.viewCentre?.() ?? null, viewFrom: app.viewFrom?.() });
    if (!r.ok) return tell(false, r.message);
    apply(r.ops, `${r.message} Undo reverses it.`);
    editing = r.ops[0].id; refresh();
  });
  fileButton.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const files = [...fileInput.files];
    fileInput.value = '';
    if (!files.length) return;
    if (!player || !renderer) return tell(false, 'This browser cannot draw 3D, so effect files cannot be opened here.');
    tell(true, 'Reading your effect…');
    try { ownFile = await player.keep(renderer, files); choose(FILE_EFFECT); tell(true, `${ownFile.name} is ready. Press Add to my world.`); }
    catch (e) { ownFile = null; choose(FILE_EFFECT); tell(false, e.message); }
  });
  for (const [input, key] of [[edit.size, 'size'], [edit.start, 'start'], [edit.length, 'length'], [edit.loop, 'loop']]) {
    input.addEventListener('change', () => { if (editing) apply([{ op: 'set_effect', id: editing, [key]: edit.read()[key] }], 'Effect changed. Undo reverses it.'); });
  }

  let known = '';
  function refresh() {
    const items = effectItems(world());
    if (!items.some((i) => i.id === editing)) editing = null;
    const signature = JSON.stringify([items, editing]);
    if (signature === known) return;
    known = signature;
    const held = list.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    empty.hidden = items.length > 0;
    list.replaceChildren(...items.map((it) => {
      const name = effectName(it);
      const change = el('button', { tip: 'Shows the sliders for this effect.', type: 'button', className: 'effects-name', textContent: `${name} (${it.id})` });
      change.dataset.key = `change:${it.id}`; change.setAttribute('aria-pressed', String(it.id === editing));
      change.addEventListener('click', () => { editing = editing === it.id ? null : it.id; refresh(); });
      const remove = el('button', { tip: 'Takes this effect out of the world.', type: 'button', textContent: 'Remove' });
      remove.dataset.key = `remove:${it.id}`; remove.setAttribute('aria-label', `Remove ${name} (${it.id})`);
      remove.addEventListener('click', () => apply([{ op: 'remove_effect', id: it.id }], `Removed ${name.toLowerCase()}. Undo brings it back.`));
      return el('li', {}, change, remove);
    }));
    if (held) list.querySelector(`[data-key="${held}"]`)?.focus();
    const current = items.find((i) => i.id === editing);
    editBox.hidden = !current;
    if (current) edit.set(current);
  }
  app.subscribe(refresh);
  showTiles(); choose(chosen); refresh();

  // the tiles move, ten pictures a second, only while they can be seen
  let drawn = 0;
  (function tick(now = 0) {
    requestAnimationFrame(tick);
    if (now - drawn < 100 || !tiles.offsetParent || still() || scene?.userData.recording) return;
    drawn = now;
    for (const b of tiles.children) {
      const def = effectDef(b.dataset.effect);
      if (FRAME[def.id]) drawPreview(b.firstChild, def, (now / 1000) % (def.once ? def.length : 600));
    }
    if (group === SAMPLE_GROUP) drawSamples(now / 1000);
  })();
  root.dataset.mounted = 'true';
}
