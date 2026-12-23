import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkEndpoint, normaliseConfig, applyConfig, describeChanges, loadConfig, saveConfig, defaults, STORE_KEY, GPU_PRESETS, MAX_ENDPOINTS } from '../src/advsettings.mjs';

const ep = (o = {}) => ({ name: 'My Modal', kind: 'gpu', url: 'https://me--wan.modal.run', ...o });
const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), m }; };

test('Modal is listed first among the GPU services', () => assert.deepEqual([...GPU_PRESETS], ['Modal', 'RunPod', 'Beam']));
test('a good https address passes and is tidied (port kept, trailing slash gone)', () => {
  const r = checkEndpoint(ep({ url: 'https://gpu.example.com:8443/v1/' }));
  assert.equal(r.ok, true); assert.equal(r.value.url, 'https://gpu.example.com:8443/v1'); assert.deepEqual(r.warnings, []);
});
test('secrets cannot hide in the address: login, query, fragment are refused', () => {
  for (const url of ['https://user:pw@x.example.com', 'https://x.example.com/?key=abc', 'https://x.example.com/#token', 'https://x.example.com?', 'https://x.example.com/a#']) assert.equal(checkEndpoint(ep({ url })).ok, false, url);
});
test('plain http only for this device or your own network, with a warning', () => {
  assert.equal(checkEndpoint(ep({ url: 'http://example.com' })).ok, false);
  for (const url of ['http://localhost:11434', 'http://127.0.0.1:8080', 'http://192.168.1.20:9000', 'http://10.0.0.5', 'http://172.20.1.1']) { const r = checkEndpoint(ep({ url })); assert.equal(r.ok, true, url); assert.equal(r.warnings.length, 2, url); }
  assert.equal(checkEndpoint(ep({ url: 'http://172.32.0.1' })).ok, false);
});
test('bad names, kinds, addresses and schemes get plain errors', () => {
  for (const bad of [null, {}, ep({ name: '' }), ep({ name: 'x'.repeat(41) }), ep({ name: 'a\nb' }), ep({ kind: 'cloud' }), ep({ url: '' }), ep({ url: 'not a url' }), ep({ url: 'ftp://x.example.com' }), ep({ url: 'javascript:alert(1)' }), ep({ url: 'https://' + 'a'.repeat(200) + '.com' })]) assert.equal(checkEndpoint(bad).ok, false, JSON.stringify(bad));
});
test('config: duplicate names (any case), too many endpoints and wrong shapes are refused', () => {
  assert.throws(() => normaliseConfig({ connectionsOff: false, endpoints: [ep(), ep({ name: 'my modal' })] }), /Two endpoints/);
  assert.throws(() => normaliseConfig({ connectionsOff: false, endpoints: Array.from({ length: MAX_ENDPOINTS + 1 }, (_, i) => ep({ name: 'n' + i })) }), /At most/);
  assert.throws(() => normaliseConfig({ connectionsOff: 'yes', endpoints: [] }), /on or off/);
  assert.throws(() => normaliseConfig({ connectionsOff: false }), /list/);
  assert.throws(() => normaliseConfig(null), /missing/);
});
test('Apply refuses unless the risk box is exactly true; no default, no truthy stand-in', () => {
  const cfg = { connectionsOff: true, endpoints: [ep()] };
  assert.throws(() => applyConfig(cfg), /Tick the box/);
  for (const v of [false, undefined, null, 'true', 1, 'on']) assert.throws(() => applyConfig(cfg, { acknowledged: v }), /Tick the box/, String(v));
  const r = applyConfig(cfg, { acknowledged: true });
  assert.equal(r.config.connectionsOff, true); assert.equal(r.config.endpoints.length, 1);
});
test('describeChanges lists add, change, remove and the connection switch in plain words', () => {
  const a = { connectionsOff: false, endpoints: [ep(), ep({ name: 'Old', kind: 'api', url: 'https://old.example.com' })] };
  const b = { connectionsOff: true, endpoints: [ep({ url: 'https://new.modal.run' }), ep({ name: 'RunPod box', url: 'https://runpod.example.com:8000' })] };
  const d = describeChanges(a, b);
  assert.ok(d[0].startsWith('Turn OFF')); assert.ok(d.some((x) => x.startsWith('Add Cloud GPU "RunPod box"'))); assert.ok(d.some((x) => x.startsWith('Change "My Modal"'))); assert.ok(d.includes('Remove "Old".'));
  assert.deepEqual(describeChanges(a, a), []);
});
test('save and load round trip; broken or hostile stored text falls back to the defaults', () => {
  const s = memory(); assert.deepEqual(loadConfig(s), defaults());
  assert.equal(saveConfig(s, { connectionsOff: true, endpoints: [ep()] }), true);
  assert.deepEqual(loadConfig(s), { connectionsOff: true, endpoints: [ep()] });
  s.m.set(STORE_KEY, '{not json'); assert.deepEqual(loadConfig(s), defaults());
  s.m.set(STORE_KEY, JSON.stringify({ connectionsOff: false, endpoints: [ep({ url: 'https://x.example.com/?key=1' })] })); assert.deepEqual(loadConfig(s), defaults());
  assert.equal(saveConfig({ getItem() {}, setItem() { throw new Error('blocked'); } }, defaults()), false);
  assert.throws(() => saveConfig(s, { connectionsOff: false, endpoints: [ep({ url: 'https://u:p@x.example.com' })] }));
});
