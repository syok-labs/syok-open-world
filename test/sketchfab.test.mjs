// Free models from Sketchfab (src/sketchfab.mjs). No network: the request function and the storage are stand-ins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as sf from '../src/sketchfab.mjs';
import { validateModelItem, checkPlaceModel, MAX_MODEL_BYTES, MAX_TRIANGLES, parseGlb } from '../src/glbimport.mjs';
import { collectCredits } from '../src/geo.mjs';
import { thingSize, MANY_SHARP } from '../src/polyhaven.mjs';
import { noticeFor, worldToFragment, fragmentToWorld, MODEL_NOTICE } from '../src/share.mjs';
import { checkWorld } from '../src/worldcheck.mjs';
import { buildBundle, readBundle } from '../src/worldbundle.mjs';
import { createWorld, loadWorld, saveWorld } from '../src/world.mjs';
import { texturedGlb } from './helpers/textured-glb.mjs';

const ID = 'a'.repeat(32), ID2 = 'b'.repeat(32), TOKEN = 'SECRETtoken0123456789';
const STATE = '0123456789abcdef0123456789abcdef';
const ORIGIN = { from: 'sketchfab', id: ID, author: 'Ann Maker', licence: 'by', name: 'Old Chair' };
const LINE = `Old Chair by Ann Maker, CC BY 4.0, https://sketchfab.com/3d-models/${ID}`;
const result = (over = {}) => ({
  uid: ID, name: 'Old Chair', viewerUrl: `https://sketchfab.com/3d-models/old-chair-${ID}`, faceCount: 12, isAgeRestricted: false,
  license: { label: 'CC Attribution' }, user: { username: 'ann', displayName: 'Ann Maker' }, tags: [{ slug: 'chair', name: 'chair' }],
  thumbnails: { images: [{ url: 'https://media.sketchfab.com/a.jpg', width: 64 }, { url: 'https://media.sketchfab.com/b.jpg', width: 256 }] },
  archives: { glb: { size: 2000, faceCount: 12 } }, ...over,
});
const parse = (over, licence = 'by') => sf.parseResults({ results: [result(over)] }, licence);

test('the tab is off until the one client ID is filled in', () => {
  assert.equal(sf.CLIENT_ID, '');
  assert.equal(sf.isReady(), false);
  assert.match(readFileSync(new URL('../src/sketchfab.mjs', import.meta.url), 'utf8'), /^export const CLIENT_ID = '';$/m);
});

test('one search for each licence, with the words encoded', () => {
  assert.equal(sf.searchUrl(' a table & chair ', 'by'), 'https://api.sketchfab.com/v3/search?type=models&q=a%20table%20%26%20chair&downloadable=true&count=24&license=by');
  assert.match(sf.searchUrl('x', 'cc0'), /license=cc0$/);
  assert.throws(() => sf.searchUrl('x', 'by-nc'));
});

test('a result becomes an entry with its author, licence, link and picture', () => {
  assert.deepEqual(parse({}), [{ id: ID, name: 'Old Chair', author: 'Ann Maker', licence: 'by', thumb: 'https://media.sketchfab.com/b.jpg', page: `https://sketchfab.com/3d-models/old-chair-${ID}`, bytes: 2000, triangles: 12, tooBig: false }]);
  assert.equal(parse({ license: { label: 'CC0 Public Domain' } }, 'cc0')[0].licence, 'cc0');
  assert.equal(parse({ viewerUrl: 'https://evil.example/x', thumbnails: { images: [{ url: 'https://evil.example/x.jpg', width: 256 }] } })[0].page, `https://sketchfab.com/3d-models/${ID}`);
  assert.equal(parse({ thumbnails: { images: [{ url: 'https://evil.example/x.jpg', width: 256 }] } })[0].thumb, '');
  assert.equal(sf.parseResults({}, 'by'), null);
});

