// The front door's facts must not fall behind what the page does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FACTS } from '../src/frontdoor.mjs';

const fact = (id) => FACTS.notYet.find((f) => f.id === id).text;
test('sound and Firefox say what is true now', () => {
  assert.match(fact('sound'), /Film Editor makes background sounds, sound effects and a temp music track on your device/);
  assert.doesNotMatch(fact('sound'), /music and ambience cannot be made/);
  assert.match(fact('untested'), /31 of the 35 test runs of that day passed, and the other 4 passed after fixes/);
  assert.doesNotMatch(fact('untested'), /4 failures are explained/);
});
