// Keep and share: the world file that carries everything, worlds in the person's own storage, share addresses, files and chat for friends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, saveWorld } from '../src/world.mjs';
import { applyOperations } from '../src/ops.mjs';
import { sceneToGlb } from '../src/glb.mjs';
import { zipStore } from '../src/zip.mjs';
import { makeSplatItem, setCapturedOp } from '../src/splatlayer.mjs';
import { buildBundle, readBundle, sha256Bytes, needsBundle, isZip, wantedFiles, BUNDLE_FORMAT, BUNDLE_VERSION } from '../src/worldbundle.mjs';
import * as cloud from '../src/cloudworlds.mjs';
import { planFiles, piecesOf, createReceiver, FILE_LIMIT, TOTAL_LIMIT, SESSION_LIMIT, PIECE_BYTES, BIG_LIMIT, withinBig } from '../src/livefiles.mjs';
import { createOwnerLink, createGuestLink, CHAT_BURST } from '../src/livelink.mjs';
import { createStore } from '../src/editor/store.mjs';

const GLB = sceneToGlb({ parts: [{ id: 'a', kind: 'box', size: [1, 2, 1], position: [0, 1, 0], color: '#b0aea4' }] });
const SCAN = new Uint8Array(64).map((_, i) => i);
async function fullWorld() {
  const hash = await sha256Bytes(GLB);
  let w = applyOperations(createWorld('Harbour'), [{ op: 'place_model', id: 'model-1', model: { hash, name: 'chair.glb', size: GLB.length, bounds: [1, 2, 1], base: [0, 0, 0] }, position: [1, 0, 1] }], { internal: true });
  w = applyOperations(w, [setCapturedOp(makeSplatItem({ fileName: 'yard.splat', format: 'splat', count: 1000, credit: { source: 'me', licence: 'mine' } }))], { internal: true });
  return { w, hash };
}

test('a world with a model and a scan needs the whole file; a plain world does not', async () => {
  const { w, hash } = await fullWorld();
  assert.equal(needsBundle(createWorld('x')), false);
  assert.equal(needsBundle(w), true);
  assert.deepEqual(wantedFiles(w), { models: [{ hash, name: 'chair.glb' }], scan: { name: 'yard.splat', format: 'splat' } });
});
test('the world file with everything opens again complete, byte for byte', async () => {
  const { w, hash } = await fullWorld();
  const bytes = await buildBundle(w, { models: [{ name: 'chair.glb', bytes: GLB }], scan: { name: 'yard.splat', format: 'splat', bytes: SCAN } });
  assert.ok(isZip(bytes));
  const back = await readBundle(bytes);
  assert.deepEqual(back.world, w);
  assert.equal(back.models[0].hash, hash);
  assert.deepEqual([...back.models[0].bytes], [...GLB]);
  assert.deepEqual([...back.scan.bytes], [...SCAN]);
  assert.deepEqual(back.missing, []);
});
test('a file that could not be found is named as missing, not silently left out', async () => {
  const { w } = await fullWorld();
  const back = await readBundle(await buildBundle(w, { models: [], scan: null, missing: ['chair.glb', 'yard.splat'] }));
  assert.deepEqual(back.missing, ['chair.glb', 'yard.splat']);
});
test('a damaged, altered or foreign zip opens nothing and says so plainly', async () => {
  const { w } = await fullWorld();
  const good = await buildBundle(w, { models: [{ name: 'chair.glb', bytes: GLB }] });
  const altered = good.slice(); altered[altered.length - 800] ^= 0xff;
  const inModel = good.slice(); const at = Buffer.from(good).indexOf(Buffer.from(GLB)); inModel[at + GLB.length - 3] ^= 1;
  for (const bad of [good.slice(0, 200), inModel, zipStore([{ name: 'a.txt', data: new Uint8Array(3) }]), new TextEncoder().encode('{}')]) {
    await assert.rejects(readBundle(bad), /Nothing was changed\.$/);
  }
});
test('a world file that lists one model again and again is refused instead of unpacked again and again', async () => {
  const { w, hash } = await fullWorld();
  const one = { kind: 'model', name: 'chair.glb', sha256: hash, size: GLB.length }, text = (v) => new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v));
  const zip = (n) => zipStore([{ name: 'manifest.json', data: text({ format: BUNDLE_FORMAT, version: BUNDLE_VERSION, files: Array(n).fill(one) }) }, { name: 'world.json', data: text(saveWorld(w)) }, { name: `models/${hash}.glb`, data: GLB }]);
  assert.equal((await readBundle(zip(1))).models.length, 1);
  await assert.rejects(readBundle(zip(2)), /Nothing was changed\.$/);
});