test('age-restricted, NoAI, other licences and models without a .glb are left out', () => {
  assert.deepEqual(parse({ isAgeRestricted: true }), []);
  assert.deepEqual(parse({ isAgeRestricted: undefined }), [], 'not said is not the same as no');
  for (const tag of ['noai', 'NoAI', 'no-ai', 'No-AI', 'NO_AI', 'No AI']) {
    assert.deepEqual(parse({ tags: [{ slug: tag }] }), [], tag);
    assert.deepEqual(parse({ tags: [{ slug: 'x', name: tag }] }), [], `${tag} as a name`);
  }
  assert.equal(parse({ tags: [{ slug: 'nail' }] }).length, 1);
  assert.deepEqual(parse({ tags: undefined }), [], 'without its tags it cannot be checked');
  for (const label of ['CC Attribution-NonCommercial', 'CC Attribution-ShareAlike', 'CC Attribution-NoDerivs', 'Standard', 'Editorial', undefined]) assert.deepEqual(parse({ license: { label } }), [], String(label));
  assert.deepEqual(parse({ license: { label: 'CC0 Public Domain' } }, 'by'), [], 'not the licence that was asked');
  assert.deepEqual(parse({ archives: { gltf: {} } }), []);
  assert.deepEqual(parse({ uid: '../x' }), []);
  assert.deepEqual(parse({ user: {} }), [], 'nobody to credit');
});

test('models over the import limits are marked too big', () => {
  const big = (glb) => parse({ archives: { glb } })[0].tooBig;
  assert.equal(big({ size: MAX_MODEL_BYTES, faceCount: MAX_TRIANGLES }), false);
  assert.equal(big({ size: MAX_MODEL_BYTES + 1, faceCount: 1 }), true);
  assert.equal(big({ size: 1, faceCount: MAX_TRIANGLES + 1 }), true);
});

test('the two searches are taken in turn, each model once', () => {
  const e = (id) => ({ id });
  assert.deepEqual(sf.mergeResults([e(1), e(2), e(3)], [e(4), e(1)]).map((x) => x.id), [1, 4, 2, 3]);
  assert.deepEqual(sf.mergeResults([], []), []);
});

test('the sign-in address carries a fresh state', () => {
  const s = sf.newState((n) => new Uint8Array(n).fill(171));
  assert.equal(s, 'ab'.repeat(16));
  assert.equal(sf.authorizeUrl(s, 'ID 1'), `https://sketchfab.com/oauth2/authorize/?state=${s}&response_type=token&client_id=ID%201&approval_prompt=auto`);
});

test('what comes back counts only with the state that was sent; a refusal always says the same', () => {
  const good = `#access_token=${TOKEN}&expires_in=100&state=${STATE}&token_type=Bearer`;
  assert.deepEqual(sf.readReturn(good, STATE, 1000), { ok: true, token: TOKEN, expires: 101000 });
  const refused = { ok: false, message: sf.MESSAGES.refused };
  for (const [fragment, state] of [
    [good, 'f'.repeat(32)], [good.replace(`&state=${STATE}`, ''), STATE], [good, null], [good, ''],
    [`#error=access_denied&state=${STATE}`, STATE], [`${good}&error=x`, STATE], [`#access_token=&expires_in=100&state=${STATE}`, STATE],
    [`#access_token=a%20b c&expires_in=100&state=${STATE}`, STATE], [`#access_token=${TOKEN}&state=${STATE}`, STATE], [undefined, STATE],
  ]) assert.deepEqual(sf.readReturn(fragment, state), refused, String(fragment));
});

test('a file is taken only from a host ending in .sketchfab.com or the one storage host', () => {
  for (const ok of ['https://media.sketchfab.com/a.glb?sig=1', 'https://a.b.sketchfab.com/x', 'https://sketchfab-prod-media.s3.amazonaws.com/a.glb?X-Amz=1']) assert.ok(sf.allowedDownloadUrl(ok), ok);
  for (const bad of ['http://media.sketchfab.com/a', 'https://sketchfab.com.evil.com/a', 'https://evilsketchfab.com/a', 'https://other.s3.amazonaws.com/a',
    'https://x.sketchfab-prod-media.s3.amazonaws.com/a', 'https://media.sketchfab.com:8443/a', 'https://u:p@media.sketchfab.com/a', 'https://sketchfab.com/a', '/a', null]) assert.ok(!sf.allowedDownloadUrl(bad), String(bad));
  assert.equal(sf.hostRefusedText('https://evil.example/a?key=SECRET'), 'Sketchfab sent the download to evil.example, which this page does not trust, so nothing was downloaded.');
});

test('plain sentences for 401, 403, 404, 429 and anything else', () => {
  assert.match(sf.statusText(401), /sign in again/);
  assert.match(sf.statusText(403), /does not allow your account/);
  assert.match(sf.statusText(404), /no longer has/);
  assert.match(sf.statusText(429), /busy/);
  assert.match(sf.statusText(500), /did not answer properly/);
  assert.match(sf.MESSAGES.offline, /could not be reached/);
});

