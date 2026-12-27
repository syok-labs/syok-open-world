// Find a place by name: request building, the narrow query-string rule, one request per press and per second, kept answers, hostile answers
// and failure wording. No network: getBytes gets a stubbed fetch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkRequest, planPlaceSearch, hostFor, expectedTypes } from '../src/mapplan.mjs';
import { createPlaceSearch, readPhoton, cleanQuery, failureText, placeLabel, PHOTON, STORE_KEY, KEEP_MS, MAX_KEPT } from '../src/placesearch.mjs';
import { getBytes } from '../site/editor/mapload.js';

const enc = (v) => new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v));
const feature = (name, lon = 101.71, lat = 3.158, extra = {}) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { name, osm_key: 'tourism', osm_value: 'attraction', city: 'Kuala Lumpur', country: 'Malaysia', ...extra } });
const answer = (...features) => ({ type: 'FeatureCollection', features });
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };
// a searcher with its own clock: waiting moves the clock
function rig({ storage = memory(), reply = () => answer(feature('Petronas Towers')), t = 1_000_000 } = {}) {
  const r = { calls: [], waits: [], t, storage };
  r.search = createPlaceSearch({
    storage, now: () => r.t, wait: async (ms) => { r.waits.push(ms); r.t += ms; },
    getBytes: async (req) => { r.calls.push(req); return { bytes: enc(await reply(req)) }; },
  });
  return r;
}

