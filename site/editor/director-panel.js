// Scene Builder package P2: the director stage of the words box, and its own small box in the Shoot group.
// A sentence about movement or shots goes to the director (./src/director.mjs); every other sentence goes to the words box unchanged.
// Common requests are read on this device with no model. The rest use the same model route as the words box (the page bridge).
// Every change is one apply, so one Undo takes it back. When a name or place is not clear it asks one short question.
import { wants, parseIntents, compileIntents, answer, askModel, people, places } from './src/director.mjs';
import { applyOperations } from './src/ops.mjs';
import { filmWorld } from './src/filmworld.mjs';
import { createBridgeComplete } from './src/nl-bridge.mjs';
import { reportChange, changeNote, changesNothing, aiInput, STOPPED } from './ai-changes.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const NO_MODEL = ' Without signing in I can still do: "give me three shots", "reverse shot of camera 1", "NAME walks to the PLACE" and "follow NAME".';

// mountDirectorPanel({ app, say, nlCtl }): mounts into #director-panel and returns the words controller the page uses.
export function mountDirectorPanel({ app, nlCtl, walking = null }) {
  const root = document.getElementById('director-panel');
  const complete = createBridgeComplete(window.SyokOpenWorldBridge, { stop: () => aiInput.signal() });
  const listeners = new Set();
  let busy = false, last = null, pending = null;

  // ---- the box in the Shoot group ----
  const input = el('input', { tip: 'Say how the scene should be filmed.', id: 'director-input', type: 'text', maxLength: 500, placeholder: 'e.g. three shots' });
  const go = el('button', { tip: 'Plans the camera shots from your words.', id: 'director-go', type: 'submit' }, 'Direct');
  const status = el('p', { id: 'director-status', className: 'note' });
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const examples = el('div', { id: 'director-examples', className: 'bar' });
  const question = el('p', { id: 'director-question', className: 'director-q' });
  const choices = el('div', { id: 'director-choices', className: 'bar' });
  const ask = el('div', { id: 'director-ask', hidden: true }, question, choices);
  ask.setAttribute('role', 'group'); ask.setAttribute('aria-label', 'A question from the director');
  const form = el('form', { id: 'director-form', className: 'bar', autocomplete: 'off' }, el('label', { htmlFor: 'director-input' }, 'Say who moves or what to film'), input, go);
  // what the director does when you do not say: shown only for a world that is clearly one of the four kinds
  const defaultsHead = el('summary', { tip: 'Shows what the director chooses when you do not say.' });
  const defaultsList = el('ul', { className: 'note' });
  const defaults = el('details', { id: 'director-defaults', hidden: true }, defaultsHead, defaultsList);
  const drawDefaults = () => {
    const fw = filmWorld(app.nlStore().getWorld());
    defaults.hidden = !fw;
    if (!fw) return;
    defaultsHead.textContent = `Defaults for this place: ${fw.name}`;
    defaultsList.replaceChildren(...fw.rows.map((r) => el('li', {}, el('strong', {}, r.what), ` Why: ${r.why} Change it when: ${r.change}`)));
  };
  if (root) {
    root.append(el('fieldset', { className: 'panel' }, el('legend', {}, 'Director'),
      el('p', { className: 'note' }, 'Say it in your own words here or in the box under the view. One Undo takes back each answer.'),
      form, examples, ask, status, defaults));
    root.dataset.mounted = 'true';
  }
  // example sentences made from who and what is in the scene; pressing one only fills the box
  const drawExamples = () => {
    const world = app.nlStore().getWorld();
    const who = people(world)[0], place = places(world).find((p) => p.layer === 'build' && !/road/.test(p.label));
    const list = ['Give me three shots', ...(who && place ? [`${who.name || who.id} walks to the ${place.label}`] : []), ...(who ? [`Follow ${who.name || who.id} with a medium shot`] : []), ...(world.layers.shoot.items.length ? ['Reverse shot of camera 1'] : [])];
    examples.textContent = '';
    for (const text of list) { const b = el('button', { type: 'button', className: 'director-example', tip: 'Puts this example in the box for you.' }, text); b.addEventListener('click', () => { input.value = text; input.focus(); }); examples.append(b); }
  };
  app.subscribe(drawExamples); drawExamples();
  app.subscribe(drawDefaults); drawDefaults();

  // ---- state shown under both boxes ----
  const emit = (st) => { status.textContent = st.message; status.dataset.state = st.phase; changeNote(status, st.change); go.disabled = input.disabled = st.phase === 'working'; for (const f of listeners) f({ ...st }); };

  // ---- the one short question, shown by the words box (the same place as its own quick question) and in this box ----
  const bar = document.getElementById('nl-clarify'), barText = document.getElementById('nl-clarify-question'), barList = document.getElementById('nl-clarify-choices'), barSkip = document.getElementById('nl-clarify-skip');
  const close = () => {
    if (!pending) return;
    const panel = pending.panel;
    pending = null; ask.hidden = true; choices.textContent = '';
    if (panel) return;   // the words box's own question, if one is up, is not ours to close
    bar.hidden = true; barList.textContent = ''; bar.dataset.rule = ''; barSkip.hidden = false;
  };
  const showQuestion = (p) => {
    pending = p;
    const buttons = () => [...p.ask.choices.map((c, i) => ({ text: c.label, d: String(i) })), { text: 'Build it as a normal change instead', d: 'build' }].map((c) => {
      const b = el('button', { type: 'button', tip: `Answers the director with: ${c.text}.` }, c.text); b.dataset.d = c.d; return b;
    });
    question.textContent = p.ask.question;
    choices.textContent = ''; choices.append(...buttons()); ask.hidden = false;
    // asked from this box: the question stays here. Asked from the words box: it is shown there too.
    if (p.panel) return void ask.scrollIntoView({ block: 'nearest' });
    barText.textContent = p.ask.question;
    barList.textContent = ''; barList.append(...buttons()); barSkip.hidden = true; bar.dataset.rule = 'director'; bar.hidden = false;
  };
  const picked = async (e) => {
    const d = e.target.closest('button[data-d]')?.dataset.d;
    if (d === undefined || !pending) return;
    const p = pending; close();
    if (d === 'build') return void nlCtl.submit(p.sentence);
    const intents = answer(p.intents, p.ask, p.ask.choices[Number(d)].value);
    if (!intents) return void emit({ phase: 'idle', message: 'Left as it was.', applied: 0 });
    finish(p.sentence, intents, await compile(intents), p.panel);
  };
  choices.addEventListener('click', picked); barList.addEventListener('click', picked);
  // a new sentence in the words box drops an unanswered question (before the words box handles it)
  document.getElementById('nl-form').addEventListener('submit', close, true);

  const context = () => ({ last, selected: app.selectedItem()?.id ?? null, centre: app.viewCentre?.() ?? null, viewFrom: app.viewFrom?.(), ...(walking ? { walk: (world, [a, b]) => walking.leg(world, a, b) } : {}) });
  // compile once; when a path needs the walking map and it is not loaded yet, load it and compile again
  async function compile(intents) {
    const r = compileIntents(app.nlStore().getWorld(), intents, context());
    if (!r.needsWalkMap) return r;
    await walking.load();
    return compileIntents(app.nlStore().getWorld(), intents, context());
  }
  function finish(sentence, intents, r, panel) {
    if (r.ask) { showQuestion({ sentence, intents, ask: r.ask, panel }); emit({ phase: 'idle', message: 'The director has one question.', applied: 0 }); return { ok: false, asked: true }; }
    if (aiInput.stopped) { emit({ phase: 'error', message: STOPPED, applied: 0 }); return { ok: false }; }
    if (!r.ok) { emit({ phase: 'error', message: r.message, applied: 0 }); return { ok: false }; }
    let more = '';
    let before;
    try {
      const store = app.nlStore();
      before = store.getWorld();
      let ops = r.ops;
      // falling and colliding: the motion is worked out here, so it is part of the same Undo step
      if (intents.some((i) => i.do === 'fall')) {
        const baked = app.physics.bake(applyOperations(store.getWorld(), ops, { internal: true }));
        if (baked.ok) ops = [...ops, { op: 'set_motion', motion: baked.motion }];
        more = baked.ok ? ' Press Play preview to watch.' : ` ${baked.message}`;
      }
      if (changesNothing(before, ops, { internal: true })) { /* nothing to apply: Undo gets no empty step */ }
      else if (r.internal) { const done = app.restoreWorld(applyOperations(store.getWorld(), ops, { internal: true })); if (!done.ok) throw new Error(done.message); } else store.apply(ops);
    } catch (e) { emit({ phase: 'error', message: `The director could not make that change: ${e.message}`, applied: 0 }); return { ok: false }; }
    last = r.last ?? last;
    if (r.select) app.select(r.select.layer, r.select.id);
    input.value = '';
    const walk = app.takeRouteNote(), message = walk && !r.message.includes(walk) ? `${r.message} ${walk}` : r.message;
    const what = reportChange(app, { tool: intents.some((i) => i.do === 'lookcheck') ? 'look-check' : intents.some((i) => i.do === 'fronts') ? 'building-fronts' : 'director', sentence, before });
    if (!what.changed) { emit({ phase: 'idle', message: r.note ? `${what.line} ${r.note}` : what.line, applied: 0 }); return { ok: false, unchanged: true }; }
    emit({ phase: 'done', message: `${message}${more} Undo reverses it.`, applied: r.ops.length, change: what.line, ...(r.note ? { note: r.note } : {}) });
    return { ok: true, applied: r.ops.length };
  }
  async function direct(sentence, panel = false) {
    if (busy) return { ok: false, ignored: true };
    aiInput.begin();
    close();
    const text = typeof sentence === 'string' ? sentence.trim() : '';
    if (!text) { emit({ phase: 'error', message: 'Please type or say who moves or what to film.', applied: 0 }); return { ok: false }; }
    const world = app.nlStore().getWorld();
    const local = parseIntents(text, world);
    if (local?.[0]?.do === 'ground' && local[0].act === 'export') {   // saving a file changes nothing in the world, so there is nothing to compile
      const r = app.downloadHeightMap?.('png') ?? { ok: false, message: 'This browser cannot draw 3D, so the Ground tool is off.' };
      emit({ phase: r.ok ? 'done' : 'error', message: r.message, applied: 0 });
      if (r.ok) input.value = '';
      return { ok: r.ok };
    }
    if (local?.[0]?.do === 'lookcheck' && local[0].act === 'check' && app.lookCheck) {   // looking changes nothing: the box opens and lists
      const n = app.lookCheck.open().length;
      emit({ phase: 'done', message: n ? `Opened the Look check: ${n} ${n === 1 ? 'thing' : 'things'} to look at.` : 'Opened the Look check: nothing looks fake.', applied: 0 });
      input.value = '';
      return { ok: true, opened: true };
    }
    if (local?.some((i) => i.do === 'fall')) {
      busy = true;
      emit({ phase: 'working', message: 'Getting the physics ready…', applied: 0 });
      try { await app.physics.load(); } finally { busy = false; }
    }
    if (local) return finish(text, local, await compile(local), panel);
    busy = true;
    emit({ phase: 'working', message: 'The director is working on it…', applied: 0 });
    try {
      const r = await askModel(text, world, complete, context());
      if (!r.ok && !r.ask && /sign in|paid Syok|connection is not available/.test(r.message)) r.message += NO_MODEL;
      // the world may have changed while the model was thinking: compile the same intents against the world as it is now
      return finish(text, r.intents, r.intents ? await compile(r.intents) : r, panel);
    } finally { busy = false; }
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); direct(input.value, true); });

  return {
    voiceSupported: nlCtl.voiceSupported,
    state: () => nlCtl.state(),
    subscribe(f) { listeners.add(f); const off = nlCtl.subscribe(f); return () => { listeners.delete(f); off(); }; },
    listen() { close(); return nlCtl.listen(); },
    // true for a sentence the director takes, so the words box does not ask its own question about it first
    handles: (sentence) => wants(typeof sentence === 'string' ? sentence.trim() : '', app.nlStore().getWorld()),
    submit(sentence) {
      close();
      return this.handles(sentence) ? direct(sentence) : nlCtl.submit(sentence);
    },
  };
}
