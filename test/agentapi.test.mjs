// Outside-agent interface (src/agentapi.mjs): pure logic with the real editor app and fake message events. No DOM, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../src/agentapi.mjs';
import { createEditorApp } from '../src/editor/app.mjs';
import { memoryAdapter } from '../src/storage.mjs';
import { OP_NAMES, AGENT_OPS } from '../src/ops.mjs';

const mk = () => { const app = createEditorApp({ adapter: memoryAdapter(), template: 'seaside_town' }); return { app, api: A.createAgentApi({ app }) }; };
const add = (id) => ({ op: 'add_item', layer: 'build', id, kind: 'box', position: [1, 0, 2] });
const ORIGIN = 'https://agent.example.com';
const live = (api) => ({ enabled: true, origins: [ORIGIN], api });

test('off by default: the stored config holds origins only, never an on switch', () => {
  assert.deepEqual(A.defaults(), { origins: [] });
  const mem = new Map(), st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.deepEqual(A.loadAgentConfig(st), { origins: [] });
  assert.equal(A.saveAgentConfig(st, { origins: [ORIGIN], enabled: true }), true);
  assert.deepEqual(JSON.parse(mem.get(A.AGENT_STORE_KEY)), { origins: [ORIGIN] });
  assert.deepEqual(A.loadAgentConfig(st), { origins: [ORIGIN] });
  mem.set(A.AGENT_STORE_KEY, '{bad'); assert.deepEqual(A.loadAgentConfig(st), { origins: [] });
  mem.set(A.AGENT_STORE_KEY, JSON.stringify({ origins: ['https://x.example.com/path'] })); assert.deepEqual(A.loadAgentConfig(st), { origins: [] });
});
test('origins: exact https origins only (http only for this device); wildcards, paths, logins, null refused', () => {
  for (const ok of [ORIGIN, 'https://a.example.com:8443', 'http://localhost:3000', 'http://127.0.0.1:8080', 'http://[::1]:9']) assert.equal(A.normaliseOrigin(ok).ok, true, ok);
  for (const bad of ['', 'null', '*', 'https://*.example.com', 'https://x.example.com/', 'https://x.example.com/a', 'https://x.example.com?a=1', 'https://x.example.com#f', 'http://x.example.com', 'http://192.168.1.5:80', 'https://u:p@x.example.com', 'ftp://x.example.com', 'x.example.com', 'https://x.example.com ', 'file:///etc', 'javascript:alert(1)', 5, null, 'https://' + 'a'.repeat(300) + '.com']) {
    const r = A.normaliseOrigin(bad); if (bad === 'https://x.example.com ') { assert.equal(r.ok, true); continue; }   // surrounding spaces are trimmed
    assert.equal(r.ok, false, String(bad)); assert.ok(r.error.length > 10);
  }
  assert.equal(A.normaliseOrigin('HTTPS://AGENT.EXAMPLE.COM').ok, false, 'must already be written as its own origin');
});
test('config: duplicates, too many, and not-a-list are refused', () => {
  assert.throws(() => A.normaliseAgentConfig({ origins: [ORIGIN, ORIGIN] }), /listed twice/);
  assert.throws(() => A.normaliseAgentConfig({ origins: Array.from({ length: 9 }, (_, i) => `https://a${i}.example.com`) }), /At most 8/);
  assert.throws(() => A.normaliseAgentConfig({}), /missing/);
  assert.throws(() => A.normaliseAgentConfig({ origins: [1] }), /origin/);
});
test('the gate: Apply works only with the risk box ticked (exactly true) and an origin when turning on', () => {
  for (const a of [undefined, false, 'true', 1]) assert.throws(() => A.applyAgentConfig({ origins: [ORIGIN] }, { enable: true, acknowledged: a }), /Tick the box/);
  assert.throws(() => A.applyAgentConfig({ origins: [] }, { enable: true, acknowledged: true }), /at least one origin/);
  assert.throws(() => A.applyAgentConfig({ origins: [ORIGIN] }, { enable: 'yes', acknowledged: true }), /on or off/);
  assert.deepEqual(A.applyAgentConfig({ origins: [ORIGIN] }, { enable: true, acknowledged: true }), { config: { origins: [ORIGIN] }, enabled: true });
  assert.deepEqual(A.applyAgentConfig({ origins: [] }, { enable: false, acknowledged: true }), { config: { origins: [] }, enabled: false });
  assert.ok(/risks/.test(A.AGENT_CONSENT_TEXT) && /consequences/.test(A.AGENT_CONSENT_TEXT));
});
test('describeAgentChanges says what Apply will do', () => {
  const off = { enabled: false, config: { origins: [] } }, on = { enabled: true, config: { origins: [ORIGIN] } };
  assert.deepEqual(A.describeAgentChanges(off, on).length, 2);
  assert.match(A.describeAgentChanges(off, on)[0], /Turn ON/); assert.match(A.describeAgentChanges(off, on)[1], /Allow messages from https/);
  assert.match(A.describeAgentChanges(on, off).join(' '), /Turn OFF.*Stop allowing/);
  assert.deepEqual(A.describeAgentChanges(on, on), []);
});
test('summary and listOps read the world; no item bodies, every allowed operation is listed', () => {
  const { api } = mk();
  const s = api.call('summary');
  assert.equal(s.ok, true); assert.ok(s.summary.name.length > 0); assert.ok(s.summary.layers.build.items > 0); assert.equal(s.canUndo, false);
  assert.ok(!JSON.stringify(s).includes('"position"'), 'counts and names only');
  const l = api.call('listOps');
  assert.deepEqual(l.ops.map((o) => o.name), [...OP_NAMES, ...Object.keys(AGENT_OPS)]);   // updated: act_person is listed for agents but kept out of the typed-words prompt
  assert.deepEqual(Object.keys(AGENT_OPS), ['act_person', 'set_person_model' /* updated: an outside agent can use an imported model as a person */, 'add_move', 'remove_move' /* updated: the world's own movements */]); assert.ok(l.ops.every((o) => typeof o.shape === 'string'));
  assert.deepEqual(api.call('describe').methods, [...A.METHODS]);
});
test('apply goes through store.apply: one undo step, undo and redo work, a bad batch changes nothing', () => {
  const { app, api } = mk();
  const before = api.call('summary').summary.layers.build.items;
  const r = api.call('apply', { ops: [add('agent-1'), add('agent-2')] });
  assert.equal(r.ok, true); assert.equal(r.canUndo, true);
  assert.equal(api.call('summary').summary.layers.build.items, before + 2);
  assert.equal(app.nlStore().getWorld().layers.build.items.some((i) => i.id === 'agent-1'), true);
  const bad = api.call('apply', { ops: [add('agent-3'), { op: 'remove_item', layer: 'nope', id: 'x' }] });
  assert.equal(bad.ok, false); assert.equal(bad.code, 'refused'); assert.match(bad.error, /operation 1/);
  assert.equal(api.call('summary').summary.layers.build.items, before + 2, 'the good first op was not kept');
  assert.equal(api.call('undo').ok, true); assert.equal(api.call('summary').summary.layers.build.items, before);
  assert.equal(api.call('undo').ok, false);
  assert.equal(api.call('redo').ok, true); assert.equal(api.call('summary').summary.layers.build.items, before + 2);
  assert.equal(api.call('redo').ok, false);
});
test('internal operations are refused exactly as for the words feature (load_map, set_sound, set_bible, furnish_room, set_material)', () => {
  const { api } = mk();
  for (const op of ['load_map', 'set_sound', 'set_bible', 'furnish_room', 'set_material']) {
    const r = api.call('apply', { ops: [{ op, items: [], buildings: [], roads: [], bible: {}, room: {}, layer: 'build', id: 'x', material: null }] });
    assert.equal(r.ok, false, op); assert.match(r.error, /unknown operation/, op);
    assert.equal(api.call('check', { ops: [{ op }] }).ok, false, op);
  }
  assert.equal(api.call('summary').canUndo, false, 'nothing changed');
});
test('check validates without applying', () => {
  const { api } = mk();
  assert.equal(api.call('check', { ops: [add('c1')] }).ok, true);
  assert.equal(api.call('summary').canUndo, false);
  const r = api.call('check', { ops: [add('c1'), { op: 'move_item' }] });
  assert.equal(r.ok, false); assert.equal(r.problems[0].index, 1);
});
test('bad requests: no ops, too many, not plain data, too large, unknown method; none throws', () => {
  const { api } = mk();
  for (const p of [undefined, {}, { ops: [] }, { ops: 'x' }, { ops: Array.from({ length: 51 }, (_, i) => add('b' + i)) }, { ops: [{ op: 'add_item', big: 'x'.repeat(200001) }] }]) {
    const r = api.call('apply', p); assert.equal(r.ok, false); assert.equal(r.code, 'bad_request');
  }
  const cyc = {}; cyc.self = cyc; assert.equal(api.call('apply', { ops: [cyc] }).code, 'bad_request');
  assert.equal(api.call('apply', { ops: [add('fn')].map((o) => ({ ...o, f() {} })) }).ok, true, 'functions are dropped, not run');
  assert.equal(api.call('nope').code, 'unknown_method'); assert.equal(api.call('__proto__').code, 'unknown_method'); assert.equal(api.call('constructor').code, 'unknown_method'); assert.equal(api.call(5).code, 'unknown_method');
  assert.equal(api.call('apply', null).ok, false);
});
test('export: glb bytes, level text, world json; a bad format is refused', () => {
  const { api } = mk();
  const g = api.call('export', { format: 'glb' });
  assert.equal(g.ok, true); assert.ok(g.bytes instanceof Uint8Array); assert.equal(Buffer.from(g.bytes.subarray(0, 4)).toString('latin1'), 'glTF'); assert.match(g.filename, /\.glb$/);
  const w = api.call('export', { format: 'world' });
  assert.equal(JSON.parse(w.text).layers.build.items.length, api.call('summary').summary.layers.build.items);
  const l = api.call('export', { format: 'level' }); assert.ok(l.ok || l.code === 'export_failed');
  assert.equal(api.call('export', { format: 'exe' }).code, 'bad_request'); assert.equal(api.call('export').code, 'bad_request');
});
test('answers hold no key, token, endpoint or bridge function', () => {
  const { app, api } = mk();
  const texts = [api.call('describe'), api.call('summary'), api.call('listOps'), api.call('apply', { ops: [add('s1')] }), api.call('export', { format: 'world' })].map((r) => JSON.stringify(r));
  for (const t of texts) assert.ok(!/token|secret|password|bearer|authorization|api[-_]?key|endpoint|workers\.dev|SyokOpenWorldBridge/i.test(t), t.slice(0, 120));
  const src = (name) => import('node:fs').then((f) => f.readFileSync(new URL('../src/' + name, import.meta.url), 'utf8'));
  return src('agentapi.mjs').then((t) => { const code = t.replace(/\/\/.*$/gm, ''); assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|localStorage|sessionStorage|document|window)\b|import\s*\(/.test(code), 'no network, no DOM, no storage of its own'); assert.deepEqual([...code.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]), ['./ops.mjs', './worlddiff.mjs']); }); // updated: the reply says what really changed, worked out by the pure worlddiff.mjs
});
test('handleMessage: replies only to a listed origin, only when on, and only to that origin', () => {
  const { api } = mk();
  const msg = { syokAgent: 1, id: 'a1', method: 'summary' };
  const r = A.handleMessage({ origin: ORIGIN, data: msg }, live(api));
  assert.equal(r.origin, ORIGIN); assert.equal(r.message.id, 'a1'); assert.equal(r.message.syokAgent, 1); assert.equal(r.message.ok, true);
  assert.equal(A.handleMessage({ origin: ORIGIN, data: msg }, { ...live(api), enabled: false }), null, 'off: silent');
  assert.equal(A.handleMessage({ origin: ORIGIN, data: msg }, { ...live(api), enabled: 'yes' }), null);
  for (const o of ['https://evil.example.com', 'null', '', 'https://agent.example.com.evil.com', 'http://agent.example.com', 'https://agent.example.com:444', 'HTTPS://AGENT.EXAMPLE.COM', undefined, null, 5]) assert.equal(A.handleMessage({ origin: o, data: msg }, live(api)), null, String(o));
  assert.equal(A.handleMessage({ origin: ORIGIN, data: msg }, { enabled: true, origins: [], api }), null);
  for (const d of [undefined, null, 'x', 5, [], {}, { id: 1, method: 'summary' }, { syokAgent: 2, id: 1, method: 'summary' }, { syokAgent: 1, id: 1 }, { syokAgent: 1, id: 1, ok: true, method: 'summary' }, { syokAgent: 1, id: 1, ok: false, code: 'bad_request', error: 'x' }, { syokAgent: 1, id: 1, method: 5 }]) assert.equal(A.handleMessage({ origin: ORIGIN, data: d }, live(api)), null, JSON.stringify(d));
});
test('handleMessage: a listed origin with a bad request gets an error, never an action', () => {
  const { api } = mk();
  const run = (data) => A.handleMessage({ origin: ORIGIN, data }, live(api)).message;
  assert.equal(run({ syokAgent: 1, method: 'summary' }).code, 'bad_request');
  assert.equal(run({ syokAgent: 1, id: { a: 1 }, method: 'summary' }).code, 'bad_request');
  assert.equal(run({ syokAgent: 1, id: 'x'.repeat(65), method: 'summary' }).code, 'bad_request');
  assert.equal(run({ syokAgent: 1, id: 1, method: 'eval' }).code, 'unknown_method');
  assert.equal(run({ syokAgent: 1, id: 2, method: 'apply', params: { ops: [{ op: 'load_map', buildings: [] }] } }).ok, false);
  assert.equal(run({ syokAgent: 1, id: 3, method: 'apply', params: { ops: ['x'.repeat(200001)] } }).code, 'bad_request');
  assert.equal(api.call('summary').canUndo, false);
  const ok = run({ syokAgent: 1, id: 4, method: 'apply', params: { ops: [add('pm1')] } });
  assert.equal(ok.ok, true); assert.equal(ok.id, 4); assert.equal(api.call('summary').canUndo, true);
});