test('the request is a plan for photon.komoot.io with limit 6 and English, and the words cannot add anything to it', () => {
  const req = planPlaceSearch('Jalan P. Ramlee & co?#/..//x=1 (吉隆坡)');
  assert.equal(checkRequest(req), null);
  assert.equal(hostFor(req.hostKey), 'photon.komoot.io');
  const u = new URL('https://photon.komoot.io' + req.path);
  assert.equal(u.pathname, '/api/');
  assert.deepEqual([...u.searchParams.keys()], ['q', 'limit', 'lang']);
  assert.equal(u.searchParams.get('q'), 'Jalan P. Ramlee & co?#/..//x=1 (吉隆坡)');
  assert.equal(u.searchParams.get('limit'), '6'); assert.equal(u.searchParams.get('lang'), 'en');
  assert.equal(u.hash, '');
  assert.deepEqual(expectedTypes(req), ['application/json']);
  assert.equal(checkRequest(planPlaceSearch('漢'.repeat(120))), null, 'the longest query still fits');
});
test('query strings are allowed for the search host in one shape only, and for no other host', () => {
  const bad = (hostKey, path) => assert.ok(checkRequest({ hostKey, path, maxBytes: 100 }), `${hostKey} ${path}`);
  for (const k of ['vector_ofm', 'terrain_aws', 'terrain_mapterhorn']) { bad(k, '/api/?q=a&limit=6&lang=en'); bad(k, '/planet?x=1'); }
  for (const p of ['/planet', '/api/', '/api/?q=&limit=6&lang=en', '/api/?q=a&limit=600&lang=en', '/api/?q=a&limit=6&lang=en&debug=1', '/api/?q=a&b&limit=6&lang=en', '/api/?q=a b&limit=6&lang=en', '/reverse?q=a&limit=6&lang=en', `/api/?q=${'a'.repeat(401)}&limit=6&lang=en`]) bad('search_photon', p);
});
test('cleanQuery: spaces, control and reordering characters and half characters are removed, and the length is bounded', () => {
  assert.equal(cleanQuery('  Kuala\n\t Lumpur \u202E \uD800 '), 'Kuala Lumpur');
  assert.equal([...cleanQuery('😀'.repeat(500))].length, 120);
  assert.equal(cleanQuery(null), '');
});
test('one press sends one request; a repeat, also in other capitals or after a reload, sends none', async () => {
  const r = rig();
  const a = await r.search.search('Petronas Towers');
  assert.equal(a.kept, false); assert.equal(a.places[0].name, 'Petronas Towers');
  const b = await r.search.search('  petronas   TOWERS ');
  assert.equal(b.kept, true); assert.deepEqual(b.places, a.places);
  const again = rig({ storage: r.storage });
  assert.equal((await again.search.search('Petronas Towers')).kept, true);
  assert.equal(r.calls.length, 1); assert.equal(again.calls.length, 0);
});
test('a press while a search is on its way is ignored, and requests are at least one second apart, also after a reload', async () => {
  let release;
  const r = rig({ reply: () => new Promise((go) => { release = () => go(answer(feature('A'))); }) });
  const first = r.search.search('aa');
  assert.equal(r.search.busy, true);
  assert.equal(await r.search.search('bb'), null);
  await new Promise((go) => setImmediate(go)); release(); await first;
  assert.equal(r.calls.length, 1);
  const next = rig({ storage: r.storage, t: r.t + 300 });
  await next.search.search('cc');
  assert.deepEqual(next.waits, [700]);
  next.t += 5000; await next.search.search('dd');
  assert.deepEqual(next.waits, [700], 'no wait after a long pause');
  const clock = rig({ storage: r.storage, t: 0 });   // a clock set back never makes the wait longer than one second
  await clock.search.search('ee');
  assert.deepEqual(clock.waits, [1000]);
});
test('kept answers: an empty answer counts, 30 days is the end, at most 100, and they work without storage', async () => {
  const none = rig({ reply: () => answer() });
  await none.search.search('nowhere'); assert.deepEqual(await none.search.search('nowhere'), { places: [], kept: true });
  none.t += KEEP_MS; await none.search.search('nowhere'); assert.equal(none.calls.length, 2);
  const many = rig();
  for (let i = 0; i < MAX_KEPT + 5; i++) await many.search.search('place ' + i);
  assert.equal(JSON.parse(many.storage.getItem(STORE_KEY)).items.length, MAX_KEPT);
  const full = rig({ storage: { getItem: () => null, setItem: () => { throw new Error('full'); } } });
  await full.search.search('xy'); assert.equal((await full.search.search('xy')).kept, true); assert.equal(full.calls.length, 1);
});
test('a broken or tampered store is not trusted', async () => {
  for (const text of ['{', 'null', '[1]', JSON.stringify({ v: 1, last: 'x', items: [null, { k: 'photon:kl', at: 999_999, places: [{ name: 'x', lat: 999, lon: 0 }] }] })]) {
    const storage = memory(); storage.setItem(STORE_KEY, text);
    const r = rig({ storage });
    assert.equal((await r.search.search('kl')).kept, false, text);
    assert.equal(r.calls.length, 1);
  }
});
test('too short a query sends nothing', async () => {
  const r = rig();
  for (const q of ['', ' ', 'a', '\u202E\u202E']) await assert.rejects(r.search.search(q), (e) => e.code === 'short');
  assert.equal(r.calls.length, 0);
});
test('a failure is not kept and not retried by itself', async () => {
  let n = 0;
  const r = rig({ reply: () => { n++; if (n === 1) throw Object.assign(new Error('unexpected status 429'), { status: 429 }); return answer(feature('A')); } });
  await assert.rejects(r.search.search('kl'), (e) => e.status === 429);
  assert.equal(r.calls.length, 1); assert.equal(r.search.busy, false);
  assert.equal((await r.search.search('kl')).kept, false); assert.equal(r.calls.length, 2);
});
test('the answer is read strictly', () => {
  for (const body of ['', '<html>', 'null', '[]', '{}', '{"features":{}}', JSON.stringify(answer(...Array(51).fill(feature('a'))))]) assert.throws(() => readPhoton(enc(body)), (e) => e.code === 'unreadable', body.slice(0, 40));
  assert.throws(() => readPhoton(new Uint8Array([0xff, 0xfe, 0x7b])), (e) => e.code === 'unreadable');
  const hostile = [null, 7, {}, feature('x', 'a', 3), feature('x', 101, 91), feature('x', 181, 3), feature('x', null, null), { geometry: { type: 'LineString', coordinates: [1, 2] }, properties: { name: 'x' } }, feature({ toString: 'x' }, 1, 1, { city: undefined }), feature('', 1, 1, { city: '' })];
  assert.throws(() => readPhoton(enc(answer(...hostile))), (e) => e.code === 'unreadable', 'features, none of them usable');
  const [p] = readPhoton(enc(answer(...hostile, feature('<img src=x onerror=alert(1)>\u202E' + 'y'.repeat(9000), 101, 3, { country: 5, city: ['a'] }))));
  assert.equal(p.name.length, 120); assert.ok(p.name.startsWith('<img src=x onerror=alert(1)> y'), 'kept as text, the page never reads it as HTML');
  assert.equal(p.city, ''); assert.equal(p.country, ''); assert.deepEqual(Object.keys(p), ['name', 'kind', 'city', 'country', 'lat', 'lon']);
  assert.equal(readPhoton(enc(answer(...Array.from({ length: 9 }, (_, i) => feature('n' + i))))).length, 6);
  const [house] = readPhoton(enc(answer(feature(undefined, 101, 3, { street: 'Jalan Ampang', housenumber: '12', osm_value: 'yes', type: 'house' }))));
  assert.equal(house.name, 'Jalan Ampang 12'); assert.equal(house.kind, 'house');
  assert.equal(placeLabel({ name: 'Kuala Lumpur', city: 'Kuala Lumpur', country: 'Malaysia' }), 'Kuala Lumpur, Malaysia');
});
test('through getBytes: the exact address and safe options; 429, a failure and a wrong type are said plainly and point to the offline ways', async (t) => {
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  const calls = [];
  const searcher = () => createPlaceSearch({ getBytes, storage: memory(), wait: async () => {} });
  globalThis.fetch = async (url, opts) => { calls.push([url, opts]); return new Response(JSON.stringify(answer(feature('A'))), { headers: { 'content-type': 'application/json;charset=utf-8' } }); };
  await searcher().search('Kuala Lumpur');
  assert.equal(calls[0][0], 'https://photon.komoot.io/api/?q=Kuala%20Lumpur&limit=6&lang=en');
  assert.equal(calls[0][1].method, 'GET'); assert.equal(calls[0][1].redirect, 'error'); assert.equal(calls[0][1].credentials, 'omit'); assert.equal(calls[0][1].referrerPolicy, 'no-referrer');
  const failed = async (reply) => { globalThis.fetch = reply; let err; await searcher().search('kl').catch((e) => { err = e; }); const text = failureText(err); assert.match(text, /Jump to a city/); assert.match(text, /latitude and longitude/); return text; };
  assert.match(await failed(async () => new Response('slow down', { status: 429 })), /too many requests.*wait some minutes/i);
  assert.match(await failed(async () => { throw new TypeError('Failed to fetch'); }), /did not work/);
  assert.match(await failed(async () => new Response('<p>', { headers: { 'content-type': 'text/html' } })), /did not work/);
  assert.match(await failed(async () => new Response('nonsense', { headers: { 'content-type': 'application/json' } })), /could not be read/);
  await failed(async () => new Response('x'.repeat(200_000), { headers: { 'content-type': 'application/json' } }));
  assert.match(failureText({ code: 'connections_off', message: 'Connections are off.' }), /^Connections are off\. .*Jump to a city/);
});
test('the box: no network call of its own, results as text only, nothing sent on typing, the credit, and only Photon (never Nominatim)', () => {
  const js = readFileSync(new URL('../site/editor/place-box.js', import.meta.url), 'utf8'), h = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
  assert.ok(!/\bfetch\b|XMLHttpRequest|innerHTML|insertAdjacentHTML|https?:/.test(js));
  assert.ok(!/addEventListener\('(input|keyup|change)'/.test(js));
  assert.match(h, /<details id="place-box" class="panel place-box">/);
  assert.equal(PHOTON.credit, 'Place search: Photon by komoot, © OpenStreetMap contributors (ODbL)');
  assert.match(h, /id="place-credit"/); assert.match(js, /getElementById\('place-credit'\)\.textContent = PHOTON\.credit/);
  assert.equal(PHOTON.plan, planPlaceSearch);
  assert.ok(!/nominatim/i.test(h + js));
});
