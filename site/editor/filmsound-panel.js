// "Sound for this film" (browser layer, in the Film Editor): voices, ambience and sound effects, and a temp music track, put on the sound layers.
// Voices go through the free routes of ./src/soundgen.mjs only: estimate, tick, press; one line at a time; nothing is ever sent again by itself.
// Ambience and effects are rebuilt on this device from this page's own public-domain recordings (./src/soundreal.mjs), or made from numbers
// (./src/soundmake.mjs) when a recording cannot be read; the temp track is made from numbers. All free, nothing is sent. Each group is one Undo.
import { VOICES, sceneLines, sceneLength, setVoiceOp, voiceById, ambienceFromScene, walkers } from './src/scenesound.mjs';
import { SURFACES, DEFAULT_BPM, MIN_BPM, MAX_BPM, MAX_MAKE_SECONDS, scoreRecipe, wavBytes } from './src/soundmake.mjs';
import { ALL_SOUNDS, GROUPS, GROUND_WORDS, groupOf, lasts, recipeFor } from './src/soundreal.mjs';
import { placeSounds } from './src/soundfilm.mjs';
import { planSound, confirmPlan, runSound, soundGate, UNVERIFIED, MAX_RUN_LINES, MAX_RUN_CHARS, MELO_NEURONS_PER_MINUTE, FREE_NEURONS_PER_DAY } from './src/soundgen.mjs';
import { filmLength } from './src/timeline.mjs';
import { decodeSeconds } from './audio-length.js';
import { keepClip } from './clip-keeper.js';
import { getClip } from './clipstore.js';
import { renderRecipe, renderSound, soundManifest } from './soundmake-render.js';

