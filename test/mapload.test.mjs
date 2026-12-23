// Unit tests of site/editor/mapload.js with a stubbed fetch. No real network: globalThis.fetch is replaced in every test.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getBytes, loadArea, MAX_IN_FLIGHT } from '../site/editor/mapload.js';
import { planTileJson, planVectorTiles, planTerrain, hostFor } from '../src/mapplan.mjs';
import { areaBox } from '../src/mapbuild.mjs';
// the SAME module file the page loads (site/editor/src copy), so the runtime flag is the one mapload.js reads
import { setConnectionsOffRuntime, MAP_OFF_MESSAGE, STORE_KEY } from '../site/editor/src/advsettings.mjs';

const F = (n) => readFileSync(new URL(`./fixtures/map/${n}`, import.meta.url));
const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; });
const budget = () => ({ requests: 0, add() {} });
const req = (maxBytes = 1000) => ({ hostKey: 'vector_ofm', path: '/planet/x/14/1/2.pbf', maxBytes });
const reply = (body, headers = {}, status = 200) => new Response(body, { status, headers: { 'content-type': 'application/vnd.mapbox-vector-tile', ...headers } });
const streamOf = (chunks, headers = {}) => new Response(new ReadableStream({ start(c) { for (const k of chunks) c.enqueue(k); c.close(); } }), { status: 200, headers: { 'content-type': 'application/vnd.mapbox-vector-tile', ...headers } });

test('getBytes calls fetch once with the exact URL and the safe options', async () => {
  const calls = [];
  globalThis.fetch = async (url, opts) => { calls.push([url, opts]); return reply(new Uint8Array([1, 2, 3])); };
  const r = await getBytes(req(), budget());
  assert.deepEqual([...r.bytes], [1, 2, 3]);
  assert.equal(calls.length, 1);
  const [url, opts] = calls[0];
  assert.equal(url, `https://${hostFor('vector_ofm')}/planet/x/14/1/2.pbf`);
  assert.deepEqual({ ...opts, signal: undefined }, { method: 'GET', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', signal: undefined });
  assert.ok(opts.signal instanceof AbortSignal);
});

test('getBytes refuses a request that is not from the plan format, before any fetch', async () => {
  let n = 0; globalThis.fetch = async () => { n++; return reply(new Uint8Array(1)); };
  await assert.rejects(getBytes({ hostKey: 'evil', path: '/x', maxBytes: 10 }, budget()), /allowlist/);
  await assert.rejects(getBytes({ hostKey: 'vector_ofm', path: '/a/../b', maxBytes: 10 }, budget()), /\.\./);
  assert.equal(n, 0);
});

test('getBytes rejects on the headers: content-length above the limit, wrong type, bad status', async () => {
  globalThis.fetch = async () => reply(new Uint8Array(10), { 'content-length': '5000' });
  await assert.rejects(getBytes(req(1000), budget()), /5000 bytes, above the 1000 byte limit/);
  globalThis.fetch = async () => reply(new Uint8Array(10), { 'content-type': 'text/html' });
  await assert.rejects(getBytes(req(), budget()), /unexpected content type "text\/html"/);
  globalThis.fetch = async () => reply('no', {}, 500);
  await assert.rejects(getBytes(req(), budget()), (e) => /unexpected status 500/.test(e.message) && e.status === 500);
  globalThis.fetch = async () => reply('no', {}, 404);
  await assert.rejects(getBytes(req(), budget()), (e) => /404/.test(e.message) && e.status === 404);
});

test('getBytes stops a streamed body with no content-length at the limit', async () => {
  let cancelled = false;
  globalThis.fetch = async () => new Response(new ReadableStream({
    pull(c) { c.enqueue(new Uint8Array(400)); }, cancel() { cancelled = true; },
  }), { status: 200, headers: { 'content-type': 'application/vnd.mapbox-vector-tile' } });
  await assert.rejects(getBytes(req(1000), budget()), /limit/);
  assert.equal(cancelled, true, 'the read was cancelled, not left running');
});

test('getBytes joins chunks, and rejects an empty body', async () => {
  globalThis.fetch = async () => streamOf([new Uint8Array([1, 2]), new Uint8Array([3]), new Uint8Array([4, 5])]);
  assert.deepEqual([...(await getBytes(req(), budget())).bytes], [1, 2, 3, 4, 5]);
  globalThis.fetch = async () => streamOf([]);
  await assert.rejects(getBytes(req(), budget()), /empty/);
});

test('a Content-Encoding response ignores content-length (it counts compressed bytes) but the decoded size is still capped', async () => {
  globalThis.fetch = async () => streamOf([new Uint8Array(300)], { 'content-length': '10', 'content-encoding': 'gzip' });
  assert.equal((await getBytes(req(1000), budget())).bytes.length, 300);
  // a browser hides Content-Encoding from other-origin pages (found on the live site), so the same mismatch with no visible encoding header must also pass; only the cap applies
  globalThis.fetch = async () => streamOf([new Uint8Array(300)], { 'content-length': '10' });
  assert.equal((await getBytes(req(1000), budget())).bytes.length, 300);
  // a declared length above the limit is still refused on the header alone
  globalThis.fetch = async () => streamOf([new Uint8Array(300)], { 'content-length': '5000' });
  await assert.rejects(getBytes(req(1000), budget()), /byte limit/);
  // and with the encoding the decoded size is still limited
  globalThis.fetch = async () => streamOf([new Uint8Array(600), new Uint8Array(600)], { 'content-length': '10', 'content-encoding': 'br' });
  await assert.rejects(getBytes(req(1000), budget()), /limit/);
});

test('getBytes gives up after 15 seconds (mock timers) and says which host', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    globalThis.fetch = (url, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))));
    const p = getBytes(req(), budget());
    const assertion = assert.rejects(p, (e) => /did not answer within 15 seconds/.test(e.message) && e.message.includes(hostFor('vector_ofm')));
    await new Promise((r) => setImmediate(r));
    mock.timers.tick(14999);
    await new Promise((r) => setImmediate(r));
    mock.timers.tick(1);
    await assertion;
  } finally { mock.timers.reset(); }
});

