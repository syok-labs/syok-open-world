import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/connectors.mjs';

const listOf = (...servers) => ({ servers, maxCustom: 24 });
const ready = { id: 'exa', label: 'Exa web search', url: 'https://mcp.exa.ai/mcp', icon: 'x', blurb: 'Search.', keyHeader: 'x-api-key', keyHint: 'Optional key', signup: 'https://example.com' };
const mine = { id: 'c-acme', label: 'Acme', url: 'https://acme.example/mcp', custom: true, hasKey: true, oauth: false };
const web = { id: 'a-shop', label: 'Shop', url: 'https://api.shop.example', custom: true, api: true, hasKey: false, oauth: false };

test('each call is the router route and body, with empty optional fields left out', () => {
  const at = (c) => [c.init.method, c.path, c.init.body === undefined ? undefined : JSON.parse(c.init.body)];
  assert.deepEqual(at(C.calls.list()), ['GET', '/v1/work/mcp', undefined]);
  assert.deepEqual(at(C.calls.addMcp({ label: 'A', url: 'u', token: '' })), ['POST', '/v1/work/mcp/custom', { label: 'A', url: 'u' }]);
  assert.deepEqual(at(C.calls.addMcp({ label: '', url: 'u', token: 'k' }))[2], { label: '', url: 'u', token: 'k' });
  assert.deepEqual(at(C.calls.removeOwn('c-acme')), ['DELETE', '/v1/work/mcp/custom/c-acme', undefined]);
  assert.deepEqual(at(C.calls.saveKey('exa', 'k1')), ['PUT', '/v1/work/mcp/key/exa', { key: 'k1' }]);
  assert.deepEqual(at(C.calls.removeKey('exa')), ['DELETE', '/v1/work/mcp/key/exa', undefined]);
  assert.deepEqual(at(C.calls.tools('exa')), ['POST', '/v1/work/mcp/exa/tools', {}]);
  assert.deepEqual(at(C.calls.call('exa', 't', { a: 1 })), ['POST', '/v1/work/mcp/exa/call', { tool: 't', arguments: { a: 1 } }]);
  assert.deepEqual(at(C.calls.preview('x')), ['POST', '/v1/work/webapi/preview', { text: 'x' }]);
  assert.deepEqual(at(C.calls.save({ text: 'x', baseUrl: 'b', label: 'L' })), ['POST', '/v1/work/webapi/save', { text: 'x', label: 'L', baseUrl: 'b' }]);
  assert.deepEqual(at(C.calls.oauthStart({ label: 'A', url: 'u', redirectUri: 'r' }))[2], { label: 'A', url: 'u', redirectUri: 'r' });
  assert.deepEqual(at(C.calls.oauthFinish({ state: 's', code: 'c' })), ['POST', '/v1/work/mcp/oauth/finish', { state: 's', code: 'c' }]);
  for (const bad of ['', '../x', 'A', 'a/b', 'a'.repeat(41), 7, null]) assert.throws(() => C.calls.tools(bad), String(bad));
});

test('the list: kinds, counts, which ones take a key, and only the host of an address', () => {
  const r = C.parseList(listOf(ready, mine, web, { ...mine, id: 'c-q', url: 'https://h.example/mcp?apiKey=SECRET' }));
  assert.ok(r.ok);
  assert.deepEqual(r.value.servers.map((s) => [s.kind, s.takesKey, s.host]), [['Ready-made', true, 'mcp.exa.ai'], ['Your MCP server', false, 'acme.example'], ['Your web API', true, 'api.shop.example'], ['Your MCP server', false, 'h.example']]);
  assert.equal(r.value.used, 3);
  assert.equal(r.value.maxCustom, 24);
  assert.ok(!JSON.stringify(r.value).includes('SECRET'));
});

