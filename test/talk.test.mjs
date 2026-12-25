import test from 'node:test';
import assert from 'node:assert/strict';
import { step, initialState, controlWord, matchChoice, answerText, shortAnswer, MAX_ANSWER_WORDS } from '../src/talk.mjs';
import { createVoice } from '../src/voice.mjs';

// runs events one after another; returns the last state and the effects of the last event
const run = (events, state = initialState()) => events.reduce((r, e) => step(r.state, e), { state, effects: [] });
const does = (r) => r.effects.map((e) => e.do);
const spoken = (r) => r.effects.find((e) => e.do === 'speak')?.text;
const statusOf = (r) => r.effects.find((e) => e.do === 'status')?.text;
const start = { type: 'start', busy: false };
const heard = (text) => ({ type: 'heard', text });
const nothing = { type: 'nothing' };
const spokenEnd = { type: 'spoken', busy: false };

test('control words count only as a whole sentence', () => {
  assert.equal(controlWord('  Stop. '), 'stop');
  assert.equal(controlWord('STOP LISTENING'), 'stop');
  assert.equal(controlWord('undo'), 'undo');
  assert.equal(controlWord('Undo that.'), 'undo');
  assert.equal(controlWord('repeat'), 'repeat');
  for (const s of ['add a bus stop', 'stop the car by the house', 'undo the gate', 'repeat the row of trees', 'stop!', '', null]) assert.equal(controlWord(s), null, String(s));
});

test('a spoken choice picks its button, by its label or the part before a comma', () => {
  const labels = ['Along, hunter', 'Mei', 'skip'];
  assert.equal(matchChoice('mei.', labels), 1);
  assert.equal(matchChoice('Along', labels), 0);
  assert.equal(matchChoice('along, hunter', labels), 0);
  assert.equal(matchChoice('Skip', labels), 2);
  for (const s of ['add Mei', '', 'hunter']) assert.equal(matchChoice(s, labels), -1, s);
});

test('answers are short and say what happened', () => {
  assert.equal(answerText({ kind: 'done', applied: 1 }), 'Done: 1 change.');
  assert.equal(answerText({ kind: 'done', applied: 3 }), 'Done: 3 changes.');
  assert.equal(answerText({ kind: 'asked', question: 'Which way should it move?' }), 'Which way should it move?');
  assert.equal(answerText({ kind: 'failed', message: 'Please sign in to Syok AI to use words and voice.' }), 'Please sign in to Syok AI to use words and voice.');
  assert.equal(answerText({ kind: 'failed', message: 'Could not turn that into a valid change after 3 tries. operation 0: something long and technical that nobody wants read aloud' }), 'Could not turn that into a valid change after 3 tries.');
  assert.equal(answerText({ kind: 'left', message: 'Left as it was.' }), 'Left as it was.');
  assert.equal(answerText({ kind: 'undone', ok: true }), 'Undone.');
  assert.equal(answerText({ kind: 'undone', ok: false }), 'Nothing to undo.');
  const long = 'word '.repeat(40).trim();
  for (const r of [{ kind: 'asked', question: long }, { kind: 'failed', message: long }, { kind: 'left', message: long }, { kind: 'failed' }, { kind: 'busy' }, {}]) {
    assert.ok(answerText(r).split(/\s+/).length <= MAX_ANSWER_WORDS, answerText(r));
  }
  assert.equal(shortAnswer('Moved 1.2 m. ' + long, 'x'), 'Moved 1.2 m.');
});

test('one turn: listen, build, speak, listen again', () => {
  let r = run([start]);
  assert.equal(r.state.phase, 'listening'); assert.deepEqual(does(r), ['status', 'listen']);
  r = step(r.state, heard('add a tree'));
  assert.equal(r.state.phase, 'building'); assert.deepEqual(does(r), ['status', 'build']);
  assert.equal(statusOf(r), 'Heard: “add a tree”. Building…');
  r = step(r.state, { type: 'built', result: { kind: 'done', applied: 2 } });
  assert.equal(r.state.phase, 'speaking'); assert.equal(spoken(r), 'Done: 2 changes.'); assert.ok(!does(r).includes('listen'));
  r = step(r.state, spokenEnd);
  assert.equal(r.state.phase, 'listening'); assert.equal(statusOf(r), 'Listening… Last answer: Done: 2 changes.'); assert.ok(does(r).includes('listen'));
});

