/* Connectors: the pure rules (no DOM, no network, no storage). A connector lets the person's own Syok router use an outside app or web service:
   a ready-made one, their own MCP server, or their own web API. Keys and sign-ins live in that router. This file builds each call as { path, init },
   checks every answer strictly, turns refusals into plain words and turns a tool's input schema into form fields.

   For another page: createConnectorClient(bridge.api) gives list(), tools(id) and call(id, tool, args). Each resolves to
   { ok: true, value } or { ok: false, message, kind, status } and nothing is ever tried a second time here. A tool call can spend the
   other app's credits or change things there, and no price is known, so the page that calls it must first show the connector, the tool and the
   values and ask the person to agree (see site/editor/page-connectors.js). */

export const ROUTE = '/v1/work/mcp';
export const WEBAPI_ROUTE = '/v1/work/webapi';
export const MAX_PASTE = 1_500_000;
export const MAX_JSON_FIELD = 100_000;
export const MAX_SHOWN = 20_000;
export const MAX_FIELDS = 100;
const MAX_ANSWER = 400_000;
const ID = /^[a-z0-9-]{1,40}$/;
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
export const AUTH_TYPES = Object.freeze([['', 'As found in what you pasted'], ['none', 'No key'], ['bearer', 'Bearer token'], ['header', 'In a header'], ['query', 'In the address'], ['basic', 'User name and password (basic)']]);

const UNREADABLE = 'Your router sent an answer this page could not read, so nothing is shown.';

/* ---- small checks ---- */
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const get = (o, k) => (isObj(o) && own(o, k) ? o[k] : undefined);
/* Text from outside: control and direction characters removed (line breaks and tabs stay), cut to max. Not a string: ''. */
export function cleanText(v, max = 2000) {
  if (typeof v !== 'string') return '';
  return v.slice(0, max * 2).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, max);
}
const oneLine = (v, max) => cleanText(v, max).replace(/\s+/g, ' ').trim();
/* What a person is asked to agree to is shown in full: a character that cannot be seen, or that turns the reading order round, is written out as its code. */
export const visible = (text) => String(text).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
function httpsUrl(v) {
  if (typeof v !== 'string' || v.length > 4000) return null;
  try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password ? u : null; } catch { return null; }
}
const good = (value) => ({ ok: true, value });
const bad = (error = UNREADABLE) => ({ ok: false, error });

/* ---- the calls ---- */
const post = (body) => ({ method: 'POST', body: JSON.stringify(body) });
const needId = (id) => { if (typeof id !== 'string' || !ID.test(id)) throw new Error('That connector name cannot be used in an address.'); return id; };
const filled = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'string' && v !== ''));

export const calls = Object.freeze({
  list: () => ({ path: ROUTE, init: { method: 'GET' } }),
  addMcp: ({ label = '', url = '', token = '' } = {}) => ({ path: `${ROUTE}/custom`, init: post({ label, url, ...filled({ token }) }) }),
  removeOwn: (id) => ({ path: `${ROUTE}/custom/${needId(id)}`, init: { method: 'DELETE' } }),
  saveKey: (id, key) => ({ path: `${ROUTE}/key/${needId(id)}`, init: { method: 'PUT', body: JSON.stringify({ key }) } }),
  removeKey: (id) => ({ path: `${ROUTE}/key/${needId(id)}`, init: { method: 'DELETE' } }),
  tools: (id) => ({ path: `${ROUTE}/${needId(id)}/tools`, init: post({}) }),
  call: (id, tool, args) => ({ path: `${ROUTE}/${needId(id)}/call`, init: post({ tool, arguments: args }) }),
  oauthStart: ({ label = '', url = '', redirectUri = '', clientId = '', clientSecret = '' } = {}) => ({ path: `${ROUTE}/oauth/start`, init: post({ label, url, redirectUri, ...filled({ clientId, clientSecret }) }) }),
  oauthFinish: ({ state = '', code = '' } = {}) => ({ path: `${ROUTE}/oauth/finish`, init: post({ state, code }) }),
  preview: (text, baseUrl = '') => ({ path: `${WEBAPI_ROUTE}/preview`, init: post({ text, ...filled({ baseUrl }) }) }),
  save: ({ label = '', text = '', baseUrl = '', token = '', authType = '', authName = '' } = {}) => ({ path: `${WEBAPI_ROUTE}/save`, init: post({ text, ...filled({ label, baseUrl, token, authType, authName }) }) }),
});