test('hostile lists: wrong types are refused, bad entries are skipped and counted, huge and control text is cut', () => {
  for (const bad of [null, 3, 'x', [], {}, { servers: {}, maxCustom: 24 }, { servers: [], maxCustom: '24' }, { servers: [], maxCustom: 0 }, { servers: [], maxCustom: 1e9 }]) assert.equal(C.parseList(bad).ok, false, JSON.stringify(bad));
  const r = C.parseList(listOf(null, 1, { ...mine, id: '../etc' }, { ...mine, url: 'javascript:alert(1)' }, { ...mine, url: 'http://plain.example' }, { ...mine, label: 9 }, mine, mine, { ...mine, id: 'c-long', label: `<img src=x onerror=1>\u202e${'a'.repeat(5000)}`, custom: 'yes', oauth: 'yes', hasKey: 'yes' }));
  assert.ok(r.ok);
  assert.equal(r.value.servers.length, 2);
  assert.equal(r.value.skipped, 7);
  const long = r.value.servers[1];
  assert.ok(long.label.startsWith('<img src=x') && long.label.length <= 80 && !long.label.includes('\u202e'));
  assert.deepEqual([long.custom, long.oauth, long.hasKey], [false, false, false]);
  assert.equal(C.parseList({ servers: Array.from({ length: 500 }, (_, i) => ({ ...mine, id: `c-${i}` })), maxCustom: 24 }).value.servers.length, 200);
});

test('adding, saving, ok, tools and call answers are checked', () => {
  assert.deepEqual(C.parseAdded({ ok: true, server: { label: 'A' }, tools: 3 }).value, { label: 'A', tools: 3, warnings: [] });
  for (const bad of [{ ok: true }, { ok: 'true', server: { label: 'A' }, tools: 1 }, { ok: true, server: { label: 'A' }, tools: '1' }, { ok: true, server: {}, tools: 1 }]) assert.equal(C.parseAdded(bad).ok, false);
  assert.equal(C.parseOk({ ok: true }).ok, true);
  assert.equal(C.parseOk({}).ok, false);
  const t = C.parseTools({ server: { name: 'x' }, tools: [{ name: 'a', description: 5, inputSchema: [] }, { name: '' }, null, { name: 'x'.repeat(500) }] });
  assert.deepEqual(t.value.tools, [{ name: 'a', description: '', schema: { type: 'object' } }]);
  assert.equal(t.value.skipped, 3);
  assert.equal(C.parseTools({ tools: [] }).ok, false);
  const c = C.parseCallResult({ isError: false, text: `<script>1</script>\n\u0000${'z'.repeat(900_000)}`, images: -1, ui: { uri: 'ui://x', html: '<b>' } });
  assert.ok(c.value.text.startsWith('<script>1</script>\nzz'));
  assert.ok(c.value.text.length <= 400_000 && c.value.truncated && c.value.card && c.value.images === 0);
  assert.ok(!('ui' in c.value));
  for (const bad of [null, {}, { text: 'a' }, { text: 1, isError: false }, { text: 'a', isError: 'no' }]) assert.equal(C.parseCallResult(bad).ok, false);
});

test('the preview answer: an API, an MCP config, and refusals of odd shapes', () => {
  const api = { ok: true, kind: 'openapi', title: 'T', baseUrl: 'https://api.example.com', auth: { type: 'bearer', tokenFound: false }, tools: [{ name: 'a', description: 'd', inputSchema: { type: 'object' } }], warnings: ['w', 3] };
  const r = C.parsePreview(api);
  assert.ok(r.ok);
  assert.equal(r.value.baseUrl, 'https://api.example.com');
  assert.deepEqual(r.value.warnings, ['w']);
  for (const bad of [{ ...api, ok: false }, { ...api, kind: 'zip' }, { ...api, baseUrl: 'http://x.example' }, { ...api, auth: { type: 'magic' } }, { ...api, tools: {} }, { ...api, warnings: 'w' }, { ...api, kind: 'mcp' }]) assert.equal(C.parsePreview(bad).ok, false);
  const m = C.parsePreview({ ok: true, kind: 'mcp', title: 'MCP config', baseUrl: '', auth: { type: 'none' }, tools: [], warnings: [], servers: [{ label: 'a', url: 'https://a.example/mcp', hasHeaders: true }, { label: 'b', url: 'ftp://b' }, { url: 'https://c.example' }] });
  assert.deepEqual(m.value.servers, [{ label: 'a', url: 'https://a.example/mcp', host: 'a.example', hasHeaders: true }]);
  assert.equal(C.parseOAuthStart({ ok: true, authUrl: 'https://auth.example/a?x=1' }).value.host, 'auth.example');
  for (const u of ['javascript:alert(1)', 'http://auth.example', 'https://u:p@auth.example', 5]) assert.equal(C.parseOAuthStart({ ok: true, authUrl: u }).ok, false, String(u));
});