test('nothing is heard or built while building or speaking', () => {
  const building = run([start, heard('add a tree')]);
  for (const e of [heard('add a lake'), nothing, spokenEnd, { type: 'busy' }, { type: 'idle' }]) {
    const r = step(building.state, e);
    assert.equal(r.state.phase, 'building', e.type); assert.deepEqual(r.effects, [], e.type);
  }
  const speaking = step(building.state, { type: 'built', result: { kind: 'done', applied: 1 } });
  for (const e of [heard('add a lake'), nothing, { type: 'idle' }]) assert.deepEqual(step(speaking.state, e).effects, [], e.type);
});

test('a busy page is waited for', () => {
  let r = run([{ type: 'start', busy: true }]);
  assert.equal(r.state.phase, 'waiting'); assert.ok(!does(r).includes('listen'));
  r = step(r.state, { type: 'idle' });
  assert.equal(r.state.phase, 'listening');
  r = step(r.state, { type: 'busy' });
  assert.equal(r.state.phase, 'waiting'); assert.deepEqual(does(r), ['abort_listen', 'status']);
  r = run([start, heard('x'), { type: 'built', result: { kind: 'done', applied: 1 } }, { type: 'spoken', busy: true }]);
  assert.equal(r.state.phase, 'waiting'); assert.ok(!does(r).includes('listen'));
});

test('stop, by voice or by the button, ends at once', () => {
  for (const events of [[start, heard('stop')], [start, heard('Stop listening.')], [start, { type: 'stop' }], [start, heard('add a tree'), { type: 'stop' }]]) {
    const r = run(events);
    assert.equal(r.state.phase, 'off'); assert.equal(statusOf(r), 'Stopped.'); assert.deepEqual(does(r), ['status', 'end']);
  }
  const off = run([start, { type: 'stop' }]).state;
  for (const e of [heard('add a tree'), { type: 'built', result: { kind: 'done', applied: 1 } }, spokenEnd, nothing, { type: 'stop' }]) assert.deepEqual(step(off, e).effects, [], e.type);
});

test('undo and repeat are handled here, not sent to be built', () => {
  let r = run([start, heard('undo that')]);
  assert.deepEqual(does(r), ['status', 'undo']);
  r = step(r.state, { type: 'built', result: { kind: 'undone', ok: true } });
  assert.equal(spoken(r), 'Undone.');
  r = run([spokenEnd, heard('repeat')], r.state);
  assert.equal(spoken(r), 'Undone.'); assert.ok(!does(r).includes('build'));
  assert.equal(spoken(run([start, heard('repeat')])), 'I have not said anything yet.');
});

test('three silent turns in a row stop the talk; a heard sentence starts the count again', () => {
  let r = run([start, nothing, nothing]);
  assert.equal(r.state.phase, 'listening');
  r = run([heard('add a tree'), { type: 'built', result: { kind: 'done', applied: 1 } }, spokenEnd, nothing, nothing], r.state);
  assert.equal(r.state.phase, 'listening');
  r = step(r.state, nothing);
  assert.equal(r.state.phase, 'speaking'); assert.equal(spoken(r), 'I heard nothing three times, so I stopped.'); assert.equal(statusOf(r), 'Stopped. I heard nothing three times, so I stopped.');
  r = step(r.state, spokenEnd);
  assert.equal(r.state.phase, 'off'); assert.deepEqual(does(r), ['end']);
});

test('a failed build or microphone error is said once and the talk stops; a question keeps it going', () => {
  let r = run([start, heard('add a tree'), { type: 'built', result: { kind: 'failed', message: 'Please sign in to Syok AI to use words and voice.' } }]);
  assert.equal(spoken(r), 'Please sign in to Syok AI to use words and voice.');
  assert.equal(step(r.state, spokenEnd).state.phase, 'off');
  r = run([start, { type: 'mic_error', message: 'Microphone permission was denied.' }]);
  assert.equal(spoken(r), 'Microphone permission was denied.'); assert.equal(step(r.state, spokenEnd).state.phase, 'off');
  r = run([start, heard('move it'), { type: 'built', result: { kind: 'asked', question: 'Which way should it move?' } }, spokenEnd]);
  assert.equal(r.state.phase, 'listening');
});

test('listening can be stopped, and each failure carries a code', async () => {
  let aborted = 0, made;
  const root = { SpeechRecognition: function Fake() { made = this; this.start = () => {}; this.abort = () => { aborted++; }; } };
  const v = createVoice({ root });
  const ctl = new AbortController();
  const p = v.listen({ signal: ctl.signal }); ctl.abort();
  assert.equal((await p).code, 'aborted'); assert.equal(aborted, 1);
  assert.equal((await v.listen({ signal: ctl.signal })).code, 'aborted');
  const q = v.listen(); made.onerror({ error: 'no-speech' }); assert.equal((await q).code, 'no-speech');
  const e = v.listen(); made.onend(); assert.equal((await e).code, 'nothing');
});
