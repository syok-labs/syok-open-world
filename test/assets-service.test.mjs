// The page's one Poly Haven service (site/editor/assets-service.js) and the connection switch. No network: window.fetch is a stand-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assetsService } from '../site/editor/assets-service.js';
import { setConnectionsOffRuntime, ASSETS_OFF_MESSAGE, STORE_KEY } from '../site/editor/src/advsettings.mjs';

const lists = readFileSync(new URL('./fixtures/polyhaven/assets_models.json', import.meta.url), 'utf8');
const asked = [];
let saved = null, during = () => {};
globalThis.window = {
  localStorage: { getItem: (k) => (k === STORE_KEY ? saved : null) },
  fetch: async (url) => { asked.push(url); during(); return new Response(lists, { status: 200 }); },
};
const OFF = { ok: false, message: ASSETS_OFF_MESSAGE, code: 'connections_off' };
const calls = (s) => ({
  catalogue: () => s.catalogue('thing'), search: () => s.search('chair', 'thing'),
  sky: () => s.sky('studio_small_09'), material: () => s.material('aerial_asphalt_01'), thing: () => s.thing('ArmChair_01'),
});

test('switch OFF (saved, or applied for this visit): every method answers the plain line and nothing is asked', async () => {
  const s = assetsService();
  assert.deepEqual(Object.keys(s).sort(), Object.keys(calls(s)).sort(), 'every method is covered here');
  for (const set of [() => { saved = JSON.stringify({ connectionsOff: true, endpoints: [] }); setConnectionsOffRuntime(null); }, () => { saved = null; setConnectionsOffRuntime(true); }]) {
    set();
    for (const [name, call] of Object.entries(calls(s))) assert.deepEqual(await call(), OFF, name);
    assert.deepEqual(asked, []);
  }
});
test('switch back ON works again; OFF then does not serve the kept answer either; turned off on the way, the answer is dropped', async () => {
  const s = assetsService();
  saved = null; setConnectionsOffRuntime(false);
  const on = await s.catalogue('thing');
  assert.equal(on.ok, true); assert.ok(on.entries.length > 0); assert.equal(asked.length, 1);
  setConnectionsOffRuntime(true);
  assert.deepEqual(await s.catalogue('thing'), OFF); assert.equal(asked.length, 1);
  setConnectionsOffRuntime(false);
  during = () => setConnectionsOffRuntime(true);
  assert.deepEqual(await s.catalogue('sky'), OFF); assert.equal(asked.length, 2, 'the one already on its way');
  during = () => {}; setConnectionsOffRuntime(null);
});
test('switched off between two downloads of one thing, the later ones are refused before the network', async () => {
  const s = assetsService(), before = asked.length;
  setConnectionsOffRuntime(false);
  const gltf = { url: 'https://dl.polyhaven.org/file/a.gltf', size: 2, md5: '0'.repeat(32) };
  const real = globalThis.window.fetch;
  globalThis.window.fetch = async (url) => { asked.push(url); setConnectionsOffRuntime(true); return new Response(JSON.stringify({ gltf: { '1k': { gltf } } }), { status: 200 }); };
  try { assert.deepEqual(await s.thing('Box_01'), OFF); }
  finally { globalThis.window.fetch = real; setConnectionsOffRuntime(null); }
  assert.equal(asked.length, before + 1, 'the file list only: the model file was never asked for');
});
