// Agent memory adapter contract (src/agentmemory.mjs): pure logic with a fake storage and a fake send. No Hindsight is run, nothing is sent anywhere, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as M from '../src/agentmemory.mjs';

const mem = () => { const m = new Map(), log = []; return { m, log, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { log.push(['set', k]); m.set(k, v); }, removeItem: (k) => m.delete(k) }; };
const ok = { ok: true, applied: 2, error: null };
let clock = 1_700_000_000_000;
const fresh = (storage = mem()) => ({ storage, memory: M.createLocalMemory(storage, { now: () => clock++ }) });
const on = (memory) => assert.equal(memory.enable({ acknowledged: true }).ok, true);

test('OFF by default: nothing is stored and nothing is even written while it is off', () => {
  const { storage, memory } = fresh();
  assert.equal(memory.enabled(), false);
  const r = memory.record({ sentence: 'Add a fountain', result: ok });
  assert.deepEqual([r.ok, r.off], [false, true]);
  assert.equal(storage.log.length, 0, 'no write at all');
  assert.deepEqual(memory.list(), []);
});
test('turning it on needs the explicit acknowledgement; the stored switch only counts with the current consent version; turning it off stops recording but keeps nothing new', () => {
  const { storage, memory } = fresh();
  for (const a of [undefined, false, 'yes', 1]) assert.equal(memory.enable({ acknowledged: a }).ok, false);
  assert.equal(memory.enabled(), false);
  on(memory); assert.equal(memory.enabled(), true);
  assert.equal(memory.record({ sentence: 'Add a fountain', result: ok }).ok, true);
  const t = JSON.parse(storage.m.get(M.MEMORY_STORE_KEY)); t.consent = 0; storage.m.set(M.MEMORY_STORE_KEY, JSON.stringify(t));
  assert.equal(memory.enabled(), false, 'an old or missing consent turns it off');
  on(memory); memory.disable(); assert.equal(memory.enabled(), false);
  assert.equal(memory.record({ sentence: 'Add a tree', result: ok }).off, true); assert.equal(memory.count(), 1);
});
test('accepted and rejected: a working run is accepted, a failed run and an undone run are rejected with a reason, a run that changed nothing is not recorded', () => {
  const { memory } = fresh(); on(memory);
  const a = memory.record({ sentence: 'Add a fountain', result: ok }).record;
  assert.deepEqual([a.outcome, a.applied, a.synced, a.reason], ['accepted', 2, false, undefined]);
  const f = memory.record({ sentence: 'Make it more alive', result: { ok: false, applied: 0, error: 'That request cannot be done with the available operations.' } }).record;
  assert.deepEqual([f.outcome, f.applied, f.reason], ['rejected', 0, 'That request cannot be done with the available operations.']);
  const u = memory.record({ sentence: 'Remove every house', result: ok, undone: true }).record;
  assert.deepEqual([u.outcome, u.reason], ['rejected', 'The owner undid it right after.']);
  assert.equal(memory.record({ sentence: 'Do nothing', result: { ok: true, applied: 0 } }).ok, false);
  assert.equal(memory.record({ sentence: 'x', result: null }).ok, false);
  assert.equal(memory.count(), 3);
});
test('only the listed fields are kept: extra fields, a key in the reason, and hostile input are dropped', () => {
  const r = M.normaliseRecord({ id: 'm1', at: 1700000000000, outcome: 'rejected', sentence: 'Add a hut', applied: 0, reason: 'syk_abcdefgh12345678 failed', synced: true, world: { layers: {} }, apiKey: 'sk-live-xxxxxxxxxxxxxxxxxxxxxxxx', file: 'a.pdf' }).record;
  assert.deepEqual(Object.keys(r).sort(), ['applied', 'at', 'id', 'outcome', 'sentence', 'synced']);
  assert.equal(r.synced, true);
  for (const bad of [null, 5, {}, { id: 'a b', at: 1, outcome: 'accepted', sentence: 'x' }, { id: 'a', at: 1, outcome: 'maybe', sentence: 'x' }, { id: 'a', at: 0, outcome: 'accepted', sentence: 'x' }, { id: 'a', at: 9e15, outcome: 'accepted', sentence: 'x' }, { id: 'a', at: 1, outcome: 'accepted' }]) assert.ok(M.normaliseRecord(bad).error, JSON.stringify(bad));
  assert.equal(M.normaliseRecord({ id: 'a', at: 1, outcome: 'accepted', sentence: 'x', applied: -3 }).record.applied, 0);
  const long = M.normaliseRecord({ id: 'a', at: 1, outcome: 'rejected', sentence: 'x', reason: 'word '.repeat(100) }).record.reason; assert.equal(long.length, M.MAX_REASON);
});
test('NEVER keys or files: a sentence holding a key, token, password, file data, file name, a long text or many lines is not remembered at all', () => {
  const { storage, memory } = fresh(); on(memory);
  const secrets = ['use key sk-abcdefghijklmnopqrstuvwx for it', 'my token is abc123def456', 'password: hunter2hunter2', 'Bearer abcdefghijklmnop1234', 'AKIAABCDEFGHIJKLMNOP', 'ghp_abcdefghijklmnopqrstuvwxyz1234', 'syk_ABCDEF12345678',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc', '-----BEGIN RSA PRIVATE KEY-----', 'a'.repeat(32), 'Zm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFy', 'open https://x.test/a?api_key=abcdef123456', 'see data:image/png;base64,AAAA',
    'use the plan in brief.pdf', 'place it like photo.jpg', 'load level.glb', 'x '.repeat(200), 'line1\nline2\nline3\nline4'];
  for (const s of secrets) { const r = memory.record({ sentence: s, result: ok }); assert.equal(r.ok, false, s); }
  assert.equal(memory.count(), 0);
  assert.ok(!/sk-abc|hunter2|AKIA|ghp_|syk_/.test(storage.m.get(M.MEMORY_STORE_KEY) ?? ''), 'no secret in the stored text');
  // ordinary commands pass, including numbers and a few words that sound technical
  for (const s of ['Add a fountain in the square', 'Make the tallest tower 40 metres and paint it red', 'Put 3 benches around the key plaza', 'Turn the night into a rainy morning']) assert.equal(memory.record({ sentence: s, result: ok }).ok, true, s);
  assert.equal(M.looksSecret('plain words only'), false); assert.equal(M.looksSecret(5), false);
});
test('a record read back from storage is checked again: a hand-edited store with a secret or a bad record loses that record only', () => {
  const { storage, memory } = fresh(); on(memory);
  memory.record({ sentence: 'Add a fountain', result: ok });
  const t = JSON.parse(storage.m.get(M.MEMORY_STORE_KEY));
  t.records.push({ id: 'evil', at: 5, outcome: 'accepted', sentence: 'token = sk-aaaaaaaaaaaaaaaaaaaaaaaaaaaa' }, { nonsense: true });
  storage.m.set(M.MEMORY_STORE_KEY, JSON.stringify(t));
  assert.deepEqual(memory.list().map((r) => r.sentence), ['Add a fountain']);
  storage.m.set(M.MEMORY_STORE_KEY, '{not json'); assert.deepEqual([memory.enabled(), memory.list()], [false, []]);
  storage.m.set(M.MEMORY_STORE_KEY, JSON.stringify({ v: 1, enabled: true, consent: 1, records: 'x' })); assert.deepEqual(memory.list(), []);
});
test('capped at 200 records (oldest dropped); remove and forget all work; a full or broken storage is reported, not thrown', () => {
  const { memory } = fresh(); on(memory);
  for (let i = 0; i < 205; i++) assert.equal(memory.record({ sentence: `Add tree number ${i}`, result: ok }).ok, true);
  assert.equal(memory.count(), 200); assert.equal(memory.list()[0].sentence, 'Add tree number 5');
  const id = memory.list()[3].id; assert.equal(memory.remove(id).ok, true); assert.equal(memory.remove(id).ok, false); assert.equal(memory.count(), 199);
  assert.equal(memory.forgetAll().ok, true); assert.equal(memory.count(), 0); assert.equal(memory.enabled(), true);
  const broken = { getItem: () => null, setItem: () => { throw new Error('quota'); } }, b = M.createLocalMemory(broken);
  assert.equal(b.enable({ acknowledged: true }).ok, false); assert.equal(M.createLocalMemory(null).list().length, 0);
  assert.match(memory.exportText(), /"format": "syok-open-world-agent-memory"/);
});

