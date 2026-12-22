import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256Hex, memoryAdapter, localStorageAdapter, saveToStorage, loadFromStorage, makeEnvelope, openEnvelope, StorageError } from '../src/storage.mjs';
import { createWorld } from '../src/world.mjs';

const mkWorld = (n = 'Town') => { const w = createWorld(n); w.layers.build.items.push({ id: 'a', kind: 'box', label: 'generated', position: [1, 2, 3], color: '#ff00ff' }); return w; };
const fakeLocalStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m }; };
const code = async (p) => { try { await p; } catch (e) { return e.code; } return null; };

test('sha256 matches node:crypto, including multi-block and unicode input', () => {
  for (const s of ['', 'abc', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'x'.repeat(1000), 'héllo 世界 😀']) {
    assert.equal(sha256Hex(s), createHash('sha256').update(s).digest('hex'));
  }
});
for (const [label, make] of [['memory', () => memoryAdapter()], ['localStorage-shaped', () => localStorageAdapter(fakeLocalStorage())]]) {
  test(`${label}: save then load returns an identical world`, async () => {
    const a = make(), w = mkWorld();
    await saveToStorage(a, 'town', w);
    const { world, recoveredFromBackup } = await loadFromStorage(a, 'town');
    assert.deepEqual(world, w); assert.equal(recoveredFromBackup, false);
  });
  test(`${label}: second save replaces the first and keeps a .bak of it; no .new left`, async () => {
    const a = make(), w1 = mkWorld('One'), w2 = mkWorld('Two');
    await saveToStorage(a, 'town', w1); await saveToStorage(a, 'town', w2);
    assert.equal((await loadFromStorage(a, 'town')).world.name, 'Two');
    assert.equal(openEnvelope(await a.get('town.bak')).name, 'One');
    assert.equal(await a.get('town.new'), null);
  });
  test(`${label}: missing save gives not_found`, async () => {
    assert.equal(await code(loadFromStorage(make(), 'nope')), 'not_found');
  });
}
test('localStorage adapter keeps keys under its prefix', async () => {
  const ls = fakeLocalStorage(); await saveToStorage(localStorageAdapter(ls, 'p:'), 'w', mkWorld());
  assert.ok([...ls._m.keys()].every((k) => k.startsWith('p:')) && ls._m.has('p:w'));
});
test('async adapters work', async () => {
  const m = memoryAdapter(), a = { get: async (k) => m.get(k), put: async (k, v) => m.put(k, v), remove: async (k) => m.remove(k) };
  await saveToStorage(a, 'w', mkWorld()); assert.equal((await loadFromStorage(a, 'w')).world.name, 'Town');
});

