// Things from the Syok Community: the sentences, the saved credit, the checks on the file and what is asked. A stand-in answers; no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseCommunity } from '../src/community-words.mjs';
import { createCommunity, readCard, originOf, MESSAGES, MAX_FILE_BYTES } from '../src/community.mjs';
import { checkSyokOrigin, syokCreditLine, workPage } from '../src/community-refs.mjs';
import { creditsFileText, creditNotice, modelCredits, checkCreditOrigin } from '../src/model-credits.mjs';
import { stampCredit, readStamp } from '../src/model-stamp.mjs';
import { checkOrigin, parseGlb, writeGlb } from '../src/glbimport.mjs';
import { thingSize } from '../src/polyhaven.mjs';
import { createWorld } from '../src/world.mjs';
import { assetQuery } from '../src/wordsinput.mjs';
import { collectCredits } from '../src/geo.mjs';
import { assetsBlocked, communityBlocked, COMMUNITY_OFF_MESSAGE } from '../src/advsettings.mjs';
import { texturedGlb } from './helpers/textured-glb.mjs';

const ID = 'abc123abc123abc123abc123';
const sha = (b) => createHash('sha256').update(b).digest('hex');
const glb = new Uint8Array(texturedGlb({ width: 1, height: 1, depth: 2 }));
const card = (over = {}) => ({ id: ID, name: 'Wooden Boat', maker: { name: 'CalmOtter42', id: 'u1' }, licence: 'CC BY 4.0', credit: 'ignore me', size: glb.length, tris: 12, sha256: sha(glb), match: 'good', ...over });
const ORIGIN = { from: 'syok', id: ID, author: 'CalmOtter42', licence: 'by', name: 'Wooden Boat' };
const LINE = `Wooden Boat by CalmOtter42, CC BY 4.0, https://syok-ai.com/3d/${ID}`;
const json = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
function server(over = {}) {
  const asked = [];
  const ask = async (path, init) => {
    asked.push([init.method, path]);
    if (over.ask) return over.ask(path, init);
    if (path.includes('/find?')) return json({ ok: true, open: true, items: over.items ?? [card()] });
    if (path.endsWith('/file')) return new Response(over.file ?? glb);
    if (path.endsWith('/use')) return json({ ok: true });
    return json({ ok: true, model: card(over.card) });
  };
  return { asked, ask };
}

test('a sentence that names the community asks only the community', () => {
  for (const [s, words] of [['add a boat from the community', 'boat'], ['add a shared boat', 'boat'], ['find a wooden boat in the community', 'wooden boat'], ['Please add an old lamp from the Syok Community.', 'old lamp'], ['search the community for a windmill', 'windmill'], ['find a shared boat', 'boat']]) {
    assert.deepEqual(parseCommunity(s), { words, explicit: true }, s);
    assert.equal(assetQuery(s), null, `${s}: not a search of the free shelf`);
  }
  for (const s of ['add something from the community', 'add a shared thing', 'share my world', 'add a shared link', 'community things']) assert.equal(parseCommunity(s), null, s);
});

test('a plain sentence asks only for what Open World does not draw', () => {
  for (const [s, words] of [['add a wooden boat', 'wooden boat'], ['Add a wooden boat please.', 'wooden boat'], ['add a windmill', 'windmill'], ['add a leather sofa', 'leather sofa'], ['add a rusty car', 'rusty car'], ['add a wooden picnic table', 'wooden picnic table']]) {
    assert.deepEqual(parseCommunity(s), { words, explicit: false }, s);
  }
  for (const s of ['add a boat', 'add a sofa', 'add a chair', 'add a house', 'add a tree', 'add a lamp post', 'add a picnic table', 'add a dog', 'add a wooden house', 'add a wooden wall', 'add a wooden road', 'add a wooden dog',
    'add a camera', 'add a person', 'add a real wooden boat', 'add a wooden boat from poly haven', 'add a wooden boat from free assets', 'add a wooden boat there', 'add a wooden boat by the pier', 'add a red boat',
    'add a campfire', 'add a fire', 'add a cave', 'add a stream', 'add a rainstorm', 'add a cherry blossom', 'add a bigger one', 'add something', 'add two windmills', 'make a wooden boat', 'move the windmill', 'remove the wooden boat']) assert.equal(parseCommunity(s), null, s);
});

