// "Talk to build": the pure part of the hands-free conversation on top of the words box. No DOM, no network, no timers, no speech.
// The page (site/editor/talk-panel.js) sends events in and carries out the effects that come back.
//   step(state, event) -> { state, effects }
// Phases: off, listening, waiting (the page is busy, so it does not listen), building, speaking.
// Events: start {busy}, busy, idle, heard {text}, nothing, mic_error {message}, built {result}, spoken {busy}, stop {cancel}.
// Effects: listen, abort_listen, build {text}, undo, speak {text}, status {text, error}, cancel (stop the build in progress), end.

export const MAX_ANSWER_WORDS = 15;
export const MAX_SILENT_TURNS = 3;

const CONTROL = new Map([['stop', 'stop'], ['stop listening', 'stop'], ['undo', 'undo'], ['undo that', 'undo'], ['repeat', 'repeat']]);
const plain = (text) => (typeof text === 'string' ? text.trim().toLowerCase().replace(/\.$/, '').trim() : '');

// 'stop', 'undo', 'repeat' or null. Only a whole sentence counts, so "add a bus stop" is built as usual.
export function controlWord(text) { return CONTROL.get(plain(text)) ?? null; }

// Which of the choices on screen the whole sentence names (its index), or -1. "Along, hunter" can be picked by saying "Along".
export function matchChoice(text, labels) {
  const said = plain(text);
  if (!said) return -1;
  const full = labels.findIndex((l) => plain(l) === said);
  return full >= 0 ? full : labels.findIndex((l) => plain(String(l).split(',')[0]) === said);
}

const count = (s) => s.split(/\s+/).filter(Boolean).length;
// The message as it is when short; else its first sentence when that is short; else the fallback.
export function shortAnswer(message, fallback) {
  const text = typeof message === 'string' ? message.trim().replace(/\s+/g, ' ') : '';
  if (!text) return fallback;
  if (count(text) <= MAX_ANSWER_WORDS) return text;
  const first = /^.*?[.?!](?=\s|$)/.exec(text)?.[0];
  return first && count(first) <= MAX_ANSWER_WORDS ? first : fallback;
}

// What the brief's Keep list left out is always said whole, however long it is.
const kept = (message) => typeof message === 'string' && /(?:^| )Kept .+ your brief says to keep/.test(message);
// result: { kind: 'done', applied } | { kind: 'asked', question } | { kind: 'failed' | 'left' | 'opened', message } | { kind: 'undone', ok } | { kind: 'busy' }
export function answerText(result) {
  switch (result?.kind) {
    case 'opened': return result.message;   // "Opened <tool>: <what it does>", said whole
    case 'done': return result.message || `Done: ${result.applied} ${result.applied === 1 ? 'change' : 'changes'}.`;   // the message is what really changed
    case 'asked': return shortAnswer(result.question, 'I have one question. Please read it on screen.');
    case 'failed': return kept(result.message) ? result.message : shortAnswer(result.message, 'That did not work. The reason is on screen.');
    case 'left': return kept(result.message) ? result.message : shortAnswer(result.message, 'Nothing was changed.');
    case 'undone': return result.ok ? 'Undone.' : 'Nothing to undo.';
    case 'busy': return 'The page is still working. Please say it again.';
    default: return 'That did not work.';
  }
}

export const initialState = () => ({ phase: 'off', silent: 0, last: '', ending: false });

export function step(state, event) {
  const s = { ...state }, out = [];
  const status = (text, error = false) => out.push({ do: 'status', text, error });
  const listen = (busy) => {
    const before = s.last ? ` Last answer: ${s.last}` : '';
    if (busy) { s.phase = 'waiting'; status(`Waiting for the page to finish.${before}`); return; }
    s.phase = 'listening'; status(`Listening…${before}`); out.push({ do: 'listen' });
  };
  const speak = (text, ending = false) => {
    s.phase = 'speaking'; s.ending = ending;
    status(ending ? `Stopped. ${text}` : text, ending);
    out.push({ do: 'speak', text });
  };
  const off = () => { const was = s.ending; s.phase = 'off'; s.ending = false; if (!was) status('Stopped.'); out.push({ do: 'end' }); };
  const done = () => ({ state: s, effects: out });

  if (event.type === 'start') { if (s.phase === 'off') { Object.assign(s, initialState()); listen(event.busy); } return done(); }
  if (s.phase === 'off') return done();
  if (event.type === 'stop') {
    s.ending = false;
    const cancel = event.cancel && s.phase === 'building';   // a build in progress is stopped too, not only the listening
    off();
    if (cancel) { out.push({ do: 'cancel' }); status('Stopped. That change was cancelled.'); }
    return done();
  }

  if (s.phase === 'waiting') { if (event.type === 'idle') listen(false); return done(); }
  if (s.phase === 'listening') {
    if (event.type === 'busy') { out.push({ do: 'abort_listen' }); listen(true); }
    else if (event.type === 'nothing') {
      s.silent += 1;
      if (s.silent >= MAX_SILENT_TURNS) speak('I heard nothing three times, so I stopped.', true);
      else listen(false);
    } else if (event.type === 'mic_error') speak(shortAnswer(event.message, 'Voice input failed.'), true);
    else if (event.type === 'heard') {
      s.silent = 0;
      const word = controlWord(event.text);
      if (word === 'stop') off();
      else if (word === 'repeat') speak(s.last || 'I have not said anything yet.');
      else {
        s.phase = 'building';
        status(`Heard: “${event.text}”. ${word === 'undo' ? 'Undoing…' : 'Building…'}`);
        out.push(word === 'undo' ? { do: 'undo' } : { do: 'build', text: event.text });
      }
    }
    return done();
  }
  if (s.phase === 'building') {
    if (event.type === 'built') { s.last = answerText(event.result); speak(s.last, event.result?.kind === 'failed'); }
    return done();
  }
  if (s.phase === 'speaking' && event.type === 'spoken') { if (s.ending) off(); else listen(event.busy); }
  return done();
}
