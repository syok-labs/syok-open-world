import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkWorld, summaryLine, WATCH_LINE, PASSED, PROBLEM, NOT_CHECKED } from '../src/worldcheck.mjs';
import { applyOperations } from '../src/ops.mjs';
import { buildTemplate } from '../src/templates.mjs';
import { createWorld } from '../src/world.mjs';
import { normalizeBible } from '../src/bible.mjs';
import { shotsFromWorld } from '../src/film.mjs';
import { MODAL_ID } from '../src/filmsend-modal.mjs';
import { createVersions, saveVersion } from '../src/versions.mjs';

const town = () => buildTemplate('seaside_town');
const camera = (w) => applyOperations(w, [{ op: 'add_camera', id: 'cam-1', name: 'Wide', keyframes: [{ t: 0, position: [20, 6, 20], target: [0, 1, 0], focalLength: 35 }] }]);
const by = (w, facts) => Object.fromEntries(checkWorld(w, facts).rows.map((r) => [r.id, r]));
const verdict = (w, id, facts) => by(w, facts)[id]?.verdict;
const keep = (w, ...lines) => applyOperations(w, [{ op: 'set_bible', bible: normalizeBible({ characters: [], locations: [], style: '', brief: { keep: lines } }) }], { internal: true });
const empty = () => { const w = town(); for (const l of ['ground', 'build', 'cast']) w.layers[l].items = []; return w; };

test('worldcheck: things and camera', () => {
  assert.equal(verdict(town(), 'things'), PASSED);
  assert.equal(verdict(empty(), 'things'), PROBLEM);
  assert.equal(verdict(town(), 'camera'), PROBLEM);
  assert.equal(verdict(camera(town()), 'camera'), PASSED);
});

test('worldcheck: shot checks, cut list, start pictures and drafts in each verdict', () => {
  for (const id of ['shots', 'cuts', 'start-pictures', 'drafts']) assert.equal(verdict(town(), id), NOT_CHECKED, id);
  const w = camera(town());
  const [shot] = shotsFromWorld(w);
  const ok = { ...shot, engine: MODAL_ID, takes: [{ n: 1 }] };
  assert.ok([PASSED, PROBLEM].includes(by(w, { shots: [ok] })[`shot:${shot.id}`].verdict));
  assert.equal(by(w, { shots: [{ ...ok, seconds: 600, end: 600 }] })[`shot:${shot.id}`].verdict, PROBLEM);
  assert.equal(verdict(w, 'start-pictures', { shots: [ok] }), NOT_CHECKED);                       // the page did not say what is attached
  assert.equal(verdict(w, 'start-pictures', { shots: [ok], pictures: {} }), PROBLEM);
  assert.equal(verdict(w, 'start-pictures', { shots: [ok], pictures: { [shot.id]: true } }), PASSED);
  assert.equal(verdict(w, 'drafts', { shots: [ok] }), PASSED);
  assert.equal(verdict(w, 'drafts', { shots: [{ ...ok, takes: [] }] }), PROBLEM);
});

test('worldcheck: a shot that passes every rule is Passed', () => {
  const w = camera(town()), [shot] = shotsFromWorld(w);
  const found = by(w, { shots: [{ ...shot, takes: [] }] })[`shot:${shot.id}`];
  assert.equal(found.verdict, PASSED, found.why);
});

test('worldcheck: Keep lines', () => {
  assert.equal(verdict(town(), 'keep'), NOT_CHECKED);
  const w = keep(town(), 'the lighthouse', 'warm evening light', 'the bridge');
  assert.deepEqual([0, 1, 2].map((i) => verdict(w, `keep:${i}`)), [PASSED, NOT_CHECKED, PROBLEM]);
  assert.equal(verdict(applyOperations(w, [{ op: 'remove_item', layer: 'build', id: 'lighthouse-1' }]), 'keep:0'), PROBLEM);
});

test('worldcheck: saved version', () => {
  const w = town(), saved = saveVersion(createVersions(), w, 'one').store.versions;
  assert.equal(verdict(w, 'version'), NOT_CHECKED);
  assert.equal(verdict(w, 'version', { versions: [] }), PROBLEM);
  assert.equal(verdict(w, 'version', { versions: saved }), PASSED);
  assert.equal(verdict(camera(w), 'version', { versions: saved }), PROBLEM);
});

test('worldcheck: model files and free assets', () => {
  assert.equal(verdict(town(), 'models'), PASSED);
  assert.equal(verdict(town(), 'free-assets'), PASSED);
  const w = town();
  const house = w.layers.build.items.find((i) => i.id === 'house-1');
  house.kind = 'model';
  house.model = { name: 'hut.glb', hash: 'abc', bounds: [1, 1, 1], base: 0 };
  assert.equal(verdict(w, 'models'), NOT_CHECKED);
  assert.equal(verdict(w, 'models', { modelFiles: [] }), PROBLEM);
  assert.equal(verdict(w, 'models', { modelFiles: ['abc'] }), PASSED);
  house.origin = { from: 'polyhaven', id: 'wooden_table', size: 1 };
  const row = by(w)['free-assets'];
  assert.equal(row.verdict, NOT_CHECKED);
  assert.match(row.why, /Poly Haven \(model wooden_table\).*no licence line/);
});

test('worldcheck: look check, AI look and video service', () => {
  assert.ok([PASSED, PROBLEM].includes(verdict(town(), 'look')));
  assert.equal(verdict(town(), 'ai-look'), NOT_CHECKED);
  assert.match(by(town())['ai-look'].why, /cost money/);
  assert.equal(verdict(town(), 'service'), NOT_CHECKED);
});

test('worldcheck: the summary never counts Not checked as passed, and the last line is always there', () => {
  assert.equal(summaryLine([{ verdict: PASSED }, { verdict: NOT_CHECKED }, { verdict: NOT_CHECKED }, { verdict: PROBLEM }]), '1 passed, 1 problem, 2 not checked.');
  for (const w of [town(), empty(), createWorld('x')]) {
    const r = checkWorld(w);
    const n = (v) => r.rows.filter((x) => x.verdict === v).length;
    assert.equal(r.summary, `${n(PASSED)} passed, ${n(PROBLEM)} problem${n(PROBLEM) === 1 ? '' : 's'}, ${n(NOT_CHECKED)} not checked.`);
    assert.ok(r.rows.every((x) => [PASSED, PROBLEM, NOT_CHECKED].includes(x.verdict) && x.title && x.why));
    assert.equal(r.last, WATCH_LINE);
  }
  assert.equal(WATCH_LINE, 'Not yet watched by a person.');
});
