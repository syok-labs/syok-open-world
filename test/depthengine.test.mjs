import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as D from '../src/depthengine.mjs';
import { normaliseConfig, describeChanges, defaults, saveConfig, loadConfig } from '../src/advsettings.mjs';
import { addItem, createLibrary } from '../src/library.mjs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const clip = (o = {}) => ({ id: 'clip-a', kind: 'video', type: 'video/mp4', size: 3e6, duration: 5, width: 1280, height: 720, ...o });
const usd = (engine, resolution, c) => D.depthEstimate({ engine, resolution, clip: clip(c) }).usd;

test('off unless depthOn is exactly true; the setting is written only when on and an old saved text is unchanged', () => {
  assert.equal(D.getDepthRuntime(), 'off');
  for (const c of [null, {}, { depthOn: 'true' }, { depthOn: 1 }]) assert.equal(D.depthStatus(c), 'off');
  assert.equal(D.depthStatus({ depthOn: true }), 'on');
  const base = { connectionsOff: false, endpoints: [] };
  assert.deepEqual(normaliseConfig({ ...base, depthOn: false }).config, base);
  assert.deepEqual(normaliseConfig({ ...base, depthOn: true }).config, { ...base, depthOn: true });
  assert.throws(() => normaliseConfig({ ...base, depthOn: 'yes' }), /must be on or off/);
  assert.match(describeChanges(defaults(), { ...base, depthOn: true })[0], /Turn ON the new video engines.*costs money only after/);
  assert.match(describeChanges({ ...base, depthOn: true }, defaults())[0], /Turn OFF/);
  const m = new Map(), st = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  saveConfig(st, { ...base, depthOn: true }); assert.equal(loadConfig(st).depthOn, true);
  assert.match(read('site/index.html'), /id="repaint-panel" class="panels" hidden/);
});
test('which clips can be sent, in plain words', () => {
  const [ltx, , vace] = D.DEPTH_ENGINES;
  assert.equal(D.clipProblem(clip()), ''); assert.equal(D.clipProblem(clip({ type: 'video/quicktime' })), '');
  assert.match(D.clipProblem(null), /Choose a clip/); assert.match(D.clipProblem(clip(), ['depth']), /depth clip/);
  assert.match(D.clipProblem(clip({ type: 'video/webm' })), /MP4 or MOV/); assert.match(D.clipProblem(clip({ size: 21 * 1048576 })), /21\.0 MB/);
  assert.match(D.clipProblem(clip({ duration: undefined })), /could not be read/); assert.match(D.clipProblem(clip({ duration: 0.4 })), /shortest/);
  assert.equal(D.clipProblem(clip({ duration: 12 }), [], ltx), ''); assert.match(D.clipProblem(clip({ duration: 12 }), [], vace), /10 s at most/);
  assert.match(D.clipProblem(clip({ width: 2000, height: 500 })), /shape cannot be sent/); assert.match(D.clipProblem(clip({ width: 40, height: 40 })), /shape/);
  assert.equal(D.pictureProblem(null), ''); assert.match(D.pictureProblem({ type: 'image/gif', size: 1 }), /PNG/);
  assert.match(D.promptProblem('  '), /Describe/); assert.match(D.promptProblem('x'.repeat(2001)), /2001/); assert.equal(D.promptProblem('a cave'), '');
});
test('estimates follow the published prices and never round down', () => {
  assert.equal(usd('fal-ltx2', '576p'), 0.08);                    // 1024 x 576 x 151 = 89.07 megapixels -> 90 x 0.0008 = 0.072
  assert.equal(usd('fal-ltx2', '720p', { duration: 10 }), 0.23);   // 1280 x 720 x 301 = 277.4 -> 278 x 0.0008 = 0.2224
  assert.equal(usd('ws-ltx2', '480p'), 0.15); assert.equal(usd('ws-ltx2', '720p', { duration: 10 }), 0.4); assert.equal(usd('ws-ltx2', '480p', { duration: 2 }), 0.15); assert.equal(usd('ws-ltx2', '480p', { duration: 5.2 }), 0.18);
  assert.equal(usd('ws-vace', '480p'), 0.3); assert.equal(usd('ws-vace', '480p', { duration: 5.2 }), 0.45); assert.equal(usd('ws-vace', '720p'), 0.4); assert.equal(usd('ws-vace', '720p', { duration: 9 }), 0.6);
  assert.match(D.depthEstimate({ engine: 'ws-ltx2', resolution: '480p', clip: clip() }).text, /estimate.*not a bill/);
  assert.throws(() => D.depthEstimate({ engine: 'ws-ltx2', resolution: '576p', clip: clip() }));
});
test('the calls: the clip is lent, the start carries only what is needed, no key anywhere', () => {
  const blob = new Blob(['abc'], { type: 'video/mp4' });
  assert.deepEqual(D.hostCall(blob), { path: '/v1/effects/files?ext=mp4', init: { method: 'PUT', body: blob, headers: { 'Content-Type': 'video/mp4' } } });
  assert.throws(() => D.hostCall(new Blob(['a'], { type: 'text/html' }))); assert.throws(() => D.hostCall(new Blob([], { type: 'video/mp4' })));
  const c = D.startCall({ engine: 'ws-ltx2', resolution: '480p', prompt: ' a cave ', clip: clip(), videoUrl: 'https://r.example/a.mp4' });
  assert.equal(c.path, '/v1/effects/depth/start');
  assert.deepEqual(JSON.parse(c.init.body), { engine: 'ws-ltx2', resolution: '480p', prompt: 'a cave', seconds: 5, width: 1280, height: 720, videoUrl: 'https://r.example/a.mp4' });
  assert.throws(() => D.startCall({ engine: 'ws-ltx2', resolution: '576p', prompt: 'x', clip: clip() }));
  assert.equal(D.jobCall('w.ab/c').path, '/v1/effects/depth/job?job=w.ab%2Fc');
  assert.equal(D.parseStart({ job: 'w.pred1234' }), 'w.pred1234'); for (const j of [null, {}, { job: 'x' }, { job: 'w.a b c d' }]) assert.throws(() => D.parseStart(j), /may have started/);
  assert.deepEqual(D.parseJob({ state: 'failed', error: 'no' }), { state: 'failed', error: 'no' }); assert.throws(() => D.parseJob({ state: 'huh' }));
  assert.throws(() => D.parseHost({ url: 'http://x.example/a' }));
});
test('a running job survives being saved; a broken text is ignored; its Library record is valid', () => {
  const j = { job: 'w.pred1234', engine: 'ws-ltx2', resolution: '480p', title: 'T'.repeat(120), prompt: 'p'.repeat(2000), startedAt: 5 };
  assert.deepEqual(D.readJob(D.jobText(j)), j);
  for (const t of [null, '', '{', '{}', D.jobText({ ...j, engine: 'gone' }), D.jobText({ ...j, job: 'https://x' })]) assert.equal(D.readJob(t), null);
  const { name, ...rec } = D.libraryRecord(j); assert.match(name, /\.mp4$/);
  assert.equal(addItem(createLibrary(), { ...rec, clip: 'clip-0123456789abcdef0123456789abcdef' }).library.items[0].type, 'take');
});
test('pure module, a byte copy on the site, and the panel only talks through the bridge', () => {
  const code = read('src/depthengine.mjs').replace(/\/\/.*$/gm, '');
  assert.ok(!/\b(fetch|document|window|localStorage|setTimeout|process)\b/.test(code));
  assert.equal(read('site/editor/src/depthengine.mjs'), read('src/depthengine.mjs'));
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|sendBeacon)\s*\(/.test(read('site/editor/repaint-panel.js')));
  assert.match(read('.github/workflows/e2e.yml'), /run: node depthengine\.mjs/);
});