const el = (tag, { tip, ...props } = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); if (tip) n.dataset.tip = tip; n.append(...kids); return n; };
const btn = (id, text, tip, onclick, extra = {}) => el('button', { type: 'button', id, tip, textContent: text, onclick, ...extra });
const r2 = (x) => Math.round(x * 100) / 100;
const MADE_KEY = 'film-editor:made-sounds';
// A problem with one line only: the next line may still be tried. Every other stop (payment, limit, Polly, settings, Stop) ends the whole batch.
const ONE_LINE = new Set(['failed', 'bad_audio']);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function mountFilmSound({ host, frame, adapter, film, apply, refresh }) {
  let app = null, busy = false, pending = null, ctl = null;
  let offset = 0, seed = 1;
  const failed = new Map();          // line id -> why it was not made
  const unsaved = new Map();         // line signature -> audio already received that this browser could not save (never sent again)
  const skipped = new Set(), surfaces = new Map();
  const world = () => app.nlStore().getWorld();

  const status = el('p', { id: 'sf-status', className: 'fe-status', role: 'status' }); status.setAttribute('aria-live', 'polite');
  const tell = (text, ok = true) => { status.textContent = text; status.dataset.ok = String(ok); };
  const voices = el('div', { id: 'sf-voices', className: 'sf-group' }), effects = el('div', { id: 'sf-effects', className: 'sf-group' }), music = el('div', { id: 'sf-music', className: 'sf-group' });
  const whole = (id, label, value, set, extra, tip) => {
    const input = el('input', { tip, type: 'number', id, value: String(value), ...extra });
    input.addEventListener('change', () => { set(Number(input.value)); draw(); });
    return el('label', { className: 'sf-field' }, el('span', { textContent: label }), input);
  };
  const top = el('div', { className: 'fe-row' },
    whole('sf-offset', 'The scene starts in the film at (seconds)', 0, (v) => { offset = Number.isFinite(v) && v > 0 ? v : 0; pending = null; }, { min: '0', step: '0.1' }, 'Set where in the film this scene begins.'),
    whole('sf-seed', 'Variation number (same number, same sound)', 1, (v) => { seed = Number.isInteger(v) && v >= 0 ? v : 1; }, { min: '0', step: '1' }, 'Change this number to get slightly different sounds.'));
  const box = el('details', { id: 'sf-panel', className: 'fe-box sf-panel' }, el('summary', { tip: 'Opens voices, background sounds and music for the film.', textContent: 'Sound for this film: voices, ambience and music' }),
    el('p', { className: 'fe-hint', textContent: 'Made from the scene open in the Scene Builder. Each group goes on its own sound layer at the right times, and one Undo takes a group back out. Every sound you make is also kept in your Library.' }),
    top, el('div', { className: 'sf-grid' }, voices, effects, music), status, credits());
  host.append(box);

  // ---- where the recordings come from ----
  function credits() {
    const list = el('ul', { id: 'sf-credits-list', className: 'sf-list' });
    const more = el('details', { id: 'sf-credits' }, el('summary', { tip: 'Lists who made the recordings behind these sounds.', textContent: 'Where the sounds come from' }),
      el('p', { className: 'fe-hint', textContent: 'Most sounds are rebuilt from public-domain recordings.' }), list);
    const words = (c) => (typeof c === 'string' ? c : Object.values(c ?? {}).join(', '));
    more.addEventListener('toggle', async () => {
      if (!more.open || list.dataset.done) return;
      try {
        const { sounds } = await soundManifest();
        list.replaceChildren(...Object.entries(sounds).map(([name, s]) => el('li', { textContent: `${name.replace(/-/g, ' ')}: ${(s.from ?? []).map(words).join('; ')}` })));
        list.dataset.done = 'true';
      } catch { list.replaceChildren(el('li', { textContent: 'The list could not be loaded. Close this and open it again.' })); }
    });
    return more;
  }

  // ---- what has been made already (so nothing is made or sent twice) ----
  let made = {};
  const remember = (key, id) => { made[key] = id; const keys = Object.keys(made); for (const k of keys.slice(0, Math.max(0, keys.length - 300))) delete made[k]; try { Promise.resolve(adapter.put(MADE_KEY, JSON.stringify(made))).catch(() => {}); } catch { /* it is only forgotten */ } };
  const kept = async (key) => { try { return made[key] ? await getClip(made[key]) : null; } catch { return null; } };
  const loadMade = async () => { try { const v = JSON.parse((await adapter.get(MADE_KEY)) || '{}'); if (v && typeof v === 'object') made = v; } catch { made = {}; } };
  const sig = (line) => `voice|${line.voice.id}|${line.text}`;

  // Puts sounds on a layer as one film change.
  async function put(layer, list, message) {
    await refresh();
    let placed = null;
    const ok = apply(() => { const r = placeSounds(film(), layer, list); placed = r.placed; return r; }, message);
    return ok ? placed : null;
  }
  const placedKeys = () => new Set(film().items.map((i) => i.made).filter(Boolean));
  // how long the film is after the scene's start: what the beds and the music have to cover
  const restOfFilm = () => { const f = film(), picture = f.items.filter((i) => i.kind !== 'audio').reduce((n, i) => Math.max(n, i.start + i.length), 0) / f.fps; return r2(Math.min(MAX_MAKE_SECONDS, picture > offset ? picture - offset : sceneLength(world()))); };
  const work = async (fn) => {
    if (busy) return;
    busy = true; draw();
    try { await fn(); } catch (e) { tell(e.message || 'Something went wrong.', false); }
    finally { busy = false; ctl = null; draw(); }
  };

  // ---- voices ----
  const lineSound = (line, id, seconds) => ({ made: `voice:${line.id}`, asset: id, name: `${line.who}: ${line.text}`.slice(0, 120), seconds, at: offset + line.t });
  // Builds the estimate for these lines. Lines already kept are not in it: they are reused.
  async function prepare(only = null) {
    const lines = sceneLines(world()).filter((l) => l.t < sceneLength(world()) && (!only || l.id === only));
    const reuse = [], send = [], refused = [];
    let chars = 0;
    for (const line of lines) {
      const have = await kept(sig(line));
      if (have?.duration) { reuse.push({ line, id: have.id, seconds: have.duration }); continue; }
      if (unsaved.has(sig(line))) { send.push({ line, plan: null }); continue; }
      const plan = planSound([{ id: line.id, type: 'dialogue', text: line.text }], { route: line.voice.route, lang: line.voice.lang });
      if (!plan.ok) { refused.push({ line, reason: [...plan.refused.map((r) => r.reason), ...plan.problems.filter((p) => p.level === 'block').map((p) => p.message)][0] }); continue; }
      if (send.filter((s) => s.plan).length >= MAX_RUN_LINES || chars + line.text.length > MAX_RUN_CHARS) { refused.push({ line, reason: `More than ${MAX_RUN_LINES} lines or ${MAX_RUN_CHARS} characters at once: press Make voices again afterwards.` }); continue; }
      chars += line.text.length; send.push({ line, plan });
    }
    return { only, reuse, send, refused, key: JSON.stringify([offset, lines.map((l) => [l.id, l.t, sig(l)])]) };
  }
  function estimateText(p) {
    const sending = p.send.filter((s) => s.plan), chars = sending.reduce((n, s) => n + s.line.text.length, 0), seconds = r2(sending.reduce((n, s) => n + s.plan.estimate.estimatedSeconds, 0));
    const melo = r2(sending.filter((s) => s.line.voice.route === 'melo').reduce((n, s) => n + s.plan.estimate.estimatedSeconds, 0));
    const routes = [...new Set(sending.map((s) => s.plan.estimate.routeLabel))].join('; ');
    return [
      sending.length ? `${plural(sending.length, 'line')} to send, ${chars} characters, about ${seconds} s of speech (an estimate; the real length is measured from the audio). Route: ${routes}.` : 'Nothing needs to be sent.',
      p.reuse.length ? `${plural(p.reuse.length, 'line')} made before and reused from your Library, not sent again.` : '',
      `Money charged by this page: 0. ${melo ? `About ${r2((melo / 60) * MELO_NEURONS_PER_MINUTE)} of the ${FREE_NEURONS_PER_DAY} free Cloudflare neurons a day (not measured). ` : ''}`,
      'Each finished line is kept in your Library and put on the Voice layer. It stops at once if any step asks for a card payment.',
    ].filter(Boolean).join(' ');
  }
  const ask = (only) => work(async () => {
    pending = null;
    const bridge = window.SyokOpenWorldBridge;
    if (bridge?.ready) { try { await bridge.ready(); } catch { /* the check below decides */ } }
    const p = await prepare(only);
    if (!p.send.some((s) => s.plan)) {
      // nothing to send: place what is already here
      const list = p.reuse.map((r) => lineSound(r.line, r.id, r.seconds));
      for (const { line } of p.send) { const s = await keepLine(line, unsaved.get(sig(line))); list.push(lineSound(line, s.id, s.seconds)); }
      if (list.length) await put('voice', list, `Put ${plural(list.length, 'line')} on the Voice layer. Nothing was sent.`);
      tell(list.length ? `Put ${plural(list.length, 'line')} on the Voice layer. Nothing was sent: they were made before.` : (p.refused[0]?.reason ?? 'There is no spoken line to make.'), !!list.length);
      return;
    }
    const gate = bridge ? soundGate(bridge) : { ok: false, reason: 'The Syok connection is not available on this page.' };
    if (!gate.ok) { tell(gate.reason, false); return; }
    pending = p;
    tell('Estimate ready. Nothing has been sent. Tick the box, then press Confirm.');
  });
  async function keepLine(line, result) {
    const clip = (await keepClip(adapter, { blob: result.blob, name: `Voice ${line.who} ${line.id}.${/wav/.test(result.blob.type) ? 'wav' : 'mp3'}`, title: `${line.who}: ${line.text}`.slice(0, 100), note: `Spoken line. ${line.voice.label}.` })).clip;
    unsaved.delete(sig(line)); remember(sig(line), clip.id);
    return { id: clip.id, seconds: result.seconds ?? clip.duration };
  }
  const confirm = () => work(async () => {
    const p = pending; if (!p) return;
    pending = null;
    const now = await prepare(p.only);
    if (now.key !== p.key) { tell('The lines changed after the estimate, so nothing was sent. Press Make voices again.', false); return; }
    ctl = new AbortController();
    const list = p.reuse.map((r) => lineSound(r.line, r.id, r.seconds));
    let madeNow = 0, stopped = '', done = 0;
    for (const { line, plan } of p.send) {
      if (stopped) { failed.set(line.id, 'Not sent: the batch stopped before this line.'); continue; }
      let result = unsaved.get(sig(line));
      if (!result) {
        const r = await runSound(plan, confirmPlan(plan), { bridge: window.SyokOpenWorldBridge, decode: decodeSeconds, signal: ctl.signal });
        if (!r.ok) { failed.set(line.id, r.stopped?.message ?? 'It was not made.'); if (!ONE_LINE.has(r.stopped?.code)) stopped = r.stopped?.message ?? 'Stopped.'; continue; }
        result = r.results[0]; madeNow += 1;
      }
      try {
        const s = await keepLine(line, result);
        if (!s.seconds) throw new Error('The length of the sound could not be measured.');
        list.push(lineSound(line, s.id, s.seconds)); failed.delete(line.id);
      } catch (e) { unsaved.set(sig(line), result); failed.set(line.id, `Made but not saved: ${e.message} Retry saves it without sending it again.`); }
      done += 1; tell(`Made line ${done} of ${p.send.length}.`);
    }
    for (const { line, reason } of p.refused) failed.set(line.id, reason);
    if (list.length) await put('voice', list, `Put ${plural(list.length, 'spoken line')} on the Voice layer. Undo takes them out.`);
    const bad = p.send.length + p.refused.length - (list.length - p.reuse.length);
    tell([`${plural(list.length, 'line')} on the Voice layer (${madeNow} newly made).`, bad ? `${plural(bad, 'line')} not made: see the list, and retry one by one.` : '', stopped].filter(Boolean).join(' '), !bad);
    if (madeNow) frame.log({ task: 'Voices made', status: bad ? 'Failed' : 'Succeeded', detail: `${madeNow} made, ${bad} not made` });
  });
  function drawVoices() {
    const lines = sceneLines(world()), people = [...new Map(lines.map((l) => [l.cast, l])).values()];
    const rows = people.map((p) => {
      const pick = el('select', { tip: 'Choose the voice for this person.', id: `sf-voice-${p.cast}`, disabled: busy }, ...VOICES.map((v) => el('option', { value: v.id, textContent: v.label })));
      pick.value = p.voice.id;
      pick.addEventListener('change', () => { pending = null; failed.clear(); const r = app.setSound(setVoiceOp(world(), p.cast, pick.value)); tell(r.ok ? `${p.who} now speaks with the ${voiceById(pick.value).label}. Undo in the Scene Builder takes it back.` : r.message, r.ok); draw(); });
      return el('label', { className: 'sf-field' }, el('span', { textContent: `Voice of ${p.who}` }), pick);
    });
    const on = placedKeys();
    const list = el('ul', { id: 'sf-lines', className: 'sf-list' }, ...lines.map((l) => {
      const why = failed.get(l.id), li = el('li', { id: `sf-line-${l.id}` }, el('span', { textContent: `${r2(l.t)} s, ${l.who}: "${l.text}"` }));
      li.dataset.state = why ? 'failed' : on.has(`voice:${l.id}`) ? 'placed' : 'none';
      if (l.t >= sceneLength(world())) li.append(el('span', { className: 'sf-bad', textContent: ` It starts after the scene ends (${sceneLength(world())} s), so it is not made.` }));
      if (why) li.append(el('span', { className: 'sf-bad', textContent: ` ${why}` }), ' ', btn(`sf-retry-${l.id}`, 'Retry this line', 'Tries to make this one voice line again.', () => ask(l.id), { disabled: busy }));
      else if (on.has(`voice:${l.id}`)) li.append(el('span', { className: 'fe-hint', textContent: ' on the Voice layer' }));
      return li;
    }));
    const tick = el('input', { tip: 'Tick to agree before anything is sent.', type: 'checkbox', id: 'sf-voices-tick' });
    const go = btn('sf-voices-confirm', 'Confirm and make voices', 'Sends the lines and makes the voices.', () => { if (tick.checked) confirm(); }, { className: 'fe-primary', disabled: true });
    tick.addEventListener('change', () => { go.disabled = !tick.checked || busy; });
    const estimate = pending ? el('div', { id: 'sf-voices-estimate', className: 'sf-estimate' }, el('p', { textContent: estimateText(pending) }),
      ...pending.refused.map((r) => el('p', { className: 'sf-bad', textContent: `Not sent, ${r.line.who} at ${r.line.t} s: ${r.reason}` })),
      el('p', { className: 'fe-hint', textContent: `Not verified by anyone yet: ${UNVERIFIED.join(' ')}` }),
      el('label', { className: 'sf-check' }, tick, ' I have read the estimate'),
      el('div', { className: 'fe-row' }, go, btn('sf-voices-cancel', 'Cancel', 'Closes this without sending anything.', () => { pending = null; tell('Cancelled. Nothing was sent.'); draw(); }))) : '';
    const sending = lines.length ? btn('sf-voices-make', 'Make voices', 'Shows what will be sent for the spoken lines.', () => ask(null), { disabled: busy || !!pending }) : '';
    const stop = busy && ctl ? btn('sf-voices-stop', 'Stop', 'Stops making the remaining voice lines.', () => ctl?.abort()) : '';
    voices.replaceChildren(el('h2', { textContent: 'Voices' }),
      el('p', { className: 'fe-hint', textContent: lines.length ? 'Free routes of your own Syok account only. There is one free voice per language, so two people in the same language sound alike. You see an estimate before anything is sent.' : 'No spoken lines yet. Write them in the Scene Builder (Shoot, People or Sound).' }),
      ...rows, list, el('div', { className: 'fe-row' }, sending, stop), estimate);
  }

  // ---- ambience and sound effects ----
  async function saveMade(key, samples, name, note) {
    const clip = (await keepClip(adapter, { blob: new Blob([wavBytes(samples)], { type: 'audio/wav' }), name: `${name}.wav`, title: name, note })).clip;
    if (key) remember(key, clip.id);
    return { id: clip.id, seconds: clip.duration };
  }
  // One sound, from its recording. A sound the computer had to make instead says so, and is not remembered, so the recording is tried again.
  async function makeSound(kind, opts, name) {
    const key = `fx2|${kind}|${opts.place ?? ''}|${opts.seconds ?? ''}|${opts.seed}|${opts.surface ?? ''}|${opts.times?.join(',') ?? ''}`;
    const have = await kept(key);
    if (have?.duration) return { id: have.id, seconds: have.duration, name: `${name} ${r2(have.duration)} s`, computer: false };
    const { samples, computer } = await renderSound(kind, opts, recipeFor(kind, opts));
    const title = `${name} ${r2(samples.length / 48000)} s${computer ? ' (made by the computer)' : ''}`;
    const s = await saveMade(computer ? null : key, samples, title, computer ? `Made by the computer on this device, variation ${opts.seed}: the recording could not be read.` : `Rebuilt from a public-domain recording, variation ${opts.seed}.`);
    return { ...s, name: title, computer };
  }
  const computerNote = (n) => (n ? ` ${plural(n, 'sound')} made by the computer, because the recording could not be loaded.` : '');
  function proposals() {
    const rest = restOfFilm();
    const beds = ambienceFromScene(world()).map((a) => {
      const start = Math.min(a.start, rest - 0.5), end = a.end === null ? rest : Math.min(a.end, rest);
      return { key: a.key, sound: a.sound, place: a.place, at: start, seconds: r2(end - Math.max(0, start)), volume: a.volume, label: `${ALL_SOUNDS[a.sound]}, ${r2(Math.max(0, start))} to ${r2(end)} s`, why: a.why };
    }).filter((a) => a.seconds > 0.2);
    let walk = walkers(world());
    if (walk.length > 4) walk = [{ id: 'all', who: 'everyone', walk: Math.max(...walk.map((w) => w.walk)), times: walk.flatMap((w) => w.times).sort((a, b) => a - b) }];
    const steps = walk.map((w) => ({ key: `steps-${w.id}`, sound: 'footsteps', at: 0, seconds: r2(Math.min(MAX_MAKE_SECONDS, w.times.at(-1) + 0.4)), times: w.times, surface: surfaces.get(w.id) ?? 'pavement', walker: w.id, volume: 0.9, label: `Footsteps of ${w.who}, ${w.times.length} steps`, why: `their walk takes ${w.walk} s` }));
    return [...beds, ...steps];
  }
  const makeEffects = () => work(async () => {
    const chosen = proposals().filter((p) => !skipped.has(p.key)), list = [];
    let computer = 0;
    for (const p of chosen) {
      tell(`Making ${p.label}...`);
      const opts = { seconds: p.seconds, seed, ...(p.place ? { place: p.place } : {}), ...(p.times ? { times: p.times, surface: p.surface } : {}) };
      const s = await makeSound(p.sound, opts, p.times ? `${p.label.split(',')[0]} on ${GROUND_WORDS[p.surface]}` : ALL_SOUNDS[p.sound]);
      const fade = p.times || !lasts(p.sound) ? 0 : Math.min(0.5, p.seconds / 4);
      computer += s.computer ? 1 : 0;
      list.push({ made: `fx:${p.key}`, asset: s.id, name: s.name, seconds: s.seconds, at: offset + Math.max(0, p.at), volume: p.volume, fadeIn: fade, fadeOut: fade });
    }
    if (list.length && await put('effects', list, `Put ${plural(list.length, 'sound')} on the Sound effects layer. Undo takes them out.`)) tell(`Put ${plural(list.length, 'sound')} on the Sound effects layer. Made on this device; nothing was sent.${computerNote(computer)}`);
    else if (!list.length) tell('Nothing is ticked.', false);
  });
  // the whole sound list, grouped. A value is "kind" or "kind:setting" (the ground of footsteps, or which rain, wind or fire).
  const SETTINGS = { rain: [['window', 'Rain on a window'], ['umbrella', 'Rain on an umbrella']], wind: [['trees', 'Wind in trees'], ['gale', 'Strong gale']], fire: [['large', 'Big fire']] };
  const choicesOf = (kind) => (kind === 'footsteps'
    ? SURFACES.map((s) => [s === 'pavement' ? kind : `${kind}:${s}`, `Footsteps on ${GROUND_WORDS[s]}`])
    : [[kind, ALL_SOUNDS[kind]], ...(SETTINGS[kind] ?? []).map(([v, words]) => [`${kind}:${v}`, words])]);
  const oneKind = el('select', { tip: 'Choose which single sound to add.', id: 'sf-one-kind' }, ...GROUPS.map((g) => el('optgroup', { label: g },
    ...Object.keys(ALL_SOUNDS).filter((k) => groupOf(k) === g).flatMap(choicesOf).map(([value, textContent]) => el('option', { value, textContent })))));
  oneKind.value = 'door';
  const oneAt = el('input', { tip: 'Set when the sound plays, in seconds.', type: 'number', id: 'sf-one-at', value: '0', min: '0', step: '0.1' });
  const addOne = () => work(async () => {
    const [sound, setting] = oneKind.value.split(':'), at = Math.max(0, Number(oneAt.value) || 0), label = oneKind.selectedOptions[0].textContent;
    const opts = { seed, ...(lasts(sound) ? { seconds: 5 } : {}), ...(sound === 'footsteps' ? { surface: setting ?? 'pavement' } : setting ? { place: setting } : {}) };
    tell(`Making ${label}...`);
    const s = await makeSound(sound, opts, label);
    if (await put('effects', [{ made: `fx:one-${oneKind.value.replace(':', '-')}-${at}`, asset: s.id, name: s.name, seconds: s.seconds, at }], `Put ${s.name} at ${at} s. Undo takes it out.`)) tell(`Put ${label} at ${at} s on the Sound effects layer. Made on this device; nothing was sent.${computerNote(s.computer ? 1 : 0)}`);
  });
  function drawEffects() {
    const list = proposals();
    const rows = list.map((p) => {
      const tick = el('input', { tip: `Includes this sound: ${p.label}.`, type: 'checkbox', id: `sf-fx-${p.key}`, checked: !skipped.has(p.key), disabled: busy });
      tick.addEventListener('change', () => { if (tick.checked) skipped.delete(p.key); else skipped.add(p.key); draw(); });
      const li = el('li', {}, el('label', { className: 'sf-check' }, tick, ` ${p.label}`), el('span', { className: 'fe-hint', textContent: ` because ${p.why}` }));
      if (p.walker) {
        const ground = el('select', { tip: 'Choose what the footsteps sound like.', id: `sf-ground-${p.walker}`, disabled: busy, ariaLabel: `Ground under ${p.label.split(',')[0].replace('Footsteps of ', '')}` }, ...SURFACES.map((s) => el('option', { value: s, textContent: GROUND_WORDS[s] })));
        ground.value = p.surface; ground.addEventListener('change', () => { surfaces.set(p.walker, ground.value); draw(); });
        li.append(el('label', { className: 'sf-field' }, el('span', { textContent: 'Ground' }), ground));
      }
      return li;
    });
    effects.replaceChildren(el('h2', { textContent: 'Ambience and sound effects' }),
      el('p', { id: 'sf-effects-estimate', className: 'sf-free', textContent: 'Free, made on this device. Nothing is sent.' }),
      el('p', { className: 'fe-hint', textContent: 'Most sounds are rebuilt from public-domain recordings that come with this page.' }),
      el('ul', { id: 'sf-fx-list', className: 'sf-list' }, ...rows),
      el('div', { className: 'fe-row' }, btn('sf-fx-make', 'Ambience from the scene', 'Puts the ticked background sounds onto the film.', makeEffects, { className: 'fe-primary', disabled: busy || !list.some((p) => !skipped.has(p.key)) })),
      el('div', { className: 'fe-row' }, el('label', { className: 'sf-field' }, el('span', { textContent: 'One sound' }), oneKind), el('label', { className: 'sf-field' }, el('span', { textContent: 'At (seconds)' }), oneAt), btn('sf-one-add', 'Add it', 'Puts the chosen sound onto the film.', addOne, { disabled: busy })));
  }

  // ---- music ----
  let bpm = DEFAULT_BPM, mode = 'major';
  const musicSeconds = () => { const f = film(), end = filmLength({ ...f, items: f.items.filter((i) => !String(i.made ?? '').startsWith('music:')) }) / f.fps; return r2(Math.min(MAX_MAKE_SECONDS, end || sceneLength(world()))); };
  const makeMusic = () => work(async () => {
    const seconds = musicSeconds();
    tell('Making the temp track...');
    const recipe = scoreRecipe({ seconds, bpm, mode, seed }), name = `Temp track ${mode} ${bpm}`;
    const key = `music|${seconds}|${bpm}|${mode}|${seed}`, have = await kept(key);
    const s = have?.duration ? { id: have.id, seconds: have.duration } : await saveMade(key, await renderRecipe(recipe), name, `Temp track made on this device, variation ${seed}. A placeholder, not finished music.`);
    const fade = Math.min(1.5, seconds / 4);
    if (await put('music', [{ made: 'music:temp', asset: s.id, name, seconds: s.seconds, at: 0, volume: 0.45, fadeIn: fade, fadeOut: fade }], 'Put a temp track on the Music layer. Undo takes it out.')) tell(`Put a ${seconds} s temp track on the Music layer. Made on this device; nothing was sent.`);
  });
  function drawMusic() {
    const speed = el('input', { tip: 'Set how fast the music beats.', type: 'number', id: 'sf-bpm', value: String(bpm), min: String(MIN_BPM), max: String(MAX_BPM), step: '1', disabled: busy });
    speed.addEventListener('change', () => { bpm = Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(Number(speed.value)) || DEFAULT_BPM)); draw(); });
    const mood = el('select', { tip: 'Choose cheerful or serious music.', id: 'sf-mode', disabled: busy }, el('option', { value: 'major', textContent: 'Bright (major)' }), el('option', { value: 'minor', textContent: 'Serious (minor)' }));
    mood.value = mode; mood.addEventListener('change', () => { mode = mood.value; });
    music.replaceChildren(el('h2', { textContent: 'Music' }),
      el('p', { id: 'sf-music-estimate', className: 'sf-free', textContent: `Free, made on this device: a temp track of ${musicSeconds()} s, as long as the film.` }),
      el('p', { className: 'fe-hint', textContent: 'A temp track is a simple placeholder of soft chords and a pulse, not finished music.' }),
      el('div', { className: 'fe-row' }, el('label', { className: 'sf-field' }, el('span', { textContent: 'Tempo (beats a minute)' }), speed), el('label', { className: 'sf-field' }, el('span', { textContent: 'Mood' }), mood)),
      el('div', { className: 'fe-row' }, btn('sf-music-make', 'Make temp track', 'Makes simple placeholder music as long as the film.', makeMusic, { className: 'fe-primary', disabled: busy })));
  }

  function draw() {
    if (!app || !box.open) return;
    const focus = box.contains(document.activeElement) ? document.activeElement.id : '';
    drawVoices(); drawEffects(); drawMusic();
    box.dataset.busy = String(busy); box.dataset.pending = String(!!pending);
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
  }
  box.addEventListener('toggle', draw);
  const open = () => { box.open = true; draw(); box.scrollIntoView({ block: 'start', behavior: 'smooth' }); box.querySelector('summary').focus({ preventScroll: true }); };
  Promise.all([frame.whenApp(), loadMade()]).then(([a]) => {
    app = a; box.dataset.ready = 'true';
    app.subscribe(() => { if (!busy) { pending = null; draw(); } });
    draw();
  });
  return { open, draw: () => { if (!busy) draw(); } };
}