// ---- the connector --------------------------------------------------------------------------------------------------------------------------------------
test('server address: only a server on this device (http) or the owner\'s own https host; the vendor\'s hosted service, logins, paths and other schemes are refused', () => {
  for (const good of ['http://localhost:8888', 'http://127.0.0.1:8888/', 'https://memory.example.com', 'https://memory.example.com:8443']) assert.equal(M.normaliseServerUrl(good).ok, true, good);
  assert.equal(M.normaliseServerUrl('http://localhost:8888/').url, 'http://localhost:8888');
  for (const bad of ['http://memory.example.com', 'https://api.hindsight.ai', 'https://api.hindsight.vectorize.io', 'https://hindsight.ai', 'https://u:p@memory.example.com', 'https://memory.example.com/x', 'https://memory.example.com/?a=1', 'ftp://localhost', 'javascript:alert(1)', 'localhost:8888', '', null, 'x'.repeat(300)]) assert.equal(M.normaliseServerUrl(bad).ok, false, String(bad));
  assert.equal(M.normaliseBankId('syok-open-world').ok, true); for (const b of ['', '../x', 'a b', '-a', 'a'.repeat(65), null]) assert.equal(M.normaliseBankId(b).ok, false, String(b));
});
const fakeServer = (answer = {}) => { const calls = []; const send = async (req) => { calls.push(req); const a = answer[`${req.method} ${req.url.replace(/^https?:\/\/[^/]+/, '')}`]; return a ?? { ok: true, status: 200, json: async () => ({}) }; }; return { calls, send }; };
test('connector: a bad server address, bank name or missing send gives no connector; requests use only the paths read from the API reference, hold no key header and no file content', async () => {
  assert.equal(M.createHindsightConnector({ baseUrl: 'https://api.hindsight.ai', send() {} }).ok, false);
  assert.equal(M.createHindsightConnector({ baseUrl: 'http://localhost:8888', bank: '../x', send() {} }).ok, false);
  assert.equal(M.createHindsightConnector({ baseUrl: 'http://localhost:8888' }).ok, false);
  const { calls, send } = fakeServer(), c = M.createHindsightConnector({ baseUrl: 'http://localhost:8888', send });
  assert.deepEqual([c.ok, c.server, c.bank], [true, 'http://localhost:8888', 'syok-open-world']);
  assert.deepEqual(await c.health(), { ok: true });
  const { memory } = fresh(); on(memory);
  memory.record({ sentence: 'Add a fountain', result: ok }); memory.record({ sentence: 'Too vague', result: { ok: false, applied: 0, error: 'Could not turn that into a valid change.' } });
  const recs = memory.list(), r = await c.retain(recs);
  assert.deepEqual(r, { ok: true, sent: recs.map((x) => x.id) });
  const [h, post] = calls;
  assert.deepEqual([h.method, h.url], ['GET', 'http://localhost:8888/health']);
  assert.deepEqual([post.method, post.url], ['POST', 'http://localhost:8888/v1/default/banks/syok-open-world/memories']);
  assert.deepEqual(post.headers, { 'Content-Type': 'application/json' });
  const body = JSON.parse(post.body);
  assert.equal(body.async, true); assert.equal(body.items.length, 2);
  assert.deepEqual(Object.keys(body.items[0]).sort(), ['content', 'context', 'document_id', 'timestamp']);
  assert.equal(body.items[0].content, 'Add a fountain'); assert.match(body.items[0].context, /outcome: accepted$/); assert.match(body.items[1].context, /outcome: rejected; reason: Could not turn/);
  assert.equal(body.items[0].document_id, recs[0].id); assert.match(body.items[0].timestamp, /^\d{4}-\d\d-\d\dT.*Z$/);
  assert.deepEqual(c.preview(recs), { path: '/v1/default/banks/syok-open-world/memories', method: 'POST', body });
  assert.equal((await c.retain([])).ok, false);
  assert.equal((await c.retain([{ id: 'x', at: 1, outcome: 'accepted', sentence: 'key sk-aaaaaaaaaaaaaaaaaaaaaaaaaaaa' }])).ok, false, 'a record with a secret is filtered again before sending');
  assert.equal(calls.length, 2);
});
test('connector: recall returns plain short hints marked untrusted, secrets filtered, at most five; unknown shapes give none; server errors and a dead server are reported, not thrown', async () => {
  const mk = (res) => M.createHindsightConnector({ baseUrl: 'http://localhost:8888', send: async () => res });
  const hints = await mk({ ok: true, status: 200, json: async () => ({ results: [{ text: 'Owner likes small   fountains' }, { text: 'key sk-aaaaaaaaaaaaaaaaaaaaaaaaaaaa' }, 'plain string', ...Array.from({ length: 9 }, (_, i) => ({ content: `m${i}` }))] }) }).recall('fountain');
  assert.equal(hints.ok, true); assert.equal(hints.hints.length, 5);
  assert.deepEqual(hints.hints[0], { hint: 'Owner likes small fountains', source: 'agent memory', untrusted: true }); assert.equal(hints.hints[1].hint, 'plain string');
  assert.deepEqual(M.hintsFrom({ memories: [{ text: 'x'.repeat(500).replace(/(.{20})/g, '$1 ') }] })[0].hint.length, M.MAX_HINT_CHARS);
  for (const odd of [null, 'text', 5, {}, { results: 'x' }]) assert.deepEqual(M.hintsFrom(odd), []);
  assert.equal((await mk({ ok: false, status: 500 }).recall('x')).ok, false);
  assert.equal((await mk({ ok: true, status: 200, json: async () => { throw new Error('bad json'); } }).recall('x')).hints.length, 0);
  const dead = M.createHindsightConnector({ baseUrl: 'http://localhost:8888', send: async () => { throw new Error('refused'); } });
  assert.deepEqual(await dead.health(), { ok: false, reason: 'Could not reach your server.' }); assert.equal((await dead.retain([{ id: 'a', at: 1, outcome: 'accepted', sentence: 'x' }])).ok, false);
  const { calls, send } = fakeServer(); const c = M.createHindsightConnector({ baseUrl: 'http://localhost:8888', send });
  await c.recall('q'.repeat(500)); assert.equal(JSON.parse(calls[0].body).query.length, M.MAX_SENTENCE); assert.equal(calls[0].url, 'http://localhost:8888/v1/default/banks/syok-open-world/memories/recall');
  await c.clear(); assert.deepEqual([calls[1].method, calls[1].url], ['DELETE', 'http://localhost:8888/v1/default/banks/syok-open-world/memories']);
});
test('Send happens only when asked: syncPending sends the unsent records, marks them sent only when the server accepted them, does nothing while off or without a server', async () => {
  const { memory } = fresh(); const { calls, send } = fakeServer();
  const c = M.createHindsightConnector({ baseUrl: 'http://localhost:8888', send });
  assert.equal((await M.syncPending(memory, c)).ok, false); assert.equal(calls.length, 0);
  on(memory); memory.record({ sentence: 'Add a fountain', result: ok });
  assert.equal(calls.length, 0, 'recording alone never sends');
  assert.equal((await M.syncPending(memory, null)).ok, false);
  const refuse = M.createHindsightConnector({ baseUrl: 'http://localhost:8888', send: async () => ({ ok: false, status: 503 }) });
  assert.equal((await M.syncPending(memory, refuse)).ok, false); assert.equal(memory.list()[0].synced, false);
  assert.deepEqual(await M.syncPending(memory, c), { ok: true, sent: 1 }); assert.equal(memory.list()[0].synced, true);
  assert.deepEqual(await M.syncPending(memory, c), { ok: true, sent: 0 }); assert.equal(calls.length, 1);
});
test('the module is pure: no network API, no storage API of its own, no timers, no Hindsight dependency, and the contract text names what is and is not kept', () => {
  const src = readFileSync(new URL('../src/agentmemory.mjs', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|localStorage|sessionStorage|indexedDB|setTimeout|setInterval|document|window)\b|import\s*\(|^\s*import\b/m.test(src));
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.ok(!JSON.stringify(pkg).toLowerCase().includes('hindsight'));
  assert.ok(M.NEVER_STORED.some((x) => /keys/.test(x)) && M.NEVER_STORED.some((x) => /files/.test(x)));
  assert.match(M.CONSENT_TEXT, /never keeps keys or files/);
});