test('a changed byte (checksum mismatch) is refused', async () => {
  const a = memoryAdapter(); await saveToStorage(a, 'w', mkWorld());
  const raw = await a.get('w'); a.put('w', raw.replace('Town', 'Twon'));
  assert.equal(await code(loadFromStorage(a, 'w')), 'checksum');
});
test('a wrong stored checksum is refused', async () => {
  const env = JSON.parse(makeEnvelope(mkWorld())); env.checksum = 'sha256:' + '0'.repeat(64);
  assert.throws(() => openEnvelope(JSON.stringify(env)), (e) => e.code === 'checksum' && /damaged/.test(e.message));
});
test('truncated, non-JSON and foreign files are refused with clear errors', async () => {
  const raw = makeEnvelope(mkWorld());
  assert.throws(() => openEnvelope(raw.slice(0, 40)), (e) => e.code === 'corrupt');
  assert.throws(() => openEnvelope('hello'), (e) => e.code === 'corrupt');
  assert.throws(() => openEnvelope('{"format":"something-else"}'), (e) => e.code === 'not_a_save');
  const env = JSON.parse(raw); delete env.checksum;
  assert.throws(() => openEnvelope(JSON.stringify(env)), (e) => e.code === 'corrupt');
});
test('a newer envelope version is refused and the stored data is not touched', async () => {
  const env = JSON.parse(makeEnvelope(mkWorld())); env.envelopeVersion = 99;
  const text = JSON.stringify(env), a = memoryAdapter({ w: text });
  const e = await loadFromStorage(a, 'w', { recover: true }).catch((x) => x);
  assert.equal(e.code, 'newer_version'); assert.match(e.message, /version 99/);
  assert.equal(await a.get('w'), text);
});
test('checksummed but invalid world is refused', () => {
  const env = JSON.parse(makeEnvelope(mkWorld())); const bad = JSON.parse(env.world); bad.layers.cast.label = 'bogus';
  env.world = JSON.stringify(bad); env.checksum = 'sha256:' + sha256Hex(env.world);
  assert.throws(() => openEnvelope(JSON.stringify(env)), (e) => e.code === 'invalid_world');
});
test('recover:true uses the backup only when asked, and says so', async () => {
  const a = memoryAdapter(); await saveToStorage(a, 'w', mkWorld('One')); await saveToStorage(a, 'w', mkWorld('Two'));
  a.put('w', '{broken');
  assert.equal(await code(loadFromStorage(a, 'w')), 'corrupt');
  const r = await loadFromStorage(a, 'w', { recover: true });
  assert.equal(r.recoveredFromBackup, true); assert.equal(r.world.name, 'One');
});
test('invalid world and bad names are refused before anything is written', async () => {
  const a = memoryAdapter(); const w = mkWorld(); delete w.layers.cast;
  await assert.rejects(saveToStorage(a, 'w', w), /invalid world/);
  assert.equal(await code(saveToStorage(a, 'x.bak', mkWorld())), 'bad_name');
  assert.equal(a._map.size, 0);
});

// A failing adapter: the Nth put (1-based) throws; optionally it also leaves garbage in the key it was writing.
function flaky(failOn, { garbage = false } = {}) {
  const base = memoryAdapter(); let n = 0;
  return { ...base, put(k, v) { n++; if (n === failOn) { if (garbage) base.put(k, v.slice(0, 10)); throw new Error('disk full'); } base.put(k, v); }, base,
    arm(at) { n = 0; failOn = at; } };
}
for (const failAt of [1, 2, 3]) {
  test(`failed write (put #${failAt} of the 2nd save) keeps the old copy loadable`, async () => {
    const a = flaky(99); await saveToStorage(a, 'w', mkWorld('Old'));
    a.arm(failAt);
    await assert.rejects(saveToStorage(a, 'w', mkWorld('New')), (e) => e instanceof StorageError && e.code === 'write_failed' && /previous copy kept/.test(e.message));
    assert.equal((await loadFromStorage(a, 'w')).world.name, 'Old');
  });
  test(`failed write with a half-written key (put #${failAt}) still keeps the old copy`, async () => {
    const a = flaky(99); await saveToStorage(a, 'w', mkWorld('Old'));
    // copy the saved data into a store that fails on the Nth put and leaves half-written garbage
    const b = flaky(failAt, { garbage: true }); for (const [k, v] of a.base._map) b.base.put(k, v);
    await assert.rejects(saveToStorage(b, 'w', mkWorld('New')));
    assert.equal((await loadFromStorage(b, 'w', { recover: true })).world.name, 'Old');
  });
}
test('failure on the very first save leaves nothing loadable and no crash', async () => {
  const a = flaky(1); await assert.rejects(saveToStorage(a, 'w', mkWorld()));
  assert.equal(await code(loadFromStorage(a, 'w')), 'not_found');
});
test('a lying adapter (drops the write) is caught by read-back and old copy is kept', async () => {
  const base = memoryAdapter(); await saveToStorage(base, 'w', mkWorld('Old'));
  const liar = { get: (k) => base.get(k), put: (k, v) => { if (k !== 'w.new') base.put(k, v); }, remove: (k) => base.remove(k) };
  await assert.rejects(saveToStorage(liar, 'w', mkWorld('New')), /read-back/);
  assert.equal((await loadFromStorage(base, 'w')).world.name, 'Old');
});
