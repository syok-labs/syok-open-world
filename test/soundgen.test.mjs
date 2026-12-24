// Sound generation client (src/soundgen.mjs): pure logic with a FAKE bridge and a fake decoder. No route is ever called, no network, no audio engine.
// The fake audio is a real WAV file built here, and the fake decoder reads its header, so "the real length" in these tests comes from the audio bytes, not from the estimate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../src/soundgen.mjs';
import { estimateSpeechSeconds } from '../src/soundplan.mjs';

const wav = (seconds, rate = 8000) => {
  const n = Math.round(seconds * rate), buf = new ArrayBuffer(44 + n * 2), dv = new DataView(buf);
  const tag = (o, s) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
  tag(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); tag(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); tag(36, 'data'); dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, Math.round(Math.sin(i / 8) * 3000), true);
  return new Uint8Array(buf);
};
const decodeWav = async (ab) => { const dv = new DataView(ab); return dv.getUint32(40, true) / 2 / dv.getUint32(24, true); };   // data bytes / 2 / sample rate
const b64 = (u8) => Buffer.from(u8).toString('base64');

const D = (id, t, text, cast = 'p1') => ({ id, type: 'dialogue', t, cast, text });
const CUES = [D('snd-1', 0, 'We should leave now'), D('snd-2', 3, 'Not yet, wait for the others'), { id: 'snd-3', type: 'music', start: 0, end: 5, mood: 'calm' }, { id: 'snd-4', type: 'ambience', start: 0, end: 5, what: 'rain' }];

// A fake bridge: records every call; the account says what the router would say.
function fake({ signed = true, paid = true, aws = { connected: false, use: { speak: false } }, fish = { hasKey: true, models: ['s2.1-pro-free', 's2.1-pro'] }, speak, fishSpeak, preflightError } = {}) {
  const calls = [];
  const api = async (path, init = {}) => {
    calls.push({ via: 'api', path, init });
    if (preflightError) throw Object.assign(new Error('x'), { status: 500 });
    if (path === '/v1/aws') return aws;
    if (path === '/v1/fish/status') return fish;
    if (path === '/v1/fish/speak') return fishSpeak ? fishSpeak(init, calls) : { url: `data:audio/wav;base64,${b64(wav(1.25))}`, format: 'mp3', bytes: 1, model: 's2.1-pro-free' };
    throw new Error(`unexpected api ${path}`);
  };
  const apiRaw = async (path, init = {}) => {
    calls.push({ via: 'apiRaw', path, init });
    if (path !== '/v1/voice/speak') throw new Error(`unexpected apiRaw ${path}`);
    return speak ? speak(init, calls) : new Response(wav(1.25), { status: 200, headers: { 'Content-Type': 'audio/wav' } });
  };
  return { calls, signedIn: () => signed, isPaid: () => paid, api, apiRaw };
}
const go = async (cues, opts, bridgeOpts) => {
  const plan = G.planSound(cues, opts), bridge = fake(bridgeOpts);
  const out = await G.runSound(plan, G.confirmPlan(plan), { bridge, decode: decodeWav });
  return { plan, bridge, out };
};

// ---- the gate --------------------------------------------------------------------------------------------------------------------------------------
test('gate: off without a bridge, when signed out, and when the plan does not allow words; on only for both', () => {
  assert.equal(G.soundGate(null).code, 'no_bridge');
  assert.equal(G.soundGate({ api() {}, signedIn: () => true, isPaid: () => true }).code, 'no_bridge');          // no apiRaw
  assert.equal(G.soundGate(fake({ signed: false })).code, 'signed_out');
  assert.equal(G.soundGate(fake({ paid: false })).code, 'not_paid');
  assert.deepEqual(G.soundGate(fake()), { ok: true, code: 'ok', reason: '' });
  assert.equal(G.soundGate({ api() {}, apiRaw() {}, signedIn: () => true }).code, 'not_paid');                   // no isPaid function: not allowed
});