// ---- the service with stand-ins ----
const glbBytes = texturedGlb({ width: 1, height: 1 });
function world1({ status = 200, fileStatus = 200, url = 'https://media.sketchfab.com/m.glb?sig=1', size = glbBytes.length, offline = false, throwText = false } = {}) {
  const asked = [];
  let kept = JSON.stringify({ token: TOKEN, expires: 10_000 });
  const get = async (address, init) => {
    asked.push({ address, init });
    if (offline) throw new Error(throwText ? `failed with ${init.headers?.Authorization}` : 'no network');
    const json = (body, s) => ({ ok: s === 200, status: s, url: address, json: async () => body, arrayBuffer: async () => new ArrayBuffer(0) });
    if (address.includes('/download')) return json({ glb: { url, size, expires: 300 } }, status);
    if (address.includes('/v3/search')) return json({ results: [result(address.includes('cc0') ? { uid: ID2, license: { label: 'CC0 Public Domain' } } : {})] }, status);
    return { ok: fileStatus === 200, status: fileStatus, url: address, arrayBuffer: async () => glbBytes.slice().buffer };
  };
  const service = sf.createSketchfab({ get, keepGet: async () => kept, keepPut: async (t) => { kept = t; return true; }, keepRemove: async () => { kept = null; }, now: () => 5000 });
  return { service, asked, kept: () => kept };
}

test('a search asks both licences without any sign-in', async () => {
  const w = world1();
  const r = await w.service.search('chair');
  assert.equal(r.ok, true);
  assert.deepEqual(r.entries.map((e) => [e.id, e.licence]), [[ID, 'by'], [ID2, 'cc0']]);
  assert.equal(w.asked.length, 2);
  assert.ok(w.asked.every((a) => !a.init.headers && a.init.credentials === 'omit' && !a.address.includes(TOKEN)));
});

