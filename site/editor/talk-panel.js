// Talk to build: a hands-free conversation on top of the words box. The rules are in ./src/talk.mjs; this file does the listening and speaking.
// A heard sentence goes the same way a typed one does (clarifier.go), so it gets the same checks and the same single Undo step.
// The answer is read out by the browser's own speech synthesis; without it the answer is shown as text only. This file sends nothing anywhere.
import { initialState, step, matchChoice } from './src/talk.mjs';
import { createVoice } from './src/voice.mjs';
import { toolById } from './src/toolbook.mjs';
import { aiInput } from './ai-changes.js';

const RESTART_MS = 250;   // a short gap, so the browser has closed the last recognition before the next one opens

export function mountTalk({ app, nlCtl, clarifier, input, mic }) {
  const $ = (id) => document.getElementById(id);
  const button = $('nl-talk'), line = $('talk-status'), note = $('talk-note'), bar = $('nl-clarify');
  const voice = createVoice({ root: window });
  if (!button || !voice.supported) return;
  button.hidden = false;
  const synth = window.speechSynthesis, Utterance = window.SpeechSynthesisUtterance;

  let state = initialState(), words = nlCtl.state(), waiter = null;
  let hearing = null, restart = null;           // the open recognition and the timer before the next one
  let utterance = null, fallback = null;        // the answer being spoken
  let run = 0;                                  // goes up at every start and end, so a late answer from an earlier talk is dropped
  let going = false, left = false;              // a tool on another page is being opened: say so first, then stop

  const busy = () => words.phase === 'working';
  const send = (event) => {
    const r = step(state, event);
    state = r.state;
    for (const e of r.effects) effects[e.do](e);
  };

  const closeMic = () => { clearTimeout(restart); hearing?.abort(); hearing = null; };
  const hush = () => {
    clearTimeout(fallback); fallback = null;
    if (!utterance) return;
    utterance = null;
    synth.cancel();
  };

  // Puts the sentence on the same road as typing. When a question is on screen, saying one of its choices presses that button.
  async function build(sentence) {
    const asked = () => !bar.hidden;
    let pressed = null;
    if (asked()) {
      const buttons = [...bar.querySelectorAll('button')].filter((b) => !b.hidden);
      const at = matchChoice(sentence, buttons.map((b) => (b.id === 'nl-clarify-skip' ? 'skip' : b.textContent)));
      if (at >= 0) pressed = buttons[at];
    }
    let result = null;
    words = { phase: 'idle', message: '' };
    aiInput.talk = true;   // what the words box changes now is written down under Talk
    try {
      if (pressed) {
        pressed.click();
        if (words.phase === 'working') await new Promise((resolve) => { waiter = resolve; });
      } else {
        input.value = sentence;
        result = await clarifier.go(sentence);
      }
    } finally { aiInput.talk = false; }
    if (result?.ignored) return { kind: 'busy' };
    if (words.opened) return { kind: 'opened', message: words.message };
    if (words.phase === 'done') return { kind: 'done', applied: words.applied, message: [words.change, words.note].filter(Boolean).join(' ') };   // the Kept note is spoken too
    if (words.phase === 'error') return { kind: 'failed', message: words.message };
    if (asked()) return { kind: 'asked', question: $('nl-clarify-question').textContent };
    return { kind: 'left', message: words.message };
  }

  const effects = {
    status({ text, error }) { line.textContent = text; line.dataset.state = error ? 'error' : 'ok'; },
    listen() {
      closeMic();
      const mine = new AbortController(); hearing = mine;
      restart = setTimeout(async () => {
        const r = await voice.listen({ signal: mine.signal });
        if (hearing !== mine) return;
        hearing = null;
        if (r.ok) send({ type: 'heard', text: r.text });
        else if (r.code === 'nothing' || r.code === 'no-speech') send({ type: 'nothing' });
        else send({ type: 'mic_error', message: r.error });
      }, RESTART_MS);
    },
    abort_listen: closeMic,
    async build({ text }) {
      const mine = run;
      let result;
      try { result = await build(text); } catch { result = { kind: 'failed', message: 'Something went wrong. Please try again.' }; }
      if (mine === run) send({ type: 'built', result });
    },
    cancel() { aiInput.stop(); },
    undo() { send({ type: 'built', result: { kind: 'undone', ok: app.undo() } }); },
    speak({ text }) {
      hush();
      const mine = run;
      const over = () => { if (mine !== run) return; if (left) stop(); else send({ type: 'spoken', busy: busy() }); };
      if (!synth || typeof Utterance !== 'function') { queueMicrotask(over); return; }
      const u = new Utterance(text);
      u.lang = 'en-US';
      // listening starts only after the voice has finished; if the browser never says so, stop the voice and carry on
      const finished = () => { if (utterance !== u) return; clearTimeout(fallback); utterance = null; over(); };
      u.onend = finished; u.onerror = finished;
      utterance = u;
      fallback = setTimeout(() => { if (utterance !== u) return; hush(); over(); }, 2500 + text.split(/\s+/).length * 500);
      try { synth.cancel(); synth.speak(u); } catch { finished(); }
    },
    end() {
      run += 1; closeMic(); hush(); waiter = null;
      button.setAttribute('aria-pressed', 'false');
      note.hidden = true;
    },
  };

  const stop = (cancel) => send({ type: 'stop', cancel: cancel === true });
  button.addEventListener('click', () => {
    if (state.phase !== 'off') return stop(true);
    run += 1; going = false; left = false;
    button.setAttribute('aria-pressed', 'true');
    note.hidden = false;
    send({ type: 'start', busy: busy() });
  });
  // Escape stops the talk first, and does nothing else on that press
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.phase !== 'off') { e.preventDefault(); stop(true); } }, true);
  mic.addEventListener('click', () => stop(), true);                  // the Mic button takes the microphone over
  document.addEventListener('syok:route', (e) => {
    if (e.detail?.route === 'scene-builder') return;
    if (going) { going = false; left = true; } else stop();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') stop(); });
  nlCtl.subscribe((st) => {
    words = st;
    going = !!st.opened && state.phase !== 'off' && toolById(st.opened)?.where.route !== 'scene-builder';
    if (st.phase === 'working') { if (state.phase === 'listening') send({ type: 'busy' }); }
    else {
      if (waiter) { const done = waiter; waiter = null; done(); }
      else if (state.phase === 'waiting') send({ type: 'idle' });
      if (state.phase === 'off') { line.textContent = ''; }   // a later typed change has its own message
    }
  });
}
