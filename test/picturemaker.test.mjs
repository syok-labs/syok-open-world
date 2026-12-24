import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/picturemaker.mjs';
import { createLibrary, validateLibrary } from '../src/library.mjs';

test('aspect choices map to the five sizes the router accepts', () => {
  assert.deepEqual(Object.entries(P.ASPECTS), [['1:1', '1328*1328'], ['16:9', '1664*928'], ['9:16', '928*1664'], ['4:3', '1472*1104'], ['3:4', '1104*1472']]);
});
test('body: drawing from words sends prompt, model, size and promptExtend and nothing else', () => {
  assert.deepEqual(P.buildBody({ prompt: ' A quay ', aspect: '9:16', improve: true }), { prompt: 'A quay', model: 'qwen-image-2.0', size: '928*1664', promptExtend: true });
  assert.equal(P.buildBody({ prompt: 'x', aspect: 'nope' }).size, '1664*928');
  assert.throws(() => P.buildBody({ prompt: '   ' }), /Describe a place/);
});
test('body: references switch to editing, without size or promptExtend, at most 3, only https or data images', () => {
  const b = P.buildBody({ prompt: 'x', improve: true, refs: ['https://a.example/1.png', 'file:///x', 'data:image/png;base64,AA', 'data:text/html,x', 'https://a.example/2.png', 'https://a.example/3.png'] });
  assert.deepEqual(Object.keys(b), ['prompt', 'model', 'images']);
  assert.deepEqual(b.images, ['https://a.example/1.png', 'data:image/png;base64,AA', 'https://a.example/2.png']);
});
test('film lighting appends its phrase once and the whole prompt stays within 3000 characters', () => {
  assert.equal(P.finalPrompt('A quay', true), `A quay. ${P.LIGHT_PHRASE}`);
  assert.equal(P.finalPrompt('A quay.', true), `A quay. ${P.LIGHT_PHRASE}`);
  assert.equal(P.finalPrompt('A quay', false), 'A quay');
  assert.ok(P.finalPrompt('y'.repeat(5000), true).length <= 3000);
  assert.equal(P.finalPrompt('y'.repeat(5000), false).length, 3000);
});
test('estimate: count times price with the source date, or price not confirmed', () => {
  assert.match(P.estimateText(4), /^4 pictures x US\$0\.035 = about US\$0\.14 \(estimate, not a bill\)\..*4 December 2026.*25 December 2026/);
  assert.match(P.estimateText(1), /^1 picture x US\$0\.035 = about US\$0\.035 /);
  assert.match(P.estimateText(2, null), /^2 pictures: price not confirmed/);
});
test('answer: an https address, an old-style Alibaba http address is made https, anything else is refused', () => {
  assert.equal(P.parseAnswer({ url: 'https://r.aliyuncs.com/a.png?x=1' }), 'https://r.aliyuncs.com/a.png?x=1');
  assert.equal(P.parseAnswer({ url: ['http', '://r.oss.aliyuncs.com/a.png'].join('') }), 'https://r.oss.aliyuncs.com/a.png');
  for (const bad of [{}, null, { url: 'javascript:alert(1)' }, { url: ['http', '://evil.example/a.png'].join('') }]) assert.throws(() => P.parseAnswer(bad), /did not return a picture/);
  assert.match(P.errorText(new Error('no_key')), /Add your Qwen/);
  assert.equal(P.errorText(new Error('Alibaba said: no')), 'Alibaba said: no');
  assert.match(P.errorText({}), /did not answer/);
});
test('results are kept for 24 hours, capped, and bad text gives an empty list', () => {
  const now = Date.parse('2026-12-25T12:00:00Z');
  const row = (at, url = 'https://x.example/a.png') => ({ url, prompt: 'p', size: '', at });
  const text = P.serializeResults([row('2026-12-25T11:00:00.000Z'), row('2026-12-23T11:00:00.000Z'), row('2026-12-25T11:00:00.000Z', 'javascript:1'), null]);
  assert.equal(P.parseResults(text, now).length, 1);
  assert.deepEqual(P.parseResults('{', now), []);
  assert.deepEqual(P.parseResults(null, now), []);
  let rows = []; for (let i = 0; i < 50; i++) rows = P.addResult(rows, row('2026-12-25T11:00:00.000Z'));
  assert.equal(rows.length, P.MAX_RESULTS);
});
test('library record: a valid reference with the prompt and link; a very long link is not forced in', () => {
  const r = P.libraryAdd(createLibrary(), { url: 'https://x.example/a.png', prompt: 'A quay at night', at: 'x' });
  assert.deepEqual(validateLibrary(r.library), []);
  const it = r.library.items[0];
  assert.equal(it.type, 'reference'); assert.equal(it.source, 'https://x.example/a.png'); assert.match(it.note, /Prompt: A quay at night/);
  const long = P.libraryAdd(createLibrary(), { url: `https://x.example/a.png?s=${'z'.repeat(600)}`, prompt: 'A quay', at: 'x' });
  assert.equal(long.library.items[0].source, 'Picture Maker, a-quay.png');
});