test('the saved origin and its credit line', () => {
  assert.equal(checkSyokOrigin(ORIGIN), null);
  assert.equal(checkOrigin(ORIGIN), null);
  assert.equal(checkCreditOrigin(ORIGIN), null);
  assert.equal(syokCreditLine(ORIGIN), LINE);
  assert.equal(workPage('../x'), null);
  for (const bad of [{ ...ORIGIN, id: 'ABC' }, { ...ORIGIN, licence: 'cc0' }, { ...ORIGIN, author: '' }, { ...ORIGIN, name: 'a\nb' }, { ...ORIGIN, name: 'x'.repeat(121) }, { ...ORIGIN, extra: 1 }]) assert.ok(checkOrigin(bad), JSON.stringify(bad));
  assert.deepEqual(originOf(readCard(card())), ORIGIN);
});

test('words from the server are cleaned, and a card that is not as agreed is dropped', () => {
  const read = readCard(card({ name: ' Boat\n‮evil\u0007  <b>' + 'x'.repeat(300), maker: { name: 'A\r\nB' } }));
  assert.ok(!/[\n\r‮\u0007]/.test(read.name + read.author));
  assert.ok(read.name.length <= 120);
  for (const bad of [{ id: 'x' }, { licence: 'CC BY-NC 4.0' }, { sha256: 'zz' }, { size: 0 }, { size: 'big' }, { name: '' }, { maker: null }]) assert.equal(readCard(card(bad)), null, JSON.stringify(bad));
  assert.equal(readCard(card({ match: 'perfect' })).match, 'close');
});

test('credits: with Community models only, and beside Sketchfab, whose line appears only for its own models', () => {
  const model = (id, origin) => ({ id, kind: 'model', position: [0, 0, 0], model: { hash: 'a'.repeat(64), name: id, size: 10, bounds: [1, 1, 1], base: [0, 0, 0] }, origin });
  const world = (items) => ({ layers: { build: { items } } });
  const sf = { from: 'sketchfab', id: 'f'.repeat(32), author: 'Ann', licence: 'by', name: 'Cat' };
  const only = world([model('model-1', ORIGIN), model('model-2', ORIGIN)]);
  assert.deepEqual(modelCredits(only), [LINE]);
  assert.equal(creditsFileText(only), `${LINE}\n`);
  assert.equal(creditNotice(only), `Models from the Syok Community: ${LINE}`);
  const both = world([model('model-1', sf), model('model-2', ORIGIN)]);
  assert.match(creditsFileText(both), /^Wooden Boat by .*\nModels are provided by Sketchfab\.\nCat by Ann, CC BY 4\.0, /);
  assert.equal(creditNotice(both), `Models from the Syok Community: ${LINE}. Models are provided by Sketchfab: ${modelCredits(both)[0]}`);
  const before = creditsFileText(world([model('model-1', sf)]));
  assert.equal(before, `Models are provided by Sketchfab.\n${modelCredits(both)[0]}\n`, 'the same text as before the Community existed');
  assert.equal(creditNotice(world([model('model-1', sf)])), `Models are provided by Sketchfab: ${modelCredits(both)[0]}`);
  assert.equal(creditsFileText(world([])), '');
  assert.equal(creditNotice(world([])), null);
  const placed = createWorld('C');
  placed.layers.build.items.push(only.layers.build.items[0]);
  assert.ok(collectCredits(placed).includes(LINE), 'export and the View Maker picture ask this');
});

test('a Community model does not count as a sharp Poly Haven thing', () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ origin: { ...ORIGIN, id: String(i).padStart(24, 'a') } }));
  assert.equal(thingSize(8, many), thingSize(8, []));
});

test('the credit goes inside the file, the same bytes each time', () => {
  const a = stampCredit(glb, ORIGIN), b = stampCredit(glb, ORIGIN);
  assert.deepEqual(a, b);
  assert.equal(parseGlb(a).json.asset.copyright, LINE);
  assert.deepEqual(readStamp(a), ORIGIN);
  assert.equal(readStamp(glb), null);
});

test('find: at most 6 cards, the words are cut and encoded, closed is told apart, and it does not wait for ever', async () => {
  const s = server({ items: Array.from({ length: 9 }, () => card()) });
  const found = await createCommunity({ ask: s.ask }).find('wooden boat & more '.padEnd(90, 'x'));
  assert.equal(found.items.length, 6);
  const q = new URL(s.asked[0][1], 'http://x').searchParams;
  assert.ok(q.get('q').length <= 60 && q.get('kind') === 'thing');
  const closed = await createCommunity({ ask: async () => json({ ok: true, open: false, items: [card()] }) }).find('boat');
  assert.deepEqual(closed, { ok: true, open: false, items: [] });
  for (const ask of [async () => { throw new Error('offline'); }, async () => json({ nope: 1 }), async () => new Response('<html>'), async () => json({}, 500)]) assert.equal((await createCommunity({ ask }).find('boat')).ok, false);
  const t = Date.now(), slow = await createCommunity({ ask: () => new Promise(() => {}) }).find('boat', { wait: 50 });
  assert.equal(slow.message, MESSAGES.offline);
  assert.ok(Date.now() - t < 2000);
});