test('refusals become plain words', () => {
  const e = (status, data, extra = {}) => Object.assign(new Error('x'), { status, data, ...extra });
  assert.equal(C.refusal(e(400, { error: 'That doesn’t look like a key — copy it again.' })).message, 'That doesn’t look like a key — copy it again.');
  assert.equal(C.refusal(e(402, { error: 'paid_feature', message: 'Work Studio is part of the paid plan.' })).kind, 'plan');
  assert.equal(C.refusal(e(404, { error: 'not_found' })).kind, 'old-router');
  assert.equal(C.refusal(e(404, {})).kind, 'old-router');
  assert.equal(C.refusal(e(404, { error: 'Unknown MCP connector.' })).message, 'Unknown MCP connector.');
  assert.equal(C.refusal(e(401, { error: 'unauthorized' })).kind, 'signin');
  assert.equal(C.refusal(e(500, { error: 'boom' })).message, 'Your router refused this (status 500).');
  assert.equal(C.refusal(new TypeError('network')).kind, 'offline');
  assert.equal(C.refusal(Object.assign(new Error('The connection to Syok is off.'), { code: 'connections_off' })).message, 'The connection to Syok is off.');
  assert.equal(C.mayHaveRun({ kind: 'offline', status: 0 }), true);
  assert.equal(C.mayHaveRun({ kind: 'refused', status: 502 }), true);
  assert.equal(C.mayHaveRun({ kind: 'refused', status: 400 }), false);
  assert.equal(C.hideSecret('bad key sk-12345 here', 'sk-12345'), 'bad key (your key) here');
});

const SCHEMA = { type: 'object', required: ['q', 'idempotency_key'], properties: {
  q: { type: 'string', description: '<b>words</b>' }, n: { type: 'integer', default: 5 }, x: { type: ['null', 'number'] }, on: { type: 'boolean' }, pick: { enum: ['a', 2, true] },
  list: { type: 'array' }, obj: { type: 'object' }, maybe: { anyOf: [{ type: 'string' }, { type: 'null' }] }, plain: {}, idempotency_key: { type: 'string' } } };

test('form fields from a tool schema', () => {
  const f = C.fieldsFromSchema(SCHEMA);
  assert.deepEqual(f.fields.map((x) => [x.name, x.kind, x.required]), [['q', 'text', true], ['n', 'number', false], ['x', 'number', false], ['on', 'boolean', false], ['pick', 'choice', false], ['list', 'json', false], ['obj', 'json', false], ['maybe', 'json', false], ['plain', 'text', false]]);
  assert.equal(f.fields[1].fallback, '5');
  assert.match(f.notes[0], /idempotency_key/);
  assert.deepEqual(C.fieldsFromSchema({ type: 'object' }), { fields: [], free: true, notes: [] });
  assert.equal(C.fieldsFromSchema({ type: 'object', properties: {} }).free, false);
  for (const bad of [null, 5, 'x', { properties: [] }]) assert.equal(C.fieldsFromSchema(bad).fields.length, 0);
  assert.equal(C.fieldsFromSchema({ properties: Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`k${i}`, {}])) }).fields.length, C.MAX_FIELDS);
});