/* ---- answers ---- */
export function parseList(a) {
  const servers = get(a, 'servers'), max = get(a, 'maxCustom');
  if (!Array.isArray(servers) || !Number.isInteger(max) || max < 1 || max > 1000) return bad();
  const out = [], seen = new Set();
  let skipped = Math.max(0, servers.length - 200);
  for (const s of servers.slice(0, 200)) {
    const id = get(s, 'id'), url = httpsUrl(get(s, 'url')), label = oneLine(get(s, 'label'), 80);
    if (typeof id !== 'string' || !ID.test(id) || seen.has(id) || !url || !label) { skipped++; continue; }
    seen.add(id);
    const custom = get(s, 'custom') === true, api = custom && get(s, 'api') === true, oauth = custom && get(s, 'oauth') === true;
    const keyHeader = !custom && typeof get(s, 'keyHeader') === 'string' && get(s, 'keyHeader') !== '';
    out.push({
      id, label, host: url.host, custom, api, oauth, hasKey: get(s, 'hasKey') === true,
      kind: !custom ? 'Ready-made' : api ? 'Your web API' : 'Your MCP server',
      about: oneLine(get(s, 'blurb'), 400), keyHint: oneLine(get(s, 'keyHint'), 200),
      /* the router saves or removes a key only for web APIs and for ready-made connectors that name a key header */
      takesKey: api || keyHeader,
    });
  }
  return good({ servers: out, maxCustom: max, used: out.filter((s) => s.custom).length, skipped });
}

export function parseOk(a) { return get(a, 'ok') === true ? good({}) : bad(); }

/* The answer of adding a server, saving a web API and finishing a sign-in. */
export function parseAdded(a) {
  const server = get(a, 'server'), tools = get(a, 'tools'), label = oneLine(get(server, 'label'), 80);
  if (get(a, 'ok') !== true || !label || !Number.isInteger(tools) || tools < 0 || tools > 100000) return bad();
  const warnings = Array.isArray(get(a, 'warnings')) ? a.warnings.slice(0, 40).map((w) => oneLine(w, 600)).filter(Boolean) : [];
  return good({ label, tools, warnings });
}

function parseTool(t) {
  const name = get(t, 'name');
  if (typeof name !== 'string' || !name || name.length > 200) return null;
  const schema = get(t, 'inputSchema');
  return { name, description: cleanText(get(t, 'description'), 2000), schema: isObj(schema) ? schema : { type: 'object' } };
}
const toolList = (list) => {
  const tools = list.slice(0, 100).map(parseTool);
  return { tools: tools.filter(Boolean), skipped: tools.filter((t) => !t).length + Math.max(0, list.length - 100) };
};
export function parseTools(a) {
  const tools = get(a, 'tools');
  return isObj(get(a, 'server')) && Array.isArray(tools) ? good(toolList(tools)) : bad();
}

/* Only the text, the error mark and the counts are taken. Anything else in the answer (an app's own card, say) is left alone. */
export function parseCallResult(a) {
  const text = get(a, 'text'), isError = get(a, 'isError');
  if (typeof text !== 'string' || typeof isError !== 'boolean') return bad();
  const images = get(a, 'images');
  return good({ text: cleanText(text, MAX_ANSWER), isError, truncated: get(a, 'truncated') === true || text.length > MAX_ANSWER, images: Number.isInteger(images) && images > 0 ? images : 0, card: isObj(get(a, 'ui')) });
}

export function parsePreview(a) {
  const kind = get(a, 'kind'), tools = get(a, 'tools'), warnings = get(a, 'warnings');
  if (get(a, 'ok') !== true || !['openapi', 'curl', 'mcp'].includes(kind) || !Array.isArray(tools) || !Array.isArray(warnings)) return bad();
  const auth = get(a, 'auth'), base = kind === 'mcp' ? '' : httpsUrl(get(a, 'baseUrl'));
  if (kind !== 'mcp' && (!base || !AUTH_TYPES.some(([t]) => t && t === get(auth, 'type')))) return bad();
  const servers = [];
  if (kind === 'mcp') {
    if (!Array.isArray(get(a, 'servers'))) return bad();
    for (const s of a.servers.slice(0, 40)) {
      const u = httpsUrl(get(s, 'url')), label = oneLine(get(s, 'label'), 60);
      if (u && label) servers.push({ label, url: get(s, 'url'), host: u.host, hasHeaders: get(s, 'hasHeaders') === true });
    }
  }
  return good({
    kind, title: oneLine(get(a, 'title'), 120) || 'Web API', baseUrl: kind === 'mcp' ? '' : get(a, 'baseUrl'),
    auth: kind === 'mcp' ? null : { type: get(auth, 'type'), name: oneLine(get(auth, 'name'), 64), tokenFound: get(auth, 'tokenFound') === true },
    ...toolList(tools), servers, warnings: warnings.slice(0, 60).map((w) => oneLine(w, 800)).filter(Boolean),
  });
}

