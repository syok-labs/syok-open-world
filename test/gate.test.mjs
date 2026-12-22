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

import { checkVendored } from '../src/gate.mjs';
import { createHash } from 'node:crypto';
const vendor = JSON.parse(readFileSync(new URL('../policy/vendor.json', import.meta.url))).entries;
const hashes = () => Object.fromEntries(vendor.map((e) => [e.path, createHash('sha256').update(readFileSync(new URL('../' + e.path, import.meta.url))).digest('hex')]));

test('green: every vendored file is present, unchanged and under an approved licence', () => {
  assert.deepEqual(checkVendored(vendor, policy, hashes()), []);
});
test('red: a changed vendored file, a missing file, an unapproved licence and a missing licence file each fail', () => {
  const h = hashes();
  assert.equal(checkVendored(vendor, policy, { ...h, [vendor[0].path]: 'deadbeef' }).length, 1);
  const { [vendor[0].path]: _gone, ...rest } = h;
  assert.equal(checkVendored(vendor, policy, rest).length, 1);
  assert.equal(checkVendored([{ ...vendor[0], licence: 'CC-BY-NC-4.0' }, ...vendor.slice(1)], policy, h).length, 1);
  assert.equal(checkVendored([{ ...vendor[0], licenceFile: undefined }, ...vendor.slice(1)], policy, h).length, 1);
});
test('every vendored component is also in components.json with the same licence', () => {
  for (const e of vendor) assert.ok(real.some((c) => c.name === e.component && c.licence === e.licence), e.path);
});
