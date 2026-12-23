// Sound panel (browser layer): per shot, the owner writes TEXT cues (who says which line and when, a music mood, an ambience) with times inside the shot.
// The cues are saved in the world file (events layer, one Undo step) by the set_sound operation. DOM only: no three.js and no network call of its own.
// NOTHING here makes any sound: audio generation (speech, music, ambience) is not wired yet, and the panel says so. All logic is in ./src/soundshots.mjs.
// Mounts into <div id="sound-panel">.
import { shotsOf, cuesInShot, persons, newCue, checkShotCues, shotReport, setShotCuesOps, TYPES } from './src/soundshots.mjs';
import { MOODS, AMBIENCES, MAX_LINE_CHARS, estimateSpeechSeconds } from './src/soundplan.mjs';

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const NOT_WIRED = 'Audio is not made yet. These are text cues only: nothing here records, generates or plays any speech, music or ambience, and nothing is sent anywhere. Real audio generation is a later step and is not wired.';
const LABEL = { dialogue: 'Spoken line', music: 'Music', ambience: 'Ambience' };

export function mountSoundPanel({ app, say }) {
  const root = document.getElementById('sound-panel');
  if (!root) return;
  const world = () => app.nlStore().getWorld();
  let selected = null, draft = [], dirty = false;
  const status = el('p', { id: 'sound-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const tell = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); say({ ok, message }); };
  const btn = (id, text, extra = {}) => el('button', { id, type: 'button', textContent: text, ...extra });
  const list = el('ul', { id: 'sound-shots', className: 'shoot-list' }); list.setAttribute('aria-label', 'Shots');
  const rows = el('div', { id: 'sound-cues' });
  const report = el('p', { id: 'sound-report', className: 'note' });
  const check = el('ul', { id: 'sound-check', className: 'note' });
  const add = Object.fromEntries(TYPES.map((t) => [t, btn(`sound-add-${t}`, `Add ${LABEL[t].toLowerCase()}`)]));
  const save = btn('sound-save', 'Save cues'), revert = btn('sound-revert', 'Discard changes');
  const detail = el('div', { id: 'sound-detail' }, el('div', { className: 'bar' }, ...Object.values(add)), rows, report, check, el('div', { className: 'bar' }, save, revert));
  root.append(el('fieldset', { className: 'panel' }, el('legend', { textContent: 'Sound: cues per shot (text only)' }),
    el('p', { id: 'sound-notice', className: 'note', textContent: NOT_WIRED }),
    el('p', { className: 'note', textContent: 'Times are seconds from the start of the shot. Cues are saved in the world file with Save and can be undone. The speaking time shown is an estimate (2.5 words a second), not measured.' }),
    list, detail, status));

  const shot = () => shotsOf(world()).find((s) => s.id === selected) ?? null;
  const reload = () => { const s = shot(); draft = s ? cuesInShot(world(), s) : []; dirty = false; };
  function sync() {
    const shots = shotsOf(world());
    if (!shots.some((s) => s.id === selected)) { selected = shots[0]?.id ?? null; dirty = false; }
    if (!dirty) reload();
  }
  const num = (id, label, value, set, extra = {}) => {
    const i = el('input', { id, type: 'number', step: 0.1, min: 0, value, ...extra }); i.setAttribute('aria-label', label);
    i.addEventListener('input', () => { set(i.value === '' ? NaN : Number(i.value)); touched(); });
    return el('label', { textContent: `${label} ` }, i);
  };
  const choose = (id, label, options, value, set) => {
    const s = el('select', { id }); s.setAttribute('aria-label', label);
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
        const text = el('input', { id: `sound-${c.id}-text`, type: 'text', size: 40, maxLength: MAX_LINE_CHARS, value: c.text, placeholder: 'What the person says' }); text.setAttribute('aria-label', 'Line');
        text.addEventListener('input', () => { c.text = text.value; upd(); touched(); }); upd();
        fields.push(choose(`sound-${c.id}-cast`, 'Who', who.length ? who : [[c.cast, c.cast]], c.cast, (v) => { c.cast = v; }), num(`sound-${c.id}-t`, 'At (s)', c.t, (v) => { c.t = v; }), el('label', { textContent: 'Line ' }, text), hint);
      } else {
        fields.push(c.type === 'music' ? choose(`sound-${c.id}-mood`, 'Mood', MOODS.map((m) => [m, m]), c.mood, (v) => { c.mood = v; }) : choose(`sound-${c.id}-what`, 'Sound', AMBIENCES.map((a) => [a, a]), c.what, (v) => { c.what = v; }),
          num(`sound-${c.id}-start`, 'From (s)', c.start, (v) => { c.start = v; }), num(`sound-${c.id}-end`, 'To (s)', c.end, (v) => { c.end = v; }, { max: s?.length }));
      }
      const del = btn(`sound-${c.id}-remove`, 'Remove'); del.addEventListener('click', () => { draft = draft.filter((x) => x !== c); dirty = true; drawRows(); touched(); });
      const li = el('div', { id: `sound-cue-${c.id}`, className: 'bar' }, el('strong', { textContent: LABEL[c.type] }), ...fields, del); li.dataset.type = c.type;
      return li;
    }));
  }
  // Re-check the draft after any change (no redraw of the rows, so typing keeps its focus).
  function touched() {
    dirty = true;
    drawState();
  }
  function drawState() {
    const s = shot(), shots = shotsOf(world());
    list.replaceChildren(...shots.map((x) => {
      const n = x.id === selected && dirty ? draft.length : cuesInShot(world(), x).length;
      const b = btn(`sound-select-${x.id}`, `${x.name}: ${x.length} s, ${n} cue${n === 1 ? '' : 's'}`); b.dataset.id = x.id; b.setAttribute('aria-pressed', String(x.id === selected));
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
  }
  function draw() { drawRows(); drawState(); }
  for (const t of TYPES) add[t].addEventListener('click', () => {
    const s = shot(); if (!s) return;
    try { draft = [...draft, newCue(world(), s, t, draft)]; dirty = true; draw(); tell(true, `${LABEL[t]} added (not saved yet).`); } catch (e) { tell(false, e.message); }
  });
  save.addEventListener('click', () => {
    const s = shot(); if (!s) return;
    const r = setShotCuesOps(world(), s.id, draft);
    if (!r.ok) { tell(false, r.errors[0]); return drawState(); }
    const done = app.setSound(r.ops[0]);
    if (!done.ok) return tell(false, done.message);
    try { dirty = false; reload(); draw(); tell(true, `Saved ${draft.length} cue${draft.length === 1 ? '' : 's'} for ${s.name}. Text only: no audio was made.`); }
    catch (e) { tell(false, e.message); }
  });
  revert.addEventListener('click', () => { reload(); draw(); tell(true, 'Changes discarded.'); });
  list.addEventListener('click', (e) => { const b = e.target.closest('button[data-id]'); if (!b || b.dataset.id === selected) return; selected = b.dataset.id; dirty = false; reload(); draw(); });
  const refresh = () => { try { sync(); draw(); } catch (e) { tell(false, e.message); } };
  app.subscribe(refresh);
  refresh();
}
