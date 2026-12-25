// The bridge's part of the live link (site/bridge.js): where it connects, what goes on the address, pacing, and guest mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../site/bridge.js', import.meta.url), 'utf8');

function load() {
  const calls = [], sockets = [], clock = { now: 1_000_000 }, timers = [];
  const storage = new Map([['syok_access_token', 'secret-token'], ['syok_token_expiry', String(clock.now + 3_600_000)]]);
  const win = {
    localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
    sessionStorage: { getItem: () => null, setItem: () => {} }, location: { origin: 'https://page.test' }, navigator: {}, crypto: globalThis.crypto,
    fetch: async (url, opts) => { calls.push({ url: String(url), opts }); return { ok: true, status: 200, json: async () => ({ personalWorkerUrl: 'https://mine.someone.workers.dev' }) }; },
    WebSocket: class { constructor(url) { this.url = url; this.readyState = 1; this.sent = []; this.closed = false; sockets.push(this); } send(d) { this.sent.push(d); } close() { this.closed = true; } },
  };
  class FakeDate extends Date { static now() { return clock.now; } }
  const ctx = vm.createContext({ URL, Date: FakeDate, JSON, Promise, encodeURIComponent, setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, globalThis: win });
  new vm.Script(`(function (globalThis) {${src}\n})`).runInContext(ctx)(win);
  return { bridge: win.SyokOpenWorldBridge, calls, sockets, clock, timers };
}

test('the live link connects to your own Worker, or to the two-label Worker named in an invite, and nowhere else', async () => {
  const h = load();
  assert.equal(h.bridge.openLive({ code: 'ABC', onMessage() {} }), null, 'nothing before the own Worker is known');
  await h.bridge.ready();
  assert.equal(h.bridge.workerName(), 'mine.someone');
  h.bridge.openLive({ code: 'ABC', ticket: 't1', onMessage() {} });
  h.bridge.openLive({ worker: 'other.friend', code: 'DEF', name: 'A & B', key: 'k', onMessage() {} });
  assert.deepEqual(h.sockets.map((s) => s.url), ['wss://mine.someone.workers.dev/v1/owlive/ws?code=ABC&ticket=t1', 'wss://other.friend.workers.dev/v1/owlive/ws?code=DEF&name=A%20%26%20B&key=k']);
  for (const worker of ['a.b.c', 'a.b.workers.dev.evil', 'a/b.c', 'a@b.c', 'a.b:1', 'onlyone']) {
    assert.equal(h.bridge.openLive({ worker, code: 'ABC', onMessage() {} }), null, worker);
  }
  assert.equal(h.sockets.length, 2, 'none of the bad names connected');
  assert.ok(h.sockets.every((s) => !s.url.includes('secret-token')));
});

test('the room routes go to the own Worker', async () => {
  const h = load();
  await h.bridge.api('/v1/owlive/rooms', { method: 'POST' });
  assert.equal(h.calls.at(-1).url, 'https://mine.someone.workers.dev/v1/owlive/rooms');
});

test('messages are paced under the room limit, stay in order, and a closing page still sends what waits', async () => {
  const h = load();
  await h.bridge.ready();
  const link = h.bridge.openLive({ code: 'ABC', onMessage() {} }), s = h.sockets[0];
  for (let i = 0; i < 200; i++) link.send({ i });
  assert.equal(s.sent.length, 80, 'a burst of 80 at once');
  h.clock.now += 1000;
  h.timers.filter((t) => t.ms === 50).at(-1).f();
  assert.equal(s.sent.length, 115, 'then 35 a second');
  link.send({ last: true });
  link.close();
  assert.deepEqual(s.sent.map((d) => JSON.parse(d).i ?? 'last'), [...Array.from({ length: 200 }, (_, i) => i), 'last']);
  assert.ok(s.closed);
});

test('pings and pongs never reach the page, and broken messages are ignored', async () => {
  const h = load();
  await h.bridge.ready();
  const got = [];
  h.bridge.openLive({ code: 'ABC', onMessage: (v) => got.push(v) });
  for (const data of ['pong', '{', '{"t":"hello"}']) h.sockets[0].onmessage({ data });
  assert.equal(JSON.stringify(got), '[{"t":"hello"}]');
});

test('in guest mode this page makes no account call and hands out no session', async () => {
  const h = load();
  await h.bridge.ready();
  const before = h.calls.length;
  h.bridge.setGuest(true);
  await assert.rejects(h.bridge.api('/v1/studio/jobs', { method: 'POST' }), /Only the owner/);
  await assert.rejects(h.bridge.apiRaw('/v1/voice', {}), /Only the owner/);
  assert.equal(JSON.stringify(await h.bridge.authHeader()), '{}');
  assert.equal(h.calls.length, before);
  h.bridge.setGuest(false);
  assert.match((await h.bridge.authHeader()).Authorization, /^Bearer /);
});