test('the token goes to api.sketchfab.com only, and the credit is written into the file', async () => {
  const w = world1();
  const r = await w.service.model(ORIGIN);
  assert.equal(r.ok, true, r.message);
  assert.equal(w.asked.length, 2);
  assert.equal(w.asked[0].address, `https://api.sketchfab.com/v3/models/${ID}/download`);
  assert.equal(w.asked[0].init.headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(w.asked[0].init.redirect, 'error');
  assert.equal(w.asked[1].init.headers, undefined);
  const { asset } = parseGlb(r.glb).json;
  assert.equal(asset.copyright, LINE);
  assert.deepEqual(sf.readStamp(r.glb), ORIGIN);
  assert.ok(!Buffer.from(r.glb).includes(TOKEN));
  assert.deepEqual((await world1().service.model(ORIGIN)).glb, r.glb, 'the same file gives the same bytes, so the same id');
  assert.equal(sf.readStamp(glbBytes), null);
  assert.equal(sf.readStamp(sf.stampCredit(glbBytes, { ...ORIGIN, licence: 'nc' })), null);
});

test('failures say a plain sentence that never holds the token', async () => {
  const cases = [
    [{ status: 401 }, /sign in again/], [{ status: 403 }, /does not allow/], [{ status: 404 }, /no longer has/], [{ status: 429 }, /busy/],
    [{ offline: true, throwText: true }, /could not be reached/], [{ url: 'https://evil.example/x?t=1' }, /evil\.example/],
    [{ size: MAX_MODEL_BYTES + 1 }, /too large/], [{ fileStatus: 403 }, /does not allow/],
  ];
  for (const [options, expected] of cases) {
    const w = world1(options), r = await w.service.model(ORIGIN);
    assert.equal(r.ok, false);
    assert.match(r.message, expected);
    assert.ok(!r.message.includes(TOKEN), r.message);
    if (options.url || options.size) assert.equal(w.asked.length, 1, 'the file is not asked for');
  }
  const w = world1({ status: 401 });
  await w.service.model(ORIGIN);
  assert.equal(w.kept(), null, 'a sign-in that ended is forgotten');
});

test('connect keeps the token, disconnect forgets it, an old one does not count', async () => {
  const w = world1();
  await w.service.disconnect();
  assert.equal(await w.service.connected(), false);
  assert.equal((await w.service.model(ORIGIN)).message, sf.MESSAGES.connectFirst);
  assert.equal(w.asked.length, 0);
  assert.equal((await w.service.connect(`#access_token=${TOKEN}&expires_in=10&state=${STATE}`, 'f'.repeat(32))).ok, false);
  assert.equal(w.kept(), null);
  assert.equal((await w.service.connect(`#access_token=${TOKEN}&expires_in=10&state=${STATE}`, STATE)).ok, true);
  assert.equal(await w.service.connected(), true);
  const old = sf.createSketchfab({ keepGet: async () => JSON.stringify({ token: TOKEN, expires: 1 }), now: () => 2 });
  assert.equal(await old.connected(), false);
  const blocked = sf.createSketchfab({ keepGet: async () => null, keepPut: async () => false, keepRemove: async () => {} });
  assert.equal((await blocked.connect(`#access_token=${TOKEN}&expires_in=10&state=${STATE}`, STATE)).message, sf.MESSAGES.notKept, 'never says connected when nothing was kept');
});

// ---- what a world keeps, and where the credit goes ----
const item = (origin = ORIGIN) => ({ id: 'model-1', kind: 'model', label: 'hand_made', position: [0, 0, 0], model: { hash: 'c'.repeat(64), name: 'Old Chair', size: 10 }, ...(origin ? { origin } : {}) });
const withItem = (origin) => { const w = createWorld('Sketchfab'); w.layers.build.items.push(item(origin)); return w; };

test('the origin is checked strictly, and old worlds stay valid', () => {
  assert.equal(validateModelItem(item()), null);
  assert.equal(validateModelItem(item({ ...ORIGIN, licence: 'cc0' })), null);
  assert.equal(validateModelItem(item(null)), null);
  assert.equal(validateModelItem(item({ from: 'polyhaven', id: 'table', size: '2k' })), null);
  const bad = [{ id: 'x' }, { id: ID.toUpperCase() }, { licence: 'by-nc' }, { licence: 'toString' }, { author: '' }, { author: 'a'.repeat(81) }, { author: 'two\nlines' }, { author: 'turn\u202e' },
    { name: '' }, { name: 'n'.repeat(121) }, { name: 5 }, { token: 'x' }, { from: 'elsewhere' }];
  for (const over of bad) assert.ok(validateModelItem(item({ ...ORIGIN, ...over })), JSON.stringify(over));
  assert.equal(typeof checkPlaceModel({ id: 'm', change: true, origin: { ...ORIGIN, licence: 'x' } }), 'string');
  assert.equal(sf.cleanText(' a\u202e\n  b ', 80), 'a b');
  assert.equal(sf.cleanText('ab😀', 3), 'ab', 'never half a character');
  assert.equal(sf.originOf({ id: ID, author: 'x'.repeat(200), licence: 'by', name: 'y'.repeat(200) }).author.length, 80);
  assert.doesNotThrow(() => loadWorld(saveWorld(withItem(ORIGIN))));
});

test('the credit goes with the world: credit list, share link, check, world file', async () => {
  const w = withItem(ORIGIN);
  w.layers.build.items.push({ ...item(), id: 'model-2' });
  assert.deepEqual(collectCredits(w), [LINE], 'once for each model');
  assert.deepEqual(collectCredits(withItem(null)), []);
  assert.equal(noticeFor(w), `Models are provided by Sketchfab: ${LINE}`);
  assert.equal(fragmentToWorld(worldToFragment(w)).shareNotice, `Models are provided by Sketchfab: ${LINE}`);
  assert.equal(noticeFor(withItem(null)), MODEL_NOTICE);
  const rows = checkWorld(w).rows;
  assert.match(rows.find((r) => r.id === 'sketchfab').why, /Models are provided by Sketchfab/);
  assert.ok(rows.find((r) => r.id === 'sketchfab').why.includes(LINE));
  assert.ok(!rows.some((r) => r.id === 'free-assets'), 'it does not also say there are no free assets');
  assert.ok(!checkWorld(withItem(null)).rows.some((r) => r.id === 'sketchfab'));

  const zip = await buildBundle(w, { missing: ['Old Chair'] });
  const text = Buffer.from(zip).toString('latin1');
  assert.ok(text.includes('credits.txt') && text.includes(LINE));
  assert.equal((await readBundle(zip)).world.layers.build.items[0].origin.author, 'Ann Maker');
  assert.ok(!Buffer.from(await buildBundle(withItem(null))).toString('latin1').includes('credits.txt'));
});

test('a Sketchfab model is not counted as a sharp Poly Haven thing', () => {
  const many = Array.from({ length: MANY_SHARP }, (_, i) => ({ origin: { ...ORIGIN, id: String(i).padStart(32, '0') } }));
  assert.equal(thingSize(8, many), '2k');
});