export function parseOAuthStart(a) {
  const url = httpsUrl(get(a, 'authUrl'));
  return get(a, 'ok') === true && url ? good({ authUrl: url.href, host: url.host }) : bad();
}

/* ---- refusals ---- */
/* err is what bridge.api throws: { message, status, code, data }. kind: 'old-router' | 'signin' | 'plan' | 'off' | 'offline' | 'refused'. */
export function refusal(err) {
  const status = Number.isInteger(err?.status) ? err.status : 0, data = isObj(err?.data) ? err.data : {};
  const said = oneLine(get(data, 'message'), 600) || oneLine(get(data, 'error'), 600);
  const out = (kind, message) => ({ kind, message, status });
  if (err?.code === 'connections_off') return out('off', oneLine(err.message, 300));
  if (!status) return out('offline', 'Your router could not be reached, or the connection broke.');
  if (status === 401) return out('signin', 'Your Syok sign-in has ended. Sign in again, then retry.');
  if (status === 404 && (!said || said === 'not_found')) return out('old-router', 'Your Syok router does not offer this yet. It may need an update, or your own router may not be set up in the Syok app.');
  const sentence = said.includes(' ') ? said : `Your router refused this (status ${status}).`;
  return out(status === 402 ? 'plan' : 'refused', sentence);
}
/* After a tool call that failed this way the other app may still have done the work. */
export const mayHaveRun = (r) => r.kind === 'offline' || r.status >= 500;
/* Takes a key the person just typed out of a sentence, in case an outside service repeated it. */
export const hideSecret = (text, secret) => (typeof secret === 'string' && secret.length >= 4 ? String(text).split(secret).join('(your key)') : String(text));

/* ---- form fields from a tool's input schema ---- */
const PRIMITIVE = (v) => typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v));
const shownValue = (v) => (v === undefined ? '' : oneLine(JSON.stringify(v) ?? '', 120));

function fieldOf(name, raw, required) {
  const p = isObj(raw) ? raw : {};
  const t = get(p, 'type');
  const type = Array.isArray(t) ? t.find((x) => x !== 'null') : t;
  const choices = get(p, 'enum');
  const base = { name, required, description: cleanText(get(p, 'description'), 500), fallback: shownValue(get(p, 'default')), note: '' };
  if (Array.isArray(choices) && choices.length && choices.length <= 200 && choices.every(PRIMITIVE)) return { ...base, kind: 'choice', choices: [...choices] };
  if (type === 'string') return { ...base, kind: 'text' };
  if (type === 'number' || type === 'integer') return { ...base, kind: 'number', integer: type === 'integer' };
  if (type === 'boolean') return { ...base, kind: 'boolean' };
  if (type === 'array' || type === 'object') return { ...base, kind: 'json', expect: type };
  /* No plain type: the router would turn a list or object into useless text, and sends everything else as text. */
  if (['anyOf', 'oneOf', 'allOf', '$ref', 'properties', 'items'].some((k) => own(p, k))) return { ...base, kind: 'json', expect: 'simple', note: 'Type one value as JSON, for example "word", 5 or true. Your router sends it as text.' };
  return { ...base, kind: 'text', note: 'This tool does not say what kind of value it wants; it is sent as text.' };
}

/* { fields, free, notes }. free: the tool lists no inputs at all, so one optional box takes a JSON object. */
export function fieldsFromSchema(schema) {
  const props = get(schema, 'properties'), notes = [];
  if (!isObj(props)) return { fields: [], free: get(schema, 'additionalProperties') !== false, notes };
  const req = new Set((Array.isArray(get(schema, 'required')) ? schema.required : []).filter((x) => typeof x === 'string'));
  const fields = [];
  const names = Object.keys(props);
  for (const name of names.slice(0, MAX_FIELDS)) {
    if (RESERVED.has(name) || name.length > 200) { notes.push('One input has a name this page cannot send, so it is left out.'); continue; }
    if (name === 'idempotency_key' && req.has(name)) { notes.push('Your router fills in the one-time request code (idempotency_key) itself.'); continue; }
    fields.push(fieldOf(name, props[name], req.has(name)));
  }
  if (names.length > MAX_FIELDS) notes.push(`Only the first ${MAX_FIELDS} inputs are shown.`);
  return { fields, free: false, notes };
}

