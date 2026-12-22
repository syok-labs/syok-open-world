import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { checkComponents } from '../src/gate.mjs';

const policy = JSON.parse(readFileSync(new URL('../policy/approved.json', import.meta.url)));
const real = JSON.parse(readFileSync(new URL('../policy/components.json', import.meta.url))).components;

test('green: every real component is approved', () => {
  assert.deepEqual(checkComponents(real, policy), []);
});
test('red: a deliberately added non-commercial model fails, green once removed', () => {
  const withBad = [...real, { name: 'some-model', kind: 'model', licence: 'CC-BY-NC-4.0' }];
  assert.equal(checkComponents(withBad, policy).length, 1);
  assert.deepEqual(checkComponents(withBad.slice(0, -1), policy), []);
});
test('red: a component with no licence stated fails', () => {
  assert.equal(checkComponents([{ name: 'x', kind: 'library' }], policy).length, 1);
});
test('the command line gate passes on the real list', () => {
  const r = spawnSync(process.execPath, ['scripts/licence-gate.mjs']);
  assert.equal(r.status, 0, r.stderr.toString());
});
