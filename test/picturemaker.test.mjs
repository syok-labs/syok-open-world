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

test('engines: the free one is the default and the only one that needs no tick', () => {
  assert.equal(P.DEFAULT_ENGINE, 'free');
  assert.deepEqual(Object.entries(P.ENGINES).map(([id, e]) => [id, e.spends]), [['free', false], ['providers', true], ['alibaba', true]]);
  assert.equal(P.engineOf('nonsense'), 'free');
  assert.equal(P.engineOf('__proto__'), 'free');
  for (const id of ['providers', 'alibaba']) assert.ok(P.TICK_TEXT[id]);
});
test('body: free sends freeOnly and never pictures; connected providers never sends freeOnly', () => {
  assert.deepEqual(P.buildBody({ prompt: 'x', engine: 'free', aspect: '9:16', improve: true }), { kind: 'image', prompt: 'x', aspect: '9:16', raw: false, freeOnly: true });
  assert.deepEqual(P.buildBody({ prompt: 'x', engine: 'providers' }), { kind: 'image', prompt: 'x', aspect: '16:9', raw: true });
  assert.throws(() => P.buildBody({ prompt: 'x', engine: 'free', refs: ['data:image/png;base64,AA'] }), /cannot use your own pictures/);
  assert.equal(P.routeOf('free'), '/v1/media');
  assert.equal(P.routeOf('providers'), '/v1/media');
  assert.equal(P.routeOf('alibaba'), '/v1/qwen/image');
});
test('references with connected providers: at most two, picture files only, not too long', () => {
  const pic = 'data:image/png;base64,AA';
  assert.deepEqual(P.buildBody({ prompt: 'x', engine: 'providers', refs: [pic, pic] }), { kind: 'image', prompt: 'x', images: [pic, pic] });
  assert.match(P.refProblem('providers', [pic, pic, pic]), /at most 2/);
  assert.match(P.refProblem('providers', ['https://a.example/1.png']), /not a web link/);
  assert.match(P.refProblem('providers', [`data:image/png;base64,${'A'.repeat(P.MAX_SEND_REF)}`]), /not a web link/);
  assert.equal(P.refProblem('alibaba', ['https://a.example/1.png', pic, pic]), '');
  assert.equal(P.refProblem('free', []), '');
});
test('the estimate for connected providers gives no price and names the saved picture keys in order', () => {
  const keys = P.pictureKeys({ providers: [{ provider: 'fal', status: 'active' }, { provider: 'openai', status: 'active' }, { provider: 'gemini', status: 'active' }, { provider: 'vercel', status: 'active', off: true }, { provider: 'runware', status: 'expired' }] });
  assert.deepEqual(keys, ['fal.ai', 'Gemini']);
  assert.match(P.providersEstimateText(2, keys), /^2 pictures: price not known to this page\. .*saved order \(fal\.ai, Gemini\), then a free maker.*names who made it/);
  assert.match(P.providersEstimateText(1, []), /No picture key is saved/);
  assert.match(P.providersEstimateText(1, null), /saved order, then a free maker/);
  assert.doesNotMatch(P.providersEstimateText(1, keys), /US\$/);
});
test('painting from the own picture: only keys that can do it count, and no free maker is promised', () => {
  const keys = P.pictureKeys({ providers: ['fal', 'gemini', 'vercel', 'pollinations', 'byteplus'].map((provider) => ({ provider, status: 'active' })) }, { edit: true });
  assert.equal(keys.length, 3); assert.equal(keys[0], 'Gemini');
  for (const k of [keys, null, []]) assert.doesNotMatch(P.providersEstimateText(1, k, { edit: true }), /then a free maker|free photo editor/);
  assert.match(P.providersEstimateText(1, keys, { edit: true, free: true }), /then the free photo editor if none of them can/);
  // the order the router asks them: picture keys in the saved order, then chat keys, cheapest first
  assert.deepEqual(P.pictureKeys({ providers: ['grok', 'openai', 'vercel', 'openrouter', 'gemini'].map((provider) => ({ provider, status: 'active' })) }, { edit: true }).map((k) => k.split(' ')[0]), ['Vercel', 'Gemini', 'OpenRouter', 'OpenAI', 'xAI']);
  assert.deepEqual(P.pictureKeys({ providers: [{ provider: 'openai', status: 'active' }] }), [], 'elsewhere a chat key is not a picture key');
  assert.match(P.providersEstimateText(1, keys, { edit: true }), /in this order \(Gemini, .*names who made it/);
});
test('the answer: a web link or a data picture, with who made it', () => {
  const data = 'data:image/jpeg;base64,AAAA';
  assert.deepEqual(P.parseMedia({ url: data, provider: 'builtin', model: 'flux' }), { url: data, provider: 'builtin', model: 'flux' });
  assert.equal(P.parseMedia({ url: 'https://a.example/1.png' }).url, 'https://a.example/1.png');
  for (const bad of [{}, { url: 'data:text/html;base64,AA' }, { url: 'javascript:1' }]) assert.throws(() => P.parseMedia(bad), /did not return a picture/);
  assert.equal(P.madeBy({ provider: 'builtin', model: 'flux' }), 'Built-in Cloudflare AI (flux)');
  assert.equal(P.madeBy({}), 'Alibaba (qwen-image-2.0)');
});
test('how long a picture lasts is told truthfully, and the file name follows the picture type', () => {
  assert.match(P.lifeNote({ url: 'https://a.example/1.png' }), /about 24 hours/);
  assert.match(P.lifeNote({ url: 'https://a.example/1.png', provider: 'runware' }), /Runware and may stop working at any time/);
  assert.match(P.lifeNote({ url: 'data:image/png;base64,AA', provider: 'gemini' }), /Kept in this browser/);
  assert.equal(P.fileName({ url: 'data:image/jpeg;base64,AA', prompt: 'A quay' }), 'a-quay.jpg');
});
test('results: a picture that came as data is listed by its key, never as bytes, and does not run out after a day', () => {
  const now = Date.parse('2026-12-25T12:00:00Z'), data = 'data:image/png;base64,AAAA';
  const text = P.serializeResults([{ key: 'pm:1', url: data, prompt: 'p', at: '2026-12-01T00:00:00.000Z' }, { url: data, prompt: 'not kept', at: '2026-12-25T11:00:00.000Z' }]);
  assert.doesNotMatch(text, /base64/);
  assert.deepEqual(P.parseResults(text, now).map((r) => r.key), ['pm:1']);
});
test('library record for a linked picture from another provider says its link may stop', () => {
  const r = P.libraryAdd(createLibrary(), { url: 'https://a.example/1.png', prompt: 'A quay', provider: 'runware', model: 'm', at: 'x' });
  assert.match(r.library.items[0].note, /made by Runware \(m\).*may stop working/);
});