test('values become arguments with the right types, and problems are said plainly', () => {
  const f = C.fieldsFromSchema(SCHEMA);
  const run = (o) => C.argsFromValues(f, new Map(Object.entries(o)));
  assert.deepEqual(run({ q: ' hi ', n: '3', x: '-1.5', on: 'false', pick: '1', list: '[1,2]', obj: '{"a":1}', maybe: '"w"', plain: 'p' }).args, { q: ' hi ', n: 3, x: -1.5, on: false, pick: 2, list: [1, 2], obj: { a: 1 }, maybe: 'w', plain: 'p' });
  assert.deepEqual(run({ q: 'a' }), { ok: true, args: { q: 'a' }, empty: ['n'] });
  for (const [values, want] of [[{}, /is required/], [{ q: 'a', n: '1.5' }, /whole number/], [{ q: 'a', x: 'abc' }, /must be a number/], [{ q: 'a', list: '{' }, /not valid JSON/], [{ q: 'a', list: '{}' }, /JSON list/], [{ q: 'a', obj: '[]' }, /JSON object/], [{ q: 'a', obj: 'null' }, /null/], [{ q: 'a', maybe: '{"a":1}' }, /plain text/], [{ q: 'a', pick: '9' }, /Choose/], [{ q: 'a', obj: `{"a":"${'z'.repeat(C.MAX_JSON_FIELD)}"}` }, /too long/]]) {
    const r = run(values);
    assert.equal(r.ok, false, JSON.stringify(values).slice(0, 60));
    assert.match(r.error, want);
  }
});

test('__proto__ and friends never become a prototype or a sent name', () => {
  const schema = JSON.parse('{"type":"object","required":["__proto__"],"properties":{"__proto__":{"type":"string"},"constructor":{"type":"string"},"ok":{"type":"object"}}}');
  const f = C.fieldsFromSchema(schema);
  assert.deepEqual(f.fields.map((x) => x.name), ['ok']);
  assert.equal(f.notes.length, 2);
  for (const json of ['{"__proto__":{"polluted":1}}', '{"a":[{"constructor":1}]}', `${'['.repeat(100)}${']'.repeat(100)}`]) assert.equal(C.argsFromValues(f, new Map([['ok', json]])).ok, false);
  const free = C.fieldsFromSchema({ type: 'object' });
  assert.equal(C.argsFromValues(free, new Map([['', '{"__proto__":{"polluted":1}}']])).ok, false);
  assert.equal(C.argsFromValues(free, new Map([['', '[1]']])).ok, false);
  assert.deepEqual(C.argsFromValues(free, new Map([['', '{"a":1}']])).args, { a: 1 });
  assert.equal({}.polluted, undefined);
});

test('the sign-in return address and what comes back in it', () => {
  const loc = (protocol, hostname, pathname = '/syok-open-world/') => ({ protocol, hostname, pathname, origin: `${protocol}//${hostname}` });
  assert.equal(C.redirectFor(loc('https:', 'syok-ai.com')), ['https:', '', 'syok-ai.com', 'syok-open-world', ''].join('/'));
  assert.ok(C.redirectFor(loc('https:', 'www.syok-ai.com')));
  for (const [p, h] of [['http:', 'syok-ai.com'], ['https:', 'evilsyok-ai.com'], ['https:', 'syok-ai.com.evil.example'], ['https:', '127.0.0.1']]) assert.equal(C.redirectFor(loc(p, h)), null, h);
  const state = 'S'.repeat(32);
  assert.deepEqual(C.parseSignInReturn(`?code=abc.def&state=${state}`), { state, code: 'abc.def' });
  assert.deepEqual(C.parseSignInReturn(`?error=access_denied&state=${state}`), { state, error: 'access_denied' });
  for (const s of ['', '?code=abcd', `?state=${state}`, '?code=abcd&state=short', `?code=a b<&state=${state}`, undefined]) assert.equal(C.parseSignInReturn(s), null, String(s));
});

test('the client for other pages calls once, never again, and returns plain results', async () => {
  const seen = [];
  const client = C.createConnectorClient(async (path, init) => {
    seen.push([path, init.method]);
    if (path.endsWith('/call')) throw Object.assign(new Error('x'), { status: 502, data: { error: 'The MCP server answered 500.' } });
    if (path.endsWith('/tools')) return { nonsense: true };
    return listOf(ready);
  });
  assert.equal((await client.list()).value.servers[0].id, 'exa');
  assert.deepEqual(await client.call('exa', 't', {}), { ok: false, kind: 'refused', status: 502, message: 'The MCP server answered 500.' });
  assert.equal((await client.tools('exa')).ok, false);
  assert.equal((await client.tools('NOT AN ID')).ok, false);
  assert.deepEqual(seen, [['/v1/work/mcp', 'GET'], ['/v1/work/mcp/exa/call', 'POST'], ['/v1/work/mcp/exa/tools', 'POST']]);
});
