import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/mapplan.mjs';
import { checkMapCredits } from '../src/geo.mjs';
import { createWorld } from '../src/world.mjs';

const klBox = { south: 3.135, north: 3.143, west: 101.683, east: 101.691 };      // about 0.9 km, Kuala Lumpur
const smallBox = { south: 3.137, north: 3.141, west: 101.685, east: 101.689 }; // 0.44 km, inside one z12 tile
const bigBox = { south: 3.1, north: 3.2, west: 101.6, east: 101.7 };             // about 123 km2
const VERSION = '20261220_080001_pt';
const throwsMsg = (fn, re) => assert.throws(fn, (e) => re.test(e.message));

test('hosts: bare names only, frozen, no scheme or path or port', () => {
  assert.ok(Object.isFrozen(M.HOSTS));
  for (const [k, h] of Object.entries(M.HOSTS)) { assert.match(h, /^[a-z0-9.-]+\.[a-z]{2,}$/, k); assert.ok(!/[:/?#@]/.test(h), k); }
  assert.deepEqual(Object.keys(M.HOSTS).sort(), ['aerial_pdok', 'search_photon', 'terrain_aws', 'terrain_mapterhorn', 'vector_ofm']); // updated: the Dutch aerial photo adds the PDOK host. updated: Find a place by name adds the place search host (Photon)
  assert.equal(M.METHOD, 'GET');
  assert.throws(() => { 'use strict'; M.HOSTS.evil = 'example.com'; });
});
test('hostFor: known keys only, including keys that exist on Object.prototype', () => {
  assert.equal(M.hostFor('vector_ofm'), 'tiles.openfreemap.org');
  for (const k of ['nope', '', 'constructor', '__proto__', 'toString']) throwsMsg(() => M.hostFor(k), /not on the allowlist/);
});

test('terrain plan: a small Kuala Lumpur box at Mapterhorn is one z12 tile, matching the tile checked live', () => {
  const p = M.planTerrain(smallBox);
  assert.equal(p.kind, 'terrain'); assert.equal(p.provider, 'mapterhorn'); assert.equal(p.tileSize, 512);
  assert.equal(p.zoom, 12);
  assert.deepEqual(p.tiles, [{ z: 12, x: 3204, y: 2012 }]);
  assert.deepEqual(p.requests, [{ hostKey: 'terrain_mapterhorn', path: '/12/3204/2012.webp', maxBytes: 524288 }]);
  assert.equal(p.maxTotalBytes, 524288);
  assert.deepEqual(p.sources, ['terrain_mapterhorn']);
});
test('terrain plan: AWS provider uses the terrarium path and 256 pixel tiles', () => {
  const p = M.planTerrain(klBox, { provider: 'aws', zoom: 14 });
  assert.equal(p.tileSize, 256); assert.equal(p.zoom, 14);
  assert.ok(p.requests.length >= 1);
  for (const [i, r] of p.requests.entries()) {
    assert.equal(r.hostKey, 'terrain_aws');
    assert.equal(r.path, `/terrarium/14/${p.tiles[i].x}/${p.tiles[i].y}.png`);
  }
  assert.ok(p.requests.some((r) => r.path === '/terrarium/14/12819/8049.png'), 'the tile checked live over Kuala Lumpur is included');
});
test('terrain plan: a request never holds a scheme, a host, a query or a fragment, and the plan is frozen', () => {
  for (const prov of ['mapterhorn', 'aws']) {
    const p = M.planTerrain(klBox, { provider: prov, zoom: 11 });
    assert.ok(Object.isFrozen(p) && Object.isFrozen(p.requests[0]));
    const text = JSON.stringify(p.requests);
    assert.ok(!/:\/\/|https?|\.com|\.org|amazonaws|\?|#/.test(text), text);
    for (const r of p.requests) { assert.deepEqual(Object.keys(r).sort(), ['hostKey', 'maxBytes', 'path']); assert.equal(M.checkRequest(r), null); }
  }
});
test('terrain plan: zoom follows the wanted cell size and stays inside the provider limits', () => {
  assert.equal(M.planTerrain(klBox, { cell: 10 }).zoom, 12);                    // capped at the global Mapterhorn zoom
  assert.ok(M.planTerrain(klBox, { provider: 'aws', cell: 100 }).zoom < M.planTerrain(klBox, { provider: 'aws', cell: 10 }).zoom);
  assert.equal(M.planTerrain(klBox, { provider: 'aws', cell: 0.01 }).zoom, 15);
  assert.equal(M.planTerrain(klBox, { zoom: 15 }).zoom, 15);                    // a caller may ask above 12 for Mapterhorn
});
test('terrain plan: bad input is refused with plain messages', () => {
  throwsMsg(() => M.planTerrain(bigBox), /km2, above the 1 km2 limit/);
  throwsMsg(() => M.planTerrain({ south: 1, north: 0, west: 0, east: 1 }), /south must be less than north/);
  throwsMsg(() => M.planTerrain(null), /not an object/);
  throwsMsg(() => M.planTerrain(klBox, { provider: 'google' }), /unknown terrain provider/);
  throwsMsg(() => M.planTerrain(klBox, { zoom: 16 }), /zoom must be an integer/);
  throwsMsg(() => M.planTerrain(klBox, { zoom: 1.5 }), /zoom must be an integer/);
  throwsMsg(() => M.planTerrain(klBox, { maxTiles: 0 }), /maxTiles/);
  throwsMsg(() => M.planTerrain(klBox, { maxTiles: 17 }), /maxTiles/);
  throwsMsg(() => M.planTerrain(klBox, { cell: -1 }), /cell must be a positive number/);
  throwsMsg(() => M.planTerrain({ ...klBox, north: 86, south: 85.5 }), /latitude/);
});
test('terrain plan: the tile cap is enforced, and the box area cap cannot be raised past the geo hard limit', () => {
  throwsMsg(() => M.planTerrain(klBox, { provider: 'aws', zoom: 15, maxTiles: 1 }), /above the limit of 1/);
  throwsMsg(() => M.planTerrain(klBox, { maxAreaKm2: 26 }), /maxAreaKm2 must be above 0 and at most 25/);
  const wide = { south: 3.1, north: 3.12, west: 101.6, east: 101.72 };           // about 29 km2, above the 25 km2 hard limit
  throwsMsg(() => M.planTerrain(wide, { maxAreaKm2: 25 }), /above the 25 km2 limit/);
});
test('coarserPlan: one zoom lower, same box, same rules; refuses below zero', () => {
  const p = M.planTerrain(smallBox, { zoom: 12 }), c = M.coarserPlan(p);
  assert.equal(c.zoom, 11); assert.deepEqual(c.bbox, p.bbox);
  assert.equal(c.requests[0].path, '/11/1602/1006.webp');
  assert.equal(M.coarserPlan(M.planTerrain(klBox, { zoom: 1 })).zoom, 0);
  throwsMsg(() => M.coarserPlan(M.planTerrain(klBox, { zoom: 0 })), /no coarser plan/);
  throwsMsg(() => M.coarserPlan({ kind: 'vector' }), /not a terrain plan/);
  throwsMsg(() => M.coarserPlan(null), /not a terrain plan/);
});

test('vector plan: TileJSON request, version parsing, and z14 tile paths for Kuala Lumpur', () => {
  assert.deepEqual(M.planTileJson(), { hostKey: 'vector_ofm', path: '/planet', maxBytes: 65536 });
  const tj = { tiles: [`https://tiles.openfreemap.org/planet/${VERSION}/{z}/{x}/{y}.pbf`] };
  assert.equal(M.versionFromTileJson(tj), VERSION);
  const p = M.planVectorTiles(klBox, VERSION);
  assert.equal(p.kind, 'vector'); assert.equal(p.zoom, 14); assert.deepEqual(p.sources, ['osm_ofm']);
  assert.ok(p.requests.some((r) => r.path === `/planet/${VERSION}/14/12819/8049.pbf`));
  for (const r of p.requests) { assert.equal(r.hostKey, 'vector_ofm'); assert.equal(r.maxBytes, 3145728 /* updated from 1048576: the tile with the middle of Paris is 1.1 MB, and that place could not be loaded */); assert.equal(M.checkRequest(r), null); }
  assert.ok(!/https?|:\/\//.test(JSON.stringify(p.requests)));
  assert.equal(p.maxTotalBytes, p.requests.length * 3145728);
});
test('vector plan: a hostile or malformed TileJSON cannot change the host or smuggle a path', () => {
  const bad = [
    null, {}, { tiles: [] }, { tiles: [5] },
    { tiles: ['https://evil.example/planet/20261220_080001_pt/{z}/{x}/{y}.pbf?x=1'] },
    { tiles: ['https://tiles.openfreemap.org/planet/../../20261220_080001_pt/{z}/{x}/{y}.pbf'] },
    { tiles: ['https://tiles.openfreemap.org/planet/2026122_080001_pt/{z}/{x}/{y}.pbf'] },
  ];
  for (const tj of bad) throwsMsg(() => M.versionFromTileJson(tj), /expected shape/);
  // a different host with a valid-looking version still yields only the version token, never the host
  assert.equal(M.versionFromTileJson({ tiles: [`https://evil.example/planet/${VERSION}/{z}/{x}/{y}.pbf`] }), VERSION);
  for (const v of ['', '../x', '20261220_080001', '20261220_080001_pt/../..', '20261220_080001_pt?a', 5, null, undefined, '20261220_080001_PT']) throwsMsg(() => M.planVectorTiles(klBox, v), /version must look like/);
});
test('vector plan: tile cap and box cap', () => {
  throwsMsg(() => M.planVectorTiles(bigBox, VERSION), /km2/);
  throwsMsg(() => M.planVectorTiles({ south: 3.0, north: 3.04, west: 101.6, east: 101.64 }, VERSION, { maxAreaKm2: 25, maxTiles: 1 }), /above the limit of 1/);
});

test('checkRequest: strict shape, allowlisted key, safe path, byte cap', () => {
  const ok = { hostKey: 'terrain_aws', path: '/terrarium/1/0/0.png', maxBytes: 1000 };
  assert.equal(M.checkRequest(ok), null);
  assert.match(M.checkRequest({ ...ok, extra: 1 }), /exactly hostKey, path and maxBytes/);
  assert.match(M.checkRequest({ hostKey: 'terrain_aws', path: '/a' }), /exactly/);
  assert.match(M.checkRequest({ ...ok, method: 'POST' }), /exactly/);
  assert.match(M.checkRequest({ ...ok, hostKey: 'evil' }), /allowlist/);
  assert.match(M.checkRequest({ ...ok, hostKey: 'constructor' }), /allowlist/);
  for (const path of ['a/b', '', '//evil.example/x', '/a/../b', '/a//b', '/a?b=1', '/a#b', '/a b', 'https://x.org/a', '/a\\b', '/%2e%2e/x', 5, null]) assert.match(M.checkRequest({ ...ok, path }), /path must/, String(path));
  for (const maxBytes of [0, -1, 1.5, NaN, Infinity, '10', 3145729]) assert.match(M.checkRequest({ ...ok, maxBytes }), /maxBytes/, String(maxBytes));
  assert.equal(M.checkRequest(null), 'request is not an object');
});

test('checkPlan: accepts real plans, rejects tampered ones', () => {
  const p = M.planTerrain(klBox);
  assert.deepEqual(M.checkPlan(p), []);
  assert.deepEqual(M.checkPlan(M.planVectorTiles(klBox, VERSION)), []);
  assert.deepEqual(M.checkPlan({ ...p, requests: [{ hostKey: 'evil', path: '/x', maxBytes: 5 }] }), ['request 0: host key "evil" is not on the allowlist']);
  assert.match(M.checkPlan({ ...p, sources: [] })[0], /no data source/);
  assert.match(M.checkPlan({ requests: 'x' })[0], /no requests/);
  assert.match(M.checkPlan(null)[0], /no requests/);
  const many = Array.from({ length: 40 }, (_, i) => ({ hostKey: 'vector_ofm', path: `/planet/${VERSION}/14/1/${i}.pbf`, maxBytes: 1048576 }));
  const errs = M.checkPlan({ requests: many, sources: ['osm_ofm'] });
  assert.ok(errs.some((e) => /above 17/.test(e)) && errs.some((e) => /above 33554432/.test(e)), errs.join('|'));
});

test('checkResponse: status, type, declared size and received size', () => {
  const req = { hostKey: 'terrain_mapterhorn', path: '/12/3204/2012.webp', maxBytes: 524288 };
  const good = { status: 200, contentType: 'image/webp', contentLength: 100698, receivedBytes: 100698 };
  assert.equal(M.checkResponse(req, good), null);
  assert.equal(M.checkResponse(req, { status: 200, contentType: 'IMAGE/WEBP; charset=x' }), null, 'headers-only call, mixed case, parameters ignored');
  assert.equal(M.checkResponse(req, { status: 200, contentType: 'image/webp', contentLength: null, receivedBytes: 10 }), null, 'missing content-length is allowed, the received count decides');
  assert.equal(M.checkResponse(req, { ...good, status: 404, contentType: 'text/plain' }), 'tile not found (404)');
  assert.match(M.checkResponse(req, { ...good, status: 500 }), /unexpected status 500/);
  assert.match(M.checkResponse(req, { ...good, status: 304 }), /unexpected status/);
  assert.match(M.checkResponse(req, { ...good, contentType: 'text/html' }), /unexpected content type/);
  assert.match(M.checkResponse(req, { ...good, contentType: undefined }), /unexpected content type/);
  assert.match(M.checkResponse(req, { ...good, contentType: 'image/png' }), /unexpected content type/);
  assert.match(M.checkResponse(req, { ...good, contentLength: 524289 }), /above the 524288 byte limit/);
  assert.equal(M.checkResponse(req, { ...good, contentLength: 524288, receivedBytes: 524288 }), null, 'exactly at the limit passes');
  assert.match(M.checkResponse(req, { ...good, contentLength: -1 }), /whole number/);
  assert.match(M.checkResponse(req, { ...good, contentLength: 1.5 }), /whole number/);
  assert.match(M.checkResponse(req, { ...good, receivedBytes: 524289 }), /above the 524288 byte limit/);
  assert.match(M.checkResponse(req, { ...good, receivedBytes: 0 }), /empty/);
  assert.match(M.checkResponse(req, { ...good, contentLength: 50, receivedBytes: 60 }), /more bytes than the content length/);
  assert.match(M.checkResponse(req, { ...good, receivedBytes: NaN }), /whole number/);
  assert.match(M.checkResponse(req, null), /missing/);
  assert.match(M.checkResponse({ ...req, hostKey: 'evil' }), /allowlist/);
});
test('checkResponse: each kind of request expects its own content type', () => {
  const png = { hostKey: 'terrain_aws', path: '/terrarium/1/0/0.png', maxBytes: 1000 };
  const pbf = { hostKey: 'vector_ofm', path: `/planet/${VERSION}/14/1/1.pbf`, maxBytes: 1000 };
  const tj = M.planTileJson();
  assert.equal(M.checkResponse(png, { status: 200, contentType: 'image/png' }), null);
  assert.match(M.checkResponse(png, { status: 200, contentType: 'image/webp' }), /content type/);
  assert.equal(M.checkResponse(pbf, { status: 200, contentType: 'application/vnd.mapbox-vector-tile' }), null);
  assert.match(M.checkResponse(pbf, { status: 200, contentType: 'text/html' }), /content type/);
  assert.equal(M.checkResponse(tj, { status: 200, contentType: 'application/json' }), null);
  assert.match(M.checkResponse(tj, { status: 200, contentType: 'text/html' }), /content type/);
  assert.deepEqual(M.expectedTypes(png), ['image/png']);
});
test('makeByteLimiter: counts chunks and throws the moment the limit is passed', () => {
  const l = M.makeByteLimiter(10);
  assert.equal(l.add(4), 4); assert.equal(l.add(6), 10); assert.equal(l.total, 10);
  throwsMsg(() => l.add(1), /passed the 10 byte limit/);
  throwsMsg(() => l.add(-1), /whole number/);
  throwsMsg(() => l.add(1.5), /whole number/);
  throwsMsg(() => M.makeByteLimiter(0), /maxBytes/);
  throwsMsg(() => M.makeByteLimiter(2 ** 30), /maxBytes/);
});

test('credits: every source has a line; a plan\'s credit text passes its own check and a trimmed one fails', () => {
  for (const s of Object.keys(M.CREDIT_SOURCES)) assert.deepEqual(M.checkCreditCovers(M.CREDIT_SOURCES[s].text, [s]), [], s);
  const terrain = M.planTerrain(klBox), vector = M.planVectorTiles(klBox, VERSION);
  const credit = M.creditFor([...terrain.sources, ...vector.sources]);
  assert.deepEqual(M.checkPlanCredit(terrain, credit), []);
  assert.deepEqual(M.checkPlanCredit(vector, credit), []);
  assert.match(credit, /OpenStreetMap contributors/); assert.match(credit, /ODbL/); assert.match(credit, /Mapterhorn/);
  assert.ok(M.checkPlanCredit(vector, 'Map data').length >= 4);
  assert.ok(M.checkPlanCredit(terrain, 'OpenStreetMap contributors ODbL').some((e) => /Mapterhorn/.test(e)));
  assert.ok(M.checkPlanCredit(vector, credit.replace('ODbL', 'licence')).some((e) => /ODbL/.test(e)));
  assert.deepEqual(M.checkCreditCovers('', ['osm_ofm']), ['credit line is empty']);
  assert.deepEqual(M.checkCreditCovers('   ', ['osm_ofm']), ['credit line is empty']);
  assert.deepEqual(M.checkCreditCovers(null, ['osm_ofm']), ['credit line is empty']);
  assert.match(M.checkCreditCovers('x', ['nope'])[0], /unknown data source/);
  assert.match(M.checkCreditCovers('x', ['constructor'])[0], /unknown data source/);
  throwsMsg(() => M.creditFor([]), /non-empty/);
  throwsMsg(() => M.creditFor(['nope']), /unknown data source/);
  assert.equal(M.creditFor(['geonames', 'geonames']), M.CREDIT_SOURCES.geonames.text, 'a source is credited once');
});
test('credits: the saved text satisfies the world-file rule in src/geo.mjs for a map_data layer', () => {
  const w = createWorld();
  w.layers.build.label = 'map_data';
  w.layers.build.credit = M.creditFor(['osm_ofm']);
  assert.deepEqual(checkMapCredits(w), []);
  w.layers.build.credit = '';
  assert.equal(checkMapCredits(w).length, 1);
});
test('credit text contains no scheme, so the saved line cannot be mistaken for a fetch address', () => {
  for (const s of Object.values(M.CREDIT_SOURCES).filter((x) => !x.text.includes('creativecommons'))) assert.ok(!/https?:\/\//.test(s.text), s.text);
});

/* The rules docs/phase3-map-loading.md proposes for test/site.test.mjs, checked here against sample module text,
   so the proposal is shown to catch the mistakes it is meant to catch before any site file exists. */
const FETCH_CALL = /\bfetch\s*\(/g;
const RULES = (text) => {
  const errs = [];
  if ((text.match(FETCH_CALL) || []).length !== 1) errs.push('exactly one fetch call');
  if (/XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|import\s*\(/.test(text)) errs.push('forbidden network API');
  if ((text.match(/['"`]https:\/\/['"`]/g) || []).length !== 1) errs.push('exactly one scheme constant');
  if (/http:\/\//.test(text)) errs.push('http scheme');
  if (!/method:\s*'GET'/.test(text)) errs.push('GET only');
  if (!/redirect:\s*'error'/.test(text) || !/credentials:\s*'omit'/.test(text) || !/referrerPolicy:\s*'no-referrer'/.test(text)) errs.push('fetch options');
  if (!/checkRequest\(/.test(text) || !/checkResponse\(/.test(text)) errs.push('guards used');
  if (/fetch\s*\(\s*(?!url\b)/.test(text)) errs.push('fetch must be called with the single built url');
  return errs;
};
const GOOD = `import { HOSTS, checkRequest, checkResponse } from './mapplan.mjs';
const SCHEME = 'https://';
export async function load(req) { const e = checkRequest(req); if (e) throw new Error(e);
  const url = SCHEME + HOSTS[req.hostKey] + req.path;
  const r = await fetch(url, { method: 'GET', redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', signal });
  const bad = checkResponse(req, { status: r.status }); return bad; }`;
test('proposed site rules: the model fetch wrapper passes, and each kind of mistake is caught', () => {
  assert.deepEqual(RULES(GOOD), []);
  assert.ok(RULES(GOOD.replace("method: 'GET'", "method: 'POST'")).includes('GET only'));
  assert.ok(RULES(GOOD + '\nfetch(url);').includes('exactly one fetch call'));
  assert.ok(RULES(GOOD.replace("'https://'", "'http://'")).length > 0);
  assert.ok(RULES(GOOD.replace("redirect: 'error', ", '')).includes('fetch options'));
  assert.ok(RULES(GOOD.replace('checkResponse(', 'skip(')).includes('guards used'));
  assert.ok(RULES(GOOD + "\nnew WebSocket('x')").includes('forbidden network API'));
  assert.ok(RULES(GOOD.replace('fetch(url,', "fetch('x' + url,")).includes('fetch must be called with the single built url'));
  assert.ok(RULES(GOOD + "\nconst two = 'https://';").includes('exactly one scheme constant'));
  assert.ok(RULES('const a = 1;').length > 0);
});
