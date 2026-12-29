import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../site/bridge.js', import.meta.url), 'utf8');
const BASE = 'https://syok-ai-router.hosehmanagement.workers.dev';

function setup(store = {}, fetchImpl) {
  const calls = [];
  const logs = [];
  const localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  const win = {
    localStorage,
    sessionStorage: { getItem: () => null, setItem() {} },
    crypto: { randomUUID: () => 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' },
    location: { origin: 'https://syok-ai.com' },
    fetch: async (url, opts) => { calls.push({ url, opts }); return fetchImpl(url, opts); },
  };
  const con = { log: (...a) => logs.push(a), warn: (...a) => logs.push(a), error: (...a) => logs.push(a), info: (...a) => logs.push(a) };
  const ctx = vm.createContext({ console: con, URL, Date, JSON, Promise, setTimeout, setInterval: () => 0, globalThis: win });
  win.globalThis = win;
  const fn = new vm.Script(`(function (globalThis) {${src}\n})`).runInContext(ctx);
  fn(win);
  return { bridge: win.SyokOpenWorldBridge, store, calls, logs, win };
}
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const now = () => Date.now();

test('exposes SyokOpenWorldBridge and home path', () => {
  const { bridge } = setup({}, async () => json(200, {}));
  assert.equal(typeof bridge.api, 'function');
  assert.equal(bridge.signInUrl(), '/app/?return=' + encodeURIComponent('/syok-open-world/'));
  assert.equal(bridge.signInUrl('//evil.com'), '/app/?return=' + encodeURIComponent('/syok-open-world/'));
});

test('signed out: not signed in, no Authorization header, no fetch for ready()', async () => {
  const { bridge, calls } = setup({}, async () => json(200, {}));
  assert.equal(bridge.signedIn(), false);
  assert.deepEqual(Object.keys(await bridge.authHeader()), []);
  await bridge.ready();
  assert.equal(calls.length, 0);
});

test('signed in with a fresh token: sends it, no refresh', async () => {
  const store = { syok_access_token: 'AT1', syok_refresh_token: 'RT1', syok_token_expiry: String(now() + 3600e3) };
  const { bridge, calls } = setup(store, async () => json(200, {}));
  assert.equal(bridge.signedIn(), true);
  const h = await bridge.authHeader();
  assert.equal(h.Authorization, 'Bearer AT1');
  assert.equal(calls.length, 0);
});

test('expired token: /api/session answers, new pair saved, the router is not asked directly', async () => {
  const store = { syok_access_token: 'OLD', syok_refresh_token: 'RT1', syok_token_expiry: String(now() - 1000) };
  const { bridge, calls } = setup(store, async () => ({
    ...json(200, { accessToken: 'NEW', refreshToken: 'RT2', expiresIn: 3600 }),
    headers: { get: (k) => (k === 'X-Syok-Session' ? 'mirror' : null) },
  }));
  const h = await bridge.authHeader();
  assert.equal(h.Authorization, 'Bearer NEW');
  assert.equal(store.syok_access_token, 'NEW');
  assert.equal(store.syok_refresh_token, 'RT2');
  assert.ok(Number(store.syok_token_expiry) > now());
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/session');
  assert.equal(calls[0].opts.credentials, 'same-origin');
  assert.equal(calls[0].opts.headers['X-Syok-Session'], '1');
  assert.deepEqual(JSON.parse(calls[0].opts.body), { refreshToken: 'RT1' });
});

test('expired token with no /api/session: renewed at the router as before, new pair saved', async () => {
  const store = { syok_access_token: 'OLD', syok_refresh_token: 'RT1', syok_token_expiry: String(now() - 1000) };
  const { bridge, calls } = setup(store, async (url) => (url === '/api/session'
    ? json(404, {})
    : json(200, { accessToken: 'NEW', refreshToken: 'RT2', expiresIn: 3600 })));
  const h = await bridge.authHeader();
  assert.equal(h.Authorization, 'Bearer NEW');
  assert.equal(store.syok_access_token, 'NEW');
  assert.equal(store.syok_refresh_token, 'RT2');
  assert.ok(Number(store.syok_token_expiry) > now());
  assert.deepEqual(calls.map((c) => c.url), ['/api/session', BASE + '/v1/auth/refresh']);
  assert.deepEqual(JSON.parse(calls[1].opts.body), { refreshToken: 'RT1' });
});

test('refresh 401 with unchanged refresh token: refresh token dropped, signed out', async () => {
  const store = { syok_access_token: 'OLD', syok_refresh_token: 'RT1', syok_token_expiry: String(now() - 1000) };
  const { bridge } = setup(store, async () => json(401, {}));
  await bridge.authHeader();
  assert.equal('syok_refresh_token' in store, false);
  assert.equal(bridge.signedIn(), false);
});

test('refresh 401 but another tab saved a NEW pair: nothing of the new pair is deleted', async () => {
  const store = { syok_access_token: 'OLD', syok_refresh_token: 'RT1', syok_token_expiry: String(now() - 1000) };
  const { bridge } = setup(store, async () => {
    // another tab saves a new pair while this refresh is in flight
    store.syok_access_token = 'TAB2'; store.syok_refresh_token = 'RT-TAB2'; store.syok_token_expiry = String(now() + 3600e3);
    return json(401, {});
  });
  const h = await bridge.authHeader();
  assert.equal(store.syok_refresh_token, 'RT-TAB2');
  assert.equal(store.syok_access_token, 'TAB2');
  assert.equal(bridge.signedIn(), true);
  assert.equal(h.Authorization, 'Bearer TAB2');
});

test('never logs tokens and holds no secret', async () => {
  const store = { syok_access_token: 'AT-SECRET', syok_refresh_token: 'RT-SECRET', syok_token_expiry: String(now() - 1000) };
  const { logs, bridge } = setup(store, async () => json(500, {}));
  await bridge.authHeader();
  assert.equal(JSON.stringify(logs).includes('SECRET'), false);
  assert.ok(!/console\./.test(src), 'bridge.js must not call console');
  assert.ok(!/sk-[A-Za-z0-9]{10}|eyJ[A-Za-z0-9_-]{20}/.test(src), 'no key-like string');
});