test('a network failure is reported without the raw error', async () => {
  globalThis.fetch = async () => { throw new TypeError('secret internals'); };
  await assert.rejects(getBytes(req(), budget()), (e) => /could not reach/.test(e.message) && !/secret/.test(e.message));
});

test('at most MAX_IN_FLIGHT (4) requests are open at once, and all 10 finish', async () => {
  assert.equal(MAX_IN_FLIGHT, 4);
  let open = 0, peak = 0;
  globalThis.fetch = async () => { open++; peak = Math.max(peak, open); await new Promise((r) => setTimeout(r, 5)); open--; return reply(new Uint8Array([9])); };
  const res = await Promise.all(Array.from({ length: 10 }, () => getBytes(req(), budget())));
  assert.equal(res.length, 10);
  assert.equal(peak, 4);
});

function routedFetch(log, over = {}) {
  const tilejson = F('tilejson.json');
  return async (url, opts) => {
    log.push({ url, opts });
    const u = new URL(url);
    if (over[u.host]) return over[u.host](u);
    if (u.pathname === '/planet') return new Response(tilejson, { status: 200, headers: { 'content-type': 'application/json' } });
    if (u.pathname.endsWith('/14/12819/8048.pbf')) return reply(F('v14-12819-8048.mvt'));
    if (u.pathname.endsWith('/14/12819/8049.pbf')) return reply(F('v14-12819-8049.mvt'));
    if (u.pathname.endsWith('.webp')) return new Response(F('t12-3204-2012.webp'), { status: 200, headers: { 'content-type': 'image/webp' } });
    return new Response('no', { status: 404 });
  };
}

test('loadArea with fixtures: only plan URLs are fetched; no createImageBitmap in Node so the ground is flat with a note', async () => {
  assert.equal(typeof createImageBitmap, 'undefined', 'this test relies on Node having no createImageBitmap');
  const log = [];
  globalThis.fetch = routedFetch(log);
  const r = await loadArea({ lat: 3.139, lon: 101.6869, sideMetres: 500, clearOthers: true });
  assert.equal(r.op.op, 'load_map');
  assert.equal(r.op.terrain, undefined);
  assert.ok(r.op.buildings.length > 0 && r.op.roads.length > 0);
  assert.ok(r.notes.some((n) => /flat ground/.test(n)));
  assert.ok(r.notes.some((n) => /Mapterhorn/.test(n)) && r.notes.some((n) => /AWS/.test(n)), 'both terrain sources were tried');
  const allowed = new Set([hostFor('vector_ofm'), hostFor('terrain_mapterhorn'), hostFor('terrain_aws')]);
  for (const c of log) {
    assert.ok(c.url.startsWith('https://') && allowed.has(new URL(c.url).host), c.url);
    assert.equal(c.opts.method, 'GET'); assert.equal(c.opts.redirect, 'error'); assert.equal(c.opts.credentials, 'omit'); assert.equal(c.opts.referrerPolicy, 'no-referrer');
  }
  assert.equal(r.requests, log.length);
  assert.ok(r.op.credit.includes('OpenStreetMap contributors'));
});