// ---- the plan --------------------------------------------------------------------------------------------------------------------------------------
test('plan (MeloTTS): spoken lines become requests; music and ambience are refused with a reason; the body holds only text and lang', () => {
  const p = G.planSound(CUES, { route: 'melo', lang: 'en' });
  assert.equal(p.ok, true);
  assert.deepEqual(p.requests.map((r) => r.cueId), ['snd-1', 'snd-2']);
  assert.deepEqual(p.requests.map((r) => [r.path, r.init.method, JSON.parse(r.init.body)]), [
    ['/v1/voice/speak', 'POST', { text: 'We should leave now', lang: 'en' }], ['/v1/voice/speak', 'POST', { text: 'Not yet, wait for the others', lang: 'en' }]]);
  assert.deepEqual(p.refused.map((r) => [r.cueId, r.type]), [['snd-3', 'music'], ['snd-4', 'ambience']]);
  assert.match(p.refused[0].reason, /no free route.*paid.*price and licence were not read/i);
  assert.match(p.refused[1].reason, /no route at all/i);
  assert.match(p.planId, /^plan-[0-9a-f]{8}$/);
});
test('plan (Fish free): body is text, the free model and mp3, nothing else', () => {
  const p = G.planSound([D('a', 0, 'Hello there')], { route: 'fish' });
  assert.equal(p.ok, true);
  assert.deepEqual(JSON.parse(p.requests[0].init.body), { text: 'Hello there', model: 's2.1-pro-free', format: 'mp3' });
  assert.equal(p.requests[0].path, '/v1/fish/speak');
});
test('plan: an unknown route, a language MeloTTS lacks, no spoken line, too many lines, too many characters, an empty or too long line are all stopped or refused', () => {
  assert.equal(G.planSound(CUES, { route: 'fal' }).ok, false);
  assert.match(G.planSound(CUES, { route: 'fal' }).problems[0].message, /not on the free list/);
  const zh = G.planSound(CUES, { route: 'melo', lang: 'zh' }); assert.equal(zh.ok, false); assert.match(zh.problems[0].message, /en, es, fr/);
  const none = G.planSound([CUES[2]], {}); assert.equal(none.ok, false); assert.match(none.problems.at(-1).message, /no spoken line/);
  const many = G.planSound(Array.from({ length: 11 }, (_, i) => D(`l${i}`, 0, 'hi there')), {}); assert.equal(many.ok, false); assert.match(many.problems[0].message, /At most 10 lines/);
  const wide = G.planSound(Array.from({ length: 8 }, (_, i) => D(`l${i}`, 0, 'x'.repeat(290))), {}); assert.equal(wide.ok, false); assert.match(wide.problems.map((x) => x.message).join(' '), /At most 2000 characters/);
  const mixed = G.planSound([D('e', 0, '   '), D('long', 0, 'y'.repeat(301)), D('ok', 0, 'fine')], { route: 'fish' });
  assert.deepEqual(mixed.requests.map((r) => r.cueId), ['ok']); assert.deepEqual(mixed.refused.map((r) => r.cueId), ['e', 'long']);
  assert.equal(G.planSound(null, {}).ok, false);
});
test('plan: a cue voice name is ignored with a warning and never reaches the body', () => {
  const p = G.planSound([{ ...D('a', 0, 'Hi'), voice: 'premium' }], { route: 'melo' });
  assert.equal(p.ok, true); assert.equal(p.problems[0].level, 'warn'); assert.deepEqual(JSON.parse(p.requests[0].init.body), { text: 'Hi', lang: 'en' });
});
test('estimate: counts, estimated seconds (labelled), no money, the router-comment allowance, the unverified list, needs confirm; describeEstimate says so in words', () => {
  const p = G.planSound(CUES, { route: 'melo' }), e = p.estimate;
  assert.deepEqual([e.lines, e.chars, e.moneyCharged, e.needsConfirm, e.secondsAreEstimate, e.refusedCount], [2, 19 + 28, 0, true, true, 2]);
  assert.equal(e.estimatedSeconds, Math.round((estimateSpeechSeconds('We should leave now') + estimateSpeechSeconds('Not yet, wait for the others')) * 100) / 100);
  assert.deepEqual([e.allowance.unit, e.allowance.claimedPerMinute, e.allowance.dailyFree], ['neurons', 19, 10000]);
  assert.match(e.allowance.basis, /not re-measured/);
  assert.ok(e.unverified.length >= 5 && e.unverified.some((u) => /commercial film/.test(u)));
  const t = G.describeEstimate(p);
  assert.match(t, /2 spoken lines, 47 characters/); assert.match(t, /an estimate; the real length is measured/); assert.match(t, /Money charged by this page: 0/);
  assert.match(t, /2 cues will NOT be sent/); assert.match(t, /Nothing is sent until you confirm.*card payment/);
  assert.equal(G.planSound([D('a', 0, 'hi')], { route: 'fish' }).estimate.allowance.unit, 'unknown');
});
test('plan id follows the exact requests: editing a word, the route or the language changes it', () => {
  const a = G.planSound([D('a', 0, 'Hello')], {}).planId;
  assert.equal(G.planSound([D('a', 0, 'Hello')], {}).planId, a);
  assert.notEqual(G.planSound([D('a', 0, 'Hello!')], {}).planId, a);
  assert.notEqual(G.planSound([D('a', 0, 'Hello')], { lang: 'fr' }).planId, a);
  assert.notEqual(G.planSound([D('a', 0, 'Hello')], { route: 'fish' }).planId, a);
});