const reservedInside = (v, depth = 0) => depth > 40 || (!!v && typeof v === 'object' && Object.keys(v).some((k) => RESERVED.has(k) || reservedInside(v[k], depth + 1)));
function readJson(text, label) {
  if (text.length > MAX_JSON_FIELD) return { error: `${label} is too long.` };
  let v;
  try { v = JSON.parse(text); } catch { return { error: `${label} is not valid JSON.` }; }
  if (reservedInside(v)) return { error: `${label} uses a name this page cannot send, or is nested too deeply.` };
  return { v };
}

/* values: a Map of field name to the text in its box (the free box is under ''). Returns { ok, args, empty } or { ok: false, error }.
   empty lists the inputs left out that have a default the router or the service may use. */
export function argsFromValues(form, values) {
  const entries = [], empty = [];
  const fail = (error) => ({ ok: false, error });
  const text = (name) => (typeof values.get(name) === 'string' ? values.get(name) : '');
  if (form.free) {
    const raw = text('').trim();
    if (!raw) return { ok: true, args: {}, empty };
    const r = readJson(raw, 'The JSON box');
    if (r.error) return fail(r.error);
    return isObj(r.v) ? { ok: true, args: r.v, empty } : fail('The JSON box must hold one object, like {"name": "value"}.');
  }
  for (const f of form.fields) {
    const label = `“${oneLine(f.name, 60)}”`, raw = text(f.name);
    if (raw === '' || (f.kind !== 'text' && raw.trim() === '')) {
      if (f.required) return fail(`${label} is required.`);
      if (f.fallback) empty.push(f.name);
      continue;
    }
    let v;
    if (f.kind === 'text') v = raw;
    else if (f.kind === 'number') {
      v = Number(raw.trim());
      if (!Number.isFinite(v)) return fail(`${label} must be a number.`);
      if (f.integer && !Number.isInteger(v)) return fail(`${label} must be a whole number.`);
    } else if (f.kind === 'boolean') v = raw === 'true';
    else if (f.kind === 'choice') {
      const i = Number(raw);
      if (!Number.isInteger(i) || i < 0 || i >= f.choices.length) return fail(`Choose a value for ${label}.`);
      v = f.choices[i];
    } else {
      const r = readJson(raw, label);
      if (r.error) return fail(r.error);
      v = r.v;
      if (v === null) return fail(`${label} cannot be null; leave the box empty instead.`);
      if (f.expect === 'array' && !Array.isArray(v)) return fail(`${label} must be a JSON list, like ["a", "b"].`);
      if (f.expect === 'object' && !isObj(v)) return fail(`${label} must be a JSON object, like {"name": "value"}.`);
      if (f.expect === 'simple' && typeof v === 'object') return fail(`${label}: your router would turn a list or object into plain text here, so it is not sent.`);
    }
    entries.push([f.name, v]);
  }
  return { ok: true, args: Object.fromEntries(entries), empty };
}

/* ---- sign-in (OAuth) ---- */
/* The router accepts only a secure page on syok-ai.com (or a name under it) as the place a sign-in returns to. null: not possible from here. */
export function redirectFor(loc) {
  if (loc?.protocol !== 'https:' || !/^(?:[a-z0-9-]+\.)*syok-ai\.com$/i.test(String(loc.hostname))) return null;
  return `${loc.origin}${loc.pathname}`;
}
/* What an app's sign-in page put in the address when it sent the person back: { state, code } or { state, error }; otherwise null. */
export function parseSignInReturn(search) {
  const q = new URLSearchParams(typeof search === 'string' ? search : '');
  const state = q.get('state') ?? '', code = q.get('code'), error = q.get('error');
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(state)) return null;
  if (error !== null) return { state, error: oneLine(error, 100) || 'refused' };
  return code !== null && /^[A-Za-z0-9._~+/=-]{4,2000}$/.test(code) ? { state, code } : null;
}

/* ---- the small surface for any page ---- */
export function createConnectorClient(api) {
  const run = async (make, parse) => {
    let answer;
    try { const c = make(); answer = await api(c.path, c.init); } catch (e) { return { ok: false, ...refusal(e) }; }
    const r = parse(answer);
    return r.ok ? r : { ok: false, kind: 'refused', status: 200, message: r.error };
  };
  return Object.freeze({
    list: () => run(() => calls.list(), parseList),
    tools: (id) => run(() => calls.tools(id), parseTools),
    call: (id, tool, args) => run(() => calls.call(id, tool, args), parseCallResult),
    /* the rest of what the Connectors page does; send(callName, arguments, parser) */
    send: (name, args, parse) => run(() => calls[name](...args), parse),
  });
}