function fakeBridge({ files = [], quota = 100e6, used = 0 } = {}) {
  const calls = [];
  let n = 0;
  return {
    calls, files,
    signedIn: () => true, ready: async () => {}, workerUrl: () => 'https://me.acct.workers.dev', workerName: () => 'me.acct',
    async api(path, opts = {}) {
      calls.push(`${opts.method ?? 'GET'} ${path}`);
      if (path === '/v1/store/usage') return { usedBytes: used, quotaBytes: quota, maxFileBytes: 90 * 1024 * 1024 };
      if (path === '/v1/store/files') return { files };
      const id = path.split('/').pop(); files.splice(files.findIndex((f) => f.id === id), 1); return { ok: true };
    },
    async apiRaw(path, opts) {
      calls.push(`${opts.method} ${path}`);
      const q = new URL('https://x' + path).searchParams;
      const taken = files.some((f) => f.folder === q.get('folder') && f.name === q.get('name'));
      const file = { id: 'r' + String(++n).padStart(32, '0'), name: taken ? q.get('name').replace('.zip', ` (${n}).zip`) : q.get('name'), folder: q.get('folder'), size: opts.body.size, createdAt: 1000 + n, kind: 'file' };
      files.push(file);
      return { ok: true, status: 201, json: async () => ({ file }) };
    },
  };
}
test('saving to own storage uses the Storage routes, adds a copy each time and never deletes one by itself', async () => {
  const b = fakeBridge({ files: [{ id: 'other', name: 'holiday.zip', folder: 'Photos', size: 1, createdAt: 1, kind: 'file' }] });
  for (let i = 0; i < 5; i++) await cloud.saveCopy(b, { name: 'Harbour', bytes: new Uint8Array(10) });
  await cloud.saveCopy(b, { name: 'Harbour two', bytes: new Uint8Array(10) });
  assert.match(b.calls[0], /^PUT \/v1\/store\/files\?folder=Open%20World%2Fworlds&name=Harbour\.world\.zip$/);
  const mine = await cloud.list(b);
  assert.equal(mine.filter((f) => f.name === 'Harbour').length, 5);   // updated: it removed older saves by name, which could remove another world with the same name
  assert.equal(mine.length, 6);
  assert.ok(!b.calls.some((c) => c.startsWith('DELETE')));
  assert.ok(b.files.some((f) => f.id === 'other'), 'files that are not ours stay');
  assert.ok(b.calls.every((c) => /\/v1\/store\//.test(c)));
});
test('no own Worker or signed out: a plain reason, and no call', async () => {
  assert.equal((await cloud.available({ signedIn: () => false })).signIn, true);
  const none = await cloud.available({ signedIn: () => true, ready: async () => {}, workerUrl: () => null });
  assert.equal(none.ok, false); assert.equal(none.message, cloud.NEEDS);
});
test('too big for one file or for the room left is said before anything is sent', () => {
  const words = (n) => `${n} B`;
  assert.match(cloud.tooBig(100, { maxFile: 50, left: 1000 }, words), /one file/);
  assert.match(cloud.tooBig(100, { maxFile: 500, left: 40 }, words), /40 B left/);
  assert.equal(cloud.tooBig(100, { maxFile: 500, left: 1000 }, words), '');
});
// ---- big files, block by block ----
// The person's storage as the router answers (its own tests hold the server's side): blocks of `partBytes`, joined at the end. fail(call, n) may break a call.
function blockBridge({ partBytes = 1000, fail = () => null } = {}) {
  const ups = new Map(), files = [], calls = [];
  let n = 0;
  const answer = (status, body) => ({ ok: status < 400, status, json: async () => body });
  return {
    ups, files, calls,
    async apiRaw(path, opts) {
      const call = `${opts.method} ${path.split('?')[0]}`;
      calls.push(call);
      const broken = fail(call, calls.filter((c) => c === call).length);
      if (broken === 'drop') throw new TypeError('Failed to fetch');
      if (broken) return answer(broken, { message: `no (${broken})` });
      const q = new URL('https://x' + path).searchParams, [, id, what] = /parts\/([^/]+)\/?(.*)$/.exec(path.split('?')[0]) ?? [];
      if (!id) { const u = { id: 'r' + String(++n).padStart(32, '0'), size: Number(q.get('size')), folder: q.get('folder'), name: q.get('name'), got: new Map() }; ups.set(u.id, u); return answer(201, { upload: { id: u.id, partBytes, parts: Math.ceil(u.size / partBytes), done: [] } }); }
      const u = ups.get(id);
      if (!u) return answer(404, { message: 'gone' });
      if (opts.method === 'GET') return answer(200, { upload: { id, partBytes, parts: Math.ceil(u.size / partBytes), done: [...u.got.keys()] } });
      if (opts.method === 'DELETE') { ups.delete(id); return answer(200, { ok: true }); }
      if (what === 'done') { const all = new Uint8Array(await new Blob([...u.got.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1])).arrayBuffer()); ups.delete(id); files.push({ ...u, bytes: all }); return answer(201, { file: { id, name: u.name } }); }
      u.got.set(Number(what), opts.body); return answer(200, { ok: true });
    },
  };
}
const BIG = new Uint8Array(4321).map((_, i) => (i * 7) % 251), now = async () => {};
test('a big file goes block by block and arrives byte for byte, with progress; a small one still goes in one request', async () => {
  const b = blockBridge(), seen = [];
  const file = await cloud.sendBlocks(b, { folder: cloud.SAVES, name: 'Harbour.world.zip', bytes: BIG, pause: now, progress: (s, a) => seen.push([s, a]) });
  assert.equal(file.id, b.files[0].id);
  assert.deepEqual([...b.files[0].bytes], [...BIG]);
  assert.deepEqual([b.files[0].folder, b.files[0].name], [cloud.SAVES, 'Harbour.world.zip']);
  assert.deepEqual([seen[0], seen.at(-1), seen.length], [[0, 4321], [4321, 4321], 6]);
  const small = fakeBridge(); await cloud.saveCopy(small, { name: 'x', bytes: BIG, blocks: true });
  assert.match(small.calls[0], /^PUT \/v1\/store\/files/);
});
test('a dropped connection or a busy answer costs one block, not the file', async () => {
  const b = blockBridge({ fail: (call, n) => (/\/2$/.test(call) && n < 3 ? 'drop' : /\/(4|done)$/.test(call) && n === 1 ? 503 : null) });
  await cloud.sendBlocks(b, { folder: 'f', name: 'n', bytes: BIG, pause: now });
  assert.deepEqual([...b.files[0].bytes], [...BIG]);
  assert.equal(b.calls.filter((c) => /\/[135]$/.test(c)).length, 3, 'blocks that arrived are not sent again');
});
test('after a break the same press goes on from there; another file clears the unfinished one away', async () => {
  let down = true;
  const b = blockBridge({ fail: (call) => (down && /\/[45]$/.test(call) ? 'drop' : null) });
  await assert.rejects(cloud.sendBlocks(b, { folder: 'f', name: 'n', bytes: BIG, pause: now }), /go on from there/);
  assert.equal(b.files.length, 0);
  down = false;
  const before = b.calls.length;
  await cloud.sendBlocks(b, { folder: 'f', name: 'n', bytes: BIG, pause: now });
  assert.deepEqual([...b.files[0].bytes], [...BIG]);
  assert.ok(!b.calls.slice(before).some((c) => /\/[123]$/.test(c) || c.startsWith('POST /v1/store/parts') && !/done$/.test(c)), 'nothing is started or sent twice');
  down = true; await assert.rejects(cloud.sendBlocks(b, { folder: 'f', name: 'n2', bytes: BIG, pause: now }));
  down = false; await cloud.sendBlocks(b, { folder: 'f', name: 'n3', bytes: BIG, pause: now });
  assert.equal(b.ups.size, 0);
});
test('two big uploads at the same time leave each other alone', async () => {
  const b = blockBridge(), other = BIG.map((x) => x ^ 1);
  await Promise.all([cloud.sendBlocks(b, { folder: 'f', name: 'a', bytes: BIG, pause: now }), cloud.sendBlocks(b, { folder: 'f', name: 'b', bytes: other, pause: now })]);
  assert.deepEqual(b.files.map((f) => f.name).sort(), ['a', 'b']);
  assert.ok(!b.calls.some((c) => c.startsWith('DELETE')));
});
test('an upload that is stopped sends no more and leaves nothing behind', async () => {
  const b = blockBridge(); let sent = 0;
  await assert.rejects(cloud.sendBlocks(b, { folder: 'f', name: 'n', bytes: BIG, pause: now, progress: (s) => { sent = s; }, halted: () => sent > 0 }), /Stopped/);
  assert.deepEqual([b.files.length, b.ups.size], [0, 0]);
  assert.ok(b.calls.filter((c) => c.startsWith('PUT')).length < 5);
});
test('a real no is said at once in the storage\'s own words and is not tried again', async () => {
  const b = blockBridge({ fail: (call) => (call === 'POST /v1/store/parts' ? 403 : null) });
  await assert.rejects(cloud.sendBlocks(b, { folder: 'f', name: 'n', bytes: BIG, pause: now }), /no \(403\)/);
  assert.equal(b.calls.length, 1);
});
test('the most one file can be is what the storage says; an older storage keeps its 90 MB', async () => {
  const say = (o) => cloud.usage({ api: async () => ({ usedBytes: 0, quotaBytes: 1e10, maxFileBytes: 90, ...o }) });
  assert.deepEqual([(await say({ partsMaxBytes: 1024 })).maxFile, (await say({ partsMaxBytes: 1024 })).blocks], [1024, true]);
  assert.deepEqual([(await say({})).maxFile, (await say({})).blocks], [90, false]);
});
test('files too big for the live room are named for the other way, within what a friend takes', () => {
  const f = (hash, size) => ({ hash, kind: 'model', name: hash, size });
  const p = planFiles([f('a', 5), f('b', FILE_LIMIT + 1), f('c', 0)]);
  assert.deepEqual([p.send.map((x) => x.hash), p.big.map((x) => x.hash), p.left], [['a'], ['b'], ['c', 'b']]);
  assert.deepEqual(withinBig([f('a', BIG_LIMIT), f('b', 1), f('c', 0)]).map((x) => x.hash), ['a']);
});
test('a link names only a stored file on a two-label workers.dev address', () => {
  const id = 'r' + 'a'.repeat(32);
  const f = cloud.linkFragment('me.acct', id);
  assert.equal(cloud.linkTarget(f), `https://me.acct.workers.dev/m/${id}.zip`);
  for (const bad of ['#from=evil/' + id, '#from=a.b.c/' + id, '#from=me.acct/../x', '#from=me.acct/' + id + '?x', '#from=me.acct.workers.dev.evil/' + id, '#world=1.a', '', null]) assert.equal(cloud.linkTarget(bad), null, String(bad));
  assert.equal(cloud.linkFragment('evil.com/x', id), null);
});

test('friends get files up to the stated sizes, smallest first; the rest are named', () => {
  const MB = 1024 * 1024;
  assert.equal(FILE_LIMIT, 10 * MB); assert.equal(TOTAL_LIMIT, 20 * MB);
  const r = planFiles([{ name: 'huge', size: 11 * MB }, { name: 'b', size: 9 * MB }, { name: 'c', size: 9 * MB }, { name: 'a', size: 4 * MB }]);
  assert.deepEqual(r.send.map((f) => f.name), ['a', 'b']);
  assert.deepEqual(r.left, ['c', 'huge']);
});
test('pieces rebuild the file exactly; a wrong, short or unasked piece gives nothing', async () => {
  const bytes = new Uint8Array(PIECE_BYTES * 2 + 5).map((_, i) => i * 7);
  const hash = await sha256Bytes(bytes), parts = piecesOf(hash, bytes);
  assert.equal(parts.length, 3);
  assert.ok(parts.every((p) => JSON.stringify({ m: p, to: 'g1' }).length < 100000), 'under the room message limit');
  const rx = createReceiver(sha256Bytes);
  assert.equal(await rx.take(parts[0]), null, 'nothing was asked for yet');
  rx.expect([{ hash, kind: 'model', name: 'x', size: bytes.length }]);
  assert.equal(await rx.take(parts[0]), null);
  assert.equal(await rx.take(parts[2]), null, 'out of order');
  for (const p of parts.slice(0, 2)) assert.equal(await rx.take(p), null);
  const done = await rx.take(parts[2]);
  assert.deepEqual([...done.bytes], [...bytes]);
  rx.expect([{ hash, kind: 'model', name: 'x', size: bytes.length }]);
  for (const p of parts.slice(0, 2)) await rx.take(p);
  assert.equal(await rx.take({ ...parts[2], data: btoa('wrong') }), null, 'the hash must match');
});

test('chat goes through the owner to everyone, a view-only friend included, and is slowed down', () => {
  const heard = { owner: [], g1: [], g2: [] }, notes = [];
  const guests = {};
  let owner = null, time = 0;
  const base = createStore(createWorld('Talk'));
  owner = createOwnerLink({ base: () => base, now: () => time, onChat: (m) => heard.owner.push(`${m.name}: ${m.text}`), later: () => {},
    send: (m, to) => { for (const [id, g] of Object.entries(guests)) if (!to || to === id) g.receive(structuredClone(m)); } });
  for (const id of ['g1', 'g2']) {
    const store = createStore(createWorld('copy'));
    guests[id] = createGuestLink({ base: () => store, send: (m) => owner.receive(id, structuredClone(m)), onChat: (m) => heard[id].push(`${m.name}: ${m.text}`), note: (t) => notes.push(t) });
    owner.join(id, id === 'g1' ? 'Sam' : 'Lee'); guests[id].hello();
  }
  owner.setEdit('g1', false);
  notes.length = 0;
  guests.g1.say('  hello\nthere ');
  owner.say('welcome');
  for (const who of ['owner', 'g1', 'g2']) assert.deepEqual(heard[who], ['Sam: hello there', 'Owner: welcome'], who);
  for (let i = 0; i < CHAT_BURST + 3; i++) guests.g2.say('spam ' + i);
  assert.equal(heard.owner.filter((l) => l.startsWith('Lee')).length, CHAT_BURST);
  assert.ok(notes.some((n) => /Slow down/.test(n)));
  time = 20000; guests.g2.say('later');
  assert.equal(heard.owner.at(-1), 'Lee: later');
});

test('a world with a name in Chinese keeps its own file name and is listed under its real name', async () => {
  const b = fakeBridge({ files: [] });
  for (const name of ['我的城堡', '夜市', '夜市', 'Café Royal', '']) await cloud.saveCopy(b, { name, bytes: new Uint8Array(1) });
  assert.deepEqual((await cloud.list(b)).map((f) => f.name).sort(), ['Cafe-Royal', 'world', '夜市', '夜市', '我的城堡'].sort());
  assert.ok(b.files.every((f) => /^[A-Za-z0-9 _.()-]+$/.test(f.name) && f.name.length <= 160), 'the storage changes no letter of the file name');
  assert.ok(cloud.slug('城'.repeat(500)).length < 130);
});
test('a friend\'s page takes a bounded amount in one session, however often the owner announces files', () => {
  const r = createReceiver(async () => ''), size = 9 * 1024 * 1024;
  for (let i = 0; i < 100; i++) r.expect([{ hash: String(i), kind: 'model', name: 'm', size }]);
  assert.equal(r.waiting(), Math.floor(SESSION_LIMIT / size));
});
