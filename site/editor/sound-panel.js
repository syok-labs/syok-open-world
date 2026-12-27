// Sound panel (browser layer): per shot, the owner writes TEXT cues (who says which line and when, a music mood, an ambience) with times inside the shot.
// The cues are saved in the world file (events layer, one Undo step) by the set_sound operation. DOM only: no three.js and no network call of its own.
// "Make sound" (first trial, spoken lines only): OFF unless signed in on a plan that allows words and the Sound switch of the shot is on; it always shows the estimate and waits for
// Confirm, never runs by itself, and only uses the free routes listed in ./src/soundgen.mjs (the page's own bridge does the sending). The audio is kept in this tab only (never in the
// world file, never uploaded) and its real length is measured from the decoded audio. Logic: ./src/soundshots.mjs and ./src/soundgen.mjs. Mounts into <div id="sound-panel">.
import { shotsOf, cuesInShot, persons, newCue, checkShotCues, shotReport, setShotCuesOps, mergeCues, TYPES } from './src/soundshots.mjs';
import { MOODS, AMBIENCES, MAX_LINE_CHARS, estimateSpeechSeconds } from './src/soundplan.mjs';
import { ROUTES, ROUTE_IDS, UNVERIFIED, soundGate, planSound, describeEstimate, confirmPlan, runSound, timedLines } from './src/soundgen.mjs';
import { decodeSeconds } from './audio-length.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const NOT_WIRED = 'Audio is made only when you press Make sound, read the estimate and press Confirm. Only free routes of your own Syok account are used, any payment stops it, and the audio stays in this tab. Music and ambience stay text cues in this panel: the Film Editor can make background sounds and a temp music track on your device. How it sounds and the real free limits are not verified.';
const LABEL = { dialogue: 'Spoken line', music: 'Music', ambience: 'Ambience' };