test('loadArea: building tile failure is an error with a plain prefix; a TileJSON failure too; bad input makes no request', async () => {
  const log = [];
  globalThis.fetch = routedFetch(log, { [hostFor('vector_ofm')]: (u) => u.pathname === '/planet' ? new Response(F('tilejson.json'), { status: 200, headers: { 'content-type': 'application/json' } }) : new Response('x', { status: 500 }) });
  await assert.rejects(loadArea({ lat: 3.139, lon: 101.6869, sideMetres: 500 }), /^Error: could not load the building and road tiles: /);
  globalThis.fetch = routedFetch([], { [hostFor('vector_ofm')]: () => new Response('x', { status: 500 }) });
  await assert.rejects(loadArea({ lat: 3.139, lon: 101.6869, sideMetres: 500 }), /^Error: could not read the current map version: /);
  let n = 0; globalThis.fetch = async () => { n++; return new Response('x'); };
  await assert.rejects(loadArea({ lat: 99, lon: 0, sideMetres: 500 }));
  await assert.rejects(loadArea({ lat: 3.139, lon: 101.6869, sideMetres: 5 }));
  assert.equal(n, 0);
});

test('the plan helpers used by the loader name the same hosts the page CSP allows', () => {
  const box = areaBox({ lat: 3.139, lon: 101.6869, sideMetres: 500 });
  const urls = [planTileJson(), ...planVectorTiles(box, '20261220_080001_pt').requests, ...planTerrain(box, { provider: 'aws' }).requests];
  for (const r of urls) assert.ok(hostFor(r.hostKey));
});

// ---- Settings > Advanced "Turn off the connection" also blocks map tile and area downloads ----
const fakeStorage = (text) => ({ getItem: (k) => (k === STORE_KEY ? text : null), setItem() {} });
const withStorage = async (storage, fn) => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
  try { await fn(); } finally { if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage; setConnectionsOffRuntime(null); }
};
test('connections switched OFF (saved): loadArea and getBytes refuse with the clear message and code, and fetch is never called', async () => {
  let n = 0; globalThis.fetch = async () => { n++; return reply(new Uint8Array(1)); };
  await withStorage(fakeStorage(JSON.stringify({ connectionsOff: true, endpoints: [] })), async () => {
    await assert.rejects(loadArea({ lat: 3.139, lon: 101.6869, sideMetres: 500 }), (e) => e.message === MAP_OFF_MESSAGE && e.code === 'connections_off');
    await assert.rejects(getBytes(req(), budget()), (e) => e.message === MAP_OFF_MESSAGE && e.code === 'connections_off');
  });
  assert.equal(n, 0);
});
test('connections switched OFF for this visit only (runtime flag, nothing saved) blocks too; unreadable saved text blocks; ON lets the request through', async () => {
  let n = 0; globalThis.fetch = async () => { n++; return reply(new Uint8Array([7])); };
  await withStorage(fakeStorage(null), async () => {
    setConnectionsOffRuntime(true);
    await assert.rejects(getBytes(req(), budget()), /Map downloads are turned off/);
    setConnectionsOffRuntime(false);
    assert.deepEqual([...(await getBytes(req(), budget())).bytes], [7]);
  });
  await withStorage(fakeStorage('{broken'), async () => { await assert.rejects(getBytes(req(), budget()), /Map downloads are turned off/); });
  assert.equal(n, 1, 'only the one request made while ON reached fetch');
});
test('connections ON (saved) or nothing saved: map loading works as before', async () => {
  globalThis.fetch = async () => reply(new Uint8Array([1]));
  await withStorage(fakeStorage(JSON.stringify({ connectionsOff: false, endpoints: [] })), async () => { assert.equal((await getBytes(req(), budget())).bytes.length, 1); });
  await withStorage(fakeStorage(null), async () => { assert.equal((await getBytes(req(), budget())).bytes.length, 1); });
});