// ---- the free-list guard ---------------------------------------------------------------------------------------------------------------------------
test('guard: anything off the free list is refused (other paths, premium voice, speaker, other Fish models, a voice id, GET, bad bodies)', () => {
  const req = (path, body, method = 'POST') => ({ cueId: 'x', path, init: { method, body: typeof body === 'string' ? body : JSON.stringify(body) } });
  const good = [req('/v1/voice/speak', { text: 'Hi', lang: 'en' }), req('/v1/fish/speak', { text: 'Hi', model: 's2.1-pro-free', format: 'mp3' })];
  for (const g of good) assert.equal(G.assertFreeRequest(g), true);
  const bad = [
    req('/v1/fal/run', { text: 'Hi', kind: 'audio' }), req('/v1/chat', { text: 'Hi' }), req('/v1/voice/speak/', { text: 'Hi', lang: 'en' }), req('/v1/voice/transcribe', { text: 'Hi', lang: 'en' }),
    req('/v1/voice/speak', { text: 'Hi', lang: 'en', voice: 'premium' }), req('/v1/voice/speak', { text: 'Hi', lang: 'en', speaker: 'zeus' }), req('/v1/voice/speak', { text: 'Hi', lang: 'de' }), req('/v1/voice/speak', { text: 'x'.repeat(1501), lang: 'en' }),
    req('/v1/fish/speak', { text: 'Hi', model: 's2.1-pro', format: 'mp3' }), req('/v1/fish/speak', { text: 'Hi', model: 'drama-3', format: 'mp3' }), req('/v1/fish/speak', { text: 'Hi', format: 'mp3' }),
    req('/v1/fish/speak', { text: 'Hi', model: 's2.1-pro-free', format: 'wav' }), req('/v1/fish/speak', { text: 'Hi', model: 's2.1-pro-free', format: 'mp3', voice: 'abcdef123456' }), req('/v1/fish/speak', { text: 'Hi', model: 's2.1-pro-free', format: 'mp3', speed: 1.5 }),
    req('/v1/fish/clone', { text: 'Hi', model: 's2.1-pro-free', format: 'mp3' }), req('/v1/fish/speak', { text: 'x'.repeat(301), model: 's2.1-pro-free', format: 'mp3' }),
    req('/v1/voice/speak', { text: '  ', lang: 'en' }), req('/v1/voice/speak', 'not json'), req('/v1/voice/speak', '[1]'), req('/v1/voice/speak', { text: 'Hi', lang: 'en' }, 'GET'), null, {}, { path: '/v1/voice/speak', init: {} },
  ];
  for (const b of bad) assert.throws(() => G.assertFreeRequest(b), (e) => e.code === 'not_free', JSON.stringify(b));
});
test('the module names only four router paths (two to speak, two read-only account checks) and makes no network call of its own', () => {
  const src = readFileSync(new URL('../src/soundgen.mjs', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.deepEqual([...new Set(src.match(/\/v1\/[a-z/]+/g))].sort(), ['/v1/aws', '/v1/fish/speak', '/v1/fish/status', '/v1/voice/speak']);
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|localStorage|sessionStorage|indexedDB)\b|import\s*\(|\bAudioContext\b|new Audio\b|speechSynthesis/.test(src));
  assert.ok(!/['"]premium['"]|speaker\s*:/.test(src.replace(/'MeloTTS takes only text and lang \(no premium voice, no speaker\)\.'/, '')), 'the module never builds a premium or speaker request');
});

// ---- the confirmation: nothing is sent without it ---------------------------------------------------------------------------------------------------
test('confirmPlan: a plan with problems cannot be confirmed', () => {
  assert.throws(() => G.confirmPlan(G.planSound([CUES[2]], {})), (e) => e.code === 'not_ok');
  assert.throws(() => G.confirmPlan(null), (e) => e.code === 'not_ok');
});
test('runSound sends NOTHING without the matching confirmation (none, empty, wrong id, a confirmation for another plan, a tampered plan)', async () => {
  const plan = G.planSound(CUES, {}), other = G.planSound([D('z', 0, 'Other')], {});
  const tampered = { ...plan, requests: [{ ...plan.requests[0], init: { method: 'POST', body: JSON.stringify({ text: 'Different words', lang: 'en' }) } }, plan.requests[1]] };
  for (const [p, c] of [[plan, undefined], [plan, null], [plan, {}], [plan, { planId: plan.planId }], [plan, { planId: 'plan-00000000', confirmed: true }], [plan, G.confirmPlan(other)], [tampered, { planId: plan.planId, confirmed: true }], [null, { confirmed: true }]]) {
    const bridge = fake(); const out = await G.runSound(p, c, { bridge, decode: decodeWav });
    assert.equal(out.ok, false); assert.equal(out.stopped.code, 'not_confirmed'); assert.deepEqual(bridge.calls, []); assert.deepEqual(out.results, []);
  }
});
test('a confirmation is for one plan only: after the words change, the old confirmation sends nothing', async () => {
  const first = G.planSound([D('a', 0, 'Hello')], {}), c = G.confirmPlan(first), edited = G.planSound([D('a', 0, 'Hello again')], {});
  const bridge = fake(); const out = await G.runSound(edited, c, { bridge, decode: decodeWav });
  assert.equal(out.stopped.code, 'not_confirmed'); assert.deepEqual(bridge.calls, []);
});
test('signed out or not on a plan that allows words: stopped before any call', async () => {
  const plan = G.planSound(CUES, {});
  for (const [opts, code] of [[{ signed: false }, 'signed_out'], [{ paid: false }, 'not_paid']]) {
    const bridge = fake(opts); const out = await G.runSound(plan, G.confirmPlan(plan), { bridge, decode: decodeWav });
    assert.equal(out.stopped.code, code); assert.deepEqual(bridge.calls, []);
  }
  assert.equal((await G.runSound(plan, G.confirmPlan(plan), { decode: decodeWav })).stopped.code, 'no_bridge');
});

// ---- running --------------------------------------------------------------------------------------------------------------------------------------
test('MeloTTS run: one account check, then one request per line in order; audio kept as a Blob; the length is MEASURED from the audio, not the estimate', async () => {
  const progress = [];
  const plan = G.planSound(CUES, { route: 'melo', lang: 'en' }), bridge = fake();
  const out = await G.runSound(plan, G.confirmPlan(plan), { bridge, decode: decodeWav, onProgress: (p) => progress.push(p) });
  assert.equal(out.ok, true); assert.equal(out.stopped, null); assert.equal(out.ran, 2);
  assert.deepEqual(bridge.calls.map((c) => [c.via, c.path, c.init.method]), [['api', '/v1/aws', 'GET'], ['apiRaw', '/v1/voice/speak', 'POST'], ['apiRaw', '/v1/voice/speak', 'POST']]);
  assert.deepEqual(bridge.calls.slice(1).map((c) => JSON.parse(c.init.body).text), ['We should leave now', 'Not yet, wait for the others']);
  const [r] = out.results;
  assert.equal(r.seconds, 1.25); assert.equal(r.lengthSource, 'measured'); assert.notEqual(r.seconds, r.estimatedSeconds);
  assert.equal(r.estimatedSeconds, estimateSpeechSeconds('We should leave now'));
  assert.ok(r.blob instanceof Blob); assert.equal(r.blob.type, 'audio/wav'); assert.equal(r.blob.size, r.bytes);
  assert.deepEqual(progress.map((p) => [p.done, p.total, p.cueId]), [[1, 2, 'snd-1'], [2, 2, 'snd-2']]);
});
test('a decoder that fails still returns the audio, marked unmeasured (no invented length)', async () => {
  const plan = G.planSound([D('a', 0, 'Hello')], {}), out = await G.runSound(plan, G.confirmPlan(plan), { bridge: fake(), decode: async () => { throw new Error('no'); } });
  assert.equal(out.ok, true); assert.deepEqual([out.results[0].seconds, out.results[0].lengthSource], [null, 'unmeasured']);
  const none = await G.runSound(plan, G.confirmPlan(plan), { bridge: fake() }); assert.equal(none.results[0].lengthSource, 'unmeasured');
  const zero = await G.runSound(plan, G.confirmPlan(plan), { bridge: fake(), decode: async () => 0 }); assert.equal(zero.results[0].seconds, null);
});
test('Polly trap: if the account has Amazon Polly on for read-aloud, MeloTTS is not called at all; an unreadable account check also stops it (fails closed)', async () => {
  const r = await go(CUES, { route: 'melo' }, { aws: { connected: true, use: { speak: true } } });
  assert.equal(r.out.stopped.code, 'polly_on'); assert.match(r.out.stopped.message, /AWS may charge/); assert.deepEqual(r.bridge.calls.map((c) => c.path), ['/v1/aws']);
  for (const aws of [{}, null, { use: {} }, { use: { speak: 'yes' } }]) assert.equal((await go(CUES, { route: 'melo' }, { aws })).out.stopped.code, 'preflight_failed');
  const down = await go(CUES, { route: 'melo' }, { preflightError: true }); assert.equal(down.out.stopped.code, 'preflight_failed'); assert.deepEqual(down.bridge.calls.map((c) => c.path), ['/v1/aws']);
});
test('Polly answer: a reply that names Amazon Polly stops the run after that line and sends no more', async () => {
  const { out, bridge } = await go(CUES, { route: 'melo' }, { speak: async () => new Response(wav(1), { status: 200, headers: { 'Content-Type': 'audio/mpeg', 'X-Syok-Voice': 'Amazon Polly Joanna' } }) });
  assert.equal(out.ok, false); assert.equal(out.stopped.code, 'polly_used'); assert.deepEqual(out.results, []);
  assert.equal(bridge.calls.filter((c) => c.path === '/v1/voice/speak').length, 1);
});
test('a payment or credit answer (402, 403) stops at once; so do rate limits, a missing speech service, other errors and bad audio; nothing is retried', async () => {
  for (const [status, code] of [[402, 'payment'], [403, 'payment'], [429, 'rate_limited'], [503, 'no_ai'], [500, 'failed'], [502, 'failed']]) {
    const { out, bridge } = await go(CUES, { route: 'melo' }, { speak: async () => new Response('{}', { status, headers: { 'Content-Type': 'application/json' } }) });
    assert.equal(out.stopped.code, code, String(status)); assert.equal(bridge.calls.filter((c) => c.path === '/v1/voice/speak').length, 1, 'no retry');
  }
  const html = await go(CUES, { route: 'melo' }, { speak: async () => new Response('<html>', { status: 200, headers: { 'Content-Type': 'text/html' } }) }); assert.equal(html.out.stopped.code, 'bad_audio');
  const tiny = await go(CUES, { route: 'melo' }, { speak: async () => new Response(new Uint8Array(10), { status: 200, headers: { 'Content-Type': 'audio/mpeg' } }) }); assert.equal(tiny.out.stopped.code, 'bad_audio');
  const thrown = await go(CUES, { route: 'melo' }, { speak: async () => { throw Object.assign(new Error('x'), { status: 402 }); } }); assert.equal(thrown.out.stopped.code, 'payment');
  const second = await go(CUES, { route: 'melo' }, { speak: async (init, calls) => (calls.filter((c) => c.path === '/v1/voice/speak').length === 1 ? new Response(wav(1), { status: 200, headers: { 'Content-Type': 'audio/wav' } }) : new Response('{}', { status: 402 })) });
  assert.equal(second.out.ran, 1); assert.equal(second.out.stopped.code, 'payment'); assert.equal(second.out.results.length, 1);   // the first line's audio is kept
});
test('Fish free run: account check for a saved key and the free model, then the free model only; audio comes back as a data address and is measured', async () => {
  const { out, bridge } = await go(CUES, { route: 'fish' }, {});
  assert.equal(out.ok, true); assert.equal(out.results.length, 2); assert.equal(out.results[0].seconds, 1.25); assert.equal(out.results[0].route, 'fish');
  assert.deepEqual(bridge.calls.map((c) => [c.via, c.path]), [['api', '/v1/fish/status'], ['api', '/v1/fish/speak'], ['api', '/v1/fish/speak']]);
  for (const c of bridge.calls.slice(1)) assert.deepEqual(JSON.parse(c.init.body).model, 's2.1-pro-free');
});
test('Fish free: no saved key, the free model not listed, or an answer from another model each stop the run', async () => {
  assert.equal((await go(CUES, { route: 'fish' }, { fish: { hasKey: false, models: ['s2.1-pro-free'] } })).out.stopped.code, 'no_fish_key');
  const nokey = await go(CUES, { route: 'fish' }, { fish: { hasKey: false } }); assert.deepEqual(nokey.bridge.calls.map((c) => c.path), ['/v1/fish/status']);
  assert.equal((await go(CUES, { route: 'fish' }, { fish: { hasKey: true, models: ['s2.1-pro'] } })).out.stopped.code, 'preflight_failed');
  assert.equal((await go(CUES, { route: 'fish' }, { fish: null })).out.stopped.code, 'preflight_failed');
  const other = await go(CUES, { route: 'fish' }, { fishSpeak: async () => ({ url: `data:audio/wav;base64,${b64(wav(1))}`, model: 's2.1-pro' }) });
  assert.equal(other.out.stopped.code, 'model_mismatch'); assert.deepEqual(other.out.results, []);
  for (const url of ['https://x.test/a.mp3', 'data:text/html;base64,AAAA', 'data:audio/wav;base64,@@@']) assert.equal((await go(CUES, { route: 'fish' }, { fishSpeak: async () => ({ url, model: 's2.1-pro-free' }) })).out.stopped.code, 'bad_audio', url);
  assert.equal((await go(CUES, { route: 'fish' }, { fishSpeak: async () => { throw Object.assign(new Error('Fish Audio says your account has no credit left.'), { status: 402 }); } })).out.stopped.code, 'payment');
});
test('an aborted run stops before the next request', async () => {
  const plan = G.planSound(CUES, {}), ctl = new AbortController(), bridge = fake({ speak: async () => { ctl.abort(); return new Response(wav(1), { status: 200, headers: { 'Content-Type': 'audio/wav' } }); } });
  const out = await G.runSound(plan, G.confirmPlan(plan), { bridge, decode: decodeWav, signal: ctl.signal });
  assert.equal(out.ran, 1); assert.equal(out.stopped.code, 'aborted'); assert.equal(bridge.calls.filter((c) => c.path === '/v1/voice/speak').length, 1);
});
test('runSound never throws on a hostile bridge or plan', async () => {
  const plan = G.planSound(CUES, {});
  const out = await G.runSound(plan, G.confirmPlan(plan), { bridge: { signedIn: () => true, isPaid: () => true, api: async () => { throw new Error('boom'); }, apiRaw: async () => { throw new Error('boom'); } }, decode: decodeWav });
  assert.equal(out.stopped.code, 'preflight_failed');
});

// ---- timing by real length --------------------------------------------------------------------------------------------------------------------------
test('timedLines: uses the measured length, falls back to the estimate and says so, warns about running past the shot and about overlap', () => {
  const cues = [{ ...D('a', 0, 'We should leave now'), cast: 'p1' }, { ...D('b', 1, 'Wait for me please'), cast: 'p1' }, { ...D('c', 4, 'Late line here'), cast: 'p2' }];
  const results = [{ cueId: 'a', ok: true, seconds: 3, lengthSource: 'measured' }, { cueId: 'b', ok: true, seconds: 2, lengthSource: 'measured' }, { cueId: 'c', ok: true, seconds: null, lengthSource: 'unmeasured' }];
  const { lines, warnings } = G.timedLines({ length: 5 }, cues, results);
  assert.deepEqual(lines.map((l) => [l.cueId, l.start, l.end, l.source]), [['a', 0, 3, 'measured'], ['b', 1, 3, 'measured'], ['c', 4, 5.2, 'estimate']]);
  assert.equal(warnings.length, 2);
  assert.match(warnings.find((w) => /still speaking/.test(w)), /Line "b" starts at 1 s.*until 3 s/);
  assert.match(warnings.find((w) => /past the end/.test(w)), /Line "c" runs 0\.2 s past the end of the 5 s shot \(estimate/);
  assert.deepEqual(G.timedLines({ length: 5 }, cues, []).lines, []);
  assert.deepEqual(G.timedLines(null, null, null), { lines: [], warnings: [] });
});

// ---- the per-shot switch ----------------------------------------------------------------------------------------------------------------------------
test('Sound switch per shot: nothing is on by default; only switched-on shots are returned, in shot order', () => {
  const shots = [{ id: 'shot-a' }, { id: 'shot-b' }, { id: 'shot-c' }];
  assert.deepEqual(G.shotsToMake(shots, []), []); assert.deepEqual(G.shotsToMake(shots, undefined), []);
  assert.deepEqual(G.shotsToMake(shots, new Set(['shot-c', 'shot-a', 'nope'])).map((s) => s.id), ['shot-a', 'shot-c']);
});