export function mountSoundPanel({ app, say }) {
  const root = document.getElementById('sound-panel');
  if (!root) return;
  const world = () => app.nlStore().getWorld();
  let selected = null, draft = [], base = [], dirty = false;   // base = the world's cues the draft started from
  const status = el('p', { id: 'sound-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  const btn = (id, text, tip, extra = {}) => el('button', { id, tip, type: 'button', textContent: text, ...extra });
  const list = el('ul', { id: 'sound-shots', className: 'shoot-list' }); list.setAttribute('aria-label', 'Shots');
  const rows = el('div', { id: 'sound-cues' });
  const report = el('p', { id: 'sound-report', className: 'note' });
  const check = el('ul', { id: 'sound-check', className: 'note' });
  const add = Object.fromEntries(TYPES.map((t) => [t, btn(`sound-add-${t}`, `Add ${LABEL[t].toLowerCase()}`, `Puts a new ${LABEL[t].toLowerCase()} cue into this shot.`)]));
  const save = btn('sound-save', 'Save cues', 'Keeps these sound cues in the world file.'), revert = btn('sound-revert', 'Discard changes', 'Throws away what you changed since saving.');
  const detail = el('div', { id: 'sound-detail' }, el('div', { className: 'bar' }, ...Object.values(add)), rows, report, check, el('div', { className: 'bar' }, save, revert));
  // ---- Make sound (first trial): spoken lines only, free routes only ----
  const soundOn = new Set();                 // shot ids with the Sound switch on; empty (all off) whenever the page opens
  let pending = null, running = false, ctl = null;   // pending = { plan, shotId } shown with its estimate and waiting for Confirm
  const made = new Map();                    // shot id -> { items: [{ result, url, text }] }: Blobs kept in this tab only
  const bridge = () => window.SyokOpenWorldBridge;
  const onBox = el('input', { tip: 'Turns sound making on for this shot.', id: 'sound-make-on', type: 'checkbox' });
  const onLabel = el('label', { textContent: ' Sound for this shot (off by default)' }); onLabel.prepend(onBox);
  const routeSel = el('select', { tip: 'Choose which free service makes the voice.', id: 'sound-make-route' }); routeSel.setAttribute('aria-label', 'Free route');
  for (const r of ROUTE_IDS) routeSel.append(el('option', { value: r, textContent: ROUTES[r].label }));
  const langSel = el('select', { tip: 'Choose the language that gets spoken.', id: 'sound-make-lang' }); langSel.setAttribute('aria-label', 'Language');
  for (const l of ROUTES.melo.langs) langSel.append(el('option', { value: l, textContent: l }));
  const makeBtn = btn('sound-make-btn', 'Make sound', 'Shows what will be sent before anything goes.'), confirmBtn = btn('sound-make-confirm', 'Confirm and make sound', 'Sends the listed lines and makes the voices.'), cancelBtn = btn('sound-make-cancel', 'Cancel', 'Closes this without sending anything.'), stopBtn = btn('sound-make-stop', 'Stop', 'Stops the lines that are still waiting.'), discardBtn = btn('sound-make-discard', 'Discard the sound', 'Removes the sound made for this shot.');
  const gateNote = el('p', { id: 'sound-make-gate', className: 'note' });
  const estText = el('p', { id: 'sound-make-estimate-text', className: 'note' }), estList = el('ul', { id: 'sound-make-refused', className: 'note' });
  const estimateBox = el('div', { id: 'sound-make-estimate', hidden: true }, estText, estList, el('div', { className: 'bar' }, confirmBtn, cancelBtn));
  const results = el('div', { id: 'sound-make-results' });
  const make = el('div', { id: 'sound-make' },
    el('p', { className: 'note', textContent: 'Make sound (first trial, spoken lines only). Nothing is sent until you press Make sound and then Confirm. Not verified by anyone yet: ' + UNVERIFIED.join(' ') }),
    el('div', { className: 'bar' }, onLabel, el('label', { textContent: 'Route ' }, routeSel), el('label', { textContent: 'Language ' }, langSel), makeBtn, stopBtn),
    gateNote, estimateBox, results);
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Sound: cues per shot, and a first sound trial' }),
    el('p', { id: 'sound-notice', className: 'note', textContent: NOT_WIRED }),
    el('p', { className: 'note', textContent: 'Times are seconds from the start of the shot. Cues are saved in the world file with Save and can be undone. The speaking time shown is an estimate (2.5 words a second), not measured.' }),
    list, detail, make, status));

  const shot = () => shotsOf(world()).find((s) => s.id === selected) ?? null;
  const reload = () => { const s = shot(); draft = s ? cuesInShot(world(), s) : []; base = s ? cuesInShot(world(), s) : []; dirty = false; };
  function sync() {
    const shots = shotsOf(world());
    if (!shots.some((s) => s.id === selected)) { selected = shots[0]?.id ?? null; dirty = false; pending = null; }
    if (!dirty) return reload();
    // unsaved cues, and the world changed (for example a line edited in a person's card): take those changes into the draft
    const now = cuesInShot(world(), shot()), r = mergeCues(world(), base, draft, now);
    if (!r.changed) return;
    draft = r.draft; base = now; pending = null;
    tell(true, `The saved cues changed somewhere else (for example in a person's card). Your unsaved cues now include that change${r.lost.length ? ', which replaced what you had typed for the same cue' : ''}.`);
  }
  const num = (id, label, value, set, extra = {}) => {
    const i = el('input', { tip: `Set the value for ${label.toLowerCase()}.`, id, type: 'number', step: 0.1, min: 0, value, ...extra }); i.setAttribute('aria-label', label);
    i.addEventListener('input', () => { set(i.value === '' ? NaN : Number(i.value)); touched(); });
    return el('label', { textContent: `${label} ` }, i);
  };
  const choose = (id, label, options, value, set) => {
    const s = el('select', { tip: `Choose an option for ${label.toLowerCase()}.`, id }); s.setAttribute('aria-label', label);
    for (const [v, t] of options) s.append(el('option', { value: v, textContent: t }));
    s.value = value; s.addEventListener('change', () => { set(s.value); touched(); });
    return el('label', { textContent: `${label} ` }, s);
  };
  function drawRows() {
    const s = shot(), who = persons(world()).map((m) => [m.id, m.name || m.id]);
    rows.replaceChildren(...draft.map((c) => {
      const fields = [];
      if (c.type === 'dialogue') {
        const hint = el('span', { className: 'note' });
        const upd = () => { hint.textContent = ` about ${estimateSpeechSeconds(c.text)} s`; };
        const text = el('input', { tip: 'Type the words this person says.', id: `sound-${c.id}-text`, type: 'text', size: 40, maxLength: MAX_LINE_CHARS, value: c.text, placeholder: 'What the person says' }); text.setAttribute('aria-label', 'Line');
        text.addEventListener('input', () => { c.text = text.value; upd(); touched(); }); upd();
        fields.push(choose(`sound-${c.id}-cast`, 'Who', who.length ? who : [[c.cast, c.cast]], c.cast, (v) => { c.cast = v; }), num(`sound-${c.id}-t`, 'At (s)', c.t, (v) => { c.t = v; }), el('label', { textContent: 'Line ' }, text), hint);
      } else {
        fields.push(c.type === 'music' ? choose(`sound-${c.id}-mood`, 'Mood', MOODS.map((m) => [m, m]), c.mood, (v) => { c.mood = v; }) : choose(`sound-${c.id}-what`, 'Sound', AMBIENCES.map((a) => [a, a]), c.what, (v) => { c.what = v; }),
          num(`sound-${c.id}-start`, 'From (s)', c.start, (v) => { c.start = v; }), num(`sound-${c.id}-end`, 'To (s)', c.end, (v) => { c.end = v; }, { max: s?.length }));
      }
      const del = btn(`sound-${c.id}-remove`, 'Remove', 'Takes this sound cue out of the shot.'); del.addEventListener('click', () => { draft = draft.filter((x) => x !== c); dirty = true; drawRows(); touched(); });
      const li = el('div', { id: `sound-cue-${c.id}`, className: 'bar' }, el('strong', { textContent: LABEL[c.type] }), ...fields, del); li.dataset.type = c.type;
      return li;
    }));
  }
  // Re-check the draft after any change (no redraw of the rows, so typing keeps its focus).
  function touched() {
    dirty = true; pending = null;
    drawState();
  }
  function drawState() {
    const s = shot(), shots = shotsOf(world());
    list.replaceChildren(...shots.map((x) => {
      const n = x.id === selected && dirty ? draft.length : cuesInShot(world(), x).length;
      const b = btn(`sound-select-${x.id}`, `${x.name}: ${x.length} s, ${n} cue${n === 1 ? '' : 's'}`, `Opens the sound cues of ${x.name}.`); b.dataset.id = x.id; b.setAttribute('aria-pressed', String(x.id === selected));
      return el('li', {}, b);
    }));
    root.dataset.shots = String(shots.length); root.dataset.selected = selected ?? ''; root.dataset.dirty = String(dirty);
    detail.hidden = !s;
    if (!s) { report.textContent = ''; check.replaceChildren(); return; }
    const r = shotReport(s, draft.filter((c) => c.type === 'dialogue' || (Number.isFinite(c.start) && Number.isFinite(c.end))));
    report.textContent = `${s.name} is ${s.length} s: ${r.lines} spoken line${r.lines === 1 ? '' : 's'} (about ${r.spokenSeconds} s of speech, estimated), ${r.musicSeconds} s of music, ${r.ambienceSeconds} s of ambience.`;
    const { errors, warnings } = checkShotCues(world(), s, draft);
    check.replaceChildren(...errors.map((m) => Object.assign(el('li', { textContent: `Fix: ${m}` }), { className: 'sound-error' })), ...warnings.map((m) => el('li', { textContent: `Note: ${m}` })));
    root.dataset.errors = String(errors.length);
    save.disabled = !dirty || errors.length > 0; revert.disabled = !dirty;
    for (const t of TYPES) add[t].disabled = t === 'dialogue' && !persons(world()).length;
    add.dialogue.title = add.dialogue.disabled ? 'Add a person in the Shoot panel first.' : '';
    add.dialogue.dataset.tip = add.dialogue.disabled ? 'Add a person in the Shoot panel first.' : 'Puts a new spoken line into this shot.';
    drawMake();
  }

  // The plan for the selected shot as SAVED (never the unsaved draft), with the route and language chosen now.
  const currentPlan = () => { const s = shot(); return s ? planSound(cuesInShot(world(), s), { route: routeSel.value, lang: langSel.value }) : null; };
  const forget = (shotId) => { const m = made.get(shotId); made.delete(shotId); drawMake(); if (m) for (const i of m.items) URL.revokeObjectURL(i.url); };
  function drawMake() {
    const s = shot();
    make.hidden = !s;
    if (!s) return;
    onBox.checked = soundOn.has(s.id);
    langSel.disabled = routeSel.value !== 'melo';
    const b = bridge(), gate = b ? soundGate(b) : { ok: false, reason: 'The Syok connection is not available on this page.' };
    const hasLine = cuesInShot(world(), s).some((c) => c.type === 'dialogue');
    const why = running ? 'Making sound now. Stop cancels the lines still waiting.' : !gate.ok ? gate.reason : !soundOn.has(s.id) ? 'Switch Sound on for this shot to make its spoken lines.' : dirty ? 'Save the cues first: sound is made from the saved cues.' : !hasLine ? 'This shot has no spoken line.' : pending ? 'Read the estimate, then Confirm or Cancel.' : '';
    makeBtn.disabled = !!why; stopBtn.hidden = !running; discardBtn.hidden = !made.has(s.id) || running;
    makeBtn.title = why; gateNote.textContent = why;
    root.dataset.make = gate.ok ? 'available' : 'off'; root.dataset.pending = String(!!pending); root.dataset.running = String(running);
    estimateBox.hidden = !pending || pending.shotId !== s.id; confirmBtn.disabled = running;
    if (pending && pending.shotId === s.id) {
      estText.textContent = describeEstimate(pending.plan);
      estList.replaceChildren(...pending.plan.refused.map((r) => el('li', { textContent: `Not sent, ${r.cueId}: ${r.reason}` })), ...pending.plan.problems.filter((p) => p.level === 'warn').map((p) => el('li', { textContent: `Note: ${p.message}` })));
    }
    drawResults(s);
  }
  function drawResults(s) {
    const m = made.get(s.id);
    if (!m) { results.replaceChildren(); return; }
    const cues = cuesInShot(world(), s), text = new Map(cues.map((c) => [c.id, c.text]));
    const { lines, warnings } = timedLines(s, cues, m.items.map((i) => i.result));
    const rows = m.items.map((i) => {
      const t = lines.find((l) => l.cueId === i.result.cueId), stale = text.get(i.result.cueId) !== i.text;
      const real = i.result.lengthSource === 'measured' ? `${i.result.seconds} s measured from the audio (the estimate was ${i.result.estimatedSeconds} s)` : `length could not be measured, so the estimate ${i.result.estimatedSeconds} s is shown`;
      const row = el('div', { className: 'bar', id: `sound-made-${i.result.cueId}` }, el('strong', { textContent: i.result.cueId }), el('span', { className: 'note', textContent: ` "${i.text}": ${real}${t ? `, from ${t.start} s to ${t.end} s` : ''}${stale ? ' (the words changed since: make it again)' : ''}` }));
      row.dataset.seconds = String(i.result.seconds ?? ''); row.dataset.source = i.result.lengthSource;
      row.append(el('audio', { controls: true, preload: 'none', src: i.url }));
      return row;
    });
    results.replaceChildren(...rows, ...warnings.map((w) => el('p', { className: 'note', textContent: `Note: ${w}` })), discardBtn,
      el('p', { className: 'note', textContent: 'This audio lives in this tab only. It is not saved in the world file and is gone when you close or reload the page.' }));
  }
  function draw() { drawRows(); drawState(); }
  onBox.addEventListener('change', () => { const s = shot(); if (!s) return; if (onBox.checked) soundOn.add(s.id); else { soundOn.delete(s.id); if (pending && pending.shotId === s.id) pending = null; } drawMake(); });
  for (const sel of [routeSel, langSel]) sel.addEventListener('change', () => { pending = null; drawMake(); });
  makeBtn.addEventListener('click', async () => {
    const s = shot(); if (!s || makeBtn.disabled) return;
    const b = bridge();
    if (b && typeof b.ready === 'function') { try { await b.ready(); } catch { /* the gate below decides */ } }
    const gate = b ? soundGate(b) : { ok: false, reason: 'The Syok connection is not available on this page.' };
    if (!gate.ok) { tell(false, gate.reason); return drawMake(); }
    const plan = currentPlan();
    if (!plan.ok) { tell(false, plan.problems.filter((p) => p.level === 'block').map((p) => p.message).join(' ')); pending = null; return drawMake(); }
    pending = { plan, shotId: s.id };
    tell(true, 'Estimate ready. Nothing has been sent. Press Confirm to make the sound, or Cancel.');
    drawMake();
  });
  cancelBtn.addEventListener('click', () => { pending = null; tell(true, 'Cancelled. Nothing was sent.'); drawMake(); });
  stopBtn.addEventListener('click', () => { if (ctl) ctl.abort(); });
  confirmBtn.addEventListener('click', async () => {
    const s = shot(); if (!pending || running || !s || pending.shotId !== s.id) return;
    const { plan } = pending, cuesNow = cuesInShot(world(), s);
    const texts = new Map(cuesNow.map((c) => [c.id, c.text]));
    let confirmation; try { confirmation = confirmPlan(plan); } catch (e) { tell(false, e.message); pending = null; return drawMake(); }
    running = true; ctl = new AbortController(); pending = null; drawMake();
    let r;
    try { r = await runSound(plan, confirmation, { bridge: bridge(), decode: decodeSeconds, signal: ctl.signal, onProgress: (p) => tell(true, `Made line ${p.done} of ${p.total}.`) }); }
    finally { running = false; ctl = null; }
    const old = made.get(s.id);   // the old audio elements leave the page first; only then are their addresses revoked
    if (r.results.length) made.set(s.id, { items: r.results.map((x) => ({ result: x, url: URL.createObjectURL(x.blob), text: texts.get(x.cueId) ?? '' })) });   // a run that made nothing keeps what was made before
    tell(r.ok, r.ok ? `Made ${r.ran} spoken line${r.ran === 1 ? '' : 's'} for ${s.name}. Listen before you rely on it: the quality is not verified. Kept in this tab only.` : `${r.stopped ? r.stopped.message : 'Stopped.'}${r.results.length ? ` ${r.results.length} line${r.results.length === 1 ? ' was' : 's were'} made before it stopped.` : ''}`);
    drawMake();
    if (old && r.results.length) for (const i of old.items) URL.revokeObjectURL(i.url);
  });
  discardBtn.addEventListener('click', () => { const s = shot(); if (!s) return; forget(s.id); tell(true, 'The made sound was discarded from this tab.'); drawMake(); });
  for (const t of TYPES) add[t].addEventListener('click', () => {
    const s = shot(); if (!s) return;
    try { draft = [...draft, newCue(world(), s, t, draft)]; dirty = true; draw(); tell(true, `${LABEL[t]} added (not saved yet).`); } catch (e) { tell(false, e.message); }
  });
  save.addEventListener('click', () => {
    const s = shot(); if (!s) return;
    const r = setShotCuesOps(world(), s.id, draft);
    if (!r.ok) { tell(false, r.errors[0]); return drawState(); }
    dirty = false;   // saving: the world now comes from this draft, so there is nothing to merge back
    const done = app.setSound(r.ops[0]);
    if (!done.ok) { dirty = true; return tell(false, done.message); }
    try { reload(); draw(); tell(true, `Saved ${draft.length} cue${draft.length === 1 ? '' : 's'} for ${s.name}. Text only: no audio was made.`); }
    catch (e) { tell(false, e.message); }
  });
  revert.addEventListener('click', () => { reload(); draw(); tell(true, 'Changes discarded.'); });
  list.addEventListener('click', (e) => { const b = e.target.closest('button[data-id]'); if (!b || b.dataset.id === selected) return; selected = b.dataset.id; dirty = false; pending = null; reload(); draw(); });
  const refresh = () => { try { sync(); if (pending && !running) { const p = currentPlan(); if (!p || p.planId !== pending.plan.planId) pending = null; } draw(); } catch (e) { tell(false, e.message); } };
  app.subscribe(refresh);
  refresh();
}