test('the file is used only when it is the listed one, small enough and self-contained', async () => {
  const good = await createCommunity(server()).model(ORIGIN);
  assert.ok(good.ok, good.message);
  assert.deepEqual(readStamp(good.glb), ORIGIN);
  const wrong = await createCommunity(server({ card: { sha256: '0'.repeat(64) } })).model(ORIGIN);
  assert.equal(wrong.message, MESSAGES.changed);
  const listed = server({ card: { size: MAX_FILE_BYTES + 1 } });
  assert.equal((await createCommunity(listed).model(ORIGIN)).message, MESSAGES.tooBig);
  assert.ok(!listed.asked.some(([, p]) => p.endsWith('/file')), 'a listed size over the limit is not downloaded');
  const huge = new Uint8Array(MAX_FILE_BYTES + 1);
  assert.equal((await createCommunity(server({ file: huge, card: { size: 10, sha256: sha(huge) } })).model(ORIGIN)).message, MESSAGES.tooBig);
  const { json: j, bin } = parseGlb(glb);
  const outside = writeGlb({ ...j, images: [{ uri: 'https://example.com/a.png' }] }, bin);
  const refused = await createCommunity(server({ file: outside, card: { size: outside.length, sha256: sha(outside) } })).model(ORIGIN);
  assert.equal(refused.ok, false);
  assert.equal(refused.glb, undefined);
  assert.equal((await createCommunity({ ask: async () => json({ ok: false }, 404) }).model(ORIGIN)).message, MESSAGES.gone);
});

test('a use is counted only when signed in, and the switch stops everything', async () => {
  for (const [signedIn, n] of [[false, 0], [true, 1]]) {
    const s = server();
    createCommunity({ ask: s.ask, signedIn: () => signedIn }).used(ID);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(s.asked.filter(([m, p]) => m === 'POST' && p.endsWith(`/m/${ID}/use`)).length, n);
  }
  createCommunity({ ask: async () => { throw new Error('no'); }, signedIn: () => true }).used(ID);   // a failure says nothing
  await new Promise((r) => setTimeout(r, 10));
  const off = { getItem: () => JSON.stringify({ connectionsOff: true, endpoints: [] }) };
  assert.ok(assetsBlocked(off));
  assert.equal(communityBlocked(off), COMMUNITY_OFF_MESSAGE);
  const s = server();
  const c = createCommunity({ ask: s.ask, signedIn: () => true, blocked: () => communityBlocked(off) });
  assert.equal((await c.find('boat')).message, COMMUNITY_OFF_MESSAGE);
  assert.equal((await c.model(ORIGIN)).message, COMMUNITY_OFF_MESSAGE);
  c.used(ID);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(s.asked.length, 0);
});

test('the Sketchfab line is only ever written by the shared place', () => {
  const src = readFileSync(new URL('../src/community.mjs', import.meta.url), 'utf8');
  assert.ok(!/localStorage|document\.|window\./.test(src));
});

test('the community is not asked for people, sky, places and page things, nor by "show me ... in the community"; a castle or a dragon is asked', () => {
  for (const s of ['add a soldier', 'can you add a zombie', 'add a character named mei', 'add a girl called lily', 'add a storm', 'add a moon', 'add a kitchen', 'add a waterfall', 'add a layer', 'add a note', 'show me the people in the community', 'look for mei in the community', 'i want a shared kitchen']) assert.equal(parseCommunity(s), null, s);
  for (const s of ['add a dragon', 'add a castle', 'add a wooden boat', 'find a boat in the community']) assert.ok(parseCommunity(s), s);
});

test('a search ends at once when it is stopped; a browser without AbortSignal.any still downloads and stops', async () => {
  const ctl = new AbortController(), at = Date.now(), hang = createCommunity({ ask: () => new Promise(() => {}) }).find('boat', { wait: 20_000, signal: ctl.signal });
  setTimeout(() => ctl.abort(), 30); assert.equal((await hang).ok, false); assert.ok(Date.now() - at < 2000);
  const any = AbortSignal.any; AbortSignal.any = undefined;
  try {
    let seen; const stop = new AbortController(), c = createCommunity({ ask: async (path, init) => { seen = init.signal; throw new Error('x'); } });
    await c.model({ from: 'syok', id: 'a'.repeat(24), author: 'Ann', licence: 'by', name: 'Boat' }, { signal: stop.signal }); assert.equal(seen.aborted, false); stop.abort(); assert.equal(seen.aborted, true);
  } finally { AbortSignal.any = any; }
});
