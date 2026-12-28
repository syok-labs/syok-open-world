// System status rows (src/systemstatus.mjs): never "Working" for something that was not checked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statusRows, statusSummary, engineRow } from '../src/systemstatus.mjs';

const good = { signedIn: true, switchOff: false, answer: { ok: true }, engines: { keys: { providers: [{ provider: 'openai', status: 'active' }] }, effects: { services: [{ provider: 'modalh3', connected: true }] }, fal: { connected: false } },
  storage: { lasting: true, usage: 2e6, quota: 2e9 }, webgl: true, save: { savedAt: '1 Jan 2027', same: true } };
const by = (rows) => Object.fromEntries(rows.map((r) => [r.id, r]));

test('everything checked and fine says so row by row', () => {
  const rows = statusRows(good);
  assert.deepEqual(rows.map((r) => r.id), ['signin', 'syok', 'switch', 'engines', 'storage', 'webgl', 'save']);
  assert.ok(rows.every((r) => r.state === 'ok'), JSON.stringify(rows.filter((r) => r.state !== 'ok')));
  assert.match(by(rows).engines.text, /OpenAI.*MiniMax H3 on your Modal/i);
  assert.match(by(rows).engines.text, /keys were not tried out/);
});

test('what was not asked is never called working', () => {
  for (const facts of [{ ...good, signedIn: false }, { ...good, switchOff: true }]) {
    const r = by(statusRows(facts));
    assert.equal(r.syok.state, 'unknown'); assert.equal(r.engines.state, 'unknown');
  }
  const r = by(statusRows({ ...good, answer: { ok: false, message: 'offline' }, engines: null, storage: { lasting: true }, save: null }));
  assert.equal(r.syok.state, 'problem'); assert.equal(r.engines.state, 'unknown'); assert.equal(r.storage.state, 'unknown'); assert.equal(r.save.state, 'problem');
  assert.equal(engineRow({ keys: null, effects: null, fal: null }).state, 'unknown');
  assert.equal(engineRow({ keys: { providers: [] }, effects: { services: [] }, fal: { connected: false } }).state, 'problem');
  assert.match(statusSummary(statusRows({ ...good, signedIn: false })), /4 working, 1 needs attention, 2 not checked\./);
});

test('a new world with nothing changed and nothing saved is neutral; a changed one still needs attention', () => {
  const fresh = statusRows({ ...good, save: null, fresh: true }), changed = statusRows({ ...good, save: null, fresh: false });
  assert.equal(by(fresh).save.state, 'none'); assert.match(by(fresh).save.text, /new world with no changes/);
  assert.equal(statusSummary(fresh), '6 working, 0 need attention, 0 not checked.');
  assert.equal(by(changed).save.state, 'problem');
  assert.equal(statusSummary(changed), '6 working, 1 needs attention, 0 not checked.');
  assert.equal(by(statusRows({ ...good, save: 'unreadable', fresh: true })).save.state, 'problem', 'a damaged save is still a fault');
});
