// "What should this person do?": in the card of a cast person. A sentence matched to the ready movements (no account, no cost), the list of what
// they do, every ready movement to choose from, and "Describe a new movement", made on the person's own Modal account (browser layer). The
// matching, the routes, the request and the reading of the answer are in ./src/motionjob.mjs. The paid rule is the one of the other Modal jobs:
// the first press only checks the connection and shows what will happen with a tick box; the second press, with the tick, sends once. Nothing is
// ever sent again by itself, and a paid run is remembered in this browser until its movement is in the world.
// The card is built once and moved into each person's card, so typed words, open lists and a running job stay while the world changes.
import { CATALOG, BY_ID } from './src/movements.mjs';
import { MAX_ACTS, MAX_MOVES, MAX_AT, SITS } from './src/acts.mjs';
import { seatItem, seatOf, seatWords } from './src/seats.mjs';
import { actPersonOp } from './src/actions.mjs';
import { planSeat, sitOps, seatNamed, seatLoose, seatLine, NEARBY } from './src/sit.mjs';
import { thingBoxes } from './src/director.mjs';
import { routeOf, clearRouteOps, previewDuration } from './src/editor/shoot-panel.mjs';
import { planSentence, actSeconds, motionRequest, pathFromRoute, pathSentences, figureSize, keyCall, motionConnected, motionSend, motionStarted, motionPoll, motionResult, motionStatus, motionRefusal, readMotionJob, convertResult, motionEstimate, oneActionEach, MOTION_NOTE, MOTION_NOT_CONNECTED, MOTION_JOB_KEY, MOTION_POLL_FOR_MS, MAX_SENTENCES, NEW_SECONDS, MAX_TEXT } from './src/motionjob.mjs';
import { spendBlock, spendNote } from './spend-gate.js';
import { logRow } from './log-row.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const btn = (id, text, tip, extra = {}) => el('button', { id, tip, type: 'button', textContent: text, ...extra });
const r2 = (v) => Math.round(v * 100) / 100;
const POLL_MS = 5000, MAX_MISSES = 5;
const plain = (e) => e.message.replace(/^operation \d+: /, '');

