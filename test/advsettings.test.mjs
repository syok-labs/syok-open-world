import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAP_OFF_MESSAGE, mapDownloadBlocked, ASSETS_OFF_MESSAGE, assetsBlocked, setConnectionsOffRuntime, checkEndpoint, normaliseConfig, applyConfig, describeChanges, loadConfig, saveConfig, defaults, STORE_KEY, GPU_PRESETS, MAX_ENDPOINTS } from '../src/advsettings.mjs';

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

import { loadConfigState, UNREADABLE_MESSAGE, OFF_NOTE, privateLan } from '../src/advsettings.mjs';

test('own network means a literal private IPv4 address, never a host NAME that starts like one', () => {
  for (const url of ['http://10.evil.com', 'http://192.168.evil.com', 'http://172.16.evil.com', 'http://10.0.0.1.evil.com', 'http://10.evil.com:8080/x']) assert.equal(checkEndpoint(ep({ url })).ok, false, url);
  for (const h of ['10.evil.com', '192.168.evil.com', '172.20.x.com', '11.0.0.1', '172.15.0.1', '172.32.0.1', '192.169.0.1', '1.2.3', '']) assert.equal(privateLan(h), false, h);
  for (const h of ['10.0.0.1', '10.255.255.255', '192.168.0.1', '172.16.0.1', '172.31.255.255']) assert.equal(privateLan(h), true, h);
  assert.equal(checkEndpoint(ep({ url: 'http://[::1]:8080' })).ok, true);
  assert.equal(checkEndpoint(ep({ url: 'https://10.evil.com' })).ok, true);   // https to a name is fine, it is just not "own network"
  assert.equal(checkEndpoint(ep({ url: 'https://10.evil.com' })).warnings.length, 0);
});
test('paths with encoded ? # @ or a backslash are refused', () => {
  for (const url of ['https://x.example.com/a%3Fkey', 'https://x.example.com/a%3fb', 'https://x.example.com/a%23b', 'https://x.example.com/a%40b', 'https://x.example.com/a%5Cb', 'https://x.example.com/a%5cb', 'https://x.example.com\\evil', 'https://x.example.com/a\\b']) assert.equal(checkEndpoint(ep({ url })).ok, false, url);
});
test('names with control, bidi or line/paragraph separator characters are refused', () => {
  for (const c of ['\u0007', '\u007f', '\u0085', '\u202a', '\u202b', '\u202c', '\u202d', '\u202e', '\u2066', '\u2067', '\u2068', '\u2069', '\u2028', '\u2029']) assert.equal(checkEndpoint(ep({ name: 'My' + c + 'Modal' })).ok, false, JSON.stringify(c));
  assert.equal(checkEndpoint(ep({ name: 'Mon GPU 1' })).ok, true);
});
test('paths that look like secrets are refused (sk- segments, key= or token=)', () => {
  for (const url of ['https://x.example.com/sk-abc123', 'https://x.example.com/v1/SK-abc', 'https://x.example.com/a/key=abc', 'https://x.example.com/token=abc', 'https://x.example.com/a/api_key=1', 'https://x.example.com/a%2Fb/token%3Dabc']) assert.equal(checkEndpoint(ep({ url })).ok, false, url);
  for (const url of ['https://x.example.com/v1', 'https://x.example.com/ask-me', 'https://x.example.com/monkey']) assert.equal(checkEndpoint(ep({ url })).ok, true, url);
});
test('a stored text that cannot be read keeps the connection OFF and says why; absent or good text is unchanged', () => {
  const s = memory();
  assert.deepEqual(loadConfigState(s), { config: defaults(), unreadable: false });
  s.m.set(STORE_KEY, '{not json');
  const r = loadConfigState(s); assert.equal(r.unreadable, true); assert.deepEqual(r.config, { connectionsOff: true, endpoints: [] });
  s.m.set(STORE_KEY, JSON.stringify({ connectionsOff: false, endpoints: [ep({ url: 'https://x.example.com/?key=1' })] }));
  assert.equal(loadConfigState(s).config.connectionsOff, true);
  s.m.set(STORE_KEY, JSON.stringify({ connectionsOff: 'no' })); assert.equal(loadConfigState(s).unreadable, true);
  saveConfig(s, { connectionsOff: false, endpoints: [ep()] }); assert.deepEqual(loadConfigState(s), { config: { connectionsOff: false, endpoints: [ep()] }, unreadable: false });
  assert.deepEqual(loadConfigState({ getItem() { throw new Error('blocked'); } }), { config: defaults(), unreadable: false });
  assert.equal(UNREADABLE_MESSAGE, 'Saved settings could not be read; connection kept off until you apply new settings');
});
test('the OFF wording says the page\'s own calls stop while background renewal to the router may continue', () => {
  assert.match(OFF_NOTE, /own calls/); assert.match(OFF_NOTE, /background/); assert.match(OFF_NOTE, /may still continue/);
  assert.ok(describeChanges({ connectionsOff: false, endpoints: [] }, { connectionsOff: true, endpoints: [] })[0].includes(OFF_NOTE));
});

test('map downloads: blocked when the saved switch is OFF or the saved text cannot be read, open otherwise; a runtime setting overrides the saved text', () => {
  setConnectionsOffRuntime(null);
  const s = memory();
  assert.equal(mapDownloadBlocked(s), null, 'nothing saved: open');
  assert.equal(mapDownloadBlocked(null), null, 'no storage at all: open');
  saveConfig(s, { connectionsOff: true, endpoints: [] });
  assert.equal(mapDownloadBlocked(s), MAP_OFF_MESSAGE);
  saveConfig(s, { connectionsOff: false, endpoints: [] });
  assert.equal(mapDownloadBlocked(s), null);
  s.m.set(STORE_KEY, '{not json');
  assert.equal(mapDownloadBlocked(s), MAP_OFF_MESSAGE, 'unreadable saved text keeps it OFF');
  setConnectionsOffRuntime(false); assert.equal(mapDownloadBlocked(s), null, 'applied ON for this visit wins');
  setConnectionsOffRuntime(true); assert.equal(mapDownloadBlocked(memory()), MAP_OFF_MESSAGE, 'applied OFF for this visit wins');
  setConnectionsOffRuntime('yes'); assert.equal(mapDownloadBlocked(memory()), null, 'only exactly true means OFF');
  setConnectionsOffRuntime(null);
  assert.match(MAP_OFF_MESSAGE, /Map downloads are turned off/); assert.match(MAP_OFF_MESSAGE, /Settings > Advanced/); assert.ok(!/\.$/.test(MAP_OFF_MESSAGE));
});
test('the change list says map downloads stop too', () => {
  assert.match(describeChanges({ connectionsOff: false, endpoints: [] }, { connectionsOff: true, endpoints: [] })[0], /map downloads are blocked/);
});
test('free assets follow the same switch as map downloads, with their own line, and the change list names them', () => {
  setConnectionsOffRuntime(null);
  const s = memory();
  assert.equal(assetsBlocked(s), null); assert.equal(assetsBlocked(null), null);
  saveConfig(s, { connectionsOff: true, endpoints: [] }); assert.equal(assetsBlocked(s), ASSETS_OFF_MESSAGE);
  s.m.set(STORE_KEY, '{not json'); assert.equal(assetsBlocked(s), ASSETS_OFF_MESSAGE);
  setConnectionsOffRuntime(false); assert.equal(assetsBlocked(s), null);
  setConnectionsOffRuntime(true); assert.equal(assetsBlocked(memory()), ASSETS_OFF_MESSAGE);
  setConnectionsOffRuntime(null);
  assert.match(ASSETS_OFF_MESSAGE, /Free assets are turned off.*Settings > Advanced.*press Apply/);
  assert.match(describeChanges({ connectionsOff: false, endpoints: [] }, { connectionsOff: true, endpoints: [] })[0], /free assets are blocked/);
});