export function createActPanel({ app, tell, time }) {
  const world = () => app.nlStore().getWorld();
  const person = (id) => world().layers.cast.items.find((m) => m.id === id && m.kind === 'person');
  const moveName = (w, id) => (id.startsWith('my:') ? w.moves?.[id.slice(3)]?.name : BY_ID.get(id)?.name) ?? id;
  let who = null, entry = null;   // the person this card is showing, and their place in the drawn cast
  const walkOf = (w, id) => {
    const r = routeOf(w, id);
    if (!r || r.points.length < 2) return null;
    const length = r.points.reduce((n, p, i) => n + (i ? Math.hypot(p[0] - r.points[i - 1][0], p[1] - r.points[i - 1][1]) : 0), 0);
    return length > 0 ? { start: r.start ?? 0, end: (r.start ?? 0) + length / r.speed } : null;
  };
  // The preview stops at the clip length: say so when something happens after it, or nobody would ever see it.
  const late = (end) => (end > previewDuration(world()) + 1e-9 ? ` The preview is ${previewDuration(world())} s long: set a longer clip length under Cut list to see all of it.` : '');
  function apply(ops, message) {
    try { app.nlStore().apply(ops, { internal: true }); tell(true, message); return true; }
    catch (e) { tell(false, plain(e)); return false; }
  }

  // ---- 1. one sentence ----
  const NO_SEAT = `No free seat within ${NEARBY} m, so they sit where they stand.`;
  const seatUnder = (acts, act) => {   // the thing under a sitting act: its own, or the one they were already on
    let i = acts.indexOf(act);
    while (i >= 0 && (SITS.includes(acts[i].do) || acts[i].do === 'stand-up') && !acts[i].on) i--;
    return (i >= 0 && acts[i].on) || null;
  };
  const sentence = el('input', { id: 'act-sentence', type: 'text', maxLength: 300, placeholder: 'sits on the bench, then talks', tip: 'Type what they do; “sits on the bench” takes the nearest free place.' });
  const doIt = btn('act-do', 'Do it', 'Matches your words to ready movements; free, no account.');
  const understood = el('p', { id: 'act-understood', className: 'note', role: 'status' });
  const missingBox = el('div', { id: 'act-missing', className: 'bar' });
  function doSentence() {
    const m = person(who); if (!m) return;
    const w = world(), had = m.acts ?? [], plan = planSentence(sentence.value, { from: time(), had, moves: w.moves, walk: walkOf(w, who), seat: (words, at, acts) => planSeat(w, who, { from: at, acts, word: seatNamed(words), loose: seatLoose(words), boxes: thingBoxes }) });
    let line = plan.line;
    missingBox.replaceChildren();
    if (plan.acts.length) {
      const taken = new Set(plan.acts.map((a) => a.at)), acts = [...had.filter((a) => !taken.has(a.at)), ...plan.acts].sort((a, b) => a.at - b.at);
      if (acts.length > MAX_ACTS) line = `A person can do at most ${MAX_ACTS} things. Remove some first; nothing was added.`;
      else if (apply([...(plan.ops ?? []), { op: 'act_person', id: who, acts }], line)) line += `${plan.acts.some((a) => SITS.includes(a.do) && !seatUnder(acts, a)) ? ` ${NO_SEAT}` : ''}${late(plan.end)}`;
      else line = 'Nothing was added.';
    }
    plan.missing.forEach((p, i) => {
      const b = btn(`act-make-ai-${i}`, `Make “${p.words.slice(0, 40)}” with AI`, 'Opens the maker below with these words filled in.');
      b.addEventListener('click', () => describe(p));
      missingBox.append(b);
    });
    understood.textContent = line;
  }
  doIt.addEventListener('click', doSentence);
  sentence.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doSentence(); } });

  // ---- 2. what they do, and everything they could ----
  const list = el('ul', { id: 'act-list', className: 'shoot-list' }); list.setAttribute('aria-label', 'What this person does');
  function drawList(w, m) {
    const acts = m.acts ?? [];
    list.replaceChildren(...(acts.length ? acts.map((a, i) => {
      const on = a.on && seatItem(w, a.on), name = `${moveName(w, a.do)}${on ? ` (${on.name || seatWords(seatOf(on)?.kind)[0]})` : ''}`;
      const at = el('input', { id: `act-at-${i}`, type: 'number', min: 0, max: MAX_AT, step: 0.1, value: a.at, className: 'act-at', tip: 'Change when this starts, in seconds.' });
      at.setAttribute('aria-label', `${name} starts at, seconds`);
      at.addEventListener('change', () => {
        const when = r2(Number(at.value)), now = person(who)?.acts ?? [];
        if (at.value === '' || !(when >= 0)) { at.value = a.at; tell(false, 'Type a time of 0 seconds or more.'); return; }
        if (!apply([{ op: 'act_person', id: who, acts: now.map((x, k) => (k === i ? { ...x, at: when } : x)) }], `${name} now starts at ${when} s.`)) at.value = a.at;
      });
      const del = btn(`act-remove-${i}`, 'Remove', 'Takes this out of what they do; Undo brings it back.'); del.setAttribute('aria-label', `Remove ${name} at ${a.at} seconds`);
      del.addEventListener('click', () => apply([{ op: 'act_person', id: who, acts: (person(who)?.acts ?? []).filter((_, k) => k !== i) }], `Removed ${name}.`));
      return el('li', { className: 'act-row' }, at, el('span', { textContent: `s · ${name}` }), del);
    }) : [el('li', { className: 'note', textContent: walkOf(w, m.id) ? 'Nothing chosen: they walk their path, then stand.' : 'Nothing chosen: they stand.' })]));
  }
  function choose(id, name) {
    if (!person(who)) return;
    const at = r2(time());
    if (SITS.includes(id)) {   // on the nearest seat, when one is near
      const seat = sitOps(world(), who, { from: at, boxes: thingBoxes }, id);
      if (seat?.problem) { tell(false, seat.problem); return; }
      if (seat) { apply(seat.ops, `${person(who).name ?? who} ${seatLine(seat)}.${late(seat.at + actSeconds({ do: id }, world().moves))}`); return; }
    }
    try {
      const op = actPersonOp(world(), who, id, at);
      if (op.acts.length > MAX_ACTS) { tell(false, `A person can do at most ${MAX_ACTS} things. Remove some first.`); return; }
      const floor = SITS.includes(id) && !seatUnder(op.acts, op.acts.find((a) => a.at === at)) ? ` ${NO_SEAT}` : '';
      apply([op], `${name} from ${at} s.${floor}${late(at + actSeconds({ do: id }, world().moves))}`);
    } catch (e) { tell(false, plain(e)); }
  }
  const search = el('input', { id: 'act-search', type: 'search', placeholder: 'for example: sit', tip: 'Type part of a name to find a movement.' });
  const none = el('p', { id: 'act-none', className: 'note', textContent: 'No ready movement has that name. Describe a new one below.', hidden: true });
  const groups = [...new Set(CATALOG.map((e) => e.group))].map((group) => {
    const rows = CATALOG.filter((e) => e.group === group);
    const buttons = rows.map((e) => { const b = btn(`act-pick-${e.id}`, e.name, SITS.includes(e.id) ? 'They go to the nearest free seat within 4 metres; you can also type “sits on the bench”.' : 'They do this from the moment the preview shows.'); b.addEventListener('click', () => choose(e.id, e.name)); return b; });
    return { rows, buttons, node: el('details', { id: `act-group-${group}` }, el('summary', { textContent: `${rows[0].groupLabel} (${rows.length})`, tip: 'Opens or closes this group of movements.' }), el('div', { className: 'bar' }, ...buttons)) };
  });
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    let shown = 0;
    for (const g of groups) {
      let any = false;
      g.rows.forEach((e, i) => { const hit = !q || `${e.name} ${e.id}`.toLowerCase().includes(q); g.buttons[i].hidden = !hit; any ||= hit; if (hit) shown += 1; });
      g.node.hidden = !any;
      g.node.open = !!q && any;
    }
    none.hidden = shown > 0;
  });
  const mine = el('div', { id: 'act-mine' });
  function drawMine(w) {
    const keys = Object.keys(w.moves ?? {});
    mine.replaceChildren(...(keys.length ? [el('p', { className: 'note', textContent: `Made for this world (${keys.length} of ${MAX_MOVES}):` }), ...keys.map((key) => {
      const name = w.moves[key].name;
      const use = btn(`act-mine-${key}`, name, 'They do this from the moment the preview shows.'); use.addEventListener('click', () => choose(`my:${key}`, name));
      const drop = btn(`act-forget-${key}`, 'Delete', 'Deletes this made movement from the world; Undo brings it back.'); drop.setAttribute('aria-label', `Delete the movement ${name}`);
      drop.addEventListener('click', () => apply([{ op: 'remove_move', key }], `Deleted the movement ${name}. Undo brings it back.`));
      return el('div', { className: 'bar' }, use, drop);
    })] : []));
  }
  const picker = el('details', { id: 'act-pick' }, el('summary', { textContent: 'Choose a movement', tip: 'Shows every ready movement, sorted into groups.' }),
    el('label', { className: 'act-find', textContent: 'Find ' }, search), none, ...groups.map((g) => g.node), mine);

  // ---- 3. a new movement, on the person's own Modal account ----
  const rowsBox = el('div', { id: 'act-sentences' });
  const rows = [];
  function addRow(text = '', seconds = NEW_SECONDS) {
    if (rows.length >= MAX_SENTENCES) return;
    const words = el('input', { type: 'text', maxLength: MAX_TEXT, value: text, placeholder: 'a person waves happily', tip: 'Describe one movement of the body in plain words.' });
    const secs = el('input', { type: 'number', min: 1, max: 10, step: 0.5, value: seconds, className: 'act-at', tip: 'Set how long this part lasts, 1 to 10.' });
    const drop = btn('', 'Remove', 'Takes this sentence out of the new movement.');
    const row = { words, secs, drop, node: el('div', { className: 'act-row' }, words, secs, el('span', { textContent: 's' }), drop) };
    for (const i of [words, secs]) i.addEventListener('input', () => { unstage(); draw(); });
    drop.addEventListener('click', () => { rows.splice(rows.indexOf(row), 1); row.node.remove(); unstage(); number(); draw(); });
    rows.push(row); rowsBox.append(row.node); number();
  }
  function number() {
    rows.forEach((r, i) => {
      r.words.id = `act-text-${i}`; r.secs.id = `act-seconds-${i}`; r.drop.id = `act-drop-${i}`; r.drop.hidden = rows.length < 2;
      r.words.setAttribute('aria-label', `Sentence ${i + 1}`); r.secs.setAttribute('aria-label', `Seconds for sentence ${i + 1}`); r.drop.setAttribute('aria-label', `Remove sentence ${i + 1}`);
    });
  }
  const more = btn('act-add-sentence', 'Then something else', 'Adds another sentence that follows the one above.');
  more.addEventListener('click', () => { addRow(); unstage(); draw(); rows.at(-1).words.focus(); });
  const along = el('input', { id: 'act-along', type: 'checkbox', tip: 'The movement travels your walking path and replaces it.' });
  const alongRow = el('label', { id: 'act-along-row' }, along, ' Along their walking path (uses the first sentence only)');
  const alongNote = el('p', { id: 'act-along-note', className: 'note' });
  const note = el('p', { id: 'act-make-note', className: 'note', textContent: MOTION_NOTE });
  const estimate = el('p', { id: 'act-estimate', className: 'note', hidden: true });
  const tick = el('input', { id: 'act-tick', type: 'checkbox', autocomplete: 'off', tip: 'Tick to agree that this run is billed to you.' });
  const tickRow = el('label', { id: 'act-tick-row', hidden: true }, tick, ' I agree this run is billed to my own account.');
  const make = btn('act-make-go', 'Make it with AI', 'Shows what will happen first; a second press sends once.', { className: 'btn' });
  const stop = btn('act-stop', 'Stop waiting', 'Stops asking; the run carries on and is billed.', { hidden: true });
  const again = btn('act-again', 'Check again', 'Asks about the earlier run; this starts nothing new.', { hidden: true });
  const forget = btn('act-forget-job', 'Forget this movement', 'Stops remembering that run; it is still billed.', { hidden: true });
  const status = el('p', { id: 'act-status', className: 'note', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const maker = el('details', { id: 'act-make' }, el('summary', { textContent: 'Describe a new movement', tip: 'Makes a movement from your words on your account.' }),
    note, rowsBox, el('div', { className: 'bar' }, more), alongRow, alongNote, estimate, tickRow, el('div', { className: 'bar' }, make, stop, again, forget), status);

  const node = el('fieldset', { id: 'act-box', className: 'panel' }, el('legend', { textContent: 'What should this person do?' }),
    el('div', { className: 'act-row' }, sentence, doIt), understood, missingBox, list, picker, maker);
  sentence.setAttribute('aria-label', 'What should this person do, in words');

  // idle -> staged (what will happen is on screen) -> idle again once sent. `busy`: a press is being answered or a run is being watched.
  let staged = false, busy = false, watch = 0, turn = 0, kept = null, wantAt = null;
  const bridge = () => window.SyokOpenWorldBridge;
  const say = (ok, message) => { status.textContent = message; status.dataset.ok = String(ok); };
  const log = (state, words) => logRow(app, { task: 'New movement', status: state, detail: words, route: 'scene-builder' });
  const unstage = () => { staged = false; tick.checked = false; };
  function draw() {
    const w = who && person(who) ? world() : null, walk = w ? walkOf(w, who) : null;
    alongRow.hidden = alongNote.hidden = !walk;
    if (!walk) along.checked = false;
    alongNote.textContent = along.checked ? 'The movement then does the travelling: the drawn path is taken off (Undo brings it back).' : '';
    rows.forEach((r, i) => { r.node.hidden = along.checked && i > 0; r.secs.disabled = along.checked; });
    more.hidden = along.checked || rows.length >= MAX_SENTENCES;
    estimate.hidden = tickRow.hidden = !staged;
    estimate.textContent = staged ? [motionEstimate(), spendNote(null)].filter(Boolean).join(' ') : '';
    make.disabled = busy || !!kept || (staged && !tick.checked);
    make.setAttribute('aria-describedby', 'act-status');
    stop.hidden = !(busy && kept);
    again.hidden = forget.hidden = busy || !kept;
    node.dataset.state = busy ? 'busy' : staged ? 'staged' : kept ? 'waiting' : 'idle';
  }
  along.addEventListener('change', () => { unstage(); draw(); });
  tick.addEventListener('change', draw);

  // "Make it with AI" beside a part of the sentence: the words are filled in and the first press is made. Nothing is sent by it.
  function describe(part) {
    maker.open = true;
    if (kept || busy) { say(false, 'One movement is already being made. Wait for it, or forget it, first.'); return; }
    while (rows.length > 1) { rows.pop().node.remove(); }
    rows[0].words.value = part.words; rows[0].secs.value = NEW_SECONDS; number();
    wantAt = { person: who, at: part.at };
    unstage(); draw();
    press(review).then(() => maker.scrollIntoView({ block: 'nearest' }));
  }

  // What would be sent, from the card as it is now. -> { body, at, name, text, along, seconds } or an Error with a plain line.
  function prepare() {
    const m = person(who), w = world();
    if (!m) throw new Error('Choose a person first.');
    if ((m.acts ?? []).length >= MAX_ACTS) throw new Error(`This person already does ${MAX_ACTS} things. Remove one first.`);
    if (Object.keys(w.moves ?? {}).length >= MAX_MOVES) throw new Error(`This world already keeps ${MAX_MOVES} made movements. Delete one under "Choose a movement" first.`);
    let sentences = rows.map((r) => ({ text: r.words.value, seconds: r.secs.value })), path, track = null;
    let at = r2(wantAt?.person === who ? wantAt.at : time());
    if (along.checked) {
      const route = routeOf(w, who), p = pathFromRoute(route, figureSize(entry));
      if (p.problem) throw new Error(p.problem);
      sentences = pathSentences(sentences[0].text.trim(), p.seconds); path = p.path;
      at = route.start ?? 0;
      track = { first: p.first, heading: p.heading, start: at };
    }
    const typed = sentences.map((s) => String(s.text).trim());
    if (!along.checked) sentences = oneActionEach(sentences);
    const body = motionRequest({ sentences, path });
    const words = along.checked ? body.segments[0].text : typed.join(', then ');
    return { body, at, name: words.slice(0, 60), text: words.slice(0, 300), along: track, seconds: r2(body.segments.reduce((n, s) => n + s.seconds, 0)) };
  }

  async function remember(rec) { kept = rec; try { await app.keepPut(MOTION_JOB_KEY, rec ? JSON.stringify(rec) : ''); } catch { /* not kept: the run is still watched in this page */ } }
  const storedJob = async () => { try { return readMotionJob(await app.keepGet(MOTION_JOB_KEY)); } catch { return null; } };

  // First press: are the words usable, and is the connection saved? Then what will happen. Nothing is sent.
  async function review() {
    const id = who;
    let ready;
    try { ready = prepare(); } catch (e) { say(false, e.message); return; }
    const b = bridge();
    if (typeof b?.api !== 'function') { say(false, 'The Syok connection is not available on this page.'); return; }
    if (typeof b.signedIn === 'function' && !b.signedIn()) { say(false, 'Please sign in to Syok AI to make a new movement.'); return; }
    say(true, 'Checking your connection...');
    try {
      const call = keyCall();
      if (!motionConnected(await b.api(call.path, call.init))) { say(false, MOTION_NOT_CONNECTED); return; }
    } catch (err) { say(false, `Your connection could not be checked, so nothing was sent: ${err.message}`); return; }
    if (who !== id) { say(true, 'You opened another person, so nothing is ready to send. Press Make it with AI again for this person.'); return; }
    staged = true; tick.checked = false;
    const parts = ready.body.segments, steps = parts.length > 1 && !ready.along ? ` in ${parts.length} steps (${parts.map((s) => `${s.text}, ${s.seconds} s`).join('; ')})` : '';
    say(true, `This makes ${ready.seconds} seconds of “${ready.name}”${steps} and gives it to ${person(who)?.name ?? who} from ${ready.at} s. Read below, tick the box, then press again.`);
  }

  // Second press, with the tick: one send.
  async function send() {
    const id = who;
    unstage();   // the tick is used up by this press, whatever happens next
    let ready;
    try { ready = prepare(); } catch (e) { say(false, e.message); return; }
    const other = await storedJob();
    if (other) { kept = other; say(false, 'An earlier movement is not in your world yet. Press Check again, or Forget this movement.'); return; }
    const over = spendBlock(null);
    if (over) { say(false, over); return; }
    let started;
    say(true, 'Sending your words...'); draw();
    try {
      const call = motionSend(ready.body);
      started = motionStarted(await bridge().api(call.path, call.init));
    } catch (err) {
      const r = motionRefusal(err);
      say(false, r.message); log('Failed', `${ready.name}: ${r.message}`);
      return;
    }
    wantAt = null;
    await remember({ job: started.job, person: id, at: ready.at, name: ready.name, text: ready.text, along: ready.along, startedAt: Date.now() });
    log('Started', `${ready.name} (${ready.seconds} s)`);
    await follow(kept);
  }

  // Asks about one run until it ends, then brings its movement in. Starts nothing.
  async function follow(rec) {
    const mineNow = ++watch, here = () => mineNow === watch;
    const ms = Math.min(30000, Math.max(50, Number(node.dataset.pollMs) || POLL_MS)), until = Date.now() + MOTION_POLL_FOR_MS;
    let misses = 0, lost = 0;
    say(true, 'Started. Waiting for the movement. You can press Stop waiting and check again later.'); draw();
    for (;;) {
      await new Promise((go) => setTimeout(go, ms));
      if (!here()) return;
      let answer;
      try { const call = motionPoll(rec.job); answer = motionStatus(await bridge().api(call.path, call.init)); misses = 0; lost = 0; }
      catch (err) {
        if (!here()) return;
        misses += 1;
        lost = err.status === 404 ? lost + 1 : 0;   // one odd answer must not throw a paid run away
        if (lost >= 3) { await remember(null); say(false, 'Your Modal app no longer has that run, so no movement can be brought in.'); log('Failed', `${rec.name}: the run is gone.`); return; }
        if (misses >= MAX_MISSES || Date.now() > until) { say(false, `${err.message} The run may still be going: press Check again later.`); return; }
        continue;
      }
      if (!here()) return;
      if (answer.state === 'done') break;
      if (answer.state === 'failed') { await remember(null); say(false, `The movement could not be made: ${answer.error}`); log('Failed', `${rec.name}: ${answer.error}`); return; }
      say(true, answer.state === 'queued' ? 'Waiting for a graphics card on your account...' : answer.step ?? 'Your account is making the movement...');
      if (Date.now() > until) { say(false, 'This is taking very long, so the page stopped asking. Press Check again later.'); return; }
    }
    await bring(rec, here);
  }

  // Fetches the finished movement, keeps it in the world and gives it to the person, in one Undo step. A failure leaves the run remembered.
  async function bring(rec, here) {
    say(true, 'The movement is made. Bringing it into your world...');
    try {
      const call = motionResult(rec.job), answer = await bridge().api(call.path, call.init);
      if (!here()) return;
      const move = convertResult(answer, { name: rec.name, text: rec.text, along: !!rec.along });
      const w = world(), m = person(rec.person), key = rec.job.slice(0, 8);
      const ops = [];
      if (!w.moves?.[key]) ops.push({ op: 'add_move', key, move });
      if (!m) {   // the paid result is not thrown away: it is kept with this world's own movements
        if (ops.length) app.nlStore().apply(ops, { internal: true });
        await remember(null);
        const kept2 = `The person it was made for is not in this world, so “${rec.name}” is kept under Choose a movement. Press it there.`;
        say(true, kept2); tell(true, kept2); log('Succeeded', kept2);
        return;
      }
      if (rec.along) {   // the movement travels by itself from the start of the path, so the drawn path goes
        if (routeOf(w, m.id)) ops.push(...clearRouteOps(w, m.id));
        ops.push({ op: 'set_cast', id: m.id, position: [rec.along.first[0], m.position[1], rec.along.first[1]], heading: rec.along.heading });
      }
      const act = { do: `my:${key}`, at: rec.at };
      ops.push({ op: 'act_person', id: m.id, acts: [...(m.acts ?? []).filter((a) => a.at !== rec.at), act].sort((a, b) => a.at - b.at) });
      app.nlStore().apply(ops, { internal: true });
      await remember(null);
      const done = `${m.name ?? m.id} now does “${rec.name}” from ${rec.at} s. Undo takes it out.${late(rec.at + (move.frames - 1) / move.fps)}`;
      say(true, done); tell(true, done);
      log('Succeeded', done);
    } catch (err) {
      if (!here()) return;
      say(false, `The movement is made but is not in your world yet: ${plain(err)} Press Check again; that sends nothing new.`);
      log('Failed', `${rec.name}: ${plain(err)}`);
    }
  }

  // One press at a time.
  async function press(work) {
    if (busy) return;
    busy = true; draw();
    const mineTurn = ++turn;
    try { await work(); }
    catch (err) { say(false, `That did not work: ${err.message}`); }
    finally { if (turn === mineTurn) { busy = false; draw(); } }   // after "Stop waiting" the buttons are already free, and may be in use again
  }
  make.addEventListener('click', () => { if (!make.disabled) press(staged && tick.checked ? send : review); });
  stop.addEventListener('click', () => { watch += 1; turn += 1; busy = false; say(true, 'Stopped waiting. The run carries on and is billed; press Check again later.'); draw(); });
  again.addEventListener('click', () => { if (kept) press(() => follow(kept)); });
  forget.addEventListener('click', async () => { watch += 1; await remember(null); say(true, 'Forgotten here. If the run is still going, it finishes and is billed as usual.'); draw(); });

  addRow();
  draw();
  // A run from before a reload is shown again, and nothing is asked until the person presses.
  storedJob().then((j) => {
    if (!j || busy || kept) return;
    kept = j; maker.open = true; say(true, `“${j.name}” from an earlier press is not in your world yet. Press Check again.`); draw();
  });

  return {
    // The card for this person, brought up to date.
    box(member, planned) {
      if (who !== member.id) { who = member.id; understood.textContent = ''; missingBox.replaceChildren(); wantAt = null; along.checked = false; if (!busy) unstage(); if (!kept && !busy) status.textContent = ''; }
      entry = planned;
      const w = world();
      drawList(w, member); drawMine(w); draw();
      return node;
    },
  };
}
